import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCoordinateSidecarNote,
  buildExportFilename,
  createExportConcurrencyGate,
  deriveCoordinateStem,
  detectLoopExportSupport,
  embedPngTextMetadata,
  EXPORT_MEMORY_LIMITS,
  hashCoordinateDigest,
  readPngTextMetadata,
  releaseCanvasMemory,
  resolveExportScalePolicy,
  resolveLoopCapturePolicy,
} from './export';
import {startCanvasLoopRecording} from './loopRecorder';

function makeMinimalPng(): Uint8Array {
  // Minimal valid PNG signature + IHDR (13 bytes) + IEND (0 bytes)
  return new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10,
    0, 0, 0, 13, 73, 72, 68, 82,
    0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0,
    0x90, 0x77, 0x53, 0xde,
    0, 0, 0, 0, 73, 69, 78, 68,
    0xae, 0x42, 0x60, 0x82,
  ]);
}

test('resolveExportScalePolicy caps embedded iframe preview safely at 1x', () => {
  const policy = resolveExportScalePolicy({
    requestedScale: 2,
    viewportWidth: 1440,
    viewportHeight: 900,
    isEmbedded: true,
    isMobile: false,
    isSoftwareGl: false,
    maxTextureSize: 8192,
    focusLocked: true,
  });

  assert.equal(policy.twoXAllowed, false);
  assert.equal(policy.effectiveScale, 1);
  assert.equal(policy.targetWidth, 1440);
  assert.equal(policy.targetHeight, 900);
  assert.equal(policy.capped, true);
  assert.match(policy.reason ?? '', /standalone tab/i);
});

test('resolveExportScalePolicy enables 2x on desktop standalone and caps safely on mobile', () => {
  const desktop = resolveExportScalePolicy({
    requestedScale: 2,
    viewportWidth: 1280,
    viewportHeight: 720,
    isEmbedded: false,
    isMobile: false,
    isSoftwareGl: false,
    maxTextureSize: 8192,
    focusLocked: false,
  });
  assert.equal(desktop.twoXAllowed, true);
  assert.equal(desktop.effectiveScale, 2);
  assert.equal(desktop.targetWidth, 2560);
  assert.equal(desktop.targetHeight, 1440);
  assert.equal(desktop.capped, false);

  const mobile = resolveExportScalePolicy({
    requestedScale: 2,
    viewportWidth: 780,
    viewportHeight: 1688,
    isEmbedded: false,
    isMobile: true,
    isSoftwareGl: false,
    maxTextureSize: 4096,
    focusLocked: false,
  });
  assert.equal(mobile.twoXAllowed, true);
  assert.equal(mobile.capped, true);
  assert.ok(Math.max(mobile.targetWidth, mobile.targetHeight) <= EXPORT_MEMORY_LIMITS.mobileMaxLongEdge);
  assert.ok(mobile.targetWidth * mobile.targetHeight <= EXPORT_MEMORY_LIMITS.mobileMaxPixels);
  assert.equal(mobile.targetWidth % 2, 0);
  assert.equal(mobile.targetHeight % 2, 0);
});

test('resolveExportScalePolicy caps 4K/5K desktop monitors to protect tab memory', () => {
  const uhd1x = resolveExportScalePolicy({
    requestedScale: 1,
    viewportWidth: 3840,
    viewportHeight: 2160,
    isEmbedded: false,
    isMobile: false,
    isSoftwareGl: false,
    maxTextureSize: 16384,
    focusLocked: true,
  });
  assert.equal(uhd1x.capped, true);
  assert.ok(Math.max(uhd1x.targetWidth, uhd1x.targetHeight) <= EXPORT_MEMORY_LIMITS.desktopMaxLongEdge);
  assert.ok(uhd1x.targetWidth * uhd1x.targetHeight <= EXPORT_MEMORY_LIMITS.desktopMaxPixels);
  assert.equal(uhd1x.targetWidth % 2, 0);
  assert.equal(uhd1x.targetHeight % 2, 0);
  assert.match(uhd1x.reason ?? '', /tab memory/i);

  const uhd2x = resolveExportScalePolicy({
    requestedScale: 2,
    viewportWidth: 3840,
    viewportHeight: 2160,
    isEmbedded: false,
    isMobile: false,
    isSoftwareGl: false,
    maxTextureSize: 16384,
    focusLocked: true,
  });
  assert.equal(uhd2x.capped, true);
  assert.ok(Math.max(uhd2x.targetWidth, uhd2x.targetHeight) <= EXPORT_MEMORY_LIMITS.desktopMaxLongEdge);
  assert.ok(uhd2x.targetWidth * uhd2x.targetHeight <= EXPORT_MEMORY_LIMITS.desktopMaxPixels);
});

