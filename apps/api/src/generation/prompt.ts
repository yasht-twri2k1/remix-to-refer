import type { OcCard } from '@prisma/client';
import { describePalette } from '@r2r/shared';

export const STYLE_SUFFIX = 'anime illustration, clean line art, cel shading';

const EXPRESSIONS: Record<string, string> = { smile: 'gentle smile', determined: 'determined expression', surprised: 'surprised expression' };
const LIGHTING: Record<string, string> = { neon_cyberpunk: 'neon cyberpunk lighting', golden_hour: 'golden hour lighting' };

/** Small, deliberately conservative blocklist on top of the provider's own safety settings. */
const BLOCKLIST = [/\bnude\b/i, /\bnsfw\b/i, /\bnaked\b/i, /\bgore\b/i, /\bloli\b/i, /\bshota\b/i, /\bchild\b.*\b(sexy|nsfw)\b/i, /\bexplicit\b/i];

export interface Modifiers {
  expression?: string | null;
  lighting?: string | null;
}

export class PromptError extends Error {}

export function buildPrompt(card: OcCard, modifiers: Modifiers | null | undefined, promptOverride: string | null | undefined, maxChars: number, palette: readonly string[] = []): string {
  const override = promptOverride?.trim();
  if (override && override.length > maxChars) throw new PromptError(`Prompt is too long (max ${maxChars} characters).`);
  if (override && BLOCKLIST.some((r) => r.test(override))) throw new PromptError('This prompt was refused by the content filter.');

  const parts: string[] = [];
  parts.push(override || card.promptTags);
  const loras = Array.isArray(card.loraStack) ? (card.loraStack as Array<{ name?: string }>) : [];
  // LoRAs cannot be applied through OpenRouter: approximate them as style hints only when using the recipe.
  if (!override && loras.length) parts.push(`style hints: ${loras.map((l) => String(l.name ?? '').replace(/\(placeholder\)/i, '').trim()).filter(Boolean).join(', ')}`);
  const exp = modifiers?.expression ? EXPRESSIONS[modifiers.expression] : undefined;
  const light = modifiers?.lighting ? LIGHTING[modifiers.lighting] : undefined;
  if (exp) parts.push(exp);
  if (light) parts.push(light);
  const pal = describePalette(palette);
  if (pal) parts.push(pal);
  parts.push(STYLE_SUFFIX);
  let prompt = parts.join(', ');
  if (!override && card.negativePrompt.trim()) prompt += `. Avoid: ${card.negativePrompt.trim()}`;
  if (!override && !card.promptTags.trim()) throw new PromptError('Write a prompt first.');
  return prompt;
}

export function isValidModifier(kind: 'expression' | 'lighting', v: string | null | undefined): boolean {
  if (!v) return true;
  return kind === 'expression' ? v in EXPRESSIONS : v in LIGHTING;
}
