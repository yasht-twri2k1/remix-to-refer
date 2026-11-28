import { Coins, Layers, Palette, Repeat2, Sparkles, Tag } from 'lucide-react';
import { Link } from 'react-router-dom';
import { demoConfig, styleForLoraName } from '@r2r/shared';
import type { OcCard } from '../lib/graphqlClient';
import { Avatar, PlaceholderBadge, Pill, SyntheticTag } from './Badges';

export function CardArt({ card }: { card: OcCard }) {
  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-white">
      <img src={card.imageUrl} alt={`${card.title} artwork`} className="w-full object-cover" />
    </div>
  );
}

export function CreatorBadge({ card }: { card: OcCard }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link to={`/u/${encodeURIComponent(card.creatorHandle)}`} className="flex items-center gap-2 text-sm font-medium hover:text-violet">
        <Avatar name={card.creatorHandle} /> @{card.creatorHandle}
      </Link>
      <Pill>ref {card.referralCode}</Pill>
      {card.isSynthetic && <SyntheticTag />}
      {card.parentCardId && (
        <Link to={`/remix/${encodeURIComponent(card.parentCardId)}`}><Pill tone="violet">remix of {card.parentTitle ?? card.parentCardId}</Pill></Link>
      )}
    </div>
  );
}

/** Feed tile: image at its natural size, tag chips over the bottom edge, creator + remix count below. */
export function FeedCard({ card, featured = false }: { card: OcCard; featured?: boolean }) {
  return (
    <Link to={`/remix/${encodeURIComponent(card.id)}`} data-testid="feed-card" className={`ring-grad group block rounded-2xl bg-white shadow-sm ${featured ? 'is-featured' : ''}`}>
      <div className="relative overflow-hidden rounded-t-2xl">
        <img src={card.imageUrl} alt={card.title} loading="lazy" className="w-full transition duration-300 group-hover:scale-[1.02]" />
        {card.tags.length > 0 && (
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap gap-1 bg-gradient-to-t from-black/60 to-transparent p-2 pt-6">
            {card.tags.slice(0, 3).map((t) => <span key={t} className="rounded-md bg-black/40 px-1.5 py-0.5 text-[11px] font-medium text-white">#{t}</span>)}
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <Avatar name={card.creatorHandle} size={26} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold">{card.title}</div>
          <div className="truncate text-xs text-muted">{card.parentCardId ? `remix · @${card.creatorHandle}` : `@${card.creatorHandle}`}</div>
        </div>
        <span className="flex items-center gap-1 text-xs text-muted" title="Remixes shared from this card"><Repeat2 size={14} /> {card.remixCount}</span>
      </div>
    </Link>
  );
}

/** Treatment-only recipe details: model chip, prompt-style chips, palette, tags, credit cost. */
export function RecipeDetails({ card }: { card: OcCard }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="cyan"><Sparkles size={12} /> {card.modelName}</Pill>
        {card.generatedWithModel && <Pill title="The real model that produced this image">made with {card.generatedWithModel}</Pill>}
        <PlaceholderBadge />
      </div>
      {card.loraStack.length > 0 && (
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted"><Layers size={13} /> Styles (LoRA-style prompts)</h3>
          <ul className="space-y-2">
            {card.loraStack.map((l) => {
              const st = styleForLoraName(l.name);
              return (
                <li key={l.name} title={st ? `Adds to the prompt: "${st.snippet}"` : 'Prompt style'}>
                  <div className="flex justify-between text-sm"><span>{l.name.replace(/\s*\(placeholder\)/i, '')}</span><span className="text-muted">{l.weight.toFixed(2)}</span></div>
                  {st && <div className="text-xs text-muted">adds “{st.snippet}”</div>}
                  <div className="mt-1 h-1.5 rounded-full bg-line"><div className="h-1.5 rounded-full bg-gradient-to-r from-violet to-fuchsia-400" style={{ width: `${Math.min(100, l.weight * 100)}%` }} /></div>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-[11px] text-muted">These aren't real LoRA weights (the image API can't load them). Each one adds its style text to the prompt.</p>
        </section>
      )}
      {card.colorPalette.length > 0 && (
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted"><Palette size={13} /> Palette</h3>
          <div className="flex gap-2">
            {card.colorPalette.map((c) => (
              <span key={c} className="flex flex-col items-center gap-1">
                <span title={c} className="h-9 w-9 rounded-lg border border-line shadow-sm" style={{ background: c }} />
                <span className="text-[10px] text-muted">{c}</span>
              </span>
            ))}
          </div>
          {card.parentCardId && <p className="mt-1 text-[11px] text-muted">Taken from the colours in this image.</p>}
        </section>
      )}
      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted"><Tag size={13} /> Prompt</h3>
        <div className="flex flex-wrap gap-1.5">{card.promptTags.split(',').filter((t) => t.trim()).map((t, i) => <span key={`${t}-${i}`} className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">{t.trim()}</span>)}</div>
      </section>
      <div className="flex items-center gap-2 text-sm">
        <Coins size={15} className="text-violet" />
        <span><b>{card.estimatedCredits}</b> / {demoConfig.signupBonusCredits.toLocaleString()} bonus credits</span>
        <PlaceholderBadge label="Placeholder" />
      </div>
    </div>
  );
}
