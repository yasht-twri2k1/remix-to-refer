/**
 * PLACEHOLDER VALUES. None of these are real PixAI / Metanomaly values.
 * Model names, LoRA names, credit costs and the referral bonus are fictional
 * and exist only so the prototype has something to render.
 * Replace them only if a human supplies a source, and then flip `verified`.
 */
export const demoConfig = {
  verified: false as boolean,
  experimentKey: 'remix_card_v1',
  variants: { control: 'control_static', treatment: 'variant_remix_card' } as const,
  splitPercentControl: 50,
  /** Placeholder signup bonus in fictional credits. */
  signupBonusCredits: 50_000,
  /** Placeholder per-generation credit cost used by the seeded cards. */
  defaultEstimatedCredits: 450,
  placeholderModelName: 'DemoAnime-XL (placeholder)',
  attributionWindowDaysDefault: 7,
  /** Target absolute lift (percentage points / 100) for the sample-size estimate. */
  targetAbsoluteLift: 0.02,
} as const;

export type Variant = (typeof demoConfig.variants)[keyof typeof demoConfig.variants];
export const VARIANTS: readonly Variant[] = [demoConfig.variants.control, demoConfig.variants.treatment];
