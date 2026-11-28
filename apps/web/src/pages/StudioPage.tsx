import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Copy, Loader2, RotateCcw, Share2, Wand2, X } from 'lucide-react';
import { CARD_FIELDS, GqlError, gql, type OcCard } from '../lib/graphqlClient';
import { useSession } from '../lib/session';
import { CreditBadge, ErrorCard, Pill, PlaceholderBadge } from '../components/Badges';

interface Limits { configured: boolean; unavailableReason: string | null; model: string; usedGenerations: number; maxGenerations: number; spentUsd: number; maxSessionSpendUsd: number; globalBudgetRemainingUsd: number; timeoutMs: number }
interface RemixResult { imageUrl: string; activatedNow: boolean; receipt: { charged: number; balanceBefore: number; balanceAfter: number }; generation: { jobId: string; model: string; latencyMs: number; costUsd: number | null } }

const EXPRESSIONS = [['', 'None'], ['smile', 'Smile'], ['determined', 'Determined'], ['surprised', 'Surprised']] as const;
const LIGHTING = [['', 'None'], ['neon_cyberpunk', 'Neon Cyberpunk'], ['golden_hour', 'Golden Hour']] as const;

const ERROR_TITLES: Record<string, string> = {
  GENERATION_TIMEOUT: 'Generation timed out',
  PROVIDER_ERROR: 'The image service had a problem',
  CONTENT_REFUSED: 'Prompt refused',
  SESSION_CAP_REACHED: 'Demo limit reached',
  GLOBAL_BUDGET_REACHED: 'Demo budget reached',
  GENERATION_UNAVAILABLE: 'Image generation unavailable',
  RATE_LIMITED: 'Too many requests',
  INSUFFICIENT_CREDITS: 'Not enough credits',
  GENERATION_IN_PROGRESS: 'Already generating',
};

