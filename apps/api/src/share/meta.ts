import type { OcCard } from '@prisma/client';
import { escapeHtml } from './escape';

export function describeCard(card: OcCard): string {
  const loras = Array.isArray(card.loraStack) ? card.loraStack.length : 0;
  const prompt = card.promptTags.length > 90 ? `${card.promptTags.slice(0, 87)}…` : card.promptTags;
  return `Remix @${card.creatorHandle}'s OC (${loras} style${loras === 1 ? '' : 's'}): ${prompt}`;
}

/** Build the per-card <head> tags. Every value is HTML-escaped: titles/handles are user-controlled. */
export function shareMetaTags(card: OcCard, publicBaseUrl: string): string {
  const url = `${publicBaseUrl}/remix/${encodeURIComponent(card.id)}`;
  const img = `${publicBaseUrl}/og/${encodeURIComponent(card.id)}.png`;
  const title = `${card.title} · Remix this OC`;
  const desc = describeCard(card);
  const alt = `Recipe card for ${card.title} by @${card.creatorHandle}`;
  const m = (attr: 'property' | 'name', k: string, v: string) => `<meta ${attr}="${k}" content="${escapeHtml(v)}">`;
  return [
    `<title>${escapeHtml(title)}</title>`,
    m('name', 'description', desc),
    m('property', 'og:title', title),
    m('property', 'og:description', desc),
    m('property', 'og:url', url),
    m('property', 'og:type', 'website'),
    m('property', 'og:site_name', 'Remix-to-Refer (unofficial demo)'),
    m('property', 'og:image', img),
    m('property', 'og:image:width', '1200'),
    m('property', 'og:image:height', '630'),
    m('property', 'og:image:alt', alt),
    m('name', 'twitter:card', 'summary_large_image'),
    m('name', 'twitter:title', title),
    m('name', 'twitter:description', desc),
    m('name', 'twitter:image', img),
    `<link rel="canonical" href="${escapeHtml(url)}">`,
  ].join('\n    ');
}

/** Replace the SPA's default <title> and inject tags before </head>. */
export function injectIntoIndexHtml(indexHtml: string, tags: string): string {
  const withoutTitle = indexHtml.replace(/<title>[\s\S]*?<\/title>/i, '');
  return withoutTitle.replace(/<\/head>/i, `    <!-- share-meta -->\n    ${tags}\n  </head>`);
}
