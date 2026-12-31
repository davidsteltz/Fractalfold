export const VERTEX_SHADER_SOURCE = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2(3.0, -1.0),
  vec2(-1.0, 3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

// Shared analytical SDF geometry & single-pass orbit traps compiled cleanly per realm
const SHARED_SDF_GLSL = `
uniform float uDiveMix;
uniform float uDivePhase;
uniform float uDiveZoom;
uniform float uDiveOctaves;
uniform vec3 uDiveAnchor;

float gDivePhase = 0.0;
float gDiveZoom = 1.0;
float gDiveOctaves = 8.0;
float gPrimaryHitDist = 11.5;
vec4 gMycMasks = vec4(0.0);
float gMycFloorMask = 0.0;
vec4 gPrismMasks = vec4(0.0);
float gPrismFacet = 0.0;
vec4 gVespMasks = vec4(0.0);
float gVespFloorMask = 0.0;
vec4 gMizanMasks = vec4(0.0);
float gMizanFloorMask = 0.0;

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// Ray-sphere intersection centered at origin; returns (tNear, tFar), with tFar < 0.0 on miss.
vec2 intersectBoundingSphere(vec3 ro, vec3 rd, float radius) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - radius * radius;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

#if REALM_ID == 0
// --- Mandelbulb Abyss ---
// Algebraic power-8 expansion (Y-up spherical convention): replaces acos/atan/pow/sin/cos
// with pure multiplies/adds + 1 inversesqrt per iteration for identical geometry at 3-5x speed.
float mandelbulbDistPow8(vec3 p, int maxIter, out float outTrap, bool wantTrap) {
  vec3 z = p;
  float dr = 1.0;
  float r2 = dot(z, z);
  float trap = 1e6;
  int safeIter = clamp(maxIter, 2, 8);

  for (int i = 0; i < 8; i++) {
    if (i >= safeIter || r2 > 4.84) break;
    float r = sqrt(max(r2, 1e-10));
    float r4 = r2 * r2;
    dr = 8.0 * r4 * r2 * r * dr + 1.0;

    float y = z.y;
    float y2 = y * y;
    float xz2 = z.x * z.x + z.z * z.z;

    if (xz2 > 1e-12) {
      float invS = inversesqrt(xz2);
      float s = xz2 * invS;
      float b2 = y2 - xz2;
      float c4 = b2 * b2 - 4.0 * y2 * xz2;
      float s4Sq = 16.0 * y2 * xz2 * b2 * b2;
      float r8Cos8t = c4 * c4 - s4Sq;
      float r8Sin8t = s * 8.0 * y * b2 * c4;

      float cx = z.x * invS;
      float cz = z.z * invS;
      float c2x = cx * cx - cz * cz;
      float c2z = 2.0 * cx * cz;
      float c4x = c2x * c2x - c2z * c2z;
      float c4z = 2.0 * c2x * c2z;
      float c8x = c4x * c4x - c4z * c4z;
      float c8z = 2.0 * c4x * c4z;

      z = vec3(r8Sin8t * c8x, r8Cos8t, r8Sin8t * c8z) + p;
    } else {
      float r8 = r4 * r4;
      z = vec3(0.0, r8, 0.0) + p;
    }

    r2 = dot(z, z);
    if (wantTrap) {
      trap = min(trap, r2);
    }
  }
  outTrap = wantTrap ? clamp(1.0 - exp(-trap * 1.15), 0.0, 1.0) : 0.0;
  float rEnd = sqrt(max(r2, 1e-8));
  return 0.5 * log(max(rEnd, 1e-4)) * rEnd / max(dr, 1e-4);
}

#if POW8_FAST_ONLY == 0
float mandelbulbDistGeneral(vec3 p, int maxIter, out float outTrap, bool wantTrap) {
  vec3 z = p;
  float dr = 1.0;
  float r = 0.0;
  float trap = 1e6;
  float power = clamp(uPower, 2.5, 14.0);
  float twist = (uScale - 1.0) * 0.45;

  float maxOct = uDiveMix > 0.001 ? clamp(gDiveOctaves, 2.5, float(maxIter)) : float(maxIter);
  int fullOct = int(floor(maxOct));
  float fracOct = fract(maxOct);
  int loopEnd = clamp(fullOct + (fracOct > 0.002 ? 1 : 0), 1, 8);
  float dPrev = 0.0;
  float trapPrev = 0.0;
  bool hasPrev = false;

  for (int i = 0; i < 8; i++) {
    if (i >= loopEnd) break;
    r = length(z);
    if (r > 2.2) break;
    if (i == fullOct && fracOct > 0.002) {
      dPrev = 0.5 * log(max(r, 1e-4)) * r / max(dr, 1e-4);
      trapPrev = wantTrap ? clamp(1.0 - exp(-trap * 1.15), 0.0, 1.0) : 0.0;
      hasPrev = true;
    }
    float safeR = max(r, 1e-5);
    float theta = acos(clamp(z.y / safeR, -1.0, 1.0));
    float phi = atan(z.z, z.x) + twist * float(i) * 0.12;
    float zrMinus1 = pow(safeR, power - 1.0);
    dr = zrMinus1 * power * dr + 1.0;
    float zr = zrMinus1 * safeR;
    theta *= power;
    phi *= power;

    float sinT = sin(theta);
    z = zr * vec3(sinT * cos(phi), cos(theta), sinT * sin(phi)) + p;
    if (wantTrap) {
      trap = min(trap, dot(z, z));
    }
  }
  float rEnd = length(z);
  float dCurr = 0.5 * log(max(rEnd, 1e-4)) * rEnd / max(dr, 1e-4);
  float trapCurr = wantTrap ? clamp(1.0 - exp(-trap * 1.15), 0.0, 1.0) : 0.0;
  if (hasPrev) {
    outTrap = mix(trapPrev, trapCurr, fracOct);
    return mix(dPrev, dCurr, fracOct);
  }
  outTrap = trapCurr;
  return dCurr;
}
#endif

// Single consolidated dispatch so HLSL never inlines duplicate pow8/general loops per call site
float mandelbulbEval(vec3 p, int maxIter, out float outTrap, bool wantTrap) {
  #if POW8_FAST_ONLY == 1
  return mandelbulbDistPow8(p, maxIter, outTrap, wantTrap);
  #else
  float zoom = 1.0;
  vec3 evalP = p;
  if (uDiveMix > 0.001) {
    zoom = mix(1.0, max(gDiveZoom, 1e-4), uDiveMix);
    evalP = mix(p, uDiveAnchor + (p - uDiveAnchor) * gDiveZoom, uDiveMix);
  }
  bool usePow8 = (uDiveMix <= 0.001 || gDiveOctaves >= 7.99) &&
    abs(uPower - 8.0) < 0.002 &&
    abs(uScale - 1.0) < 0.002;
  float d = usePow8
    ? mandelbulbDistPow8(evalP, maxIter, outTrap, wantTrap)
    : mandelbulbDistGeneral(evalP, maxIter, outTrap, wantTrap);
  return d / zoom;
  #endif
}

float mapDist(vec3 p) {
  float unusedTrap;
  return mandelbulbEval(p, 8, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  float unusedTrap;
  return mandelbulbEval(p, 5, unusedTrap, false);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return mandelbulbEval(p, 8, trap, true);
}

#elif REALM_ID == 1
// --- Menger Cathedral ---
float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float mengerEval(vec3 p, out float outTrap, bool wantTrap) {
  vec3 q = p;
  float twist = (uScale - 1.0) * 0.55;
  if (abs(twist) > 0.0005) {
    q.xz *= rot2(twist * q.y * 0.45);
  }
  float ratio = clamp(uPower, 2.2, 3.8);

  if (uDiveMix < 0.001) {
    float d = sdBox(q, vec3(1.12));
    float s = 1.0;
    float trap = 1.0;

    for (int m = 0; m < 5; m++) {
      vec3 a = mod(q * s, 2.0) - 1.0;
      s *= ratio;
      vec3 r = abs(1.0 - 3.0 * abs(a));
      float da = max(r.x, r.y);
      float db = max(r.y, r.z);
      float dc = max(r.z, r.x);
      float c = (min(da, min(db, dc)) - 1.0) / s;
      if (c > d) {
        d = c;
        if (wantTrap) {
          trap = min(trap, float(m) * 0.22 + length(a) * 0.25);
        }
      }
    }
    outTrap = wantTrap ? clamp(trap, 0.0, 1.0) : 0.0;
    return d;
  }

  float ph = fract(gDivePhase);
  float s = mix(1.0, pow(ratio, -ph), uDiveMix);
  float dCore = -1e4;
  float c0 = 0.0;
  float c5 = 0.0;
  float trap = 1.0;
  float trap0 = 1.0;
  float trap5 = 1.0;

  for (int m = 0; m < 6; m++) {
    vec3 a = mod(q * s, 2.0) - 1.0;
    s *= ratio;
    vec3 r = abs(1.0 - 3.0 * abs(a));
    float da = max(r.x, r.y);
    float db = max(r.y, r.z);
    float dc = max(r.z, r.x);
    float c = (min(da, min(db, dc)) - 1.0) / s;
    float mTrap = max(0.0, float(m) - ph * uDiveMix) * 0.22 + length(a) * 0.25;
    if (m == 0) {
      c0 = c;
      trap0 = mTrap;
    } else if (m == 5) {
      c5 = c;
      trap5 = mTrap;
    } else if (c > dCore) {
      dCore = c;
      if (wantTrap) {
        trap = min(trap, mTrap);
      }
    }
  }

  float dRoot = mix(sdBox(q, vec3(1.12)), -1e4, uDiveMix);
  float dBase = max(dRoot, dCore);
  float w0 = mix(1.0, 1.0 - ph, uDiveMix);
  float w5 = uDiveMix * ph;
  float dWith0 = max(dBase, c0);
  float d1 = mix(dBase, dWith0, w0);
  float dWith5 = max(d1, c5);
  float d = mix(d1, dWith5, w5);

  if (wantTrap) {
    float t0 = c0 > dBase ? min(trap, trap0) : trap;
    float t1 = mix(trap, t0, w0);
    float t5 = c5 > d1 ? min(t1, trap5) : t1;
    outTrap = clamp(mix(t1, t5, w5), 0.0, 1.0);
  } else {
    outTrap = 0.0;
  }
  return d;
}

float mapDist(vec3 p) {
  float unusedTrap;
  return mengerEval(p, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  return mapDist(p);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return mengerEval(p, trap, true);
}

#elif REALM_ID == 2
// --- Apollonian Spires ---
float apollonianEval(vec3 p, out float outTrap, bool wantTrap) {
  vec3 q = p;
  if (uDiveMix > 0.001) {
    q.z -= 2.0 * fract(gDivePhase) * uDiveMix;
  }
  float scale = 1.0;
  float trap = 1e6;
  float invScale = clamp(uPower, 1.05, 1.75);
  float foldBias = clamp(uScale, 0.55, 1.65);

  float dCam = length(p - uCamPos);
  float targetOct = uDiveMix > 0.001
    ? mix(7.0, mix(5.35, 7.0, smoothstep(5.4, 1.4, dCam)), uDiveMix)
    : 7.0;
  int fullOct = int(floor(targetOct));
  float fracOct = fract(targetOct);
  int loopEnd = min(7, fullOct + (fracOct > 0.002 ? 1 : 0));
  float dPrev = 0.0;
  float trapPrev = 0.0;
  bool hasPrev = false;

  for (int i = 0; i < 7; i++) {
    if (i >= loopEnd) break;
    if (i == fullOct && fracOct > 0.002) {
      dPrev = 0.24 * abs(q.y) / max(scale, 1e-4);
      trapPrev = wantTrap ? clamp(trap * 0.8, 0.0, 1.0) : 0.0;
      hasPrev = true;
    }
    q = -1.0 + 2.0 * fract(0.5 * q + 0.5);
    q *= foldBias;
    float r2 = dot(q, q);
    if (wantTrap) {
      trap = min(trap, r2);
    }
    float k = invScale / max(r2, 0.14);
    q *= k;
    scale *= k * foldBias;
  }
  float dCurr = 0.24 * abs(q.y) / max(scale, 1e-4);
  float trapCurr = wantTrap ? clamp(trap * 0.8, 0.0, 1.0) : 0.0;
  if (hasPrev) {
    outTrap = mix(trapPrev, trapCurr, fracOct);
    return mix(dPrev, dCurr, fracOct);
  }
  outTrap = trapCurr;
  return dCurr;
}

float mapDist(vec3 p) {
  float unusedTrap;
  return apollonianEval(p, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  return mapDist(p);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return apollonianEval(p, trap, true);
}

#elif REALM_ID == 3
// --- Kleinian Canyon ---
float kleinianEval(vec3 p, out float outTrap, bool wantTrap) {
  float zoom = uDiveMix > 0.001 ? mix(1.0, max(gDiveZoom, 1e-4), uDiveMix) : 1.0;
  vec3 evalP = uDiveMix > 0.001 ? mix(p, uDiveAnchor + (p - uDiveAnchor) * gDiveZoom, uDiveMix) : p;
  vec3 z = evalP;
  float dr = 1.0;
  float trap = 1e6;
  float boxScale = -clamp(uPower, 1.8, 3.0);
  float absBoxScale = abs(boxScale);
  float foldLimit = clamp(uScale, 0.6, 1.5);

  float maxOct = uDiveMix > 0.001 ? clamp(gDiveOctaves, 3.5, 8.0) : 8.0;
  int fullOct = int(floor(maxOct));
  float fracOct = fract(maxOct);
  int loopEnd = min(8, fullOct + (fracOct > 0.002 ? 1 : 0));
  float dPrev = 0.0;
  float trapPrev = 0.0;
  bool hasPrev = false;

  for (int i = 0; i < 8; i++) {
    if (i >= loopEnd) break;
    if (i == fullOct && fracOct > 0.002) {
      dPrev = max(
        (length(z) - abs(boxScale - 1.0)) / max(abs(dr), 1e-4) - pow(absBoxScale, -float(max(i - 1, 0))),
        0.0
      );
      trapPrev = wantTrap ? clamp(sqrt(trap) * 0.45, 0.0, 1.0) : 0.0;
      hasPrev = true;
    }
    z = clamp(z, -foldLimit, foldLimit) * 2.0 - z;
    float r2 = dot(z, z);
    if (wantTrap) {
      trap = min(trap, r2);
    }
    if (r2 < 0.25) {
      z *= 4.0;
      dr *= 4.0;
    } else if (r2 < 1.0) {
      float inv = 1.0 / r2;
      z *= inv;
      dr *= inv;
    }
    z = z * boxScale + evalP;
    dr = dr * absBoxScale + 1.0;
  }
  float dCurr = max(
    (length(z) - abs(boxScale - 1.0)) / max(abs(dr), 1e-4) - pow(absBoxScale, -float(max(loopEnd - 1, 0))),
    0.0
  );
  float trapCurr = wantTrap ? clamp(sqrt(trap) * 0.45, 0.0, 1.0) : 0.0;
  float rawDist = hasPrev ? mix(dPrev, dCurr, fracOct) : dCurr;
  outTrap = hasPrev ? mix(trapPrev, trapCurr, fracOct) : trapCurr;
  return rawDist / zoom;
}

float mapDist(vec3 p) {
  float unusedTrap;
  return kleinianEval(p, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  return mapDist(p);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return kleinianEval(p, trap, true);
}

#elif REALM_ID == 4
// --- Plate V: Mycelial Canopy (Carved Ivory Gill Vaults & KIFS Budding Caps) ---
float mycHash21A(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float mycSminA(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float mycFloorYA(vec2 xz) {
  // Exact 8.8-unit Z periodicity (k = 2*PI / 8.8) for seamless Infinite Dive wrap
  float swell = 0.15 * sin(xz.x * 0.713998 + xz.y * 0.713998)
    + 0.10 * cos(xz.y * 0.713998 - xz.x * 0.713998)
    + 0.04 * sin(xz.x * 2.141995 - xz.y * 1.427997);
  float hyphalRoot = pow(0.5 + 0.5 * sin(xz.x * 2.141995 + cos(xz.y * 1.427997)), 3.0) * 0.035;
  return -1.48 + swell + hyphalRoot;
}

float mycBuddingMiniCapA(vec3 bp, float sScale) {
  vec3 p = bp * sScale;
  float r = length(p.xz);
  float y = p.y;
  float capR = 0.24;
  float rn = r / capR;
  float dome = 0.13 * (1.0 - 0.88 * clamp(rn * rn, 0.0, 1.3));
  float under = -0.02 + 0.07 * (1.0 - clamp(rn, 0.0, 1.1));
  float midY = 0.5 * (dome + under);
  float halfH = max(0.012, 0.5 * (dome - under));
  float dCap = length(max(vec2(r - capR, abs(y - midY) - halfH), 0.0))
    + min(max(r - capR, abs(y - midY) - halfH), 0.0) - 0.012;
  float dStem = max(length(p.xz) - 0.055, max(-y - 0.22, y - 0.02));
  return mycSminA(dCap, dStem, 0.025) / sScale;
}

float mycSingleMushroomA(
  vec3 p,
  vec2 cellCenter,
  vec2 hashId,
  float capSpanScale,
  float gillDensity,
  out vec4 matMasks
) {
  matMasks = vec4(0.0, 0.0, 0.0, 1.0);
  float h1 = mycHash21A(hashId);
  float h2 = mycHash21A(hashId * 1.73 + vec2(11.3, 5.7));

  float H = mix(1.98, 2.74, h1);
  float R = mix(1.06, 1.44, h2) * capSpanScale;
  float baseFloor = mycFloorYA(cellCenter);
  vec3 m = vec3(p.x - cellCenter.x, p.y - baseFloor, p.z - cellCenter.y);

  float xzDist = length(m.xz);
  float cylBound = max(xzDist - (R + 0.32), abs(m.y - H * 0.52) - (H * 0.62 + 0.35));
  if (cylBound > 0.32) {
    return cylBound * 0.92;
  }

  vec2 leanDir = vec2(cos(h1 * 6.28318), sin(h1 * 6.28318)) * mix(0.07, 0.24, h2);
  vec2 topOffset = leanDir * (sin(2.5) * 0.65 + 0.35);

  float u = clamp(m.y / H, 0.0, 1.0);
  vec2 spine = leanDir * (sin(u * 2.5) * 0.65 + u * u * 0.35);
  vec2 stemRel = m.xz - spine;
  float stemR = 0.145 + 0.115 * pow(1.0 - u, 2.3) + 0.045 * pow(u, 3.0);
  float stemPhi = atan(stemRel.y, stemRel.x) + m.y * (1.35 * (h1 - 0.5));
  float stemFlute = 0.008 * cos(stemPhi * 14.0);
  float dStemRad = length(stemRel) - (stemR + stemFlute);
  float dStem = max(dStemRad, max(-m.y - 0.18, m.y - (H + 0.06)));

  vec3 c = vec3(m.x - topOffset.x, m.y - H, m.z - topOffset.y);
  float rc = length(c.xz);
  float rn = rc / R;
  float domeY = 0.50 * R * (1.0 - 0.90 * pow(clamp(rn, 0.0, 1.28), 1.66));
  float underY = -0.10 * R + 0.28 * R * (1.0 - clamp(rn, 0.0, 1.15));
  float midY = 0.5 * (domeY + underY);
  float halfH = max(0.018, 0.5 * (domeY - underY));

  float dRad = rc - R;
  float dVert = abs(c.y - midY) - halfH;
  float dCapShell = length(max(vec2(dRad, dVert), 0.0)) + min(max(dRad, dVert), 0.0) - 0.024;

  float gillPhi = atan(c.z, c.x) + h2 * 6.28318;
  float primaryGill = 0.5 + 0.5 * cos(gillPhi * (12.0 * gillDensity) + 0.28 * sin(gillPhi * 6.0));
  float secondaryGill = 0.5 + 0.5 * cos(gillPhi * (24.0 * gillDensity));
  float gillPattern = mix(primaryGill, max(primaryGill, secondaryGill * 0.78), smoothstep(0.36, 0.74, rn));
  float underZone = smoothstep(midY + 0.025, underY + 0.02, c.y)
    * smoothstep(0.14, 0.28, rn)
    * smoothstep(1.03, 0.90, rn);
  float gillRelief = underZone * gillPattern * 0.044;
  float dCap = (dCapShell - gillRelief) * 0.72;

  float dBuds = 1e4;
  if (cylBound < 0.22) {
    float budScale = mix(1.18, 0.88, clamp((gillDensity - 2.0) / 2.5, 0.0, 1.0));
    const float sectorA = 6.2831853 / 6.0;
    float aStem = atan(m.z, m.x);
    float rStemBud = length(m.xz);
    float aFold = abs(mod(aStem + sectorA * 0.5, sectorA) - sectorA * 0.5);
    vec3 budLocal1 = vec3(rStemBud * cos(aFold) - 0.30, m.y - 0.42, rStemBud * sin(aFold));
    float dBud1 = mycBuddingMiniCapA(budLocal1, 1.35 * budScale);
    vec3 budLocal2 = vec3(abs(budLocal1.x) - 0.16, budLocal1.y - 0.10, abs(budLocal1.z) - 0.09);
    float dBud2 = mycBuddingMiniCapA(budLocal2, 2.55 * budScale);
    dBuds = min(dBud1, dBud2);

    const float sectorRim = 6.2831853 / 10.0;
    float aRim = atan(c.z, c.x) + h1 * 3.14159;
    float aRimFold = abs(mod(aRim + sectorRim * 0.5, sectorRim) - sectorRim * 0.5);
    vec3 rimLocal = vec3(rc * cos(aRimFold) - R * 0.94, c.y - underY - 0.04, rc * sin(aRimFold));
    dBuds = min(dBuds, mycBuddingMiniCapA(rimLocal, 1.95 * budScale));
  }

  float dCapStem = mycSminA(dCap, dStem, 0.085);
  float dUnit = mycSminA(dCapStem, dBuds, 0.042);

  float isCapTop = smoothstep(0.05, -0.02, abs(c.y - domeY)) * step(dCap - 0.04, dStem);
  float isGill = underZone * smoothstep(0.06, 0.0, dCap - dUnit);
  float isStem = smoothstep(0.04, -0.02, dStem - dCap);
  float topThick = max(domeY - c.y, 0.0);
  matMasks = vec4(isCapTop, isGill, isStem, topThick);

  return dUnit;
}

float mycelialEval(vec3 p, out float outTrap, bool wantTrap) {
  vec3 evalP = uDiveMix > 0.001 ? p - vec3(0.0, 0.0, 8.8 * fract(gDivePhase) * uDiveMix) : p;
  float capSpanScale = clamp(uScale, 0.65, 1.45);
  float gillDensity = clamp(uPower, 2.0, 4.5);

  const vec2 S = vec2(4.4, 4.4);
  vec2 idA = floor(evalP.xz / S + 0.5);
  vec2 centerA = idA * S;
  vec2 hashIdA = vec2(idA.x, mod(idA.y, 2.0));

  vec2 idB = floor(evalP.xz / S) + 0.5;
  vec2 centerB = idB * S;
  vec2 hashIdB = vec2(idB.x, mod(idB.y - 0.5, 2.0) + 0.5);

  vec4 masksA, masksB;
  float dA = mycSingleMushroomA(evalP, centerA, hashIdA, capSpanScale, gillDensity, masksA);
  float dB = mycSingleMushroomA(evalP, centerB, hashIdB, capSpanScale, gillDensity, masksB);

  float dFungi = mycSminA(dA, dB, 0.14);
  vec4 masks = dA < dB ? masksA : masksB;

  float dFloor = (evalP.y - mycFloorYA(evalP.xz)) * 0.85;
  float dTotal = mycSminA(dFungi, dFloor, 0.24);
  float floorMask = smoothstep(0.18, -0.05, dFloor - dFungi);

  if (wantTrap) {
    gMycMasks = masks;
    gMycFloorMask = floorMask;
    float zoneTrap = mix(0.46, 0.92, masks.y);
    zoneTrap = mix(zoneTrap, 0.62, masks.z * (1.0 - masks.y));
    zoneTrap = mix(zoneTrap, 0.16, floorMask);
    outTrap = clamp(zoneTrap, 0.0, 1.0);
  } else {
    outTrap = 0.5;
  }

  return dTotal;
}

float mapDist(vec3 p) {
  float unusedTrap;
  return mycelialEval(p, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  return mapDist(p);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return mycelialEval(p, trap, true);
}

#elif REALM_ID == 5
// --- Plate VI: Prism Sanctuary (Faceted Smoked-Glass & Champagne-Gold Vaulted Chamber) ---
float prismSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float prismSanctuaryEval(vec3 p, out float outTrap, bool wantTrap) {
  vec3 evalP = uDiveMix > 0.001 ? p - vec3(0.0, 0.0, 3.2 * fract(gDivePhase) * uDiveMix) : p;
  float span = clamp(uScale, 0.76, 1.34);
  float filigree = clamp(uPower, 2.2, 3.8);

  float ax = abs(evalP.x);
  float ay = evalP.y;
  float zBay = mod(evalP.z + 1.6, 3.2) - 1.6;

  // Stepped obsidian sanctuary floor & side plinths with inlaid champagne-gold aisle seams
  float plinthStep = smoothstep(1.36 * span, 1.44 * span, ax) * 0.24;
  float dFloorBase = evalP.y + (1.60 - plinthStep);
  float dAisleInner = abs(ax - 0.66 * span);
  float dAisleOuter = abs(ax - 1.24 * span);
  float dZSeam = abs(zBay);
  float floorSeamDist = min(min(dAisleInner, dAisleOuter), dZSeam);
  float floorGroove = smoothstep(0.032, 0.006, floorSeamDist) * 0.008;
  float dFloor = (dFloorBase + floorGroove) * 0.85;

  // Pointed faceted sanctuary arch volume (positive in open nave air)
  float dWall = 1.90 * span - ax;
  float dSlope1 = 2.20 * span - (ax * 0.80 + max(ay - 0.10, 0.0) * 0.60);
  float dSlope2 = 2.02 * span - (ax * 0.56 + max(ay - 0.55, 0.0) * 0.83);
  float dArchAir = prismSmin(dWall, prismSmin(dSlope1, dSlope2, 0.13), 0.13);

  // Interlocking diamond lattice bays & 3-step KIFS beveled smoked-glass coffers
  float sArc = ay + (1.90 * span - ax) * 0.92;
  vec2 uv45 = 0.70710678 * vec2(zBay + sArc, zBay - sArc);
  float latticeFreq = 0.68 * (filigree / 3.0);
  vec2 dCell = abs(fract(uv45 * latticeFreq) - 0.5) / latticeFreq;
  float mullionDist = min(dCell.x, dCell.y);
  float mullionBar = smoothstep(0.056, 0.018, mullionDist);

  vec2 kq = dCell;
  float kScale = 1.0;
  for (int k = 0; k < 3; k++) {
    kq = abs(kq - 0.16 / kScale);
    if (kq.x < kq.y) kq = kq.yx;
    kScale *= 2.05;
  }
  float subMullion = smoothstep(0.022, 0.005, min(kq.x, kq.y));
  float cofferPocket = smoothstep(0.036, 0.145, mullionDist) * 0.115;
  float kifsBevel = subMullion * 0.018;
  float ribSuppress = 1.0 - smoothstep(0.24, 0.10, abs(zBay));
  float dBayVault = (dArchAir + cofferPocket - mullionBar * 0.036 * ribSuppress - kifsBevel * ribSuppress) * 0.70;

  // Champagne-gold structural transverse ribs framing each bay
  vec2 ribQ = vec2(dArchAir - 0.19, abs(zBay) - 0.088);
  float dRibRaw = length(max(ribQ, 0.0)) + min(max(ribQ.x, ribQ.y), 0.0) - 0.022;
  float ribFlute = smoothstep(0.042, 0.010, abs(dArchAir - 0.12)) * 0.014;
  float dRib = dRibRaw + ribFlute;

  // Faceted diamond keystone anchored at vault apex
  vec3 pKey = vec3(evalP.x, evalP.y - 2.34 * span, zBay);
  float dKeystone = (abs(pKey.x) * 0.86 + abs(pKey.y) * 0.52 + abs(pKey.z) * 0.86 - 0.18) * 0.78;

  float dArchStruct = prismSmin(dBayVault, dRib, 0.032);
  dArchStruct = prismSmin(dArchStruct, dKeystone, 0.026);
  float dTotal = prismSmin(dArchStruct, dFloor, 0.065);

  if (wantTrap) {
    float isRib = smoothstep(0.045, -0.01, dRib - dBayVault) * step(0.05, dFloor - dRib);
    float isKey = smoothstep(0.04, -0.01, dKeystone - dBayVault);
    float goldRibMask = clamp(max(isRib, isKey), 0.0, 1.0);
    float isFloor = smoothstep(0.08, -0.02, dFloor - dArchStruct);
    float latticeMask = clamp(
      max(mullionBar, subMullion * 0.65) * ribSuppress * (1.0 - isFloor) * (1.0 - goldRibMask),
      0.0,
      1.0
    );
    float floorInlay = smoothstep(0.042, 0.008, floorSeamDist) * isFloor;
    float bevelMask = clamp(
      smoothstep(0.06, 0.012, abs(dCell.x - dCell.y)) * 0.45 +
      smoothstep(0.038, 0.008, abs(mullionDist - 0.052)) +
      smoothstep(0.032, 0.006, abs(dArchAir - 0.19)) * isRib,
      0.0,
      1.0
    );
    gPrismMasks = vec4(goldRibMask, latticeMask, floorInlay, bevelMask);
    gPrismFacet = clamp(fract(dot(floor(uv45 * latticeFreq), vec2(0.37, 0.61))) * 0.7 + subMullion * 0.3, 0.0, 1.0);

    float zoneTrap = mix(0.24, 0.88, goldRibMask);
    zoneTrap = mix(zoneTrap, 0.74, latticeMask * (1.0 - goldRibMask));
    zoneTrap = mix(zoneTrap, 0.82, floorInlay);
    zoneTrap = mix(zoneTrap, 0.16, isFloor * (1.0 - floorInlay));
    outTrap = clamp(zoneTrap, 0.0, 1.0);
  } else {
    outTrap = 0.45;
  }

  return dTotal;
}

float mapDist(vec3 p) {
  float unusedTrap;
  return prismSanctuaryEval(p, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  return mapDist(p);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return prismSanctuaryEval(p, trap, true);
}

#elif REALM_ID == 6
// --- Plate VII: Vesperine (Intertwined Bark Portal Arches, Golden Lumenfruit & Hydrangea Hollows) ---
float vespSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float vespFloorY(vec2 xz) {
  // Exact 4.2-unit Z periodicity (k = 2*PI / 4.2 = 1.4959965) for seamless Infinite Dive wrap
  return -1.48
    + 0.08 * sin(xz.x * 1.1) * cos(xz.y * 1.4959965)
    + 0.04 * cos(xz.x * 2.2 + xz.y * 1.4959965);
}

float vesperineEval(vec3 p, out float outTrap, bool wantTrap) {
  vec3 evalP = uDiveMix > 0.001 ? p - vec3(0.0, 0.0, 4.2 * fract(gDivePhase) * uDiveMix) : p;
  float span = clamp(uScale, 0.78, 1.32);
  float canopyFold = clamp(uPower, 2.2, 3.8);

  float ax = abs(evalP.x);
  float zBay = mod(evalP.z + 2.1, 4.2) - 2.1;

  // Undulating mossy garden floor
  float fyHere = vespFloorY(evalP.xz);
  float dFloor = (evalP.y - fyHere) * 0.85;

  // Intertwined charcoal-bark portal arches rising from mossy roots and meeting at crown
  float hNorm = clamp((evalP.y + 1.55) / (3.25 * span), 0.0, 1.0);
  float archX = 1.28 * span * (1.0 - pow(hNorm, 1.55));
  float trunkR = 0.165 - 0.065 * hNorm;
  float barkFlute = 0.007 * sin(atan(zBay, max(abs(ax - archX), 1e-4)) * 10.0 + evalP.y * 3.8);
  float dxArch = ax - archX;
  float dMain = max(length(vec2(dxArch, zBay)) - (trunkR + barkFlute), evalP.y - 1.74 * span) * 0.72;

  float coilAngle = hNorm * 9.424778 + (evalP.x >= 0.0 ? 0.35 : -0.35);
  vec2 coilOff = vec2(cos(coilAngle), sin(coilAngle)) * 0.078;
  float dVineA = max(length(vec2(dxArch, zBay) - coilOff) - trunkR * 0.56, evalP.y - 1.72 * span) * 0.72;
  float dVineB = max(length(vec2(dxArch, zBay) + coilOff) - trunkR * 0.52, evalP.y - 1.72 * span) * 0.72;
  float dArch = vespSmin(dMain, vespSmin(dVineA, dVineB, 0.05), 0.055);

  // Compact 3-step KIFS canopy branching boughs overhead
  float dCanopyBound = max(ax - 1.68 * span, abs(evalP.y - 1.32 * span) - 0.92);
  float dCanopy = dCanopyBound * 0.90;
  if (dCanopyBound < 0.32) {
    vec3 kq = vec3(ax - 0.62 * span, evalP.y - 1.18 * span, zBay);
    float branchReach = mix(0.26, 0.38, clamp((canopyFold - 2.2) / 1.6, 0.0, 1.0));
    float kScale = 1.0;
    float dTwig = 1e4;
    for (int k = 0; k < 3; k++) {
      kq.xz = abs(kq.xz);
      if (kq.x < kq.z) kq.xz = kq.xz.yx;
      kq.xy *= rot2(0.36);
      kq.yz *= rot2(0.22);
      kq -= vec3(branchReach / kScale, 0.22 / kScale, 0.14 / kScale);
      float segLen = 0.24 / kScale;
      float seg = length(max(abs(kq) - vec3(0.028 / kScale, segLen, 0.028 / kScale), 0.0)) - 0.014 / kScale;
      dTwig = min(dTwig, seg);
      kScale *= 1.68;
    }
    dCanopy = max(dTwig * 0.85, max(dCanopyBound, 0.25 - evalP.y));
  }

  float dBark = vespSmin(dArch, dCanopy, 0.072);

  // Hanging warm golden lumenfruit orbs + slender drop tendrils
  float dOrbInner = length(vec3(ax - 0.68 * span, evalP.y - 0.68 * span, zBay)) - 0.115;
  float dOrbOuter = length(vec3(ax - 0.94 * span, evalP.y - 0.92 * span, abs(zBay) - 0.85)) - 0.095;
  float dOrbCrown = length(vec3(evalP.x, evalP.y - 1.38 * span, zBay)) - 0.135;
  float dOrbs = min(dOrbInner, min(dOrbOuter, dOrbCrown));

  float dDropSide = max(length(vec2(ax - 0.68 * span, zBay)) - 0.014, max(0.68 * span - evalP.y, evalP.y - 1.02 * span));
  float dDropCrown = max(length(vec2(evalP.x, zBay)) - 0.016, max(1.38 * span - evalP.y, evalP.y - 1.72 * span));
  dBark = min(dBark, min(dDropSide, dDropCrown));

  // Matte turquoise hydrangea-floret clusters tucked into mossy arch-base hollows
  float fyBase = vespFloorY(vec2(1.24 * span, 0.48));
  float floretRelief = 0.014 * sin(evalP.x * 24.0) * sin(evalP.y * 24.0) * cos(evalP.z * 24.0);
  float dHydA = length(vec3(ax - 1.24 * span, evalP.y - (fyBase + 0.16), abs(zBay) - 0.48)) - 0.21;
  float dHydB = length(vec3(ax - 1.04 * span, evalP.y - (fyBase + 0.12), abs(zBay) - 0.88)) - 0.17;
  float dHyd = (min(dHydA, dHydB) - floretRelief) * 0.85;

  float dBotanic = min(dBark, dOrbs);
  float dGarden = vespSmin(dFloor, dHyd, 0.075);
  float dTotal = vespSmin(dBotanic, dGarden, 0.085);

  if (wantTrap) {
    float isOrb = smoothstep(0.032, -0.008, dOrbs - dBark) * step(0.03, dGarden - dOrbs);
    float isHyd = smoothstep(0.038, -0.010, dHyd - min(dBark, dFloor)) * (1.0 - isOrb);
    float isFloor = smoothstep(0.14, -0.04, dFloor - dBotanic) * (1.0 - isHyd) * (1.0 - isOrb);
    float isBark = clamp(1.0 - isOrb - isHyd - isFloor, 0.0, 1.0);
    float emberGlow = smoothstep(0.64, 0.0, length(vec2(ax - 1.22 * span, abs(zBay) - 0.45)))
      * smoothstep(fyBase + 0.48, fyBase - 0.04, evalP.y);
    gVespMasks = vec4(isBark, isOrb, isHyd, emberGlow);
    gVespFloorMask = isFloor;

    float zoneTrap = mix(0.28, 0.92, isOrb);
    zoneTrap = mix(zoneTrap, 0.62, isHyd);
    zoneTrap = mix(zoneTrap, 0.14, isFloor);
    outTrap = clamp(zoneTrap, 0.0, 1.0);
  } else {
    outTrap = 0.42;
  }

  return dTotal;
}

float mapDist(vec3 p) {
  float unusedTrap;
  return vesperineEval(p, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  return mapDist(p);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return vesperineEval(p, trap, true);
}

#else
// --- Plate VIII: Mīzān (Strictly Aniconic Vaulted Abbasid Dome, Muqarnas Tiers & Girih Latticework) ---
float mizanSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

// 8-pointed star (octagram) signed distance in XZ plane
float mizanOctagram(vec2 p, float r) {
  vec2 ap = abs(p);
  float sqA = max(ap.x, ap.y);
  float sqB = max(abs(p.x + p.y), abs(p.x - p.y)) * 0.70710678;
  return min(sqA, sqB) - r;
}

// Compact 3-step KIFS girih interlacing star-and-polygon rib relief in planar wall coordinates
void mizanGirihPattern(vec2 uv, float intricacy, out float ribMask, out float glazeMask) {
  vec2 g = mod(uv * 1.15 + 0.5, 1.0) - 0.5;
  float s = 1.0;
  float dMin = 1e4;
  for (int i = 0; i < 3; i++) {
    g = abs(g);
    if (g.x < g.y) g = g.yx;
    g -= vec2(0.165, 0.082) / s;
    g = g * rot2(0.39269908); // pi/8 octagonal girih star fold
    float dPoly = abs(max(abs(g.x), abs(g.y) * 1.41421356) - 0.145 / s);
    dMin = min(dMin, dPoly * s);
    s *= mix(1.42, 1.62, clamp((intricacy - 2.2) / 1.6, 0.0, 1.0));
  }
  ribMask = smoothstep(0.036, 0.008, dMin);
  glazeMask = smoothstep(0.018, 0.068, dMin);
}

float mizanEval(vec3 p, out float outTrap, bool wantTrap) {
  vec3 evalP = uDiveMix > 0.001 ? p - vec3(0.0, 0.0, 4.6 * fract(gDivePhase) * uDiveMix) : p;
  float span = clamp(uScale, 0.82, 1.28);
  float intricacy = clamp(uPower, 2.2, 3.8);

  float ax = abs(evalP.x);
  float zBay = mod(evalP.z + 2.3, 4.6) - 2.3;
  float az = abs(zBay);
  float rHoriz = length(vec2(evalP.x, zBay));

  // Calm dark mirror-tile courtyard floor echoing the 8-pointed star geometry above
  float octInner = abs(mizanOctagram(vec2(evalP.x, zBay), 0.72 * span));
  float octOuter = abs(mizanOctagram(vec2(evalP.x, zBay), 1.38 * span));
  float octGrid = abs(fract(max(ax, az) * 1.15) - 0.5);
  float floorGroove = smoothstep(0.022, 0.004, min(octInner, octOuter)) * 0.006 + smoothstep(0.016, 0.003, octGrid) * 0.003;
  float dFloor = (evalP.y + 1.52 + floorGroove) * 0.90;

  // Soaring pointed Abbasid dome shell above y = 0.18 * span
  float cOff = 0.36 * span;
  float rArc = 2.46 * span;
  float distArc = length(vec2(rHoriz + cOff, evalP.y - 0.18 * span));
  float dDomeRaw = max((rArc - 0.14 * span) - distArc, distArc - (rArc + 0.16 * span));
  float dDome = max(dDomeRaw, 0.18 * span - evalP.y);

  // Tiered honeycomb muqarnas stalactite vaults inside dome soffit & squinches
  float muqRib = 0.0;
  float muqPocket = 0.0;
  if (evalP.y > 0.08 * span && abs(dDomeRaw) < 0.28 * span) {
    float yNorm = clamp((evalP.y - 0.08 * span) / (1.50 * span), 0.0, 1.0);
    float tierFreq = mix(4.0, 6.0, clamp((intricacy - 2.2) / 1.6, 0.0, 1.0));
    float tierVal = yNorm * tierFreq;
    float tierIdx = floor(tierVal);
    float tierFrac = fract(tierVal);
    float sector = 6.2831853 / 16.0;
    float ang = atan(zBay, evalP.x) + mod(tierIdx, 2.0) * (sector * 0.5);
    float aCell = abs(mod(ang + sector * 0.5, sector) - sector * 0.5) / (sector * 0.5);
    float nicheCup = (1.0 - aCell * aCell) * sin(tierFrac * 3.14159265);
    float tierStep = smoothstep(0.0, 0.18, tierFrac) * smoothstep(1.0, 0.84, tierFrac);
    float corbelRelief = (0.048 * nicheCup * tierStep - 0.016 * (1.0 - tierStep));
    dDome += corbelRelief * smoothstep(0.10 * span, 0.24 * span, evalP.y);
    muqRib = smoothstep(0.84, 0.98, max(aCell, abs(tierFrac * 2.0 - 1.0)));
    muqPocket = smoothstep(0.32, 0.82, nicheCup);
  }

  // Open 8-pointed geometric star oculus at the dome zenith + beveled bronze star ring
  float dOculusCut = mizanOctagram(vec2(evalP.x, zBay), 0.56 * span);
  float dDomeVault = max(dDome, -max(dOculusCut, 1.55 * span - evalP.y));

  // Pointed horseshoe-lancet archways (N/S corridor portals + E/W colonnade arch bays)
  float archPinch = evalP.y < -0.25 * span ? 0.92 : 1.0;
  float archH = max(0.0, evalP.y + 0.25 * span) * 0.78;
  float dNsArchOpening = length(vec2(ax / archPinch, archH)) - 1.16 * span;
  float dZScreen = max(max(abs(az - 2.3) - 0.34, evalP.y - 0.58 * span), -dNsArchOpening);
  float dNsArchExtrados = max(abs(dNsArchOpening - 0.042 * span) - 0.026 * span, abs(az - 2.3) - 0.365);

  float dEwArchOpening = length(vec2(az / archPinch, archH)) - 1.08 * span;
  float dXWall = max(max(abs(ax - 2.12 * span) - 0.24, evalP.y - 0.58 * span), -dEwArchOpening);
  float dEwArchExtrados = max(abs(dEwArchOpening - 0.038 * span) - 0.024 * span, abs(ax - 2.12 * span) - 0.265);

  // Carve N/S & E/W arch portals cleanly through the lower dome drum before adding bronze moldings
  dDomeVault = max(dDomeVault, -max(dNsArchOpening, 1.72 * span - az));
  dDomeVault = max(dDomeVault, -max(dEwArchOpening, 1.72 * span - ax));

  // Bevel bronze oculus frame collar
  float dOculusRim = max(abs(dOculusCut - 0.032 * span) - 0.028 * span, abs(evalP.y - 1.58 * span) - 0.058 * span);
  dDomeVault = min(dDomeVault, dOculusRim);

  // Recessed girih star-and-polygon latticework carved across spandrels & piers
  float girihRib = 0.0;
  float girihGlaze = 0.0;
  float nearWall = min(abs(az - 2.3) - 0.34, abs(ax - 2.12 * span) - 0.24);
  if (evalP.y < 0.62 * span && nearWall < 0.20) {
    vec2 wallUv = (abs(az - 2.3) - 0.34) < (abs(ax - 2.12 * span) - 0.24)
      ? vec2(ax, evalP.y)
      : vec2(az, evalP.y);
    mizanGirihPattern(wallUv, intricacy, girihRib, girihGlaze);
    float wallRelief = (0.024 * girihGlaze - 0.010 * girihRib) * smoothstep(-0.08, -0.01, -nearWall);
    dZScreen += wallRelief;
    dXWall += wallRelief;
  }

  float dWalls = min(min(dZScreen, dXWall), min(dNsArchExtrados, dEwArchExtrados));
  float dSanctuary = mizanSmin(dDomeVault, dWalls, 0.075);
  float dTotal = min(dFloor, dSanctuary);

  if (wantTrap) {
    float isFloor = smoothstep(0.05, -0.015, dFloor - dSanctuary);
    float isOculusBronze = smoothstep(0.04, -0.005, dOculusRim - dSanctuary) * (1.0 - isFloor);
    float isArchBronze = smoothstep(0.035, -0.005, min(dNsArchExtrados, dEwArchExtrados) - min(dZScreen, dXWall)) * (1.0 - isFloor);
    float floorStarInlay = smoothstep(0.028, 0.005, min(octInner, octOuter)) * isFloor;
    float isBronze = clamp(max(max(isOculusBronze, isArchBronze), max(muqRib * 0.78, max(girihRib * 0.45, floorStarInlay))), 0.0, 1.0);
    float isLapisGlaze = clamp(max(girihGlaze * (1.0 - isFloor), muqPocket * 0.72) * (1.0 - isBronze), 0.0, 1.0);
    float isTravertine = clamp((1.0 - isFloor - isBronze - isLapisGlaze), 0.0, 1.0);
    float isCrevice = clamp(girihGlaze * 0.55 + muqPocket * 0.45, 0.0, 1.0);

    gMizanMasks = vec4(isBronze, isLapisGlaze, isTravertine, isCrevice);
    gMizanFloorMask = isFloor;

    float zoneTrap = mix(0.46, 0.88, isBronze);
    zoneTrap = mix(zoneTrap, 0.28, isLapisGlaze);
    zoneTrap = mix(zoneTrap, 0.14, isFloor * (1.0 - floorStarInlay));
    outTrap = clamp(zoneTrap, 0.0, 1.0);
  } else {
    outTrap = 0.48;
  }

  return dTotal;
}

float mapDist(vec3 p) {
  float unusedTrap;
  return mizanEval(p, unusedTrap, false);
}

float mapDistFast(vec3 p) {
  return mapDist(p);
}

float mapDistWithTrap(vec3 p, out float trap) {
  return mizanEval(p, trap, true);
}
#endif
`;

// Pass 1a: Conservative Quarter-Resolution Cone-Marching Depth Pre-Pass (16-bit RG depth encoding)
const DEPTH_PREPASS_BODY = `precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uPower;
uniform float uScale;
uniform float uFov;
uniform int uMaxSteps;
uniform float uSurfaceDist;

${SHARED_SDF_GLSL}

void main() {
  gDivePhase = uDivePhase;
  gDiveZoom = uDiveZoom;
  gDiveOctaves = uDiveOctaves;

  vec2 fragCoord = vUv * uResolution;
  float minRes = min(uResolution.x, uResolution.y);
  vec2 uv = (fragCoord - 0.5 * uResolution) / minRes;

  float fov = (uFov > 0.01) ? uFov : 1.25;
  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamForward * fov + uCamRight * uv.x + uCamUp * uv.y);

  const float FAR_DIST = 11.5;
  float t = 0.0;
  float maxDist = FAR_DIST;
  bool shouldMarch = true;

  #if REALM_ID == 0 || REALM_ID == 1
  if (uDiveMix < 0.001) {
    vec2 bHit = intersectBoundingSphere(ro, rd, 2.05);
    if (bHit.y < 0.0) {
      shouldMarch = false;
      t = FAR_DIST;
    } else {
      t = max(0.0, bHit.x);
      maxDist = min(maxDist, bHit.y);
    }
  }
  #endif

  // Widened cone radius + strictly conservative stepping guarantees beam-front termination before thin spires
  float coneRadius = 1.75 / max(minRes, 1.0);
  float surfScale = clamp(0.48 + 0.52 * smoothstep(0.08, 1.8, uSurfaceDist), 0.45, 1.0);
  int maxSteps = clamp(uMaxSteps, 1, 56);
  if (shouldMarch) {
    bool hit = false;
    for (int i = 0; i < 56; i++) {
      if (i >= maxSteps) break;
      float d = mapDist(ro + rd * t);
      float eps = max(0.008 * surfScale, t * coneRadius);
      if (d < eps) {
        hit = true;
        break;
      }
      t += d * 0.95;
      if (t >= maxDist) break;
    }
    if (!hit && t >= maxDist) {
      t = FAR_DIST;
    }
  }

  // Encode normalized ray distance into 16 bits across RG channels (universally supported RGBA8)
  float normT = clamp(t / FAR_DIST, 0.0, 1.0);
  float hi = floor(normT * 255.0) / 255.0;
  float lo = fract(normT * 255.0);
  outColor = vec4(hi, lo, 0.0, 1.0);
}
`;

// Pass 1b: Tiny Quarter-Resolution 3x3 Minimum Depth Dilation (replaces 9x fetches per full-res pixel with 1)
export const DEPTH_DILATE_FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uRawDepthTex;
uniform vec2 uRawInvRes;
uniform vec2 uRawUvScale;
uniform vec2 uRawUvMax;

float decodeRG(vec2 rg) {
  return rg.r + rg.g / 255.0;
}

void main() {
  vec2 base = vUv * uRawUvScale;
  vec2 stepUv = uRawInvRes * 1.15;
  float minD = 1.0;
  vec2 bestRG = vec2(1.0, 1.0);

  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 suv = clamp(base + vec2(float(x), float(y)) * stepUv, vec2(0.0), uRawUvMax);
      vec2 rg = texture(uRawDepthTex, suv).rg;
      float d = decodeRG(rg);
      if (d < minD) {
        minD = d;
        bestRG = rg;
      }
    }
  }
  outColor = vec4(bestRG, 0.0, 1.0);
}
`;

// Pass 2: Compile-Time Specialized Linear PBR + Single-Pass Trap + Reused Noise + Sky Fast Path
const MAIN_FRAGMENT_BODY = `precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uPower;
uniform float uScale;
uniform float uFog;
uniform float uFov;
uniform int uMaxSteps;
uniform int uBootLight;
uniform float uSurfaceDist;
uniform vec3 uSunDir;
uniform float uKeyIntensity;
uniform float uAoStrength;
uniform float uSpecular;
uniform float uTextureStrength;
uniform float uPatina;
uniform vec3 uColorShadow;
uniform vec3 uColorMid;
uniform vec3 uColorHighlight;
uniform vec3 uColorSky;

