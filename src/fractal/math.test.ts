import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyFlightTopologyWrapping,
  blendCameraTowards,
  computeLandingDollyCamera,
  computeOrbitCamera,
  computeProximityVelocityScale,
  createCameraState,
  dampAngle,
  estimateFractalDistance,
  formatCoord,
  getCameraBasis,
  LANDING_TELEPHOTO_FOV,
  mirroredFold,
  modularWrap,
  smoothSurfaceDistance,
  stepFlightCamera,
} from './math';
import {computeInfiniteDiveState, getDiveDurationSeconds} from './dive';
import {FRACTAL_REALMS, getRealmById} from './realms';

test('all fractal realms have valid clear spawn positions outside solid geometry', () => {
  for (const realm of FRACTAL_REALMS) {
    const dist = estimateFractalDistance(realm.spawnPos, realm.id, realm.defaults);
    assert.ok(
      Number.isFinite(dist) && dist > 0.1,
      `Expected clear spawn for ${realm.id}, got distance ${dist}`,
    );
  }
});

test('camera basis produces orthonormal vectors including roll banking', () => {
  const {forward, right, up} = getCameraBasis(0, 0, 0);
  assert.ok(Math.abs(forward.x) < 1e-6);
  assert.ok(Math.abs(forward.y) < 1e-6);
  assert.ok(Math.abs(forward.z + 1) < 1e-6);
  assert.ok(Math.abs(right.x - 1) < 1e-6);
  assert.ok(Math.abs(up.y - 1) < 1e-6);

  const banked = getCameraBasis(0.4, 0.2, 0.12);
  const dotFR =
    banked.forward.x * banked.right.x +
    banked.forward.y * banked.right.y +
    banked.forward.z * banked.right.z;
  const dotRU =
    banked.right.x * banked.up.x + banked.right.y * banked.up.y + banked.right.z * banked.up.z;
  const lenR = Math.hypot(banked.right.x, banked.right.y, banked.right.z);
  const lenU = Math.hypot(banked.up.x, banked.up.y, banked.up.z);
  assert.ok(Math.abs(dotFR) < 1e-6);
  assert.ok(Math.abs(dotRU) < 1e-6);
  assert.ok(Math.abs(lenR - 1) < 1e-6);
  assert.ok(Math.abs(lenU - 1) < 1e-6);
});

test('flight step glides smoothly with damped angular velocity, banking roll, and surface clearance', () => {
  const realm = getRealmById('mandelbulb');
  let cam = createCameraState(realm.spawnPos, realm.spawnYaw, realm.spawnPitch);
  let lastDist = 10;

  // Accelerate forward while turning right
  for (let i = 0; i < 35; i++) {
    const res = stepFlightCamera(
      cam,
      {
        forward: 1,
        right: 0.5,
        up: 0,
        yawRate: 1.2,
        pitchRate: 0,
        pointerYaw: 0,
        pointerPitch: 0,
        dollyImpulse: 0,
        boost: 0,
        smoothness: 0.7,
      },
      realm.id,
      realm.defaults,
      0.03,
    );
    cam = res.camera;
    lastDist = res.surfaceDistance;
  }

  assert.ok(cam.pos.z < realm.spawnPos.z, 'Camera should move forward along -Z');
  assert.ok(cam.yawVel > 0.5, 'Angular yaw velocity should smoothly ramp up');
  assert.ok(cam.roll < -0.02, 'Right turn and strafe should induce subtle negative banking roll');
  assert.ok(lastDist >= 0.05, `Camera should maintain surface clearance, got ${lastDist}`);

  // Release input: velocity and angular velocity should glide smoothly to rest, not snap to zero
  const coast = stepFlightCamera(
    cam,
    {
      forward: 0,
      right: 0,
      up: 0,
      yawRate: 0,
      pitchRate: 0,
      pointerYaw: 0,
      pointerPitch: 0,
      dollyImpulse: 0,
      boost: 0,
      smoothness: 0.7,
    },
    realm.id,
    realm.defaults,
    0.03,
  );
  assert.ok(coast.camera.yawVel > 0 && coast.camera.yawVel < cam.yawVel);
});

