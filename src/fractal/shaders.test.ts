import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {
  createDepthPrepassShaderSource,
  createFragmentShaderSource,
  createPresentShaderSource,
  DEPTH_DILATE_FRAGMENT_SHADER_SOURCE,
} from './shaders';

function mandelbulbTrigPow8(px: number, py: number, pz: number) {
  let zx = px;
  let zy = py;
  let zz = pz;
  let dr = 1.0;
  let r = 0.0;
  let trap = 1e6;

  for (let i = 0; i < 8; i++) {
    r = Math.hypot(zx, zy, zz);
    if (r > 2.2) break;
    const safeR = Math.max(r, 1e-5);
    let theta = Math.acos(Math.max(-1, Math.min(1, zy / safeR)));
    let phi = Math.atan2(zz, zx);
    const zrMinus1 = Math.pow(safeR, 7.0);
    dr = zrMinus1 * 8.0 * dr + 1.0;
    const zr = zrMinus1 * safeR;
    theta *= 8.0;
    phi *= 8.0;
    const sinT = Math.sin(theta);
    zx = zr * sinT * Math.cos(phi) + px;
    zy = zr * Math.cos(theta) + py;
    zz = zr * sinT * Math.sin(phi) + pz;
    trap = Math.min(trap, zx * zx + zy * zy + zz * zz);
  }
  r = Math.hypot(zx, zy, zz);
  const dist = (0.5 * Math.log(Math.max(r, 1e-4)) * r) / Math.max(dr, 1e-4);
  const outTrap = Math.max(0, Math.min(1, 1.0 - Math.exp(-trap * 1.15)));
  return {dist, trap: outTrap};
}

function mandelbulbAlgebraicPow8(px: number, py: number, pz: number) {
  let zx = px;
  let zy = py;
  let zz = pz;
  let dr = 1.0;
  let r2 = zx * zx + zy * zy + zz * zz;
  let trap = 1e6;

  for (let i = 0; i < 8; i++) {
    if (r2 > 4.84) break;
    const r = Math.sqrt(Math.max(r2, 1e-10));
    const r4 = r2 * r2;
    dr = 8.0 * r4 * r2 * r * dr + 1.0;

    const y = zy;
    const y2 = y * y;
    const xz2 = zx * zx + zz * zz;

    if (xz2 > 1e-12) {
      const invS = 1.0 / Math.sqrt(xz2);
      const s = xz2 * invS;
      const b2 = y2 - xz2;
      const c4 = b2 * b2 - 4.0 * y2 * xz2;
      const s4Sq = 16.0 * y2 * xz2 * b2 * b2;
      const r8Cos8t = c4 * c4 - s4Sq;
      const r8Sin8t = s * 8.0 * y * b2 * c4;

      const cx = zx * invS;
      const cz = zz * invS;
      const c2x = cx * cx - cz * cz;
      const c2z = 2.0 * cx * cz;
      const c4x = c2x * c2x - c2z * c2z;
      const c4z = 2.0 * c2x * c2z;
      const c8x = c4x * c4x - c4z * c4z;
      const c8z = 2.0 * c4x * c4z;

      zx = r8Sin8t * c8x + px;
      zy = r8Cos8t + py;
      zz = r8Sin8t * c8z + pz;
    } else {
      const r8 = r4 * r4;
      zx = px;
      zy = r8 + py;
      zz = pz;
    }

    r2 = zx * zx + zy * zy + zz * zz;
    trap = Math.min(trap, r2);
  }
  const rEnd = Math.sqrt(Math.max(r2, 1e-8));
  const dist = (0.5 * Math.log(Math.max(rEnd, 1e-4)) * rEnd) / Math.max(dr, 1e-4);
  const outTrap = Math.max(0, Math.min(1, 1.0 - Math.exp(-trap * 1.15)));
  return {dist, trap: outTrap};
}

