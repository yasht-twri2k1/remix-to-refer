import { BarChart3, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { session, useSession, type ForceMode } from '../lib/session';
import { Pill } from './Badges';

const MODES: Array<{ value: ForceMode; label: string }> = [
  { value: 'auto', label: 'Auto (50/50)' },
  { value: 'control_static', label: 'Force Control' },
  { value: 'variant_remix_card', label: 'Force Variant' },
];

export function TopBar() {
  const s = useSession();
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-ink/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
        <Link to="/" className="mr-2 text-lg font-extrabold tracking-tight">
          Remix<span className="text-cyan">-to-</span>Refer <span className="ml-1 text-xs font-medium text-slate-500">unofficial demo</span>
        </Link>
        <div className="flex items-center gap-1 rounded-xl border border-line bg-panel p-1" role="radiogroup" aria-label="Experiment mode">
          {MODES.map((m) => (
            <button
              key={m.value}
              role="radio"
              aria-checked={s.mode === m.value}
              onClick={() => session.setMode(m.value)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${s.mode === m.value ? 'bg-violet text-white' : 'text-slate-300 hover:bg-white/5'}`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500">Forced sessions are excluded from metrics.</span>
        <div className="ml-auto flex items-center gap-2">
          <Pill title={s.sessionId}>session {s.sessionId.slice(0, 8)}</Pill>
          <Pill tone={s.variant === 'variant_remix_card' ? 'violet' : s.variant ? 'cyan' : 'slate'}>
            <span data-testid="current-variant">{s.variant ?? 'unassigned'}</span>
            {s.isForced && <span className="text-slate-400">· forced</span>}
          </Pill>
          <button onClick={() => session.newSession()} className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs hover:bg-white/5">
            <RefreshCw size={13} /> New session
          </button>
          <Link to="/growth" className="inline-flex items-center gap-1 rounded-lg bg-cyan/15 px-2.5 py-1 text-xs font-semibold text-cyan hover:bg-cyan/25">
            <BarChart3 size={13} /> Growth &amp; SQL
          </Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line py-6 text-center text-xs text-slate-500">
      Unofficial concept prototype by a job applicant. Not affiliated with or endorsed by PixAI / Metanomaly.
    </footer>
  );
}
