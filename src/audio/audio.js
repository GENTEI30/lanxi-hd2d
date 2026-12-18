/**
 * 程序化音频（WebAudio）：零音频文件。
 *  - 背景乐：按曲目（标题 / 村庄 / 山径 / 战斗 / 首领 / 结局）以 16 分音符步进前瞻调度
 *    合成"拨弦（仿筝）/ 铺底 / 低音 / 鼓"四类声部，由五声音阶与和弦进行驱动。
 *  - 音效：确认、翻页、脚步、开箱、遇敌、命中、破防、治疗、胜利、失败、存档、转场。
 */

const NOTE = (m) => 440 * Math.pow(2, (m - 69) / 12);
const PENTA = {
  dmaj: [62, 64, 66, 69, 71, 74, 76, 78, 81, 83],
  dmin: [62, 64, 65, 67, 69, 70, 72, 74, 76, 77],
  emin: [64, 67, 69, 71, 74, 76, 79, 81, 83, 86],
  amin: [57, 60, 62, 64, 67, 69, 72, 74, 76, 79],
  cmin: [60, 63, 65, 67, 70, 72, 75, 77, 79, 82],
};

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TRACKS = {
  title: {
    bpm: 66, root: 57, scale: PENTA.amin, seed: 101, bars: 8,
    chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], // Am F C G
    inst: { pluck: 0.26, pad: 0.2, bass: 0.18, drums: 0, arp: 0.1 }, padWave: 'triangle', density: 0.42, octave: 12, drone: true,
  },
  village: {
    bpm: 92, root: 62, scale: PENTA.dmaj, seed: 202, bars: 8,
    chords: [[62, 66, 69], [59, 62, 66], [55, 59, 62], [57, 61, 64]], // D Bm G A
    inst: { pluck: 0.3, pad: 0.14, bass: 0.22, drums: 0.09, arp: 0.1 }, padWave: 'triangle', density: 0.56, octave: 12,
  },
  wild: {
    bpm: 78, root: 52, scale: PENTA.emin, seed: 303, bars: 8,
    chords: [[52, 55, 59], [48, 52, 55], [50, 54, 57], [47, 50, 54]], // Em C D B
    inst: { pluck: 0.2, pad: 0.22, bass: 0.2, drums: 0.05, arp: 0.14 }, padWave: 'sine', density: 0.4, octave: 12, drone: true, wind: true,
  },
  battle: {
    bpm: 132, root: 62, scale: PENTA.dmin, seed: 404, bars: 4,
    chords: [[50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 49, 52]], // Dm Bb C A
    inst: { pluck: 0.22, pad: 0.1, bass: 0.3, drums: 0.24, arp: 0.2 }, padWave: 'sawtooth', density: 0.72, octave: 12, drive: true, arp16: true,
  },
  boss: {
    bpm: 148, root: 61, scale: PENTA.cmin, seed: 505, bars: 4,
    chords: [[49, 52, 56], [45, 49, 52], [47, 51, 54], [44, 48, 51]], // C#m A B G#
    inst: { pluck: 0.2, pad: 0.14, bass: 0.32, drums: 0.3, arp: 0.22 }, padWave: 'sawtooth', density: 0.8, octave: 12, drive: true, arp16: true,
  },
  ending: {
    bpm: 72, root: 62, scale: PENTA.dmaj, seed: 606, bars: 8,
    chords: [[62, 66, 69], [55, 59, 62], [57, 61, 64], [59, 62, 66]], // D G A Bm
    inst: { pluck: 0.3, pad: 0.24, bass: 0.2, drums: 0.04, arp: 0.14 }, padWave: 'triangle', density: 0.48, octave: 12, drone: true,
  },
};

const STEPS_PER_BAR = 16;

