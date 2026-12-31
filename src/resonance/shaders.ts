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
uniform float uMotionFov;
uniform float uMotionGeoBloom;
uniform float uMotionLightBurst;
uniform float uMotionSparkle;
uniform float uMotionTension;
uniform float uMotionExposure;
uniform float uMotionVignettePull;

float motionFovScale() {
  return (uMotionFov > 0.05) ? clamp(uMotionFov, 0.84, 1.24) : 1.0;
}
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

    case 'mycelial-canopy':
      return tier === 'crisp'
        ? '#define MAX_STEPS 82\n#define MARCH_EPS 0.0018\n'
        : tier === 'light'
          ? '#define MAX_STEPS 38\n#define MARCH_EPS 0.0044\n'
          : '#define MAX_STEPS 58\n#define MARCH_EPS 0.0026\n';

    case 'honmoon-arena':
      return tier === 'crisp'
        ? '#define HONMOON_DETAIL 1.0\n#define HONMOON_RINGS 4\n'
        : tier === 'light'
          ? '#define HONMOON_DETAIL 0.72\n#define HONMOON_RINGS 3\n'
          : '#define HONMOON_DETAIL 0.90\n#define HONMOON_RINGS 4\n';

    case 'luthiers-grain':
      return tier === 'crisp'
        ? '#define GRAIN_OCTAVES 3\n'
        : tier === 'light'
          ? '#define GRAIN_OCTAVES 2\n'
          : '#define GRAIN_OCTAVES 3\n';

    case 'quiet-hours':
      return tier === 'crisp'
        ? '#define MAX_STEPS 80\n#define MARCH_EPS 0.0018\n'
        : tier === 'light'
          ? '#define MAX_STEPS 38\n#define MARCH_EPS 0.0044\n'
          : '#define MAX_STEPS 58\n#define MARCH_EPS 0.0026\n';

    case 'mizan':
      return tier === 'crisp'
        ? '#define MAX_STEPS 80\n#define MARCH_EPS 0.0018\n'
        : tier === 'light'
          ? '#define MAX_STEPS 38\n#define MARCH_EPS 0.0044\n'
          : '#define MAX_STEPS 58\n#define MARCH_EPS 0.0026\n';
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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.6 * motionFovScale()) * ww);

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
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.05, 1.4 * motionFovScale()));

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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.55 * motionFovScale()) * ww);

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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.65 * motionFovScale()) * ww);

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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.52 * motionFovScale()) * ww);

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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.55 * motionFovScale()) * fwd);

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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.38 * motionFovScale()) * ww);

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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.42 * motionFovScale()) * ww);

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
  vec3 rd = normalize(vec3(uv, -1.55 * motionFovScale()));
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
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.38 * motionFovScale()) * ww);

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

// Shader 15: Mycelial Canopy (Antique Mycology Botanical 3D SDF: Ivory Gill Vaults + KIFS Budding + Backlit SSS)
export const MYCELIAL_CANOPY_FRAGMENT_SOURCE = `
// 3D Raymarched Mycelial Canopy — Monumental botanical mushroom-cap fractals with radial gill pleats & KIFS budding
float mycHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float mycSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

float mycFloorY(vec2 xz) {
  float swell = 0.16 * sin(xz.x * 0.62 + xz.y * 0.38)
    + 0.11 * cos(xz.y * 0.74 - xz.x * 0.52)
    + 0.04 * sin(xz.x * 1.9 - xz.y * 1.7);
  float hyphalRoot = pow(0.5 + 0.5 * sin(xz.x * 2.3 + cos(xz.y * 1.8)), 3.0) * 0.035;
  return -1.48 + swell + hyphalRoot;
}

// Compact 2-level KIFS mini-cap budding cluster SDF around stems & cap rims
float mycBuddingMiniCap(vec3 bp, float sScale) {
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
  return mycSmin(dCap, dStem, 0.025) / sScale;
}

// Evaluates a single mushroom-cap fractal unit in local floor-anchored cell space
float mycSingleMushroom(
  vec3 p,
  vec2 cellCenter,
  vec2 cellId,
  float bassBreath,
  out vec4 matMasks
) {
  // matMasks: x=capTop, y=gills, z=stem, w=capThicknessDist
  matMasks = vec4(0.0, 0.0, 0.0, 1.0);
  float h1 = mycHash21(cellId);
  float h2 = mycHash21(cellId * 1.73 + vec2(11.3, 5.7));

  float H = mix(1.98, 2.74, h1);
  float R = mix(1.06, 1.44, h2) * (1.0 + 0.095 * bassBreath);
  float baseFloor = mycFloorY(cellCenter);
  vec3 m = vec3(p.x - cellCenter.x, p.y - baseFloor, p.z - cellCenter.y);

  // Fast cylindrical bounding volume early-out in open air (keeps ANGLE/D3D11 marches brisk)
  float xzDist = length(m.xz);
  float cylBound = max(xzDist - (R + 0.32), abs(m.y - H * 0.52) - (H * 0.62 + 0.35));
  if (cylBound > 0.32) {
    return cylBound * 0.92;
  }

  vec2 leanDir = vec2(cos(h1 * 6.28318), sin(h1 * 6.28318)) * mix(0.07, 0.24, h2);
  vec2 topOffset = leanDir * (sin(2.5) * 0.65 + 0.35);

  // Fibrous twisted curved stipe (stem)
  float u = clamp(m.y / H, 0.0, 1.0);
  vec2 spine = leanDir * (sin(u * 2.5) * 0.65 + u * u * 0.35);
  vec2 stemRel = m.xz - spine;
  float stemR = 0.145 + 0.115 * pow(1.0 - u, 2.3) + 0.045 * pow(u, 3.0);
  float stemPhi = atan(stemRel.y, stemRel.x) + m.y * (1.35 * (h1 - 0.5));
  float stemFlute = 0.008 * cos(stemPhi * 14.0);
  float dStemRad = length(stemRel) - (stemR + stemFlute);
  float dStem = max(dStemRad, max(-m.y - 0.18, m.y - (H + 0.06)));

  // Smooth domed hyperbolic/parabolic cap + underside cathedral vault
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

  // Fine radial sinusoidal gill pleats & intermediate lamellulae underneath cap
  float gillPhi = atan(c.z, c.x) + h2 * 6.28318;
  float primaryGill = 0.5 + 0.5 * cos(gillPhi * 36.0 + 0.28 * sin(gillPhi * 6.0));
  float secondaryGill = 0.5 + 0.5 * cos(gillPhi * 72.0);
  float gillPattern = mix(primaryGill, max(primaryGill, secondaryGill * 0.78), smoothstep(0.36, 0.74, rn));
  float underZone = smoothstep(midY + 0.025, underY + 0.02, c.y)
    * smoothstep(0.14, 0.28, rn)
    * smoothstep(1.03, 0.90, rn);
  float gillRelief = underZone * gillPattern * (0.046 + 0.018 * bassBreath);
  float dCap = (dCapShell - gillRelief) * 0.72;

  // Recursive 2-level KIFS scale-folded budding mini-caps along stem collar & cap rim
  float dBuds = 1e4;
  if (cylBound < 0.22) {
    // 6-fold radial stem-base budding cluster + second scale-folded octave
    const float sectorA = 6.2831853 / 6.0;
    float aStem = atan(m.z, m.x);
    float rStemBud = length(m.xz);
    float aFold = abs(mod(aStem + sectorA * 0.5, sectorA) - sectorA * 0.5);
    vec3 budLocal1 = vec3(rStemBud * cos(aFold) - 0.30, m.y - 0.42, rStemBud * sin(aFold));
    float dBud1 = mycBuddingMiniCap(budLocal1, 1.35);
    vec3 budLocal2 = vec3(abs(budLocal1.x) - 0.16, budLocal1.y - 0.10, abs(budLocal1.z) - 0.09);
    float dBud2 = mycBuddingMiniCap(budLocal2, 2.55);
    dBuds = min(dBud1, dBud2);

    // 10-fold cap-rim budding shelf clinging along the upper brim
    const float sectorRim = 6.2831853 / 10.0;
    float aRim = atan(c.z, c.x) + h1 * 3.14159;
    float aRimFold = abs(mod(aRim + sectorRim * 0.5, sectorRim) - sectorRim * 0.5);
    vec3 rimLocal = vec3(rc * cos(aRimFold) - R * 0.94, c.y - underY - 0.04, rc * sin(aRimFold));
    dBuds = min(dBuds, mycBuddingMiniCap(rimLocal, 1.95));
  }

  float dCapStem = mycSmin(dCap, dStem, 0.085);
  float dUnit = mycSmin(dCapStem, dBuds, 0.042);

  // Semantic masks for ivory gills, smoked amber cap dome, fibrous stem, and thin backlit gill transmittance
  float isCapTop = smoothstep(0.05, -0.02, abs(c.y - domeY)) * step(dCap - 0.04, dStem);
  float isGill = underZone * smoothstep(0.06, 0.0, dCap - dUnit);
  float isStem = smoothstep(0.04, -0.02, dStem - dCap);
  float topThick = max(domeY - c.y, 0.0);
  matMasks = vec4(isCapTop, isGill, isStem, topThick);

  return dUnit;
}

float mycelialCanopySDF(
  vec3 p,
  float bassBreath,
  out vec4 outMasks,
  out float outFloorMask
) {
  const vec2 S = vec2(4.4, 4.4);
  vec2 idA = floor(p.xz / S + 0.5);
  vec2 centerA = idA * S;

  vec2 idB = floor(p.xz / S) + 0.5;
  vec2 centerB = idB * S;

  vec4 masksA, masksB;
  float dA = mycSingleMushroom(p, centerA, idA, bassBreath, masksA);
  float dB = mycSingleMushroom(p, centerB, idB, bassBreath, masksB);

  float dFungi = mycSmin(dA, dB, 0.14);
  outMasks = dA < dB ? masksA : masksB;

  float dFloor = (p.y - mycFloorY(p.xz)) * 0.85;
  float dTotal = mycSmin(dFungi, dFloor, 0.24);
  outFloorMask = smoothstep(0.18, -0.05, dFloor - dFungi);
  return dTotal;
}

vec3 calcMycelialNormal(vec3 p, float bassBreath) {
  vec4 m;
  float fm;
  vec2 e = vec2(0.0024, -0.0024);
  float d1 = mycelialCanopySDF(p + e.xyy, bassBreath, m, fm);
  float d2 = mycelialCanopySDF(p + e.yyx, bassBreath, m, fm);
  float d3 = mycelialCanopySDF(p + e.yxy, bassBreath, m, fm);
  float d4 = mycelialCanopySDF(p + e.xxx, bassBreath, m, fm);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0024), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);
  float bassBreath = uBass * 0.62 * motion + uBeat * 0.18 * motion;

  // Unhurried forest cathedral camera gliding beneath & between glowing ivory gill vaults
  float camZ = uMotionTravel * 1.15;
  float camX = 0.52 * sin(camZ * 0.22) + uMotionCurve.x * 0.58;
  float floorCam = mycFloorY(vec2(camX, camZ));
  float camY = floorCam + 0.64 + 0.12 * sin(uMotionPhase * 0.30);
  vec3 ro = vec3(camX, camY, camZ);

  // Gentle SDF collision cushion keeps camera gliding cleanly past stipes & low caps
  vec4 cushionM;
  float cushionF;
  float dCam = mycelialCanopySDF(ro, bassBreath, cushionM, cushionF);
  if (dCam < 0.36) {
    float dx = mycelialCanopySDF(ro + vec3(0.04, 0.0, 0.0), bassBreath, cushionM, cushionF)
      - mycelialCanopySDF(ro - vec3(0.04, 0.0, 0.0), bassBreath, cushionM, cushionF);
    float dz = mycelialCanopySDF(ro + vec3(0.0, 0.0, 0.04), bassBreath, cushionM, cushionF)
      - mycelialCanopySDF(ro - vec3(0.0, 0.0, 0.04), bassBreath, cushionM, cushionF);
    vec2 pushDir = normalize(vec2(dx, dz) + vec2(1e-4, 0.0));
    ro.xz += pushDir * (0.38 - dCam);
  }

  float aheadZ = camZ + 2.4;
  float aheadX = 0.52 * sin(aheadZ * 0.22) + uMotionCurve.x * 0.45;
  float lookY = ro.y + 0.44 + 0.10 * cos(uMotionPhase * 0.26) + uMotionCurve.y * 0.22;
  vec3 ta = vec3(aheadX, lookY, aheadZ);

  float bank = clamp(uMotionRoll * 0.14 - (aheadX - ro.x) * 0.05, -0.18, 0.18);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, upVec));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.38 * motionFovScale()) * ww);

  float t = 0.08;
  bool hit = false;
  vec3 hitPos = vec3(0.0);
  vec4 masks = vec4(0.0);
  float floorMask = 0.0;

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = mycelialCanopySDF(p, bassBreath, masks, floorMask);
    if (d < MARCH_EPS * (1.0 + t * 0.18)) {
      hit = true;
      hitPos = p;
      gHitDist = d;
      break;
    }
    if (t > 17.0) break;
    t += max(d * 0.80, 0.0022);
  }

  // Deep mossy obsidian night forest background haze
  vec3 nightMoss = mix(uColorGround, mix(uColorGround, vec3(0.025, 0.044, 0.032), 0.45), 0.52);
  vec3 canopyTopGlow = mix(uColorMid * 0.35, uColorAccent * 0.18, clamp(rd.y * 0.8 + 0.2, 0.0, 1.0));
  vec3 col = mix(nightMoss, canopyTopGlow, smoothstep(-0.15, 0.72, rd.y) * 0.42);

  if (hit) {
    vec3 geomN = calcMycelialNormal(hitPos, bassBreath);
    vec3 keyDir = length(uMotionLightDir) > 0.1
      ? normalize(vec3(uMotionLightDir.x * 0.65, abs(uMotionLightDir.y) * 0.72 + 0.36, uMotionLightDir.z * 0.65))
      : normalize(vec3(0.45, 0.82, 0.36));

    // Botanical mineral material zoning: carved ivory gills, smoked amber domes, mossy obsidian floor, fibrous stipes
    vec3 smokedAmber = mix(uColorMid, vec3(0.44, 0.28, 0.14), 0.34);
    vec3 carvedIvory = mix(uColorHighlight, vec3(0.92, 0.87, 0.76), 0.38);
    vec3 mossyFloor = mix(uColorGround * 1.15, mix(uColorMid, vec3(0.10, 0.18, 0.12), 0.42), 0.36);
    vec3 fibrousStipe = mix(uColorMid * 0.78, carvedIvory * 0.72, 0.45);

    vec3 baseAlbedo = smokedAmber;
    baseAlbedo = mix(baseAlbedo, carvedIvory, clamp(masks.y, 0.0, 1.0));
    baseAlbedo = mix(baseAlbedo, fibrousStipe, clamp(masks.z * (1.0 - masks.y), 0.0, 1.0));
    baseAlbedo = mix(baseAlbedo, mossyFloor, clamp(floorMask, 0.0, 1.0));

    // Fibrous longitudinal stipe grain & velvety porous cap tooth via texScale/bumpStrength
    float texScale = mix(8.6, 13.5, clamp(masks.y + masks.z * 0.5, 0.0, 1.0));
    float bumpAmp = mix(0.068, 0.044, masks.y);
    float baseRough = mix(0.74, 0.52, masks.y * 0.75 + masks.x * 0.25);

    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos,
      t,
      geomN,
      rd,
      keyDir,
      1.0,
      texScale,
      bumpAmp,
      baseAlbedo,
      baseRough,
      mix(10.0, 22.0, masks.y)
    );
    vec3 n = surf.normal;

    float rawDiff = dot(n, keyDir);
    float wrapDiff = clamp((rawDiff + 0.28) / 1.28, 0.0, 1.0);
    float coolSkyFill = clamp(0.5 - 0.5 * n.y, 0.0, 1.0) * 0.24;
    vec3 halfVec = normalize(keyDir - rd);
    float spec = pow(max(0.0, dot(n, halfVec)), surf.specPow)
      * (0.16 + 0.22 * uHigh)
      * (1.0 - surf.roughness * 0.45);
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);

    // Warm backlit gill translucency: raking top light transmitting softly downward through thin ivory gill pleats
    float capThinness = exp(-max(masks.w, 0.0) * 5.2);
    float upwardLook = smoothstep(-0.18, 0.68, dot(rd, keyDir) * 0.55 + rd.y * 0.65);
    float gillTrans = masks.y * capThinness * (0.38 + 0.62 * upwardLook) * (0.58 + 0.36 * uBass + 0.28 * uBeat);
    vec3 amberSubsurface = mix(uColorAccent, vec3(0.96, 0.68, 0.30), 0.42);

    vec3 lit = mix(uColorGround, surf.albedo, (wrapDiff * 0.82 + 0.14) * surf.ao);
    lit += mix(uColorMid, vec3(0.14, 0.26, 0.22), 0.45) * coolSkyFill * surf.ao;
    lit += amberSubsurface * (gillTrans * 0.54 + rim * masks.y * 0.26) + surf.sssGlow * (0.75 + 0.65 * masks.y);
    lit += uColorHighlight * (spec * 0.55 + rim * (0.18 + 0.22 * uHigh) * (1.0 - floorMask * 0.6));
    lit += uColorAccent * (pow(rim, 2.2) * (0.12 + 0.28 * uBeat) * (0.35 + 0.65 * masks.y));

    float fog = exp(-t * 0.145);
    col = mix(nightMoss, lit, fog);
  }

  col = col / (1.0 + col * 0.18);
  col *= smoothstep(1.38, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 16: Honmoon Arena (2D Analytical Cymatic Seal + Faceted Prism Blades with 4-tap RGSS + fwidth AA)
export const HONMOON_ARENA_FRAGMENT_SOURCE = `
${RESONANCE_2D_SOFT_KNEE_GLSL}
// Harmonized mother-of-pearl spectrum (soft rose-pink, ice blue, pale jade, warm champagne-gold — never garish RGB)
vec3 honmoonPearlSpectrum(float t) {
  vec3 a = vec3(0.82, 0.82, 0.84);
  vec3 b = vec3(0.14, 0.09, 0.13);
  vec3 d = vec3(0.02, 0.32, 0.56);
  return clamp(a + b * cos(6.2831853 * (t + d)), 0.0, 1.0);
}

