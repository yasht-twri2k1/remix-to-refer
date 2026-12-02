import { useEffect, useState } from 'react';
import { BarChart3, ChevronLeft, Home, LogOut, Plus, RefreshCw, Search, Sparkles, User, Wand2 } from 'lucide-react';
import { Link, NavLink, useNavigate, useSearchParams } from 'react-router-dom';
import { session, useSession, type ForceMode } from '../lib/session';
import { Avatar } from './Badges';

const MODES: Array<{ value: ForceMode; label: string }> = [
  { value: 'auto', label: 'Auto (50/50)' },
  { value: 'control_static', label: 'Force Control' },
  { value: 'variant_remix_card', label: 'Force Variant' },
];

export function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 text-lg font-extrabold tracking-tight">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-violet to-fuchsia-500 text-white"><Sparkles size={17} /></span>
      <span>Remix<span className="text-violet">·</span>Refer</span>
    </Link>
  );
}

export function TopBar() {
  const s = useSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => setQ(params.get('q') ?? ''), [params]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    nav(q.trim() ? `/?q=${encodeURIComponent(q.trim())}` : '/');
  };

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-line bg-white/95 px-4 backdrop-blur">
      <div className="w-52 shrink-0"><Logo /></div>
      <form onSubmit={submit} className="flex w-full max-w-sm items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm text-muted focus-within:border-violet">
        <Search size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search art, tags, creators" aria-label="Search" className="w-full bg-transparent text-text outline-none placeholder:text-muted" />
      </form>
      <div className="ml-auto flex items-center gap-2">
        <Link to="/studio" className="inline-flex items-center gap-1.5 rounded-full bg-violet px-4 py-2 text-sm font-semibold text-white shadow-sm hover:brightness-110">
          <Plus size={16} /> Generate
        </Link>
        {s.user ? (
          <div className="flex items-center gap-2">
            <Link to={`/u/${encodeURIComponent(s.user.username)}`} className="flex items-center gap-2 rounded-full border border-line py-1 pl-1 pr-3 text-sm hover:border-violet" data-testid="signed-in-as">
              <Avatar name={s.user.username} /> {s.user.username}
            </Link>
            <button onClick={() => void session.signOut()} title="Sign out" className="rounded-full border border-line p-2 text-muted hover:text-text"><LogOut size={15} /></button>
          </div>
        ) : (
          <>
            <Link to="/signin" className="rounded-full border border-violet px-4 py-2 text-sm font-semibold text-violet hover:bg-violet-soft">Sign in</Link>
            <Link to="/signup" className="hidden rounded-full px-3 py-2 text-sm font-semibold text-muted hover:text-text sm:block">Sign up</Link>
          </>
        )}
      </div>
    </header>
  );
}

const NAV = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/studio', label: 'Generate', icon: Wand2, end: false },
  { to: '/growth', label: 'Metrics', icon: BarChart3, end: false },
];

export function Sidebar() {
  const s = useSession();
  const [open, setOpen] = useState(true);
  const item = 'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition';
  return (
    <aside className={`sticky top-16 hidden h-[calc(100vh-4rem)] shrink-0 flex-col border-r border-line bg-white p-3 transition-all md:flex ${open ? 'w-56' : 'w-16'}`}>
      <button onClick={() => setOpen(!open)} aria-label="Toggle sidebar" className="absolute -right-3 top-4 rounded-full border border-line bg-white p-0.5 text-muted hover:text-text">
        <ChevronLeft size={14} className={open ? '' : 'rotate-180'} />
      </button>
      <nav className="space-y-1">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `${item} ${isActive ? 'bg-violet-soft text-violet' : 'text-slate-700 hover:bg-slate-50'}`}>
            <Icon size={18} /> {open && label}
          </NavLink>
        ))}
        {s.user && (
          <NavLink to={`/u/${encodeURIComponent(s.user.username)}`} className={({ isActive }) => `${item} ${isActive ? 'bg-violet-soft text-violet' : 'text-slate-700 hover:bg-slate-50'}`}>
            <User size={18} /> {open && 'My profile'}
          </NavLink>
        )}
      </nav>
      {open && <ExperimentPanel />}
    </aside>
  );
}

/** Reviewer controls for the A/B test, tucked away at the bottom of the sidebar. */
function ExperimentPanel() {
  const s = useSession();
  const pick = (m: ForceMode) => {
    if (m === s.mode) return;
    if (s.user && !window.confirm('Switching experiment mode starts a new session and signs you out. Continue?')) return;
    session.setMode(m);
  };
  return (
    <div className="mt-auto space-y-2 rounded-xl border border-line bg-ink p-3 text-xs">
      <div className="font-semibold text-slate-700">Experiment (reviewer)</div>
      <div className="flex flex-col gap-1" role="radiogroup" aria-label="Experiment mode">
        {MODES.map((m) => (
          <button key={m.value} role="radio" aria-checked={s.mode === m.value} onClick={() => pick(m.value)}
            className={`rounded-lg px-2 py-1 text-left ${s.mode === m.value ? 'bg-violet text-white' : 'text-slate-600 hover:bg-white'}`}>
            {m.label}
          </button>
        ))}
      </div>
      <div className="text-muted" title={s.sessionId}>
        Variant: <b data-testid="current-variant" className="text-slate-700">{s.variant ?? 'unassigned'}</b>{s.isForced && ' · forced'}
      </div>
      <button onClick={() => { if (!s.user || window.confirm('A new session signs you out. Continue?')) session.newSession(); }} className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2 py-1 hover:border-violet">
        <RefreshCw size={12} /> New session
      </button>
      <p className="text-[10px] leading-snug text-muted">Forced sessions are excluded from metrics.</p>
    </div>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line py-6 text-center text-xs text-muted">
      © 2026 Remix-to-Refer · Invite-only beta · Request an invite code: <a className="underline hover:text-violet" href="mailto:yashtiwari775@gmail.com?subject=Invite%20code%20request">yashtiwari775@gmail.com</a>
    </footer>
  );
}
