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

    case 'mandelbrot-dive':
      return tier === 'crisp'
        ? '#define MAX_ITERS 136\n#define DUST_LAYERS 3\n'
        : tier === 'light'
          ? '#define MAX_ITERS 76\n#define DUST_LAYERS 2\n'
          : '#define MAX_ITERS 104\n#define DUST_LAYERS 3\n';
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

// Shader 11: Mandelbrot Infinite Dive (2D Emulated Double-Single + Pseudo-3D Relief + Dust & Harmonic Ribbons)
export const MANDELBROT_DIVE_FRAGMENT_SOURCE = `
// Mandelbrot Infinite Dive — Emulated double-single (hi/lo) precision, analytical 3D relief,
// parallax dust motes, and audio-reactive brass-and-silk harmonic ribbon arcs.
uniform vec2 uDiveCenterAHi;
uniform vec2 uDiveCenterALo;
uniform float uDiveZoomA;
uniform float uDiveAngleA;
uniform vec2 uDiveCenterBHi;
uniform vec2 uDiveCenterBLo;
uniform float uDiveZoomB;
uniform float uDiveAngleB;
uniform float uDiveBlend;

// Emulated double-single arithmetic (vec2(hi, lo)) for silky deep zooms past float32 limits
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
  // Dekker split (4097.0 = 2^12 + 1)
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
  float d = max(dot(b, b), 1e-10);
  return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d;
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

// Evaluates one Mandelbrot landmark view with double-single precision & analytical 3D relief lighting
vec3 evalMandelbrotView(vec2 uv, vec2 cHi, vec2 cLo, float zoom, float angle, vec3 keyDir) {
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
  float orbitTrap = 1e6;

  for (int i = 0; i < MAX_ITERS; i++) {
    // Analytical derivative dz = 2*z*dz + 1 (float32 is ample for normalized relief direction)
    vec2 zf = vec2(zx.x, zy.x);
    dz = 2.0 * vec2(zf.x * dz.x - zf.y * dz.y, zf.x * dz.y + zf.y * dz.x) + vec2(1.0, 0.0);

    vec2 zx2 = dsSqr(zx);
    vec2 zy2 = dsSqr(zy);
    vec2 zxy = dsMul(zx, zy);

    zx = dsAdd(dsSub(zx2, zy2), cx);
    zy = dsAdd(dsAdd(zxy, zxy), cy);

    r2 = zx.x * zx.x + zy.x * zy.x;
    orbitTrap = min(orbitTrap, abs(r2 - 0.85));

    if (r2 > 256.0) {
      escapedAt = float(i);
      break;
    }
  }

  // Interior set: velvety deep soot stone with subtle mineral grain
  if (escapedAt < 0.0) {
    float grain = hash21(floor(gl_FragCoord.xy * 0.5)) * 0.025;
    float innerSheen = exp(-orbitTrap * 2.4) * 0.14;
    return uColorGround * (0.86 + grain) + uColorMid * innerSheen * (0.45 + 0.35 * uEnergy);
  }

  // Smooth continuous escape-time potential
  float logZn = 0.5 * log(max(r2, 1.0001));
  float nu = log(max(logZn / log(2.0), 1e-4)) / log(2.0);
  float smoothIter = max(0.0, escapedAt + 1.0 - nu);

  // Analytical exterior distance estimate for carved relief crevices
  float rLen = sqrt(max(r2, 1e-6));
  float dzLen = max(length(dz), 1e-6);
  float distEst = 0.5 * rLen * log(max(rLen, 1.0001)) / dzLen;
  float pixelScale = 1.0 / max(zoom * min(uResolution.x, uResolution.y), 1.0);
  float edgeAO = clamp(pow(distEst / max(pixelScale * 2.4, 1e-9), 0.24), 0.16, 1.0);

  // Pseudo-3D surface normal from Douady-Hubbard complex potential gradient (z / dz)
  vec2 zFinal = vec2(zx.x, zy.x);
  vec2 uGrad = cdiv(zFinal, dz);
  float uLen = max(length(uGrad), 1e-6);
  uGrad /= uLen;

  // Height relief slope steepens subtly near filigree ridges
  float slopeGain = mix(0.42, 0.92, 1.0 - edgeAO);
  vec3 normal = normalize(vec3(uGrad.x * slopeGain, uGrad.y * slopeGain, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 halfVec = normalize(keyDir + viewDir);

  // Matte-mineral pigment layering across smooth logarithmic bands
  float phase = smoothIter * 0.115 + uTime * 0.025 * (1.0 - uReducedMotion * 0.6);
  float wMid = 0.5 + 0.5 * cos(phase);
  float wHi = 0.5 + 0.5 * cos(phase * 1.65 + 1.9);
  float wAcc = pow(0.5 + 0.5 * cos(phase * 0.72 + 4.1), 2.4);

  vec3 pigment = mix(uColorGround, uColorMid, 0.28 + 0.66 * wMid);
  pigment = mix(pigment, uColorHighlight, 0.34 * wHi);
  pigment = mix(pigment, uColorAccent, 0.22 * wAcc);

  // Carved bas-relief lighting: soft wrapped diffuse + satin specular + rim edge catch
  float diff = clamp((dot(normal, keyDir) + 0.34) / 1.34, 0.0, 1.0);
  float fill = clamp(dot(normal, normalize(vec3(-0.65, -0.45, 0.6))), 0.0, 1.0) * 0.24;
  float satinSpec = pow(max(0.0, dot(normal, halfVec)), 18.0) * (0.28 + 0.38 * uHigh);
  float ridgeCatch = pow(1.0 - clamp(normal.z, 0.0, 1.0), 1.6) * (0.36 + 0.34 * uHigh + 0.22 * uBeat);

  vec3 col = mix(uColorGround, pigment, (diff * 0.85 + fill) * edgeAO);
  col += uColorHighlight * (satinSpec * 0.68 + ridgeCatch * 0.36) * edgeAO;
  col += uColorAccent * (satinSpec * 0.32 + ridgeCatch * 0.28 * (0.55 + 0.65 * uBeat));

  return col;
}

// Layer 1: Slow-drifting warm dust motes with 3-plane parallax depth
vec3 evalDustMotes(vec2 uv, float motion) {
  vec3 dust = vec3(0.0);
  float trebleDrift = 1.0 + uHigh * 0.85 * motion + uEnergy * 0.35 * motion;

  for (int layer = 0; layer < DUST_LAYERS; layer++) {
    float fl = float(layer);
    float depth = 1.0 + fl * 0.65;
    float gridScale = 4.5 + fl * 3.4;

    // Gentle radial + diagonal parallax drift
    vec2 driftOffset = vec2(
      uTime * (0.042 / depth) * motion + fl * 1.37,
      uTime * (0.028 / depth) * motion - fl * 2.13
    );
    vec2 p = uv * gridScale * (1.0 - 0.06 * uBass * motion / depth) + driftOffset;
    vec2 id = floor(p);
    vec2 gv = fract(p) - 0.5;

    float h1 = hash21(id + fl * 19.31);
    float h2 = hash21(id * 1.37 + fl * 41.7);
    if (h1 > 0.54) {
      vec2 motePos = vec2(
        (h1 - 0.77) * 1.45 + 0.09 * sin(uTime * 0.45 * trebleDrift + h2 * 6.2831),
        (h2 - 0.5) * 0.68 + 0.09 * cos(uTime * 0.38 * trebleDrift + h1 * 6.2831)
      );
      float d = length(gv - motePos);
      float radius = mix(0.045, 0.11, fract(h1 * 17.3)) / (0.85 + fl * 0.2);
      float bokeh = smoothstep(radius, radius * 0.12, d);
      float twinkle = 0.58 + 0.42 * sin(uTime * (0.9 + h2 * 1.4) * motion + h1 * 25.0);
      float intensity = bokeh * twinkle * (0.12 + 0.20 * uHigh + 0.08 * uEnergy) / depth;
      vec3 tint = mix(uColorHighlight, uColorAccent, fract(h2 * 13.7));
      dust += tint * intensity;
    }
  }
  return dust;
}

// Layer 2: Audio-reactive harmonic brass-and-silk ribbon arcs orbiting smoothly around center
vec3 evalHarmonicRibbons(vec2 uv, float motion) {
  float r = length(uv);
  float theta = atan(uv.y, uv.x);
  vec3 ribbons = vec3(0.0);

  // Subtle slow phase rotation + midrange harmonic undulation
  float tFlow = uTime * 0.26 * motion;
  float lowMod = 0.022 + 0.068 * uLowMid * motion + 0.032 * uBass * motion;
  float highMod = 0.016 + 0.056 * uHighMid * motion + 0.024 * uHigh * motion;

  // Arc 1: Inner tarnished-brass meridian ribbon
  float r1 = 0.25 + 0.038 * uBass * motion
    + lowMod * sin(2.0 * theta + tFlow * 1.15)
    + highMod * 0.45 * cos(5.0 * theta - tFlow * 1.65);
  float d1 = abs(r - r1);
  float arcFade1 = 0.45 + 0.55 * smoothstep(-0.35, 0.85, sin(theta - tFlow * 0.65));
  float core1 = smoothstep(0.0048, 0.0006, d1);
  float veil1 = exp(-d1 * 48.0) * (0.16 + 0.22 * uLowMid + 0.14 * uBeat);
  ribbons += mix(uColorAccent, uColorHighlight, 0.35) * (core1 * 0.42 + veil1) * arcFade1;

  // Arc 2: Mid silk-vellum harmonic wave
  float r2 = 0.36 + 0.032 * uLowMid * motion
    + highMod * sin(3.0 * theta - tFlow * 0.92 + 1.1)
    + lowMod * 0.50 * sin(6.0 * theta + tFlow * 1.35);
  float d2 = abs(r - r2);
  float arcFade2 = 0.35 + 0.65 * smoothstep(-0.25, 0.90, cos(theta * 1.0 + tFlow * 0.48));
  float core2 = smoothstep(0.0055, 0.0008, d2);
  float veil2 = exp(-d2 * 38.0) * (0.14 + 0.20 * uHighMid + 0.10 * uEnergy);
  ribbons += mix(uColorHighlight, uColorAccent, 0.45) * (core2 * 0.36 + veil2) * arcFade2;

  // Arc 3: Outer whisper glass-and-brass halo
  float r3 = 0.47 + 0.028 * uEnergy * motion
    + (lowMod * 0.6 + highMod * 0.6) * cos(4.0 * theta + tFlow * 0.72 - 0.6);
  float d3 = abs(r - r3);
  float arcFade3 = 0.30 + 0.70 * smoothstep(-0.20, 0.85, sin(theta * 2.0 - tFlow * 0.52));
  float core3 = smoothstep(0.0038, 0.0005, d3);
  float veil3 = exp(-d3 * 52.0) * (0.10 + 0.18 * uHigh);
  ribbons += uColorHighlight * (core3 * 0.28 + veil3) * arcFade3;

  // Keep center crisp and taper softly near edges
  float radialMask = smoothstep(0.08, 0.18, r) * smoothstep(0.76, 0.46, r);
  return ribbons * radialMask;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  // Slowly orbiting warm studio key light over the carved Mandelbrot relief
  float lightTheta = uTime * 0.16 * motion + uEnergy * 0.45 * motion;
  vec3 keyDir = normalize(vec3(0.58 * cos(lightTheta), 0.58 * sin(lightTheta) + 0.32, 0.78));

  vec3 col = evalMandelbrotView(uv, uDiveCenterAHi, uDiveCenterALo, uDiveZoomA, uDiveAngleA, keyDir);

  // Seamless landmark cross-fade only active during the final handoff window (~20% of leg)
  if (uDiveBlend > 0.001) {
    vec3 colB = evalMandelbrotView(uv, uDiveCenterBHi, uDiveCenterBLo, uDiveZoomB, uDiveAngleB, keyDir);
    col = mix(col, colB, uDiveBlend);
  }

  // Layer subtle 3D-feeling atmospheric dust motes & harmonic brass-and-silk ribbons
  col += evalDustMotes(uv, motion);
  col += evalHarmonicRibbons(uv, motion);

  // Soft heirloom shoulder & quiet optical vignette
  col = col / (1.0 + col * 0.20);
  col *= smoothstep(1.32, 0.34, length(uv));

  fragColor = vec4(col, 1.0);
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
    case 'mandelbrot-dive':
      body = MANDELBROT_DIVE_FRAGMENT_SOURCE;
      break;
  }

  return `#version 300 es\n${qualityDefines}${COMMON_UNIFORMS_HEADER}\n${body}`;
}
