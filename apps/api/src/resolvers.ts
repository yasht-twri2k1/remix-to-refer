import { randomBytes } from 'node:crypto';
import { GraphQLScalarType, Kind, type ValueNode } from 'graphql';
import type { DemoAccount, ExperimentAssignment, FunnelEvent, OcCard } from '@prisma/client';
import { CLIENT_WRITABLE_EVENTS, demoConfig, EVENT_NAMES, onceKey, type EventName } from '@r2r/shared';
import type { AppDeps } from './context';
import { userError } from './errors';
import { insertEvent, NoAssignmentError } from './events';
import { assignVariant } from './experiment/assign';
import { generateRemix, generationLimits } from './generation/service';
import { growthMetrics, type DataSourceMode } from './metrics/growth';

function parseLiteral(ast: ValueNode): unknown {
  switch (ast.kind) {
    case Kind.STRING: case Kind.BOOLEAN: return ast.value;
    case Kind.INT: case Kind.FLOAT: return Number(ast.value);
    case Kind.NULL: return null;
    case Kind.LIST: return ast.values.map(parseLiteral);
    case Kind.OBJECT: return Object.fromEntries(ast.fields.map((f) => [f.name.value, parseLiteral(f.value)]));
    default: return null;
  }
}
const JSONScalar = new GraphQLScalarType({ name: 'JSON', serialize: (v) => v, parseValue: (v) => v, parseLiteral });

const iso = (d: Date) => d.toISOString();
const HANDLE_RE = /^[A-Za-z0-9_-]{2,24}$/;
const SESSION_RE = /^[A-Za-z0-9-]{8,64}$/;

function checkSession(sessionId: string) {
  if (!SESSION_RE.test(sessionId)) throw userError('BAD_INPUT', 'Invalid sessionId.');
}

