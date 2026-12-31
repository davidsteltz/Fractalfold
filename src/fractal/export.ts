import {formatCoord} from './math';
import type {RealmId} from './realms';

export type ExportScaleChoice = 1 | 2;
export type ExportKind = 'frame' | 'postcard' | 'loop' | 'sidecar';

export const DEFAULT_LOOP_DURATION_SEC = 8;

export interface ExportPolicyInput {
  requestedScale: ExportScaleChoice;
  viewportWidth: number;
  viewportHeight: number;
  isEmbedded: boolean;
  isMobile: boolean;
  isSoftwareGl: boolean;
  maxTextureSize?: number;
  focusLocked?: boolean;
}

export interface ExportScalePolicy {
  requestedScale: ExportScaleChoice;
  effectiveScale: number;
  targetWidth: number;
  targetHeight: number;
  twoXAllowed: boolean;
  capped: boolean;
  reason: string | null;
  sampleCount: number;
}

export interface LoopCapturePolicyInput {
  sourceWidth: number;
  sourceHeight: number;
  isEmbedded: boolean;
  isMobile: boolean;
  isSoftwareGl: boolean;
}

export interface LoopCapturePolicy {
  width: number;
  height: number;
  fps: number;
  videoBitsPerSecond: number;
  timesliceMs: number;
  maxBytes: number;
  capped: boolean;
}

export interface ExportConcurrencyGate {
  isBusy: () => boolean;
  tryAcquire: (kind: 'frame' | 'loop') => boolean;
  release: (kind?: 'frame' | 'loop') => void;
  activeKind: () => 'frame' | 'loop' | null;
}

/**
 * Explicit upper bounds preventing 4K/5K HiDPI desktops and mobile tabs from exhausting
 * GPU VRAM or 2D canvas memory during on-demand PNG/WebM export.
 */
export const EXPORT_MEMORY_LIMITS = {
  desktopMaxLongEdge: 2560,
  desktopMaxPixels: 4_200_000, // Allows 2560x1440 (3.68 MP) cleanly while capping 4K/5K spikes
  mobileMaxLongEdge: 1600,
  mobileMaxPixels: 2_000_000,
  embeddedMaxLongEdge: 1920,
  embeddedMaxPixels: 2_300_000,
  softwareMaxLongEdge: 1280,
  softwareMaxPixels: 1_000_000,
  desktopCaptureDprCap: 2.0,
  mobileCaptureDprCap: 1.5,
  previewMaxLongEdge: 960,
} as const;

function snapEven(n: number, min = 160): number {
  const clamped = Math.max(min, Math.round(n));
  return clamped % 2 === 0 ? clamped : clamped - 1;
}

/**
 * Releases the backing store of a temporary 2D canvas immediately so GC reclaims pixel buffers.
 */
export function releaseCanvasMemory(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {
    // Ignore detached/locked canvas errors
  }
}

/**
 * Lightweight synchronous concurrency gate that prevents overlapping double-clicks
 * or simultaneous PNG and WebM exports.
 */
export function createExportConcurrencyGate(): ExportConcurrencyGate {
  let current: 'frame' | 'loop' | null = null;
  return {
    isBusy: () => current !== null,
    activeKind: () => current,
    tryAcquire: (kind) => {
      if (current !== null) return false;
      current = kind;
      return true;
    },
    release: (kind) => {
      if (!kind || current === kind) {
        current = null;
      }
    },
  };
}

/**
 * Resolves safe progressive-stillness export pixel dimensions and sample counts
 * across standalone desktop, mobile, software WebGL, and embedded iframe previews.
 */
