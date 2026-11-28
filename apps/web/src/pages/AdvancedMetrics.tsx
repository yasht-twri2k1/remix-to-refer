import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Radio } from 'lucide-react';
import { demoConfig } from '@r2r/shared';
import { gql } from '../lib/graphqlClient';
import { useEventStream } from '../lib/eventStream';
import { ErrorCard, Pill, SyntheticDataBanner } from '../components/Badges';

type DS = 'ALL' | 'LIVE' | 'SYNTHETIC';
interface Funnel { variant: string; exposed: number; viewed: number; remixed: number; signedUp: number; activated: number; invitesSent: number; exposureToRemixRate: number; exposureToActivationRate: number; viewToRemixRate: number; remixToSignupRate: number; signupToActivationRate: number }
interface Metrics {
  attributionWindowDays: number;
  funnel: Funnel[];
  activation: { controlRate: number; variantRate: number; absoluteDiff: number; relativeLift: number | null; ci95Low: number; ci95High: number; zScore: number; pValue: number; isSignificant: boolean; minSampleWarning: boolean; requiredSessionsPerArm: number | null; targetAbsoluteLift: number };
  srm: { expectedRatio: number; observedRatio: number; chiSquare: number; pValue: number; isMismatch: boolean };
  kFactor: Array<{ variant: string; activatedSessions: number; invitesSent: number; referredSignups: number; invitesPerUser: number; inviteConversionRate: number; kFactor: number }>;
  kFactorOverall: { activatedSessions: number; invitesSent: number; referredSignups: number; invitesPerUser: number; inviteConversionRate: number; kFactor: number };
  guardrails: Array<{ variant: string; avgCreditsPerActivated: number | null; costPerActivatedSessionUsd: number | null; generationErrorRate: number | null; latencyP50Ms: number | null; latencyP95Ms: number | null; rateLimitedSessionShare: number; spamSessions: number; generationFailedSessionRate: number | null; medianSecondsToActivation: number | null }>;
  guardrailFlags: Array<{ metric: string; controlValue: number | null; variantValue: number | null; thresholdPct: number; isWorse: boolean }>;
  generationCost: Array<{ variant: string; attempts: number; succeeded: number; totalCostUsd: number; avgCostPerGeneration: number | null; p95CostPerGeneration: number | null; costPerActivatedSession: number | null; errorRate: number | null; latencyP50Ms: number | null; latencyP95Ms: number | null; successesWithUnknownCost: number }>;
  globalSpendUsd: number; globalBudgetUsd: number; globalBudgetRemainingUsd: number;
  liftByDay: Array<{ day: string; controlExposed: number; controlActivated: number; variantExposed: number; variantActivated: number }>;
  dataSource: { label: string; syntheticSessions: number; liveSessions: number };
  excludedForcedSessions: number;
  sql: string;
  queries: Array<{ name: string; sql: string }>;
}

const Q = `query($k:String!,$d:DataSourceFilter,$w:Int){ growthMetrics(experimentKey:$k, dataSource:$d, attributionWindowDays:$w){
  attributionWindowDays
  funnel{ variant exposed viewed remixed signedUp activated invitesSent exposureToRemixRate exposureToActivationRate viewToRemixRate remixToSignupRate signupToActivationRate }
  activation{ controlRate variantRate absoluteDiff relativeLift ci95Low ci95High zScore pValue isSignificant minSampleWarning requiredSessionsPerArm targetAbsoluteLift }
  srm{ expectedRatio observedRatio chiSquare pValue isMismatch }
  kFactor{ variant activatedSessions invitesSent referredSignups invitesPerUser inviteConversionRate kFactor }
  kFactorOverall{ activatedSessions invitesSent referredSignups invitesPerUser inviteConversionRate kFactor }
  guardrails{ variant avgCreditsPerActivated costPerActivatedSessionUsd generationErrorRate latencyP50Ms latencyP95Ms rateLimitedSessionShare spamSessions generationFailedSessionRate medianSecondsToActivation }
  guardrailFlags{ metric controlValue variantValue thresholdPct isWorse }
  generationCost{ variant attempts succeeded totalCostUsd avgCostPerGeneration p95CostPerGeneration costPerActivatedSession errorRate latencyP50Ms latencyP95Ms successesWithUnknownCost }
  globalSpendUsd globalBudgetUsd globalBudgetRemainingUsd
  liftByDay{ day controlExposed controlActivated variantExposed variantActivated }
  dataSource{ label syntheticSessions liveSessions } excludedForcedSessions sql queries{ name sql } } }`;