export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.volume = 0.8;
    this.musicVolume = 0.62;
    this.sfxVolume = 0.75;
    this.muted = false;
    this.trackName = null;
    this.track = null;
    this.step = 0;
    this.nextTime = 0;
    this.rng = null;
    this.melody = [];
    this.melodyIdx = 0;
  }

  get available() { return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext); }

  /** 必须在用户手势中调用（首次按键时）。 */
  unlock() {
    if (!this.available) return;
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.volume;
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.01; comp.release.value = 0.2;
        this.master.connect(comp); comp.connect(this.ctx.destination);
        this.musicBus = this.ctx.createGain(); this.musicBus.gain.value = this.musicVolume; this.musicBus.connect(this.master);
        this.sfxBus = this.ctx.createGain(); this.sfxBus.gain.value = this.sfxVolume; this.sfxBus.connect(this.master);
        if (this._pending) { const t = this._pending; this._pending = null; this.setTrack(t); }
      } catch (e) { console.warn('[audio] 初始化失败', e); this.ctx = null; }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }
  toggleMute() { this.setMuted(!this.muted); return this.muted; }

  // -------------------------------------------------------------------------
  // 曲目
  // -------------------------------------------------------------------------
  setTrack(name) {
    if (this.trackName === name) return;
    this.trackName = name;
    if (!this.ctx) { this._pending = name; return; }
    this.track = TRACKS[name] || null;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.12;
    this.melodyIdx = 0;
    if (this.track) {
      this.rng = rng(this.track.seed);
      this._compose();
    }
  }

  _compose() {
    const t = this.track, r = this.rng, sc = t.scale;
    // 每小节 16 步：按密度生成拨弦旋律（五声音阶 + 少量经过音），四小节一乐句、末句留白
    const total = t.bars * STEPS_PER_BAR;
    const mel = new Array(total).fill(null);
    let deg = 4;
    for (let bar = 0; bar < t.bars; bar++) {
      const phrase = bar % 4;
      const scaleFactor = phrase === 3 ? 0.55 : phrase === 0 ? 0.8 : 1;
      for (let s = 0; s < STEPS_PER_BAR; s++) {
        const strong = s % 4 === 0 || s === 6 || s === 10 || s === 14;
        const p = (strong ? 0.72 : t.density * 0.62) * scaleFactor;
        if (r() < p) {
          deg += Math.round((r() - 0.45) * 3.2);
          deg = Math.max(0, Math.min(sc.length - 1, deg));
          mel[bar * STEPS_PER_BAR + s] = sc[deg] + 12;
          if (r() < 0.18 && s < 14) { // 倚音/连音
            mel[bar * STEPS_PER_BAR + s + 1] = sc[Math.max(0, deg - 1)] + 12;
            s++;
          }
        }
      }
    }
    this.melody = mel;
  }

  update() {
    if (!this.ctx || !this.track || this.ctx.state !== 'running') return;
    const t = this.track, stepDur = 60 / t.bpm / 4;
    const horizon = this.ctx.currentTime + 0.22;
    let guard = 0;
    while (this.nextTime < horizon && guard++ < 24) {
      this._scheduleStep(this.step, this.nextTime, stepDur);
      this.step = (this.step + 1) % (t.bars * STEPS_PER_BAR);
      this.nextTime += stepDur;
    }
  }

  _scheduleStep(step, time, dur) {
    const t = this.track, ctx = this.ctx, inst = t.inst;
    const bar = Math.floor(step / STEPS_PER_BAR), s = step % STEPS_PER_BAR;
    const chord = t.chords[bar % t.chords.length];
    const inBar = s === 0;
    // 铺底（每小节起点）
    if (inBar && inst.pad > 0) {
      const barDur = dur * STEPS_PER_BAR;
      for (const m of chord) this._pad(m, time, barDur * 0.98, inst.pad, t.padWave || 'triangle');
      if (t.drone) this._pad(chord[0] - 12, time, dur * STEPS_PER_BAR * 1.0, inst.pad * 0.7, 'sine');
    }
    // 低音
    if (inst.bass > 0) {
      const bassPat = t.inst.drive ? [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 1] : [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0];
      const oct = s === 14 ? 7 : 0;
      if (bassPat[s]) this._bass(chord[0] - 24 + oct + (s === 6 || s === 10 ? 12 : 0), time, dur * 1.7, inst.bass);
    }
    // 鼓
    if (inst.drums > 0) {
      if (s === 0 || s === 8 || (t.inst.drive && (s === 6 || s === 11 || s === 14))) this._kick(time, inst.drums);
      if (s === 4 || s === 12) this._snare(time, inst.drums * 0.8);
      if (s % 2 === 0 || (t.inst.drive && s % 2 === 1)) this._hat(time, inst.drums * (s % 4 === 2 ? 0.5 : 0.28));
    }
    // 拨弦旋律
    const m = this.melody[step];
    if (m && inst.pluck > 0) this._pluck(m, time, dur * 2.6, inst.pluck);
    // 分解和弦
    if (inst.arp > 0 && (t.arp16 ? true : s % 4 === 2)) {
      const notes = [chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[1] + 24];
      const n = notes[(s + (t.arp16 ? Math.floor(step / 4) : bar)) % notes.length];
      this._pluck(n, time + (t.arp16 ? 0 : 0.01), dur * 1.2, inst.arp * (t.arp16 ? 0.8 : 1), 'triangle');
    }
    if (t.wind && s === 0 && bar % 2 === 0) this._wind(time, dur * 16 * 2, 0.05);
  }

  // -------------------------------------------------------------------------
  // 合成器
  // -------------------------------------------------------------------------
  _pluck(midi, time, dur, gain, wave = 'triangle') {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = wave; o.frequency.value = NOTE(midi);
    f.type = 'lowpass'; f.frequency.setValueAtTime(4200, time); f.frequency.exponentialRampToValueAtTime(700, time + dur);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(f); f.connect(g); g.connect(this.musicBus);
    o.start(time); o.stop(time + dur + 0.05);
  }

  _pad(midi, time, dur, gain, wave) {
    const ctx = this.ctx, g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = wave === 'sawtooth' ? 820 : 1500; f.Q.value = 0.4;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(gain, time + Math.min(0.6, dur * 0.35));
    g.gain.setValueAtTime(gain, time + Math.max(0.05, dur - 0.5));
    g.gain.linearRampToValueAtTime(0.0001, time + dur);
    for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = wave; o.frequency.value = NOTE(midi); o.detune.value = det;
      o.connect(f); o.start(time); o.stop(time + dur + 0.05);
    }
    f.connect(g); g.connect(this.musicBus);
  }

  _bass(midi, time, dur, gain) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
    o.type = 'triangle'; o.frequency.value = NOTE(midi);
    f.type = 'lowpass'; f.frequency.setValueAtTime(520, time); f.frequency.exponentialRampToValueAtTime(160, time + dur);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(f); f.connect(g); g.connect(this.musicBus);
    o.start(time); o.stop(time + dur + 0.05);
  }

  _noiseBuffer(dur) {
    const ctx = this.ctx, len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  _kick(time, gain) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, time); o.frequency.exponentialRampToValueAtTime(42, time + 0.12);
    g.gain.setValueAtTime(gain * 1.1, time); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.16);
    o.connect(g); g.connect(this.musicBus); o.start(time); o.stop(time + 0.2);
  }
  _snare(time, gain) {
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this._noiseBuffer(0.16); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8;
    g.gain.setValueAtTime(gain, time); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(time);
  }
  _hat(time, gain) {
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this._noiseBuffer(0.05); f.type = 'highpass'; f.frequency.value = 7200;
    g.gain.setValueAtTime(gain, time); g.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(time);
  }
  _wind(time, dur, gain) {
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this._noiseBuffer(dur); src.loop = true;
    f.type = 'bandpass'; f.frequency.setValueAtTime(420, time); f.frequency.linearRampToValueAtTime(700, time + dur * 0.5); f.frequency.linearRampToValueAtTime(380, time + dur); f.Q.value = 0.6;
    g.gain.setValueAtTime(0.0001, time); g.gain.linearRampToValueAtTime(gain, time + dur * 0.4); g.gain.linearRampToValueAtTime(0.0001, time + dur);
    src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(time); src.stop(time + dur + 0.05);
  }

  // -------------------------------------------------------------------------
  // 音效
  // -------------------------------------------------------------------------
  _tone(freq, time, dur, gain, wave = 'sine', slideTo = 0) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = wave; o.frequency.setValueAtTime(freq, time);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, time + dur);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(gain, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(g); g.connect(this.sfxBus); o.start(time); o.stop(time + dur + 0.05);
  }
  _burst(time, dur, gain, type = 'bandpass', freq = 1600, q = 0.8) {
    const ctx = this.ctx, src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = this._noiseBuffer(dur); f.type = type; f.frequency.setValueAtTime(freq, time); f.Q.value = q;
    g.gain.setValueAtTime(gain, time); g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    src.connect(f); f.connect(g); g.connect(this.sfxBus); src.start(time);
  }

  /** 播放音效。 */
  play(name, opt = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime + 0.005, k = opt.pitch || 1;
    switch (name) {
      case 'step': this._burst(t, 0.07, 0.07, 'lowpass', 520, 0.6); break;
      case 'confirm': this._tone(660 * k, t, 0.09, 0.14, 'triangle'); this._tone(990 * k, t + 0.06, 0.12, 0.12, 'triangle'); break;
      case 'text': this._tone(880 * k, t, 0.035, 0.045, 'square'); break;
      case 'cancel': this._tone(420 * k, t, 0.1, 0.1, 'triangle', 280 * k); break;
      case 'error': this._tone(180, t, 0.16, 0.14, 'sawtooth', 130); break;
      case 'open': [0, 4, 7, 12, 16].forEach((s, i) => this._tone(NOTE(74 + s), t + i * 0.07, 0.22, 0.12, 'triangle')); break;
      case 'save': this._tone(NOTE(81), t, 0.22, 0.12, 'sine'); this._tone(NOTE(88), t + 0.12, 0.32, 0.1, 'sine'); break;
      case 'encounter': this._burst(t, 0.35, 0.2, 'bandpass', 900, 0.5); this._tone(520, t, 0.32, 0.16, 'sawtooth', 130); break;
      case 'hit': this._burst(t, 0.14, 0.3, 'bandpass', 1300, 0.7); this._tone(140, t, 0.14, 0.3, 'sine', 60); break;
      case 'slash': this._burst(t, 0.13, 0.24, 'highpass', 2600, 0.5); this._tone(900, t, 0.1, 0.08, 'triangle', 300); break;
      case 'fire': this._burst(t, 0.4, 0.2, 'lowpass', 900, 0.4); this._tone(180, t, 0.32, 0.14, 'sawtooth', 420); break;
      case 'water': this._burst(t, 0.36, 0.2, 'bandpass', 1500, 0.9); this._tone(520, t, 0.3, 0.08, 'sine', 260); break;
      case 'wind': this._burst(t, 0.4, 0.18, 'bandpass', 2200, 1.2); break;
      case 'ice': this._tone(1500, t, 0.18, 0.1, 'sine'); this._tone(2100, t + 0.04, 0.22, 0.08, 'triangle'); this._burst(t, 0.1, 0.1, 'highpass', 4200, 0.5); break;
      case 'nature': this._tone(420, t, 0.2, 0.1, 'triangle', 760); this._burst(t, 0.12, 0.1, 'bandpass', 1800, 0.8); break;
      case 'heal': [0, 5, 9, 12].forEach((s, i) => this._tone(NOTE(72 + s), t + i * 0.06, 0.3, 0.08, 'sine')); break;
      case 'buff': this._tone(330, t, 0.25, 0.12, 'triangle', 660); break;
      case 'break': this._burst(t, 0.3, 0.36, 'highpass', 3200, 0.6); this._tone(1200, t, 0.34, 0.16, 'square', 240); this._tone(90, t, 0.3, 0.3, 'sine', 50); break;
      case 'enemyHit': this._burst(t, 0.18, 0.28, 'bandpass', 700, 0.6); this._tone(110, t, 0.18, 0.28, 'sine', 55); break;
      case 'victory': [62, 66, 69, 74, 78].forEach((m, i) => { this._tone(NOTE(m), t + i * 0.11, 0.4, 0.14, 'triangle'); this._tone(NOTE(m + 12), t + i * 0.11, 0.34, 0.06, 'sine'); }); break;
      case 'defeat': [69, 65, 62, 57, 50].forEach((m, i) => this._tone(NOTE(m), t + i * 0.16, 0.5, 0.13, 'triangle')); break;
      case 'transition': this._burst(t, 0.55, 0.14, 'lowpass', 1200, 0.4); this._tone(240, t, 0.5, 0.07, 'sine', 480); break;
      case 'chest': this._burst(t, 0.2, 0.14, 'lowpass', 600, 0.5); [0, 7, 12, 16, 19].forEach((s, i) => this._tone(NOTE(72 + s), t + 0.1 + i * 0.07, 0.3, 0.11, 'triangle')); break;
      case 'levelup': [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => this._tone(NOTE(65 + s), t + i * 0.075, 0.34, 0.12, 'triangle')); break;
      default: this._tone(660, t, 0.08, 0.08, 'triangle');
    }
  }
}

export const TRACK_INFO = TRACKS;
