import type { PrismaClient } from '@prisma/client';
import { demoConfig } from '@r2r/shared';
import type { AppConfig } from '../config';
import { DATA_SOURCE_SQL, EXCLUDED_FORCED_SQL, FUNNEL_SQL, LIFT_BY_DAY_SQL } from './funnel.sql';
import { GLOBAL_SPEND_SQL, GUARDRAILS_SQL } from './guardrails.sql';
import { KFACTOR_SQL } from './kFactor.sql';
import { kFactor } from './kFactor';
import { srmCheck, twoProportionTest } from './stats';

export type DataSourceMode = 'all' | 'live' | 'synthetic';

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const nOrNull = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const rate = (a: number, b: number) => (b > 0 ? a / b : 0);

/** Records every SQL string executed so `sql`/`queries` are exactly what ran. */
export class SqlRecorder {
  executed: Array<{ name: string; sql: string }> = [];
  constructor(private prisma: PrismaClient) {}
  async run<T>(name: string, sql: string, ...params: unknown[]): Promise<T[]> {
    this.executed.push({ name, sql });
    return this.prisma.$queryRawUnsafe<T[]>(sql, ...params);
  }
}

/** Guardrail flag: variant worse than control by more than thresholdPct (relative). */
const GUARDRAIL_THRESHOLD_PCT = 20;

