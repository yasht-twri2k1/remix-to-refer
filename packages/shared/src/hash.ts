import { demoConfig, type Variant } from './demoConfig';

/** 32-bit FNV-1a over the UTF-16 code units of the string (ASCII-safe for UUIDs/keys). */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    // multiply by FNV prime 16777619 using 32-bit math
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function bucketFor(experimentKey: string, sessionId: string): number {
  return fnv1a32(`${experimentKey}:${sessionId}`) % 100;
}

export function variantFor(experimentKey: string, sessionId: string): Variant {
  return bucketFor(experimentKey, sessionId) < demoConfig.splitPercentControl
    ? demoConfig.variants.control
    : demoConfig.variants.treatment;
}
