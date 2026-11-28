import { Coins, Layers, Palette, Sparkles, Tag } from 'lucide-react';
import { demoConfig } from '@r2r/shared';
import type { OcCard } from '../lib/graphqlClient';
import { PlaceholderBadge, Pill, SyntheticTag } from './Badges';

export function CardArt({ card }: { card: OcCard }) {
  return (
    <div className="overflow-hidden rounded-3xl border border-line bg-panel">
      <img src={card.imageUrl} alt={`${card.title} artwork`} className="aspect-square w-full object-cover" />
    </div>
  );
}

export function CreatorBadge({ card }: { card: OcCard }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Pill tone="violet">@{card.creatorHandle}</Pill>
      <Pill>ref {card.referralCode}</Pill>
      {card.isSynthetic && <SyntheticTag />}
      {card.parentCardId && <Pill tone="cyan">remix of {card.parentCardId}</Pill>}
    </div>
  );
}

/** Treatment-only recipe details: model chip, LoRA weight bars, palette, tags, credit cost. */
export function RecipeDetails({ card }: { card: OcCard }) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <Pill tone="cyan"><Sparkles size={12} /> {card.modelName}</Pill>
        {card.generatedWithModel && <Pill title="The real model that produced this image">generated via OpenRouter · {card.generatedWithModel}</Pill>}
        <PlaceholderBadge />
      </div>
      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400"><Layers size={13} /> LoRA stack</h3>
        <ul className="space-y-2">
          {card.loraStack.map((l) => (
            <li key={l.name} title="Shown for the recipe; approximated in the prompt (OpenRouter can't apply LoRAs)">
              <div className="flex justify-between text-sm"><span>{l.name}</span><span className="text-slate-400">{l.weight.toFixed(2)}</span></div>
              <div className="mt-1 h-1.5 rounded-full bg-line"><div className="h-1.5 rounded-full bg-gradient-to-r from-violet to-cyan" style={{ width: `${Math.min(100, l.weight * 100)}%` }} /></div>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400"><Palette size={13} /> Palette</h3>
        <div className="flex gap-2">{card.colorPalette.map((c) => <span key={c} title={c} className="h-8 w-8 rounded-lg border border-line" style={{ background: c }} />)}</div>
      </section>
      <section>
        <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400"><Tag size={13} /> Prompt tags</h3>
        <div className="flex flex-wrap gap-1.5">{card.promptTags.split(',').map((t) => <span key={t} className="rounded-md bg-white/5 px-2 py-0.5 text-xs text-slate-300">{t.trim()}</span>)}</div>
      </section>
      <div className="flex items-center gap-2 text-sm">
        <Coins size={15} className="text-cyan" />
        <span><b>{card.estimatedCredits}</b> / {demoConfig.signupBonusCredits.toLocaleString()} bonus credits</span>
        <PlaceholderBadge label="Placeholder" />
      </div>
    </div>
  );
}