export function resolveExportScalePolicy(input: ExportPolicyInput): ExportScalePolicy {
  const baseW = Math.max(320, Math.round(input.viewportWidth));
  const baseH = Math.max(180, Math.round(input.viewportHeight));
  const maxHardware = Math.max(1024, Math.round(input.maxTextureSize ?? 4096));

  const hardBlocked2x = input.isEmbedded || input.isSoftwareGl;
  const twoXAllowed = !hardBlocked2x;

  let maxLongEdge = Math.min(maxHardware, EXPORT_MEMORY_LIMITS.desktopMaxLongEdge);
  let maxPixels: number = EXPORT_MEMORY_LIMITS.desktopMaxPixels;
  if (input.isEmbedded) {
    maxLongEdge = Math.min(maxHardware, EXPORT_MEMORY_LIMITS.embeddedMaxLongEdge);
    maxPixels = EXPORT_MEMORY_LIMITS.embeddedMaxPixels;
  } else if (input.isSoftwareGl) {
    maxLongEdge = Math.min(maxHardware, EXPORT_MEMORY_LIMITS.softwareMaxLongEdge);
    maxPixels = EXPORT_MEMORY_LIMITS.softwareMaxPixels;
  } else if (input.isMobile) {
    maxLongEdge = Math.min(maxHardware, EXPORT_MEMORY_LIMITS.mobileMaxLongEdge);
    maxPixels = EXPORT_MEMORY_LIMITS.mobileMaxPixels;
  }

  const desiredScale = twoXAllowed ? input.requestedScale : 1;
  const rawW = baseW * desiredScale;
  const rawH = baseH * desiredScale;
  const rawLong = Math.max(rawW, rawH);
  const rawPixels = rawW * rawH;

  let downScale = 1.0;
  let cappedByBudget = false;
  if (rawLong > maxLongEdge) {
    downScale = Math.min(downScale, maxLongEdge / rawLong);
    cappedByBudget = true;
  }
  if (rawPixels * downScale * downScale > maxPixels) {
    downScale = Math.min(downScale, Math.sqrt(maxPixels / rawPixels));
    cappedByBudget = true;
  }

  const targetWidth = snapEven(rawW * downScale, 320);
  const targetHeight = snapEven(rawH * downScale, 180);
  const effectiveScale = Number((targetWidth / baseW).toFixed(2));

  let reason: string | null = null;
  let capped = false;
  if (input.isEmbedded) {
    capped = input.requestedScale > 1 || cappedByBudget;
    reason = 'Embedded preview caps export at 1× — open in a standalone tab for 2×';
  } else if (input.isSoftwareGl) {
    capped = input.requestedScale > 1 || cappedByBudget;
    reason = 'Software WebGL caps export at 1×';
  } else if (cappedByBudget) {
    capped = true;
    reason = input.isMobile
      ? `Mobile GPU caps export at ${maxLongEdge}px long edge`
      : `Capped cleanly at ${targetWidth}×${targetHeight} to protect tab memory`;
  }

  // Calibrated progressive-stillness sample budget for crisp lossless export
  let sampleCount = input.focusLocked ? 16 : 6;
  if (input.isSoftwareGl) {
    sampleCount = input.focusLocked ? 6 : 2;
  } else if (input.isEmbedded) {
    sampleCount = input.focusLocked ? 10 : 4;
  } else if (input.isMobile) {
    sampleCount = input.focusLocked ? 10 : 4;
  }

  return {
    requestedScale: input.requestedScale,
    effectiveScale,
    targetWidth,
    targetHeight,
    twoXAllowed,
    capped,
    reason,
    sampleCount,
  };
}

/**
 * Resolves bounded offscreen capture resolution, bitrate, timeslice, and byte cap
 * for MediaRecorder WebM loops so 4K/HiDPI desktops and mobile devices stay rock-solid.
 */
export function resolveLoopCapturePolicy(input: LoopCapturePolicyInput): LoopCapturePolicy {
  const srcW = Math.max(320, Math.round(input.sourceWidth));
  const srcH = Math.max(180, Math.round(input.sourceHeight));

  const maxLongEdge = input.isSoftwareGl
    ? 854
    : input.isMobile || input.isEmbedded
      ? 960
      : 1280;
  const maxPixels = input.isSoftwareGl
    ? 480_000
    : input.isMobile || input.isEmbedded
      ? 560_000
      : 921_600; // 1280x720

  const rawLong = Math.max(srcW, srcH);
  const rawPixels = srcW * srcH;
  let scale = 1.0;
  if (rawLong > maxLongEdge) {
    scale = Math.min(scale, maxLongEdge / rawLong);
  }
  if (rawPixels * scale * scale > maxPixels) {
    scale = Math.min(scale, Math.sqrt(maxPixels / rawPixels));
  }

  const width = snapEven(srcW * scale, 320);
  const height = snapEven(srcH * scale, 180);

  return {
    width,
    height,
    fps: input.isMobile || input.isSoftwareGl ? 24 : 30,
    videoBitsPerSecond: input.isMobile || input.isSoftwareGl ? 2_400_000 : 4_200_000,
    timesliceMs: 1000,
    maxBytes: input.isMobile || input.isEmbedded ? 24 * 1024 * 1024 : 48 * 1024 * 1024,
    capped: scale < 0.999,
  };
}

