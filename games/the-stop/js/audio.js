// 音樂與音效：全部用 Web Audio 即時合成
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
const rnd = (a, b) => a + Math.random() * (b - a);

// 每首曲子：速度、調性、和弦進行、旋律
// 旋律用相對主音的半音數，null 是休止；每格 = 八分音符
const ADA = [7, 9, 12, 9, 7, 4, 2, 4, 7, null, 4, 2, 0, null, null, null, 9, 12, 14, 12, 9, 7, 4, 7, 9, null, 7, 4, 2, null, null, null];
export const TRACKS = {
  title: { bpm: 70, root: 62, chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]], lead: ADA, leadInst: 'box', pad: 0.5, bass: 0.6, drums: 0 },
  workshop: { bpm: 72, root: 62, chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]], lead: ADA, leadInst: 'box', pad: 0.45, bass: 0.5, drums: 0, tick: 1 },
  market: { bpm: 104, root: 64, chords: [[0, 4, 7], [5, 9, 12], [-3, 0, 4], [7, 11, 14]],
    lead: [7, 9, 12, 14, 12, 9, 7, null, 4, 7, 9, 7, 4, 2, 0, null, 12, 14, 16, 14, 12, 9, 12, 14, 9, 7, 4, 7, 9, null, null, null], leadInst: 'erhu', arp: 'pluck', pad: 0.3, bass: 0.7, drums: 1 },
  canal: { bpm: 88, root: 57, chords: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -2, 2]],
    lead: [12, null, 15, null, 14, 12, 10, null, 7, null, null, null, 10, 12, 14, null, 15, null, 14, null, 12, 10, 7, null, 5, 7, null, null, null, null, null, null], leadInst: 'flute', arp: 'harp', pad: 0.45, bass: 0.6, drums: 0.5 },
  tower: { bpm: 112, root: 60, chords: [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2]],
    lead: [0, 3, 7, 10, 12, null, 10, 7, 3, null, 5, 7, 8, 7, 5, 3, 2, null, 3, 5, 7, null, 3, null, 0, null, null, null, null, null, null, null], leadInst: 'bell', arp: 'pluck', pad: 0.35, bass: 0.7, drums: 0.8, tick: 1 },
  heart: { bpm: 66, root: 59, chords: [[0, 3, 7], [-4, 0, 3], [-7, -3, 0], [-2, 2, 5]], lead: ADA.map((n) => n === null ? null : n - 0), leadInst: 'glass', pad: 0.7, bass: 0.5, drums: 0 },
  boss1: { bpm: 132, root: 52, chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-2, 2, 5]], lead: [12, 12, 15, 12, 10, null, 7, null, 12, 12, 15, 17, 15, null, 12, null, 10, 10, 12, 10, 7, null, 3, null, 5, 7, 8, 7, 5, null, 3, null], leadInst: 'erhu', arp: 'saw', pad: 0.3, bass: 1, drums: 1.2, boss: 1 },
  boss2: { bpm: 126, root: 50, chords: [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -2, 2]], lead: [7, null, 10, 12, 10, 7, 5, null, 3, null, 5, 7, 5, 3, 0, null, 7, 8, 10, 12, 15, 12, 10, 8, 7, null, null, null, 3, 5, 7, null], leadInst: 'flute', arp: 'saw', pad: 0.3, bass: 1, drums: 1.1, boss: 1 },
  boss3: { bpm: 138, root: 55, chords: [[0, 3, 7], [1, 5, 8], [0, 3, 7], [-2, 2, 5]], lead: [0, 7, 12, 7, 0, 7, 13, 7, 0, 7, 12, 7, 10, 8, 7, 5, 3, 10, 15, 10, 3, 10, 13, 10, 12, 10, 8, 7, 5, 3, 2, 3], leadInst: 'bell', arp: 'saw', pad: 0.3, bass: 1, drums: 1.2, boss: 1, tick: 1 },
  boss4: { bpm: 120, root: 59, chords: [[0, 3, 7], [-4, 0, 3], [-2, 2, 5], [-5, -1, 2]], lead: ADA.map((n) => n === null ? null : n - 5), leadInst: 'glass', arp: 'saw', pad: 0.6, bass: 1, drums: 1.1, boss: 1 },
  ending: { bpm: 76, root: 62, chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2], [0, 4, 7], [5, 9, 12], [-3, 0, 4], [-5, -1, 2]], lead: ADA, leadInst: 'box', arp: 'harp', pad: 0.7, bass: 0.7, drums: 0.4 },
};

