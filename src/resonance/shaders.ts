import type {QualityTier, ResonanceShaderId} from './types';

// Shared WebGL2 vertex shader for full-screen quad
export const RESONANCE_VERTEX_SHADER = `#version 300 es
in vec2 aPosition;
out vec2 vUv;

void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

// Common uniforms header included in every fragment shader
export const COMMON_UNIFORMS_HEADER = `
precision highp float;
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform float uBass;
uniform float uLowMid;
uniform float uHighMid;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColorGround;
uniform vec3 uColorMid;
uniform vec3 uColorHighlight;
uniform vec3 uColorAccent;
uniform float uSensitivity;
uniform float uReducedMotion;
`;

// Quality configuration defines based on QualityTier (compact, ANGLE/D3D11-safe step bounds)
export function getQualityDefines(tier: QualityTier, shaderId: ResonanceShaderId): string {
  switch (shaderId) {
    case 'chladni':
      return tier === 'crisp'
        ? '#define QUALITY_CRISP 1\n#define SAMPLES 4\n'
        : tier === 'light'
          ? '#define QUALITY_LIGHT 1\n#define SAMPLES 1\n'
          : '#define QUALITY_AUTO 1\n#define SAMPLES 2\n';

    case 'apollonian':
      return tier === 'crisp'
        ? '#define MAX_ITERS 12\n'
        : tier === 'light'
          ? '#define MAX_ITERS 7\n'
          : '#define MAX_ITERS 10\n';

    case 'nova':
      return tier === 'crisp'
        ? '#define MAX_ITERS 64\n'
        : tier === 'light'
          ? '#define MAX_ITERS 32\n'
          : '#define MAX_ITERS 48\n';

    case 'mandelbulb':
      return tier === 'crisp'
        ? '#define MAX_STEPS 80\n#define MARCH_EPS 0.0012\n'
        : tier === 'light'
          ? '#define MAX_STEPS 36\n#define MARCH_EPS 0.0035\n'
          : '#define MAX_STEPS 56\n#define MARCH_EPS 0.0020\n';

    case 'menger':
      return tier === 'crisp'
        ? '#define MAX_STEPS 96\n#define MARCH_EPS 0.0015\n'
        : tier === 'light'
          ? '#define MAX_STEPS 40\n#define MARCH_EPS 0.0040\n'
          : '#define MAX_STEPS 64\n#define MARCH_EPS 0.0025\n';

    case 'kaliset':
      return tier === 'crisp'
        ? '#define MAX_STEPS 72\n#define MARCH_EPS 0.0018\n'
        : tier === 'light'
          ? '#define MAX_STEPS 32\n#define MARCH_EPS 0.0042\n'
          : '#define MAX_STEPS 48\n#define MARCH_EPS 0.0028\n';

    case 'mandelbox':
      return tier === 'crisp'
        ? '#define MAX_STEPS 78\n#define MARCH_EPS 0.0016\n'
        : tier === 'light'
          ? '#define MAX_STEPS 36\n#define MARCH_EPS 0.0040\n'
          : '#define MAX_STEPS 56\n#define MARCH_EPS 0.0024\n';

    case 'kifs-cathedral':
      return tier === 'crisp'
        ? '#define MAX_STEPS 78\n#define MARCH_EPS 0.0016\n'
        : tier === 'light'
          ? '#define MAX_STEPS 36\n#define MARCH_EPS 0.0042\n'
          : '#define MAX_STEPS 56\n#define MARCH_EPS 0.0024\n';

    case 'apollonian-spheres':
      return tier === 'crisp'
        ? '#define MAX_STEPS 74\n#define MARCH_EPS 0.0018\n'
        : tier === 'light'
          ? '#define MAX_STEPS 34\n#define MARCH_EPS 0.0042\n'
          : '#define MAX_STEPS 54\n#define MARCH_EPS 0.0026\n';

    case 'gyroid-tunnel':
      return tier === 'crisp'
        ? '#define MAX_STEPS 84\n#define MARCH_EPS 0.0018\n'
        : tier === 'light'
          ? '#define MAX_STEPS 38\n#define MARCH_EPS 0.0044\n'
          : '#define MAX_STEPS 60\n#define MARCH_EPS 0.0026\n';

    case 'schwarz-p-tunnel':
      return tier === 'crisp'
        ? '#define MAX_STEPS 84\n#define MARCH_EPS 0.0018\n'
        : tier === 'light'
          ? '#define MAX_STEPS 38\n#define MARCH_EPS 0.0044\n'
          : '#define MAX_STEPS 60\n#define MARCH_EPS 0.0026\n';

    case 'brass-astrolabe':
      return tier === 'crisp'
        ? '#define STAR_LAYERS 4\n'
        : tier === 'light'
          ? '#define STAR_LAYERS 2\n'
          : '#define STAR_LAYERS 3\n';

    case 'kaleido-torus':
      return tier === 'crisp'
        ? '#define MAX_STEPS 84\n#define MARCH_EPS 0.0016\n'
        : tier === 'light'
          ? '#define MAX_STEPS 38\n#define MARCH_EPS 0.0042\n'
          : '#define MAX_STEPS 60\n#define MARCH_EPS 0.0024\n';

    case 'mandelbrot-dive':
      return tier === 'crisp'
        ? '#define MAX_ITERS 152\n#define DUST_LAYERS 3\n'
        : tier === 'light'
          ? '#define MAX_ITERS 88\n#define DUST_LAYERS 2\n'
          : '#define MAX_ITERS 120\n#define DUST_LAYERS 3\n';
  }
}

// Shader 1: Chladni Plate (2D Analytical Acoustic Resonance)
export const CHLADNI_FRAGMENT_SOURCE = `
// 2D Chladni Plate — Standing wave nodal acoustics
vec3 evalChladni(vec2 uv) {
  float motion = (1.0 - uReducedMotion * 0.55);
  float n = 2.5 + uBass * 3.8 * motion + 0.35 * sin(uTime * 0.25);
  float m = 3.5 + uMid * 3.6 * motion + 0.35 * cos(uTime * 0.21);

  float angle = uTime * 0.08 * motion + uBeat * 0.14 * motion;
  float ca = cos(angle), sa = sin(angle);
  mat2 rot = mat2(ca, -sa, sa, ca);
  vec2 p = rot * uv * 3.14159265;

  float a = 1.0 + 0.35 * sin(uTime * 0.45 + uEnergy * 1.2);
  float b = 1.0 + 0.35 * cos(uTime * 0.58 - uEnergy * 1.1);

  float w1 = sin(n * p.x) * sin(m * p.y);
  float w2 = sin(m * p.x) * sin(n * p.y);
  float chladni = a * w1 - b * w2;

  float overtone = sin(n * 2.0 * p.x) * cos(m * 2.0 * p.y) * uHigh;
  chladni += overtone * 0.28;

  float distToNode = abs(chladni);
  float ridgeWidth = 0.045 + 0.075 * (1.0 - uHigh * 0.65);
  float nodeRidge = smoothstep(ridgeWidth, 0.0, distToNode);

  float grain = fract(sin(dot(uv, vec2(12.9898, 78.233))) * 43758.5453);
  float powder = nodeRidge * (0.82 + 0.18 * grain);

  float r = length(uv);
  float plateEdge = smoothstep(0.84, 0.44, r);
  float borderRim = smoothstep(0.015, 0.0, abs(r - 0.445));

  vec3 col = uColorGround;
  col = mix(col, uColorMid, smoothstep(0.0, 1.15, distToNode * 0.48) * plateEdge);
  col = mix(col, uColorHighlight, powder * plateEdge);
  col += uColorAccent * (borderRim * 0.75 + pow(nodeRidge, 3.5) * (uBeat * 0.65 + uHigh * 0.45) * plateEdge);
  col *= smoothstep(1.22, 0.22, r);
  return col;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;

  vec3 col = vec3(0.0);
  if (SAMPLES == 1) {
    col = evalChladni(uv);
  } else {
    float stepSize = 0.45 / minDim;
    for (int i = 0; i < SAMPLES; i++) {
      float fi = float(i);
      vec2 jitter = vec2(cos(fi * 1.9 + 0.5), sin(fi * 1.9 + 0.5)) * stepSize;
      col += evalChladni(uv + jitter);
    }
    col /= float(SAMPLES);
  }

  fragColor = vec4(col, 1.0);
}
`;

// Shader 2: Apollonian Gasket (2D Analytical Circle Inversion)
export const APOLLONIAN_FRAGMENT_SOURCE = `
// 2D Apollonian Gasket — Hyperbolic circle inversion packing
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);

  float motion = (1.0 - uReducedMotion * 0.55);
  float zoom = 1.28 - 0.16 * uBass * motion - 0.06 * uBeat * motion;
  vec2 p = uv * zoom;

  float theta = uTime * 0.075 * motion + uMid * 0.85 * motion;
  float ct = cos(theta), st = sin(theta);
  p = mat2(ct, -st, st, ct) * p;

  float totalScale = 1.0;
  float trap = 0.0;
  float kBase = 1.14 + 0.15 * uBass * motion + 0.05 * sin(uTime * 0.32);

  for (int i = 0; i < MAX_ITERS; i++) {
    p = -1.0 + 2.0 * fract(0.5 * p + 0.5);
    float r2 = dot(p, p);
    float k = kBase / max(r2, 0.09);
    p *= k;
    totalScale *= k;
    trap += exp(-2.5 * r2);
  }

  float dFoam = 0.25 * abs(p.y) / totalScale;
  float dCircle = abs(length(p) - 1.0) / totalScale;
  float dLine = min(dFoam, dCircle * 0.85);

  float px = 1.35 / min(uResolution.x, uResolution.y);
  float aa = max(fwidth(dLine), px);
  float hairline = smoothstep(px * 1.45 + aa * 0.85, 0.0, dLine);
  float rimGlow = exp(-dLine * (160.0 + 90.0 * uHigh));

  float depthShade = clamp(log(totalScale) * 0.042, 0.0, 0.72);
  float innerMist = clamp(trap / float(MAX_ITERS) * 0.55, 0.0, 0.65);

  vec3 col = uColorGround;
  col = mix(col, uColorMid, depthShade * 0.48 + innerMist * 0.25);
  col = mix(col, uColorHighlight, hairline * 0.88);
  col += uColorAccent * (rimGlow * (0.34 + 0.66 * uHigh + 0.42 * uBeat) + hairline * 0.22);

  float vignette = smoothstep(1.28, 0.32, length(uv));
  col *= vignette;

  fragColor = vec4(col, 1.0);
}
`;

// Shader 3: Nova Fractal (2D Complex Relaxed Newton-Raphson)
export const NOVA_FRAGMENT_SOURCE = `
// 2D Nova Fractal — Relaxed Newton-Raphson basins of attraction
vec2 cmul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

