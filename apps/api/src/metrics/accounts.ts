import type { PrismaClient } from '@prisma/client';
import { demoConfig } from '@r2r/shared';
import type { AppConfig } from '../config';
import { growthMetrics, type DataSourceMode } from './growth';

const n = (v: unknown): number => (v === null || v === undefined ? 0 : Number(v));
const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : v ? String(v) : null);

/** $1 = data source ('all' | 'live' | 'synthetic') applied to the row's is_synthetic flag. */
const DS = (col: string) => `($1::text = 'all' OR ($1::text = 'live' AND ${col} = false) OR ($1::text = 'synthetic' AND ${col} = true))`;

export const OVERVIEW_TOTALS_SQL = `SELECT
  (SELECT COUNT(DISTINCT e.session_id) FROM funnel_event e WHERE e.event_name = 'experiment_exposure' AND ${DS('e.is_synthetic')}) AS visitors,
  (SELECT COUNT(*) FROM demo_account a WHERE ${DS('a.is_synthetic')}) AS accounts,
  (SELECT COUNT(*) FROM demo_account a WHERE a.user_id IS NOT NULL AND ${DS('a.is_synthetic')}) AS registered,
  (SELECT COUNT(DISTINCT e.session_id) FROM funnel_event e WHERE e.event_name = 'first_gen_activated' AND ${DS('e.is_synthetic')}) AS activated,
  (SELECT COUNT(*) FROM generation_job j WHERE j.status = 'succeeded' AND ${DS('j.is_synthetic')}) AS images,
  (SELECT COUNT(*) FROM oc_card c WHERE c.parent_card_id IS NOT NULL AND ${DS('c.is_synthetic')}) AS shares,
  (SELECT COUNT(*) FROM demo_account a WHERE a.referred_by_code IS NOT NULL AND ${DS('a.is_synthetic')}) AS referred_signups,
  (SELECT COALESCE(SUM(j.cost_usd), 0) FROM generation_job j WHERE ${DS('j.is_synthetic')}) AS spend_usd`;

/** One row per account (username accounts and older demo accounts), newest activity first. */
export const ACCOUNTS_SQL = `WITH gens AS (
  SELECT session_id, COUNT(*) FILTER (WHERE status = 'succeeded') AS images,
         COUNT(*) FILTER (WHERE status IN ('failed', 'timed_out', 'content_refused')) AS failed,
         COALESCE(SUM(cost_usd), 0) AS spend_usd
  FROM generation_job GROUP BY session_id
),
shares AS (
  SELECT creator_session_id AS session_id, COUNT(*) AS shares, ARRAY_AGG(referral_code) AS codes
  FROM oc_card WHERE creator_session_id IS NOT NULL GROUP BY creator_session_id
),
last_seen AS (
  SELECT session_id, MAX(created_at) AS last_event_at FROM funnel_event GROUP BY session_id
)
SELECT a.session_id, a.handle, u.username, a.user_id IS NOT NULL AS registered, a.created_at AS signed_up_at,
       a.referred_by_code, a.credit_balance, a.is_synthetic,
       COALESCE(g.images, 0) AS images, COALESCE(g.failed, 0) AS failed, COALESCE(g.spend_usd, 0) AS spend_usd,
       COALESCE(s.shares, 0) AS shares,
       (SELECT COUNT(*) FROM demo_account r WHERE s.codes IS NOT NULL AND r.referred_by_code = ANY(s.codes)) AS referred_signups,
       GREATEST(l.last_event_at, u.last_seen_at, a.created_at) AS last_active_at
FROM demo_account a
LEFT JOIN app_user u ON u.id = a.user_id
LEFT JOIN gens g ON g.session_id = a.session_id
LEFT JOIN shares s ON s.session_id = a.session_id
LEFT JOIN last_seen l ON l.session_id = a.session_id
WHERE ${DS('a.is_synthetic')}
  AND ($2::text IS NULL OR a.handle ILIKE '%' || $2::text || '%')
ORDER BY a.user_id IS NULL, last_active_at DESC NULLS LAST
LIMIT $3`;

