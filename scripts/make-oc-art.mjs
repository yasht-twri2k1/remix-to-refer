// Generates the 4 original placeholder OC illustrations (simple anime-style busts) as SVG.
// Original designs made for this prototype; not copies of any existing character.
import { writeFileSync, mkdirSync } from 'node:fs';

const ocs = [
  { id: 'cyber-kitsune-01', bg: ['#0f172a', '#312e81'], glow: '#22d3ee', hair: '#e2e8f0', hairShade: '#94a3b8', eye: '#22d3ee', skin: '#fde7d9', outfit: '#1e1b4b', trim: '#f0abfc', acc: 'fox' },
  { id: 'starlit-witch-02', bg: ['#1e1033', '#4c1d95'], glow: '#c4b5fd', hair: '#4c1d95', hairShade: '#2e1065', eye: '#fbbf24', skin: '#fbe3d3', outfit: '#111827', trim: '#fbbf24', acc: 'hat' },
  { id: 'mecha-pilot-03', bg: ['#1c1917', '#7c2d12'], glow: '#fb923c', hair: '#f97316', hairShade: '#9a3412', eye: '#38bdf8', skin: '#f6d5c2', outfit: '#e5e7eb', trim: '#f97316', acc: 'visor' },
  { id: 'sakura-ronin-04', bg: ['#1f0a14', '#831843'], glow: '#f9a8d4', hair: '#111827', hairShade: '#000000', eye: '#f472b6', skin: '#fde4d6', outfit: '#9f1239', trim: '#fbcfe8', acc: 'petals' },
];

function accessory(o) {
  switch (o.acc) {
    case 'fox': return `
      <path d="M150 170 L120 60 L215 140 Z" fill="${o.hair}" stroke="${o.hairShade}" stroke-width="4"/>
      <path d="M150 160 L135 95 L195 140 Z" fill="${o.trim}"/>
      <path d="M362 170 L392 60 L297 140 Z" fill="${o.hair}" stroke="${o.hairShade}" stroke-width="4"/>
      <path d="M362 160 L377 95 L317 140 Z" fill="${o.trim}"/>
      <rect x="300" y="250" width="70" height="10" rx="5" fill="${o.glow}" opacity="0.9"/>`;
    case 'hat': return `
      <path d="M96 175 Q256 120 416 175 Q256 205 96 175 Z" fill="${o.outfit}" stroke="${o.trim}" stroke-width="4"/>
      <path d="M170 165 L250 20 Q262 10 270 30 L345 165 Z" fill="${o.outfit}" stroke="${o.trim}" stroke-width="4"/>
      <path d="M180 150 Q256 135 335 150 L330 165 Q256 150 184 165 Z" fill="${o.trim}"/>
      <circle cx="300" cy="80" r="6" fill="${o.trim}"/><circle cx="215" cy="110" r="4" fill="#fff"/>`;
    case 'visor': return `
      <path d="M120 215 Q256 150 392 215 L392 240 Q256 185 120 240 Z" fill="${o.outfit}" stroke="${o.trim}" stroke-width="4"/>
      <rect x="150" y="200" width="212" height="22" rx="11" fill="${o.eye}" opacity="0.55"/>
      <circle cx="120" cy="250" r="20" fill="${o.outfit}" stroke="${o.trim}" stroke-width="4"/>
      <circle cx="392" cy="250" r="20" fill="${o.outfit}" stroke="${o.trim}" stroke-width="4"/>`;
    case 'petals': return `
      ${[[90, 90], [420, 120], [70, 330], [440, 360], [380, 60], [130, 440]].map(([x, y], i) =>
        `<path transform="translate(${x} ${y}) rotate(${i * 47})" d="M0 0 Q10 -14 20 0 Q10 14 0 0 Z" fill="${o.glow}" opacity="0.85"/>`).join('')}
      <path d="M300 120 Q350 95 360 140 Q330 130 300 120 Z" fill="${o.trim}" stroke="${o.outfit}" stroke-width="3"/>
      <rect x="296" y="118" width="14" height="14" rx="3" fill="${o.outfit}"/>`;
  }
  return '';
}