vec2 cdiv(vec2 a, vec2 b) {
  float d = dot(b, b);
  return vec2(dot(a, b), a.y * b.x - a.x * b.y) / max(d, 1e-7);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);

  float motion = (1.0 - uReducedMotion * 0.55);
  vec2 z = uv * (2.1 - 0.35 * uEnergy * motion);

  float angle = uTime * 0.05 * motion + uMid * 1.15 * motion;
  float ca = cos(angle), sa = sin(angle);
  z = mat2(ca, -sa, sa, ca) * z;

  vec2 R = vec2(1.0 + 0.32 * uBass * motion, 0.18 * sin(uTime * 0.3 + uBass));
  vec2 c = vec2(0.18 + 0.1 * sin(uTime * 0.2 + uMid), -0.15 + 0.08 * cos(uTime * 0.25));

  float iterCount = float(MAX_ITERS);
  float trap = 1e6;

  for (int i = 0; i < MAX_ITERS; i++) {
    vec2 z2 = cmul(z, z);
    vec2 z3 = cmul(z2, z);
    vec2 f = z3 - vec2(1.0, 0.0);
    vec2 fprime = 3.0 * z2;

    vec2 stepVal = cmul(R, cdiv(f, fprime));
    vec2 zNext = z - stepVal + c;

    float delta = length(zNext - z);
    trap = min(trap, abs(length(zNext) - 1.0));

    if (delta < 0.001) {
      iterCount = float(i) + clamp(delta / 0.001, 0.0, 1.0);
      break;
    }
    z = zNext;
  }

  float t = iterCount / float(MAX_ITERS);
  float basinGradient = clamp(fwidth(t) * 18.0, 0.0, 1.0);
  float filamentGlint = max(basinGradient, smoothstep(0.06, 0.0, trap) * 0.65) * (0.75 + 0.45 * uHigh);

  vec3 col = uColorGround;
  col = mix(col, uColorMid, smoothstep(0.05, 0.65, t));
  col = mix(col, uColorHighlight, clamp(filamentGlint * 0.88, 0.0, 1.0));
  col += uColorAccent * (pow(filamentGlint, 2.0) * (0.45 + 0.75 * uBeat) + exp(-t * 7.0) * 0.14);

  float vignette = smoothstep(1.35, 0.35, length(uv));
  col *= vignette;

  fragColor = vec4(col, 1.0);
}
`;

// Shader 4: Mandelbulb 3D (3D Raymarched SDF)
export const MANDELBULB_FRAGMENT_SOURCE = `
// 3D Raymarched Mandelbulb SDF
float mandelbulbSDF(vec3 pos, float power, out float trap) {
  vec3 z = pos;
  float dr = 1.0;
  float r = 0.0;
  trap = 1000.0;

  for (int i = 0; i < 8; i++) {
    r = length(z);
    if (r > 3.5) break;

    trap = min(trap, dot(z, z));
    float safeR = max(r, 1e-6);

    float theta = acos(clamp(z.z / safeR, -1.0, 1.0));
    float phi = atan(z.y, z.x);
    dr = pow(safeR, power - 1.0) * power * dr + 1.0;

    float zr = pow(safeR, power);
    theta = theta * power;
    phi = phi * power;

    z = zr * vec3(sin(theta) * cos(phi), sin(theta) * sin(phi), cos(theta)) + pos;
  }

  float safeEnd = max(r, 1e-6);
  return 0.5 * log(safeEnd) * safeEnd / max(dr, 1e-6);
}