vec3 evalHonmoonSeal(
  vec2 uv,
  float px,
  float motion,
  float breathe,
  float foldAngle,
  float chorusMix,
  float bassDrop,
  out float filamentMask
) {
  vec2 p = uv - uMotionCurve * 0.07;
  float r = length(p);
  float theta = atan(p.y, p.x);

  // 8-fold Honmoon angular symmetry fold for faceted spirit-blade & prism architecture
  const float sector = 3.14159265 / 4.0;
  float rotTheta = theta - foldAngle;
  float af = abs(mod(rotTheta + sector * 0.5, sector) - sector * 0.5);
  float sectorAlt = sign(sin(rotTheta * 4.0));
  vec2 fp = vec2(r * cos(af), r * sin(af));

  // Scale-coupled Chladni-style nodal cymatic rings (fwidth AA keeps concentric wave lines razor-sharp)
  float rScaled = r * (2.85 - 0.14 * uBass * motion);
  float nMode = 3.0 + 1.25 * uBass * motion + 0.18 * sin(uMotionPhase * 0.35);
  float mMode = 4.0 + floor(0.5 + 1.5 * uMid * motion) * 2.0;
  float cymaticWave = cos(nMode * rScaled * 3.14159265 - breathe) * cos(mMode * af)
    - 0.72 * cos(mMode * rScaled * 1.5707963 + breathe * 0.5) * cos(nMode * af * 2.0);
  float cymFw = max(fwidth(cymaticWave), 0.012);
  float cymWidth = max(0.055 - 0.016 * uHigh, cymFw * 1.35);
  float cymaticLine = smoothstep(cymWidth + cymFw * 0.55, max(0.0, cymWidth * 0.15), abs(cymaticWave))
    * smoothstep(0.06, 0.16, r)
    * smoothstep(0.62, 0.32, r);

  // Concentric Honmoon barrier seal rings with subtle 8-fold harmonic scalloping
  float scallop = 0.010 * cos(rotTheta * 8.0) * (0.4 + 0.6 * uLowMid * motion);
  float rInner = abs(r - (0.145 + 0.012 * uBass * motion + scallop * 0.5));
  float rMid = abs(r - (0.295 + 0.018 * uBass * motion - scallop));
  float rOuter = abs(r - (0.455 + 0.020 * uBass * motion + scallop * 0.8));
  float ringDist = min(rInner, min(rMid, rOuter));
  float ringFw = max(fwidth(ringDist), px * 1.05);
  float sealRings = smoothstep(px * 1.65 + ringFw * 0.90, 0.0, ringDist);

  // Faceted diamond / prism spirit-blade folds radiating cleanly from the central barrier seal
  vec2 bladeCoord = vec2(fp.x - (0.265 + 0.016 * uBass * motion), fp.y);
  float bladeKite = (abs(bladeCoord.x) * 0.68 + abs(bladeCoord.y) * 1.68) - (0.138 + 0.018 * uMid * motion);
  float bladeFw = max(fwidth(bladeKite), px * 1.0);
  float bladeEdge = smoothstep(px * 1.55 + bladeFw * 0.85, 0.0, abs(bladeKite))
    * smoothstep(0.11, 0.16, r);
  float bladeFacet = smoothstep(0.012, -0.048, bladeKite) * smoothstep(0.11, 0.18, r);

  // Secondary interlocking needle diamond ribs between main prism blades
  vec2 subBladeCoord = vec2(fp.x - 0.395, fp.y - 0.092 * sin(sector * 0.5));
  float subKite = (abs(subBladeCoord.x) * 0.92 + abs(subBladeCoord.y) * 1.85) - 0.068;
  float subFw = max(fwidth(subKite), px * 1.0);
  float subEdge = smoothstep(px * 1.35 + subFw * 0.85, 0.0, abs(subKite))
    * smoothstep(0.60, 0.44, r);

  // Fine woven diamond Honmoon seal filigree lattice inside the main barrier zone
  vec2 diagUv = vec2(fp.x + fp.y, fp.x - fp.y) * (8.5 * HONMOON_DETAIL);
  float latCell = min(abs(fract(diagUv.x) - 0.5), abs(fract(diagUv.y) - 0.5)) / (8.5 * HONMOON_DETAIL);
  float latFw = max(fwidth(latCell), px * 1.0);
  float innerLattice = smoothstep(px * 1.15 + latFw * 0.9, 0.0, latCell)
    * smoothstep(0.13, 0.20, r)
    * smoothstep(0.47, 0.33, r);

  // Sharp central crystal diamond core
  float coreDiamond = (abs(fp.x) * 1.15 + abs(fp.y) * 1.15) - (0.072 + 0.010 * uBeat * motion);
  float coreFw = max(fwidth(coreDiamond), px * 1.0);
  float coreEdge = smoothstep(px * 1.5 + coreFw * 0.85, 0.0, abs(coreDiamond));
  float coreFill = smoothstep(0.010, -0.028, coreDiamond);

  // Deep midnight indigo-obsidian base + subtle sapphire faceted prism body
  vec3 indigoGround = mix(uColorGround, vec3(0.020, 0.028, 0.074), 0.48);
  vec3 sapphireFacet = mix(uColorMid, vec3(0.14, 0.23, 0.48), 0.38);

  // Harmonized Golden Honmoon (Verse) -> Mother-of-Pearl Spectrum (Chorus / Peak Energy)
  vec3 honmoonGold = mix(uColorAccent, vec3(0.95, 0.79, 0.44), 0.40);
  vec3 pearlSpec = honmoonPearlSpectrum(
    rotTheta * 0.3183 + r * 1.25 - uMotionPhase * 0.12 + sectorAlt * 0.08
  );
  vec3 pearlIvory = mix(pearlSpec, mix(uColorHighlight, vec3(0.97, 0.93, 0.89), 0.38), 0.32);

  vec3 lineTone = mix(honmoonGold, pearlIvory, chorusMix * 0.84);
  vec3 facetTint = mix(honmoonGold * 0.56, pearlSpec * 0.86, chorusMix * 0.90);

  // Restrained crimson-magenta undertone pulse strictly during heavy bass drops / tension swells
  vec3 crimsonDrop = vec3(0.60, 0.13, 0.36);

  float facetLight = clamp(0.45 + 0.35 * cos(af * 6.0 - uMotionRoll) + 0.20 * sectorAlt, 0.12, 1.0);
  float sealFieldGlow = exp(-abs(r - 0.32) * 7.2) * (0.14 + 0.16 * uEnergy + 0.10 * uLowMid);

  vec3 col = indigoGround;
  col = mix(col, sapphireFacet, clamp(sealFieldGlow + bladeFacet * 0.34, 0.0, 0.65));
  col += crimsonDrop * (bassDrop * (bladeFacet * 0.26 + exp(-abs(r - 0.28) * 6.0) * 0.22));
  col += facetTint * (bladeFacet * facetLight * (0.20 + 0.26 * chorusMix + 0.12 * uHigh));
  col += mix(uColorMid, lineTone, 0.55) * (innerLattice * (0.22 + 0.16 * uLowMid));
  col += lineTone * (cymaticLine * (0.48 + 0.24 * uMid + 0.16 * uHigh));

  // Primary etched Honmoon gold / pearl rims (razor crisp, damped gently by soft-knee in main)
  float primaryRim = clamp(sealRings + bladeEdge * 0.92 + subEdge * 0.72 + coreEdge * 0.95, 0.0, 1.0);
  float rimLift = 0.76 + 0.22 * uHigh + 0.24 * uBeat;
  col = mix(col, lineTone * rimLift, primaryRim * 0.88);
  col += mix(honmoonGold, pearlIvory, 0.55) * (coreFill * (0.28 + 0.36 * uBeat + 0.18 * chorusMix));

  // Subtle outward halo strictly clinging to primary lines
  float rimHalo = (exp(-ringDist * 68.0) + exp(-abs(bladeKite) * 62.0) * 0.65)
    * (0.09 + 0.14 * uEnergy + 0.12 * uBeat);
  col += mix(lineTone, crimsonDrop, bassDrop * 0.35) * rimHalo;

  float arenaMask = smoothstep(1.18, 0.28, r);
  col *= arenaMask;
  filamentMask = clamp(primaryRim * 0.90 + cymaticLine * 0.42, 0.0, 1.0) * arenaMask;
  return col;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;

  float motion = (1.0 - uReducedMotion * 0.55);
  float breathe = uMotionPhase * 0.62 * motion + uBass * 0.55 * motion;
  float foldAngle = uMotionRoll * 0.85 + uMid * 0.22 * motion;
  float chorusMix = smoothstep(0.24, 0.74, clamp(uEnergy * 0.76 + uHighMid * 0.28 + uBeat * 0.14, 0.0, 1.0));
  float bassDrop = smoothstep(0.56, 0.92, uBass) * (0.45 + 0.55 * uBeat);

  float px = 1.0 / minDim;
  float fm1, fm2, fm3, fm4;
  vec3 col = 0.25 * (
    evalHonmoonSeal(uv + vec2( 0.125, -0.375) * px, px, motion, breathe, foldAngle, chorusMix, bassDrop, fm1) +
    evalHonmoonSeal(uv + vec2(-0.125,  0.375) * px, px, motion, breathe, foldAngle, chorusMix, bassDrop, fm2) +
    evalHonmoonSeal(uv + vec2( 0.375,  0.125) * px, px, motion, breathe, foldAngle, chorusMix, bassDrop, fm3) +
    evalHonmoonSeal(uv + vec2(-0.375, -0.125) * px, px, motion, breathe, foldAngle, chorusMix, bassDrop, fm4)
  );
  float filamentMask = 0.25 * (fm1 + fm2 + fm3 + fm4);

  col = res2dSoftKnee(col);
  float edgeGuard = mix(1.0, 0.38, filamentMask);
  fragColor = vec4(col, edgeGuard);
}
`;

// Shader 17: Luthier's Grain (Procedural Soundboard Woodgrain, Inlaid Marquetry Rosette & Chladni Tap-Tone Ripples)
export const LUTHIERS_GRAIN_FRAGMENT_SOURCE = `
${RESONANCE_2D_SOFT_KNEE_GLSL}
float lutHash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 41.37);
  return fract(p.x * p.y);
}

