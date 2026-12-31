import type {FractalParams, RealmId, Vec3} from './realms';

export interface CameraState {
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  vel: Vec3;
  yawVel: number;
  pitchVel: number;
  boostLevel: number;
}

export interface FlightInput {
  forward: number;
  right: number;
  up: number;
  /** Target angular look rate (rad/s) from keys or analog right stick */
  yawRate: number;
  pitchRate: number;
  /** Direct angular impulse (rad) from pointer drag, smoothed over short damping window */
  pointerYaw: number;
  pointerPitch: number;
  /** Smooth zoom/dolly impulse along forward axis (e.g. mouse wheel / trackpad scroll) */
  dollyImpulse: number;
  /** Continuous boost intensity 0..1 */
  boost: number;
  /** Flight glide smoothness 0 (snappy) .. 1 (ultra-silky inertia) */
  smoothness?: number;
}

export function createCameraState(pos: Vec3, yaw: number, pitch: number, roll = 0): CameraState {
  return {
    pos: {...pos},
    yaw,
    pitch,
    roll,
    vel: {x: 0, y: 0, z: 0},
    yawVel: 0,
    pitchVel: 0,
    boostLevel: 0,
  };
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Shortest-path angular damping across the -PI..PI wrap seam.
 */
export function dampAngle(current: number, target: number, lambda: number, dt: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export function vecLength(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function getCameraBasis(
  yaw: number,
  pitch: number,
  roll = 0,
): {
  forward: Vec3;
  right: Vec3;
  up: Vec3;
} {
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);
  const sinY = Math.sin(yaw);
  const cosY = Math.cos(yaw);

  // Looking down -Z when yaw = 0, pitch = 0
  const forward: Vec3 = {
    x: sinY * cosP,
    y: sinP,
    z: -cosY * cosP,
  };
  const baseRight: Vec3 = {
    x: cosY,
    y: 0,
    z: sinY,
  };
  const baseUp: Vec3 = {
    x: -sinY * sinP,
    y: cosP,
    z: cosY * sinP,
  };

  if (Math.abs(roll) < 1e-6) {
    return {forward, right: baseRight, up: baseUp};
  }

  const cosR = Math.cos(roll);
  const sinR = Math.sin(roll);
  const right: Vec3 = {
    x: baseRight.x * cosR + baseUp.x * sinR,
    y: baseRight.y * cosR + baseUp.y * sinR,
    z: baseRight.z * cosR + baseUp.z * sinR,
  };
  const up: Vec3 = {
    x: baseUp.x * cosR - baseRight.x * sinR,
    y: baseUp.y * cosR - baseRight.y * sinR,
    z: baseUp.z * cosR - baseRight.z * sinR,
  };
  return {forward, right, up};
}

/**
 * Pure TypeScript signed distance estimator matching our GLSL raymarcher,
 * used for collision safety (preventing camera clipping inside solid fractals)
 * and accurate live proximity readouts.
 */
export function estimateFractalDistance(
  p: Vec3,
  realmId: RealmId,
  params: FractalParams,
): number {
  switch (realmId) {
    case 'mandelbulb': {
      let zx = p.x;
      let zy = p.y;
      let zz = p.z;
      let dr = 1.0;
      let r = 0.0;
      const power = clamp(params.power, 2.5, 14.0);
      for (let i = 0; i < 6; i++) {
        r = Math.hypot(zx, zy, zz);
        if (r > 2.0) break;
        const safeR = Math.max(r, 1e-6);
        const theta = Math.acos(clamp(zy / safeR, -1.0, 1.0));
        const phi = Math.atan2(zz, zx);
        dr = Math.pow(safeR, power - 1.0) * power * dr + 1.0;
        const zr = Math.pow(safeR, power);
        const nt = theta * power;
        const np = phi * power;
        zx = zr * Math.sin(nt) * Math.cos(np) + p.x;
        zy = zr * Math.cos(nt) + p.y;
        zz = zr * Math.sin(nt) * Math.sin(np) + p.z;
      }
      if (r < 1e-6) return 0;
      return (0.5 * Math.log(r) * r) / Math.max(dr, 1e-6);
    }
    case 'menger': {
      const boxDist = (x: number, y: number, z: number, b: number) => {
        const qx = Math.abs(x) - b;
        const qy = Math.abs(y) - b;
        const qz = Math.abs(z) - b;
        return (
          Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
          Math.min(Math.max(qx, Math.max(qy, qz)), 0)
        );
      };
      let d = boxDist(p.x, p.y, p.z, 1.05);
      let s = 1.0;
      const ratio = clamp(params.power, 2.2, 3.8);
      for (let m = 0; m < 4; m++) {
        const ax = ((((p.x * s) % 2) + 2) % 2) - 1;
        const ay = ((((p.y * s) % 2) + 2) % 2) - 1;
        const az = ((((p.z * s) % 2) + 2) % 2) - 1;
        s *= ratio;
        const rx = Math.abs(1 - 3 * Math.abs(ax));
        const ry = Math.abs(1 - 3 * Math.abs(ay));
        const rz = Math.abs(1 - 3 * Math.abs(az));
        const da = Math.max(rx, ry);
        const db = Math.max(ry, rz);
        const dc = Math.max(rz, rx);
        const c = (Math.min(da, Math.min(db, dc)) - 1.0) / s;
        if (c > d) d = c;
      }
      return d;
    }
    case 'apollonian': {
      let x = p.x;
      let y = p.y;
      let z = p.z;
      let scale = 1.0;
      const invScale = clamp(params.power, 1.05, 1.8);
      for (let i = 0; i < 6; i++) {
        x = -1.0 + 2.0 * (0.5 * x + 0.5 - Math.floor(0.5 * x + 0.5));
        y = -1.0 + 2.0 * (0.5 * y + 0.5 - Math.floor(0.5 * y + 0.5));
        z = -1.0 + 2.0 * (0.5 * z + 0.5 - Math.floor(0.5 * z + 0.5));
        const r2 = x * x + y * y + z * z;
        const k = invScale / Math.max(r2, 0.12);
        x *= k;
        y *= k;
        z *= k;
        scale *= k;
      }
      return (0.25 * Math.abs(y)) / Math.max(scale, 1e-5);
    }
    case 'kleinian': {
      let x = p.x;
      let y = p.y;
      let z = p.z;
      let dr = 1.0;
      const scale = -clamp(params.power, 1.8, 3.0);
      const fold = clamp(params.scale, 0.6, 1.5);
      for (let i = 0; i < 8; i++) {
        x = clamp(x, -fold, fold) * 2.0 - x;
        y = clamp(y, -fold, fold) * 2.0 - y;
        z = clamp(z, -fold, fold) * 2.0 - z;
        const r2 = x * x + y * y + z * z;
        if (r2 < 0.25) {
          x *= 4.0;
          y *= 4.0;
          z *= 4.0;
          dr *= 4.0;
        } else if (r2 < 1.0) {
          const inv = 1.0 / r2;
          x *= inv;
          y *= inv;
          z *= inv;
          dr *= inv;
        }
        x = x * scale + p.x;
        y = y * scale + p.y;
        z = z * scale + p.z;
        dr = dr * Math.abs(scale) + 1.0;
      }
      return Math.max(
        0,
        (Math.hypot(x, y, z) - Math.abs(scale - 1.0)) / Math.max(Math.abs(dr), 1e-5) -
          Math.pow(Math.abs(scale), -7),
      );
    }
    case 'mycelial': {
      const smin = (a: number, b: number, k: number) => {
        const h = clamp(0.5 + (0.5 * (b - a)) / Math.max(k, 1e-4), 0, 1);
        return b + (a - b) * h - k * h * (1 - h);
      };
      const fract01 = (v: number) => v - Math.floor(v);
      const hash21 = (x: number, y: number) => {
        let px = fract01(x * 123.34);
        let py = fract01(y * 456.21);
        const d = px * (px + 45.32) + py * (py + 45.32);
        px += d;
        py += d;
        return fract01(px * py);
      };
      const floorY = (x: number, z: number) => {
        const swell =
          0.15 * Math.sin(x * 0.713998 + z * 0.713998) +
          0.1 * Math.cos(z * 0.713998 - x * 0.713998) +
          0.04 * Math.sin(x * 2.141995 - z * 1.427997);
        const root =
          Math.pow(0.5 + 0.5 * Math.sin(x * 2.141995 + Math.cos(z * 1.427997)), 3) * 0.035;
        return -1.48 + swell + root;
      };
      const S = 4.4;
      const capSpanScale = clamp(params.scale, 0.65, 1.45);
      const gillDensity = clamp(params.power, 2.0, 4.5);

      const evalMushroom = (cx: number, cz: number, ix: number, iz: number) => {
        const h1 = hash21(ix, iz);
        const h2 = hash21(ix * 1.73 + 11.3, iz * 1.73 + 5.7);
        const H = 1.98 + (2.74 - 1.98) * h1;
        const R = (1.06 + (1.44 - 1.06) * h2) * capSpanScale;
        const fy = floorY(cx, cz);
        const mx = p.x - cx;
        const my = p.y - fy;
        const mz = p.z - cz;
        const xzDist = Math.hypot(mx, mz);
        const cylBound = Math.max(xzDist - (R + 0.32), Math.abs(my - H * 0.52) - (H * 0.62 + 0.35));
        if (cylBound > 0.32) return cylBound * 0.92;

        const leanMag = 0.07 + (0.24 - 0.07) * h2;
        const lx = Math.cos(h1 * 6.28318) * leanMag;
        const lz = Math.sin(h1 * 6.28318) * leanMag;
        const topFactor = Math.sin(2.5) * 0.65 + 0.35;
        const tox = lx * topFactor;
        const toz = lz * topFactor;

        const u = clamp(my / H, 0, 1);
        const spScale = Math.sin(u * 2.5) * 0.65 + u * u * 0.35;
        const srx = mx - lx * spScale;
        const srz = mz - lz * spScale;
        const stemR = 0.145 + 0.115 * Math.pow(1 - u, 2.3) + 0.045 * Math.pow(u, 3);
        const dStem = Math.max(Math.hypot(srx, srz) - stemR, Math.max(-my - 0.18, my - (H + 0.06)));

        const cxLocal = mx - tox;
        const cyLocal = my - H;
        const czLocal = mz - toz;
        const rc = Math.hypot(cxLocal, czLocal);
        const rn = rc / R;
        const domeY = 0.5 * R * (1 - 0.9 * Math.pow(clamp(rn, 0, 1.28), 1.66));
        const underY = -0.1 * R + 0.28 * R * (1 - clamp(rn, 0, 1.15));
        const midY = 0.5 * (domeY + underY);
        const halfH = Math.max(0.018, 0.5 * (domeY - underY));
        const dRad = rc - R;
        const dVert = Math.abs(cyLocal - midY) - halfH;
        const dCapShell =
          Math.hypot(Math.max(dRad, 0), Math.max(dVert, 0)) + Math.min(Math.max(dRad, dVert), 0) - 0.024;
        const gillPhi = Math.atan2(czLocal, cxLocal) + h2 * 6.28318;
        const primaryGill = 0.5 + 0.5 * Math.cos(gillPhi * (12 * gillDensity) + 0.28 * Math.sin(gillPhi * 6));
        const underZone =
          clamp((midY + 0.025 - cyLocal) / Math.max(midY + 0.025 - (underY + 0.02), 1e-4), 0, 1) *
          clamp((rn - 0.14) / 0.14, 0, 1) *
          clamp((1.03 - rn) / 0.13, 0, 1);
        const dCap = (dCapShell - underZone * primaryGill * 0.044) * 0.72;
        return smin(dCap, dStem, 0.085);
      };

      const rawIdAx = Math.floor(p.x / S + 0.5);
      const rawIdAz = Math.floor(p.z / S + 0.5);
      const rawIdBx = Math.floor(p.x / S) + 0.5;
      const rawIdBz = Math.floor(p.z / S) + 0.5;

      const wrapAz = ((rawIdAz % 2) + 2) % 2;
      const wrapBz = (((rawIdBz - 0.5) % 2) + 2) % 2 + 0.5;

      const dA = evalMushroom(rawIdAx * S, rawIdAz * S, rawIdAx, wrapAz);
      const dB = evalMushroom(rawIdBx * S, rawIdBz * S, rawIdBx, wrapBz);
      const dFungi = smin(dA, dB, 0.14);
      const dFloor = (p.y - floorY(p.x, p.z)) * 0.85;
      return smin(dFungi, dFloor, 0.24);
    }
    case 'prism-sanctuary': {
      const smin = (a: number, b: number, k: number) => {
        const h = clamp(0.5 + (0.5 * (b - a)) / Math.max(k, 1e-4), 0, 1);
        return b + (a - b) * h - k * h * (1 - h);
      };
      const smoothstep = (edge0: number, edge1: number, x: number) => {
        const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
        return t * t * (3 - 2 * t);
      };
      const fract01 = (v: number) => v - Math.floor(v);

      const span = clamp(params.scale, 0.76, 1.34);
      const filigree = clamp(params.power, 2.2, 3.8);
      const ax = Math.abs(p.x);
      const ay = p.y;
      const zBay = (((p.z + 1.6) % 3.2) + 3.2) % 3.2 - 1.6;

      // Stepped obsidian sanctuary floor & side plinths with inlaid aisle seams
      const plinthStep = smoothstep(1.36 * span, 1.44 * span, ax) * 0.24;
      const dFloorBase = p.y + (1.6 - plinthStep);
      const dAisleInner = Math.abs(ax - 0.66 * span);
      const dAisleOuter = Math.abs(ax - 1.24 * span);
      const dZSeam = Math.abs(zBay);
      const floorSeamDist = Math.min(dAisleInner, dAisleOuter, dZSeam);
      const floorGroove = smoothstep(0.032, 0.006, floorSeamDist) * 0.008;
      const dFloor = (dFloorBase + floorGroove) * 0.85;

      // Pointed faceted sanctuary arch volume
      const dWall = 1.9 * span - ax;
      const dSlope1 = 2.2 * span - (ax * 0.8 + Math.max(ay - 0.1, 0) * 0.6);
      const dSlope2 = 2.02 * span - (ax * 0.56 + Math.max(ay - 0.55, 0) * 0.83);
      const dArchAir = smin(dWall, smin(dSlope1, dSlope2, 0.13), 0.13);

      // Interlocking 45-degree diamond lattice & 3-step KIFS beveled coffers
      const sArc = ay + (1.9 * span - ax) * 0.92;
      const uv45x = 0.70710678 * (zBay + sArc);
      const uv45y = 0.70710678 * (zBay - sArc);
      const latticeFreq = 0.68 * (filigree / 3.0);
      const dCellX = Math.abs(fract01(uv45x * latticeFreq) - 0.5) / latticeFreq;
      const dCellY = Math.abs(fract01(uv45y * latticeFreq) - 0.5) / latticeFreq;
      const mullionDist = Math.min(dCellX, dCellY);
      const mullionBar = smoothstep(0.056, 0.018, mullionDist);

      let kqx = dCellX;
      let kqy = dCellY;
      let kScale = 1.0;
      for (let k = 0; k < 3; k++) {
        kqx = Math.abs(kqx - 0.16 / kScale);
        kqy = Math.abs(kqy - 0.16 / kScale);
        if (kqx < kqy) {
          const tmp = kqx;
          kqx = kqy;
          kqy = tmp;
        }
        kScale *= 2.05;
      }
      const subMullion = smoothstep(0.022, 0.005, Math.min(kqx, kqy));
      const cofferPocket = smoothstep(0.036, 0.145, mullionDist) * 0.115;
      const kifsBevel = subMullion * 0.018;
      const ribSuppress = 1.0 - smoothstep(0.24, 0.1, Math.abs(zBay));
      const dBayVault =
        (dArchAir + cofferPocket - mullionBar * 0.036 * ribSuppress - kifsBevel * ribSuppress) * 0.7;

      // Champagne-gold structural transverse ribs
      const ribQx = dArchAir - 0.19;
      const ribQy = Math.abs(zBay) - 0.088;
      const dRibRaw =
        Math.hypot(Math.max(ribQx, 0), Math.max(ribQy, 0)) + Math.min(Math.max(ribQx, ribQy), 0) - 0.022;
      const ribFlute = smoothstep(0.042, 0.01, Math.abs(dArchAir - 0.12)) * 0.014;
      const dRib = dRibRaw + ribFlute;

      // Faceted diamond keystone anchored at vault apex
      const dKeystone =
        (Math.abs(p.x) * 0.86 + Math.abs(p.y - 2.34 * span) * 0.52 + Math.abs(zBay) * 0.86 - 0.18) * 0.78;

      let dArchStruct = smin(dBayVault, dRib, 0.032);
      dArchStruct = smin(dArchStruct, dKeystone, 0.026);
      return smin(dArchStruct, dFloor, 0.065);
    }
    case 'vesperine': {
      const smin = (a: number, b: number, k: number) => {
        const h = clamp(0.5 + (0.5 * (b - a)) / Math.max(k, 1e-4), 0, 1);
        return b + (a - b) * h - k * h * (1 - h);
      };
      const span = clamp(params.scale, 0.78, 1.32);
      const ax = Math.abs(p.x);
      const zBay = (((p.z + 2.1) % 4.2) + 4.2) % 4.2 - 2.1;

      // Exact Z-period (4.2) undulating mossy garden floor
      const floorY =
        -1.48 +
        0.08 * Math.sin(p.x * 1.1) * Math.cos(p.z * 1.4959965) +
        0.04 * Math.cos(p.x * 2.2 + p.z * 1.4959965);
      const dFloor = (p.y - floorY) * 0.85;

      // Intertwined charcoal-bark portal arches flanking the nave
      const hNorm = clamp((p.y + 1.55) / (3.25 * span), 0, 1);
      const archX = 1.28 * span * (1.0 - Math.pow(hNorm, 1.55));
      const trunkR = 0.165 - 0.065 * hNorm;
      const coilAngle = hNorm * 9.424778 + (p.x >= 0 ? 0.35 : -0.35);
      const dxArch = ax - archX;
      const dMain =
        Math.max(Math.hypot(dxArch, zBay) - trunkR, p.y - 1.74 * span) * 0.72;
      const oxA = 0.078 * Math.cos(coilAngle);
      const ozA = 0.078 * Math.sin(coilAngle);
      const dVineA =
        Math.max(Math.hypot(dxArch - oxA, zBay - ozA) - trunkR * 0.56, p.y - 1.72 * span) * 0.72;
      const dVineB =
        Math.max(Math.hypot(dxArch + oxA, zBay + ozA) - trunkR * 0.52, p.y - 1.72 * span) * 0.72;
      const dArch = smin(dMain, smin(dVineA, dVineB, 0.05), 0.055);

      // Hanging golden lumenfruit orbs
      const dOrbInner = Math.hypot(ax - 0.68 * span, p.y - 0.68 * span, zBay) - 0.115;
      const dOrbOuter = Math.hypot(ax - 0.94 * span, p.y - 0.92 * span, zBay - 0.85) - 0.095;
      const dOrbCrown = Math.hypot(p.x, p.y - 1.38 * span, zBay) - 0.135;
      const dOrbs = Math.min(dOrbInner, dOrbOuter, dOrbCrown);

      // Matte turquoise hydrangea cushion mounds around arch base
      const dHydA = Math.hypot(ax - 1.24 * span, p.y - (floorY + 0.16), Math.abs(zBay) - 0.48) - 0.21;
      const dHydB = Math.hypot(ax - 1.04 * span, p.y - (floorY + 0.12), Math.abs(zBay) - 0.88) - 0.17;
      const dHyd = Math.min(dHydA, dHydB);

      return smin(Math.min(dArch, dOrbs), smin(dFloor, dHyd, 0.08), 0.09);
    }
    case 'mizan': {
      const smin = (a: number, b: number, k: number) => {
        const h = clamp(0.5 + (0.5 * (b - a)) / Math.max(k, 1e-4), 0, 1);
        return b + (a - b) * h - k * h * (1 - h);
      };
      const span = clamp(params.scale, 0.82, 1.28);
      const ax = Math.abs(p.x);
      const zBay = (((p.z + 2.3) % 4.6) + 4.6) % 4.6 - 2.3;
      const az = Math.abs(zBay);
      const rHoriz = Math.hypot(p.x, zBay);

      // Calm inlaid courtyard stone floor at y = -1.52
      const dFloor = (p.y + 1.52) * 0.90;

      // Soaring pointed Abbasid dome shell above y = 0.18*span, open at 8-pointed star oculus & arch bays
      const cOff = 0.36 * span;
      const rArc = 2.46 * span;
      const distArc = Math.hypot(rHoriz + cOff, p.y - 0.18 * span);
      const dDomeRaw = Math.max((rArc - 0.14 * span) - distArc, distArc - (rArc + 0.16 * span));
      const dDome = Math.max(dDomeRaw, 0.18 * span - p.y);

      // Carve 8-pointed star oculus cylinder from apex
      const sqA = Math.max(ax, az);
      const sqB = Math.max(Math.abs(p.x + zBay), Math.abs(p.x - zBay)) * 0.70710678;
      const dOculusCut = Math.min(sqA, sqB) - 0.56 * span;
      let dDomeVault = Math.max(dDome, -Math.max(dOculusCut, 1.55 * span - p.y));

      // N/S horseshoe-lancet archway screen at zBay = +-2.30 & E/W colonnade walls at |x| = 2.12*span
      const archPinch = p.y < -0.25 * span ? 0.92 : 1.0;
      const archH = Math.max(0, p.y + 0.25 * span) * 0.78;
      const dNsArchOpening = Math.hypot(ax / archPinch, archH) - 1.16 * span;
      const dZScreen = Math.max(Math.max(Math.abs(az - 2.3) - 0.34, p.y - 0.58 * span), -dNsArchOpening);

      const dEwArchOpening = Math.hypot(az / archPinch, archH) - 1.08 * span;
      const dXWall = Math.max(Math.max(Math.abs(ax - 2.12 * span) - 0.24, p.y - 0.58 * span), -dEwArchOpening);

      // Carve N/S and E/W arch openings cleanly through the lower dome drum
      dDomeVault = Math.max(dDomeVault, -Math.max(dNsArchOpening, 1.72 * span - az));
      dDomeVault = Math.max(dDomeVault, -Math.max(dEwArchOpening, 1.72 * span - ax));

      const dWalls = Math.min(dZScreen, dXWall);
      const dSanctuary = smin(dDomeVault, dWalls, 0.08);
      return Math.min(dFloor, dSanctuary);
    }
  }
}

/**
 * Smoothly blends camera toward a target pose (used for Auto-Orbit handoff and smooth camera resets).
 */
export function blendCameraTowards(
  cam: CameraState,
  target: {pos: Vec3; yaw: number; pitch: number; roll?: number},
  lambda: number,
  rawDt: number,
): CameraState {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  return {
    pos: {
      x: damp(cam.pos.x, target.pos.x, lambda, dt),
      y: damp(cam.pos.y, target.pos.y, lambda, dt),
      z: damp(cam.pos.z, target.pos.z, lambda, dt),
    },
    yaw: dampAngle(cam.yaw, target.yaw, lambda, dt),
    pitch: damp(cam.pitch, target.pitch, lambda, dt),
    roll: damp(cam.roll, target.roll ?? 0, lambda, dt),
    vel: {
      x: damp(cam.vel.x, 0, lambda * 1.4, dt),
      y: damp(cam.vel.y, 0, lambda * 1.4, dt),
      z: damp(cam.vel.z, 0, lambda * 1.4, dt),
    },
    yawVel: damp(cam.yawVel, 0, lambda * 1.6, dt),
    pitchVel: damp(cam.pitchVel, 0, lambda * 1.6, dt),
    boostLevel: damp(cam.boostLevel, 0, lambda * 1.6, dt),
  };
}

/**
 * Smooths surface distance measurements with an asymmetric low-pass filter
 * so rapid camera rotations never cause jarring velocity or DOF pops.
 */
export function smoothSurfaceDistance(
  currentDist: number,
  prevSmoothedDist: number | undefined,
  dt: number,
  lambda = 4.8,
): number {
  if (prevSmoothedDist === undefined || !Number.isFinite(prevSmoothedDist)) {
    return currentDist;
  }
  // Asymmetric damping: faster response when approaching danger, gentle release when pulling away
  const effectiveLambda = currentDist < prevSmoothedDist ? lambda * 1.35 : lambda * 0.85;
  return damp(prevSmoothedDist, currentDist, effectiveLambda, dt);
}

/**
 * Scale-Coupled Proximity Law:
 * Moving near a ridge naturally slows down (revealing crisper micro-facets),
 * while pulling back opens smoothly into monumental landscape velocity.
 */
export function computeProximityVelocityScale(smoothedDist: number): number {
  const clamped = clamp(smoothedDist, 0.05, 5.0);
  const closeT = clamp((clamped - 0.08) / (0.85 - 0.08), 0, 1);
  const closeCurve = closeT * closeT * (3 - 2 * closeT);
  const farT = clamp((clamped - 0.85) / (2.6 - 0.85), 0, 1);
  const farCurve = farT * farT * (3 - 2 * farT);
  return clamp(0.18 + 0.72 * closeCurve + 0.45 * farCurve, 0.16, 1.42);
}

export function checkPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * Exact modular coordinate wrapping helper:
 * Maps any real coordinate into [-0.5 * P, +0.5 * P) while preserving
 * exact modular symmetry matching periodic SDF intervals.
 */
export function modularWrap(val: number, period: number): number {
  const half = 0.5 * period;
  const m = (((val + half) % period) + period) % period;
  const res = m - half;
  return Math.abs(res) < 1e-14 ? 0 : res;
}

/**
 * Mirrored triangle-wave fold helper:
 * Folds coordinates across [-limit, +limit] with alternating symmetry,
 * matching Mandelbox / Kleinian box-fold geometry.
 */
export function mirroredFold(val: number, limit: number): number {
  const span = 2 * limit;
  const period = 4 * limit;
  const m = (((val + limit) % period) + period) % period;
  const res = m < span ? m - limit : 3 * limit - m;
  return Math.abs(res) < 1e-14 ? 0 : res;
}

/**
 * Eliminates the invisible bounding-box wall during flight across all Fractalfold realms:
 *
 * 1. Strategy A — Periodic / Tiled Fractals (Prism Sanctuary, Vesperine, Mīzān, Mycelial, Apollonian, Kleinian)
 *    - Applies exact CPU-side modular camera wrapping matching the SDF's repeat period P
 *      (e.g., P=3.2 for Prism Sanctuary nave, P=4.2 for Vesperine grove, P=4.6 for Mīzān dome,
 *       P=8.8 for Mycelial canopy floor/stems, P=2.0 for Apollonian lattice, mirrored fold for Kleinian terraces).
 *    - Keeps float32 camera coordinates small near the origin for crisp raymarching precision.
 *
 * 2. Strategy B — Bounded Monumental Hero SDFs (Mandelbulb, Menger)
 *    - Smoothly transitions radial flight past R_geodesic (~4.8) into a gentle globe/geodesic loop
 *      deflecting outward velocity into a spherical arc around the fractal.
 *    - When flying outward into thick background fog past R_max (~6.2), wraps position back to the
 *      approach corridor (~2.55-2.75) facing the fractal, with 100% unbroken forward velocity.
 */
export function applyFlightTopologyWrapping(
  pos: Vec3,
  vel: Vec3,
  realmId: RealmId,
  params: FractalParams,
): {pos: Vec3; vel: Vec3} {
  let nextPos = {...pos};
  const nextVel = {...vel};

  switch (realmId) {
    // Strategy A: 1D Nave / Corridor Periodic Realms
    case 'prism-sanctuary': {
      // Nave repeats along Z with period 3.2
      nextPos.z = modularWrap(nextPos.z, 3.2);

      // Lateral keep-in: if straying far outside pointed nave arch walls (|x| > 1.9 * span, y > 2.5 * span)
      const span = clamp(params.scale, 0.76, 1.34);
      const latDist = Math.hypot(nextPos.x, Math.max(0, nextPos.y - 0.4));
      const maxLat = 3.6 * span;
      if (latDist > maxLat) {
        const k = maxLat / latDist;
        nextPos.x *= k;
        nextPos.y = 0.4 + (nextPos.y - 0.4) * k;
        if (nextVel.x * nextPos.x > 0) nextVel.x *= 0.5;
      }
      break;
    }

    case 'vesperine': {
      // Portal grove repeats along Z with period 4.2
      nextPos.z = modularWrap(nextPos.z, 4.2);

      // Lateral keep-in: if straying outside the canopy grove corridor
      const span = clamp(params.scale, 0.78, 1.32);
      const latDist = Math.hypot(nextPos.x, Math.max(0, nextPos.y - 0.2));
      const maxLat = 3.8 * span;
      if (latDist > maxLat) {
        const k = maxLat / latDist;
        nextPos.x *= k;
        nextPos.y = 0.2 + (nextPos.y - 0.2) * k;
        if (nextVel.x * nextPos.x > 0) nextVel.x *= 0.5;
      }
      break;
    }

    case 'mizan': {
      // Abbasid dome sanctuary corridor repeats along Z with period 4.6
      nextPos.z = modularWrap(nextPos.z, 4.6);

      // Lateral keep-in: if straying outside colonnade screen perimeter
      const span = clamp(params.scale, 0.82, 1.28);
      const latDist = Math.hypot(nextPos.x, Math.max(0, nextPos.y - 0.1));
      const maxLat = 4.2 * span;
      if (latDist > maxLat) {
        const k = maxLat / latDist;
        nextPos.x *= k;
        nextPos.y = 0.1 + (nextPos.y - 0.1) * k;
        if (nextVel.x * nextPos.x > 0) nextVel.x *= 0.5;
      }
      break;
    }

    // Strategy A: 2D Horizontal Periodic Plane Realms
    case 'mycelial': {
      // Canopy & undulating floor repeat with exact period 8.8 along both X and Z
      nextPos.x = modularWrap(nextPos.x, 8.8);
      nextPos.z = modularWrap(nextPos.z, 8.8);

      // Vertical flight keep-in: retain camera between subterranean hyphal floor (-1.35) and outer canopy ceiling (3.4)
      if (nextPos.y > 3.4) {
        nextPos.y = 3.4;
        if (nextVel.y > 0) nextVel.y = 0;
      } else if (nextPos.y < -1.35) {
        nextPos.y = -1.35;
        if (nextVel.y < 0) nextVel.y = 0;
      }
      break;
    }

    case 'apollonian': {
      // Crystalline sphere inversion lattice repeats every 2.0 units on X and Z
      nextPos.x = modularWrap(nextPos.x, 2.0);
      nextPos.z = modularWrap(nextPos.z, 2.0);

      // Vertical keep-in: retain camera in the rich crystal zone around the mid-plane
      if (Math.abs(nextPos.y) > 2.6) {
        const sign = Math.sign(nextPos.y) || 1;
        nextPos.y = sign * 2.6;
        if (nextVel.y * sign > 0) nextVel.y = 0;
      }
      break;
    }

    case 'kleinian': {
      // Mandelbox basalt terraces fold with mirrored symmetry
      const foldLimit = clamp(params.scale, 0.6, 1.5);
      const terraceSpan = foldLimit * 2.8;
      nextPos.x = mirroredFold(nextPos.x, terraceSpan);
      nextPos.z = mirroredFold(nextPos.z, terraceSpan);

      // Radial fog wrap if flying out into open sky beyond the basalt canyon
      const radius = vecLength(nextPos);
      if (radius > 6.4) {
        const nx = nextPos.x / radius;
        const ny = nextPos.y / radius;
        const nz = nextPos.z / radius;
        const outward = nextVel.x * nx + nextVel.y * ny + nextVel.z * nz;
        if (outward > 0) {
          const scale = 5.2 / radius;
          nextPos = {
            x: -nextPos.x * scale,
            y: -nextPos.y * scale * 0.7 + 0.5,
            z: -nextPos.z * scale,
          };
        }
      }
      break;
    }

    // Strategy B: Bounded Monumental Hero SDFs
    case 'mandelbulb':
    case 'menger': {
      const radius = vecLength(nextPos);
      const R_geodesic = 4.8;
      const R_max = 6.2;
      const R_approach = realmId === 'mandelbulb' ? 2.75 : 2.55;

      if (radius > 1e-4) {
        const nx = nextPos.x / radius;
        const ny = nextPos.y / radius;
        const nz = nextPos.z / radius;
        const outward = nextVel.x * nx + nextVel.y * ny + nextVel.z * nz;

        if (outward > 0) {
          // 1. Gentle globe / geodesic loop transition past R_geodesic
          if (radius > R_geodesic && radius <= R_max) {
            const tGeo = (radius - R_geodesic) / (R_max - R_geodesic);
            const curveWeight = tGeo * tGeo * (3 - 2 * tGeo);
            const deflect = outward * curveWeight * 0.72;
            nextVel.x -= nx * deflect;
            nextVel.y -= ny * deflect;
            nextVel.z -= nz * deflect;
          }

          // 2. Smooth distance-fog-masked wrap back into the approach corridor
          if (radius > R_max) {
            const scale = R_approach / radius;
            const yOffset = realmId === 'mandelbulb' ? 0.25 : 0.08;
            nextPos = {
              x: -nextPos.x * scale,
              y: -nextPos.y * scale * 0.65 + yOffset,
              z: -nextPos.z * scale,
            };
            // Forward velocity vector is preserved: pointing towards the fractal center from the new approach position!
          }
        }
      }
      break;
    }
  }

  return {pos: nextPos, vel: nextVel};
}

export function stepFlightCamera(
  cam: CameraState,
  input: FlightInput,
  realmId: RealmId,
  params: FractalParams,
  rawDt: number,
  prevSmoothedDist?: number,
): {camera: CameraState; surfaceDistance: number; smoothedDistance: number} {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const smoothness = clamp(input.smoothness ?? 0.65, 0, 1);

  // Higher smoothness lowers damping lambdas for a more weightless, cinematic cinema-drone glide
  const rotLambda = 16.5 - smoothness * 7.5; // 16.5 (snappy) .. 9.0 (buttery)
  const accelLambda = 9.5 - smoothness * 4.2; // 9.5 .. 5.3
  const decelLambda = 7.2 - smoothness * 3.6; // 7.2 .. 3.6

  // Damped angular velocity for buttery stick/arrow turning + silky pointer inertia
  const yawVel = damp(cam.yawVel, input.yawRate, rotLambda, dt);
  const pitchVel = damp(cam.pitchVel, input.pitchRate, rotLambda, dt);

  const yaw = cam.yaw + yawVel * dt + input.pointerYaw;
  const rawPitch = cam.pitch + pitchVel * dt + input.pointerPitch;
  const pitch = clamp(rawPitch, -1.35, 1.35);

  // Subtle camera roll banking into turns and lateral strafes
  const turnSignal = clamp(yawVel + (dt > 1e-4 ? input.pointerYaw / dt : 0) * 0.25, -2.5, 2.5);
  const targetRoll = clamp(-input.right * 0.065 - turnSignal * 0.042, -0.14, 0.14);
  const roll = damp(cam.roll, targetRoll, 6.2, dt);

  // Smooth boost envelope (0..1) so boost swells organically without jarring speed pops
  const targetBoost = clamp(input.boost, 0, 1);
  const boostLevel = damp(cam.boostLevel, targetBoost, 7.0, dt);

  const {forward, right} = getCameraBasis(yaw, pitch, 0);
  const currentDist = Math.max(0.01, estimateFractalDistance(cam.pos, realmId, params));
  const smoothedDist = smoothSurfaceDistance(currentDist, prevSmoothedDist, dt);

  // Scale-Coupled Proximity Law: speed smoothly bound to smoothed proximity
  const proximityScale = computeProximityVelocityScale(smoothedDist);
  const moveSpeed = params.speed * proximityScale * (1.0 + boostLevel * 1.25);

  // Soft distance cushion parameters
  const CUSHION_DISTANCE = 0.32;
  const MIN_CLEARANCE = 0.095;
  const cushionT = clamp(
    (currentDist - MIN_CLEARANCE) / (CUSHION_DISTANCE - MIN_CLEARANCE),
    0,
    1,
  );
  const cushionFactor = cushionT * cushionT * (3 - 2 * cushionT);

  // Cushion dolly impulse when pointing toward fractal wall to prevent punch-through
  const effectiveDolly =
    input.dollyImpulse > 0
      ? input.dollyImpulse * (0.12 + 0.88 * cushionFactor)
      : input.dollyImpulse;

  // Normalize combined input vector when magnitude exceeds 1 so diagonals never fly faster than cardinals
  let inFwd = input.forward;
  let inRight = input.right;
  let inUp = input.up;
  const inMag = Math.hypot(inFwd, inRight, inUp);
  if (inMag > 1.0) {
    inFwd /= inMag;
    inRight /= inMag;
    inUp /= inMag;
  }

  const targetVx = (forward.x * inFwd + right.x * inRight) * moveSpeed;
  const targetVy = (forward.y * inFwd + inUp * 0.88) * moveSpeed;
  const targetVz = (forward.z * inFwd + right.z * inRight) * moveSpeed;

  const isAccelerating = inMag > 0.02;
  const velLambda = isAccelerating ? accelLambda : decelLambda;

  // Apply cushioned dolly impulse along forward axis
  const dollySpeed = effectiveDolly * moveSpeed;
  const vel: Vec3 = {
    x: damp(cam.vel.x, targetVx, velLambda, dt) + forward.x * dollySpeed,
    y: damp(cam.vel.y, targetVy, velLambda, dt) + forward.y * dollySpeed,
    z: damp(cam.vel.z, targetVz, velLambda, dt) + forward.z * dollySpeed,
  };

  let nextPos: Vec3 = {
    x: cam.pos.x + vel.x * dt,
    y: cam.pos.y + vel.y * dt,
    z: cam.pos.z + vel.z * dt,
  };

  // Apply modular coordinate wrapping (Strategy A) or geodesic loop & fog wrap (Strategy B)
  // to eliminate the invisible bounding-box wall and sustain endless dives using strictly fractal math
  const wrapped = applyFlightTopologyWrapping(nextPos, vel, realmId, params);
  nextPos = wrapped.pos;
  vel.x = wrapped.vel.x;
  vel.y = wrapped.vel.y;
  vel.z = wrapped.vel.z;

  // Soft distance cushion & silky tangent sliding near fractal surface
  let nextDist = estimateFractalDistance(nextPos, realmId, params);
  if (nextDist < CUSHION_DISTANCE) {
    const eps = 0.012;
    const gx =
      estimateFractalDistance({x: nextPos.x + eps, y: nextPos.y, z: nextPos.z}, realmId, params) -
      estimateFractalDistance({x: nextPos.x - eps, y: nextPos.y, z: nextPos.z}, realmId, params);
    const gy =
      estimateFractalDistance({x: nextPos.x, y: nextPos.y + eps, z: nextPos.z}, realmId, params) -
      estimateFractalDistance({x: nextPos.x, y: nextPos.y - eps, z: nextPos.z}, realmId, params);
    const gz =
      estimateFractalDistance({x: nextPos.x, y: nextPos.y, z: nextPos.z + eps}, realmId, params) -
      estimateFractalDistance({x: nextPos.x, y: nextPos.y, z: nextPos.z - eps}, realmId, params);
    const glen = Math.hypot(gx, gy, gz);
    if (glen > 1e-5) {
      const nx = gx / glen;
      const ny = gy / glen;
      const nz = gz / glen;

      // Inward velocity component heading into the fractal wall
      const vn = vel.x * nx + vel.y * ny + vel.z * nz;
      if (vn < 0) {
        // Attenuate inward velocity progressively as the surface is approached
        const nextCushionT = clamp(
          (nextDist - MIN_CLEARANCE) / (CUSHION_DISTANCE - MIN_CLEARANCE),
          0,
          1,
        );
        const dampFactor = 1.0 - nextCushionT * nextCushionT;
        vel.x -= nx * vn * dampFactor;
        vel.y -= ny * vn * dampFactor;
        vel.z -= nz * vn * dampFactor;
      }

      // Hard safety cushion at minClearance ensures camera never penetrates solid geometry
      if (nextDist < MIN_CLEARANCE) {
        const push = MIN_CLEARANCE - nextDist + 0.008;
        nextPos = {
          x: nextPos.x + nx * push,
          y: nextPos.y + ny * push,
          z: nextPos.z + nz * push,
        };
        if (vn < 0) {
          vel.x -= nx * vn;
          vel.y -= ny * vn;
          vel.z -= nz * vn;
        }
        nextDist = estimateFractalDistance(nextPos, realmId, params);
      }
    } else {
      nextPos = {...cam.pos};
      vel.x *= 0.5;
      vel.y *= 0.5;
      vel.z *= 0.5;
      nextDist = currentDist;
    }
  }

  const finalSmoothedDist = smoothSurfaceDistance(Math.max(0, nextDist), smoothedDist, dt);

  return {
    camera: {
      pos: nextPos,
      yaw,
      pitch,
      roll,
      vel,
      yawVel,
      pitchVel,
      boostLevel,
    },
    surfaceDistance: Math.max(0, nextDist),
    smoothedDistance: finalSmoothedDist,
  };
}

/**
 * Computes contemplative, non-repeating Orbit trajectory blending multiple
 * incommensurate low frequencies with asymmetric altitude breathing and focal sway.
 */
export function computeOrbitCamera(
  timeSeconds: number,
  radius: number,
  height: number,
  target: Vec3,
  reducedMotion = false,
): {pos: Vec3; yaw: number; pitch: number; roll: number; focalDist: number} {
  const rmScale = reducedMotion ? 0.35 : 1.0;
  const t = Math.max(0, timeSeconds);
  const baseAngularSpeed = reducedMotion ? 0.065 : 0.098;
  // Strictly monotonic angular progression with slow asymmetric breathing
  const angle =
    t * baseAngularSpeed -
    (0.24 * Math.cos(t * 0.062) - 0.11 * Math.sin(t * 0.039)) * rmScale;

  // Altitude breathing: slow asymmetric undulating harmonic envelope
  const altBreathing =
    (0.22 * Math.sin(t * 0.054 + 0.7) + 0.11 * Math.cos(t * 0.091)) * rmScale;
  const currentHeight = height + altBreathing;

  // Lateral arc / radius sway: gentle organic expansion and contraction
  const radSway = 1.0 + (0.078 * Math.sin(t * 0.047) - 0.038 * Math.cos(t * 0.079)) * rmScale;
  const currentRadius = radius * radSway;

  const pos: Vec3 = {
    x: target.x + Math.sin(angle) * currentRadius,
    y: target.y + currentHeight,
    z: target.z + Math.cos(angle) * currentRadius,
  };

  const dx = target.x - pos.x;
  const dy = target.y - pos.y;
  const dz = target.z - pos.z;
  const horiz = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, -dz);
  const pitch = Math.atan2(dy, Math.max(horiz, 1e-5));
  const roll = (0.034 * Math.sin(t * 0.054) - 0.016 * Math.cos(t * 0.039)) * rmScale;
  const trueDist = Math.hypot(dx, dy, dz);
  const focalDist = trueDist * (1.0 + 0.045 * Math.sin(t * 0.047) * rmScale);

  return {pos, yaw, pitch, roll, focalDist};
}

export const LANDING_TELEPHOTO_FOV = 1.56;

export interface LandingDollyPose {
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  focalDist: number;
}

/**
 * Computes a monumental, weighted cinema dolly trajectory for the landing hero:
 * - Slow, deliberate breathing dolly drift (never jittery orbiting)
 * - Wide desktop viewports frame the fractal slightly right of center beside the left-aligned
 *   Apeiron title & controls; narrow/mobile viewports stay balanced and centered.
 */
export function computeLandingDollyCamera(
  timeSeconds: number,
  radius: number,
  height: number,
  target: Vec3,
  viewportAspect = 1.6,
  reducedMotion = false,
): LandingDollyPose {
  const rmScale = reducedMotion ? 0.25 : 1.0;
  const t = Math.max(0, timeSeconds);

  const azimuth =
    0.26 + (0.11 * Math.sin(t * 0.036) + 0.045 * Math.sin(t * 0.019 + 0.9)) * rmScale;
  const dollyBreath =
    1.32 + (0.045 * Math.sin(t * 0.044 + 0.4) - 0.02 * Math.cos(t * 0.027)) * rmScale;
  const currentRadius = radius * dollyBreath;
  const currentHeight =
    height * 0.82 + (0.10 * Math.sin(t * 0.038 + 1.1) + 0.045 * Math.cos(t * 0.061)) * rmScale;

  const pos: Vec3 = {
    x: target.x + Math.sin(azimuth) * currentRadius,
    y: target.y + currentHeight,
    z: target.z + Math.cos(azimuth) * currentRadius,
  };

  const dx = target.x - pos.x;
  const dy = target.y - pos.y;
  const dz = target.z - pos.z;
  const horiz = Math.hypot(dx, dz);

  // Frame hero mass slightly right of center on wide desktop viewports (yaw < 0 shifts subject +X)
  const desktopBias = clamp((viewportAspect - 1.18) / 0.45, 0, 1);
  const framingYawOffset = -0.19 * desktopBias;
  const yaw = Math.atan2(dx, -dz) + framingYawOffset;
  const pitch = Math.atan2(dy, Math.max(horiz, 1e-5)) + 0.008;
  const roll = (0.01 * Math.sin(t * 0.032) - 0.005 * Math.cos(t * 0.051)) * rmScale;

  const trueDist = Math.hypot(dx, dy, dz);
  const focalDist = Math.max(0.65, trueDist - 0.62);

  return {pos, yaw, pitch, roll, focalDist};
}

export function formatCoord(value: number): string {
  const rounded = Math.abs(value) < 0.005 ? 0 : value;
  const sign = rounded < 0 ? '-' : '+';
  return `${sign}${Math.abs(rounded).toFixed(2)}`;
}

export interface SurfaceRaycastHit {
  hit: boolean;
  distance: number;
  point: Vec3;
}

/**
 * Casts a ray from normalized screen coordinates (normX, normY in [0, 1], origin top-left)
 * through the exact WebGL camera projection (fov = 1.25) and marches against the realm SDF.
 * Used for tap-to-focus cinema lens pulling.
 */
export function raycastFractalSurface(
  cam: {pos: Vec3; yaw: number; pitch: number; roll?: number},
  normX: number,
  normY: number,
  viewportWidth: number,
  viewportHeight: number,
  realmId: RealmId,
  params: FractalParams,
): SurfaceRaycastHit {
  const w = Math.max(1, viewportWidth);
  const h = Math.max(1, viewportHeight);
  const minRes = Math.min(w, h);
  const fragX = clamp(normX, 0, 1) * w;
  // Flip Y to match GLSL bottom-left gl_FragCoord convention
  const fragY = (1 - clamp(normY, 0, 1)) * h;
  const uvX = (fragX - 0.5 * w) / minRes;
  const uvY = (fragY - 0.5 * h) / minRes;

  const {forward, right, up} = getCameraBasis(cam.yaw, cam.pitch, cam.roll ?? 0);
  const fov = 1.25;
  let rdx = forward.x * fov + right.x * uvX + up.x * uvY;
  let rdy = forward.y * fov + right.y * uvX + up.y * uvY;
  let rdz = forward.z * fov + right.z * uvX + up.z * uvY;
  const rdLen = Math.hypot(rdx, rdy, rdz) || 1;
  rdx /= rdLen;
  rdy /= rdLen;
  rdz /= rdLen;

  const FAR_DIST = 11.5;
  let t = 0.02;
  let maxDist = FAR_DIST;

  // Match GLSL bounding sphere skip for bounded realms (Mandelbulb & Menger)
  if (realmId === 'mandelbulb' || realmId === 'menger') {
    const b = cam.pos.x * rdx + cam.pos.y * rdy + cam.pos.z * rdz;
    const c = cam.pos.x * cam.pos.x + cam.pos.y * cam.pos.y + cam.pos.z * cam.pos.z - 2.08 * 2.08;
    const disc = b * b - c;
    if (disc < 0) {
      return {
        hit: false,
        distance: FAR_DIST,
        point: {
          x: cam.pos.x + rdx * FAR_DIST,
          y: cam.pos.y + rdy * FAR_DIST,
          z: cam.pos.z + rdz * FAR_DIST,
        },
      };
    }
    const sqrtDisc = Math.sqrt(disc);
    t = Math.max(0.02, -b - sqrtDisc);
    maxDist = Math.min(FAR_DIST, -b + sqrtDisc);
  }

  for (let i = 0; i < 84; i++) {
    const px = cam.pos.x + rdx * t;
    const py = cam.pos.y + rdy * t;
    const pz = cam.pos.z + rdz * t;
    const d = estimateFractalDistance({x: px, y: py, z: pz}, realmId, params);
    const eps = Math.max(0.0025, t * 0.0022);
    if (d < eps) {
      return {
        hit: true,
        distance: t,
        point: {x: px, y: py, z: pz},
      };
    }
    t += Math.max(d * 0.9, 0.002);
    if (t > maxDist) break;
  }

  return {
    hit: false,
    distance: FAR_DIST,
    point: {
      x: cam.pos.x + rdx * FAR_DIST,
      y: cam.pos.y + rdy * FAR_DIST,
      z: cam.pos.z + rdz * FAR_DIST,
    },
  };
}

// Reusable scratch array for zero-allocation 5-tap center-cross autofocus probing
const AF_TAP_OFFSETS: readonly [number, number][] = [
  [0, 0],
  [-0.032, 0],
  [0.032, 0],
  [0, -0.032],
  [0, 0.032],
];
const afHitDistances = new Float64Array(5);
const afScratchPoint: Vec3 = {x: 0, y: 0, z: 0};

function marchSingleFocusRay(
  posX: number,
  posY: number,
  posZ: number,
  rdx: number,
  rdy: number,
  rdz: number,
  realmId: RealmId,
  params: FractalParams,
): number {
  const FAR_DIST = 11.5;
  let t = 0.03;
  let maxDist = FAR_DIST;

  if (realmId === 'mandelbulb' || realmId === 'menger') {
    const b = posX * rdx + posY * rdy + posZ * rdz;
    const c = posX * posX + posY * posY + posZ * posZ - 2.08 * 2.08;
    const disc = b * b - c;
    if (disc < 0) return -1;
    const sqrtDisc = Math.sqrt(disc);
    t = Math.max(0.03, -b - sqrtDisc);
    maxDist = Math.min(FAR_DIST, -b + sqrtDisc);
  }

  for (let i = 0; i < 48; i++) {
    afScratchPoint.x = posX + rdx * t;
    afScratchPoint.y = posY + rdy * t;
    afScratchPoint.z = posZ + rdz * t;
    const d = estimateFractalDistance(afScratchPoint, realmId, params);
    const eps = Math.max(0.004, t * 0.0035);
    if (d < eps) {
      return t;
    }
    t += Math.max(d * 0.92, 0.004);
    if (t > maxDist) break;
  }

  return -1;
}

/**
 * Lightweight 5-tap cross center-ray focus estimator (center + 4 tiny offsets)
 * with outlier-resistant weighted averaging so autofocus stays steady on thin fractal edges.
 * Performs zero heap allocations per call.
 */
export function probeCenterCrossFocusDistance(
  cam: {pos: Vec3; yaw: number; pitch: number; roll?: number},
  viewportWidth: number,
  viewportHeight: number,
  realmId: RealmId,
  params: FractalParams,
  fov = 1.25,
): {hit: boolean; focusDist: number} {
  const w = Math.max(1, viewportWidth);
  const h = Math.max(1, viewportHeight);
  const minRes = Math.min(w, h);
  const safeFov = fov > 0.01 ? fov : 1.25;
  const {forward, right, up} = getCameraBasis(cam.yaw, cam.pitch, cam.roll ?? 0);

  let hitCount = 0;
  let centerHit = -1;

  for (let idx = 0; idx < 5; idx++) {
    const ox = AF_TAP_OFFSETS[idx][0];
    const oy = AF_TAP_OFFSETS[idx][1];
    const fragX = (0.5 + ox) * w;
    const fragY = (0.5 - oy) * h;
    const uvX = (fragX - 0.5 * w) / minRes;
    const uvY = (fragY - 0.5 * h) / minRes;

    let rdx = forward.x * safeFov + right.x * uvX + up.x * uvY;
    let rdy = forward.y * safeFov + right.y * uvX + up.y * uvY;
    let rdz = forward.z * safeFov + right.z * uvX + up.z * uvY;
    const rdLen = Math.hypot(rdx, rdy, rdz) || 1;
    rdx /= rdLen;
    rdy /= rdLen;
    rdz /= rdLen;

    const dist = marchSingleFocusRay(cam.pos.x, cam.pos.y, cam.pos.z, rdx, rdy, rdz, realmId, params);
    if (dist > 0) {
      afHitDistances[hitCount] = dist;
      hitCount += 1;
      if (idx === 0) {
        centerHit = dist;
      }
    }
  }

  if (hitCount === 0) {
    return {hit: false, focusDist: 6.5};
  }

  // Insertion-sort up to 5 hit distances in place to find the median without allocations
  for (let i = 1; i < hitCount; i++) {
    const key = afHitDistances[i];
    let j = i - 1;
    while (j >= 0 && afHitDistances[j] > key) {
      afHitDistances[j + 1] = afHitDistances[j];
      j -= 1;
    }
    afHitDistances[j + 1] = key;
  }
  const median = afHitDistances[hitCount >> 1];

  // Outlier-resistant weighted average around the median (prevents razor-edge background spikes)
  let sum = 0;
  let weightSum = 0;
  for (let i = 0; i < hitCount; i++) {
    const d = afHitDistances[i];
    if (d <= median * 1.85 && d >= median * 0.45) {
      sum += d;
      weightSum += 1;
    }
  }
  // Slightly favor the center tap when it agrees with the neighborhood median
  if (centerHit > 0 && centerHit <= median * 1.65 && centerHit >= median * 0.55) {
    sum += centerHit;
    weightSum += 1;
  }

  const avg = weightSum > 0 ? sum / weightSum : median;
  return {
    hit: true,
    focusDist: clamp(avg, 0.18, 9.5),
  };
}