vec3 calcNormal(vec3 pos, float power) {
  float dummy;
  vec2 e = vec2(0.0015, -0.0015);
  return normalize(
    e.xyy * mandelbulbSDF(pos + e.xyy, power, dummy) +
    e.yyx * mandelbulbSDF(pos + e.yyx, power, dummy) +
    e.yxy * mandelbulbSDF(pos + e.yxy, power, dummy) +
    e.xxx * mandelbulbSDF(pos + e.xxx, power, dummy)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);

  float motion = (1.0 - uReducedMotion * 0.5);
  float power = 8.0 + 2.5 * uBass * motion;

  float camYaw = uTime * 0.12 * motion + uMid * 1.5 * motion;
  float camDist = 2.4 - 0.3 * uBass * motion;
  vec3 ro = vec3(camDist * sin(camYaw), 0.7 * sin(uTime * 0.08), camDist * cos(camYaw));
  vec3 ta = vec3(0.0, 0.0, 0.0);

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.6 * ww);

  float t = 0.5;
  float trap = 0.0;
  float minD = 1000.0;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = mandelbulbSDF(p, power, trap);
    minD = min(minD, d);
    if (d < MARCH_EPS) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 5.0) break;
    t += d * 0.85;
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcNormal(hitPos, power);
    vec3 keyDir = normalize(vec3(0.55, 0.82, -0.48));
    vec3 fillDir = normalize(vec3(-0.65, -0.25, 0.65));
    float keyDiff = max(0.0, dot(n, keyDir));
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 3.2);
    float spec = pow(max(0.0, dot(reflect(-keyDir, n), -rd)), 16.0) * 0.42;
    float ao = clamp(pow(trap, 0.25) * 1.25, 0.05, 1.0);

    col = mix(uColorGround, uColorMid, (keyDiff + fillDiff) * ao);
    col += uColorHighlight * (rim * (0.75 + 0.55 * uHigh) + spec);
    col += uColorAccent * (pow(rim, 2.2) * (0.35 + 0.75 * uBeat));
  } else {
    float glow = exp(-minD * 12.0) * (0.2 + 0.4 * uEnergy);
    col += uColorMid * glow;
  }

  col *= smoothstep(1.3, 0.4, length(uv));

  fragColor = vec4(col, 1.0);
}
`;

// Shader 5: Menger Arches (3D Raymarched Vaulted Colonnade)
export const MENGER_FRAGMENT_SOURCE = `
// 3D Raymarched Menger & Kleinian Arches Colonnade
float boxSDF(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

float mengerArchesSDF(vec3 p, float dilation) {
  p.z = mod(p.z + 1.5, 3.0) - 1.5;
  p.x = abs(p.x) - (1.1 + 0.3 * dilation);

  float d = boxSDF(p, vec3(1.0, 2.2, 1.2));
  float s = 1.0;

  for (int i = 0; i < 4; i++) {
    vec3 a = mod(p * s, 2.0) - 1.0;
    s *= 3.0;
    vec3 r = abs(1.0 - 3.0 * abs(a));

    float da = max(r.x, r.y);
    float db = max(r.y, r.z);
    float dc = max(r.z, r.x);
    float c = (min(da, min(db, dc)) - 1.0) / s;

    d = max(d, c);
  }

  return d;
}

vec3 calcMengerNormal(vec3 pos, float dilation) {
  vec2 e = vec2(0.002, -0.002);
  return normalize(
    e.xyy * mengerArchesSDF(pos + e.xyy, dilation) +
    e.yyx * mengerArchesSDF(pos + e.yyx, dilation) +
    e.yxy * mengerArchesSDF(pos + e.yxy, dilation) +
    e.xxx * mengerArchesSDF(pos + e.xxx, dilation)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);

  float motion = (1.0 - uReducedMotion * 0.5);
  float dilation = uBass * 0.4 * motion;

  float camZ = uTime * 0.8 * motion + uMid * 2.0 * motion;
  vec3 ro = vec3(0.0, 0.2 * sin(uTime * 0.3), camZ);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.05, 1.4));

  float t = 0.1;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = mengerArchesSDF(p, dilation);
    if (d < MARCH_EPS) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 14.0) break;
    t += d * 0.9;
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcMengerNormal(hitPos, dilation);
    vec3 keyDir = normalize(vec3(0.45, 0.88, -0.35));
    vec3 fillDir = normalize(vec3(-0.6, -0.2, 0.7));
    float keyDiff = max(0.0, dot(n, keyDir));
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.25;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 3.0);
    float spec = pow(max(0.0, dot(reflect(-keyDir, n), -rd)), 14.0) * 0.35;

    float fog = exp(-t * 0.20);
    vec3 surface = mix(uColorGround, uColorMid, keyDiff + fillDiff);
    surface += uColorHighlight * (rim * (0.65 + 0.55 * uHigh) + spec);
    surface += uColorAccent * (pow(rim, 2.8) * (uBeat * 0.75));

    col = mix(uColorGround, surface, fog);
  }

  col *= smoothstep(1.3, 0.4, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 6: Kaliset 3D IFS (3D Raymarched Kaleidoscopic Crystal)
export const KALISET_FRAGMENT_SOURCE = `
// 3D Raymarched Kaliset IFS (Iterated Function System)
float kalisetSDF(vec3 p, float offset, float twist, out float trap) {
  vec4 q = vec4(p, 1.0);
  trap = 1000.0;

  float ct = cos(twist), st = sin(twist);
  mat2 rotXZ = mat2(ct, -st, st, ct);
  float c2 = cos(0.42), s2 = sin(0.42);
  mat2 rotXY = mat2(c2, -s2, s2, c2);

  for (int i = 0; i < 8; i++) {
    q.xyz = abs(q.xyz);
    if (q.x < q.y) q.xy = q.yx;
    if (q.x < q.z) q.xz = q.zx;
    if (q.y < q.z) q.yz = q.zy;

    q.xz = rotXZ * q.xz;
    q.xyz -= vec3(offset, offset * 0.58, offset * 0.24);

    float r2 = dot(q.xyz, q.xyz);
    trap = min(trap, r2);

    float k = 1.78 / clamp(r2, 0.24, 1.0);
    q *= k;
    q.xy = rotXY * q.xy;
  }

  vec3 box = abs(q.xyz) - vec3(0.95, 0.72, 0.85);
  float dBox = length(max(box, 0.0)) + min(max(box.x, max(box.y, box.z)), 0.0);
  return (dBox - 0.06) / max(q.w, 1e-4);
}

vec3 calcKalisetNormal(vec3 pos, float offset, float twist) {
  float dummy;
  vec2 e = vec2(0.0022, -0.0022);
  return normalize(
    e.xyy * kalisetSDF(pos + e.xyy, offset, twist, dummy) +
    e.yyx * kalisetSDF(pos + e.yyx, offset, twist, dummy) +
    e.yxy * kalisetSDF(pos + e.yxy, offset, twist, dummy) +
    e.xxx * kalisetSDF(pos + e.xxx, offset, twist, dummy)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);

  float motion = (1.0 - uReducedMotion * 0.5);
  float offset = 0.82 + 0.18 * uBass * motion;
  float twist = 0.28 + 0.25 * uMid * motion + 0.06 * sin(uTime * 0.35);

  float camYaw = uTime * 0.13 * motion + uMid * 1.45 * motion;
  float camElev = 0.28 * sin(uTime * 0.11 * motion);
  float camDist = 2.05 - 0.22 * uBass * motion;
  vec3 ro = vec3(camDist * sin(camYaw), camDist * camElev + 0.22, camDist * cos(camYaw));
  vec3 ta = vec3(0.0, 0.0, 0.0);

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.55 * ww);

  float t = 0.12;
  float trap = 0.0;
  float minD = 1000.0;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = kalisetSDF(p, offset, twist, trap);
    minD = min(minD, d);
    if (d < MARCH_EPS) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 5.5) break;
    t += max(d * 0.78, 0.0015);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcKalisetNormal(hitPos, offset, twist);
    vec3 lightDir = normalize(vec3(0.55, 0.85, -0.55));
    vec3 fillDir = normalize(vec3(-0.7, 0.2, 0.6));
    float diff = max(0.0, dot(n, lightDir));
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.35;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);
    float spec = pow(max(0.0, dot(reflect(-lightDir, n), -rd)), 18.0);
    float cavity = clamp(0.28 + trap * 1.4, 0.0, 1.0);

    col = mix(uColorGround, uColorMid, (diff + fillDiff) * cavity);
    col += uColorHighlight * (rim * (0.72 + 0.58 * uHigh) + spec * 0.45);
    col += uColorAccent * (pow(rim, 2.2) * (0.42 + 0.85 * uBeat));
  } else {
    float aura = exp(-minD * 14.0) * (0.16 + 0.32 * uEnergy);
    col += uColorMid * aura;
  }

  col *= smoothstep(1.32, 0.38, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 7: Mandelbox Lattice (3D Brushed Architectural Vaults & Stepped Alcoves)
export const MANDELBOX_FRAGMENT_SOURCE = `
// 3D Mandelbox Lattice — Brushed stone vaults & stepped architectural alcoves
float mandelboxSDF(vec3 pos, float scaleVal, float foldLimit, out float trap) {
  vec3 z = pos;
  float dr = 1.0;
  trap = 1000.0;
  float minR2 = 0.26;
  float fixedR2 = 1.04;

  for (int i = 0; i < 7; i++) {
    // Stepped architectural box fold
    z = clamp(z, -foldLimit, foldLimit) * 2.0 - z;

    // Spherical alcove inversion fold
    float r2 = dot(z, z);
    trap = min(trap, r2);
    if (r2 < minR2) {
      float temp = fixedR2 / minR2;
      z *= temp;
      dr *= temp;
    } else if (r2 < fixedR2) {
      float temp = fixedR2 / max(r2, 1e-4);
      z *= temp;
      dr *= temp;
    }

    z = z * scaleVal + pos;
    dr = dr * abs(scaleVal) + 1.0;
  }

  return (length(z) - 0.14) / max(abs(dr), 1e-4);
}

vec3 calcMandelboxNormal(vec3 pos, float scaleVal, float foldLimit) {
  float dummy;
  vec2 e = vec2(0.0020, -0.0020);
  return normalize(
    e.xyy * mandelboxSDF(pos + e.xyy, scaleVal, foldLimit, dummy) +
    e.yyx * mandelboxSDF(pos + e.yyx, scaleVal, foldLimit, dummy) +
    e.yxy * mandelboxSDF(pos + e.yxy, scaleVal, foldLimit, dummy) +
    e.xxx * mandelboxSDF(pos + e.xxx, scaleVal, foldLimit, dummy)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  // Bass gently breathes architectural vault scale & alcove depth
  float scaleVal = 2.24 + 0.18 * uBass * motion + 0.04 * sin(uTime * 0.24);
  float foldLimit = 1.02 + 0.08 * uLowMid * motion;

  // Unhurried orbital gallery camera framing stepped facades & vaults
  float yaw = uTime * 0.095 * motion + uLowMid * 0.42 * motion;
  float elev = 0.22 * sin(uTime * 0.11 * motion) + 0.10 * uHighMid * motion;
  float radius = 4.65 - 0.35 * uBass * motion;
  vec3 ro = vec3(radius * sin(yaw), 0.45 + elev * 1.4, radius * cos(yaw));
  vec3 ta = vec3(0.28 * cos(yaw * 0.7), 0.05, 0.28 * sin(yaw * 0.7));

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.65 * ww);

  float t = 0.2;
  float trap = 1.0;
  float minD = 1000.0;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = mandelboxSDF(p, scaleVal, foldLimit, trap);
    minD = min(minD, d);
    if (d < MARCH_EPS * (1.0 + t * 0.25)) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 12.0) break;
    t += max(d * 0.86, 0.0018);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcMandelboxNormal(hitPos, scaleVal, foldLimit);
    vec3 keyDir = normalize(vec3(0.54, 0.80, -0.38));
    vec3 fillDir = normalize(vec3(-0.62, -0.18, 0.68));
    vec3 halfVec = normalize(keyDir - rd);

    // Matte carved stone + brushed bevel satin response
    float keyWrap = clamp((dot(n, keyDir) + 0.28) / 1.28, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.26;
    float ao = clamp(pow(clamp(trap, 0.03, 1.4), 0.38) * 1.12, 0.12, 1.0);

    // Brushed architectural grain modulation
    float brushed = 0.90 + 0.10 * sin(hitPos.x * 26.0 + hitPos.z * 26.0);
    float bevelMask = smoothstep(0.18, 0.88, 1.0 - abs(dot(n, vec3(0.0, 1.0, 0.0))) * 0.55);
    float satinSpec = pow(max(0.0, dot(n, halfVec)), 12.0) * (0.22 + 0.28 * uHigh) * bevelMask;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);

    vec3 baseStone = mix(uColorGround, uColorMid, (keyWrap * 0.82 + fillDiff) * ao * brushed);
    baseStone = mix(baseStone, uColorHighlight, keyWrap * ao * 0.34 * bevelMask);
    vec3 surface = baseStone
      + uColorHighlight * (satinSpec * 0.72 + rim * (0.34 + 0.32 * uHigh))
      + uColorAccent * (pow(rim, 2.1) * (0.24 + 0.42 * uBeat + 0.22 * uHigh) + satinSpec * 0.35);

    float fog = exp(-t * 0.14);
    col = mix(uColorGround, surface, fog);
  } else {
    float aura = exp(-minD * 9.0) * (0.14 + 0.22 * uEnergy);
    col += mix(uColorMid, uColorHighlight, 0.35) * aura;
  }

  // Soft heirloom shoulder compression + vignette
  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.36, 0.36, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 8: KIFS Folded Cathedral (3D Kaleidoscopic Origami Arches)
