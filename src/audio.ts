import Phaser from 'phaser';

export type SfxKey =
  | 'sfx_throw'
  | 'sfx_tick'
  | 'sfx_explosion'
  | 'sfx_slash'
  | 'sfx_parry'
  | 'sfx_bounce'
  | 'sfx_dash'
  | 'sfx_pickup'
  | 'sfx_core_pickup'
  | 'sfx_score'
  | 'sfx_hit'
  | 'sfx_break'
  | 'sfx_warn'
  | 'sfx_laser'
  | 'sfx_meteor'
  | 'sfx_victory'
  | 'sfx_defeat'
  | 'sfx_click';

// Convert MIDI note number to frequency in Hz
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Procedural Web Audio API sound engine for 爆刃竞技狂欢.
 * Synthesizes an energetic 144-BPM cyber-arcade battle BGM loop and
 * multi-layered combat/arena SFX with zero external audio file dependencies.
 */
export class AudioManager {
  private sound: Phaser.Sound.BaseSoundManager;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private unlocked = false;
  public muted = false;

  // Lookahead step sequencer state (16th-note grid at 144 BPM)
  private bgmPlaying = false;
  private bgmTimerId: number | null = null;
  private nextStepTime = 0;
  private currentStep = 0;
  private readonly bpm = 144;
  private readonly stepDuration = 60 / 144 / 4; // ~0.10417s per 16th note

  // 64-step (4-bar) energetic D-minor cyber-arcade bassline (MIDI notes)
  // Chord progression: Dm -> Bb -> C -> A7 (repeats with intense drive)
  private readonly bassPattern: number[] = [
    // Bar 1: Dm (D2=38, D3=50, F2=41, A2=45)
    38, 38, 50, 38, 38, 50, 41, 45, 38, 38, 50, 38, 45, 43, 41, 40,
    // Bar 2: Bb (Bb1=34, Bb2=46, D2=38, F2=41)
    34, 34, 46, 34, 34, 46, 38, 41, 34, 34, 46, 34, 41, 43, 45, 46,
    // Bar 3: C (C2=36, C3=48, E2=40, G2=43)
    36, 36, 48, 36, 36, 48, 40, 43, 36, 36, 48, 36, 43, 45, 48, 43,
    // Bar 4: A7 / turnaround (A1=33, A2=45, C#2=37, E2=40)
    33, 33, 45, 33, 37, 37, 40, 40, 45, 43, 41, 40, 38, 40, 41, 45,
  ];

  // 128-step (8-bar) heroic arcade synth lead (0 = rest)
  private readonly leadPattern: number[] = [
    // Section A (bars 1-4): punchy rhythmic motif
    62, 0, 65, 0, 69, 0, 65, 62, 74, 0, 72, 0, 69, 0, 0, 0,
    70, 0, 69, 0, 65, 0, 62, 65, 70, 0, 72, 0, 74, 0, 0, 0,
    72, 0, 67, 0, 72, 0, 74, 76, 79, 0, 76, 0, 72, 0, 67, 0,
    69, 0, 69, 70, 69, 0, 67, 65, 64, 0, 67, 0, 69, 0, 73, 0,
    // Section B (bars 5-8): high-octane climax melody
    74, 0, 74, 76, 77, 0, 74, 0, 81, 0, 79, 77, 76, 0, 74, 0,
    70, 0, 74, 0, 77, 0, 82, 0, 81, 79, 77, 74, 70, 0, 74, 0,
    72, 0, 76, 0, 79, 0, 84, 0, 81, 79, 76, 72, 74, 76, 79, 0,
    81, 0, 79, 77, 76, 0, 73, 0, 69, 73, 76, 81, 85, 0, 81, 0,
  ];

  // 16-step arpeggio chord tones per bar (offsets from bar root)
  private readonly barChords: number[][] = [
    [62, 65, 69, 74], // Dm
    [58, 62, 65, 70], // Bb
    [60, 64, 67, 72], // C
    [57, 61, 64, 69], // A
  ];

