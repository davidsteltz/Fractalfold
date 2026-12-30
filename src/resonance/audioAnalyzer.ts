import type {AudioBands, AudioInputMode, AudioInputStatus} from './types';

export interface AudioAnalyzerConfig {
  sensitivity: number;       // 0.25 .. 2.5 (default 1.0)
  reducedMotion: boolean;    // dampens beats and rapid shifts
}

export const DEFAULT_ANALYZER_CONFIG: AudioAnalyzerConfig = {
  sensitivity: 1.0,
  reducedMotion: false,
};

// Frequency bin calculations for AnalyserNode with fftSize = 1024 (binCount = 512)
export function calculateFrequencyBandIndices(
  sampleRate: number,
  binCount: number,
): {
  bassStart: number;
  bassEnd: number;
  midStart: number;
  midEnd: number;
  highStart: number;
  highEnd: number;
} {
  const binWidth = sampleRate / (binCount * 2);
  const freqToBin = (freq: number) =>
    Math.min(binCount - 1, Math.max(0, Math.floor(freq / binWidth)));

  const bassStart = freqToBin(20);
  const bassEnd = Math.max(bassStart + 1, freqToBin(160));
  const midStart = bassEnd;
  const midEnd = Math.max(midStart + 1, freqToBin(2000));
  const highStart = midEnd;
  const highEnd = Math.max(highStart + 1, freqToBin(16000));

  return {bassStart, bassEnd, midStart, midEnd, highStart, highEnd};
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

// Apply separate attack and release exponential damping
export function dampBand(current: number, target: number, attackRate: number, releaseRate: number): number {
  if (target > current) {
    return current + (target - current) * attackRate;
  }
  return current + (target - current) * releaseRate;
}

// Procedural multi-frequency LFO generator for Silent Drift fallback
export function computeSilentDriftBands(timeSec: number, reducedMotion = false): AudioBands {
  const motionFactor = reducedMotion ? 0.42 : 1.0;
  const speed = 0.68;
  const t = timeSec * speed;

  // Multi-frequency asymmetric superposition for organic contemplative motion
  const lfo1 = 0.5 + 0.5 * Math.sin(t * 0.62 + 0.3);
  const lfo2 = 0.5 + 0.5 * Math.sin(t * 1.15 + 1.4);
  const lfo3 = 0.5 + 0.5 * Math.sin(t * 1.88 + 2.7);
  const lfoBeat = Math.pow(Math.max(0, Math.sin(t * 0.92)), 6.0);

  const baseBass = 0.24 + 0.42 * (lfo1 * 0.65 + lfo2 * 0.35);
  const baseMid = 0.20 + 0.38 * (lfo2 * 0.60 + lfo3 * 0.40);
  const baseHigh = 0.16 + 0.32 * (lfo3 * 0.65 + lfo1 * 0.35);

  const bass = baseBass * motionFactor;
  const mid = baseMid * motionFactor;
  const high = baseHigh * motionFactor;
  const energy = bass * 0.45 + mid * 0.35 + high * 0.20;
  const beat = lfoBeat * (reducedMotion ? 0.25 : 0.70);

  return {
    bass,
    mid,
    high,
    energy,
    beat,
    rawRms: energy,
  };
}

export class AudioReactiveEngine {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private micStream: MediaStream | null = null;
  private tabStream: MediaStream | null = null;
  private audioElement: HTMLAudioElement | null = null;
  private mediaElementSource: MediaElementAudioSourceNode | null = null;
  private audioObjectUrl: string | null = null;
  private freqData: Uint8Array<ArrayBuffer> = new Uint8Array(1024);

  private currentBands: AudioBands = {
    bass: 0,
    mid: 0,
    high: 0,
    energy: 0,
    beat: 0,
    rawRms: 0,
  };

  private prevBassEnergy = 0;
  private lastUpdateTime = 0;
  private beatDecay = 0;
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
      this.analyser.smoothingTimeConstant = 0.55;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    }
    return this.audioCtx;
  }

  public async setMode(mode: AudioInputMode, file?: File): Promise<void> {
    // Teardown previous input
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
        this.micStream = stream;
        const source = ctx.createMediaStreamSource(stream);
        source.connect(this.analyser);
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

        // DRM REALITY REQUIREMENT: Immediately stop and discard video tracks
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
        const source = ctx.createMediaStreamSource(stream);
        source.connect(this.analyser);

        // Listen for user ending the stream via browser chrome UI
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
        audio.src = url;
        audio.crossOrigin = 'anonymous';
        audio.loop = true;
        this.audioElement = audio;

        // Connect media element to both analyser and destination for listening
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

        await audio.play();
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
      this.audioElement.currentTime = Math.max(0, Math.min(timeSec, this.audioElement.duration || 0));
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

  public update(timeSec: number): AudioBands {
    const dt = this.lastUpdateTime > 0 ? Math.min(0.08, Math.max(0.001, timeSec - this.lastUpdateTime)) : 1 / 60;
    this.lastUpdateTime = timeSec;

    const isFilePaused = this.activeMode === 'file' && (this.audioElement?.paused ?? true);
    if (this.activeMode === 'silent' || isFilePaused || !this.analyser) {
      const targetDrift = computeSilentDriftBands(timeSec, this.config.reducedMotion);
      const blendAlpha = 1 - Math.exp(-dt * 4.5);
      this.currentBands = {
        bass: dampBand(this.currentBands.bass, targetDrift.bass, blendAlpha, blendAlpha),
        mid: dampBand(this.currentBands.mid, targetDrift.mid, blendAlpha, blendAlpha),
        high: dampBand(this.currentBands.high, targetDrift.high, blendAlpha, blendAlpha),
        energy: dampBand(this.currentBands.energy, targetDrift.energy, blendAlpha, blendAlpha),
        beat: dampBand(this.currentBands.beat, targetDrift.beat, blendAlpha, blendAlpha),
        rawRms: targetDrift.rawRms,
      };
      return this.currentBands;
    }

    // Capture frequency spectrum
    this.analyser.getByteFrequencyData(this.freqData);

    const sampleRate = this.audioCtx?.sampleRate || 48000;
    const binCount = this.analyser.frequencyBinCount;
    const {bassStart, bassEnd, midStart, midEnd, highStart, highEnd} =
      calculateFrequencyBandIndices(sampleRate, binCount);

    const rawBass = averageBinRange(this.freqData, bassStart, bassEnd);
    const rawMid = averageBinRange(this.freqData, midStart, midEnd);
    const rawHigh = averageBinRange(this.freqData, highStart, highEnd);
    const rawEnergy = rawBass * 0.45 + rawMid * 0.35 + rawHigh * 0.2;

    // Apply sensitivity scaling
    const sens = this.config.sensitivity;
    const targetBass = Math.min(1.0, rawBass * sens * 1.3);
    const targetMid = Math.min(1.0, rawMid * sens * 1.15);
    const targetHigh = Math.min(1.0, rawHigh * sens * 1.4);
    const targetEnergy = Math.min(1.0, rawEnergy * sens);

    // Frame-rate-independent exponential attack/release smoothing
    // Attack is responsive yet organic; release decays smoothly without jitter or micro-strobing
    const attackRate = this.config.reducedMotion ? 12.0 : 22.0;
    const attackRateHigh = this.config.reducedMotion ? 9.0 : 16.0;
    const releaseRate = this.config.reducedMotion ? 3.0 : 5.2;

    const attackAlpha = 1 - Math.exp(-dt * attackRate);
    const attackAlphaHigh = 1 - Math.exp(-dt * attackRateHigh);
    const releaseAlpha = 1 - Math.exp(-dt * releaseRate);

    const smoothBass = dampBand(this.currentBands.bass, targetBass, attackAlpha, releaseAlpha);
    const smoothMid = dampBand(this.currentBands.mid, targetMid, attackAlpha, releaseAlpha);
    const smoothHigh = dampBand(this.currentBands.high, targetHigh, attackAlphaHigh, releaseAlpha);
    const smoothEnergy = dampBand(this.currentBands.energy, targetEnergy, attackAlpha, releaseAlpha);

    // Adaptive beat onset detection via spectral flux / bass acceleration
    const bassFlux = Math.max(0, targetBass - this.prevBassEnergy);
    this.prevBassEnergy = targetBass;

    const beatThreshold = this.config.reducedMotion ? 0.20 : 0.13;
    if (bassFlux > beatThreshold) {
      // Soft onset ramp rather than a hard single-frame white flash
      const onset = Math.min(1.0, (bassFlux - beatThreshold) * 3.2 + 0.38);
      this.beatDecay = Math.max(this.beatDecay, onset);
    } else {
      const beatDecayRate = this.config.reducedMotion ? 4.8 : 3.6;
      this.beatDecay = Math.max(0, this.beatDecay * Math.exp(-dt * beatDecayRate));
    }

    this.currentBands = {
      bass: smoothBass,
      mid: smoothMid,
      high: smoothHigh,
      energy: smoothEnergy,
      beat: this.beatDecay,
      rawRms: rawEnergy,
    };

    return this.currentBands;
  }

  private teardownCurrentInput(): void {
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
