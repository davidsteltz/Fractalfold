import {Check, Copy, Download, FileText, Link2, X} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {
  buildCoordinateSidecarNote,
  buildExportFilename,
  embedPngTextMetadata,
  EXPORT_MEMORY_LIMITS,
  releaseCanvasMemory,
  type ExportScaleChoice,
  type ExportScalePolicy,
} from '../fractal/export';
import {
  computePostcardLayout,
  renderPostcardCanvas,
  type PostcardMetadata,
  type PostcardStyle,
} from '../fractal/postcard';

interface PostcardModalProps {
  sourceCanvas: HTMLCanvasElement;
  metadata: PostcardMetadata;
  accentHex: string;
  initialStyle?: PostcardStyle;
  requestedScale: ExportScaleChoice;
  exportPolicy: ExportScalePolicy;
  exportBusy?: boolean;
  onChangeScale?: (scale: ExportScaleChoice) => void;
  presetId?: string | null;
  vistaName?: string | null;
  shareHash: string;
  shareUrl: string;
  linkCopied?: boolean;
  onCopyShareLink?: () => void;
  onClose: () => void;
}

export function PostcardModal({
  sourceCanvas,
  metadata,
  accentHex,
  initialStyle = 'clean',
  requestedScale,
  exportPolicy,
  exportBusy = false,
  onChangeScale,
  presetId,
  vistaName,
  shareHash,
  shareUrl,
  linkCopied = false,
  onCopyShareLink,
  onClose,
}: PostcardModalProps) {
  const [style, setStyle] = useState<PostcardStyle>(initialStyle);
  const [caption, setCaption] = useState('');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const exportingRef = useRef(false);
  const activeObjectUrlsRef = useRef<Set<string>>(new Set());
  const revokeTimersRef = useRef<Set<number>>(new Set());

  const outputLayout = useMemo(
    () => computePostcardLayout(sourceCanvas.width, sourceCanvas.height, style),
    [sourceCanvas, style],
  );

  // Render a lightweight, memory-capped preview Object URL (<= 960px long edge) so we never hold
  // a duplicate full-resolution canvas or multi-megabyte base64 data URI in JS heap while browsing.
  useEffect(() => {
    let cancelled = false;
    let downscaledSource: HTMLCanvasElement | null = null;
    let previewCanvas: HTMLCanvasElement | null = null;
    let createdUrl: string | null = null;

    const srcW = Math.max(1, sourceCanvas.width);
    const srcH = Math.max(1, sourceCanvas.height);
    const longEdge = Math.max(srcW, srcH);
    const maxPreview = EXPORT_MEMORY_LIMITS.previewMaxLongEdge;

    try {
      let inputCanvas: HTMLCanvasElement = sourceCanvas;
      if (longEdge > maxPreview) {
        const ratio = maxPreview / longEdge;
        downscaledSource = document.createElement('canvas');
        downscaledSource.width = Math.max(160, Math.round(srcW * ratio));
        downscaledSource.height = Math.max(90, Math.round(srcH * ratio));
        const dCtx = downscaledSource.getContext('2d', {alpha: false});
        if (dCtx) {
          dCtx.drawImage(sourceCanvas, 0, 0, downscaledSource.width, downscaledSource.height);
          inputCanvas = downscaledSource;
        }
      }

      previewCanvas = renderPostcardCanvas(inputCanvas, {...metadata, accentHex, caption}, style);
      releaseCanvasMemory(downscaledSource);
      downscaledSource = null;

      previewCanvas.toBlob(
        (blob) => {
          releaseCanvasMemory(previewCanvas);
          previewCanvas = null;
          if (cancelled || !blob) return;
          createdUrl = URL.createObjectURL(blob);
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return createdUrl;
          });
        },
        'image/jpeg',
        0.88,
      );
    } catch {
      releaseCanvasMemory(downscaledSource);
      releaseCanvasMemory(previewCanvas);
    }

    return () => {
      cancelled = true;
      releaseCanvasMemory(downscaledSource);
      releaseCanvasMemory(previewCanvas);
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [sourceCanvas, metadata, accentHex, caption, style]);

  // Revoke any pending download object URLs and timers on unmount
  useEffect(() => {
    const urls = activeObjectUrlsRef.current;
    const timers = revokeTimersRef.current;
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
      timers.clear();
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    activeObjectUrlsRef.current.add(url);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    const timerId = window.setTimeout(() => {
      revokeTimersRef.current.delete(timerId);
      URL.revokeObjectURL(url);
      activeObjectUrlsRef.current.delete(url);
    }, 1000);
    revokeTimersRef.current.add(timerId);
  };

  const handleDownload = () => {
    if (exportingRef.current || exportBusy) return;
    exportingRef.current = true;
    setExporting(true);
    setExportError(null);

    let exportCanvas: HTMLCanvasElement | null = null;
    try {
      // Allocate full-resolution composed canvas lazily only for the moment of encoding
      exportCanvas = renderPostcardCanvas(sourceCanvas, {...metadata, accentHex, caption}, style);
      const filename = buildExportFilename({
        realmId: metadata.realmId,
        presetId,
        shareHash,
        width: exportCanvas.width,
        height: exportCanvas.height,
        kind: style === 'clean' ? 'frame' : 'postcard',
      });

      const canvasForBlob = exportCanvas;
      exportCanvas = null;
      canvasForBlob.toBlob(async (rawBlob) => {
        // Release full-resolution offscreen canvas backing store immediately once PNG bytes exist
        releaseCanvasMemory(canvasForBlob);
        try {
          if (!rawBlob || rawBlob.size === 0) {
            setExportError('Unable to encode PNG under current browser memory limits — try 1× scale.');
            return;
          }
          let finalBlob: Blob | null = rawBlob;
          try {
            let rawBytes: Uint8Array | null = new Uint8Array(await rawBlob.arrayBuffer());
            const title = vistaName
              ? `${metadata.realmName} — ${vistaName}`
              : metadata.realmName;
            let taggedBytes: Uint8Array | null = embedPngTextMetadata(rawBytes, {
              Title: title,
              Software: "Fractalfold — An Artisan's Orrery",
              Comment: shareUrl,
            });
            rawBytes = null;
            finalBlob = new Blob([taggedBytes as BlobPart], {type: 'image/png'});
            taggedBytes = null;
          } catch {
            // Fall back cleanly to raw PNG blob if metadata injection hits memory pressure
            finalBlob = rawBlob;
          }
          if (finalBlob) {
            triggerBlobDownload(finalBlob, filename);
            finalBlob = null;
          }
        } catch {
          setExportError('PNG download failed due to browser memory limits — try 1× scale.');
        } finally {
          exportingRef.current = false;
          setExporting(false);
        }
      }, 'image/png');
    } catch {
      releaseCanvasMemory(exportCanvas);
      exportingRef.current = false;
      setExporting(false);
      setExportError('Unable to prepare PNG frame under current memory pressure — try 1× scale.');
    }
  };

  const handleDownloadSidecar = () => {
    const filename = buildExportFilename({
      realmId: metadata.realmId,
      presetId,
      shareHash,
      width: outputLayout.width,
      height: outputLayout.height,
      kind: 'sidecar',
    });
    const note = buildCoordinateSidecarNote({
      plate: metadata.plate,
      realmName: metadata.realmName,
      vistaName,
      formula: metadata.formula,
      x: metadata.x,
      y: metadata.y,
      z: metadata.z,
      width: outputLayout.width,
      height: outputLayout.height,
      scaleLabel: exportPolicy.effectiveScale > 1 ? `${exportPolicy.effectiveScale}×` : '1× Viewport',
      shareUrl,
    });
    triggerBlobDownload(new Blob([note], {type: 'text/plain;charset=utf-8'}), filename);
  };

  const canCopyImage =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard?.write) &&
    typeof ClipboardItem !== 'undefined';

  const handleCopyImage = () => {
    if (!canCopyImage || exportingRef.current || exportBusy) return;
    exportingRef.current = true;
    setExportError(null);
    let copyCanvas: HTMLCanvasElement | null = null;
    try {
      copyCanvas = renderPostcardCanvas(sourceCanvas, {...metadata, accentHex, caption}, style);
      const canvasForBlob = copyCanvas;
      copyCanvas = null;
      canvasForBlob.toBlob(async (blob) => {
        releaseCanvasMemory(canvasForBlob);
        try {
          if (!blob) return;
          await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1800);
        } catch {
          setExportError('Clipboard image copy is unavailable in this browser context.');
        } finally {
          exportingRef.current = false;
        }
      }, 'image/png');
    } catch {
      releaseCanvasMemory(copyCanvas);
      exportingRef.current = false;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="postcard-modal-title"
      data-testid="postcard-modal"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
      style={{
        backgroundColor: 'rgba(6, 8, 13, 0.78)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-md gallery-glass p-5 sm:p-6 my-auto">
        {/* Archival Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-white/10">
          <div className="flex items-baseline gap-3 min-w-0">
            <h2
              id="postcard-modal-title"
              className="font-editorial italic text-2xl sm:text-[28px] font-normal text-[#f4f6fa] leading-none truncate"
            >
              {style === 'clean' ? 'Export Frame' : 'Archival Print'}
            </h2>
            <span
              data-testid="export-resolution-readout"
              className="text-[11px] text-[#8f9bb0] font-mono-tabular hidden sm:inline"
            >
              · An Artisan&apos;s Orrery · {outputLayout.width} × {outputLayout.height} PNG
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:gap-4 shrink-0">
            {/* Export Scale Selector (1x Viewport / 2x High-Res) */}
            {onChangeScale && (
              <div
                role="group"
                aria-label="Export render scale"
                className="inline-flex items-center rounded-xs border border-white/10 bg-black/25 p-0.5 text-[11px] font-mono-tabular"
              >
                {([1, 2] as const).map((scaleVal) => {
                  const active = requestedScale === scaleVal;
                  const disabled = (scaleVal === 2 && !exportPolicy.twoXAllowed) || exporting || exportBusy;
                  return (
                    <button
                      key={scaleVal}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      title={
                        scaleVal === 2 && !exportPolicy.twoXAllowed
                          ? exportPolicy.reason ?? '2× unavailable in embedded preview'
                          : scaleVal === 1
                            ? 'Native viewport resolution'
                            : '2× progressive-stillness supersampled PNG'
                      }
                      onClick={() => onChangeScale(scaleVal)}
                      className={`px-2 py-0.5 rounded-2xs transition-colors ${
                        disabled
                          ? 'opacity-40 cursor-not-allowed text-[#7d889c]'
                          : active
                            ? 'bg-white/16 text-white font-medium cursor-pointer'
                            : 'text-[#8e9ab0] hover:text-white cursor-pointer'
                      }`}
                    >
                      {scaleVal === 1 ? '1×' : '2×'}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Clean Hairline Style Switcher */}
            <div
              role="group"
              aria-label="Postcard frame style"
              className="flex items-center gap-3"
            >
              {(
                [
                  ['clean', 'Full Bleed'],
                  ['postcard', 'Matte Plate'],
                ] as const
              ).map(([id, label]) => {
                const active = style === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStyle(id)}
                    className={`relative py-1 text-xs transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                      active ? 'text-[#f4f6fa] font-medium' : 'text-[#9aa6bc] hover:text-white'
                    }`}
                  >
                    <span>{label}</span>
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-px transition-opacity duration-200"
                      style={{backgroundColor: accentHex, opacity: active ? 0.95 : 0}}
                    />
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              aria-label="Close export preview"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-sm text-[#a5b0c4] hover:text-white hover:bg-white/8 hover:backdrop-blur-sm transition-all duration-150 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Embedded / GPU safety cap whisper notice */}
        {exportPolicy.reason && (
          <p
            data-testid="export-safety-notice"
            className="mt-2.5 text-[11px] font-mono-tabular text-[#8e9bb2]"
          >
            {exportPolicy.reason}
          </p>
        )}

        {/* Inline fallback error notice on memory pressure or encode failure */}
        {exportError && (
          <p
            role="status"
            data-testid="export-modal-error"
            className="mt-2 text-[11px] font-mono-tabular text-[#f0b47a]"
          >
            {exportError}
          </p>
        )}

        {/* Rendered Frame / Postcard Preview */}
        <div className="mt-3.5 flex items-center justify-center bg-[#06080d]/70 backdrop-blur-md p-2.5 sm:p-4 overflow-hidden min-h-[200px]">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={`Fractalfold export from ${metadata.realmName}`}
              data-testid="postcard-preview-image"
              className="max-h-[52vh] w-auto max-w-full object-contain shadow-2xl"
            />
          ) : (
            <span className="text-[11px] font-mono-tabular text-[#7f8ba1]">
              Preparing preview…
            </span>
          )}
        </div>

        {/* Optional Note & Export Actions */}
        <div className="mt-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3.5 border-t border-white/10">
          {style === 'postcard' ? (
            <input
              type="text"
              maxLength={64}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Inscribe an optional note…"
              aria-label="Optional postcard note"
              className="flex-1 min-w-0 bg-transparent border-b border-white/15 focus:border-white/45 px-1 py-2 text-xs sm:text-sm text-[#edf0f5] placeholder:text-[#6f7b91] focus:outline-none transition-colors duration-150"
            />
          ) : (
            <div className="text-[11px] font-mono-tabular text-[#8f9bb0] truncate">
              Lossless PNG with embedded canonical v2 coordinate link
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadSidecar}
              title="Download coordinate metadata note (.txt)"
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-sm bg-white/5 hover:bg-white/10 backdrop-blur-md text-[#cfd7e6] border border-white/12 font-medium text-xs transition-all duration-150 whitespace-nowrap cursor-pointer"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Note</span>
            </button>

            {onCopyShareLink && (
              <button
                type="button"
                onClick={onCopyShareLink}
                className="flex items-center gap-1.5 px-3 py-2 rounded-sm bg-white/5 hover:bg-white/10 backdrop-blur-md text-[#edf0f5] border border-white/12 font-medium text-xs transition-all duration-150 whitespace-nowrap cursor-pointer"
              >
                {linkCopied ? (
                  <>
                    <Check className="h-3.5 w-3.5" style={{color: accentHex}} aria-hidden="true" />
                    <span>Link Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Share Link</span>
                  </>
                )}
              </button>
            )}

            {canCopyImage && (
              <button
                type="button"
                disabled={exporting || exportBusy}
                onClick={handleCopyImage}
                className="flex items-center gap-1.5 px-3 py-2 rounded-sm bg-white/5 hover:bg-white/10 backdrop-blur-md text-[#edf0f5] border border-white/12 font-medium text-xs transition-all duration-150 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" style={{color: accentHex}} aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="download-png-btn"
              disabled={exporting || exportBusy}
              onClick={handleDownload}
              className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-sm text-[#0b0e14] font-semibold text-xs transition-opacity duration-150 hover:opacity-92 whitespace-nowrap cursor-pointer focus-visible:outline-1 focus-visible:outline-offset-2 disabled:opacity-60"
              style={{backgroundColor: accentHex, outlineColor: accentHex}}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{exporting ? 'Saving…' : 'Download PNG'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