// Multi-pass Pre-Dilated Depth Pre-Pass, Progressive Supersampling & Macro DoF uniforms
uniform sampler2D uDepthTex;
uniform vec2 uDepthUvScale;
uniform vec2 uDepthUvMax;
uniform int uUseDepthPrepass;
uniform sampler2D uPrevAccum;
uniform vec2 uAccumUvScale;
uniform vec2 uAccumUvMax;
uniform float uBlendWeight;
uniform int uSampleIndex;
uniform vec2 uJitter;
uniform vec2 uApertureOffset;
uniform float uDofAperture;
uniform float uFocusDist;
uniform float uStillRefine;
uniform vec2 uSampleSeed;
uniform float uDiveCrossfade;
uniform float uDiveNextZoom;
uniform float uDiveNextOctaves;

${SHARED_SDF_GLSL}

const float PI = 3.14159265359;
const float FAR_DIST = 11.5;

struct PaletteLinear {
  vec3 shadow;
  vec3 mid;
  vec3 highlight;
  vec3 sky;
};

vec3 srgbToLinear(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

// Compile-time HDR encoding specialization (zero runtime branching)
vec3 encodeAccum(vec3 lin) {
  #if USE_HDR_FALLBACK == 0
  return lin;
  #else
  vec3 safe = max(lin, vec3(0.0));
  return safe / (vec3(1.0) + safe);
  #endif
}

vec3 decodeAccum(vec3 enc) {
  #if USE_HDR_FALLBACK == 0
  return enc;
  #else
  vec3 clamped = clamp(enc, vec3(0.0), vec3(0.996));
  return clamped / max(vec3(1.0) - clamped, vec3(0.004));
  #endif
}

float decodeDepthRG(vec2 rg) {
  return (rg.r + rg.g / 255.0) * FAR_DIST;
}

// Interleaved Gradient Noise with progressive per-sample golden-ratio rotation
float ign(vec2 fragCoord, int sampleIdx) {
  vec2 p = fragCoord + float(sampleIdx) * vec2(5.588238, 11.176476);
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm2D(vec2 p) {
  float v = 0.0;
  float a = 0.54;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * valueNoise2D(p);
    p = rot * p * 2.04 + vec2(11.3, 7.1);
    a *= 0.48;
  }
  return v;
}

float valueNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, u.x);
  float nx10 = mix(n010, n110, u.x);
  float nx01 = mix(n001, n101, u.x);
  float nx11 = mix(n011, n111, u.x);

  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