test('dampAngle wraps cleanly across -PI/PI seam and blendCameraTowards glides smoothly', () => {
  const next = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 10, 0.05);
  assert.ok(next > Math.PI - 0.1, 'Should rotate shortest path across +PI instead of backwards');

  const realm = getRealmById('menger');
  const start = createCameraState({x: 0, y: 0, z: 5}, 0, 0);
  const blended = blendCameraTowards(
    start,
    {pos: realm.spawnPos, yaw: realm.spawnYaw, pitch: realm.spawnPitch},
    6,
    0.05,
  );
  assert.ok(blended.pos.z < 5 && blended.pos.z > realm.spawnPos.z);
});

test('orbit camera breathes contemplatively and revolves smoothly around target', () => {
  const o0 = computeOrbitCamera(0, 3.0, 0.5, {x: 0, y: 0, z: 0});
  const o1 = computeOrbitCamera(5, 3.0, 0.5, {x: 0, y: 0, z: 0});
  const oRm = computeOrbitCamera(5, 3.0, 0.5, {x: 0, y: 0, z: 0}, true);

  const r0 = Math.hypot(o0.pos.x, o0.pos.z);
  const r1 = Math.hypot(o1.pos.x, o1.pos.z);
  // Radius breathes organically within +/- 10% of configured radius
  assert.ok(r0 > 2.6 && r0 < 3.4, `Expected organic radius around 3.0, got ${r0}`);
  assert.ok(r1 > 2.6 && r1 < 3.4, `Expected organic radius around 3.0, got ${r1}`);
  assert.notEqual(o0.pos.x.toFixed(3), o1.pos.x.toFixed(3));
  assert.ok(Number.isFinite(o0.roll) && Number.isFinite(o0.focalDist));

  // Reduced motion softens breathing amplitude and angular change
  assert.ok(Math.abs(oRm.roll) <= Math.abs(o1.roll) + 1e-4);
});

test('smoothSurfaceDistance dampens rapid distance spikes and responds smoothly to approach', () => {
  const initial = 1.5;
  // A rapid sudden jump from 1.5 to 4.0 (e.g. looking away) is filtered smoothly
  const spikeDamped = smoothSurfaceDistance(4.0, initial, 0.03, 4.8);
  assert.ok(spikeDamped < 2.0, `Expected smoothed value, got ${spikeDamped}`);

  // An approach towards 0.2 is smoothed safely
  const approach = smoothSurfaceDistance(0.2, initial, 0.03, 4.8);
  assert.ok(approach < initial && approach > 0.2);
});

test('computeProximityVelocityScale binds movement speed to surface proximity', () => {
  const closeScale = computeProximityVelocityScale(0.12);
  const midScale = computeProximityVelocityScale(0.85);
  const farScale = computeProximityVelocityScale(3.5);

  assert.ok(closeScale < 0.35, `Close proximity should slow down, got ${closeScale}`);
  assert.ok(midScale > closeScale, `Mid-range should be faster than close up, got ${midScale}`);
  assert.ok(farScale > 1.15, `Far vista should open into landscape speed, got ${farScale}`);
});

test('soft distance cushion prevents camera from penetrating fractal surface on forward dolly', () => {
  const realm = getRealmById('mandelbulb');
  // Position camera relatively close to the fractal wall
  let cam = createCameraState({x: 0, y: 0, z: 1.45}, 0, 0);
  let smoothed = 0.25;

  // Apply repeated aggressive forward dolly impulses into the surface
  for (let i = 0; i < 40; i++) {
    const step = stepFlightCamera(
      cam,
      {
        forward: 1,
        right: 0,
        up: 0,
        yawRate: 0,
        pitchRate: 0,
        pointerYaw: 0,
        pointerPitch: 0,
        dollyImpulse: 2.5,
        boost: 1,
        smoothness: 0.5,
      },
      realm.id,
      realm.defaults,
      0.03,
      smoothed,
    );
    cam = step.camera;
    smoothed = step.smoothedDistance;
  }

  // Camera must maintain safe clearance above minimum wall distance (never punch through)
  assert.ok(smoothed >= 0.08, `Expected safe clearance above wall, got ${smoothed}`);
});

test('formatCoord produces signed 2-decimal coordinates without -0.00', () => {
  assert.equal(formatCoord(0), '+0.00');
  assert.equal(formatCoord(-0.001), '+0.00');
  assert.equal(formatCoord(-2.346), '-2.35');
  assert.equal(formatCoord(1.2), '+1.20');
});

