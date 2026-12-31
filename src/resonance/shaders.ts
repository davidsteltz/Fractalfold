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
uniform float uMotionPhase;
uniform float uMotionTravel;
uniform vec2 uMotionCurve;
uniform float uMotionRoll;
uniform float uMotionRollVel;
uniform float uMotionVelocity;
uniform vec3 uMotionLightDir;
`;

// Shared World-Space Surface Texture, Curvature Patina & Mineral Translucency
// (Injected strictly into 3D raymarched Chamber geometries; never added to 2D plates, Astrolabe, or Mandelbrot Dive)
export const RESONANCE_SURFACE_PATINA_GLSL = `
float gHitDist = 0.0;
float gSurfCurvature = 0.0;

float resHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float resValueNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(resHash31(i + vec3(0.0, 0.0, 0.0)), resHash31(i + vec3(1.0, 0.0, 0.0)), f.x),
      mix(resHash31(i + vec3(0.0, 1.0, 0.0)), resHash31(i + vec3(1.0, 1.0, 0.0)), f.x),
      f.y
    ),
    mix(
      mix(resHash31(i + vec3(0.0, 0.0, 1.0)), resHash31(i + vec3(1.0, 0.0, 1.0)), f.x),
      mix(resHash31(i + vec3(0.0, 1.0, 1.0)), resHash31(i + vec3(1.0, 1.0, 1.0)), f.x),
      f.y
    ),
    f.z
  );
}

// Compact 2+1 octave world-space value noise with distance-faded fine detail
float resSampleBump(vec3 gp, float fineFade) {
  float o1 = resValueNoise3D(gp);
  float o2 = resValueNoise3D(gp * 2.13 + vec3(7.3, 13.1, 5.7));
  float o3 = fineFade > 0.005 ? resValueNoise3D(gp * 4.47 - vec3(11.9, 3.7, 19.3)) * fineFade : 0.0;
  return o1 * 0.56 + o2 * 0.29 + o3 * 0.15;
}

struct ResSurfaceResponse {
  vec3 normal;
  vec3 albedo;
  float roughness;
  float specPow;
  float ao;
  vec3 sssGlow;
};

ResSurfaceResponse resSurfaceMaterial(
  vec3 p,
  float t,
  vec3 geomN,
  vec3 rd,
  vec3 keyDir,
  float baseAo,
  float texScale,
  float bumpStrength,
  vec3 baseAlbedo,
  float baseRoughness,
  float baseSpecPow
) {
  ResSurfaceResponse res;
  res.normal = geomN;
  res.albedo = baseAlbedo;
  res.roughness = clamp(baseRoughness, 0.18, 0.96);
  res.specPow = baseSpecPow;
  res.ao = baseAo;
  res.sssGlow = vec3(0.0);

  float minDim = max(min(uResolution.x, uResolution.y), 1.0);
  float pxCone = 1.0 / minDim;
  float rayFootprint = t * pxCone * 2.0;

  // Anti-shimmer distance & ray-footprint attenuation
  float macroFade = (1.0 / (1.0 + t * t * 0.075)) * (1.0 - smoothstep(0.0028, 0.0110, rayFootprint));
  float fineFade = (1.0 - smoothstep(0.85, 3.40, t)) * (1.0 - smoothstep(0.0009, 0.0044, rayFootprint));

  // Tangent-projected world-space micro-bump normal (zero UV stretching)
  if (macroFade > 0.005 && bumpStrength > 0.0005) {
    vec3 gp = p * texScale;
    const float e = 0.065;
    float h0 = resSampleBump(gp, fineFade);
    float hx = resSampleBump(gp + vec3(e, 0.0, 0.0), fineFade);
    float hy = resSampleBump(gp + vec3(0.0, e, 0.0), fineFade);
    float hz = resSampleBump(gp + vec3(0.0, 0.0, e), fineFade);
    vec3 grad = vec3(hx - h0, hy - h0, hz - h0) / e;
    vec3 tangentGrad = grad - geomN * dot(grad, geomN);
    res.normal = normalize(geomN - tangentGrad * (bumpStrength * macroFade));
  }

  // Curvature-driven patina & edge wear from unbiased tetrahedral SDF average
  float edgeWear = smoothstep(0.020, 0.320, gSurfCurvature);
  float crevice = smoothstep(-0.015, -0.260, gSurfCurvature);
  float grainVar = resValueNoise3D(p * (texScale * 0.52) + vec3(4.1, 9.7, 2.3));

  // Exposed ridges: soft satin gleam, marginally brighter & warmly burnished
  vec3 burnishTint = mix(uColorHighlight, vec3(0.95, 0.80, 0.54), 0.28);
  vec3 wornAlbedo = mix(baseAlbedo, max(baseAlbedo * 1.12, burnishTint), edgeWear * (0.24 + 0.12 * grainVar));

  // Recessed crevices: deepened cavity occlusion + chalky matte patina/verdigris/dust from active palette
  vec3 patinaTint = mix(uColorGround * 1.15, mix(uColorMid, uColorAccent, 0.32) * 0.62, 0.35 + 0.45 * grainVar);
  float patinaMix = crevice * (0.30 + 0.24 * grainVar);
  res.albedo = mix(wornAlbedo, patinaTint, patinaMix);
  res.ao = clamp(baseAo * mix(1.0, 0.54, crevice), 0.04, 1.0);

  // Roughness modulation + specular AA distance lift so distant ridges never sparkle
  float r = clamp(res.roughness - edgeWear * 0.14 + crevice * 0.18 + (grainVar - 0.5) * 0.06, 0.16, 0.96);
  float pixelCurv = clamp(abs(gSurfCurvature) * rayFootprint * 12.0, 0.0, 0.42);
  float distLift = smoothstep(1.8, 9.5, t) * 0.14;
  res.roughness = clamp(sqrt(r * r + pixelCurv * pixelCurv) + distLift, 0.18, 0.96);

  float glossRatio = clamp((1.0 - res.roughness) / max(1.0 - clamp(baseRoughness, 0.18, 0.92), 0.08), 0.35, 1.45);
  res.specPow = clamp(baseSpecPow * glossRatio, 5.0, 36.0);

  // Subtle mineral translucency along thin backlit ridges & grazing edges
  float thinRidge = smoothstep(0.015, 0.340, gSurfCurvature) * clamp(res.ao * 0.85 + 0.20, 0.25, 1.0);
  float viewBack = pow(clamp(dot(rd, keyDir) * 0.5 + 0.5, 0.0, 1.0), 2.4);
  float grazing = pow(1.0 - max(0.0, dot(-rd, res.normal)), 2.2);
  float sssFactor = thinRidge * (0.35 * viewBack + 0.65 * grazing) * clamp(dot(res.normal, keyDir) * 0.5 + 0.55, 0.18, 1.0);
  vec3 sssTint = mix(uColorMid, mix(uColorHighlight, uColorAccent, 0.42), 0.62);
  res.sssGlow = sssTint * (sssFactor * 0.16);

  return res;
}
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
        ? '#define MAX_ITERS 1280\n'
        : tier === 'light'
          ? '#define MAX_ITERS 720\n'
          : '#define MAX_ITERS 960\n';
  }
}

// Shared soft-knee highlight compressor for 2D analytical presets:
// keeps dark matte mineral ground & midtones untouched while preventing dense intersections from clipping white
const RESONANCE_2D_SOFT_KNEE_GLSL = `
vec3 res2dSoftKnee(vec3 c) {
  const float knee = 0.62;
  vec3 over = max(c - knee, 0.0);
  return min(c, knee) + (0.36 * over) / (0.36 + over);
}
`;

// Shader 1: Chladni Plate (2D Analytical Acoustic Resonance with 4-tap RGSS + fwidth AA)
export const CHLADNI_FRAGMENT_SOURCE = `
${RESONANCE_2D_SOFT_KNEE_GLSL}
// 2D Chladni Plate — Standing wave nodal acoustics
vec3 evalChladni(vec2 uv, float motion, float n, float m, mat2 rot, float a, float b) {
  vec2 p = rot * uv * 3.14159265;

  float w1 = sin(n * p.x) * sin(m * p.y);
  float w2 = sin(m * p.x) * sin(n * p.y);
  float chladni = a * w1 - b * w2;

  float overtone = sin(n * 2.0 * p.x) * cos(m * 2.0 * p.y) * uHigh;
  chladni += overtone * 0.24;

  float distToNode = abs(chladni);
  float nodeFw = max(fwidth(chladni), 0.004);
  float ridgeWidth = max(0.042 + 0.070 * (1.0 - uHigh * 0.62), nodeFw * 1.45);
  float nodeRidge = smoothstep(ridgeWidth + nodeFw * 0.50, 0.0, distToNode);

  float grain = fract(sin(dot(floor(uv * min(uResolution.x, uResolution.y) * 0.5), vec2(12.9898, 78.233))) * 43758.5453);
  float powder = nodeRidge * (0.86 + 0.14 * grain);

  float r = length(uv);
  float rFw = max(fwidth(r), 0.001);
  float plateEdge = smoothstep(0.84, 0.44, r);
  float borderRim = smoothstep(0.011 + rFw * 1.35, 0.0, abs(r - 0.445));

  vec3 col = uColorGround;
  col = mix(col, uColorMid, smoothstep(0.0, 1.15, distToNode * 0.48) * plateEdge);
  col = mix(col, uColorHighlight, powder * plateEdge);
  col += uColorAccent * (borderRim * 0.68 + pow(nodeRidge, 3.2) * (uBeat * 0.44 + uHigh * 0.28) * plateEdge);
  col *= smoothstep(1.22, 0.22, r);
  return col;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;

  float motion = (1.0 - uReducedMotion * 0.55);
  float n = 2.5 + uBass * 3.8 * motion + 0.35 * sin(uTime * 0.25);
  float m = 3.5 + uMid * 3.6 * motion + 0.35 * cos(uTime * 0.21);
  float angle = uTime * 0.08 * motion + uBeat * 0.14 * motion;
  float ca = cos(angle), sa = sin(angle);
  mat2 rot = mat2(ca, -sa, sa, ca);
  float a = 1.0 + 0.35 * sin(uTime * 0.45 + uEnergy * 1.2);
  float b = 1.0 + 0.35 * cos(uTime * 0.58 - uEnergy * 1.1);

  float px = 1.0 / minDim;
  vec3 col = 0.25 * (
    evalChladni(uv + vec2( 0.125, -0.375) * px, motion, n, m, rot, a, b) +
    evalChladni(uv + vec2(-0.125,  0.375) * px, motion, n, m, rot, a, b) +
    evalChladni(uv + vec2( 0.375,  0.125) * px, motion, n, m, rot, a, b) +
    evalChladni(uv + vec2(-0.375, -0.125) * px, motion, n, m, rot, a, b)
  );

  col = res2dSoftKnee(col);
  fragColor = vec4(col, 1.0);
}
`;

