import {releaseCanvasMemory, type LoopCapturePolicy} from './export';

export interface LoopRecorderController {
  /** Copies a freshly drawn WebGL frame into the lazy offscreen capture canvas (no-op once stopped). */
  pushFrame: (sourceCanvas: HTMLCanvasElement) => void;
  stop: () => void;
  dispose: () => void;
}

export interface LoopRecorderResult {
  saved: boolean;
  notice: string | null;
}

export interface StartLoopRecordingOptions {
  /** Live WebGL canvas (used as fallback if offscreen capture canvas is unavailable). */
  canvas: HTMLCanvasElement;
  mimeType: string;
  durationSec: number;
  filename: string;
  policy: LoopCapturePolicy;
  onProgress: (elapsedSec: number, durationSec: number) => void;
  onComplete: (result: LoopRecorderResult) => void;
  onError: (message: string) => void;
}

interface RequestFrameVideoTrack extends MediaStreamTrack {
  requestFrame?: () => void;
}

/**
 * Memory-hardened browser-native WebM loop recorder built on a lazy, resolution-capped
 * offscreen 2D canvas + canvas.captureStream() + MediaRecorder:
 * - Allocates the capture canvas & MediaRecorder lazily on start (zero idle footprint)
 * - Captures hot WebGL frames via pushFrame() inside the live render pass (preserveDrawingBuffer stays false)
 * - Chunks output via reasonable timeslice intervals with a hard byte ceiling
 * - Clears blob chunks immediately on assembly, revokes Object URLs cleanly, stops all stream tracks,
 *   nulls recorder/stream references, and zeroes capture canvas dimensions on stop/cancel/error/dispose.
 */
