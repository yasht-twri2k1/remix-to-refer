import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { GENERATE, makeHarness, okImageResponse, prisma, resetDb, walkToSignup } from './helpers';

beforeEach(resetDb);

type GenResult = {
  generateRemix: { imageUrl: string; activatedNow: boolean; receipt: { charged: number; balanceBefore: number; balanceAfter: number }; generation: { jobId: string; costUsd: number | null; model: string } };
};
const codeOf = (r: { errors?: Array<{ extensions?: { code?: string } }> }) => r.errors?.[0]?.extensions?.code;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('generateRemix with a mocked OpenRouter', () => {
  it('missing key → GENERATION_UNAVAILABLE, no network call', async () => {
    const h = makeHarness({ openRouterApiKey: undefined });
    const { sessionId } = await walkToSignup(h);
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(codeOf(r)).toBe('GENERATION_UNAVAILABLE');
    expect(r.errors?.[0]?.message).toMatch(/isn't configured/);
    expect(h.calls.length).toBe(0);
  });

  it('success → image saved, job succeeded with mocked cost, credits deducted once, activation logged once', async () => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => okImageResponse(0.0081));
    const r = await h.gql<GenResult>(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(r.errors).toBeUndefined();
    const g = r.data!.generateRemix;
    expect(g.generation.costUsd).toBeCloseTo(0.0081, 6);
    expect(g.receipt.charged).toBe(450);
    expect(g.receipt.balanceAfter).toBe(g.receipt.balanceBefore - 450);
    expect(g.activatedNow).toBe(true);
    const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: g.generation.jobId } });
    expect(job.status).toBe('succeeded');
    expect(Number(job.costUsd)).toBeCloseTo(0.0081, 6);
    expect(existsSync(path.join(h.storageDir, job.imagePath!))).toBe(true);
    expect(g.imageUrl).toBe(`/generated/${job.imagePath}`);
    const img = await h.app.request(g.imageUrl);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/png');

    // Request shape sent to OpenRouter
    const call = h.calls.find((c) => c.url.endsWith('/images'))!;
    const body = JSON.parse(String(call.init!.body));
    expect(body).toMatchObject({ model: 'black-forest-labs/flux-3-image-klein', aspect_ratio: '1:1' });
    expect(body.prompt).toMatch(/anime illustration, clean line art, cel shading/);
    expect(body.prompt).toMatch(/Avoid: /);
    expect(body.user).toMatch(/^[0-9a-f]{32}$/);
    expect(body.user).not.toContain(sessionId);

    // second success: charged again, but no second activation
    const r2 = await h.gql<GenResult>(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(r2.data!.generateRemix.activatedNow).toBe(false);
    expect(await prisma.funnelEvent.count({ where: { sessionId, eventName: 'first_gen_activated' } })).toBe(1);
  });

  it('missing usage.cost → stored as null (shown as unknown), not guessed', async () => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => okImageResponse(null));
    const r = await h.gql<GenResult>(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(r.data!.generateRemix.generation.costUsd).toBeNull();
    const job = await prisma.generationJob.findFirstOrThrow({ where: { sessionId } });
    expect(job.costUsd).toBeNull();
  });

  it('hanging provider → aborts at timeout, job timed_out, GENERATION_TIMEOUT, no credits, no activation', async () => {
    const h = makeHarness({ openRouterTimeoutMs: 300 });
    const { sessionId } = await walkToSignup(h);
    h.setFetch((_u, init) => new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
    const before = await prisma.demoAccount.findUniqueOrThrow({ where: { sessionId } });
    const t0 = Date.now();
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(codeOf(r)).toBe('GENERATION_TIMEOUT');
    const job = await prisma.generationJob.findFirstOrThrow({ where: { sessionId } });
    expect(job.status).toBe('timed_out');
    expect((await prisma.demoAccount.findUniqueOrThrow({ where: { sessionId } })).creditBalance).toBe(before.creditBalance);
    expect(await prisma.funnelEvent.count({ where: { sessionId, eventName: 'first_gen_activated' } })).toBe(0);
    expect(await prisma.funnelEvent.count({ where: { sessionId, eventName: 'generation_failed' } })).toBe(1);
    expect(readdirSync(h.storageDir).length).toBe(0);
  });

  it.each([
    [429, 'PROVIDER_ERROR', 'rate_limited_429', 2],
    [500, 'PROVIDER_ERROR', 'server_500', 2],
    [401, 'GENERATION_UNAVAILABLE', 'auth_401', 1],
    [402, 'GENERATION_UNAVAILABLE', 'out_of_credit_402', 1],
  ])('HTTP %i → %s, errorCode %s, %i call(s)', async (status, code, errorCode, expectedCalls) => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => json(status, { error: { message: 'nope' } }));
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(codeOf(r)).toBe(code);
    expect(h.calls.filter((c) => c.url.endsWith('/images')).length).toBe(expectedCalls);
    const job = await prisma.generationJob.findFirstOrThrow({ where: { sessionId }, orderBy: { createdAt: 'desc' } });
    expect(job.status).toBe('failed');
    expect(job.errorCode).toBe(errorCode);
    expect((await prisma.demoAccount.findUniqueOrThrow({ where: { sessionId } })).creditBalance).toBe(50_000);
  });

  it('401 trips the circuit breaker: next call fails fast without a network call', async () => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => json(401, { error: { message: 'bad key' } }));
    await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    const callsAfterFirst = h.calls.length;
    h.setFetch(async () => okImageResponse());
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(codeOf(r)).toBe('GENERATION_UNAVAILABLE');
    expect(r.errors?.[0]?.message).toMatch(/paused/);
    expect(h.calls.length).toBe(callsAfterFirst);
  });

  it('3 consecutive failures open the breaker', async () => {
    const h = makeHarness({ maxGenerationsPerSession: 50 });
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => json(400, { error: { message: 'bad request' } }));
    for (let i = 0; i < 3; i++) expect(codeOf(await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId }))).toBe('PROVIDER_ERROR');
    const n = h.calls.length;
    expect(codeOf(await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId }))).toBe('GENERATION_UNAVAILABLE');
    expect(h.calls.length).toBe(n);
  });

  it('provider refusal → CONTENT_REFUSED, job content_refused', async () => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => json(400, { error: { message: 'Request blocked by content policy / safety system' } }));
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(codeOf(r)).toBe('CONTENT_REFUSED');
    expect((await prisma.generationJob.findFirstOrThrow({ where: { sessionId } })).status).toBe('content_refused');
  });

  it('server blocklist refuses without calling the provider', async () => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId, p: 'nsfw portrait' });
    expect(codeOf(r)).toBe('CONTENT_REFUSED');
    expect(h.calls.length).toBe(0);
    expect(await prisma.funnelEvent.count({ where: { sessionId, eventName: 'generation_failed' } })).toBe(1);
  });

  it('per-session cap → SESSION_CAP_REACHED and job logged blocked_by_cap', async () => {
    const h = makeHarness({ maxGenerationsPerSession: 3 });
    const { sessionId } = await walkToSignup(h);
    for (let i = 0; i < 3; i++) expect((await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId })).errors).toBeUndefined();
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(codeOf(r)).toBe('SESSION_CAP_REACHED');
    expect(await prisma.generationJob.count({ where: { sessionId, status: 'blocked_by_cap' } })).toBe(1);
    expect(h.calls.filter((c) => c.url.endsWith('/images')).length).toBe(3);
  });

  it('per-session spend cap uses real cost', async () => {
    const h = makeHarness({ maxGenerationsPerSession: 10, maxSessionSpendUsd: 0.1 });
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => okImageResponse(0.06));
    await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId }); // spent 0.12 now
    expect(codeOf(await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId }))).toBe('SESSION_CAP_REACHED');
  });

  it('two parallel calls at the cap boundary cannot both succeed', async () => {
    const h = makeHarness({ maxGenerationsPerSession: 1 });
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => {
      await new Promise((r) => setTimeout(r, 150));
      return okImageResponse();
    });
    const [a, b] = await Promise.all([h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId }), h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId })]);
    const ok = [a, b].filter((r) => !r.errors).length;
    expect(ok).toBe(1);
    expect(['GENERATION_IN_PROGRESS', 'SESSION_CAP_REACHED']).toContain(codeOf(a.errors ? a : b));
    expect(await prisma.generationJob.count({ where: { sessionId, status: 'succeeded' } })).toBe(1);
  });

  it('global budget → every session gets GLOBAL_BUDGET_REACHED', async () => {
    const h = makeHarness({ globalBudgetUsd: 0.05, maxSessionSpendUsd: 10 });
    const s1 = await walkToSignup(h);
    h.setFetch(async () => okImageResponse(0.05));
    expect((await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: s1.sessionId })).errors).toBeUndefined();
    const s2 = await walkToSignup(h);
    expect(codeOf(await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: s2.sessionId }))).toBe('GLOBAL_BUDGET_REACHED');
  });

  it('synthetic seed spend does not count toward the real global budget', async () => {
    const h = makeHarness({ globalBudgetUsd: 0.05 });
    await prisma.generationJob.create({ data: { sessionId: 'syn-x', ocCardId: 'cyber-kitsune-01', variant: 'control_static', isSynthetic: true, model: 'synthetic', status: 'succeeded', promptHash: 'x', costUsd: 5 } });
    const { sessionId } = await walkToSignup(h);
    expect((await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId })).errors).toBeUndefined();
  });

  it('credits: fails cleanly when the balance is too low, without calling the provider', async () => {
    const h = makeHarness();
    const { sessionId } = await walkToSignup(h);
    await prisma.demoAccount.update({ where: { sessionId }, data: { creditBalance: 100 } });
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(codeOf(r)).toBe('INSUFFICIENT_CREDITS');
    expect(h.calls.length).toBe(0);
    expect((await prisma.demoAccount.findUniqueOrThrow({ where: { sessionId } })).creditBalance).toBe(100);
  });

  it('rate limit: the 6th generation inside a minute is rejected and shows in guardrails', async () => {
    const h = makeHarness({ maxGenerationsPerSession: 100, maxSessionSpendUsd: 100, globalBudgetUsd: 100 });
    const { sessionId } = await walkToSignup(h);
    for (let i = 0; i < 5; i++) expect((await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId })).errors).toBeUndefined();
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(codeOf(r)).toBe('RATE_LIMITED');
    const m = await h.gql<{ growthMetrics: { guardrails: Array<{ rateLimitedSessionShare: number }> } }>(
      `{ growthMetrics(experimentKey:"remix_card_v1"){ guardrails{ rateLimitedSessionShare } } }`,
    );
    expect(m.data!.growthMetrics.guardrails.some((g) => g.rateLimitedSessionShare === 1)).toBe(true);
  });

  it('never leaks the key: not in GraphQL errors, not in logs', async () => {
    const h = makeHarness({ openRouterApiKey: 'sk-or-test-123' });
    const { sessionId } = await walkToSignup(h);
    h.setFetch(async () => json(401, { error: { message: 'Invalid key sk-or-test-123' } }));
    const r = await h.gql(GENERATE, { c: 'cyber-kitsune-01', s: sessionId });
    expect(JSON.stringify(r)).not.toContain('sk-or-test-123');
    expect(h.logs.join('\n')).not.toContain('sk-or-test-123');
    const lim = await h.gql(`query($s:String!){ generationLimits(sessionId:$s){ configured unavailableReason model } }`, { s: sessionId });
    expect(JSON.stringify(lim)).not.toContain('sk-or-test-123');
    // and it is sent only in the Authorization header
    expect((h.calls[0]!.init!.headers as Record<string, string>).Authorization).toBe('Bearer sk-or-test-123');
  });

  it('boot model check: missing model disables generation', async () => {
    const { OpenRouterImageGenerator } = await import('../src/generation/openRouter');
    const { loadConfig } = await import('../src/config');
    const gen = new OpenRouterImageGenerator(loadConfig({ openRouterApiKey: 'sk-or-test-123' }), async () => json(200, { data: [{ id: 'someone/else', architecture: { output_modalities: ['image'] } }] }), Date.now, () => {});
    await gen.checkModel();
    expect(gen.unavailableReason()).toMatch(/isn't in OpenRouter's catalogue/);
  });
});