float fbm3D(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 3; i++) {
    v += a * valueNoise3D(p);
    p = p * 2.07 + vec3(17.3, 31.7, 11.1);
    a *= 0.48;
  }
  return v;
}

float gyroid3D(vec3 p) {
  return dot(sin(p), cos(p.yzx));
}

// Returns xyz = unit surface normal, w = discrete SDF mean curvature (+ convex ridge, - concave crevice)
vec4 calcNormalAndCurvature(vec3 p, float eps) {
  vec2 e = vec2(eps, -eps);
  float d1 = mapDist(p + e.xyy);
  float d2 = mapDist(p + e.yyx);
  float d3 = mapDist(p + e.yxy);
  float d4 = mapDist(p + e.xxx);
  vec3 n = normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
  float curvature = clamp((d1 + d2 + d3 + d4) / max(4.0 * eps, 1e-5), -1.5, 1.5);
  return vec4(n, curvature);
}

vec3 calcFastNormal(vec3 p, float eps) {
  vec2 e = vec2(eps, -eps);
  return normalize(
    e.xyy * mapDist(p + e.xyy) +
    e.yyx * mapDist(p + e.yyx) +
    e.yxy * mapDist(p + e.yxy) +
    e.xxx * mapDist(p + e.xxx)
  );
}