/**
 * Deterministic 8-char alphanumeric digest (FNV-1a 32-bit -> base36) of a canonical v: 2 hash.
 */
export function hashCoordinateDigest(shareHash: string): string {
  const clean = (shareHash || '').replace(/^#/, '').trim();
  if (!clean) return 'origin00';
  let h = 0x811c9dc5;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const unsigned = h >>> 0;
  return unsigned.toString(36).padStart(7, '0').slice(0, 8);
}

/**
 * Derives a clean, filename-safe preset or coordinate-hash stem.
 */
export function deriveCoordinateStem(options: {
  realmId: RealmId;
  presetId?: string | null;
  shareHash?: string | null;
}): string {
  const rawPreset = (options.presetId ?? '').trim().toLowerCase();
  if (rawPreset) {
    const slug = rawPreset
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    if (slug) return slug;
  }
  const digest = hashCoordinateDigest(options.shareHash ?? '');
  return `${options.realmId}-${digest}`;
}

export function buildExportFilename(options: {
  realmId: RealmId;
  presetId?: string | null;
  shareHash?: string | null;
  width: number;
  height: number;
  kind: ExportKind;
}): string {
  const stem = deriveCoordinateStem({
    realmId: options.realmId,
    presetId: options.presetId,
    shareHash: options.shareHash,
  });
  const w = Math.max(1, Math.round(options.width));
  const h = Math.max(1, Math.round(options.height));

  switch (options.kind) {
    case 'frame':
      return `fractalfold-${stem}-${w}x${h}.png`;
    case 'postcard':
      return `fractalfold-${stem}-${w}x${h}-plate.png`;
    case 'loop':
      return `fractalfold-${stem}-${w}x${h}-loop.webm`;
    case 'sidecar':
      return `fractalfold-${stem}-${w}x${h}.txt`;
  }
}

export function buildCoordinateSidecarNote(options: {
  plate?: string;
  realmName: string;
  vistaName?: string | null;
  formula: string;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  scaleLabel: string;
  shareUrl: string;
}): string {
  const platePart = options.plate ? `Plate ${options.plate} · ${options.realmName}` : options.realmName;
  const vistaPart = options.vistaName ? ` (${options.vistaName})` : '';
  return [
    "Fractalfold — An Artisan's Orrery",
    `Plate: ${platePart}${vistaPart}`,
    `Formula: ${options.formula}`,
    `Coordinates: X ${formatCoord(options.x)} · Y ${formatCoord(options.y)} · Z ${formatCoord(options.z)}`,
    `Resolution: ${Math.round(options.width)} × ${Math.round(options.height)} (${options.scaleLabel})`,
    `Canonical Coordinate Link: ${options.shareUrl}`,
    '',
  ].join('\n');
}

// --- Zero-dependency PNG tEXt metadata embedding & inspection ---

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function encodeLatin1(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[i] = code <= 0xff ? code : 0x3f;
  }
  return out;
}

function writeUint32BE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = (val >>> 24) & 0xff;
  buf[offset + 1] = (val >>> 16) & 0xff;
  buf[offset + 2] = (val >>> 8) & 0xff;
  buf[offset + 3] = val & 0xff;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) |
      (buf[offset + 1] << 16) |
      (buf[offset + 2] << 8) |
      buf[offset + 3]) >>>
    0
  );
}

