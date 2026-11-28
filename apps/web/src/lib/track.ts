import { onceKey, type EventName } from '@r2r/shared';
import { EVENT_FIELDS, gql, type FunnelEvent } from './graphqlClient';
import { session } from './session';

type LocalListener = (e: FunnelEvent & { deduplicated?: boolean }) => void;
const local = new Set<LocalListener>();
/** The stream only carries new rows; deduplicated writes are surfaced locally so the reviewer sees them. */
export const onLocalDedup = (l: LocalListener) => {
  local.add(l);
  return () => local.delete(l);
};

const ONCE: EventName[] = ['experiment_exposure', 'card_viewed', 'remix_clicked'];

export async function track(eventName: EventName, ocCardId: string, properties: Record<string, unknown> = {}, referralCode?: string) {
  const { sessionId } = session.get();
  const idempotencyKey = ONCE.includes(eventName) ? onceKey(sessionId, eventName, ocCardId) : crypto.randomUUID();
  const r = await gql<{ trackEvent: { deduplicated: boolean; event: FunnelEvent } }>(
    `mutation($i:TrackEventInput!){ trackEvent(input:$i){ deduplicated event{ ${EVENT_FIELDS} } } }`,
    { i: { idempotencyKey, sessionId, ocCardId, eventName, properties, referralCode: referralCode ?? null } },
  );
  if (r.trackEvent.deduplicated) local.forEach((l) => l({ ...r.trackEvent.event, deduplicated: true }));
  return r.trackEvent;
}