// Shader 2: Apollonian Gasket (2D Analytical Circle Inversion with 4-tap RGSS + fwidth AA)
export const APOLLONIAN_FRAGMENT_SOURCE = `
${RESONANCE_2D_SOFT_KNEE_GLSL}
// 2D Apollonian Gasket — Hyperbolic circle inversion packing
vec3 evalApollonian(vec2 uv, float px, float zoom, mat2 rot, float kBase) {
  vec2 p = rot * (uv * zoom);

  float totalScale = 1.0;
  float trap = 0.0;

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

  float aa = max(fwidth(dLine), px * 1.15);
  float hairline = smoothstep(px * 1.35 + aa * 0.85, 0.0, dLine);
  float crowd = smoothstep(3.8, 10.5, log(max(totalScale, 1.0)));
  float clusterDamp = mix(1.0, 0.44, crowd);
  float rimGlow = exp(-dLine * (145.0 + 55.0 * uHigh)) * clusterDamp;

  float depthShade = clamp(log(totalScale) * 0.042, 0.0, 0.72);
  float innerMist = clamp(trap / float(MAX_ITERS) * 0.55, 0.0, 0.65);

  vec3 col = uColorGround;
  col = mix(col, uColorMid, depthShade * 0.48 + innerMist * 0.25);
  col = mix(col, uColorHighlight, hairline * (0.86 - 0.14 * crowd));
  col += uColorAccent * (rimGlow * (0.30 + 0.40 * uHigh + 0.30 * uBeat) + hairline * 0.18 * clusterDamp);
  return col;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;

  float motion = (1.0 - uReducedMotion * 0.55);
  float zoom = 1.28 - 0.16 * uBass * motion - 0.06 * uBeat * motion;
  float theta = uTime * 0.075 * motion + uMid * 0.85 * motion;
  float ct = cos(theta), st = sin(theta);
  mat2 rot = mat2(ct, -st, st, ct);
  float kBase = 1.14 + 0.15 * uBass * motion + 0.05 * sin(uTime * 0.32);

  float px = 1.0 / minDim;
  vec3 col = 0.25 * (
    evalApollonian(uv + vec2( 0.125, -0.375) * px, px, zoom, rot, kBase) +
    evalApollonian(uv + vec2(-0.125,  0.375) * px, px, zoom, rot, kBase) +
    evalApollonian(uv + vec2( 0.375,  0.125) * px, px, zoom, rot, kBase) +
    evalApollonian(uv + vec2(-0.375, -0.125) * px, px, zoom, rot, kBase)
  );

  float vignette = smoothstep(1.28, 0.32, length(uv));
  col *= vignette;
  col = res2dSoftKnee(col);

  fragColor = vec4(col, 1.0);
}
`;