type AccountRow = {
  session_id: string; handle: string; username: string | null; registered: boolean; signed_up_at: Date; referred_by_code: string | null;
  credit_balance: number; is_synthetic: boolean; images: bigint; failed: bigint; spend_usd: unknown; shares: bigint; referred_signups: bigint; last_active_at: Date | null;
};

const accountOut = (r: AccountRow) => ({
  handle: r.handle,
  username: r.username,
  registered: r.registered,
  isSynthetic: r.is_synthetic,
  signedUpAt: iso(r.signed_up_at)!,
  lastActiveAt: iso(r.last_active_at),
  referredByCode: r.referred_by_code,
  creditBalance: r.credit_balance,
  images: n(r.images),
  failedGenerations: n(r.failed),
  spendUsd: n(r.spend_usd),
  shares: n(r.shares),
  referredSignups: n(r.referred_signups),
});

export async function overviewMetrics(prisma: PrismaClient, cfg: AppConfig, mode: DataSourceMode) {
  const [t] = await prisma.$queryRawUnsafe<Array<Record<string, unknown>>>(OVERVIEW_TOTALS_SQL, mode);
  const g = await growthMetrics(prisma, cfg, demoConfig.experimentKey, mode, demoConfig.attributionWindowDaysDefault);
  const [c, v] = g.funnel;
  const a = g.activation;
  const lift = a.absoluteDiff * 100;
  const verdict =
    c!.exposed + v!.exposed === 0 ? 'No visitors yet.'
    : a.isSignificant
      ? `The remix card ${lift >= 0 ? 'beats' : 'loses to'} the static page by ${Math.abs(lift).toFixed(1)} points on activation, and that difference is statistically significant.`
      : `The remix card is ${lift >= 0 ? 'ahead' : 'behind'} by ${Math.abs(lift).toFixed(1)} points on activation, but there isn't enough data yet to call it (p = ${a.pValue.toFixed(2)}).`;
  return {
    visitors: n(t?.visitors),
    accounts: n(t?.accounts),
    registeredAccounts: n(t?.registered),
    activated: n(t?.activated),
    imagesGenerated: n(t?.images),
    sharedRemixes: n(t?.shares),
    referredSignups: n(t?.referred_signups),
    spendUsd: n(t?.spend_usd),
    kFactor: g.kFactorOverall.kFactor,
    verdict,
    isSignificant: a.isSignificant,
    variants: g.funnel.map((f) => ({
      variant: f.variant,
      label: f.variant === demoConfig.variants.control ? 'Static page' : 'Remix card',
      visitors: f.exposed,
      clicked: f.remixed,
      signedUp: f.signedUp,
      activated: f.activated,
      signupRate: f.exposed ? f.signedUp / f.exposed : 0,
      activationRate: f.exposed ? f.activated / f.exposed : 0,
    })),
    dataSource: g.dataSource,
  };
}

export async function accountList(prisma: PrismaClient, mode: DataSourceMode, search: string | null, limit: number) {
  const rows = await prisma.$queryRawUnsafe<AccountRow[]>(ACCOUNTS_SQL, mode, search?.trim() || null, Math.min(Math.max(limit, 1), 500));
  return rows.map(accountOut);
}

export async function accountDetail(prisma: PrismaClient, handle: string) {
  const acct = await prisma.demoAccount.findFirst({ where: { handle }, orderBy: [{ userId: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }] });
  if (!acct) return null;
  const [row] = await prisma.$queryRawUnsafe<AccountRow[]>(ACCOUNTS_SQL.replace('WHERE (', 'WHERE a.session_id = $4 AND ('), 'all', null, 1, acct.sessionId);
  const [cards, events] = await Promise.all([
    prisma.ocCard.findMany({ where: { creatorSessionId: acct.sessionId }, orderBy: { createdAt: 'desc' } }),
    prisma.funnelEvent.findMany({ where: { sessionId: acct.sessionId }, orderBy: { createdAt: 'desc' }, take: 30 }),
  ]);
  return { account: row ? accountOut(row) : null, cards, events };
}
