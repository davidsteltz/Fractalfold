import type {AudioBands, AudioInputMode, AudioInputStatus} from './types';

export interface AudioAnalyzerConfig {
  sensitivity: number;       // 0.25 .. 2.5 (default 1.0)
  reducedMotion: boolean;    // dampens beats and rapid shifts
}

export const DEFAULT_ANALYZER_CONFIG: AudioAnalyzerConfig = {
  sensitivity: 1.0,
  reducedMotion: false,
};

export interface FrequencyBandIndices {
  bassStart: number;
  bassEnd: number;
  lowMidStart: number;
  lowMidEnd: number;
  highMidStart: number;
  highMidEnd: number;
  midStart: number;
  midEnd: number;
  highStart: number;
  highEnd: number;
}

// Frequency bin calculations for AnalyserNode (supports 512 / 1024 bin counts cleanly)
export function calculateFrequencyBandIndices(
  sampleRate: number,
  binCount: number,
): FrequencyBandIndices {
  const binWidth = sampleRate / (binCount * 2);
  const freqToBin = (freq: number) =>
    Math.min(binCount - 1, Math.max(0, Math.floor(freq / binWidth)));

  const bassStart = freqToBin(20);
  const bassEnd = Math.max(bassStart + 1, freqToBin(160));
  const lowMidStart = bassEnd;
  const lowMidEnd = Math.max(lowMidStart + 1, freqToBin(750));
  const highMidStart = lowMidEnd;
  const highMidEnd = Math.max(highMidStart + 1, freqToBin(2800));
  const midStart = lowMidStart;
  const midEnd = highMidEnd;
  const highStart = highMidEnd;
  const highEnd = Math.max(highStart + 1, freqToBin(16000));

  return {
    bassStart,
    bassEnd,
    lowMidStart,
    lowMidEnd,
    highMidStart,
    highMidEnd,
    midStart,
    midEnd,
    highStart,
    highEnd,
  };
}

// Compute average energy in a frequency bin range from normalized [0..255] byte array
export function averageBinRange(data: Uint8Array, start: number, end: number): number {
  if (end <= start || data.length === 0) return 0;
  let sum = 0;
  const count = Math.min(data.length, end) - start;
  if (count <= 0) return 0;
  for (let i = start; i < end && i < data.length; i++) {
    sum += data[i];
  }
  return sum / (count * 255);
}

/**
 * Peak-aware band energy extraction for AnalyserNode byte spectrum.
 * Blends full-band mean with local peak energy so wide high-frequency bands (hundreds of bins)
 * retain crisp hi-hat, vocal, and harmonic presence even when upper spectrum rolls off.
 */
export function extractReactiveBandEnergy(data: Uint8Array, start: number, end: number): number {
  const clampedEnd = Math.min(data.length, end);
  const count = clampedEnd - start;
  if (count <= 0 || data.length === 0) return 0;

  let sum = 0;
  let sumSq = 0;
  let maxVal = 0;
  for (let i = start; i < clampedEnd; i++) {
    const norm = data[i] / 255;
    sum += norm;
    sumSq += norm * norm;
    if (norm > maxVal) maxVal = norm;
  }

  const mean = sum / count;
  const rms = Math.sqrt(sumSq / count);
  const blended = mean * 0.44 + rms * 0.36 + maxVal * 0.20;
  // Subtle noise-floor trim keeps room floor calm while boosting active signal cleanly
  return Math.min(1.0, Math.max(0.0, (blended - 0.015) / 0.985));
}

// Apply separate attack and release exponential damping
export function dampBand(
  current: number,
  target: number,
  attackRate: number,
  releaseRate: number,
): number {
  if (target > current) {
    return current + (target - current) * attackRate;
  }
  return current + (target - current) * releaseRate;
}