// Shader 3: Nova Fractal (2D Complex Relaxed Newton-Raphson with 4-tap RGSS + fwidth AA + Soft Highlight Roll-Off)
export const NOVA_FRAGMENT_SOURCE = `
${RESONANCE_2D_SOFT_KNEE_GLSL}
// 2D Nova Fractal — Relaxed Newton-Raphson basins of attraction
vec2 cmul(vec2 a, vec2 b) {
  return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x);
}

vec2 cdiv(vec2 a, vec2 b) {
  float d = dot(b, b);
  return vec2(dot(a, b), a.y * b.x - a.x * b.y) / max(d, 1e-7);
}

vec3 evalNova(vec2 uv, float zoom, mat2 rot, vec2 R, vec2 c) {
  vec2 z = (rot * uv) * zoom;

  float iterCount = float(MAX_ITERS);
  float trap = 1e6;
  float prevDelta = 1.0;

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
      float logRatio = max(log(max(prevDelta, 1e-5) / max(delta, 1e-6)), 0.14);
      float sub = clamp(log(0.001 / max(delta, 1e-6)) / logRatio, 0.0, 1.0);
      iterCount = float(i) + 1.0 - sub;
      break;
    }
    prevDelta = delta;
    z = zNext;
  }

  float t = iterCount / float(MAX_ITERS);
  float tFw = fwidth(t);
  float trapFw = max(fwidth(trap), 0.006);

  // Smooth fwidth-scaled basin & orbit-trap contour edges (silky 1-1.5px strokes, zero stippled beads)
  float basinGradient = smoothstep(0.010, 0.185, tFw * 1.85);
  float trapContour = smoothstep(max(0.032, trapFw * 1.45) + trapFw * 0.45, 0.0, trap);
  // Damp crowded chaotic spiral cores gently so dense intersections glow like cream/gold ink instead of neon blocks
  float crowdDamp = mix(1.0, 0.46, smoothstep(0.16, 0.62, tFw) * smoothstep(0.24, 0.70, t));
  float filamentGlint = max(basinGradient * 0.88, trapContour * 0.62) * crowdDamp * (0.70 + 0.24 * uHigh * crowdDamp);

  vec3 col = uColorGround;
  col = mix(col, uColorMid, smoothstep(0.05, 0.66, t));
  col = mix(col, uColorHighlight, clamp(filamentGlint * 0.86, 0.0, 0.90));
  col += uColorAccent * (pow(filamentGlint, 2.2) * (0.30 + 0.36 * uBeat) * crowdDamp + exp(-t * 7.2) * 0.12);
  return col;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;

  float motion = (1.0 - uReducedMotion * 0.55);
  float zoom = 2.1 - 0.35 * uEnergy * motion;
  float angle = uTime * 0.05 * motion + uMid * 1.15 * motion;
  float ca = cos(angle), sa = sin(angle);
  mat2 rot = mat2(ca, -sa, sa, ca);

  vec2 R = vec2(1.0 + 0.32 * uBass * motion, 0.18 * sin(uTime * 0.3 + uBass));
  vec2 c = vec2(0.18 + 0.1 * sin(uTime * 0.2 + uMid), -0.15 + 0.08 * cos(uTime * 0.25));

  float px = 1.0 / minDim;
  vec3 col = 0.25 * (
    evalNova(uv + vec2( 0.125, -0.375) * px, zoom, rot, R, c) +
    evalNova(uv + vec2(-0.125,  0.375) * px, zoom, rot, R, c) +
    evalNova(uv + vec2( 0.375,  0.125) * px, zoom, rot, R, c) +
    evalNova(uv + vec2(-0.375, -0.125) * px, zoom, rot, R, c)
  );

  float vignette = smoothstep(1.35, 0.35, length(uv));
  col *= vignette;
  col = res2dSoftKnee(col);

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
  float d1 = mandelbulbSDF(pos + e.xyy, power, dummy);
  float d2 = mandelbulbSDF(pos + e.yyx, power, dummy);
  float d3 = mandelbulbSDF(pos + e.yxy, power, dummy);
  float d4 = mandelbulbSDF(pos + e.xxx, power, dummy);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0015), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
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
      gHitDist = d;
      break;
    }
    if (t > 5.0) break;
    t += d * 0.85;
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcNormal(hitPos, power);
    vec3 keyDir = normalize(vec3(0.55, 0.82, -0.48));
    vec3 fillDir = normalize(vec3(-0.65, -0.25, 0.65));
    float baseAo = clamp(pow(trap, 0.25) * 1.25, 0.05, 1.0);
    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos, t, geomN, rd, keyDir, baseAo, 14.0, 0.068, uColorMid, 0.48, 16.0
    );
    vec3 n = surf.normal;
    float keyDiff = max(0.0, dot(n, keyDir));
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 3.2);
    float spec = pow(max(0.0, dot(reflect(-keyDir, n), -rd)), surf.specPow) * (0.30 + 0.34 * (1.0 - surf.roughness));

    col = mix(uColorGround, surf.albedo, (keyDiff + fillDiff) * surf.ao);
    col += uColorHighlight * (rim * (0.75 + 0.55 * uHigh) + spec);
    col += uColorAccent * (pow(rim, 2.2) * (0.35 + 0.75 * uBeat));
    col += surf.sssGlow * (0.75 + 0.35 * uEnergy);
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
  float d1 = mengerArchesSDF(pos + e.xyy, dilation);
  float d2 = mengerArchesSDF(pos + e.yyx, dilation);
  float d3 = mengerArchesSDF(pos + e.yxy, dilation);
  float d4 = mengerArchesSDF(pos + e.xxx, dilation);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.002), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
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
      gHitDist = d;
      break;
    }
    if (t > 14.0) break;
    t += d * 0.9;
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcMengerNormal(hitPos, dilation);
    vec3 keyDir = normalize(vec3(0.45, 0.88, -0.35));
    vec3 fillDir = normalize(vec3(-0.6, -0.2, 0.7));
    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos, t, geomN, rd, keyDir, 1.0, 8.5, 0.082, uColorMid, 0.64, 14.0
    );
    vec3 n = surf.normal;
    float keyDiff = max(0.0, dot(n, keyDir));
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.25;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 3.0);
    float spec = pow(max(0.0, dot(reflect(-keyDir, n), -rd)), surf.specPow) * (0.24 + 0.28 * (1.0 - surf.roughness));

    float fog = exp(-t * 0.20);
    vec3 surface = mix(uColorGround, surf.albedo, (keyDiff + fillDiff) * surf.ao);
    surface += uColorHighlight * (rim * (0.65 + 0.55 * uHigh) + spec) + surf.sssGlow * 0.75;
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
  float d1 = kalisetSDF(pos + e.xyy, offset, twist, dummy);
  float d2 = kalisetSDF(pos + e.yyx, offset, twist, dummy);
  float d3 = kalisetSDF(pos + e.yxy, offset, twist, dummy);
  float d4 = kalisetSDF(pos + e.xxx, offset, twist, dummy);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0022), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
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
      gHitDist = d;
      break;
    }
    if (t > 5.5) break;
    t += max(d * 0.78, 0.0015);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcKalisetNormal(hitPos, offset, twist);
    vec3 lightDir = normalize(vec3(0.55, 0.85, -0.55));
    vec3 fillDir = normalize(vec3(-0.7, 0.2, 0.6));
    float cavity = clamp(0.28 + trap * 1.4, 0.0, 1.0);
    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos, t, geomN, rd, lightDir, cavity, 15.0, 0.062, uColorMid, 0.42, 18.0
    );
    vec3 n = surf.normal;
    float diff = max(0.0, dot(n, lightDir));
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.35;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);
    float spec = pow(max(0.0, dot(reflect(-lightDir, n), -rd)), surf.specPow) * (0.34 + 0.34 * (1.0 - surf.roughness));

    col = mix(uColorGround, surf.albedo, (diff + fillDiff) * surf.ao);
    col += uColorHighlight * (rim * (0.72 + 0.58 * uHigh) + spec) + surf.sssGlow * 1.15;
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
  float d1 = mandelboxSDF(pos + e.xyy, scaleVal, foldLimit, dummy);
  float d2 = mandelboxSDF(pos + e.yyx, scaleVal, foldLimit, dummy);
  float d3 = mandelboxSDF(pos + e.yxy, scaleVal, foldLimit, dummy);
  float d4 = mandelboxSDF(pos + e.xxx, scaleVal, foldLimit, dummy);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0020), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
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
      gHitDist = d;
      break;
    }
    if (t > 12.0) break;
    t += max(d * 0.86, 0.0018);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcMandelboxNormal(hitPos, scaleVal, foldLimit);
    vec3 keyDir = normalize(vec3(0.54, 0.80, -0.38));
    vec3 fillDir = normalize(vec3(-0.62, -0.18, 0.68));
    float baseAo = clamp(pow(clamp(trap, 0.03, 1.4), 0.38) * 1.12, 0.12, 1.0);

    // Brushed architectural grain & bevel mask preserved in world space
    float brushed = 0.90 + 0.10 * sin(hitPos.x * 26.0 + hitPos.z * 26.0);
    float bevelMask = smoothstep(0.18, 0.88, 1.0 - abs(dot(geomN, vec3(0.0, 1.0, 0.0))) * 0.55);
    vec3 vaultMat = mix(uColorMid, uColorHighlight, 0.22 * bevelMask) * brushed;

    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos, t, geomN, rd, keyDir, baseAo, 7.4, 0.078, vaultMat, mix(0.64, 0.44, bevelMask), 12.0
    );
    vec3 n = surf.normal;
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.28) / 1.28, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.26;
    float satinSpec = pow(max(0.0, dot(n, halfVec)), surf.specPow) * (0.20 + 0.28 * uHigh) * bevelMask * (0.55 + 0.65 * (1.0 - surf.roughness));
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);

    vec3 baseStone = mix(uColorGround, surf.albedo, (keyWrap * 0.82 + fillDiff) * surf.ao);
    baseStone = mix(baseStone, uColorHighlight, keyWrap * surf.ao * 0.30 * bevelMask);
    vec3 surface = baseStone
      + uColorHighlight * (satinSpec * 0.72 + rim * (0.34 + 0.32 * uHigh))
      + uColorAccent * (pow(rim, 2.1) * (0.24 + 0.42 * uBeat + 0.22 * uHigh) + satinSpec * 0.35)
      + surf.sssGlow * 0.85;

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
  float d1 = kifsCathedralSDF(pos + e.xyy, foldA, foldB, lift, dummy);
  float d2 = kifsCathedralSDF(pos + e.yyx, foldA, foldB, lift, dummy);
  float d3 = kifsCathedralSDF(pos + e.yxy, foldA, foldB, lift, dummy);
  float d4 = kifsCathedralSDF(pos + e.xxx, foldA, foldB, lift, dummy);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0020), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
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
      gHitDist = d;
      break;
    }
    if (t > 13.5) break;
    t += max(d * 0.84, 0.0018);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcCathedralNormal(hitPos, foldA, foldB, lift);
    vec3 keyDir = normalize(vec3(0.38, 0.90, -0.25));
    vec3 fillDir = normalize(vec3(-0.68, 0.12, 0.72));
    float baseAo = clamp(pow(clamp(trap * 0.55, 0.03, 1.2), 0.34), 0.14, 1.0);
    float creaseHighlight = smoothstep(0.65, 1.0, abs(geomN.x) + abs(geomN.y) * 0.45);
    vec3 stoneBase = mix(uColorMid, uColorHighlight, 0.28 * creaseHighlight);

    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos, t, geomN, rd, keyDir, baseAo, 7.0, 0.074, stoneBase, 0.54, 14.0
    );
    vec3 n = surf.normal;
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.25) / 1.25, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.9);
    float satinSpec = pow(max(0.0, dot(n, halfVec)), surf.specPow) * (0.22 + 0.30 * uHigh) * (0.55 + 0.65 * (1.0 - surf.roughness));

    vec3 surface = mix(uColorGround, surf.albedo, (keyWrap * 0.80 + fillDiff) * surf.ao);
    surface = mix(surface, uColorHighlight, keyWrap * surf.ao * 0.32 * creaseHighlight);
    surface += uColorHighlight * (rim * (0.42 + 0.38 * uHigh) + satinSpec * 0.65);
    surface += uColorAccent * (pow(rim, 2.2) * (0.24 + 0.46 * uBeat + 0.20 * uHighMid));
    surface += surf.sssGlow * 1.10;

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
  float m1, m2;
  vec2 e = vec2(0.0020, -0.0020);
  float d1 = apollonianSpheresSDF(pos + e.xyy, curvo, m1, m2);
  float d2 = apollonianSpheresSDF(pos + e.yyx, curvo, m1, m2);
  float d3 = apollonianSpheresSDF(pos + e.yxy, curvo, m1, m2);
  float d4 = apollonianSpheresSDF(pos + e.xxx, curvo, m1, m2);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0020), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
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
      gHitDist = d;
      break;
    }
    if (t > 10.5) break;
    t += max(d * 0.85, 0.0016);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcApollonian3DNormal(hitPos, curvo);
    vec3 keyDir = normalize(vec3(0.58, 0.76, -0.34));
    vec3 fillDir = normalize(vec3(-0.62, -0.28, 0.70));
    float baseAo = clamp(pow(clamp(trap * 1.15, 0.04, 1.2), 0.36), 0.14, 1.0);

    vec3 sphereBody = mix(uColorMid, uColorHighlight, 0.34);
    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos,
      t,
      geomN,
      rd,
      keyDir,
      baseAo,
      10.5,
      mix(0.054, 0.022, bandMask),
      sphereBody,
      mix(0.56, 0.32, bandMask),
      mix(10.0, 22.0, bandMask)
    );
    vec3 n = surf.normal;
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.26) / 1.26, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.7);
    float satinSpec = pow(max(0.0, dot(n, halfVec)), surf.specPow) * (0.22 + 0.34 * uHigh) * (0.55 + 0.65 * (1.0 - surf.roughness));

    // Ivory/matte mineral sphere body + bronze meridian bands
    vec3 sphereMat = mix(surf.albedo, uColorHighlight, 0.22 * keyWrap);
    vec3 baseCol = mix(uColorGround, sphereMat, (keyWrap * 0.82 + fillDiff) * surf.ao);
    baseCol = mix(baseCol, uColorAccent, bandMask * (0.42 + 0.28 * keyWrap));

    vec3 surface = baseCol
      + uColorHighlight * (rim * (0.38 + 0.32 * uHigh) + satinSpec * (0.48 + 0.32 * bandMask))
      + uColorAccent * (pow(rim, 2.2) * (0.26 + 0.42 * uBeat) + satinSpec * bandMask * 0.42)
      + surf.sssGlow * (1.0 - bandMask * 0.75);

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
  float d1 = gyroidTunnelSDF(pos + e.xyy, morph, breath, dummy);
  float d2 = gyroidTunnelSDF(pos + e.yyx, morph, breath, dummy);
  float d3 = gyroidTunnelSDF(pos + e.yxy, morph, breath, dummy);
  float d4 = gyroidTunnelSDF(pos + e.xxx, morph, breath, dummy);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0024), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
}

float calcGyroidAO(vec3 pos, vec3 n, float morph, float breath) {
  float occ = 0.0;
  float w = 1.0;
  float dummy;
  for (int i = 1; i <= 3; i++) {
    float fi = float(i);
    float h = 0.045 * fi * fi;
    float d = gyroidTunnelSDF(pos + n * h, morph, breath, dummy);
    occ += max(0.0, h - d) * w;
    w *= 0.55;
  }
  return clamp(1.0 - occ * 2.35, 0.16, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  // Forward glide & subtle banking driven by the Shared Motion Conductor
  float camZ = uMotionTravel;
  float morph = clamp(0.32 + 0.36 * uLowMid + 0.24 * sin(uMotionPhase * 0.24 + uHighMid * 1.2), 0.0, 1.0);
  float breath = uBass * motion;

  vec2 cNow = tunnelCenter(camZ);
  vec2 cAhead = tunnelCenter(camZ + 1.45);
  vec3 ro = vec3(cNow, camZ);
  vec3 ta = vec3(cAhead, camZ + 1.45);

  float bank = clamp(uMotionRoll * 0.22, -0.35, 0.35);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, upVec));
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
      gHitDist = d;
      break;
    }
    if (t > 14.0) break;
    t += max(d * 0.80, 0.0020);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcGyroidNormal(hitPos, morph, breath);
    // Soft chamber key light slightly ahead in the tunnel
    vec3 keyPos = vec3(tunnelCenter(camZ + 2.2), camZ + 2.2);
    vec3 keyDir = normalize(keyPos - hitPos);
    vec3 fillDir = normalize(vec3(-0.55, 0.72, -0.42));

    // Real 3-tap cavity AO + recessed bore pocket occlusion so cutouts and rim thicknesses feel solidly carved
    float cavityAo = calcGyroidAO(hitPos, geomN, morph, breath);
    vec2 hitRel = hitPos.xy - tunnelCenter(hitPos.z);
    float poreRecess = smoothstep(0.0, 0.28, length(hitRel) - (0.72 + 0.12 * breath));
    float baseAo = clamp(cavityAo * mix(1.0, 0.58, poreRecess), 0.12, 1.0);

    float contourLines = smoothstep(0.12, 0.0, abs(fract(ribVal * 5.0) - 0.5));
    vec3 ceramicBase = mix(uColorMid, uColorHighlight, 0.20 + 0.18 * ribVal);
    ceramicBase = mix(ceramicBase, uColorAccent, contourLines * 0.18);

    // Distance-faded carved ceramic & limestone micro-bump (anti-shimmer handled in resSurfaceMaterial)
    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos, t, geomN, rd, keyDir, baseAo, 9.2, 0.095, ceramicBase, 0.50, 14.0
    );
    vec3 n = surf.normal;
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.26) / 1.26, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.24;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.6);
    // Kiln-glazed ceramic satin highlight driven softly by treble
    float glazeSpec = pow(max(0.0, dot(n, halfVec)), surf.specPow) * (0.24 + 0.30 * uHigh) * (0.55 + 0.65 * (1.0 - surf.roughness));

    vec3 boneCeramic = mix(surf.albedo, uColorHighlight, 0.22 * keyWrap);
    vec3 surface = mix(uColorGround * 0.84, boneCeramic, (keyWrap * 0.86 + fillDiff) * surf.ao);
    surface += uColorHighlight * (rim * (0.34 + 0.30 * uHigh) + glazeSpec * 0.72) * (0.35 + 0.65 * surf.ao);
    surface += uColorAccent * (pow(rim, 2.3) * (0.20 + 0.38 * uBeat));
    surface += surf.sssGlow * 1.05;

    // Richer dual-stage exponential depth fog receding cleanly into the far tunnel throat
    float nearFog = exp(-t * 0.21);
    float deepThroatFog = exp(-max(t - 2.0, 0.0) * 0.28);
    vec3 throatMist = mix(uColorGround * 0.86, mix(uColorGround, uColorMid, 0.26), exp(-length(uv) * 2.5) * 0.42);
    col = mix(throatMist, surface, nearFog * deepThroatFog);
  }

  // Soft distant chamber glow anchored in the central tunnel throat
  float boreGlow = exp(-length(uv) * 3.0) * (0.07 + 0.11 * uEnergy);
  col += mix(uColorMid, uColorHighlight, 0.42) * boreGlow;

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
  float m1, m2;
  vec2 e = vec2(0.0024, -0.0024);
  float d1 = schwarzPTunnelSDF(pos + e.xyy, neoviusMix, breath, m1, m2);
  float d2 = schwarzPTunnelSDF(pos + e.yyx, neoviusMix, breath, m1, m2);
  float d3 = schwarzPTunnelSDF(pos + e.yxy, neoviusMix, breath, m1, m2);
  float d4 = schwarzPTunnelSDF(pos + e.xxx, neoviusMix, breath, m1, m2);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0024), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  float camZ = uMotionTravel;
  float neoviusMix = clamp(0.30 + 0.38 * uLowMid + 0.24 * sin(uMotionPhase * 0.22 + uHighMid * 1.1), 0.0, 1.0);
  float breath = uBass * motion;

  vec2 cNow = schwarzTunnelCenter(camZ);
  vec2 cAhead = schwarzTunnelCenter(camZ + 1.65);
  vec3 ro = vec3(cNow, camZ);
  vec3 ta = vec3(cAhead, camZ + 1.65);

  float bank = clamp(uMotionRoll * 0.20, -0.32, 0.32);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, upVec));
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
      gHitDist = d;
      break;
    }
    if (t > 14.5) break;
    t += max(d * 0.82, 0.0020);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcSchwarzPNormal(hitPos, neoviusMix, breath);
    vec3 lanternPos = vec3(schwarzTunnelCenter(camZ + 2.5), camZ + 2.5);
    vec3 keyDir = normalize(lanternPos - hitPos);
    vec3 fillDir = normalize(vec3(-0.55, 0.78, -0.35));

    // Carved mineral stone arches inlaid with brushed brass cornice collars
    vec3 stoneMat = mix(uColorMid, uColorHighlight, 0.20 + 0.16 * archVal);
    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos,
      t,
      geomN,
      rd,
      keyDir,
      1.0,
      5.8,
      mix(0.080, 0.032, corniceMask),
      stoneMat,
      mix(0.60, 0.30, corniceMask),
      mix(12.0, 24.0, corniceMask)
    );
    vec3 n = surf.normal;
    vec3 halfVec = normalize(keyDir - rd);

    float keyWrap = clamp((dot(n, keyDir) + 0.28) / 1.28, 0.0, 1.0);
    float fillDiff = max(0.0, dot(n, fillDir)) * 0.28;
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);
    float satinSpec = pow(max(0.0, dot(n, halfVec)), surf.specPow) * (0.24 + 0.36 * uHigh) * (0.55 + 0.65 * (1.0 - surf.roughness));

    vec3 stone = mix(surf.albedo, uColorHighlight, 0.18 * keyWrap);
    vec3 surface = mix(uColorGround, stone, (keyWrap * 0.82 + fillDiff) * surf.ao);
    surface = mix(surface, uColorAccent, corniceMask * (0.34 + 0.32 * keyWrap + 0.18 * uBeat));
    surface += uColorHighlight * (rim * (0.38 + 0.34 * uHigh) + satinSpec * 0.62);
    surface += uColorAccent * (pow(rim, 2.2) * (0.24 + 0.44 * uBeat) + satinSpec * corniceMask * 0.48);
    surface += surf.sssGlow * (1.0 - corniceMask * 0.70);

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
  float camDist,
  float pxScale,
  vec3 keyDir,
  float trebleGleam,
  float beatLift,
  inout vec3 accum,
  inout float minDepth
) {
  vec3 planeN = basis[2];
  float denom = dot(rd, planeN);
  if (abs(denom) < 0.015) return;
  float t = -dot(ro, planeN) / denom;
  if (t <= 0.15 || t > 18.0) return;

  vec3 hit = ro + rd * t;
  vec2 local = vec2(dot(hit, basis[0]), dot(hit, basis[1]));
  float r = length(local);
  float rSigned = r - ringRadius;
  float dRing = abs(rSigned);

  // Analytic foreshortened anti-aliasing eliminates diagonal stippling on tilted thin edges
  vec3 radialWorld = normalize(local.x * basis[0] + local.y * basis[1] + 1e-5 * basis[0]);
  vec3 tangentWorld = cross(planeN, radialWorld);
  float viewTilt = abs(dot(rd, radialWorld));
  float foreshorten = clamp(1.0 / max(abs(denom), 0.16), 1.0, 3.6);
  float aa = clamp(pxScale * t * (0.68 + 0.36 * mix(1.0, foreshorten, viewTilt)), 0.0016, ringWidth * 0.90);
  float grazingFade = smoothstep(0.015, 0.085, abs(denom));

  float band = smoothstep(ringWidth + aa, ringWidth - aa, dRing) * grazingFade;

  // Crisp machined bevel lines along BOTH inner and outer edges of each brass ring
  float bevelAA = max(aa * 1.35, 0.0020);
  float innerRim = smoothstep(bevelAA, 0.0, abs(rSigned + ringWidth * 0.88)) * grazingFade;
  float outerRim = smoothstep(bevelAA, 0.0, abs(rSigned - ringWidth * 0.88)) * grazingFade;
  float innerChamfer = smoothstep(bevelAA * 1.5, 0.0, abs(rSigned + ringWidth * 0.64)) * 0.34 * grazingFade;
  float outerChamfer = smoothstep(bevelAA * 1.5, 0.0, abs(rSigned - ringWidth * 0.64)) * 0.38 * grazingFade;
  float rimEdges = innerRim + outerRim * 1.15 + innerChamfer + outerChamfer;

  // 3D depth/angle optical focus: foreground arc gleams razor-crisp while receding back settles into haze
  float arcFocus = smoothstep(camDist + ringRadius * 0.85, camDist - ringRadius * 0.55, t);
  float rimFocus = 0.34 + 0.66 * arcFocus;

  // Sharper engraved meridian graduation ticks with angular AA so oblique diagonals never stipple
  float theta = atan(local.y, local.x);
  float tickStep = tickCount / 6.2831853;
  float dThetaPx = (pxScale * t * foreshorten * 0.45) / max(r, 0.15);
  float tickAA = clamp(dThetaPx * tickStep * 0.85, 0.016, 0.16);
  float tickCoord = fract(theta * tickStep);
  float tickLine = smoothstep(0.052 + tickAA, 0.010, abs(tickCoord - 0.5));
  float majorTick = smoothstep(0.038 + tickAA * 0.75, 0.007, abs(fract(theta * (tickStep * 0.25)) - 0.5));
  float tickBand = smoothstep(ringWidth * 0.94, ringWidth * 0.22, dRing) * smoothstep(0.0, ringWidth * 0.28, dRing);
  float ticks = (tickLine * 0.42 + majorTick * 0.90) * tickBand * grazingFade * (0.45 + 0.55 * arcFocus);

  // Anisotropic brushed-brass specular glint & Fresnel grazing rim sheen
  vec3 halfVec = normalize(keyDir - rd);
  float aniso = pow(clamp(1.0 - abs(dot(tangentWorld, halfVec)), 0.0, 1.0), 14.0);
  float fresnel = pow(1.0 - clamp(abs(denom), 0.0, 1.0), 2.2);
  float facing = clamp(abs(denom) * 0.85 + 0.25, 0.0, 1.0);
  float angleGlint = max(aniso, pow(0.5 + 0.5 * cos(theta * 2.0 - 0.9), 4.0) * 0.55) * (0.50 + 0.50 * trebleGleam);
  float depthFade = exp(-t * 0.115) * mix(0.32, 1.0, arcFocus);

  vec3 brassBody = mix(uColorMid, uColorAccent, 0.56 * facing + 0.28 * angleGlint);
  float rimGleam = 0.52 + 0.78 * angleGlint + 0.36 * fresnel + 0.32 * trebleGleam;
  vec3 ringCol = brassBody * (band * 0.52)
    + uColorHighlight * (rimEdges * rimGleam * rimFocus + ticks * (0.52 + 0.38 * trebleGleam))
    + uColorAccent * (band * angleGlint * (0.34 + 0.34 * beatLift) + rimEdges * (0.28 + 0.30 * beatLift) * rimFocus);

  // Subtle front-to-back depth bias so foreground brass arcs read crisply over background rings
  float frontWeight = t < minDepth ? 1.0 : 0.70;
  if (band > 0.35) minDepth = min(minDepth, t);
  accum += ringCol * depthFade * frontWeight;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;
  float motion = (1.0 - uReducedMotion * 0.55);

  // Deep obsidian celestial ground with subtle radial instrument glow
  vec3 col = uColorGround * (0.94 + 0.14 * exp(-length(uv) * 2.1));

  // Gentle cosmic roll & forward starfield warp synchronized to the Shared Motion Conductor
  float roll = uMotionRoll * 0.65 + uLowMid * 0.14 * motion;
  float cr = cos(roll), sr = sin(roll);
  vec2 starUv = mat2(cr, -sr, sr, cr) * uv;
  float flightSpeed = uMotionTravel * 0.56 + uBass * 0.10 * motion;

  // Multi-layer parallax starfield with delicate radial velocity trails rushing forward in 3D perspective
  float starRad = max(length(starUv), 0.001);
  vec2 starFlow = starUv / starRad;
  vec2 starPerp = vec2(-starFlow.y, starFlow.x);
  float starTrailScale = 1.0 + clamp(uMotionVelocity * 0.45, 0.0, 0.75) * motion;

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
      vec2 delta = gv - starOff;
      float s = dot(delta, starFlow);
      float perp = abs(dot(delta, starPerp));
      float headDist = length(delta);

      float core = smoothstep(0.046, 0.006, headDist);
      float halo = exp(-headDist * 20.0) * (0.20 + 0.24 * uHigh);

      // Subtle dissolving tail behind star core along outward motion vector
      float tailLen = 0.046 * (2.2 + 1.6 * starTrailScale);
      float uTail = clamp(-s / max(tailLen, 1e-4), 0.0, 1.0);
      float tailW = mix(0.028, 0.009, uTail);
      float tail = exp(-(perp * perp) / max(tailW * tailW * 0.7, 1e-5))
        * pow(1.0 - uTail, 2.1)
        * smoothstep(0.02, -0.015, s)
        * smoothstep(1.0, 0.78, uTail)
        * 0.36;

      float twinkle = 0.65 + 0.35 * sin(uTime * (1.8 + h2 * 2.5) * motion + h1 * 40.0);
      vec3 starTint = mix(uColorHighlight, uColorAccent, smoothstep(0.45, 0.92, h2));
      col += starTint * (core * 0.92 + halo + tail) * twinkle * alpha * (0.68 + 0.38 * uHigh);
    }
  }

  // Subtle celestial dust nebula band
  float bandNoise = sin(starUv.x * 3.2 + starUv.y * 2.4 + uTime * 0.08 * motion) * 0.5 + 0.5;
  col += uColorMid * (exp(-abs(starUv.y + 0.12 * sin(starUv.x * 2.5)) * 4.2) * (0.14 + 0.10 * bandNoise));

  // 3D camera looking into the rotating brass armillary astrolabe
  float camDist = 3.25 - 0.18 * uBass * motion;
  vec3 ro = vec3(0.0, 0.0, camDist);
  vec3 rd = normalize(vec3(uv, -1.55));
  float pxScale = 1.18 / minDim;
  vec3 keyDir = length(uMotionLightDir) > 0.1
    ? normalize(uMotionLightDir)
    : normalize(vec3(0.62, 0.50, 0.58));

  vec3 ringsCol = vec3(0.0);
  float minDepth = 100.0;

  // Ring 1: Outer ecliptic brass dial with 72 compass graduation ticks
  mat3 basis1 = rotY(uTime * 0.16 * motion + uLowMid * 0.48 * motion) * rotX(0.48 + 0.18 * sin(uTime * 0.13 * motion));
  evalArmillaryRing(ro, rd, basis1, 1.38 + 0.05 * uBass * motion, 0.052, 72.0, camDist, pxScale, keyDir, uHigh, uBeat, ringsCol, minDepth);

  // Ring 2: Mid meridian gimbal turning smoothly on high-mid harmonics
  mat3 basis2 = rotX(uTime * 0.22 * motion + uHighMid * 0.62 * motion + 1.05) * rotZ(0.35 + uTime * 0.08 * motion);
  evalArmillaryRing(ro, rd, basis2, 1.02 + 0.04 * uLowMid * motion, 0.042, 48.0, camDist, pxScale, keyDir, uHigh, uBeat, ringsCol, minDepth);

  // Ring 3: Inner equatorial vernier ring
  mat3 basis3 = rotZ(-uTime * 0.28 * motion - uHighMid * 0.45 * motion) * rotY(0.82 + 0.22 * cos(uTime * 0.18 * motion));
  evalArmillaryRing(ro, rd, basis3, 0.66 + 0.03 * uBass * motion, 0.032, 36.0, camDist, pxScale, keyDir, uHigh, uBeat, ringsCol, minDepth);

  // Subtle etched 2D crosshair & outer vernier compass ticks framing the astrolabe
  float r2d = length(uv);
  float theta2d = atan(uv.y, uv.x);
  float dialRim = smoothstep(pxScale * 1.35, 0.0, abs(r2d - 0.44));
  float dialTicks = smoothstep(0.05, 0.01, abs(fract(theta2d * (48.0 / 6.2831853)) - 0.5))
    * smoothstep(0.016, 0.0, abs(r2d - 0.44));
  ringsCol += uColorAccent * (dialRim * 0.16 + dialTicks * (0.26 + 0.28 * uHigh));

  col += ringsCol;

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.38, 0.34, r2d);
  fragColor = vec4(col, 1.0);
}
`;

