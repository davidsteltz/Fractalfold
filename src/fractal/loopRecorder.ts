export interface LoopRecorderController {
  stop: () => void;
  dispose: () => void;
}

export interface StartLoopRecordingOptions {
  canvas: HTMLCanvasElement;
  mimeType: string;
  durationSec: number;
  filename: string;
  onProgress: (elapsedSec: number, durationSec: number) => void;
  onComplete: () => void;
  onError: (message: string) => void;
}

/**
 * Lightweight browser-native WebM loop recorder built on canvas.captureStream() + MediaRecorder.
 * Guarantees stream teardown, object URL revocation, and clean stop on completion or Escape.
 */
export function startCanvasLoopRecording(
  options: StartLoopRecordingOptions,
): LoopRecorderController {
  const {canvas, mimeType, durationSec, filename, onProgress, onComplete, onError} = options;

  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let tickTimer = 0;
  let finished = false;
  let discarded = false;
  const chunks: Blob[] = [];

  const cleanupMedia = () => {
    if (tickTimer) {
      window.clearInterval(tickTimer);
      tickTimer = 0;
    }
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      stream = null;
    }
  };

  try {
    const captureFn = (
      canvas as HTMLCanvasElement & {captureStream?: (fps?: number) => MediaStream}
    ).captureStream;
    if (typeof captureFn !== 'function') {
      throw new Error('Canvas stream capture is not supported in this browser.');
    }

    stream = captureFn.call(canvas, 30);

    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 6_500_000,
      });
    } catch {
      recorder = new MediaRecorder(stream, {mimeType});
    }

    recorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanupMedia();
      onError('Loop recording encountered a media encoder error.');
    };

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      cleanupMedia();

      if (!discarded && chunks.length > 0) {
        const blob = new Blob(chunks, {type: mimeType});
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 250);
      }
      chunks.length = 0;
      onComplete();
    };

    const startedAt = performance.now();
    recorder.start(250);
    onProgress(0, durationSec);

    tickTimer = window.setInterval(() => {
      const elapsedSec = (performance.now() - startedAt) / 1000;
      onProgress(Math.min(elapsedSec, durationSec), durationSec);
      if (elapsedSec >= durationSec && recorder && recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          // Ignore stop race conditions
        }
      }
    }, 100);
  } catch (err) {
    finished = true;
    cleanupMedia();
    onError(err instanceof Error ? err.message : 'Unable to start loop recording.');
  }

  return {
    stop: () => {
      if (finished) return;
      if (recorder && recorder.state === 'recording') {
        try {
          recorder.stop();
          return;
        } catch {
          // Fall through to cleanup
        }
      }
      finished = true;
      cleanupMedia();
      onComplete();
    },
    dispose: () => {
      discarded = true;
      if (recorder && recorder.state === 'recording') {
        try {
          recorder.stop();
          return;
        } catch {
          // Fall through to cleanup
        }
      }
      finished = true;
      cleanupMedia();
    },
  };
}
