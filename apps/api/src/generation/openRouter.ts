import { createHash } from 'node:crypto';
import type { AppConfig } from '../config';

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ProviderFailureKind = 'timeout' | 'content_refused' | 'auth' | 'out_of_credit' | 'rate_limited' | 'server' | 'bad_request' | 'bad_response' | 'network';

export class ProviderError extends Error {
  constructor(
    public readonly kind: ProviderFailureKind,
    public readonly httpStatus: number | null,
    message: string,
    public readonly latencyMs: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export interface GenerateInput {
  prompt: string;
  aspectRatio?: string;
  seed: number;
  sessionId: string;
}

export interface GenerateOutput {
  imageBytes: Buffer;
  mediaType: string;
  model: string;
  costUsd: number | null;
  latencyMs: number;
}

export interface ImageGenerator {
  generate(input: GenerateInput): Promise<GenerateOutput>;
  /** null when ready, otherwise a human-readable reason it can't be used right now. */
  unavailableReason(): string | null;
  model: string;
}

interface ModelCheck {
  status: 'unchecked' | 'ok' | 'missing' | 'error';
  listedPricing?: Record<string, string>;
}

const REFUSAL_HINT = /(safety|moderation|content policy|refus|flagged|nsfw|prohibited)/i;

/** Only ever log this, never raw headers or bodies (which can echo credentials). */
export function redactForLog(text: string): string {
  return text.replace(/sk-or-[A-Za-z0-9_-]+/g, 'sk-or-[REDACTED]').replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');
}

export function hashedUser(sessionId: string): string {
  return createHash('sha256').update(`r2r:${sessionId}`).digest('hex').slice(0, 32);
}

/**
 * OpenRouter dedicated image endpoint client (POST {base}/images).
 * Timeout via AbortController, one retry on 429/5xx, circuit breaker on 401/402 or 3 consecutive failures.
 * `fetchImpl` is a test seam so tests can run without network or a key. It is not a demo mode.
 */
export class OpenRouterImageGenerator implements ImageGenerator {
  private consecutiveFailures = 0;
  private circuitOpenUntil = 0;
  private circuitReason: string | null = null;
  private modelCheck: ModelCheck = { status: 'unchecked' };

  constructor(
    private readonly cfg: AppConfig,
    private readonly fetchImpl: FetchLike = (u, i) => fetch(u, i),
    private readonly now: () => number = () => Date.now(),
    private readonly log: (msg: string) => void = (m) => console.log(m),
  ) {}

  get model(): string {
    return this.cfg.openRouterImageModel;
  }

  unavailableReason(): string | null {
    if (!this.cfg.openRouterApiKey) return "Image generation isn't configured on this server (OPENROUTER_API_KEY is not set).";
    if (this.modelCheck.status === 'missing')
      return `The configured model "${this.model}" isn't in OpenRouter's catalogue of image models. Fix OPENROUTER_IMAGE_MODEL.`;
    if (this.now() < this.circuitOpenUntil)
      return `Image generation is paused for a few minutes (${this.circuitReason ?? 'repeated failures'}).`;
    return null;
  }

  /** Boot check: confirm the model exists and outputs images, log its listed price. */
  async checkModel(): Promise<ModelCheck> {
    try {
      const res = await this.fetchWithTimeout(`${this.cfg.openRouterBaseUrl}/models?output_modalities=image`, { method: 'GET' }, 10_000);
      if (!res.ok) {
        this.modelCheck = { status: 'error' };
        this.log(`[openrouter] model check failed: HTTP ${res.status}. Will still try to generate.`);
        return this.modelCheck;
      }
      const body = (await res.json()) as { data?: Array<{ id: string; pricing?: Record<string, string>; architecture?: { output_modalities?: string[] } }> };
      const found = body.data?.find((m) => m.id === this.model);
      if (!found || !(found.architecture?.output_modalities ?? ['image']).includes('image')) {
        this.modelCheck = { status: 'missing' };
        this.log(`[openrouter] ERROR: model "${this.model}" not found among image-output models. Generation disabled until fixed.`);
      } else {
        this.modelCheck = { status: 'ok', listedPricing: found.pricing };
        this.log(`[openrouter] model ok: ${this.model}, listed pricing ${JSON.stringify(found.pricing ?? {})}`);
      }
    } catch (err) {
      this.modelCheck = { status: 'error' };
      this.log(`[openrouter] model check error: ${redactForLog(String(err))}. Will still try to generate.`);
    }
    return this.modelCheck;
  }

  async generate(input: GenerateInput): Promise<GenerateOutput> {
    const reason = this.unavailableReason();
    if (reason) throw new ProviderError('auth', null, reason, 0);

    const started = this.now();
    const deadline = started + this.cfg.openRouterTimeoutMs;
    let attempt = 0;
    for (;;) {
      attempt++;
      try {
        const out = await this.callOnce(input, deadline - this.now(), started);
        this.consecutiveFailures = 0;
        return out;
      } catch (err) {
        const pe = err instanceof ProviderError ? err : new ProviderError('network', null, 'Network error reaching the image service.', this.now() - started);
        const retryable = pe.kind === 'rate_limited' || pe.kind === 'server' || pe.kind === 'network';
        const remaining = deadline - this.now();
        if (attempt === 1 && retryable && remaining > this.cfg.retryBackoffMs + 1000) {
          this.log(`[openrouter] ${pe.kind} (HTTP ${pe.httpStatus ?? '-'}), retrying once in ${this.cfg.retryBackoffMs} ms`);
          await sleep(this.cfg.retryBackoffMs);
          continue;
        }
        this.recordFailure(pe);
        throw new ProviderError(pe.kind, pe.httpStatus, pe.message, this.now() - started);
      }
    }
  }

  private recordFailure(pe: ProviderError): void {
    // A refusal is about the prompt, not the service, so it does not count toward the breaker.
    if (pe.kind === 'content_refused') return;
    this.consecutiveFailures++;
    if (pe.kind === 'auth' || pe.kind === 'out_of_credit') {
      this.openCircuit(pe.kind === 'auth' ? 'the API key was rejected' : 'the OpenRouter account is out of credit');
    } else if (this.consecutiveFailures >= 3) {
      this.openCircuit('3 failures in a row');
    }
  }

  private openCircuit(reason: string): void {
    this.circuitOpenUntil = this.now() + this.cfg.circuitOpenMs;
    this.circuitReason = reason;
    this.consecutiveFailures = 0;
    this.log(`[openrouter] circuit OPEN for ${Math.round(this.cfg.circuitOpenMs / 1000)} s: ${reason}`);
  }

  private async callOnce(input: GenerateInput, budgetMs: number, started: number): Promise<GenerateOutput> {
    if (budgetMs <= 0) throw new ProviderError('timeout', null, `Generation timed out after ${Math.round(this.cfg.openRouterTimeoutMs / 1000)} s.`, this.now() - started);
    let res: Response;
    try {
      res = await this.fetchWithTimeout(
        `${this.cfg.openRouterBaseUrl}/images`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.cfg.openRouterApiKey ?? ''}`,
            'Content-Type': 'application/json',
            'X-Title': 'Remix-to-Refer (local prototype)',
          },
          body: JSON.stringify({
            model: this.model,
            prompt: input.prompt,
            aspect_ratio: input.aspectRatio ?? '1:1',
            seed: input.seed,
            user: hashedUser(input.sessionId),
          }),
        },
        budgetMs,
      );
    } catch (err) {
      if (isAbort(err)) throw new ProviderError('timeout', null, `Generation timed out after ${Math.round(this.cfg.openRouterTimeoutMs / 1000)} s.`, this.now() - started);
      throw new ProviderError('network', null, 'Network error reaching the image service.', this.now() - started);
    }

    const latency = this.now() - started;
    if (!res.ok) {
      // Read a little of the body only to classify refusals. Never log or return it verbatim.
      const text = await safeText(res);
      throw classifyHttpError(res.status, text, latency);
    }

    let body: { data?: Array<{ b64_json?: string; media_type?: string }>; usage?: { cost?: number } };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      throw new ProviderError('bad_response', res.status, 'The image service returned an unreadable response.', latency);
    }
    const first = body.data?.[0];
    if (!first?.b64_json) throw new ProviderError('bad_response', res.status, 'The image service returned no image.', latency);
    const bytes = Buffer.from(first.b64_json, 'base64');
    if (bytes.length < 16) throw new ProviderError('bad_response', res.status, 'The image service returned an empty image.', latency);
    const cost = typeof body.usage?.cost === 'number' && Number.isFinite(body.usage.cost) ? body.usage.cost : null;
    return { imageBytes: bytes, mediaType: first.media_type ?? sniffMediaType(bytes), model: this.model, costUsd: cost, latencyMs: this.now() - started };
  }

  private async fetchWithTimeout(url: string, init: RequestInit, ms: number): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), Math.max(1, ms));
    try {
      return await this.fetchImpl(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }
}

export function classifyHttpError(status: number, bodyText: string, latencyMs: number): ProviderError {
  if (status === 401 || status === 403) return new ProviderError('auth', status, 'The image service rejected the API key.', latencyMs);
  if (status === 402) return new ProviderError('out_of_credit', status, 'The OpenRouter account is out of credit.', latencyMs);
  if (status === 429) return new ProviderError('rate_limited', status, 'The image service is busy, try again in a moment.', latencyMs);
  if (status >= 500) return new ProviderError('server', status, 'The image service had an error, try again in a moment.', latencyMs);
  if (REFUSAL_HINT.test(bodyText)) return new ProviderError('content_refused', status, 'This prompt was refused by the image provider.', latencyMs);
  return new ProviderError('bad_request', status, 'The image service rejected the request.', latencyMs);
}

function isAbort(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'name' in err && (err as { name: string }).name === 'AbortError';
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 2000);
  } catch {
    return '';
  }
}

function sniffMediaType(b: Buffer): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.subarray(0, 4).toString() === 'RIFF') return 'image/webp';
  return 'application/octet-stream';
}

export function extensionFor(mediaType: string): string {
  return { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[mediaType] ?? 'png';
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
