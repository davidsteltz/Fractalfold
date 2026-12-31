import {
  ArrowLeft,
  Camera,
  Cast,
  Eye,
  EyeOff,
  FileAudio,
  Film,
  HelpCircle,
  Maximize2,
  Mic,
  Minimize2,
  Music,
  Pause,
  Play,
  SlidersHorizontal,
  Square,
  Star,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  createExportConcurrencyGate,
  DEFAULT_LOOP_DURATION_SEC,
  detectLoopExportSupport,
  embedPngTextMetadata,
  releaseCanvasMemory,
} from '../fractal/export';
import {startCanvasLoopRecording, type LoopRecorderController} from '../fractal/loopRecorder';
import {isEmbeddedPreviewContext} from '../fractal/previewSafety';
import {AudioReactiveEngine} from './audioAnalyzer';
import {DEFAULT_LAYER_VISIBILITY, getVisualizerMotionProfile} from './motionConductor';
import {RESONANCE_PALETTES} from './palettes';
import {ResonanceCanvas, type ResonanceCanvasHandle} from './ResonanceCanvas';
import {
  RESONANCE_SHADERS,
  type AudioBands,
  type AudioInputMode,
  type AudioInputStatus,
  type LayerVisibility,
  type QualityTier,
  type ResonancePaletteId,
  type ResonanceShaderId,
} from './types';

interface ResonanceWingProps {
  onNavigateToFlight: () => void;
}

