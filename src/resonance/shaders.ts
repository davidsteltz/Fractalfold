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

// Quality configuration defines based on QualityTier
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

  // Exact Euclidean distance to the packed Apollonian tangent boundaries
  float dFoam = 0.25 * abs(p.y) / totalScale;
  float dCircle = abs(length(p) - 1.0) / totalScale;
  float dLine = min(dFoam, dCircle * 0.85);

  float px = 1.35 / min(uResolution.x, uResolution.y);
  float aa = max(fwidth(dLine), px);
  float hairline = smoothstep(px * 1.45 + aa * 0.85, 0.0, dLine);
  float rimGlow = exp(-dLine * (160.0 + 90.0 * uHigh));

  // Subtle stepped slate shading inside deep recursive cavities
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

  // Camera setup with gentle orbiting
  float camYaw = uTime * 0.12 * motion + uMid * 1.5 * motion;
  float camDist = 2.4 - 0.3 * uBass * motion;
  vec3 ro = vec3(camDist * sin(camYaw), 0.7 * sin(uTime * 0.08), camDist * cos(camYaw));
  vec3 ta = vec3(0.0, 0.0, 0.0);

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.6 * ww);

  // Sphere-marching loop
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

    // Harmonized mineral shading: deep charcoal ground, slate midtones, luminous rim
    col = mix(uColorGround, uColorMid, (keyDiff + fillDiff) * ao);
    col += uColorHighlight * (rim * (0.75 + 0.55 * uHigh) + spec);
    col += uColorAccent * (pow(rim, 2.2) * (0.35 + 0.75 * uBeat));
  } else {
    // Background glow from close rays
    float glow = exp(-minD * 12.0) * (0.2 + 0.4 * uEnergy);
    col += uColorMid * glow;
  }

  // Soft radial vignette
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
  // Infinite hallway repetition in z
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

  // Forward tracking camera through the colonnade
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

    // Layered architectural fog falloff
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
    // Kaleidoscopic octahedral symmetry fold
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

  // Orbital viewpoint framed closely around the crystalline lattice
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
  }

  return `#version 300 es\n${qualityDefines}${COMMON_UNIFORMS_HEADER}\n${body}`;
}
