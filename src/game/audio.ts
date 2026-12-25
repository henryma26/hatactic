/**
 * Lightweight Web Audio synthesizer + HTMLAudio BGM / file-backed SFX engine.
 * Supports relative paths (./assets/audio/...) for GitHub Pages compatibility.
 */

const UNIT_ATTACK_SFX: Record<string, string> = {
  player_commander: './assets/audio/sfx/main_smash.mp3',
};

export const STAGE_BGM: Record<number, string> = {
  1: './assets/audio/bgm/bgm1_relax.mp3',
};

class SoundEngine {
  private ctx: AudioContext | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private currentBgmUrl: string | null = null;
  private sfxBuffers = new Map<string, AudioBuffer>();
  private sfxLoading = new Set<string>();
  public muted = false;

  private ensure(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.bgmAudio) return;
    if (muted) {
      this.bgmAudio.pause();
    } else if (this.currentBgmUrl) {
      this.bgmAudio.play().catch(() => {});
    }
  }

  public playBgm(url: string | null): void {
    if (!url) {
      this.stopBgm();
      return;
    }
    if (this.currentBgmUrl === url && this.bgmAudio) {
      if (!this.muted && this.bgmAudio.paused) {
        this.bgmAudio.play().catch(() => {});
      }
      return;
    }
    this.stopBgm();
    this.currentBgmUrl = url;
    const audio = new Audio(url);
    audio.loop = true;
    audio.volume = 0.36;
    audio.preload = 'auto';
    this.bgmAudio = audio;
    if (!this.muted) {
      audio.play().catch(() => {});
    }
  }

  public stopBgm(): void {
    if (this.bgmAudio) {
      this.bgmAudio.pause();
      this.bgmAudio.currentTime = 0;
      this.bgmAudio = null;
    }
    this.currentBgmUrl = null;
  }

  public pauseBgm(): void {
    this.bgmAudio?.pause();
  }

  /** Preload a short SFX file into Web Audio buffer cache for zero-latency playback */
  public preloadSfx(url: string): void {
    if (this.sfxBuffers.has(url) || this.sfxLoading.has(url)) return;
    const ctx = this.ensure();
    if (!ctx) return;
    this.sfxLoading.add(url);
    fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject()))
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.sfxBuffers.set(url, decoded);
      })
      .catch(() => {})
      .finally(() => {
        this.sfxLoading.delete(url);
      });
  }

  public playSfxFile(url: string, volume = 0.72): boolean {
    if (this.muted) return true;
    const ctx = this.ensure();
    const buf = this.sfxBuffers.get(url);
    if (ctx && buf) {
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      return true;
    }
    // Kick off Web Audio preload for next time and play immediately via HTMLAudio fallback
    this.preloadSfx(url);
    try {
      const el = new Audio(url);
      el.volume = Math.min(1, volume);
      el.play().catch(() => {});
      return true;
    } catch {
      return false;
    }
  }

  public attackForUnit(spriteKey: string, isCounter = false): void {
    const sfxUrl = UNIT_ATTACK_SFX[spriteKey];
    if (sfxUrl) {
      const ok = this.playSfxFile(sfxUrl, isCounter ? 0.85 : 0.75);
      if (ok) {
        if (isCounter) this.tone(680, 1020, 0.11, 'triangle', 0.06, 0.03);
        return;
      }
    }
    this.hit(isCounter);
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