function formatAudioTime(seconds?: number): string {
  if (!seconds || !isFinite(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

const FEATURED_WHISPER_IDS: readonly ResonanceShaderId[] = [
  'mandelbrot-dive',
  'mizan',
  'quiet-hours',
  'luthiers-grain',
  'honmoon-arena',
  'mycelial-canopy',
  'schwarz-p-tunnel',
  'brass-astrolabe',
  'kaleido-torus',
];

const ORRERY_CHAMBER_IDS = new Set<ResonanceShaderId>([
  'mandelbox',
  'kifs-cathedral',
  'apollonian-spheres',
  'gyroid-tunnel',
  'schwarz-p-tunnel',
  'brass-astrolabe',
  'kaleido-torus',
  'mandelbrot-dive',
  'mycelial-canopy',
  'honmoon-arena',
  'luthiers-grain',
  'quiet-hours',
  'mizan',
]);

const PRESET_CURATED_PALETTES: Partial<Record<ResonanceShaderId, ResonancePaletteId>> = {
  'mycelial-canopy': 'mycelial-amber',
  'honmoon-arena': 'golden-honmoon',
  'luthiers-grain': 'hearth-spruce',
  'quiet-hours': 'vesperine-twilight',
  'mizan': 'abbasid-lapis-bronze',
};

function getPresetBadge(id: ResonanceShaderId): string {
  if (id === 'mizan') return '3D Dome';
  if (id === 'quiet-hours') return '3D Grove';
  if (id === 'luthiers-grain') return '2D Wood';
  if (id === 'honmoon-arena') return '2D Seal';
  if (id === 'mandelbrot-dive') return '2D + 3D DE';
  if (id === 'brass-astrolabe') return '3D Space';
  if (id === 'gyroid-tunnel' || id === 'schwarz-p-tunnel' || id === 'kaleido-torus') {
    return '3D Tunnel';
  }
  return '3D SDF';
}

export function ResonanceWing({onNavigateToFlight}: ResonanceWingProps) {
  const isEmbedded = useMemo(() => isEmbeddedPreviewContext(), []);
  const loopSupport = useMemo(() => detectLoopExportSupport(), []);

  const [shaderId, setShaderId] = useState<ResonanceShaderId>('mandelbrot-dive');
  const [paletteId, setPaletteId] = useState<ResonancePaletteId>('patina-alabaster');
  const [qualityTier, setQualityTier] = useState<QualityTier>(() =>
    isEmbeddedPreviewContext() ? 'light' : 'auto',
  );
  const [sensitivity, setSensitivity] = useState<number>(1.0);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });
  const [starfieldOverlay, setStarfieldOverlay] = useState<boolean>(false);
  const [layerVisibility, setLayerVisibility] = useState<LayerVisibility>(() => ({
    ...DEFAULT_LAYER_VISIBILITY,
  }));

  // Stay tucked away by default for clean gallery viewing (opened via Controls toggle or 'H')
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(true);
  const [galleryMode, setGalleryMode] = useState<boolean>(false);
  const [drmModalOpen, setDrmModalOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [idleQuiet, setIdleQuiet] = useState<boolean>(false);

  // Hardened Pass 6 export state (no per-frame updates; only state transitions)
  const [exportBusy, setExportBusy] = useState<boolean>(false);
  const [recordingLoop, setRecordingLoop] = useState<boolean>(false);
  const [loopElapsedSec, setLoopElapsedSec] = useState<number>(0);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const [audioStatus, setAudioStatus] = useState<AudioInputStatus>({
    mode: 'silent',
    active: true,
    error: null,
    fallbackActive: true,
  });

  const engineRef = useRef<AudioReactiveEngine | null>(null);
  const canvasHandleRef = useRef<ResonanceCanvasHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportGateRef = useRef(createExportConcurrencyGate());
  const loopRecorderRef = useRef<LoopRecorderController | null>(null);
  const revokeTimersRef = useRef<number[]>([]);
  const noticeTimerRef = useRef<number>(0);
  const userLockedPaletteRef = useRef<boolean>(false);
  const preAutoPaletteRef = useRef<ResonancePaletteId>('patina-alabaster');

  // Direct DOM meter refs (compositor-only scaleY/scaleX — zero React re-renders per frame)
  const bassBarRef = useRef<HTMLSpanElement | null>(null);
  const lowMidBarRef = useRef<HTMLSpanElement | null>(null);
  const highMidBarRef = useRef<HTMLSpanElement | null>(null);
  const highBarRef = useRef<HTMLSpanElement | null>(null);
  const micLevelBarRef = useRef<HTMLDivElement | null>(null);

  const activeShaderMeta = RESONANCE_SHADERS.find((s) => s.id === shaderId) ?? RESONANCE_SHADERS[0];
  const activeMotionProfile = getVisualizerMotionProfile(shaderId);
  const activePalette =
    RESONANCE_PALETTES.find((p) => p.id === paletteId) ?? RESONANCE_PALETTES[0];
  const accentHex = activePalette.accent;

  const orreryPresets = useMemo(
    () => RESONANCE_SHADERS.filter((s) => ORRERY_CHAMBER_IDS.has(s.id)),
    [],
  );
  const classicPresets = useMemo(
    () => RESONANCE_SHADERS.filter((s) => !ORRERY_CHAMBER_IDS.has(s.id)),
    [],
  );
  const featuredWhisperPresets = useMemo(
    () =>
      FEATURED_WHISPER_IDS.map((id) => RESONANCE_SHADERS.find((s) => s.id === id)).filter(
        (s): s is (typeof RESONANCE_SHADERS)[number] => Boolean(s),
      ),
    [],
  );
  const mineralPalettes = useMemo(
    () => RESONANCE_PALETTES.filter((p) => p.group === 'mineral'),
    [],
  );
  const studioPalettes = useMemo(
    () => RESONANCE_PALETTES.filter((p) => p.group === 'studio'),
    [],
  );

  const showExportNotice = useCallback((message: string) => {
    setExportNotice(message);
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setExportNotice(null);
      noticeTimerRef.current = 0;
    }, 4500);
  }, []);

  // Keep CSS --accent synchronized with the active mineral palette
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentHex);
  }, [accentHex]);

  // Initialize Web Audio analyzer (updated directly inside ResonanceCanvas RAF — zero React setState per frame)
  useEffect(() => {
    const engine = new AudioReactiveEngine({
      sensitivity,
      reducedMotion,
    });
    engineRef.current = engine;

    const unsubscribe = engine.onStatusChange((status) => {
      setAudioStatus({...status});
    });

    return () => {
      unsubscribe();
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  // Clean up any active recorder or pending Object URL revoke timers on unmount
  useEffect(() => {
    return () => {
      canvasHandleRef.current?.setLoopCaptureCallback(null);
      loopRecorderRef.current?.dispose();
      loopRecorderRef.current = null;
      exportGateRef.current.release();
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = 0;
      }
      for (const id of revokeTimersRef.current) {
        window.clearTimeout(id);
      }
      revokeTimersRef.current = [];
    };
  }, []);

  // Sync sensitivity and reduced motion dynamically
  useEffect(() => {
    engineRef.current?.setConfig({sensitivity, reducedMotion});
  }, [sensitivity, reducedMotion]);

  // Track Fullscreen API state
  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
    };
  }, []);

  // Resume AudioContext cleanly if browser suspended it (e.g. tab background/sleep) on next user gesture
  useEffect(() => {
    if (audioStatus.mode === 'silent') return;
    const onGesture = () => {
      engineRef.current?.resumeIfNeeded();
    };
    window.addEventListener('pointerdown', onGesture, {passive: true});
    window.addEventListener('touchstart', onGesture, {passive: true});
    window.addEventListener('keydown', onGesture, {passive: true});
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [audioStatus.mode]);

  // Auto-quiet HUD after 2.8s of stillness when drawer is closed; wakes smoothly on pointer, touch, or keypress
  useEffect(() => {
    if (!hudCollapsed || galleryMode || drmModalOpen || recordingLoop) {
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
  }, [hudCollapsed, galleryMode, drmModalOpen, recordingLoop]);

  const autoQuiet = idleQuiet && hudCollapsed && !galleryMode && !recordingLoop;

  // Fallback static zero bands (only used during initial ref setup before engine mounts)
  const fallbackBandsRef = useRef<AudioBands>({
    bass: 0.25,
    lowMid: 0.22,
    highMid: 0.2,
    mid: 0.21,
    high: 0.16,
    energy: 0.22,
    beat: 0,
    rawRms: 0.22,
  });

  const sampleBands = useCallback((timeSec: number): AudioBands => {
    return engineRef.current ? engineRef.current.update(timeSec) : fallbackBandsRef.current;
  }, []);

  const handleBandsFrame = useCallback((b: AudioBands) => {
    if (bassBarRef.current) {
      bassBarRef.current.style.transform = `scaleY(${Math.max(0.18, Math.min(1, b.bass))})`;
    }
    if (lowMidBarRef.current) {
      lowMidBarRef.current.style.transform = `scaleY(${Math.max(0.18, Math.min(1, b.lowMid))})`;
    }
    if (highMidBarRef.current) {
      highMidBarRef.current.style.transform = `scaleY(${Math.max(0.18, Math.min(1, b.highMid))})`;
    }
    if (highBarRef.current) {
      highBarRef.current.style.transform = `scaleY(${Math.max(0.18, Math.min(1, b.high))})`;
    }
    if (micLevelBarRef.current) {
      micLevelBarRef.current.style.transform = `scaleX(${Math.max(0.02, Math.min(1, b.rawRms * 1.4))})`;
    }
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleSelectShader = useCallback(
    (id: ResonanceShaderId) => {
      if (!userLockedPaletteRef.current && id !== shaderId) {
        const prevAuto = PRESET_CURATED_PALETTES[shaderId];
        const nextAuto = PRESET_CURATED_PALETTES[id];
        if (!prevAuto && nextAuto) {
          preAutoPaletteRef.current = paletteId;
          setPaletteId(nextAuto);
        } else if (nextAuto) {
          setPaletteId(nextAuto);
        } else if (prevAuto) {
          setPaletteId(preAutoPaletteRef.current);
        }
      }
      setShaderId(id);
    },
    [shaderId, paletteId],
  );

  const handleCycleShader = useCallback(
    (delta: number) => {
      const idx = RESONANCE_SHADERS.findIndex((s) => s.id === shaderId);
      const nextIdx = (idx + delta + RESONANCE_SHADERS.length) % RESONANCE_SHADERS.length;
      handleSelectShader(RESONANCE_SHADERS[nextIdx].id);
    },
    [shaderId, handleSelectShader],
  );

  const handleSelectPalette = useCallback((id: ResonancePaletteId) => {
    userLockedPaletteRef.current = true;
    setPaletteId(id);
  }, []);

  const handleCyclePalette = useCallback(() => {
    userLockedPaletteRef.current = true;
    setPaletteId((prev) => {
      const idx = RESONANCE_PALETTES.findIndex((p) => p.id === prev);
      return RESONANCE_PALETTES[(idx + 1) % RESONANCE_PALETTES.length].id;
    });
  }, []);

  const handleSwitchAudioMode = useCallback(async (mode: AudioInputMode) => {
    if (mode === 'file') {
      fileInputRef.current?.click();
      return;
    }
    await engineRef.current?.setMode(mode);
  }, []);

  const handleFileSelected = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      await engineRef.current?.setMode('file', file);
    }
    e.target.value = '';
  }, []);

  // Pass 6 memory-hardened lossless PNG export for Resonance Wing
  const handleExportPng = useCallback(() => {
    if (!exportGateRef.current.tryAcquire('frame')) return;
    setExportBusy(true);
    setExportNotice(null);

    const snap = canvasHandleRef.current?.captureFrame() ?? null;
    if (!snap) {
      exportGateRef.current.release('frame');
      setExportBusy(false);
      showExportNotice('Unable to capture frame under current memory or WebGL state.');
      return;
    }

    const w = snap.width;
    const h = snap.height;
    const filename = `fractalfold-resonance-${shaderId}-${paletteId}-${w}x${h}.png`;

    try {
      snap.toBlob(async (blob) => {
        // Immediately release temporary capture canvas backing store
        releaseCanvasMemory(snap);
        try {
          if (!blob) {
            showExportNotice('PNG encoding failed under current memory pressure.');
            return;
          }
          let finalBlob: Blob | null = blob;
          try {
            let rawBytes: Uint8Array | null = new Uint8Array(await blob.arrayBuffer());
            let taggedBytes: Uint8Array | null = embedPngTextMetadata(rawBytes, {
              Software: "Fractalfold — An Artisan's Orrery (Resonance Chamber)",
              Description: `${activeShaderMeta.name} · ${activePalette.name}`,
              Source: typeof window !== 'undefined' ? window.location.href : 'https://fractalfold.art',
            });
            rawBytes = null;
            finalBlob = new Blob([taggedBytes.buffer as ArrayBuffer], {type: 'image/png'});
            taggedBytes = null;
          } catch {
            finalBlob = blob;
          }

          const url = URL.createObjectURL(finalBlob);
          finalBlob = null;
          const link = document.createElement('a');
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();

          const timerId = window.setTimeout(() => {
            URL.revokeObjectURL(url);
            revokeTimersRef.current = revokeTimersRef.current.filter((id) => id !== timerId);
          }, 1000);
          revokeTimersRef.current.push(timerId);
          showExportNotice(`Saved ${w}×${h} PNG frame.`);
        } catch {
          showExportNotice('Unable to save PNG frame under current memory limits.');
        } finally {
          exportGateRef.current.release('frame');
          setExportBusy(false);
        }
      }, 'image/png');
    } catch {
      releaseCanvasMemory(snap);
      exportGateRef.current.release('frame');
      setExportBusy(false);
      showExportNotice('Unable to capture PNG frame.');
    }
  }, [shaderId, paletteId, activeShaderMeta.name, activePalette.name, showExportNotice]);

  // Pass 6 memory-hardened WebM loop export for Resonance Wing
  const handleToggleLoopRecording = useCallback(() => {
    if (recordingLoop) {
      loopRecorderRef.current?.stop();
      return;
    }
    if (!loopSupport.supported || !loopSupport.mimeType) {
      showExportNotice('WebM loop recording is not supported in this browser.');
      return;
    }
    if (!exportGateRef.current.tryAcquire('loop')) return;

    const liveCanvas = canvasHandleRef.current?.getCanvas();
    const policy = canvasHandleRef.current?.getLoopCapturePolicy();
    if (!liveCanvas || !policy) {
      exportGateRef.current.release('loop');
      showExportNotice('WebGL canvas is unavailable for recording.');
      return;
    }

    setExportBusy(true);
    setRecordingLoop(true);
    setLoopElapsedSec(0);
    setExportNotice(null);

    const filename = `fractalfold-resonance-${shaderId}-${paletteId}-${policy.width}x${policy.height}-loop.webm`;
    const cleanupLoopState = () => {
      canvasHandleRef.current?.setLoopCaptureCallback(null);
      loopRecorderRef.current = null;
      setRecordingLoop(false);
      setLoopElapsedSec(0);
      exportGateRef.current.release('loop');
      setExportBusy(false);
    };

    const controller = startCanvasLoopRecording({
      canvas: liveCanvas,
      mimeType: loopSupport.mimeType,
      durationSec: DEFAULT_LOOP_DURATION_SEC,
      filename,
      policy,
      onProgress: (elapsed) => {
        // Quantize to 0.5s increments so HUD readout stays calm with minimal re-renders
        setLoopElapsedSec((prev) => {
          const rounded = Math.round(elapsed * 2) / 2;
          return prev === rounded ? prev : rounded;
        });
      },
      onComplete: (result) => {
        cleanupLoopState();
        if (result.notice) {
          showExportNotice(result.notice);
        } else if (result.saved) {
          showExportNotice(`Saved ${policy.width}×${policy.height} WebM loop.`);
        }
      },
      onError: (msg) => {
        cleanupLoopState();
        showExportNotice(msg);
      },
    });

    if (exportGateRef.current.activeKind() === 'loop') {
      loopRecorderRef.current = controller;
      canvasHandleRef.current?.setLoopCaptureCallback((src) => controller.pushFrame(src));
    }
  }, [recordingLoop, loopSupport, shaderId, paletteId, showExportNotice]);

  // Ensure clean teardown when navigating back to Apeiron
  const handleNavigateBack = useCallback(() => {
    canvasHandleRef.current?.setLoopCaptureCallback(null);
    loopRecorderRef.current?.dispose();
    loopRecorderRef.current = null;
    exportGateRef.current.release();
    onNavigateToFlight();
  }, [onNavigateToFlight]);

  // Global keyboard shortcuts (1-9, 0, -, =, K, D, C, A, L, Q, Z geometries; [ ] step; P palette; S starfield; G gallery; H controls; F fullscreen; Esc; M; Space)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Escape') {
        if (drmModalOpen) {
          e.preventDefault();
          setDrmModalOpen(false);
          return;
        }
        if (galleryMode) {
          e.preventDefault();
          setGalleryMode(false);
          return;
        }
        if (document.fullscreenElement) {
          document.exitFullscreen?.().catch(() => {});
          return;
        }
        if (!hudCollapsed) {
          e.preventDefault();
          setHudCollapsed(true);
          return;
        }
        e.preventDefault();
        handleNavigateBack();
        return;
      }

      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const matchedShader = RESONANCE_SHADERS.find((s) => s.keyCode === e.code);
        if (matchedShader) {
          e.preventDefault();
          handleSelectShader(matchedShader.id);
          return;
        }
      }

      if (!e.repeat && e.code === 'BracketLeft') {
        e.preventDefault();
        handleCycleShader(-1);
        return;
      }

      if (!e.repeat && e.code === 'BracketRight') {
        e.preventDefault();
        handleCycleShader(1);
        return;
      }

      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyP') {
        e.preventDefault();
        handleCyclePalette();
        return;
      }

      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyS') {
        e.preventDefault();
        setStarfieldOverlay((prev) => !prev);
        return;
      }

      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && e.code === 'KeyG') {
        e.preventDefault();
        setGalleryMode((prev) => !prev);
        return;
      }

      if (!e.repeat && e.code === 'KeyH') {
        e.preventDefault();
        setGalleryMode(false);
        setHudCollapsed((prev) => !prev);
        return;
      }

      if (!e.repeat && e.code === 'KeyF') {
        e.preventDefault();
        handleToggleFullscreen();
        return;
      }

      if (!e.repeat && e.code === 'KeyM') {
        e.preventDefault();
        if (audioStatus.mode === 'file') {
          engineRef.current?.toggleMuteFileAudio();
        }
        return;
      }

      if (!e.repeat && e.code === 'Space' && audioStatus.mode === 'file') {
        e.preventDefault();
        if (audioStatus.paused) {
          engineRef.current?.playFileAudio();
        } else {
          engineRef.current?.pauseFileAudio();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    drmModalOpen,
    galleryMode,
    hudCollapsed,
    audioStatus,
    handleCyclePalette,
    handleCycleShader,
    handleSelectShader,
    handleToggleFullscreen,
    handleNavigateBack,
  ]);

  const isMobileUa =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isTabAudioSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getDisplayMedia) &&
    !isMobileUa;

  const sourceStatusLabel =
    audioStatus.mode === 'silent'
      ? 'Silent Drift · Autonomous'
      : audioStatus.mode === 'mic'
        ? audioStatus.active
          ? 'Microphone · Live acoustic'
          : 'Microphone · Awaiting permission'
        : audioStatus.mode === 'tab'
          ? audioStatus.active
            ? 'Tab / System Audio · Live'
            : 'Tab Audio · Connecting'
          : audioStatus.paused
            ? `${audioStatus.fileName ?? 'Local File'} · Paused`
            : `${audioStatus.fileName ?? 'Local File'} · Playing`;

  return (
    <div
      className="relative h-[100dvh] w-screen overflow-hidden bg-[#090b10] select-none text-[#e2e8f4]"
      data-testid="resonance-wing"
    >
      {/* Hidden audio file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a"
        className="hidden"
        aria-label="Select local audio file"
        onChange={handleFileSelected}
      />

      {/* Full-viewport WebGL2 shader canvas */}
      <div className="absolute inset-0 z-0">
        <ResonanceCanvas
          ref={canvasHandleRef}
          shaderId={shaderId}
          paletteId={paletteId}
          qualityTier={qualityTier}
          sampleBands={sampleBands}
          onBandsFrame={handleBandsFrame}
          sensitivity={sensitivity}
          reducedMotion={reducedMotion}
          starfieldOverlay={starfieldOverlay}
          layerVisibility={layerVisibility}
        />
      </div>

      {/* Whisper-soft top edge vignette */}
      {!galleryMode && (
        <div
          aria-hidden="true"
          className={`fixed inset-x-0 top-0 z-15 h-24 sm:h-28 pointer-events-none transition-opacity duration-700 ease-out ${
            autoQuiet ? 'opacity-25' : 'opacity-85'
          }`}
          style={{
            background:
              'linear-gradient(180deg, rgba(6, 8, 13, 0.52) 0%, rgba(6, 8, 13, 0.18) 55%, transparent 100%)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            maskImage:
              'linear-gradient(180deg, black 0%, rgba(0, 0, 0, 0.55) 50%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(180deg, black 0%, rgba(0, 0, 0, 0.55) 50%, transparent 100%)',
          }}
        />
      )}

      {/* Top Navigation & Borderless Editorial Status Header */}
      {!galleryMode && (
        <header
          className={`fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-4 sm:gap-8 pointer-events-none hud-text-shadow transition-opacity duration-700 ease-out ${
            autoQuiet
              ? 'opacity-40 hover:opacity-100 focus-within:opacity-100'
              : 'opacity-100'
          }`}
          style={{
            paddingTop: 'max(1.25rem, env(safe-area-inset-top))',
            paddingLeft: 'max(1.25rem, env(safe-area-inset-left))',
            paddingRight: 'max(1.25rem, env(safe-area-inset-right))',
          }}
        >
          {/* Left: Return to Apeiron & Resonance Title */}
          <div className="pointer-events-auto flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleNavigateBack}
              aria-label="Return to Apeiron 3D fractal flight"
              className="group flex items-center gap-1.5 py-1.5 pr-2 text-xs font-mono-tabular text-[#b8c4d9] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-1 focus-visible:outline-offset-3"
              style={{outlineColor: accentHex}}
            >
              <ArrowLeft
                className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-x-0.5"
                style={{color: accentHex}}
                aria-hidden="true"
              />
              <span>Apeiron</span>
            </button>

            <span aria-hidden="true" className="h-3.5 w-px bg-white/15 shrink-0" />

            <div className="flex items-baseline gap-2 min-w-0">
              <span className="font-editorial italic text-xl sm:text-[22px] font-medium text-[#f4f6fa] leading-none truncate">
                Resonance
              </span>
              <span className="hidden sm:inline text-[11px] font-mono-tabular text-[#8c98ad] tracking-[0.04em] truncate">
                · An Artisan&apos;s Orrery
              </span>
              {isEmbedded && (
                <span
                  data-testid="hud-preview-badge"
                  title="Studio embedded preview safety profile active (capped at 1.0 DPR & light raymarch steps)"
                  className="hidden sm:inline text-[10px] font-mono-tabular text-[#93a1b8] shrink-0"
                >
                  · Preview
                </span>
              )}
            </div>
          </div>

          {/* Center: Clean unboxed metadata + compositor-driven 4-band FFT spectrum */}
          <div
            className={`pointer-events-auto hidden md:flex items-center gap-3 text-xs font-mono-tabular text-[#b6c2d6] min-w-0 transition-opacity duration-700 ease-out ${
              autoQuiet ? 'opacity-35 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
            }`}
          >
            <span className="text-[#f4f6fa] font-medium whitespace-nowrap">
              {activeShaderMeta.name}
            </span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <span className="text-[#9eabc2] whitespace-nowrap">{activePalette.shortName}</span>
            <span aria-hidden="true" className="text-white/25">
              ·
            </span>
            <button
              type="button"
              onClick={() => setHudCollapsed(false)}
              title="Open audio input & visualizer controls (H)"
              className="truncate max-w-[210px] hover:text-white transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
              style={{outlineColor: accentHex}}
              data-testid="audio-source-status"
            >
              {sourceStatusLabel}
            </button>

            <div
              className="flex items-end gap-1 h-3.5 ml-1"
              aria-label="Live frequency band levels"
              title="Bass · Low-Mid · High-Mid · Treble"
            >
              <span
                ref={bassBarRef}
                className="w-1 h-full origin-bottom rounded-2xs"
                style={{
                  transform: 'scaleY(0.24)',
                  backgroundColor: accentHex,
                }}
              />
              <span
                ref={lowMidBarRef}
                className="w-1 h-full origin-bottom rounded-2xs"
                style={{
                  transform: 'scaleY(0.22)',
                  backgroundColor: activePalette.highlight,
                }}
              />
              <span
                ref={highMidBarRef}
                className="w-1 h-full origin-bottom rounded-2xs bg-[#b7c3d6]"
                style={{transform: 'scaleY(0.20)'}}
              />
              <span
                ref={highBarRef}
                className="w-1 h-full origin-bottom rounded-2xs bg-white/80"
                style={{transform: 'scaleY(0.18)'}}
              />
            </div>
          </div>

          {/* Right: Single utility strip */}
          <div
            className={`pointer-events-auto flex items-center gap-1 shrink-0 transition-opacity duration-700 ease-out ${
              autoQuiet ? 'opacity-35 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
            }`}
          >
            {recordingLoop && (
              <button
                type="button"
                onClick={handleToggleLoopRecording}
                className="flex items-center gap-1.5 px-2.5 py-1.5 mr-1 rounded-xs gallery-glass text-[11px] font-mono-tabular text-white hover:bg-white/12 transition-colors cursor-pointer whitespace-nowrap"
                title="Stop WebM loop recording"
              >
                <Square className="h-3 w-3" style={{color: accentHex}} aria-hidden="true" />
                <span>
                  {loopElapsedSec.toFixed(1)}s / {DEFAULT_LOOP_DURATION_SEC}s
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setStarfieldOverlay((prev) => !prev)}
              aria-pressed={starfieldOverlay}
              data-testid="toggle-starfield-overlay"
              className={`flex h-9 w-9 items-center justify-center rounded-sm transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2 ${
                starfieldOverlay
                  ? 'bg-white/12 text-white'
                  : 'text-[#dce3ef]/85 hover:text-white hover:bg-white/8'
              }`}
              style={{
                outlineColor: accentHex,
                color: starfieldOverlay ? accentHex : undefined,
              }}
              title={starfieldOverlay ? 'Starfield Overlay: On (S)' : 'Starfield Overlay: Off (S)'}
              aria-label="Toggle Starfield Overlay (S)"
            >
              <Star
                className="h-4 w-4"
                fill={starfieldOverlay ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => setDrmModalOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
              style={{outlineColor: accentHex}}
              title="Audio input & streaming DRM guide"
              aria-label="Audio input and streaming guide"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setGalleryMode(true)}
              aria-pressed={galleryMode}
              className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
              style={{outlineColor: accentHex}}
              title="Gallery Mode — hide controls (G)"
              aria-label="Enter Gallery Mode (G)"
            >
              <EyeOff className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-pressed={isFullscreen}
              className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
              style={{outlineColor: accentHex}}
              title={isFullscreen ? 'Exit Fullscreen (F)' : 'Fullscreen (F)'}
              aria-label={isFullscreen ? 'Exit Fullscreen (F)' : 'Enter Fullscreen (F)'}
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>
      )}

      {/* Quiet export status notice */}
      {exportNotice && !galleryMode && (
        <div
          role="status"
          data-testid="resonance-export-notice"
          className="fixed left-1/2 -translate-x-1/2 z-40 px-3.5 py-2 rounded-sm gallery-glass text-xs font-mono-tabular text-[#eef2f8] pointer-events-none whitespace-nowrap"
          style={{top: 'max(4.5rem, calc(env(safe-area-inset-top) + 3.5rem))'}}
        >
          {exportNotice}
        </div>
      )}

      {/* Gallery Mode hover-reveal exit button */}
      {galleryMode && (
        <div
          className="fixed inset-x-0 mx-auto w-fit z-30 opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-300"
          style={{bottom: 'max(1.25rem, env(safe-area-inset-bottom))'}}
        >
          <button
            type="button"
            onClick={() => setGalleryMode(false)}
            className="flex items-center gap-2 px-4 py-2 rounded-sm gallery-glass text-xs font-mono-tabular text-white cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
            style={{outlineColor: accentHex}}
          >
            <Eye className="h-3.5 w-3.5" style={{color: accentHex}} aria-hidden="true" />
            <span>Exit Gallery Mode (G)</span>
          </button>
        </div>
      )}

      {/* Whisper-soft bottom gradient scrim when drawer is closed */}
      {!galleryMode && hudCollapsed && (
        <div
          aria-hidden="true"
          className={`fixed inset-x-0 bottom-0 z-15 h-24 sm:h-28 pointer-events-none transition-opacity duration-700 ease-out ${
            autoQuiet ? 'opacity-25' : 'opacity-85'
          }`}
          style={{
            background:
              'linear-gradient(0deg, rgba(6, 8, 13, 0.62) 0%, rgba(6, 8, 13, 0.22) 52%, transparent 100%)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            maskImage:
              'linear-gradient(0deg, black 0%, rgba(0, 0, 0, 0.55) 50%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(0deg, black 0%, rgba(0, 0, 0, 0.55) 50%, transparent 100%)',
          }}
        />
      )}

      {/* Unobtrusive Side/Bottom-Anchored HUD Panel + Whisper Bar */}
      {!galleryMode && (
        <div
          className="fixed inset-x-0 z-30 pointer-events-none px-4 sm:px-7"
          style={{bottom: 'max(1rem, env(safe-area-inset-bottom))'}}
        >
          <div className="mx-auto flex flex-col items-center md:items-start max-w-[1380px]">
            {/* Collapsible Dark-Glass Controls Panel */}
            {!hudCollapsed && (
              <section
                id="resonance-controls-panel"
                aria-label="Resonance visualizer controls"
                className="pointer-events-auto mb-2.5 w-full max-w-[492px] rounded-md gallery-glass px-4 py-3.5 max-h-[70dvh] md:max-h-[calc(100dvh-8.5rem)] overflow-y-auto drawer-rise"
              >
                {/* Panel Header */}
                <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-2">
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="font-editorial italic text-lg text-[#f4f6fa] leading-none truncate">
                        {activeShaderMeta.name}
                      </span>
                      <span className="text-[10.5px] font-mono-tabular text-[#8995ab] whitespace-nowrap">
                        {activeShaderMeta.category}
                      </span>
                    </div>
                    <p
                      className="mt-0.5 text-[11px] font-mono-tabular truncate"
                      style={{color: accentHex}}
                    >
                      {activeShaderMeta.formula}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setHudCollapsed(true)}
                    aria-label="Collapse controls panel (H)"
                    title="Collapse controls (H)"
                    className="flex h-7 w-7 items-center justify-center rounded-sm text-[#9aa6bc] hover:text-white hover:bg-white/8 transition-colors cursor-pointer shrink-0 focus-visible:outline-1 focus-visible:outline-offset-2"
                    style={{outlineColor: accentHex}}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>

                <p className="mt-2 text-[11px] text-[#9aa6bc] leading-snug">
                  {activeShaderMeta.reactiveDescription}
                </p>

                {/* 1. Audio Input Modes */}
                <div className="mt-2.5 pt-2.5 border-t border-white/8">
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-mono-tabular text-[#8e9ab0]">
                      Audio Input
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#a6b4cc] truncate">
                      {audioStatus.fallbackActive ? 'Silent Drift Active' : 'Live Signal Active'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSwitchAudioMode('silent')}
                      aria-pressed={audioStatus.mode === 'silent'}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xs border text-left transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-1 ${
                        audioStatus.mode === 'silent'
                          ? 'bg-white/12 border-white/25 text-white'
                          : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white hover:bg-white/6'
                      }`}
                      style={{outlineColor: accentHex}}
                    >
                      <Music className="h-3.5 w-3.5 shrink-0" style={{color: accentHex}} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">Silent Drift</div>
                        <div className="text-[10px] text-[#8490a6] truncate">Autonomous Flow</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSwitchAudioMode('mic')}
                      aria-pressed={audioStatus.mode === 'mic'}
                      title="Browser prompts for microphone audio (processed locally, never uploaded)"
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xs border text-left transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-1 ${
                        audioStatus.mode === 'mic'
                          ? 'bg-white/12 border-white/25 text-white'
                          : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white hover:bg-white/6'
                      }`}
                      style={{outlineColor: accentHex}}
                    >
                      <Mic className="h-3.5 w-3.5 shrink-0" style={{color: accentHex}} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">Microphone</div>
                        <div className="text-[10px] text-[#8490a6] truncate">Room / Acoustic</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSwitchAudioMode('file')}
                      aria-pressed={audioStatus.mode === 'file'}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xs border text-left transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-1 ${
                        audioStatus.mode === 'file'
                          ? 'bg-white/12 border-white/25 text-white'
                          : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white hover:bg-white/6'
                      }`}
                      style={{outlineColor: accentHex}}
                    >
                      <FileAudio className="h-3.5 w-3.5 shrink-0" style={{color: accentHex}} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">Local File</div>
                        <div className="text-[10px] text-[#8490a6] truncate">MP3 / WAV / FLAC</div>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={!isTabAudioSupported}
                      onClick={() => handleSwitchAudioMode('tab')}
                      aria-pressed={audioStatus.mode === 'tab'}
                      title={
                        isTabAudioSupported
                          ? 'Capture audio from a desktop browser tab (video discarded immediately)'
                          : 'Unavailable on this browser — requires Desktop Chrome, Edge, or Brave'
                      }
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xs border text-left transition-colors focus-visible:outline-1 focus-visible:outline-offset-1 ${
                        !isTabAudioSupported
                          ? 'opacity-45 cursor-not-allowed bg-black/20 border-white/6 text-[#7d889c]'
                          : audioStatus.mode === 'tab'
                            ? 'bg-white/12 border-white/25 text-white cursor-pointer'
                            : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white hover:bg-white/6 cursor-pointer'
                      }`}
                      style={{outlineColor: accentHex}}
                    >
                      <Cast className="h-3.5 w-3.5 shrink-0" style={{color: accentHex}} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">Tab / System</div>
                        <div className="text-[10px] text-[#8490a6] truncate">
                          {isTabAudioSupported ? 'Desktop Chromium' : 'Unavailable here'}
                        </div>
                      </div>
                    </button>
                  </div>

                  {/* Live Microphone Level Bar (compositor scaleX) */}
                  {audioStatus.mode === 'mic' && (
                    <div className="mt-2.5 flex items-center gap-2.5 text-[11px] font-mono-tabular text-[#b2bfd4]">
                      <span>Input Level</span>
                      <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          ref={micLevelBarRef}
                          className="h-full w-full origin-left"
                          style={{
                            transform: 'scaleX(0.05)',
                            backgroundColor: accentHex,
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSwitchAudioMode('silent')}
                        className="text-[10.5px] text-[#9aa6bc] hover:text-white underline cursor-pointer"
                      >
                        Stop
                      </button>
                    </div>
                  )}

                  {/* Local Audio File Player Bar */}
                  {audioStatus.mode === 'file' && (
                    <div className="mt-2.5 flex items-center gap-2.5 p-2 rounded-xs bg-black/35 border border-white/8">
                      <button
                        type="button"
                        onClick={() => {
                          if (audioStatus.paused) {
                            engineRef.current?.playFileAudio();
                          } else {
                            engineRef.current?.pauseFileAudio();
                          }
                        }}
                        aria-label={audioStatus.paused ? 'Play audio (Space)' : 'Pause audio (Space)'}
                        className="flex h-7 w-7 items-center justify-center rounded-xs bg-white/10 hover:bg-white/20 text-white cursor-pointer shrink-0"
                      >
                        {audioStatus.paused ? (
                          <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-medium text-white truncate">
                            {audioStatus.fileName ?? 'Audio track'}
                          </span>
                          <span className="font-mono-tabular text-[#8995ab] shrink-0">
                            {formatAudioTime(audioStatus.currentTime)} /{' '}
                            {formatAudioTime(audioStatus.duration)}
                          </span>
                        </div>
                        {audioStatus.duration && audioStatus.duration > 0 ? (
                          <input
                            type="range"
                            aria-label="Seek audio position"
                            min={0}
                            max={audioStatus.duration}
                            step={0.1}
                            value={audioStatus.currentTime || 0}
                            onChange={(e) => engineRef.current?.seekFileAudio(Number(e.target.value))}
                            className="w-full fractal-slider h-1 mt-1"
                          />
                        ) : null}
                      </div>

                      <button
                        type="button"
                        onClick={() => engineRef.current?.toggleMuteFileAudio()}
                        aria-pressed={Boolean(audioStatus.muted)}
                        aria-label={audioStatus.muted ? 'Unmute audio' : 'Mute audio'}
                        className="flex h-7 w-7 items-center justify-center rounded-xs text-[#9aa6bc] hover:text-white cursor-pointer shrink-0"
                      >
                        {audioStatus.muted ? (
                          <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  )}

                  {audioStatus.error && (
                    <div
                      role="status"
                      className="mt-2 text-[11px] text-[#fca5a5] bg-red-950/35 border border-red-800/40 px-2.5 py-1.5 rounded-xs"
                    >
                      {audioStatus.error}
                    </div>
                  )}
                </div>

                {/* 2. Geometry Presets (New Orrery & Dive + Classic Fields) */}
                <div className="mt-2.5 pt-2.5 border-t border-white/8">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-mono-tabular text-[#8e9ab0]">
                      Orrery, Tunnels &amp; Infinite Dive
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#7a869c]">
                      Keys 7–=, Z, Q, L, A, C, K, D
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {orreryPresets.map((s) => {
                      const active = s.id === shaderId;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handleSelectShader(s.id)}
                          aria-pressed={active}
                          className={`flex flex-col items-start px-2.5 py-1.5 rounded-xs border text-left transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-1 ${
                            active
                              ? 'bg-white/12 border-white/30 text-white'
                              : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white hover:bg-white/6'
                          }`}
                          style={{outlineColor: accentHex}}
                        >
                          <div className="flex items-center justify-between w-full text-[10px] font-mono-tabular">
                            <span style={{color: accentHex}}>{s.keyNumber}</span>
                            <span className="opacity-65">{getPresetBadge(s.id)}</span>
                          </div>
                          <span className="mt-0.5 text-xs font-medium truncate w-full">
                            {s.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between mt-3 mb-1.5">
                    <span className="text-[11px] font-mono-tabular text-[#8e9ab0]">
                      Classic Acoustic Fields
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#7a869c]">
                      Keys 1–6
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {classicPresets.map((s) => {
                      const active = s.id === shaderId;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handleSelectShader(s.id)}
                          aria-pressed={active}
                          className={`flex flex-col items-start px-2.5 py-1.5 rounded-xs border text-left transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-1 ${
                            active
                              ? 'bg-white/12 border-white/30 text-white'
                              : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white hover:bg-white/6'
                          }`}
                          style={{outlineColor: accentHex}}
                        >
                          <div className="flex items-center justify-between w-full text-[10px] font-mono-tabular">
                            <span style={{color: accentHex}}>{s.keyNumber}</span>
                            <span className="opacity-60">
                              {s.category.startsWith('2D') ? '2D' : '3D'}
                            </span>
                          </div>
                          <span className="mt-0.5 text-xs font-medium truncate w-full">
                            {s.name}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Matte-Mineral Palettes (Independent from Geometry) */}
                <div className="mt-2.5 pt-2.5 border-t border-white/8">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-mono-tabular text-[#8e9ab0]">
                      Mineral Palette
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#7a869c]">
                      Key P
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {mineralPalettes.map((pal) => {
                      const active = pal.id === paletteId;
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          aria-pressed={active}
                          title={pal.subtitle}
                          onClick={() => handleSelectPalette(pal.id)}
                          className={`flex items-center gap-2 px-2.5 py-1.5 text-[11px] rounded-xs font-mono-tabular border text-left transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-1 ${
                            active
                              ? 'bg-white/12 border-white/30 text-white font-medium'
                              : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white hover:bg-white/6'
                          }`}
                          style={{outlineColor: accentHex}}
                        >
                          <span
                            aria-hidden="true"
                            className="inline-flex h-2.5 w-6 rounded-2xs overflow-hidden border border-white/20 shrink-0"
                          >
                            <span className="flex-1" style={{backgroundColor: pal.mid}} />
                            <span className="flex-1" style={{backgroundColor: pal.highlight}} />
                            <span className="flex-1" style={{backgroundColor: pal.accent}} />
                          </span>
                          <span className="truncate">{pal.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                    {studioPalettes.map((pal) => {
                      const active = pal.id === paletteId;
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          aria-pressed={active}
                          title={pal.name}
                          onClick={() => handleSelectPalette(pal.id)}
                          className={`flex items-center gap-1.5 px-2 py-1 text-[10.5px] rounded-xs font-mono-tabular border transition-colors cursor-pointer ${
                            active
                              ? 'bg-white/12 border-white/30 text-white font-medium'
                              : 'bg-black/25 border-white/8 text-[#8f9bb0] hover:text-white'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className="h-2 w-2 rounded-full border border-white/20"
                            style={{backgroundColor: pal.highlight}}
                          />
                          <span>{pal.shortName}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. Tuning: Sensitivity, Quality LOD, Export & Reduced Motion */}
                <div className="mt-2.5 pt-2.5 border-t border-white/8 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1">
                      <span className="flex items-center justify-between text-xs text-[#c7d0df]">
                        <span>Sensitivity</span>
                        <span className="font-mono-tabular" style={{color: accentHex}}>
                          {sensitivity.toFixed(2)}×
                        </span>
                      </span>
                      <input
                        type="range"
                        aria-label="Audio reactivity sensitivity"
                        min={0.25}
                        max={2.5}
                        step={0.05}
                        value={sensitivity}
                        onChange={(e) => setSensitivity(Number(e.target.value))}
                        className="fractal-slider w-full"
                      />
                    </label>

                    <div className="flex flex-col gap-1">
                      <span className="flex items-center justify-between text-xs text-[#c7d0df]">
                        <span>Quality</span>
                        <span className="font-mono-tabular text-[10.5px] text-[#8490a6]">
                          {isEmbedded && qualityTier === 'light'
                            ? 'Preview (Safe)'
                            : qualityTier === 'auto'
                              ? 'Adaptive'
                              : qualityTier === 'crisp'
                                ? 'Upper LOD'
                                : 'Battery Saver'}
                        </span>
                      </span>
                      <div
                        role="group"
                        aria-label="Rendering quality tier"
                        className="inline-flex rounded-xs border border-white/10 p-0.5 bg-black/25"
                      >
                        {(['auto', 'crisp', 'light'] as const).map((tier) => (
                          <button
                            key={tier}
                            type="button"
                            aria-pressed={qualityTier === tier}
                            onClick={() => setQualityTier(tier)}
                            className={`flex-1 py-1 text-[11px] font-mono-tabular rounded-2xs capitalize transition-colors cursor-pointer ${
                              qualityTier === tier
                                ? 'bg-white/16 text-white font-medium'
                                : 'text-[#8895ab] hover:text-white'
                            }`}
                          >
                            {tier}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Quiet 5-Layer Presence Row (curated defaults per preset; zero mixer clutter) */}
                  <div className="pt-2 border-t border-white/6">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-mono-tabular text-[#8e9ab0]">
                        Stage Layers
                      </span>
                      <span className="text-[10.5px] font-mono-tabular text-[#7a869c] capitalize">
                        {activeMotionProfile.mode} motion
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          {key: 'field', label: 'Field'},
                          {key: 'ribbons', label: 'Ribbons'},
                          {key: 'dust', label: 'Dust'},
                          {key: 'lighting', label: 'Light'},
                        ] as const
                      ).map((item) => {
                        const enabled = layerVisibility[item.key];
                        return (
                          <button
                            key={item.key}
                            type="button"
                            role="switch"
                            aria-checked={enabled}
                            onClick={() =>
                              setLayerVisibility((prev) => ({
                                ...prev,
                                [item.key]: !prev[item.key],
                              }))
                            }
                            className={`flex items-center justify-center gap-1.5 py-1 text-[11px] font-mono-tabular rounded-xs border transition-colors cursor-pointer ${
                              enabled
                                ? 'bg-white/10 border-white/22 text-[#eef2f8]'
                                : 'bg-black/20 border-white/6 text-[#738096] hover:text-[#a8b4c9]'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full transition-opacity"
                              style={{
                                backgroundColor: enabled ? accentHex : '#5a667a',
                                opacity: enabled ? 1 : 0.45,
                              }}
                            />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pass 6 Safe Export + Reduced Motion row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/6">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={exportBusy && !recordingLoop}
                        onClick={handleExportPng}
                        className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs border border-white/12 bg-black/25 text-[11px] font-mono-tabular text-[#d5deed] hover:text-white hover:bg-white/10 disabled:opacity-45 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Camera className="h-3.5 w-3.5" style={{color: accentHex}} aria-hidden="true" />
                        <span>Export Frame</span>
                      </button>

                      {loopSupport.supported && (
                        <button
                          type="button"
                          disabled={exportBusy && !recordingLoop}
                          onClick={handleToggleLoopRecording}
                          className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xs border text-[11px] font-mono-tabular transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 ${
                            recordingLoop
                              ? 'bg-white/14 border-white/30 text-white'
                              : 'bg-black/25 border-white/12 text-[#d5deed] hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {recordingLoop ? (
                            <>
                              <Square className="h-3 w-3" style={{color: accentHex}} aria-hidden="true" />
                              <span>Stop ({loopElapsedSec.toFixed(1)}s)</span>
                            </>
                          ) : (
                            <>
                              <Film className="h-3.5 w-3.5" style={{color: accentHex}} aria-hidden="true" />
                              <span>Record Loop</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={starfieldOverlay}
                        onClick={() => setStarfieldOverlay((prev) => !prev)}
                        className="py-1 text-[11px] font-mono-tabular transition-colors cursor-pointer whitespace-nowrap"
                        style={{color: starfieldOverlay ? '#f4f6fa' : '#9aa6bc'}}
                      >
                        Starfield ·{' '}
                        <span style={{color: starfieldOverlay ? accentHex : '#748096'}}>
                          {starfieldOverlay ? 'On' : 'Off'}
                        </span>
                      </button>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={reducedMotion}
                        onClick={() => setReducedMotion((prev) => !prev)}
                        className="py-1 text-[11px] font-mono-tabular transition-colors cursor-pointer whitespace-nowrap"
                        style={{color: reducedMotion ? '#f4f6fa' : '#9aa6bc'}}
                      >
                        Reduced Motion ·{' '}
                        <span style={{color: reducedMotion ? accentHex : '#748096'}}>
                          {reducedMotion ? 'On' : 'Off'}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Compact Frosted Bottom Whisper Bar */}
            <nav
              aria-label="Resonance quick switcher"
              className={`pointer-events-auto flex items-center gap-3 sm:gap-4 max-w-full rounded-md gallery-glass-bar px-3.5 sm:px-5 py-2 transition-opacity duration-700 ease-out ${
                autoQuiet
                  ? 'opacity-35 hover:opacity-100 focus-within:opacity-100'
                  : 'opacity-100'
              }`}
            >
              <button
                type="button"
                aria-expanded={!hudCollapsed}
                aria-controls="resonance-controls-panel"
                onClick={() => setHudCollapsed((prev) => !prev)}
                className="flex items-center gap-1.5 text-xs font-medium text-white hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
                style={{outlineColor: accentHex}}
              >
                <SlidersHorizontal
                  className="h-3.5 w-3.5 shrink-0"
                  style={{color: accentHex}}
                  aria-hidden="true"
                />
                <span>Controls</span>
              </button>

              <span aria-hidden="true" className="h-3.5 w-px bg-white/15 shrink-0" />

              {/* Compact prev/next stepper covering all 18 presets cleanly on every viewport */}
              <div className="flex items-center gap-2 text-xs font-mono-tabular min-w-0">
                <button
                  type="button"
                  onClick={() => handleCycleShader(-1)}
                  aria-label="Previous geometry preset"
                  title="Previous geometry ([)"
                  className="px-1.5 py-0.5 text-[#9aa6bc] hover:text-white cursor-pointer shrink-0"
                >
                  ‹
                </button>
                <span className="text-white font-medium truncate max-w-[175px] sm:max-w-[200px]">
                  {activeShaderMeta.index + 1}/{RESONANCE_SHADERS.length} · {activeShaderMeta.shortName}
                </span>
                <button
                  type="button"
                  onClick={() => handleCycleShader(1)}
                  aria-label="Next geometry preset"
                  title="Next geometry (])"
                  className="px-1.5 py-0.5 text-[#9aa6bc] hover:text-white cursor-pointer shrink-0"
                >
                  ›
                </button>
              </div>

              {/* Desktop quick-access buttons for featured Tunnels, Luthier, Canopy, Honmoon & Infinite Dive */}
              <span aria-hidden="true" className="hidden lg:inline-block h-3.5 w-px bg-white/15 shrink-0" />
              <div className="hidden lg:flex items-center gap-3 xl:gap-3.5 text-xs font-mono-tabular">
                {featuredWhisperPresets.map((s) => {
                  const active = s.id === shaderId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSelectShader(s.id)}
                      className={`relative py-0.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2 ${
                        active ? 'text-white font-medium' : 'text-[#9aa6bc] hover:text-white'
                      }`}
                      style={{outlineColor: accentHex}}
                    >
                      <span>{s.shortName}</span>
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-px transition-opacity duration-200"
                        style={{backgroundColor: accentHex, opacity: active ? 1 : 0}}
                      />
                    </button>
                  );
                })}
              </div>
            </nav>
          </div>
        </div>
      )}

      {/* DRM Reality & Audio Input Guide Modal */}
      {drmModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="drm-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
          style={{
            backgroundColor: 'rgba(6, 8, 13, 0.78)',
            backdropFilter: 'blur(14px)',
            WebkitBackdropFilter: 'blur(14px)',
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrmModalOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-md gallery-glass p-6 sm:p-7 max-h-[90dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <span
                  className="text-[11px] font-mono-tabular tracking-[0.06em]"
                  style={{color: accentHex}}
                >
                  Fractalfold · An Artisan&apos;s Orrery · Audio Guide
                </span>
                <h2 id="drm-modal-title" className="font-editorial italic text-2xl text-white">
                  Audio Input &amp; DRM Guide
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDrmModalOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-sm text-[#9aa6bc] hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                aria-label="Close guide"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 space-y-4 text-xs leading-relaxed text-[#c3cee0]">
              <div className="rounded-sm bg-white/4 border border-white/8 p-3.5">
                <h4 className="font-medium text-white text-[12.5px] mb-1">
                  Why direct native Spotify &amp; Apple Music streams are blocked
                </h4>
                <p className="text-[#98a6bd]">
                  Browser and OS DRM (Encrypted Media Extensions / Widevine) blocks web apps from
                  reading decoded audio buffers from protected streaming services. Resonance works
                  around this sandbox with three local Web Audio paths plus autonomous Silent Drift.
                </p>
              </div>

              <ol className="space-y-3">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono-tabular font-semibold" style={{color: accentHex}}>
                    1.
                  </span>
                  <div>
                    <strong className="text-white block">
                      Tab / System Audio (Desktop Chromium)
                    </strong>
                    <span className="text-[#8e9ab0]">
                      Open Spotify Web Player or Apple Music in Chrome, Edge, or Brave, pick Tab /
                      System Audio, and check &ldquo;Also share tab audio&rdquo;. Any video track is
                      immediately discarded so only audio enters the FFT analyzer.
                    </span>
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span className="font-mono-tabular font-semibold" style={{color: accentHex}}>
                    2.
                  </span>
                  <div>
                    <strong className="text-white block">Local Audio File</strong>
                    <span className="text-[#8e9ab0]">
                      Load any MP3, WAV, FLAC, or OGG file from your device for zero-compression
                      playback and 4-band spectrum analysis.
                    </span>
                  </div>
                </li>

                <li className="flex items-start gap-2.5">
                  <span className="font-mono-tabular font-semibold" style={{color: accentHex}}>
                    3.
                  </span>
                  <div>
                    <strong className="text-white block">Microphone / Ambient Acoustic</strong>
                    <span className="text-[#8e9ab0]">
                      Visualize speakers, acoustic instruments, or room ambiance directly through
                      your microphone (processed strictly on-device).
                    </span>
                  </div>
                </li>
              </ol>
            </div>

            <div className="mt-6 pt-3 border-t border-white/8 flex justify-end">
              <button
                type="button"
                onClick={() => setDrmModalOpen(false)}
                className="px-4 py-2 rounded-sm bg-white/10 hover:bg-white/15 text-white text-xs font-mono-tabular transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default ResonanceWing;