// Write procedural multi-frequency LFO bands for Silent Drift into target (zero per-frame allocations)
export function writeSilentDriftBands(
  out: AudioBands,
  timeSec: number,
  reducedMotion = false,
): AudioBands {
  const motionFactor = reducedMotion ? 0.42 : 1.0;
  const speed = 0.62;
  const t = timeSec * speed;

  // Multi-frequency asymmetric superposition for organic contemplative breathing
  const lfo1 = 0.5 + 0.5 * Math.sin(t * 0.56 + 0.3);
  const lfo2 = 0.5 + 0.5 * Math.sin(t * 0.94 + 1.4);
  const lfo3 = 0.5 + 0.5 * Math.sin(t * 1.38 + 2.5);
  const lfo4 = 0.5 + 0.5 * Math.sin(t * 1.85 + 3.7);
  const lfoBeat = Math.pow(Math.max(0, Math.sin(t * 0.86)), 6.0);

  const bass = (0.22 + 0.40 * (lfo1 * 0.68 + lfo2 * 0.32)) * motionFactor;
  const lowMid = (0.20 + 0.36 * (lfo2 * 0.64 + lfo3 * 0.36)) * motionFactor;
  const highMid = (0.18 + 0.34 * (lfo3 * 0.60 + lfo4 * 0.40)) * motionFactor;
  const mid = lowMid * 0.55 + highMid * 0.45;
  const high = (0.15 + 0.30 * (lfo4 * 0.62 + lfo1 * 0.38)) * motionFactor;
  const energy = bass * 0.36 + lowMid * 0.24 + highMid * 0.22 + high * 0.18;
  const beat = lfoBeat * (reducedMotion ? 0.22 : 0.62);

  out.bass = bass;
  out.lowMid = lowMid;
  out.highMid = highMid;
  out.mid = mid;
  out.high = high;
  out.energy = energy;
  out.beat = beat;
  out.rawRms = energy;
  return out;
}

// Pure allocating helper for unit tests and stateless callers
export function computeSilentDriftBands(timeSec: number, reducedMotion = false): AudioBands {
  return writeSilentDriftBands(
    {
      bass: 0,
      lowMid: 0,
      highMid: 0,
      mid: 0,
      high: 0,
      energy: 0,
      beat: 0,
      rawRms: 0,
    },
    timeSec,
    reducedMotion,
  );
}

export interface BeatDetectorState {
  prevBass: number;
  bassBaseline: number;
  beatDecay: number;
}

/**
 * Adaptive bass-onset beat detector combining short-term flux with excess above a slow
 * moving bass baseline so smoothed AnalyserNode kicks fire reliably at real-world tempos.
 */
export function stepBeatDetector(
  state: BeatDetectorState,
  targetBass: number,
  dt: number,
  reducedMotion: boolean,
): number {
  const safeDt = Math.min(0.08, Math.max(0.001, dt));
  const baseRise = 1 - Math.exp(-safeDt * 2.8);
  const baseFall = 1 - Math.exp(-safeDt * 1.6);
  state.bassBaseline = dampBand(state.bassBaseline, targetBass, baseRise, baseFall);

  const bassFlux = Math.max(0, targetBass - state.prevBass);
  const bassTransient = Math.max(0, targetBass - state.bassBaseline);
  state.prevBass = targetBass;

  const fluxThresh = reducedMotion ? 0.11 : 0.068;
  const transientThresh = reducedMotion ? 0.09 : 0.052;

  if (bassFlux > fluxThresh || bassTransient > transientThresh) {
    const fluxScore = Math.max(0, bassFlux - fluxThresh) * 3.8;
    const transScore = Math.max(0, bassTransient - transientThresh) * 3.2;
    const onset = Math.min(1.0, Math.max(fluxScore, transScore) + (reducedMotion ? 0.28 : 0.42));
    state.beatDecay = Math.max(state.beatDecay, onset);
  } else {
    const beatDecayRate = reducedMotion ? 4.4 : 3.4;
    state.beatDecay = Math.max(0, state.beatDecay * Math.exp(-safeDt * beatDecayRate));
  }

  return state.beatDecay;
}

export class AudioReactiveEngine {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private tabStream: MediaStream | null = null;
  private streamSource: MediaStreamAudioSourceNode | null = null;
  private audioElement: HTMLAudioElement | null = null;
  private mediaElementSource: MediaElementAudioSourceNode | null = null;
  private audioObjectUrl: string | null = null;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(1024);

  // Cached frequency index bounds (recomputed only when sampleRate/binCount changes)
  private cachedSampleRate = 0;
  private cachedBinCount = 0;
  private cachedIndices: FrequencyBandIndices | null = null;

  private readonly driftScratch: AudioBands = {
    bass: 0,
    lowMid: 0,
    highMid: 0,
    mid: 0,
    high: 0,
    energy: 0,
    beat: 0,
    rawRms: 0,
  };

