/**
 * Web Audio synthesizer for MYNER · Mr. Winks' Gold Scale:
 * - Warm frontier acoustic pluck + chord + upright bass background loop
 * - Attempts immediate start + unlocks reliably on click/pointerdown/touchstart/keydown
 * - Velocity-scaled brass collision clinks, geode cracks, scale creaks, golden chords & chain snap
 */
type AudioStateListener = (state: { muted: boolean; running: boolean }) => void;

class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private muted = false;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private lastClinkAt = 0;
  private lifecycleAttached = false;
  private listeners = new Set<AudioStateListener>();

  // Playful 32-step G-major Gold Rush frontier melody (Hz)
  private readonly melodyHz: readonly (number | null)[] = [
    392.0, null, 493.88, 587.33,
    659.25, null, 587.33, 493.88,
    523.25, null, 440.0, 493.88,
    587.33, 523.25, 493.88, null,
    392.0, null, 493.88, 587.33,
    783.99, null, 659.25, 587.33,
    523.25, 493.88, 440.0, 369.99,
    392.0, null, 493.88, null,
  ];

  private readonly bassHz: readonly (number | null)[] = [
    196.0, null, 246.94, null,
    146.83, null, 196.0, null,
    130.81, null, 164.81, null,
    146.83, null, 185.0, null,
    196.0, null, 246.94, null,
    164.81, null, 196.0, null,
    130.81, null, 146.83, null,
    196.0, null, 146.83, null,
  ];

  // Warm off-beat saloon chord strums (G, D, C, D)
  private readonly chordTriads: readonly (readonly number[] | null)[] = [
    null, [392.0, 493.88, 587.33], null, [392.0, 493.88, 587.33],
    null, [293.66, 369.99, 440.0], null, [293.66, 369.99, 440.0],
    null, [261.63, 329.63, 392.0], null, [261.63, 329.63, 392.0],
    null, [293.66, 369.99, 440.0], null, [293.66, 369.99, 440.0],
    null, [392.0, 493.88, 587.33], null, [392.0, 493.88, 587.33],
    null, [329.63, 392.0, 493.88], null, [329.63, 392.0, 493.88],
    null, [261.63, 329.63, 392.0], null, [293.66, 369.99, 440.0],
    null, [392.0, 493.88, 587.33], null, null,
  ];

  public subscribe(listener: AudioStateListener): () => void {
    this.listeners.add(listener);
    listener({ muted: this.muted, running: this.isRunning() });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitState(): void {
    const payload = { muted: this.muted, running: this.isRunning() };
    for (const l of this.listeners) l(payload);
  }

  public isRunning(): boolean {
    return !this.muted && this.ctx?.state === 'running' && this.musicTimer !== null;
  }

  public attachLifecycle(): () => void {
    if (typeof window === 'undefined' || this.lifecycleAttached) {
      return () => {};
    }
    this.lifecycleAttached = true;

    // Try auto-starting immediately (succeeds when browser autoplay policy allows it)
    this.unlockAndStartMusic();

    const handleGesture = () => {
      if (!this.muted) {
        this.unlockAndStartMusic();
      }
    };

    const handleVisibility = () => {
      if (!this.ctx) return;
      if (document.hidden) {
        this.stopMusicLoop();
        void this.ctx.suspend().then(() => this.emitState());
      } else if (!this.muted) {
        void this.ctx.resume().then(() => {
          this.startMusicLoop();
          this.emitState();
        });
      }
    };

    const events: (keyof WindowEventMap)[] = ['pointerdown', 'mousedown', 'click', 'touchstart', 'keydown'];
    events.forEach((evt) => window.addEventListener(evt, handleGesture, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleGesture, { capture: true }));
      document.removeEventListener('visibilitychange', handleVisibility);
      this.stopMusicLoop();
      this.lifecycleAttached = false;
    };
  }

  private ensureGraph(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;

      this.ctx = new AudioCtx();
      this.ctx.onstatechange = () => {
        if (this.ctx?.state === 'running' && !this.muted && !document.hidden) {
          this.startMusicLoop();
        }
        this.emitState();
      };

      const compressor = this.ctx.createDynamicsCompressor();
      compressor.threshold.value = -12;
      compressor.knee.value = 16;
      compressor.ratio.value = 3.5;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.95;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.56;

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.92;

      this.musicGain.connect(compressor);
      this.sfxGain.connect(compressor);
      compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  public unlockAndStartMusic(): void {
    if (this.muted) return;
    const ctx = this.ensureGraph();
    if (!ctx) return;

    const finishUnlock = () => {
      if (!this.muted && !document.hidden && ctx.state === 'running') {
        this.startMusicLoop();
      }
      this.emitState();
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(finishUnlock).catch(() => this.emitState());
    } else {
      finishUnlock();
    }
  }

  private withReadyContext(fn: (ctx: AudioContext, sfxOut: GainNode) => void): void {
    if (this.muted) return;
    const ctx = this.ensureGraph();
    if (!ctx || !this.sfxGain) return;
    const sfxOut = this.sfxGain;

    if (ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          if (!this.muted) {
            this.startMusicLoop();
            this.emitState();
            fn(ctx, sfxOut);
          }
        })
        .catch(() => {});
    } else {
      this.startMusicLoop();
      fn(ctx, sfxOut);
    }
  }

  private startMusicLoop(): void {
    if (this.muted || this.musicTimer !== null || typeof window === 'undefined') return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    const stepMs = 250; // Cheerful 120 BPM Gold Rush frontier acoustic bounce
    this.playMusicBeat();
    this.musicTimer = window.setInterval(() => {
      if (this.muted || document.hidden || this.ctx?.state !== 'running') return;
      this.playMusicBeat();
    }, stepMs);
    this.emitState();
  }

  private stopMusicLoop(): void {
    if (this.musicTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
      this.emitState();
    }
  }

  private playMusicBeat(): void {
    const ctx = this.ctx;
    const musicOut = this.musicGain;
    if (!ctx || !musicOut || ctx.state !== 'running') return;

    const now = ctx.currentTime + 0.01;
    const idx = this.musicStep % this.melodyHz.length;
    this.musicStep++;

    // 1. Acoustic banjo/guitar melody pluck
    const mel = this.melodyHz[idx];
    if (mel) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(mel, now);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.frequency.exponentialRampToValueAtTime(880, now + 0.28);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.36, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(musicOut);
      osc.start(now);
      osc.stop(now + 0.36);
    }

    // 2. Warm upright bass pluck
    const bass = this.bassHz[idx];
    if (bass) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(bass, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.42, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

      osc.connect(gain);
      gain.connect(musicOut);
      osc.start(now);
      osc.stop(now + 0.4);
    }

    // 3. Soft off-beat saloon chord strum
    const chord = this.chordTriads[idx];
    if (chord) {
      chord.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        const t = now + i * 0.012;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, t);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(1400, t);

        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(0.11, t + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(musicOut);
        osc.start(t);
        osc.stop(t + 0.18);
      });
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    // If unmuted but browser still had AudioContext suspended, clicking the speaker unlocks it instead of muting!
    if (!this.muted && this.ctx?.state !== 'running') {
      this.unlockAndStartMusic();
      this.playWoodTap();
      return false;
    }

    this.muted = !this.muted;
    const ctx = this.ensureGraph();
    if (ctx && this.masterGain) {
      const now = ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.95, now, 0.025);
    }
    if (this.muted) {
      this.stopMusicLoop();
    } else {
      this.unlockAndStartMusic();
      this.playWoodTap();
    }
    this.emitState();
    return this.muted;
  }

  public playWoodTap(): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(145, now + 0.055);

      gain.gain.setValueAtTime(0.28, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.07);
    });
  }

  public playScanBeep(): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      [880, 1175].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.075;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.24, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
        osc.connect(gain);
        gain.connect(out);
        osc.start(t);
        osc.stop(t + 0.11);
      });
    });
  }

  public playCollisionClink(impactSpeed: number, massTier: 'light' | 'medium' | 'heavy' = 'medium'): void {
    const nowMs = performance.now();
    if (nowMs - this.lastClinkAt < 48) return;
    this.lastClinkAt = nowMs;

    this.withReadyContext((ctx, out) => {
      const clamped = Math.min(1, Math.max(0.22, impactSpeed / 10));
      const now = ctx.currentTime;
      const baseFreq = massTier === 'heavy' ? 420 : massTier === 'light' ? 940 : 660;

      [1, 2.38].forEach((ratio, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = i === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(baseFreq * ratio * (0.95 + Math.random() * 0.1), now);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * ratio * 0.88, now + 0.15);

        const amp = (i === 0 ? 0.3 : 0.15) * clamped;
        gain.gain.setValueAtTime(amp, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + (massTier === 'heavy' ? 0.2 : 0.14));

        osc.connect(gain);
        gain.connect(out);
        osc.start(now);
        osc.stop(now + 0.22);
      });

      if (massTier === 'heavy') {
        const sub = ctx.createOscillator();
        const subGain = ctx.createGain();
        sub.type = 'sine';
        sub.frequency.setValueAtTime(140, now);
        sub.frequency.exponentialRampToValueAtTime(52, now + 0.14);
        subGain.gain.setValueAtTime(0.36 * clamped, now);
        subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        sub.connect(subGain);
        subGain.connect(out);
        sub.start(now);
        sub.stop(now + 0.16);
      }
    });
  }

  public playGeodeCrack(isHollow: boolean): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const bufferSize = Math.floor(ctx.sampleRate * 0.1);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isHollow ? 2200 : 1100, now);
      filter.Q.setValueAtTime(1.8, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.4, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      noise.start(now);

      const notes = isHollow ? [1046, 1318] : [523, 784, 1046];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const oscGain = ctx.createGain();
        osc.type = 'sine';
        const t = now + 0.03 + idx * 0.045;
        osc.frequency.setValueAtTime(freq, t);
        oscGain.gain.setValueAtTime(0.22, t);
        oscGain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
        osc.connect(oscGain);
        oscGain.connect(out);
        osc.start(t);
        osc.stop(t + 0.22);
      });
    });
  }

  public playScaleCreak(): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(195, now);
      osc.frequency.linearRampToValueAtTime(150, now + 0.18);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(620, now);
      filter.Q.setValueAtTime(4, now);

      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.21);
    });
  }

  public playGoldenZone(): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      [587.33, 739.99, 880, 1174.66].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.24, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
        osc.connect(gain);
        gain.connect(out);
        osc.start(t);
        osc.stop(t + 0.38);
      });
    });
  }

  public playChainSnap(): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const bufferSize = Math.floor(ctx.sampleRate * 0.2);
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.22));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(850, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.48, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(out);
      noise.start(now);

      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.38);
      oGain.gain.setValueAtTime(0.25, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(oGain);
      oGain.connect(out);
      osc.start(now);
      osc.stop(now + 0.42);
    });
  }

  public playCashOut(isEureka: boolean): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const notes = isEureka
        ? [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98]
        : [523.25, 659.25, 783.99, 1046.5];

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        const t = now + idx * 0.065;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.28, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        osc.connect(gain);
        gain.connect(out);
        osc.start(t);
        osc.stop(t + 0.32);
      });
    });
  }

  public playReceiptStamp(): void {
    this.withReadyContext((ctx, out) => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(185, now);
      osc.frequency.exponentialRampToValueAtTime(60, now + 0.1);
      gain.gain.setValueAtTime(0.35, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.12);
    });
  }
}

export const soundEngine = new SoundEngine();
