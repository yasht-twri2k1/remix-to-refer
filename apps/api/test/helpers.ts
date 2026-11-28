import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/app';
import { loadConfig, type AppConfig } from '../src/config';
import { makePubSub } from '../src/context';
import { OpenRouterImageGenerator, type FetchLike } from '../src/generation/openRouter';
import { SEED_CARDS } from '../prisma/seed';

export const prisma = new PrismaClient({ datasources: { db: { url: process.env.TEST_DATABASE_URL } } });

export async function resetDb() {
  await prisma.$executeRawUnsafe('TRUNCATE funnel_event, generation_job, demo_account, experiment_assignment, oc_card, app_user, auth_session');
  for (const c of SEED_CARDS) await prisma.ocCard.create({ data: { ...c, isSynthetic: true } });
}

// A real 1x1 PNG.
export const PNG_1PX_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export function okImageResponse(cost: number | null = 0.0081) {
  return new Response(JSON.stringify({ created: 1, data: [{ b64_json: PNG_1PX_B64, media_type: 'image/png' }], usage: cost === null ? {} : { cost } }), {
    status: 200, headers: { 'content-type': 'application/json' },
  });
}

export interface Harness {
  app: ReturnType<typeof createApp>;
  calls: Array<{ url: string; init?: RequestInit }>;
  setFetch: (f: FetchLike) => void;
  published: unknown[];
  logs: string[];
  storageDir: string;
  gql: <T = Record<string, unknown>>(query: string, variables?: Record<string, unknown>, token?: string) => Promise<{ data?: T; errors?: Array<{ message: string; extensions?: { code?: string } }> }>;
}

export function makeHarness(cfgOverrides: Partial<AppConfig> = {}): Harness {
  const cfg = loadConfig({ openRouterApiKey: 'sk-or-test-123', openRouterTimeoutMs: 1500, retryBackoffMs: 20, publicBaseUrl: 'http://localhost:4000', inviteCode: undefined, ipLimits: { signup: [1000, 3_600_000], signin: [1000, 3_600_000], generate: [1000, 3_600_000] }, ...cfgOverrides });
  const calls: Harness['calls'] = [];
  const logs: string[] = [];
  let impl: FetchLike = async () => okImageResponse();
  const fetchSpy: FetchLike = (url, init) => {
    calls.push({ url, init });
    return impl(url, init);
  };
  const generator = new OpenRouterImageGenerator(cfg, fetchSpy, Date.now, (m) => logs.push(m));
  const pubsub = makePubSub();
  const published: unknown[] = [];
  const origPublish = pubsub.publish.bind(pubsub);
  pubsub.publish = ((...args: Parameters<typeof origPublish>) => {
    published.push(args[1]);
    return origPublish(...args);
  }) as typeof pubsub.publish;
  const storageDir = mkdtempSync(path.join(tmpdir(), 'r2r-gen-'));
  const app = createApp(
    { prisma, cfg, generator, pubsub, storageDir, webDistDir: '/nonexistent', publicDir: path.resolve(import.meta.dirname, '../../web/public') },
    { fontDir: path.resolve(import.meta.dirname, '../assets/fonts'), serveWeb: false },
  );
  const gql: Harness['gql'] = async (query, variables, token) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await app.request('/graphql', { method: 'POST', headers, body: JSON.stringify({ query, variables }) });
    return res.json();
  };
  return { app, calls, setFetch: (f) => (impl = f), published, logs, storageDir, gql };
}

export const newSession = () => randomUUID();

/** Drive a session to the point where it may generate: assign → expose → view → click → signup. */
export async function walkToSignup(h: Harness, opts: { sessionId?: string; force?: string; cardId?: string } = {}) {
  const sessionId = opts.sessionId ?? newSession();
  const cardId = opts.cardId ?? 'cyber-kitsune-01';
  await h.gql(`mutation($s:String!,$f:String){ assignVariant(experimentKey:"remix_card_v1", sessionId:$s, forceVariant:$f){ variant } }`, { s: sessionId, f: opts.force ?? null });
  for (const name of ['experiment_exposure', 'card_viewed', 'remix_clicked']) {
    const r = await h.gql(`mutation($i:TrackEventInput!){ trackEvent(input:$i){ deduplicated } }`, {
      i: { idempotencyKey: `${sessionId}:${name}:${cardId}`, sessionId, ocCardId: cardId, eventName: name },
    });
    if (r.errors) throw new Error(JSON.stringify(r.errors));
  }
  const s = await h.gql(`mutation($s:String!,$c:ID!){ mockSignup(sessionId:$s, handle:"tester", ocCardId:$c){ creditBalance } }`, { s: sessionId, c: cardId });
  if (s.errors) throw new Error(JSON.stringify(s.errors));
  return { sessionId, cardId };
}

export const GENERATE = `mutation($c:ID!,$s:String!,$p:String){ generateRemix(ocCardId:$c, sessionId:$s, promptOverride:$p){
  imageUrl activatedNow receipt{ charged balanceBefore balanceAfter } generation{ jobId model latencyMs costUsd } } }`;
