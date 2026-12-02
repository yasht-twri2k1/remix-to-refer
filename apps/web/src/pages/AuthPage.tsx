import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { gql } from '../lib/graphqlClient';
import { session, useSession } from '../lib/session';
import { ErrorCard } from '../components/Badges';
import { Logo } from '../components/TopBar';

/** Username + password sign up / sign in. Coming from a card, it continues to the studio afterwards. */
export function AuthPage({ mode }: { mode: 'signup' | 'signin' }) {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const s = useSession();
  const remix = params.get('remix');
  const cardId = remix ?? params.get('card');
  const ref = params.get('ref');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState(params.get('invite') ?? '');
  const [inviteRequired, setInviteRequired] = useState(false);
  useEffect(() => {
    gql<{ signupConfig: { inviteRequired: boolean } }>(`{ signupConfig { inviteRequired } }`).then((r) => setInviteRequired(r.signupConfig.inviteRequired), () => undefined);
  }, []);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isSignup = mode === 'signup';
  const carry = params.toString() ? `?${params.toString()}` : '';
  const next = remix ? `/studio?remix=${encodeURIComponent(remix)}` : cardId ? `/studio?card=${encodeURIComponent(cardId)}` : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const user = isSignup ? await session.signUp(username, password, { referralCode: ref, ocCardId: cardId, inviteCode: invite || null }) : await session.signIn(username, password);
      nav(next ?? `/u/${encodeURIComponent(user.username)}`);
    } catch (e2) {
      setErr((e2 as Error).message);
      setBusy(false);
    }
  };

  if (s.user && !busy) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-line bg-white p-7 text-center shadow-sm">
        <p>You're signed in as <b>{s.user.username}</b>.</p>
        <div className="mt-4 flex justify-center gap-2">
          {next && <Link to={next} className="rounded-full bg-violet px-4 py-2 text-sm font-semibold text-white">Continue to studio</Link>}
          <button onClick={() => void session.signOut()} className="rounded-full border border-line px-4 py-2 text-sm">Sign out</button>
        </div>
      </div>
    );
  }

  const input = 'mt-1 w-full rounded-xl border border-line bg-white px-3 py-2.5 outline-none focus:border-violet';
  return (
    <form onSubmit={submit} className="mx-auto mt-6 max-w-md rounded-3xl border border-line bg-white p-7 shadow-sm">
      <Logo />
      <h1 className="mt-5 text-2xl font-bold">{isSignup ? 'Create your account' : 'Welcome back'}</h1>
      <p className="mt-1 text-sm text-muted">
        {isSignup ? 'Pick a username and password. No email needed.' : 'Sign in with your username and password.'}
      </p>
      {ref && isSignup && <p className="mt-3 rounded-lg bg-violet-soft px-3 py-2 text-xs text-violet">Invited with referral code <b>{ref}</b></p>}
      <label className="mt-5 block text-sm font-medium" htmlFor="username">Username</label>
      <input id="username" data-testid="handle" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. pixel_fan" required minLength={3} maxLength={24}
        pattern="[A-Za-z0-9_\-]{3,24}" autoComplete="username" className={input} />
      <label className="mt-4 block text-sm font-medium" htmlFor="password">Password</label>
      <input id="password" data-testid="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6}
        autoComplete={isSignup ? 'new-password' : 'current-password'} className={input} />
      {isSignup && <p className="mt-1 text-xs text-muted">At least 6 characters. Don't reuse a real password.</p>}
      {isSignup && inviteRequired && (
        <>
          <label className="mt-4 block text-sm font-medium" htmlFor="invite">Invite code</label>
          <input id="invite" data-testid="invite" value={invite} onChange={(e) => setInvite(e.target.value)} required className={input} />
          <p className="mt-1 text-xs text-muted">We're in invite-only beta. Request an invite code at <a className="underline hover:text-violet" href="mailto:yashtiwari775@gmail.com?subject=Invite%20code%20request">yashtiwari775@gmail.com</a></p>
        </>
      )}
      {err && <div className="mt-4"><ErrorCard title={isSignup ? 'Sign up failed' : 'Sign in failed'} message={err} /></div>}
      <button data-testid="signup" disabled={busy} className="mt-5 w-full rounded-full bg-violet py-3 font-semibold text-white hover:brightness-110 disabled:opacity-60">
        {busy ? 'One moment…' : isSignup ? 'Create account' : 'Sign in'}
      </button>
      <p className="mt-4 text-center text-sm text-muted">
        {isSignup ? <>Have an account? <Link className="font-semibold text-violet" to={`/signin${carry}`}>Sign in</Link></> : <>New here? <Link className="font-semibold text-violet" to={`/signup${carry}`}>Create an account</Link></>}
      </p>
    </form>
  );
}
