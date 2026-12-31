import {
  Camera,
  Check,
  Compass,
  Download,
  Eye,
  EyeOff,
  Film,
  Frame,
  Gamepad2,
  HelpCircle,
  Link2,
  Music,
  Pause,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {formatCoord} from '../fractal/math';
import {isEmbeddedPreviewContext} from '../fractal/previewSafety';
import type {CinemaFocusState} from '../fractal/progressive';
import type {FractalRealm} from '../fractal/realms';
import {getVistaById} from '../fractal/vistas';
import type {CameraTelemetry, GamepadConnectionInfo} from './FractalCanvas';

export interface LoopRecordingStatus {
  active: boolean;
  elapsedSec: number;
  durationSec: number;
}

interface HudChromeProps {
  realm: FractalRealm;
  activeVistaId?: string | null;
  onCycleVista?: () => void;
  accentHex: string;
  telemetry: CameraTelemetry;
  gamepad: GamepadConnectionInfo;
  cinemaFocus: CinemaFocusState;
  progressiveState?: {active: boolean; progress: number; converged: boolean};
  loopExportSupported?: boolean;
  loopRecording?: LoopRecordingStatus;
  exportBusy?: boolean;
  linkCopied: boolean;
  muted: boolean;
  hudVisible: boolean;
  galleryMode: boolean;
  frameVisible: boolean;
  autoQuiet: boolean;
  paused: boolean;
  onClearFocus: () => void;
  onCopyShareLink: () => void;
  onExportFrame: () => void;
  onCapturePostcard: () => void;
  onStartLoopRecording?: () => void;
  onStopLoopRecording?: () => void;
  onToggleFrame: () => void;
  onToggleGalleryMode: () => void;
  onToggleMute: () => void;
  onResetCamera: () => void;
  onOpenShortcuts: () => void;
  onOpenResonance?: () => void;
  onTogglePause: () => void;
  onReturnToTitle: () => void;
}

export function HudChrome({
  realm,
  activeVistaId,
  onCycleVista,
  accentHex,
  telemetry,
  gamepad,
  cinemaFocus,
  progressiveState,
  loopExportSupported = false,
  loopRecording,
  exportBusy = false,
  linkCopied,
  muted,
  hudVisible,
  galleryMode,
  frameVisible,
  autoQuiet,
  paused,
  onClearFocus,
  onCopyShareLink,
  onExportFrame,
  onCapturePostcard,
  onStartLoopRecording,
  onStopLoopRecording,
  onToggleFrame,
  onToggleGalleryMode,
  onToggleMute,
  onResetCamera,
  onOpenShortcuts,
  onOpenResonance,
  onTogglePause,
  onReturnToTitle,
}: HudChromeProps) {
  const isEmbedded = isEmbeddedPreviewContext();
  const isRecordingLoop = Boolean(loopRecording?.active);
  const showTopChrome = hudVisible && !paused && !isRecordingLoop;
  const activeVista = activeVistaId ? getVistaById(activeVistaId) : null;

  return (
    <>
      {/* Restrained translucent top vignette scrim for effortless optical readability */}
      {showTopChrome && !galleryMode && (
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

      {/* Borderless Perimeter HUD */}
      {showTopChrome && (
        <div
          className={`fixed inset-x-0 top-0 z-20 flex items-start justify-between gap-4 px-6 sm:px-9 pt-5 sm:pt-6 pointer-events-none transition-opacity duration-500 ${
            galleryMode ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* Top-Left Borderless Editorial Readout */}
          <div className="pointer-events-auto min-w-0 hud-text-shadow">
            <div className="flex items-baseline gap-2.5 min-w-0">
              <span
                className="font-editorial italic text-sm sm:text-[15px] tracking-[0.04em] shrink-0 transition-colors duration-700"
                style={{color: accentHex}}
              >
                {realm.plate}
              </span>
              <span className="font-editorial text-xl sm:text-[24px] font-medium text-[#f4f6fa] tracking-[-0.008em] leading-none truncate">
                {realm.name}
              </span>
              {activeVista && (
                <span className="hidden sm:inline font-editorial italic text-sm text-[#cbd6e8] tracking-[0.02em] shrink-0">
                  · {activeVista.name}
                </span>
              )}
              <span
                className={`hidden md:inline text-[11px] font-mono-tabular text-[#a2aec3] tracking-[0.015em] whitespace-nowrap shrink-0 transition-opacity ${
                  autoQuiet ? 'opacity-30 duration-700' : 'opacity-100 duration-200'
                }`}
              >
                {realm.formula}
              </span>
              <span
                className={`hidden xl:inline text-[10.5px] font-mono-tabular text-[#8c98ad] tracking-[0.06em] uppercase whitespace-nowrap shrink-0 transition-opacity ${
                  autoQuiet ? 'opacity-25 duration-700' : 'opacity-70 duration-200'
                }`}
              >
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
              {gamepad.connected && (
                <span
                  data-testid="hud-gamepad-indicator"
                  title={`Controller connected: ${gamepad.name}`}
                  aria-label={`Controller connected: ${gamepad.name}`}
                  className="inline-flex items-center gap-1 text-[11px] font-mono-tabular shrink-0"
                  style={{color: accentHex}}
                >
                  <Gamepad2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden lg:inline">Controller</span>
                </span>
              )}
            </div>

            <div
              className={`mt-1.5 hidden sm:flex items-center gap-2 text-[11px] font-mono-tabular tracking-[0.02em] text-[#b4bfd2] transition-all ${
                autoQuiet
                  ? 'opacity-0 pointer-events-none duration-700 ease-out'
                  : 'opacity-100 duration-200 ease-out'
              }`}
            >
              <span>
                {formatCoord(telemetry.x)}
                <span aria-hidden="true" className="mx-1.5 text-white/25">
                  ·
                </span>
                {formatCoord(telemetry.y)}
                <span aria-hidden="true" className="mx-1.5 text-white/25">
                  ·
                </span>
                {formatCoord(telemetry.z)}
              </span>

              {cinemaFocus.locked && (
                <>
                  <span aria-hidden="true" className="text-white/25">
                    /
                  </span>
                  <button
                    type="button"
                    data-testid="hud-focus-lock"
                    onClick={onClearFocus}
                    title="Release cinema focus back to auto"
                    className="inline-flex items-center gap-1 hover:text-white transition-colors duration-150 cursor-pointer whitespace-nowrap focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none rounded-2xs px-1"
                    style={{color: accentHex}}
                  >
                    <span>
                      f/{cinemaFocus.fStop.toFixed(1)} · {cinemaFocus.focusDist.toFixed(2)}m
                    </span>
                    <span aria-hidden="true" className="text-white/60 ml-0.5">
                      ×
                    </span>
                  </button>
                </>
              )}

              {/* Whisper-quiet settling indicator */}
              <div
                data-testid="hud-stillness-settle"
                aria-hidden={!progressiveState?.active}
                className={`inline-flex items-center gap-1.5 transition-opacity duration-700 ${
                  progressiveState?.active ? 'opacity-85' : 'opacity-0 pointer-events-none'
                }`}
                title="Resolving resting detail (progressive accumulation)"
              >
                <span aria-hidden="true" className="text-white/25">
                  ·
                </span>
                <span
                  className="h-1.5 w-1.5 rounded-full animate-pulse shrink-0"
                  style={{backgroundColor: accentHex}}
                />
                <div className="w-10 h-[1.5px] rounded-full bg-white/12 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-150"
                    style={{
                      width: `${Math.round((progressiveState?.progress ?? 0) * 100)}%`,
                      backgroundColor: accentHex,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Top-Right Single Borderless Utility Strip */}
          <div className="pointer-events-auto flex items-center gap-0.5 sm:gap-1 shrink-0">
            {/* Primary Action 1: Copy Link (always gently available in contemplation) */}
            <button
              type="button"
              tabIndex={0}
              data-testid="hud-share-link-btn"
              aria-label={
                linkCopied ? 'Coordinate link copied' : 'Copy shareable coordinate link (L)'
              }
              title={linkCopied ? 'Link copied' : 'Copy coordinate link (L)'}
              onClick={(e) => {
                e.currentTarget.blur();
                onCopyShareLink();
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none ${
                autoQuiet
                  ? 'opacity-40 hover:opacity-100 duration-700 ease-out'
                  : 'opacity-100 duration-200 ease-out'
              }`}
              style={linkCopied ? {color: accentHex} : undefined}
            >
              {linkCopied ? <Check className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
            </button>

            {/* Primary Action 2: Cycle Curated Vistas in one motion */}
            {onCycleVista && (
              <button
                type="button"
                tabIndex={0}
                data-testid="hud-cycle-vista-btn"
                aria-label="Cycle curated vistas (V)"
                title={
                  activeVista
                    ? `Vista: ${activeVista.name} (V to cycle)`
                    : 'Cycle curated vistas (V)'
                }
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCycleVista();
                }}
                className={`flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none ${
                  autoQuiet
                    ? 'opacity-40 hover:opacity-100 duration-700 ease-out'
                    : 'opacity-100 duration-200 ease-out'
                }`}
                style={activeVista ? {color: accentHex} : undefined}
              >
                <Compass className="h-4 w-4" />
              </button>
            )}

            {/* Primary Action 3: Resonance Wing in one motion */}
            {onOpenResonance && (
              <button
                type="button"
                tabIndex={0}
                data-testid="hud-resonance-btn"
                aria-label="Open Resonance audio visualizer wing"
                title="Resonance Wing — audio-reactive visualizer"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenResonance();
                }}
                className={`flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none ${
                  autoQuiet
                    ? 'opacity-40 hover:opacity-100 duration-700 ease-out'
                    : 'opacity-100 duration-200 ease-out'
                }`}
              >
                <Music className="h-4 w-4" />
              </button>
            )}

            {/* Primary Action 4: Gallery Mode */}
            <button
              type="button"
              tabIndex={0}
              data-testid="hud-gallery-toggle"
              aria-pressed={galleryMode}
              aria-label="Enter Gallery Mode (G)"
              title="Gallery Mode — hide all UI (G)"
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleGalleryMode();
              }}
              className={`flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/80 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none ${
                autoQuiet
                  ? 'opacity-35 hover:opacity-100 duration-700 ease-out'
                  : 'opacity-100 duration-200 ease-out'
              }`}
            >
              <EyeOff className="h-4 w-4" />
            </button>

            {/* Secondary Controls: Invisible during resting stillness, waking smoothly on motion/hover */}
            <div
              className={`flex items-center gap-0.5 sm:gap-1 transition-all ${
                autoQuiet
                  ? 'opacity-0 pointer-events-none hover:opacity-100 focus-within:opacity-100 hover:pointer-events-auto duration-700 ease-out'
                  : 'opacity-100 duration-200 ease-out'
              }`}
            >
              <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-white/15" />

              <button
                type="button"
                tabIndex={0}
                disabled={exportBusy}
                data-testid="hud-export-frame-btn"
                aria-label="Export lossless PNG frame"
                title="Export Frame (lossless PNG · 1× / 2×)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onExportFrame();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed"
                style={{color: accentHex}}
              >
                <Download className="h-4 w-4" />
              </button>

              {loopExportSupported && onStartLoopRecording && (
                <button
                  type="button"
                  tabIndex={0}
                  disabled={exportBusy && !isRecordingLoop}
                  data-testid="hud-record-loop-btn"
                  aria-label="Record seamless WebM loop"
                  title="Record 8s seamless loop (WebM)"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onStartLoopRecording();
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Film className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                tabIndex={0}
                disabled={exportBusy}
                aria-label="Capture archival postcard (K)"
                title="Archival Postcard (K)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onCapturePostcard();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Camera className="h-4 w-4" />
              </button>

              <button
                type="button"
                tabIndex={0}
                data-testid="hud-frame-toggle"
                aria-pressed={frameVisible}
                aria-label={frameVisible ? 'Hide viewfinder frame (F)' : 'Show viewfinder frame (F)'}
                title={frameVisible ? 'Hide viewfinder frame (F)' : 'Viewfinder frame (F)'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleFrame();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/80 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none"
                style={frameVisible ? {color: accentHex} : undefined}
              >
                <Frame className="h-4 w-4" />
              </button>

              <button
                type="button"
                tabIndex={0}
                aria-label={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
                title={muted ? 'Unmute audio (M)' : 'Mute audio (M)'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleMute();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none"
              >
                {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>

              <button
                type="button"
                tabIndex={0}
                aria-label="Reset camera position (R)"
                title="Reset camera position (R)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onResetCamera();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none"
              >
                <RotateCcw className="h-4 w-4" />
              </button>

              <button
                type="button"
                tabIndex={0}
                aria-label="Controls & shortcuts (?)"
                title="Controls & shortcuts (?)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onOpenShortcuts();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none"
              >
                <HelpCircle className="h-4 w-4" />
              </button>

              <button
                type="button"
                tabIndex={0}
                aria-label="Pause (Esc)"
                title="Pause (Esc)"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onTogglePause();
                }}
                className="flex h-9 w-9 items-center justify-center rounded-sm text-[#dce3ef]/85 hover:text-white hover:bg-white/8 hover:backdrop-blur-md transition-all cursor-pointer hud-text-shadow focus-visible:ring-1 focus-visible:ring-white/40 focus:outline-none"
              >
                <Pause className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Minimal quiet progress ring/bar while recording an autonomous loop */}
      {isRecordingLoop && loopRecording && (
        <div
          data-testid="loop-recording-indicator"
          className="fixed bottom-5 inset-x-0 mx-auto w-fit z-40 pointer-events-auto"
        >
          <div className="flex items-center gap-3 px-4 py-2 rounded-md gallery-glass-bar text-xs font-mono-tabular text-[#eef2f8]">
            <svg
              className="h-4 w-4 -rotate-90 shrink-0"
              viewBox="0 0 20 20"
              aria-hidden="true"
            >
              <circle
                cx="10"
                cy="10"
                r="7.5"
                fill="none"
                stroke="rgba(255, 255, 255, 0.16)"
                strokeWidth="2"
              />
              <circle
                cx="10"
                cy="10"
                r="7.5"
                fill="none"
                stroke={accentHex}
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 7.5}
                strokeDashoffset={
                  2 *
                  Math.PI *
                  7.5 *
                  (1 -
                    Math.min(
                      1,
                      Math.max(0, loopRecording.elapsedSec / Math.max(1, loopRecording.durationSec)),
                    ))
                }
              />
            </svg>
            <span className="whitespace-nowrap">
              Recording loop · {Math.min(Math.ceil(loopRecording.elapsedSec), loopRecording.durationSec)}s / {loopRecording.durationSec}s
            </span>
            {onStopLoopRecording && (
              <button
                type="button"
                data-testid="loop-recording-stop-btn"
                onClick={onStopLoopRecording}
                aria-label="Stop loop recording (Esc)"
                title="Stop and save loop (Esc)"
                className="flex items-center gap-1 pl-2 ml-1 border-l border-white/15 text-[#cbd5e1] hover:text-white cursor-pointer"
              >
                <Square className="h-3 w-3" style={{color: accentHex}} aria-hidden="true" />
                <span>Stop</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Subtle hover-reveal exit pill strictly in Gallery Mode */}
      {showTopChrome && galleryMode && (
        <div className="fixed bottom-4 inset-x-0 mx-auto w-fit z-30 opacity-0 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-300">
          <button
            type="button"
            data-testid="exit-gallery-btn"
            onClick={onToggleGalleryMode}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-sm text-xs font-mono-tabular tracking-[0.04em] text-[#e7ecf6] gallery-glass cursor-pointer whitespace-nowrap"
          >
            <Eye className="h-3.5 w-3.5" style={{color: accentHex}} aria-hidden="true" />
            <span>Exit Gallery Mode (G)</span>
          </button>
        </div>
      )}

      {/* Archival Museum Catalog Pause Plate */}
      {paused && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pause-modal-title"
          className="fixed inset-0 z-40 flex items-center justify-center p-4"
          style={{
            backgroundColor: 'rgba(6, 8, 13, 0.72)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
          }}
        >
          <div className="w-full max-w-md rounded-md gallery-glass p-7 sm:p-8">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <div
                  className="text-[11px] font-mono-tabular tracking-[0.08em] uppercase"
                  style={{color: accentHex}}
                >
                  Fractalfold · An Artisan&apos;s Orrery
                </div>
                <div className="text-[12px] font-mono-tabular tracking-[0.04em] text-[#9aa7bc] mt-0.5">
                  Plate {realm.plate} · {realm.name}
                </div>
                <h2
                  id="pause-modal-title"
                  className="mt-1.5 font-editorial italic text-4xl font-normal text-[#f4f6fa] leading-none"
                >
                  Paused
                </h2>
              </div>
              <span className="font-mono-tabular text-[11px] text-[#8d99ae]">
                {realm.formula}
              </span>
            </div>

            <dl className="mt-6 grid grid-cols-2 gap-y-3.5 gap-x-6 border-y border-white/10 py-4 text-xs">
              <div>
                <dt className="text-[10.5px] font-mono-tabular text-[#8490a6] tracking-[0.06em]">
                  Coordinates
                </dt>
                <dd className="mt-1 font-mono-tabular text-[#e2e8f2]">
                  {formatCoord(telemetry.x)} · {formatCoord(telemetry.y)} ·{' '}
                  {formatCoord(telemetry.z)}
                </dd>
              </div>
              <div>
                <dt className="text-[10.5px] font-mono-tabular text-[#8490a6] tracking-[0.06em]">
                  Optical Focus
                </dt>
                <dd className="mt-1 font-mono-tabular text-[#e2e8f2]">
                  {cinemaFocus.locked
                    ? `f/${cinemaFocus.fStop.toFixed(1)} · ${cinemaFocus.focusDist.toFixed(2)}m`
                    : 'Auto Focus'}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <button
                type="button"
                onClick={onTogglePause}
                className="flex-1 px-4 py-2.5 rounded-sm font-medium text-sm text-[#0b0e14] transition-opacity duration-150 hover:opacity-92 whitespace-nowrap cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2"
                style={{backgroundColor: accentHex, outlineColor: accentHex}}
              >
                Resume
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetCamera();
                  onTogglePause();
                }}
                className="px-4 py-2.5 rounded-sm bg-white/5 hover:bg-white/10 backdrop-blur-md text-[#edf0f5] border border-white/12 font-medium text-sm transition-all duration-150 whitespace-nowrap cursor-pointer"
              >
                Reset View
              </button>
              <button
                type="button"
                onClick={onReturnToTitle}
                className="px-4 py-2.5 rounded-sm bg-transparent hover:bg-white/6 hover:backdrop-blur-md text-[#b8c1d1] hover:text-white border border-white/10 font-medium text-sm transition-all duration-150 whitespace-nowrap cursor-pointer"
              >
                Title Screen
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
