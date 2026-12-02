import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search } from 'lucide-react';
import { gql } from '../lib/graphqlClient';
import { Avatar, ErrorCard, Pill, SyntheticDataBanner, SyntheticTag } from '../components/Badges';
import { AdvancedMetrics } from './AdvancedMetrics';

type DS = 'ALL' | 'LIVE' | 'SYNTHETIC';
type Tab = 'overview' | 'accounts' | 'advanced';

interface Overview {
  visitors: number; accounts: number; registeredAccounts: number; activated: number; imagesGenerated: number; sharedRemixes: number;
  referredSignups: number; spendUsd: number; kFactor: number; verdict: string; isSignificant: boolean;
  variants: Array<{ variant: string; label: string; visitors: number; clicked: number; signedUp: number; activated: number; signupRate: number; activationRate: number }>;
  dataSource: { label: string; syntheticSessions: number; liveSessions: number };
}
export interface AccountSummary {
  handle: string; username: string | null; registered: boolean; isSynthetic: boolean; signedUpAt: string; lastActiveAt: string | null;
  referredByCode: string | null; creditBalance: number; images: number; failedGenerations: number; spendUsd: number; shares: number; referredSignups: number;
}
export const ACCOUNT_FIELDS = 'handle username registered isSynthetic signedUpAt lastActiveAt referredByCode creditBalance images failedGenerations spendUsd shares referredSignups';

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
export const ago = (iso: string | null) => {
  if (!iso) return '—';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};

