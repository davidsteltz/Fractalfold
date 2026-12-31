/**
 * Dependency-free BigInt fixed-point Mandelbrot reference orbit solver for GPU Perturbation Theory.
 *
 * Uses 224 fractional bits (~67.4 decimal digits), giving ample precision headroom past 10^17x
 * magnification while computing each landmark orbit only once on selection/cache warm.
 */

export const ORBIT_FRACTIONAL_BITS = 224;
const FRAC_BITS = BigInt(ORBIT_FRACTIONAL_BITS);
const ONE = 1n << FRAC_BITS;
const ESCAPE_RADIUS_SQ_FIXED = 65536n * ONE; // |Z_n|^2 > 256^2 (strictly above GPU bailout 16^2 = 256)
const FLOAT32_EXTRACT_SHIFT = FRAC_BITS - 53n;
const POW2_NEG53 = Math.pow(2, -53);

export const ORBIT_TEXTURE_WIDTH = 64;
export const ORBIT_MAX_ITERS = 1536; // 64 x 24 RGBA32F texels (~24 KB per landmark)

export interface ReferenceOrbitData {
  width: number;
  height: number;
  maxIter: number;
  /** Iteration index where |Z_n|^2 exceeded 65536 (equals maxIter when orbit stays bounded). */
  escapedAt: number;
  /** Packed RGBA32F texels: [X_n, Y_n, |Z_n|^2, validFlag (1.0 or 0.0)]. */
  data: Float32Array;
}

const orbitCache = new Map<string, ReferenceOrbitData>();

/**
 * Parses a signed decimal string (e.g. "-0.7440963815...") into a 224-bit fixed-point BigInt.
 */
export function parseDecimalToFixed(decimalStr: string): bigint {
  const trimmed = decimalStr.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new Error(`Invalid fixed-point coordinate string: "${decimalStr}"`);
  }

  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const dotIdx = unsigned.indexOf('.');
  const intPartStr = dotIdx >= 0 ? unsigned.slice(0, dotIdx) : unsigned;
  const fracPartStr = dotIdx >= 0 ? unsigned.slice(dotIdx + 1) : '';

  const intVal = BigInt(intPartStr) * ONE;
  let fracVal = 0n;
  if (fracPartStr.length > 0) {
    // Support up to 76 decimal digits cleanly (exceeds 224 bits = 67.4 digits)
    const clippedFrac = fracPartStr.slice(0, 76);
    const scale = 10n ** BigInt(clippedFrac.length);
    fracVal = (BigInt(clippedFrac) * ONE + (scale >> 1n)) / scale;
  }

  const magnitude = intVal + fracVal;
  return negative ? -magnitude : magnitude;
}

/**
 * Fixed-point multiplication preserving exact sign symmetry without negative-shift bias.
 */
export function fixedMul(a: bigint, b: bigint): bigint {
  const prod = a * b;
  return prod >= 0n ? prod >> FRAC_BITS : -((-prod) >> FRAC_BITS);
}

/**
 * Converts a signed 224-bit fixed-point value to the nearest IEEE-754 binary32 float.
 */
export function fixedToFloat32(value: bigint): number {
  if (value === 0n) return 0;
  const negative = value < 0n;
  const mag = negative ? -value : value;
  const f64 = Number(mag >> FLOAT32_EXTRACT_SHIFT) * POW2_NEG53;
  return Math.fround(negative ? -f64 : f64);
}

/**
 * Computes the single high-precision reference orbit Z_n = Z_{n-1}^2 + c starting at Z_0 = 0
 * and packs normalized float32 values into a 64-wide RGBA32F DataTexture buffer.
 */
export function computeReferenceOrbit(
  cxDecimal: string,
  cyDecimal: string,
  maxIter: number = ORBIT_MAX_ITERS,
): ReferenceOrbitData {
  const clampedMax = Math.max(64, Math.min(ORBIT_MAX_ITERS, Math.floor(maxIter)));
  const width = ORBIT_TEXTURE_WIDTH;
  const height = Math.ceil(clampedMax / width);
  const texelCount = width * height;
  const data = new Float32Array(texelCount * 4);

  const cx = parseDecimalToFixed(cxDecimal);
  const cy = parseDecimalToFixed(cyDecimal);

  let zx = 0n;
  let zy = 0n;
  let escapedAt = clampedMax;
  let escaped = false;

  for (let i = 0; i < clampedMax; i++) {
    const base = i * 4;
    if (escaped) {
      data[base] = 0;
      data[base + 1] = 0;
      data[base + 2] = 0;
      data[base + 3] = 0;
      continue;
    }

    const xF32 = fixedToFloat32(zx);
    const yF32 = fixedToFloat32(zy);
    data[base] = xF32;
    data[base + 1] = yF32;
    data[base + 2] = Math.fround(xF32 * xF32 + yF32 * yF32);
    data[base + 3] = 1.0;

    const x2 = fixedMul(zx, zx);
    const y2 = fixedMul(zy, zy);
    if (x2 + y2 > ESCAPE_RADIUS_SQ_FIXED) {
      escapedAt = i;
      escaped = true;
      continue;
    }

    const xy = fixedMul(zx, zy);
    zx = x2 - y2 + cx;
    zy = (xy << 1n) + cy;
  }

  return {
    width,
    height,
    maxIter: clampedMax,
    escapedAt,
    data,
  };
}

/**
 * Memoizes reference orbit computation by landmark identity so looping landmarks never
 * re-runs BigInt arithmetic on subsequent passes.
 */
export function getCachedReferenceOrbit(
  landmarkId: string,
  cxDecimal: string,
  cyDecimal: string,
  maxIter: number = ORBIT_MAX_ITERS,
): ReferenceOrbitData {
  const key = `${landmarkId}:${maxIter}`;
  const existing = orbitCache.get(key);
  if (existing) return existing;

  const computed = computeReferenceOrbit(cxDecimal, cyDecimal, maxIter);
  orbitCache.set(key, computed);
  return computed;
}