export function makeResolvers(deps: AppDeps) {
  const { prisma, pubsub, cfg } = deps;
  const publish = (e: FunnelEvent) => pubsub.publish('eventAdded', e);

  const cardOut = (c: OcCard) => ({
    ...c,
    loraStack: Array.isArray(c.loraStack) ? c.loraStack : [],
    colorPalette: Array.isArray(c.colorPalette) ? c.colorPalette : [],
    createdAt: iso(c.createdAt),
    shareUrl: `${cfg.publicBaseUrl}/remix/${encodeURIComponent(c.id)}`,
    ogImageUrl: `${cfg.publicBaseUrl}/og/${encodeURIComponent(c.id)}.png`,
  });
  const assignmentOut = (a: ExperimentAssignment) => ({ ...a, assignedAt: iso(a.assignedAt) });
  const accountOut = (a: DemoAccount) => ({ ...a, createdAt: iso(a.createdAt) });
  const eventOut = (e: FunnelEvent) => ({ ...e, createdAt: iso(e.createdAt) });

  return {
    JSON: JSONScalar,
    FunnelEvent: { createdAt: (e: FunnelEvent | ReturnType<typeof eventOut>) => (e.createdAt instanceof Date ? iso(e.createdAt) : e.createdAt) },
    Query: {
      ocCard: async (_: unknown, { id }: { id: string }) => {
        const c = await prisma.ocCard.findUnique({ where: { id } });
        return c ? cardOut(c) : null;
      },
      allOcCards: async () => (await prisma.ocCard.findMany({ where: { parentCardId: null }, orderBy: { createdAt: 'asc' } })).map(cardOut),
      assignment: async (_: unknown, a: { experimentKey: string; sessionId: string }) => {
        const r = await prisma.experimentAssignment.findUnique({ where: { sessionId_experimentKey: a } });
        return r ? assignmentOut(r) : null;
      },
      demoAccount: async (_: unknown, { sessionId }: { sessionId: string }) => {
        const r = await prisma.demoAccount.findUnique({ where: { sessionId } });
        return r ? accountOut(r) : null;
      },
      generationLimits: (_: unknown, { sessionId }: { sessionId: string }) => generationLimits(deps, sessionId),
      growthMetrics: (_: unknown, a: { experimentKey: string; dataSource: 'ALL' | 'LIVE' | 'SYNTHETIC'; attributionWindowDays: number }) =>
        growthMetrics(prisma, cfg, a.experimentKey, a.dataSource.toLowerCase() as DataSourceMode, a.attributionWindowDays),
      recentEvents: async (_: unknown, a: { limit: number; after?: string | null }) => {
        const limit = Math.min(Math.max(a.limit, 1), 100);
        const after = a.after ? new Date(a.after) : null;
        const rows = await prisma.funnelEvent.findMany({
          where: after && !Number.isNaN(after.getTime()) ? { createdAt: { gt: after } } : {},
          orderBy: { createdAt: 'desc' },
          take: limit,
        });
        return rows.map(eventOut);
      },
    },
    Mutation: {
      assignVariant: async (_: unknown, a: { experimentKey: string; sessionId: string; forceVariant?: string | null }) => {
        checkSession(a.sessionId);
        if (a.experimentKey !== demoConfig.experimentKey) throw userError('BAD_INPUT', 'Unknown experiment.');
        try {
          return assignmentOut(await assignVariant(prisma, a.experimentKey, a.sessionId, a.forceVariant));
        } catch (e) {
          throw userError('BAD_INPUT', (e as Error).message);
        }
      },
      trackEvent: async (_: unknown, { input }: { input: { idempotencyKey: string; sessionId: string; ocCardId: string; eventName: string; referralCode?: string | null; properties?: unknown } }) => {
        checkSession(input.sessionId);
        if (!(EVENT_NAMES as readonly string[]).includes(input.eventName)) throw userError('BAD_INPUT', 'Unknown event name.');
        if (!CLIENT_WRITABLE_EVENTS.includes(input.eventName as EventName))
          throw userError('FORBIDDEN_EVENT', `"${input.eventName}" can only be written by the server.`);
        if (input.idempotencyKey.length < 8 || input.idempotencyKey.length > 200) throw userError('BAD_INPUT', 'Bad idempotencyKey.');
        const props = input.properties && typeof input.properties === 'object' && !Array.isArray(input.properties) ? (input.properties as Record<string, unknown>) : {};
        if (JSON.stringify(props).length > 2000) throw userError('BAD_INPUT', 'properties too large.');
        const card = await prisma.ocCard.findUnique({ where: { id: input.ocCardId } });
        if (!card) throw userError('NOT_FOUND', 'Unknown card.');
        try {
          const r = await insertEvent(prisma, {
            idempotencyKey: input.idempotencyKey, sessionId: input.sessionId, ocCardId: input.ocCardId,
            experimentKey: demoConfig.experimentKey, eventName: input.eventName as EventName,
            referralCode: input.referralCode ?? null, properties: props,
          });
          if (!r.deduplicated) publish(r.event);
          return { event: eventOut(r.event), deduplicated: r.deduplicated };
        } catch (e) {
          if (e instanceof NoAssignmentError) throw userError('NO_ASSIGNMENT', e.message);
          throw e;
        }
      },
      mockSignup: async (_: unknown, a: { sessionId: string; handle: string; referralCode?: string | null; ocCardId: string }) => {
        checkSession(a.sessionId);
        const handle = a.handle.trim().replace(/^@/, '');
        if (!HANDLE_RE.test(handle)) throw userError('BAD_INPUT', 'Handle must be 2–24 letters, numbers, _ or -.');
        const existing = await prisma.demoAccount.findUnique({ where: { sessionId: a.sessionId } });
        if (existing) return accountOut(existing);
        const clicked = await prisma.funnelEvent.findFirst({ where: { sessionId: a.sessionId, eventName: 'remix_clicked' } });
        if (!clicked) throw userError('FUNNEL_ORDER', 'Click a card CTA before signing up.');
        const ref = a.referralCode ? await prisma.ocCard.findUnique({ where: { referralCode: a.referralCode } }) : null;
        const { account, event } = await prisma.$transaction(async (tx) => {
          await tx.demoAccount.createMany({
            data: [{ sessionId: a.sessionId, handle, referredByCode: ref?.referralCode ?? null, creditBalance: demoConfig.signupBonusCredits }],
            skipDuplicates: true,
          });
          const ev = await insertEvent(tx, {
            idempotencyKey: onceKey(a.sessionId, 'signup_attributed', 'any'), sessionId: a.sessionId, ocCardId: a.ocCardId,
            experimentKey: demoConfig.experimentKey, eventName: 'signup_attributed', referralCode: ref?.referralCode ?? null,
            properties: { referredByCode: ref?.referralCode ?? null },
          });
          return { account: await tx.demoAccount.findUniqueOrThrow({ where: { sessionId: a.sessionId } }), event: ev };
        });
        if (!event.deduplicated) publish(event.event);
        return accountOut(account);
      },
      generateRemix: (_: unknown, a: { ocCardId: string; sessionId: string; modifiers?: { expression?: string; lighting?: string } | null; promptOverride?: string | null }) => {
        checkSession(a.sessionId);
        return generateRemix(deps, a, publish);
      },
      shareRemix: async (_: unknown, a: { sessionId: string; parentCardId: string; jobId?: string | null }) => {
        checkSession(a.sessionId);
        const account = await prisma.demoAccount.findUnique({ where: { sessionId: a.sessionId } });
        if (!account) throw userError('SIGNUP_REQUIRED', 'Sign up first.');
        const parent = await prisma.ocCard.findUnique({ where: { id: a.parentCardId } });
        if (!parent) throw userError('NOT_FOUND', 'Unknown card.');
        const job = await prisma.generationJob.findFirst({
          where: { sessionId: a.sessionId, status: 'succeeded', ...(a.jobId ? { id: a.jobId } : {}) },
          orderBy: { createdAt: 'desc' },
        });
        if (!job?.imagePath) throw userError('NOTHING_TO_SHARE', 'Generate an image before sharing.');
        const key = onceKey(a.sessionId, 'remix_shared', job.id);
        const prior = await prisma.funnelEvent.findUnique({ where: { idempotencyKey: key } });
        if (prior) {
          const card = await prisma.ocCard.findUnique({ where: { id: String((prior.properties as Record<string, unknown>).cardId) } });
          if (card) return cardOut(card);
        }
        const suffix = randomBytes(3).toString('hex');
        const id = `${parent.id.replace(/-r-[0-9a-f]{6}$/, '')}-r-${suffix}`.slice(0, 80);
        const { card, ev } = await prisma.$transaction(async (tx) => {
          const card = await tx.ocCard.create({
            data: {
              id, title: `${parent.title} (remix by @${account.handle})`.slice(0, 120), creatorHandle: account.handle,
              creatorSessionId: a.sessionId, referralCode: `R2R-${randomBytes(4).toString('hex').toUpperCase()}`,
              imageUrl: `/generated/${job.imagePath}`, modelName: parent.modelName, generatedWithModel: job.model,
              loraStack: parent.loraStack ?? [], colorPalette: parent.colorPalette ?? [], promptTags: parent.promptTags,
              negativePrompt: parent.negativePrompt, estimatedCredits: parent.estimatedCredits, parentCardId: parent.id, isSynthetic: false,
            },
          });
          const ev = await insertEvent(tx, {
            idempotencyKey: key, sessionId: a.sessionId, ocCardId: parent.id, experimentKey: demoConfig.experimentKey,
            eventName: 'remix_shared', referralCode: card.referralCode, properties: { cardId: card.id, jobId: job.id },
          });
          return { card, ev };
        });
        if (!ev.deduplicated) publish(ev.event);
        return cardOut(card);
      },
    },
    Subscription: {
      eventAdded: {
        subscribe: () => pubsub.subscribe('eventAdded'),
        resolve: (e: FunnelEvent) => eventOut(e),
      },
    },
  };
}
