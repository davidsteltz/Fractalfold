import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCoordinateSidecarNote,
  buildExportFilename,
  deriveCoordinateStem,
  detectLoopExportSupport,
  embedPngTextMetadata,
  hashCoordinateDigest,
  readPngTextMetadata,
  resolveExportScalePolicy,
} from './export';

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
  assert.ok(Math.max(mobile.targetWidth, mobile.targetHeight) <= 2048);
  assert.equal(mobile.targetWidth % 2, 0);
  assert.equal(mobile.targetHeight % 2, 0);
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
