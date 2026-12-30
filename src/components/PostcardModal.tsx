import {Check, Copy, Download, FileText, Link2, X} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';
import {
  buildCoordinateSidecarNote,
  buildExportFilename,
  embedPngTextMetadata,
  type ExportScaleChoice,
  type ExportScalePolicy,
} from '../fractal/export';
import {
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
  const activeObjectUrlsRef = useRef<Set<string>>(new Set());

  const composedCanvas = useMemo(
    () =>
      renderPostcardCanvas(
        sourceCanvas,
        {...metadata, accentHex, caption},
        style,
      ),
    [sourceCanvas, metadata, accentHex, caption, style],
  );

  const previewUrl = useMemo(() => composedCanvas.toDataURL('image/png'), [composedCanvas]);

  // Dispose offscreen composed canvas buffers whenever re-rendered or unmounted
  useEffect(() => {
    return () => {
      composedCanvas.width = 0;
      composedCanvas.height = 0;
    };
  }, [composedCanvas]);

  // Revoke any pending download object URLs on unmount
  useEffect(() => {
    const urls = activeObjectUrlsRef.current;
    return () => {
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
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
      activeObjectUrlsRef.current.delete(url);
    }, 200);
  };

  const handleDownload = () => {
    if (exporting) return;
    setExporting(true);
    const filename = buildExportFilename({
      realmId: metadata.realmId,
      presetId,
      shareHash,
      width: composedCanvas.width,
      height: composedCanvas.height,
      kind: style === 'clean' ? 'frame' : 'postcard',
    });

    composedCanvas.toBlob(async (blob) => {
      try {
        if (!blob) {
          const link = document.createElement('a');
          link.href = previewUrl;
          link.download = filename;
          link.click();
          return;
        }
        let finalBlob = blob;
        try {
          const rawBytes = new Uint8Array(await blob.arrayBuffer());
          const title = vistaName
            ? `${metadata.realmName} — ${vistaName}`
            : metadata.realmName;
          const taggedBytes = embedPngTextMetadata(rawBytes, {
            Title: title,
            Software: "Fractalfold — An Artisan's Orrery",
            Comment: shareUrl,
          });
          finalBlob = new Blob([taggedBytes as BlobPart], {type: 'image/png'});
        } catch {
          // Fall back cleanly to raw PNG blob if metadata injection fails
        }
        triggerBlobDownload(finalBlob, filename);
      } finally {
        setExporting(false);
      }
    }, 'image/png');
  };

  const handleDownloadSidecar = () => {
    const filename = buildExportFilename({
      realmId: metadata.realmId,
      presetId,
      shareHash,
      width: composedCanvas.width,
      height: composedCanvas.height,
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
      width: composedCanvas.width,
      height: composedCanvas.height,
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
    if (!canCopyImage) return;
    composedCanvas.toBlob(async (blob) => {
      if (!blob) return;
      try {
        await navigator.clipboard.write([new ClipboardItem({'image/png': blob})]);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      } catch {
        // Ignore clipboard permission denials in restricted frames
      }
    }, 'image/png');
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
              · An Artisan&apos;s Orrery · {composedCanvas.width} × {composedCanvas.height} PNG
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
                  const disabled = scaleVal === 2 && !exportPolicy.twoXAllowed;
                  return (
                    <button
                      key={scaleVal}
                      type="button"
                      disabled={disabled}
                      aria-pressed={active}
                      title={
                        disabled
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

        {/* Rendered Frame / Postcard Preview */}
        <div className="mt-3.5 flex items-center justify-center bg-[#06080d]/70 backdrop-blur-md p-2.5 sm:p-4 overflow-hidden">
          <img
            src={previewUrl}
            alt={`Fractalfold export from ${metadata.realmName}`}
            data-testid="postcard-preview-image"
            className="max-h-[52vh] w-auto max-w-full object-contain shadow-2xl"
          />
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
                onClick={handleCopyImage}
                className="flex items-center gap-1.5 px-3 py-2 rounded-sm bg-white/5 hover:bg-white/10 backdrop-blur-md text-[#edf0f5] border border-white/12 font-medium text-xs transition-all duration-150 whitespace-nowrap cursor-pointer"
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
              disabled={exporting}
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