test('resolveLoopCapturePolicy enforces bounded even dimensions, timeslice, and byte ceilings', () => {
  const desktop4k = resolveLoopCapturePolicy({
    sourceWidth: 3840,
    sourceHeight: 2160,
    isEmbedded: false,
    isMobile: false,
    isSoftwareGl: false,
  });
  assert.equal(desktop4k.width, 1280);
  assert.equal(desktop4k.height, 720);
  assert.equal(desktop4k.fps, 30);
  assert.equal(desktop4k.timesliceMs, 1000);
  assert.equal(desktop4k.maxBytes, 48 * 1024 * 1024);
  assert.equal(desktop4k.capped, true);

  const mobile = resolveLoopCapturePolicy({
    sourceWidth: 1170,
    sourceHeight: 2532,
    isEmbedded: false,
    isMobile: true,
    isSoftwareGl: false,
  });
  assert.ok(Math.max(mobile.width, mobile.height) <= 960);
  assert.ok(mobile.width * mobile.height <= 560_000);
  assert.equal(mobile.width % 2, 0);
  assert.equal(mobile.height % 2, 0);
  assert.equal(mobile.fps, 24);
  assert.equal(mobile.maxBytes, 24 * 1024 * 1024);

  const software = resolveLoopCapturePolicy({
    sourceWidth: 1920,
    sourceHeight: 1080,
    isEmbedded: false,
    isMobile: false,
    isSoftwareGl: true,
  });
  assert.ok(Math.max(software.width, software.height) <= 854);
  assert.equal(software.width % 2, 0);
  assert.equal(software.height % 2, 0);
  assert.equal(software.fps, 24);
});

test('createExportConcurrencyGate blocks overlapping exports and releases cleanly', () => {
  const gate = createExportConcurrencyGate();
  assert.equal(gate.isBusy(), false);
  assert.equal(gate.activeKind(), null);

  assert.equal(gate.tryAcquire('frame'), true);
  assert.equal(gate.isBusy(), true);
  assert.equal(gate.activeKind(), 'frame');

  // Double-click or overlapping loop must be rejected
  assert.equal(gate.tryAcquire('frame'), false);
  assert.equal(gate.tryAcquire('loop'), false);

  // Releasing wrong kind does not clear active lock
  gate.release('loop');
  assert.equal(gate.isBusy(), true);

  gate.release('frame');
  assert.equal(gate.isBusy(), false);
  assert.equal(gate.tryAcquire('loop'), true);
  gate.release();
  assert.equal(gate.isBusy(), false);
});

test('releaseCanvasMemory zeroes backing dimensions and tolerates nullish inputs', () => {
  releaseCanvasMemory(null);
  releaseCanvasMemory(undefined);
  const fakeCanvas = {width: 2560, height: 1440} as unknown as HTMLCanvasElement;
  releaseCanvasMemory(fakeCanvas);
  assert.equal(fakeCanvas.width, 0);
  assert.equal(fakeCanvas.height, 0);
});

test('deriveCoordinateStem and buildExportFilename follow fractalfold-<preset-or-hash>-<w>x<h> contract', () => {
  const withPreset = buildExportFilename({
    realmId: 'mandelbulb',
    presetId: 'mandelbulb-solstice-spire',
    shareHash: '#v2=abc123',
    width: 2560,
    height: 1440,
    kind: 'frame',
  });
  assert.equal(withPreset, 'fractalfold-mandelbulb-solstice-spire-2560x1440.png');

  const digestA = hashCoordinateDigest('#v2=coordA');
  const digestB = hashCoordinateDigest('#v2=coordB');
  assert.notEqual(digestA, digestB);

  const withoutPreset = buildExportFilename({
    realmId: 'kleinian',
    presetId: null,
    shareHash: '#v2=coordA',
    width: 1920,
    height: 1080,
    kind: 'frame',
  });
  assert.equal(withoutPreset, `fractalfold-kleinian-${digestA}-1920x1080.png`);

  const loopName = buildExportFilename({
    realmId: 'menger',
    presetId: 'menger-nave',
    shareHash: '#v2=xyz',
    width: 1280,
    height: 720,
    kind: 'loop',
  });
  assert.equal(loopName, 'fractalfold-menger-nave-1280x720-loop.webm');

  assert.equal(
    deriveCoordinateStem({realmId: 'apollonian', presetId: '  Apollo Vault! ', shareHash: ''}),
    'apollo-vault',
  );
});