export class Audio {
  constructor() {
    this.ok = false; this.vol = 0.8; this.mvol = 0.7;
    this.track = null; this.want = null; this.step = 0; this.next = 0;
    this.stopped = false; this.combatOn = false; this.ducked = false;
  }
  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { this.ctx = new AC(); } catch (e) { return; }
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    this.mus = c.createGain(); this.mus.gain.value = this.mvol * 1.0;
    this.musFilter = c.createBiquadFilter(); this.musFilter.type = 'lowpass'; this.musFilter.frequency.value = 18000;
    this.mus.connect(this.musFilter); this.musFilter.connect(this.master);
    this.sfxBus = c.createGain(); this.sfxBus.gain.value = 0.9; this.sfxBus.connect(this.master);
    // 簡單的殘響
    this.verb = c.createConvolver(); this.verb.buffer = this.impulse(2.4);
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.28;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    this.noiseBuf = (() => { const b = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
    this.ok = true;
    this.timer = setInterval(() => this.schedule(), 25);
    if (this.want) this.music(this.want, true);
  }
  impulse(sec) {
    const c = this.ctx, n = c.sampleRate * sec, b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.6); }
    return b;
  }
  setVolume(v, m) {
    this.vol = v; this.mvol = m;
    if (!this.ok) return;
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
    this.mus.gain.setTargetAtTime(m * 0.55 * (this.ducked ? 0.4 : 1), this.ctx.currentTime, 0.1);
  }
  duck(on) { this.ducked = on; if (this.ok) this.mus.gain.setTargetAtTime(this.mvol * 1.0 * (on ? 0.4 : 1), this.ctx.currentTime, 0.15); }
  setStopped(on) {
    this.stopped = on;
    if (!this.ok) return;
    const t = this.ctx.currentTime;
    this.musFilter.frequency.cancelScheduledValues(t);
    this.musFilter.frequency.setTargetAtTime(on ? 700 : 18000, t, on ? 0.08 : 0.3);
  }
  combat(on) { this.combatOn = on; }
  music(name, force) {
    this.want = name;
    if (!this.ok) return;
    if (!force && this.track === TRACKS[name]) return;
    const t = this.ctx.currentTime;
    // 淡出再換
    this.mus.gain.cancelScheduledValues(t);
    this.mus.gain.setTargetAtTime(0.0001, t, 0.25);
    this.pending = name;
    this.switchAt = t + 0.8;
  }
  update() {}

  // ---------- 排程 ----------
  schedule() {
    if (!this.ok || this.ctx.state !== 'running') return;
    const c = this.ctx;
    if (this.pending && c.currentTime >= this.switchAt) {
      this.track = TRACKS[this.pending] || null; this.pending = null;
      this.step = 0; this.next = c.currentTime + 0.1;
      this.mus.gain.cancelScheduledValues(c.currentTime);
      this.mus.gain.setTargetAtTime(this.mvol * 1.0 * (this.ducked ? 0.4 : 1), c.currentTime, 0.4);
    }
    const T = this.track;
    if (!T) return;
    const dt8 = 60 / T.bpm / 2;
    while (this.next < c.currentTime + 0.15) {
      this.playStep(T, this.step, this.next, dt8);
      this.step++; this.next += dt8;
    }
  }
  playStep(T, s, t, d) {
    const bar = Math.floor(s / 8), pos = s % 8;
    const ch = T.chords[bar % T.chords.length];
    const r = T.root;
    const det = this.stopped ? -180 : 0;
    // 和弦墊
    if (pos === 0 && T.pad) for (const n of ch) this.pad(NOTE(r + n - 12), t, d * 8, 0.05 * T.pad, det);
    // 低音
    if (T.bass && (pos === 0 || pos === 4 || (T.boss && pos % 2 === 0))) this.bass(NOTE(r + ch[0] - 24), t, d * (T.boss ? 1.6 : 3.5), 0.22 * T.bass, det);
    // 琶音
    if (T.arp) {
      const seq = [0, 1, 2, 1, 2, 0, 1, 2];
      const n = ch[seq[pos]] + (pos > 3 ? 12 : 0);
      this.inst(T.arp, NOTE(r + n), t, d * 1.4, 0.05, det);
    }
    // 旋律
    const L = T.lead;
    if (L) {
      const n = L[s % L.length];
      if (n !== null && n !== undefined) this.inst(T.leadInst, NOTE(r + n + 12), t, d * 2.2, T.leadInst === 'box' ? 0.12 : 0.09, det);
    }
    // 鼓
    const dr = (T.drums || 0) + (this.combatOn ? 0.6 : 0);
    if (dr > 0) {
      if (pos === 0 || (dr > 0.9 && pos === 4) || (T.boss && pos === 6)) this.kick(t, 0.5 * Math.min(1, dr));
      if (dr > 0.7 && (pos === 2 || pos === 6)) this.snare(t, 0.16 * Math.min(1.2, dr));
      if (pos % 2 === 1 || T.boss) this.hat(t, 0.04 * dr);
    }
    if (T.tick && pos % 2 === 0) this.tickSound(t, pos % 4 === 0 ? 0.07 : 0.045, pos % 4 === 0 ? 2600 : 1900);
  }

  // ---------- 樂器 ----------
  env(g, t, a, peak, dec, sus = 0.0001) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(Math.max(sus, 0.0001), t + a + dec);
  }
  osc(type, f, t, dur, out, det = 0) {
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det;
    o.connect(out); o.start(t); o.stop(t + dur + 0.05); return o;
  }
  voice(out, vol, t, a, dec, verb = 0.3) {
    const g = this.ctx.createGain();
    this.env(g, t, a, vol, dec);
    g.connect(out);
    if (verb) { const s = this.ctx.createGain(); s.gain.value = verb; g.connect(s); s.connect(this.verb); }
    return g;
  }
  inst(kind, f, t, dur, vol, det) {
    const c = this.ctx, out = this.mus;
    det += rnd(-6, 6);
    if (kind === 'box') {
      const g = this.voice(out, vol, t, 0.005, 1.4, 0.45);
      this.osc('sine', f, t, 1.5, g, det); const g2 = this.ctx.createGain(); g2.gain.value = 0.25; g2.connect(g); this.osc('sine', f * 4.02, t, 0.4, g2, det);
    } else if (kind === 'erhu') {
      const g = this.voice(out, vol * 0.8, t, 0.06, dur * 1.1, 0.35);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200; lp.Q.value = 2; lp.connect(g);
      const o = this.osc('sawtooth', f, t, dur * 1.2, lp, det);
      const lfo = c.createOscillator(); lfo.frequency.value = 5.5; const lg = c.createGain(); lg.gain.value = f * 0.012; lfo.connect(lg); lg.connect(o.frequency); lfo.start(t + 0.1); lfo.stop(t + dur * 1.2);
    } else if (kind === 'flute') {
      const g = this.voice(out, vol, t, 0.05, dur * 1.2, 0.4);
      this.osc('triangle', f, t, dur * 1.3, g, det);
      const ng = c.createGain(); ng.gain.value = 0.04; ng.connect(g);
      const n = c.createBufferSource(); n.buffer = this.noiseBuf; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 2; n.connect(bp); bp.connect(ng); n.start(t); n.stop(t + 0.15);
    } else if (kind === 'bell' || kind === 'glass') {
      const g = this.voice(out, vol * (kind === 'glass' ? 0.8 : 1), t, 0.004, kind === 'glass' ? 2.4 : 1.6, 0.5);
      const car = this.osc('sine', f, t, 2.5, g, det);
      const mod = c.createOscillator(); mod.frequency.value = f * (kind === 'glass' ? 2.76 : 3.5); const mg = c.createGain();
      mg.gain.setValueAtTime(f * 1.6, t); mg.gain.exponentialRampToValueAtTime(1, t + 1.2);
      mod.connect(mg); mg.connect(car.frequency); mod.start(t); mod.stop(t + 2.5);
    } else if (kind === 'pluck' || kind === 'harp') {
      const g = this.voice(out, vol, t, 0.003, kind === 'harp' ? 0.9 : 0.35, 0.3);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(f * 6, t); lp.frequency.exponentialRampToValueAtTime(f * 1.2, t + 0.3); lp.connect(g);
      this.osc('triangle', f, t, 1, lp, det);
      if (kind === 'pluck') this.osc('square', f, t, 0.2, lp, det + 3);
    } else if (kind === 'saw') {
      const g = this.voice(out, vol * 0.7, t, 0.004, 0.18, 0.1);
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; lp.connect(g);
      this.osc('sawtooth', f, t, 0.25, lp, det);
    }
  }
  pad(f, t, dur, vol, det) {
    const c = this.ctx;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur * 1.05);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(g);
    g.connect(this.mus); const s = c.createGain(); s.gain.value = 0.5; g.connect(s); s.connect(this.verb);
    this.osc('sawtooth', f, t, dur * 1.1, lp, det - 8); this.osc('sawtooth', f, t, dur * 1.1, lp, det + 8);
  }
  bass(f, t, dur, vol, det) {
    const g = this.voice(this.mus, vol, t, 0.01, dur, 0);
    this.osc('triangle', f, t, dur, g, det); this.osc('sine', f / 2, t, dur, g, det);
  }
  noise(t, dur, vol, type, freq, q = 1, out = this.mus) {
    const c = this.ctx;
    const n = c.createBufferSource(); n.buffer = this.noiseBuf; n.playbackRate.value = rnd(0.9, 1.1);
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); this.env(g, t, 0.002, vol, dur);
    n.connect(f); f.connect(g); g.connect(out); n.start(t, Math.random() * 0.5); n.stop(t + dur + 0.05);
    return g;
  }
  kick(t, vol, out = this.mus) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
    this.env(g, t, 0.002, vol, 0.25); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.3);
  }
  snare(t, vol) { this.noise(t, 0.14, vol, 'bandpass', 2200, 0.8); }
  hat(t, vol) { this.noise(t, 0.04, vol, 'highpass', 8000); }
  tickSound(t, vol, f) { this.noise(t, 0.025, vol, 'bandpass', f, 6); }

  // ---------- 音效 ----------
  sfx(name, o = {}) {
    if (!this.ok) return;
    const c = this.ctx, t = c.currentTime + 0.005, out = this.sfxBus;
    const v = rnd(0.9, 1.1);
    const tone = (type, f0, f1, dur, vol, a = 0.004) => {
      const t = c.currentTime + 0.005;
      const os = c.createOscillator(); os.type = type;
      os.frequency.setValueAtTime(f0 * v, t); if (f1) os.frequency.exponentialRampToValueAtTime(f1 * v, t + dur);
      const g = c.createGain(); this.env(g, t, a, vol, dur); os.connect(g); g.connect(out); os.start(t); os.stop(t + dur + 0.05);
      return g;
    };
    const verb = (g, k = 0.3) => { const s = c.createGain(); s.gain.value = k; g.connect(s); s.connect(this.verb); };
    switch (name) {
      case 'swing': this.noise(t, 0.12, 0.18, 'bandpass', 1800 + (o.i || 0) * 500, 1.5, out); tone('sine', 300 + (o.i || 0) * 60, 180, 0.1, 0.05); break;
      case 'dodge': this.noise(t, 0.2, 0.12, 'bandpass', 900, 1, out); break;
      case 'hit': { const k = o.k || 1; tone('square', 220 * k, 70, 0.12, 0.12); this.noise(t, 0.1, 0.25, 'bandpass', 3000, 2, out); tone('sine', 1800, 900, 0.08, 0.06); break; }
      case 'hurt': tone('sawtooth', 300, 90, 0.3, 0.18); this.noise(t, 0.2, 0.2, 'lowpass', 1200, 1, out); break;
      case 'die': tone('triangle', 400, 60, 1.2, 0.2); break;
      case 'break': this.noise(t, 0.35, 0.3, 'bandpass', 1400, 0.8, out); tone('square', 160, 50, 0.25, 0.1); break;
      case 'clang': verb(tone('square', 880, 860, 0.25, 0.08), 0.5); tone('sine', 1760, 1700, 0.3, 0.06); this.noise(t, 0.06, 0.15, 'highpass', 4000, 1, out); break;
      case 'lunge': case 'whoosh': this.noise(t, 0.25, 0.18, 'bandpass', 700, 1.2, out); break;
      case 'slam': this.kick(t, 0.6, out); this.noise(t, 0.4, 0.3, 'lowpass', 500, 1, out); break;
      case 'lob': tone('sine', 300, 600, 0.15, 0.1); break;
      case 'pop': tone('sine', 500, 120, 0.15, 0.15); this.noise(t, 0.15, 0.2, 'bandpass', 1200, 1, out); break;
      case 'gearThrow': this.noise(t, 0.3, 0.12, 'bandpass', 2500, 4, out); tone('square', 600, 900, 0.1, 0.04); break;
      case 'gearCatch': tone('triangle', 1200, 1500, 0.08, 0.08); break;
      case 'tink': verb(tone('sine', 2400, 2300, 0.2, 0.08)); break;
      case 'stop': { const g = tone('sine', 900, 120, 1.2, 0.2, 0.01); verb(g, 0.8); verb(tone('triangle', 1800, 300, 1.0, 0.08), 0.8); break; }
      case 'rewind': { const g = tone('sawtooth', 200, 900, 0.6, 0.08, 0.3); verb(g, 0.5); this.noise(t, 0.6, 0.1, 'bandpass', 3000, 3, out); break; }
      case 'switch': tone('square', 600, 600, 0.05, 0.08); setTimeout(() => this.sfx('tink'), 80); break;
      case 'gate': this.noise(t, 0.8, 0.12, 'lowpass', 400, 1, out); tone('sawtooth', 60, 50, 0.8, 0.05, 0.1); break;
      case 'steam': this.noise(t, 0.5, 0.08, 'highpass', 2500, 0.5, out); break;
      case 'sand': tone('sine', rnd(1800, 2600), 0, 0.06, 0.03); break;
      case 'heal': tone('sine', 660, 990, 0.3, 0.1); break;
      case 'memory': verb(tone('sine', 1320, 0, 1.2, 0.1), 0.8); verb(tone('sine', 1980, 0, 1.5, 0.06), 0.8); break;
      case 'bench': verb(tone('sine', 523, 0, 0.8, 0.1)); setTimeout(() => this.sfx('memory'), 150); break;
      case 'upgrade': tone('square', 440, 880, 0.2, 0.06); setTimeout(() => tone('square', 880, 880, 0.2, 0.06), 120); break;
      case 'blip': tone('sine', 900, 0, 0.05, 0.03); break;
      case 'type': tone('sine', rnd(700, 900), 0, 0.03, 0.015); break;
      case 'tick': tone('sine', 1200, 0, 0.04, 0.04); break;
      case 'chirp': tone('sine', 2600, 3400, 0.08, 0.08); setTimeout(() => tone('sine', 2800, 3800, 0.07, 0.07), 110); break;
      case 'roar': this.noise(t, 1.0, 0.35, 'lowpass', 500, 2, out); tone('sawtooth', 110, 70, 1.0, 0.12, 0.05); break;
      case 'charge': this.noise(t, 0.5, 0.2, 'lowpass', 300, 1, out); break;
      case 'jump': tone('sine', 200, 500, 0.3, 0.1); break;
      case 'splashBig': this.noise(t, 0.9, 0.4, 'lowpass', 1500, 0.7, out); break;
      case 'shoot': tone('square', 900, 300, 0.15, 0.06); break;
      case 'glass': verb(tone('sine', 2200, 1800, 0.6, 0.12), 0.7); this.noise(t, 0.3, 0.2, 'highpass', 5000, 1, out); break;
      case 'tock': verb(tone('sine', 520, 500, 0.15, 0.15), 0.6); break;
      case 'bossDie': this.kick(t, 0.8, out); verb(tone('sawtooth', 300, 40, 2, 0.15, 0.02), 0.8); this.noise(t, 1.5, 0.3, 'lowpass', 800, 1, out); break;
      case 'relic': [0, 4, 7, 12, 16].forEach((n, i) => setTimeout(() => verb(tone('sine', NOTE(74 + n), 0, 1.4, 0.08), 0.8), i * 90)); break;
      case 'bell': verb(tone('sine', 110, 0, 5, 0.35, 0.01), 1); verb(tone('sine', 220 * 1.2, 0, 3, 0.12, 0.01), 1); verb(tone('sine', 330 * 1.5, 0, 2, 0.06, 0.01), 1); break;
      case 'fireworks': break;
      case 'boom': { this.kick(t, 0.35, out); const g = this.noise(t, 1.2, 0.12, 'lowpass', 1200, 0.5, out); verb(g, 0.9); setTimeout(() => this.noise(c.currentTime, 0.8, 0.05, 'highpass', 6000, 0.5, out), 200); break; }
      case 'wind': [0, 1, 2, 3, 4, 5].forEach((i) => setTimeout(() => this.sfx('tick'), i * 160)); break;
      case 'clear': [0, 4, 7].forEach((n, i) => setTimeout(() => tone('triangle', NOTE(72 + n), 0, 0.4, 0.08), i * 80)); break;
    }
  }
}