  constructor(scene: Phaser.Scene, muted = false) {
    this.sound = scene.sound;
    this.muted = muted;
    this.sound.mute = muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      const phaserCtx = (this.sound as Phaser.Sound.WebAudioSoundManager)?.context;
      if (phaserCtx && typeof phaserCtx.createGain === 'function') {
        this.ctx = phaserCtx;
      } else {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.28;
      this.bgmGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.92;
      this.sfxGain.connect(this.masterGain);

      // Pre-generate 1.5s white noise buffer for drums, explosions, slashes, and crates
      const sr = this.ctx.sampleRate;
      const len = Math.floor(sr * 1.5);
      const buf = this.ctx.createBuffer(1, len, sr);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buf;
      return this.ctx;
    } catch {
      return null;
    }
  }

  public unlockAndStartBgm(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    this.unlocked = true;
    try {
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
    } catch {
      // Ignore autoplay errors before user gesture
    }

    if (!this.bgmPlaying) {
      this.startBgm();
    }
  }

  public startBgm(): void {
    const ctx = this.ensureContext();
    if (!ctx || this.bgmPlaying) return;

    this.bgmPlaying = true;
    this.currentStep = 0;
    this.nextStepTime = ctx.currentTime + 0.05;

    if (this.bgmTimerId !== null) {
      window.clearInterval(this.bgmTimerId);
    }

    this.bgmTimerId = window.setInterval(() => {
      this.scheduleBgmSteps();
    }, 25);
  }

