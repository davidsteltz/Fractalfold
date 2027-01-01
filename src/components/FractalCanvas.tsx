import {forwardRef, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {
  computeInfiniteDiveState,
  INACTIVE_DIVE_STATE,
  resolveDiveExitPose,
  type DiveFrameState,
  type MotionMode,
} from '../fractal/dive';
import {computeLivingDrift} from '../fractal/drift';
import {
  hexToRgb01,
  resolveMaterialShaderIndex,
  sunAnglesToDirection,
  type EnvironmentSettings,
} from '../fractal/environment';
import {
  DEFAULT_GAMEPAD_SETTINGS,
  formatGamepadName,
  sampleGamepadState,
  selectActiveGamepad,
  type GamepadButtonActions,
  type GamepadLike,
} from '../fractal/gamepad';
import {
  blendCameraTowards,
  checkPrefersReducedMotion,
  clamp,
  computeLandingDollyCamera,
  computeOrbitCamera,
  createCameraState,
  damp,
  getCameraBasis,
  LANDING_TELEPHOTO_FOV,
  probeCenterCrossFocusDistance,
  raycastFractalSurface,
  smoothSurfaceDistance,
  stepFlightCamera,
  type CameraState,
} from '../fractal/math';
import {
  buildRenderSignature,
  createDynamicScaleState,
  DEFAULT_SCALE_CONFIG,
  stepDynamicScale,
} from '../fractal/performance';
import {
  EXPORT_MEMORY_LIMITS,
  releaseCanvasMemory,
  resolveExportScalePolicy,
  resolveLoopCapturePolicy,
  type ExportScaleChoice,
  type ExportScalePolicy,
  type LoopCapturePolicy,
} from '../fractal/export';
import {isEmbeddedPreviewContext} from '../fractal/previewSafety';
import {
  computeAutoDof,
  computeProgressiveQualityBoost,
  computeStillnessRefinement,
  createAutofocusRuntimeState,
  getApertureOffset,
  getSubpixelJitter,
  resetAutofocusRuntime,
  resolveMaxProgressiveSamples,
  setAutofocusTarget,
  stepAutofocusRuntime,
  stepProgressiveSample,
  writeStillnessSampleSeed,
  type AutofocusRuntimeState,
  type CinemaFocusState,
  type FocusMode,
} from '../fractal/progressive';
import {getRealmById, type FractalParams, type RealmId, type Vec3} from '../fractal/realms';
import {
  createDepthPrepassShaderSource,
  createFragmentShaderSource,
  createPresentShaderSource,
  DEPTH_DILATE_FRAGMENT_SHADER_SOURCE,
  VERTEX_SHADER_SOURCE,
} from '../fractal/shaders';
import {
  computeTwoFingerGesture,
  detectCoarseTouchDevice,
  EMPTY_TOUCH_FLIGHT,
  type TouchFlightInput,
  type TouchPoint,
} from '../fractal/touch';
import {
  compileShader,
  createRenderTarget,
  createWebGL2Context,
  destroyRenderTarget,
  detectSoftwareGl,
  getParallelShaderCompileExtension,
  observeCanvasResize,
  startAsyncProgramCompile,
  type AsyncProgramHandle,
  type RenderTarget,
} from '../fractal/webgl';

export interface CameraTelemetry {
  x: number;
  y: number;
  z: number;
  surfaceDistance: number;
  speed: number;
}

export interface FlightSettings {
  lookSensitivity: number;
  smoothness: number;
  invertY: boolean;
}

export const DEFAULT_FLIGHT_SETTINGS: FlightSettings = {
  lookSensitivity: 1.0,
  smoothness: 0.72,
  invertY: false,
};

export interface GamepadConnectionInfo {
  connected: boolean;
  name: string;
}

export interface CameraPose {
  pos: Vec3;
  yaw: number;
  pitch: number;
  roll?: number;
}

export interface FocusPullEvent {
  hit: boolean;
  focusDist: number;
  screenX: number;
  screenY: number;
}

export interface CapturedExportFrame {
  canvas: HTMLCanvasElement;
  policy: ExportScalePolicy;
}

export interface FractalCanvasHandle {
  resetCamera: (instant?: boolean) => void;
  glideToPose: (target: CameraPose, instant?: boolean) => void;
  getCameraPose: () => CameraPose;
  setTouchFlightInput: (input: TouchFlightInput) => void;
  captureFrame: () => HTMLCanvasElement | null;
  captureExportFrame: (requestedScale?: ExportScaleChoice) => CapturedExportFrame | null;
  getLoopCapturePolicy: () => LoopCapturePolicy | null;
  setLoopCaptureCallback: (cb: ((canvas: HTMLCanvasElement) => void) | null) => void;
  getCanvasElement: () => HTMLCanvasElement | null;
}

interface FractalCanvasProps {
  realmId: RealmId;
  initialPose?: CameraPose;
  fov?: number;
  params: FractalParams;
  environment: EnvironmentSettings;
  cinemaFocus: CinemaFocusState;
  flightSettings: FlightSettings;
  mode: 'title' | 'playing' | 'paused';
  motionMode: MotionMode;
  livingDrift: boolean;
  recordingLoop?: boolean;
  onCancelMotion?: () => void;
  onTelemetry?: (telemetry: CameraTelemetry) => void;
  onFocusPull?: (event: FocusPullEvent) => void;
  onFocusAutoRelease?: () => void;
  onPoseSettled?: (pose: CameraPose) => void;
  onProgressiveState?: (status: { active: boolean; progress: number; converged: boolean }) => void;
  onGamepadStatus?: (status: GamepadConnectionInfo) => void;
  onGamepadAction?: (actions: GamepadButtonActions) => void;
  onTouchDetected?: () => void;
  onFlightActivityChange?: (active: boolean) => void;
}

interface CompiledDepthProgram {
  program: WebGLProgram;
  locResolution: WebGLUniformLocation | null;
  locCamPos: WebGLUniformLocation | null;
  locCamForward: WebGLUniformLocation | null;
  locCamRight: WebGLUniformLocation | null;
  locCamUp: WebGLUniformLocation | null;
  locPower: WebGLUniformLocation | null;
  locScale: WebGLUniformLocation | null;
  locFov: WebGLUniformLocation | null;
  locMaxSteps: WebGLUniformLocation | null;
  locSurfaceDist: WebGLUniformLocation | null;
  locDiveMix: WebGLUniformLocation | null;
  locDivePhase: WebGLUniformLocation | null;
  locDiveZoom: WebGLUniformLocation | null;
  locDiveOctaves: WebGLUniformLocation | null;
  locDiveAnchor: WebGLUniformLocation | null;
}

interface CompiledDepthDilateProgram {
  program: WebGLProgram;
  locRawDepthTex: WebGLUniformLocation | null;
  locRawInvRes: WebGLUniformLocation | null;
  locRawUvScale: WebGLUniformLocation | null;
  locRawUvMax: WebGLUniformLocation | null;
}

interface CompiledMainProgram {
  program: WebGLProgram;
  locResolution: WebGLUniformLocation | null;
  locTime: WebGLUniformLocation | null;
  locCamPos: WebGLUniformLocation | null;
  locCamForward: WebGLUniformLocation | null;
  locCamRight: WebGLUniformLocation | null;
  locCamUp: WebGLUniformLocation | null;
  locPower: WebGLUniformLocation | null;
  locScale: WebGLUniformLocation | null;
  locFog: WebGLUniformLocation | null;
  locFov: WebGLUniformLocation | null;
  locMaxSteps: WebGLUniformLocation | null;
  locBootLight: WebGLUniformLocation | null;
  locSurfaceDist: WebGLUniformLocation | null;
  locSunDir: WebGLUniformLocation | null;
  locKeyIntensity: WebGLUniformLocation | null;
  locAoStrength: WebGLUniformLocation | null;
  locSpecular: WebGLUniformLocation | null;
  locTextureStrength: WebGLUniformLocation | null;
  locColorShadow: WebGLUniformLocation | null;
  locColorMid: WebGLUniformLocation | null;
  locColorHighlight: WebGLUniformLocation | null;
  locColorSky: WebGLUniformLocation | null;
  locDepthTex: WebGLUniformLocation | null;
  locDepthUvScale: WebGLUniformLocation | null;
  locDepthUvMax: WebGLUniformLocation | null;
  locUseDepthPrepass: WebGLUniformLocation | null;
  locPrevAccum: WebGLUniformLocation | null;
  locAccumUvScale: WebGLUniformLocation | null;
  locAccumUvMax: WebGLUniformLocation | null;
  locBlendWeight: WebGLUniformLocation | null;
  locSampleIndex: WebGLUniformLocation | null;
  locJitter: WebGLUniformLocation | null;
  locApertureOffset: WebGLUniformLocation | null;
  locDofAperture: WebGLUniformLocation | null;
  locFocusDist: WebGLUniformLocation | null;
  locStillRefine: WebGLUniformLocation | null;
  locSampleSeed: WebGLUniformLocation | null;
  locDiveMix: WebGLUniformLocation | null;
  locDivePhase: WebGLUniformLocation | null;
  locDiveZoom: WebGLUniformLocation | null;
  locDiveOctaves: WebGLUniformLocation | null;
  locDiveAnchor: WebGLUniformLocation | null;
  locDiveCrossfade: WebGLUniformLocation | null;
  locDiveNextZoom: WebGLUniformLocation | null;
  locDiveNextOctaves: WebGLUniformLocation | null;
  locPatina: WebGLUniformLocation | null;
  lastStaticSig: string;
  samplersBound: boolean;
}

interface CompiledPresentProgram {
  program: WebGLProgram;
  locAccumTex: WebGLUniformLocation | null;
  locResolution: WebGLUniformLocation | null;
  locAccumUvScale: WebGLUniformLocation | null;
  locAccumUvMax: WebGLUniformLocation | null;
  locExposure: WebGLUniformLocation | null;
  locLandingDof: WebGLUniformLocation | null;
}

interface AsyncProgramEntry<T> {
  handle: AsyncProgramHandle;
  compiled: T | null;
}

function extractDepthUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): CompiledDepthProgram {
  return {
    program,
    locResolution: gl.getUniformLocation(program, 'uResolution'),
    locCamPos: gl.getUniformLocation(program, 'uCamPos'),
    locCamForward: gl.getUniformLocation(program, 'uCamForward'),
    locCamRight: gl.getUniformLocation(program, 'uCamRight'),
    locCamUp: gl.getUniformLocation(program, 'uCamUp'),
    locPower: gl.getUniformLocation(program, 'uPower'),
    locScale: gl.getUniformLocation(program, 'uScale'),
    locFov: gl.getUniformLocation(program, 'uFov'),
    locMaxSteps: gl.getUniformLocation(program, 'uMaxSteps'),
    locSurfaceDist: gl.getUniformLocation(program, 'uSurfaceDist'),
    locDiveMix: gl.getUniformLocation(program, 'uDiveMix'),
    locDivePhase: gl.getUniformLocation(program, 'uDivePhase'),
    locDiveZoom: gl.getUniformLocation(program, 'uDiveZoom'),
    locDiveOctaves: gl.getUniformLocation(program, 'uDiveOctaves'),
    locDiveAnchor: gl.getUniformLocation(program, 'uDiveAnchor'),
  };
}

function extractDepthDilateUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): CompiledDepthDilateProgram {
  return {
    program,
    locRawDepthTex: gl.getUniformLocation(program, 'uRawDepthTex'),
    locRawInvRes: gl.getUniformLocation(program, 'uRawInvRes'),
    locRawUvScale: gl.getUniformLocation(program, 'uRawUvScale'),
    locRawUvMax: gl.getUniformLocation(program, 'uRawUvMax'),
  };
}

function extractMainUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): CompiledMainProgram {
  return {
    program,
    locResolution: gl.getUniformLocation(program, 'uResolution'),
    locTime: gl.getUniformLocation(program, 'uTime'),
    locCamPos: gl.getUniformLocation(program, 'uCamPos'),
    locCamForward: gl.getUniformLocation(program, 'uCamForward'),
    locCamRight: gl.getUniformLocation(program, 'uCamRight'),
    locCamUp: gl.getUniformLocation(program, 'uCamUp'),
    locPower: gl.getUniformLocation(program, 'uPower'),
    locScale: gl.getUniformLocation(program, 'uScale'),
    locFog: gl.getUniformLocation(program, 'uFog'),
    locFov: gl.getUniformLocation(program, 'uFov'),
    locMaxSteps: gl.getUniformLocation(program, 'uMaxSteps'),
    locBootLight: gl.getUniformLocation(program, 'uBootLight'),
    locSurfaceDist: gl.getUniformLocation(program, 'uSurfaceDist'),
    locSunDir: gl.getUniformLocation(program, 'uSunDir'),
    locKeyIntensity: gl.getUniformLocation(program, 'uKeyIntensity'),
    locAoStrength: gl.getUniformLocation(program, 'uAoStrength'),
    locSpecular: gl.getUniformLocation(program, 'uSpecular'),
    locTextureStrength: gl.getUniformLocation(program, 'uTextureStrength'),
    locColorShadow: gl.getUniformLocation(program, 'uColorShadow'),
    locColorMid: gl.getUniformLocation(program, 'uColorMid'),
    locColorHighlight: gl.getUniformLocation(program, 'uColorHighlight'),
    locColorSky: gl.getUniformLocation(program, 'uColorSky'),
    locDepthTex: gl.getUniformLocation(program, 'uDepthTex'),
    locDepthUvScale: gl.getUniformLocation(program, 'uDepthUvScale'),
    locDepthUvMax: gl.getUniformLocation(program, 'uDepthUvMax'),
    locUseDepthPrepass: gl.getUniformLocation(program, 'uUseDepthPrepass'),
    locPrevAccum: gl.getUniformLocation(program, 'uPrevAccum'),
    locAccumUvScale: gl.getUniformLocation(program, 'uAccumUvScale'),
    locAccumUvMax: gl.getUniformLocation(program, 'uAccumUvMax'),
    locBlendWeight: gl.getUniformLocation(program, 'uBlendWeight'),
    locSampleIndex: gl.getUniformLocation(program, 'uSampleIndex'),
    locJitter: gl.getUniformLocation(program, 'uJitter'),
    locApertureOffset: gl.getUniformLocation(program, 'uApertureOffset'),
    locDofAperture: gl.getUniformLocation(program, 'uDofAperture'),
    locFocusDist: gl.getUniformLocation(program, 'uFocusDist'),
    locStillRefine: gl.getUniformLocation(program, 'uStillRefine'),
    locSampleSeed: gl.getUniformLocation(program, 'uSampleSeed'),
    locDiveMix: gl.getUniformLocation(program, 'uDiveMix'),
    locDivePhase: gl.getUniformLocation(program, 'uDivePhase'),
    locDiveZoom: gl.getUniformLocation(program, 'uDiveZoom'),
    locDiveOctaves: gl.getUniformLocation(program, 'uDiveOctaves'),
    locDiveAnchor: gl.getUniformLocation(program, 'uDiveAnchor'),
    locDiveCrossfade: gl.getUniformLocation(program, 'uDiveCrossfade'),
    locDiveNextZoom: gl.getUniformLocation(program, 'uDiveNextZoom'),
    locDiveNextOctaves: gl.getUniformLocation(program, 'uDiveNextOctaves'),
    locPatina: gl.getUniformLocation(program, 'uPatina'),
    lastStaticSig: '',
    samplersBound: false,
  };
}

function extractPresentUniforms(
  gl: WebGL2RenderingContext,
  program: WebGLProgram,
): CompiledPresentProgram {
  return {
    program,
    locAccumTex: gl.getUniformLocation(program, 'uAccumTex'),
    locResolution: gl.getUniformLocation(program, 'uResolution'),
    locAccumUvScale: gl.getUniformLocation(program, 'uAccumUvScale'),
    locAccumUvMax: gl.getUniformLocation(program, 'uAccumUvMax'),
    locExposure: gl.getUniformLocation(program, 'uExposure'),
    locLandingDof: gl.getUniformLocation(program, 'uLandingDof'),
  };
}

function wantsPow8FastOnly(
  realmIndex: number,
  power: number,
  scale: number,
  diveMix: number,
): boolean {
  return (
    realmIndex === 0 &&
    diveMix <= 0.001 &&
    Math.abs(power - 8.0) < 0.002 &&
    Math.abs(scale - 1.0) < 0.002
  );
}

function readBrowserGamepads(): readonly (GamepadLike | null)[] {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function') {
      return navigator.getGamepads() as readonly (GamepadLike | null)[];
    }
  } catch {
    // Ignore Permissions-Policy restrictions in sandboxed embeds
  }
  return [];
}

