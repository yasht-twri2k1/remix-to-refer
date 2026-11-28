import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { GraphQLScalarType, Kind, type ValueNode } from 'graphql';
import type { DemoAccount, ExperimentAssignment, FunnelEvent, OcCard, User } from '@prisma/client';
import { CLIENT_WRITABLE_EVENTS, demoConfig, EVENT_NAMES, onceKey, PROMPT_STYLES, styleById, type EventName } from '@r2r/shared';
import type { AppDeps } from './context';
import { hashPassword, issueToken, PASSWORD_MIN, revokeToken, USERNAME_RE, userForToken, verifyPassword } from './auth';
import { userError } from './errors';
import { insertEvent, NoAssignmentError } from './events';
import { assignVariant } from './experiment/assign';
import { generateRemix, generationLimits } from './generation/service';
import { growthMetrics, type DataSourceMode } from './metrics/growth';
import { accountDetail, accountList, overviewMetrics } from './metrics/accounts';
import { extractPalette } from './share/palette';
import { IpRateLimiter } from './rateLimit';

export interface GqlContext {
  token: string | null;
  ip?: string;
}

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
type DS = 'ALL' | 'LIVE' | 'SYNTHETIC';
const dsMode = (d: DS | null | undefined) => (d ?? 'ALL').toLowerCase() as DataSourceMode;
const splitTags = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean);
const ci = { mode: 'insensitive' as const };

function checkSession(sessionId: string) {
  if (!SESSION_RE.test(sessionId)) throw userError('BAD_INPUT', 'Invalid sessionId.');
}

