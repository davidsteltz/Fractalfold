import test from 'node:test';
import assert from 'node:assert/strict';
import {
  blendCameraTowards,
  computeOrbitCamera,
  computeProximityVelocityScale,
  createCameraState,
  dampAngle,
  estimateFractalDistance,
  formatCoord,
  getCameraBasis,
  smoothSurfaceDistance,
  stepFlightCamera,
} from './math';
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