export const KIFS_CATHEDRAL_FRAGMENT_SOURCE = `
// 3D KIFS Folded Cathedral — Kaleidoscopic origami arches breathing with midrange chords
float kifsCathedralSDF(vec3 pos, float foldAngleA, float foldAngleB, float lift, out float trap) {
  vec3 p = pos;
  // Gentle nave repetition along Z so arches stretch into cathedral depth
  p.z = mod(p.z + 2.2, 4.4) - 2.2;

  float scale = 1.0;
  trap = 1000.0;

  float ca = cos(foldAngleA), sa = sin(foldAngleA);
  mat2 rotA = mat2(ca, -sa, sa, ca);
  float cb = cos(foldAngleB), sb = sin(foldAngleB);
  mat2 rotB = mat2(cb, -sb, sb, cb);

  for (int i = 0; i < 7; i++) {
    // Symmetric nave & origami plane folds
    p.x = abs(p.x);
    p.z = abs(p.z);
    if (p.x < p.y) p.xy = p.yx;
    if (p.x < p.z) p.xz = p.zx;
    if (p.y < p.z) p.yz = p.zy;

    p.xy = rotA * p.xy;
    p.yz = rotB * p.yz;

    // Origami crease expansion with cathedral rib scale
    float s = 1.88;
    p = p * s - vec3(1.12, 0.92 + lift * 0.16, 0.78) * (s - 1.0);
    scale *= s;

    trap = min(trap, dot(p, p));
  }

  // Pointed gothic arch rib cross-section
  vec3 q = abs(p) - vec3(0.95, 1.15, 0.58);
  float dBox = length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
  return (dBox - 0.05) / max(scale, 1e-4);
}

vec3 calcCathedralNormal(vec3 pos, float foldA, float foldB, float lift) {
  float dummy;
  vec2 e = vec2(0.0020, -0.0020);
  return normalize(
    e.xyy * kifsCathedralSDF(pos + e.xyy, foldA, foldB, lift, dummy) +
    e.yyx * kifsCathedralSDF(pos + e.yyx, foldA, foldB, lift, dummy) +
    e.yxy * kifsCathedralSDF(pos + e.yxy, foldA, foldB, lift, dummy) +
    e.xxx * kifsCathedralSDF(pos + e.xxx, foldA, foldB, lift, dummy)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  // Midrange chords open and contract the origami arches smoothly
  float foldA = 0.24 + 0.18 * uLowMid * motion + 0.06 * sin(uTime * 0.26);
  float foldB = -0.18 + 0.20 * uHighMid * motion + 0.05 * cos(uTime * 0.21);
  float lift = uBass * motion;

  // Contemplative nave glide looking slightly upward into folded vaults
  float glideZ = uTime * 0.48 * motion + uEnergy * 0.45 * motion;
  vec3 ro = vec3(0.18 * sin(uTime * 0.18 * motion), -0.08 + 0.08 * cos(uTime * 0.22 * motion), glideZ);
  vec3 lookTarget = ro + vec3(-0.14 * sin(uTime * 0.15 * motion), 0.24 + 0.08 * uHighMid * motion, 1.45);

  vec3 ww = normalize(lookTarget - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.52 * ww);

  float t = 0.16;
  float trap = 1.0;
  float minD = 1000.0;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = kifsCathedralSDF(p, foldA, foldB, lift, trap);
    minD = min(minD, d);
    if (d < MARCH_EPS * (1.0 + t * 0.22)) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 13.5) break;
    t += max(d * 0.84, 0.0018);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcCathedralNormal(hitPos, foldA, foldB, lift);
    vec3 keyDir = normalize(vec3(0.38, 0.90, -0.25));
    vec3 fillDir = normalize(vec3(-0.68, 0.12, 0.72));
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.25) / 1.25, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float ao = clamp(pow(clamp(trap * 0.55, 0.03, 1.2), 0.34), 0.14, 1.0);
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.9);
    float satinSpec = pow(max(0.0, dot(n, halfVec)), 14.0) * (0.24 + 0.32 * uHigh);
    float creaseHighlight = smoothstep(0.65, 1.0, abs(n.x) + abs(n.y) * 0.45);

    vec3 surface = mix(uColorGround, uColorMid, (keyWrap * 0.80 + fillDiff) * ao);
    surface = mix(surface, uColorHighlight, keyWrap * ao * 0.38 * creaseHighlight);
    surface += uColorHighlight * (rim * (0.42 + 0.38 * uHigh) + satinSpec * 0.65);
    surface += uColorAccent * (pow(rim, 2.2) * (0.24 + 0.46 * uBeat + 0.20 * uHighMid));

    float fog = exp(-t * 0.16);
    col = mix(uColorGround, surface, fog);
  } else {
    float clerestory = exp(-minD * 8.5) * (0.16 + 0.26 * uEnergy);
    col += mix(uColorMid, uColorHighlight, 0.42) * clerestory;
  }

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.36, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 9: Apollonian Sphere Packing (3D Nested Ivory-and-Bronze Orrery Spheres)
export const APOLLONIAN_SPHERES_FRAGMENT_SOURCE = `
// 3D Apollonian Sphere Packing — Nested planetary spheres evoking mechanical orrery geometry
float apollonianSpheresSDF(vec3 pos, float curvo, out float trap, out float bandMask) {
  vec3 p = pos;
  float scale = 1.0;
  trap = 1000.0;

  for (int i = 0; i < 6; i++) {
    p = -1.0 + 2.0 * fract(0.5 * p + 0.5);
    float r2 = dot(p, p);
    trap = min(trap, r2);
    float k = curvo / max(r2, 0.11);
    p *= k;
    scale *= k;
  }

  // Equatorial orrery meridian inlay mask on packed spheres
  float meridian = smoothstep(0.08, 0.0, abs(p.y)) + smoothstep(0.07, 0.0, abs(abs(p.x) - abs(p.z))) * 0.55;
  bandMask = clamp(meridian, 0.0, 1.0);

  // Tangent packed spheres + delicate hollowed shell distance
  float dSphere = (length(p) - 0.96) / max(scale, 1e-4);
  float dCore = (abs(p.y) - 0.14) / max(scale, 1e-4);
  return max(dSphere, -dCore * 0.35);
}

vec3 calcApollonian3DNormal(vec3 pos, float curvo) {
  float d1, d2;
  vec2 e = vec2(0.0020, -0.0020);
  return normalize(
    e.xyy * apollonianSpheresSDF(pos + e.xyy, curvo, d1, d2) +
    e.yyx * apollonianSpheresSDF(pos + e.yyx, curvo, d1, d2) +
    e.yxy * apollonianSpheresSDF(pos + e.yxy, curvo, d1, d2) +
    e.xxx * apollonianSpheresSDF(pos + e.xxx, curvo, d1, d2)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  // Bass gently breathes planetary inversion curvature
  float curvo = 1.24 + 0.12 * uBass * motion + 0.03 * sin(uTime * 0.28);

  // Slow orrery chamber drift
  float drift = uTime * 0.24 * motion;
  float yaw = uTime * 0.08 * motion + uLowMid * 0.55 * motion;
  vec3 ro = vec3(
    0.92 * sin(drift * 0.45),
    0.58 * cos(drift * 0.38),
    drift * 0.72 + uHighMid * 0.22 * motion
  );
  vec3 fwd = normalize(vec3(sin(yaw) * 0.48, 0.18 * sin(uTime * 0.19 * motion), cos(yaw) * 0.88));
  vec3 uu = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, fwd);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.55 * fwd);

  float t = 0.08;
  float trap = 1.0;
  float bandMask = 0.0;
  float minD = 1000.0;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = apollonianSpheresSDF(p, curvo, trap, bandMask);
    minD = min(minD, d);
    if (d < MARCH_EPS * (1.0 + t * 0.25)) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 10.5) break;
    t += max(d * 0.85, 0.0016);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcApollonian3DNormal(hitPos, curvo);
    vec3 keyDir = normalize(vec3(0.58, 0.76, -0.34));
    vec3 fillDir = normalize(vec3(-0.62, -0.28, 0.70));
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.26) / 1.26, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float ao = clamp(pow(clamp(trap * 1.15, 0.04, 1.2), 0.36), 0.14, 1.0);
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.7);
    float satinSpec = pow(max(0.0, dot(n, halfVec)), mix(10.0, 22.0, bandMask)) * (0.24 + 0.34 * uHigh);

    // Ivory/matte mineral sphere body + bronze meridian bands
    vec3 sphereMat = mix(uColorMid, uColorHighlight, 0.42 * keyWrap + 0.16);
    vec3 baseCol = mix(uColorGround, sphereMat, (keyWrap * 0.82 + fillDiff) * ao);
    baseCol = mix(baseCol, uColorAccent, bandMask * (0.42 + 0.28 * keyWrap));

    vec3 surface = baseCol
      + uColorHighlight * (rim * (0.38 + 0.32 * uHigh) + satinSpec * (0.48 + 0.32 * bandMask))
      + uColorAccent * (pow(rim, 2.2) * (0.26 + 0.42 * uBeat) + satinSpec * bandMask * 0.42);

    float fog = exp(-t * 0.22);
    col = mix(uColorGround, surface, fog);
  } else {
    float haze = exp(-minD * 10.0) * (0.14 + 0.24 * uEnergy);
    col += mix(uColorMid, uColorAccent, 0.32) * haze;
  }

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.36, 0.35, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 10: Gyroid / Schwarz D Minimal Surface Acoustic Tunnel (3D)
export const GYROID_TUNNEL_FRAGMENT_SOURCE = `
// 3D Gyroid & Schwarz D Minimal Surface — Sculpted ceramic-and-bone acoustic tunnel
vec2 tunnelCenter(float z) {
  return vec2(0.42 * sin(z * 0.26), 0.34 * cos(z * 0.21));
}

float gyroidTunnelSDF(vec3 pos, float morph, float breath, out float ribVal) {
  vec2 tc = tunnelCenter(pos.z);
  vec3 rel = vec3(pos.xy - tc, pos.z);

  // Subtle helical acoustic rotation along the tunnel axis
  float twist = pos.z * 0.11;
  float ct = cos(twist), st = sin(twist);
  vec3 q = vec3(mat2(ct, -st, st, ct) * rel.xy, rel.z) * 2.15;

  // Classic Gyroid minimal surface
  float gyroid = dot(sin(q), cos(q.yzx));

  // Classic Schwarz D minimal surface
  vec3 sq = sin(q);
  vec3 cq = cos(q);
  float schwarzD =
    sq.x * sq.y * sq.z +
    sq.x * cq.y * cq.z +
    cq.x * sq.y * cq.z +
    cq.x * cq.y * sq.z;

  float minimal = mix(gyroid, schwarzD * 1.38, morph);
  // Secondary ceramic fluting harmonics
  float microRib = dot(sin(q * 2.0), cos(q.yzx * 2.0)) * 0.08;
  ribVal = clamp(0.5 + 0.5 * (minimal * 0.7 + microRib * 3.0), 0.0, 1.0);

  // Hollow carved tunnel interior so camera glides effortlessly through the acoustic chamber
  float tunnelRadius = 0.78 + 0.14 * breath;
  float tunnelWall = tunnelRadius - length(rel.xy);
  float latticeShell = (abs(minimal + microRib) - 0.16) * 0.34;

  // Smooth intersection forming organic vaulted ceramic pores around the open acoustic bore
  float d = max(latticeShell, tunnelWall * 0.65);
  return d;
}

vec3 calcGyroidNormal(vec3 pos, float morph, float breath) {
  float dummy;
  vec2 e = vec2(0.0024, -0.0024);
  return normalize(
    e.xyy * gyroidTunnelSDF(pos + e.xyy, morph, breath, dummy) +
    e.yyx * gyroidTunnelSDF(pos + e.yyx, morph, breath, dummy) +
    e.yxy * gyroidTunnelSDF(pos + e.yxy, morph, breath, dummy) +
    e.xxx * gyroidTunnelSDF(pos + e.xxx, morph, breath, dummy)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  // Forward glide propelled smoothly by time + gentle bass/beat cadence
  float camZ = uTime * 0.92 * motion + (uBass * 0.45 + uBeat * 0.28) * motion;
  float morph = clamp(0.32 + 0.36 * uLowMid + 0.24 * sin(uTime * 0.18 + uHighMid * 1.2), 0.0, 1.0);
  float breath = uBass * motion;

  vec2 cNow = tunnelCenter(camZ);
  vec2 cAhead = tunnelCenter(camZ + 1.45);
  vec3 ro = vec3(cNow, camZ);
  vec3 ta = vec3(cAhead, camZ + 1.45);

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.38 * ww);

  float t = 0.08;
  float ribVal = 0.5;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = gyroidTunnelSDF(p, morph, breath, ribVal);
    if (d < MARCH_EPS * (1.0 + t * 0.20)) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 14.0) break;
    t += max(d * 0.80, 0.0020);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcGyroidNormal(hitPos, morph, breath);
    // Soft chamber key light slightly ahead in the tunnel
    vec3 keyPos = vec3(tunnelCenter(camZ + 2.2), camZ + 2.2);
    vec3 keyDir = normalize(keyPos - hitPos);
    vec3 fillDir = normalize(vec3(-0.55, 0.72, -0.42));
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.30) / 1.30, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.6);
    // Kiln-glazed ceramic satin highlight driven softly by treble
    float glazeSpec = pow(max(0.0, dot(n, halfVec)), 16.0) * (0.28 + 0.34 * uHigh);
    float contourLines = smoothstep(0.12, 0.0, abs(fract(ribVal * 5.0) - 0.5));

    vec3 boneCeramic = mix(uColorMid, uColorHighlight, 0.38 * keyWrap + 0.18 * ribVal);
    vec3 surface = mix(uColorGround, boneCeramic, keyWrap * 0.82 + fillDiff);
    surface = mix(surface, uColorAccent, contourLines * 0.20);
    surface += uColorHighlight * (rim * (0.36 + 0.34 * uHigh) + glazeSpec * 0.78);
    surface += uColorAccent * (pow(rim, 2.3) * (0.22 + 0.44 * uBeat));

    float fog = exp(-t * 0.19);
    col = mix(uColorGround, surface, fog);
  }

  // Soft distant chamber glow along the central tunnel bore
  float boreGlow = exp(-length(uv) * 2.6) * (0.12 + 0.18 * uEnergy);
  col += mix(uColorMid, uColorHighlight, 0.45) * boreGlow;

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.36, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 11: Schwarz P / Neovius Tunnel (3D Pillared Minimal-Surface Vaults)
export const SCHWARZ_P_TUNNEL_FRAGMENT_SOURCE = `
// 3D Schwarz P & Neovius Minimal Surface — Pillared stone-and-brass vaults breathing with bass
vec2 schwarzTunnelCenter(float z) {
  return vec2(0.38 * sin(z * 0.22), 0.26 * cos(z * 0.19));
}