float lutNoise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = lutHash21(i);
  float b = lutHash21(i + vec2(1.0, 0.0));
  float c = lutHash21(i + vec2(0.0, 1.0));
  float d = lutHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float lutFbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.55;
  const mat2 rotOct = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < GRAIN_OCTAVES; i++) {
    sum += amp * lutNoise2D(p);
    p = rotOct * p * 2.07 + vec2(7.3, 13.1);
    amp *= 0.48;
  }
  return sum;
}

vec2 lutRot(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

// Evaluates continuous spruce/cedar woodgrain heightfield + natural chestnut knot deflection
float luthierGrainHeight(vec2 gp, out float knotMask) {
  float w1 = lutFbm(gp * vec2(1.35, 3.1) + vec2(2.4, -1.7));
  float w2 = lutFbm(gp * vec2(3.8, 7.6) + vec2(w1 * 1.4, -w1 * 0.9));

  // Organic non-tiling chestnut knots gently deflecting surrounding growth rings
  vec2 k1 = gp - vec2(-0.56, 0.34);
  vec2 k2 = gp - vec2(0.49, -0.32);
  float dK1 = length(vec2(k1.x * 1.15, k1.y * 1.55));
  float dK2 = length(vec2(k2.x * 1.25, k2.y * 1.40));
  float deflect = 0.14 * exp(-dK1 * dK1 * 14.0) - 0.11 * exp(-dK2 * dK2 * 18.0);
  knotMask = clamp(exp(-dK1 * dK1 * 42.0) * 0.85 + exp(-dK2 * dK2 * 48.0) * 0.72, 0.0, 1.0);

  // Domain-warped concentric spruce / cedar growth rings + subtle medullary silk rays
  float pithDist = length(vec2(gp.x * 0.44 - 0.16, gp.y * 1.12 + 0.58)) + w1 * 0.22 + w2 * 0.075 + deflect;
  float ringPhase = pithDist * 30.0 + sin(pithDist * 11.0 + w1 * 3.0) * 0.35;
  float earlyLate = pow(0.5 + 0.5 * sin(ringPhase), 1.65);
  float medRay = (0.5 + 0.5 * sin(gp.y * 46.0 + w1 * 5.2)) * 0.14;
  return clamp(earlyLate * 0.82 + medRay + w2 * 0.18, 0.0, 1.0);
}

vec3 evalLuthiersGrain(
  vec2 uv,
  float px,
  float motion,
  vec2 boardCenter,
  float boardAngle,
  vec3 keyDir,
  out float filamentMask
) {
  vec2 p = lutRot(uv - boardCenter, boardAngle);
  float r = length(p);
  float theta = atan(p.y, p.x);

  // Slow infinite-feeling drift across the soundboard grain (distinct from rosette parallax anchor)
  vec2 grainUv = p + vec2(uMotionTravel * 0.018, -uMotionTravel * 0.011);
  float knotMask = 0.0;
  float h0 = luthierGrainHeight(grainUv, knotMask);
  float kUnused = 0.0;
  const float bumpEps = 0.0045;
  float hx = luthierGrainHeight(grainUv + vec2(bumpEps, 0.0), kUnused);
  float hy = luthierGrainHeight(grainUv + vec2(0.0, bumpEps), kUnused);
  vec3 grainN = normalize(vec3((h0 - hx) / bumpEps * 0.042, (h0 - hy) / bumpEps * 0.042, 1.0));

  // Hand-rubbed beeswax satin wood tones (warm spruce, cedar, smoked walnut knots — zero cold void)
  vec3 walnutDark = mix(uColorGround, vec3(0.085, 0.048, 0.024), 0.45);
  vec3 honeySpruce = mix(uColorHighlight, vec3(0.86, 0.72, 0.48), 0.42);
  vec3 warmCedar = mix(uColorMid, vec3(0.46, 0.27, 0.14), 0.38);
  vec3 chestnutKnot = mix(walnutDark, warmCedar * 0.72, 0.42);

  vec3 woodCol = mix(warmCedar, honeySpruce, smoothstep(0.18, 0.88, h0));
  woodCol = mix(woodCol, chestnutKnot, knotMask * 0.76);

  // Symmetrical Luthier Marquetry Rosette & Dark Sound-Hole Void
  float holeR = 0.148 + 0.007 * uBass * motion;
  float rFw = max(fwidth(r), px * 1.1);
  float holeVoid = smoothstep(holeR + rFw * 1.4, holeR - rFw * 0.9, r);
  float holeBevel = smoothstep(px * 3.0 + rFw, 0.0, abs(r - holeR));

  // Concentric purfling rings in raw bone inlay & smoked walnut
  float purfInner = abs(r - (holeR + 0.022));
  float purfMidIn = abs(r - (holeR + 0.038));
  float purfMidOut = abs(r - (holeR + 0.084));
  float purfOuter = abs(r - (holeR + 0.100));
  float purfDist = min(min(purfInner, purfMidIn), min(purfMidOut, purfOuter));
  float purfFw = max(fwidth(purfDist), px * 1.0);
  float purfLine = smoothstep(px * 1.45 + purfFw * 0.85, 0.0, purfDist);

  // Herringbone / chevron marquetry band (36-fold integer symmetry -> zero seam at +/-pi)
  float bandMask = smoothstep(holeR + 0.038, holeR + 0.044, r) * smoothstep(holeR + 0.084, holeR + 0.078, r);
  float chevWave = fract(theta * 5.72957795 + sign(r - (holeR + 0.061)) * (r - (holeR + 0.061)) * 36.0) - 0.5;
  float chevTile = abs(chevWave) - 0.25;
  float chevFw = max(fwidth(chevTile), 0.02);
  float marquetryInlay = smoothstep(-chevFw, chevFw, chevTile) * bandMask;

  vec3 boneInlay = mix(uColorHighlight, vec3(0.92, 0.85, 0.72), 0.45);
  vec3 beeswaxAmber = mix(uColorAccent, vec3(0.86, 0.56, 0.22), 0.38);
  vec3 marqDark = mix(walnutDark, warmCedar * 0.65, 0.45);
  vec3 marqBandCol = mix(marqDark, mix(boneInlay, beeswaxAmber, 0.34), marquetryInlay);

  woodCol = mix(woodCol, marqBandCol, bandMask * 0.88);
  woodCol = mix(woodCol, boneInlay, purfLine * 0.86);

  // Gentle Chladni-inspired tap-tone ripple lines blooming outward across the soundboard on bass resonance
  float tapFreq = 13.5 + 3.2 * uBass * motion;
  float tapWave = sin(r * tapFreq - uMotionPhase * 0.74 * motion)
    * (0.72 + 0.28 * cos(theta * 2.0 + 0.22 * sin(theta * 4.0)));
  float tapFw = max(fwidth(tapWave), 0.015);
  float tapLine = smoothstep(0.085 + tapFw * 0.65, 0.0, abs(tapWave))
    * smoothstep(holeR + 0.095, holeR + 0.18, r)
    * smoothstep(1.12, 0.42, r);
  float tapStrength = (0.18 + 0.58 * clamp(uBass * 0.82 + uBeat * 0.38, 0.0, 1.0)) * motion;

  // Late-afternoon barn-window directional key light + beeswax satin sheen (zero metallic mirror glare)
  float wrapDiff = clamp((dot(grainN, keyDir) + 0.44) / 1.44, 0.0, 1.0);
  float bounceFill = clamp(0.5 - 0.5 * grainN.y, 0.0, 1.0) * 0.22;
  vec3 halfV = normalize(keyDir + vec3(0.0, 0.0, 1.0));
  float waxSatin = pow(max(0.0, dot(grainN, halfV)), 12.0) * (0.10 + 0.14 * uHigh) * (1.0 - holeVoid);

  // Subtle afternoon sun-column warmth slanting gently across the soundboard
  float windowBeam = smoothstep(-0.65, 0.85, dot(uv, normalize(vec2(0.72, 0.69))));
  vec3 sunTint = mix(vec3(1.0, 0.90, 0.74), beeswaxAmber, 0.26);

  vec3 col = woodCol * (0.34 + 0.66 * wrapDiff * sunTint + bounceFill * vec3(0.92, 0.74, 0.48));
  col += beeswaxAmber * (waxSatin * (0.45 + 0.55 * windowBeam));
  col += mix(boneInlay, beeswaxAmber, 0.52) * (tapLine * tapStrength * 0.42);
  col += beeswaxAmber * (holeBevel * (0.24 + 0.16 * uMid));

  // Warm shadowed acoustic sound-hole cavity with faint deep-amber body resonance
  vec3 cavityCol = mix(walnutDark * 0.58, warmCedar * 0.28, exp(-r * 9.0) * (0.25 + 0.35 * uBass));
  col = mix(col, cavityCol, holeVoid);

  float hearthVignette = smoothstep(1.36, 0.32, length(uv));
  col = mix(walnutDark * 0.62, col, hearthVignette);
  filamentMask = clamp(purfLine * 0.80 + marquetryInlay * bandMask * 0.45 + tapLine * tapStrength * 0.40, 0.0, 1.0);
  return col;
}

void main() {
  float minDim = min(uResolution.x, uResolution.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / minDim;

  float motion = (1.0 - uReducedMotion * 0.55);
  vec2 boardCenter = uMotionCurve * 0.06 + vec2(0.020 * sin(uMotionTravel * 0.22), 0.014 * cos(uMotionTravel * 0.17));
  float boardAngle = uMotionRoll * 0.35;
  vec3 keyDir = length(uMotionLightDir) > 0.1
    ? normalize(mix(vec3(0.64, 0.56, 0.52), uMotionLightDir, 0.38))
    : normalize(vec3(0.64, 0.56, 0.52));

  float px = 1.0 / minDim;
  float fm1, fm2, fm3, fm4;
  vec3 col = 0.25 * (
    evalLuthiersGrain(uv + vec2( 0.125, -0.375) * px, px, motion, boardCenter, boardAngle, keyDir, fm1) +
    evalLuthiersGrain(uv + vec2(-0.125,  0.375) * px, px, motion, boardCenter, boardAngle, keyDir, fm2) +
    evalLuthiersGrain(uv + vec2( 0.375,  0.125) * px, px, motion, boardCenter, boardAngle, keyDir, fm3) +
    evalLuthiersGrain(uv + vec2(-0.375, -0.125) * px, px, motion, boardCenter, boardAngle, keyDir, fm4)
  );
  float filamentMask = 0.25 * (fm1 + fm2 + fm3 + fm4);

  col = res2dSoftKnee(col);
  float edgeGuard = mix(1.0, 0.46, filamentMask);
  fragColor = vec4(col, edgeGuard);
}
`;

// Shader 18: Quiet Hours (Vesperine) — Intertwined Charcoal-Bark Portal Arches, Golden Lumenfruit Lanterns & Hydrangea Hollows
export const QUIET_HOURS_FRAGMENT_SOURCE = `
// 3D Raymarched Quiet Hours (Vesperine) — Nocturnal botanical portal grove
float qhSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

mat2 qhRot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float qhFloorY(vec2 xz) {
  // Exact 4.2-unit Z periodicity matching Vesperine Apeiron sanctuary
  return -1.48
    + 0.08 * sin(xz.x * 1.1) * cos(xz.y * 1.4959965)
    + 0.04 * cos(xz.x * 2.2 + xz.y * 1.4959965);
}

// Crisp hollow six-pointed star silhouette helper for canopy branch glints
float qhStar6(vec2 uv, float r) {
  vec2 p = abs(uv);
  float dTriA = max(p.x * 0.866025 + uv.y * 0.5, -uv.y) - r * 0.50;
  float dTriB = max(p.x * 0.866025 - uv.y * 0.5, uv.y) - r * 0.50;
  return min(dTriA, dTriB);
}

float quietHoursSDF(
  vec3 p,
  float bassBreath,
  float midSway,
  out vec4 outMasks,
  out float outFloorMask
) {
  // outMasks: x=bark, y=lumenfruitOrb, z=hydrangeaFloret, w=emberGlow
  outMasks = vec4(1.0, 0.0, 0.0, 0.0);
  outFloorMask = 0.0;

  float span = 1.04 + 0.05 * bassBreath;
  float ax = abs(p.x);
  float zBay = mod(p.z + 2.1, 4.2) - 2.1;

  float fyHere = qhFloorY(p.xz);
  float dFloor = (p.y - fyHere) * 0.85;

  // Intertwined charcoal-bark portal arches (#23272E)
  float hNorm = clamp((p.y + 1.55) / (3.25 * span), 0.0, 1.0);
  float archX = 1.28 * span * (1.0 - pow(hNorm, 1.55));
  float trunkR = 0.165 - 0.065 * hNorm;
  float barkFlute = 0.007 * sin(atan(zBay, max(abs(ax - archX), 1e-4)) * 10.0 + p.y * 3.8);
  float dxArch = ax - archX;
  float dMain = max(length(vec2(dxArch, zBay)) - (trunkR + barkFlute), p.y - 1.74 * span) * 0.72;

  float coilAngle = hNorm * 9.424778 + (p.x >= 0.0 ? 0.35 : -0.35);
  vec2 coilOff = vec2(cos(coilAngle), sin(coilAngle)) * 0.078;
  float dVineA = max(length(vec2(dxArch, zBay) - coilOff) - trunkR * 0.56, p.y - 1.72 * span) * 0.72;
  float dVineB = max(length(vec2(dxArch, zBay) + coilOff) - trunkR * 0.52, p.y - 1.72 * span) * 0.72;
  float dArch = qhSmin(dMain, qhSmin(dVineA, dVineB, 0.05), 0.055);

  // Compact 3-step KIFS canopy branching overhead subtly breathing with mid harmonics
  float dCanopyBound = max(ax - 1.68 * span, abs(p.y - 1.32 * span) - 0.92);
  float dCanopy = dCanopyBound * 0.90;
  if (dCanopyBound < 0.32) {
    vec3 kq = vec3(ax - 0.62 * span, p.y - 1.18 * span, zBay);
    float branchReach = 0.30 + 0.04 * midSway;
    float kScale = 1.0;
    float dTwig = 1e4;
    for (int k = 0; k < 3; k++) {
      kq.xz = abs(kq.xz);
      if (kq.x < kq.z) kq.xz = kq.xz.yx;
      kq.xy *= qhRot(0.36 + 0.02 * midSway);
      kq.yz *= qhRot(0.22);
      kq -= vec3(branchReach / kScale, 0.22 / kScale, 0.14 / kScale);
      float segLen = 0.24 / kScale;
      float seg = length(max(abs(kq) - vec3(0.028 / kScale, segLen, 0.028 / kScale), 0.0)) - 0.014 / kScale;
      dTwig = min(dTwig, seg);
      kScale *= 1.68;
    }
    dCanopy = max(dTwig * 0.85, max(dCanopyBound, 0.25 - p.y));
  }
  float dBark = qhSmin(dArch, dCanopy, 0.072);

  // Hanging golden lumenfruit orbs (#C9A227 / #B08A2E) + slender tendrils
  float orbScale = 1.0 + 0.09 * bassBreath;
  float dOrbInner = length(vec3(ax - 0.68 * span, p.y - 0.68 * span, zBay)) - 0.115 * orbScale;
  float dOrbOuter = length(vec3(ax - 0.94 * span, p.y - 0.92 * span, abs(zBay) - 0.85)) - 0.095 * orbScale;
  float dOrbCrown = length(vec3(p.x, p.y - 1.38 * span, zBay)) - 0.135 * orbScale;
  float dOrbs = min(dOrbInner, min(dOrbOuter, dOrbCrown));

  float dDropSide = max(length(vec2(ax - 0.68 * span, zBay)) - 0.014, max(0.68 * span - p.y, p.y - 1.02 * span));
  float dDropCrown = max(length(vec2(p.x, zBay)) - 0.016, max(1.38 * span - p.y, p.y - 1.72 * span));
  dBark = min(dBark, min(dDropSide, dDropCrown));

  // Matte turquoise hydrangea florets (#4E8FA6) tucked into mossy shadows around the arch base
  float fyBase = qhFloorY(vec2(1.24 * span, 0.48));
  float floretRelief = 0.014 * sin(p.x * 24.0) * sin(p.y * 24.0) * cos(p.z * 24.0);
  float dHydA = length(vec3(ax - 1.24 * span, p.y - (fyBase + 0.16), abs(zBay) - 0.48)) - 0.21;
  float dHydB = length(vec3(ax - 1.04 * span, p.y - (fyBase + 0.12), abs(zBay) - 0.88)) - 0.17;
  float dHyd = (min(dHydA, dHydB) - floretRelief) * 0.85;

  float dBotanic = min(dBark, dOrbs);
  float dGarden = qhSmin(dFloor, dHyd, 0.075);
  float dTotal = qhSmin(dBotanic, dGarden, 0.085);

  float isOrb = smoothstep(0.032, -0.008, dOrbs - dBark) * step(0.03, dGarden - dOrbs);
  float isHyd = smoothstep(0.038, -0.010, dHyd - min(dBark, dFloor)) * (1.0 - isOrb);
  float isFloor = smoothstep(0.14, -0.04, dFloor - dBotanic) * (1.0 - isHyd) * (1.0 - isOrb);
  float isBark = clamp(1.0 - isOrb - isHyd - isFloor, 0.0, 1.0);
  float emberGlow = smoothstep(0.64, 0.0, length(vec2(ax - 1.22 * span, abs(zBay) - 0.45)))
    * smoothstep(fyBase + 0.48, fyBase - 0.04, p.y);
  outMasks = vec4(isBark, isOrb, isHyd, emberGlow);
  outFloorMask = isFloor;

  return dTotal;
}

vec3 calcQuietHoursNormal(vec3 p, float bassBreath, float midSway) {
  vec4 m;
  float fm;
  vec2 e = vec2(0.0024, -0.0024);
  float d1 = quietHoursSDF(p + e.xyy, bassBreath, midSway, m, fm);
  float d2 = quietHoursSDF(p + e.yyx, bassBreath, midSway, m, fm);
  float d3 = quietHoursSDF(p + e.yxy, bassBreath, midSway, m, fm);
  float d4 = quietHoursSDF(p + e.xxx, bassBreath, midSway, m, fm);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0024), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);
  float bassBreath = uBass * 0.56 * motion + uBeat * 0.16 * motion;
  float midSway = uMid * 0.52 * motion;

  // Serene nocturnal sanctuary glide along the Z arch corridor
  float camZ = -uMotionTravel * 0.88;
  float camX = uMotionCurve.x * 0.36 + 0.10 * sin(uMotionPhase * 0.24);
  float camY = -0.22 + uMotionCurve.y * 0.26 + 0.06 * cos(uMotionPhase * 0.20);
  vec3 ro = vec3(camX, camY, camZ);

  float aheadZ = camZ - 2.6;
  vec3 ta = vec3(uMotionCurve.x * 0.22, -0.02 + uMotionCurve.y * 0.18, aheadZ);
  float bank = clamp(uMotionRoll * 0.10, -0.14, 0.14);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, upVec));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.42 * motionFovScale()) * ww);

  float t = 0.08;
  bool hit = false;
  vec3 hitPos = vec3(0.0);
  vec4 masks = vec4(1.0, 0.0, 0.0, 0.0);
  float floorMask = 0.0;

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = quietHoursSDF(p, bassBreath, midSway, masks, floorMask);
    if (d < MARCH_EPS * (1.0 + t * 0.18)) {
      hit = true;
      hitPos = p;
      gHitDist = d;
      break;
    }
    if (t > 16.5) break;
    t += max(d * 0.80, 0.0022);
  }

  // Deep indigo ink (#16283F) fading gently into warm parchment-tinted horizon mist
  vec3 indigoInk = mix(uColorGround, vec3(0.086, 0.157, 0.247), 0.62);
  vec3 parchmentMist = vec3(0.24, 0.21, 0.17);
  float horizonBand = exp(-pow(abs(rd.y + 0.04) * 3.8, 2.0));
  vec3 twilightBg = mix(indigoInk * 0.68, indigoInk, smoothstep(-0.2, 0.6, rd.y));
  twilightBg = mix(twilightBg, parchmentMist, horizonBand * (0.34 + 0.14 * uBass));
  vec3 col = twilightBg;

  if (hit) {
    vec3 geomN = calcQuietHoursNormal(hitPos, bassBreath, midSway);
    vec3 keyDir = length(uMotionLightDir) > 0.1
      ? normalize(vec3(uMotionLightDir.x * 0.60, abs(uMotionLightDir.y) * 0.72 + 0.34, uMotionLightDir.z * 0.60))
      : normalize(vec3(0.42, 0.78, 0.45));

    // Riffleroller Vesperine pigment palette
    vec3 charcoalBark = mix(uColorMid, vec3(0.137, 0.153, 0.180), 0.65); // #23272E
    vec3 lumenGold = mix(uColorHighlight, vec3(0.788, 0.635, 0.153), 0.68); // #C9A227
    vec3 brassSheen = mix(uColorAccent, vec3(0.690, 0.541, 0.180), 0.68); // #B08A2E
    vec3 hydrangeaTeal = vec3(0.306, 0.561, 0.651); // #4E8FA6 matte shadow turquoise
    vec3 emberCrimson = vec3(0.651, 0.227, 0.227); // #A63A3A subtle base warmth
    vec3 mossyEarth = mix(indigoInk * 0.75, charcoalBark * 0.85, 0.5);

    vec3 baseAlbedo = charcoalBark;
    baseAlbedo = mix(baseAlbedo, lumenGold, masks.y);
    baseAlbedo = mix(baseAlbedo, hydrangeaTeal, masks.z);
    baseAlbedo = mix(baseAlbedo, mossyEarth, floorMask);

    // Matte hydrangea florets, silky bark tooth, gleaming golden lumenfruit
    float baseRough = mix(0.72, 0.26, masks.y);
    baseRough = mix(baseRough, 0.86, masks.z);
    float texScale = mix(8.5, 13.0, masks.z);
    float bumpAmp = mix(0.062, 0.022, masks.y);

    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos,
      t,
      geomN,
      rd,
      keyDir,
      1.0,
      texScale,
      bumpAmp,
      baseAlbedo,
      baseRough,
      mix(12.0, 28.0, masks.y)
    );
    vec3 n = surf.normal;

    float wrapDiff = clamp((dot(n, keyDir) + 0.26) / 1.26, 0.0, 1.0);
    vec3 halfVec = normalize(keyDir - rd);
    float spec = pow(max(0.0, dot(n, halfVec)), surf.specPow)
      * (0.14 + 0.24 * uHigh)
      * (1.0 - surf.roughness * 0.45);
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.8);

    // Radial warm lantern light from nearest bay golden lumenfruit orbs (breathes softly with uBass)
    float span = 1.04 + 0.05 * bassBreath;
    float bayCenterZ = floor((hitPos.z + 2.1) / 4.2) * 4.2;
    vec3 orbPosL = vec3(-0.68 * span, 0.68 * span, bayCenterZ);
    vec3 orbPosR = vec3(0.68 * span, 0.68 * span, bayCenterZ);
    vec3 orbPosTop = vec3(0.0, 1.38 * span, bayCenterZ);
    vec3 orbTarget = abs(hitPos.x) < 0.38
      ? orbPosTop
      : (hitPos.x < 0.0 ? orbPosL : orbPosR);
    vec3 toLantern = orbTarget - hitPos;
    float lanDist = length(toLantern);
    float lanAtten = exp(-lanDist * 1.15) * (0.48 + 0.56 * uBass * motion + 0.20 * uBeat);
    float lanDiff = max(0.18, dot(n, toLantern / max(lanDist, 1e-4)));

    vec3 lit = mix(indigoInk * 0.48, surf.albedo, (wrapDiff * 0.78 + 0.14) * surf.ao);
    lit += surf.albedo * lumenGold * (lanAtten * lanDiff * 0.92);
    // Warm self-illuminated golden lumenfruit orbs
    lit += mix(brassSheen, lumenGold, 0.65) * (masks.y * (0.58 + 0.44 * uBass + 0.26 * uBeat));
    // Subtle ember crimson ground warmth glowing beneath hydrangea shadows
    lit += emberCrimson * (masks.w * (0.28 + 0.34 * uBass + 0.22 * uMid) * (0.45 + 0.55 * masks.z));
    // Champagne rim & specular highlights on bark curls & lumenfruit edges
    lit += lumenGold * (spec * 0.55 + rim * (0.16 + 0.22 * uHigh) * (1.0 - floorMask * 0.55));
    lit += surf.sssGlow * 0.62;

    float fog = exp(-t * 0.138);
    col = mix(twilightBg, lit, fog);
  }

  // Hollow six-pointed star glints nestled along outer twilight canopy branches
  float canopyBand = smoothstep(0.05, 0.46, rd.y) * smoothstep(0.85, 0.20, abs(rd.x));
  if (canopyBand > 0.01) {
    vec2 starGrid = (uv * vec2(1.0, 0.9) + vec2(uMotionCurve.x * 0.06, -0.05)) * 7.2;
    vec2 sc = floor(starGrid);
    vec2 sg = fract(starGrid) - 0.5;
    float sh1 = fract(sin(dot(sc, vec2(127.1, 311.7))) * 43758.5453);
    float sh2 = fract(sin(dot(sc, vec2(269.5, 183.3))) * 24634.6345);
    if (sh1 > 0.80) {
      vec2 starOff = vec2(sh1 - 0.90, sh2 - 0.50) * 1.1;
      float dStar = qhStar6(sg - starOff, 0.105 + 0.025 * sh2);
      float fw = max(fwidth(dStar), 0.008);
      float hollowRing = smoothstep(0.016 + fw, 0.002, abs(dStar));
      float centerPin = smoothstep(0.026, 0.004, length(sg - starOff));
      float twinkle = 0.55 + 0.45 * sin(uTime * (0.9 + sh2 * 1.4) * motion + sh1 * 21.0);
      float bgMask = hit ? smoothstep(5.5, 14.0, t) : 1.0;
      vec3 starCol = mix(vec3(0.92, 0.84, 0.62), vec3(0.788, 0.635, 0.153), sh2);
      col += starCol * (hollowRing * 0.58 + centerPin * 0.26) * canopyBand * bgMask * twinkle * (0.48 + 0.42 * uHigh);
    }
  }

  col = col / (1.0 + col * 0.14);
  col *= smoothstep(1.38, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
}
`;

// Shader 19: Mīzān — Strictly Aniconic Vaulted Abbasid Dome, Muqarnas Tiers, Girih Latticework & 8-Point Star Oculus
export const MIZAN_FRAGMENT_SOURCE = `
// 3D Raymarched Mīzān — Aniconic Abbasid Domed Sanctuary
float mzSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 1e-4), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

