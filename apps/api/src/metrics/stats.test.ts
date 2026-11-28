import { describe, expect, it } from 'vitest';
import { phi, srmCheck, twoProportionTest } from './stats';
import { kFactor } from './kFactor';

describe('normal CDF', () => {
  it('Φ(1.96) ≈ 0.975 and Φ(0) = 0.5', () => {
    expect(phi(1.96)).toBeCloseTo(0.975, 3);
    expect(phi(0)).toBeCloseTo(0.5, 6);
    expect(phi(-1.96)).toBeCloseTo(0.025, 3);
  });
});

describe('two-proportion z-test', () => {
  it('matches the hand-computed 40/1000 vs 60/1000 example', () => {
    const r = twoProportionTest(40, 1000, 60, 1000);
    expect(r.zScore).toBeCloseTo(2.05, 2);
    expect(r.pValue).toBeCloseTo(0.04, 2);
    expect(r.isSignificant).toBe(true);
    expect(r.absoluteDiff).toBeCloseTo(0.02, 6);
    expect(r.relativeLift).toBeCloseTo(0.5, 6);
    // unpooled SE = sqrt(.04*.96/1000 + .06*.94/1000) = 0.009737
    expect(r.ci95Low).toBeCloseTo(0.02 - 1.96 * 0.009737, 4);
    expect(r.ci95High).toBeCloseTo(0.02 + 1.96 * 0.009737, 4);
    expect(r.minSampleWarning).toBe(false);
  });

  it('flags small samples below 10 conversions or non-conversions', () => {
    expect(twoProportionTest(9, 200, 30, 200).minSampleWarning).toBe(true);
    expect(twoProportionTest(10, 200, 30, 200).minSampleWarning).toBe(false);
    expect(twoProportionTest(195, 200, 150, 200).minSampleWarning).toBe(true);
  });

  it('estimates required sessions per arm (16·p̄(1−p̄)/δ²)', () => {
    const r = twoProportionTest(40, 1000, 60, 1000, 0.02);
    expect(r.requiredSessionsPerArm).toBe(Math.ceil((16 * 0.05 * 0.95) / 0.0004));
  });

  it('handles empty arms without NaN', () => {
    const r = twoProportionTest(0, 0, 0, 0);
    expect(r.pValue).toBe(1);
    expect(Number.isNaN(r.zScore)).toBe(false);
  });
});

describe('SRM', () => {
  it('flags a 440/560 split (χ² = 14.4, p ≈ 0.00015)', () => {
    const r = srmCheck(440, 560);
    expect(r.chiSquare).toBeCloseTo(14.4, 6);
    expect(r.pValue).toBeCloseTo(0.00015, 4);
    expect(r.isMismatch).toBe(true);
  });
  it('passes 500/500 and 480/520', () => {
    expect(srmCheck(500, 500).isMismatch).toBe(false);
    expect(srmCheck(480, 520).isMismatch).toBe(false);
  });
});

describe('K-factor', () => {
  it('10 activated, 20 shares, 4 referred signups → i=2, c=0.2, K=0.4', () => {
    const k = kFactor(10, 20, 4);
    expect(k.invitesPerUser).toBe(2);
    expect(k.inviteConversionRate).toBeCloseTo(0.2, 10);
    expect(k.kFactor).toBeCloseTo(0.4, 10);
  });
});