float schwarzPTunnelSDF(vec3 pos, float neoviusMix, float breath, out float corniceMask, out float archVal) {
  vec2 tc = schwarzTunnelCenter(pos.z);
  vec3 rel = vec3(pos.xy - tc, pos.z);

  // Subtle architectural cadence scaling along the vaulted gallery
  vec3 q = rel * vec3(1.85 - 0.16 * breath, 1.85 - 0.16 * breath, 1.65);

  vec3 cq = cos(q);
  float schwarzP = cq.x + cq.y + cq.z;
  float neovius = (3.0 * schwarzP + 4.0 * cq.x * cq.y * cq.z) * 0.28;
  float minimal = mix(schwarzP, neovius, neoviusMix);

  archVal = clamp(0.5 + 0.5 * minimal * 0.55, 0.0, 1.0);

  // Carved brass cornice collars ringing periodic bays & horizontal capitals
  float bayRing = smoothstep(0.085, 0.0, abs(fract(pos.z * 0.52) - 0.5));
  float capitalLine = smoothstep(0.075, 0.0, abs(fract(rel.y * 0.85) - 0.5)) * 0.55;
  corniceMask = clamp(max(bayRing, capitalLine), 0.0, 1.0);

  // Open central nave bore breathing smoothly with bass so soaring pillars frame the passage
  float naveRadius = 0.72 + 0.18 * breath;
  float naveBore = naveRadius - length(rel.xy);
  float vaultShell = (abs(minimal) - (0.34 - 0.07 * breath)) * 0.36;

  return max(vaultShell, naveBore * 0.72);
}

vec3 calcSchwarzPNormal(vec3 pos, float neoviusMix, float breath) {
  float d1, d2;
  vec2 e = vec2(0.0024, -0.0024);
  return normalize(
    e.xyy * schwarzPTunnelSDF(pos + e.xyy, neoviusMix, breath, d1, d2) +
    e.yyx * schwarzPTunnelSDF(pos + e.yyx, neoviusMix, breath, d1, d2) +
    e.yxy * schwarzPTunnelSDF(pos + e.yxy, neoviusMix, breath, d1, d2) +
    e.xxx * schwarzPTunnelSDF(pos + e.xxx, neoviusMix, breath, d1, d2)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  float camZ = uTime * 0.86 * motion + (uBass * 0.38 + uBeat * 0.22) * motion;
  float neoviusMix = clamp(0.30 + 0.38 * uLowMid + 0.24 * sin(uTime * 0.17 + uHighMid * 1.1), 0.0, 1.0);
  float breath = uBass * motion;

  vec2 cNow = schwarzTunnelCenter(camZ);
  vec2 cAhead = schwarzTunnelCenter(camZ + 1.65);
  vec3 ro = vec3(cNow, camZ);
  vec3 ta = vec3(cAhead, camZ + 1.65);

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.42 * ww);

  float t = 0.08;
  float corniceMask = 0.0;
  float archVal = 0.5;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = schwarzPTunnelSDF(p, neoviusMix, breath, corniceMask, archVal);
    if (d < MARCH_EPS * (1.0 + t * 0.22)) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 14.5) break;
    t += max(d * 0.82, 0.0020);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcSchwarzPNormal(hitPos, neoviusMix, breath);
    vec3 lanternPos = vec3(schwarzTunnelCenter(camZ + 2.5), camZ + 2.5);
    vec3 keyDir = normalize(lanternPos - hitPos);
    vec3 fillDir = normalize(vec3(-0.55, 0.78, -0.35));
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.28) / 1.28, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);
    float satinSpec = pow(max(0.0, dot(n, halfVec)), mix(12.0, 24.0, corniceMask)) * (0.26 + 0.36 * uHigh);

    // Carved mineral stone arches inlaid with brushed brass cornice collars
    vec3 stone = mix(uColorMid, uColorHighlight, 0.32 * keyWrap + 0.16 * archVal);
    vec3 surface = mix(uColorGround, stone, keyWrap * 0.82 + fillDiff);
    surface = mix(surface, uColorAccent, corniceMask * (0.34 + 0.32 * keyWrap + 0.18 * uBeat));
    surface += uColorHighlight * (rim * (0.38 + 0.34 * uHigh) + satinSpec * 0.62);
    surface += uColorAccent * (pow(rim, 2.2) * (0.24 + 0.44 * uBeat) + satinSpec * corniceMask * 0.48);

    float fog = exp(-t * 0.17);
    col = mix(uColorGround, surface, fog);
  }

  float naveGlow = exp(-length(uv) * 2.4) * (0.14 + 0.18 * uEnergy);
  col += mix(uColorMid, uColorHighlight, 0.42) * naveGlow;

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.36, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 12: Brass Astrolabe Starfield (Multi-Layer Parallax Stars + 3D Armillary Rings & Compass Ticks)
export const BRASS_ASTROLABE_FRAGMENT_SOURCE = `
// Brass Astrolabe Starfield — Multi-layer parallax cosmic flight with crisp rotating 3D armillary rings
float astroHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

mat3 rotX(float a) {
  float c = cos(a), s = sin(a);
  return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
}

mat3 rotY(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
}

mat3 rotZ(float a) {
  float c = cos(a), s = sin(a);
  return mat3(c, -s, 0.0, s, c, 0.0, 0.0, 0.0, 1.0);
}

// Analytically intersects a ray with a gimbaled 3D brass armillary ring & etched graduation ticks
void evalArmillaryRing(
  vec3 ro,
  vec3 rd,
  mat3 basis,
  float ringRadius,
  float ringWidth,
  float tickCount,
  float pxScale,
  float trebleGleam,
  float beatLift,
  inout vec3 accum,
  inout float minDepth
) {
  vec3 planeN = basis[2];
  float denom = dot(rd, planeN);
  if (abs(denom) < 1e-4) return;
  float t = -dot(ro, planeN) / denom;
  if (t <= 0.15 || t > 18.0) return;

  vec3 hit = ro + rd * t;
  vec2 local = vec2(dot(hit, basis[0]), dot(hit, basis[1]));
  float r = length(local);
  float dRing = abs(r - ringRadius);

  // Perspective-aware anti-aliased edge thickness
  float aa = max(pxScale * t * 0.85, 0.0022);
  float band = smoothstep(ringWidth + aa, ringWidth - aa, dRing);
  float outerHairline = smoothstep(aa * 1.8, 0.0, abs(dRing - ringWidth * 0.82));

  // Crisp compass degree graduation ticks around the brass ring
  float theta = atan(local.y, local.x);
  float tickCoord = fract(theta * (tickCount / 6.2831853));
  float tickLine = smoothstep(0.085, 0.015, abs(tickCoord - 0.5));
  float majorTick = smoothstep(0.06, 0.01, abs(fract(theta * (tickCount * 0.25 / 6.2831853)) - 0.5));
  float tickReach = smoothstep(ringWidth * 1.12, ringWidth * 0.15, dRing);
  float ticks = (tickLine * 0.45 + majorTick * 0.85) * tickReach * band;

  // Fine meridian cross-bevel shading on the brushed brass ring
  float facing = clamp(abs(denom) * 0.85 + 0.25, 0.0, 1.0);
  float angleGlint = pow(0.5 + 0.5 * cos(theta * 2.0 - 0.9), 4.0) * (0.45 + 0.55 * trebleGleam);
  float depthFade = exp(-t * 0.11);

  vec3 brassBody = mix(uColorMid, uColorAccent, 0.58 * facing + 0.25 * angleGlint);
  vec3 ringCol = brassBody * (band * 0.52)
    + uColorHighlight * (outerHairline * (0.68 + 0.42 * trebleGleam) + ticks * (0.45 + 0.35 * trebleGleam))
    + uColorAccent * (band * angleGlint * (0.35 + 0.35 * beatLift) + outerHairline * 0.32 * beatLift);

  // Subtle front-to-back depth bias so foreground brass arcs read crisply over background rings
  float frontWeight = t < minDepth ? 1.0 : 0.72;
  if (band > 0.35) minDepth = min(minDepth, t);
  accum += ringCol * depthFade * frontWeight;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;
  float motion = (1.0 - uReducedMotion * 0.55);

  // Deep obsidian celestial ground with subtle radial instrument glow
  vec3 col = uColorGround * (0.94 + 0.14 * exp(-length(uv) * 2.1));

  // Gentle cosmic roll & forward starfield warp cadence
  float roll = uTime * 0.045 * motion + uLowMid * 0.18 * motion;
  float cr = cos(roll), sr = sin(roll);
  vec2 starUv = mat2(cr, -sr, sr, cr) * uv;
  float flightSpeed = uTime * (0.34 + 0.14 * uEnergy) * motion + uBass * 0.12 * motion;

  // Multi-layer parallax starfield rushing forward smoothly in 3D perspective
  for (int layer = 0; layer < STAR_LAYERS; layer++) {
    float fl = float(layer);
    float zCycle = fract(flightSpeed * (0.28 + fl * 0.09) + fl * 0.317);
    float depth = mix(5.2, 0.32, zCycle);
    float fadeIn = smoothstep(0.0, 0.18, zCycle);
    float fadeOut = smoothstep(1.0, 0.82, zCycle);
    float alpha = fadeIn * fadeOut;

    vec2 p = starUv * depth * (3.6 + fl * 1.4) + vec2(fl * 7.13, -fl * 4.91);
    vec2 cell = floor(p);
    vec2 gv = fract(p) - 0.5;

    float h1 = astroHash21(cell + fl * 31.7);
    float h2 = astroHash21(cell * 1.73 + fl * 17.3);
    if (h1 > 0.38) {
      vec2 starOff = vec2(h1 - 0.69, h2 - 0.5) * 0.68;
      float d = length(gv - starOff);
      float core = smoothstep(0.055, 0.006, d);
      float halo = exp(-d * 18.0) * (0.22 + 0.25 * uHigh);
      float twinkle = 0.65 + 0.35 * sin(uTime * (1.8 + h2 * 2.5) * motion + h1 * 40.0);
      vec3 starTint = mix(uColorHighlight, uColorAccent, smoothstep(0.45, 0.92, h2));
      col += starTint * (core * 0.95 + halo) * twinkle * alpha * (0.68 + 0.38 * uHigh);
    }
  }

  // Subtle celestial dust nebula band
  float bandNoise = sin(starUv.x * 3.2 + starUv.y * 2.4 + uTime * 0.08 * motion) * 0.5 + 0.5;
  col += uColorMid * (exp(-abs(starUv.y + 0.12 * sin(starUv.x * 2.5)) * 4.2) * (0.14 + 0.10 * bandNoise));

  // 3D camera looking into the rotating brass armillary astrolabe
  float camDist = 3.25 - 0.22 * uBass * motion;
  vec3 ro = vec3(0.0, 0.0, camDist);
  vec3 rd = normalize(vec3(uv, -1.55));
  float pxScale = 1.6 / minDim;

  vec3 ringsCol = vec3(0.0);
  float minDepth = 100.0;

  // Ring 1: Outer ecliptic brass dial with 72 compass graduation ticks
  mat3 basis1 = rotY(uTime * 0.16 * motion + uLowMid * 0.65 * motion) * rotX(0.48 + 0.18 * sin(uTime * 0.13 * motion));
  evalArmillaryRing(ro, rd, basis1, 1.38 + 0.06 * uBass * motion, 0.052, 72.0, pxScale, uHigh, uBeat, ringsCol, minDepth);

  // Ring 2: Mid meridian gimbal turning smoothly on high-mid harmonics
  mat3 basis2 = rotX(uTime * 0.22 * motion + uHighMid * 0.85 * motion + 1.05) * rotZ(0.35 + uTime * 0.08 * motion);
  evalArmillaryRing(ro, rd, basis2, 1.02 + 0.05 * uLowMid * motion, 0.042, 48.0, pxScale, uHigh, uBeat, ringsCol, minDepth);

  // Ring 3: Inner equatorial vernier ring
  mat3 basis3 = rotZ(-uTime * 0.28 * motion - uHighMid * 0.60 * motion) * rotY(0.82 + 0.22 * cos(uTime * 0.18 * motion));
  evalArmillaryRing(ro, rd, basis3, 0.66 + 0.04 * uBass * motion, 0.032, 36.0, pxScale, uHigh, uBeat, ringsCol, minDepth);

  // Subtle etched 2D crosshair & outer vernier compass ticks framing the astrolabe
  float r2d = length(uv);
  float theta2d = atan(uv.y, uv.x);
  float dialRim = smoothstep(pxScale * 1.4, 0.0, abs(r2d - 0.44));
  float dialTicks = smoothstep(0.06, 0.01, abs(fract(theta2d * (48.0 / 6.2831853)) - 0.5))
    * smoothstep(0.018, 0.0, abs(r2d - 0.44));
  ringsCol += uColorAccent * (dialRim * 0.14 + dialTicks * (0.24 + 0.28 * uHigh));

  col += ringsCol;

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.38, 0.34, r2d);
  fragColor = vec4(col, 1.0);
}
`;

