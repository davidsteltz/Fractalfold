import {
  ArrowLeft,
  Cast,
  Eye,
  EyeOff,
  FileAudio,
  HelpCircle,
  Maximize2,
  Mic,
  Minimize2,
  Music,
  Pause,
  Play,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {AudioReactiveEngine} from './audioAnalyzer';
import {isEmbeddedPreviewContext} from '../fractal/previewSafety';
import {RESONANCE_PALETTES} from './palettes';
import {ResonanceCanvas, type ResonanceCanvasHandle} from './ResonanceCanvas';
import {
  RESONANCE_SHADERS,
  type AudioBands,
  type AudioInputMode,
  type AudioInputStatus,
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

export function ResonanceWing({onNavigateToFlight}: ResonanceWingProps) {
  const isEmbedded = useMemo(() => isEmbeddedPreviewContext(), []);
  const [shaderId, setShaderId] = useState<ResonanceShaderId>('chladni');
  const [paletteId, setPaletteId] = useState<ResonancePaletteId>('antique-gold');
  const [qualityTier, setQualityTier] = useState<QualityTier>(() =>
    isEmbeddedPreviewContext() ? 'light' : 'auto',
  );
  const [sensitivity, setSensitivity] = useState<number>(1.0);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  // Stay tucked away by default for clean gallery viewing (opened via Controls toggle or 'H')
  const [hudCollapsed, setHudCollapsed] = useState<boolean>(true);
  const [galleryMode, setGalleryMode] = useState<boolean>(false);
  const [drmModalOpen, setDrmModalOpen] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [idleQuiet, setIdleQuiet] = useState<boolean>(false);
  const [, setFps] = useState<number>(60);

  const [audioStatus, setAudioStatus] = useState<AudioInputStatus>({
    mode: 'silent',
    active: true,
    error: null,
    fallbackActive: true,
  });

  const [bands, setBands] = useState<AudioBands>({
    bass: 0,
    mid: 0,
    high: 0,
    energy: 0,
    beat: 0,
    rawRms: 0,
  });

  const engineRef = useRef<AudioReactiveEngine | null>(null);
  const canvasHandleRef = useRef<ResonanceCanvasHandle | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeShaderMeta = RESONANCE_SHADERS.find((s) => s.id === shaderId) ?? RESONANCE_SHADERS[0];
  const activePalette =
    RESONANCE_PALETTES.find((p) => p.id === paletteId) ?? RESONANCE_PALETTES[0];
  const accentHex = activePalette.highlight;

  // Keep CSS --accent synchronized with the active mineral palette
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', accentHex);
  }, [accentHex]);

  // Initialize Web Audio analyzer + silent drift loop
  useEffect(() => {
    const engine = new AudioReactiveEngine({
      sensitivity,
      reducedMotion,
    });
    engineRef.current = engine;

    const unsubscribe = engine.onStatusChange((status) => {
      setAudioStatus({...status});
    });

    let animId = 0;
    const updateLoop = (now: number) => {
      const currentBands = engine.update(now / 1000);
      setBands({...currentBands});
      animId = requestAnimationFrame(updateLoop);
    };
    animId = requestAnimationFrame(updateLoop);

    return () => {
      cancelAnimationFrame(animId);
      unsubscribe();
      engine.destroy();
      engineRef.current = null;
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

  // Auto-quiet HUD after 2.8s of stillness when drawer is closed; wakes smoothly on pointer, touch, or keypress
  useEffect(() => {
    if (!hudCollapsed || galleryMode || drmModalOpen) {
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
  }, [hudCollapsed, galleryMode, drmModalOpen]);

  const autoQuiet = idleQuiet && hudCollapsed && !galleryMode;

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const handleSelectShader = useCallback((id: ResonanceShaderId) => {
    setShaderId(id);
  }, []);

  const handleCycleShader = useCallback(
    (delta: number) => {
      const idx = RESONANCE_SHADERS.findIndex((s) => s.id === shaderId);
      const nextIdx = (idx + delta + RESONANCE_SHADERS.length) % RESONANCE_SHADERS.length;
      setShaderId(RESONANCE_SHADERS[nextIdx].id);
    },
    [shaderId],
  );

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

  // Global keyboard shortcuts (1-6 shaders, G gallery, H controls, F fullscreen, Esc close/exit, M mute)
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
        onNavigateToFlight();
        return;
      }

      if (!e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const keyMap: Record<string, ResonanceShaderId> = {
          Digit1: 'chladni',
          Digit2: 'apollonian',
          Digit3: 'nova',
          Digit4: 'mandelbulb',
          Digit5: 'menger',
          Digit6: 'kaliset',
        };
        if (keyMap[e.code]) {
          e.preventDefault();
          setShaderId(keyMap[e.code]);
          return;
        }
      }

      if (!e.repeat && e.code === 'KeyG') {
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
  }, [drmModalOpen, galleryMode, hudCollapsed, audioStatus, handleToggleFullscreen, onNavigateToFlight]);

  const isMobileUa =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const isTabAudioSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getDisplayMedia) &&
    !isMobileUa;

  const sourceStatusLabel =
    audioStatus.mode === 'silent'
      ? 'Silent Drift · LFO fallback'
      : audioStatus.mode === 'mic'
        ? audioStatus.active
          ? 'Microphone · Live acoustic'
          : 'Microphone · Awaiting permission'
        : audioStatus.mode === 'tab'
          ? audioStatus.active
            ? 'Tab / System Audio · Live'
            : 'Tab Audio · Connecting'
          : audioStatus.paused
            ? `${audioStatus.fileName ?? 'Local File'} · Paused (Silent Drift)`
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
          bands={bands}
          sensitivity={sensitivity}
          reducedMotion={reducedMotion}
          onFpsUpdate={setFps}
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
              onClick={onNavigateToFlight}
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
              <span className="hidden sm:inline text-[11px] font-mono-tabular text-[#8c98ad] tracking-[0.05em] uppercase truncate">
                · An Artisan&apos;s Orrery
              </span>
              {isEmbedded && (
                <span
                  data-testid="hud-preview-badge"
                  title="Studio embedded preview safety profile active (capped at 1.0 DPR & light raymarch steps)"
                  className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded-2xs text-[9.5px] font-mono-tabular uppercase tracking-[0.08em] text-[#93a1b8] bg-white/6 border border-white/8 shrink-0"
                >
                  Preview
                </span>
              )}
            </div>
          </div>

          {/* Center: Clean unboxed metadata + live FFT spectrum bars */}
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
            <button
              type="button"
              onClick={() => setHudCollapsed(false)}
              title="Open audio input & visualizer controls (H)"
              className="truncate max-w-[260px] hover:text-white transition-colors cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
              style={{outlineColor: accentHex}}
              data-testid="audio-source-status"
            >
              {sourceStatusLabel}
            </button>

            <div
              className="flex items-end gap-1 h-3.5 ml-1"
              aria-label="Live frequency band levels"
              title="Bass · Mid · High · Beat"
            >
              <span
                className="w-1 rounded-2xs transition-all duration-75"
                style={{
                  height: `${Math.max(18, bands.bass * 100)}%`,
                  backgroundColor: accentHex,
                }}
              />
              <span
                className="w-1 rounded-2xs transition-all duration-75 bg-[#cbd5e1]"
                style={{height: `${Math.max(18, bands.mid * 100)}%`}}
              />
              <span
                className="w-1 rounded-2xs transition-all duration-75 bg-[#94a3b8]"
                style={{height: `${Math.max(18, bands.high * 100)}%`}}
              />
              <span
                className="w-1 rounded-2xs transition-all duration-75 bg-white"
                style={{height: `${Math.max(18, bands.beat * 100)}%`}}
              />
            </div>
          </div>

          {/* Right: Single utility strip */}
          <div
            className={`pointer-events-auto flex items-center gap-1 shrink-0 transition-opacity duration-700 ease-out ${
              autoQuiet ? 'opacity-35 hover:opacity-100 focus-within:opacity-100' : 'opacity-100'
            }`}
          >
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

      {/* Whisper-soft bottom gradient scrim when drawer is closed so floating controls stay crisp */}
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
            {/* Collapsible Dark-Glass Controls Panel (docked left on desktop so center silhouette stays open) */}
            {!hudCollapsed && (
              <section
                id="resonance-controls-panel"
                aria-label="Resonance visualizer controls"
                className="pointer-events-auto mb-2.5 w-full max-w-[456px] rounded-md gallery-glass px-4 py-3.5 max-h-[68dvh] md:max-h-[calc(100dvh-8.5rem)] overflow-y-auto drawer-rise"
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
                      <span className="hidden sm:inline text-[10px] font-mono-tabular text-[#7a869c] tracking-[0.05em] uppercase">
                        · An Artisan&apos;s Orrery
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-mono-tabular truncate" style={{color: accentHex}}>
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
                        <div className="text-[10px] text-[#8490a6] truncate">Procedural LFO</div>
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
                        <div className="text-[10px] text-[#8490a6] truncate">Room / Ambient</div>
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

                  {/* Live Microphone Level Bar */}
                  {audioStatus.mode === 'mic' && (
                    <div className="mt-2.5 flex items-center gap-2.5 text-[11px] font-mono-tabular text-[#b2bfd4]">
                      <span>Input Level</span>
                      <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full transition-all duration-75"
                          style={{
                            width: `${Math.min(100, Math.round(bands.rawRms * 140))}%`,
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

                  {/* Error / Permission Notice */}
                  {audioStatus.error && (
                    <div
                      role="status"
                      className="mt-2 text-[11px] text-[#fca5a5] bg-red-950/35 border border-red-800/40 px-2.5 py-1.5 rounded-xs"
                    >
                      {audioStatus.error}
                    </div>
                  )}

                  {/* Compact Factual DRM Helper Note */}
                  <p className="mt-2 text-[10.5px] leading-snug text-[#8894aa]">
                    Direct native Spotify &amp; Apple Music streams are blocked by browser/OS DRM.
                    Use{' '}
                    <span className="text-[#cbd5e1]">
                      {isTabAudioSupported
                        ? 'Tab / System Audio'
                        : 'Tab Audio (desktop Chromium)'}
                    </span>
                    , a <span className="text-[#cbd5e1]">Local Audio File</span>, or{' '}
                    <span className="text-[#cbd5e1]">Microphone</span>.{' '}
                    <button
                      type="button"
                      onClick={() => setDrmModalOpen(true)}
                      className="underline decoration-white/25 hover:text-white cursor-pointer"
                      style={{color: accentHex}}
                    >
                      Details
                    </button>
                  </p>
                </div>

                {/* 2. Shader Lineup (1-6) */}
                <div className="mt-2.5 pt-2.5 border-t border-white/8">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-mono-tabular text-[#8e9ab0]">
                      Shader Field
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#7a869c]">
                      Keys 1–6
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {RESONANCE_SHADERS.map((s) => {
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

                {/* 3. Tuning: Sensitivity, Quality LOD & Reduced Motion */}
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

                  {/* Palette Strip & Reduced Motion */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/6">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {RESONANCE_PALETTES.map((pal) => {
                        const active = pal.id === paletteId;
                        return (
                          <button
                            key={pal.id}
                            type="button"
                            aria-pressed={active}
                            title={pal.name}
                            onClick={() => setPaletteId(pal.id)}
                            className={`flex items-center gap-1.5 px-2 py-1 text-[11px] rounded-xs font-mono-tabular border transition-colors cursor-pointer ${
                              active
                                ? 'bg-white/12 border-white/30 text-white font-medium'
                                : 'bg-black/25 border-white/8 text-[#9aa6bc] hover:text-white'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className="h-2 w-2 rounded-full border border-white/25"
                              style={{backgroundColor: pal.highlight}}
                            />
                            <span>{pal.name.split(' & ')[0]}</span>
                          </button>
                        );
                      })}
                    </div>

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
              </section>
            )}

            {/* Compact Frosted Bottom Whisper Bar */}
            <nav
              aria-label="Resonance quick switcher"
              className={`pointer-events-auto flex items-center gap-3 sm:gap-5 max-w-full rounded-md gallery-glass-bar px-3.5 sm:px-5 py-2 transition-opacity duration-700 ease-out ${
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

              {/* Mobile non-clipping prev/next shader stepper */}
              <div className="flex sm:hidden items-center gap-2 text-xs font-mono-tabular min-w-0">
                <button
                  type="button"
                  onClick={() => handleCycleShader(-1)}
                  aria-label="Previous shader"
                  className="px-1.5 py-0.5 text-[#9aa6bc] hover:text-white cursor-pointer shrink-0"
                >
                  ‹
                </button>
                <span className="text-white font-medium truncate max-w-[165px]">
                  {activeShaderMeta.keyNumber}/6 · {activeShaderMeta.name}
                </span>
                <button
                  type="button"
                  onClick={() => handleCycleShader(1)}
                  aria-label="Next shader"
                  className="px-1.5 py-0.5 text-[#9aa6bc] hover:text-white cursor-pointer shrink-0"
                >
                  ›
                </button>
              </div>

              {/* Desktop direct 1-6 shader strip */}
              <div className="hidden sm:flex items-center gap-3.5 text-xs font-mono-tabular">
                {RESONANCE_SHADERS.map((s) => {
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
                      <span>{s.name}</span>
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
                  around this sandbox with three local Web Audio paths plus Silent Drift.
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
                      playback and spectrum analysis.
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
