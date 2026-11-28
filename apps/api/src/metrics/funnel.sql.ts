/**
 * Single source of truth for the funnel query. growthMetrics executes this exact
 * constant with $queryRawUnsafe(FUNNEL_SQL, experimentKey, dataSource, windowDays)
 * and returns the same constant as `sql`, so the SQL shown in the drawer is the SQL that ran.
 *
 * $1 experiment key, $2 data source ('all' | 'live' | 'synthetic'), $3 attribution window (days)
 */
export const FUNNEL_SQL = `WITH exposed AS (
  SELECT a.session_id, a.variant, MIN(e.created_at) AS exposed_at
  FROM experiment_assignment a
  JOIN funnel_event e
    ON e.session_id = a.session_id
   AND e.experiment_key = a.experiment_key
   AND e.event_name = 'experiment_exposure'
  WHERE a.experiment_key = $1
    AND a.is_forced = false
    AND (   $2::text = 'all'
         OR ($2::text = 'live'      AND a.is_synthetic = false)
         OR ($2::text = 'synthetic' AND a.is_synthetic = true))
  GROUP BY a.session_id, a.variant
),
firsts AS (
  SELECT e.session_id,
         MIN(e.created_at) FILTER (WHERE e.event_name = 'card_viewed')         AS viewed_at,
         MIN(e.created_at) FILTER (WHERE e.event_name = 'remix_clicked')       AS remix_at,
         MIN(e.created_at) FILTER (WHERE e.event_name = 'signup_attributed')   AS signup_at,
         MIN(e.created_at) FILTER (WHERE e.event_name = 'first_gen_activated') AS activated_at,
         COUNT(*)          FILTER (WHERE e.event_name = 'remix_shared')        AS shares
  FROM funnel_event e
  WHERE e.experiment_key = $1
  GROUP BY e.session_id
)
SELECT x.variant,
       COUNT(*)                                                         AS exposed,
       COUNT(*) FILTER (WHERE f.viewed_at IS NOT NULL)                  AS viewed,
       COUNT(*) FILTER (WHERE f.remix_at  >= x.exposed_at)              AS remixed,
       COUNT(*) FILTER (WHERE f.signup_at >= f.remix_at
                          AND f.remix_at  >= x.exposed_at
                          AND f.signup_at <= x.exposed_at + make_interval(days => $3::int)) AS signed_up,
       COUNT(*) FILTER (WHERE f.activated_at >= f.signup_at
                          AND f.signup_at >= f.remix_at
                          AND f.remix_at  >= x.exposed_at
                          AND f.signup_at <= x.exposed_at + make_interval(days => $3::int)) AS activated,
       COALESCE(SUM(f.shares), 0)                                       AS invites_sent
FROM exposed x
LEFT JOIN firsts f USING (session_id)
GROUP BY x.variant
ORDER BY x.variant;`;

/** Same exposed-session definition, bucketed by exposure day (novelty-effect view). */
export const LIFT_BY_DAY_SQL = `WITH exposed AS (
  SELECT a.session_id, a.variant, MIN(e.created_at) AS exposed_at
  FROM experiment_assignment a
  JOIN funnel_event e
    ON e.session_id = a.session_id
   AND e.experiment_key = a.experiment_key
   AND e.event_name = 'experiment_exposure'
  WHERE a.experiment_key = $1
    AND a.is_forced = false
    AND (   $2::text = 'all'
         OR ($2::text = 'live'      AND a.is_synthetic = false)
         OR ($2::text = 'synthetic' AND a.is_synthetic = true))
  GROUP BY a.session_id, a.variant
),
act AS (
  SELECT session_id, MIN(created_at) AS activated_at
  FROM funnel_event
  WHERE experiment_key = $1 AND event_name = 'first_gen_activated'
  GROUP BY session_id
)
SELECT to_char(date_trunc('day', x.exposed_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS day,
       x.variant,
       COUNT(*) AS exposed,
       COUNT(*) FILTER (WHERE a.activated_at >= x.exposed_at
                          AND a.activated_at <= x.exposed_at + make_interval(days => $3::int)) AS activated
FROM exposed x
LEFT JOIN act a USING (session_id)
GROUP BY 1, 2
ORDER BY 1, 2;`;

/** Forced sessions that were exposed: shown so the reviewer can see the exclusion working. */
export const EXCLUDED_FORCED_SQL = `SELECT COUNT(DISTINCT a.session_id) AS excluded
FROM experiment_assignment a
JOIN funnel_event e
  ON e.session_id = a.session_id
 AND e.experiment_key = a.experiment_key
 AND e.event_name = 'experiment_exposure'
WHERE a.experiment_key = $1 AND a.is_forced = true;`;

/** Exposed, non-forced sessions split by synthetic flag (for the dataSource label). */
export const DATA_SOURCE_SQL = `SELECT a.is_synthetic, COUNT(DISTINCT a.session_id) AS sessions
FROM experiment_assignment a
JOIN funnel_event e
  ON e.session_id = a.session_id
 AND e.experiment_key = a.experiment_key
 AND e.event_name = 'experiment_exposure'
WHERE a.experiment_key = $1 AND a.is_forced = false
  AND (   $2::text = 'all'
       OR ($2::text = 'live'      AND a.is_synthetic = false)
       OR ($2::text = 'synthetic' AND a.is_synthetic = true))
GROUP BY a.is_synthetic;`;