// Shader 13: Infinite Kaleido-Torus Conduit (Curved Acoustic Tunnel + Chladni-Inspired Ribbed Rings)
export const KALEIDO_TORUS_FRAGMENT_SOURCE = `
// 3D Infinite Kaleido-Torus Conduit — Curved endless acoustic tunnel with crisp Chladni ribbed rings
vec2 conduitCenter(float z) {
  return vec2(0.72 * sin(z * 0.24) + 0.26 * cos(z * 0.11), 0.54 * cos(z * 0.21));
}

float kaleidoTorusSDF(
  vec3 pos,
  float foldPhase,
  float ringFreq,
  float breath,
  out float ribMask,
  out float chladniCrest
) {
  vec2 cc = conduitCenter(pos.z);
  vec2 rel = pos.xy - cc;

  // Helical twist along the curved conduit bore
  float twist = pos.z * 0.16 + foldPhase;
  float ct = cos(twist), st = sin(twist);
  vec2 p2 = mat2(ct, -st, st, ct) * rel;

  // 8-fold kaleidoscopic radial symmetry around the tunnel circumference
  float angle = atan(p2.y, p2.x);
  float sector = 6.2831853 / 8.0;
  float folded = abs(mod(angle + sector * 0.5, sector) - sector * 0.5);
  float r = length(p2);

  // Chladni-inspired acoustic standing-wave relief carved into the inner torus wall
  float nodal = sin(folded * 12.0) * sin(pos.z * ringFreq) - cos(folded * 8.0) * cos(pos.z * ringFreq * 0.5);
  chladniCrest = smoothstep(0.32, 0.0, abs(nodal));

  // Crisp machined concentric brass rib rings sweeping cleanly down the conduit
  float ringWave = abs(fract(pos.z * 0.92) - 0.5);
  float ribDepth = smoothstep(0.14, 0.0, ringWave) * 0.065;
  ribMask = smoothstep(0.10, 0.0, ringWave);

  // Kaleidoscopic faceted torus bore radius breathing softly with bass
  float baseRadius = 0.94 + 0.11 * breath + 0.055 * cos(folded * 8.0);
  float wallRelief = ribDepth + 0.032 * nodal;

  // Signed distance to the interior conduit wall (positive inside bore, 0 on wall)
  return (baseRadius - wallRelief) - r;
}

vec3 calcKaleidoTorusNormal(vec3 pos, float foldPhase, float ringFreq, float breath) {
  float d1, d2;
  vec2 e = vec2(0.0022, -0.0022);
  return normalize(
    e.xyy * kaleidoTorusSDF(pos + e.xyy, foldPhase, ringFreq, breath, d1, d2) +
    e.yyx * kaleidoTorusSDF(pos + e.yyx, foldPhase, ringFreq, breath, d1, d2) +
    e.yxy * kaleidoTorusSDF(pos + e.yxy, foldPhase, ringFreq, breath, d1, d2) +
    e.xxx * kaleidoTorusSDF(pos + e.xxx, foldPhase, ringFreq, breath, d1, d2)
  );
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  float camZ = uTime * 1.18 * motion + (uBass * 0.35 + uBeat * 0.25) * motion;
  float foldPhase = uTime * 0.14 * motion + uLowMid * 0.52 * motion;
  float ringFreq = 2.4 + 1.1 * uHighMid * motion;
  float breath = uBass * motion;

  vec2 cNow = conduitCenter(camZ);
  vec2 cAhead = conduitCenter(camZ + 1.85);
  vec3 ro = vec3(cNow, camZ);
  vec3 ta = vec3(cAhead, camZ + 1.85);

  // Subtle camera banking into the curve
  vec2 curveSlope = cAhead - cNow;
  float bank = clamp(-curveSlope.x * 0.35, -0.35, 0.35);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, upVec));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.32 * ww);

  float t = 0.08;
  float ribMask = 0.0;
  float chladniCrest = 0.0;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = kaleidoTorusSDF(p, foldPhase, ringFreq, breath, ribMask, chladniCrest);
    if (d < MARCH_EPS * (1.0 + t * 0.18)) {
      hit = true;
      hitPos = p;
      break;
    }
    if (t > 16.0) break;
    t += max(d * 0.78, 0.0020);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 n = calcKaleidoTorusNormal(hitPos, foldPhase, ringFreq, breath);
    vec3 lightPos = vec3(conduitCenter(camZ + 2.8), camZ + 2.8);
    vec3 keyDir = normalize(lightPos - hitPos);
    vec3 halfVec = normalize(keyDir - rd);

    float keyDiff = clamp((dot(n, keyDir) + 0.22) / 1.22, 0.0, 1.0);
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.6);
    float spec = pow(max(0.0, dot(n, halfVec)), mix(14.0, 28.0, ribMask)) * (0.28 + 0.42 * uHigh);

    // Beat-driven luminous pulse wave sweeping down the Chladni ribbed rings into deep shadow
    float travelWave = pow(0.5 + 0.5 * sin(hitPos.z * 0.95 - uTime * 3.8 * motion), 4.0);
    float ringPulse = ribMask * (0.35 + 0.65 * travelWave * (0.45 + 0.75 * uBeat + 0.35 * uBass));

    vec3 wallMat = mix(uColorGround, uColorMid, keyDiff * 0.85 + 0.12);
    wallMat = mix(wallMat, uColorHighlight, chladniCrest * (0.36 + 0.34 * uHighMid));
    vec3 surface = wallMat
      + uColorHighlight * (ringPulse * 0.52 + rim * (0.34 + 0.32 * uHigh) + spec * 0.68)
      + uColorAccent * (ringPulse * (0.45 + 0.55 * uBeat) + chladniCrest * 0.24 * uHigh);

    // Deep obsidian depth falloff so the curved conduit sweeps cleanly into shadow
    float fog = exp(-t * 0.175);
    col = mix(uColorGround, surface, fog);
  }

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.38, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 14: Mandelbrot Infinite Dive (Heirloom Etched-Mineral Analytic DE Relief + Double-Single Precision)
export const MANDELBROT_DIVE_FRAGMENT_SOURCE = `
// Mandelbrot Infinite Dive — Emulated double-single (hi/lo) precision, scale-invariant analytic DE
// carved obsidian/lapis relief with gold-leaf ridge inlay, restrained parallax dust, and harmonic ribbons.
uniform vec2 uDiveCenterAHi;
uniform vec2 uDiveCenterALo;
uniform float uDiveZoomA;
uniform float uDiveAngleA;
uniform vec2 uDiveCenterBHi;
uniform vec2 uDiveCenterBLo;
uniform float uDiveZoomB;
uniform float uDiveAngleB;
uniform float uDiveBlend;