test('landing telephoto FOV and weighted dolly frame right-of-center on wide desktop and centered on mobile', () => {
  const verticalFovDeg = (2 * Math.atan(0.5 / LANDING_TELEPHOTO_FOV) * 180) / Math.PI;
  assert.ok(
    verticalFovDeg >= 34 && verticalFovDeg <= 42,
    `Expected telephoto FOV between 34 and 42 deg, got ${verticalFovDeg.toFixed(2)}`,
  );

  const realm = getRealmById('mandelbulb');
  const desktop0 = computeLandingDollyCamera(0, realm.orbitRadius, realm.orbitHeight, realm.orbitTarget, 1.78);
  const mobile0 = computeLandingDollyCamera(0, realm.orbitRadius, realm.orbitHeight, realm.orbitTarget, 0.56);
  const desktop5 = computeLandingDollyCamera(5, realm.orbitRadius, realm.orbitHeight, realm.orbitTarget, 1.78);

  // Positions match at t=0, while wide desktop offsets yaw negative so hero sits right of center
  assert.ok(Math.abs(desktop0.pos.x - mobile0.pos.x) < 1e-6);
  assert.ok(desktop0.yaw < mobile0.yaw - 0.12, 'Wide desktop should offset yaw left to place fractal right of center');

  // Verify screen-space right projection of origin is clearly positive on desktop and ~0 on mobile
  const deskBasis = getCameraBasis(desktop0.yaw, desktop0.pitch, desktop0.roll);
  const mobBasis = getCameraBasis(mobile0.yaw, mobile0.pitch, mobile0.roll);
  const dotDeskRight =
    -desktop0.pos.x * deskBasis.right.x + -desktop0.pos.y * deskBasis.right.y + -desktop0.pos.z * deskBasis.right.z;
  const dotMobRight =
    -mobile0.pos.x * mobBasis.right.x + -mobile0.pos.y * mobBasis.right.y + -mobile0.pos.z * mobBasis.right.z;
  assert.ok(dotDeskRight > 0.45, `Expected fractal right-of-center on desktop, got ${dotDeskRight}`);
  assert.ok(Math.abs(dotMobRight) < 0.05, `Expected centered fractal on mobile, got ${dotMobRight}`);

  // Weighted slow dolly moves gently without jittery swings
  const driftDist = Math.hypot(
    desktop5.pos.x - desktop0.pos.x,
    desktop5.pos.y - desktop0.pos.y,
    desktop5.pos.z - desktop0.pos.z,
  );
  assert.ok(driftDist > 0.01 && driftDist < 0.25, `Expected slow weighted dolly drift, got ${driftDist}`);
  assert.ok(desktop0.focalDist > 1.5 && desktop0.focalDist < 3.2);
});

test('Prism Sanctuary infinite dive glides inside clear nave air and wraps seamlessly across loop cycles', () => {
  const realm = getRealmById('prism-sanctuary');
  const duration = getDiveDurationSeconds('prism-sanctuary') / realm.defaults.speed;
  const start = computeInfiniteDiveState('prism-sanctuary', 0, realm.defaults, 1.0);
  const mid = computeInfiniteDiveState('prism-sanctuary', duration * 0.5, realm.defaults, 1.0);
  const end = computeInfiniteDiveState('prism-sanctuary', duration, realm.defaults, 1.0);

  assert.equal(start.active, true);
  assert.ok(Math.abs(start.pose.pos.x - end.pose.pos.x) < 1e-4);
  assert.ok(Math.abs(start.pose.pos.y - end.pose.pos.y) < 1e-4);
  assert.ok(Math.abs(start.pose.yaw - end.pose.yaw) < 1e-4);
  assert.ok(mid.phase > 0.4 && mid.phase < 0.6);

  for (const pose of [start.pose, mid.pose, end.pose]) {
    const clearance = estimateFractalDistance(pose.pos, 'prism-sanctuary', realm.defaults);
    assert.ok(
      Number.isFinite(clearance) && clearance > 0.5,
      `Expected wide nave clearance during Prism Sanctuary dive, got ${clearance}`,
    );
  }
});