export const FractalCanvas = forwardRef<FractalCanvasHandle, FractalCanvasProps>(
  function FractalCanvas(
    {
      realmId,
      initialPose,
      fov,
      params,
      environment,
      cinemaFocus,
      flightSettings,
      mode,
      motionMode,
      livingDrift,
      recordingLoop = false,
      onCancelMotion,
      onTelemetry,
      onFocusPull,
      onFocusAutoRelease,
      onPoseSettled,
      onProgressiveState,
      onGamepadStatus,
      onGamepadAction,
      onTouchDetected,
      onFlightActivityChange,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [webglError, setWebglError] = useState<string | null>(null);

    // Keep live props in refs so WebGLRenderer lifecycle mounts once and never tears down
    const propsRef = useRef({
      realmId,
      fov,
      params,
      environment,
      cinemaFocus,
      flightSettings,
      mode,
      motionMode,
      livingDrift,
      recordingLoop,
      onCancelMotion,
      onTelemetry,
      onFocusPull,
      onFocusAutoRelease,
      onPoseSettled,
      onProgressiveState,
      onGamepadStatus,
      onGamepadAction,
      onTouchDetected,
      onFlightActivityChange,
    });
    propsRef.current = {
      realmId,
      fov,
      params,
      environment,
      cinemaFocus,
      flightSettings,
      mode,
      motionMode,
      livingDrift,
      recordingLoop,
      onCancelMotion,
      onTelemetry,
      onFocusPull,
      onFocusAutoRelease,
      onPoseSettled,
      onProgressiveState,
      onGamepadStatus,
      onGamepadAction,
      onTouchDetected,
      onFlightActivityChange,
    };

    const initialRealm = getRealmById(realmId);
    const initialAspect =
      typeof window !== 'undefined' && window.innerHeight > 0
        ? window.innerWidth / window.innerHeight
        : 1.6;
    const initialLanding =
      !initialPose && mode === 'title'
        ? computeLandingDollyCamera(
            0,
            initialRealm.orbitRadius,
            initialRealm.orbitHeight,
            initialRealm.orbitTarget,
            initialAspect,
            checkPrefersReducedMotion(),
          )
        : null;
    const cameraRef = useRef<CameraState>(
      initialLanding
        ? createCameraState(
            initialLanding.pos,
            initialLanding.yaw,
            initialLanding.pitch,
            initialLanding.roll,
          )
        : createCameraState(
            initialPose?.pos ?? initialRealm.spawnPos,
            initialPose?.yaw ?? initialRealm.spawnYaw,
            initialPose?.pitch ?? initialRealm.spawnPitch,
            initialPose?.roll ?? 0,
          ),
    );
    const effectiveFovRef = useRef<number>(
      mode === 'title' && !initialPose ? LANDING_TELEPHOTO_FOV : (fov ?? 1.25),
    );
    const landingDofWeightRef = useRef<number>(mode === 'title' && !initialPose ? 0.14 : 0.0);
    const landingFocusDistRef = useRef<number>(initialLanding?.focalDist ?? 2.35);
    const lastRealmRef = useRef<RealmId>(realmId);
    const keysRef = useRef<Set<string>>(new Set());
    const activePointersRef = useRef<Map<number, TouchPoint>>(new Map());
    // Pending pointer look, wheel/pinch dolly & two-finger pan accumulators drained smoothly each frame
    const pointerPendingRef = useRef<{yaw: number; pitch: number}>({yaw: 0, pitch: 0});
    const wheelPendingRef = useRef<number>(0);
    const touchPanPendingRef = useRef<{right: number; up: number}>({right: 0, up: 0});
    const touchFlightRef = useRef<TouchFlightInput>({...EMPTY_TOUCH_FLIGHT});
    // Smooth glide target for camera resets and curated vistas (cancelled instantly by user input)
    const glideTargetRef = useRef<{active: boolean; remaining: number; target: CameraPose | null}>({
      active: false,
      remaining: 0,
      target: null,
    });
    // Live cinema focus rack state for smooth focal plane transitions & flight auto-release anchor
    const rackedFocusDistRef = useRef<number>(cinemaFocus.focusDist);
    const wasFocusLockedRef = useRef<boolean>(cinemaFocus.locked);
    const prevFocusModeRef = useRef<FocusMode>(cinemaFocus.mode ?? 'auto');
    const afRuntimeRef = useRef<AutofocusRuntimeState>(
      createAutofocusRuntimeState(cinemaFocus.focusDist),
    );
    const focusAnchorPosRef = useRef<Vec3 | null>(
      cinemaFocus.locked ? {...cameraRef.current.pos} : null,
    );
    // Live drifted parameters (updated at 60fps when Living Drift is active without React state churn)
    const driftTimeRef = useRef<number>(0);
    const effectivePowerRef = useRef<number>(params.power);
    // Infinite Dive state (phase, exponential zoom, and smooth entry/exit blend)
    const diveTimeRef = useRef<number>(0);
    const diveMixRef = useRef<number>(0);
    const diveStateRef = useRef<DiveFrameState>(INACTIVE_DIVE_STATE);
    const prevMotionModeRef = useRef<MotionMode>(motionMode);
    const captureFnRef = useRef<
      ((requestedScale?: ExportScaleChoice) => CapturedExportFrame | null) | null
    >(null);
    const loopCaptureCallbackRef = useRef<((canvas: HTMLCanvasElement) => void) | null>(null);
    const isCapturingExportRef = useRef(false);
    const glEnvRef = useRef<{isSoftwareGl: boolean; isEmbedded: boolean}>({
      isSoftwareGl: false,
      isEmbedded: isEmbeddedPreviewContext(),
    });

    // Reset camera cleanly when switching fractal realms
    useEffect(() => {
      if (lastRealmRef.current !== realmId) {
        lastRealmRef.current = realmId;
        const realm = getRealmById(realmId);
        pointerPendingRef.current = {yaw: 0, pitch: 0};
        wheelPendingRef.current = 0;
        touchPanPendingRef.current = {right: 0, up: 0};
        glideTargetRef.current = {active: false, remaining: 0, target: null};
        if (propsRef.current.motionMode === 'dive') {
          diveTimeRef.current = 0;
          diveMixRef.current = 1;
          const initialDive = computeInfiniteDiveState(realmId, 0, propsRef.current.params, 1);
          diveStateRef.current = initialDive;
          const nextCam = createCameraState(
            initialDive.pose.pos,
            initialDive.pose.yaw,
            initialDive.pose.pitch,
          );
          nextCam.roll = initialDive.pose.roll;
          cameraRef.current = nextCam;
        } else if (propsRef.current.mode === 'title') {
          diveTimeRef.current = 0;
          diveMixRef.current = 0;
          diveStateRef.current = INACTIVE_DIVE_STATE;
          const aspect =
            typeof window !== 'undefined' && window.innerHeight > 0
              ? window.innerWidth / window.innerHeight
              : 1.6;
          const dolly = computeLandingDollyCamera(
            0,
            realm.orbitRadius,
            realm.orbitHeight,
            realm.orbitTarget,
            aspect,
            checkPrefersReducedMotion(),
          );
          cameraRef.current = createCameraState(dolly.pos, dolly.yaw, dolly.pitch, dolly.roll);
          landingFocusDistRef.current = dolly.focalDist;
        } else {
          diveTimeRef.current = 0;
          diveMixRef.current = 0;
          diveStateRef.current = INACTIVE_DIVE_STATE;
          cameraRef.current = createCameraState(realm.spawnPos, realm.spawnYaw, realm.spawnPitch);
        }
        resetAutofocusRuntime(afRuntimeRef.current, propsRef.current.cinemaFocus.focusDist);
      }
    }, [realmId]);

    useImperativeHandle(
      ref,
      () => ({
        resetCamera: (instant = false) => {
          pointerPendingRef.current = {yaw: 0, pitch: 0};
          wheelPendingRef.current = 0;
          touchPanPendingRef.current = {right: 0, up: 0};
          const realm = getRealmById(propsRef.current.realmId);
          const pose: CameraPose = {
            pos: realm.spawnPos,
            yaw: realm.spawnYaw,
            pitch: realm.spawnPitch,
            roll: 0,
          };
          if (instant) {
            cameraRef.current = createCameraState(pose.pos, pose.yaw, pose.pitch, pose.roll);
            glideTargetRef.current = {active: false, remaining: 0, target: null};
          } else {
            glideTargetRef.current = {active: true, remaining: 1.05, target: pose};
          }
          resetAutofocusRuntime(afRuntimeRef.current);
        },
        glideToPose: (target: CameraPose, instant = false) => {
          pointerPendingRef.current = {yaw: 0, pitch: 0};
          wheelPendingRef.current = 0;
          touchPanPendingRef.current = {right: 0, up: 0};
          if (instant) {
            cameraRef.current = createCameraState(
              target.pos,
              target.yaw,
              target.pitch,
              target.roll ?? 0,
            );
            glideTargetRef.current = {active: false, remaining: 0, target: null};
          } else {
            glideTargetRef.current = {active: true, remaining: 1.25, target};
          }
          resetAutofocusRuntime(afRuntimeRef.current);
        },
        getCameraPose: () => {
          const c = cameraRef.current;
          return {
            pos: {x: c.pos.x, y: c.pos.y, z: c.pos.z},
            yaw: c.yaw,
            pitch: c.pitch,
            roll: c.roll,
          };
        },
        setTouchFlightInput: (input: TouchFlightInput) => {
          touchFlightRef.current = input;
        },
        captureFrame: () => captureFnRef.current?.(1)?.canvas ?? null,
        captureExportFrame: (requestedScale: ExportScaleChoice = 1) =>
          captureFnRef.current?.(requestedScale) ?? null,
        getLoopCapturePolicy: () => {
          const canvas = canvasRef.current;
          if (!canvas || canvas.width <= 0 || canvas.height <= 0) return null;
          return resolveLoopCapturePolicy({
            sourceWidth: canvas.width,
            sourceHeight: canvas.height,
            isEmbedded: glEnvRef.current.isEmbedded,
            isMobile: detectCoarseTouchDevice(),
            isSoftwareGl: glEnvRef.current.isSoftwareGl,
          });
        },
        setLoopCaptureCallback: (cb: ((canvas: HTMLCanvasElement) => void) | null) => {
          loopCaptureCallbackRef.current = cb;
        },
        getCanvasElement: () => canvasRef.current,
      }),
      [],
    );

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      let disposed = false;
      let bootRafId = 0;
      let bootTimerId = 0;
      let contextRestoreCount = 0;
      let cleanupWebGL: (() => void) | null = null;

      const initWebGL = (): (() => void) | null => {
        if (disposed) return null;

        const gl = createWebGL2Context(canvas);
        if (!gl) {
          setWebglError('WebGL2 is unavailable in this browser.');
          return null;
        }

        const isEmbedded = isEmbeddedPreviewContext();
        const isSoftwareGl = detectSoftwareGl(gl);
        glEnvRef.current = {isSoftwareGl, isEmbedded};
        const parallelExt = getParallelShaderCompileExtension(gl);
        const sharedVs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE, 'SharedVertex');
        if (!sharedVs) {
          gl.getExtension('WEBGL_lose_context')?.loseContext();
          setWebglError('WebGL vertex shader failed to compile.');
          return null;
        }

        // Enable half-float/float FBO rendering when available for true linear HDR accumulation in standalone tabs
        if (!isEmbedded) {
          gl.getExtension('EXT_color_buffer_float');
          gl.getExtension('EXT_color_buffer_half_float');
        }

        // Non-blocking async shader caches per (realm, pow8Mode) and (realm, material, hdrMode, pow8Mode).
        // Depth pre-pass & dilation shaders are started lazily after Frame 1 paints so Present + Main
        // get 100% of ANGLE's background compiler threads on cold first load.
        const depthProgramCache = new Map<number, AsyncProgramEntry<CompiledDepthProgram>>();
        const mainProgramCache = new Map<number, AsyncProgramEntry<CompiledMainProgram>>();
        let depthDilateEntry: AsyncProgramEntry<CompiledDepthDilateProgram> | null = null;
        let depthDilateFailed = false;
        let presentEntry: AsyncProgramEntry<CompiledPresentProgram> | null = null;
        let presentEntryHdrFallback = false;
        let lastReadyMain: {realmIndex: number; program: CompiledMainProgram} | null = null;
        let lastReadyDepth: {realmIndex: number; program: CompiledDepthProgram} | null = null;

        const vao = gl.createVertexArray();
        gl.bindVertexArray(vao);

        let contextLost = false;
        let lastSceneSignature = '';
        let completedSamples = 0;
        let accumReadIdx = 0;
        let useHdrFallback = false;
        let lastReadyProgram: CompiledMainProgram | null = null;
        let lastRenderExposure = NaN;
        let rawDepthTarget: RenderTarget | null = null;
        let dilatedDepthTarget: RenderTarget | null = null;
        let accumTargets: [RenderTarget | null, RenderTarget | null] = [null, null];

        // Lightweight boot warmup budget: starts at <=1.0 DPR, 0.75 internal scale, Light steps,
        // then smoothly ramps up once fast frame execution is verified.
        let bootWarmupFrames = 0;
        let bootWarmedUp = false;
        let bootSlowFrames = 0;
        let bootFastGpu = true;

        const invalidateProgramUniformCache = () => {
          for (const cached of mainProgramCache.values()) {
            if (cached.compiled) {
              cached.compiled.lastStaticSig = '';
            }
          }
        };

        const disposeTargets = () => {
          destroyRenderTarget(gl, rawDepthTarget);
          destroyRenderTarget(gl, dilatedDepthTarget);
          destroyRenderTarget(gl, accumTargets[0]);
          destroyRenderTarget(gl, accumTargets[1]);
          rawDepthTarget = null;
          dilatedDepthTarget = null;
          accumTargets = [null, null];
        };

        const disposeAllPrograms = () => {
          for (const entry of depthProgramCache.values()) {
            entry.handle.dispose();
          }
          depthProgramCache.clear();
          for (const entry of mainProgramCache.values()) {
            entry.handle.dispose();
          }
          mainProgramCache.clear();
          if (depthDilateEntry) {
            depthDilateEntry.handle.dispose();
            depthDilateEntry = null;
          }
          if (presentEntry) {
            presentEntry.handle.dispose();
            presentEntry = null;
          }
        };

        let frameId = 0;
        let timerId = 0;
        let stopObservingResize = () => {};
        let detachListeners = () => {};
        let glCleanedUp = false;

        const disposeAllGlResources = (loseContext = true) => {
          if (glCleanedUp) return;
          glCleanedUp = true;
          captureFnRef.current = null;
          loopCaptureCallbackRef.current = null;
          isCapturingExportRef.current = false;
          cancelAnimationFrame(frameId);
          clearTimeout(timerId);
          stopObservingResize();
          detachListeners();
          disposeTargets();
          disposeAllPrograms();
          gl.deleteVertexArray(vao);
          gl.deleteShader(sharedVs);
          if (loseContext) {
            gl.getExtension('WEBGL_lose_context')?.loseContext();
          }
        };

        const failWithFallback = (message: string) => {
          if (glCleanedUp) return;
          disposed = true;
          disposeAllGlResources(true);
          setWebglError(message);
        };

        const pollDepthProgram = (
          realmIndex: number,
          pow8Fast: boolean,
        ): CompiledDepthProgram | null => {
          const key = realmIndex * 2 + (pow8Fast ? 1 : 0);
          let entry = depthProgramCache.get(key);
          if (!entry) {
            const handle = startAsyncProgramCompile(
              gl,
              sharedVs,
              createDepthPrepassShaderSource(realmIndex, pow8Fast),
              `Depth_${realmIndex}`,
              parallelExt,
            );
            if (!handle) return null;
            entry = {handle, compiled: null};
            depthProgramCache.set(key, entry);
          }
          const status = entry.handle.poll();
          if (status === 'ready') {
            if (!entry.compiled) {
              entry.compiled = extractDepthUniforms(gl, entry.handle.program);
            }
            lastReadyDepth = {realmIndex, program: entry.compiled};
            return entry.compiled;
          }
          if (status === 'error') {
            depthProgramCache.delete(key);
            if (!lastReadyDepth) {
              failWithFallback('Depth pre-pass shader failed to compile.');
            }
            return null;
          }
          return lastReadyDepth?.realmIndex === realmIndex ? lastReadyDepth.program : null;
        };

        const pollDepthDilateProgram = (): CompiledDepthDilateProgram | null => {
          if (depthDilateFailed) return null;
          if (!depthDilateEntry) {
            const handle = startAsyncProgramCompile(
              gl,
              sharedVs,
              DEPTH_DILATE_FRAGMENT_SHADER_SOURCE,
              'DepthDilate',
              parallelExt,
            );
            if (!handle) {
              depthDilateFailed = true;
              return null;
            }
            depthDilateEntry = {handle, compiled: null};
          }
          const status = depthDilateEntry.handle.poll();
          if (status === 'ready') {
            if (!depthDilateEntry.compiled) {
              depthDilateEntry.compiled = extractDepthDilateUniforms(gl, depthDilateEntry.handle.program);
            }
            return depthDilateEntry.compiled;
          }
          if (status === 'error') {
            depthDilateEntry = null;
            depthDilateFailed = true;
          }
          return null;
        };

        const pollMainProgram = (
          realmIndex: number,
          materialIndex: number,
          hdrFallback: boolean,
          pow8Fast: boolean,
        ): CompiledMainProgram | null => {
          const key = ((realmIndex * 8 + materialIndex) * 2 + (hdrFallback ? 1 : 0)) * 2 + (pow8Fast ? 1 : 0);
          let entry = mainProgramCache.get(key);
          if (!entry) {
            const handle = startAsyncProgramCompile(
              gl,
              sharedVs,
              createFragmentShaderSource(realmIndex, materialIndex, {
                isSoftwareGl,
                useHdrFallback: hdrFallback,
                pow8FastOnly: pow8Fast,
              }),
              `Main_${realmIndex}_${materialIndex}`,
              parallelExt,
            );
            if (!handle) {
              failWithFallback('Unable to initialize fractal shader program.');
              return null;
            }
            entry = {handle, compiled: null};
            mainProgramCache.set(key, entry);
          }
          const status = entry.handle.poll();
          if (status === 'ready') {
            if (!entry.compiled) {
              entry.compiled = extractMainUniforms(gl, entry.handle.program);
            }
            lastReadyMain = {realmIndex, program: entry.compiled};
            return entry.compiled;
          }
          if (status === 'error') {
            mainProgramCache.delete(key);
            if (!lastReadyMain) {
              failWithFallback('Fractal shader failed to compile on this graphics driver.');
            }
            return lastReadyMain?.realmIndex === realmIndex ? lastReadyMain.program : null;
          }
          return lastReadyMain?.realmIndex === realmIndex ? lastReadyMain.program : null;
        };

        const pollPresentProgram = (hdrFallback: boolean): CompiledPresentProgram | null => {
          if (presentEntry && presentEntryHdrFallback !== hdrFallback) {
            presentEntry.handle.dispose();
            presentEntry = null;
          }
          if (!presentEntry) {
            const handle = startAsyncProgramCompile(
              gl,
              sharedVs,
              createPresentShaderSource(hdrFallback),
              'Present',
              parallelExt,
            );
            if (!handle) {
              failWithFallback('Unable to initialize display shader program.');
              return null;
            }
            presentEntry = {handle, compiled: null};
            presentEntryHdrFallback = hdrFallback;
          }
          const status = presentEntry.handle.poll();
          if (status === 'ready') {
            if (!presentEntry.compiled) {
              presentEntry.compiled = extractPresentUniforms(gl, presentEntry.handle.program);
            }
            return presentEntry.compiled;
          }
          if (status === 'error') {
            presentEntry = null;
            failWithFallback('Display shader failed to compile on this graphics driver.');
            return null;
          }
          return null;
        };

        const allocateTargets = (w: number, h: number) => {
          disposeTargets();
          const depthW = Math.max(80, Math.floor(w / 4));
          const depthH = Math.max(45, Math.floor(h / 4));
          rawDepthTarget = createRenderTarget(
            gl,
            depthW,
            depthH,
            gl.RGBA8,
            gl.UNSIGNED_BYTE,
            gl.NEAREST,
          );
          dilatedDepthTarget = createRenderTarget(
            gl,
            depthW,
            depthH,
            gl.RGBA8,
            gl.UNSIGNED_BYTE,
            gl.NEAREST,
          );

          // In embedded preview iframe, prefer RGBA8 / Reinhard tone mapping to avoid heavy float FBO driver memory hangs
          let a0: RenderTarget | null = null;
          let a1: RenderTarget | null = null;
          if (isEmbedded) {
            useHdrFallback = true;
            a0 = createRenderTarget(gl, w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
            a1 = createRenderTarget(gl, w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
            accumTargets = a0 && a1 ? [a0, a1] : [null, null];
          } else {
            // Standalone tab: prefer 16-bit floating-point linear HDR accumulation; gracefully fall back to reversible RGBA8
            a0 = createRenderTarget(gl, w, h, gl.RGBA16F, gl.HALF_FLOAT, gl.LINEAR);
            a1 = a0 ? createRenderTarget(gl, w, h, gl.RGBA16F, gl.HALF_FLOAT, gl.LINEAR) : null;
            if (a0 && a1) {
              useHdrFallback = false;
              accumTargets = [a0, a1];
            } else {
              destroyRenderTarget(gl, a0);
              destroyRenderTarget(gl, a1);
              a0 = createRenderTarget(gl, w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
              a1 = createRenderTarget(gl, w, h, gl.RGBA8, gl.UNSIGNED_BYTE, gl.LINEAR);
              useHdrFallback = true;
              accumTargets = [a0, a1];
            }
          }
          accumReadIdx = 0;
          completedSamples = 0;
          lastSceneSignature = '';
          invalidateProgramUniformCache();
        };

        const handleContextLost = (e: Event) => {
          e.preventDefault();
          contextLost = true;
        };
        const handleContextRestored = () => {
          if (disposed || glCleanedUp) return;
          if (contextRestoreCount >= 3) {
            failWithFallback('WebGL graphics context could not be restored.');
            return;
          }
          contextRestoreCount += 1;
          // Recreate all WebGL programs, FBOs, and VAO cleanly (all prior handles are invalidated)
          disposeAllGlResources(false);
          cleanupWebGL = initWebGL();
        };
        canvas.addEventListener('webglcontextlost', handleContextLost);
        canvas.addEventListener('webglcontextrestored', handleContextRestored);

        const getFullDisplayScale = () => {
          if (isSoftwareGl) return 0.48;
          if (isEmbedded) return Math.min(window.devicePixelRatio || 1, 1.0);
          if (!bootWarmedUp) return Math.min(window.devicePixelRatio || 1, 1.0);
          return Math.min(window.devicePixelRatio || 1, bootFastGpu ? 1.25 : 1.0);
        };

        // Start at full 1.0 internal render resolution so Plate I landing hero renders tack-sharp
        let scaleState = createDynamicScaleState(isSoftwareGl || propsRef.current.mode === 'title' ? 1.0 : 0.85);
        let activeRenderW = 320;
        let activeRenderH = 180;

        let rendererReady = false;
        const syncFullCanvasSize = (skipRedraw = false) => {
          const rect = canvas.getBoundingClientRect();
          const cssW = Math.max(1, Math.floor(rect.width));
          const cssH = Math.max(1, Math.floor(rect.height));
          const displayScale = getFullDisplayScale();
          const w = Math.max(320, Math.floor(cssW * displayScale));
          const h = Math.max(180, Math.floor(cssH * displayScale));
          if (canvas.width !== w || canvas.height !== h || !accumTargets[0]) {
            canvas.width = w;
            canvas.height = h;
            allocateTargets(w, h);
            if (rendererReady && !skipRedraw) {
              drawFrame(false, undefined, true);
            }
          }
        };

        // Allocate lightweight boot targets first so HDR capability is known before kicking off async shader compile
        syncFullCanvasSize(true);

        // Queue ONLY Present + Main shaders first (without synchronously polling COMPLETION_STATUS_KHR on the
        // same tick as linkProgram) so Frame 1 compiles as fast as possible on a cold shader cache.
        const initRealm = getRealmById(propsRef.current.realmId);
        const initMaterial = resolveMaterialShaderIndex(
          propsRef.current.environment.materialId,
          propsRef.current.realmId,
        );
        const initPow8Fast = wantsPow8FastOnly(
          initRealm.shaderIndex,
          propsRef.current.params.power,
          propsRef.current.params.scale,
          0,
        );
        const initPresentHandle = startAsyncProgramCompile(
          gl,
          sharedVs,
          createPresentShaderSource(useHdrFallback),
          'Present',
          parallelExt,
        );
        if (initPresentHandle) {
          presentEntry = {handle: initPresentHandle, compiled: null};
          presentEntryHdrFallback = useHdrFallback;
        }
        const initMainKey =
          ((initRealm.shaderIndex * 8 + initMaterial) * 2 + (useHdrFallback ? 1 : 0)) * 2 +
          (initPow8Fast ? 1 : 0);
        const initMainHandle = startAsyncProgramCompile(
          gl,
          sharedVs,
          createFragmentShaderSource(initRealm.shaderIndex, initMaterial, {
            isSoftwareGl,
            useHdrFallback,
            pow8FastOnly: initPow8Fast,
          }),
          `Main_${initRealm.shaderIndex}_${initMaterial}`,
          parallelExt,
        );
        if (initMainHandle) {
          mainProgramCache.set(initMainKey, {handle: initMainHandle, compiled: null});
        }

        stopObservingResize = observeCanvasResize(canvas, () => {
          syncFullCanvasSize(!isSoftwareGl);
        });

      // Keyboard, pointer, wheel, and gamepad listeners
      const isEditableTarget = (target: EventTarget | null) => {
        if (!(target instanceof HTMLElement)) return false;
        const tag = target.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (isEditableTarget(e.target)) return;
        if (propsRef.current.mode !== 'playing') return;
        keysRef.current.add(e.code);
      };
      const onKeyUp = (e: KeyboardEvent) => {
        keysRef.current.delete(e.code);
      };
      const clearInputs = () => {
        keysRef.current.clear();
        activePointersRef.current.clear();
        pointerPendingRef.current = {yaw: 0, pitch: 0};
        wheelPendingRef.current = 0;
        touchPanPendingRef.current = {right: 0, up: 0};
        touchFlightRef.current = {...EMPTY_TOUCH_FLIGHT};
      };

      // Tap-to-Focus gesture tracker (distinguishes crisp click/tap from camera look drag)
      let tapCandidate: {
        pointerId: number;
        startX: number;
        startY: number;
        startTime: number;
        maxMove: number;
      } | null = null;

      const onPointerDown = (e: PointerEvent) => {
        if (propsRef.current.mode !== 'playing') return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.pointerType === 'touch') {
          propsRef.current.onTouchDetected?.();
        }
        activePointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
        try {
          canvas.setPointerCapture?.(e.pointerId);
        } catch {
          // Ignore NotFoundError on synthetic or already-ended pointers
        }
        if (activePointersRef.current.size === 1) {
          tapCandidate = {
            pointerId: e.pointerId,
            startX: e.clientX,
            startY: e.clientY,
            startTime: performance.now(),
            maxMove: 0,
          };
        } else {
          tapCandidate = null;
        }
      };
      const onPointerMove = (e: PointerEvent) => {
        const pointers = activePointersRef.current;
        const prev = pointers.get(e.pointerId);
        if (!prev) return;

        const nextPoint: TouchPoint = {x: e.clientX, y: e.clientY};
        if (tapCandidate && tapCandidate.pointerId === e.pointerId) {
          const dist = Math.hypot(
            nextPoint.x - tapCandidate.startX,
            nextPoint.y - tapCandidate.startY,
          );
          if (dist > tapCandidate.maxMove) tapCandidate.maxMove = dist;
        }

        if (pointers.size === 1) {
          const dx = nextPoint.x - prev.x;
          const dy = nextPoint.y - prev.y;
          pointers.set(e.pointerId, nextPoint);
          const sens = propsRef.current.flightSettings.lookSensitivity;
          const pitchSign = propsRef.current.flightSettings.invertY ? 1 : -1;
          const gain = e.pointerType === 'touch' ? 0.0046 : 0.0038;
          pointerPendingRef.current.yaw += dx * gain * sens;
          pointerPendingRef.current.pitch += dy * gain * sens * pitchSign;
        } else {
          const entries = Array.from(pointers.entries());
          const [idA, prevA] = entries[0];
          const [idB, prevB] = entries[1];
          pointers.set(e.pointerId, nextPoint);
          if (e.pointerId === idA || e.pointerId === idB) {
            const nextA = e.pointerId === idA ? nextPoint : prevA;
            const nextB = e.pointerId === idB ? nextPoint : prevB;
            const gesture = computeTwoFingerGesture(
              prevA,
              prevB,
              nextA,
              nextB,
              Math.min(window.innerWidth, window.innerHeight),
            );
            wheelPendingRef.current = clamp(wheelPendingRef.current + gesture.dolly, -2.6, 2.6);
            touchPanPendingRef.current.right = clamp(
              touchPanPendingRef.current.right + gesture.panRight,
              -1.6,
              1.6,
            );
            touchPanPendingRef.current.up = clamp(
              touchPanPendingRef.current.up + gesture.panUp,
              -1.6,
              1.6,
            );
          }
        }
      };
      const onPointerUp = (e: PointerEvent) => {
        if (activePointersRef.current.has(e.pointerId)) {
          activePointersRef.current.delete(e.pointerId);
          try {
            canvas.releasePointerCapture?.(e.pointerId);
          } catch {
            // Ignore NotFoundError if pointer capture was already released
          }
        }

        if (
          tapCandidate &&
          tapCandidate.pointerId === e.pointerId &&
          activePointersRef.current.size === 0 &&
          propsRef.current.mode === 'playing'
        ) {
          const elapsed = performance.now() - tapCandidate.startTime;
          const moved = tapCandidate.maxMove;
          if (moved < 6 && elapsed < 550) {
            const rect = canvas.getBoundingClientRect();
            const normX = (e.clientX - rect.left) / Math.max(1, rect.width);
            const normY = (e.clientY - rect.top) / Math.max(1, rect.height);
            const activeDive = diveStateRef.current;
            if (
              activeDive.active &&
              (propsRef.current.realmId === 'mandelbulb' || propsRef.current.realmId === 'kleinian')
            ) {
              const distToAnchor = Math.hypot(
                cameraRef.current.pos.x - activeDive.anchor.x,
                cameraRef.current.pos.y - activeDive.anchor.y,
                cameraRef.current.pos.z - activeDive.anchor.z,
              );
              propsRef.current.onFocusPull?.({
                hit: true,
                focusDist: clamp(distToAnchor * 0.92, 0.35, 6.0),
                screenX: e.clientX,
                screenY: e.clientY,
              });
            } else {
              const activeParams = {
                ...propsRef.current.params,
                power: effectivePowerRef.current,
              };
              const hit = raycastFractalSurface(
                cameraRef.current,
                normX,
                normY,
                rect.width,
                rect.height,
                propsRef.current.realmId,
                activeParams,
              );
              propsRef.current.onFocusPull?.({
                hit: hit.hit,
                focusDist: hit.distance,
                screenX: e.clientX,
                screenY: e.clientY,
              });
            }
          }
        }
        if (tapCandidate?.pointerId === e.pointerId) {
          tapCandidate = null;
        }
      };
      const onWheel = (e: WheelEvent) => {
        if (propsRef.current.mode !== 'playing') return;
        e.preventDefault();
        const normDelta = clamp(-e.deltaY / 180, -1.6, 1.6);
        wheelPendingRef.current = clamp(wheelPendingRef.current + normDelta * 0.55, -2.4, 2.4);
      };

      let lastGamepadConnected = false;
      let lastGamepadName = '';
      let prevGamepadMask = 0;

      const emitGamepadStatus = (connected: boolean, name: string) => {
        if (connected !== lastGamepadConnected || name !== lastGamepadName) {
          lastGamepadConnected = connected;
          lastGamepadName = name;
          propsRef.current.onGamepadStatus?.({connected, name});
        }
      };

      const onGamepadConnected = (e: GamepadEvent) => {
        emitGamepadStatus(true, formatGamepadName(e.gamepad.id));
      };
      const onGamepadDisconnected = () => {
        const remaining = selectActiveGamepad(readBrowserGamepads());
        if (remaining) {
          emitGamepadStatus(true, formatGamepadName(remaining.id));
        } else {
          prevGamepadMask = 0;
          emitGamepadStatus(false, '');
        }
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', clearInputs);
      document.addEventListener('visibilitychange', clearInputs);
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('wheel', onWheel, {passive: false});
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
      window.addEventListener('gamepadconnected', onGamepadConnected);
      window.addEventListener('gamepaddisconnected', onGamepadDisconnected);

      const initialPad = selectActiveGamepad(readBrowserGamepads());
      if (initialPad) {
        emitGamepadStatus(true, formatGamepadName(initialPad.id));
      }

      detachListeners = () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        window.removeEventListener('blur', clearInputs);
        document.removeEventListener('visibilitychange', clearInputs);
        canvas.removeEventListener('pointerdown', onPointerDown);
        canvas.removeEventListener('wheel', onWheel);
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        window.removeEventListener('gamepadconnected', onGamepadConnected);
        window.removeEventListener('gamepaddisconnected', onGamepadDisconnected);
        canvas.removeEventListener('webglcontextlost', handleContextLost);
        canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      };

      let cachedCoarseTouch = detectCoarseTouchDevice();
      let cachedReducedMotion = checkPrefersReducedMotion();
      const coarseMql =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(pointer: coarse)')
          : null;
      const reducedMql =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-reduced-motion: reduce)')
          : null;
      const onCoarseChange = (e: MediaQueryListEvent) => {
        cachedCoarseTouch = e.matches;
      };
      const onReducedChange = (e: MediaQueryListEvent) => {
        cachedReducedMotion = e.matches;
      };
      coarseMql?.addEventListener?.('change', onCoarseChange);
      reducedMql?.addEventListener?.('change', onReducedChange);

      const prevDetach = detachListeners;
      detachListeners = () => {
        prevDetach();
        coarseMql?.removeEventListener?.('change', onCoarseChange);
        reducedMql?.removeEventListener?.('change', onReducedChange);
      };

      let lastTime = performance.now();
      let smoothedDt = 1 / 60;
      let elapsedSim = 0;
      let lastTelemetryAt = 0;
      let latestSurfaceDistance = 1.0;
      let smoothedSurfaceDistance = 1.0;
      let stillElapsed = 0;
      let poseNotifiedForStill = false;
      let lastFrameDrew = false;
      let lastReportedFlight = false;
      let lastDatasetSamples = -1;

      // Deduplicate React state callbacks so zero setState calls happen during motion / title orbit
      let lastEmitProgActive = false;
      let lastEmitProgPct = 0;
      let lastEmitProgConverged = false;
      const emitProgressiveIfChanged = (
        curMode: 'title' | 'playing' | 'paused',
        active: boolean,
        progress: number,
        converged: boolean,
      ) => {
        if (!propsRef.current.onProgressiveState || curMode === 'title') return;
        const pct = Math.round(progress * 100);
        if (
          active !== lastEmitProgActive ||
          pct !== lastEmitProgPct ||
          converged !== lastEmitProgConverged
        ) {
          lastEmitProgActive = active;
          lastEmitProgPct = pct;
          lastEmitProgConverged = converged;
          propsRef.current.onProgressiveState({active, progress, converged});
        }
      };

      // Cache parsed hex colors & solar vector across frames to avoid per-frame regex/trig churn
      let cachedSunAz = NaN;
      let cachedSunEl = NaN;
      let cachedSunDir: [number, number, number] = [0, 0.7, 0.7];
      let cachedShadowHex = '';
      let cachedMidHex = '';
      let cachedHighHex = '';
      let cachedSkyHex = '';
      let cachedShadowRgb: [number, number, number] = [0, 0, 0];
      let cachedMidRgb: [number, number, number] = [0.5, 0.5, 0.5];
      let cachedHighRgb: [number, number, number] = [1, 1, 1];
      let cachedSkyRgb: [number, number, number] = [0.1, 0.1, 0.2];
      // Reusable scratch containers for zero per-frame heap allocations in drawFrame/tick
      const sampleSeedScratch: [number, number] = [0, 0];
      const afParamsScratch: FractalParams = {power: 8, scale: 1, fog: 0.14, speed: 1};
      const effectiveFocusScratch: CinemaFocusState = {
        mode: 'auto',
        locked: false,
        focusDist: 2.2,
        fStop: 2.2,
      };

      const presentAccumToScreen = (exposure: number, renderW: number, renderH: number) => {
        const readTarget = accumTargets[accumReadIdx];
        const activePresent = pollPresentProgram(useHdrFallback);
        if (!readTarget || !activePresent) return;
        const uvScaleX = renderW / readTarget.width;
        const uvScaleY = renderH / readTarget.height;
        const uvMaxX = Math.max(0, (renderW - 0.5) / readTarget.width);
        const uvMaxY = Math.max(0, (renderH - 0.5) / readTarget.height);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.useProgram(activePresent.program);
        gl.bindVertexArray(vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, readTarget.tex);
        gl.uniform1i(activePresent.locAccumTex, 0);
        gl.uniform2f(activePresent.locResolution, readTarget.width, readTarget.height);
        gl.uniform2f(activePresent.locAccumUvScale, uvScaleX, uvScaleY);
        gl.uniform2f(activePresent.locAccumUvMax, uvMaxX, uvMaxY);
        gl.uniform1f(activePresent.locExposure, exposure);
        if (activePresent.locLandingDof) {
          gl.uniform1f(activePresent.locLandingDof, landingDofWeightRef.current);
        }
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindTexture(gl.TEXTURE_2D, null);
        // Copy hot WebGL backbuffer directly into lazy offscreen loop canvas only while recording
        if (!isCapturingExportRef.current && loopCaptureCallbackRef.current) {
          loopCaptureCallbackRef.current(canvas);
        }
      };

      const drawFrame = (
        isMoving: boolean,
        overrideSample?: {sampleIndex: number; blendWeight: number},
        forceFullRes = false,
        presentToScreen = true,
      ): boolean => {
        if (disposed || contextLost) return false;
        const writeIdx = 1 - accumReadIdx;
        const writeTarget = accumTargets[writeIdx];
        const prevTarget = accumTargets[accumReadIdx];
        if (!writeTarget || !prevTarget) return false;

        const viewportRatio =
          isSoftwareGl || forceFullRes ? 1.0 : clamp(scaleState.scale, 0.62, 1.0);
        const renderW = Math.min(
          writeTarget.width,
          Math.max(320, Math.floor(writeTarget.width * viewportRatio)),
        );
        const renderH = Math.min(
          writeTarget.height,
          Math.max(180, Math.floor(writeTarget.height * viewportRatio)),
        );

        const {
          realmId: activeRealmId,
          params: activeParams,
          environment: activeEnv,
          cinemaFocus: activeFocus,
          livingDrift: isDrift,
          mode: activeMode,
        } = propsRef.current;
        const realm = getRealmById(activeRealmId);
        const cam = cameraRef.current;
        const materialIndex = resolveMaterialShaderIndex(activeEnv.materialId, activeRealmId);
        const activeDive = activeMode === 'title' ? INACTIVE_DIVE_STATE : diveStateRef.current;

        // Apply serene Living Drift offsets directly at render time (zero React state churn)
        let renderPower = activeParams.power;
        let renderSunAzimuth = activeEnv.sunAzimuth;
        let renderSunElevation = activeEnv.sunElevation;
        let renderExposure = activeEnv.exposure;
        let driftYaw = 0;
        let driftPitch = 0;
        let driftRoll = 0;

        if (isDrift && activeMode === 'playing') {
          const drifted = computeLivingDrift(
            driftTimeRef.current,
            activeEnv.sunAzimuth,
            activeEnv.sunElevation,
            activeParams.power,
            realm.paramLabels.powerMin,
            realm.paramLabels.powerMax,
            cachedReducedMotion,
          );
          renderPower = drifted.power;
          renderSunAzimuth = drifted.sunAzimuth;
          renderSunElevation = drifted.sunElevation;
          renderExposure = activeEnv.exposure + drifted.exposureOffset;
          driftYaw = drifted.yawOffset;
          driftPitch = drifted.pitchOffset;
          driftRoll = drifted.rollOffset;
        }
        effectivePowerRef.current = renderPower;

        const activeFocusMode: FocusMode = activeFocus.mode ?? 'auto';
        const afModeActive = activeMode === 'playing' && activeFocusMode === 'auto' && !activeFocus.locked;
        const afRuntime = afRuntimeRef.current;
        const afRackActive = afModeActive && afRuntime.rackActive && !isMoving && !overrideSample;

        effectiveFocusScratch.mode = activeFocusMode;
        effectiveFocusScratch.locked = activeFocus.locked;
        effectiveFocusScratch.focusDist =
          activeMode === 'title'
            ? landingFocusDistRef.current
            : activeFocus.locked
              ? rackedFocusDistRef.current
              : afModeActive
                ? afRuntime.currentDist
                : activeFocus.focusDist;
        effectiveFocusScratch.fStop = activeFocus.fStop;

        // Accumulate progressive samples according to hardware tier, DoF mode, and embedded profile
        const maxProgressiveSamples = resolveMaxProgressiveSamples(
          isSoftwareGl,
          useHdrFallback,
          cachedCoarseTouch,
          effectiveFocusScratch.locked,
          isEmbedded,
        );

        let sig = '';
        let sceneChanged = true;
        let progStep: {
          sampleIndex: number;
          blendWeight: number;
          shouldRender: boolean;
          converged: boolean;
        };

        if (overrideSample) {
          progStep = {
            sampleIndex: overrideSample.sampleIndex,
            blendWeight: overrideSample.blendWeight,
            shouldRender: true,
            converged: false,
          };
        } else if (isMoving) {
          // Moving / ambient orbit frames never accumulate across frames; skip 34-field signature build
          lastSceneSignature = '';
          progStep = {
            sampleIndex: 0,
            blendWeight: 1.0,
            shouldRender: true,
            converged: false,
          };
        } else if (afRackActive) {
          // Lightweight rolling temporal blend while AF spring breathes smoothly into focus (~380-430 ms)
          lastSceneSignature = '';
          progStep = {
            sampleIndex: 1 + (afRuntime.rackSampleCounter % 16),
            blendWeight: 0.3,
            shouldRender: true,
            converged: false,
          };
        } else {
          sig = buildRenderSignature({
            realmId: activeRealmId,
            width: renderW,
            height: renderH,
            camX: cam.pos.x,
            camY: cam.pos.y,
            camZ: cam.pos.z,
            yaw: cam.yaw,
            pitch: cam.pitch,
            roll: cam.roll,
            fov: effectiveFovRef.current,
            power: renderPower,
            scale: activeParams.scale,
            fog: activeParams.fog,
            sunAzimuth: renderSunAzimuth,
            sunElevation: renderSunElevation,
            keyIntensity: activeEnv.keyIntensity,
            ambientOcclusion: activeEnv.ambientOcclusion,
            specular: activeEnv.specular,
            exposure: activeEnv.exposure,
            materialIndex,
            textureStrength: activeEnv.textureStrength,
            patina: activeEnv.patina ?? 0,
            colorShadow: activeEnv.colorShadow,
            colorMid: activeEnv.colorMid,
            colorHighlight: activeEnv.colorHighlight,
            colorSky: activeEnv.colorSky,
            focusLocked: effectiveFocusScratch.locked,
            focusDist: effectiveFocusScratch.focusDist,
            fStop: effectiveFocusScratch.fStop,
            diveMix: activeDive.mix,
            divePhase: activeDive.phase,
            diveZoom: activeDive.zoomScale,
            diveOctaves: activeDive.genOctaves,
            diveCrossfade: activeDive.crossfade,
          });
          sceneChanged = sig !== lastSceneSignature;
          progStep = stepProgressiveSample(
            completedSamples,
            maxProgressiveSamples,
            sceneChanged,
            false,
            stillElapsed,
          );
        }

        if (!progStep.shouldRender) {
          return false;
        }

        const pow8Fast = wantsPow8FastOnly(
          realm.shaderIndex,
          renderPower,
          activeParams.scale,
          activeDive.mix,
        );
        const compiled = pollMainProgram(realm.shaderIndex, materialIndex, useHdrFallback, pow8Fast);
        const activePresentReady = pollPresentProgram(useHdrFallback);
        if (!compiled || !activePresentReady) {
          if (accumTargets[accumReadIdx]) {
            presentAccumToScreen(renderExposure, activeRenderW, activeRenderH);
          }
          return false;
        }

        if (compiled !== lastReadyProgram) {
          lastReadyProgram = compiled;
          completedSamples = 0;
          lastSceneSignature = '';
        }

        // Pass 1a & 1b: Conservative Quarter-Resolution Depth Pre-Pass + 3x3 Minimum Dilation (sample 0 only).
        // Start compiling depth shaders only after Frame 1 has painted so cold-start boot prioritizes Frame 1.
        const allowDepthPrepass = bootWarmupFrames >= 1 || forceFullRes;
        const depthProg = allowDepthPrepass ? pollDepthProgram(realm.shaderIndex, pow8Fast) : null;
        const depthDilateProgram = allowDepthPrepass ? pollDepthDilateProgram() : null;
        const canUseDepth = Boolean(
          rawDepthTarget && dilatedDepthTarget && depthProg && depthDilateProgram,
        );
        const renderDepthW = rawDepthTarget
          ? Math.min(rawDepthTarget.width, Math.max(80, Math.floor(renderW / 4)))
          : 0;
        const renderDepthH = rawDepthTarget
          ? Math.min(rawDepthTarget.height, Math.max(45, Math.floor(renderH / 4)))
          : 0;

        const basis = getCameraBasis(
          cam.yaw + driftYaw,
          cam.pitch + driftPitch,
          cam.roll + driftRoll,
        );

        const isBootWarmup = !bootWarmedUp && !forceFullRes;
        const isLightMoving = isMoving && !forceFullRes;

        if (
          canUseDepth &&
          rawDepthTarget &&
          dilatedDepthTarget &&
          depthProg &&
          depthDilateProgram &&
          progStep.sampleIndex === 0
        ) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, null);
          gl.bindFramebuffer(gl.FRAMEBUFFER, rawDepthTarget.fbo);
          gl.viewport(0, 0, renderDepthW, renderDepthH);
          gl.useProgram(depthProg.program);
          gl.bindVertexArray(vao);
          gl.uniform2f(depthProg.locResolution, renderDepthW, renderDepthH);
          gl.uniform3f(depthProg.locCamPos, cam.pos.x, cam.pos.y, cam.pos.z);
          gl.uniform3f(depthProg.locCamForward, basis.forward.x, basis.forward.y, basis.forward.z);
          gl.uniform3f(depthProg.locCamRight, basis.right.x, basis.right.y, basis.right.z);
          gl.uniform3f(depthProg.locCamUp, basis.up.x, basis.up.y, basis.up.z);
          gl.uniform1f(depthProg.locFov, effectiveFovRef.current);
          gl.uniform1f(depthProg.locPower, renderPower);
          gl.uniform1f(depthProg.locScale, activeParams.scale);
          gl.uniform1i(
            depthProg.locMaxSteps,
            isSoftwareGl || isEmbedded || isBootWarmup || isLightMoving ? 36 : 56,
          );
          if (depthProg.locSurfaceDist) {
            gl.uniform1f(depthProg.locSurfaceDist, smoothedSurfaceDistance);
          }
          gl.uniform1f(depthProg.locDiveMix, activeDive.mix);
          gl.uniform1f(depthProg.locDivePhase, activeDive.phase);
          gl.uniform1f(depthProg.locDiveZoom, activeDive.zoomScale);
          gl.uniform1f(depthProg.locDiveOctaves, activeDive.genOctaves);
          gl.uniform3f(
            depthProg.locDiveAnchor,
            activeDive.anchor.x,
            activeDive.anchor.y,
            activeDive.anchor.z,
          );
          gl.drawArrays(gl.TRIANGLES, 0, 3);

          // Pass 1b: Pre-dilate 3x3 minimum depth once per pose so Pass 2 does 1 fetch instead of 9
          const rawUvScaleX = renderDepthW / rawDepthTarget.width;
          const rawUvScaleY = renderDepthH / rawDepthTarget.height;
          const rawUvMaxX = Math.max(0, (renderDepthW - 0.5) / rawDepthTarget.width);
          const rawUvMaxY = Math.max(0, (renderDepthH - 0.5) / rawDepthTarget.height);

          gl.bindFramebuffer(gl.FRAMEBUFFER, dilatedDepthTarget.fbo);
          gl.viewport(0, 0, renderDepthW, renderDepthH);
          gl.useProgram(depthDilateProgram.program);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, rawDepthTarget.tex);
          gl.uniform1i(depthDilateProgram.locRawDepthTex, 0);
          gl.uniform2f(
            depthDilateProgram.locRawInvRes,
            1 / rawDepthTarget.width,
            1 / rawDepthTarget.height,
          );
          gl.uniform2f(depthDilateProgram.locRawUvScale, rawUvScaleX, rawUvScaleY);
          gl.uniform2f(depthDilateProgram.locRawUvMax, rawUvMaxX, rawUvMaxY);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }

        // Pass 2: Main Specialized Linear PBR + Inter-Surface Reflections + Accumulation
        const [jx, jy] = getSubpixelJitter(progStep.sampleIndex);
        const [ax, ay] = getApertureOffset(progStep.sampleIndex);
        const dof = computeAutoDof(
          smoothedSurfaceDistance,
          isMoving,
          progStep.sampleIndex,
          effectiveFocusScratch,
          afModeActive ? afRuntime.currentDist : undefined,
        );

        gl.bindFramebuffer(gl.FRAMEBUFFER, writeTarget.fbo);
        gl.viewport(0, 0, renderW, renderH);
        gl.useProgram(compiled.program);
        gl.bindVertexArray(vao);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(
          gl.TEXTURE_2D,
          canUseDepth && dilatedDepthTarget ? dilatedDepthTarget.tex : null,
        );
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, prevTarget.tex);

        if (!compiled.samplersBound) {
          gl.uniform1i(compiled.locDepthTex, 0);
          gl.uniform1i(compiled.locPrevAccum, 1);
          compiled.samplersBound = true;
        }

        // Skip redundant static-signature rebuild on progressive refinement samples (1..N)
        if (
          isMoving ||
          afRackActive ||
          overrideSample !== undefined ||
          compiled.lastStaticSig !== sig ||
          progStep.sampleIndex === 0
        ) {
          if (renderSunAzimuth !== cachedSunAz || renderSunElevation !== cachedSunEl) {
            cachedSunAz = renderSunAzimuth;
            cachedSunEl = renderSunElevation;
            cachedSunDir = sunAnglesToDirection(renderSunAzimuth, renderSunElevation);
          }
          if (activeEnv.colorShadow !== cachedShadowHex) {
            cachedShadowHex = activeEnv.colorShadow;
            cachedShadowRgb = hexToRgb01(cachedShadowHex);
          }
          if (activeEnv.colorMid !== cachedMidHex) {
            cachedMidHex = activeEnv.colorMid;
            cachedMidRgb = hexToRgb01(cachedMidHex);
          }
          if (activeEnv.colorHighlight !== cachedHighHex) {
            cachedHighHex = activeEnv.colorHighlight;
            cachedHighRgb = hexToRgb01(cachedHighHex);
          }
          if (activeEnv.colorSky !== cachedSkyHex) {
            cachedSkyHex = activeEnv.colorSky;
            cachedSkyRgb = hexToRgb01(cachedSkyHex);
          }

          const accumUvScaleX = renderW / writeTarget.width;
          const accumUvScaleY = renderH / writeTarget.height;
          const accumUvMaxX = Math.max(0, (renderW - 0.5) / writeTarget.width);
          const accumUvMaxY = Math.max(0, (renderH - 0.5) / writeTarget.height);

          if (canUseDepth && dilatedDepthTarget) {
            gl.uniform2f(
              compiled.locDepthUvScale,
              renderDepthW / dilatedDepthTarget.width,
              renderDepthH / dilatedDepthTarget.height,
            );
            gl.uniform2f(
              compiled.locDepthUvMax,
              Math.max(0, (renderDepthW - 0.5) / dilatedDepthTarget.width),
              Math.max(0, (renderDepthH - 0.5) / dilatedDepthTarget.height),
            );
            gl.uniform1i(compiled.locUseDepthPrepass, 1);
          } else {
            gl.uniform1i(compiled.locUseDepthPrepass, 0);
          }

          gl.uniform2f(compiled.locAccumUvScale, accumUvScaleX, accumUvScaleY);
          gl.uniform2f(compiled.locAccumUvMax, accumUvMaxX, accumUvMaxY);
          gl.uniform2f(compiled.locResolution, renderW, renderH);
          gl.uniform1f(compiled.locTime, elapsedSim);
          gl.uniform3f(compiled.locCamPos, cam.pos.x, cam.pos.y, cam.pos.z);
          gl.uniform3f(compiled.locCamForward, basis.forward.x, basis.forward.y, basis.forward.z);
          gl.uniform3f(compiled.locCamRight, basis.right.x, basis.right.y, basis.right.z);
          gl.uniform3f(compiled.locCamUp, basis.up.x, basis.up.y, basis.up.z);
          gl.uniform1f(compiled.locFov, effectiveFovRef.current);
          gl.uniform1f(compiled.locPower, renderPower);
          gl.uniform1f(compiled.locScale, activeParams.scale);
          gl.uniform1f(compiled.locFog, activeParams.fog);
          if (compiled.locSurfaceDist) {
            gl.uniform1f(compiled.locSurfaceDist, smoothedSurfaceDistance);
          }
          gl.uniform3f(compiled.locSunDir, cachedSunDir[0], cachedSunDir[1], cachedSunDir[2]);
          gl.uniform1f(compiled.locKeyIntensity, activeEnv.keyIntensity);
          gl.uniform1f(compiled.locAoStrength, activeEnv.ambientOcclusion);
          gl.uniform1f(compiled.locSpecular, activeEnv.specular);
          gl.uniform1f(compiled.locTextureStrength, activeEnv.textureStrength);
          gl.uniform1f(compiled.locPatina, activeEnv.patina ?? 0);
          gl.uniform3f(
            compiled.locColorShadow,
            cachedShadowRgb[0],
            cachedShadowRgb[1],
            cachedShadowRgb[2],
          );
          gl.uniform3f(compiled.locColorMid, cachedMidRgb[0], cachedMidRgb[1], cachedMidRgb[2]);
          gl.uniform3f(
            compiled.locColorHighlight,
            cachedHighRgb[0],
            cachedHighRgb[1],
            cachedHighRgb[2],
          );
          gl.uniform3f(compiled.locColorSky, cachedSkyRgb[0], cachedSkyRgb[1], cachedSkyRgb[2]);
          gl.uniform1f(compiled.locDiveMix, activeDive.mix);
          gl.uniform1f(compiled.locDivePhase, activeDive.phase);
          gl.uniform1f(compiled.locDiveZoom, activeDive.zoomScale);
          gl.uniform1f(compiled.locDiveOctaves, activeDive.genOctaves);
          gl.uniform3f(
            compiled.locDiveAnchor,
            activeDive.anchor.x,
            activeDive.anchor.y,
            activeDive.anchor.z,
          );
          gl.uniform1f(compiled.locDiveCrossfade, activeDive.crossfade);
          gl.uniform1f(compiled.locDiveNextZoom, activeDive.nextZoomScale);
          gl.uniform1f(compiled.locDiveNextOctaves, activeDive.nextOctaves);
          compiled.lastStaticSig = sig;
        }

        // Per-sample refinement & 3-tier pass budget (2=boot warmup, 1=smooth 60fps moving, 0=full stillness)
        const passTier = isBootWarmup ? 2 : isLightMoving ? 1 : 0;
        const qBoost =
          passTier === 0 ? computeProgressiveQualityBoost(progStep.sampleIndex, isSoftwareGl) : null;
        const baseSteps = isSoftwareGl
          ? 50
          : isEmbedded
            ? 50
            : passTier === 2
              ? 56
              : passTier === 1
                ? (activeMode === 'title' ? 82 : 68)
                : 96;
        gl.uniform1i(compiled.locMaxSteps, baseSteps + (qBoost ? qBoost.stepBoost : 0));
        if (compiled.locBootLight) {
          gl.uniform1i(compiled.locBootLight, passTier);
        }
        const stillRefine =
          isMoving || afRackActive
            ? 0
            : computeStillnessRefinement(
                progStep.sampleIndex,
                maxProgressiveSamples,
                overrideSample ? 4.5 : stillElapsed,
              );
        writeStillnessSampleSeed(progStep.sampleIndex, sampleSeedScratch);
        if (compiled.locStillRefine) {
          gl.uniform1f(compiled.locStillRefine, stillRefine);
        }
        if (compiled.locSampleSeed) {
          gl.uniform2f(compiled.locSampleSeed, sampleSeedScratch[0], sampleSeedScratch[1]);
        }
        gl.uniform1f(compiled.locBlendWeight, progStep.blendWeight);
        gl.uniform1i(compiled.locSampleIndex, progStep.sampleIndex);
        gl.uniform2f(compiled.locJitter, jx, jy);
        gl.uniform2f(compiled.locApertureOffset, ax, ay);
        gl.uniform1f(compiled.locDofAperture, dof.aperture);
        gl.uniform1f(compiled.locFocusDist, dof.focusDist);

        gl.drawArrays(gl.TRIANGLES, 0, 3);

        accumReadIdx = writeIdx;
        lastSceneSignature = afRackActive ? '' : sig;
        completedSamples = afRackActive ? 0 : progStep.sampleIndex + 1;
        activeRenderW = renderW;
        activeRenderH = renderH;
        if (lastDatasetSamples !== completedSamples) {
          lastDatasetSamples = completedSamples;
          canvas.dataset.samples = String(completedSamples);
        }

        if (!isMoving && !afRackActive) {
          const isSettling =
            stillElapsed >= 0.15 &&
            completedSamples > 0 &&
            completedSamples < maxProgressiveSamples;
          emitProgressiveIfChanged(
            activeMode,
            isSettling,
            Math.min(1.0, completedSamples / maxProgressiveSamples),
            completedSamples >= maxProgressiveSamples,
          );
        }

        // Pass 3: Present Converged Linear HDR Buffer with Micro-Bloom + ACES + IGN Dither
        if (presentToScreen) {
          presentAccumToScreen(renderExposure, renderW, renderH);
        }

        if (!bootWarmedUp) {
          bootWarmupFrames += 1;
        }
        return true;
      };

      captureFnRef.current = (requestedScale: ExportScaleChoice = 1) => {
        if (disposed || contextLost || isCapturingExportRef.current || gl.isContextLost()) {
          return null;
        }
        isCapturingExportRef.current = true;
        let needsOffscreenResize = false;
        let snap: HTMLCanvasElement | null = null;

        try {
          const rect = canvas.getBoundingClientRect();
          const cssW = Math.max(1, Math.floor(rect.width));
          const cssH = Math.max(1, Math.floor(rect.height));
          const isMobileDevice = detectCoarseTouchDevice();
          const dprCap = isMobileDevice
            ? EXPORT_MEMORY_LIMITS.mobileCaptureDprCap
            : EXPORT_MEMORY_LIMITS.desktopCaptureDprCap;
          const displayScale = Math.min(getFullDisplayScale(), dprCap);
          const baseW = Math.max(320, Math.floor(cssW * displayScale));
          const baseH = Math.max(180, Math.floor(cssH * displayScale));
          const maxRbSize = Number(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) || 4096);
          const maxTexSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096);
          const focusLocked = propsRef.current.cinemaFocus.locked;

          const policy = resolveExportScalePolicy({
            requestedScale,
            viewportWidth: baseW,
            viewportHeight: baseH,
            isEmbedded,
            isMobile: isMobileDevice,
            isSoftwareGl,
            maxTextureSize: Math.min(maxRbSize, maxTexSize),
            focusLocked,
          });

          const matchesLiveCanvas =
            canvas.width === policy.targetWidth &&
            canvas.height === policy.targetHeight &&
            activeRenderW === policy.targetWidth &&
            activeRenderH === policy.targetHeight;

          needsOffscreenResize =
            canvas.width !== policy.targetWidth || canvas.height !== policy.targetHeight;

          if (matchesLiveCanvas && completedSamples >= policy.sampleCount) {
            presentAccumToScreen(
              propsRef.current.environment.exposure,
              activeRenderW,
              activeRenderH,
            );
          } else {
            if (needsOffscreenResize) {
              // Drain stale GL errors before probing offscreen target allocation
              while (gl.getError() !== gl.NO_ERROR) {
                // Clear error queue
              }
              canvas.width = policy.targetWidth;
              canvas.height = policy.targetHeight;
              allocateTargets(policy.targetWidth, policy.targetHeight);
              const allocErr = gl.getError();
              if (
                allocErr === gl.OUT_OF_MEMORY ||
                !accumTargets[0] ||
                !accumTargets[1] ||
                gl.isContextLost()
              ) {
                return null;
              }
            }
            scaleState.scale = 1.0;
            for (let s = 0; s < policy.sampleCount; s++) {
              const drew = drawFrame(
                false,
                {sampleIndex: s, blendWeight: 1 / (s + 1)},
                true,
                false,
              );
              if (!drew || gl.isContextLost()) {
                return null;
              }
              if ((s + 1) % 4 === 0 || s === policy.sampleCount - 1) {
                const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
                gl.flush();
                if (sync) {
                  gl.deleteSync(sync);
                }
              }
            }
            presentAccumToScreen(
              propsRef.current.environment.exposure,
              policy.targetWidth,
              policy.targetHeight,
            );
          }

          gl.finish();
          if (gl.isContextLost()) {
            return null;
          }

          snap = document.createElement('canvas');
          snap.width = policy.targetWidth;
          snap.height = policy.targetHeight;
          const ctx = snap.getContext('2d', {alpha: false});
          if (!ctx) {
            releaseCanvasMemory(snap);
            snap = null;
            return null;
          }
          ctx.drawImage(canvas, 0, 0, policy.targetWidth, policy.targetHeight);

          const readyCanvas = snap;
          snap = null;
          return {canvas: readyCanvas, policy};
        } catch {
          releaseCanvasMemory(snap);
          return null;
        } finally {
          isCapturingExportRef.current = false;
          // Always restore normal viewport dimensions and FBOs so interactive 60fps rendering never stalls
          if (needsOffscreenResize && !disposed && !glCleanedUp && !gl.isContextLost()) {
            syncFullCanvasSize();
          }
        }
      };

      const afterDraw = (cb: () => void) => {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed || glCleanedUp) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
          if (status === gl.UNSIGNALED) {
            timerId = window.setTimeout(poll, 8);
          } else {
            if (sync) gl.deleteSync(sync);
            timerId = window.setTimeout(cb, 85);
          }
        };
        timerId = window.setTimeout(poll, 8);
      };

      const tick = () => {
        if (disposed || glCleanedUp) return;
        const now = performance.now();
        const frameMs = now - lastTime;
        const instantDt = clamp(frameMs / 1000, 0.001, 0.05);
        const realDt = clamp(frameMs / 1000, 0.001, 0.6);
        lastTime = now;
        smoothedDt = isSoftwareGl ? instantDt : smoothedDt + (instantDt - smoothedDt) * 0.28;
        const dt = smoothedDt;

        const {
          mode: curMode,
          realmId: curRealmId,
          params: curParams,
          environment: curEnv,
          flightSettings: curFlight,
          motionMode: curMotionMode,
          livingDrift: isDrift,
          onTelemetry: telemetryCb,
          onGamepadAction: actionCb,
        } = propsRef.current;

        let currentExposure = curEnv.exposure;
        const realm = getRealmById(curRealmId);
        if (isDrift && curMode === 'playing') {
          const drifted = computeLivingDrift(
            driftTimeRef.current,
            curEnv.sunAzimuth,
            curEnv.sunElevation,
            curParams.power,
            realm.paramLabels.powerMin,
            realm.paramLabels.powerMax,
            cachedReducedMotion,
          );
          currentExposure = curEnv.exposure + drifted.exposureOffset;
        }
        if (Number.isNaN(lastRenderExposure) || Math.abs(currentExposure - lastRenderExposure) > 1e-4) {
          lastRenderExposure = currentExposure;
          if (accumTargets[accumReadIdx]) {
            presentAccumToScreen(currentExposure, activeRenderW, activeRenderH);
          }
        }

        const activePad = selectActiveGamepad(readBrowserGamepads());
        const padSample = sampleGamepadState(activePad, prevGamepadMask, {
          ...DEFAULT_GAMEPAD_SETTINGS,
          lookSensitivity: curFlight.lookSensitivity,
          invertY: curFlight.invertY,
        });
        prevGamepadMask = padSample.nextButtonMask;
        emitGamepadStatus(padSample.connected, padSample.id);

        if (actionCb && padSample.connected) {
          const a = padSample.actions;
          if (
            a.startOrPause ||
            a.confirm ||
            a.back ||
            a.nextRealm ||
            a.prevRealm ||
            a.toggleOrbit ||
            a.toggleDock ||
            a.resetCamera ||
            a.speedUp ||
            a.speedDown ||
            a.nextPalette ||
            a.prevPalette
          ) {
            actionCb(a);
          }
        }

        let didDraw = false;
        let isCameraMoving = false;

        if (!contextLost) {
          const realm = getRealmById(curRealmId);

          const viewportAspect =
            canvas.clientHeight > 0
              ? canvas.clientWidth / canvas.clientHeight
              : typeof window !== 'undefined' && window.innerHeight > 0
                ? window.innerWidth / window.innerHeight
                : 1.6;

          if (curMode === 'title') {
            diveMixRef.current = 0;
            diveStateRef.current = INACTIVE_DIVE_STATE;
            prevMotionModeRef.current = 'orbit';

            if (glideTargetRef.current.active && glideTargetRef.current.target) {
              isCameraMoving = true;
              glideTargetRef.current.remaining -= realDt;
              const target = glideTargetRef.current.target;
              cameraRef.current = blendCameraTowards(
                cameraRef.current,
                {
                  pos: target.pos,
                  yaw: target.yaw,
                  pitch: target.pitch,
                  roll: 0,
                },
                5.4,
                realDt,
              );
              effectiveFovRef.current = damp(
                effectiveFovRef.current,
                propsRef.current.fov ?? 1.25,
                3.8,
                realDt,
              );
              landingDofWeightRef.current = damp(landingDofWeightRef.current, 0.0, 5.5, realDt);
              if (glideTargetRef.current.remaining <= 0) {
                cameraRef.current = createCameraState(target.pos, target.yaw, target.pitch);
                glideTargetRef.current.active = false;
              }
            } else {
              elapsedSim += dt;
              isCameraMoving = true;
              const dolly = computeLandingDollyCamera(
                elapsedSim,
                realm.orbitRadius,
                realm.orbitHeight,
                realm.orbitTarget,
                viewportAspect,
                cachedReducedMotion,
              );
              cameraRef.current = blendCameraTowards(
                cameraRef.current,
                {
                  pos: dolly.pos,
                  yaw: dolly.yaw,
                  pitch: dolly.pitch,
                  roll: dolly.roll,
                },
                8.0,
                dt,
              );
              effectiveFovRef.current = damp(
                effectiveFovRef.current,
                LANDING_TELEPHOTO_FOV,
                4.5,
                realDt,
              );
              landingDofWeightRef.current = damp(landingDofWeightRef.current, 0.14, 4.5, realDt);
              landingFocusDistRef.current = dolly.focalDist;
            }
          } else if (curMode === 'playing') {
            effectiveFovRef.current = damp(
              effectiveFovRef.current,
              propsRef.current.fov ?? 1.25,
              3.8,
              realDt,
            );
            landingDofWeightRef.current = damp(landingDofWeightRef.current, 0.0, 5.5, realDt);
            elapsedSim += dt;
            const keys = keysRef.current;
            const hasKeyMove =
              keys.has('KeyW') ||
              keys.has('KeyS') ||
              keys.has('KeyA') ||
              keys.has('KeyD') ||
              keys.has('Space') ||
              keys.has('KeyC') ||
              keys.has('KeyE') ||
              keys.has('KeyQ') ||
              keys.has('ArrowLeft') ||
              keys.has('ArrowRight') ||
              keys.has('ArrowUp') ||
              keys.has('ArrowDown');

            const tf = touchFlightRef.current;
            const hasTouchFlight =
              Math.abs(tf.forward) > 1e-4 ||
              Math.abs(tf.right) > 1e-4 ||
              Math.abs(tf.up) > 1e-4;

            const hasPointerMove =
              activePointersRef.current.size > 0 ||
              Math.abs(pointerPendingRef.current.yaw) > 1e-4 ||
              Math.abs(pointerPendingRef.current.pitch) > 1e-4 ||
              Math.abs(wheelPendingRef.current) > 1e-3 ||
              Math.abs(touchPanPendingRef.current.right) > 1e-3 ||
              Math.abs(touchPanPendingRef.current.up) > 1e-3;

            const hasManualMove =
              hasKeyMove || hasPointerMove || hasTouchFlight || padSample.hasFlightInput;
            const hasSubstantialManualControl = hasManualMove;

            const {cinemaFocus: curFocus, livingDrift: isDrift} = propsRef.current;

            if (isDrift) {
              driftTimeRef.current += dt;
            }

            if (propsRef.current.environment.patinaTimelapseSpeed > 0) {
              const speedRates: Record<number, number> = {1: 0.015, 5: 0.065, 20: 0.22};
              const rate = speedRates[propsRef.current.environment.patinaTimelapseSpeed] ?? 0.05;
              const nextP = ((propsRef.current.environment.patina ?? 0) + rate * realDt) % 1.0;
              propsRef.current.environment.patina = nextP;
            }

            const curFocusMode: FocusMode = curFocus.mode ?? 'auto';
            if (curFocusMode !== prevFocusModeRef.current) {
              prevFocusModeRef.current = curFocusMode;
              resetAutofocusRuntime(afRuntimeRef.current, curFocus.focusDist);
              completedSamples = 0;
              lastSceneSignature = '';
            }

            // Smooth follow-focus lens rack when shifting between two locked focal planes;
            // snap immediately on fresh lock so creamy cinema bokeh blooms on the very next frame
            if (curFocus.locked) {
              if (!wasFocusLockedRef.current) {
                rackedFocusDistRef.current = curFocus.focusDist;
                focusAnchorPosRef.current = {...cameraRef.current.pos};
              } else {
                const focusDiff = Math.abs(rackedFocusDistRef.current - curFocus.focusDist);
                if (focusDiff > 0.018) {
                  rackedFocusDistRef.current = damp(
                    rackedFocusDistRef.current,
                    curFocus.focusDist,
                    14.0,
                    realDt,
                  );
                } else {
                  rackedFocusDistRef.current = curFocus.focusDist;
                }
                // In AF mode, auto-release temporary tap-to-focus override when flying away from anchor
                const anchor = focusAnchorPosRef.current;
                if (anchor && curFocusMode === 'auto') {
                  const movedFromAnchor = Math.hypot(
                    cameraRef.current.pos.x - anchor.x,
                    cameraRef.current.pos.y - anchor.y,
                    cameraRef.current.pos.z - anchor.z,
                  );
                  if (movedFromAnchor > 0.38 && !diveStateRef.current.active) {
                    focusAnchorPosRef.current = null;
                    propsRef.current.onFocusAutoRelease?.();
                  }
                }
              }
              // Keep AF runtime synced with manual override so releasing back to AF racks seamlessly
              const af = afRuntimeRef.current;
              af.currentDist = rackedFocusDistRef.current;
              af.targetDist = rackedFocusDistRef.current;
              af.velocity = 0;
              af.lowVelElapsed = 0;
              af.probeCompleted = false;
              af.rackActive = false;
              af.rackSampleCounter = 0;
            } else {
              rackedFocusDistRef.current = curFocus.focusDist;
              focusAnchorPosRef.current = null;
            }
            wasFocusLockedRef.current = curFocus.locked;

            if (hasManualMove) {
              glideTargetRef.current = {active: false, remaining: 0, target: null};
            }

            // Entering or leaving Infinite Dive cleanly (seamless world handoff on exit)
            const prevMotion = prevMotionModeRef.current;
            if (curMotionMode === 'dive' && prevMotion !== 'dive') {
              diveTimeRef.current = 0;
              diveMixRef.current = 0.02;
              glideTargetRef.current = {active: false, remaining: 0, target: null};
            } else if (curMotionMode !== 'dive' && prevMotion === 'dive') {
              if (diveStateRef.current.active) {
                const exitPose = resolveDiveExitPose(curRealmId, diveStateRef.current);
                cameraRef.current = createCameraState(exitPose.pos, exitPose.yaw, exitPose.pitch);
              }
              diveMixRef.current = 0;
              diveStateRef.current = INACTIVE_DIVE_STATE;
            }
            prevMotionModeRef.current = curMotionMode;

            // Cancel auto-motion gracefully when the user actively takes flight or drags view
            let effectiveMotionMode = curMotionMode;
            if ((curMotionMode === 'dive' || curMotionMode === 'orbit') && hasSubstantialManualControl) {
              if (curMotionMode === 'dive' && diveStateRef.current.active) {
                const exitPose = resolveDiveExitPose(curRealmId, diveStateRef.current);
                cameraRef.current = createCameraState(exitPose.pos, exitPose.yaw, exitPose.pitch);
                diveMixRef.current = 0;
                diveStateRef.current = INACTIVE_DIVE_STATE;
              }
              effectiveMotionMode = 'off';
              prevMotionModeRef.current = 'off';
              propsRef.current.onCancelMotion?.();
            }

            if (glideTargetRef.current.active && glideTargetRef.current.target) {
              isCameraMoving = true;
              diveMixRef.current = 0;
              diveStateRef.current = INACTIVE_DIVE_STATE;
              glideTargetRef.current.remaining -= realDt;
              const target = glideTargetRef.current.target;
              cameraRef.current = blendCameraTowards(
                cameraRef.current,
                {
                  pos: target.pos,
                  yaw: target.yaw,
                  pitch: target.pitch,
                  roll: 0,
                },
                5.4,
                realDt,
              );
              if (glideTargetRef.current.remaining <= 0) {
                cameraRef.current = createCameraState(target.pos, target.yaw, target.pitch);
                glideTargetRef.current.active = false;
              }
            } else if (effectiveMotionMode === 'dive') {
              isCameraMoving = true;
              diveTimeRef.current += realDt;
              const nextMix = damp(diveMixRef.current, 1, 5.2, realDt);
              diveMixRef.current = nextMix > 0.995 ? 1 : nextMix;
              const dive = computeInfiniteDiveState(
                curRealmId,
                diveTimeRef.current,
                curParams,
                diveMixRef.current,
                cachedReducedMotion,
              );
              diveStateRef.current = dive;
              cameraRef.current = blendCameraTowards(
                cameraRef.current,
                dive.pose,
                diveMixRef.current > 0.96 ? 12.0 : 5.2,
                realDt,
              );
            } else if (effectiveMotionMode === 'orbit' && !hasManualMove) {
              isCameraMoving = true;
              diveMixRef.current = 0;
              diveStateRef.current = INACTIVE_DIVE_STATE;
              const orbit = computeOrbitCamera(
                elapsedSim,
                realm.orbitRadius,
                realm.orbitHeight,
                realm.orbitTarget,
                cachedReducedMotion,
              );
              cameraRef.current = blendCameraTowards(
                cameraRef.current,
                {
                  pos: orbit.pos,
                  yaw: orbit.yaw,
                  pitch: orbit.pitch,
                  roll: orbit.roll,
                },
                3.2,
                dt,
              );
            } else {
              const keyFwd = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
              const keyRight = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
              const keyUp =
                (keys.has('Space') || keys.has('KeyE') ? 1 : 0) -
                (keys.has('KeyC') || keys.has('KeyQ') ? 1 : 0);

              const pitchSign = curFlight.invertY ? -1 : 1;
              const keyYaw = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
              const keyPitch =
                ((keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0)) * pitchSign;

              const pointerAlpha = 1 - Math.exp(-(24 - curFlight.smoothness * 10) * dt);
              const stepPointerYaw = pointerPendingRef.current.yaw * pointerAlpha;
              const stepPointerPitch = pointerPendingRef.current.pitch * pointerAlpha;
              pointerPendingRef.current.yaw -= stepPointerYaw;
              pointerPendingRef.current.pitch -= stepPointerPitch;
              if (Math.abs(pointerPendingRef.current.yaw) < 1e-5) {
                pointerPendingRef.current.yaw = 0;
              }
              if (Math.abs(pointerPendingRef.current.pitch) < 1e-5) {
                pointerPendingRef.current.pitch = 0;
              }

              const wheelAlpha = 1 - Math.exp(-10 * dt);
              const stepDolly = wheelPendingRef.current * wheelAlpha;
              wheelPendingRef.current -= stepDolly;
              if (Math.abs(wheelPendingRef.current) < 1e-4) {
                wheelPendingRef.current = 0;
              }

              const panAlpha = 1 - Math.exp(-11 * dt);
              const stepPanRight = touchPanPendingRef.current.right * panAlpha;
              const stepPanUp = touchPanPendingRef.current.up * panAlpha;
              touchPanPendingRef.current.right -= stepPanRight;
              touchPanPendingRef.current.up -= stepPanUp;
              if (Math.abs(touchPanPendingRef.current.right) < 1e-4) {
                touchPanPendingRef.current.right = 0;
              }
              if (Math.abs(touchPanPendingRef.current.up) < 1e-4) {
                touchPanPendingRef.current.up = 0;
              }

              const forward = clamp(keyFwd + padSample.forward + tf.forward, -1, 1);
              const right = clamp(keyRight + padSample.right + tf.right + stepPanRight * 3.0, -1, 1);
              const up = clamp(keyUp + padSample.up + tf.up + stepPanUp * 3.0, -1, 1);
              const yawRate =
                keyYaw * 1.55 * curFlight.lookSensitivity + padSample.lookYaw * 1.95;
              const pitchRate =
                keyPitch * 1.2 * curFlight.lookSensitivity + padSample.lookPitch * 1.45;
              const boost = Math.max(
                keys.has('ShiftLeft') || keys.has('ShiftRight') ? 1 : 0,
                padSample.boost,
                tf.boost,
              );

              const curCam = cameraRef.current;
              const hasResidualMotion =
                Math.hypot(curCam.vel.x, curCam.vel.y, curCam.vel.z) > 0.0015 ||
                Math.abs(curCam.yawVel) > 0.0015 ||
                Math.abs(curCam.pitchVel) > 0.0015 ||
                Math.abs(curCam.roll) > 0.001 ||
                curCam.boostLevel > 0.005;

              if (hasManualMove || hasResidualMotion) {
                isCameraMoving = true;
                const step = stepFlightCamera(
                  curCam,
                  {
                    forward,
                    right,
                    up,
                    yawRate,
                    pitchRate,
                    pointerYaw: stepPointerYaw,
                    pointerPitch: stepPointerPitch,
                    dollyImpulse: stepDolly,
                    boost,
                    smoothness: curFlight.smoothness,
                  },
                  curRealmId,
                  curParams,
                  dt,
                  smoothedSurfaceDistance,
                );
                cameraRef.current = step.camera;
                latestSurfaceDistance = step.surfaceDistance;
                smoothedSurfaceDistance = step.smoothedDistance;
              } else {
                smoothedSurfaceDistance = smoothSurfaceDistance(
                  latestSurfaceDistance,
                  smoothedSurfaceDistance,
                  dt,
                );
              }
            }
          }

          // Settle target DPR cleanly once after warmup (before drawing frame 5) without double-drawing
          if (!bootWarmedUp && bootWarmupFrames >= 4) {
            bootWarmedUp = true;
            bootFastGpu = bootSlowFrames < 2;
            syncFullCanvasSize(true);
          }

          // Zero-allocation internal render scale: crisp 1.0x on landing hero & still frames, ~0.85-0.88x during rapid flight
          // Loop recording uses the capped offscreen capture canvas so live dynamic scaling keeps 60fps steady
          if (!isSoftwareGl && curMode !== 'paused') {
            const dyn = stepDynamicScale(
              scaleState,
              frameMs,
              curMode === 'title' ? false : isCameraMoving,
              realDt,
              now,
              {
                ...DEFAULT_SCALE_CONFIG,
                minScale: curMode === 'title' ? 0.85 : 0.68,
                maxScale:
                  curMode === 'title'
                    ? 1.0
                    : isCameraMoving
                      ? isEmbedded
                        ? 0.85
                        : 0.88
                      : 1.0,
                targetFrameMs: 14.5,
                resizeCooldownMs: 420,
              },
              lastFrameDrew,
            );
            scaleState = dyn.state;
          }

          // Autofocus (AF) state machine: 5-tap center-cross probe after ~210 ms low velocity,
          // followed by a subtle ~380-430 ms damped overshoot/settle rack-focus breathe (zero React state churn)
          if (curMode === 'playing') {
            const curFocus = propsRef.current.cinemaFocus;
            if ((curFocus.mode ?? 'auto') === 'auto' && !curFocus.locked) {
              const c = cameraRef.current;
              const linSpeed = Math.hypot(c.vel.x, c.vel.y, c.vel.z);
              const angSpeed = Math.abs(c.yawVel) + Math.abs(c.pitchVel);
              const af = afRuntimeRef.current;
              const afStep = stepAutofocusRuntime(af, linSpeed, angSpeed, isCameraMoving, realDt);
              if (afStep.needsProbe) {
                afParamsScratch.power = effectivePowerRef.current;
                afParamsScratch.scale = curParams.scale;
                afParamsScratch.fog = curParams.fog;
                afParamsScratch.speed = curParams.speed;
                const probe = probeCenterCrossFocusDistance(
                  c,
                  canvas.clientWidth || 1280,
                  canvas.clientHeight || 720,
                  curRealmId,
                  afParamsScratch,
                  effectiveFovRef.current,
                );
                if (probe.hit) {
                  setAutofocusTarget(af, probe.focusDist);
                }
              }
              if (afStep.justSettled) {
                // Begin crisp archival stillness accumulation at the converged AF plane (no flash/reallocation)
                completedSamples = 0;
                lastSceneSignature = '';
              }
            }
          }

          if (isCameraMoving) {
            stillElapsed = 0;
            poseNotifiedForStill = false;
            emitProgressiveIfChanged(curMode, false, 0, false);
          } else {
            stillElapsed += realDt;
          }

          didDraw = drawFrame(isCameraMoving);
          if (!bootWarmedUp && didDraw && frameMs > 40) {
            bootSlowFrames += 1;
          }
          lastFrameDrew = didDraw;

          if (curMode === 'playing') {
            if (isCameraMoving !== lastReportedFlight) {
              lastReportedFlight = isCameraMoving;
              propsRef.current.onFlightActivityChange?.(isCameraMoving);
            }
            if (!isCameraMoving && stillElapsed > 0.48 && !poseNotifiedForStill) {
              poseNotifiedForStill = true;
              const c = cameraRef.current;
              propsRef.current.onPoseSettled?.({
                pos: {x: c.pos.x, y: c.pos.y, z: c.pos.z},
                yaw: c.yaw,
                pitch: c.pitch,
                roll: c.roll,
              });
            }
          } else if (lastReportedFlight) {
            lastReportedFlight = false;
            propsRef.current.onFlightActivityChange?.(false);
          }

          if (
            telemetryCb &&
            curMode !== 'title' &&
            now - lastTelemetryAt > 140 &&
            (isCameraMoving || didDraw)
          ) {
            lastTelemetryAt = now;
            const c = cameraRef.current;
            telemetryCb({
              x: c.pos.x,
              y: c.pos.y,
              z: c.pos.z,
              surfaceDistance: smoothedSurfaceDistance,
              speed: Math.hypot(c.vel.x, c.vel.y, c.vel.z),
            });
          }
        }

        if (isSoftwareGl) {
          if (didDraw) {
            afterDraw(tick);
          } else {
            timerId = window.setTimeout(tick, 16);
          }
        } else {
          frameId = requestAnimationFrame(tick);
        }
      };

      // Begin non-blocking rAF loop (draws as soon as KHR_parallel_shader_compile completes)
      rendererReady = true;
      if (isSoftwareGl) {
        drawFrame(false);
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }

      return () => disposeAllGlResources(true);
      };

      // Yield until after initial hero paint & font dispatch before creating WebGL2 context or compiling shaders
      bootRafId = requestAnimationFrame(() => {
        if (disposed) return;
        bootTimerId = window.setTimeout(() => {
          if (disposed) return;
          cleanupWebGL = initWebGL();
        }, 20);
      });

      return () => {
        disposed = true;
        cancelAnimationFrame(bootRafId);
        clearTimeout(bootTimerId);
        cleanupWebGL?.();
      };
    }, []);

    if (webglError) {
      return (
        <div
          data-testid="fractal-fallback"
          className="fixed inset-0 flex items-center justify-center bg-[#090b10] px-6 text-center"
          style={{
            backgroundImage:
              'radial-gradient(circle at 68% 42%, rgba(226, 168, 84, 0.24), transparent 52%), radial-gradient(circle at 30% 70%, rgba(79, 184, 178, 0.14), transparent 56%)',
          }}
        >
          <p className="text-sm text-[#a6b0c3] font-mono-tabular">
            {webglError}
          </p>
        </div>
      );
    }

    return (
      <div className="fixed inset-0 z-0 overflow-hidden bg-[#090b10]">
        <canvas
          ref={canvasRef}
          data-testid="fractal-canvas"
          aria-label="Interactive 3D fractal world viewport"
          className={`block h-full w-full select-none touch-none ${
            mode === 'playing' ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
          }`}
        />
      </div>
    );
  },
);
