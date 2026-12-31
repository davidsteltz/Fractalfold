import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ControlDock, type DockTab} from './components/ControlDock';
import {ExhibitionFrame} from './components/ExhibitionFrame';
import {FocusReticle, type FocusReticlePulse} from './components/FocusReticle';
import {
  DEFAULT_FLIGHT_SETTINGS,
  FractalCanvas,
  type CameraPose,
  type CameraTelemetry,
  type FlightSettings,
  type FocusPullEvent,
  type FractalCanvasHandle,
  type GamepadConnectionInfo,
} from './components/FractalCanvas';
import {HudChrome} from './components/HudChrome';
import {PostcardModal} from './components/PostcardModal';
import {RealmCurtain, type RealmCurtainState} from './components/RealmCurtain';
import {TitleOverlay} from './components/TitleOverlay';
import {TouchFlightOverlay} from './components/TouchFlightOverlay';
import {ShortcutsModal} from './components/ShortcutsModal';
import {cycleMotionMode, type MotionMode} from './fractal/dive';
import {
  COLOR_PALETTES,
  DEFAULT_FRACTAL_ENVIRONMENT_CONFIG,
  applyAtmospherePreset,
  applyEnvironmentConfig,
  applyPalettePreset,
  getDefaultEnvironmentForRealm,
  resolveAdaptiveAccentHex,
  type EnvironmentSettings,
} from './fractal/environment';
import {
  DEFAULT_LOOP_DURATION_SEC,
  buildExportFilename,
  createExportConcurrencyGate,
  detectLoopExportSupport,
  releaseCanvasMemory,
  type ExportScaleChoice,
  type ExportScalePolicy,
} from './fractal/export';
import type {GamepadButtonActions} from './fractal/gamepad';
import {
  startCanvasLoopRecording,
  type LoopRecorderController,
} from './fractal/loopRecorder';
import {clamp} from './fractal/math';
import {
  canonicalV2ToSceneState,
  decodeShareHash,
  encodeShareHash,
  type ShareableSceneState,
} from './fractal/permalink';
import type {PostcardMetadata, PostcardStyle} from './fractal/postcard';
import {DEFAULT_CINEMA_FOCUS, type CinemaFocusState} from './fractal/progressive';
import {FRACTAL_REALMS, getRealmById, type FractalParams, type RealmId} from './fractal/realms';
import {detectCoarseTouchDevice, type TouchFlightInput} from './fractal/touch';
import {getNextVista, getVistaById, type CuratedVista} from './fractal/vistas';
import {fractalAudio} from './lib/audioEngine';

const ResonanceWing = lazy(() => import('./resonance/ResonanceWing'));

type AppMode = 'title' | 'playing' | 'paused';
type WingRoute = 'flight' | 'resonance';

function readInitialWingRoute(): WingRoute {
  if (typeof window === 'undefined') return 'flight';
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/resonance' || path.endsWith('/resonance') || window.location.hash === '#/resonance') {
    return 'resonance';
  }
  return 'flight';
}

function readInitialAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

function readInitialShareState(): ShareableSceneState | null {
  if (typeof window === 'undefined') return null;
  return decodeShareHash(window.location.hash);
}

function getInitialEnvironment(realmId: RealmId): EnvironmentSettings {
  return applyEnvironmentConfig(
    getDefaultEnvironmentForRealm(realmId),
    DEFAULT_FRACTAL_ENVIRONMENT_CONFIG,
  );
}