test('Vesperine infinite dive glides through portal corridor and wraps seamlessly across loop cycles', () => {
  const realm = getRealmById('vesperine');
  const duration = getDiveDurationSeconds('vesperine') / realm.defaults.speed;
  const start = computeInfiniteDiveState('vesperine', 0, realm.defaults, 1.0);
  const mid = computeInfiniteDiveState('vesperine', duration * 0.5, realm.defaults, 1.0);
  const end = computeInfiniteDiveState('vesperine', duration, realm.defaults, 1.0);

  assert.equal(start.active, true);
  assert.ok(Math.abs(start.pose.pos.x - end.pose.pos.x) < 1e-4);
  assert.ok(Math.abs(start.pose.pos.y - end.pose.pos.y) < 1e-4);
  assert.ok(Math.abs(start.pose.yaw - end.pose.yaw) < 1e-4);
  assert.ok(mid.phase > 0.4 && mid.phase < 0.6);

  for (const pose of [start.pose, mid.pose, end.pose]) {
    const clearance = estimateFractalDistance(pose.pos, 'vesperine', realm.defaults);
    assert.ok(
      Number.isFinite(clearance) && clearance > 0.35,
      `Expected clear portal sanctuary path during Vesperine dive, got ${clearance}`,
    );
  }
});

test('Mīzān infinite dive glides beneath Abbasid vaults and wraps cleanly across 4.6-unit bay cycles', () => {
  const realm = getRealmById('mizan');
  const duration = getDiveDurationSeconds('mizan') / realm.defaults.speed;
  const start = computeInfiniteDiveState('mizan', 0, realm.defaults, 1.0);
  const mid = computeInfiniteDiveState('mizan', duration * 0.5, realm.defaults, 1.0);
  const end = computeInfiniteDiveState('mizan', duration, realm.defaults, 1.0);

  assert.equal(start.active, true);
  assert.ok(Math.abs(start.pose.pos.x - end.pose.pos.x) < 1e-4);
  assert.ok(Math.abs(start.pose.pos.y - end.pose.pos.y) < 1e-4);
  assert.ok(Math.abs(start.pose.yaw - end.pose.yaw) < 1e-4);
  assert.ok(mid.phase > 0.4 && mid.phase < 0.6);

  // Sample across full 4.6-unit periodic bay translation including arch portal crossings
  for (const zOff of [0, 1.15, 2.3, 3.45, 4.6]) {
    for (const pose of [start.pose, mid.pose, end.pose]) {
      const shiftedPos = {x: pose.pos.x, y: pose.pos.y, z: pose.pos.z - zOff};
      const clearance = estimateFractalDistance(shiftedPos, 'mizan', realm.defaults);
      assert.ok(
        Number.isFinite(clearance) && clearance > 0.35,
        `Expected unobstructed Abbasid bay clearance at z=${shiftedPos.z.toFixed(2)}, got ${clearance}`,
      );
    }
  }
});

test('modularWrap maps any real value into [-0.5*P, 0.5*P) with exact periodic symmetry', () => {
  const P = 3.2;
  const half = 1.6;

  // Origin and within-bounds identity
  assert.equal(modularWrap(0, P), 0);
  assert.ok(Math.abs(modularWrap(1.0, P) - 1.0) < 1e-6);
  assert.ok(Math.abs(modularWrap(-1.0, P) - (-1.0)) < 1e-6);

  // Exact period boundary wraps cleanly
  assert.ok(Math.abs(modularWrap(P, P)) < 1e-6);
  assert.ok(Math.abs(modularWrap(-P, P)) < 1e-6);

  // Multiple period shifts preserve exact fractional offsets
  const shiftedPos = modularWrap(P * 25 + 0.42, P);
  assert.ok(Math.abs(shiftedPos - 0.42) < 1e-6, `Expected ~0.42, got ${shiftedPos}`);

  const shiftedNeg = modularWrap(-P * 18 - 0.75, P);
  assert.ok(Math.abs(shiftedNeg - (-0.75)) < 1e-6, `Expected ~-0.75, got ${shiftedNeg}`);

  // Range invariant: result is always strictly within [-half, half]
  for (let v = -20; v <= 20; v += 0.37) {
    const wrapped = modularWrap(v, P);
    assert.ok(wrapped >= -half - 1e-7 && wrapped <= half + 1e-7, `Out of bounds: ${wrapped}`);
  }
});