export function makeResolvers(deps: AppDeps) {
  const { prisma, pubsub, cfg } = deps;
  const publish = (e: FunnelEvent) => pubsub.publish('eventAdded', e);
  const limiter = new IpRateLimiter();
  const limit = (ctx: GqlContext, bucket: keyof typeof cfg.ipLimits, what: string) => {
    const [max, windowMs] = cfg.ipLimits[bucket];
    if (!limiter.allow(bucket, ctx?.ip ?? 'unknown', max, windowMs))
      throw userError('RATE_LIMITED', `Too many ${what} from your network. Try again later.`);
  };

  const cardOut = (c: OcCard, extra: { remixCount?: number; parentTitle?: string | null } = {}) => ({
    ...c,
    tags: splitTags(c.tags),
    remixCount: extra.remixCount ?? 0,
    parentTitle: extra.parentTitle ?? null,
    loraStack: Array.isArray(c.loraStack) ? c.loraStack : [],
    colorPalette: Array.isArray(c.colorPalette) ? c.colorPalette : [],
    createdAt: iso(c.createdAt),
    shareUrl: `${cfg.publicBaseUrl}/remix/${encodeURIComponent(c.id)}`,
    ogImageUrl: `${cfg.publicBaseUrl}/og/${encodeURIComponent(c.id)}.png`,
  });
  const assignmentOut = (a: ExperimentAssignment) => ({ ...a, assignedAt: iso(a.assignedAt) });
  const accountOut = (a: DemoAccount) => ({ ...a, createdAt: iso(a.createdAt) });
  const eventOut = (e: FunnelEvent) => ({ ...e, createdAt: iso(e.createdAt) });

  /** Cards with remix counts and parent titles filled in. */
  const cardsOut = async (cards: OcCard[]) => {
    const ids = cards.map((c) => c.id);
    const parentIds = [...new Set(cards.map((c) => c.parentCardId).filter((x): x is string => Boolean(x)))];
    const [counts, parents] = await Promise.all([
      ids.length ? prisma.ocCard.groupBy({ by: ['parentCardId'], where: { parentCardId: { in: ids } }, _count: { _all: true } }) : Promise.resolve([]),
      parentIds.length ? prisma.ocCard.findMany({ where: { id: { in: parentIds } }, select: { id: true, title: true } }) : Promise.resolve([]),
    ]);
    const countBy = new Map(counts.map((r) => [r.parentCardId, r._count._all]));
    const titleBy = new Map(parents.map((p) => [p.id, p.title]));
    return cards.map((c) => cardOut(c, { remixCount: countBy.get(c.id) ?? 0, parentTitle: c.parentCardId ? titleBy.get(c.parentCardId) ?? null : null }));
  };

  const userOut = async (u: User) => {
    const acct = await prisma.demoAccount.findUnique({ where: { sessionId: u.primarySessionId } });
    return { id: u.id, username: u.username, sessionId: u.primarySessionId, creditBalance: acct?.creditBalance ?? 0, createdAt: iso(u.createdAt) };
  };
  const authUser = (ctx: GqlContext) => userForToken(prisma, ctx?.token ?? null);
  /** An account that belongs to a username can only be used by that signed-in user. */
  const requireOwner = async (ctx: GqlContext, account: DemoAccount) => {
    if (!account.userId) return null;
    const u = await authUser(ctx);
    if (!u || u.id !== account.userId) throw userError('AUTH_REQUIRED', 'Sign in to use this account.');
    return u;
  };

  return {
    JSON: JSONScalar,
    FunnelEvent: { createdAt: (e: FunnelEvent | ReturnType<typeof eventOut>) => (e.createdAt instanceof Date ? iso(e.createdAt) : e.createdAt) },
    Query: {
      ocCard: async (_: unknown, { id }: { id: string }) => {
        const c = await prisma.ocCard.findUnique({ where: { id } });
        return c ? (await cardsOut([c]))[0] : null;
      },
      allOcCards: async () => cardsOut(await prisma.ocCard.findMany({ where: { parentCardId: null }, orderBy: { createdAt: 'asc' } })),
      feed: async (_: unknown, a: { tag?: string | null; search?: string | null; limit: number }) => {
        const q = a.search?.trim();
        const tag = a.tag?.trim();
        const cards = await prisma.ocCard.findMany({
          where: {
            // Seeded synthetic remixes reuse their parent's art, so they'd only repeat images in the feed.
            NOT: { isSynthetic: true, parentCardId: { not: null } },
            ...(tag ? { tags: { contains: tag, ...ci } } : {}),
            ...(q ? { OR: [{ title: { contains: q, ...ci } }, { promptTags: { contains: q, ...ci } }, { creatorHandle: { contains: q, ...ci } }, { tags: { contains: q, ...ci } }] } : {}),
          },
          orderBy: { createdAt: 'desc' },
          take: Math.min(Math.max(a.limit, 1), 200),
        });
        // Exact tag match ("Sci" must not match "Sci-Fi").
        return cardsOut(tag ? cards.filter((c) => splitTags(c.tags).some((t) => t.toLowerCase() === tag.toLowerCase())) : cards);
      },
      tags: async () => {
        const rows = await prisma.ocCard.findMany({ select: { tags: true } });
        const count = new Map<string, number>();
        rows.forEach((r) => splitTags(r.tags).forEach((t) => count.set(t, (count.get(t) ?? 0) + 1)));
        return [...count.entries()].sort((x, y) => y[1] - x[1]).map(([t]) => t);
      },
      promptStyles: () => PROMPT_STYLES,
      signupConfig: () => ({ inviteRequired: Boolean(cfg.inviteCode) }),
      me: async (_: unknown, __: unknown, ctx: GqlContext) => {
        const u = await authUser(ctx);
        return u ? userOut(u) : null;
      },
      overview: (_: unknown, a: { dataSource: DS }) => overviewMetrics(prisma, cfg, dsMode(a.dataSource)),
      accounts: (_: unknown, a: { dataSource: DS; search?: string | null; limit: number }) => accountList(prisma, dsMode(a.dataSource), a.search ?? null, a.limit),
      account: async (_: unknown, { handle }: { handle: string }) => {
        const d = await accountDetail(prisma, handle);
        return d ? { account: d.account, cards: await cardsOut(d.cards), events: d.events.map(eventOut) } : null;
      },
      assignment: async (_: unknown, a: { experimentKey: string; sessionId: string }) => {
        const r = await prisma.experimentAssignment.findUnique({ where: { sessionId_experimentKey: a } });
        return r ? assignmentOut(r) : null;
      },
      demoAccount: async (_: unknown, { sessionId }: { sessionId: string }) => {
        const r = await prisma.demoAccount.findUnique({ where: { sessionId } });
        return r ? accountOut(r) : null;
      },
      generationLimits: (_: unknown, { sessionId }: { sessionId: string }) => generationLimits(deps, sessionId),
      growthMetrics: (_: unknown, a: { experimentKey: string; dataSource: DS; attributionWindowDays: number }) =>
        growthMetrics(prisma, cfg, a.experimentKey, dsMode(a.dataSource), a.attributionWindowDays),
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
      /** Legacy handle-only signup, kept for the original tests. The app uses signUp. */
      mockSignup: async (_: unknown, a: { sessionId: string; handle: string; referralCode?: string | null; ocCardId: string }, ctx: GqlContext) => {
        checkSession(a.sessionId);
        if (cfg.inviteCode) throw userError('INVITE_REQUIRED', 'Use signUp with an invite code.');
        limit(ctx, 'signup', 'sign-ups');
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
      signUp: async (_: unknown, a: { username: string; password: string; sessionId: string; referralCode?: string | null; ocCardId?: string | null; inviteCode?: string | null }, ctx: GqlContext) => {
        checkSession(a.sessionId);
        if (cfg.inviteCode && (a.inviteCode ?? '').trim() !== cfg.inviteCode) throw userError('INVITE_REQUIRED', 'A valid invite code is needed to sign up.');
        limit(ctx, 'signup', 'sign-ups');
        const username = a.username.trim().replace(/^@/, '');
        if (!USERNAME_RE.test(username)) throw userError('BAD_INPUT', 'Username must be 3–24 letters, numbers, _ or -.');
        if (a.password.length < PASSWORD_MIN || a.password.length > 200) throw userError('BAD_INPUT', `Password must be at least ${PASSWORD_MIN} characters.`);
        if (await prisma.user.findFirst({ where: { username: { equals: username, ...ci } } })) throw userError('USERNAME_TAKEN', 'That username is taken.');
        const sessionId = a.sessionId;
        const existing = await prisma.demoAccount.findUnique({ where: { sessionId } });
        if (existing?.userId) throw userError('SESSION_TAKEN', 'This browser is signed in to another account. Sign out first.');
        // Bucket the session if it isn't yet, so the signup event has a variant. Direct signups never saw a card,
        // so the experiment funnel (which starts at exposure) ignores them; they still count as accounts.
        await assignVariant(prisma, demoConfig.experimentKey, sessionId, null).catch(() => undefined);
        const ref = a.referralCode ? await prisma.ocCard.findUnique({ where: { referralCode: a.referralCode } }) : null;
        const ocCardId = a.ocCardId && (await prisma.ocCard.findUnique({ where: { id: a.ocCardId } })) ? a.ocCardId : '(direct)';
        const passwordHash = await hashPassword(a.password);
        const { user, event } = await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({ data: { username, passwordHash, primarySessionId: sessionId } });
          if (existing) {
            await tx.demoAccount.update({ where: { sessionId }, data: { userId: user.id, handle: username } });
          } else {
            await tx.demoAccount.create({ data: { sessionId, handle: username, userId: user.id, referredByCode: ref?.referralCode ?? null, creditBalance: demoConfig.signupBonusCredits } });
          }
          let ev: Awaited<ReturnType<typeof insertEvent>> | null = null;
          try {
            ev = await insertEvent(tx, {
              idempotencyKey: onceKey(sessionId, 'signup_attributed', 'any'), sessionId, ocCardId,
              experimentKey: demoConfig.experimentKey, eventName: 'signup_attributed', referralCode: ref?.referralCode ?? null,
              properties: { referredByCode: ref?.referralCode ?? null, username, direct: ocCardId === '(direct)' },
            });
          } catch (e) {
            if (!(e instanceof NoAssignmentError)) throw e;
          }
          return { user, event: ev };
        });
        if (event && !event.deduplicated) publish(event.event);
        return { token: await issueToken(prisma, user.id), user: await userOut(user) };
      },
      signIn: async (_: unknown, a: { username: string; password: string }, ctx: GqlContext) => {
        limit(ctx, 'signin', 'sign-in attempts');
        const user = await prisma.user.findFirst({ where: { username: { equals: a.username.trim().replace(/^@/, ''), ...ci } } });
        if (!user || !(await verifyPassword(a.password, user.passwordHash))) throw userError('BAD_LOGIN', 'Wrong username or password.');
        await prisma.user.update({ where: { id: user.id }, data: { lastSeenAt: new Date() } });
        return { token: await issueToken(prisma, user.id), user: await userOut(user) };
      },
      signOut: async (_: unknown, __: unknown, ctx: GqlContext) => {
        if (ctx?.token) await revokeToken(prisma, ctx.token);
        return true;
      },
      generateRemix: async (
        _: unknown,
        a: { ocCardId: string; sessionId: string; modifiers?: { expression?: string; lighting?: string } | null; promptOverride?: string | null; palette?: string[] | null; styleIds?: string[] | null },
        ctx: GqlContext,
      ) => {
        checkSession(a.sessionId);
        limit(ctx, 'generate', 'generations');
        const u = await authUser(ctx);
        return generateRemix(deps, { ...a, authUserId: u?.id ?? null }, publish);
      },
      shareRemix: async (_: unknown, a: { sessionId: string; parentCardId: string; jobId?: string | null; title?: string | null }, ctx: GqlContext) => {
        checkSession(a.sessionId);
        const account = await prisma.demoAccount.findUnique({ where: { sessionId: a.sessionId } });
        if (!account) throw userError('SIGNUP_REQUIRED', 'Sign up first.');
        const owner = await requireOwner(ctx, account);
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
          if (card) return (await cardsOut([card]))[0];
        }

        // The shared card shows the recipe that actually produced this image, not the parent's.
        const usedRecipe = !job.promptText || job.promptText.trim() === parent.promptTags.trim();
        const styleIds = Array.isArray(job.styleIds) ? (job.styleIds as unknown[]).map(String) : [];
        const loraStack = styleIds.length
          ? styleIds.map((sid) => styleById(sid)).filter((st): st is NonNullable<typeof st> => Boolean(st)).map((st) => ({ name: st.name, weight: 1 }))
          : usedRecipe ? (parent.loraStack ?? []) : [];
        const ext = path.extname(job.imagePath).toLowerCase();
        let colorPalette: string[] = [];
        try {
          const mt = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
          colorPalette = extractPalette(await readFile(path.join(deps.storageDir, job.imagePath)), mt);
        } catch {
          /* image file missing: fall back to the palette the user picked */
        }
        if (!colorPalette.length && Array.isArray(job.palette)) colorPalette = (job.palette as unknown[]).map(String);
        const title = (a.title?.trim() || `${parent.title} remix`).slice(0, 80);

        const suffix = randomBytes(3).toString('hex');
        const id = `${parent.id.replace(/-r-[0-9a-f]{6}$/, '')}-r-${suffix}`.slice(0, 80);
        const { card, ev } = await prisma.$transaction(async (tx) => {
          const card = await tx.ocCard.create({
            data: {
              id, title, creatorHandle: account.handle, creatorUserId: owner?.id ?? account.userId ?? null,
              creatorSessionId: a.sessionId, referralCode: `R2R-${randomBytes(4).toString('hex').toUpperCase()}`,
              imageUrl: `/generated/${job.imagePath}`, modelName: parent.modelName, generatedWithModel: job.model,
              loraStack, colorPalette, promptTags: job.promptText?.trim() || parent.promptTags,
              negativePrompt: usedRecipe ? parent.negativePrompt : '', estimatedCredits: parent.estimatedCredits,
              parentCardId: parent.id, tags: parent.tags, isSynthetic: false,
            },
          });
          const ev = await insertEvent(tx, {
            idempotencyKey: key, sessionId: a.sessionId, ocCardId: parent.id, experimentKey: demoConfig.experimentKey,
            eventName: 'remix_shared', referralCode: card.referralCode, properties: { cardId: card.id, jobId: job.id },
          });
          return { card, ev };
        });
        if (!ev.deduplicated) publish(ev.event);
        return (await cardsOut([card]))[0];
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