// Shader 13: Infinite Kaleido-Torus Conduit (Curved Acoustic Tunnel + Chladni-Inspired Ribbed Rings)
export const KALEIDO_TORUS_FRAGMENT_SOURCE = `
// 3D Infinite Kaleido-Torus Conduit — Fluid, sculptural acoustic tunnel with Chladni ribbed rings
vec2 conduitCenter(float z) {
  return vec2(0.42 * sin(z * 0.15) + 0.16 * cos(z * 0.08), 0.30 * cos(z * 0.13));
}

float kaleidoTorusSDF(
  vec3 pos,
  float foldPhase,
  float crestGain,
  float breath,
  out float ribMask,
  out float chladniCrest
) {
  vec2 cc = conduitCenter(pos.z);
  vec2 rel = pos.xy - cc;

  // Calm helical twist along the curved conduit bore
  float twist = pos.z * 0.075 + foldPhase;
  float ct = cos(twist), st = sin(twist);
  vec2 p2 = mat2(ct, -st, st, ct) * rel;

  // 8-fold kaleidoscopic radial symmetry around the tunnel circumference
  float angle = atan(p2.y, p2.x);
  float sector = 6.2831853 / 8.0;
  float folded = abs(mod(angle + sector * 0.5, sector) - sector * 0.5);
  float r = length(p2);

  // Spatially locked Chladni standing-wave relief (constant Z frequency prevents audio phase jitter)
  const float ringFreq = 2.20;
  float nodal = sin(folded * 12.0) * sin(pos.z * ringFreq) - cos(folded * 8.0) * cos(pos.z * ringFreq * 0.5);
  chladniCrest = smoothstep(0.32, 0.0, abs(nodal));

  // Crisp machined concentric brass rib rings sweeping cleanly down the conduit
  float ringWave = abs(fract(pos.z * 0.85) - 0.5);
  float ribDepth = smoothstep(0.14, 0.0, ringWave) * 0.062;
  ribMask = smoothstep(0.10, 0.0, ringWave);

  // Kaleidoscopic faceted torus bore radius breathing softly with bass
  float baseRadius = 0.98 + 0.065 * breath + 0.050 * cos(folded * 8.0);
  float wallRelief = ribDepth + (0.022 + 0.010 * crestGain) * nodal;

  // Signed distance to the interior conduit wall (positive inside bore, 0 on wall)
  return (baseRadius - wallRelief) - r;
}

vec3 calcKaleidoTorusNormal(vec3 pos, float foldPhase, float crestGain, float breath) {
  float m1, m2;
  vec2 e = vec2(0.0022, -0.0022);
  float d1 = kaleidoTorusSDF(pos + e.xyy, foldPhase, crestGain, breath, m1, m2);
  float d2 = kaleidoTorusSDF(pos + e.yyx, foldPhase, crestGain, breath, m1, m2);
  float d3 = kaleidoTorusSDF(pos + e.yxy, foldPhase, crestGain, breath, m1, m2);
  float d4 = kaleidoTorusSDF(pos + e.xxx, foldPhase, crestGain, breath, m1, m2);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0022), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);

  float camZ = uMotionTravel;
  float foldPhase = uMotionPhase * 0.065 + uLowMid * 0.16 * motion;
  float crestGain = clamp(uHighMid, 0.0, 1.0) * motion;
  float breath = uBass * 0.55 * motion;

  vec2 cNow = conduitCenter(camZ);
  vec2 cAhead = conduitCenter(camZ + 2.10);
  vec3 ro = vec3(cNow, camZ);
  vec3 ta = vec3(cAhead, camZ + 2.10);

  // Restrained, fluid camera banking coupled to curve & Shared Motion Conductor roll
  vec2 curveSlope = cAhead - cNow;
  float bank = clamp(-curveSlope.x * 0.18 + uMotionRoll * 0.10, -0.24, 0.24);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));

  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, upVec));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + 1.38 * ww);

  float t = 0.08;
  float ribMask = 0.0;
  float chladniCrest = 0.0;
  bool hit = false;
  vec3 hitPos = vec3(0.0);

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = kaleidoTorusSDF(p, foldPhase, crestGain, breath, ribMask, chladniCrest);
    if (d < MARCH_EPS * (1.0 + t * 0.18)) {
      hit = true;
      hitPos = p;
      gHitDist = d;
      break;
    }
    if (t > 16.0) break;
    t += max(d * 0.78, 0.0020);
  }

  vec3 col = uColorGround;

  if (hit) {
    vec3 geomN = calcKaleidoTorusNormal(hitPos, foldPhase, crestGain, breath);
    vec3 lightPos = vec3(conduitCenter(camZ + 2.8), camZ + 2.8);
    vec3 keyDir = normalize(lightPos - hitPos);

    vec3 baseWall = mix(uColorMid, uColorHighlight, chladniCrest * (0.26 + 0.18 * uHighMid));
    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos,
      t,
      geomN,
      rd,
      keyDir,
      1.0,
      6.6,
      mix(0.064, 0.024, ribMask),
      baseWall,
      mix(0.56, 0.28, ribMask),
      mix(14.0, 28.0, ribMask)
    );
    vec3 n = surf.normal;
    vec3 halfVec = normalize(keyDir - rd);

    float keyDiff = clamp((dot(n, keyDir) + 0.22) / 1.22, 0.0, 1.0);
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.6);
    float spec = pow(max(0.0, dot(n, halfVec)), surf.specPow) * (0.24 + 0.30 * uHigh) * (0.55 + 0.65 * (1.0 - surf.roughness));

    // Calm hypnotic luminous pulse wave drifting smoothly down the Chladni ribbed rings
    float travelWave = pow(0.5 + 0.5 * sin(hitPos.z * 0.65 - uMotionPhase * 1.15), 3.0);
    float ringPulse = ribMask * (0.28 + 0.42 * travelWave * (0.38 + 0.34 * uBeat + 0.24 * uBass));

    vec3 wallMat = mix(uColorGround, surf.albedo, (keyDiff * 0.85 + 0.12) * surf.ao);
    wallMat = mix(wallMat, uColorHighlight, chladniCrest * (0.20 + 0.16 * uHighMid));
    vec3 surface = wallMat
      + uColorHighlight * (ringPulse * 0.46 + rim * (0.32 + 0.26 * uHigh) + spec * 0.62)
      + uColorAccent * (ringPulse * (0.36 + 0.42 * uBeat) + chladniCrest * 0.18 * uHigh)
      + surf.sssGlow * (1.0 - ribMask * 0.65);

    // Deep obsidian depth falloff so the curved conduit sweeps cleanly into shadow
    float fog = exp(-t * 0.185);
    col = mix(uColorGround, surface, fog);
  }

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.38, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 14: Mandelbrot Infinite Dive (Perturbation Theory + Analytic DE Etched-Mineral Relief)
export const MANDELBROT_DIVE_FRAGMENT_SOURCE = `
// Mandelbrot Infinite Dive — Perturbation Theory (224-bit BigInt CPU reference orbit Z_n in uOrbitTex
// paired with GPU highp float32 delta recurrence deltaZ_{n+1} = 2 * Z_n * deltaZ_n + deltaZ_n^2 + dc),
// scale-invariant analytic DE carved obsidian/lapis relief, gold-leaf inlay, dust, and harmonic ribbons.
uniform highp sampler2D uOrbitTex;
uniform highp float uDiveScale;
uniform highp float uDiveAngle;
uniform highp float uDiveMist;
uniform int uOrbitLen;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