function svg(o) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${o.bg[0]}"/><stop offset="1" stop-color="${o.bg[1]}"/></linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.45" r="0.5"><stop offset="0" stop-color="${o.glow}" stop-opacity="0.45"/><stop offset="1" stop-color="${o.glow}" stop-opacity="0"/></radialGradient>
    <linearGradient id="iris" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0d14"/><stop offset="1" stop-color="${o.eye}"/></linearGradient>
  </defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <circle cx="256" cy="240" r="230" fill="url(#glow)"/>
  <!-- back hair -->
  <path d="M120 230 Q110 110 256 95 Q402 110 392 230 L410 430 Q330 400 256 410 Q182 400 102 430 Z" fill="${o.hairShade}"/>
  <!-- body / outfit -->
  <path d="M116 512 Q120 400 256 385 Q392 400 396 512 Z" fill="${o.outfit}" stroke="${o.trim}" stroke-width="5"/>
  <path d="M226 390 L256 450 L286 390" fill="none" stroke="${o.trim}" stroke-width="6" stroke-linejoin="round"/>
  <!-- neck -->
  <rect x="232" y="330" width="48" height="66" rx="18" fill="${o.skin}"/>
  <!-- face -->
  <path d="M150 220 Q150 120 256 118 Q362 120 362 220 Q362 300 300 345 Q256 372 212 345 Q150 300 150 220 Z" fill="${o.skin}" stroke="#3b2a24" stroke-width="3"/>
  <!-- blush -->
  <ellipse cx="196" cy="282" rx="20" ry="9" fill="#fb7185" opacity="0.35"/><ellipse cx="316" cy="282" rx="20" ry="9" fill="#fb7185" opacity="0.35"/>
  <!-- eyes -->
  <g stroke="#0b0d14" stroke-width="4">
    <path d="M176 232 Q206 212 236 232" fill="none" stroke-linecap="round" stroke-width="7"/>
    <path d="M276 232 Q306 212 336 232" fill="none" stroke-linecap="round" stroke-width="7"/>
  </g>
  <ellipse cx="206" cy="256" rx="24" ry="30" fill="#fff"/><ellipse cx="306" cy="256" rx="24" ry="30" fill="#fff"/>
  <ellipse cx="208" cy="260" rx="18" ry="25" fill="url(#iris)"/><ellipse cx="304" cy="260" rx="18" ry="25" fill="url(#iris)"/>
  <circle cx="200" cy="248" r="7" fill="#fff"/><circle cx="296" cy="248" r="7" fill="#fff"/>
  <circle cx="214" cy="272" r="3" fill="#fff" opacity="0.8"/><circle cx="310" cy="272" r="3" fill="#fff" opacity="0.8"/>
  <!-- mouth -->
  <path d="M240 316 Q256 328 272 316" fill="none" stroke="#7f1d1d" stroke-width="4" stroke-linecap="round"/>
  <!-- bangs -->
  <path d="M140 215 Q150 100 256 98 Q362 100 372 215 Q350 160 320 150 Q318 195 290 205 Q292 160 262 150 Q250 200 220 205 Q228 165 200 152 Q170 175 140 215 Z" fill="${o.hair}" stroke="${o.hairShade}" stroke-width="4" stroke-linejoin="round"/>
  <path d="M140 215 Q128 290 150 340 L165 250 Z" fill="${o.hair}" stroke="${o.hairShade}" stroke-width="4"/>
  <path d="M372 215 Q384 290 362 340 L347 250 Z" fill="${o.hair}" stroke="${o.hairShade}" stroke-width="4"/>
  <path d="M200 120 Q240 108 280 118" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="6" stroke-linecap="round"/>
  ${accessory(o)}
</svg>
`;
}

const out = process.argv[2] ?? 'apps/web/public/ocs';
mkdirSync(out, { recursive: true });
for (const o of ocs) writeFileSync(`${out}/${o.id}.svg`, svg(o));
console.log(`wrote ${ocs.length} SVGs to ${out}`);