export function startCanvasLoopRecording(
  options: StartLoopRecordingOptions,
): LoopRecorderController {
  const {canvas, mimeType, durationSec, filename, policy, onProgress, onComplete, onError} =
    options;

  let captureCanvas: HTMLCanvasElement | null = null;
  let captureCtx: CanvasRenderingContext2D | null = null;
  let stream: MediaStream | null = null;
  let videoTrack: RequestFrameVideoTrack | null = null;
  let recorder: MediaRecorder | null = null;
  let tickTimer = 0;
  let stopFailsafeTimer = 0;
  let revokeUrlTimer = 0;
  let pendingObjectUrl: string | null = null;
  let finished = false;
  let discarded = false;
  let stopping = false;
  let hitMemoryCap = false;
  let totalChunkBytes = 0;
  let lastPushMs = -Infinity;
  const minFrameIntervalMs = 1000 / Math.max(12, policy.fps);
  let chunks: Blob[] = [];

  const revokeActiveUrl = () => {
    if (revokeUrlTimer) {
      window.clearTimeout(revokeUrlTimer);
      revokeUrlTimer = 0;
    }
    if (pendingObjectUrl) {
      try {
        URL.revokeObjectURL(pendingObjectUrl);
      } catch {
        // Ignore already-revoked URLs
      }
      pendingObjectUrl = null;
    }
  };

  const cleanupResources = (keepPendingDownloadUrl = false) => {
    if (tickTimer) {
      window.clearInterval(tickTimer);
      tickTimer = 0;
    }
    if (stopFailsafeTimer) {
      window.clearTimeout(stopFailsafeTimer);
      stopFailsafeTimer = 0;
    }
    if (recorder) {
      try {
        recorder.ondataavailable = null;
        recorder.onerror = null;
        recorder.onstop = null;
      } catch {
        // Ignore detached recorder errors
      }
      recorder = null;
    }
    if (stream) {
      try {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // Ignore track stop errors
          }
        }
      } catch {
        // Ignore stream teardown errors
      }
      stream = null;
    }
    videoTrack = null;
    captureCtx = null;
    if (captureCanvas) {
      releaseCanvasMemory(captureCanvas);
      captureCanvas = null;
    }
    chunks = [];
    totalChunkBytes = 0;
    if (!keepPendingDownloadUrl) {
      revokeActiveUrl();
    }
  };

  const finalizeDownloadAndCleanup = () => {
    if (finished) return;
    finished = true;

    let saved = false;
    let notice: string | null = null;
    const capturedChunks = chunks;
    chunks = [];

    if (!discarded && capturedChunks.length > 0) {
      try {
        let blob: Blob | null = new Blob(capturedChunks, {type: mimeType});
        capturedChunks.length = 0;
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          // Drop blob reference immediately once Object URL is created
          blob = null;
          pendingObjectUrl = url;
          const link = document.createElement('a');
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          link.remove();
          saved = true;
          revokeUrlTimer = window.setTimeout(() => {
            revokeActiveUrl();
          }, 1000);
          if (hitMemoryCap) {
            notice = 'Loop saved early to stay within safe tab memory limits.';
          }
        }
      } catch {
        capturedChunks.length = 0;
        cleanupResources(false);
        onError('Unable to assemble WebM loop under current memory pressure.');
        return;
      }
    } else {
      capturedChunks.length = 0;
    }

    cleanupResources(saved);
    onComplete({saved, notice});
  };

  const requestRecorderStop = (discardOutput: boolean) => {
    if (finished) return;
    if (discardOutput) {
      discarded = true;
    }
    if (stopping) {
      if (discardOutput) {
        finished = true;
        cleanupResources(false);
      }
      return;
    }
    stopping = true;

    if (recorder && recorder.state === 'recording') {
      try {
        recorder.stop();
        // Failsafe: if browser drops onstop on background/error, guarantee cleanup
        stopFailsafeTimer = window.setTimeout(() => {
          if (!finished) {
            finalizeDownloadAndCleanup();
          }
        }, 1200);
        return;
      } catch {
        // Fall through to deterministic cleanup
      }
    }

    if (discardOutput) {
      finished = true;
      cleanupResources(false);
    } else {
      finalizeDownloadAndCleanup();
    }
  };

  try {
    // Lazily allocate a capped offscreen 2D capture canvas so 4K/HiDPI monitors never blow encoder memory
    const offscreen = document.createElement('canvas');
    offscreen.width = policy.width;
    offscreen.height = policy.height;
    const ctx = offscreen.getContext('2d', {alpha: false});

    let streamTarget: HTMLCanvasElement;
    if (ctx && typeof offscreen.captureStream === 'function') {
      captureCanvas = offscreen;
      captureCtx = ctx;
      // Seed initial frame safely from the live canvas if available
      try {
        ctx.drawImage(canvas, 0, 0, policy.width, policy.height);
      } catch {
        // First pushed render frame will populate immediately
      }
      streamTarget = offscreen;
    } else {
      releaseCanvasMemory(offscreen);
      streamTarget = canvas;
    }

    if (typeof streamTarget.captureStream !== 'function') {
      throw new Error('Canvas stream capture is not supported in this browser.');
    }

    // Use manual frame pacing (0 fps) when requestFrame() is available on our offscreen canvas,
    // otherwise cap captureStream rate to policy.fps.
    stream = streamTarget.captureStream(captureCanvas ? 0 : policy.fps);
    const firstVideoTrack = stream.getVideoTracks?.()[0] as RequestFrameVideoTrack | undefined;
    if (captureCanvas && firstVideoTrack && typeof firstVideoTrack.requestFrame === 'function') {
      videoTrack = firstVideoTrack;
      videoTrack.requestFrame?.();
    } else if (captureCanvas) {
      // Fallback to timed captureStream if requestFrame is unsupported in this browser
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      stream = streamTarget.captureStream(policy.fps);
    }

    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: policy.videoBitsPerSecond,
      });
    } catch {
      recorder = new MediaRecorder(stream, {mimeType});
    }

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (finished || discarded || !ev.data || ev.data.size <= 0) return;
      totalChunkBytes += ev.data.size;
      chunks.push(ev.data);
      if (totalChunkBytes >= policy.maxBytes && !stopping) {
        hitMemoryCap = true;
        requestRecorderStop(false);
      }
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanupResources(false);
      onError('Loop recording stopped due to a browser media encoder or memory error.');
    };

    recorder.onstop = () => {
      finalizeDownloadAndCleanup();
    };

    const startedAt = performance.now();
    recorder.start(policy.timesliceMs);
    onProgress(0, durationSec);

    tickTimer = window.setInterval(() => {
      if (finished || stopping) return;
      const elapsedSec = (performance.now() - startedAt) / 1000;
      onProgress(Math.min(elapsedSec, durationSec), durationSec);
      if (elapsedSec >= durationSec) {
        requestRecorderStop(false);
      }
    }, 100);
  } catch (err) {
    finished = true;
    cleanupResources(false);
    onError(
      err instanceof Error
        ? err.message
        : 'Unable to start WebM loop recording in this browser.',
    );
  }

  return {
    pushFrame: (sourceCanvas: HTMLCanvasElement) => {
      if (finished || stopping || discarded || !captureCtx || !captureCanvas) return;
      const now = performance.now();
      if (now - lastPushMs < minFrameIntervalMs * 0.85) return;
      lastPushMs = now;
      try {
        captureCtx.drawImage(sourceCanvas, 0, 0, captureCanvas.width, captureCanvas.height);
        videoTrack?.requestFrame?.();
      } catch {
        // If copying fails due to context loss or memory pressure, stop cleanly
        requestRecorderStop(false);
      }
    },
    stop: () => {
      requestRecorderStop(false);
    },
    dispose: () => {
      requestRecorderStop(true);
    },
  };
}
