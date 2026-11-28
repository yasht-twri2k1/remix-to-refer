import { AlertTriangle, FlaskConical, Info } from 'lucide-react';
import type { ReactNode } from 'react';

export function PlaceholderBadge({ label = 'Placeholder values' }: { label?: string }) {
  return (
    <span title="Fictional values for this prototype, not real PixAI data (demoConfig.verified = false)" className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
      <Info size={11} /> {label}
    </span>
  );
}

export function SyntheticTag() {
  return <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">example</span>;
}

export function SyntheticDataBanner() {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
      <FlaskConical size={18} className="mt-0.5 shrink-0" />
      <p>
        <b>Includes synthetic data:</b> the seed script creates example visitors so the charts have something to show. Switch to "Live only" to see real clicks.
      </p>
    </div>
  );
}

type Tone = 'slate' | 'violet' | 'cyan' | 'green' | 'red' | 'amber' | 'grey';
export function Pill({ children, tone = 'slate', title }: { children: ReactNode; tone?: Tone; title?: string }) {
  const tones: Record<Tone, string> = {
    slate: 'border-line bg-white text-slate-700',
    violet: 'border-violet-200 bg-violet-soft text-violet-700',
    cyan: 'border-cyan-200 bg-cyan-50 text-cyan-800',
    green: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    red: 'border-rose-200 bg-rose-50 text-rose-700',
    amber: 'border-amber-200 bg-amber-50 text-amber-700',
    grey: 'border-slate-200 bg-slate-100 text-slate-500',
  };
  return <span title={title} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs ${tones[tone]}`}>{children}</span>;
}

export function ErrorCard({ title, message, action }: { title: string; message: string; action?: ReactNode }) {
  return (
    <div role="alert" data-testid="error-card" className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
      <div className="flex items-center gap-2 font-semibold text-rose-700"><AlertTriangle size={18} /> {title}</div>
      <p className="mt-1 text-sm text-rose-700/90">{message}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function CreditBadge({ balance }: { balance: number | null }) {
  return (
    <span data-testid="credit-balance" className="inline-flex items-center gap-1 rounded-full border border-violet-200 bg-violet-soft px-2.5 py-1 text-xs font-semibold text-violet-700" title="Placeholder credits, not real PixAI credits">
      {balance === null ? '—' : balance.toLocaleString()} credits
    </span>
  );
}

/** Initials in a coloured circle (no uploaded avatars in this demo). */
export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  const initials = name.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || '?';
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: size * 0.4, background: `hsl(${h} 65% 55%)` }}>
      {initials}
    </span>
  );
}