test('mirroredFold reflects coordinates continuously across [-limit, +limit]', () => {
  const limit = 1.2;

  // Center and within-bounds identity
  assert.equal(mirroredFold(0, limit), 0);
  assert.ok(Math.abs(mirroredFold(0.6, limit) - 0.6) < 1e-6);
  assert.ok(Math.abs(mirroredFold(-0.6, limit) - (-0.6)) < 1e-6);

  // Boundary points
  assert.ok(Math.abs(mirroredFold(limit, limit) - limit) < 1e-6);
  assert.ok(Math.abs(mirroredFold(-limit, limit) - (-limit)) < 1e-6);

  // Mirrored reflection past boundary
  const foldedPast = mirroredFold(limit + 0.2, limit);
  assert.ok(Math.abs(foldedPast - (limit - 0.2)) < 1e-6, `Expected ${limit - 0.2}, got ${foldedPast}`);

  // Bounded invariant across wide domain
  for (let v = -15; v <= 15; v += 0.43) {
    const folded = mirroredFold(v, limit);
    assert.ok(folded >= -limit - 1e-7 && folded <= limit + 1e-7, `Out of fold bounds: ${folded}`);
  }
});

test('Strategy A eliminates walls in periodic nave realms (Prism Sanctuary, Vesperine, Mīzān)', () => {
  // 1. Prism Sanctuary: Z-period 3.2
  const prismRealm = getRealmById('prism-sanctuary');
  const prismFlight = applyFlightTopologyWrapping(
    {x: 0, y: -0.18, z: 3.2 * 12 + 0.5},
    {x: 0, y: 0, z: -1.2},
    'prism-sanctuary',
    prismRealm.defaults,
  );
  assert.ok(Math.abs(prismFlight.pos.z - 0.5) < 1e-5, `Expected wrapped Z ~0.5, got ${prismFlight.pos.z}`);
  assert.equal(prismFlight.vel.z, -1.2, 'Velocity should remain unbroken');

  // 2. Vesperine: Z-period 4.2
  const vespRealm = getRealmById('vesperine');
  const vespFlight = applyFlightTopologyWrapping(
    {x: 0, y: -0.18, z: 4.2 * 8 - 0.7},
    {x: 0, y: 0, z: -0.9},
    'vesperine',
    vespRealm.defaults,
  );
  assert.ok(Math.abs(vespFlight.pos.z - (-0.7)) < 1e-5, `Expected wrapped Z ~-0.7, got ${vespFlight.pos.z}`);
  assert.equal(vespFlight.vel.z, -0.9, 'Velocity should remain unbroken');

  // 3. Mīzān: Z-period 4.6
  const mizanRealm = getRealmById('mizan');
  const mizanFlight = applyFlightTopologyWrapping(
    {x: 0, y: -0.46, z: 4.6 * 15 + 1.1},
    {x: 0, y: 0, z: -1.0},
    'mizan',
    mizanRealm.defaults,
  );
  assert.ok(Math.abs(mizanFlight.pos.z - 1.1) < 1e-5, `Expected wrapped Z ~1.1, got ${mizanFlight.pos.z}`);
  assert.equal(mizanFlight.vel.z, -1.0, 'Velocity should remain unbroken');
});

test('Strategy A eliminates walls in 2D periodic realms (Mycelial Canopy and Apollonian Spires)', () => {
  // Mycelial: 8.8-unit period along both X and Z
  const mycRealm = getRealmById('mycelial');
  const mycFlight = applyFlightTopologyWrapping(
    {x: 8.8 * 6 + 1.2, y: 0.5, z: 8.8 * 9 - 2.1},
    {x: 0.8, y: 0, z: -0.8},
    'mycelial',
    mycRealm.defaults,
  );
  assert.ok(Math.abs(mycFlight.pos.x - 1.2) < 1e-5, `Expected wrapped X ~1.2, got ${mycFlight.pos.x}`);
  assert.ok(Math.abs(mycFlight.pos.z - (-2.1)) < 1e-5, `Expected wrapped Z ~-2.1, got ${mycFlight.pos.z}`);
  assert.equal(mycFlight.vel.x, 0.8);
  assert.equal(mycFlight.vel.z, -0.8);

  // Apollonian: 2.0-unit period along both X and Z
  const apoRealm = getRealmById('apollonian');
  const apoFlight = applyFlightTopologyWrapping(
    {x: 2.0 * 20 + 0.35, y: 0.1, z: 2.0 * 35 - 0.45},
    {x: 0.5, y: 0, z: 0.5},
    'apollonian',
    apoRealm.defaults,
  );
  assert.ok(Math.abs(apoFlight.pos.x - 0.35) < 1e-5, `Expected wrapped X ~0.35, got ${apoFlight.pos.x}`);
  assert.ok(Math.abs(apoFlight.pos.z - (-0.45)) < 1e-5, `Expected wrapped Z ~-0.45, got ${apoFlight.pos.z}`);
  assert.equal(apoFlight.vel.x, 0.5);
  assert.equal(apoFlight.vel.z, 0.5);
});

