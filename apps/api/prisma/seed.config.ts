/**
 * Underlying step probabilities for SYNTHETIC sessions. The observed results come from
 * random draws (seeded PRNG), so the lift you see is NOT hard-coded and will differ from
 * these inputs. Change these to explore how the dashboard reacts.
 */
export const seedConfig = {
  prngSeed: 42,
  sessions: Number(process.env.SEED_SESSIONS ?? 400),
  days: 14,
  steps: {
    control_static: { view: 0.97, remix: 0.18, signup: 0.55, activate: 0.42, share: 0.25 },
    variant_remix_card: { view: 0.97, remix: 0.3, signup: 0.6, activate: 0.48, share: 0.35 },
  },
  /** Probability a synthetic signup arrives through a previously shared remix card. */
  referredSignupRate: 0.25,
  generationFailureRate: 0.06,
  /** Synthetic cost/latency for seeded generation_job rows (fictional, flagged is_synthetic). */
  syntheticCostUsd: { min: 0.006, max: 0.012 },
  syntheticLatencyMs: { min: 3500, max: 14000 },
  spamSessions: 2,
} as const;
