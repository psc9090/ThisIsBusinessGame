/**
 * Procedural Web Audio synthesizer for THIS IS BUSINESS 3D board SFX.
 * Zero external audio assets required; unlocks safely on first user gesture.
 */

const STORAGE_KEY = 'tib_audio';

export interface AudioSettings {
  enabled: boolean;
  volume: number; // 0..1
}

function readStoredSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { enabled: true, volume: 0.45 };
    const parsed = JSON.parse(raw) as Partial<AudioSettings>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : 0.45,
    };
  } catch {
    return { enabled: true, volume: 0.45 };
  }
}

function writeStoredSettings(settings: AudioSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore private-mode storage errors
  }
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private settings: AudioSettings = readStoredSettings();

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setEnabled(enabled: boolean): AudioSettings {
    this.settings = { ...this.settings, enabled };
    writeStoredSettings(this.settings);
    if (enabled) this.unlock();
    return this.getSettings();
  }

  setVolume(volume: number): AudioSettings {
    const clamped = Math.max(0, Math.min(1, volume));
    this.settings = { ...this.settings, volume: clamped };
    writeStoredSettings(this.settings);
    return this.getSettings();
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) this.ctx = new AudioCtx();
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Web Audio unsupported
    }
  }

  private getCtx(): AudioContext | null {
    if (!this.settings.enabled || this.settings.volume <= 0.001) return null;
    this.unlock();
    return this.ctx && this.ctx.state === 'running' ? this.ctx : null;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    delay = 0,
    gainScale = 0.25,
    freqEnd?: number
  ): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }
    const peak = this.settings.volume * gainScale;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private noiseBurst(duration: number, delay = 0, gainScale = 0.12, centerFreq = 1200): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(centerFreq, ctx.currentTime + delay);
    filter.Q.setValueAtTime(1.8, ctx.currentTime + delay);

    const gain = ctx.createGain();
    const now = ctx.currentTime + delay;
    gain.gain.setValueAtTime(this.settings.volume * gainScale, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  playSelect(): void {
    this.tone(520, 0.06, 'sine', 0, 0.08, 660);
  }

  playStepHop(stepIdx = 0): void {
    const pitch = 290 + (stepIdx % 6) * 28;
    this.tone(pitch, 0.075, 'triangle', 0, 0.11, pitch * 1.35);
  }

  playDiceRoll(): void {
    for (let i = 0; i < 6; i++) {
      this.noiseBurst(0.045, i * 0.095, 0.14, 900 + i * 160);
      this.tone(200 + (i % 3) * 90, 0.04, 'triangle', i * 0.095, 0.06, 140);
    }
    this.tone(420, 0.12, 'triangle', 0.62, 0.12, 320);
  }

  playChestOpen(): void {
    // Creak + magical shimmer chord
    this.tone(180, 0.28, 'sawtooth', 0, 0.06, 95);
    this.tone(523.25, 0.45, 'triangle', 0.22, 0.18);
    this.tone(659.25, 0.48, 'triangle', 0.28, 0.16);
    this.tone(783.99, 0.55, 'sine', 0.34, 0.16);
    this.tone(1046.5, 0.68, 'sine', 0.42, 0.14);
  }

  playCoinGain(): void {
    this.tone(880, 0.16, 'sine', 0, 0.18);
    this.tone(1318.5, 0.32, 'sine', 0.085, 0.18);
  }

  playCoinLoss(): void {
    this.tone(360, 0.2, 'sawtooth', 0, 0.1, 210);
    this.tone(240, 0.34, 'triangle', 0.14, 0.16, 150);
  }

  playStockBull(): void {
    const notes = [440, 554.37, 659.25, 880, 1108.73];
    notes.forEach((n, idx) => {
      this.tone(n, 0.24, idx === notes.length - 1 ? 'sine' : 'triangle', idx * 0.07, 0.15);
    });
  }

  playStockBear(): void {
    const notes = [466.16, 392, 329.63, 246.94];
    notes.forEach((n, idx) => {
      this.tone(n, 0.26, 'sawtooth', idx * 0.085, 0.08, n * 0.92);
    });
  }

  playPropertyBuy(): void {
    // Stamp thud + celebratory golden triad
    this.noiseBurst(0.08, 0, 0.18, 280);
    this.tone(130, 0.14, 'triangle', 0, 0.22, 62);
    this.tone(587.33, 0.28, 'triangle', 0.12, 0.16);
    this.tone(739.99, 0.32, 'triangle', 0.2, 0.16);
    this.tone(880, 0.45, 'sine', 0.28, 0.16);
  }

  playConfetti(): void {
    const sparkle = [783.99, 987.77, 1174.66, 1567.98];
    sparkle.forEach((n, idx) => {
      this.tone(n, 0.22, 'sine', idx * 0.055, 0.12);
    });
  }

  playBankTx(): void {
    this.tone(660, 0.12, 'triangle', 0, 0.12);
    this.tone(990, 0.18, 'sine', 0.07, 0.11);
  }

  playStartBonus(): void {
    const fanfare = [523.25, 659.25, 783.99, 1046.5];
    fanfare.forEach((n, idx) => {
      this.tone(n, idx === 3 ? 0.55 : 0.2, 'triangle', idx * 0.09, 0.17);
    });
  }
}

export const soundEngine = new SoundEngine();