// Emulated double-single arithmetic (vec2(hi, lo)) for crisp deep zooms past float32 limits
vec2 dsSet(float a) {
  return vec2(a, 0.0);
}

vec2 dsAdd(vec2 a, vec2 b) {
  float s = a.x + b.x;
  float v = s - a.x;
  float e = (a.x - (s - v)) + (b.x - v) + a.y + b.y;
  float hi = s + e;
  return vec2(hi, e - (hi - s));
}

vec2 dsSub(vec2 a, vec2 b) {
  return dsAdd(a, -b);
}

vec2 dsMul(vec2 a, vec2 b) {
  float p = a.x * b.x;
  float cA = 4097.0 * a.x;
  float aHi = cA - (cA - a.x);
  float aLo = a.x - aHi;

  float cB = 4097.0 * b.x;
  float bHi = cB - (cB - b.x);
  float bLo = b.x - bHi;

  float err = ((aHi * bHi - p) + aHi * bLo + aLo * bHi) + aLo * bLo;
  err += a.x * b.y + a.y * b.x;
  float hi = p + err;
  return vec2(hi, err - (hi - p));
}

vec2 dsSqr(vec2 a) {
  float p = a.x * a.x;
  float cA = 4097.0 * a.x;
  float aHi = cA - (cA - a.x);
  float aLo = a.x - aHi;
  float err = ((aHi * aHi - p) + 2.0 * aHi * aLo) + aLo * aLo + 2.0 * a.x * a.y;
  float hi = p + err;
  return vec2(hi, err - (hi - p));
}

