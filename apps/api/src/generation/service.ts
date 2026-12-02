import { createHash, randomInt } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Prisma } from '@prisma/client';
import type { FunnelEvent } from '@prisma/client';
import { demoConfig, HEX_RE, onceKey, styleById } from '@r2r/shared';
import type { AppDeps } from '../context';
import { userError } from '../errors';
import { insertEvent } from '../events';
import { buildPrompt, isValidModifier, PromptError, type Modifiers } from './prompt';
import { extensionFor, ProviderError } from './openRouter';


export interface GenerateArgs {
  ocCardId: string;
  sessionId: string;
  modifiers?: Modifiers | null;
  promptOverride?: string | null;
  /** Hex colours the user picked; described in words in the prompt. */
  palette?: string[] | null;
  /** Prompt-style chip ids the user clicked (their text is already in the prompt box). Recorded for the shared card. */
  styleIds?: string[] | null;
  /** Signed-in user, if any. Accounts with a username can only be used while signed in. */
  authUserId?: string | null;
}

function toNum(d: Prisma.Decimal | number | null | undefined): number {
  if (d === null || d === undefined) return 0;
  return typeof d === 'number' ? d : Number(d.toString());
}

/** Per-session and global limits, as the UI needs them to disable the Generate button. */
export async function generationLimits(deps: AppDeps, sessionId: string) {
  const { prisma, cfg, generator } = deps;
  const [used, spent, global] = await Promise.all([
    prisma.generationJob.count({ where: { sessionId, status: { in: ['succeeded', 'pending'] } } }),
    prisma.generationJob.aggregate({ where: { sessionId }, _sum: { costUsd: true } }),
    prisma.generationJob.aggregate({ where: { isSynthetic: false }, _sum: { costUsd: true } }),
  ]);
  const reason = generator.unavailableReason();
  return {
    configured: reason === null,
    unavailableReason: reason,
    model: generator.model,
    usedGenerations: used,
    maxGenerations: cfg.maxGenerationsPerSession,
    spentUsd: toNum(spent._sum.costUsd),
    maxSessionSpendUsd: cfg.maxSessionSpendUsd,
    globalBudgetRemainingUsd: Math.max(0, cfg.globalBudgetUsd - toNum(global._sum.costUsd)),
    timeoutMs: cfg.openRouterTimeoutMs,
  };
}

type Gate =
  | { ok: true; jobId: string; variant: string; isForced: boolean; balance: number }
  | { ok: false; code: string; message: string };

/**
 * generateRemix. Order: funnel checks → caps (inside a per-session advisory-locked transaction,
 * together with the pending-job insert) → provider call (outside the transaction) → settle.
 * Credits move only after an image has been saved. Any failure changes nothing but the job row
 * and a generation_failed event.
 */