test('embedPngTextMetadata injects canonical v2 link before IEND and round-trips losslessly', () => {
  const png = makeMinimalPng();
  const canonicalUrl = 'https://fractalfold.art/#v2=eyJ2IjoyfQ';
  const tagged = embedPngTextMetadata(png, {
    Software: "Fractalfold — An Artisan's Orrery",
    Comment: canonicalUrl,
  });

  assert.ok(tagged.length > png.length);
  // IEND must remain the very last 12 bytes
  const tailType = String.fromCharCode(
    tagged[tagged.length - 8],
    tagged[tagged.length - 7],
    tagged[tagged.length - 6],
    tagged[tagged.length - 5],
  );
  assert.equal(tailType, 'IEND');

  const parsed = readPngTextMetadata(tagged);
  assert.equal(parsed.Comment, canonicalUrl);
  assert.match(parsed.Software, /Fractalfold/);
});

test('buildCoordinateSidecarNote formats coordinate metadata cleanly', () => {
  const note = buildCoordinateSidecarNote({
    plate: 'I',
    realmName: 'Mandelbulb',
    vistaName: 'Solstice Spire',
    formula: 'z -> z^8 + c',
    x: 1.25,
    y: -0.5,
    z: 2.1,
    width: 2560,
    height: 1440,
    scaleLabel: '2x',
    shareUrl: 'https://fractalfold.art/#v2=test',
  });

  assert.match(note, /Fractalfold — An Artisan's Orrery/);
  assert.match(note, /Plate I · Mandelbulb \(Solstice Spire\)/);
  assert.match(note, /X \+1\.25 · Y -0\.50 · Z \+2\.10/);
  assert.match(note, /https:\/\/fractalfold\.art\/#v2=test/);
});

test('detectLoopExportSupport returns structured unsupported status cleanly in Node', () => {
  const support = detectLoopExportSupport();
  assert.equal(support.supported, false);
  assert.equal(support.mimeType, null);
});

test('startCanvasLoopRecording allocates lazy offscreen canvas, uses timeslice, stops tracks, and zeroes canvas on stop/error/cap', () => {
  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevMediaRecorder = g.MediaRecorder;
  const prevCreateObjectURL = URL.createObjectURL;
  const prevRevokeObjectURL = URL.revokeObjectURL;

  const createdCanvases: Array<{
    width: number;
    height: number;
    drawCount: number;
    trackStops: number;
    frameRequests: number;
  }> = [];
  const recorders: Array<{
    startedWithTimeslice: number | undefined;
    state: string;
    ondataavailable: ((ev: {data: Blob}) => void) | null;
    onerror: (() => void) | null;
    onstop: (() => void) | null;
    stop: () => void;
  }> = [];
  const revokedUrls: string[] = [];
  const scheduledTimeouts: Array<() => void> = [];
  let downloadClicks = 0;

  try {
    let timerId = 1;
    g.window = {
      setInterval: () => timerId++,
      clearInterval: () => {},
      setTimeout: (fn: () => void) => {
        scheduledTimeouts.push(fn);
        return timerId++;
      },
      clearTimeout: () => {},
    };
    g.document = {
      body: {appendChild: () => {}},
      createElement: (tag: string) => {
        if (tag === 'canvas') {
          const rec = {width: 0, height: 0, drawCount: 0, trackStops: 0, frameRequests: 0};
          createdCanvases.push(rec);
          return {
            get width() {
              return rec.width;
            },
            set width(v: number) {
              rec.width = v;
            },
            get height() {
              return rec.height;
            },
            set height(v: number) {
              rec.height = v;
            },
            getContext: () => ({
              drawImage: () => {
                rec.drawCount += 1;
              },
            }),
            captureStream: () => {
              const track = {
                stop: () => {
                  rec.trackStops += 1;
                },
                requestFrame: () => {
                  rec.frameRequests += 1;
                },
              };
              return {
                getTracks: () => [track],
                getVideoTracks: () => [track],
              };
            },
          };
        }
        return {
          href: '',
          download: '',
          click: () => {
            downloadClicks += 1;
          },
          remove: () => {},
        };
      },
    };
    URL.createObjectURL = () => `blob:fractalfold-test-${revokedUrls.length + 1}`;
    URL.revokeObjectURL = (url: string) => {
      revokedUrls.push(url);
    };

    class MockMediaRecorder {
      state = 'inactive';
      startedWithTimeslice: number | undefined;
      ondataavailable: ((ev: {data: Blob}) => void) | null = null;
      onerror: (() => void) | null = null;
      onstop: (() => void) | null = null;

      constructor() {
        recorders.push(this);
      }
      start(timeslice?: number) {
        this.state = 'recording';
        this.startedWithTimeslice = timeslice;
      }
      stop() {
        this.state = 'inactive';
        this.onstop?.();
      }
    }
    g.MediaRecorder = MockMediaRecorder;

    const liveCanvas = {width: 3840, height: 2160} as unknown as HTMLCanvasElement;
    const policy = {
      width: 1280,
      height: 720,
      fps: 30,
      videoBitsPerSecond: 4_200_000,
      timesliceMs: 1000,
      maxBytes: 100,
      capped: true,
    };

    // 1. Normal stop + memory cap early-save + Object URL revocation + canvas zeroing
    const completions: Array<{saved: boolean; notice: string | null}> = [];
    const ctrl1 = startCanvasLoopRecording({
      canvas: liveCanvas,
      mimeType: 'video/webm',
      durationSec: 8,
      filename: 'test-loop.webm',
      policy,
      onProgress: () => {},
      onComplete: (res) => {
        completions.push(res);
      },
      onError: () => {
        assert.fail('Unexpected onError during normal memory-capped stop');
      },
    });

    assert.equal(createdCanvases.length, 1);
    assert.equal(recorders[0].startedWithTimeslice, 1000);
    ctrl1.pushFrame(liveCanvas);
    assert.ok(createdCanvases[0].drawCount >= 1);

    // Emit a chunk exceeding policy.maxBytes (100 bytes) to verify automatic clean stop + notice
    recorders[0].ondataavailable?.({data: new Blob([new Uint8Array(128)], {type: 'video/webm'})});
    assert.equal(downloadClicks, 1);
    assert.equal(completions[0]?.saved, true);
    assert.match(completions[0]?.notice ?? '', /memory limits/i);
    assert.equal(createdCanvases[0].width, 0);
    assert.equal(createdCanvases[0].height, 0);
    assert.equal(createdCanvases[0].trackStops, 1);
    assert.equal(recorders[0].ondataavailable, null);

    // Flush Object URL revocation timeout
    for (const fn of scheduledTimeouts.splice(0)) fn();
    assert.equal(revokedUrls.length, 1);

    // 2. Encoder error path cleans up tracks & zeroes canvas and surfaces message
    let errorMsg = '';
    startCanvasLoopRecording({
      canvas: liveCanvas,
      mimeType: 'video/webm',
      durationSec: 8,
      filename: 'test-err.webm',
      policy,
      onProgress: () => {},
      onComplete: () => {
        assert.fail('Unexpected onComplete during encoder error');
      },
      onError: (msg) => {
        errorMsg = msg;
      },
    });
    recorders[1].onerror?.();
    assert.match(errorMsg, /encoder|memory/i);
    assert.equal(createdCanvases[1].width, 0);
    assert.equal(createdCanvases[1].height, 0);
    assert.equal(createdCanvases[1].trackStops, 1);

    // 3. Unmount/cancel dispose discards output without downloading and cleans up tracks & canvas
    const ctrl3 = startCanvasLoopRecording({
      canvas: liveCanvas,
      mimeType: 'video/webm',
      durationSec: 8,
      filename: 'test-dispose.webm',
      policy,
      onProgress: () => {},
      onComplete: () => {},
      onError: () => {},
    });
    recorders[2].ondataavailable?.({data: new Blob([new Uint8Array(32)], {type: 'video/webm'})});
    ctrl3.dispose();
    assert.equal(downloadClicks, 1); // No extra download triggered on cancel/dispose
    assert.equal(createdCanvases[2].width, 0);
    assert.equal(createdCanvases[2].height, 0);
    assert.equal(createdCanvases[2].trackStops, 1);
  } finally {
    g.window = prevWindow;
    g.document = prevDocument;
    g.MediaRecorder = prevMediaRecorder;
    URL.createObjectURL = prevCreateObjectURL;
    URL.revokeObjectURL = prevRevokeObjectURL;
  }
});

