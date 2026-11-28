function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
}

export interface AppConfig {
  port: number;
  publicBaseUrl: string;
  openRouterApiKey: string | undefined;
  openRouterBaseUrl: string;
  openRouterImageModel: string;
  openRouterTimeoutMs: number;
  maxGenerationsPerSession: number;
  maxSessionSpendUsd: number;
  globalBudgetUsd: number;
  rateLimitPerMinute: number;
  /** When set, signUp requires this code (hand it only to people you invite). */
  inviteCode: string | undefined;
  /** Trust X-Forwarded-For for the client IP (true behind Render or another proxy). */
  trustProxy: boolean;
  /** Per-IP limits: [max requests, window in ms]. */
  ipLimits: { signup: [number, number]; signin: [number, number]; generate: [number, number] };
  promptMaxChars: number;
  retryBackoffMs: number;
  circuitOpenMs: number;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  return {
    port: num('PORT', 4000),
    publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? 'http://localhost:4000').replace(/\/$/, ''),
    openRouterApiKey: key ? key : undefined,
    // Overridable only so the Playwright run can point at a local stub server.
    openRouterBaseUrl: (process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').replace(/\/$/, ''),
    openRouterImageModel: process.env.OPENROUTER_IMAGE_MODEL ?? 'black-forest-labs/flux-3-image-klein',
    openRouterTimeoutMs: num('OPENROUTER_TIMEOUT_MS', 45_000),
    maxGenerationsPerSession: num('MAX_GENERATIONS_PER_SESSION', 3),
    maxSessionSpendUsd: num('MAX_SESSION_SPEND_USD', 0.1),
    globalBudgetUsd: num('OPENROUTER_GLOBAL_BUDGET_USD', 2),
    rateLimitPerMinute: 5,
    inviteCode: process.env.INVITE_CODE?.trim() || undefined,
    trustProxy: process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true',
    ipLimits: {
      signup: [num('IP_SIGNUPS_PER_HOUR', 5), 3_600_000],
      signin: [20, 10 * 60_000],
      generate: [num('IP_GENERATIONS_PER_HOUR', 20), 3_600_000],
    },
    promptMaxChars: 600,
    retryBackoffMs: 2000,
    circuitOpenMs: 5 * 60_000,
    ...overrides,
  };
}
