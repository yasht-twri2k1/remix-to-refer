/** erf via Abramowitz & Stegun 7.1.26 (max abs error ~1.5e-7). */
export function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return sign * y;
}

/** Standard normal CDF. */
export function phi(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

export interface TwoProportionResult {
  p1: number;
  p2: number;
  absoluteDiff: number;
  relativeLift: number | null;
  ci95Low: number;
  ci95High: number;
  zScore: number;
  pValue: number;
  isSignificant: boolean;
  minSampleWarning: boolean;
  requiredSessionsPerArm: number | null;
}

/**
 * x1/n1 = control conversions/sessions, x2/n2 = variant.
 * Pooled two-proportion z-test; unpooled Wald CI for the absolute difference.
 */
export function twoProportionTest(x1: number, n1: number, x2: number, n2: number, targetLift = 0.02): TwoProportionResult {
  const p1 = n1 > 0 ? x1 / n1 : 0;
  const p2 = n2 > 0 ? x2 / n2 : 0;
  const diff = p2 - p1;
  const pooled = n1 + n2 > 0 ? (x1 + x2) / (n1 + n2) : 0;
  const sePooled = n1 > 0 && n2 > 0 ? Math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2)) : 0;
  const z = sePooled > 0 ? diff / sePooled : 0;
  const pValue = sePooled > 0 ? 2 * (1 - phi(Math.abs(z))) : 1;
  const seUnpooled = n1 > 0 && n2 > 0 ? Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2) : 0;
  const minSampleWarning = [x1, n1 - x1, x2, n2 - x2].some((c) => c < 10);
  const baseline = (p1 + p2) / 2;
  const required = baseline > 0 && targetLift > 0 ? Math.ceil((16 * baseline * (1 - baseline)) / (targetLift * targetLift)) : null;
  return {
    p1,
    p2,
    absoluteDiff: diff,
    relativeLift: p1 > 0 ? diff / p1 : null,
    ci95Low: diff - 1.96 * seUnpooled,
    ci95High: diff + 1.96 * seUnpooled,
    zScore: z,
    pValue,
    isSignificant: sePooled > 0 && pValue < 0.05,
    minSampleWarning,
    requiredSessionsPerArm: required,
  };
}

export interface SrmResult {
  expectedRatio: number;
  observedRatio: number;
  chiSquare: number;
  pValue: number;
  isMismatch: boolean;
}

/** Sample ratio mismatch, chi-square goodness of fit with 1 df. Alarm at p < 0.001. */
export function srmCheck(nControl: number, nVariant: number, expectedControlShare = 0.5): SrmResult {
  const total = nControl + nVariant;
  if (total === 0) return { expectedRatio: expectedControlShare, observedRatio: 0, chiSquare: 0, pValue: 1, isMismatch: false };
  const e1 = total * expectedControlShare;
  const e2 = total - e1;
  const chi = (nControl - e1) ** 2 / e1 + (nVariant - e2) ** 2 / e2;
  // For 1 df, P(X > chi) = 2 * (1 - Φ(sqrt(chi)))
  const pValue = 2 * (1 - phi(Math.sqrt(chi)));
  return { expectedRatio: expectedControlShare, observedRatio: nControl / total, chiSquare: chi, pValue, isMismatch: pValue < 0.001 };
}

export function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx] ?? null;
}