void buildOrthonormalBasis(vec3 n, out vec3 t1, out vec3 t2) {
  vec3 upVec = abs(n.y) < 0.92 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  t1 = normalize(cross(upVec, n));
  t2 = cross(n, t1);
}

// World-space 2+1 octave value-noise micro-bump with per-material scale/strength and fine-octave distance fade
float sampleMicroBumpScalar(vec3 gp, float fineFade) {
  float o1 = valueNoise3D(gp);
  float o2 = valueNoise3D(gp * 2.13 + vec3(7.3, 13.1, 5.7));
  float o3 = fineFade > 0.005 ? valueNoise3D(gp * 4.47 - vec3(11.9, 3.7, 19.3)) * fineFade : 0.0;
  return o1 * 0.56 + o2 * 0.29 + o3 * 0.15;
}

vec3 microNormalGrain(vec3 p, vec3 n, float t, float pixelCone) {
  float distFade = 1.0 / (1.0 + t * t * 0.12);
  float rayFootprint = t * pixelCone * 2.2;
  float macroFade = distFade * (1.0 - smoothstep(0.0030, 0.0110, rayFootprint));
  if (macroFade < 0.005) return vec3(0.0);
  float fineFade = (1.0 - smoothstep(0.55, 2.35, t)) * (1.0 - smoothstep(0.0010, 0.0048, rayFootprint));

  #if MATERIAL_ID == 0
  const float texScale = 22.0;
  const float bumpAmp = 0.108;
  #elif MATERIAL_ID == 1
  const float texScale = 11.5;
  const float bumpAmp = 0.078;
  #elif MATERIAL_ID == 2
  const float texScale = 14.0;
  const float bumpAmp = 0.054;
  #elif MATERIAL_ID == 3
  const float texScale = 13.0;
  const float bumpAmp = 0.082;
  #elif MATERIAL_ID == 4
  const float texScale = 16.5;
  const float bumpAmp = 0.072;
  #elif MATERIAL_ID == 5
  const float texScale = 18.0;
  const float bumpAmp = 0.042;
  #elif MATERIAL_ID == 6
  const float texScale = 15.0;
  const float bumpAmp = 0.068;
  #else
  const float texScale = 13.8;
  const float bumpAmp = 0.056;
  #endif

  vec3 gp = p * texScale;
  const float e = 0.065;
  float h0 = sampleMicroBumpScalar(gp, fineFade);
  float hx = sampleMicroBumpScalar(gp + vec3(e, 0.0, 0.0), fineFade);
  float hy = sampleMicroBumpScalar(gp + vec3(0.0, e, 0.0), fineFade);
  float hz = sampleMicroBumpScalar(gp + vec3(0.0, 0.0, e), fineFade);
  vec3 grad = vec3(hx - h0, hy - h0, hz - h0) / e;
  vec3 tangentGrad = grad - n * dot(grad, n);
  return -tangentGrad * (bumpAmp * macroFade);
}

float calcAO(vec3 p, vec3 n, float curvature, float dither) {
  if (uAoStrength < 0.01) return 1.0;
  float occ = 0.0;
  float sca = 1.0;
  int taps = clamp((uSampleIndex > 0 && uBootLight == 0) ? 5 : 3, 1, 5);
  vec3 aoT1, aoT2;
  buildOrthonormalBasis(n, aoT1, aoT2);
  float coneSpread = (uSampleIndex > 0 && uBootLight == 0) ? mix(0.16, 0.42, uStillRefine) : 0.0;
  float baseAngle = (dither + uSampleSeed.x) * 6.2831853;
  for (int i = 0; i < 5; i++) {
    if (i >= taps) break;
    float fi = float(i);
    float h = 0.016 + 0.068 * fi + 0.012 * fi * fi;
    vec3 aoDir = n;
    if (coneSpread > 0.001) {
      float ang = baseAngle + fi * 2.3999632;
      float rad = coneSpread * (0.35 + 0.65 * fract(uSampleSeed.y + fi * 0.381966));
      aoDir = normalize(n + (aoT1 * cos(ang) + aoT2 * sin(ang)) * rad);
    }
    float d = mapDistFast(p + aoDir * h);
    occ += max(h - d, 0.0) * sca;
    sca *= 0.62;
  }
  float creviceFold = smoothstep(-0.04, -0.58, curvature);
  float rawAo = clamp(1.0 - 3.15 * occ, 0.02, 1.0);
  rawAo *= mix(1.0, 0.48, creviceFold * 0.82);
  return mix(1.0, rawAo, clamp(uAoStrength, 0.0, 1.0));
}

float calcSoftShadow(vec3 ro, vec3 rd, float dither) {
  #if IS_SOFTWARE_GL == 1
  return 1.0;
  #else
  if (uBootLight >= 2) return 1.0;
  vec3 shadowDir = rd;
  if (uSampleIndex > 0 && uBootLight == 0 && uStillRefine > 0.005) {
    vec3 sT1, sT2;
    buildOrthonormalBasis(rd, sT1, sT2);
    float ang = (dither + uSampleSeed.x) * 6.2831853;
    float rad = sqrt(fract(uSampleSeed.y + dither * 0.618034)) * (0.028 * uStillRefine);
    shadowDir = normalize(rd + (sT1 * cos(ang) + sT2 * sin(ang)) * rad);
  }
  float res = 1.0;
  float t = 0.032 + dither * 0.014 * uStillRefine;
  float ph = 1e10;
  int maxShadowSteps = uBootLight == 1 ? 6 : clamp((uSampleIndex > 0) ? 16 : 12, 1, 16);
  float maxShadowT = uBootLight == 1 ? 2.6 : 3.8;
  for (int i = 0; i < 16; i++) {
    if (i >= maxShadowSteps) break;
    float h = mapDistFast(ro + shadowDir * t);
    float y = h * h / max(2.0 * ph, 1e-5);
    float d = sqrt(max(0.0, h * h - y * y));
    res = min(res, 7.2 * d / max(0.001, t - y));
    ph = h;
    t += clamp(h, 0.024, 0.28);
    if (res < 0.03 || t > maxShadowT) break;
  }
  return clamp(res, 0.03, 1.0);
  #endif
}

// Physically inspired Rayleigh + Mie sky dome with warm charcoal depth & subtle cirrus mist
vec3 getSkyColor(vec3 rd, vec3 sunDir, PaletteLinear pal, bool withClouds) {
  float sunAmt = max(dot(rd, sunDir), 0.0);
  float up = clamp(rd.y, 0.0, 1.0);
  float down = clamp(-rd.y, 0.0, 1.0);
  float horizonBand = exp(-abs(rd.y) * 5.2);

  vec3 baseAtmos = pal.sky * 0.65 + vec3(0.0022, 0.0025, 0.0034);
  vec3 zenith = baseAtmos * vec3(0.55, 0.62, 0.78) + vec3(0.0008, 0.0011, 0.0018);
  vec3 nadir = baseAtmos * 0.45 + pal.shadow * 0.12;
  vec3 sunTint = mix(vec3(0.95, 0.68, 0.40), pal.highlight * 0.95 + vec3(0.08), 0.35);
  vec3 horizonGlow = mix(baseAtmos * 1.45 + vec3(0.0045, 0.0042, 0.0052), sunTint * 0.045, 0.12 + 0.25 * pow(sunAmt, 2.8));

  vec3 sky = mix(baseAtmos, zenith, pow(up, 0.58));
  sky = mix(sky, nadir, pow(down, 0.65));
  sky = mix(sky, horizonGlow, horizonBand * 0.62);

  float sunStrength = clamp(uKeyIntensity * 0.52, 0.20, 1.25);
  sky += sunTint * pow(sunAmt, 7.0) * 0.035 * sunStrength;
  sky += sunTint * pow(sunAmt, 42.0) * 0.12 * sunStrength;
  sky += sunTint * pow(sunAmt, 360.0) * 0.55 * sunStrength;

  if (withClouds && rd.y > -0.05) {
    vec2 cloudUv = rd.xz / (max(rd.y, 0.0) + 0.28);
    float drift = uTime * 0.006;
    float c1 = fbm2D(cloudUv * 1.15 + vec2(drift, -drift * 0.45));
    float c2 = fbm2D(cloudUv * 2.6 - vec2(drift * 1.3, c1 * 0.85));
    float cloudMask = smoothstep(0.48, 0.88, c1 * 0.65 + c2 * 0.35);
    float fade = smoothstep(-0.02, 0.24, rd.y) * (1.0 - smoothstep(0.62, 0.98, rd.y));
    vec3 cloudLight = mix(
      baseAtmos * 1.35 + vec3(0.004, 0.0045, 0.006),
      sunTint * 0.12,
      pow(sunAmt, 3.0) * 0.65 + 0.12
    );
    sky = mix(sky, cloudLight, cloudMask * fade * 0.14);
  }

  return max(sky, vec3(0.0));
}

// Roughness-prefiltered procedural sky IBL for physically based reflections
vec3 sampleEnvIBL(vec3 reflDir, vec3 sunDir, PaletteLinear pal, float roughness) {
  vec3 sharpSky = getSkyColor(reflDir, sunDir, pal, false);
  vec3 hemiUp = pal.sky * 0.72 + vec3(0.008, 0.011, 0.017);
  vec3 hemiDown = pal.shadow * 0.42 + vec3(0.006, 0.005, 0.005);
  vec3 blurryEnv = mix(hemiDown, hemiUp, clamp(reflDir.y * 0.5 + 0.5, 0.0, 1.0));
  float sunBlur = pow(max(dot(reflDir, sunDir), 0.0), mix(18.0, 2.5, roughness));
  blurryEnv += mix(vec3(0.92, 0.68, 0.40), pal.highlight, 0.38) * sunBlur * 0.18 * (1.0 - roughness * 0.65);
  return mix(sharpSky, blurryEnv, smoothstep(0.06, 0.78, roughness));
}

vec3 getMaterialAlbedo(float trap, PaletteLinear pal) {
  vec3 col = mix(pal.shadow, pal.mid, smoothstep(0.08, 0.56, trap));
  return mix(col, pal.highlight, smoothstep(0.54, 0.94, trap));
}

// Cook-Torrance GGX PBR functions
float distributionGGX(float NdotH, float roughness) {
  float a = roughness * roughness;
  float a2 = a * a;
  float denom = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * denom * denom, 1e-5);
}

float geometrySchlickGGX(float NdotX, float roughness) {
  float r = roughness + 1.0;
  float k = (r * r) * 0.125;
  return NdotX / max(NdotX * (1.0 - k) + k, 1e-5);
}

float geometrySmith(float NdotV, float NdotL, float roughness) {
  return geometrySchlickGGX(NdotV, roughness) * geometrySchlickGGX(NdotL, roughness);
}