  public stopBgm(): void {
    this.bgmPlaying = false;
    if (this.bgmTimerId !== null) {
      window.clearInterval(this.bgmTimerId);
      this.bgmTimerId = null;
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    this.sound.mute = this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.015);
    }
    if (!this.muted && this.unlocked) {
      try {
        if (this.ctx && this.ctx.state === 'suspended') {
          void this.ctx.resume();
        }
      } catch {
        // Ignore resume errors
      }
      if (!this.bgmPlaying) {
        this.startBgm();
      }
    }
    return this.muted;
  }

  private scheduleBgmSteps(): void {
    if (!this.bgmPlaying || !this.ctx || !this.bgmGain) return;
    if (this.ctx.state !== 'running') {
      // Keep nextStepTime aligned when browser hasn't unlocked audio yet
      this.nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }

    const lookahead = 0.14;
    // Guard against tab-background catchup storms
    if (this.nextStepTime < this.ctx.currentTime - 0.25) {
      this.nextStepTime = this.ctx.currentTime + 0.04;
    }

    while (this.nextStepTime < this.ctx.currentTime + lookahead) {
      this.triggerBgmStep(this.currentStep, this.nextStepTime);
      this.nextStepTime += this.stepDuration;
      this.currentStep = (this.currentStep + 1) % 128;
    }
  }

  private triggerBgmStep(step: number, time: number): void {
    if (!this.ctx || !this.bgmGain) return;

    const stepInBar = step % 16;
    const barInPhrase = Math.floor(step / 16) % 4;
    const isFillBar = step % 64 >= 60;

    // 1. Punchy electronic kick (four-on-the-floor + syncopated double kick)
    if (
      stepInBar === 0 ||
      stepInBar === 4 ||
      stepInBar === 8 ||
      stepInBar === 12 ||
      (barInPhrase === 3 && stepInBar === 14) ||
      (isFillBar && stepInBar % 2 === 0)
    ) {
      this.bgmKick(time);
    }

    // 2. Crisp cyber snare on beats 2 & 4 + snare fill at phrase end
    if (stepInBar === 4 || stepInBar === 12 || (isFillBar && stepInBar >= 12)) {
      this.bgmSnare(time, isFillBar ? 0.55 : 0.45);
    }

    // 3. Driving 16th-note hi-hats (open hat on offbeats)
    if (stepInBar % 2 === 0) {
      const open = stepInBar === 2 || stepInBar === 6 || stepInBar === 10 || stepInBar === 14;
      this.bgmHat(time, open);
    } else if (step >= 64) {
      // Extra 16th-note energy in Section B!
      this.bgmHat(time, false, 0.12);
    }

    // 4. Driving octave synth bass
    const bassNote = this.bassPattern[step % this.bassPattern.length];
    if (bassNote > 0) {
      this.bgmBass(time, midiToFreq(bassNote), this.stepDuration * 0.88);
    }

    // 5. Shimmering cyber arpeggio pulse
    const chord = this.barChords[barInPhrase];
    const arpNote = chord[stepInBar % chord.length];
    if (stepInBar % 2 === 0) {
      this.bgmArp(time, midiToFreq(arpNote), this.stepDuration * 1.15);
    }

    // 6. Heroic arcade lead melody
    const leadNote = this.leadPattern[step % this.leadPattern.length];
    if (leadNote > 0) {
      const dur = stepInBar === 12 ? this.stepDuration * 2.6 : this.stepDuration * 1.6;
      this.bgmLead(time, midiToFreq(leadNote), dur);
    }
  }

  private bgmKick(time: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.085);
    g.gain.setValueAtTime(0.85, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    osc.connect(g);
    g.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.15);
  }

  private bgmSnare(time: number, vol = 0.45): void {
    if (!this.ctx || !this.bgmGain || !this.noiseBuffer) return;
    // Noise snap
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, time);
    filter.Q.value = 0.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.bgmGain);
    src.start(time);
    src.stop(time + 0.12);

    // Snare body tone
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, time);
    osc.frequency.exponentialRampToValueAtTime(115, time + 0.06);
    og.gain.setValueAtTime(vol * 0.55, time);
    og.gain.exponentialRampToValueAtTime(0.001, time + 0.07);
    osc.connect(og);
    og.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + 0.08);
  }

  private bgmHat(time: number, open: boolean, vol?: number): void {
    if (!this.ctx || !this.bgmGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(open ? 7200 : 9000, time);
    const g = this.ctx.createGain();
    const peak = vol ?? (open ? 0.22 : 0.16);
    const dur = open ? 0.08 : 0.032;
    g.gain.setValueAtTime(peak, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.bgmGain);
    src.start(time);
    src.stop(time + dur + 0.01);
  }

  private bgmBass(time: number, freq: number, dur: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920, time);
    filter.frequency.exponentialRampToValueAtTime(280, time + dur);
    filter.Q.value = 3.2;
    g.gain.setValueAtTime(0.36, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  private bgmArp(time: number, freq: number, dur: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(0.11, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(g);
    g.connect(this.bgmGain);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  private bgmLead(time: number, freq: number, dur: number): void {
    if (!this.ctx || !this.bgmGain) return;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);
    osc2.type = 'sawtooth';
    osc2.frequency.setValueAtTime(freq * 1.004, time); // slight detune for arcade fatness

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(3200, time);
    filter.frequency.exponentialRampToValueAtTime(1400, time + dur);

    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(0.18, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(g);
    g.connect(this.bgmGain);
    osc.start(time);
    osc2.start(time);
    osc.stop(time + dur + 0.01);
    osc2.stop(time + dur + 0.01);
  }

  public play(key: SfxKey, volume = 0.7, rate = 1): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxGain) return;
    if (ctx.state === 'suspended') {
      try {
        void ctx.resume();
      } catch {
        return;
      }
    }

    const now = ctx.currentTime;
    const vol = Phaser.Math.Clamp(volume, 0.05, 1.2);
    const pitch = Phaser.Math.Clamp(rate, 0.5, 2.0);

    try {
      switch (key) {
        case 'sfx_throw':
          this.sfxThrow(now, vol, pitch);
          break;
        case 'sfx_tick':
          this.sfxTick(now, vol, pitch);
          break;
        case 'sfx_explosion':
          this.sfxExplosion(now, vol, pitch);
          break;
        case 'sfx_slash':
          this.sfxSlash(now, vol, pitch);
          break;
        case 'sfx_hit':
          this.sfxHit(now, vol, pitch);
          break;
        case 'sfx_parry':
          this.sfxParry(now, vol, pitch);
          break;
        case 'sfx_dash':
          this.sfxDash(now, vol, pitch);
          break;
        case 'sfx_pickup':
          this.sfxPickup(now, vol, pitch);
          break;
        case 'sfx_core_pickup':
          this.sfxCorePickup(now, vol, pitch);
          break;
        case 'sfx_score':
          this.sfxScore(now, vol);
          break;
        case 'sfx_break':
          this.sfxBreak(now, vol, pitch);
          break;
        case 'sfx_warn':
          this.sfxWarn(now, vol);
          break;
        case 'sfx_laser':
          this.sfxLaser(now, vol);
          break;
        case 'sfx_meteor':
          this.sfxMeteor(now, vol);
          break;
        case 'sfx_bounce':
          this.sfxBounce(now, vol, pitch);
          break;
        case 'sfx_victory':
          this.sfxVictory(now, vol);
          break;
        case 'sfx_defeat':
          this.sfxDefeat(now, vol);
          break;
        case 'sfx_click':
          this.sfxClick(now, vol, pitch);
          break;
      }
    } catch {
      // Ignore transient WebAudio scheduling errors
    }
  }

  // --- Rich Layered Procedural SFX ---

  private sfxThrow(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    // Air whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520 * pitch, t);
    bp.frequency.exponentialRampToValueAtTime(2200 * pitch, t + 0.14);
    bp.Q.value = 1.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.32 * vol, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.24);

    // Rising whistle arc
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(860 * pitch, t + 0.12);
    osc.frequency.exponentialRampToValueAtTime(520 * pitch, t + 0.22);
    og.gain.setValueAtTime(0.18 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(og);
    og.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.23);
  }

  private sfxTick(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1180 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(920 * pitch, t + 0.035);
    g.gain.setValueAtTime(0.18 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.05);
  }

  private sfxExplosion(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    // Layer 1: Deep sub-bass boom
    const sub = this.ctx.createOscillator();
    const subG = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135 * pitch, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.36);
    subG.gain.setValueAtTime(0.85 * vol, t);
    subG.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    sub.connect(subG);
    subG.connect(this.sfxGain);
    sub.start(t);
    sub.stop(t + 0.44);

    // Layer 2: Punchy mid crunch
    const mid = this.ctx.createOscillator();
    const midG = this.ctx.createGain();
    mid.type = 'sawtooth';
    mid.frequency.setValueAtTime(220 * pitch, t);
    mid.frequency.exponentialRampToValueAtTime(45, t + 0.22);
    midG.gain.setValueAtTime(0.38 * vol, t);
    midG.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    mid.connect(midG);
    midG.connect(this.sfxGain);
    mid.start(t);
    mid.stop(t + 0.25);

    // Layer 3: Filtered explosion roar noise
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2400 * pitch, t);
    lp.frequency.exponentialRampToValueAtTime(180, t + 0.46);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.68 * vol, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.5);
  }

  private sfxSlash(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    // Crisp air-slicing whoosh
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3400 * pitch, t);
    bp.frequency.exponentialRampToValueAtTime(700 * pitch, t + 0.13);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.45 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.15);

    // Metallic blade glint
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(420 * pitch, t + 0.1);
    og.gain.setValueAtTime(0.22 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
    osc.connect(og);
    og.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private sfxHit(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    // Heavy impact thud
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.12);
    g.gain.setValueAtTime(0.65 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.15);

    // Crisp slice/slap crack
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600 * pitch, t);
    bp.Q.value = 1.0;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.48 * vol, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.09);
  }

  private sfxParry(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain) return;
    // Metallic clang harmonics (inharmonic ring)
    const freqs = [980, 1520, 2380, 3420];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f * pitch, t);
      osc.frequency.exponentialRampToValueAtTime(f * pitch * 0.96, t + 0.28);
      const amp = (0.34 / (idx + 1)) * vol;
      g.gain.setValueAtTime(amp, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24 + idx * 0.04);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  private sfxDash(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900 * pitch, t);
    bp.frequency.exponentialRampToValueAtTime(3200 * pitch, t + 0.16);
    bp.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.36 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.2);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(760 * pitch, t + 0.14);
    og.gain.setValueAtTime(0.18 * vol, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    osc.connect(og);
    og.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  private sfxPickup(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const notes = [72, 76, 79, 84];
    notes.forEach((n, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const start = t + i * 0.045;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(n) * pitch, start);
      g.gain.setValueAtTime(0.28 * vol, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.12);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + 0.13);
    });
  }

  private sfxCorePickup(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain) return;
    // Heroic bright energy-core grab chime
    const notes = [69, 74, 78, 81, 86];
    notes.forEach((n, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const start = t + i * 0.05;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i % 2 === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(n) * pitch, start);
      g.gain.setValueAtTime(0.22 * vol, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(start);
      osc.stop(start + 0.24);
    });
  }

  private sfxScore(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    // Triumphant arcade score fanfare
    const melody = [
      { n: 74, dt: 0, dur: 0.11 },
      { n: 78, dt: 0.09, dur: 0.11 },
      { n: 81, dt: 0.18, dur: 0.12 },
      { n: 86, dt: 0.28, dur: 0.34 },
    ];
    for (const m of melody) {
      const osc = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc2.type = 'triangle';
      const f = midiToFreq(m.n);
      osc.frequency.setValueAtTime(f, t + m.dt);
      osc2.frequency.setValueAtTime(f * 0.5, t + m.dt);
      g.gain.setValueAtTime(0.24 * vol, t + m.dt);
      g.gain.exponentialRampToValueAtTime(0.001, t + m.dt + m.dur);
      osc.connect(g);
      osc2.connect(g);
      g.connect(this.sfxGain);
      osc.start(t + m.dt);
      osc2.start(t + m.dt);
      osc.stop(t + m.dt + m.dur + 0.02);
      osc2.stop(t + m.dt + m.dur + 0.02);
    }
  }

  private sfxBreak(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    // Staggered woody splinter cracks
    [0, 0.03, 0.065].forEach((offset, idx) => {
      if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime((620 + idx * 240) * pitch, t + offset);
      bp.Q.value = 2.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime((0.42 - idx * 0.08) * vol, t + offset);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.07);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.sfxGain);
      src.start(t + offset);
      src.stop(t + offset + 0.08);
    });
  }

  private sfxWarn(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    // Double urgent sci-fi alarm pulse
    [0, 0.16].forEach((offset) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(740, t + offset);
      osc.frequency.linearRampToValueAtTime(1040, t + offset + 0.11);
      g.gain.setValueAtTime(0.22 * vol, t + offset);
      g.gain.exponentialRampToValueAtTime(0.001, t + offset + 0.13);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t + offset);
      osc.stop(t + offset + 0.14);
    });
  }

  private sfxLaser(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1480, t);
    osc.frequency.exponentialRampToValueAtTime(220, t + 0.28);
    g.gain.setValueAtTime(0.32 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  private sfxMeteor(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    // Heavy seismic crash
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.28);
    g.gain.setValueAtTime(0.75 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.34);

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1400, t);
    lp.frequency.exponentialRampToValueAtTime(220, t + 0.26);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.45 * vol, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.3);
  }

  private sfxBounce(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(720 * pitch, t + 0.14);
    g.gain.setValueAtTime(0.38 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  private sfxVictory(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const notes = [
      { n: 62, dt: 0, dur: 0.12 },
      { n: 66, dt: 0.11, dur: 0.12 },
      { n: 69, dt: 0.22, dur: 0.12 },
      { n: 74, dt: 0.33, dur: 0.16 },
      { n: 73, dt: 0.48, dur: 0.12 },
      { n: 74, dt: 0.6, dur: 0.45 },
    ];
    for (const m of notes) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(midiToFreq(m.n), t + m.dt);
      g.gain.setValueAtTime(0.24 * vol, t + m.dt);
      g.gain.exponentialRampToValueAtTime(0.001, t + m.dt + m.dur);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t + m.dt);
      osc.stop(t + m.dt + m.dur + 0.02);
    }
  }

  private sfxDefeat(t: number, vol: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const notes = [
      { n: 69, dt: 0, dur: 0.18 },
      { n: 67, dt: 0.18, dur: 0.18 },
      { n: 65, dt: 0.36, dur: 0.18 },
      { n: 62, dt: 0.54, dur: 0.45 },
    ];
    for (const m of notes) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(m.n), t + m.dt);
      g.gain.setValueAtTime(0.22 * vol, t + m.dt);
      g.gain.exponentialRampToValueAtTime(0.001, t + m.dt + m.dur);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t + m.dt);
      osc.stop(t + m.dt + m.dur + 0.02);
    }
  }

  private sfxClick(t: number, vol: number, pitch: number): void {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(840 * pitch, t);
    osc.frequency.exponentialRampToValueAtTime(420 * pitch, t + 0.045);
    g.gain.setValueAtTime(0.26 * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.06);
  }
}