const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? '—' : `${(v * 100).toFixed(d)}%`);
const usd = (v: number | null | undefined, d = 4) => (v === null || v === undefined ? 'unknown' : `$${v.toFixed(d)}`);
const ms = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${(v / 1000).toFixed(1)} s`);
const short = (v: string) => (v === 'control_static' ? 'Control' : v === 'variant_remix_card' ? 'Variant' : v);

export function AdvancedMetrics() {
  const [ds, setDs] = useState<DS>('ALL');
  const [windowDays, setWindowDays] = useState<number>(demoConfig.attributionWindowDaysDefault);
  const [m, setM] = useState<Metrics | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { rows, status } = useEventStream(50);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await gql<{ growthMetrics: Metrics }>(Q, { k: demoConfig.experimentKey, d: ds, w: windowDays });
      setM(r.growthMetrics);
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [ds, windowDays]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void load(), 600);
  }, [rows.length, load]);

  const c = m?.funnel.find((f) => f.variant === 'control_static');
  const v = m?.funnel.find((f) => f.variant === 'variant_remix_card');

  return (
    <div className="dark-zone space-y-6 rounded-2xl p-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-extrabold">Experiment report &amp; SQL</h2>
          <p className="text-sm text-slate-400">Experiment <code>{demoConfig.experimentKey}</code> · exposed, non-forced sessions only · {m?.excludedForcedSessions ?? 0} forced sessions excluded</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-line bg-panel p-1 text-xs">
            {(['ALL', 'LIVE', 'SYNTHETIC'] as DS[]).map((d) => (
              <button key={d} onClick={() => setDs(d)} className={`rounded-lg px-2.5 py-1 ${ds === d ? 'bg-violet text-white' : 'text-slate-300'}`}>
                {d === 'ALL' ? 'All data' : d === 'LIVE' ? 'Live clicks only' : 'Synthetic only'}
              </button>
            ))}
          </div>
          <label className="text-xs text-slate-400">Attribution window
            <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))} className="ml-1 rounded-lg border border-line bg-panel px-2 py-1 text-slate-200">
              {[1, 3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </label>
        </div>
      </div>

      <SyntheticDataBanner />
      {m && <p className="text-xs text-slate-400">Data in view: <b>{m.dataSource.label}</b> ({m.dataSource.syntheticSessions} synthetic, {m.dataSource.liveSessions} live sessions)</p>}
      {err && <ErrorCard title="Couldn't load metrics" message={err} />}

      {m && c && v && (
        <>
          <section className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
            <Panel title="Funnel (sessions, in order)">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-400"><th className="py-1">Step</th><th>Control</th><th>Variant</th></tr></thead>
                <tbody>
                  {([
                    ['Exposed', 'exposed', null],
                    ['Viewed card', 'viewed', null],
                    ['Clicked CTA', 'remixed', 'viewToRemixRate'],
                    ['Signed up', 'signedUp', 'remixToSignupRate'],
                    ['Activated (first gen)', 'activated', 'signupToActivationRate'],
                    ['Invites sent (shares)', 'invitesSent', null],
                  ] as Array<[string, keyof Funnel, keyof Funnel | null]>).map(([label, key, rateKey]) => (
                    <tr key={key} className="border-t border-line/60">
                      <td className="py-1.5">{label}</td>
                      <td className="tabular-nums">{c[key]} {rateKey && <span className="text-xs text-slate-500">({pct(c[rateKey] as number)})</span>}</td>
                      <td className="tabular-nums">{v[key]} {rateKey && <span className="text-xs text-slate-500">({pct(v[rateKey] as number)})</span>}</td>
                    </tr>
                  ))}
                  <tr className="border-t border-line font-semibold"><td className="py-1.5">Exposure → activation</td><td>{pct(c.exposureToActivationRate, 2)}</td><td>{pct(v.exposureToActivationRate, 2)}</td></tr>
                </tbody>
              </table>
            </Panel>
            <Panel title="Primary metric: exposure → first generation">
              <div className="text-3xl font-extrabold tabular-nums">{m.activation.absoluteDiff >= 0 ? '+' : ''}{(m.activation.absoluteDiff * 100).toFixed(2)} pts</div>
              <div className="text-sm text-slate-400">95% CI [{(m.activation.ci95Low * 100).toFixed(2)}, {(m.activation.ci95High * 100).toFixed(2)}] pts</div>
              <div className="mt-2 text-sm" title="Point estimate only. A CI on a ratio needs a different method (e.g. delta method or Fieller), so it isn't shown.">
                Relative lift {m.activation.relativeLift === null ? '—' : pct(m.activation.relativeLift)} <span className="text-xs text-slate-500">(point estimate)</span>
              </div>
              <div className="text-sm">z = {m.activation.zScore.toFixed(2)}, p = {m.activation.pValue.toFixed(4)}</div>
              <div className="mt-3"><Pill tone={m.activation.isSignificant ? 'green' : 'grey'}>{m.activation.isSignificant ? 'Significant at α = 0.05' : 'Not statistically significant'}</Pill></div>
              {m.activation.minSampleWarning && <p className="mt-3 text-sm text-amber-300">Too few conversions for a reliable z-test. Treat this as illustrative only.</p>}
              {m.activation.requiredSessionsPerArm && <p className="mt-2 text-xs text-slate-400">You'd need ~{m.activation.requiredSessionsPerArm.toLocaleString()} sessions per arm to detect a +{(m.activation.targetAbsoluteLift * 100).toFixed(0)}pt lift (80% power, α = 0.05).</p>}
            </Panel>
          </section>

          <section className="grid gap-4 md:grid-cols-3">
            <Panel title="Sample ratio mismatch">
              <Pill tone={m.srm.isMismatch ? 'red' : 'green'}>{m.srm.isMismatch ? 'SRM detected: do not trust results' : 'Split looks healthy'}</Pill>
              <p className="mt-2 text-sm">Control share {pct(m.srm.observedRatio)} (expected {pct(m.srm.expectedRatio, 0)})</p>
              <p className="text-xs text-slate-400">χ² = {m.srm.chiSquare.toFixed(2)}, p = {m.srm.pValue.toFixed(4)} (alarm at p &lt; 0.001)</p>
            </Panel>
            <Panel title="K-factor">
              <p className="font-mono text-xs text-slate-400">K = i × c</p>
              <p className="mt-1 text-2xl font-bold">{m.kFactorOverall.kFactor.toFixed(2)}</p>
              <p className="text-xs text-slate-400">i = {m.kFactorOverall.invitesSent} shares ÷ {m.kFactorOverall.activatedSessions} activated = {m.kFactorOverall.invitesPerUser.toFixed(2)}; c = {m.kFactorOverall.referredSignups} referred signups ÷ {m.kFactorOverall.invitesSent} shares = {pct(m.kFactorOverall.inviteConversionRate)}</p>
              <p className="mt-1 text-xs text-slate-500">{m.kFactor.map((k) => `${short(k.variant)} K=${k.kFactor.toFixed(2)}`).join(' · ')}. K &lt; 1 is normal: virality amplifies other acquisition.</p>
            </Panel>
            <Panel title="Generation cost (real USD from OpenRouter)">
              <p className="text-sm">Live spend {usd(m.globalSpendUsd, 3)} of {usd(m.globalBudgetUsd, 2)} budget</p>
              <div className="mt-1 h-1.5 rounded-full bg-line"><div className="h-1.5 rounded-full bg-cyan" style={{ width: `${Math.min(100, (m.globalSpendUsd / m.globalBudgetUsd) * 100)}%` }} /></div>
              <table className="mt-3 w-full text-xs">
                <thead><tr className="text-left text-slate-400"><th></th><th>Control</th><th>Variant</th></tr></thead>
                <tbody>
                  {([
                    ['Attempts / ok', (g) => `${g.attempts} / ${g.succeeded}`],
                    ['Avg cost / image', (g) => usd(g.avgCostPerGeneration)],
                    ['p95 cost / image', (g) => usd(g.p95CostPerGeneration)],
                    ['Cost / activated', (g) => usd(g.costPerActivatedSession)],
                    ['Error rate', (g) => pct(g.errorRate)],
                    ['Latency p50 / p95', (g) => `${ms(g.latencyP50Ms)} / ${ms(g.latencyP95Ms)}`],
                  ] as Array<[string, (g: Metrics['generationCost'][0]) => string]>).map(([label, f]) => (
                    <tr key={label} className="border-t border-line/60"><td className="py-1 text-slate-400">{label}</td>{m.generationCost.map((g) => <td key={g.variant} className="tabular-nums">{f(g)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[11px] text-slate-500">Synthetic rows carry fictional cost so the panel isn't empty; switch to "Live clicks only" for real spend.</p>
            </Panel>
          </section>

          <Panel title={`Guardrails (red = variant worse than control by more than ${m.guardrailFlags[0]?.thresholdPct ?? 20}%)`}>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {m.guardrailFlags.map((f) => (
                <div key={f.metric} className={`rounded-xl border p-3 text-sm ${f.isWorse ? 'border-rose-500/60 bg-rose-500/10' : 'border-line'}`}>
                  <div className="text-xs text-slate-400">{f.metric}</div>
                  <div className="tabular-nums">C {fmt(f.metric, f.controlValue)} · V {fmt(f.metric, f.variantValue)}</div>
                </div>
              ))}
              {m.guardrails.map((g) => (
                <div key={g.variant} className="rounded-xl border border-line p-3 text-xs text-slate-400">
                  {short(g.variant)}: median time to activation {g.medianSecondsToActivation === null ? '—' : `${Math.round(g.medianSecondsToActivation)} s`}, sessions with a failed generation {pct(g.generationFailedSessionRate)}
                </div>
              ))}
            </div>
          </Panel>

          <section className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
            <Panel title="Lift by exposure day (novelty check)">
              <div className="max-h-72 overflow-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-slate-400"><th>Day</th><th>Control</th><th>Variant</th><th>Diff</th></tr></thead>
                  <tbody>
                    {m.liftByDay.map((d) => {
                      const cr = d.controlExposed ? d.controlActivated / d.controlExposed : 0;
                      const vr = d.variantExposed ? d.variantActivated / d.variantExposed : 0;
                      return (
                        <tr key={d.day} className="border-t border-line/60">
                          <td className="py-1">{d.day}</td>
                          <td className="tabular-nums">{d.controlActivated}/{d.controlExposed}</td>
                          <td className="tabular-nums">{d.variantActivated}/{d.variantExposed}</td>
                          <td className="tabular-nums">{((vr - cr) * 100).toFixed(1)} pts</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">Daily cells are tiny, so these swing wildly. Look for a trend, not a single day.</p>
            </Panel>
            <Panel title="Live event stream" right={<Pill tone={status === 'live' ? 'green' : 'amber'}><Radio size={11} /> <span data-testid="stream-status">{status === 'live' ? 'Live (SSE)' : status === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</span></Pill>}>
              <ul data-testid="event-stream" className="max-h-72 space-y-1 overflow-auto font-mono text-xs">
                {rows.map((r) => (
                  <li key={r.localKey} data-event={r.eventName} data-session={r.sessionId} className={`flex flex-wrap items-center gap-1.5 rounded-lg px-2 py-1 ${r.isForced ? 'bg-slate-700/30 text-slate-400' : 'bg-white/[0.03]'}`}>
                    <span className="text-slate-500">{new Date(r.createdAt).toLocaleTimeString()}</span>
                    <span className="font-semibold text-slate-100">{r.eventName}</span>
                    <span className="text-slate-500">{r.sessionId.slice(0, 8)}</span>
                    <Pill tone={r.variant === 'variant_remix_card' ? 'violet' : 'cyan'}>{short(r.variant)}</Pill>
                    {r.isForced && <Pill tone="grey">forced, excluded</Pill>}
                    {r.isSynthetic && <Pill tone="amber">synthetic</Pill>}
                    {r.deduplicated && <Pill tone="grey">deduplicated</Pill>}
                  </li>
                ))}
                {!rows.length && <li className="text-slate-500">No events yet.</li>}
              </ul>
            </Panel>
          </section>

          <SqlPanel queries={m.queries} sql={m.sql} />
        </>
      )}
    </div>
  );
}

function fmt(metric: string, v: number | null) {
  if (v === null) return '—';
  if (/USD/.test(metric)) return `$${v.toFixed(4)}`;
  if (/rate|share/i.test(metric)) return `${(v * 100).toFixed(1)}%`;
  if (/ms/.test(metric)) return `${(v / 1000).toFixed(1)} s`;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function Panel({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-panel p-4">
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">{title}</h2>{right}</div>
      {children}
    </div>
  );
}

function SqlPanel({ queries, sql }: { queries: Array<{ name: string; sql: string }>; sql: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="rounded-2xl border border-line bg-panel">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 p-4 text-left text-sm font-semibold">
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />} Sanity-check SQL <span className="font-normal text-slate-500">(the exact strings that just ran)</span>
      </button>
      {open && (
        <div className="space-y-4 px-4 pb-4">
          {queries.map((q) => (
            <div key={q.name}>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-semibold text-cyan">{q.name}{q.sql === sql ? ' (growthMetrics.sql)' : ''}</span>
                <button onClick={() => { void navigator.clipboard.writeText(q.sql); setCopied(q.name); }} className="inline-flex items-center gap-1 text-slate-400 hover:text-white"><Copy size={12} /> {copied === q.name ? 'Copied' : 'Copy'}</button>
              </div>
              <pre data-testid={`sql-${q.name}`} className="max-h-80 overflow-auto rounded-xl bg-ink p-3 text-[11px] leading-relaxed text-slate-300">{q.sql}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