export function MetricsPage() {
  const [tab, setTab] = useState<Tab>('overview');
  const [ds, setDs] = useState<DS>('ALL');
  const tabBtn = (t: Tab, label: string) => (
    <button onClick={() => setTab(t)} className={`border-b-2 px-1 pb-2 text-sm font-semibold ${tab === t ? 'border-violet text-violet' : 'border-transparent text-muted hover:text-text'}`}>{label}</button>
  );
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Metrics</h1>
          <p className="text-sm text-muted">How the remix card is doing, overall and per account.</p>
        </div>
        {tab !== 'advanced' && (
          <div className="flex rounded-full border border-line bg-white p-1 text-xs">
            {(['ALL', 'LIVE', 'SYNTHETIC'] as DS[]).map((d) => (
              <button key={d} onClick={() => setDs(d)} className={`rounded-full px-3 py-1 ${ds === d ? 'bg-violet text-white' : 'text-slate-600'}`}>
                {d === 'ALL' ? 'All data' : d === 'LIVE' ? 'Live only' : 'Synthetic only'}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex gap-6 border-b border-line">
        {tabBtn('overview', 'Overview')}
        {tabBtn('accounts', 'Accounts')}
        {tabBtn('advanced', 'Advanced (stats & SQL)')}
      </div>
      {tab === 'overview' && <OverviewTab ds={ds} />}
      {tab === 'accounts' && <AccountsTab ds={ds} />}
      {tab === 'advanced' && <AdvancedMetrics />}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-4 shadow-sm" title={hint}>
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className="mt-1 text-2xl font-extrabold tabular-nums">{typeof value === 'number' ? value.toLocaleString() : value}</div>
    </div>
  );
}

function OverviewTab({ ds }: { ds: DS }) {
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    gql<{ overview: Overview }>(`query($d:DataSourceFilter){ overview(dataSource:$d){ visitors accounts registeredAccounts activated imagesGenerated sharedRemixes referredSignups spendUsd kFactor verdict isSignificant
      variants{ variant label visitors clicked signedUp activated signupRate activationRate } dataSource{ label syntheticSessions liveSessions } } }`, { d: ds })
      .then((r) => { setO(r.overview); setErr(null); }, (e: Error) => setErr(e.message));
  }, [ds]);
  if (err) return <ErrorCard title="Couldn't load metrics" message={err} />;
  if (!o) return <p className="text-muted">Loading…</p>;
  const max = Math.max(1, ...o.variants.map((v) => v.visitors));
  return (
    <div className="space-y-5">
      {o.dataSource.syntheticSessions > 0 && ds !== 'LIVE' && <SyntheticDataBanner />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Visitors" value={o.visitors} hint="Sessions that saw a card" />
        <Stat label="Accounts" value={o.accounts} hint={`${o.registeredAccounts} with a username and password`} />
        <Stat label="Made a first image" value={o.activated} />
        <Stat label="Images generated" value={o.imagesGenerated} />
        <Stat label="Remixes shared" value={o.sharedRemixes} />
        <Stat label="Sign-ups from shares" value={o.referredSignups} />
        <Stat label="K-factor" value={o.kFactor.toFixed(2)} hint="New sign-ups brought in per activated user" />
        <Stat label="Image spend" value={`$${o.spendUsd.toFixed(2)}`} />
      </div>

      <div className="rounded-2xl border border-line bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold">Static page vs remix card</h2>
          <Pill tone={o.isSignificant ? 'green' : 'grey'}>{o.isSignificant ? 'Significant' : 'Not significant yet'}</Pill>
        </div>
        <p className="mt-1 text-sm text-slate-700">{o.verdict}</p>
        <div className="mt-4 space-y-4">
          {o.variants.map((v) => (
            <div key={v.variant}>
              <div className="flex justify-between text-sm"><b>{v.label}</b><span className="text-muted">{v.visitors.toLocaleString()} visitors · {pct(v.signupRate)} sign up · <b className="text-text">{pct(v.activationRate)} make an image</b></span></div>
              <div className="mt-1.5 space-y-1">
                {([['Visited', v.visitors], ['Clicked', v.clicked], ['Signed up', v.signedUp], ['First image', v.activated]] as const).map(([label, n]) => (
                  <div key={label} className="flex items-center gap-2 text-xs">
                    <span className="w-20 text-muted">{label}</span>
                    <div className="h-3 flex-1 rounded-full bg-slate-100"><div className={`h-3 rounded-full ${v.variant === 'variant_remix_card' ? 'bg-violet' : 'bg-slate-400'}`} style={{ width: `${(n / max) * 100}%` }} /></div>
                    <span className="w-12 text-right tabular-nums">{n.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-4 text-xs text-muted">Counts only visitors who were randomly assigned (forced sessions are left out). The Advanced tab has confidence intervals, guardrails and the SQL.</p>
      </div>
    </div>
  );
}

function AccountsTab({ ds }: { ds: DS }) {
  const [rows, setRows] = useState<AccountSummary[] | null>(null);
  const [q, setQ] = useState('');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      gql<{ accounts: AccountSummary[] }>(`query($d:DataSourceFilter,$q:String){ accounts(dataSource:$d, search:$q, limit:200){ ${ACCOUNT_FIELDS} } }`, { d: ds, q: q || null })
        .then((r) => { setRows(r.accounts); setErr(null); }, (e: Error) => setErr(e.message));
    }, 250);
    return () => clearTimeout(t);
  }, [ds, q]);
  if (err) return <ErrorCard title="Couldn't load accounts" message={err} />;
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm md:w-80">
        <Search size={15} className="text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an account" className="w-full bg-transparent outline-none" />
      </div>
      <div className="overflow-x-auto rounded-2xl border border-line bg-white shadow-sm">
        <table className="w-full text-sm" data-testid="accounts-table">
          <thead className="bg-ink text-left text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5">Account</th><th>Joined</th><th>Last active</th><th className="text-right">Images</th>
              <th className="text-right">Shared</th><th className="text-right">Brought in</th><th className="text-right">Credits left</th><th className="pr-4 text-right">Spend</th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((a) => (
              <tr key={`${a.handle}-${a.signedUpAt}`} className="border-t border-line hover:bg-ink/60">
                <td className="px-4 py-2">
                  <Link to={`/u/${encodeURIComponent(a.handle)}`} className="flex items-center gap-2 font-medium hover:text-violet">
                    <Avatar name={a.handle} size={24} /> {a.handle}
                    {a.registered ? <Pill tone="violet">account</Pill> : a.isSynthetic ? <SyntheticTag /> : <Pill tone="grey">guest</Pill>}
                  </Link>
                </td>
                <td className="text-muted">{new Date(a.signedUpAt).toLocaleDateString()}</td>
                <td className="text-muted">{ago(a.lastActiveAt)}</td>
                <td className="text-right tabular-nums">{a.images}</td>
                <td className="text-right tabular-nums">{a.shares}</td>
                <td className="text-right tabular-nums" title="Sign-ups that came through this account's shared cards">{a.referredSignups}</td>
                <td className="text-right tabular-nums">{a.creditBalance.toLocaleString()}</td>
                <td className="pr-4 text-right tabular-nums">${a.spendUsd.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && rows.length === 0 && <p className="p-6 text-center text-muted">No accounts match.</p>}
        {!rows && <p className="p-6 text-center text-muted">Loading…</p>}
      </div>
      <p className="text-xs text-muted">Accounts with a username come first. “Brought in” counts people who signed up through that account's shared remixes.</p>
    </div>
  );
}