vec2 cdiv(vec2 a, vec2 b) {
  float d = max(dot(b, b), 1e-12);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Evaluates one Mandelbrot landmark view with analytic DE carved obsidian/lapis relief & gold-leaf inlay
vec3 evalMandelbrotView(
  vec2 uv,
  float minDim,
  vec2 cHi,
  vec2 cLo,
  float zoom,
  float angle,
  vec3 keyDir,
  out float filamentMask
) {
  float ca = cos(angle), sa = sin(angle);
  vec2 rotUv = mat2(ca, -sa, sa, ca) * uv;
  vec2 delta = rotUv / max(zoom, 0.25);

  vec2 cx = dsAdd(vec2(cHi.x, cLo.x), dsSet(delta.x));
  vec2 cy = dsAdd(vec2(cHi.y, cLo.y), dsSet(delta.y));

  vec2 zx = vec2(0.0);
  vec2 zy = vec2(0.0);
  vec2 dz = vec2(0.0);

  float escapedAt = -1.0;
  float r2 = 0.0;
  float orbitMin = 1e6;

  for (int i = 0; i < MAX_ITERS; i++) {
    vec2 zf = vec2(zx.x, zy.x);
    dz = 2.0 * vec2(zf.x * dz.x - zf.y * dz.y, zf.x * dz.y + zf.y * dz.x) + vec2(1.0, 0.0);

    vec2 zx2 = dsSqr(zx);
    vec2 zy2 = dsSqr(zy);
    vec2 zxy = dsMul(zx, zy);

    zx = dsAdd(dsSub(zx2, zy2), cx);
    zy = dsAdd(dsAdd(zxy, zxy), cy);

    r2 = zx.x * zx.x + zy.x * zy.x;
    orbitMin = min(orbitMin, abs(r2 - 0.65));

    if (r2 > 256.0) {
      escapedAt = float(i);
      break;
    }
  }

  // Interior pockets: recessed dark honed obsidian/basalt with subtle mineral texture
  if (escapedAt < 0.0) {
    filamentMask = 0.15;
    float microGrain = (hash21(floor(gl_FragCoord.xy * 0.75)) - 0.5) * 0.018;
    float pocketSheen = exp(-orbitMin * 2.8) * 0.09;
    return uColorGround * (0.78 + microGrain) + uColorMid * pocketSheen;
  }

  // Smooth continuous escape potential
  float rLen = sqrt(max(r2, 1.0001));
  float logR = log(rLen);
  float nu = log(max(logR / log(2.0), 1e-4)) / log(2.0);
  float smoothIter = max(0.0, escapedAt + 1.0 - nu);

  // True Analytic Distance Estimation: d = 0.5 * |z| * log(|z|) / |dz|
  float dzLen = max(length(dz), 1e-12);
  float de = 0.5 * rLen * logR / dzLen;
  // Scale-invariant pixel distance to the exact Mandelbrot boundary
  float dePx = de * zoom * minDim;
  float logDe = log(1.0 + dePx * 0.32);

  // Analytical outward normal rotated back into screen space so studio key light stays locked
  vec2 uGrad = cdiv(vec2(zx.x, zy.x), dz);
  uGrad /= max(length(uGrad), 1e-8);
  vec2 screenGrad = vec2(ca * uGrad.x + sa * uGrad.y, -sa * uGrad.x + ca * uGrad.y);

  // Sculpted carved bevel slope: gentle honed stone in open basins, crisp chiseled ridges near filaments
  float bevelSlope = 0.24 + 0.96 * exp(-dePx * 0.055) * smoothstep(0.0, 1.25, dePx);
  vec3 normal = normalize(vec3(screenGrad * bevelSlope, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 fillDir = normalize(vec3(-0.62, -0.44, 0.65));
  vec3 halfVec = normalize(keyDir + viewDir);

  // Smooth, band-free carved mineral albedo driven by log-distance potential + subtle depth warmth
  float basinTone = smoothstep(0.15, 3.6, logDe);
  float deepTone = 0.5 + 0.5 * sin(logDe * 1.15 + log(1.0 + smoothIter * 0.065) * 1.4);
  vec3 mineralStone = mix(uColorGround * 1.15, uColorMid, 0.38 + 0.54 * basinTone);
  mineralStone = mix(mineralStone, mix(uColorMid, uColorHighlight, 0.45), deepTone * 0.26 * basinTone);

  // Recessed darkening inside dense spiral pockets so carved ridges step forward in 3D relief
  float pocketAO = clamp(
    0.26 + 0.74 * smoothstep(0.0, 2.4, logDe) * exp(-max(0.0, smoothIter - 32.0) * 0.0055),
    0.20,
    1.0
  );

  // Three-point heirloom relief lighting: warm raking key + soft cool fill + gentle Fresnel ridge rim
  float keyDiff = clamp((dot(normal, keyDir) + 0.26) / 1.26, 0.0, 1.0);
  float fillDiff = max(0.0, dot(normal, fillDir)) * 0.26;
  float satinSpec = pow(max(0.0, dot(normal, halfVec)), 22.0) * (0.28 + 0.34 * uHigh);
  float fresnelRim = pow(1.0 - clamp(normal.z, 0.0, 1.0), 2.2);

  // Razor-crisp gold-leaf / accent inlay hugging the exact analytic DE boundary filaments
  float hairline = smoothstep(2.35, 0.22, dePx);
  float ridgeHalo = exp(-dePx * 0.38) * smoothstep(0.0, 0.75, dePx);
  filamentMask = clamp(hairline + ridgeHalo * 0.5, 0.0, 1.0);

  vec3 warmKeyTint = mix(vec3(1.0), uColorHighlight, 0.28);
  vec3 coolFillTint = mix(vec3(0.84, 0.90, 1.0), uColorMid, 0.35);

  vec3 col = mineralStone * (keyDiff * warmKeyTint * 0.88 + fillDiff * coolFillTint) * pocketAO;

  // Gentle Fresnel rim + chiseled bevel satin gleam along sculpted ridges
  col += uColorHighlight * (
    satinSpec * (0.48 + 0.42 * ridgeHalo) * pocketAO
    + fresnelRim * ridgeHalo * (0.34 + 0.28 * uHigh)
  );

  // Fine gold-leaf filament inlay catching bass & treble rim gleam without harsh neon wash
  float inlayLift = 0.76 + 0.26 * uBass + 0.30 * uHigh + 0.24 * uBeat;
  vec3 goldInlay = mix(uColorAccent, uColorHighlight, 0.36);
  col = mix(col, goldInlay * (0.68 + 0.38 * keyDiff) * inlayLift, hairline * 0.86);
  col += uColorAccent * (ridgeHalo * fresnelRim * (0.28 + 0.32 * uBass + 0.28 * uBeat));

  return col;
}

// Restrained Layer 1: Warm slow-drifting parallax dust motes
vec3 evalDustMotes(vec2 uv, float motion) {
  vec3 dust = vec3(0.0);
  float trebleDrift = 1.0 + uHigh * 0.72 * motion + uEnergy * 0.28 * motion;

  for (int layer = 0; layer < DUST_LAYERS; layer++) {
    float fl = float(layer);
    float depth = 1.0 + fl * 0.7;
    float gridScale = 4.6 + fl * 3.5;

    vec2 driftOffset = vec2(
      uTime * (0.036 / depth) * motion + fl * 1.37,
      uTime * (0.024 / depth) * motion - fl * 2.13
    );
    vec2 p = uv * gridScale * (1.0 - 0.045 * uBass * motion / depth) + driftOffset;
    vec2 id = floor(p);
    vec2 gv = fract(p) - 0.5;

    float h1 = hash21(id + fl * 19.31);
    float h2 = hash21(id * 1.37 + fl * 41.7);
    if (h1 > 0.58) {
      vec2 motePos = vec2(
        (h1 - 0.79) * 1.38 + 0.08 * sin(uTime * 0.42 * trebleDrift + h2 * 6.2831),
        (h2 - 0.5) * 0.64 + 0.08 * cos(uTime * 0.35 * trebleDrift + h1 * 6.2831)
      );
      float d = length(gv - motePos);
      float radius = mix(0.040, 0.095, fract(h1 * 17.3)) / (0.85 + fl * 0.2);
      float bokeh = smoothstep(radius, radius * 0.14, d);
      float twinkle = 0.60 + 0.40 * sin(uTime * (0.85 + h2 * 1.2) * motion + h1 * 25.0);
      float intensity = bokeh * twinkle * (0.09 + 0.16 * uHigh + 0.06 * uEnergy) / depth;
      vec3 tint = mix(uColorHighlight, uColorAccent, fract(h2 * 13.7));
      dust += tint * intensity;
    }
  }
  return dust;
}

// Restrained Layer 2: Delicate audio-reactive brass-and-silk harmonic ribbon arcs
vec3 evalHarmonicRibbons(vec2 uv, float motion) {
  float r = length(uv);
  float theta = atan(uv.y, uv.x);
  vec3 ribbons = vec3(0.0);

  float tFlow = uTime * 0.24 * motion;
  float lowMod = 0.018 + 0.058 * uLowMid * motion + 0.026 * uBass * motion;
  float highMod = 0.014 + 0.048 * uHighMid * motion + 0.020 * uHigh * motion;

  // Arc 1: Inner fine brass harmonic filament
  float r1 = 0.26 + 0.032 * uBass * motion
    + lowMod * sin(2.0 * theta + tFlow * 1.1)
    + highMod * 0.42 * cos(5.0 * theta - tFlow * 1.55);
  float d1 = abs(r - r1);
  float arcFade1 = 0.40 + 0.60 * smoothstep(-0.35, 0.85, sin(theta - tFlow * 0.62));
  float core1 = smoothstep(0.0042, 0.0006, d1);
  float veil1 = exp(-d1 * 56.0) * (0.11 + 0.16 * uLowMid + 0.10 * uBeat);
  ribbons += mix(uColorAccent, uColorHighlight, 0.35) * (core1 * 0.32 + veil1) * arcFade1;

  // Arc 2: Mid silk-vellum harmonic wave
  float r2 = 0.37 + 0.028 * uLowMid * motion
    + highMod * sin(3.0 * theta - tFlow * 0.88 + 1.1)
    + lowMod * 0.46 * sin(6.0 * theta + tFlow * 1.28);
  float d2 = abs(r - r2);
  float arcFade2 = 0.32 + 0.68 * smoothstep(-0.25, 0.90, cos(theta + tFlow * 0.46));
  float core2 = smoothstep(0.0046, 0.0007, d2);
  float veil2 = exp(-d2 * 44.0) * (0.09 + 0.15 * uHighMid + 0.08 * uEnergy);
  ribbons += mix(uColorHighlight, uColorAccent, 0.45) * (core2 * 0.26 + veil2) * arcFade2;

  // Arc 3: Outer whisper glass-and-brass halo
  float r3 = 0.47 + 0.024 * uEnergy * motion
    + (lowMod * 0.55 + highMod * 0.55) * cos(4.0 * theta + tFlow * 0.68 - 0.6);
  float d3 = abs(r - r3);
  float arcFade3 = 0.28 + 0.72 * smoothstep(-0.20, 0.85, sin(theta * 2.0 - tFlow * 0.50));
  float core3 = smoothstep(0.0034, 0.0005, d3);
  float veil3 = exp(-d3 * 58.0) * (0.07 + 0.13 * uHigh);
  ribbons += uColorHighlight * (core3 * 0.20 + veil3) * arcFade3;

  float radialMask = smoothstep(0.10, 0.20, r) * smoothstep(0.74, 0.44, r);
  return ribbons * radialMask;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;
  float motion = (1.0 - uReducedMotion * 0.55);

  // Warm raking directional key light drifting slowly across the carved obsidian/lapis relief
  float lightTheta = uTime * 0.12 * motion + uEnergy * 0.32 * motion;
  vec3 keyDir = normalize(vec3(0.68 * cos(lightTheta), 0.44 + 0.26 * sin(lightTheta), 0.46));

  float filamentMaskA = 0.0;
  vec3 col = evalMandelbrotView(
    uv,
    minDim,
    uDiveCenterAHi,
    uDiveCenterALo,
    uDiveZoomA,
    uDiveAngleA,
    keyDir,
    filamentMaskA
  );
  float filamentMask = filamentMaskA;

  // Seamless overlapping cross-fade only active during the final handoff window (~22% of leg)
  if (uDiveBlend > 0.001) {
    float filamentMaskB = 0.0;
    vec3 colB = evalMandelbrotView(
      uv,
      minDim,
      uDiveCenterBHi,
      uDiveCenterBLo,
      uDiveZoomB,
      uDiveAngleB,
      keyDir,
      filamentMaskB
    );
    col = mix(col, colB, uDiveBlend);
    filamentMask = mix(filamentMaskA, filamentMaskB, uDiveBlend);
  }

  // Balance restrained warm dust & harmonic ribbons behind/around the crisp gold-leaf edges
  float edgeGuard = mix(1.0, 0.34, filamentMask);
  col += (evalDustMotes(uv, motion) + evalHarmonicRibbons(uv, motion)) * edgeGuard;

  // Soft heirloom filmic shoulder & quiet optical vignette
  col = col / (1.0 + col * 0.16);
  col *= smoothstep(1.34, 0.34, length(uv));

  fragColor = vec4(col, 1.0);
}
`;

// Dedicated lightweight toggleable Starfield & Cosmic Dust overlay pass (layers over ANY preset)
export const STARFIELD_OVERLAY_FRAGMENT_SOURCE = `#version 300 es
${COMMON_UNIFORMS_HEADER}
float ovHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;
  float motion = (1.0 - uReducedMotion * 0.55);

  vec3 stars = vec3(0.0);
  float flight = uTime * (0.20 + 0.09 * uEnergy) * motion;

  // 3 restrained multi-depth parallax star & cosmic dust planes
  for (int layer = 0; layer < 3; layer++) {
    float fl = float(layer);
    float zCycle = fract(flight * (0.22 + fl * 0.08) + fl * 0.371);
    float depth = mix(4.6, 0.42, zCycle);
    float alpha = smoothstep(0.0, 0.22, zCycle) * smoothstep(1.0, 0.78, zCycle);

    vec2 drift = vec2(uTime * 0.012 * (fl + 1.0) * motion, -uTime * 0.008 * (fl + 1.0) * motion);
    vec2 p = uv * depth * (3.8 + fl * 1.6) + drift + vec2(fl * 9.31, fl * 5.17);
    vec2 cell = floor(p);
    vec2 gv = fract(p) - 0.5;

    float h1 = ovHash21(cell + fl * 29.1);
    float h2 = ovHash21(cell * 1.61 + fl * 13.7);
    if (h1 > 0.52) {
      vec2 starOff = vec2(h1 - 0.76, h2 - 0.5) * 0.64;
      float d = length(gv - starOff);
      float pinpoint = smoothstep(0.048, 0.006, d);
      float dustHalo = exp(-d * 18.0) * (0.14 + 0.16 * uHigh);
      float twinkle = 0.62 + 0.38 * sin(uTime * (1.3 + h2 * 1.9) * motion + h1 * 33.0);
      vec3 tint = mix(uColorHighlight, uColorAccent, smoothstep(0.45, 0.92, h2));
      stars += tint * (pinpoint * 0.68 + dustHalo) * twinkle * alpha * (0.58 + 0.34 * uHigh);
    }
  }

  // Gentle periphery framing so center focal geometry stays crystalline
  float edgeMask = smoothstep(1.38, 0.28, length(uv));
  fragColor = vec4(stars * edgeMask, 1.0);
}
`;

// Helper returning complete fragment source with quality defines and common header
export function getResonanceFragmentSource(
  shaderId: ResonanceShaderId,
  tier: QualityTier,
): string {
  const qualityDefines = getQualityDefines(tier, shaderId);
  let body = '';

  switch (shaderId) {
    case 'chladni':
      body = CHLADNI_FRAGMENT_SOURCE;
      break;
    case 'apollonian':
      body = APOLLONIAN_FRAGMENT_SOURCE;
      break;
    case 'nova':
      body = NOVA_FRAGMENT_SOURCE;
      break;
    case 'mandelbulb':
      body = MANDELBULB_FRAGMENT_SOURCE;
      break;
    case 'menger':
      body = MENGER_FRAGMENT_SOURCE;
      break;
    case 'kaliset':
      body = KALISET_FRAGMENT_SOURCE;
      break;
    case 'mandelbox':
      body = MANDELBOX_FRAGMENT_SOURCE;
      break;
    case 'kifs-cathedral':
      body = KIFS_CATHEDRAL_FRAGMENT_SOURCE;
      break;
    case 'apollonian-spheres':
      body = APOLLONIAN_SPHERES_FRAGMENT_SOURCE;
      break;
    case 'gyroid-tunnel':
      body = GYROID_TUNNEL_FRAGMENT_SOURCE;
      break;
    case 'schwarz-p-tunnel':
      body = SCHWARZ_P_TUNNEL_FRAGMENT_SOURCE;
      break;
    case 'brass-astrolabe':
      body = BRASS_ASTROLABE_FRAGMENT_SOURCE;
      break;
    case 'kaleido-torus':
      body = KALEIDO_TORUS_FRAGMENT_SOURCE;
      break;
    case 'mandelbrot-dive':
      body = MANDELBROT_DIVE_FRAGMENT_SOURCE;
      break;
  }

  return `#version 300 es\n${qualityDefines}${COMMON_UNIFORMS_HEADER}\n${body}`;
}
