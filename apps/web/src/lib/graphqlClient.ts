export class GqlError extends Error {
  constructor(message: string, public code: string | undefined, public retryable = false) {
    super(message);
  }
}

export async function gql<T>(query: string, variables: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    const token = localStorage.getItem('r2r.authToken');
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (token) headers.authorization = 'Bearer ' + token;
    res = await fetch('/graphql', { method: 'POST', headers, body: JSON.stringify({ query, variables }), signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new GqlError("Can't reach the API server. Is it running?", 'NETWORK');
  }
  const body = (await res.json().catch(() => ({}))) as { data?: T; errors?: Array<{ message: string; extensions?: { code?: string; retryable?: boolean } }> };
  if (body.errors?.length) {
    const e = body.errors[0]!;
    throw new GqlError(e.message, e.extensions?.code, Boolean(e.extensions?.retryable));
  }
  if (!body.data) throw new GqlError(`Unexpected response (HTTP ${res.status})`, 'BAD_RESPONSE');
  return body.data;
}

export const CARD_FIELDS = `id title creatorHandle referralCode imageUrl modelName generatedWithModel loraStack{ name weight }
  colorPalette promptTags negativePrompt estimatedCredits parentCardId parentTitle tags remixCount isSynthetic createdAt shareUrl ogImageUrl`;

export interface OcCard {
  id: string; title: string; creatorHandle: string; referralCode: string; imageUrl: string; modelName: string;
  generatedWithModel: string | null; loraStack: Array<{ name: string; weight: number }>; colorPalette: string[];
  promptTags: string; negativePrompt: string; estimatedCredits: number; parentCardId: string | null; parentTitle: string | null; tags: string[]; remixCount: number; isSynthetic: boolean;
  createdAt: string; shareUrl: string; ogImageUrl: string;
}

export interface FunnelEvent {
  id: string; sessionId: string; ocCardId: string; eventName: string; variant: string; isForced: boolean; isSynthetic: boolean;
  creditsUsed: number; properties: Record<string, unknown>; createdAt: string;
}
export const EVENT_FIELDS = 'id sessionId ocCardId eventName variant isForced isSynthetic creditsUsed properties createdAt';
