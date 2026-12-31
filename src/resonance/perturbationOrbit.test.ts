import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeReferenceOrbit,
  fixedMul,
  fixedToFloat32,
  getCachedReferenceOrbit,
  ORBIT_FRACTIONAL_BITS,
  ORBIT_MAX_ITERS,
  ORBIT_TEXTURE_WIDTH,
  parseDecimalToFixed,
} from './perturbationOrbit';

test('parseDecimalToFixed and fixedMul preserve sign symmetry and 224-bit precision', () => {
  assert.equal(ORBIT_FRACTIONAL_BITS, 224);

  const a = parseDecimalToFixed('-0.75');
  const b = parseDecimalToFixed('0.5');
  const prod = fixedMul(a, b);
  assert.ok(Math.abs(fixedToFloat32(prod) - -0.375) < 1e-6);

  // Adjacent deep coordinates differing only at the 18th decimal place remain distinct in BigInt
  const p1 = parseDecimalToFixed('-0.7440963815764449700209421444406064');
  const p2 = parseDecimalToFixed('-0.7440963815764449710209421444406064');
  assert.notEqual(p1, p2);
});

test('computeReferenceOrbit packs valid Z_n RGBA32F texels starting at Z_0 = 0 and keeps caches memoized', () => {
  const cx = '-0.15450750640449980493728396986349038283984408527233423415987';
  const cy = '1.029393987613221998327343035051294436442879869663738890595936';

  const orbit = computeReferenceOrbit(cx, cy, ORBIT_MAX_ITERS);
  assert.equal(orbit.width, ORBIT_TEXTURE_WIDTH);
  assert.equal(orbit.height, Math.ceil(ORBIT_MAX_ITERS / ORBIT_TEXTURE_WIDTH));
  assert.equal(orbit.data.length, orbit.width * orbit.height * 4);
  assert.equal(orbit.escapedAt, ORBIT_MAX_ITERS);

  // Z_0 = 0, valid = 1
  assert.equal(orbit.data[0], 0);
  assert.equal(orbit.data[1], 0);
  assert.equal(orbit.data[2], 0);
  assert.equal(orbit.data[3], 1);

  // Z_1 = c
  assert.ok(Math.abs(orbit.data[4] - Math.fround(-0.1545075064)) < 1e-6);
  assert.ok(Math.abs(orbit.data[5] - Math.fround(1.0293939876)) < 1e-6);
  assert.equal(orbit.data[7], 1);

  // Cached lookup returns identical instance without recomputing
  const cachedA = getCachedReferenceOrbit('test-spiral', cx, cy);
  const cachedB = getCachedReferenceOrbit('test-spiral', cx, cy);
  assert.equal(cachedA, cachedB);
});
