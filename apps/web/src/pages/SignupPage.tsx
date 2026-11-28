import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { gql } from '../lib/graphqlClient';
import { useSession } from '../lib/session';
import { ErrorCard } from '../components/Badges';

export function SignupPage() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const s = useSession();
  const remix = params.get('remix');
  const cardId = remix ?? params.get('card') ?? '';
  const ref = params.get('ref');
  const [handle, setHandle] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await gql(`mutation($s:String!,$h:String!,$r:String,$c:ID!){ mockSignup(sessionId:$s, handle:$h, referralCode:$r, ocCardId:$c){ handle creditBalance } }`, {
        s: s.sessionId, h: handle, r: ref, c: cardId,
      });
      nav(remix ? `/studio?remix=${encodeURIComponent(remix)}` : `/studio?card=${encodeURIComponent(cardId)}`);
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mx-auto max-w-md rounded-3xl border border-line bg-panel p-7">
      <h1 className="text-2xl font-bold">Create a demo account</h1>
      <p className="mt-1 text-sm text-slate-400">Demo only: no email, no password, nothing leaves this machine.</p>
      {ref && <p className="mt-3 text-xs text-slate-400">Referred by <code className="text-cyan">{ref}</code></p>}
      <label className="mt-5 block text-sm font-medium" htmlFor="handle">Display handle (made up)</label>
      <input id="handle" data-testid="handle" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="e.g. pixel_fan" required minLength={2} maxLength={24} pattern="[A-Za-z0-9_\-]{2,24}"
        className="mt-1 w-full rounded-xl border border-line bg-ink px-3 py-2.5 outline-none focus:border-violet" />
      {err && <div className="mt-4"><ErrorCard title="Signup failed" message={err} /></div>}
      <button data-testid="signup" disabled={busy || !cardId} className="mt-5 w-full rounded-xl bg-violet py-3 font-semibold text-white hover:brightness-110 disabled:opacity-60">
        {busy ? 'Creating…' : 'Create demo account'}
      </button>
    </form>
  );
}