highp vec4 fetchRefOrbit(int idx) {
  return texelFetch(uOrbitTex, ivec2(idx & 63, idx >> 6), 0);
}

// Evaluates one deep Mandelbrot landmark view via perturbation around precomputed BigInt orbit Z_n
vec3 evalMandelbrotView(
  highp vec2 uv,
  highp float minDim,
  highp float scale,
  highp float angle,
  vec3 keyDir,
  out float filamentMask
) {
  highp float ca = cos(angle);
  highp float sa = sin(angle);
  highp vec2 rotUv = mat2(ca, -sa, sa, ca) * uv;
  highp float safeScale = clamp(scale, 1e-18, 4.0);
  highp vec2 dc = rotUv * safeScale;

  highp vec2 deltaZ = vec2(0.0);
  highp vec2 dzHat = vec2(0.0);
  highp vec2 escZ = vec2(0.0);
  highp vec2 escDzHat = vec2(0.0);

  highp float escapedAt = -1.0;
  highp float r2 = 0.0;
  highp float orbitMin = 1e6;

  highp vec4 refCurr = fetchRefOrbit(0);
  int limit = min(MAX_ITERS, max(uOrbitLen - 1, 1));

  for (int i = 0; i < MAX_ITERS; i++) {
    if (i >= limit || refCurr.a < 0.5) {
      break;
    }

    highp vec2 refZ = refCurr.xy;
    highp vec2 zCurr = refZ + deltaZ;

    // Scale-normalized analytic derivative: dzHat = scale * dz (stays O(1) at 1px boundaries past 10^17x)
    dzHat = 2.0 * vec2(
      zCurr.x * dzHat.x - zCurr.y * dzHat.y,
      zCurr.x * dzHat.y + zCurr.y * dzHat.x
    ) + vec2(safeScale, 0.0);

    // Perturbation recurrence: delta_{n+1} = 2 * Z_n * delta_n + delta_n^2 + delta_c
    deltaZ = 2.0 * vec2(
      refZ.x * deltaZ.x - refZ.y * deltaZ.y,
      refZ.x * deltaZ.y + refZ.y * deltaZ.x
    ) + vec2(
      deltaZ.x * deltaZ.x - deltaZ.y * deltaZ.y,
      2.0 * deltaZ.x * deltaZ.y
    ) + dc;

    refCurr = fetchRefOrbit(i + 1);
    highp vec2 zNext = refCurr.xy + deltaZ;

    r2 = dot(zNext, zNext);
    orbitMin = min(orbitMin, abs(r2 - 0.65));

    if (r2 > 256.0) {
      escapedAt = float(i);
      escZ = zNext;
      escDzHat = dzHat;
      break;
    }
  }

  // Gentle screen-pixel normalization keeps gold-leaf hairlines ~0.8-1.4 px crisp across DPRs
  highp float pxScale = clamp(minDim / 960.0, 0.88, 1.22);
  vec3 obsidianBase = mix(uColorGround * 0.62, vec3(0.018, 0.024, 0.032), 0.38);

  // Evaluate analytic DE & continuous iteration uniformly across 2x2 pixel quads before branch return
  bool isEscaped = escapedAt >= 0.0;
  highp float rLen = isEscaped ? sqrt(max(r2, 1.0001)) : 2.0;
  highp float logR = log(rLen);
  highp float nu = log(max(logR / log(2.0), 1e-4)) / log(2.0);
  highp float smoothIter = isEscaped ? max(0.0, escapedAt + 1.0 - nu) : float(MAX_ITERS);

  // Overflow-safe Analytic Distance Estimation: dePx = (0.5 * |z| * log(|z|) / |dzHat|) * minDim
  highp float dzMax = isEscaped ? max(abs(escDzHat.x), abs(escDzHat.y)) : 1.0;
  highp float dzHatLen = dzMax > 0.0 ? dzMax * length(escDzHat / dzMax) : 1e-24;
  dzHatLen = max(dzHatLen, 1e-24);
  highp float dePx = isEscaped ? (0.5 * rLen * logR / dzHatLen) * minDim : 0.0;
  highp float logDe = log(1.0 + dePx * 0.32);

  // Sub-pixel density & aliasing measure: suppresses noisy static pepper speckle inside dense
  // spiral clusters so hyper-dense regions render like velvety brushed bronze lacework
  float deFw = fwidth(dePx);
  float iterDensity = smoothstep(46.0, 260.0, smoothIter);
  float crowdFactor = clamp(
    max(
      (deFw - 1.20) * 0.42,
      (1.0 - smoothstep(0.18 * pxScale, 0.95 * pxScale, dePx)) * iterDensity * 0.85
    ),
    0.0,
    1.0
  );
  float laceVelvet = mix(1.0, 0.50, crowdFactor);

  // Interior pockets (or bounded guard fallback): deep smoked obsidian/slate with whisper sheen
  if (!isEscaped) {
    filamentMask = 0.08;
    float microGrain = (hash21(floor(gl_FragCoord.xy * 0.75)) - 0.5) * 0.010;
    float pocketSheen = exp(-orbitMin * 3.4) * 0.055;
    return obsidianBase * (0.86 + microGrain) + mix(uColorGround, uColorMid, 0.42) * pocketSheen;
  }

  // Overflow-proof analytical outward normal rotated back into screen space so conservatory lamp stays locked
  highp vec2 zUnit = escZ / rLen;
  highp vec2 dzUnit = escDzHat / dzHatLen;
  highp vec2 uGrad = vec2(
    zUnit.x * dzUnit.x + zUnit.y * dzUnit.y,
    zUnit.y * dzUnit.x - zUnit.x * dzUnit.y
  );
  highp vec2 screenGrad = vec2(ca * uGrad.x + sa * uGrad.y, -sa * uGrad.x + ca * uGrad.y);

  // Sculpted carved bevel slope (damped in hyper-dense clusters to stop sub-pixel normal flicker)
  float bevelSlope = (0.20 + 0.94 * exp(-dePx * 0.14) * smoothstep(0.0, 0.92 * pxScale, dePx))
    * (1.0 - 0.72 * crowdFactor);
  vec3 normal = normalize(vec3(screenGrad * bevelSlope, 1.0));
  vec3 viewDir = vec3(0.0, 0.0, 1.0);
  vec3 fillDir = normalize(vec3(-0.62, -0.44, 0.65));
  vec3 halfVec = normalize(keyDir + viewDir);

  // Deep smoked obsidian/slate stone modulated strictly around outer carved contours (never flooding basins)
  float nearContour = exp(-max(dePx - 0.4 * pxScale, 0.0) * (0.24 / pxScale));
  vec3 slateBody = mix(obsidianBase, mix(obsidianBase, uColorMid, 0.44), nearContour * 0.42);

  // Recessed darkening inside dense pockets so gold-leaf ridges lift cleanly forward
  float pocketAO = clamp(
    0.28 + 0.72 * smoothstep(0.0, 2.2, logDe) * exp(-max(0.0, smoothIter - 42.0) * 0.0045),
    0.22,
    1.0
  );

  // Three-point relief lighting + Shared Motion Conductor conservatory lamp sweep
  float keyDiff = clamp((dot(normal, keyDir) + 0.24) / 1.24, 0.0, 1.0);
  float fillDiff = max(0.0, dot(normal, fillDir)) * 0.22;
  float satinSpec = pow(max(0.0, dot(normal, halfVec)), 26.0) * (0.34 + 0.56 * uHigh + 0.28 * uHighMid);
  float fresnelRim = pow(1.0 - clamp(normal.z, 0.0, 1.0), 2.0);

  float lampYaw = uMotionRoll * 0.85 + 0.62;
  vec2 lampDir2D = normalize(mix(vec2(cos(lampYaw), sin(lampYaw)), keyDir.xy, 0.45));
  float lampSweep = smoothstep(-0.75, 0.90, dot(uv, lampDir2D));
  float rimResponse = clamp(dot(screenGrad, lampDir2D) * 0.5 + 0.5, 0.0, 1.0);
  float lampReactive = 0.74 + 0.24 * uBass + 0.18 * uMid + 0.16 * uHigh + 0.28 * uBeat;

  // Razor-sharp gleaming hairline antique-gold rim (~0.8-1.4 px) smoothed with derivative AA (deFw)
  float deAa = clamp(deFw * 0.34, 0.0, 0.85 * pxScale);
  float strokePeak = exp(-pow(max(dePx - 0.18 * pxScale, 0.0) / ((0.48 + 0.18 * (deAa / pxScale)) * pxScale), 1.65));
  float strokeCore = smoothstep(0.92 * pxScale + deAa, 0.08 * pxScale, dePx);
  float hairline = clamp(max(strokePeak, strokeCore * 0.92), 0.0, 1.0);
  float bronzeEdge = exp(-dePx * (1.28 / max(pxScale + deAa * 0.35, 0.5))) * smoothstep(0.05 * pxScale, 0.55 * pxScale + deAa * 0.4, dePx);

  // Subtle smooth cool-celadon contour halo radiating softly outward from filaments into the dark field
  float celadonOuter = exp(-max(dePx - 0.55 * pxScale, 0.0) * (0.28 / pxScale))
    * smoothstep(0.35 * pxScale, 1.85 * pxScale, dePx);
  float contourPhase = logDe * 2.1 - smoothIter * 0.08 - uMotionPhase * (0.65 + 0.85 * uEnergy);
  float contourMod = 0.64 + 0.36 * sin(contourPhase);
  vec3 coolCeladon = mix(vec3(0.28, 0.50, 0.52), mix(uColorMid, uColorHighlight, 0.40), 0.38);

  filamentMask = clamp(hairline * 0.94 + bronzeEdge * 0.26, 0.0, 1.0);

  vec3 warmKeyTint = mix(vec3(1.0), uColorHighlight, 0.28);
  vec3 coolFillTint = mix(vec3(0.78, 0.88, 0.96), uColorMid, 0.32);

  vec3 col = slateBody * (0.38 + keyDiff * warmKeyTint * 0.62 + fillDiff * coolFillTint) * (0.55 + 0.45 * pocketAO);

  // Outward radiating cool-celadon contour glow across shadow valleys (breathes with low-mid & energy)
  col += coolCeladon * (celadonOuter * contourMod * (0.18 + 0.26 * uLowMid + 0.16 * uEnergy + 0.12 * pocketAO) * (1.0 - 0.50 * crowdFactor));

  // Gleaming brushed bronze edge & high-contrast antique-gold hairline rim
  vec3 antiqueGold = mix(uColorAccent, vec3(0.95, 0.78, 0.44), 0.34);
  vec3 champagneCrest = mix(uColorHighlight, vec3(1.0, 0.93, 0.76), 0.42);
  float rimGleam = pow(rimResponse, 1.45) * (0.55 + 0.45 * lampSweep) + fresnelRim * 0.45;

  col += antiqueGold * (bronzeEdge * (0.14 + 0.28 * rimGleam + 0.24 * uBeat) * lampReactive * mix(1.0, 0.62, crowdFactor));
  col += uColorHighlight * (satinSpec * (0.36 + 0.48 * hairline) * pocketAO * mix(1.0, 0.58, crowdFactor));

  vec3 ridgeCol = mix(
    antiqueGold * (0.64 + 0.36 * keyDiff),
    champagneCrest * (1.14 + 0.20 * uBeat),
    clamp(rimGleam * 0.68 + satinSpec * 0.52 + uBeat * 0.22, 0.0, 1.0)
  );
  col = mix(col, ridgeCol * lampReactive * laceVelvet, hairline * 0.94);

  // Warm conservatory lamp rim gradient synchronized with motion roll, bass, mid & beat across the fractal
  col += mix(antiqueGold, champagneCrest, 0.35)
    * (lampSweep * (0.020 + 0.048 * uBass + 0.036 * uMid + 0.055 * uBeat) * (0.35 + 0.65 * celadonOuter));

  return col;
}