function buildPngTextChunk(keyword: string, text: string): Uint8Array {
  const cleanKey = keyword.replace(/[^\x20-\x7e]/g, '').slice(0, 79) || 'Comment';
  const keyBytes = encodeLatin1(cleanKey);
  const textBytes = encodeLatin1(text);
  const dataLen = keyBytes.length + 1 + textBytes.length;

  const chunk = new Uint8Array(12 + dataLen);
  writeUint32BE(chunk, 0, dataLen);
  chunk[4] = 0x74; // 't'
  chunk[5] = 0x45; // 'E'
  chunk[6] = 0x58; // 'X'
  chunk[7] = 0x74; // 't'
  chunk.set(keyBytes, 8);
  chunk[8 + keyBytes.length] = 0;
  chunk.set(textBytes, 8 + keyBytes.length + 1);

  const crcValue = crc32(chunk.subarray(4, 8 + dataLen));
  writeUint32BE(chunk, 8 + dataLen, crcValue);
  return chunk;
}

function hasValidPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < 24) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

/**
 * Losslessly inserts standard PNG `tEXt` metadata chunks right before `IEND`
 * so exported frames carry the canonical v: 2 coordinate link inside the file.
 */
export function embedPngTextMetadata(
  pngBytes: Uint8Array,
  entries: Record<string, string>,
): Uint8Array {
  if (!hasValidPngSignature(pngBytes)) return pngBytes;

  const textChunks: Uint8Array[] = [];
  for (const [k, v] of Object.entries(entries)) {
    if (!k || !v) continue;
    textChunks.push(buildPngTextChunk(k, v));
  }
  if (textChunks.length === 0) return pngBytes;

  let offset = 8;
  let iendOffset = -1;
  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7],
    );
    const nextOffset = offset + 12 + length;
    if (nextOffset > pngBytes.length) return pngBytes;
    if (type === 'IEND') {
      iendOffset = offset;
      break;
    }
    offset = nextOffset;
  }

  if (iendOffset < 8) return pngBytes;

  const extraSize = textChunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(pngBytes.length + extraSize);
  out.set(pngBytes.subarray(0, iendOffset), 0);

  let writePtr = iendOffset;
  for (const chunk of textChunks) {
    out.set(chunk, writePtr);
    writePtr += chunk.length;
  }
  out.set(pngBytes.subarray(iendOffset), writePtr);
  return out;
}

/**
 * Reads `tEXt` metadata chunks from a PNG byte buffer (useful for verification & tests).
 */
export function readPngTextMetadata(pngBytes: Uint8Array): Record<string, string> {
  const result: Record<string, string> = {};
  if (!hasValidPngSignature(pngBytes)) return result;

  let offset = 8;
  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    const type = String.fromCharCode(
      pngBytes[offset + 4],
      pngBytes[offset + 5],
      pngBytes[offset + 6],
      pngBytes[offset + 7],
    );
    const nextOffset = offset + 12 + length;
    if (nextOffset > pngBytes.length) break;

    if (type === 'tEXt' && length > 1) {
      const data = pngBytes.subarray(offset + 8, offset + 8 + length);
      const nulIdx = data.indexOf(0);
      if (nulIdx > 0) {
        let key = '';
        for (let i = 0; i < nulIdx; i++) key += String.fromCharCode(data[i]);
        let val = '';
        for (let i = nulIdx + 1; i < data.length; i++) val += String.fromCharCode(data[i]);
        result[key] = val;
      }
    }
    if (type === 'IEND') break;
    offset = nextOffset;
  }

  return result;
}

export interface LoopExportSupport {
  supported: boolean;
  mimeType: string | null;
}

const PREFERRED_WEBM_MIMES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
] as const;

/**
 * Gracefully detects whether native canvas.captureStream() + WebM MediaRecorder
 * are supported in the current browser runtime.
 */
export function detectLoopExportSupport(): LoopExportSupport {
  if (typeof window === 'undefined' || typeof HTMLCanvasElement === 'undefined') {
    return {supported: false, mimeType: null};
  }
  const hasCaptureStream =
    typeof (HTMLCanvasElement.prototype as HTMLCanvasElement & {captureStream?: unknown})
      .captureStream === 'function';
  if (!hasCaptureStream || typeof MediaRecorder === 'undefined') {
    return {supported: false, mimeType: null};
  }

  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return {supported: true, mimeType: 'video/webm'};
  }

  for (const mime of PREFERRED_WEBM_MIMES) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return {supported: true, mimeType: mime};
      }
    } catch {
      // Continue checking fallbacks
    }
  }

  return {supported: false, mimeType: null};
}