test('Strategy B provides smooth geodesic deflection and distance-fog corridor wrap for Mandelbulb & Menger', () => {
  const mbRealm = getRealmById('mandelbulb');

  // 1. Geodesic curvature zone: 4.8 < r <= 6.2 deflects outward velocity smoothly onto a sphere
  const midFlight = applyFlightTopologyWrapping(
    {x: 0, y: 0, z: 5.5},
    {x: 0, y: 0, z: 1.0}, // flying outward along +Z
    'mandelbulb',
    mbRealm.defaults,
  );
  // Velocity is gently deflected inward without snapping (radial component reduced)
  assert.ok(midFlight.vel.z < 1.0 && midFlight.vel.z > 0.4, `Expected deflected vel, got ${midFlight.vel.z}`);
  assert.equal(midFlight.pos.z, 5.5);

  // 2. Fog corridor wrap: past R_max (6.2) in dense fog, wraps seamlessly to approach corridor
  const farFlight = applyFlightTopologyWrapping(
    {x: 0, y: 0.25, z: 6.8},
    {x: 0, y: 0, z: 1.0}, // outward along +Z
    'mandelbulb',
    mbRealm.defaults,
  );
  // Position is wrapped to the opposite side facing the fractal
  assert.ok(farFlight.pos.z < 0 && farFlight.pos.z > -3.2, `Expected wrapped Z, got ${farFlight.pos.z}`);
  // Velocity is completely preserved: pointing towards the fractal from the new approach position!
  assert.equal(farFlight.vel.z, 1.0, 'Forward velocity must remain unbroken');
});

test('sustained forward flight in stepFlightCamera never hits an invisible wall', () => {
  // Test Prism Sanctuary sustained flight for 180 frames (~3 seconds of sustained forward boost)
  const prismRealm = getRealmById('prism-sanctuary');
  let cam = createCameraState(prismRealm.spawnPos, 0, 0);

  let initialZ = cam.pos.z;
  let totalAdvance = 0;

  for (let frame = 0; frame < 180; frame++) {
    const prevZ = cam.pos.z;
    const res = stepFlightCamera(
      cam,
      {
        forward: 1,
        right: 0,
        up: 0,
        yawRate: 0,
        pitchRate: 0,
        pointerYaw: 0,
        pointerPitch: 0,
        dollyImpulse: 0,
        boost: 1,
        smoothness: 0.5,
      },
      'prism-sanctuary',
      prismRealm.defaults,
      1 / 60,
    );
    cam = res.camera;

    // Track total forward progress taking modular wrap into account
    let dz = prevZ - cam.pos.z;
    if (dz < -1.6) dz += 3.2; // unwrapped step
    totalAdvance += dz;

    // Velocity must remain positive and strong once accelerated (never stopped by any wall)
    if (frame >= 5) {
      assert.ok(cam.vel.z < -0.5, `Frame ${frame}: velocity dropped to ${cam.vel.z}`);
    }
    // Position must remain float32-bounded near origin
    assert.ok(Math.abs(cam.pos.z) <= 1.6 + 1e-4, `Frame ${frame}: pos.z escaped bounds: ${cam.pos.z}`);
  }

  // Camera successfully flew forward through multiple nave bays without ever stopping
  assert.ok(totalAdvance > 7.0, `Expected total advance > 7.0, got ${totalAdvance}`);
});