void main() {
  highp float minDim = min(uResolution.x, uResolution.y);
  highp vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;

  // Sweeping warm raking key light driven by the Shared Motion Conductor
  vec3 keyDir = length(uMotionLightDir) > 0.1
    ? normalize(uMotionLightDir)
    : normalize(vec3(0.62, 0.48, 0.52));

  float filamentMask = 0.0;
  vec3 col = evalMandelbrotView(
    uv,
    minDim,
    uDiveScale,
    uDiveAngle,
    keyDir,
    filamentMask
  );

  // Single-layer optical mist/vignette breath across landmark transitions (zero double-exposure ghosting)
  float mist = clamp(uDiveMist, 0.0, 1.0);
  if (mist > 0.001) {
    float r = length(uv);
    vec3 mistVeil = mix(
      uColorGround * 0.72,
      mix(uColorGround, uColorMid, 0.34),
      exp(-r * 2.15) * 0.48
    );
    float mistBlend = clamp(
      mist + mist * (1.0 - mist) * 0.45 * smoothstep(0.15, 0.95, r),
      0.0,
      1.0
    );
    float breathVignette = 1.0 - 0.38 * mist * smoothstep(0.18, 1.15, r);
    col = mix(col, mistVeil, mistBlend) * breathVignette;
    filamentMask *= (1.0 - mist);
  }

  // Soft heirloom knee shoulder prevents bright spiral filaments from blowing out; encode ridge mask in alpha
  const float diveKnee = 0.64;
  vec3 diveOver = max(col - diveKnee, 0.0);
  col = min(col, diveKnee) + (0.34 * diveOver) / (0.34 + diveOver);
  float edgeGuard = mix(1.0, 0.34, filamentMask);

  fragColor = vec4(col, edgeGuard);
}
`;

// Unified 5-Layer Stage Compositor driven by the Shared Motion Conductor:
// Layer 1 (Field 0.2–0.3x) + Layer 2 (Fractals 1.0x) + Layer 3 (Ribbons 1.1–1.2x elastic/trailing)
// + Layer 4 (Dust 1.35–1.6x brisk foreground with velocity stretch) + Layer 5 (Sweeping Lighting)
export const COMPOSITE_5_LAYER_FRAGMENT_SOURCE = `
uniform sampler2D uTexA;
uniform sampler2D uTexB;
uniform float uCrossfadeMix;
uniform int uMotionMode;
uniform vec2 uMotionRibbonLag;
uniform float uMotionRibbonRoll;
uniform float uMotionZoom;
uniform vec4 uLayerWeights;
uniform float uLightingWeight;
uniform vec3 uParallax;
uniform float uStarfieldOn;

float compHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 compRot(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

// Layer 1 — Field (0.2x–0.3x parallax, heavy & damped): atmospheric gradient, subtle volumetric haze & distant starfield
void evalLayer1Field(vec2 uv, float motion, out vec3 fieldHaze, out vec3 distantStars) {
  vec2 fieldUv = compRot(uv - uMotionCurve * (uParallax.x * 0.45), uMotionRoll * 0.22);
  float r = length(fieldUv);

  // Deep atmospheric gradient + gentle undulating volumetric haze + mid harmonic inner-field warmth
  float hazeWave = 0.5 + 0.5 * sin(fieldUv.x * 2.4 + uMotionPhase * 0.24) * cos(fieldUv.y * 2.1 - uMotionPhase * 0.19);
  float depthHalo = exp(-r * 1.75) * (0.22 + 0.20 * uBass + 0.14 * uEnergy + 0.09 * uMid);
  float roomVeil = smoothstep(1.25, 0.12, r) * (0.08 + 0.08 * hazeWave + 0.06 * uEnergy + 0.05 * uHighMid);
  float fieldWarmth = clamp(0.18 * uLowMid + 0.24 * uHighMid, 0.0, 0.34);
  vec3 fieldBase = mix(uColorGround, uColorMid, 0.55 + 0.35 * hazeWave);
  vec3 fieldWarm = mix(fieldBase, mix(uColorAccent, uColorHighlight, 0.35), fieldWarmth * smoothstep(1.15, 0.15, r));
  fieldHaze = fieldWarm * (depthHalo + roomVeil);

  // Distant multi-plane parallax starfield with subtle dissolving exposure trails (honors Starfield toggle)
  distantStars = vec3(0.0);
  if (uStarfieldOn > 0.5) {
    float starTravel = uMotionTravel * (0.16 + 0.05 * uParallax.x);
    float rField = max(r, 0.001);
    vec2 starFlow;
    if (uMotionMode == 0 || uMotionMode == 1) {
      starFlow = fieldUv / rField;
    } else if (uMotionMode == 2) {
      starFlow = vec2(fieldUv.y, -fieldUv.x) / rField;
    } else {
      starFlow = normalize(vec2(-0.83, 0.55));
    }
    vec2 starPerp = vec2(-starFlow.y, starFlow.x);
    float starTrailBoost = uMotionMode == 4
      ? (0.35 + 0.12 * uBass * motion)
      : (0.75 + (clamp(uMotionVelocity * 0.45, 0.0, 0.75) + 0.22 * uBass) * motion);

    for (int layer = 0; layer < FIELD_STAR_LAYERS; layer++) {
      float fl = float(layer);
      vec2 p;
      float alpha = 1.0;

      if (uMotionMode == 0 || uMotionMode == 1) {
        // Tunnel / Dive: slow distant forward warp anchored to the room
        float zCycle = fract(starTravel * (0.24 + fl * 0.07) + fl * 0.371);
        float depth = mix(5.2, 0.52, zCycle);
        alpha = smoothstep(0.0, 0.22, zCycle) * smoothstep(1.0, 0.78, zCycle);
        p = fieldUv * depth * (3.6 + fl * 1.5) + vec2(fl * 9.31, fl * 5.17);
      } else if (uMotionMode == 2) {
        // Spiral: gentle celestial swirl
        vec2 sw = compRot(fieldUv, uMotionPhase * (0.04 + fl * 0.015) * motion);
        p = sw * (4.4 + fl * 2.2) + vec2(fl * 8.13, -fl * 6.41);
      } else {
        // Orbit / Plate: calm heavy parallax pan
        vec2 drift = vec2(uMotionPhase * 0.018 * (fl + 1.0), -uMotionPhase * 0.012 * (fl + 1.0));
        p = fieldUv * (4.6 + fl * 2.1) + drift + vec2(fl * 11.7, fl * 4.9);
      }

      vec2 cell = floor(p);
      vec2 gv = fract(p) - 0.5;
      float h1 = compHash21(cell + fl * 29.1);
      float h2 = compHash21(cell * 1.61 + fl * 13.7);
      if (h1 > 0.52) {
        vec2 starOff = vec2(h1 - 0.76, h2 - 0.5) * 0.56;
        vec2 delta = gv - starOff;
        float s = dot(delta, starFlow);
        float perp = abs(dot(delta, starPerp));
        float headDist = length(delta);

        float pinpoint = smoothstep(0.040, 0.005, headDist);
        float dustHalo = exp(-headDist * 20.0) * (0.11 + 0.15 * uHigh);

        float tailLen = 0.040 * (1.8 + 1.4 * starTrailBoost);
        float uTail = clamp(-s / max(tailLen, 1e-4), 0.0, 1.0);
        float tailW = mix(0.022, 0.007, uTail);
        float tail = exp(-(perp * perp) / max(tailW * tailW * 0.7, 1e-5))
          * pow(1.0 - uTail, 2.2)
          * smoothstep(0.018, -0.012, s)
          * smoothstep(1.0, 0.80, uTail)
          * 0.34;

        float twinkle = 0.62 + 0.38 * sin(uTime * (1.2 + h2 * 1.8) * motion + h1 * 33.0);
        vec3 tint = mix(uColorHighlight, uColorAccent, smoothstep(0.45, 0.92, h2));
        distantStars += tint * (pinpoint * 0.68 + dustHalo + tail) * twinkle * alpha * (0.58 + 0.34 * uHigh);
      }
    }
    distantStars *= smoothstep(1.38, 0.28, length(uv));
  }
}

// Layer 3 — Ribbons (1.1x–1.2x parallax, elastic/trailing): delicate brass-and-silk arcs banking into curveOffset, rollVel & mid lift
vec3 evalLayer3Ribbons(vec2 uv, float motion) {
  // Trailing lag delta + banking tilt coupled directly to the Motion Conductor & mid harmonic lift
  vec2 lagDelta = (uMotionCurve - uMotionRibbonLag) * (uParallax.y * 0.62);
  float midLean = (uLowMid - uHighMid) * 0.11 * motion;
  float bankTilt = uMotionRibbonRoll * 0.32 + clamp(uMotionRollVel * 0.16, -0.34, 0.34) + midLean;
  vec2 ribUv = compRot(uv - uMotionCurve * (uParallax.y * 0.20) + lagDelta, bankTilt);

  float r = length(ribUv);
  float theta = atan(ribUv.y, ribUv.x);
  vec3 ribbons = vec3(0.0);

  float tFlow = uMotionPhase * 0.34 * motion;
  float lowMod = 0.012 + 0.078 * uLowMid * motion + 0.036 * uBass * motion;
  float highMod = 0.010 + 0.066 * uHighMid * motion + 0.026 * uHigh * motion;
  float bankWarp = clamp(uMotionRollVel * 0.04 + midLean * 0.12, -0.028, 0.028);
  // Broad smooth phase ripple propagated from bass swell across the ribbon chamber
  float bassRipple = sin(r * 9.0 - uMotionPhase * 1.15) * (0.014 * uBass + 0.008 * uBeat) * motion;

  // Arc 1: Inner fine brass harmonic filament
  float r1 = 0.26 + 0.042 * uBass * motion + 0.018 * uBeat * motion + bassRipple
    + lowMod * sin(2.0 * theta + tFlow * 1.1)
    + highMod * 0.42 * cos(5.0 * theta - tFlow * 1.55)
    + bankWarp * sin(theta);
  float d1 = abs(r - r1);
  float arcFade1 = 0.38 + 0.62 * smoothstep(-0.35, 0.85, sin(theta - tFlow * 0.62));
  float core1 = smoothstep(0.0042, 0.0006, d1);
  float veil1 = exp(-d1 * 56.0) * (0.09 + 0.19 * uLowMid + 0.18 * uBeat);
  ribbons += mix(uColorAccent, uColorHighlight, 0.35) * (core1 * (0.28 + 0.18 * uBeat) + veil1) * arcFade1;

  // Arc 2: Mid silk-vellum harmonic wave
  float r2 = 0.37 + 0.042 * uMid * motion + bassRipple * 0.85
    + highMod * sin(3.0 * theta - tFlow * 0.88 + 1.1)
    + lowMod * 0.46 * sin(6.0 * theta + tFlow * 1.28)
    - bankWarp * cos(theta);
  float d2 = abs(r - r2);
  float arcFade2 = 0.30 + 0.70 * smoothstep(-0.25, 0.90, cos(theta + tFlow * 0.46));
  float core2 = smoothstep(0.0046, 0.0007, d2);
  float veil2 = exp(-d2 * 44.0) * (0.07 + 0.18 * uHighMid + 0.12 * uEnergy);
  ribbons += mix(uColorHighlight, uColorAccent, 0.45) * (core2 * (0.22 + 0.16 * uEnergy) + veil2) * arcFade2;

  // Arc 3: Outer whisper glass-and-brass halo
  float r3 = 0.48 + 0.030 * uEnergy * motion + bassRipple * 0.65
    + (lowMod * 0.56 + highMod * 0.56) * cos(4.0 * theta + tFlow * 0.68 - 0.6);
  float d3 = abs(r - r3);
  float arcFade3 = 0.26 + 0.74 * smoothstep(-0.20, 0.85, sin(theta * 2.0 - tFlow * 0.50));
  float core3 = smoothstep(0.0034, 0.0005, d3);
  float veil3 = exp(-d3 * 58.0) * (0.05 + 0.16 * uHigh + 0.10 * uBeat);
  ribbons += uColorHighlight * (core3 * (0.16 + 0.14 * uHigh) + veil3) * arcFade3;

  float radialMask = smoothstep(0.10, 0.20, r) * smoothstep(0.76, 0.44, r);
  return ribbons * radialMask;
}

// Layer 4 — Dust (1.35x–1.6x parallax, brisk foreground): motes with delicate dissolving velocity trails aligned to motion vector
vec3 evalLayer4Dust(vec2 uv, float motion) {
  vec3 dust = vec3(0.0);
  float trebleScale = uMotionMode == 4 ? 0.25 : 1.0;
  vec2 trebleDrift = vec2(cos(uMotionPhase * 0.9), sin(uMotionPhase * 0.7)) * (0.012 * uHigh * motion * trebleScale);
  vec2 shiftedUv = compRot(uv - uMotionCurve * (uParallax.z * 0.30) + trebleDrift, uMotionRoll * 0.45);
  float rShift = max(length(shiftedUv), 0.001);

  // Local kinetic flow unit vector matching the active motion mode's true screen-space travel
  vec2 flowDir;
  if (uMotionMode == 0 || uMotionMode == 1) {
    flowDir = shiftedUv / rShift;
  } else if (uMotionMode == 2) {
    flowDir = vec2(shiftedUv.y, -shiftedUv.x) / rShift;
  } else {
    flowDir = normalize(vec2(-0.86, 0.50) - uMotionCurve * 0.25);
  }
  vec2 perpDir = vec2(-flowDir.y, flowDir.x);

  // Subtle exposure-blur tail length extended softly by bass swell (kept especially restrained & clean on Chladni Plate mode 4)
  float tailFactor = uMotionMode == 4
    ? (1.75 + 0.22 * uBass * motion)
    : (2.75 + (clamp(uMotionVelocity * 1.85, 0.0, 2.25) + 0.65 * uBass) * motion);

  for (int layer = 0; layer < DUST_LAYERS; layer++) {
    float fl = float(layer);
    float depth = 1.0 + fl * 0.65;
    vec2 p;
    float alpha = 1.0;

    if (uMotionMode == 0 || uMotionMode == 1) {
      // Tunnel / Dive: brisk forward Z-depth planes rushing toward viewer
      float zCycle = fract(uMotionTravel * (0.20 + fl * 0.06) * (uParallax.z * 0.65) + fl * 0.337);
      float zScale = mix(5.8, 1.35, zCycle);
      alpha = smoothstep(0.0, 0.24, zCycle) * smoothstep(1.0, 0.72, zCycle);
      p = shiftedUv * zScale + vec2(fl * 4.13, -fl * 3.71);
    } else if (uMotionMode == 2) {
      // Spiral: rotating multi-depth vortex dust
      vec2 sp = compRot(shiftedUv, uMotionPhase * (0.11 + fl * 0.03) * motion);
      p = sp * (4.4 + fl * 3.2) + vec2(fl * 3.17, fl * 5.29);
    } else {
      // Orbit / Plate: brisk lateral foreground drift coupled to motion travel
      float gridScale = 4.6 + fl * 3.4;
      vec2 drift = vec2(
        uMotionTravel * (0.12 * uParallax.z / depth) + fl * 1.37,
        -uMotionTravel * (0.07 * uParallax.z / depth) - fl * 2.13
      );
      p = shiftedUv * gridScale * (1.0 - 0.04 * uBass * motion / depth) + drift;
    }

    vec2 id = floor(p);
    vec2 gv = fract(p) - 0.5;
    float h1 = compHash21(id + fl * 19.31);
    float h2 = compHash21(id * 1.37 + fl * 41.7);

    if (h1 > 0.58) {
      vec2 motePos = vec2(
        (h1 - 0.79) * 1.05 + 0.055 * sin(uMotionPhase * 0.55 + h2 * 6.2831),
        (h2 - 0.5) * 0.52 + 0.055 * cos(uMotionPhase * 0.48 + h1 * 6.2831)
      );
      vec2 delta = gv - motePos;
      float s = dot(delta, flowDir);
      float perp = abs(dot(delta, perpDir));
      float headDist = length(delta);

      // Tiny luminous core + whisper-thin dissolving exposure trail behind direction of travel
      float coreR = mix(0.024, 0.050, fract(h1 * 17.3)) / (0.85 + fl * 0.2);
      float core = smoothstep(coreR, coreR * 0.16, headDist);
      float glint = smoothstep(coreR * 0.52, 0.0, headDist) * (0.28 + 0.58 * uHigh * trebleScale);

      float tailLen = coreR * tailFactor;
      float uTail = clamp(-s / max(tailLen, 1e-4), 0.0, 1.0);
      float tailWidth = coreR * mix(0.68, 0.20, uTail);
      float crossProfile = exp(-(perp * perp) / max(tailWidth * tailWidth * 0.65, 1e-5));
      float behindMask = smoothstep(coreR * 0.36, -coreR * 0.18, s);
      float tailDissolve = pow(1.0 - uTail, 2.2) * exp(-uTail * 1.4) * smoothstep(1.0, 0.80, uTail) * behindMask;
      float trail = crossProfile * tailDissolve * (0.34 + 0.22 * uEnergy + 0.12 * uBass * trebleScale);

      float twinkle = 0.58 + 0.42 * sin(uTime * (0.95 + h2 * 1.35) * motion + h1 * 25.0);
      float intensity = (core * 0.72 + glint * 0.45 + trail) * twinkle * alpha * (0.09 + 0.17 * uHigh * trebleScale + 0.06 * uEnergy) / depth;
      vec3 tint = mix(uColorHighlight, uColorAccent, fract(h2 * 13.7));
      dust += tint * intensity;
    }
  }
  return dust;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;
  float motion = (1.0 - uReducedMotion * 0.55);

  // Layer 2 — Fractals (1.0x locked master path, with smooth 450ms preset crossfade)
  vec4 heroSample = texture(uTexA, vUv);
  if (uCrossfadeMix > 0.001) {
    vec4 heroB = texture(uTexB, vUv);
    heroSample = mix(heroSample, heroB, uCrossfadeMix);
  }
  vec3 col = heroSample.rgb * uLayerWeights.y;
  float edgeGuard = clamp(heroSample.a, 0.28, 1.0);
  float ridgePresence = clamp((1.0 - edgeGuard) / 0.66, 0.0, 1.0);
  float heroLuma = dot(col, vec3(0.299, 0.587, 0.114));

  // Layer 1 — Field (0.2x–0.3x parallax): atmospheric haze sits in deep shadow pockets; stars screen-blend cleanly
  if (uLayerWeights.x > 0.005 || uStarfieldOn > 0.5) {
    vec3 fieldHaze, distantStars;
    evalLayer1Field(uv, motion, fieldHaze, distantStars);
    float shadowPocket = exp(-heroLuma * 4.4);
    col += fieldHaze * shadowPocket * uLayerWeights.x;
    if (uStarfieldOn > 0.5) {
      vec3 starLayer = distantStars * (0.65 + 0.35 * uLayerWeights.x);
      // Soft screen blend keeps foreground ridges crisp without clipping highlights
      col = col + starLayer * (1.0 - clamp(col, 0.0, 1.0));
    }
  }

  // Layer 3 — Ribbons (1.1x–1.2x parallax, elastic/trailing)
  if (uLayerWeights.z > 0.005) {
    vec3 ribbons = evalLayer3Ribbons(uv, motion) * uLayerWeights.z;
    if (uMotionMode == 1) {
      // Depth-coupled weave in Mandelbrot Dive: rich in dark valleys, soft screen-kiss across ridges
      float shadowValley = exp(-heroLuma * 3.0);
      float ribbonWeave = mix(0.28, 1.0, shadowValley * (1.0 - ridgePresence * 0.52));
      col += ribbons * (1.0 - clamp(col * 0.72, 0.0, 0.85)) * ribbonWeave;
    } else {
      col += ribbons * edgeGuard;
    }
  }

  // Layer 4 — Dust (1.35x–1.6x brisk foreground parallax with velocity stretch & treble glint)
  if (uLayerWeights.w > 0.005) {
    vec3 dust = evalLayer4Dust(uv, motion) * uLayerWeights.w;
    if (uMotionMode == 1) {
      // Foreground motes glide cleanly in front of both dark islands and gold-leaf ridges
      col += dust * (1.0 - clamp(col * 0.18, 0.0, 0.36));
    } else {
      col += dust * edgeGuard;
    }
  }

  // Layer 5 — Lighting (reactive envelope sweeping with curveOffset, roll, bass warmth & treble edge glints)
  if (uLightingWeight > 0.005) {
    vec3 keyDir = length(uMotionLightDir) > 0.1
      ? normalize(uMotionLightDir)
      : normalize(vec3(0.62, 0.48, 0.52));

    // Sweeping raking key sheen across the viewport + bass warm nudge onto fractal ridges
    float keySweep = clamp(dot(uv, keyDir.xy) * 0.65 + 0.45, 0.0, 1.0);
    float crowdHighlightDamp = 1.0 - smoothstep(0.55, 1.05, heroLuma) * 0.62;
    float rakingWash = pow(keySweep, 2.2) * (0.034 + 0.052 * uHigh + 0.044 * uBass + 0.044 * uBeat)
      * (1.0 - smoothstep(0.68, 1.15, heroLuma) * 0.42);
    vec3 warmBassTint = mix(uColorHighlight, uColorAccent, clamp(0.32 + 0.38 * uBass, 0.0, 0.72));
    col += warmBassTint
      * (rakingWash * uLightingWeight * (0.45 + 0.55 * heroLuma + 0.42 * ridgePresence));

    // Restrained treble specular edge glint kissing illuminated fractal ridges (damped on bright clusters)
    float trebleGlint = pow(keySweep, 3.6) * (0.038 * uHigh * motion)
      * (0.26 + 0.62 * ridgePresence + 0.28 * heroLuma) * crowdHighlightDamp;
    col += uColorHighlight * (trebleGlint * uLightingWeight);

    // Soft directional Fresnel rim glow along screen periphery catching beat & treble
    float edgeDist = length(uv - uMotionCurve * 0.12);
    float rimBand = smoothstep(0.32, 0.88, edgeDist) * smoothstep(1.36, 0.72, edgeDist);
    float rimDir = 0.45 + 0.55 * keySweep;
    col += mix(uColorAccent, uColorHighlight, 0.45 - 0.18 * uBass) * (rimBand * rimDir * (0.032 + 0.058 * uHigh + 0.075 * uBeat) * uLightingWeight);

    // Gentle volumetric depth fog anchored at the active motion vanishing point
    float vpGlow = exp(-length(uv - uMotionCurve * 0.28) * 2.3) * (0.030 + 0.068 * uBass + 0.052 * uEnergy);
    col += mix(uColorMid, uColorHighlight, 0.38) * (vpGlow * uLightingWeight * exp(-heroLuma * 2.2));

    // Curve-coupled optical vignette framing the chamber
    float vignette = mix(1.0, smoothstep(1.48, 0.40, edgeDist), 0.34 * uLightingWeight);
    col *= vignette;
  }

  // Soft-knee highlight compression preserves dark/midtone mood while keeping dense luminous peaks under 1.0
  const float compKnee = 0.74;
  vec3 compOver = max(col - compKnee, 0.0);
  col = min(col, compKnee) + (0.26 * compOver) / (0.26 + compOver);
  col = col / (1.0 + col * 0.06);
  fragColor = vec4(col, 1.0);
}
`;

export function getComposite5LayerFragmentSource(tier: QualityTier): string {
  const defines =
    tier === 'crisp'
      ? '#define FIELD_STAR_LAYERS 3\n#define DUST_LAYERS 3\n'
      : tier === 'light'
        ? '#define FIELD_STAR_LAYERS 2\n#define DUST_LAYERS 2\n'
        : '#define FIELD_STAR_LAYERS 3\n#define DUST_LAYERS 3\n';
  return `#version 300 es\n${defines}${COMMON_UNIFORMS_HEADER}\n${COMPOSITE_5_LAYER_FRAGMENT_SOURCE}`;
}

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

  const use3dPatina =
    shaderId === 'mandelbulb' ||
    shaderId === 'menger' ||
    shaderId === 'kaliset' ||
    shaderId === 'mandelbox' ||
    shaderId === 'kifs-cathedral' ||
    shaderId === 'apollonian-spheres' ||
    shaderId === 'gyroid-tunnel' ||
    shaderId === 'schwarz-p-tunnel' ||
    shaderId === 'kaleido-torus';
  const patinaHeader = use3dPatina ? `${RESONANCE_SURFACE_PATINA_GLSL}\n` : '';

  return `#version 300 es\n${qualityDefines}${COMMON_UNIFORMS_HEADER}\n${patinaHeader}${body}`;
}
