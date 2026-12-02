import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Copy, ExternalLink, Layers, Loader2, Palette, RotateCcw, Share2, Wand2, X } from 'lucide-react';
import { describePalette, PROMPT_STYLES, styleForLoraName, type PromptStyle } from '@r2r/shared';
import { CARD_FIELDS, GqlError, gql, type OcCard } from '../lib/graphqlClient';
import { useSession } from '../lib/session';
import { CreditBadge, ErrorCard, Pill, PlaceholderBadge } from '../components/Badges';

interface Limits { configured: boolean; unavailableReason: string | null; model: string; usedGenerations: number; maxGenerations: number; spentUsd: number; maxSessionSpendUsd: number; globalBudgetRemainingUsd: number; timeoutMs: number }
interface RemixResult { imageUrl: string; activatedNow: boolean; receipt: { charged: number; balanceBefore: number; balanceAfter: number }; generation: { jobId: string; model: string; latencyMs: number; costUsd: number | null } }

const EXPRESSIONS = [['', 'None'], ['smile', 'Smile'], ['determined', 'Determined'], ['surprised', 'Surprised']] as const;
const LIGHTING = [['', 'None'], ['neon_cyberpunk', 'Neon Cyberpunk'], ['golden_hour', 'Golden Hour']] as const;
const PRESET_PALETTES: Array<[string, string[]]> = [
  ['Sunset', ['#ff7e5f', '#feb47b', '#6a3093', '#2b1055']],
  ['Ocean', ['#0f2027', '#2c5364', '#38bdf8', '#e0f2fe']],
  ['Neon', ['#0b0d14', '#22d3ee', '#f0abfc', '#a3e635']],
  ['Pastel', ['#fbcfe8', '#c4b5fd', '#bae6fd', '#fef9c3']],
  ['Forest', ['#14532d', '#4d7c0f', '#d9f99d', '#78350f']],
  ['Mono', ['#111111', '#555555', '#bbbbbb', '#f5f5f5']],
];
const MAX_PALETTE = 5;

const ERROR_TITLES: Record<string, string> = {
  GENERATION_TIMEOUT: 'Generation timed out',
  PROVIDER_ERROR: 'The image service had a problem',
  CONTENT_REFUSED: 'Prompt refused',
  SESSION_CAP_REACHED: 'Beta limit reached',
  GLOBAL_BUDGET_REACHED: 'Beta budget reached',
  GENERATION_UNAVAILABLE: 'Image generation unavailable',
  RATE_LIMITED: 'Too many requests',
  INSUFFICIENT_CREDITS: 'Not enough credits',
  GENERATION_IN_PROGRESS: 'Already generating',
  AUTH_REQUIRED: 'Please sign in',
};