export default function App() {
  const initialSharedRef = useRef<ShareableSceneState | null | undefined>(undefined);
  if (initialSharedRef.current === undefined) {
    initialSharedRef.current = readInitialShareState();
  }
  const initialShared = initialSharedRef.current;

  const [activeWing, setActiveWing] = useState<WingRoute>(() => readInitialWingRoute());
  const [mode, setMode] = useState<AppMode>(() =>
    initialShared || readInitialAutostart() ? 'playing' : 'title',
  );
  const [titleExiting, setTitleExiting] = useState(false);
  const [realmId, setRealmId] = useState<RealmId>(() => initialShared?.realmId ?? 'mandelbulb');
  const realm = getRealmById(realmId);

  const [params, setParams] = useState<FractalParams>(() =>
    initialShared ? {...initialShared.params} : {...realm.defaults},
  );
  const [environment, setEnvironment] = useState<EnvironmentSettings>(() =>
    initialShared ? {...initialShared.environment} : getInitialEnvironment('mandelbulb'),
  );
  const [cinemaFocus, setCinemaFocus] = useState<CinemaFocusState>(() =>
    initialShared?.cinemaFocus ? {...initialShared.cinemaFocus} : {...DEFAULT_CINEMA_FOCUS},
  );
  const [fov, setFov] = useState<number>(() => initialShared?.fov ?? 1.25);
  const [progressiveState, setProgressiveState] = useState<{
    active: boolean;
    progress: number;
    converged: boolean;
  }>({active: false, progress: 0, converged: false});
  const [focusReticle, setFocusReticle] = useState<FocusReticlePulse | null>(null);
  const [realmCurtain, setRealmCurtain] = useState<RealmCurtainState | null>(null);
  const focusReticleTimerRef = useRef<number>(0);
  const realmCurtainTimerRef = useRef<number>(0);
  const titleExitTimerRef = useRef<number>(0);

  const [flightSettings, setFlightSettings] = useState<FlightSettings>(() => ({
    ...DEFAULT_FLIGHT_SETTINGS,
  }));
  const [gamepad, setGamepad] = useState<GamepadConnectionInfo>({
    connected: false,
    name: '',
  });
  const [touchMode, setTouchMode] = useState<boolean>(() => detectCoarseTouchDevice());
  const [touchPadEnabled, setTouchPadEnabled] = useState<boolean>(() => detectCoarseTouchDevice());
  const touchPadOverrideRef = useRef(false);

  const [motionMode, setMotionMode] = useState<MotionMode>('off');
  const [livingDrift, setLivingDrift] = useState(false);
  const [activeVistaId, setActiveVistaId] = useState<string | null>(null);
  const [dockTab, setDockTab] = useState<DockTab>('realms');
  // Collapsed by default so visitors arrive in an open, distractionless 100% canvas
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(true);
  const [galleryMode, setGalleryMode] = useState<boolean>(false);
  const [frameVisible, setFrameVisible] = useState<boolean>(true);
  const [isFlying, setIsFlying] = useState<boolean>(false);
  const [idleQuiet, setIdleQuiet] = useState<boolean>(false);
  const [showFocusWhisper, setShowFocusWhisper] = useState<boolean>(true);
  const [hudVisible, setHudVisible] = useState(true);
  const [muted, setMuted] = useState(true);
  const [linkCopied, setLinkCopied] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [exportScale, setExportScale] = useState<ExportScaleChoice>(1);
  const [exportBusy, setExportBusy] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [capturedPostcard, setCapturedPostcard] = useState<{
    canvas: HTMLCanvasElement;
    policy: ExportScalePolicy;
    metadata: PostcardMetadata;
    initialStyle: PostcardStyle;
    presetId: string | null;
    vistaName: string | null;
    shareHash: string;
    shareUrl: string;
  } | null>(null);
  const loopExportSupport = useMemo(() => detectLoopExportSupport(), []);
  const [loopRecording, setLoopRecording] = useState<{
    active: boolean;
    elapsedSec: number;
    durationSec: number;
  }>({
    active: false,
    elapsedSec: 0,
    durationSec: DEFAULT_LOOP_DURATION_SEC,
  });

  const [telemetry, setTelemetry] = useState<CameraTelemetry>({
    x: initialShared?.pos.x ?? realm.spawnPos.x,
    y: initialShared?.pos.y ?? realm.spawnPos.y,
    z: initialShared?.pos.z ?? realm.spawnPos.z,
    surfaceDistance: 1.4,
    speed: 0,
  });

  const canvasRef = useRef<FractalCanvasHandle | null>(null);
  const loopRecorderRef = useRef<LoopRecorderController | null>(null);
  const exportGateRef = useRef(createExportConcurrencyGate());
  const exportNoticeTimerRef = useRef<number>(0);
  const prevMotionBeforeLoopRef = useRef<MotionMode | null>(null);
  const capturedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  capturedCanvasRef.current = capturedPostcard?.canvas ?? null;
  const telemetryRef = useRef<CameraTelemetry>(telemetry);
  telemetryRef.current = telemetry;

  const stateRef = useRef({realmId, params, environment, cinemaFocus, fov});
  stateRef.current = {realmId, params, environment, cinemaFocus, fov};

  const accentHex = useMemo(
    () => resolveAdaptiveAccentHex(environment, realm.accentHex),
    [environment, realm.accentHex],
  );

  // Sync adaptive mineral accent to root CSS variable for smooth chromatic harmony
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentHex);
  }, [accentHex]);

  // Mirror state machine to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = mode;
  }, [mode]);

  // Sync URL navigation with browser back/forward
  useEffect(() => {
    const syncWingFromLocation = () => {
      setActiveWing(readInitialWingRoute());
    };
    window.addEventListener('popstate', syncWingFromLocation);
    window.addEventListener('hashchange', syncWingFromLocation);
    return () => {
      window.removeEventListener('popstate', syncWingFromLocation);
      window.removeEventListener('hashchange', syncWingFromLocation);
    };
  }, []);

  const showExportNotice = useCallback((message: string) => {
    setExportNotice(message);
    if (exportNoticeTimerRef.current) {
      window.clearTimeout(exportNoticeTimerRef.current);
    }
    exportNoticeTimerRef.current = window.setTimeout(() => {
      exportNoticeTimerRef.current = 0;
      setExportNotice(null);
    }, 5200);
  }, []);

  const navigateToWing = useCallback((nextWing: WingRoute) => {
    if (nextWing !== 'flight' && loopRecorderRef.current) {
      canvasRef.current?.setLoopCaptureCallback(null);
      loopRecorderRef.current.dispose();
      loopRecorderRef.current = null;
      exportGateRef.current.release('loop');
      setExportBusy(false);
      setLoopRecording({active: false, elapsedSec: 0, durationSec: DEFAULT_LOOP_DURATION_SEC});
    }
    setActiveWing(nextWing);
    if (typeof window !== 'undefined') {
      const targetUrl = nextWing === 'resonance' ? '/resonance' : '/';
      try {
        if (window.location.protocol !== 'file:') {
          window.history.pushState(null, '', targetUrl);
        } else {
          window.location.hash = nextWing === 'resonance' ? '#/resonance' : '';
        }
      } catch {
        window.location.hash = nextWing === 'resonance' ? '#/resonance' : '';
      }
    }
  }, []);

  // Keep procedural audio synchronized with wing, mode, realm, and mute state
  useEffect(() => {
    fractalAudio.setRealm(realmId);
    fractalAudio.setMuted(muted);
    fractalAudio.setActive(activeWing === 'flight' && mode === 'playing');
  }, [activeWing, realmId, muted, mode]);

  // One-time ephemeral whisper on arrival that quietly vanishes after 5.5 seconds
  useEffect(() => {
    if (mode !== 'playing' || !showFocusWhisper) return;
    const id = window.setTimeout(() => setShowFocusWhisper(false), 5500);
    return () => window.clearTimeout(id);
  }, [mode, showFocusWhisper]);

  // Auto-quiet HUD after 2.8s of stillness when drawer is closed; wakes on pointer, touch, or key
  useEffect(() => {
    if (
      mode !== 'playing' ||
      !dockCollapsed ||
      galleryMode ||
      capturedPostcard ||
      loopRecording.active
    ) {
      setIdleQuiet(false);
      return;
    }
    let timer = window.setTimeout(() => setIdleQuiet(true), 2800);
    const wake = () => {
      setIdleQuiet(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdleQuiet(true), 2800);
    };
    window.addEventListener('pointermove', wake, {passive: true});
    window.addEventListener('pointerdown', wake, {passive: true});
    window.addEventListener('touchstart', wake, {passive: true});
    window.addEventListener('wheel', wake, {passive: true});
    window.addEventListener('keydown', wake, {passive: true});
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('touchstart', wake);
      window.removeEventListener('wheel', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [mode, dockCollapsed, galleryMode, capturedPostcard, loopRecording.active]);

  useEffect(() => {
    const exportGate = exportGateRef.current;
    return () => {
      if (focusReticleTimerRef.current) window.clearTimeout(focusReticleTimerRef.current);
      if (realmCurtainTimerRef.current) window.clearTimeout(realmCurtainTimerRef.current);
      if (titleExitTimerRef.current) window.clearTimeout(titleExitTimerRef.current);
      if (exportNoticeTimerRef.current) window.clearTimeout(exportNoticeTimerRef.current);
      canvasRef.current?.setLoopCaptureCallback(null);
      if (loopRecorderRef.current) {
        loopRecorderRef.current.dispose();
        loopRecorderRef.current = null;
      }
      exportGate.release();
      releaseCanvasMemory(capturedCanvasRef.current);
    };
  }, []);

  const syncShareHash = useCallback((pose: CameraPose) => {
    if (typeof window === 'undefined') return;
    const s = stateRef.current;
    const hash = encodeShareHash({
      realmId: s.realmId,
      pos: pose.pos,
      yaw: pose.yaw,
      pitch: pose.pitch,
      roll: pose.roll ?? 0,
      fov: s.fov,
      params: s.params,
      environment: s.environment,
      cinemaFocus: s.cinemaFocus,
    });
    if (window.location.hash !== hash) {
      try {
        window.history.replaceState(null, '', hash);
      } catch {
        // Ignore history restrictions in sandboxed embeds
      }
    }
    return hash;
  }, []);

  const handleCopyShareLink = useCallback(() => {
    const pose = canvasRef.current?.getCameraPose();
    if (!pose) return;
    const hash = syncShareHash(pose);
    const fullUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}${window.location.search}${hash ?? ''}`
        : '';
    if (fullUrl && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(fullUrl).catch(() => {
        // Ignore clipboard permission denials in restricted embeds
      });
    }
    setLinkCopied(true);
    fractalAudio.playChime(1.24);
    window.setTimeout(() => setLinkCopied(false), 1800);
  }, [syncShareHash]);

  const handleTouchDetected = useCallback(() => {
    setTouchMode(true);
    if (!touchPadOverrideRef.current) {
      setTouchPadEnabled(true);
    }
  }, []);

  const handleToggleTouchPad = useCallback(() => {
    touchPadOverrideRef.current = true;
    setTouchPadEnabled((prev) => !prev);
  }, []);

  const handleTouchFlight = useCallback((input: TouchFlightInput) => {
    canvasRef.current?.setTouchFlightInput(input);
  }, []);

  const handleSelectRealm = useCallback(
    (nextId: RealmId) => {
      const nextRealm = getRealmById(nextId);
      const nextEnv = getInitialEnvironment(nextId);
      const nextAccent = resolveAdaptiveAccentHex(nextEnv, nextRealm.accentHex);

      // Sweep theatrical editorial curtain when switching realms during live exploration
      if (mode === 'playing' && nextId !== stateRef.current.realmId) {
        if (realmCurtainTimerRef.current) {
          window.clearTimeout(realmCurtainTimerRef.current);
        }
        setRealmCurtain({
          id: Date.now() + Math.random(),
          realm: nextRealm,
          accentHex: nextAccent,
        });
        realmCurtainTimerRef.current = window.setTimeout(() => {
          setRealmCurtain(null);
        }, 780);
      }

      setRealmId(nextId);
      setActiveVistaId(null);
      setParams((prev) => ({...nextRealm.defaults, speed: prev.speed}));
      setEnvironment(nextEnv);
      setCinemaFocus((prev) => ({...prev, locked: false}));
      setFocusReticle(null);
      fractalAudio.playChime(1 + nextRealm.shaderIndex * 0.14);
    },
    [mode],
  );

  const handleSelectVista = useCallback((vista: CuratedVista) => {
    setActiveVistaId(vista.id);
    setMotionMode('off');
    setFocusReticle(null);

    const live = canonicalV2ToSceneState(vista.state);
    setRealmId(live.realmId);
    setParams({...live.params});
    setEnvironment({...live.environment});
    if (live.cinemaFocus) {
      setCinemaFocus({...live.cinemaFocus});
    }
    if (live.fov) {
      setFov(live.fov);
    }
    canvasRef.current?.glideToPose(
      {
        pos: live.pos,
        yaw: live.yaw,
        pitch: live.pitch,
        roll: live.roll ?? 0,
      },
      false,
    );
    fractalAudio.playChime(1.18);
  }, []);

  const handleCycleVista = useCallback(
    (direction: 1 | -1 = 1) => {
      const next = getNextVista(activeVistaId, realmId, direction);
      handleSelectVista(next);
    },
    [activeVistaId, realmId, handleSelectVista],
  );

  const handleCancelMotion = useCallback(() => {
    setMotionMode('off');
  }, []);

  const handleFocusPull = useCallback((event: FocusPullEvent) => {
    setShowFocusWhisper(false);
    setCinemaFocus((prev) => {
      const next: CinemaFocusState = event.hit
        ? {
            ...prev,
            locked: true,
            focusDist: clamp(event.focusDist, 0.18, 10.5),
          }
        : {
            ...prev,
            locked: false,
          };

      if (focusReticleTimerRef.current) {
        window.clearTimeout(focusReticleTimerRef.current);
      }
      setFocusReticle({
        id: Date.now() + Math.random(),
        x: event.screenX,
        y: event.screenY,
        locked: next.locked,
        focusDist: next.focusDist,
        fStop: next.fStop,
      });
      focusReticleTimerRef.current = window.setTimeout(() => {
        setFocusReticle(null);
      }, 1700);
      return next;
    });
    fractalAudio.playChime(event.hit ? 1.48 : 0.92);
  }, []);

  const handleClearFocus = useCallback(() => {
    setCinemaFocus((prev) => ({...prev, locked: false}));
    setFocusReticle(null);
  }, []);

  const handleStepRealm = useCallback(
    (delta: number) => {
      const idx = FRACTAL_REALMS.findIndex((r) => r.id === realmId);
      const nextIdx = (idx + delta + FRACTAL_REALMS.length) % FRACTAL_REALMS.length;
      handleSelectRealm(FRACTAL_REALMS[nextIdx].id);
    },
    [realmId, handleSelectRealm],
  );

  const handleStepPalette = useCallback((delta: number) => {
    setEnvironment((prev) => {
      const idx = COLOR_PALETTES.findIndex((p) => p.id === prev.paletteId);
      const startIdx = idx === -1 ? 0 : idx;
      const nextIdx = (startIdx + delta + COLOR_PALETTES.length) % COLOR_PALETTES.length;
      return applyPalettePreset(prev, COLOR_PALETTES[nextIdx].id);
    });
  }, []);

  const handleStartExplore = useCallback(() => {
    if (titleExiting) return;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setDockCollapsed(true);
    setGalleryMode(false);
    setTitleExiting(true);
    // Smoothly glide camera out of title orbit into the opening sculptural composition
    canvasRef.current?.resetCamera(false);
    fractalAudio.playChime(1.0);
    if (titleExitTimerRef.current) {
      window.clearTimeout(titleExitTimerRef.current);
    }
    titleExitTimerRef.current = window.setTimeout(() => {
      document.body.dataset.state = 'playing';
      setMode('playing');
      setTitleExiting(false);
    }, 520);
  }, [titleExiting]);

  const handleReturnToTitle = useCallback(() => {
    setGalleryMode(false);
    setDockCollapsed(true);
    setTitleExiting(false);
    setMode('title');
  }, []);

  const handleTelemetry = useCallback((next: CameraTelemetry) => {
    setTelemetry(next);
    fractalAudio.updateFlightTone(next.speed, next.surfaceDistance);
  }, []);

  const handleFlightActivityChange = useCallback((active: boolean) => {
    setIsFlying(active);
    if (active) {
      setShowFocusWhisper(false);
    }
  }, []);

  const buildShareDetails = useCallback(() => {
    const pose = canvasRef.current?.getCameraPose();
    const hash = pose ? syncShareHash(pose) ?? window.location.hash : window.location.hash;
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}${window.location.search}${hash ?? ''}`
        : '';
    return {hash: hash ?? '', shareUrl};
  }, [syncShareHash]);

  const handleOpenExport = useCallback(
    (initialStyle: PostcardStyle, scaleOverride?: ExportScaleChoice) => {
      if (!exportGateRef.current.tryAcquire('frame')) return;
      setExportBusy(true);
      setExportNotice(null);
      try {
        const requested = scaleOverride ?? exportScale;
        const result = canvasRef.current?.captureExportFrame(requested);
        if (!result) {
          showExportNotice(
            requested === 2
              ? 'Unable to capture 2× frame under current GPU memory pressure — try 1× Viewport.'
              : 'Unable to capture frame right now — wait a moment and try again.',
          );
          return;
        }
        const {hash, shareUrl} = buildShareDetails();
        const vista = activeVistaId ? getVistaById(activeVistaId) : null;
        fractalAudio.playChime(1.36);
        setShutterFlash(true);
        window.setTimeout(() => setShutterFlash(false), 180);
        const t = telemetryRef.current;
        setCapturedPostcard((prev) => {
          releaseCanvasMemory(prev?.canvas);
          return {
            canvas: result.canvas,
            policy: result.policy,
            initialStyle,
            presetId: activeVistaId,
            vistaName: vista?.name ?? null,
            shareHash: hash,
            shareUrl,
            metadata: {
              realmId: realm.id,
              plate: realm.plate,
              realmName: realm.name,
              formula: realm.formula,
              x: t.x,
              y: t.y,
              z: t.z,
              accentHex,
            },
          };
        });
      } finally {
        exportGateRef.current.release('frame');
        setExportBusy(false);
      }
    },
    [
      exportScale,
      buildShareDetails,
      activeVistaId,
      realm.id,
      realm.plate,
      realm.name,
      realm.formula,
      accentHex,
      showExportNotice,
    ],
  );

  const handleChangeExportScale = useCallback(
    (nextScale: ExportScaleChoice) => {
      if (!exportGateRef.current.tryAcquire('frame')) return;
      setExportBusy(true);
      try {
        const result = canvasRef.current?.captureExportFrame(nextScale);
        if (!result) {
          showExportNotice(
            nextScale === 2
              ? '2× export exceeded available GPU memory — keeping current resolution.'
              : 'Unable to re-capture frame right now.',
          );
          return;
        }
        setExportScale(nextScale);
        setCapturedPostcard((prev) => {
          if (!prev) {
            releaseCanvasMemory(result.canvas);
            return null;
          }
          if (prev.canvas && prev.canvas !== result.canvas) {
            releaseCanvasMemory(prev.canvas);
          }
          return {
            ...prev,
            canvas: result.canvas,
            policy: result.policy,
          };
        });
      } finally {
        exportGateRef.current.release('frame');
        setExportBusy(false);
      }
    },
    [showExportNotice],
  );

  const handleCloseExportModal = useCallback(() => {
    setCapturedPostcard((prev) => {
      releaseCanvasMemory(prev?.canvas);
      return null;
    });
  }, []);

  const handleCapturePostcard = useCallback(() => {
    handleOpenExport('postcard');
  }, [handleOpenExport]);

  const handleExportFrame = useCallback(() => {
    handleOpenExport('clean');
  }, [handleOpenExport]);

  const handleStopLoopRecording = useCallback(() => {
    canvasRef.current?.setLoopCaptureCallback(null);
    loopRecorderRef.current?.stop();
  }, []);

  const handleStartLoopRecording = useCallback(() => {
    if (loopRecording.active) {
      canvasRef.current?.setLoopCaptureCallback(null);
      loopRecorderRef.current?.stop();
      return;
    }
    if (capturedPostcard) return;
    if (!loopExportSupport.supported || !loopExportSupport.mimeType) {
      showExportNotice('WebM loop recording is not supported in this browser.');
      return;
    }
    if (!exportGateRef.current.tryAcquire('loop')) return;

    const canvas = canvasRef.current?.getCanvasElement();
    const policy = canvasRef.current?.getLoopCapturePolicy();
    if (!canvas || !policy) {
      exportGateRef.current.release('loop');
      showExportNotice('Viewport is not ready for loop recording yet.');
      return;
    }

    const {hash} = buildShareDetails();
    const filename = buildExportFilename({
      realmId: realm.id,
      presetId: activeVistaId,
      shareHash: hash,
      width: policy.width,
      height: policy.height,
      kind: 'loop',
    });

    if (motionMode === 'off' && !livingDrift) {
      prevMotionBeforeLoopRef.current = 'off';
      setMotionMode('orbit');
    } else {
      prevMotionBeforeLoopRef.current = null;
    }

    setExportNotice(null);
    setExportBusy(true);
    setDockCollapsed(true);
    setGalleryMode(false);
    setLoopRecording({
      active: true,
      elapsedSec: 0,
      durationSec: DEFAULT_LOOP_DURATION_SEC,
    });
    fractalAudio.playChime(1.22);

    const teardownLoopState = () => {
      canvasRef.current?.setLoopCaptureCallback(null);
      loopRecorderRef.current = null;
      exportGateRef.current.release('loop');
      setExportBusy(false);
      if (prevMotionBeforeLoopRef.current !== null) {
        setMotionMode(prevMotionBeforeLoopRef.current);
        prevMotionBeforeLoopRef.current = null;
      }
      setLoopRecording({
        active: false,
        elapsedSec: 0,
        durationSec: DEFAULT_LOOP_DURATION_SEC,
      });
    };

    const controller = startCanvasLoopRecording({
      canvas,
      mimeType: loopExportSupport.mimeType,
      durationSec: DEFAULT_LOOP_DURATION_SEC,
      filename,
      policy,
      onProgress: (elapsedSec, durationSec) => {
        setLoopRecording({active: true, elapsedSec, durationSec});
      },
      onComplete: ({notice}) => {
        teardownLoopState();
        if (notice) {
          showExportNotice(notice);
        }
      },
      onError: (message) => {
        teardownLoopState();
        showExportNotice(message);
      },
    });

    // Only attach frame tap if initialization succeeded (synchronous failure invokes onError immediately)
    if (exportGateRef.current.activeKind() === 'loop') {
      loopRecorderRef.current = controller;
      canvasRef.current?.setLoopCaptureCallback((srcCanvas) => {
        controller.pushFrame(srcCanvas);
      });
    }
  }, [
    loopRecording.active,
    capturedPostcard,
    loopExportSupport.supported,
    loopExportSupport.mimeType,
    buildShareDetails,
    realm.id,
    activeVistaId,
    motionMode,
    livingDrift,
    showExportNotice,
  ]);

  const handleGamepadAction = useCallback(
    (actions: GamepadButtonActions) => {
      if (mode === 'title') {
        if (actions.startOrPause || actions.confirm) {
          handleStartExplore();
        }
        return;
      }

      if (mode === 'paused') {
        if (actions.startOrPause || actions.confirm || actions.back) {
          setMode('playing');
        }
        return;
      }

      if (actions.startOrPause) {
        setMode('paused');
        return;
      }
      if (actions.nextRealm) {
        handleStepRealm(1);
      } else if (actions.prevRealm) {
        handleStepRealm(-1);
      }
      if (actions.toggleOrbit) {
        setMotionMode((prev) => cycleMotionMode(prev));
      }
      if (actions.toggleDock) {
        setDockCollapsed((prev) => !prev);
      }
      if (actions.resetCamera) {
        setActiveVistaId(null);
        setMotionMode('off');
        setCinemaFocus((prev) => ({...prev, locked: false}));
        canvasRef.current?.resetCamera(false);
      }
      if (actions.speedUp) {
        setParams((prev) => ({...prev, speed: clamp(prev.speed + 0.15, 0.4, 2.4)}));
      } else if (actions.speedDown) {
        setParams((prev) => ({...prev, speed: clamp(prev.speed - 0.15, 0.4, 2.4)}));
      }
      if (actions.nextPalette) {
        handleStepPalette(1);
      } else if (actions.prevPalette) {
        handleStepPalette(-1);
      }
    },
    [mode, handleStartExplore, handleStepRealm, handleStepPalette],
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (activeWing !== 'flight') return;
      if (isEditable(e.target)) return;

      if (mode === 'title') {
        if (e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          handleStartExplore();
        }
        return;
      }

      if (capturedPostcard) {
        return;
      }

      if (e.code === 'Escape') {
        e.preventDefault();
        if (loopRecording.active) {
          handleStopLoopRecording();
          return;
        }
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (galleryMode) {
          setGalleryMode(false);
          return;
        }
        if (!dockCollapsed && mode === 'playing') {
          setDockCollapsed(true);
          return;
        }
        setMode((prev) => (prev === 'paused' ? 'playing' : 'paused'));
        return;
      }

      if (!e.repeat && (e.key === '?' || (e.shiftKey && e.code === 'Slash'))) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.code === 'KeyP') {
        e.preventDefault();
        setMode((prev) => (prev === 'paused' ? 'playing' : 'paused'));
        return;
      }

      if (mode !== 'playing') return;

      // Collapse summoned drawer gently when user starts flying with WASD
      if (
        !dockCollapsed &&
        (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD')
      ) {
        setDockCollapsed(true);
      }

      if (!e.repeat && e.code === 'KeyG') {
        e.preventDefault();
        setGalleryMode((prev) => !prev);
        return;
      }

      if (!e.repeat && e.code === 'KeyF') {
        e.preventDefault();
        setFrameVisible((prev) => !prev);
        return;
      }

      if (!e.repeat && e.code === 'KeyK') {
        e.preventDefault();
        handleCapturePostcard();
        return;
      }

      if (!e.repeat && e.code === 'KeyL') {
        e.preventDefault();
        handleCopyShareLink();
        return;
      }

      if (!e.repeat && e.code === 'KeyH') {
        e.preventDefault();
        setGalleryMode(false);
        setDockCollapsed((prev) => !prev);
        return;
      }

      if (!e.repeat && e.code === 'KeyM') {
        e.preventDefault();
        setMuted((prev) => !prev);
        return;
      }

      if (!e.repeat && e.code === 'KeyO') {
        e.preventDefault();
        setMotionMode((prev) => cycleMotionMode(prev));
        fractalAudio.playChime(1.12);
        return;
      }

      // Cycle curated vistas forward with 'V' or backward with 'Shift+V'
      if (!e.repeat && (e.code === 'KeyV' || e.key === 'v' || e.key === 'V')) {
        e.preventDefault();
        handleCycleVista(e.shiftKey ? -1 : 1);
        return;
      }

      if (!e.repeat && e.code === 'KeyR') {
        e.preventDefault();
        setActiveVistaId(null);
        setMotionMode('off');
        setCinemaFocus((prev) => ({...prev, locked: false}));
        canvasRef.current?.resetCamera(false);
        return;
      }

      // Direct plate selection via keys 1-8
      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const plateIdx =
          e.code === 'Digit1'
            ? 0
            : e.code === 'Digit2'
              ? 1
              : e.code === 'Digit3'
                ? 2
                : e.code === 'Digit4'
                  ? 3
                  : e.code === 'Digit5'
                    ? 4
                    : e.code === 'Digit6'
                      ? 5
                      : e.code === 'Digit7'
                        ? 6
                        : e.code === 'Digit8'
                          ? 7
                          : -1;
        if (plateIdx >= 0 && FRACTAL_REALMS[plateIdx]) {
          e.preventDefault();
          handleSelectRealm(FRACTAL_REALMS[plateIdx].id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    activeWing,
    mode,
    loopRecording.active,
    shortcutsOpen,
    galleryMode,
    dockCollapsed,
    capturedPostcard,
    handleStartExplore,
    handleStopLoopRecording,
    handleCapturePostcard,
    handleCopyShareLink,
    handleSelectRealm,
    handleCycleVista,
  ]);

  if (activeWing === 'resonance') {
    return (
      <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#090b10] select-none">
        <Suspense
          fallback={
            <div className="flex h-full w-full items-center justify-center bg-[#090b10] text-xs font-mono-tabular text-[#8f9bb0]">
              Loading Resonance Wing…
            </div>
          }
        >
          <ResonanceWing onNavigateToFlight={() => navigateToWing('flight')} />
        </Suspense>
      </main>
    );
  }

  const autoQuiet = (isFlying || idleQuiet) && dockCollapsed && !galleryMode;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#090b10] select-none">
      {/* Persistent isolated WebGL2 raymarched 3D fractal viewport */}
      <FractalCanvas
        ref={canvasRef}
        realmId={realmId}
        initialPose={
          initialShared
            ? {
                pos: initialShared.pos,
                yaw: initialShared.yaw,
                pitch: initialShared.pitch,
                roll: initialShared.roll ?? 0,
              }
            : undefined
        }
        fov={fov}
        params={params}
        environment={environment}
        cinemaFocus={cinemaFocus}
        flightSettings={flightSettings}
        mode={capturedPostcard ? 'paused' : mode === 'title' && titleExiting ? 'playing' : mode}
        motionMode={motionMode}
        livingDrift={livingDrift}
        recordingLoop={loopRecording.active}
        onCancelMotion={handleCancelMotion}
        onTelemetry={handleTelemetry}
        onFocusPull={handleFocusPull}
        onFocusAutoRelease={handleClearFocus}
        onPoseSettled={syncShareHash}
        onProgressiveState={setProgressiveState}
        onGamepadStatus={setGamepad}
        onGamepadAction={handleGamepadAction}
        onTouchDetected={handleTouchDetected}
        onFlightActivityChange={handleFlightActivityChange}
      />

      {/* Exhibition Passe-Partout / Optical Viewfinder Frame */}
      {mode !== 'title' && !capturedPostcard && (
        <ExhibitionFrame visible={frameVisible && !galleryMode} accentHex={accentHex} />
      )}

      {/* Transient Optical Cinema Focus Reticle */}
      {mode === 'playing' && !capturedPostcard && (
        <FocusReticle pulse={focusReticle} accentHex={accentHex} />
      )}

      {/* Atmospheric Editorial Curtain on Realm Switch */}
      {mode === 'playing' && !capturedPostcard && <RealmCurtain curtain={realmCurtain} />}

      {/* Subtle camera shutter flash on postcard capture */}
      {shutterFlash && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-50 pointer-events-none bg-white/25 backdrop-blur-xs transition-opacity duration-150"
        />
      )}

      {/* Exhibition Title Plate */}
      {mode === 'title' && (
        <TitleOverlay
          realm={realm}
          accentHex={accentHex}
          exiting={titleExiting}
          gamepadConnected={gamepad.connected}
          touchMode={touchMode}
          onSelectRealm={handleSelectRealm}
          onStartExplore={handleStartExplore}
          onOpenResonance={() => navigateToWing('resonance')}
        />
      )}

      {/* Borderless Perimeter HUD, Touch Flight Pad & Whisper Control Dock */}
      {mode !== 'title' && (
        <>
          <HudChrome
            realm={realm}
            activeVistaId={activeVistaId}
            onCycleVista={() => handleCycleVista(1)}
            accentHex={accentHex}
            telemetry={telemetry}
            gamepad={gamepad}
            cinemaFocus={cinemaFocus}
            progressiveState={progressiveState}
            loopExportSupported={loopExportSupport.supported}
            loopRecording={loopRecording}
            exportBusy={exportBusy}
            linkCopied={linkCopied}
            muted={muted}
            hudVisible={hudVisible && !capturedPostcard}
            galleryMode={galleryMode}
            frameVisible={frameVisible}
            autoQuiet={autoQuiet}
            paused={mode === 'paused'}
            onClearFocus={handleClearFocus}
            onCopyShareLink={handleCopyShareLink}
            onExportFrame={handleExportFrame}
            onCapturePostcard={handleCapturePostcard}
            onStartLoopRecording={handleStartLoopRecording}
            onStopLoopRecording={handleStopLoopRecording}
            onToggleFrame={() => setFrameVisible((prev) => !prev)}
            onToggleGalleryMode={() => setGalleryMode((prev) => !prev)}
            onToggleMute={() => setMuted((prev) => !prev)}
            onResetCamera={() => {
              setActiveVistaId(null);
              setMotionMode('off');
              setCinemaFocus((prev) => ({...prev, locked: false}));
              canvasRef.current?.resetCamera(false);
            }}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            onOpenResonance={() => navigateToWing('resonance')}
            onTogglePause={() =>
              setMode((prev) => (prev === 'paused' ? 'playing' : 'paused'))
            }
            onReturnToTitle={handleReturnToTitle}
          />

          {/* Quiet transient export status / memory-pressure fallback notice */}
          {exportNotice && !capturedPostcard && (
            <div
              role="status"
              aria-live="polite"
              data-testid="export-status-notice"
              className="fixed top-16 left-1/2 -translate-x-1/2 z-40 max-w-[min(460px,calc(100vw-32px))] rounded-sm gallery-glass px-3.5 py-2 flex items-center gap-3 text-[11px] font-mono-tabular text-[#e8d5b8]"
            >
              <span className="leading-snug">{exportNotice}</span>
              <button
                type="button"
                aria-label="Dismiss export notice"
                onClick={() => setExportNotice(null)}
                className="text-[#9aa6bc] hover:text-white cursor-pointer shrink-0"
              >
                ×
              </button>
            </div>
          )}

          <TouchFlightOverlay
            visible={
              mode === 'playing' &&
              !capturedPostcard &&
              !galleryMode &&
              touchPadEnabled &&
              dockCollapsed
            }
            onChangeFlight={handleTouchFlight}
          />

          {mode === 'playing' && !capturedPostcard && (
            <ControlDock
              activeTab={dockTab}
              onSelectTab={(tab) => {
                setDockTab(tab);
                setHudVisible(true);
                setShowFocusWhisper(false);
              }}
              collapsed={dockCollapsed}
              onToggleCollapsed={() => {
                setDockCollapsed((prev) => !prev);
                setShowFocusWhisper(false);
              }}
              galleryMode={galleryMode}
              autoQuiet={autoQuiet}
              showFocusWhisper={showFocusWhisper}
              accentHex={accentHex}
              realm={realm}
              activeVistaId={activeVistaId}
              onSelectRealm={handleSelectRealm}
              onSelectVista={handleSelectVista}
              params={params}
              onChangeParams={setParams}
              onResetParams={() =>
                setParams((prev) => ({...realm.defaults, speed: prev.speed}))
              }
              environment={environment}
              onChangeEnvironment={setEnvironment}
              onResetEnvironment={() => setEnvironment(getInitialEnvironment(realmId))}
              cinemaFocus={cinemaFocus}
              onChangeCinemaFocus={setCinemaFocus}
              flightSettings={flightSettings}
              onChangeFlightSettings={setFlightSettings}
              onResetFlightSettings={() => {
                setFlightSettings({...DEFAULT_FLIGHT_SETTINGS});
                setParams((prev) => ({...prev, speed: realm.defaults.speed}));
              }}
              gamepad={gamepad}
              touchPadEnabled={touchPadEnabled}
              onToggleTouchPad={handleToggleTouchPad}
              frameVisible={frameVisible}
              onToggleFrame={() => setFrameVisible((prev) => !prev)}
              motionMode={motionMode}
              onChangeMotionMode={setMotionMode}
              livingDrift={livingDrift}
              onToggleLivingDrift={() => setLivingDrift((prev) => !prev)}
              exportScale={exportScale}
              exportBusy={exportBusy}
              onChangeExportScale={setExportScale}
              onExportFrame={handleExportFrame}
              loopExportSupported={loopExportSupport.supported}
              onStartLoopRecording={handleStartLoopRecording}
            />
          )}

          {capturedPostcard && (
            <PostcardModal
              sourceCanvas={capturedPostcard.canvas}
              metadata={capturedPostcard.metadata}
              accentHex={accentHex}
              initialStyle={capturedPostcard.initialStyle}
              requestedScale={exportScale}
              exportPolicy={capturedPostcard.policy}
              exportBusy={exportBusy}
              onChangeScale={handleChangeExportScale}
              presetId={capturedPostcard.presetId}
              vistaName={capturedPostcard.vistaName}
              shareHash={capturedPostcard.shareHash}
              shareUrl={capturedPostcard.shareUrl}
              linkCopied={linkCopied}
              onCopyShareLink={handleCopyShareLink}
              onClose={handleCloseExportModal}
            />
          )}

          <ShortcutsModal
            isOpen={shortcutsOpen && !capturedPostcard}
            onClose={() => setShortcutsOpen(false)}
            accentHex={accentHex}
            flightSettings={flightSettings}
            onChangeFlightSettings={setFlightSettings}
            flightSpeed={params.speed}
            onChangeFlightSpeed={(speed) => setParams((prev) => ({...prev, speed}))}
            gamepadConnected={gamepad.connected}
          />
        </>
      )}
    </main>
  );
}
