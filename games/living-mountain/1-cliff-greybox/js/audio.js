// 全部用程式合成。低音都帶較高的泛音和敲擊，筆電喇叭才聽得到。
import { clamp, lerp } from './config.js';
export class Audio {
  constructor() { this.on = false; this.fresh = true; this.vol = .8; this.breathT = 0; }
  start() {
    if (this.on) { this.A.resume(); return; }
    const X = window.AudioContext || window.webkitAudioContext; if (!X) return; const A = this.A = new X(); this.on = true; A.resume();
    const comp = A.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4; comp.knee.value = 6; comp.attack.value = .003; comp.release.value = .25;
    this.master = A.createGain(); this.master.gain.value = this.vol; comp.connect(this.master).connect(A.destination);
    this.bus = {}; for (const k of ['sfx', 'amb', 'low', 'quake']) { this.bus[k] = A.createGain(); this.bus[k].connect(comp); }
    this.bus.dry = A.createGain(); this.bus.dry.gain.value = .55; this.bus.dry.connect(this.master); // 不經過壓縮：裂響的那一下要夠銳
    const nb = this.nb = A.createBuffer(1, A.sampleRate * 3, A.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // 空間感：山谷的回音
    const L = A.sampleRate * 2.2 | 0, ir = A.createBuffer(2, L, A.sampleRate); for (let c = 0; c < 2; c++) { const e = ir.getChannelData(c); for (let i = 0; i < L; i++) e[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / L, 3.2) * (i < 900 ? i / 900 : 1); }
    this.rev = A.createConvolver(); this.rev.buffer = ir; const rg = A.createGain(); rg.gain.value = .22; this.rg = rg.gain; this.rev.connect(rg).connect(comp); this.send = A.createGain(); this.send.gain.value = 1; this.send.connect(this.rev);
    // 大瀑布：三層噪音先經過一個低通。有遮蔽時低通往下收，轟聲變悶
    this.fbus = A.createBiquadFilter(); this.fbus.type = 'lowpass'; this.fbus.frequency.value = 14000; this.fbus.Q.value = .4; this.fbus.connect(this.bus.amb); this.bus.fall = this.fbus;
    this.fLo = this.loop('lowpass', 190, .7, 'fall'); this.fMid = this.loop('bandpass', 640, .35, 'fall'); this.fHi = this.loop('highpass', 2300, .3, 'fall'); this.tr = this.loop('bandpass', 3400, 1.6, 'amb'); this.tr2 = this.loop('bandpass', 1750, 4, 'amb');
    // 大震動：岩石互相磨的三層聲音，加一條越拉越緊的弦（quake 每一格調它們）
    this.q1 = this.loop('bandpass', 260, 1.6, 'quake'); this.q2 = this.loop('bandpass', 900, 5, 'quake'); this.q3 = this.loop('lowpass', 150, .8, 'quake'); this.q4 = this.loop('bandpass', 600, .7, 'quake');
    const os = A.createOscillator(), of = A.createBiquadFilter(), og = A.createGain(); os.type = 'sawtooth'; os.frequency.value = 60; of.type = 'bandpass'; of.frequency.value = 400; of.Q.value = 4; og.gain.value = 0; os.connect(of).connect(og).connect(this.bus.quake); os.start(); this.qs = { o: os.frequency, f: of.frequency, g: og.gain }; const qr = A.createGain(); qr.gain.value = .5; this.bus.quake.connect(qr).connect(this.send);
    this.wind = this.loop('bandpass', 420, .5, 'amb'); this.wind2 = this.loop('bandpass', 1150, 1.4, 'amb');
  }
  setVol(v) { this.vol = v; if (this.on) this.master.gain.setTargetAtTime(v, this.A.currentTime, .05); }
  loop(type, f, q, bus) { const A = this.A, s = A.createBufferSource(), fl = A.createBiquadFilter(), g = A.createGain(); s.buffer = this.nb; s.loop = true; s.loopStart = Math.random(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; g.gain.value = 0; s.connect(fl).connect(g).connect(this.bus[bus]); s.start(0, Math.random() * 2); return { g: g.gain, f: fl.frequency, out: g }; }
  to(p, v, t = .1) { p.setTargetAtTime(v, this.A.currentTime, t); }
  // 一聲噪音：頻率 f0→f1、長度、音量
  noise(f0, f1, dur, vol, o = {}) {
    if (!this.on) return; const A = this.A, t = A.currentTime + (o.at || 0), s = A.createBufferSource(), f = A.createBiquadFilter(), g = A.createGain(); s.buffer = this.nb; s.playbackRate.value = .9 + Math.random() * .2; f.type = o.type || 'bandpass'; f.Q.value = o.q ?? 1; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * (.9 + Math.random() * .2), t + (o.a ?? .004)); g.gain.exponentialRampToValueAtTime(.0004, t + dur); s.connect(f).connect(g); const p = this.pan(o.pan); const B = this.bus[o.bus || 'sfx']; g.connect(p || B); if (p) p.connect(B); if (o.rev) { const r = A.createGain(); r.gain.value = o.rev; g.connect(r).connect(this.send); } s.start(t, Math.random() * 2); s.stop(t + dur + .02);
  }
  tone(f0, f1, dur, vol, o = {}) {
    if (!this.on) return; const A = this.A, t = A.currentTime + (o.at || 0), g = A.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + (o.a ?? .005)); g.gain.exponentialRampToValueAtTime(.0004, t + dur);
    for (const [m, k] of o.h || [[1, 1], [2, .45], [3, .22]]) { const q = A.createOscillator(), e = A.createGain(); q.type = o.type || 'sine'; q.frequency.setValueAtTime(f0 * m, t); q.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * m), t + dur); e.gain.value = k; q.connect(e).connect(g); q.start(t); q.stop(t + dur + .02); }
    const p = this.pan(o.pan); g.connect(p || this.bus.sfx); if (p) p.connect(this.bus.sfx); if (o.rev) { const r = A.createGain(); r.gain.value = o.rev; g.connect(r).connect(this.send); }
  }
  pan(v) { if (!v || !this.A.createStereoPanner) return null; const p = this.A.createStereoPanner(); p.pan.value = clamp(v, -1, 1); return p; }
  grab(kind, i, hard = 1) {
    const pan = i ? .28 : -.28, v = .5 * hard;
    if (kind === 'wet') { this.noise(1500, 420, .13, v * .55, { pan, q: 2.2 }); this.noise(3200, 1800, .06, v * .2, { pan, at: .03, q: 3 }); this.tone(130, 90, .09, v * .3, { pan }); }
    else if (kind === 'loose') { for (let k = 0; k < 3; k++) this.noise(1900 - k * 300, 900, .045, v * .5, { pan, at: k * .035 + Math.random() * .01, q: 5 }); this.tone(190, 120, .07, v * .25, { pan }); }
    else if (kind === 'bare') { this.noise(1700, 700, .1, v * .5, { pan, q: .8 }); this.noise(5200, 3000, .16, v * .1, { pan, at: .04, q: .7 }); }
    else { this.noise(820, 300, .07, v * .75, { pan, q: 1.4 }); this.tone(170, 88, .11, v * .5, { pan }); this.noise(2600, 1500, .02, v * .22, { pan, q: 1 }); }
  }
  clacks(n, v, f = 1500, span = .5, pan = 0) { for (let k = 0; k < n; k++) this.noise(f * (.6 + Math.random() * .8), f * .5, .04 + Math.random() * .03, v * (.4 + Math.random() * .6), { at: Math.random() * span, q: 6, pan: pan + Math.random() * .4 - .2, rev: .2 }); }
  play(e, me) {
    if (!this.on || this.fresh && this.shock(e)) return;
    switch (e.type) {
      case 'reach': this.noise(1300, 700, .16, .045, { a: .05, q: .6, pan: e.i ? .3 : -.3 }); if (e.w > .4) { this.noise(310, 170, .5, .3, { a: .16, q: 1.6, pan: e.i ? .25 : -.25 }); this.breathOut(.34, .05); } else if (e.f > .4) this.noise(800, 2100, .34, .09, { a: .16, q: .6, pan: e.i ? .3 : -.3 }); break; // 變重時伸手會悶哼、布料繃緊；變輕時只有一點風聲
      case 'slide': this.noise(2700, 420, .3 + e.D * .4, .62, { a: .02, q: .8 }); this.noise(900, 240, .3 + e.D * .4, .4, { a: .03, q: 1.4 }); this.clacks(9, .2, 1700, .5); this.breathOut(.55, .12); break;
      case 'grab': this.grab(e.kind, e.i); break;
      case 'catch': this.noise(500, 160, .22, .7, { q: .8 }); this.tone(120, 58, .24, .55, {}); this.breathOut(.32); break;
      case 'lose': this.noise(2400, 600, .3, .3, { q: 1.2, a: .02, pan: e.i ? .3 : -.3 }); break;
      case 'slip': this.noise(1800, 300, .5, .32, { q: .9, a: .03 }); break;
      case 'surge': this.noise(420, 1500, .3, .34, { a: .05, q: .7 }); this.breathOut(.3, .05); break; // 最高點把自己拉上去
      case 'rip': this.noise(2800, 700, .24, .3, { q: .8 }); break;
      case 'creak': this.clacks(3, .14, 1100, .3); this.noise(320, 240, .5, .22, { q: 6, a: .1 }); break;
      case 'crumble': this.clacks(12, .3, 1500, .6); this.noise(420, 150, .5, .5, { q: .9 }); break;
      case 'jump': this.noise(500, 1500, .22, .16, { a: .06, q: .7 }); this.breathOut(.2); break;
      case 'mantle': this.noise(900, 500, .35, .16, { a: .1, q: .7 }); this.breathOut(.16); break;
      case 'land': this.tone(110, 60, .1, .3); this.noise(700, 250, .1, .25); break;
      case 'hurt': this.tone(95, 42, .34, .9, { h: [[1, 1], [2, .6], [3, .35], [5, .2]] }); this.noise(620, 120, .3, .8, { q: .7, rev: .3 }); this.clacks(6, .16, 1300, .5); this.breathOut(.5, .1); break;
      case 'hum': this.groan(3.4, .42); break;
      case 'groan': this.groan(5.4, 1); break;
      case 'shake': this.groan(2.9, .5); this.noise(300, 120, 2.6, 1.3, { type: 'lowpass', a: .7, q: .8, rev: .3 }); this.clacks(9, .13, 1700, 2); break;
      case 'brace': this.noise(120, 420, e.dur, .5, { a: e.dur * .8, q: .9, rev: .4 }); this.tone(38, 62, e.dur, .3, { a: e.dur * .7, h: [[1, 1], [2, .7], [3, .5], [5, .25]] }); this.clacks(8, .12, 1900, e.dur); break;
      case 'lift': this.groan(e.dur + .3, .8 * e.amp); this.noise(240, 520, e.dur, .34 * e.amp, { a: e.dur * .35, q: .8, rev: .4 }); for (let k = 0; k < 4; k++) this.noise(520 + Math.random() * 300, 300, .22, .14, { at: Math.random() * e.dur * .8, q: 9, rev: .5 }); break;
      case 'top': this.clacks(7, .07, 2600, .7); break;
      case 'sink': this.clacks(7, .09, 1900, .4); this.noise(420, 150, .6, .16, { a: .4, q: .8 }); break; // 重量要回來了：飄著的碎石先落回岩架
      case 'drop': this.noise(900, 170, e.dur, .3, { a: e.dur * .5, q: .7, rev: .3 }); break;
      case 'slam': this.boom(.95 * e.amp); break;
      case 'heart': this.heart(1); break;
      case 'gush': this.noise(300, 1500, 2.6, .5, { a: 1.6, q: .5, rev: .8 }); this.groan(3, .8); break;
      case 'hit': this.boom(.8); this.noise(900, 300, 1.6, .6, { a: .02, q: .4, rev: .6 }); break;
      case 'ebb': this.noise(1400, 260, 3.4, .4, { a: .3, q: .5, rev: .6 }); break;
      case 'douse': this.noise(2600, 420, .5, .8, { q: .5 }); this.tone(100, 50, .22, .4); break;
      case 'float': this.noise(700, 260, .6, .5, { a: .05, q: .7 }); for (let k = 0; k < 7; k++) this.tone(260 + Math.random() * 320, 520 + Math.random() * 300, .09, .07, { at: .08 + k * .07 + Math.random() * .04, h: [[1, 1]] }); break;
      case 'swept': this.noise(1800, 260, 1.5, .8, { a: .04, q: .4 }); this.tone(88, 34, 1.1, .7); break;
      case 'summit': this.heart(.8); this.groan(6, .5); break;
      case 'stagger': this.noise(420, 200, .2, .3); break;
      case 'step': this.noise(500, 220, .07, .12, { q: 1, pan: e.i ? .1 : -.1 }); break;
    }
  }
  /* 大震動的聲音。順序是：磨得越來越緊 → 最高點突然全靜，只剩呼吸 → 往下掉的風聲 → 斷一瞬間 → 一聲裂響 → 低音 → 遠處的回聲 */
  shock(e) {
    switch (e.type) {
      case 'brace': this.noise(180, 520, e.dur, .34, { a: e.dur * .85, q: 1.1, rev: .3, bus: 'quake' }); this.clacks(10, .13, 1900, e.dur); this.breathIn(.62, e.dur * .8); return true;
      case 'lift': this.noise(1700, 420, .16, .5, { q: 1.2, rev: .3 }); this.tone(92, 48, .35, .5, { h: [[1, 1], [2, .6], [3, .4], [5, .2]] }); this.groan(e.dur, .3 * e.amp); this.grain = 0; return true;
      case 'top': return true; case 'loosen': this.breathIn(.55, .45); this.breathOut(.45, .72); this.breathT = 1.7; return true; // 其他聲音由 quake() 在同一瞬間關掉
      case 'sink': this.clacks(4, .07, 2100, .35); return true;
      case 'drop': return true;
      case 'slam': {
        const v = e.amp, d = .055; // 先裂，再沉，再回來
        this.noise(5200, 2600, .05, 1.5 * v, { a: .001, q: .5 }); this.noise(3600, 1300, .07, 1.5 * v, { a: .001, q: .6, bus: 'dry' }); this.noise(3100, 900, .11, 1.1 * v, { a: .001, q: .8, rev: .5 }); this.noise(6800, 3200, .035, .8 * v, { at: .034, a: .001, q: .7, pan: .4 }); this.tone(1500, 320, .045, .5 * v, { a: .001, type: 'triangle' });
        this.tone(86, 27, 1.7, 1.15 * v, { at: d, h: [[1, 1], [2, .7], [3, .55], [4.1, .36], [6.2, .2]], rev: .7, a: .006 }); this.noise(620, 70, 1.3, 1.1 * v, { at: d, type: 'lowpass', q: .7, rev: .5 }); this.noise(1300, 240, .4, .6 * v, { at: d, q: .7 }); this.clacks(22, .26 * v, 1700, 1.5); this.clacks(12, .16 * v, 900, 2.8); this.breathOut(.85, .16);
        for (const [at, g, pan] of [[.85, .42, -.7], [1.55, .24, .75], [2.5, .13, -.3]]) { this.noise(900, 260, .09, g * .8 * v, { at, pan, q: .8, rev: 1 }); this.noise(420, 90, 1.1, g * 1.5 * v, { at: at + .03, pan, type: 'lowpass', a: .05, q: .6, rev: 1 }); this.tone(74, 34, .9, g * .9 * v, { at: at + .03, a: .04, pan, h: [[1, 1], [2, .6], [3.1, .4]], rev: .8 }); }
        return true;
      }
    } return false;
  }
  // 大石頭從身邊掉過去：呼的一聲，過一會才聽到它砸在很下面
  pass(at, pan, s) { if (!this.on) return; this.noise(420, 1500, .3, .34 * s, { at: Math.max(0, at - .3), a: .27, q: .8, pan }); this.noise(1300, 260, .42, .5 * s, { at: at - .02, a: .02, q: .8, pan }); this.noise(500, 110, .8, .26 * s, { at: at + 1.5, a: .01, type: 'lowpass', pan, rev: 1 }); this.clacks(3, .05, 900, .5, pan); }
  quake(dt, M) {
    const ph = this.fresh ? M.phase : null, lift = ph === 'lift' && M.pull > 0, q = lift ? M.pull : M.q || 0, B = this.bus, top = ph === 'top' || ph === 'lift' && !lift, drop = ph === 'drop', hush = top || drop, cut = drop && q > .86;
    // 磨：一卡一卡的。越接近最高點，卡的間隔越短、音越高、越大聲
    this.qp = (this.qp || 0) + dt * (5 + 26 * q); const stick = .45 + .55 * Math.pow(Math.abs(Math.sin(this.qp * 1.7) * Math.sin(this.qp * 1.13 + 1)), .5), up = lift ? .07 + 1.45 * Math.pow(q, 1.7) : 0, t = lift ? .035 : .012;
    this.to(this.q1.g, up * 1.5 * stick, t); this.to(this.q1.f, 230 + 620 * q * q, .05); this.to(this.q2.g, up * 1.1 * q * stick, t); this.to(this.q2.f, 760 + 1900 * q * q, .05); this.to(this.q3.g, up * 1.5, t); this.to(this.qs.g, up * q * .4, t); this.to(this.qs.o, 52 + 74 * q * q, .06); this.to(this.qs.f, 300 + 900 * q * q, .06);
    if (lift && dt) { this.grain = (this.grain || 0) + dt * (5 + 30 * q * q); while (this.grain > 1) { this.grain--; this.noise((900 + 1900 * q) * (.7 + Math.random() * .7), 500, .035 + Math.random() * .04, (.06 + .42 * q * q) * (.4 + Math.random() * .7), { q: 7, a: .002, pan: Math.random() * 1.4 - .7, bus: 'quake', rev: .2 }); } }
    this.to(this.q4.g, drop && !cut ? .75 * q : 0, cut ? .008 : .05); this.to(this.q4.f, 380 + 1500 * q, .05); // 往下掉的風
    this.to(B.quake.gain, top ? 0 : 1, .012); this.to(B.low.gain, hush ? 0 : 1, hush ? .015 : .05); this.to(this.rg, hush ? 0 : .22, hush ? .02 : .01); this.to(B.amb.gain, hush ? 0 : lift ? .8 : 1, hush ? .025 : .9);
    this.to(B.sfx.gain, cut ? 0 : 1, .006); // 撞上前的那一瞬間：什麼聲音都沒有
  }
  // 鳥：拍翅加短促的叫聲
  bird(b, me, scared) {
    if (!this.on) return; const d = Math.hypot(b.x - me.x, b.y - me.y, b.z - me.z), k = clamp(1 - d / 18, 0, 1), pan = clamp((b.x - me.x) / 7, -1, 1); if (k <= 0) return; const n = scared ? 7 : 4;
    for (let i = 0; i < n; i++) this.noise(1500 + Math.random() * 500, 700, .055, .2 * k * (1 - i / n * .5), { at: i * .075, pan, q: .9 });
    if (scared && Math.random() < .5) for (let i = 0; i < 2; i++) { this.tone(1180 + Math.random() * 250, 720, .13, .05 * k, { at: .1 + i * .19 + Math.random() * .1, pan, h: [[1, 1], [1.5, .5], [2.02, .4]], rev: .7 }); }
  }
  // 山的低鳴：幾個很低、彼此不合的音慢慢往下沉，加上喉嚨一樣的共鳴
  groan(dur = 5, vol = 1) {
    if (!this.on) return; const A = this.A, t = A.currentTime, g = A.createGain(), f1 = A.createBiquadFilter(), f2 = A.createBiquadFilter(), sh = A.createWaveShaper(), c = new Float32Array(512); for (let i = 0; i < 512; i++) c[i] = Math.tanh(2.2 * (i / 255.5 - 1)); sh.curve = c;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.34 * vol, t + dur * .45); g.gain.linearRampToValueAtTime(.26 * vol, t + dur * .75); g.gain.linearRampToValueAtTime(0, t + dur);
    f1.type = f2.type = 'bandpass'; f1.Q.value = 3; f2.Q.value = 5; f1.frequency.setValueAtTime(170, t); f1.frequency.linearRampToValueAtTime(300, t + dur * .5); f1.frequency.linearRampToValueAtTime(190, t + dur); f2.frequency.setValueAtTime(420, t); f2.frequency.linearRampToValueAtTime(610, t + dur * .4); f2.frequency.linearRampToValueAtTime(380, t + dur);
    for (const [f, k] of [[41, 1], [43.6, .8], [61.8, .5], [83, .35]]) { const o = A.createOscillator(), e = A.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f * .86, t); o.frequency.linearRampToValueAtTime(f * 1.06, t + dur * .42); o.frequency.linearRampToValueAtTime(f * .8, t + dur); e.gain.value = k * .5; o.connect(e).connect(sh); o.start(t); o.stop(t + dur + .1); }
    const lo = A.createBiquadFilter(); lo.type = 'lowpass'; lo.frequency.value = 130; sh.connect(f1).connect(g); const g2 = A.createGain(); g2.gain.value = .5; sh.connect(f2).connect(g2).connect(g); const g3 = A.createGain(); g3.gain.value = .6; sh.connect(lo).connect(g3).connect(g); g.connect(this.bus.low); const r = A.createGain(); r.gain.value = .8; g.connect(r).connect(this.send);
  }
  boom(v) {
    this.tone(74, 27, 1.5, .95 * v, { h: [[1, 1], [2, .55], [3, .4], [4.1, .22], [6.2, .12]], rev: .8, a: .008 }); this.noise(420, 60, 1.3, .8 * v, { type: 'lowpass', q: .7, rev: .6 }); this.noise(1500, 260, .28, .42 * v, { q: .7, rev: .5 }); this.clacks(16, .22 * v, 1500, 1.6); this.clacks(10, .16 * v, 900, 2.6);
  }
  breathOut(v, at = 0) { this.noise(1150, 560, .42, v * .5, { a: .05, q: 1.1, at }); this.noise(2400, 1500, .34, v * .16, { a: .05, q: .8, at }); }
  heart(v) { for (const at of [0, .34]) { this.tone(66, 36, .3, .7 * v * (at ? .7 : 1), { at, h: [[1, 1], [2, .6], [3, .4], [5, .2]], rev: .5 }); this.noise(1500, 500, .02, .16 * v, { at }); } }
  breathIn(v, d) { this.noise(900, 1900, d, v * .34, { a: d * .6, q: 1.2 }); }
  update(dt, me, s) {
    if (!this.on) return; if (s.M) this.quake(dt, s.M); const t = this.wt = (this.wt || 0) + dt, w = s.wind * (.55 + clamp(me.y / 70, 0, 1) * .5), gust = .7 + .3 * Math.sin(t * .37) + .2 * Math.sin(t * .83 + 2);
    this.to(this.wind.g, .13 * w * gust, s.wind < .9 ? .5 : .3); this.to(this.wind.f, 340 + 190 * gust, .5); this.to(this.wind2.g, .035 * w * gust * gust, .3);
    const near = s.near || 0, cov = s.cover || 0, tk = (s.trickle || 0) / (1 + Math.max(0, Math.abs(me.x - 4.5) - 2.5) / 5) * (1 - cov * .5);
    this.to(this.fbus.frequency, 13000 * Math.pow(.032, cov), .16); this.to(this.fLo.g, .95 * Math.pow(near, .7), .2); this.to(this.fMid.g, .62 * near, .2); this.to(this.fHi.g, .3 * Math.pow(near, 1.4), .2);
    this.to(this.tr.g, .1 * tk * (.7 + .3 * Math.sin(t * 7.3) * Math.sin(t * 3.1)), .06); this.to(this.tr.f, 3300 + 700 * Math.sin(t * 2.3), .1); this.to(this.tr2.g, .11 * tk * (.55 + .45 * Math.sin(t * 5.1 + 1)), .05); this.to(this.tr2.f, 1500 + 500 * Math.sin(t * 3.7), .06);
    // 呼吸：體力越低越急、越大聲
    const low = clamp((55 - me.stam) / 55, 0, 1); this.breathT -= dt; const load = Math.max(low, me.foot ? low : 0);
    if (this.breathT <= 0) { const v = .03 + load * load * .62, per = lerp(3.4, 1.02, Math.pow(load, .8)); this.phase = !this.phase; if (this.phase) this.breathIn(v, per * .42); else this.breathOut(v); this.breathT = per * (this.phase ? .46 : .54); this.puff = !this.phase && load > .25 ? load : 0; }
  }
}
