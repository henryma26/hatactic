/**
 * Lightweight Web Audio synthesizer for crisp tactical retro-modern SFX.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensure(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(freq: number, endFreq: number, dur: number, type: OscillatorType, vol = 0.08, delay = 0): void {
    const ctx = this.ensure();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + dur);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  select(): void {
    this.tone(520, 740, 0.06, 'triangle', 0.07);
  }

  cancel(): void {
    this.tone(360, 220, 0.07, 'triangle', 0.06);
  }

  step(): void {
    this.tone(180, 120, 0.045, 'square', 0.03);
  }

  hit(isCounter = false): void {
    this.tone(isCounter ? 240 : 190, 62, 0.14, 'sawtooth', 0.1);
    if (isCounter) {
      this.tone(680, 1020, 0.11, 'triangle', 0.08, 0.03);
    }
  }

  heal(): void {
    this.tone(440, 440, 0.12, 'sine', 0.07, 0);
    this.tone(554, 554, 0.12, 'sine', 0.07, 0.07);
    this.tone(659, 880, 0.18, 'triangle', 0.08, 0.14);
  }

  summon(): void {
    this.tone(294, 440, 0.14, 'triangle', 0.08, 0);
    this.tone(440, 587, 0.14, 'triangle', 0.08, 0.08);
    this.tone(587, 880, 0.24, 'sine', 0.09, 0.16);
  }

  capture(): void {
    this.tone(523, 659, 0.12, 'triangle', 0.07, 0);
    this.tone(784, 1046, 0.18, 'triangle', 0.07, 0.1);
  }

  turnPlayer(): void {
    this.tone(392, 392, 0.11, 'triangle', 0.06, 0);
    this.tone(523, 523, 0.16, 'triangle', 0.07, 0.09);
  }

  turnEnemy(): void {
    this.tone(246, 200, 0.16, 'sawtooth', 0.05, 0);
    this.tone(196, 146, 0.22, 'sawtooth', 0.05, 0.12);
  }

  victory(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => this.tone(n, n, 0.22, 'triangle', 0.08, i * 0.11));
  }

  defeat(): void {
    const notes = [392, 349, 311, 261];
    notes.forEach((n, i) => this.tone(n, n * 0.96, 0.26, 'sawtooth', 0.06, i * 0.14));
  }
}

export const sound = new SoundEngine();
