/**
 * Invites and referred signups per sharer arm.
 * A referred signup = a demo_account whose referred_by_code belongs to a card created
 * by shareRemix (parent_card_id IS NOT NULL), signing up within $3 days of that card.
 * $1 experiment key, $2 data source, $3 window days
 */
export const KFACTOR_SQL = `WITH arm AS (
  SELECT a.session_id, a.variant
  FROM experiment_assignment a
  WHERE a.experiment_key = $1
    AND a.is_forced = false
    AND (   $2::text = 'all'
         OR ($2::text = 'live'      AND a.is_synthetic = false)
         OR ($2::text = 'synthetic' AND a.is_synthetic = true))
),
shares AS (
  SELECT x.variant, COUNT(*) AS invites_sent
  FROM funnel_event e
  JOIN arm x ON x.session_id = e.session_id
  WHERE e.experiment_key = $1 AND e.event_name = 'remix_shared'
  GROUP BY x.variant
),
referred AS (
  SELECT x.variant, COUNT(DISTINCT d.session_id) AS referred_signups
  FROM oc_card c
  JOIN arm x ON x.session_id = c.creator_session_id
  JOIN demo_account d ON d.referred_by_code = c.referral_code
  WHERE c.parent_card_id IS NOT NULL
    AND d.created_at >= c.created_at
    AND d.created_at <= c.created_at + make_interval(days => $3::int)
  GROUP BY x.variant
)
SELECT v.variant,
       COALESCE(s.invites_sent, 0)     AS invites_sent,
       COALESCE(r.referred_signups, 0) AS referred_signups
FROM (SELECT DISTINCT variant FROM arm) v
LEFT JOIN shares s USING (variant)
LEFT JOIN referred r USING (variant)
ORDER BY v.variant;`;