  private readonly currentBands: AudioBands = {
    bass: 0,
    lowMid: 0,
    highMid: 0,
    mid: 0,
    high: 0,
    energy: 0,
    beat: 0,
    rawRms: 0,
  };

  private readonly beatState: BeatDetectorState = {
    prevBass: 0,
    bassBaseline: 0,
    beatDecay: 0,
  };
  private lastUpdateTime = 0;
  private activeMode: AudioInputMode = 'silent';
  private config: AudioAnalyzerConfig = {...DEFAULT_ANALYZER_CONFIG};
  private statusListeners = new Set<(status: AudioInputStatus) => void>();
  private lastStatus: AudioInputStatus = {
    mode: 'silent',
    active: true,
    error: null,
    fallbackActive: true,
  };

  constructor(config?: Partial<AudioAnalyzerConfig>) {
    if (config) {
      this.config = {...this.config, ...config};
    }
  }

  public setConfig(update: Partial<AudioAnalyzerConfig>): void {
    this.config = {...this.config, ...update};
  }

  public getConfig(): AudioAnalyzerConfig {
    return {...this.config};
  }

  public getMode(): AudioInputMode {
    return this.activeMode;
  }

  public getCurrentBands(): Readonly<AudioBands> {
    return this.currentBands;
  }

  public onStatusChange(listener: (status: AudioInputStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.lastStatus);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyStatus(statusUpdate: Partial<AudioInputStatus>): void {
    this.lastStatus = {...this.lastStatus, ...statusUpdate};
    for (const listener of this.statusListeners) {
      listener(this.lastStatus);
    }
  }

  private ensureAudioContext(): AudioContext {
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      const AudioCtxClass =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.audioCtx = new AudioCtxClass();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    if (!this.analyser) {
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.48;
      this.analyser.minDecibels = -90;
      this.analyser.maxDecibels = -22;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    }
    return this.audioCtx;
  }

  public async setMode(mode: AudioInputMode, file?: File): Promise<void> {
    this.teardownCurrentInput();

    this.activeMode = mode;
    this.notifyStatus({mode, active: false, error: null, fallbackActive: mode === 'silent'});

    if (mode === 'silent') {
      this.notifyStatus({active: true, fallbackActive: true});
      return;
    }

    try {
      const ctx = this.ensureAudioContext();
      if (!this.analyser) return;

      if (mode === 'mic') {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Microphone audio capture is not supported in this browser.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
        if (this.activeMode !== 'mic') {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        this.micStream = stream;
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        this.streamSource = ctx.createMediaStreamSource(stream);
        this.streamSource.connect(this.analyser);
        const audioTracks = stream.getAudioTracks();
        if (audioTracks[0]) {
          audioTracks[0].addEventListener('ended', () => {
            this.setMode('silent');
          });
        }
        this.notifyStatus({active: true, error: null, fallbackActive: false});
      } else if (mode === 'tab') {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error(
            'Tab / System audio capture is only supported in Desktop Chromium browsers (Chrome, Edge, Brave).',
          );
        }
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
        if (this.activeMode !== 'tab') {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        // Immediately stop and discard video tracks
        const videoTracks = stream.getVideoTracks();
        for (const track of videoTracks) {
          track.stop();
          stream.removeTrack(track);
        }

        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length === 0) {
          throw new Error(
            'No audio track was shared. Make sure to check "Also share tab audio" in the browser share dialog.',
          );
        }

        this.tabStream = stream;
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        this.streamSource = ctx.createMediaStreamSource(stream);
        this.streamSource.connect(this.analyser);

        audioTracks[0].addEventListener('ended', () => {
          this.setMode('silent');
        });

        this.notifyStatus({active: true, error: null, fallbackActive: false});
      } else if (mode === 'file') {
        if (!file) {
          this.notifyStatus({active: false, error: 'No audio file selected.', fallbackActive: true});
          return;
        }

        const url = URL.createObjectURL(file);
        this.audioObjectUrl = url;
        const audio = new Audio();
        audio.crossOrigin = 'anonymous';
        audio.src = url;
        audio.loop = true;
        this.audioElement = audio;

        this.mediaElementSource = ctx.createMediaElementSource(audio);
        this.mediaElementSource.connect(this.analyser);
        this.analyser.connect(ctx.destination);

        audio.addEventListener('timeupdate', () => {
          this.notifyStatus({
            currentTime: audio.currentTime,
            duration: audio.duration,
          });
        });

        audio.addEventListener('play', () => {
          this.notifyStatus({paused: false, fallbackActive: false});
        });

        audio.addEventListener('pause', () => {
          this.notifyStatus({paused: true, fallbackActive: true});
        });

        // Invoke resume() and play() together synchronously inside the user-gesture frame
        const resumePromise = ctx.state === 'suspended' ? ctx.resume().catch(() => {}) : Promise.resolve();
        const playPromise = audio.play();
        await Promise.all([resumePromise, playPromise]);
        this.notifyStatus({
          active: true,
          fileName: file.name,
          duration: audio.duration,
          currentTime: 0,
          paused: false,
          muted: audio.muted,
          fallbackActive: false,
          error: null,
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.teardownCurrentInput();
      this.activeMode = 'silent';
      this.notifyStatus({
        mode: 'silent',
        active: true,
        fallbackActive: true,
        error: message,
      });
    }
  }

  public resumeIfNeeded(): void {
    if (this.activeMode !== 'silent' && this.audioCtx?.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  public playFileAudio(): void {
    if (this.audioElement) {
      if (this.audioCtx?.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      this.audioElement.play().catch(() => {});
    }
  }

  public pauseFileAudio(): void {
    if (this.audioElement) {
      this.audioElement.pause();
    }
  }

  public seekFileAudio(timeSec: number): void {
    if (this.audioElement && isFinite(timeSec)) {
      this.audioElement.currentTime = Math.max(
        0,
        Math.min(timeSec, this.audioElement.duration || 0),
      );
    }
  }

  public toggleMuteFileAudio(): boolean {
    if (this.audioElement) {
      this.audioElement.muted = !this.audioElement.muted;
      this.notifyStatus({muted: this.audioElement.muted});
      return this.audioElement.muted;
    }
    return false;
  }

  /**
   * Updates all frequency envelopes in-place (zero per-frame heap allocations).
   */
  public update(timeSec: number): AudioBands {
    const dt =
      this.lastUpdateTime > 0
        ? Math.min(0.05, Math.max(0.001, timeSec - this.lastUpdateTime))
        : 1 / 60;
    this.lastUpdateTime = timeSec;

    const isFilePaused = this.activeMode === 'file' && (this.audioElement?.paused ?? true);
    if (this.activeMode === 'silent' || isFilePaused || !this.analyser) {
      const drift = writeSilentDriftBands(
        this.driftScratch,
        timeSec,
        this.config.reducedMotion,
      );
      const blendAlpha = 1 - Math.exp(-dt * 3.8);
      this.currentBands.bass = dampBand(this.currentBands.bass, drift.bass, blendAlpha, blendAlpha);
      this.currentBands.lowMid = dampBand(
        this.currentBands.lowMid,
        drift.lowMid,
        blendAlpha,
        blendAlpha,
      );
      this.currentBands.highMid = dampBand(
        this.currentBands.highMid,
        drift.highMid,
        blendAlpha,
        blendAlpha,
      );
      this.currentBands.mid = dampBand(this.currentBands.mid, drift.mid, blendAlpha, blendAlpha);
      this.currentBands.high = dampBand(this.currentBands.high, drift.high, blendAlpha, blendAlpha);
      this.currentBands.energy = dampBand(
        this.currentBands.energy,
        drift.energy,
        blendAlpha,
        blendAlpha,
      );
      this.currentBands.beat = dampBand(this.currentBands.beat, drift.beat, blendAlpha, blendAlpha);
      this.currentBands.rawRms = drift.rawRms;
      return this.currentBands;
    }

    this.analyser.getByteFrequencyData(this.freqData);

    const sampleRate = this.audioCtx?.sampleRate || 48000;
    const binCount = this.analyser.frequencyBinCount;
    if (
      !this.cachedIndices ||
      this.cachedSampleRate !== sampleRate ||
      this.cachedBinCount !== binCount
    ) {
      this.cachedIndices = calculateFrequencyBandIndices(sampleRate, binCount);
      this.cachedSampleRate = sampleRate;
      this.cachedBinCount = binCount;
    }
    const idx = this.cachedIndices;

    const rawBass = extractReactiveBandEnergy(this.freqData, idx.bassStart, idx.bassEnd);
    const rawLowMid = extractReactiveBandEnergy(this.freqData, idx.lowMidStart, idx.lowMidEnd);
    const rawHighMid = extractReactiveBandEnergy(this.freqData, idx.highMidStart, idx.highMidEnd);
    const rawHigh = extractReactiveBandEnergy(this.freqData, idx.highStart, idx.highEnd);
    const rawEnergy =
      rawBass * 0.36 + rawLowMid * 0.24 + rawHighMid * 0.22 + rawHigh * 0.18;

    const sens = this.config.sensitivity;
    const targetBass = Math.min(1.0, rawBass * sens * 1.28);
    const targetLowMid = Math.min(1.0, rawLowMid * sens * 1.24);
    const targetHighMid = Math.min(1.0, rawHighMid * sens * 1.32);
    const targetHigh = Math.min(1.0, rawHigh * sens * 1.45);
    const targetEnergy = Math.min(1.0, rawEnergy * sens * 1.15);

    // Musical exponential attack/release envelopes: responsive rise, fluid glide decay
    const reduced = this.config.reducedMotion;
    const bassAttack = 1 - Math.exp(-dt * (reduced ? 8.5 : 16.0));
    const bassRelease = 1 - Math.exp(-dt * (reduced ? 2.4 : 4.2));

    const midAttack = 1 - Math.exp(-dt * (reduced ? 7.5 : 14.0));
    const midRelease = 1 - Math.exp(-dt * (reduced ? 2.2 : 3.6));

    const highAttack = 1 - Math.exp(-dt * (reduced ? 7.5 : 14.5));
    const highRelease = 1 - Math.exp(-dt * (reduced ? 2.6 : 4.4));

    const energyAttack = 1 - Math.exp(-dt * (reduced ? 5.0 : 8.5));
    const energyRelease = 1 - Math.exp(-dt * (reduced ? 1.8 : 2.8));

    const smoothBass = dampBand(this.currentBands.bass, targetBass, bassAttack, bassRelease);
    const smoothLowMid = dampBand(this.currentBands.lowMid, targetLowMid, midAttack, midRelease);
    const smoothHighMid = dampBand(this.currentBands.highMid, targetHighMid, midAttack, midRelease);
    const smoothHigh = dampBand(this.currentBands.high, targetHigh, highAttack, highRelease);
    const smoothEnergy = dampBand(
      this.currentBands.energy,
      targetEnergy,
      energyAttack,
      energyRelease,
    );

    const beat = stepBeatDetector(this.beatState, targetBass, dt, reduced);

    this.currentBands.bass = smoothBass;
    this.currentBands.lowMid = smoothLowMid;
    this.currentBands.highMid = smoothHighMid;
    this.currentBands.mid = smoothLowMid * 0.55 + smoothHighMid * 0.45;
    this.currentBands.high = smoothHigh;
    this.currentBands.energy = smoothEnergy;
    this.currentBands.beat = beat;
    this.currentBands.rawRms = rawEnergy;

    return this.currentBands;
  }

  private teardownCurrentInput(): void {
    if (this.streamSource) {
      try {
        this.streamSource.disconnect();
      } catch {}
      this.streamSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((track) => track.stop());
      this.micStream = null;
    }
    if (this.tabStream) {
      this.tabStream.getTracks().forEach((track) => track.stop());
      this.tabStream = null;
    }
    if (this.audioElement) {
      this.audioElement.pause();
      this.audioElement.removeAttribute('src');
      this.audioElement.load();
      this.audioElement = null;
    }
    if (this.audioObjectUrl) {
      URL.revokeObjectURL(this.audioObjectUrl);
      this.audioObjectUrl = null;
    }
    if (this.mediaElementSource) {
      try {
        this.mediaElementSource.disconnect();
      } catch {}
      this.mediaElementSource = null;
    }
    if (this.analyser) {
      try {
        this.analyser.disconnect();
      } catch {}
    }
    this.beatState.prevBass = 0;
    this.beatState.bassBaseline = 0;
    this.beatState.beatDecay = 0;
  }

  public destroy(): void {
    this.teardownCurrentInput();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      this.audioCtx.close().catch(() => {});
    }
    this.audioCtx = null;
    this.analyser = null;
    this.statusListeners.clear();
  }
}
