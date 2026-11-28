/**
 * Guardrails + generation cost per arm, over exposed non-forced sessions.
 * "Provider calls" are jobs that actually reached OpenRouter
 * (succeeded / failed / timed_out / content_refused). Caps and rate limits never call it.
 * $1 experiment key, $2 data source, $3 window days
 */
export const GUARDRAILS_SQL = `WITH exposed AS (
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
),
jobs AS (
  SELECT j.*, x.variant AS arm,
         j.status IN ('succeeded','failed','timed_out','content_refused') AS called_provider,
         COUNT(*) OVER (PARTITION BY j.session_id ORDER BY j.created_at
                        RANGE BETWEEN INTERVAL '10 minutes' PRECEDING AND CURRENT ROW) AS jobs_in_10m
  FROM generation_job j
  JOIN exposed x ON x.session_id = j.session_id
),
per_arm_jobs AS (
  SELECT arm AS variant,
         COUNT(*) FILTER (WHERE called_provider)                                    AS attempts,
         COUNT(*) FILTER (WHERE status = 'succeeded')                               AS succeeded,
         COUNT(*) FILTER (WHERE status IN ('failed','timed_out','content_refused')) AS errored,
         COALESCE(SUM(cost_usd), 0)                                                 AS total_cost_usd,
         COUNT(cost_usd) FILTER (WHERE status = 'succeeded')                        AS costed_successes,
         AVG(cost_usd) FILTER (WHERE status = 'succeeded')                          AS avg_cost_usd,
         percentile_cont(0.95) WITHIN GROUP (ORDER BY cost_usd)
           FILTER (WHERE status = 'succeeded' AND cost_usd IS NOT NULL)              AS p95_cost_usd,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)
           FILTER (WHERE called_provider AND latency_ms IS NOT NULL)                 AS latency_p50_ms,
         percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)
           FILTER (WHERE called_provider AND latency_ms IS NOT NULL)                 AS latency_p95_ms,
         COALESCE(SUM(credits_charged), 0)                                          AS credits_burned,
         COUNT(DISTINCT session_id) FILTER (WHERE status = 'rate_limited')          AS rate_limited_sessions,
         COUNT(DISTINCT session_id) FILTER (WHERE jobs_in_10m > 10)                 AS spam_sessions,
         COUNT(DISTINCT session_id) FILTER (WHERE status IN ('failed','timed_out','content_refused')) AS sessions_with_failure,
         COUNT(DISTINCT session_id) FILTER (WHERE called_provider)                  AS generating_sessions
  FROM jobs
  GROUP BY arm
),
per_arm AS (
  SELECT x.variant,
         COUNT(*) AS exposed,
         COUNT(a.activated_at) FILTER (WHERE a.activated_at >= x.exposed_at
                                         AND a.activated_at <= x.exposed_at + make_interval(days => $3::int)) AS activated,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (a.activated_at - x.exposed_at)))
           FILTER (WHERE a.activated_at >= x.exposed_at) AS median_seconds_to_activation
  FROM exposed x
  LEFT JOIN act a USING (session_id)
  GROUP BY x.variant
)
SELECT p.variant, p.exposed, p.activated, p.median_seconds_to_activation,
       COALESCE(j.attempts, 0) AS attempts, COALESCE(j.succeeded, 0) AS succeeded,
       COALESCE(j.errored, 0) AS errored, COALESCE(j.total_cost_usd, 0) AS total_cost_usd,
       COALESCE(j.costed_successes, 0) AS costed_successes,
       j.avg_cost_usd, j.p95_cost_usd, j.latency_p50_ms, j.latency_p95_ms,
       COALESCE(j.credits_burned, 0) AS credits_burned,
       COALESCE(j.rate_limited_sessions, 0) AS rate_limited_sessions,
       COALESCE(j.spam_sessions, 0) AS spam_sessions,
       COALESCE(j.sessions_with_failure, 0) AS sessions_with_failure,
       COALESCE(j.generating_sessions, 0) AS generating_sessions
FROM per_arm p
LEFT JOIN per_arm_jobs j USING (variant)
ORDER BY p.variant;`;

/** Real money only: live (non-synthetic) spend across every session, forced included. */
export const GLOBAL_SPEND_SQL = `SELECT COALESCE(SUM(cost_usd), 0) AS spent_usd
FROM generation_job
WHERE is_synthetic = false;`;