vec3 fresnelSchlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 fresnelSchlickRoughness(float cosTheta, vec3 F0, float roughness) {
  return F0 + (max(vec3(1.0 - roughness), F0) - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 multiBounceAO(float ao, vec3 albedo) {
  vec3 a = 2.0404 * albedo - 0.3324;
  vec3 b = -4.7951 * albedo + 0.6417;
  vec3 c = 2.7552 * albedo + 0.6903;
  return max(vec3(ao), ((ao * a + b) * ao + c) * ao);
}

float computeSpecularAO(float NdotV, float ao, float roughness) {
  return clamp(pow(NdotV + ao, exp2(-16.0 * roughness - 1.0)) - 1.0 + ao, 0.0, 1.0);
}

// Compile-time specialized heightfield that also emits center material channels so forward-difference
// bump mapping reuses the center evaluation with zero duplicate noise or gyroid calls.
float sampleSurfaceHeight(vec3 p, vec3 n, out vec4 outAux, bool wantAux) {
  outAux = vec4(0.0);
  #if MATERIAL_ID == 0
  // Coral Bronze: organic calcareous pores + rippling travertine micro-ridges
  float g1 = gyroid3D(p * 13.0);
  float g2 = gyroid3D(p * 31.0 + vec3(g1 * 1.15));
  float g3 = gyroid3D(p * 64.0 - vec3(g2 * 0.7));
  if (wantAux) {
    outAux = vec4(g1, g2, 0.0, 0.0);
  }
  return 0.48 * g1 + 0.36 * smoothstep(-0.75, 0.75, g2) + 0.16 * g3;
  #elif MATERIAL_ID == 1
  // Carved Stone: tri-planar running-bond ashlar blocks + chiseled mortar seams + sedimentary grain
  vec3 bp = p * 6.8;
  float course = floor(bp.y);
  float stagger = mod(course, 2.0) * 0.5;
  bp.xz += stagger;
  vec3 f = abs(fract(bp) - 0.5);
  vec3 faceMask = 1.0 - smoothstep(0.68, 0.92, abs(n));
  float seamX = smoothstep(0.43, 0.485, f.x) * faceMask.x;
  float seamY = smoothstep(0.42, 0.485, f.y) * faceMask.y;
  float seamZ = smoothstep(0.43, 0.485, f.z) * faceMask.z;
  float mortar = clamp(max(seamY, max(seamX, seamZ)), 0.0, 1.0);
  float sed = fbm3D(vec3(p.x * 8.5, p.y * 26.0, p.z * 8.5));
  float pit = gyroid3D(p * 48.0) * 0.12;
  if (wantAux) {
    float blockTone = mix(0.84, 1.16, hash31(floor(bp)));
    float brassBand =
      smoothstep(0.382, 0.412, f.y) *
      (1.0 - smoothstep(0.432, 0.462, f.y)) *
      faceMask.y *
      step(0.5, mod(course, 2.0));
    outAux = vec4(mortar, sed, blockTone, brassBand);
  }
  return (sed * 0.55 + pit) * (1.0 - mortar * 0.75) - mortar * 0.95;
  #elif MATERIAL_ID == 2
  // Quartz Strata: domain-warped geological bands + sharp crystalline cleavage facets
  float warp = fbm3D(p * 4.2) * 1.25;
  float strata = sin(p.y * 12.0 + (p.x + p.z) * 4.5 + warp * 5.0);
  float facetA = abs(gyroid3D(p * 19.0 + vec3(warp)));
  float facetB = abs(gyroid3D(p * 42.0 - vec3(warp * 0.5)));
  if (wantAux) {
    outAux = vec4(strata, facetA, 0.0, 0.0);
  }
  return 0.42 * strata + 0.40 * (1.0 - facetA) + 0.18 * (1.0 - facetB);
  #elif MATERIAL_ID == 3
  // Basalt Ore: stratified canyon ledges + fractured volcanic rock + recessed metallic veins
  float stratN = fbm3D(vec3(p.x * 3.4, p.y * 12.5, p.z * 3.4));
  float ledges = sin(p.y * 13.0 + stratN * 4.8);
  float cracks = abs(gyroid3D(p * 7.2 + vec3(stratN * 1.6)));
  float rockGrain = fbm3D(p * 24.0);
  float microPit = gyroid3D(p * 50.0) * 0.18;
  float veinGroove = smoothstep(0.14, 0.015, cracks);
  if (wantAux) {
    outAux = vec4(ledges, cracks, rockGrain, 0.0);
  }
  return 0.36 * ledges + 0.46 * (rockGrain * 0.65 + microPit) - 0.38 * veinGroove;
  #elif MATERIAL_ID == 4
  // Mycelial Ivory: longitudinal fibrous stipe striations + fine organic cap pores
  float fiber = sin(p.y * 4.2 + fbm3D(vec3(p.x * 16.0, p.y * 3.2, p.z * 16.0)) * 5.2);
  float pores = gyroid3D(p * 24.0);
  float velvet = fbm3D(p * 11.5);
  if (wantAux) {
    outAux = vec4(fiber, pores, velvet, 0.0);
  }
  return 0.42 * fiber + 0.34 * pores + 0.24 * velvet;
  #elif MATERIAL_ID == 5
  // Prism Nacre: honed smoked-glass micro-cleavage + fine brushed champagne-gold striations
  float grain = fbm3D(p * 10.5);
  float brushed = sin(p.z * 26.0 + p.x * 16.0 + grain * 2.2);
  float facetWave = abs(gyroid3D(p * 14.5 + vec3(grain * 0.6)));
  if (wantAux) {
    outAux = vec4(grain, brushed, facetWave, 0.0);
  }
  return 0.38 * grain + 0.32 * brushed + 0.30 * (1.0 - facetWave);
  #elif MATERIAL_ID == 6
  // Vesperine Bark & Gold: furrowed charcoal tree bark + mossy stone floor + matte floret tooth
  float barkFiber = sin(p.y * 5.4 + atan(p.z, p.x) * 3.0 + fbm3D(vec3(p.x * 14.0, p.y * 3.5, p.z * 14.0)) * 4.8);
  float mossTooth = fbm3D(p * 12.0);
  float floretCell = gyroid3D(p * 28.0);
  if (wantAux) {
    outAux = vec4(barkFiber, mossTooth, floretCell, 0.0);
  }
  return 0.44 * barkFiber + 0.34 * mossTooth + 0.22 * floretCell;
  #else
  // Abbasid Stone & Lapis: hand-dressed travertine ashlar courses + glazed ceramic tooth + fine chased bronze grain
  vec3 ap = p * 5.2;
  float course = floor(ap.y);
  ap.xz += mod(course, 2.0) * 0.5;
  vec3 af = abs(fract(ap) - 0.5);
  vec3 faceM = 1.0 - smoothstep(0.68, 0.92, abs(n));
  float joint = clamp(max(smoothstep(0.43, 0.485, af.y) * faceM.y, max(smoothstep(0.44, 0.485, af.x) * faceM.x, smoothstep(0.44, 0.485, af.z) * faceM.z)), 0.0, 1.0);
  float travGrain = fbm3D(vec3(p.x * 9.5, p.y * 22.0, p.z * 9.5));
  float glazeRipple = gyroid3D(p * 34.0) * 0.14;
  if (wantAux) {
    float slabTone = mix(0.86, 1.14, hash31(floor(ap)));
    outAux = vec4(joint, travGrain, slabTone, glazeRipple);
  }
  return (travGrain * 0.54 + glazeRipple) * (1.0 - joint * 0.72) - joint * 0.85;
  #endif
}

struct SurfaceMaterialSample {
  vec3 albedo;
  vec3 normal;
  float roughness;
  float metallic;
  float sssStrength;
  vec3 sssTint;
};

SurfaceMaterialSample evaluateSurfaceMaterial(
  vec3 p,
  vec3 n,
  float curvature,
  float trap,
  vec3 baseAlbedo,
  PaletteLinear pal,
  float t,
  float pixelCone
) {
  SurfaceMaterialSample mat;
  mat.albedo = baseAlbedo;
  mat.normal = n;
  mat.roughness = 0.68;
  mat.metallic = 0.04;
  mat.sssStrength = 0.0;
  mat.sssTint = pal.highlight;

  float convexWear = smoothstep(0.10, 0.62, curvature);
  float concaveDust = smoothstep(-0.06, -0.48, curvature);
  // Broad flat planes read as matte carved mineral/stone; sharp ridges catch a restrained satin sheen
  float broadPlane = (1.0 - smoothstep(0.06, 0.44, abs(curvature))) * (1.0 - smoothstep(0.52, 0.90, trap));
  float ridgeSheen = smoothstep(0.14, 0.64, curvature) * (0.45 + 0.55 * smoothstep(0.35, 0.88, trap));
  float pixelCurv = clamp(abs(curvature) * t * pixelCone * 28.0, 0.0, 0.42);
  float distRoughLift = smoothstep(1.2, 6.0, t) * 0.08;
  vec3 microGrain = microNormalGrain(p, n, t, pixelCone);

  float rawStrength = clamp(uTextureStrength, 0.0, 1.0);
  if (rawStrength < 0.005) {
    mat.albedo = mix(mat.albedo, mat.albedo * 1.08 + pal.highlight * 0.04, convexWear * 0.20);
    float baseRough = clamp(mix(0.84, 0.52, ridgeSheen) + broadPlane * 0.10 + concaveDust * 0.08, 0.42, 0.96);
    mat.roughness = clamp(sqrt(baseRough * baseRough + pixelCurv * pixelCurv) + distRoughLift, 0.40, 0.96);
    mat.normal = normalize(n + microGrain * (0.58 + 0.42 * mat.roughness));
    return mat;
  }

  #if REALM_ID == 3
  float realmTexScale = 0.52;
  #else
  float realmTexScale = 1.0;
  #endif
  vec3 tp = p * realmTexScale;

  float distFade = clamp(1.0 / (1.0 + t * t * 0.042), 0.14, 1.0);
  float texAmt = rawStrength * distFade;

  // Forward-difference gradient reuses center evaluation h0 -> 4 calls total (zero duplicate noise work)
  float surfScale = clamp(0.48 + 0.52 * smoothstep(0.08, 1.8, uSurfaceDist), 0.45, 1.0);
  float bumpEps = max(0.0018 * surfScale, t * pixelCone * 1.45) * realmTexScale;
  vec4 aux;
  vec4 unusedAux;
  float h0;
  vec3 grad;

  if (uDiveMix > 0.001) {
    float ph = fract(gDivePhase);
    #if REALM_ID == 1
    float ratio = clamp(uPower, 2.2, 3.8);
    float s0 = pow(ratio, -ph);
    float s1 = s0 * ratio;
    vec4 aux0;
    vec4 aux1;
    float hA = sampleSurfaceHeight(tp * s0, n, aux0, true);
    float hB = sampleSurfaceHeight(tp * s1, n, aux1, true);
    aux = mix(aux0, aux1, ph);
    h0 = mix(hA, hB, ph);
    vec3 tpGrad = tp * s0;
    float hx = sampleSurfaceHeight(tpGrad + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false);
    float hy = sampleSurfaceHeight(tpGrad + vec3(0.0, bumpEps, 0.0), n, unusedAux, false);
    float hz = sampleSurfaceHeight(tpGrad + vec3(0.0, 0.0, bumpEps), n, unusedAux, false);
    grad = vec3(hx - hA, hy - hA, hz - hA) / max(bumpEps, 1e-5);
    #elif REALM_ID == 2
    vec3 tpA = tp - vec3(0.0, 0.0, 2.0 * ph * realmTexScale);
    vec3 tpB = tp - vec3(0.0, 0.0, 2.0 * (ph - 1.0) * realmTexScale);
    vec4 aux0;
    vec4 aux1;
    float hA = sampleSurfaceHeight(tpA, n, aux0, true);
    float hB = sampleSurfaceHeight(tpB, n, aux1, true);
    aux = mix(aux0, aux1, ph);
    h0 = mix(hA, hB, ph);
    float hx = mix(
      sampleSurfaceHeight(tpA + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      ph
    );
    float hy = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      ph
    );
    float hz = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      ph
    );
    grad = vec3(hx - h0, hy - h0, hz - h0) / max(bumpEps, 1e-5);
    #elif REALM_ID == 4
    vec3 tpA = tp - vec3(0.0, 0.0, 8.8 * ph * realmTexScale);
    vec3 tpB = tp - vec3(0.0, 0.0, 8.8 * (ph - 1.0) * realmTexScale);
    vec4 aux0;
    vec4 aux1;
    float hA = sampleSurfaceHeight(tpA, n, aux0, true);
    float hB = sampleSurfaceHeight(tpB, n, aux1, true);
    aux = mix(aux0, aux1, ph);
    h0 = mix(hA, hB, ph);
    float hx = mix(
      sampleSurfaceHeight(tpA + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      ph
    );
    float hy = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      ph
    );
    float hz = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      ph
    );
    grad = vec3(hx - h0, hy - h0, hz - h0) / max(bumpEps, 1e-5);
    #elif REALM_ID == 5
    vec3 tpA = tp - vec3(0.0, 0.0, 3.2 * ph * realmTexScale);
    vec3 tpB = tp - vec3(0.0, 0.0, 3.2 * (ph - 1.0) * realmTexScale);
    vec4 aux0;
    vec4 aux1;
    float hA = sampleSurfaceHeight(tpA, n, aux0, true);
    float hB = sampleSurfaceHeight(tpB, n, aux1, true);
    aux = mix(aux0, aux1, ph);
    h0 = mix(hA, hB, ph);
    float hx = mix(
      sampleSurfaceHeight(tpA + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      ph
    );
    float hy = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      ph
    );
    float hz = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      ph
    );
    grad = vec3(hx - h0, hy - h0, hz - h0) / max(bumpEps, 1e-5);
    #elif REALM_ID == 6
    vec3 tpA = tp - vec3(0.0, 0.0, 4.2 * ph * realmTexScale);
    vec3 tpB = tp - vec3(0.0, 0.0, 4.2 * (ph - 1.0) * realmTexScale);
    vec4 aux0;
    vec4 aux1;
    float hA = sampleSurfaceHeight(tpA, n, aux0, true);
    float hB = sampleSurfaceHeight(tpB, n, aux1, true);
    aux = mix(aux0, aux1, ph);
    h0 = mix(hA, hB, ph);
    float hx = mix(
      sampleSurfaceHeight(tpA + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      ph
    );
    float hy = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      ph
    );
    float hz = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      ph
    );
    grad = vec3(hx - h0, hy - h0, hz - h0) / max(bumpEps, 1e-5);
    #elif REALM_ID == 7
    vec3 tpA = tp - vec3(0.0, 0.0, 4.6 * ph * realmTexScale);
    vec3 tpB = tp - vec3(0.0, 0.0, 4.6 * (ph - 1.0) * realmTexScale);
    vec4 aux0;
    vec4 aux1;
    float hA = sampleSurfaceHeight(tpA, n, aux0, true);
    float hB = sampleSurfaceHeight(tpB, n, aux1, true);
    aux = mix(aux0, aux1, ph);
    h0 = mix(hA, hB, ph);
    float hx = mix(
      sampleSurfaceHeight(tpA + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false),
      ph
    );
    float hy = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, bumpEps, 0.0), n, unusedAux, false),
      ph
    );
    float hz = mix(
      sampleSurfaceHeight(tpA + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      sampleSurfaceHeight(tpB + vec3(0.0, 0.0, bumpEps), n, unusedAux, false),
      ph
    );
    grad = vec3(hx - h0, hy - h0, hz - h0) / max(bumpEps, 1e-5);
    #else
    float logOct = max(-log2(max(gDiveZoom, 1e-4)), 0.0);
    float fOct = fract(logOct);
    float s0 = pow(2.0, floor(logOct));
    vec3 tp0 = (uDiveAnchor + (p - uDiveAnchor) * gDiveZoom) * realmTexScale * s0;
    vec3 tp1 = tp0 * 2.0;
    vec4 aux0;
    vec4 aux1;
    float hA = sampleSurfaceHeight(tp0, n, aux0, true);
    float hB = sampleSurfaceHeight(tp1, n, aux1, true);
    aux = mix(aux0, aux1, fOct);
    h0 = mix(hA, hB, fOct);
    float hx = sampleSurfaceHeight(tp0 + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false);
    float hy = sampleSurfaceHeight(tp0 + vec3(0.0, bumpEps, 0.0), n, unusedAux, false);
    float hz = sampleSurfaceHeight(tp0 + vec3(0.0, 0.0, bumpEps), n, unusedAux, false);
    grad = vec3(hx - hA, hy - hA, hz - hA) / max(bumpEps, 1e-5);
    #endif
  } else {
    h0 = sampleSurfaceHeight(tp, n, aux, true);
    float hx = sampleSurfaceHeight(tp + vec3(bumpEps, 0.0, 0.0), n, unusedAux, false);
    float hy = sampleSurfaceHeight(tp + vec3(0.0, bumpEps, 0.0), n, unusedAux, false);
    float hz = sampleSurfaceHeight(tp + vec3(0.0, 0.0, bumpEps), n, unusedAux, false);
    grad = vec3(hx - h0, hy - h0, hz - h0) / max(bumpEps, 1e-5);
  }
  float gradLen = length(grad);
  if (gradLen > 38.0) {
    grad *= 38.0 / gradLen;
  }
  vec3 tangentGrad = grad - n * dot(grad, n);

  #if MATERIAL_ID == 0
  // --- Coral Bronze (Weathered Smoked Basalt & Antique Cast Bronze) ---
  float g1 = aux.x;
  float g2 = aux.y;
  float pore = smoothstep(0.18, -0.85, g2);
  float crest = smoothstep(-0.08, 0.92, g1 * 0.65 + g2 * 0.35);

  vec3 patinaCol = mix(pal.shadow * 0.55, vec3(0.014, 0.028, 0.026), 0.36);
  vec3 darkBronze = mix(baseAlbedo * 0.72, pal.mid * 0.78, 0.45);
  vec3 gildedCrest = mix(darkBronze, pal.highlight * 0.86, 0.26);
  vec3 texturedCol = mix(darkBronze, patinaCol, pore * 0.58);
  texturedCol = mix(texturedCol, gildedCrest, crest * 0.36);
  texturedCol = mix(texturedCol, pal.highlight * 0.82, convexWear * 0.24);
  texturedCol = mix(texturedCol, patinaCol, concaveDust * 0.34);

  mat.albedo = mix(baseAlbedo * 0.82, texturedCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (0.020 * texAmt));
  mat.roughness = mix(0.84, clamp(mix(0.91, 0.54, crest) + pore * 0.07 - ridgeSheen * 0.08, 0.48, 0.96), texAmt);
  mat.metallic = mix(0.02, mix(0.01, 0.32, crest) * (1.0 - pore * 0.75), texAmt);
  mat.sssStrength = 0.07 * (1.0 - mat.metallic * 0.50);
  mat.sssTint = mix(vec3(0.48, 0.24, 0.09), pal.highlight * 0.72, 0.35);

  #elif MATERIAL_ID == 1
  // --- Carved Sandstone & Inlaid Metallic Brass ---
  float mortar = aux.x;
  float sed = aux.y;
  float blockTone = aux.z;
  float brassBand = aux.w;

  vec3 stoneCol = baseAlbedo * blockTone * mix(0.82, 1.14, sed);
  stoneCol = mix(stoneCol, pal.shadow * 0.35, mortar * 0.76);
  stoneCol = mix(stoneCol, pal.highlight * 1.05, convexWear * (1.0 - mortar) * 0.24);
  stoneCol = mix(stoneCol, pal.shadow * 0.45, concaveDust * 0.32);

  vec3 brassCol = mix(vec3(0.78, 0.49, 0.14), pal.highlight * 1.18, 0.38);
  vec3 texturedCol = mix(stoneCol, brassCol, brassBand * 0.90);

  mat.albedo = mix(baseAlbedo, texturedCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (0.014 * texAmt));
  mat.roughness = mix(0.74, clamp(mix(0.89, 0.28, brassBand) + mortar * 0.08 - ridgeSheen * 0.07, 0.24, 0.96), texAmt);
  mat.metallic = mix(0.03, mix(0.0, 0.86, brassBand) * (1.0 - mortar), texAmt);
  mat.sssStrength = 0.22 * (1.0 - brassBand);
  mat.sssTint = mix(vec3(0.94, 0.64, 0.34), pal.highlight, 0.46);

  #elif MATERIAL_ID == 2
  // --- Faceted Quartz & Mineral Strata ---
  float strataWave = aux.x;
  float facet = aux.y;
  float band = smoothstep(-0.35, 0.55, sin(strataWave * 2.4));
  float crystalSpark = smoothstep(0.32, 0.03, facet);

  vec3 darkVein = mix(baseAlbedo * 0.62, pal.shadow * 0.92, 0.38);
  vec3 quartzLayer = mix(baseAlbedo * 1.18, pal.highlight * 1.22 + vec3(0.04), 0.42);
  vec3 texturedCol = mix(darkVein, quartzLayer, band);
  texturedCol = mix(texturedCol, pal.highlight * 1.28 + vec3(0.06), (crystalSpark * 0.18 + convexWear * 0.22));

  mat.albedo = mix(baseAlbedo, texturedCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (0.013 * texAmt));
  mat.roughness = mix(0.56, clamp(mix(0.62, 0.24, crystalSpark) - band * 0.08 - ridgeSheen * 0.08, 0.22, 0.78), texAmt);
  mat.metallic = mix(0.04, mix(0.05, 0.26, crystalSpark), texAmt);
  mat.sssStrength = 0.58;
  mat.sssTint = mix(vec3(0.14, 0.85, 0.78), pal.highlight * 1.25, 0.52);

  #elif MATERIAL_ID == 3
  // --- Columnar Basalt & Gilded Ore Veins ---
  float ledges = 0.5 + 0.5 * aux.x;
  float cracks = aux.y;
  float rockGrain = aux.z;
  float veinMask = smoothstep(0.115, 0.016, cracks) * smoothstep(0.26, 0.68, fbm3D(tp * 4.8 + vec3(7.3)));

  vec3 basaltCol = baseAlbedo * mix(0.68, 1.18, ledges * 0.52 + rockGrain * 0.48);
  basaltCol = mix(basaltCol, pal.shadow * 0.42, smoothstep(0.22, 0.04, cracks) * 0.55);
  basaltCol = mix(basaltCol, basaltCol * 1.35 + vec3(0.025, 0.024, 0.028), convexWear * 0.28);

  vec3 oreCol = mix(pal.highlight * 1.25, vec3(0.95, 0.54, 0.16), 0.55);
  vec3 texturedCol = mix(basaltCol, oreCol, veinMask * 0.94);

  mat.albedo = mix(baseAlbedo, texturedCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (0.015 * texAmt));
  mat.roughness = mix(0.76, clamp(mix(0.91, 0.26, veinMask) - ridgeSheen * 0.08, 0.24, 0.96), texAmt);
  mat.metallic = mix(0.03, mix(0.02, 0.88, veinMask), texAmt);
  mat.sssStrength = 0.18;
  mat.sssTint = mix(oreCol, vec3(0.92, 0.52, 0.18), 0.5);

  #elif MATERIAL_ID == 4
  // --- Mycelial Ivory (Botanical Ivory Gill Vaults, Smoked Amber Caps & Fibrous Stipes) ---
  float fiber = 0.5 + 0.5 * aux.x;
  float pores = 0.5 + 0.5 * aux.y;
  float velvet = aux.z;

  vec3 smokedCap = mix(pal.mid, vec3(0.42, 0.26, 0.12), 0.34);
  vec3 ivoryGill = mix(pal.highlight, vec3(0.94, 0.88, 0.76), 0.36);
  vec3 fibrousStipe = mix(pal.mid * 0.82, ivoryGill * 0.78, 0.42 * fiber);
  vec3 mossyGround = mix(pal.shadow * 1.15, vec3(0.09, 0.17, 0.11), 0.38);

  #if REALM_ID == 4
  float gillMask = clamp(gMycMasks.y, 0.0, 1.0);
  float stemMask = clamp(gMycMasks.z * (1.0 - gillMask), 0.0, 1.0);
  float floorZone = clamp(gMycFloorMask, 0.0, 1.0);
  vec3 zoneAlbedo = mix(smokedCap, ivoryGill, gillMask);
  zoneAlbedo = mix(zoneAlbedo, fibrousStipe, stemMask);
  zoneAlbedo = mix(zoneAlbedo, mossyGround, floorZone);
  #else
  float gillMask = clamp(trap, 0.0, 1.0);
  float floorZone = 0.0;
  vec3 zoneAlbedo = mix(smokedCap, ivoryGill, gillMask);
  #endif

  vec3 texturedCol = zoneAlbedo * mix(0.84, 1.14, 0.55 * velvet + 0.45 * pores);
  texturedCol = mix(texturedCol, pal.highlight * 1.06, convexWear * 0.18 * (1.0 - floorZone));
  texturedCol = mix(texturedCol, mossyGround, concaveDust * 0.26);

  mat.albedo = mix(baseAlbedo, texturedCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (mix(0.015, 0.010, gillMask) * texAmt));
  mat.roughness = mix(0.76, clamp(mix(0.78, 0.52, gillMask) - ridgeSheen * 0.06, 0.44, 0.94), texAmt);
  mat.metallic = 0.02;
  mat.sssStrength = mix(0.14, 0.56, gillMask) * (1.0 - floorZone * 0.85);
  mat.sssTint = mix(vec3(0.95, 0.66, 0.28), pal.highlight, 0.38);

  #elif MATERIAL_ID == 5
  // --- Prism Nacre (Smoked Indigo Quartz, Champagne Gold Ribs & Thin-Film Opal Bevels) ---
  float grain = aux.x;
  float brushed = 0.5 + 0.5 * aux.y;
  float facetWave = aux.z;

  #if REALM_ID == 5
  float goldRib = clamp(gPrismMasks.x, 0.0, 1.0);
  float latticeGold = clamp(gPrismMasks.y, 0.0, 1.0);
  float floorInlay = clamp(gPrismMasks.z, 0.0, 1.0);
  float goldMask = clamp(max(goldRib, max(latticeGold * 0.92, floorInlay * 0.95)), 0.0, 1.0);
  float facetTone = gPrismFacet;
  #else
  float goldMask = smoothstep(0.62, 0.90, trap);
  float facetTone = grain;
  #endif

  vec3 smokedObsidian = mix(pal.shadow, pal.mid * 0.68, 0.35 + 0.45 * facetTone);
  vec3 champagneGold = mix(vec3(0.76, 0.60, 0.36), pal.highlight * 1.08, 0.48) * mix(0.86, 1.12, brushed);
  vec3 zoneCol = mix(smokedObsidian * mix(0.84, 1.14, grain), champagneGold, goldMask);
  zoneCol = mix(zoneCol, pal.highlight * 0.95, convexWear * 0.14);

  mat.albedo = mix(baseAlbedo, zoneCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (mix(0.011, 0.007, goldMask) * texAmt));
  mat.roughness = mix(
    0.58,
    clamp(mix(0.50, 0.30, goldMask) + (1.0 - facetWave) * 0.06 - ridgeSheen * 0.07, 0.26, 0.72),
    texAmt
  );
  mat.metallic = mix(0.06, mix(0.08, 0.78, goldMask), texAmt);
  mat.sssStrength = mix(0.18, 0.04, goldMask);
  mat.sssTint = mix(vec3(0.46, 0.64, 0.78), pal.highlight, 0.45);

  #elif MATERIAL_ID == 6
  // --- Vesperine Bark & Gold (Charcoal Bark #23272E, Lumenfruit Gold #C9A227, Hydrangea Turquoise #4E8FA6, Ember Recesses #A63A3A) ---
  float barkFiber = 0.5 + 0.5 * aux.x;
  float mossTooth = aux.y;
  float floretCell = 0.5 + 0.5 * aux.z;

  #if REALM_ID == 6
  float orbMask = clamp(gVespMasks.y, 0.0, 1.0);
  float hydMask = clamp(gVespMasks.z, 0.0, 1.0);
  float emberZone = clamp(gVespMasks.w, 0.0, 1.0);
  float floorMask = clamp(gVespFloorMask, 0.0, 1.0);
  #else
  float orbMask = smoothstep(0.70, 0.92, trap);
  float hydMask = smoothstep(0.44, 0.66, trap) * (1.0 - orbMask);
  float emberZone = smoothstep(-0.22, -0.58, curvature);
  float floorMask = smoothstep(0.24, 0.05, trap);
  #endif

  vec3 charcoalBark = mix(pal.mid, vec3(0.018, 0.022, 0.029), 0.48) * mix(0.78, 1.16, barkFiber);
  vec3 lumenGold = mix(pal.highlight, vec3(0.58, 0.42, 0.07), 0.25) * mix(0.88, 1.14, floretCell);
  vec3 hydrangeaTurq = vec3(0.076, 0.275, 0.376) * mix(0.82, 1.14, floretCell);
  vec3 mossyIndigoFloor = mix(pal.shadow * 0.85, vec3(0.022, 0.052, 0.055), 0.42 + 0.36 * mossTooth);
  vec3 emberCrimson = vec3(0.380, 0.042, 0.042);

  vec3 zoneCol = mix(charcoalBark, mossyIndigoFloor, floorMask);
  zoneCol = mix(zoneCol, hydrangeaTurq, hydMask);
  zoneCol = mix(zoneCol, lumenGold, orbMask);
  zoneCol = mix(zoneCol, emberCrimson, emberZone * (0.22 + 0.18 * concaveDust) * (1.0 - orbMask));
  zoneCol = mix(zoneCol, mix(pal.highlight, vec3(0.44, 0.29, 0.04), 0.30), convexWear * 0.12 * (1.0 - hydMask));

  mat.albedo = mix(baseAlbedo, zoneCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (mix(0.018, 0.008, orbMask) * texAmt));
  mat.roughness = mix(
    0.82,
    clamp(mix(0.84, 0.34, orbMask) + hydMask * 0.08 - ridgeSheen * 0.06, 0.30, 0.96),
    texAmt
  );
  mat.metallic = mix(0.02, mix(0.02, 0.62, orbMask), texAmt);
  mat.sssStrength = mix(0.06, 0.68, orbMask) + hydMask * 0.20;
  mat.sssTint = mix(lumenGold, hydrangeaTurq, hydMask * 0.72);

  #else
  // --- Abbasid Stone & Lapis (Carved Travertine #C4B193, Royal Lapis #102142, Glazed Turquoise #2A7E84, Antique Bronze #CAA048) ---
  float joint = aux.x;
  float travGrain = aux.y;
  float slabTone = aux.z;

  #if REALM_ID == 7
  float bronzeMask = clamp(gMizanMasks.x, 0.0, 1.0);
  float lapisMask = clamp(gMizanMasks.y, 0.0, 1.0);
  float floorMask = clamp(gMizanFloorMask, 0.0, 1.0);
  float creviceMask = clamp(gMizanMasks.w, 0.0, 1.0);
  #else
  float bronzeMask = smoothstep(0.68, 0.92, trap);
  float lapisMask = smoothstep(0.22, 0.42, trap) * (1.0 - bronzeMask);
  float floorMask = smoothstep(0.20, 0.05, trap);
  float creviceMask = smoothstep(-0.18, -0.52, curvature);
  #endif

  vec3 carvedTravertine = mix(pal.mid, vec3(0.54, 0.44, 0.31), 0.36) * slabTone * mix(0.84, 1.14, travGrain);
  carvedTravertine = mix(carvedTravertine, pal.shadow * 0.38, joint * 0.74);
  vec3 royalLapis = mix(pal.sky * 1.35, vec3(0.018, 0.072, 0.220), 0.48);
  vec3 glazedTurq = vec3(0.028, 0.215, 0.240);
  float turqAccent = smoothstep(0.45, 0.85, fbm3D(tp * 2.2));
  vec3 ceramicInlay = mix(royalLapis, glazedTurq, turqAccent * 0.46) * mix(0.88, 1.14, travGrain);
  vec3 antiqueBronze = mix(vec3(0.60, 0.40, 0.11), pal.highlight * 1.06, 0.42);
  vec3 courtyardMirror = mix(pal.shadow * 0.85, vec3(0.025, 0.022, 0.020), 0.45) * mix(0.86, 1.12, slabTone * 0.5);

  vec3 zoneCol = mix(carvedTravertine, courtyardMirror, floorMask);
  zoneCol = mix(zoneCol, ceramicInlay, lapisMask);
  zoneCol = mix(zoneCol, antiqueBronze, bronzeMask);
  zoneCol = mix(zoneCol, pal.shadow * 0.42, creviceMask * 0.34 * (1.0 - bronzeMask));
  zoneCol = mix(zoneCol, mix(pal.highlight, vec3(0.76, 0.58, 0.26), 0.35), convexWear * 0.18 * (1.0 - lapisMask));

  mat.albedo = mix(baseAlbedo, zoneCol, texAmt);
  mat.normal = normalize(n - tangentGrad * (mix(0.014, 0.006, max(bronzeMask, floorMask)) * texAmt));
  float stoneOrCeramicRough = mix(0.84, 0.34, lapisMask * 0.82);
  stoneOrCeramicRough = mix(stoneOrCeramicRough, 0.24, floorMask * (1.0 - bronzeMask * 0.4));
  mat.roughness = mix(
    0.72,
    clamp(mix(stoneOrCeramicRough, 0.26, bronzeMask) + joint * 0.08 - ridgeSheen * 0.06, 0.22, 0.94),
    texAmt
  );
  mat.metallic = mix(0.02, mix(0.04, 0.84, bronzeMask), texAmt);
  mat.sssStrength = 0.08 * (1.0 - bronzeMask) * (1.0 - floorMask);
  mat.sssTint = mix(vec3(0.88, 0.68, 0.40), pal.highlight, 0.42);
  #endif

  // Curvature-driven patina & edge burnish (always-on natural mineral aging + amplified when uPatina > 0)
  float creviceNoise = valueNoise3D(p * 6.5);
  float basePatinaAmt = clamp((concaveDust * 0.78 + creviceNoise * 0.26) * (0.26 + 0.74 * clamp(uPatina, 0.0, 1.0)), 0.0, 1.0);
  vec3 burnishTint = mix(pal.highlight * 0.88, vec3(0.68, 0.52, 0.32), 0.24);
  mat.albedo = mix(mat.albedo, max(mat.albedo * 1.06, burnishTint), convexWear * 0.16);

  #if MATERIAL_ID == 0
  vec3 verdigris = mix(vec3(0.04, 0.18, 0.16), mix(pal.shadow, vec3(0.11, 0.32, 0.28), 0.45), creviceNoise);
  mat.albedo = mix(mat.albedo, verdigris, basePatinaAmt * (0.30 + 0.52 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.92, basePatinaAmt * 0.65);
  mat.metallic = mix(mat.metallic, 0.02, basePatinaAmt * 0.85);
  #elif MATERIAL_ID == 1
  vec3 mossWash = mix(vec3(0.08, 0.14, 0.08), mix(pal.shadow, vec3(0.20, 0.30, 0.14), 0.55), creviceNoise);
  mat.albedo = mix(mat.albedo, mossWash, basePatinaAmt * (0.30 + 0.48 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.94, basePatinaAmt * 0.65);
  #elif MATERIAL_ID == 2
  vec3 mineralFrost = mix(vec3(0.76, 0.84, 0.88), pal.mid * 0.92, 0.45);
  mat.albedo = mix(mat.albedo, mineralFrost, basePatinaAmt * (0.24 + 0.48 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.78, basePatinaAmt * 0.55);
  #elif MATERIAL_ID == 3
  vec3 rustCrust = mix(vec3(0.28, 0.12, 0.08), mix(pal.shadow, vec3(0.58, 0.24, 0.12), 0.55), creviceNoise);
  mat.albedo = mix(mat.albedo, rustCrust, basePatinaAmt * (0.32 + 0.50 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.91, basePatinaAmt * 0.65);
  mat.metallic = mix(mat.metallic, 0.04, basePatinaAmt * 0.80);
  #elif MATERIAL_ID == 4
  vec3 forestLichen = mix(vec3(0.09, 0.18, 0.12), mix(pal.shadow, vec3(0.18, 0.32, 0.20), 0.55), creviceNoise);
  mat.albedo = mix(mat.albedo, forestLichen, basePatinaAmt * (0.28 + 0.48 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.93, basePatinaAmt * 0.60);
  #elif MATERIAL_ID == 5
  vec3 indigoDust = mix(vec3(0.05, 0.07, 0.12), mix(pal.shadow, vec3(0.18, 0.22, 0.32), 0.45), creviceNoise);
  mat.albedo = mix(mat.albedo, indigoDust, basePatinaAmt * (0.24 + 0.42 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.76, basePatinaAmt * 0.50);
  #elif MATERIAL_ID == 6
  vec3 mossEmberPatina = mix(vec3(0.03, 0.09, 0.11), mix(vec3(0.16, 0.04, 0.04), pal.shadow, 0.55), creviceNoise);
  mat.albedo = mix(mat.albedo, mossEmberPatina, basePatinaAmt * (0.26 + 0.44 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.90, basePatinaAmt * 0.55);
  #else
  vec3 limestoneUmberPatina = mix(vec3(0.18, 0.13, 0.09), mix(pal.shadow, vec3(0.32, 0.25, 0.16), 0.50), creviceNoise);
  mat.albedo = mix(mat.albedo, limestoneUmberPatina, basePatinaAmt * (0.24 + 0.42 * clamp(uPatina, 0.0, 1.0)));
  mat.roughness = mix(mat.roughness, 0.88, basePatinaAmt * 0.52);
  #endif

  // Orbit-trap + curvature varied roughness + geometric specular AA + distance-faded micro-grain
  float variedRough = clamp(mat.roughness + broadPlane * 0.12 + concaveDust * 0.08 - ridgeSheen * 0.06, 0.28, 0.96);
  mat.roughness = clamp(sqrt(variedRough * variedRough + pixelCurv * pixelCurv) + distRoughLift, 0.28, 0.96);
  mat.normal = normalize(mat.normal + microGrain * (0.56 + 0.44 * mat.roughness));

  return mat;
}

// Short one-bounce secondary reflection ray for glossy quartz, brass inlays, and gilded ore veins
vec3 traceInterSurfaceReflection(
  vec3 ro,
  vec3 rd,
  vec3 sunDir,
  vec3 sunColor,
  PaletteLinear pal,
  vec3 fallbackEnv
) {
  #if IS_SOFTWARE_GL == 1
  const int maxReflSteps = 9;
  #else
  const int maxReflSteps = 12;
  #endif
  float t = 0.03;
  float hitDist = 0.0;
  bool hit = false;
  for (int i = 0; i < 12; i++) {
    if (i >= maxReflSteps) break;
    float d = mapDistFast(ro + rd * t);
    if (d < max(0.004, t * 0.009)) {
      hit = true;
      hitDist = d;
      break;
    }
    t += d * 0.95;
    if (t > 3.6) break;
  }

  if (!hit) {
    return fallbackEnv;
  }

  vec3 rp = ro + rd * t;
  float re = max(0.003, t * 0.01);
  vec3 rn = normalize(vec3(
    mapDistFast(rp + vec3(re, 0.0, 0.0)) - hitDist,
    mapDistFast(rp + vec3(0.0, re, 0.0)) - hitDist,
    mapDistFast(rp + vec3(0.0, 0.0, re)) - hitDist
  ));
  float rTrap;
  mapDistWithTrap(rp, rTrap);
  vec3 rAlbedo = getMaterialAlbedo(rTrap, pal);

  float rDiff = max(dot(rn, sunDir), 0.0);
  float rHemi = clamp(rn.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 rSkyAmb = pal.sky * 2.2 + vec3(0.05, 0.075, 0.12);
  vec3 rGroundAmb = pal.shadow * 1.1 + vec3(0.028, 0.022, 0.018);

  vec3 rCol = rAlbedo * (
    sunColor * clamp(uKeyIntensity, 0.2, 2.8) * 1.15 * rDiff +
    mix(rGroundAmb, rSkyAmb, rHemi) * 0.85
  );
  float rFog = 1.0 - exp(-t * t * max(uFog, 0.02) * 0.16);
  return mix(rCol, fallbackEnv, clamp(rFog, 0.0, 1.0));
}

// Lightweight 4-tap IGN-dithered volumetric sun-shaft scatter (stillness GPU path)
float sampleVolumetricScatter(vec3 ro, vec3 rd, float maxT, vec3 sunDir, float dither) {
  #if IS_SOFTWARE_GL == 1
  return 0.0;
  #else
  if (uBootLight >= 1) return 0.0;
  float marchDist = min(maxT, 4.6);
  if (marchDist < 0.35) return 0.0;
  float stepLen = marchDist * 0.25;
  float accum = 0.0;
  for (int i = 0; i < 4; i++) {
    float sampleT = (float(i) + dither) * stepLen;
    vec3 sp = ro + rd * sampleT;
    float dLight = mapDistFast(sp + sunDir * 0.38);
    float openAir = smoothstep(0.02, 0.32, dLight);
    accum += openAir;
  }
  return accum * 0.25 * clamp(marchDist / 4.2, 0.0, 1.0);
  #endif
}

// Subtle drifting warm dust flecks in foreground/midground depth for monumental scale
vec3 sampleDustFlecks(vec3 ro, vec3 rd, float maxT, vec3 sunColor) {
  #if IS_SOFTWARE_GL == 1
  return vec3(0.0);
  #else
  if (uBootLight >= 2) return vec3(0.0);
  vec3 dustAccum = vec3(0.0);
  float tDrift = uTime;
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    float layerT = 0.74 + fl * 0.64;
    if (layerT < maxT - 0.06) {
      vec3 worldP = ro + rd * layerT;
      vec3 drift = vec3(
        tDrift * (0.011 + fl * 0.004),
        -tDrift * (0.006 + fl * 0.002),
        tDrift * (0.008 - fl * 0.003)
      );
      float cellScale = 4.6 + fl * 1.9;
      vec3 q = (worldP + drift) * cellScale;
      vec3 cell = floor(q);
      vec3 local = fract(q);
      float seed = hash31(cell + vec3(fl * 19.3, fl * 7.1, fl * 13.7));
      if (seed > 0.77) {
        vec3 jitter = vec3(
          fract(seed * 17.31),
          fract(seed * 31.73),
          fract(seed * 47.19)
        ) * 0.56 + 0.22;
        float dist = length(local - jitter);
        float radius = mix(0.020, 0.042, fract(seed * 91.7));
        float mote = smoothstep(radius, radius * 0.16, dist);
        float twinkle = 0.62 + 0.38 * sin(tDrift * 0.65 + seed * 40.0);
        float depthWeight = mix(0.85, 0.42, fl * 0.5);
        #if REALM_ID == 5
        vec3 pearlTone = mix(vec3(0.76, 0.84, 0.92), vec3(0.86, 0.72, 0.78), fract(seed * 29.1));
        vec3 fleckTint = mix(mix(sunColor, vec3(0.92, 0.82, 0.60), 0.52), pearlTone, smoothstep(0.55, 0.96, fract(seed * 13.7)) * 0.65);
        dustAccum += fleckTint * mote * twinkle * depthWeight * 0.048;
        #elif REALM_ID == 6
        vec3 emberTint = vec3(0.82, 0.20, 0.16);
        vec3 goldStarTint = vec3(0.96, 0.78, 0.28);
        vec3 fleckTint = mix(goldStarTint, emberTint, smoothstep(0.45, 0.95, fract(seed * 23.7)));
        dustAccum += fleckTint * mote * twinkle * depthWeight * 0.056;
        #elif REALM_ID == 7
        vec3 limestoneDust = vec3(0.92, 0.84, 0.70);
        vec3 brassFleck = vec3(0.95, 0.74, 0.32);
        vec3 fleckTint = mix(limestoneDust, brassFleck, smoothstep(0.50, 0.95, fract(seed * 29.3)));
        float bayZm = mod(worldP.z + 2.3, 4.6) - 2.3;
        float beamProx = exp(-length(vec2(worldP.x, bayZm) + (1.55 - worldP.y) * vec2(0.32, 0.28)) * 0.85);
        dustAccum += fleckTint * mote * twinkle * depthWeight * (0.034 + 0.068 * beamProx);
        #else
        vec3 fleckTint = mix(sunColor, vec3(0.95, 0.82, 0.62), 0.48);
        dustAccum += fleckTint * mote * twinkle * depthWeight * 0.052;
        #endif
      }
    }
  }
  return dustAccum;
  #endif
}

vec3 renderSceneLayer(
  vec3 ro,
  vec3 rd,
  PaletteLinear pal,
  vec3 sunDir,
  vec3 sunColor,
  float dither,
  float pixelCone,
  bool hasPreDepth,
  float minPreDepth
) {
  float t = 0.0;
  float maxDist = FAR_DIST;
  bool shouldMarch = true;

  #if REALM_ID == 0 || REALM_ID == 1
  if (uDiveMix < 0.001) {
    vec2 bHit = intersectBoundingSphere(ro, rd, 2.05);
    if (bHit.y < 0.0) {
      shouldMarch = false;
    } else {
      t = max(0.0, bHit.x);
      maxDist = min(maxDist, bHit.y);
    }
  }
  #endif

  // Jump past empty air using the single-fetch pre-dilated conservative depth buffer
  if (shouldMarch && hasPreDepth) {
    float margin = 0.085 + minPreDepth * 0.05 + uDofAperture * 18.0;
    float safeStart = max(0.0, minPreDepth - margin);
    t = max(t, safeStart);
    if (t >= maxDist) {
      shouldMarch = false;
    }
  }

  bool hit = false;
  int stepsUsed = 0;
  float surfScale = clamp(0.48 + 0.52 * smoothstep(0.08, 1.8, uSurfaceDist), 0.45, 1.0);
  int maxSteps = clamp(uMaxSteps, 1, 100);

  float detailScale = mix(1.0, 0.58, uStillRefine);
  float coneDetailScale = mix(1.0, 0.68, uStillRefine);

  // Enhanced Sphere Tracing (over-relaxation in empty air + safe rollback, zero continue statements for D3D11)
  if (shouldMarch) {
    bool isBudding = uDiveMix > 0.001 && fract(gDiveOctaves) > 0.01;
    float omega = isBudding ? 1.0 : 1.18;
    float prevD = 0.0;
    float prevStep = 0.0;
    for (int i = 0; i < 100; i++) {
      if (i >= maxSteps) break;
      stepsUsed = i;
      float d = mapDist(ro + rd * t);
      if (omega > 1.0 && prevD + d < prevStep) {
        t -= prevStep * (1.0 - 1.0 / omega);
        omega = 1.0;
        prevD = 0.0;
        prevStep = 0.0;
      } else {
        float eps = max(0.00034 * surfScale * detailScale, t * pixelCone * 0.56 * coneDetailScale);
        if (d < eps) {
          t = max(0.0, t - max(0.0, eps - d) * 0.45);
          t = max(0.0, t + clamp(mapDist(ro + rd * t) - eps * 0.45, -0.003, 0.003));
          hit = true;
          break;
        }
        float stepMult = isBudding ? 0.74 : (d > 0.018 ? omega : 0.90);
        float stepLen = d * stepMult;
        t += stepLen;
        prevD = d;
        prevStep = stepLen;
        if (t > maxDist) break;
      }
    }
  }

  vec3 col;
  float sceneHitT = FAR_DIST;

  if (!hit) {
    // Only evaluate high-altitude fbm2D cirrus clouds on actual open-sky pixels
    col = getSkyColor(rd, sunDir, pal, true);
  } else {
    sceneHitT = t;
    vec3 p = ro + rd * t;
    float eps = max(0.00052 * surfScale * mix(1.0, 0.72, uStillRefine), t * pixelCone * mix(0.72, 0.56, uStillRefine));
    vec4 nCurv = calcNormalAndCurvature(p, eps);
    vec3 geomN = nCurv.xyz;
    float curvature = nCurv.w;

    float trap;
    mapDistWithTrap(p, trap);
    vec3 baseAlbedo = getMaterialAlbedo(trap, pal);

    SurfaceMaterialSample surf = evaluateSurfaceMaterial(
      p,
      geomN,
      curvature,
      trap,
      baseAlbedo,
      pal,
      t,
      pixelCone
    );
    vec3 n = surf.normal;
    vec3 v = -rd;
    vec3 albedo = surf.albedo;

    float rawNdotL = dot(n, sunDir);
    float NdotL = max(rawNdotL, 0.0);
    float NdotV = max(dot(n, v), 0.001);
    float ao = calcAO(p, geomN, curvature, dither);
    vec3 coloredAO = multiBounceAO(ao, albedo);

    float shadow = dot(geomN, sunDir) > 0.001 ? calcSoftShadow(p + geomN * 0.015, sunDir, dither) : 0.03;

    // --- Direct Sunlight: Warm Raking Key + Soft-Knee Cook-Torrance GGX ---
    vec3 h = normalize(sunDir + v);
    float NdotH = max(dot(n, h), 0.0);
    float HdotV = max(dot(h, v), 0.0);

    vec3 F0 = mix(vec3(0.04), albedo, surf.metallic);
    float D = distributionGGX(NdotH, surf.roughness);
    float G = geometrySmith(NdotV, NdotL, surf.roughness);
    vec3 F = fresnelSchlick(HdotV, F0);

    float specControl = clamp(uSpecular / 0.48, 0.0, 2.2);
    vec3 rawSpec = (D * G * F) / max(4.0 * NdotV * NdotL, 0.001) * specControl;
    // Soft knee tames harsh pinpoint specular glints into dry mineral edge glints
    vec3 specBRDF = rawSpec / (vec3(1.0) + rawSpec * 0.48);
    vec3 kD = (vec3(1.0) - F) * (1.0 - surf.metallic);
    vec3 keyRadiance = sunColor * clamp(uKeyIntensity, 0.2, 2.8) * 2.55;

    // Restrained wrap diffuse preserves deep chiaroscuro shadow cavities
    const float diffWrap = 0.14;
    float wrapNdotL = clamp((rawNdotL + diffWrap) / (1.0 + diffWrap), 0.0, 1.0);
    float wrapShadow = mix(shadow, max(shadow, 0.04), 0.12);
    vec3 directLight =
      (kD * albedo / PI) * keyRadiance * wrapNdotL * wrapShadow +
      specBRDF * keyRadiance * NdotL * shadow;

    // --- Subdued Cool Slate Shadow Fill + One-Bounce Inter-Surface Reflections ---
    float hemi = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 coolSlateFill = vec3(0.016, 0.024, 0.042);
    vec3 skyAmb = pal.sky * 0.72 + coolSlateFill;
    vec3 groundAmb = pal.shadow * 0.36 + pal.mid * 0.04 + vec3(0.007, 0.006, 0.006);
    float backFill = max(dot(n, normalize(vec3(-sunDir.x, 0.22, -sunDir.z))), 0.0);

    vec3 F_ibl = fresnelSchlickRoughness(NdotV, F0, surf.roughness);
    vec3 kD_ibl = (vec3(1.0) - F_ibl) * (1.0 - surf.metallic);
    vec3 irradiance = mix(groundAmb, skyAmb, hemi) + mix(groundAmb, coolSlateFill, 0.45) * backFill * 0.24;
    vec3 indirectDiffuse = kD_ibl * albedo * irradiance * coloredAO * 0.46;

    vec3 reflDir = reflect(rd, n);
    vec3 envRefl = sampleEnvIBL(reflDir, sunDir, pal, surf.roughness);

    // Cast real secondary reflection ray on honed satin quartz, brass inlays, and gilded ore veins
    float glossFactor = 1.0 - smoothstep(0.22, 0.44, surf.roughness);
    float reflTrigger = max(glossFactor, surf.metallic * 0.85);
    if (uBootLight == 0 && reflTrigger > 0.22 && specControl > 0.08) {
      vec3 bounceCol = traceInterSurfaceReflection(
        p + geomN * 0.026,
        reflDir,
        sunDir,
        sunColor,
        pal,
        envRefl
      );
      envRefl = mix(envRefl, bounceCol, clamp(reflTrigger * 0.88, 0.0, 0.92));
    }

    float specAO = computeSpecularAO(NdotV, ao, surf.roughness);
    vec3 indirectSpec = envRefl * F_ibl * specAO * clamp(0.10 + specControl * 0.46, 0.0, 1.15);

    // Subtle grazing rim light separating carved silhouette from dark obsidian sky
    float rimFresnel = pow(1.0 - NdotV, 3.6);
    vec3 rimLightDir = normalize(vec3(-sunDir.x, 0.52, -sunDir.z));
    float rimDirBias = 0.32 + 0.68 * smoothstep(-0.35, 0.75, dot(n, rimLightDir));
    float rimEdgeMask = smoothstep(0.14, 0.78, 1.0 - NdotV);
    vec3 rimTint = mix(skyAmb * 0.90 + vec3(0.05, 0.08, 0.13), sunColor * 0.65 + pal.highlight * 0.25, 0.52);
    vec3 rimLight = rimTint * rimFresnel * rimDirBias * rimEdgeMask * (0.14 + 0.18 * (1.0 - surf.roughness * 0.45)) * (0.28 + 0.72 * ao);

    #if MATERIAL_ID == 5
    // Restrained thin-film mother-of-pearl / opal iridescence whispering across beveled edges & grazing facets
    float nacrePhase = fract((1.0 - NdotV) * 1.45 + (1.0 - NdotL) * 0.28 + dot(p, vec3(0.19, 0.27, 0.14)));
    vec3 nacreRose = vec3(0.76, 0.56, 0.62);
    vec3 nacreIce = vec3(0.62, 0.76, 0.86);
    vec3 nacreJade = vec3(0.52, 0.74, 0.68);
    vec3 nacreGold = vec3(0.84, 0.72, 0.50);
    vec3 nacreSpectrum = mix(
      mix(nacreRose, nacreIce, smoothstep(0.0, 0.35, nacrePhase)),
      mix(nacreJade, nacreGold, smoothstep(0.55, 0.95, nacrePhase)),
      smoothstep(0.32, 0.68, nacrePhase)
    );
    #if REALM_ID == 5
    float bevelEdge = clamp(max(smoothstep(0.06, 0.46, abs(curvature)), gPrismMasks.w), 0.0, 1.0);
    #else
    float bevelEdge = smoothstep(0.06, 0.46, abs(curvature));
    #endif
    float nacreMask = pow(1.0 - NdotV, 2.2) * (0.28 + 0.72 * bevelEdge) * (0.40 + 0.60 * clamp(1.0 - NdotL * 0.45, 0.2, 1.0)) * (0.35 + 0.65 * ao);
    indirectSpec = mix(indirectSpec, indirectSpec * (0.72 + 0.58 * nacreSpectrum), clamp(nacreMask * 0.85, 0.0, 0.75));
    rimLight = mix(rimLight, nacreSpectrum * (0.20 + 0.24 * clamp(uKeyIntensity * 0.6, 0.4, 1.2)), clamp(nacreMask * 0.58, 0.0, 0.62)) * (0.32 + 0.68 * ao);
    #endif

    col = directLight + indirectDiffuse + indirectSpec + rimLight;

    // --- Subtle Subsurface Scattering strictly on translucent crystalline/quartz forms ---
    if (surf.sssStrength > 0.02) {
      float thickSun = clamp(mapDistFast(p + sunDir * 0.14) / 0.14, 0.0, 1.0);
      float thickView = clamp(mapDistFast(p + rd * 0.11) / 0.11, 0.0, 1.0);
      float thinness = pow(clamp(0.58 * thickSun + 0.42 * thickView, 0.0, 1.0), 1.85);
      float backScatter = pow(clamp(dot(rd, sunDir), 0.0, 1.0), 3.0) * 0.85 + 0.18;
      float wrapDiff = clamp((dot(geomN, sunDir) + 0.40) / 1.40, 0.0, 1.0);
      col += surf.sssTint * keyRadiance * thinness * backScatter * wrapDiff * surf.sssStrength * 0.14 * (0.35 + 0.65 * ao);
    }

    // Whisper rim accent on fine high-iteration fractal filigree
    float filigree = float(stepsUsed) / float(max(uMaxSteps, 1));
    col += pal.highlight * filigree * filigree * 0.028 * (0.4 + 0.6 * ao);

    #if REALM_ID == 6
    // Warm lantern glow radiating outward from golden lumenfruit orbs + subtle crimson arch-base bounce
    vec3 evalGlowP = uDiveMix > 0.001 ? p - vec3(0.0, 0.0, 4.2 * fract(gDivePhase) * uDiveMix) : p;
    float spanGlow = clamp(uScale, 0.78, 1.32);
    float zBayGlow = mod(evalGlowP.z + 2.1, 4.2) - 2.1;
    vec3 toSideOrb = vec3(abs(evalGlowP.x) - 0.68 * spanGlow, evalGlowP.y - 0.68 * spanGlow, zBayGlow);
    vec3 toCrownOrb = vec3(evalGlowP.x, evalGlowP.y - 1.38 * spanGlow, zBayGlow);
    float dSideLantern = length(toSideOrb);
    float dCrownLantern = length(toCrownOrb);
    float sideAtten = exp(-dSideLantern * 1.45) * clamp(dot(n, normalize(-toSideOrb + vec3(1e-4))) * 0.55 + 0.45, 0.15, 1.0);
    float crownAtten = exp(-dCrownLantern * 1.35) * clamp(dot(n, normalize(-toCrownOrb + vec3(1e-4))) * 0.55 + 0.45, 0.15, 1.0);
    vec3 lanternWarmth = vec3(0.96, 0.70, 0.18) * (sideAtten * 0.42 + crownAtten * 0.52) * albedo;
    lanternWarmth += vec3(0.98, 0.74, 0.22) * gVespMasks.y * (0.42 + 0.14 * sin(uTime * 0.9));
    vec3 emberGlowCol = vec3(0.66, 0.16, 0.16) * gVespMasks.w * (0.28 + 0.24 * (1.0 - max(n.y, 0.0)));
    col += lanternWarmth + emberGlowCol;
    #elif REALM_ID == 7
    // Dramatic diagonal golden sunbeam pouring through the 8-pointed star oculus onto muqarnas vaults & courtyard floor
    vec3 evalSunP = uDiveMix > 0.001 ? p - vec3(0.0, 0.0, 4.6 * fract(gDivePhase) * uDiveMix) : p;
    float mSpan = clamp(uScale, 0.82, 1.28);
    float zBaySun = mod(evalSunP.z + 2.3, 4.6) - 2.3;
    float dropT = max(1.56 * mSpan - evalSunP.y, 0.0);
    vec2 beamAxisOffset = vec2(evalSunP.x, zBaySun) + dropT * vec2(0.32, 0.28);
    float starCutBeam = smoothstep(0.76 * mSpan, 0.18 * mSpan, min(
      max(abs(beamAxisOffset.x), abs(beamAxisOffset.y)),
      max(abs(beamAxisOffset.x + beamAxisOffset.y), abs(beamAxisOffset.x - beamAxisOffset.y)) * 0.70710678
    ));
    float beamFacing = clamp(dot(n, normalize(vec3(-0.32, 0.88, -0.28))) * 0.65 + 0.35, 0.15, 1.0);
    vec3 oculusSunTint = mix(vec3(0.96, 0.78, 0.42), pal.highlight * 1.12, 0.36);
    col += oculusSunTint * albedo * starCutBeam * beamFacing * (0.48 + 0.42 * gMizanFloorMask);
    // Subtle satin sheen along antique bronze muqarnas ribs & star oculus frame
    col += vec3(0.94, 0.74, 0.34) * gMizanMasks.x * 0.14 * (0.4 + 0.6 * ao);
    #endif

    // --- Aerial Perspective & Volumetric Distance Haze into Deep Obsidian Atmosphere ---
    float fogDensity = max(uFog, 0.02);
    float depthFade = max(0.0, t - 0.85);
    float fogExtinction = 1.0 - exp(-depthFade * depthFade * fogDensity * 0.085);
    float miePhase = pow(max(dot(rd, sunDir), 0.0), 4.5);
    vec3 fogSky = getSkyColor(rd, sunDir, pal, false);
    vec3 warmCharcoalHaze = mix(fogSky, fogSky * 0.68 + vec3(0.0035, 0.0038, 0.0048), 0.35);
    vec3 fogColor = mix(warmCharcoalHaze, sunColor * (0.065 + 0.075 * clamp(uKeyIntensity * 0.5, 0.2, 1.2)), miePhase * 0.28);
    col = mix(col, fogColor, clamp(fogExtinction, 0.0, 1.0));

    // Subtle volumetric sun-shaft veil streaming through open fractal cavities (GPU only)
    float godRay = sampleVolumetricScatter(ro, rd, t, sunDir, dither);
    col += sunColor * godRay * (0.022 + 0.075 * miePhase) * clamp(uKeyIntensity * 0.55, 0.22, 1.2) * clamp(fogDensity * 3.4, 0.35, 1.1);
  }

  #if REALM_ID == 6
  // Crisp hollow six-pointed star glints along outer canopy branches in nearest foreground bay
  float starSpan = clamp(uScale, 0.78, 1.32);
  float bayZ = floor((ro.z + 2.1) / 4.2) * 4.2 + (uDiveMix > 0.001 ? 4.2 * fract(gDivePhase) * uDiveMix : 0.0);
  for (int si = 0; si < 2; si++) {
    vec3 starPos = si == 0
      ? vec3(0.86 * starSpan, 1.18 * starSpan, bayZ - 0.62)
      : vec3(-0.48 * starSpan, 1.56 * starSpan, bayZ - 0.42);
    float sDepth = dot(starPos - ro, rd);
    if (sDepth > 0.45 && sDepth < sceneHitT + 0.04) {
      vec3 sOffset = (ro + rd * sDepth) - starPos;
      vec2 sProj = vec2(dot(sOffset, uCamRight), dot(sOffset, uCamUp));
      float sr = length(sProj);
      if (sr < 0.095) {
        float sa = abs(mod(atan(sProj.y, sProj.x) + 0.5235988, 1.04719755) - 0.5235988);
        float starBound = sr * (cos(sa) + 0.58 * sin(sa)) - (0.040 + 0.008 * float(si));
        float hollowStar = smoothstep(0.011, 0.002, abs(starBound)) * smoothstep(0.010, 0.022, sr);
        col += vec3(0.96, 0.84, 0.52) * hollowStar * 0.68;
      }
    }
  }
  #elif REALM_ID == 7
  // Volumetric golden oculus shaft suspended inside the foreground Abbasid sanctuary bay
  float shaftSpan = clamp(uScale, 0.82, 1.28);
  float shaftAccum = 0.0;
  float shaftMaxT = min(sceneHitT, 7.5);
  for (int si = 0; si < 4; si++) {
    float st = (float(si) + 0.35 + dither * 0.5) * (shaftMaxT * 0.24);
    if (st < shaftMaxT) {
      vec3 sp = ro + rd * st;
      if (uDiveMix > 0.001) sp.z -= 4.6 * fract(gDivePhase) * uDiveMix;
      float sBayZ = mod(sp.z + 2.3, 4.6) - 2.3;
      float sDrop = max(1.56 * shaftSpan - sp.y, 0.0);
      vec2 sOff = vec2(sp.x, sBayZ) + sDrop * vec2(0.32, 0.28);
      float sCone = exp(-dot(sOff, sOff) / max(0.34 * shaftSpan, 0.1));
      float heightWindow = smoothstep(-1.55, -0.85, sp.y) * smoothstep(1.85 * shaftSpan, 1.45 * shaftSpan, sp.y);
      shaftAccum += sCone * heightWindow;
    }
  }
  col += mix(vec3(0.96, 0.78, 0.42), pal.highlight, 0.35) * (shaftAccum * 0.032 * clamp(uKeyIntensity * 0.65, 0.35, 1.3));
  #endif

  gPrimaryHitDist = sceneHitT;
  col += sampleDustFlecks(ro, rd, sceneHitT, sunColor);

  return col;
}

#if (REALM_ID == 0 || REALM_ID == 3) && POW8_FAST_ONLY == 0
// Compact secondary-layer marcher for Infinite Dive octave crossfade (prevents duplicating full PBR/shadow IR)
vec3 renderDiveCrossfadeLayer(
  vec3 ro,
  vec3 rd,
  PaletteLinear pal,
  vec3 sunDir,
  vec3 sunColor,
  float pixelCone
) {
  float t = 0.0;
  bool hit = false;
  for (int i = 0; i < 48; i++) {
    float d = mapDist(ro + rd * t);
    float eps = max(0.0014, t * pixelCone * 1.4);
    if (d < eps) {
      hit = true;
      break;
    }
    t += d * 0.92;
    if (t > FAR_DIST) break;
  }
  if (!hit) {
    return getSkyColor(rd, sunDir, pal, false);
  }
  vec3 p = ro + rd * t;
  vec3 n = calcFastNormal(p, max(0.0016, t * pixelCone * 1.6));
  float trap;
  mapDistWithTrap(p, trap);
  vec3 albedo = getMaterialAlbedo(trap, pal);
  float diff = max(dot(n, sunDir), 0.0);
  float hemi = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
  vec3 skyAmb = pal.sky * 2.2 + vec3(0.05, 0.075, 0.12);
  vec3 groundAmb = pal.shadow * 1.1 + vec3(0.028, 0.022, 0.018);
  vec3 col = albedo * (sunColor * clamp(uKeyIntensity, 0.2, 2.8) * 1.35 * diff + mix(groundAmb, skyAmb, hemi) * 0.85);
  float fogExt = 1.0 - exp(-t * t * max(uFog, 0.02) * 0.095);
  return mix(col, getSkyColor(rd, sunDir, pal, false), clamp(fogExt, 0.0, 1.0));
}
#endif

void main() {
  gDivePhase = uDivePhase;
  gDiveZoom = uDiveZoom;
  gDiveOctaves = uDiveOctaves;

  vec2 prevUv = clamp(vUv * uAccumUvScale, vec2(0.0), uAccumUvMax);

  // Single texture fetch against pre-dilated 3x3 minimum quarter-res depth pre-pass
  float minPreDepth = 0.0;
  bool hasPreDepth = false;
  if (uUseDepthPrepass == 1 && uDofAperture <= 0.003) {
    vec2 dUv = clamp(vUv * uDepthUvScale, vec2(0.0), uDepthUvMax);
    minPreDepth = decodeDepthRG(texture(uDepthTex, dUv).rg);
    hasPreDepth = true;
    // Fast-path: pure sky pixels converge identically at sample 0 when DoF is off
    if (uSampleIndex > 0 && uBlendWeight < 0.999 && minPreDepth >= FAR_DIST - 0.02) {
      outColor = texture(uPrevAccum, prevUv);
      return;
    }
  }

  vec2 fragCoord = vUv * uResolution + uJitter;
  float minRes = min(uResolution.x, uResolution.y);
  vec2 uv = (fragCoord - 0.5 * uResolution) / minRes;

  float fov = (uFov > 0.01) ? uFov : 1.25;
  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamForward * fov + uCamRight * uv.x + uCamUp * uv.y);

  // Automatic subtle macro Depth-of-Field thin-lens aperture ray shift
  if (uDofAperture > 0.0001) {
    vec3 focalPoint = ro + rd * uFocusDist;
    vec3 lensOffset = (uCamRight * uApertureOffset.x + uCamUp * uApertureOffset.y) * uDofAperture;
    ro += lensOffset;
    rd = normalize(focalPoint - ro);
  }

  PaletteLinear pal;
  pal.shadow = srgbToLinear(uColorShadow);
  pal.mid = srgbToLinear(uColorMid);
  pal.highlight = srgbToLinear(uColorHighlight);
  pal.sky = srgbToLinear(uColorSky);

  vec3 sunDir = normalize(uSunDir);
  float dither = ign(vUv * uResolution, uSampleIndex);
  float pixelCone = 0.72 / max(minRes, 1.0);
  vec3 sunColor = mix(vec3(1.0, 0.78, 0.52), pal.highlight * 1.35 + vec3(0.18), 0.32);

  vec3 col = renderSceneLayer(ro, rd, pal, sunDir, sunColor, dither, pixelCone, hasPreDepth, minPreDepth);
  #if (REALM_ID == 0 || REALM_ID == 3) && POW8_FAST_ONLY == 0
  if (uDiveMix > 0.001 && uDiveCrossfade > 0.002) {
    gDivePhase = uDivePhase - 1.0;
    gDiveZoom = uDiveNextZoom;
    gDiveOctaves = uDiveNextOctaves;
    vec3 colNext = renderDiveCrossfadeLayer(ro, rd, pal, sunDir, sunColor, pixelCone);
    col = mix(col, colNext, clamp(uDiveCrossfade, 0.0, 1.0));
  }
  #endif

  // Progressive linear HDR accumulation blend with soft specular firefly suppression on DoF samples
  vec3 finalLinear = max(col, vec3(0.0));
  if (uDofAperture > 0.0005) {
    float luma = dot(finalLinear, vec3(0.2126, 0.7152, 0.0722));
    if (luma > 2.8) {
      float softLuma = 2.8 + (luma - 2.8) / (1.0 + (luma - 2.8) * 0.48);
      finalLinear *= softLuma / max(luma, 1e-5);
    }
  }
  // Encode subtle optical Circle-of-Confusion strictly on extreme far recesses (keep hero sharp edge-to-edge)
  float coc = 0.0;
  if (uFocusDist > 0.05) {
    float focusBand = max(uFocusDist * 0.48, 0.45);
    float distErr = max(0.0, (gPrimaryHitDist - uFocusDist) - focusBand * 0.55);
    coc = clamp(distErr / max(uFocusDist * 0.85, 0.45), 0.0, 1.0);
  }
  if (uBlendWeight < 0.999) {
    vec4 prevSample = texture(uPrevAccum, prevUv);
    vec3 prevLinear = decodeAccum(prevSample.rgb);
    float w = clamp(uBlendWeight, 0.0, 1.0);
    finalLinear = mix(prevLinear, finalLinear, w);
    coc = mix(prevSample.a, coc, w);
  }

  outColor = vec4(encodeAccum(finalLinear), coc);
}
`;

// Pass 3: Cinematic Present Pass (Tight High-Threshold Bloom + Warm ACES Filmic + Corner CA + Triangular IGN Grain)
const PRESENT_FRAGMENT_BODY = `precision highp float;

in vec2 vUv;
out vec4 outColor;

uniform sampler2D uAccumTex;
uniform vec2 uResolution;
uniform vec2 uAccumUvScale;
uniform vec2 uAccumUvMax;
uniform float uExposure;
uniform float uLandingDof;

vec3 decodeAccum(vec3 enc) {
  #if USE_HDR_FALLBACK == 0
  return enc;
  #else
  vec3 clamped = clamp(enc, vec3(0.0), vec3(0.996));
  return clamped / max(vec3(1.0) - clamped, vec3(0.004));
  #endif
}

float ign(vec2 fragCoord) {
  return fract(52.9829189 * fract(dot(fragCoord, vec2(0.06711056, 0.00583715))));
}

// High-threshold bloom strictly on the hottest grazing brass & mineral ridges
vec3 extractBloom(vec3 lin) {
  float lum = dot(lin, vec3(0.2126, 0.7152, 0.0722));
  float knee = smoothstep(1.65, 3.85, lum);
  return lin * knee;
}

// ACES Filmic tone mapping with warm ivory/champagne highlight roll-off (no flat white clipping)
vec3 acesToneMap(vec3 x) {
  float lum = dot(x, vec3(0.2126, 0.7152, 0.0722));
  float roll = smoothstep(0.95, 3.60, lum);
  vec3 champagneTarget = vec3(lum * 1.02, lum * 0.975, lum * 0.89);
  vec3 graded = mix(x, champagneTarget, roll * 0.42);
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((graded * (a * graded + b)) / (graded * (c * graded + d) + e), 0.0, 1.0);
}

void main() {
  vec2 invRes = 1.0 / max(uResolution, vec2(1.0));
  vec2 srcUv = clamp(vUv * uAccumUvScale, vec2(0.0), uAccumUvMax);
  vec4 centerSample = texture(uAccumTex, srcUv);
  vec3 center = decodeAccum(centerSample.rgb);
  float centerCoc = centerSample.a;

  // Whisper of radial chromatic separation strictly near extreme outer frame corners
  vec2 centered = vUv - 0.5;
  float edgeWeight = dot(centered, centered) * 4.0;
  float cornerWeight = smoothstep(0.45, 1.32, edgeWeight);
  vec2 caOffset = centered * invRes * (0.75 * cornerWeight);
  float edgeR = decodeAccum(texture(uAccumTex, clamp(srcUv + caOffset, vec2(0.0), uAccumUvMax)).rgb).r;
  float edgeB = decodeAccum(texture(uAccumTex, clamp(srcUv - caOffset, vec2(0.0), uAccumUvMax)).rgb).b;
  center.r = mix(center.r, edgeR, clamp(cornerWeight * 0.28, 0.0, 0.24));
  center.b = mix(center.b, edgeB, clamp(cornerWeight * 0.28, 0.0, 0.24));

  // Tight dual-ring optical micro-bloom + whisper-soft far-recess landing DoF
  vec2 d1 = invRes * 1.35;
  vec2 d2 = invRes * 2.85;
  vec4 s0 = texture(uAccumTex, clamp(srcUv + vec2( d1.x,  d1.y), vec2(0.0), uAccumUvMax));
  vec4 s1 = texture(uAccumTex, clamp(srcUv + vec2(-d1.x,  d1.y), vec2(0.0), uAccumUvMax));
  vec4 s2 = texture(uAccumTex, clamp(srcUv + vec2( d1.x, -d1.y), vec2(0.0), uAccumUvMax));
  vec4 s3 = texture(uAccumTex, clamp(srcUv + vec2(-d1.x, -d1.y), vec2(0.0), uAccumUvMax));
  vec4 s4 = texture(uAccumTex, clamp(srcUv + vec2( d2.x,  0.0), vec2(0.0), uAccumUvMax));
  vec4 s5 = texture(uAccumTex, clamp(srcUv + vec2(-d2.x,  0.0), vec2(0.0), uAccumUvMax));
  vec4 s6 = texture(uAccumTex, clamp(srcUv + vec2( 0.0,  d2.y), vec2(0.0), uAccumUvMax));
  vec4 s7 = texture(uAccumTex, clamp(srcUv + vec2( 0.0, -d2.y), vec2(0.0), uAccumUvMax));

  vec3 l0 = decodeAccum(s0.rgb);
  vec3 l1 = decodeAccum(s1.rgb);
  vec3 l2 = decodeAccum(s2.rgb);
  vec3 l3 = decodeAccum(s3.rgb);
  vec3 l4 = decodeAccum(s4.rgb);
  vec3 l5 = decodeAccum(s5.rgb);
  vec3 l6 = decodeAccum(s6.rgb);
  vec3 l7 = decodeAccum(s7.rgb);

  if (uLandingDof > 0.001 && centerCoc > 0.025) {
    float w0 = 0.25 + 0.75 * s0.a;
    float w1 = 0.25 + 0.75 * s1.a;
    float w2 = 0.25 + 0.75 * s2.a;
    float w3 = 0.25 + 0.75 * s3.a;
    float w4 = (0.25 + 0.75 * s4.a) * 0.85;
    float w5 = (0.25 + 0.75 * s5.a) * 0.85;
    float w6 = (0.25 + 0.75 * s6.a) * 0.85;
    float w7 = (0.25 + 0.75 * s7.a) * 0.85;
    float wSum = max(w0 + w1 + w2 + w3 + w4 + w5 + w6 + w7, 1e-4);
    vec3 dofBlur = (l0 * w0 + l1 * w1 + l2 * w2 + l3 * w3 + l4 * w4 + l5 * w5 + l6 * w6 + l7 * w7) / wSum;
    center = mix(center, dofBlur, clamp(centerCoc * uLandingDof * 0.55, 0.0, 0.20));
  }

  vec3 bloom =
    (extractBloom(l0) + extractBloom(l1) + extractBloom(l2) + extractBloom(l3)) * 0.16 +
    (extractBloom(l4) + extractBloom(l5) + extractBloom(l6) + extractBloom(l7)) * 0.09;

  vec3 col = center + bloom * 0.065;

  // Subtle natural optical lens vignette
  vec2 q = vUv * (1.0 - vUv);
  float vig = pow(clamp(q.x * q.y * 16.0, 0.0, 1.0), 0.14);
  col *= mix(0.74, 1.0, vig);

  // Filmic ACES tone mapping + sRGB encoding
  col = acesToneMap(col * clamp(uExposure, 0.5, 2.2) * 0.92);
  col = pow(max(col, vec3(0.0)), vec3(1.0 / 2.2));

  // Ultra-fine triangular dual-IGN micro-grain eliminating 8-bit dark background gradient banding
  vec2 px = vUv * uResolution;
  float noise = ign(px) - ign(px + vec2(17.0, 31.0));
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float grainAmp = mix(0.0135, 0.0035, smoothstep(0.12, 0.84, luma));
  col += noise * grainAmp + noise / 255.0;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export interface ShaderSpecializationOptions {
  isSoftwareGl?: boolean;
  useHdrFallback?: boolean;
  pow8FastOnly?: boolean;
}

/**
 * Generates a lightweight quarter-res depth pre-pass shader specialized for a fractal realm.
 */
export function createDepthPrepassShaderSource(
  realmIndex: number,
  pow8FastOnly = false,
): string {
  const pow8Flag = realmIndex === 0 && pow8FastOnly ? 1 : 0;
  return `#version 300 es\n#define REALM_ID ${realmIndex}\n#define POW8_FAST_ONLY ${pow8Flag}\n${DEPTH_PREPASS_BODY}`;
}

/**
 * Generates a compile-time specialized GLSL ES 3.00 fragment shader for a specific
 * (realm, material, renderer capability) tuple—eliminating runtime branching and
 * minimizing GPU register pressure per thread.
 */
export function createFragmentShaderSource(
  realmIndex: number,
  materialIndex: number,
  options: ShaderSpecializationOptions = {},
): string {
  const swFlag = options.isSoftwareGl ? 1 : 0;
  const hdrFlag = options.useHdrFallback ? 1 : 0;
  const pow8Flag = realmIndex === 0 && options.pow8FastOnly ? 1 : 0;
  return `#version 300 es
#define REALM_ID ${realmIndex}
#define MATERIAL_ID ${materialIndex}
#define IS_SOFTWARE_GL ${swFlag}
#define USE_HDR_FALLBACK ${hdrFlag}
#define POW8_FAST_ONLY ${pow8Flag}
${MAIN_FRAGMENT_BODY}`;
}

/**
 * Generates a compile-time specialized present shader matching the active accumulation buffer format.
 */
export function createPresentShaderSource(useHdrFallback = false): string {
  return `#version 300 es\n#define USE_HDR_FALLBACK ${useHdrFallback ? 1 : 0}\n${PRESENT_FRAGMENT_BODY}`;
}
