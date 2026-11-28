import { useSyncExternalStore } from 'react';
import { demoConfig, type Variant } from '@r2r/shared';
import { gql } from './graphqlClient';

export type ForceMode = 'auto' | 'control_static' | 'variant_remix_card';
interface SessionState { sessionId: string; mode: ForceMode; variant: Variant | null; isForced: boolean }

const SID_KEY = 'r2r.sessionId';
const MODE_KEY = 'r2r.forceMode';

function load(): SessionState {
  let sid = localStorage.getItem(SID_KEY);
  if (!sid) {
    sid = crypto.randomUUID();
    localStorage.setItem(SID_KEY, sid);
  }
  return { sessionId: sid, mode: (localStorage.getItem(MODE_KEY) as ForceMode) ?? 'auto', variant: null, isForced: false };
}

let state = load();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<SessionState>) => {
  state = { ...state, ...patch };
  emit();
};

export const session = {
  get: () => state,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** Fresh UUID → the server may bucket you differently. */
  newSession(mode: ForceMode = state.mode) {
    const sid = crypto.randomUUID();
    localStorage.setItem(SID_KEY, sid);
    localStorage.setItem(MODE_KEY, mode);
    set({ sessionId: sid, mode, variant: null, isForced: false });
  },
  /** Changing the force mode starts a new session so a randomised session is never contaminated. */
  setMode(mode: ForceMode) {
    if (mode === state.mode) return;
    this.newSession(mode);
  },
  async ensureAssignment(): Promise<{ variant: Variant; isForced: boolean }> {
    const { sessionId, mode } = state;
    const r = await gql<{ assignVariant: { variant: Variant; isForced: boolean } }>(
      `mutation($k:String!,$s:String!,$f:String){ assignVariant(experimentKey:$k, sessionId:$s, forceVariant:$f){ variant isForced } }`,
      { k: demoConfig.experimentKey, s: sessionId, f: mode === 'auto' ? null : mode },
    );
    if (state.sessionId === sessionId) set({ variant: r.assignVariant.variant, isForced: r.assignVariant.isForced });
    return r.assignVariant;
  },
};

/** Read-only lookup so pages that don't render a card (e.g. /growth) still show the current variant. */
async function hydrate() {
  const { sessionId } = state;
  try {
    const r = await gql<{ assignment: { variant: Variant; isForced: boolean } | null }>(
      `query($k:String!,$s:String!){ assignment(experimentKey:$k, sessionId:$s){ variant isForced } }`,
      { k: demoConfig.experimentKey, s: sessionId },
    );
    if (r.assignment && state.sessionId === sessionId && !state.variant) set({ variant: r.assignment.variant, isForced: r.assignment.isForced });
  } catch {
    /* API not up yet; the card page will assign */
  }
}
void hydrate();

export function useSession(): SessionState {
  return useSyncExternalStore(session.subscribe, session.get);
}
