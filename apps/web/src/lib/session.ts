import { useSyncExternalStore } from 'react';
import { demoConfig, type Variant } from '@r2r/shared';
import { gql } from './graphqlClient';

export type ForceMode = 'auto' | 'control_static' | 'variant_remix_card';
export interface AuthUser { id: string; username: string; sessionId: string; creditBalance: number; createdAt: string }
interface SessionState { sessionId: string; mode: ForceMode; variant: Variant | null; isForced: boolean; user: AuthUser | null; authReady: boolean }

const SID_KEY = 'r2r.sessionId';
const MODE_KEY = 'r2r.forceMode';
const TOKEN_KEY = 'r2r.authToken';
const USER_FIELDS = 'id username sessionId creditBalance createdAt';

function load(): SessionState {
  let sid = localStorage.getItem(SID_KEY);
  if (!sid) {
    sid = crypto.randomUUID();
    localStorage.setItem(SID_KEY, sid);
  }
  const hasToken = Boolean(localStorage.getItem(TOKEN_KEY));
  return { sessionId: sid, mode: (localStorage.getItem(MODE_KEY) as ForceMode) ?? 'auto', variant: null, isForced: false, user: null, authReady: !hasToken };
}

let state = load();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<SessionState>) => {
  state = { ...state, ...patch };
  emit();
};

function adoptSession(sessionId: string) {
  localStorage.setItem(SID_KEY, sessionId);
  localStorage.setItem(MODE_KEY, 'auto');
  set({ sessionId, mode: 'auto', variant: null, isForced: false });
  void hydrate();
}

export const session = {
  get: () => state,
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** Fresh UUID → the server may bucket you differently. Signs you out (an account lives in one session). */
  newSession(mode: ForceMode = state.mode) {
    if (state.user) void this.signOut(false);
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

  async signUp(username: string, password: string, extra: { referralCode?: string | null; ocCardId?: string | null; inviteCode?: string | null } = {}) {
    const r = await gql<{ signUp: { token: string; user: AuthUser } }>(
      `mutation($u:String!,$p:String!,$s:String!,$r:String,$c:ID,$i:String){ signUp(username:$u, password:$p, sessionId:$s, referralCode:$r, ocCardId:$c, inviteCode:$i){ token user{ ${USER_FIELDS} } } }`,
      { u: username, p: password, s: state.sessionId, r: extra.referralCode ?? null, c: extra.ocCardId ?? null, i: extra.inviteCode ?? null },
    );
    localStorage.setItem(TOKEN_KEY, r.signUp.token);
    set({ user: r.signUp.user, authReady: true });
    return r.signUp.user;
  },
  async signIn(username: string, password: string) {
    const r = await gql<{ signIn: { token: string; user: AuthUser } }>(
      `mutation($u:String!,$p:String!){ signIn(username:$u, password:$p){ token user{ ${USER_FIELDS} } } }`,
      { u: username, p: password },
    );
    localStorage.setItem(TOKEN_KEY, r.signIn.token);
    set({ user: r.signIn.user, authReady: true });
    // Resume the account's own session so credits, limits and events stay on this account.
    if (r.signIn.user.sessionId !== state.sessionId) adoptSession(r.signIn.user.sessionId);
    return r.signIn.user;
  },
  async signOut(freshSession = true) {
    try {
      await gql(`mutation{ signOut }`);
    } catch {
      /* already gone */
    }
    localStorage.removeItem(TOKEN_KEY);
    set({ user: null, authReady: true });
    if (freshSession) {
      const sid = crypto.randomUUID();
      localStorage.setItem(SID_KEY, sid);
      set({ sessionId: sid, variant: null, isForced: false });
    }
  },
  async refreshUser() {
    if (!localStorage.getItem(TOKEN_KEY)) return set({ user: null, authReady: true });
    try {
      const r = await gql<{ me: AuthUser | null }>(`{ me { ${USER_FIELDS} } }`);
      if (!r.me) localStorage.removeItem(TOKEN_KEY);
      set({ user: r.me, authReady: true });
      if (r.me && r.me.sessionId !== state.sessionId) adoptSession(r.me.sessionId);
    } catch {
      set({ authReady: true });
    }
  },
};

/** Read-only lookup so pages that don't render a card still show the current variant. */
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
void session.refreshUser();

export function useSession(): SessionState {
  return useSyncExternalStore(session.subscribe, session.get);
}