export async function generateRemix(deps: AppDeps, args: GenerateArgs, publish: (e: FunnelEvent) => void) {
  const { prisma, cfg, generator } = deps;
  const experimentKey = demoConfig.experimentKey;

  const account = await prisma.demoAccount.findUnique({ where: { sessionId: args.sessionId } });
  if (!account) throw userError('SIGNUP_REQUIRED', 'Create an account before generating.');
  if (account.userId && account.userId !== args.authUserId) throw userError('AUTH_REQUIRED', 'Sign in to use this account.');
  const palette = (args.palette ?? []).filter((c) => HEX_RE.test(c)).slice(0, 6);
  const styleIds = [...new Set((args.styleIds ?? []).filter((id) => styleById(id)))].slice(0, 8);
  const card = await prisma.ocCard.findUnique({ where: { id: args.ocCardId } });
  if (!card) throw userError('NOT_FOUND', 'Unknown card.');
  if (!isValidModifier('expression', args.modifiers?.expression) || !isValidModifier('lighting', args.modifiers?.lighting))
    throw userError('BAD_INPUT', 'Unknown modifier.');

  let prompt: string;
  let refusedByFilter: string | null = null;
  try {
    prompt = buildPrompt(card, args.modifiers, args.promptOverride, cfg.promptMaxChars, palette);
  } catch (e) {
    if (!(e instanceof PromptError)) throw e;
    if (!/refused/i.test(e.message)) throw userError('BAD_INPUT', e.message);
    refusedByFilter = e.message;
    prompt = args.promptOverride ?? '';
  }
  const promptHash = createHash('sha256').update(prompt).digest('hex');

  const unavailable = generator.unavailableReason();
  if (unavailable) throw userError('GENERATION_UNAVAILABLE', unavailable);

  const gate: Gate = await prisma.$transaction(async (tx) => {
    // Serialise all generation decisions for this session (parallel clicks queue here).
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'gen:' + args.sessionId}))`;
    const assignment = await tx.experimentAssignment.findUnique({
      where: { sessionId_experimentKey: { sessionId: args.sessionId, experimentKey } },
    });
    if (!assignment) return { ok: false, code: 'NO_ASSIGNMENT', message: 'No experiment assignment for this session.' };
    const base = {
      sessionId: args.sessionId,
      ocCardId: card.id,
      variant: assignment.variant,
      isForced: assignment.isForced,
      isSynthetic: false,
      model: generator.model,
      promptHash,
      promptText: (args.promptOverride?.trim() || card.promptTags).slice(0, 600),
      styleIds,
      palette,
    };
    const block = async (status: string, code: string, message: string): Promise<Gate> => {
      await tx.generationJob.create({ data: { ...base, status, errorCode: code.toLowerCase() } });
      return { ok: false, code, message };
    };

    const lastMinute = await tx.generationJob.count({
      where: { sessionId: args.sessionId, createdAt: { gte: new Date(Date.now() - 60_000) } },
    });
    if (lastMinute >= cfg.rateLimitPerMinute)
      return block('rate_limited', 'RATE_LIMITED', `Slow down: max ${cfg.rateLimitPerMinute} generations per minute.`);

    // A pending job older than the timeout (+30 s) is treated as abandoned (e.g. server restarted mid-call).
    const pending = await tx.generationJob.count({
      where: { sessionId: args.sessionId, status: 'pending', createdAt: { gte: new Date(Date.now() - cfg.openRouterTimeoutMs - 30_000) } },
    });
    if (pending > 0) return { ok: false, code: 'GENERATION_IN_PROGRESS', message: 'A generation is already running for this session.' };

    const used = await tx.generationJob.count({ where: { sessionId: args.sessionId, status: 'succeeded' } });
    const spent = toNum((await tx.generationJob.aggregate({ where: { sessionId: args.sessionId }, _sum: { costUsd: true } }))._sum.costUsd);
    if (used >= cfg.maxGenerationsPerSession || spent >= cfg.maxSessionSpendUsd)
      return block('blocked_by_cap', 'SESSION_CAP_REACHED', `Beta limit reached for this session (${cfg.maxGenerationsPerSession} images or $${cfg.maxSessionSpendUsd.toFixed(2)}).`);

    const globalSpent = toNum((await tx.generationJob.aggregate({ where: { isSynthetic: false }, _sum: { costUsd: true } }))._sum.costUsd);
    if (globalSpent >= cfg.globalBudgetUsd) return block('blocked_by_cap', 'GLOBAL_BUDGET_REACHED', 'Beta budget reached for this server.');

    const acct = await tx.demoAccount.findUniqueOrThrow({ where: { sessionId: args.sessionId } });
    if (acct.creditBalance < card.estimatedCredits)
      return { ok: false, code: 'INSUFFICIENT_CREDITS', message: `Not enough credits: this recipe costs ${card.estimatedCredits}.` };

    if (refusedByFilter) return block('content_refused', 'CONTENT_REFUSED', refusedByFilter);

    const job = await tx.generationJob.create({ data: { ...base, status: 'pending' } });
    return { ok: true, jobId: job.id, variant: assignment.variant, isForced: assignment.isForced, balance: acct.creditBalance };
  });

  if (!gate.ok) {
    if (gate.code === 'CONTENT_REFUSED') {
      const ev = await insertEvent(prisma, {
        sessionId: args.sessionId, ocCardId: card.id, experimentKey, eventName: 'generation_failed',
        properties: { errorCode: 'content_refused', source: 'server_filter' },
      });
      publish(ev.event);
    }
    throw userError(gate.code, gate.message);
  }

  // ---- Provider call, outside any transaction ----
  let out;
  try {
    out = await generator.generate({ prompt, seed: randomInt(0, 2 ** 31 - 1), sessionId: args.sessionId, aspectRatio: '1:1' });
  } catch (err) {
    const pe = err instanceof ProviderError ? err : new ProviderError('network', null, 'Unexpected generation error.', 0);
    const status = pe.kind === 'timeout' ? 'timed_out' : pe.kind === 'content_refused' ? 'content_refused' : 'failed';
    const code =
      pe.kind === 'timeout' ? 'GENERATION_TIMEOUT'
      : pe.kind === 'content_refused' ? 'CONTENT_REFUSED'
      : pe.kind === 'auth' || pe.kind === 'out_of_credit' ? 'GENERATION_UNAVAILABLE'
      : 'PROVIDER_ERROR';
    const errorCode = pe.httpStatus ? `${pe.kind}_${pe.httpStatus}` : pe.kind;
    await prisma.generationJob.update({ where: { id: gate.jobId }, data: { status, errorCode, latencyMs: pe.latencyMs } });
    const ev = await insertEvent(prisma, {
      sessionId: args.sessionId, ocCardId: card.id, experimentKey, eventName: 'generation_failed',
      properties: { errorCode, jobId: gate.jobId },
    });
    publish(ev.event);
    throw userError(code, pe.message, { retryable: code === 'GENERATION_TIMEOUT' || code === 'PROVIDER_ERROR' });
  }

  // ---- Settle: save image, then charge credits + log activation atomically ----
  const ext = extensionFor(out.mediaType);
  const fileName = `${gate.jobId}.${ext}`;
  await mkdir(deps.storageDir, { recursive: true });
  await writeFile(path.join(deps.storageDir, fileName), out.imageBytes);

  const published: FunnelEvent[] = [];
  const settled = await prisma.$transaction(async (tx) => {
    const charged = await tx.$executeRaw`
      UPDATE demo_account SET credit_balance = credit_balance - ${card.estimatedCredits}
      WHERE session_id = ${args.sessionId} AND credit_balance >= ${card.estimatedCredits}`;
    const creditsCharged = charged === 1 ? card.estimatedCredits : 0;
    await tx.generationJob.update({
      where: { id: gate.jobId },
      data: {
        status: 'succeeded',
        latencyMs: out.latencyMs,
        costUsd: out.costUsd === null ? null : new Prisma.Decimal(out.costUsd.toFixed(6)),
        imagePath: fileName,
        creditsCharged,
        model: out.model,
      },
    });
    const activation = await insertEvent(tx, {
      idempotencyKey: onceKey(args.sessionId, 'first_gen_activated', 'any'),
      sessionId: args.sessionId, ocCardId: card.id, experimentKey, eventName: 'first_gen_activated',
      creditsUsed: creditsCharged,
      properties: { jobId: gate.jobId, model: out.model, costUsd: out.costUsd, latencyMs: out.latencyMs },
    });
    if (!activation.deduplicated) published.push(activation.event);
    const acct = await tx.demoAccount.findUniqueOrThrow({ where: { sessionId: args.sessionId } });
    return { creditsCharged, balanceAfter: acct.creditBalance, activatedNow: !activation.deduplicated };
  });
  published.forEach(publish);

  return {
    imageUrl: `/generated/${fileName}`,
    receipt: { charged: settled.creditsCharged, balanceBefore: gate.balance, balanceAfter: settled.balanceAfter },
    generation: { jobId: gate.jobId, model: out.model, latencyMs: out.latencyMs, costUsd: out.costUsd },
    activatedNow: settled.activatedNow,
  };
}