const hasSnippet = (prompt: string, st: PromptStyle) => prompt.toLowerCase().includes(st.snippet.toLowerCase());
function toggleSnippet(prompt: string, st: PromptStyle): string {
  if (hasSnippet(prompt, st)) {
    const re = new RegExp(`\\s*,?\\s*${st.snippet.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    return prompt.replace(re, '').replace(/^\s*,\s*/, '').trim();
  }
  const base = prompt.trim().replace(/,\s*$/, '');
  return base ? `${base}, ${st.snippet}` : st.snippet;
}

export function StudioPage() {
  const [params] = useSearchParams();
  const s = useSession();
  const remixId = params.get('remix');
  const cardParam = remixId ?? params.get('card');
  const prefilled = Boolean(remixId);

  const [card, setCard] = useState<OcCard | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [hasAccount, setHasAccount] = useState<boolean | null>(null);
  const [limits, setLimits] = useState<Limits | null>(null);
  const [prompt, setPrompt] = useState('');
  const [palette, setPalette] = useState<string[]>([]);
  const [expression, setExpression] = useState('');
  const [lighting, setLighting] = useState('');
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<RemixResult | null>(null);
  const [error, setError] = useState<GqlError | null>(null);
  const [shareTitle, setShareTitle] = useState('');
  const [sharing, setSharing] = useState(false);
  const [shared, setShared] = useState<OcCard | null>(null);
  const [copied, setCopied] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    const r = await gql<{ demoAccount: { creditBalance: number } | null; generationLimits: Limits }>(
      `query($s:String!){ demoAccount(sessionId:$s){ creditBalance } generationLimits(sessionId:$s){ configured unavailableReason model usedGenerations maxGenerations spentUsd maxSessionSpendUsd globalBudgetRemainingUsd timeoutMs } }`,
      { s: s.sessionId },
    );
    setBalance(r.demoAccount?.creditBalance ?? null);
    setHasAccount(Boolean(r.demoAccount));
    setLimits(r.generationLimits);
  }, [s.sessionId]);

  // Load the card (or, with none given, the first card as a blank base for free-form prompts).
  useEffect(() => {
    const load = cardParam
      ? gql<{ ocCard: OcCard | null }>(`query($id:ID!){ ocCard(id:$id){ ${CARD_FIELDS} } }`, { id: cardParam }).then((r) => r.ocCard)
      : gql<{ allOcCards: OcCard[] }>(`{ allOcCards { ${CARD_FIELDS} } }`).then((r) => r.allOcCards[0] ?? null);
    void load.then((c) => {
      setCard(c);
      if (c && prefilled) {
        // Recipe prompt plus the text of each of the card's styles, so what you see is exactly what is sent.
        let p = c.promptTags;
        c.loraStack.forEach((l) => {
          const st = styleForLoraName(l.name);
          if (st && !hasSnippet(p, st)) p = toggleSnippet(p, st);
        });
        setPrompt(p);
        setShareTitle(`${c.title} remix`);
      } else if (c) {
        setShareTitle('My creation');
      }
    });
  }, [cardParam, prefilled]);

  useEffect(() => {
    if (s.authReady) void refresh();
  }, [refresh, s.authReady]);

  useEffect(() => {
    if (!running) return;
    const t0 = Date.now();
    const iv = setInterval(() => setElapsed((Date.now() - t0) / 1000), 100);
    return () => clearInterval(iv);
  }, [running]);

  const recipeStyleIds = useMemo(() => new Set((card?.loraStack ?? []).map((l) => styleForLoraName(l.name)?.id).filter(Boolean)), [card]);
  const activeStyles = PROMPT_STYLES.filter((st) => hasSnippet(prompt, st));
  const paletteText = describePalette(palette);

  const blockedReason = !limits ? null
    : !limits.configured ? limits.unavailableReason
    : limits.usedGenerations >= limits.maxGenerations ? `Beta limit reached: ${limits.maxGenerations} images per account.`
    : limits.spentUsd >= limits.maxSessionSpendUsd ? `Beta spend limit reached for this account ($${limits.maxSessionSpendUsd.toFixed(2)}).`
    : limits.globalBudgetRemainingUsd <= 0 ? 'Beta budget reached for this server.'
    : card && balance !== null && balance < card.estimatedCredits ? 'Not enough credits for this recipe.'
    : null;

  const togglePaletteColor = (c: string) =>
    setPalette((p) => (p.includes(c) ? p.filter((x) => x !== c) : p.length >= MAX_PALETTE ? p : [...p, c]));

  const generate = async () => {
    if (!card) return;
    setRunning(true);
    setElapsed(0);
    setError(null);
    setResult(null);
    setShared(null);
    setCopied(false);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const override = prefilled && prompt.trim() === card.promptTags.trim() ? null : prompt;
    try {
      const r = await gql<{ generateRemix: RemixResult }>(
        `mutation($c:ID!,$s:String!,$m:ModifiersInput,$p:String,$pal:[String!],$st:[String!]){ generateRemix(ocCardId:$c, sessionId:$s, modifiers:$m, promptOverride:$p, palette:$pal, styleIds:$st){
          imageUrl activatedNow receipt{ charged balanceBefore balanceAfter } generation{ jobId model latencyMs costUsd } } }`,
        { c: card.id, s: s.sessionId, m: { expression: expression || null, lighting: lighting || null }, p: override, pal: palette, st: activeStyles.map((x) => x.id) },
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
    setSharing(true);
    try {
      const r = await gql<{ shareRemix: OcCard }>(`mutation($s:String!,$p:ID!,$j:ID,$t:String){ shareRemix(sessionId:$s, parentCardId:$p, jobId:$j, title:$t){ ${CARD_FIELDS} } }`, {
        s: s.sessionId, p: card.id, j: result.generation.jobId, t: shareTitle,
      });
      setShared(r.shareRemix);
    } catch (e) {
      setError(e as GqlError);
    } finally {
      setSharing(false);
    }
  };

  const carry = cardParam ? `?${remixId ? 'remix' : 'card'}=${encodeURIComponent(cardParam)}${card ? `&ref=${encodeURIComponent(card.referralCode)}` : ''}` : '';
  if (s.authReady && hasAccount === false) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-line bg-white p-7 text-center shadow-sm">
        <h1 className="text-xl font-bold">Sign in to generate</h1>
        <p className="mt-1 text-sm text-muted">New accounts get {(50000).toLocaleString()} beta credits.</p>
        <div className="mt-5 flex justify-center gap-2">
          <Link to={`/signup${carry}`} className="rounded-full bg-violet px-5 py-2 font-semibold text-white">Create account</Link>
          <Link to={`/signin${carry}`} className="rounded-full border border-violet px-5 py-2 font-semibold text-violet">Sign in</Link>
        </div>
      </div>
    );
  }

  const timeoutS = Math.round((limits?.timeoutMs ?? 45000) / 1000);
  const section = 'mt-5 border-t border-line pt-4';
  const h3 = 'mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted';
  return (
    <div className="mx-auto grid max-w-6xl gap-6 lg:grid-cols-[1.05fr_1fr]">
      <div className="rounded-3xl border border-line bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold">Studio</h1>
          <CreditBadge balance={balance} />
        </div>
        <p className="mt-1 text-sm text-muted">
          {prefilled ? <>Filled in from <b>{card?.title}</b>. Tweak it or just hit Generate.</> : 'Describe what you want to make.'}
        </p>

        <label className="mt-5 block text-xs font-semibold uppercase tracking-wider text-muted" htmlFor="prompt">Prompt (this exact text is sent)</label>
        <textarea id="prompt" data-testid="prompt" value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} maxLength={600}
          placeholder={prefilled ? '' : 'e.g. 1girl, short blue hair, school uniform, rooftop at sunset…'}
          className="mt-1 w-full rounded-xl border border-line bg-white p-3 text-sm outline-none focus:border-violet" />
        <div className="text-right text-[11px] text-muted">{prompt.length}/600</div>

        <section className={section}>
          <h3 className={h3}><Layers size={13} /> Styles (LoRA-style prompts)</h3>
          <div className="flex flex-wrap gap-1.5" data-testid="style-chips">
            {PROMPT_STYLES.map((st) => {
              const on = hasSnippet(prompt, st);
              return (
                <button key={st.id} type="button" onClick={() => setPrompt((p) => toggleSnippet(p, st))} title={`Adds: "${st.snippet}"`} aria-pressed={on}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs transition ${on ? 'border-violet bg-violet text-white' : 'border-line bg-white text-slate-700 hover:border-violet'}`}>
                  {on && <Check size={12} />}{st.name}{recipeStyleIds.has(st.id) && <span className={`ml-0.5 h-1.5 w-1.5 rounded-full ${on ? 'bg-white' : 'bg-violet'}`} title="Part of this card's recipe" />}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted">Click a style to add its text to the prompt; click again to remove it. These are prompt styles, not real LoRA weights. The image API can't load LoRAs.</p>
        </section>

        <section className={section}>
          <h3 className={h3}><Palette size={13} /> Colour palette</h3>
          {card && card.colorPalette.length > 0 && (
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="w-24 text-xs text-muted">This card</span>
              {card.colorPalette.map((c) => <Swatch key={c} color={c} on={palette.includes(c)} onClick={() => togglePaletteColor(c)} />)}
              <button type="button" onClick={() => setPalette(card.colorPalette.slice(0, MAX_PALETTE))} className="text-xs font-semibold text-violet">use all</button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {PRESET_PALETTES.map(([name, cols]) => (
              <button key={name} type="button" onClick={() => setPalette(cols)} className={`flex items-center gap-1.5 rounded-full border px-2 py-1 text-xs ${palette.join() === cols.join() ? 'border-violet bg-violet-soft' : 'border-line hover:border-violet'}`}>
                <span className="flex">{cols.map((c) => <span key={c} className="-ml-1 h-4 w-4 rounded-full border border-white first:ml-0" style={{ background: c }} />)}</span>{name}
              </button>
            ))}
            <label className="flex cursor-pointer items-center gap-1 rounded-full border border-dashed border-line px-2 py-1 text-xs text-muted hover:border-violet">
              + custom<input type="color" className="sr-only" onChange={(e) => togglePaletteColor(e.target.value)} />
            </label>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs" data-testid="palette-preview">
            {palette.length ? (
              <>
                {palette.map((c) => <Swatch key={c} color={c} on small onClick={() => togglePaletteColor(c)} />)}
                <span className="text-muted">adds “{paletteText}”</span>
                <button type="button" onClick={() => setPalette([])} className="text-muted underline">clear</button>
              </>
            ) : <span className="text-muted">No palette picked. Pick up to {MAX_PALETTE} colours to steer the image.</span>}
          </div>
        </section>

        <section className={`${section} space-y-2 text-sm`}>
          {prefilled && card && (
            <div className="flex flex-wrap items-center gap-2"><span className="w-24 text-xs text-muted">Model</span><Pill tone="cyan">{card.modelName}</Pill><PlaceholderBadge /></div>
          )}
          <ModifierRow label="Expression" options={EXPRESSIONS} value={expression} onChange={setExpression} />
          <ModifierRow label="Lighting" options={LIGHTING} value={lighting} onChange={setLighting} />
        </section>

        <div className="mt-6 flex items-center gap-3">
          <button data-testid="generate" onClick={generate} disabled={running || Boolean(blockedReason) || !prompt.trim() || !card}
            className="inline-flex items-center gap-2 rounded-full bg-violet px-6 py-3 font-bold text-white hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">
            {running ? <Loader2 className="animate-spin" size={18} /> : <Wand2 size={18} />} Generate {card ? `(${card.estimatedCredits} credits)` : ''}
          </button>
          {running && (
            <button onClick={() => abortRef.current?.abort()} className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-3 text-sm hover:bg-slate-50"><X size={15} /> Cancel</button>
          )}
        </div>
        {blockedReason && <p data-testid="blocked-reason" className="mt-2 text-sm text-amber-700">{blockedReason}</p>}
        {limits && (
          <p className="mt-3 text-xs text-muted">
            Real generation via OpenRouter ({limits.model}). Used {limits.usedGenerations}/{limits.maxGenerations} images, ${limits.spentUsd.toFixed(3)} of ${limits.maxSessionSpendUsd.toFixed(2)}.
          </p>
        )}
      </div>

      <div className="space-y-4">
        {running && (
          <div data-testid="progress" className="rounded-3xl border border-line bg-white p-6 shadow-sm">
            <div className="flex items-center justify-between text-sm"><span>Generating with {limits?.model}…</span><span className="tabular-nums text-muted">{elapsed.toFixed(1)} s / {timeoutS} s</span></div>
            <div className="mt-3 h-2 rounded-full bg-line"><div className="h-2 rounded-full bg-gradient-to-r from-violet to-fuchsia-400 transition-all" style={{ width: `${Math.min(100, (elapsed / timeoutS) * 100)}%` }} /></div>
          </div>
        )}
        {error && (
          <ErrorCard
            title={ERROR_TITLES[error.code ?? ''] ?? 'Something went wrong'}
            message={error.message + (error.code === 'GENERATION_TIMEOUT' || error.code === 'PROVIDER_ERROR' || error.code === 'CANCELLED' ? ' No credits were taken.' : '')}
            action={error.code === 'AUTH_REQUIRED' ? <Link className="font-semibold underline" to={`/signin${carry}`}>Sign in</Link>
              : !blockedReason && error.code !== 'CONTENT_REFUSED' ? (
              <button data-testid="try-again" onClick={generate} className="inline-flex items-center gap-1 rounded-lg bg-white px-3 py-1.5 text-sm shadow-sm hover:bg-slate-50"><RotateCcw size={14} /> Try again</button>
            ) : undefined}
          />
        )}
        {result && (
          <div data-testid="result" className="overflow-hidden rounded-3xl border border-line bg-white shadow-sm">
            <img src={result.imageUrl} alt="Your generated image" className="w-full object-cover" />
            <div className="space-y-3 p-4">
              <div className="flex flex-wrap gap-2 text-xs">
                <Pill tone="cyan">Generated via OpenRouter · {result.generation.model} · {result.generation.costUsd === null ? 'cost unknown' : `$${result.generation.costUsd.toFixed(4)}`} · {(result.generation.latencyMs / 1000).toFixed(1)} s</Pill>
                <Pill>−{result.receipt.charged} credits ({result.receipt.balanceBefore.toLocaleString()} → {result.receipt.balanceAfter.toLocaleString()})</Pill>
              </div>
              {!shared ? (
                <div className="space-y-2 rounded-2xl bg-ink p-3">
                  <label className="block text-xs font-semibold text-muted" htmlFor="share-title">Title for your shared card</label>
                  <div className="flex gap-2">
                    <input id="share-title" value={shareTitle} maxLength={80} onChange={(e) => setShareTitle(e.target.value)} className="flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-violet" />
                    <button data-testid="share" onClick={share} disabled={sharing} className="inline-flex items-center gap-2 rounded-full bg-violet px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60">
                      {sharing ? <Loader2 className="animate-spin" size={16} /> : <Share2 size={16} />} Share
                    </button>
                  </div>
                  <p className="text-[11px] text-muted">The card will show this image, the prompt you used, the styles you picked and the colours in the picture. It gets its own referral link.</p>
                </div>
              ) : (
                <SharePanel card={shared} copied={copied} onCopy={() => { void navigator.clipboard.writeText(shared.shareUrl); setCopied(true); }} />
              )}
            </div>
          </div>
        )}
        {!running && !result && !error && (
          <div className="flex aspect-square items-center justify-center rounded-3xl border border-dashed border-line bg-white text-sm text-muted">Your image appears here.</div>
        )}
      </div>
    </div>
  );
}

function SharePanel({ card, copied, onCopy }: { card: OcCard; copied: boolean; onCopy: () => void }) {
  const xUrl = `https://x.com/intent/post?text=${encodeURIComponent(`I remixed "${card.title}". Remix it yourself:`)}&url=${encodeURIComponent(card.shareUrl)}`;
  const isLocal = /\/\/(localhost|127\.0\.0\.1)/.test(card.shareUrl);
  return (
    <div className="space-y-3" data-testid="share-panel">
      <p className="text-sm font-semibold text-emerald-700">Shared! It's now on the home feed and your profile.</p>
      <div className="flex items-center gap-2">
        <input readOnly data-testid="share-url" value={card.shareUrl} className="flex-1 rounded-lg border border-line bg-white px-3 py-2 text-sm" />
        <button onClick={onCopy} className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-sm hover:bg-slate-50"><Copy size={14} /> {copied ? 'Copied' : 'Copy'}</button>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Link to={`/remix/${encodeURIComponent(card.id)}`} className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 hover:border-violet"><ExternalLink size={14} /> Open card</Link>
        <a href={xUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-full border border-line px-3 py-1.5 hover:border-violet">Post on X</a>
        <Pill tone="violet">referral code {card.referralCode}</Pill>
      </div>
      {isLocal && <p className="text-[11px] text-amber-700">This link points at localhost, so it only opens on this computer. Set PUBLIC_BASE_URL in apps/api/.env to a public address to share it with others.</p>}
      <p className="text-xs text-muted">Link preview (what Discord / X / Slack show):</p>
      <img src={`/og/${encodeURIComponent(card.id)}.png`} alt="Share preview" className="w-full rounded-xl border border-line" />
    </div>
  );
}

function Swatch({ color, on, onClick, small = false }: { color: string; on: boolean; onClick: () => void; small?: boolean }) {
  return (
    <button type="button" onClick={onClick} title={color} aria-pressed={on}
      className={`relative rounded-lg border shadow-sm transition ${small ? 'h-6 w-6' : 'h-8 w-8'} ${on ? 'border-violet ring-2 ring-violet/40' : 'border-line hover:scale-105'}`} style={{ background: color }}>
      {on && !small && <Check size={14} className="absolute inset-0 m-auto text-white drop-shadow" />}
    </button>
  );
}

function ModifierRow({ label, options, value, onChange }: { label: string; options: ReadonlyArray<readonly [string, string]>; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-24 text-xs text-muted">{label}</span>
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange(v)} className={`rounded-full border px-2.5 py-1 text-xs ${value === v ? 'border-violet bg-violet-soft text-violet' : 'border-line text-slate-700 hover:border-violet'}`}>{l}</button>
      ))}
    </div>
  );
}