export function StudioPage() {
  const [params] = useSearchParams();
  const s = useSession();
  const remixId = params.get('remix');
  const cardId = remixId ?? params.get('card') ?? '';
  const prefilled = Boolean(remixId);

  const [card, setCard] = useState<OcCard | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [prompt, setPrompt] = useState('');
  const [expression, setExpression] = useState('');
  const [lighting, setLighting] = useState('');
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<RemixResult | null>(null);
  const [error, setError] = useState<GqlError | null>(null);
  const [shared, setShared] = useState<OcCard | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    const r = await gql<{ demoAccount: { creditBalance: number } | null; generationLimits: Limits }>(
      `query($s:String!){ demoAccount(sessionId:$s){ creditBalance } generationLimits(sessionId:$s){ configured unavailableReason model usedGenerations maxGenerations spentUsd maxSessionSpendUsd globalBudgetRemainingUsd timeoutMs } }`,
      { s: s.sessionId },
    );
    setBalance(r.demoAccount?.creditBalance ?? null);
    setLimits(r.generationLimits);
  }, [s.sessionId]);

  useEffect(() => {
    if (!cardId) return;
    gql<{ ocCard: OcCard | null }>(`query($id:ID!){ ocCard(id:$id){ ${CARD_FIELDS} } }`, { id: cardId }).then((r) => {
      setCard(r.ocCard);
      if (r.ocCard && prefilled) setPrompt(r.ocCard.promptTags);
    });
    void refresh();
  }, [cardId, prefilled, refresh]);

  useEffect(() => {
    if (!running) return;
    const t0 = Date.now();
    const iv = setInterval(() => setElapsed((Date.now() - t0) / 1000), 100);
    return () => clearInterval(iv);
  }, [running]);

  const blockedReason = !limits ? null
    : !limits.configured ? limits.unavailableReason
    : limits.usedGenerations >= limits.maxGenerations ? `Demo limit reached: ${limits.maxGenerations} images per session.`
    : limits.spentUsd >= limits.maxSessionSpendUsd ? `Demo spend limit reached for this session ($${limits.maxSessionSpendUsd.toFixed(2)}).`
    : limits.globalBudgetRemainingUsd <= 0 ? 'Demo budget reached for this server.'
    : card && balance !== null && balance < card.estimatedCredits ? 'Not enough credits for this recipe.'
    : null;

  const generate = async () => {
    if (!card) return;
    setRunning(true);
    setElapsed(0);
    setError(null);
    setResult(null);
    setShared(null);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    // Send the prompt as an override only if the user changed the recipe (or is on the empty control studio).
    const override = prefilled && prompt.trim() === card.promptTags.trim() ? null : prompt;
    try {
      const r = await gql<{ generateRemix: RemixResult }>(
        `mutation($c:ID!,$s:String!,$m:ModifiersInput,$p:String){ generateRemix(ocCardId:$c, sessionId:$s, modifiers:$m, promptOverride:$p){
          imageUrl activatedNow receipt{ charged balanceBefore balanceAfter } generation{ jobId model latencyMs costUsd } } }`,
        { c: card.id, s: s.sessionId, m: { expression: expression || null, lighting: lighting || null }, p: override },
        ctrl.signal,
      );
      setResult(r.generateRemix);
      setBalance(r.generateRemix.receipt.balanceAfter);
    } catch (e) {
      if ((e as Error).name === 'AbortError') setError(new GqlError('You stopped waiting. If the server finishes the image, credits for it may still be charged.', 'CANCELLED', true));
      else setError(e instanceof GqlError ? e : new GqlError((e as Error).message, undefined, true));
    } finally {
      setRunning(false);
      abortRef.current = null;
      void refresh();
    }
  };

  const share = async () => {
    if (!card || !result) return;
    try {
      const r = await gql<{ shareRemix: OcCard }>(`mutation($s:String!,$p:ID!,$j:ID){ shareRemix(sessionId:$s, parentCardId:$p, jobId:$j){ ${CARD_FIELDS} } }`, {
        s: s.sessionId, p: card.id, j: result.generation.jobId,
      });
      setShared(r.shareRemix);
    } catch (e) {
      setError(e as GqlError);
    }
  };

  if (!cardId) return <ErrorCard title="No card selected" message="Open a recipe card first." />;
  if (balance === null && limits) return <ErrorCard title="Sign up first" message="This studio needs a demo account." action={<Link className="underline" to="/">Back to cards</Link>} />;

  const timeoutS = Math.round((limits?.timeoutMs ?? 45000) / 1000);
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
      <div className="rounded-3xl border border-line bg-panel p-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">Studio</h1>
          <CreditBadge balance={balance} />
        </div>
        <p className="mt-1 text-sm text-slate-400">
          {prefilled ? <>Pre-filled from <b>{card?.title}</b>. Tweak it or just hit Generate.</> : 'Describe the character you want to generate.'}
        </p>
        <label className="mt-5 block text-xs font-semibold uppercase tracking-wider text-slate-400" htmlFor="prompt">Prompt</label>
        <textarea id="prompt" data-testid="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} maxLength={600}
          placeholder={prefilled ? '' : 'e.g. 1girl, short blue hair, school uniform, rooftop at sunset…'}
          className="mt-1 w-full rounded-xl border border-line bg-ink p-3 text-sm outline-none focus:border-violet" />
        {prefilled && card && (
          <div className="mt-4 space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2"><span className="text-slate-400">Model</span><Pill tone="cyan">{card.modelName}</Pill><PlaceholderBadge /></div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-slate-400">LoRAs</span>
              {card.loraStack.map((l) => <Pill key={l.name} title="Shown for the recipe; approximated in the prompt">{l.name} · {l.weight}</Pill>)}
            </div>
            <div className="flex items-center gap-2"><span className="text-slate-400">Negative</span><span className="text-slate-300">{card.negativePrompt}</span></div>
            <ModifierRow label="Expression" options={EXPRESSIONS} value={expression} onChange={setExpression} />
            <ModifierRow label="Lighting" options={LIGHTING} value={lighting} onChange={setLighting} />
          </div>
        )}
        <div className="mt-6 flex items-center gap-3">
          <button data-testid="generate" onClick={generate} disabled={running || Boolean(blockedReason) || !prompt.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-violet px-6 py-3 font-bold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {running ? <Loader2 className="animate-spin" size={18} /> : <Wand2 size={18} />} Generate {card ? `(${card.estimatedCredits} credits)` : ''}
          </button>
          {running && (
            <button onClick={() => abortRef.current?.abort()} className="inline-flex items-center gap-1 rounded-xl border border-line px-3 py-3 text-sm hover:bg-white/5"><X size={15} /> Cancel</button>
          )}
        </div>
        {blockedReason && <p data-testid="blocked-reason" className="mt-2 text-sm text-amber-300">{blockedReason}</p>}
        {limits && (
          <p className="mt-3 text-xs text-slate-500">
            Real generation via OpenRouter ({limits.model}). Session: {limits.usedGenerations}/{limits.maxGenerations} images, ${limits.spentUsd.toFixed(3)} of ${limits.maxSessionSpendUsd.toFixed(2)}.
          </p>
        )}
      </div>

      <div className="space-y-4">
        {running && (
          <div data-testid="progress" className="rounded-3xl border border-line bg-panel p-6">
            <div className="flex items-center justify-between text-sm"><span>Generating with {limits?.model}…</span><span className="tabular-nums text-slate-400">{elapsed.toFixed(1)} s / {timeoutS} s</span></div>
            <div className="mt-3 h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-gradient-to-r from-violet to-cyan transition-all" style={{ width: `${Math.min(100, (elapsed / timeoutS) * 100)}%` }} /></div>
          </div>
        )}
        {error && (
          <ErrorCard
            title={ERROR_TITLES[error.code ?? ''] ?? 'Generation failed'}
            message={error.message + (error.code === 'GENERATION_TIMEOUT' || error.code === 'PROVIDER_ERROR' || error.code === 'CANCELLED' ? ' No credits were taken.' : '')}
            action={!blockedReason && error.code !== 'CONTENT_REFUSED' ? (
              <button data-testid="try-again" onClick={generate} className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-3 py-1.5 text-sm hover:bg-white/15"><RotateCcw size={14} /> Try again</button>
            ) : undefined}
          />
        )}
        {result && (
          <div data-testid="result" className="overflow-hidden rounded-3xl border border-line bg-panel">
            <img src={result.imageUrl} alt="Your generated remix" className="aspect-square w-full object-cover" />
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap gap-2 text-xs">
                <Pill tone="cyan">Generated via OpenRouter · {result.generation.model} · {result.generation.costUsd === null ? 'cost unknown' : `$${result.generation.costUsd.toFixed(4)}`} · {(result.generation.latencyMs / 1000).toFixed(1)} s</Pill>
                <Pill>−{result.receipt.charged} credits ({result.receipt.balanceBefore.toLocaleString()} → {result.receipt.balanceAfter.toLocaleString()})</Pill>
              </div>
              {!shared ? (
                <button data-testid="share" onClick={share} className="inline-flex items-center gap-2 rounded-xl bg-cyan px-4 py-2 font-semibold text-ink hover:brightness-110"><Share2 size={16} /> Share your remix</button>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <input readOnly data-testid="share-url" value={shared.shareUrl} className="flex-1 rounded-lg border border-line bg-ink px-3 py-2 text-sm" />
                    <button onClick={() => { void navigator.clipboard.writeText(shared.shareUrl); setCopied(true); }} className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-sm hover:bg-white/5"><Copy size={14} /> {copied ? 'Copied' : 'Copy'}</button>
                  </div>
                  <p className="text-xs text-slate-400">Link preview (the og:image Discord / X / Slack will show):</p>
                  <img src={`/og/${encodeURIComponent(shared.id)}.png`} alt="Share preview" className="w-full rounded-xl border border-line" />
                </div>
              )}
            </div>
          </div>
        )}
        {!running && !result && !error && (
          <div className="flex aspect-square items-center justify-center rounded-3xl border border-dashed border-line text-sm text-slate-500">Your image appears here.</div>
        )}
      </div>
    </div>
  );
}

function ModifierRow({ label, options, value, onChange }: { label: string; options: ReadonlyArray<readonly [string, string]>; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-20 text-slate-400">{label}</span>
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)} className={`rounded-lg border px-2.5 py-1 text-xs ${value === v ? 'border-violet bg-violet/20 text-white' : 'border-line text-slate-300 hover:bg-white/5'}`}>{l}</button>
      ))}
    </div>
  );
}
