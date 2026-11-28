export const EVENT_NAMES = [
  'experiment_exposure',
  'card_viewed',
  'remix_clicked',
  'signup_attributed',
  'first_gen_activated',
  'remix_shared',
  'generation_failed',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/** Events the browser may write through trackEvent. Everything else is server-owned. */
export const CLIENT_WRITABLE_EVENTS: readonly EventName[] = ['experiment_exposure', 'card_viewed', 'remix_clicked'];

/** Once-per-session funnel steps: the idempotency key is deterministic. */
export function onceKey(sessionId: string, eventName: EventName, ocCardId: string): string {
  return `${sessionId}:${eventName}:${ocCardId}`;
}

export const GENERATION_ERROR_CODES = [
  'GENERATION_TIMEOUT',
  'PROVIDER_ERROR',
  'CONTENT_REFUSED',
  'SESSION_CAP_REACHED',
  'GLOBAL_BUDGET_REACHED',
  'GENERATION_UNAVAILABLE',
  'RATE_LIMITED',
  'INSUFFICIENT_CREDITS',
  'GENERATION_IN_PROGRESS',
] as const;
export type GenerationErrorCode = (typeof GENERATION_ERROR_CODES)[number];