mat2 mzRot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float mzOctagram(vec2 p, float r) {
  vec2 ap = abs(p);
  float sqA = max(ap.x, ap.y);
  float sqB = max(abs(p.x + p.y), abs(p.x - p.y)) * 0.70710678;
  return min(sqA, sqB) - r;
}

void mzGirih(vec2 uv, float intricacy, out float ribMask, out float glazeMask) {
  vec2 g = mod(uv * 1.15 + 0.5, 1.0) - 0.5;
  float s = 1.0;
  float dMin = 1e4;
  for (int i = 0; i < 3; i++) {
    g = abs(g);
    if (g.x < g.y) g = g.yx;
    g -= vec2(0.165, 0.082) / s;
    g = g * mzRot(0.39269908);
    float dPoly = abs(max(abs(g.x), abs(g.y) * 1.41421356) - 0.145 / s);
    dMin = min(dMin, dPoly * s);
    s *= mix(1.45, 1.62, intricacy);
  }
  ribMask = smoothstep(0.036, 0.008, dMin);
  glazeMask = smoothstep(0.018, 0.068, dMin);
}

float mizanSDF(
  vec3 p,
  float bassBreath,
  float midIntricacy,
  out vec4 outMasks,
  out float outFloorMask
) {
  // outMasks: x=bronze, y=lapisGlaze, z=travertine, w=crevice
  outMasks = vec4(0.0, 0.0, 1.0, 0.0);
  outFloorMask = 0.0;

  float span = 1.02 + 0.045 * bassBreath;
  float ax = abs(p.x);
  float zBay = mod(p.z + 2.3, 4.6) - 2.3;
  float az = abs(zBay);
  float rHoriz = length(vec2(p.x, zBay));

  // Courtyard mirror-tile floor echoing the 8-pointed star above
  float octInner = abs(mzOctagram(vec2(p.x, zBay), 0.72 * span));
  float octOuter = abs(mzOctagram(vec2(p.x, zBay), 1.38 * span));
  float octGrid = abs(fract(max(ax, az) * 1.15) - 0.5);
  float floorGroove = smoothstep(0.022, 0.004, min(octInner, octOuter)) * 0.006 + smoothstep(0.016, 0.003, octGrid) * 0.003;
  float dFloor = (p.y + 1.52 + floorGroove) * 0.90;

  // Pointed Abbasid dome shell + tiered honeycomb muqarnas niches
  float cOff = 0.36 * span;
  float rArc = 2.46 * span;
  float distArc = length(vec2(rHoriz + cOff, p.y - 0.18 * span));
  float dDomeRaw = max((rArc - 0.14 * span) - distArc, distArc - (rArc + 0.16 * span));
  float dDome = max(dDomeRaw, 0.18 * span - p.y);

  float muqRib = 0.0;
  float muqPocket = 0.0;
  if (p.y > 0.08 * span && abs(dDomeRaw) < 0.28 * span) {
    float yNorm = clamp((p.y - 0.08 * span) / (1.50 * span), 0.0, 1.0);
    float tierVal = yNorm * (4.5 + 1.0 * midIntricacy);
    float tierIdx = floor(tierVal);
    float tierFrac = fract(tierVal);
    float sector = 6.2831853 / 16.0;
    float ang = atan(zBay, p.x) + mod(tierIdx, 2.0) * (sector * 0.5);
    float aCell = abs(mod(ang + sector * 0.5, sector) - sector * 0.5) / (sector * 0.5);
    float nicheCup = (1.0 - aCell * aCell) * sin(tierFrac * 3.14159265);
    float tierStep = smoothstep(0.0, 0.18, tierFrac) * smoothstep(1.0, 0.84, tierFrac);
    float corbelRelief = (0.048 * nicheCup * tierStep - 0.016 * (1.0 - tierStep));
    dDome += corbelRelief * smoothstep(0.10 * span, 0.24 * span, p.y);
    muqRib = smoothstep(0.84, 0.98, max(aCell, abs(tierFrac * 2.0 - 1.0)));
    muqPocket = smoothstep(0.32, 0.82, nicheCup);
  }

  float dOculusCut = mzOctagram(vec2(p.x, zBay), 0.56 * span);
  float dDomeVault = max(dDome, -max(dOculusCut, 1.55 * span - p.y));

  // Pointed horseshoe-lancet arches + 3-step KIFS girih wall latticework
  float archPinch = p.y < -0.25 * span ? 0.92 : 1.0;
  float archH = max(0.0, p.y + 0.25 * span) * 0.78;
  float dNsArchOpening = length(vec2(ax / archPinch, archH)) - 1.16 * span;
  float dZScreen = max(max(abs(az - 2.3) - 0.34, p.y - 0.58 * span), -dNsArchOpening);
  float dNsExtrados = max(abs(dNsArchOpening - 0.042 * span) - 0.026 * span, abs(az - 2.3) - 0.365);

  float dEwArchOpening = length(vec2(az / archPinch, archH)) - 1.08 * span;
  float dXWall = max(max(abs(ax - 2.12 * span) - 0.24, p.y - 0.58 * span), -dEwArchOpening);
  float dEwExtrados = max(abs(dEwArchOpening - 0.038 * span) - 0.024 * span, abs(ax - 2.12 * span) - 0.265);

  dDomeVault = max(dDomeVault, -max(dNsArchOpening, 1.72 * span - az));
  dDomeVault = max(dDomeVault, -max(dEwArchOpening, 1.72 * span - ax));

  float dOculusRim = max(abs(dOculusCut - 0.032 * span) - 0.028 * span, abs(p.y - 1.58 * span) - 0.058 * span);
  dDomeVault = min(dDomeVault, dOculusRim);

  float girihRib = 0.0;
  float girihGlaze = 0.0;
  float nearWall = min(abs(az - 2.3) - 0.34, abs(ax - 2.12 * span) - 0.24);
  if (p.y < 0.62 * span && nearWall < 0.20) {
    vec2 wallUv = (abs(az - 2.3) - 0.34) < (abs(ax - 2.12 * span) - 0.24)
      ? vec2(ax, p.y)
      : vec2(az, p.y);
    mzGirih(wallUv, midIntricacy, girihRib, girihGlaze);
    float wallRelief = (0.024 * girihGlaze - 0.010 * girihRib) * smoothstep(-0.08, -0.01, -nearWall);
    dZScreen += wallRelief;
    dXWall += wallRelief;
  }

  float dWalls = min(min(dZScreen, dXWall), min(dNsExtrados, dEwExtrados));
  float dSanctuary = mzSmin(dDomeVault, dWalls, 0.075);
  float dTotal = min(dFloor, dSanctuary);

  float isFloor = smoothstep(0.05, -0.015, dFloor - dSanctuary);
  float isOculusBronze = smoothstep(0.04, -0.005, dOculusRim - dSanctuary) * (1.0 - isFloor);
  float isArchBronze = smoothstep(0.035, -0.005, min(dNsExtrados, dEwExtrados) - min(dZScreen, dXWall)) * (1.0 - isFloor);
  float floorStarInlay = smoothstep(0.028, 0.005, min(octInner, octOuter)) * isFloor;
  float isBronze = clamp(max(max(isOculusBronze, isArchBronze), max(muqRib * 0.78, max(girihRib * 0.45, floorStarInlay))), 0.0, 1.0);
  float isLapisGlaze = clamp(max(girihGlaze * (1.0 - isFloor), muqPocket * 0.72) * (1.0 - isBronze), 0.0, 1.0);
  float isTravertine = clamp((1.0 - isFloor - isBronze - isLapisGlaze), 0.0, 1.0);
  float isCrevice = clamp(girihGlaze * 0.55 + muqPocket * 0.45, 0.0, 1.0);

  outMasks = vec4(isBronze, isLapisGlaze, isTravertine, isCrevice);
  outFloorMask = isFloor;
  return dTotal;
}