describe('shader optimizations & algebraic math', () => {
  it('matches trigonometric power-8 Mandelbulb distance and orbit trap', () => {
    const samples: [number, number, number][] = [
      [0.32, 0.41, -0.27],
      [-0.65, 0.22, 0.54],
      [0.85, -0.35, -0.42],
      [0.0, 0.55, 0.0],
      [0.0, -0.78, 0.0],
      [0.72, 0.0, -0.68],
      [1.15, 0.35, 0.22],
      [-0.18, -0.45, 0.91],
    ];

    for (const [x, y, z] of samples) {
      const ref = mandelbulbTrigPow8(x, y, z);
      const alg = mandelbulbAlgebraicPow8(x, y, z);
      assert.ok(
        Math.abs(ref.dist - alg.dist) < 1e-5,
        `dist mismatch at (${x},${y},${z}): ref=${ref.dist} alg=${alg.dist}`,
      );
      assert.ok(
        Math.abs(ref.trap - alg.trap) < 1e-5,
        `trap mismatch at (${x},${y},${z}): ref=${ref.trap} alg=${alg.trap}`,
      );
    }
  });

  it('emits compile-time capability defines and removes legacy runtime uniforms', () => {
    const hwHdr = createFragmentShaderSource(0, 2, {isSoftwareGl: false, useHdrFallback: false});
    const swFallback = createFragmentShaderSource(3, 1, {isSoftwareGl: true, useHdrFallback: true});

    assert.match(hwHdr, /#define REALM_ID 0/);
    assert.match(hwHdr, /#define MATERIAL_ID 2/);
    assert.match(hwHdr, /#define IS_SOFTWARE_GL 0/);
    assert.match(hwHdr, /#define USE_HDR_FALLBACK 0/);

    assert.match(swFallback, /#define REALM_ID 3/);
    assert.match(swFallback, /#define MATERIAL_ID 1/);
    assert.match(swFallback, /#define IS_SOFTWARE_GL 1/);
    assert.match(swFallback, /#define USE_HDR_FALLBACK 1/);

    for (const src of [hwHdr, swFallback]) {
      assert.doesNotMatch(src, /uniform\s+int\s+uSoftShadow/);
      assert.doesNotMatch(src, /uniform\s+int\s+uUseHdrFallback/);
      assert.doesNotMatch(src, /uniform\s+vec2\s+uDepthInvRes/);
      assert.match(src, /uniform\s+vec2\s+uDepthUvMax/);
      assert.match(src, /mapDistWithTrap\(/);
      assert.match(src, /getSkyColor\(rd,\s*sunDir,\s*pal,\s*false\)/);
      assert.match(src, /getSkyColor\(rd,\s*sunDir,\s*pal,\s*true\)/);
      assert.match(src, /grad = vec3\(hx - h0, hy - h0, hz - h0\) \/ max\(bumpEps, 1e-5\);/);
      assert.match(src, /uniform\s+float\s+uDiveMix;/);
      assert.match(src, /uniform\s+float\s+uDiveCrossfade;/);
      assert.match(src, /uniform\s+float\s+uPatina;/);
      assert.doesNotMatch(src, /bumpEps \* bumpEps/);
    }
  });

  it('specializes present and depth shaders cleanly', () => {
    const presentHdr = createPresentShaderSource(false);
    const presentFallback = createPresentShaderSource(true);
    assert.match(presentHdr, /#define USE_HDR_FALLBACK 0/);
    assert.match(presentFallback, /#define USE_HDR_FALLBACK 1/);
    assert.doesNotMatch(presentHdr, /uniform\s+int\s+uUseHdrFallback/);
    assert.doesNotMatch(presentFallback, /uniform\s+int\s+uUseHdrFallback/);

    const depth = createDepthPrepassShaderSource(1);
    assert.match(depth, /#define REALM_ID 1/);
    assert.match(DEPTH_DILATE_FRAGMENT_SHADER_SOURCE, /uniform sampler2D uRawDepthTex;/);
    assert.match(DEPTH_DILATE_FRAGMENT_SHADER_SOURCE, /uniform vec2 uRawUvMax;/);
  });

  it('strips trig power loops in pow8FastOnly mode and avoids D3D11 continue/duplicate-PBR hazards', () => {
    const fastPlate1 = createFragmentShaderSource(0, 0, {
      isSoftwareGl: false,
      useHdrFallback: false,
      pow8FastOnly: true,
    });
    assert.match(fastPlate1, /#define POW8_FAST_ONLY 1/);
    assert.match(fastPlate1, /uniform\s+int\s+uBootLight;/);
    assert.match(fastPlate1, /mapDistFast\(/);
    assert.match(fastPlate1, /renderDiveCrossfadeLayer\(/);
    assert.match(fastPlate1, /zero continue statements for D3D11/);

    const fastDepth1 = createDepthPrepassShaderSource(0, true);
    assert.match(fastDepth1, /#define POW8_FAST_ONLY 1/);

    // Verify no continue; inside renderSceneLayer primary raymarch loop
    const raymarchStart = fastPlate1.indexOf('vec3 renderSceneLayer(');
    const raymarchEnd = fastPlate1.indexOf('if (!hit)', raymarchStart);
    assert.ok(raymarchStart > 0 && raymarchEnd > raymarchStart);
    const raymarchSlice = fastPlate1.slice(raymarchStart, raymarchEnd);
    assert.doesNotMatch(raymarchSlice, /\bcontinue\s*;/);

    // Verify only one full renderSceneLayer call in main() even when pow8FastOnly is false
    const generalPlate1 = createFragmentShaderSource(0, 0, {
      isSoftwareGl: false,
      useHdrFallback: false,
      pow8FastOnly: false,
    });
    const mainStart = generalPlate1.indexOf('void main()');
    assert.ok(mainStart > 0);
    const mainBody = generalPlate1.slice(mainStart);
    const sceneLayerCalls = mainBody.match(/\brenderSceneLayer\(/g) ?? [];
    assert.equal(sceneLayerCalls.length, 1);
  });

  it('includes tactile material response and stillness refinement uniforms within D3D11-safe loop bounds', () => {
    const src = createFragmentShaderSource(0, 0, {
      isSoftwareGl: false,
      useHdrFallback: false,
      pow8FastOnly: true,
    });
    assert.match(src, /uniform\s+float\s+uStillRefine;/);
    assert.match(src, /uniform\s+vec2\s+uSampleSeed;/);
    assert.match(src, /microNormalGrain\(/);
    assert.match(src, /float\s+broadPlane\s*=/);
    assert.match(src, /float\s+wrapNdotL\s*=/);
    assert.match(src, /float\s+rimFresnel\s*=/);
    assert.match(src, /for\s*\(int\s+i\s*=\s*0;\s*i\s*<\s*5;\s*i\+\+\)/);
    assert.match(src, /for\s*\(int\s+i\s*=\s*0;\s*i\s*<\s*16;\s*i\+\+\)/);
    assert.match(src, /for\s*\(int\s+i\s*=\s*0;\s*i\s*<\s*100;\s*i\+\+\)/);
  });

  it('includes cinematic look-dev 3-point lighting, aerial charcoal haze, dust flecks, ACES champagne roll-off, and dual-IGN grain', () => {
    const mainSrc = createFragmentShaderSource(0, 0, {
      isSoftwareGl: false,
      useHdrFallback: false,
      pow8FastOnly: true,
    });
    assert.match(mainSrc, /vec3\s+coolSlateFill\s*=/);
    assert.match(mainSrc, /float\s+rimEdgeMask\s*=/);
    assert.match(mainSrc, /vec3\s+warmCharcoalHaze\s*=/);
    assert.match(mainSrc, /sampleDustFlecks\(/);
    assert.match(mainSrc, /for\s*\(int\s+layer\s*=\s*0;\s*layer\s*<\s*3;\s*layer\+\+\)/);

    const presentSrc = createPresentShaderSource(false);
    assert.match(presentSrc, /uniform\s+float\s+uLandingDof;/);
    assert.match(presentSrc, /vec3\s+champagneTarget\s*=/);
    assert.match(presentSrc, /smoothstep\(1\.65,\s*3\.85,\s*lum\)/);
    assert.match(presentSrc, /float\s+cornerWeight\s*=/);
    assert.match(presentSrc, /ign\(px\)\s*-\s*ign\(px\s*\+\s*vec2\(17\.0,\s*31\.0\)\)/);
    assert.match(presentSrc, /clamp\(centerCoc \* uLandingDof \* 0\.55, 0\.0, 0\.20\)/);
  });

  it('adds world-space value-noise micro-bump, distance fade, curvature patina, and matte chiaroscuro calibration across Plate I materials', () => {
    for (const matId of [0, 1, 2, 3]) {
      const src = createFragmentShaderSource(0, matId, {
        isSoftwareGl: false,
        useHdrFallback: false,
        pow8FastOnly: matId === 0,
      });
      assert.match(src, /float sampleMicroBumpScalar\(vec3 gp, float fineFade\)/);
      assert.match(src, /float fineFade = \(1\.0 - smoothstep\(0\.55, 2\.35, t\)\)/);
      assert.match(src, /float basePatinaAmt = clamp/);
      assert.match(src, /vec3 burnishTint = mix/);
      assert.match(src, /mat\.sssStrength =/);
      assert.match(src, /max\(0\.00034 \* surfScale \* detailScale/);
      assert.match(src, /max\(0\.00052 \* surfScale \* mix\(1\.0, 0\.72, uStillRefine\)/);
    }

    const plate1Coral = createFragmentShaderSource(0, 0, {
      isSoftwareGl: false,
      useHdrFallback: false,
      pow8FastOnly: true,
    });
    assert.match(plate1Coral, /const float texScale = 22\.0;/);
    assert.match(plate1Coral, /const float bumpAmp = 0\.108;/);
    assert.match(plate1Coral, /mat\.sssStrength = 0\.07 \*/);
  });

  it('specializes Apeiron Plate V (Mycelial Canopy) with REALM_ID 4, MATERIAL_ID 4, and depth prepass cleanly', () => {
    const frag = createFragmentShaderSource(4, 4, {
      isSoftwareGl: false,
      useHdrFallback: false,
    });
    assert.match(frag, /#define REALM_ID 4/);
    assert.match(frag, /#define MATERIAL_ID 4/);
    assert.match(frag, /mycelialEval\(/);
    assert.match(frag, /Mycelial Ivory/);

    const depth = createDepthPrepassShaderSource(4);
    assert.match(depth, /#define REALM_ID 4/);
    assert.match(depth, /mycelialEval\(/);
  });

  it('specializes Apeiron Plate VI (Prism Sanctuary) with REALM_ID 5, MATERIAL_ID 5, nacre iridescence, and depth prepass cleanly', () => {
    const frag = createFragmentShaderSource(5, 5, {
      isSoftwareGl: false,
      useHdrFallback: false,
    });
    assert.match(frag, /#define REALM_ID 5/);
    assert.match(frag, /#define MATERIAL_ID 5/);
    assert.match(frag, /prismSanctuaryEval\(/);
    assert.match(frag, /vec3\s+nacreSpectrum\s*=/);
    assert.match(frag, /float\s+nacreMask\s*=/);

    const depth = createDepthPrepassShaderSource(5);
    assert.match(depth, /#define REALM_ID 5/);
    assert.match(depth, /prismSanctuaryEval\(/);
  });

  it('specializes Apeiron Plate VII (Vesperine) with REALM_ID 6, MATERIAL_ID 6, lumenfruit lanterns, 6-point stars, and depth prepass cleanly', () => {
    const frag = createFragmentShaderSource(6, 6, {
      isSoftwareGl: false,
      useHdrFallback: false,
    });
    assert.match(frag, /#define REALM_ID 6/);
    assert.match(frag, /#define MATERIAL_ID 6/);
    assert.match(frag, /vesperineEval\(/);
    assert.match(frag, /float hollowStar =/);
    assert.match(frag, /vec3 lanternWarmth =/);
    assert.match(frag, /lumenGold/);
    assert.match(frag, /hydrangeaTurq/);
    assert.match(frag, /emberCrimson/);

    const depth = createDepthPrepassShaderSource(6);
    assert.match(depth, /#define REALM_ID 6/);
    assert.match(depth, /vesperineEval\(/);
  });

  it('specializes Apeiron Plate VIII (Mīzān) with REALM_ID 7, MATERIAL_ID 7, muqarnas vaults, 8-star oculus, girih latticework, and depth prepass cleanly', () => {
    const frag = createFragmentShaderSource(7, 7, {
      isSoftwareGl: false,
      useHdrFallback: false,
    });
    assert.match(frag, /#define REALM_ID 7/);
    assert.match(frag, /#define MATERIAL_ID 7/);
    assert.match(frag, /mizanEval\(/);
    assert.match(frag, /mizanOctagram\(/);
    assert.match(frag, /mizanGirihPattern\(/);
    assert.match(frag, /oculusSunTint/);
    assert.match(frag, /gMizanMasks/);

    const depth = createDepthPrepassShaderSource(7);
    assert.match(depth, /#define REALM_ID 7/);
    assert.match(depth, /mizanEval\(/);
  });
});