export async function growthMetrics(prisma: PrismaClient, cfg: AppConfig, experimentKey: string, mode: DataSourceMode, windowDays: number) {
  if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 90) throw new Error('attributionWindowDays must be 1–90');
  const rec = new SqlRecorder(prisma);
  const params = [experimentKey, mode, windowDays] as const;

  type FunnelRow = { variant: string; exposed: bigint; viewed: bigint; remixed: bigint; signed_up: bigint; activated: bigint; invites_sent: bigint | string };
  const funnelRows = await rec.run<FunnelRow>('funnel', FUNNEL_SQL, ...params);
  const liftRows = await rec.run<{ day: string; variant: string; exposed: bigint; activated: bigint }>('lift_by_day', LIFT_BY_DAY_SQL, ...params);
  const kRows = await rec.run<{ variant: string; invites_sent: bigint; referred_signups: bigint }>('k_factor', KFACTOR_SQL, ...params);
  const gRows = await rec.run<Record<string, unknown> & { variant: string }>('guardrails_and_cost', GUARDRAILS_SQL, ...params);
  const forcedRows = await rec.run<{ excluded: bigint }>('excluded_forced', EXCLUDED_FORCED_SQL, experimentKey);
  const dsRows = await rec.run<{ is_synthetic: boolean; sessions: bigint }>('data_source', DATA_SOURCE_SQL, experimentKey, mode);
  const spendRows = await rec.run<{ spent_usd: unknown }>('global_spend', GLOBAL_SPEND_SQL);

  const { control, treatment } = demoConfig.variants;
  const byVariant = (v: string) => funnelRows.find((r) => r.variant === v);
  const funnel = [control, treatment].map((v) => {
    const r = byVariant(v);
    const exposed = n(r?.exposed), viewed = n(r?.viewed), remixed = n(r?.remixed), signedUp = n(r?.signed_up), activated = n(r?.activated);
    return {
      variant: v, exposed, viewed, remixed, signedUp, activated, invitesSent: n(r?.invites_sent),
      exposureToRemixRate: rate(remixed, exposed),
      exposureToActivationRate: rate(activated, exposed),
      viewToRemixRate: rate(remixed, viewed),
      remixToSignupRate: rate(signedUp, remixed),
      signupToActivationRate: rate(activated, signedUp),
    };
  });
  const [c, t] = funnel as [(typeof funnel)[0], (typeof funnel)[0]];
  const z = twoProportionTest(c.activated, c.exposed, t.activated, t.exposed, demoConfig.targetAbsoluteLift);
  const activation = {
    controlRate: z.p1, variantRate: z.p2, absoluteDiff: z.absoluteDiff, relativeLift: z.relativeLift,
    ci95Low: z.ci95Low, ci95High: z.ci95High, zScore: z.zScore, pValue: z.pValue, isSignificant: z.isSignificant,
    minSampleWarning: z.minSampleWarning, requiredSessionsPerArm: z.requiredSessionsPerArm, targetAbsoluteLift: demoConfig.targetAbsoluteLift,
  };
  const srm = srmCheck(c.exposed, t.exposed, demoConfig.splitPercentControl / 100);

  const kBlocks = [control, treatment].map((v) => {
    const k = kRows.find((r) => r.variant === v);
    const f = funnel.find((x) => x.variant === v)!;
    return { variant: v, ...kFactor(f.activated, n(k?.invites_sent), n(k?.referred_signups)) };
  });
  const kOverall = { variant: 'overall', ...kFactor(c.activated + t.activated, kBlocks.reduce((s, b) => s + b.invitesSent, 0), kBlocks.reduce((s, b) => s + b.referredSignups, 0)) };

  const globalSpendUsd = n(spendRows[0]?.spent_usd);
  const globalBudgetRemainingUsd = Math.max(0, cfg.globalBudgetUsd - globalSpendUsd);

  const guardrails = [control, treatment].map((v) => {
    const g = gRows.find((r) => r.variant === v) ?? ({} as Record<string, unknown>);
    const exposed = n(g.exposed), activated = n(g.activated), attempts = n(g.attempts), generating = n(g.generating_sessions);
    return {
      variant: v,
      avgCreditsPerActivated: activated > 0 ? n(g.credits_burned) / activated : null,
      costPerActivatedSessionUsd: activated > 0 ? n(g.total_cost_usd) / activated : null,
      generationErrorRate: attempts > 0 ? n(g.errored) / attempts : null,
      latencyP50Ms: nOrNull(g.latency_p50_ms),
      latencyP95Ms: nOrNull(g.latency_p95_ms),
      rateLimitedSessionShare: rate(n(g.rate_limited_sessions), exposed),
      spamSessions: n(g.spam_sessions),
      generationFailedSessionRate: generating > 0 ? n(g.sessions_with_failure) / generating : null,
      medianSecondsToActivation: nOrNull(g.median_seconds_to_activation),
    };
  });
  const generationCost = [control, treatment].map((v) => {
    const g = gRows.find((r) => r.variant === v) ?? ({} as Record<string, unknown>);
    const activated = n(g.activated), attempts = n(g.attempts), succeeded = n(g.succeeded);
    return {
      variant: v, attempts, succeeded,
      totalCostUsd: n(g.total_cost_usd),
      avgCostPerGeneration: nOrNull(g.avg_cost_usd),
      p95CostPerGeneration: nOrNull(g.p95_cost_usd),
      costPerActivatedSession: activated > 0 ? n(g.total_cost_usd) / activated : null,
      errorRate: attempts > 0 ? n(g.errored) / attempts : null,
      latencyP50Ms: nOrNull(g.latency_p50_ms),
      latencyP95Ms: nOrNull(g.latency_p95_ms),
      successesWithUnknownCost: succeeded - n(g.costed_successes),
    };
  });

  // Higher is worse for all of these.
  const flagMetrics: Array<[string, keyof (typeof guardrails)[0]]> = [
    ['Credits per activated session', 'avgCreditsPerActivated'],
    ['Real cost per activated session (USD)', 'costPerActivatedSessionUsd'],
    ['Generation error rate', 'generationErrorRate'],
    ['Rate-limited session share', 'rateLimitedSessionShare'],
    ['Possible spam sessions', 'spamSessions'],
    ['Latency p95 (ms)', 'latencyP95Ms'],
  ];
  const [gc, gt] = guardrails as [(typeof guardrails)[0], (typeof guardrails)[0]];
  const guardrailFlags = flagMetrics.map(([metric, key]) => {
    const cv = gc[key] as number | null, tv = gt[key] as number | null;
    const isWorse = cv !== null && tv !== null && (cv === 0 ? tv > 0 : (tv - cv) / cv > GUARDRAIL_THRESHOLD_PCT / 100);
    return { metric, controlValue: cv, variantValue: tv, thresholdPct: GUARDRAIL_THRESHOLD_PCT, isWorse };
  });

  const days = [...new Set(liftRows.map((r) => r.day))].sort();
  const liftByDay = days.map((day) => {
    const cr = liftRows.find((r) => r.day === day && r.variant === control);
    const tr = liftRows.find((r) => r.day === day && r.variant === treatment);
    return { day, controlExposed: n(cr?.exposed), controlActivated: n(cr?.activated), variantExposed: n(tr?.exposed), variantActivated: n(tr?.activated) };
  });

  const syntheticSessions = n(dsRows.find((r) => r.is_synthetic)?.sessions);
  const liveSessions = n(dsRows.find((r) => !r.is_synthetic)?.sessions);
  const label = syntheticSessions && liveSessions ? 'mixed' : syntheticSessions ? 'synthetic' : liveSessions ? 'live' : 'empty';

  return {
    experimentKey, attributionWindowDays: windowDays, funnel, activation, srm,
    kFactor: kBlocks, kFactorOverall: kOverall, guardrails, guardrailFlags, generationCost,
    globalSpendUsd, globalBudgetUsd: cfg.globalBudgetUsd, globalBudgetRemainingUsd, liftByDay,
    dataSource: { label, syntheticSessions, liveSessions },
    excludedForcedSessions: n(forcedRows[0]?.excluded),
    sql: rec.executed.find((q) => q.name === 'funnel')!.sql,
    queries: rec.executed,
  };
}