vec3 calcMizanNormal(vec3 p, float bassBreath, float midIntricacy) {
  vec4 m;
  float fm;
  vec2 e = vec2(0.0024, -0.0024);
  float d1 = mizanSDF(p + e.xyy, bassBreath, midIntricacy, m, fm);
  float d2 = mizanSDF(p + e.yyx, bassBreath, midIntricacy, m, fm);
  float d3 = mizanSDF(p + e.yxy, bassBreath, midIntricacy, m, fm);
  float d4 = mizanSDF(p + e.xxx, bassBreath, midIntricacy, m, fm);
  gSurfCurvature = clamp(((d1 + d2 + d3 + d4) - 4.0 * gHitDist) / (4.0 * 0.0024), -1.4, 1.4);
  return normalize(e.xyy * d1 + e.yyx * d2 + e.yxy * d3 + e.xxx * d4);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution.xy) / min(uResolution.x, uResolution.y);
  float motion = (1.0 - uReducedMotion * 0.55);
  float bassBreath = uBass * 0.55 * motion + uBeat * 0.16 * motion;
  float midIntricacy = clamp(0.38 + 0.55 * uMid * motion, 0.0, 1.0);

  // Reverent upward-gazing flight down the central Abbasid sanctuary corridor
  float camZ = -uMotionTravel * 0.86;
  float camX = uMotionCurve.x * 0.34 + 0.08 * sin(uMotionPhase * 0.20);
  float camY = -0.46 + uMotionCurve.y * 0.16 + 0.05 * cos(uMotionPhase * 0.18);
  vec3 ro = vec3(camX, camY, camZ);

  float aheadZ = camZ - 2.6;
  vec3 ta = vec3(uMotionCurve.x * 0.18, 0.26 + uMotionCurve.y * 0.16, aheadZ);
  float bank = clamp(uMotionRoll * 0.08, -0.10, 0.10);
  vec3 upVec = normalize(vec3(sin(bank), cos(bank), 0.0));
  vec3 ww = normalize(ta - ro);
  vec3 uu = normalize(cross(ww, upVec));
  vec3 vv = cross(uu, ww);
  vec3 rd = normalize(uv.x * uu + uv.y * vv + (1.38 * motionFovScale()) * ww);

  float t = 0.08;
  bool hit = false;
  vec3 hitPos = vec3(0.0);
  vec4 masks = vec4(0.0, 0.0, 1.0, 0.0);
  float floorMask = 0.0;

  for (int i = 0; i < MAX_STEPS; i++) {
    vec3 p = ro + rd * t;
    float d = mizanSDF(p, bassBreath, midIntricacy, masks, floorMask);
    if (d < MARCH_EPS * (1.0 + t * 0.18)) {
      hit = true;
      hitPos = p;
      gHitDist = d;
      break;
    }
    if (t > 16.5) break;
    t += max(d * 0.80, 0.0022);
  }

  // Deep royal lapis twilight sky visible overhead through the 8-pointed star oculus
  vec3 royalLapisSky = vec3(0.063, 0.129, 0.259); // #102142
  vec3 espressoShadow = mix(uColorGround, vec3(0.078, 0.059, 0.047), 0.55); // #140F0C / #16110E
  vec3 col = mix(espressoShadow, royalLapisSky, smoothstep(-0.15, 0.65, rd.y));

  if (hit) {
    vec3 geomN = calcMizanNormal(hitPos, bassBreath, midIntricacy);
    vec3 keyDir = length(uMotionLightDir) > 0.1
      ? normalize(vec3(uMotionLightDir.x * 0.55, abs(uMotionLightDir.y) * 0.72 + 0.44, uMotionLightDir.z * 0.55))
      : normalize(vec3(-0.32, 0.88, -0.28));

    vec3 travertineCol = mix(uColorHighlight, vec3(0.769, 0.694, 0.576), 0.55); // #C4B193
    vec3 lapisGlazeCol = mix(uColorMid, vec3(0.110, 0.247, 0.478), 0.52); // #1C3F7A
    vec3 turqGlazeCol = vec3(0.165, 0.494, 0.518); // #2A7E84
    float turqVar = smoothstep(0.35, 0.85, 0.5 + 0.5 * sin(hitPos.x * 2.1 + hitPos.y * 1.9 + hitPos.z * 1.7));
    vec3 ceramicCol = mix(lapisGlazeCol, turqGlazeCol, turqVar * 0.44);
    vec3 bronzeCol = mix(uColorAccent, vec3(0.792, 0.627, 0.282), 0.58); // #CAA048
    vec3 mirrorFloorCol = mix(espressoShadow, travertineCol * 0.26, 0.35);

    vec3 baseAlbedo = mix(travertineCol, mirrorFloorCol, floorMask);
    baseAlbedo = mix(baseAlbedo, ceramicCol, masks.y);
    baseAlbedo = mix(baseAlbedo, bronzeCol, masks.x);

    float baseRough = mix(0.82, 0.32, masks.y * 0.85);
    baseRough = mix(baseRough, 0.22, floorMask * (1.0 - masks.x * 0.3));
    baseRough = mix(baseRough, 0.26, masks.x);
    float texScale = mix(8.5, 13.5, masks.z);
    float bumpAmp = mix(0.052, 0.018, max(masks.x, floorMask));

    ResSurfaceResponse surf = resSurfaceMaterial(
      hitPos,
      t,
      geomN,
      rd,
      keyDir,
      1.0,
      texScale,
      bumpAmp,
      baseAlbedo,
      baseRough,
      mix(12.0, 30.0, max(masks.x, floorMask))
    );
    vec3 n = surf.normal;

    float wrapDiff = clamp((dot(n, keyDir) + 0.24) / 1.24, 0.0, 1.0);
    vec3 halfVec = normalize(keyDir - rd);
    float spec = pow(max(0.0, dot(n, halfVec)), surf.specPow)
      * (0.16 + 0.28 * uHigh + 0.14 * uBeat)
      * (1.0 - surf.roughness * 0.55);
    float rim = pow(1.0 - max(0.0, dot(-rd, n)), 2.7);

    // Diagonal golden sunbeam pouring through the 8-pointed star oculus
    float span = 1.02 + 0.045 * bassBreath;
    float zBaySun = mod(hitPos.z + 2.3, 4.6) - 2.3;
    float dropT = max(1.56 * span - hitPos.y, 0.0);
    vec2 beamOff = vec2(hitPos.x, zBaySun) + dropT * vec2(0.32, 0.28);
    float beamStar = smoothstep(0.76 * span, 0.16 * span, mzOctagram(beamOff, 0.0));
    float beamAngle = clamp(dot(n, normalize(vec3(-0.32, 0.88, -0.28))) * 0.65 + 0.35, 0.15, 1.0);
    float sunGain = 0.52 + 0.44 * uBass * motion + 0.22 * uBeat;

    vec3 lit = mix(espressoShadow * 0.65, surf.albedo, (wrapDiff * 0.78 + 0.16) * surf.ao);
    lit += surf.albedo * bronzeCol * (beamStar * beamAngle * sunGain * (0.64 + 0.48 * floorMask));
    // Cool twilight lapis & turquoise bounce inside ceramic niches
    lit += mix(royalLapisSky, turqGlazeCol, 0.35) * (masks.y * (0.20 + 0.18 * uLowMid) * surf.ao);
    // Warm antique bronze specular & rim sheen along muqarnas & arch ribs
    lit += bronzeCol * (spec * (0.48 + 0.45 * masks.x) + rim * (0.16 + 0.24 * uHigh) * (0.35 + 0.65 * masks.x));
    lit += surf.sssGlow * 0.55;

    float fog = exp(-t * 0.132);
    col = mix(espressoShadow, lit, fog);
  }

  // Subtle volumetric golden sunbeam veil inside the sanctuary foreground bay
  float shaftSpan = 1.02 + 0.045 * bassBreath;
  float shaftAccum = 0.0;
  float shaftMaxT = hit ? min(t, 7.2) : 7.2;
  for (int si = 0; si < 4; si++) {
    float st = (float(si) + 0.4) * (shaftMaxT * 0.24);
    vec3 sp = ro + rd * st;
    float sBayZ = mod(sp.z + 2.3, 4.6) - 2.3;
    float sDrop = max(1.56 * shaftSpan - sp.y, 0.0);
    vec2 sOff = vec2(sp.x, sBayZ) + sDrop * vec2(0.32, 0.28);
    float sCone = exp(-dot(sOff, sOff) / max(0.34 * shaftSpan, 0.1));
    float heightMask = smoothstep(-1.55, -0.85, sp.y) * smoothstep(1.85 * shaftSpan, 1.45 * shaftSpan, sp.y);
    shaftAccum += sCone * heightMask;
  }
  col += mix(vec3(0.95, 0.78, 0.42), uColorAccent, 0.4) * (shaftAccum * (0.026 + 0.024 * uBass * motion + 0.014 * uBeat));

  col = col / (1.0 + col * 0.14);
  col *= smoothstep(1.38, 0.34, length(uv));
  fragColor = vec4(col, 1.0);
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
  // Deep tidal camera/horizon swell on bass/energy drops (0.2x–0.3x parallax, heavy ink-in-water release)
  float tidalSwell = 1.0 + (0.16 * uBass + 0.10 * uEnergy + 0.12 * uMotionGeoBloom) * motion;
  vec2 fieldUv = compRot(uv * tidalSwell - uMotionCurve * (uParallax.x * 0.45), uMotionRoll * 0.22);
  float r = length(fieldUv);

  // Deep atmospheric gradient + gentle undulating volumetric haze + mid harmonic inner-field warmth
  float hazeWave = 0.5 + 0.5 * sin(fieldUv.x * 2.4 + uMotionPhase * 0.24) * cos(fieldUv.y * 2.1 - uMotionPhase * 0.19);
  float depthHalo = exp(-r * 1.75) * (0.22 + 0.20 * uBass + 0.14 * uEnergy + 0.09 * uMid);
  float roomVeil = smoothstep(1.25, 0.12, r) * (0.08 + 0.08 * hazeWave + 0.06 * uEnergy + 0.05 * uHighMid);
  float fieldWarmth = clamp(0.18 * uLowMid + 0.24 * uHighMid, 0.0, 0.34);
  vec3 fieldBase = mix(uColorGround, uColorMid, 0.55 + 0.35 * hazeWave);
  if (uMotionMode == 5) {
    // Deep mossy-obsidian forest floor haze bias for Mycelial Canopy
    fieldBase = mix(fieldBase, vec3(0.032, 0.056, 0.040), 0.34);
  } else if (uMotionMode == 6) {
    // Deep midnight indigo-obsidian arena void for Honmoon Arena
    fieldBase = mix(fieldBase, vec3(0.022, 0.030, 0.082), 0.46);
  } else if (uMotionMode == 7) {
    // Deep smoked walnut & warm hearth-umber dusk haze for Luthier's Grain (never cold pure black)
    fieldBase = mix(fieldBase, vec3(0.088, 0.048, 0.024), 0.52);
  } else if (uMotionMode == 8) {
    // Deep Vesperine indigo ink (#16283F) fading smoothly into warm parchment horizon mist
    vec3 indigoInk = vec3(0.086, 0.157, 0.247);
    vec3 warmParchment = vec3(0.24, 0.21, 0.17);
    float horBand = exp(-pow((fieldUv.y + 0.04) * 3.4, 2.0));
    fieldBase = mix(fieldBase, mix(indigoInk, warmParchment, horBand * 0.34), 0.68);
  } else if (uMotionMode == 9) {
    // Deep Abbasid royal lapis twilight (#102142) overhead + espresso stone recesses (#140F0C)
    vec3 lapisSky = vec3(0.063, 0.129, 0.259);
    vec3 espressoRecess = vec3(0.078, 0.059, 0.047);
    fieldBase = mix(fieldBase, mix(espressoRecess, lapisSky, smoothstep(-0.25, 0.55, fieldUv.y)), 0.66);
  }
  vec3 fieldWarm = mix(fieldBase, mix(uColorAccent, uColorHighlight, 0.35), fieldWarmth * smoothstep(1.15, 0.15, r));
  if (uMotionMode == 7) {
    fieldWarm = mix(fieldBase, vec3(0.24, 0.14, 0.06), (0.35 + 0.35 * fieldWarmth) * smoothstep(1.18, 0.18, r));
  } else if (uMotionMode == 8) {
    fieldWarm = mix(fieldBase, mix(vec3(0.788, 0.635, 0.153), vec3(0.306, 0.561, 0.651), 0.35), (0.18 + 0.26 * fieldWarmth) * smoothstep(1.18, 0.22, r));
  } else if (uMotionMode == 9) {
    fieldWarm = mix(fieldBase, mix(vec3(0.792, 0.627, 0.282), vec3(0.165, 0.494, 0.518), 0.36), (0.16 + 0.24 * fieldWarmth) * smoothstep(1.18, 0.20, r));
  }
  fieldHaze = fieldWarm * (depthHalo + roomVeil);

  if (uMotionMode == 6) {
    // Faint, delicate woven diamond Honmoon barrier lattice curving softly overhead into distant arena haze
    vec2 domeUv = vec2(
      fieldUv.x / (1.0 + max(0.0, fieldUv.y) * 0.42),
      fieldUv.y * 0.86 - 0.11 * dot(fieldUv, fieldUv)
    );
    vec2 latCoord = vec2(domeUv.x + domeUv.y, domeUv.x - domeUv.y) * 5.2 + vec2(uMotionTravel * 0.06, -uMotionTravel * 0.04);
    float latDist = min(abs(fract(latCoord.x) - 0.5), abs(fract(latCoord.y) - 0.5));
    float latticeWeb = smoothstep(0.032, 0.004, latDist);
    float overheadFade = smoothstep(-0.42, 0.52, fieldUv.y) * smoothstep(1.22, 0.24, r);
    float chorusGlow = smoothstep(0.24, 0.74, clamp(uEnergy * 0.76 + uHighMid * 0.28, 0.0, 1.0));
    vec3 barrierTint = mix(uColorAccent, mix(uColorHighlight, vec3(0.74, 0.86, 0.96), 0.45), chorusGlow * 0.72);
    fieldHaze += barrierTint * (latticeWeb * overheadFade * (0.14 + 0.16 * uEnergy + 0.10 * uLowMid));
  }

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
    } else if (uMotionMode == 5 || uMotionMode == 6 || uMotionMode == 7 || uMotionMode == 8 || uMotionMode == 9) {
      starFlow = normalize(vec2(0.14 * sin(uMotionPhase * 0.32), 1.0));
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
      } else if (uMotionMode == 5 || uMotionMode == 6 || uMotionMode == 7 || uMotionMode == 8 || uMotionMode == 9) {
        // Canopy / Honmoon / Hearth / Vesperine / Mīzān: distant spores, dust, twilight motes, or oculus stars
        vec2 drift = vec2(sin(uMotionPhase * 0.15 + fl) * 0.08, -starTravel * (0.20 + fl * 0.06));
        p = fieldUv * (4.8 + fl * 2.1) + drift + vec2(fl * 11.7, fl * 4.9);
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

// Layer 3 — Ribbons (1.1x–1.2x parallax, elastic/trailing): delicate brass-and-silk arcs or mycelial hyphal filaments
vec3 evalLayer3Ribbons(vec2 uv, float motion) {
  // Trailing lag delta + banking tilt coupled directly to the Motion Conductor & mid harmonic lift
  vec2 lagDelta = (uMotionCurve - uMotionRibbonLag) * (uParallax.y * 0.62);
  float midLean = (uLowMid - uHighMid) * 0.11 * motion;
  float bankTilt = uMotionRibbonRoll * 0.32 + clamp(uMotionRollVel * 0.16, -0.34, 0.34) + midLean;
  vec2 ribUv = compRot(uv - uMotionCurve * (uParallax.y * 0.20) + lagDelta, bankTilt);

  if (uMotionMode == 5) {
    // Branching mycelial nerve filaments weaving softly beneath/between caps and pulsing on mid harmonics
    float tFlow = uMotionPhase * 0.38 * motion;
    float midPulse = (0.28 + 0.72 * clamp(uLowMid * 0.55 + uHighMid * 0.55, 0.0, 1.0)) * motion;
    float xWarp = ribUv.x * 3.1 + sin(ribUv.y * 4.5 - tFlow * 0.65) * 0.42;
    float yStem1 = -0.30 + 0.10 * sin(xWarp * 1.4 + tFlow * 0.9) + 0.05 * cos(xWarp * 3.1 - tFlow * 1.3) * midPulse;
    float yStem2 = -0.18 + 0.14 * cos(xWarp * 1.15 - tFlow * 0.7 + 1.4) + 0.06 * sin(xWarp * 2.8 + tFlow * 1.1) * midPulse;
    float yBranch = -0.06 + 0.18 * sin(xWarp * 2.2 + tFlow * 0.8 + sin(ribUv.x * 5.0) * 0.6);

    float dHypha1 = abs(ribUv.y - yStem1);
    float dHypha2 = abs(ribUv.y - yStem2);
    float dBranch = abs(ribUv.y - yBranch);

    float hCore1 = smoothstep(0.0046, 0.0006, dHypha1) * (0.24 + 0.26 * uLowMid + 0.18 * uBeat);
    float hVeil1 = exp(-dHypha1 * 48.0) * (0.06 + 0.18 * uLowMid);
    float hCore2 = smoothstep(0.0040, 0.0006, dHypha2) * (0.20 + 0.26 * uHighMid + 0.14 * uEnergy);
    float hVeil2 = exp(-dHypha2 * 52.0) * (0.05 + 0.16 * uHighMid);
    float hCore3 = smoothstep(0.0032, 0.0005, dBranch) * (0.14 + 0.22 * uMid);

    float veilFade = smoothstep(0.95, 0.24, abs(ribUv.x)) * smoothstep(0.68, -0.45, ribUv.y);
    vec3 warmIvory = mix(uColorHighlight, uColorAccent, 0.36);
    vec3 faintCeladon = mix(uColorHighlight, vec3(0.54, 0.76, 0.64), 0.44);
    vec3 mycoFilaments = warmIvory * (hCore1 + hVeil1) + faintCeladon * (hCore2 + hVeil2 + hCore3);
    return mycoFilaments * veilFade;
  }

  if (uMotionMode == 6) {
    // Honmoon Arena: Three synchronized liquid-light spirit-blade arc ribbons (Rumi, Mira, Zoey)
    float rH = length(ribUv);
    float thetaH = atan(ribUv.y, ribUv.x);
    float sweepBase = uMotionPhase * 0.56 * motion + uMid * 0.42 * motion;
    float midSwirl = (0.018 + 0.052 * uMid * motion) * sin(thetaH * 3.0 - uMotionPhase * 0.85);
    float bassRippleH = sin(rH * 10.0 - uMotionPhase * 1.15) * (0.012 * uBass + 0.008 * uBeat) * motion;

    vec3 triRibbons = vec3(0.0);
    vec3 tint0 = mix(uColorAccent, vec3(0.96, 0.83, 0.52), 0.42);
    vec3 tint1 = mix(uColorHighlight, vec3(0.90, 0.70, 0.82), 0.46);
    vec3 tint2 = mix(uColorHighlight, vec3(0.68, 0.87, 0.94), 0.46);

    for (int idx = 0; idx < 3; idx++) {
      float fi = float(idx);
      float arcHead = sweepBase + fi * 2.0943951 + 0.18 * sin(uMotionPhase * 0.4 + fi * 2.1);
      float arcPos = fract((arcHead - thetaH) / 6.2831853);
      float tailTaper = pow(max(1.0 - arcPos / 0.58, 0.0), 2.1) * smoothstep(0.0, 0.032, arcPos) * step(arcPos, 0.58);

      float rOrbit = 0.34 + fi * 0.068 + 0.026 * uBass * motion + midSwirl * (1.0 - fi * 0.2) + bassRippleH;
      float dArc = abs(rH - rOrbit);
      float coreLine = smoothstep(0.0046, 0.0007, dArc) * (0.30 + 0.24 * uHighMid + 0.22 * uBeat);
      float silkVeil = exp(-dArc * 52.0) * (0.08 + 0.22 * uMid + 0.12 * uEnergy);

      vec3 bladeTint = idx == 0 ? tint0 : (idx == 1 ? tint1 : tint2);
      triRibbons += bladeTint * (coreLine + silkVeil) * tailTaper;
    }

    float arenaMask = smoothstep(0.14, 0.26, rH) * smoothstep(0.76, 0.46, rH);
    return triRibbons * arenaMask;
  }

  if (uMotionMode == 7) {
    // Luthier's Grain: Plucked acoustic string harmonics — taut warm bronze-and-gut catenary arcs
    float pluckAmp = (0.14 + 0.86 * clamp(uMid * 0.62 + uLowMid * 0.35 + uHighMid * 0.35 + uBeat * 0.22, 0.0, 1.0)) * motion;
    float xSpan = clamp((ribUv.x + 0.90) / 1.80, 0.0, 1.0);
    float endEnvelope = sin(xSpan * 3.14159265);
    vec3 bronzeTint = mix(uColorAccent, vec3(0.88, 0.60, 0.26), 0.42);
    vec3 gutTint = mix(uColorHighlight, vec3(0.95, 0.85, 0.64), 0.44);

    vec3 stringHarmonics = vec3(0.0);
    for (int idx = 0; idx < 4; idx++) {
      float fi = float(idx);
      float yBase = idx == 0 ? -0.34 : (idx == 1 ? -0.16 : (idx == 2 ? 0.16 : 0.34));
      float archDir = idx < 2 ? 1.0 : -1.0;
      float catenary = archDir * 0.028 * (ribUv.x * ribUv.x - 0.36);
      float harmMode = 1.0 + mod(fi, 3.0);
      float stringWave = sin(xSpan * 3.14159265 * harmMode)
        * cos(uMotionPhase * (2.4 + fi * 0.85) - fi * 1.25)
        * 0.022
        * pluckAmp;
      float dStr = abs(ribUv.y - (yBase + catenary + stringWave));
      float strCore = smoothstep(0.0038, 0.0005, dStr) * (0.28 + 0.26 * uMid + 0.20 * uHigh);
      float strWarmth = exp(-dStr * 58.0) * (0.07 + 0.20 * pluckAmp);
      vec3 strCol = (idx == 0 || idx == 3) ? bronzeTint : gutTint;
      stringHarmonics += strCol * (strCore + strWarmth) * (0.45 + 0.55 * endEnvelope);
    }

    float edgeFade = smoothstep(0.96, 0.54, abs(ribUv.x)) * smoothstep(0.82, 0.42, abs(ribUv.y));
    return stringHarmonics * edgeFade;
  }

  if (uMotionMode == 8) {
    // Quiet Hours (Vesperine): Slow indigo-and-silver ink-in-water wisps curling gently between portal branches
    float tFlow = uMotionPhase * 0.24 * motion;
    float midBloom = (0.22 + 0.78 * clamp(uMid * 0.62 + uLowMid * 0.35 + uHighMid * 0.32, 0.0, 1.0)) * motion;
    float warp = ribUv.x * 2.4 + sin(ribUv.y * 3.8 - tFlow * 0.55) * 0.48;
    float yWisp1 = 0.08 + 0.14 * sin(warp * 1.15 + tFlow * 0.65) + 0.06 * cos(warp * 2.3 - tFlow * 0.9) * midBloom;
    float yWisp2 = -0.14 + 0.15 * cos(warp * 0.95 - tFlow * 0.52 + 1.2) + 0.05 * sin(warp * 2.1 + tFlow * 0.8) * midBloom;

    float dWisp1 = abs(ribUv.y - yWisp1);
    float dWisp2 = abs(ribUv.y - yWisp2);
    float core1 = smoothstep(0.0052, 0.0007, dWisp1) * (0.18 + 0.22 * uMid + 0.14 * uBeat);
    float veil1 = exp(-dWisp1 * 34.0) * (0.06 + 0.18 * uLowMid + 0.08 * uEnergy);
    float core2 = smoothstep(0.0046, 0.0006, dWisp2) * (0.16 + 0.22 * uHighMid + 0.10 * uEnergy);
    float veil2 = exp(-dWisp2 * 38.0) * (0.05 + 0.16 * uMid);

    vec3 indigoWisp = mix(vec3(0.086, 0.157, 0.247), vec3(0.306, 0.561, 0.651), 0.42);
    vec3 silverInk = mix(vec3(0.76, 0.80, 0.85), uColorHighlight, 0.34);
    float mask = smoothstep(0.96, 0.28, abs(ribUv.x)) * smoothstep(0.76, 0.12, abs(ribUv.y));
    return (indigoWisp * (core1 + veil1) + silverInk * (core2 + veil2)) * mask;
  }

  if (uMotionMode == 9) {
    // Mīzān: Fine interlacing gold-leaf geometric filaments tracing 8-point star harmonic arcs beneath the dome
    vec2 starUv = ribUv - vec2(0.0, 0.12);
    float rotA = uMotionPhase * 0.16 * motion;
    vec2 pA = compRot(starUv, rotA);
    vec2 pB = compRot(starUv, rotA + 0.78539816); // pi/4 rotated square -> interlocking Rub el Hizb octagram
    float midBloom = (0.18 + 0.82 * clamp(uMid * 0.64 + uLowMid * 0.35 + uHighMid * 0.35, 0.0, 1.0)) * motion;
    float rStar = 0.26 + 0.032 * uBass * motion + 0.022 * uMid * motion;
    float harmonicWave = 0.012 * midBloom * sin(atan(starUv.y, starUv.x) * 8.0 - uMotionPhase * 1.1);

    float sqA1 = max(abs(pA.x), abs(pA.y)) - (rStar + harmonicWave);
    float sqB1 = max(abs(pB.x), abs(pB.y)) - (rStar + harmonicWave);
    float sqA2 = max(abs(pA.x), abs(pA.y)) - (rStar * 1.38 - harmonicWave * 0.8);
    float sqB2 = max(abs(pB.x), abs(pB.y)) - (rStar * 1.38 - harmonicWave * 0.8);

    float dStarInner = abs(min(sqA1, sqB1));
    float dStarOuter = abs(min(sqA2, sqB2));
    float coreIn = smoothstep(0.0044, 0.0006, dStarInner) * (0.24 + 0.28 * uMid + 0.18 * uBeat);
    float veilIn = exp(-dStarInner * 46.0) * (0.06 + 0.18 * uLowMid + 0.10 * uEnergy);
    float coreOut = smoothstep(0.0038, 0.0005, dStarOuter) * (0.20 + 0.24 * uHighMid + 0.12 * uHigh);
    float veilOut = exp(-dStarOuter * 52.0) * (0.05 + 0.16 * uMid);

    vec3 goldLeaf = mix(vec3(0.792, 0.627, 0.282), uColorAccent, 0.45);
    vec3 travertineSilk = mix(vec3(0.769, 0.694, 0.576), uColorHighlight, 0.40);
    float starMask = smoothstep(0.10, 0.20, length(starUv)) * smoothstep(0.74, 0.44, length(starUv));
    return (goldLeaf * (coreIn + veilIn) + travertineSilk * (coreOut + veilOut)) * starMask;
  }

  float r = length(ribUv);
  float theta = atan(ribUv.y, ribUv.x);
  vec3 ribbons = vec3(0.0);

  float tFlow = uMotionPhase * 0.34 * motion;
  float lowMod = 0.012 + 0.078 * uLowMid * motion + 0.036 * uBass * motion;
  float highMod = 0.010 + 0.066 * uHighMid * motion + 0.026 * uHigh * motion;
  float bankWarp = clamp(uMotionRollVel * 0.04 + midLean * 0.12, -0.028, 0.028);
  // Broad smooth phase ripple propagated from bass swell across the ribbon chamber
  float bassRipple = sin(r * 9.0 - uMotionPhase * 1.15) * (0.014 * uBass + 0.008 * uBeat) * motion;
  float crestGlow = 1.0 + 0.58 * clamp(uEnergy * 0.85 + uBass * 0.65 - 0.40, 0.0, 1.0);
  float dropArcExpansion = (0.036 * uBass + 0.045 * uMotionGeoBloom) * motion;

  // Arc 1: Inner fine brass harmonic filament
  float r1 = 0.26 + dropArcExpansion + 0.042 * uBass * motion + 0.018 * uBeat * motion + bassRipple
    + lowMod * sin(2.0 * theta + tFlow * 1.1)
    + highMod * 0.42 * cos(5.0 * theta - tFlow * 1.55)
    + bankWarp * sin(theta);
  float d1 = abs(r - r1);
  float arcFade1 = 0.38 + 0.62 * smoothstep(-0.35, 0.85, sin(theta - tFlow * 0.62));
  float core1 = smoothstep(0.0042, 0.0006, d1);
  float veil1 = exp(-d1 * 56.0) * (0.09 + 0.19 * uLowMid + 0.18 * uBeat);
  ribbons += mix(uColorAccent, uColorHighlight, 0.35) * (core1 * (0.28 + 0.18 * uBeat) + veil1 * crestGlow) * arcFade1;

  // Arc 2: Mid silk-vellum harmonic wave
  float r2 = 0.37 + dropArcExpansion * 0.85 + 0.042 * uMid * motion + bassRipple * 0.85
    + highMod * sin(3.0 * theta - tFlow * 0.88 + 1.1)
    + lowMod * 0.46 * sin(6.0 * theta + tFlow * 1.28)
    - bankWarp * cos(theta);
  float d2 = abs(r - r2);
  float arcFade2 = 0.30 + 0.70 * smoothstep(-0.25, 0.90, cos(theta + tFlow * 0.46));
  float core2 = smoothstep(0.0046, 0.0007, d2);
  float veil2 = exp(-d2 * 44.0) * (0.07 + 0.18 * uHighMid + 0.12 * uEnergy);
  ribbons += mix(uColorHighlight, uColorAccent, 0.45) * (core2 * (0.22 + 0.16 * uEnergy) + veil2 * crestGlow) * arcFade2;

  // Arc 3: Outer whisper glass-and-brass halo
  float r3 = 0.48 + dropArcExpansion * 0.65 + 0.030 * uEnergy * motion + bassRipple * 0.65
    + (lowMod * 0.56 + highMod * 0.56) * cos(4.0 * theta + tFlow * 0.68 - 0.6);
  float d3 = abs(r - r3);
  float arcFade3 = 0.26 + 0.74 * smoothstep(-0.20, 0.85, sin(theta * 2.0 - tFlow * 0.50));
  float core3 = smoothstep(0.0034, 0.0005, d3);
  float veil3 = exp(-d3 * 58.0) * (0.05 + 0.16 * uHigh + 0.10 * uBeat);
  ribbons += uColorHighlight * (core3 * (0.16 + 0.14 * uHigh) + veil3 * crestGlow) * arcFade3;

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

  // Outward radial bloom / shockwave drift weighted lighter/quicker on micro-sparkle particles
  float shockwave = (uBass * 0.055 + uBeat * 0.030 + uMotionSparkle * 0.055) * smoothstep(0.08, 0.75, rShift) * motion;
  vec2 shockUv = shiftedUv * (1.0 - shockwave);

  // Local kinetic flow unit vector matching the active motion mode's true screen-space travel
  vec2 flowDir;
  if (uMotionMode == 0 || uMotionMode == 1) {
    flowDir = shiftedUv / rShift;
  } else if (uMotionMode == 2) {
    flowDir = vec2(shiftedUv.y, -shiftedUv.x) / rShift;
  } else if (uMotionMode == 5 || uMotionMode == 6 || uMotionMode == 7 || uMotionMode == 8) {
    // Upward-rising mycelial spores, arena lightstick motes, hearth embers, or Vesperine embers & canopy stars
    flowDir = normalize(vec2(0.18 * sin(uMotionPhase * 0.36 + shiftedUv.x * 2.2) - uMotionCurve.x * 0.22, 1.0));
  } else if (uMotionMode == 9) {
    // Mīzān sunlit limestone dust & antique brass flecks floating diagonally through the star oculus sunbeam
    flowDir = normalize(vec2(-0.34, -0.94));
  } else {
    flowDir = normalize(vec2(-0.86, 0.50) - uMotionCurve * 0.25);
  }
  vec2 perpDir = vec2(-flowDir.y, flowDir.x);

  // Subtle exposure-blur tail length extended softly by bass swell (kept especially restrained & clean on Chladni Plate mode 4)
  float tailFactor = uMotionMode == 4
    ? (1.75 + 0.22 * uBass * motion)
    : (2.75 + (clamp(uMotionVelocity * 1.95, 0.0, 2.50) + 0.85 * uBass) * motion);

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
      p = shockUv * zScale + vec2(fl * 4.13, -fl * 3.71);
    } else if (uMotionMode == 2) {
      // Spiral: rotating multi-depth vortex dust
      vec2 sp = compRot(shockUv, uMotionPhase * (0.11 + fl * 0.03) * motion);
      p = sp * (4.4 + fl * 3.2) + vec2(fl * 3.17, fl * 5.29);
    } else if (uMotionMode == 5 || uMotionMode == 6 || uMotionMode == 7 || uMotionMode == 8 || uMotionMode == 9) {
      // Canopy / Honmoon / Hearth / Vesperine / Mīzān: floating spores, dust, embers, or sunbeam flecks
      float gridScale = (uMotionMode == 7 || uMotionMode == 8 || uMotionMode == 9) ? (4.4 + fl * 2.8) : (4.8 + fl * 3.2);
      float riseRate = (uMotionMode == 8 || uMotionMode == 9) ? 0.11 : (uMotionMode == 7 ? 0.14 : 0.22);
      vec2 drift = vec2(
        0.16 * sin(uMotionPhase * 0.34 + fl * 2.1) + fl * 1.73,
        -uMotionTravel * (riseRate * uParallax.z / depth) - fl * 2.41
      );
      p = shockUv * gridScale * (1.0 - 0.03 * uBass * motion / depth) + drift;
    } else {
      // Orbit / Plate: brisk lateral foreground drift coupled to motion travel
      float gridScale = 4.6 + fl * 3.4;
      vec2 drift = vec2(
        uMotionTravel * (0.12 * uParallax.z / depth) + fl * 1.37,
        -uMotionTravel * (0.07 * uParallax.z / depth) - fl * 2.13
      );
      p = shockUv * gridScale * (1.0 - 0.04 * uBass * motion / depth) + drift;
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

      // Crisp hollow six-pointed star glints on select Quiet Hours motes
      if (uMotionMode == 8 && h1 > 0.80) {
        vec2 ad = abs(delta);
        float dStarA = max(ad.x * 0.866025 + delta.y * 0.5, -delta.y) - coreR * 1.05;
        float dStarB = max(ad.x * 0.866025 - delta.y * 0.5, delta.y) - coreR * 1.05;
        float hollowStar = smoothstep(0.012, 0.002, abs(min(dStarA, dStarB)));
        core = max(core * 0.45, hollowStar * 1.15);
      }

      float tailLen = coreR * tailFactor;
      float uTail = clamp(-s / max(tailLen, 1e-4), 0.0, 1.0);
      float tailWidth = coreR * mix(0.68, 0.20, uTail);
      float crossProfile = exp(-(perp * perp) / max(tailWidth * tailWidth * 0.65, 1e-5));
      float behindMask = smoothstep(coreR * 0.36, -coreR * 0.18, s);
      float tailDissolve = pow(1.0 - uTail, 2.2) * exp(-uTail * 1.4) * smoothstep(1.0, 0.80, uTail) * behindMask;
      float trail = crossProfile * tailDissolve * (0.34 + 0.22 * uEnergy + 0.12 * uBass * trebleScale);

      float twinkle = 0.58 + 0.42 * sin(uTime * (0.95 + h2 * 1.35) * motion + h1 * 25.0);
      float vocalBloom = uMotionMode == 6
        ? (0.10 + 0.18 * uHigh * trebleScale + 0.10 * uHighMid + 0.07 * uEnergy + 0.10 * uMotionSparkle * trebleScale)
        : (0.09 + 0.17 * uHigh * trebleScale + 0.06 * uEnergy + 0.09 * uMotionSparkle * trebleScale);
      float intensity = (core * 0.72 + glint * 0.45 + trail) * twinkle * alpha * vocalBloom / depth;
      vec3 moteAccent = uColorAccent;
      if (uMotionMode == 5) {
        moteAccent = mix(uColorAccent, vec3(0.54, 0.78, 0.64), smoothstep(0.52, 0.96, fract(h2 * 13.7)));
      } else if (uMotionMode == 6) {
        vec3 pearlMote = mix(vec3(0.88, 0.74, 0.84), vec3(0.70, 0.88, 0.96), fract(h1 * 23.1));
        moteAccent = mix(uColorAccent, pearlMote, smoothstep(0.35, 0.92, fract(h2 * 13.7)) * (0.45 + 0.55 * uEnergy));
      } else if (uMotionMode == 7) {
        // Sunlit honey cabin dust & rare warm hearth embers
        vec3 hearthEmber = vec3(0.92, 0.46, 0.18);
        moteAccent = mix(uColorAccent, hearthEmber, smoothstep(0.72, 0.98, fract(h2 * 13.7)));
      } else if (uMotionMode == 8) {
        // Quiet Hours crimson-amber rising embers (#A63A3A) & lumenfruit gold motes (#C9A227)
        vec3 emberCrimson = vec3(0.651, 0.227, 0.227);
        moteAccent = mix(vec3(0.788, 0.635, 0.153), emberCrimson, smoothstep(0.56, 0.95, fract(h2 * 13.7)));
      } else if (uMotionMode == 9) {
        // Mīzān sunlit limestone dust & antique brass flecks concentrated along the diagonal sunbeam
        float beamProx = exp(-abs(dot(shiftedUv - vec2(0.05, 0.18), normalize(vec2(0.92, -0.38)))) * 2.8);
        intensity *= (0.48 + 0.95 * beamProx);
        moteAccent = mix(vec3(0.769, 0.694, 0.576), vec3(0.792, 0.627, 0.282), smoothstep(0.42, 0.92, fract(h2 * 13.7)));
      }
      vec3 tint = mix(uColorHighlight, moteAccent, fract(h2 * 13.7));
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

    // Sweeping raking key sheen across the viewport + heavy asymmetric light burst on drop impacts
    float dropBloomSurge = 1.0 + 0.65 * smoothstep(0.35, 1.05, uBass + uEnergy * 0.5) + 0.52 * uMotionLightBurst;
    float keySweep = clamp(dot(uv, keyDir.xy) * 0.65 + 0.45, 0.0, 1.0);
    float crowdHighlightDamp = 1.0 - smoothstep(0.55, 1.05, heroLuma) * 0.62;
    float rakingWash = pow(keySweep, 2.2) * (0.034 + 0.052 * uHigh + 0.044 * uBass + 0.044 * uBeat)
      * (1.0 - smoothstep(0.68, 1.15, heroLuma) * 0.42);
    vec3 warmBassTint = mix(uColorHighlight, uColorAccent, clamp(0.32 + 0.38 * uBass, 0.0, 0.72));
    col += warmBassTint
      * (rakingWash * uLightingWeight * dropBloomSurge * (0.45 + 0.55 * heroLuma + 0.42 * ridgePresence));

    // Restrained treble specular edge glint kissing illuminated fractal ridges (damped on bright clusters)
    float trebleGlint = pow(keySweep, 3.6) * (0.038 * uHigh * motion)
      * (0.26 + 0.62 * ridgePresence + 0.28 * heroLuma) * crowdHighlightDamp;
    col += uColorHighlight * (trebleGlint * uLightingWeight);

    // Soft directional Fresnel rim glow along screen periphery catching beat & treble
    float edgeDist = length(uv - uMotionCurve * 0.12);
    float rimBand = smoothstep(0.32, 0.88, edgeDist) * smoothstep(1.36, 0.72, edgeDist);
    float rimDir = 0.45 + 0.55 * keySweep;
    col += mix(uColorAccent, uColorHighlight, 0.45 - 0.18 * uBass) * (rimBand * rimDir * (0.032 + 0.058 * uHigh + 0.075 * uBeat) * uLightingWeight * dropBloomSurge);

    // Gentle volumetric depth fog anchored at the active motion vanishing point
    float vpGlow = exp(-length(uv - uMotionCurve * 0.28) * 2.3) * (0.030 + 0.068 * uBass + 0.052 * uEnergy);
    col += mix(uColorMid, uColorHighlight, 0.38) * (vpGlow * uLightingWeight * dropBloomSurge * exp(-heroLuma * 2.2));

    if (uMotionMode == 6) {
      // Sweeping arena rim beams & pearlescent prism sheen kept crisp via shadow-pocket damping
      float beamSweep = sin(uMotionPhase * 0.46 * motion + uMotionRoll * 0.8) * 0.48;
      vec2 beamDirL = normalize(vec2(0.52 + beamSweep * 0.35, 0.85));
      vec2 beamDirR = normalize(vec2(-0.52 + beamSweep * 0.35, 0.85));
      float coneL = pow(max(0.0, dot(normalize(uv - vec2(-0.62, -0.68)), beamDirL)), 9.0);
      float coneR = pow(max(0.0, dot(normalize(uv - vec2(0.62, -0.68)), beamDirR)), 9.0);
      float beamMask = (coneL + coneR) * exp(-heroLuma * 1.45) * (0.045 + 0.065 * uEnergy + 0.055 * uBeat);
      vec3 prismBeamTint = mix(uColorAccent, vec3(0.78, 0.86, 0.96), smoothstep(0.24, 0.74, uEnergy));
      col += prismBeamTint * (beamMask * uLightingWeight);
    } else if (uMotionMode == 7) {
      // Late-afternoon barn-window directional sun shaft + creamy amber bounce warmth
      float sunAngle = dot(uv - uMotionCurve * 0.14, normalize(vec2(0.68, 0.73)));
      float barnShaft = exp(-abs(dot(uv - vec2(0.18, 0.20), normalize(vec2(-0.73, 0.68)))) * 3.6)
        * smoothstep(-0.35, 0.75, sunAngle);
      vec3 amberBounce = mix(uColorHighlight, vec3(0.95, 0.76, 0.44), 0.45);
      col += amberBounce * (barnShaft * (0.045 + 0.042 * uBass + 0.032 * uHigh) * uLightingWeight);
    } else if (uMotionMode == 8) {
      // Quiet Hours soft lumenfruit lantern radial warmth + twilight indigo shadow fill
      float lanternHaloL = exp(-length(uv - vec2(-0.32, 0.12) - uMotionCurve * 0.10) * 3.2);
      float lanternHaloR = exp(-length(uv - vec2(0.32, 0.12) - uMotionCurve * 0.10) * 3.2);
      vec3 lumenWarmth = vec3(0.788, 0.635, 0.153);
      vec3 indigoFill = vec3(0.086, 0.157, 0.247);
      col += lumenWarmth * ((lanternHaloL + lanternHaloR) * (0.038 + 0.056 * uBass + 0.032 * uBeat) * uLightingWeight * exp(-heroLuma * 1.6));
      col += indigoFill * (0.035 * exp(-heroLuma * 2.4) * uLightingWeight);
    } else if (uMotionMode == 9) {
      // Mīzān dramatic diagonal golden oculus sunbeam pouring downward + cool royal lapis fill
      float oculusAxis = dot(uv - vec2(0.04, 0.28) - uMotionCurve * 0.08, normalize(vec2(0.92, -0.38)));
      float oculusRay = exp(-abs(oculusAxis) * 3.2) * smoothstep(0.68, -0.58, uv.y);
      vec3 bronzeSun = mix(vec3(0.792, 0.627, 0.282), uColorHighlight, 0.35);
      vec3 lapisCrevice = vec3(0.063, 0.129, 0.259);
      col += bronzeSun * (oculusRay * (0.048 + 0.054 * uBass + 0.036 * uBeat) * uLightingWeight);
      col += lapisCrevice * (0.028 * exp(-heroLuma * 2.2) * uLightingWeight);
    }

    // Curve-coupled optical vignette framing the chamber (softly pulled in during pre-drop buildup)
    float tensionCue = clamp(uMotionTension, 0.0, 1.0);
    float vignetteDepth = clamp((0.34 + uMotionVignettePull) * uLightingWeight, 0.0, 0.65);
    float vignette = mix(1.0, smoothstep(1.48 - 0.10 * tensionCue, 0.40, edgeDist), vignetteDepth);
    col *= vignette;
  }

  float expMod = (uMotionExposure > 0.05) ? clamp(uMotionExposure, 0.90, 1.26) : 1.0;
  col *= expMod;

  if (uMotionMode == 6 || uMotionMode == 7 || uMotionMode == 8 || uMotionMode == 9) {
    // Refined ACES Filmic highlight roll-off preserves crisp Honmoon arcs, barn-window warmth, lumenfruit bloom, and Abbasid sunbeam
    vec3 acesX = max(col * 1.12, 0.0);
    col = (acesX * (2.51 * acesX + 0.03)) / (acesX * (2.43 * acesX + 0.59) + 0.14);
    col = clamp(col, 0.0, 1.0);
  } else {
    // Soft-knee highlight compression preserves dark/midtone mood while keeping dense luminous peaks under 1.0
    const float compKnee = 0.74;
    vec3 compOver = max(col - compKnee, 0.0);
    col = min(col, compKnee) + (0.26 * compOver) / (0.26 + compOver);
    col = col / (1.0 + col * 0.06);
  }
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
    case 'mycelial-canopy':
      body = MYCELIAL_CANOPY_FRAGMENT_SOURCE;
      break;
    case 'honmoon-arena':
      body = HONMOON_ARENA_FRAGMENT_SOURCE;
      break;
    case 'luthiers-grain':
      body = LUTHIERS_GRAIN_FRAGMENT_SOURCE;
      break;
    case 'quiet-hours':
      body = QUIET_HOURS_FRAGMENT_SOURCE;
      break;
    case 'mizan':
      body = MIZAN_FRAGMENT_SOURCE;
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
    shaderId === 'kaleido-torus' ||
    shaderId === 'mycelial-canopy' ||
    shaderId === 'quiet-hours' ||
    shaderId === 'mizan';
  const patinaHeader = use3dPatina ? `${RESONANCE_SURFACE_PATINA_GLSL}\n` : '';

  return `#version 300 es\n${qualityDefines}${COMMON_UNIFORMS_HEADER}\n${patinaHeader}${body}`;
}
