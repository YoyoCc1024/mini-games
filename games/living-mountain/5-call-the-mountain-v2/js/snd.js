// 喚山的聲音。石頭、腳步、黑水、病魔都用真的錄音（clips.js），這裡決定每件事聽起來怎樣。
// 第 2 版以前幾乎都是白噪音過濾出來的，作者說「挺吵的，很像雜訊」，所以這裡不用白噪音；持續的聲音只留很小的風。
import { Audio } from './audio.js';
import { clamp, lerp } from './config.js';
const rnd = (a, b) => a + Math.random() * (b - a);
export class Snd extends Audio {
  start() {
    const first = !this.on; super.start(); if (!first || !this.on) return; const A = this.A, SR = A.sampleRate;
    { const L = SR * 1.8 | 0, ir = A.createBuffer(2, L, SR); for (let c = 0; c < 2; c++) { const e = ir.getChannelData(c); let y = 0; for (let i = 0; i < L; i++) { const q = i / L; y += (Math.random() * 2 - 1 - y) * lerp(.35, .05, Math.sqrt(q)); e[i] = y * Math.pow(1 - q, 3.4) * Math.min(1, i / 700); } } this.rev.buffer = null; this.rev = Object.assign(A.createConvolver(), { buffer: ir }); this.send.disconnect(); this.send.connect(this.rev); const g = A.createGain(); g.gain.value = .3; this.rev.connect(g).connect(this.bus.amb); } // 回音越後面越悶，不再是一片沙沙聲
    { const L = SR * 9 | 0, F = SR | 0, b = A.createBuffer(1, L, SR), d = b.getChannelData(0), x = new Float32Array(L + F); let y = 0, m = 0; for (let i = 0; i < L + F; i++) { y = y * .985 + (Math.random() * 2 - 1) * .09; x[i] = y; m = Math.max(m, Math.abs(y)); } for (let i = 0; i < L; i++) { const k = i < F ? i / F : 1; d[i] = (i < F ? x[i] * Math.sqrt(k) + x[L + i] * Math.sqrt(1 - k) : x[i]) / m; } this.nb = b; } // 風的底：低沉的噪音，頭尾接得起來
    this.w1 = this.loop('bandpass', 300, 5, 'amb'); this.w2 = this.loop('bandpass', 560, 9, 'amb'); this.fallL = this.loop('bandpass', 260, 1.2, 'sfx'); this.rum = this.loop('lowpass', 95, .7, 'amb'); this.jet = this.loop('bandpass', 380, 3, 'amb');
  }
  async load() {
    super.load(); try { const { AT, CLIPS } = await import('./clips.js'), s = atob(CLIPS), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); const B = await this.A.decodeAudioData(b.buffer), d = B.getChannelData(0), SR = B.sampleRate;
      let k = 0; while (k < d.length && Math.abs(d[k]) < .02) k++; const off = k / SR - AT.rock[0][0]; // 各家瀏覽器解出來的開頭會差幾十毫秒，用第一顆石頭對齊
      this.at_ = {}; for (const n in AT) this.at_[n] = AT[n].map(([t, l]) => [Math.max(0, t + off), l]); this.cb = B;
      const [t, l] = this.at_.ooze[0], o = this.A.createBufferSource(), g = this.A.createGain(), f = this.A.createBiquadFilter(); o.buffer = B; o.loop = true; o.loopStart = t + .05; o.loopEnd = t + l - .1; o.playbackRate.value = .55; f.type = 'lowpass'; f.frequency.value = 700; g.gain.value = 0; o.connect(f).connect(g).connect(this.bus.sfx); o.start(0, t + .05); this.ooz = g.gain;
    } catch (e) { console.warn('錄音讀不到', e); }
  }
  // 放一個錄音。k 哪一類、v 多大聲、rate 越小越低沉（石頭聽起來越大塊）、f 把高音悶掉
  hit(k, v, o = {}) {
    if (!this.on || !this.cb || v < .004 || (this.live || 0) > 44) return; const A = this.A, L = this.at_[k], q = this.lastI ||= {}; let i = Math.floor(Math.random() * L.length); if (i === q[k]) i = (i + 1) % L.length; q[k] = i; const [t0, l] = L[i], r = (o.rate || 1) * rnd(.92, 1.08), t = A.currentTime + (o.at || 0), s = A.createBufferSource(), g = A.createGain(); s.buffer = this.cb; s.playbackRate.value = r; g.gain.value = v; let x = s; if (o.f) { x = A.createBiquadFilter(); x.type = 'lowpass'; x.frequency.value = o.f; s.connect(x); } x.connect(g);
    const p = this.pan(o.pan), B = this.bus.sfx; g.connect(p || B); if (p) p.connect(B); if (o.rev) { const e = A.createGain(); e.gain.value = o.rev; g.connect(e).connect(this.send); } this.live = (this.live || 0) + 1; s.onended = () => this.live--; s.start(t, t0, l); 
  }
  // 石頭落下：先大塊再小塊，越來越稀
  rocks(n, v, o = {}) { const span = o.span ?? .8; for (let i = 0; i < n; i++) { const q = (i + Math.random() * .8) / n; this.hit('rock', v * 1.5 * rnd(.45, 1) * (1 - q * .55), { rate: lerp(o.lo ?? .45, o.hi ?? 1, q), at: (o.at || 0) + span * Math.pow(q, 1.3), pan: clamp((o.pan || 0) + rnd(-.35, .35), -1, 1), rev: .35, f: o.f || 6000 }); } }
  // 底層那些小聲音，一起換成錄音
  gurgle(v, pan) { for (let i = 0; i < 3; i++) this.hit(i ? 'bub' : 'mud', v * .5, { rate: rnd(.5, .8), at: i * rnd(.08, .2), pan, f: 2200 }); }
  clacks(n, v, f, span = .5, pan = 0) { this.rocks(Math.ceil(n / 5), v * 1.2, { span, pan, lo: .5, hi: .95 }); }
  boom(v) { this.hit('thud', .95 * v, { rate: .5, rev: .5 }); this.hit('crack', .4 * v, { rate: .55, f: 4000, rev: .5 }); this.tone(74, 27, 1.3, .7 * v, { h: [[1, 1], [2, .55], [3, .4], [4.1, .2]], rev: .5, a: .006 }); this.rocks(4, .34 * v, { at: .1, span: 1.2 }); }
  breathOut() { } breathIn() { }
  at(e, me, far = 60) { const dx = e.x - me.x, dz = e.z - me.z, d = Math.hypot(dx, dz); return { k: clamp(1.1 - d / far, .06, 1), pan: d < 1 ? 0 : clamp((dx * Math.cos(me.yaw) + dz * Math.sin(me.yaw)) / d, -1, 1) * Math.min(.8, d / 14), at: d / 340 }; }
  // 山隆起：沉沉一撞、岩石裂開、低音，接著石頭滾落
  heave(k, o) { const v = lerp(.45, 1, k) * o.k; this.hit('thud', .95 * v, { rate: lerp(.75, .52, k), pan: o.pan, at: o.at, rev: .4 }); this.hit('crack', .5 * v, { rate: lerp(.8, .55, k), pan: o.pan, at: o.at, f: 4500, rev: .4 }); this.tone(84, 30, .8 + .4 * k, .6 * v, { h: [[1, 1], [2, .7], [3, .45], [4.1, .2]], rev: .4, a: .006, pan: o.pan, at: o.at }); this.rocks(3 + Math.round(4 * k), .42 * v, { at: o.at + .06, span: .5 + .6 * k, pan: o.pan }); }
  play(e, me) {
    if (!this.on) return; const o = e.x === undefined ? { k: 1, pan: 0, at: 0 } : this.at(e, me), p = o.pan;
    switch (e.type) {
      case 'call': this.hit('thud', .55, { rate: .9 }); this.hit('rock', .2, { rate: .7, f: 2600 }); break;
      case 'rise': this.heave(.25 + .6 * e.k, { k: .85, pan: 0, at: 0 }); break;
      case 'off': if (e.mine) this.hit('whoosh', .5, { rate: .55, f: 1500 }); break;
      case 'burst': this.heave(e.k, o); break;
      case 'stuck': this.hit('mud', .7 * o.k, { rate: .6, pan: p, rev: .2 }); this.gurgle(.6 * o.k, p); break;
      case 'stir': this.groan(1.6, .4 * o.k); this.rocks(3, .3 * o.k, { pan: p }); break;
      case 'stand': this.groan(e.T + 1.6, .9); this.heave(1, { ...o, k: Math.max(.6, o.k) }); this.hit('mud', .6, { rate: .45, pan: p, rev: .4 }); break;
      case 'vent': this.boom(1); this.groan(4, .8); this.hit('mud', .8, { rate: .45, pan: p, rev: .5 }); this.rocks(6, .4, { span: 1.6, pan: p }); break;
      case 'gust': this.hit('whoosh', .7, { rate: .4, f: 1300 }); break;
      case 'dive': this.hit('whoosh', .6, { rate: .75, f: 1800 }); break;
      case 'smash': this.boom(.55 + .45 * Math.min(1, e.k)); this.rocks(4 + Math.round(4 * Math.min(1, e.k)), .45, { at: .05, span: .9 }); break;
      case 'land': { const k = clamp(Math.sqrt(Math.max(0, e.fall) / 9), .2, 1); this.hit('foot', .5 + .4 * k, { rate: lerp(.95, .7, k) }); if (k > .5) { this.hit('thud', .45 * k, { rate: .85 }); this.rocks(2, .16 * k, { span: .3, lo: .7, hi: 1 }); } break; }
      case 'jump': this.hit('foot', .4, { rate: 1.05 }); break;
      case 'mantle': this.hit('foot', .45, { rate: .85 }); this.hit('rock', .1, { rate: .9, at: .08, f: 2800 }); break;
      case 'knock': this.hit('thud', .85, { rate: .7 }); this.hit('mud', .7, { rate: .7 }); break;
      case 'back': this.groan(2, .4); break;
      case 'grab': this.gurgle(.7, 0); break;
      case 'splat': this.hit('mud', .7 * o.k, { rate: .8, pan: p }); break;
      case 'lift': this.groan(8, 1); this.heave(.8, { k: .8, pan: 0, at: 0 }); break;
      case 'lifted': this.boom(.6); this.groan(3, .5); break;
      case 'home': this.groan(7, 1); this.boom(.5); this.heart(1); break;
      case 'step': { const v = clamp(e.v, .45, 1), pan = e.i ? .1 : -.1; if (e.wet) { this.hit('mud', .16 * v, { rate: rnd(.9, 1.15), pan, f: 1800 }); break; } this.hit('foot', .3 * v, { rate: rnd(.85, 1.1), pan }); if (Math.random() < .3) this.hit('rock', .035 * v, { rate: 1.1, pan, f: 3000, at: .04 }); break; }
      case 'demon': this.demon(e, o); break;
    }
  }
  heart(v) { for (const at of [0, .34]) this.tone(66, 36, .3, .7 * v * (at ? .7 : 1), { at, h: [[1, 1], [2, .6], [3, .4], [5, .15]], rev: .3 }); }
  // 牠的聲音：很低的喉音，加上濕濕的泥水
  growl(v, rate, pan) { this.hit('voice', .75 * v, { rate, pan, rev: .5, f: 1800 }); this.hit('voice', .4 * v, { rate: rate * .7, pan, at: .06, rev: .5, f: 900 }); this.hit('mud', .3 * v, { rate: .5, pan, at: .1 }); }
  demon(e, o) {
    const v = Math.max(.35, o.k), p = o.pan; switch (e.k) {
      case 'wake': this.growl(1, .42, p); this.groan(3, .5); break;
      case 'rear0': this.growl(.8 * v, .5, p); break; case 'spit0': this.growl(.6 * v, .72, p); break; case 'spout0': this.growl(.8 * v, .6, p); break; case 'burrow0': this.hit('mud', .7 * v, { rate: .45, pan: p }); this.gurgle(v, p); break;
      case 'slam': this.boom(.8 * v); this.hit('mud', .9 * v, { rate: .5, pan: p, rev: .4 }); break;
      case 'spit': this.hit('mud', .5 * v, { rate: 1, pan: p }); break;
      case 'spout': case 'burst': this.boom(.5 * v); this.hit('mud', .9 * v, { rate: .55, pan: p, rev: .4 }); this.hit('mud', .6 * v, { rate: .7, at: .12, pan: p }); break;
      case 'reel': this.growl(.8 * v, .85, p); break;
      case 'guard': this.hit('mud', .9 * v, { rate: .6, pan: p }); this.gurgle(v, p); break;
      case 'thrown': this.growl(v, .95, p); break;
      case 'fall': this.boom(.9 * v); this.hit('mud', .8 * v, { rate: .5, pan: p }); break;
      case 'up': this.growl(.7 * v, .5, p); break;
      case 'pulled': this.growl(v, .9, p); this.hit('mud', .9, { rate: .6 }); this.groan(3.5, .7); this.heart(.8); break;
      case 'gone': this.growl(1, .7, p); this.hit('mud', 1, { rate: .4, rev: .5 }); this.groan(7, 1); this.heart(1); break;
    }
  }
  update(dt, me, s) {
    if (!this.on || !this.rum) return; const t = this.wt = (this.wt || 0) + dt, gust = .55 + .45 * Math.sin(t * .37) * Math.sin(t * .23 + 1), hi = clamp((me.y - 2) / 100, 0, 1); // 風：兩個會慢慢滑動的音高，一陣一陣，間隔會完全停下來
    this.to(this.w1.g, .34 * (.5 + .5 * hi) * gust, .5); this.to(this.w1.f, 270 + 90 * Math.sin(t * .31) + 60 * hi, .5); this.to(this.w2.g, .3 * (.3 + .7 * hi) * gust * gust, .6); this.to(this.w2.f, 520 + 130 * Math.sin(t * .19 + 2), .6);
    const v = me.ground ? 0 : Math.hypot(me.vy, Math.hypot(me.vx, me.vz) * .6), k = clamp((v - 9) / 24, 0, 1); this.to(this.fallL.g, .5 * k, .1); this.to(this.fallL.f, 200 + 260 * k, .1);
    const c = me.ch ? clamp(me.cht / .75, 0, 1) : 0; this.to(this.rum.g, .8 * c * c + (me.pull > 0 ? .5 : 0) + .9 * (s.lift || 0), .12); this.to(this.jet.g, 1.1 * (s.vent || 0), .3); this.to(this.jet.f, 360 + 60 * Math.sin(t * 1.7) + 50 * Math.sin(t * 2.9), .1); if (this.ooz) this.to(this.ooz, .5 * (s.demon || 0), .3);
    // 會跑的浪、正在站起來的石柱、把你托上去的山：沿路一塊一塊的石頭聲
    this.gt = (this.gt || 0) - dt; if (dt && this.gt <= 0) { this.gt = rnd(.07, .13); for (const w of s.waves || []) { const o = this.at(w, me); this.hit('rock', .3 * o.k, { rate: rnd(.42, .7), pan: o.pan, f: 2600 }); if (Math.random() < .5) this.hit('thud', .22 * o.k, { rate: .9, pan: o.pan }); } for (const q of s.cols || []) { const o = this.at(q, me, 90); this.hit('rock', .32 * o.k, { rate: rnd(.34, .6), pan: o.pan, rev: .4, f: 2200 }); if (Math.random() < .3) this.hit('thud', .4 * o.k, { rate: .5, pan: o.pan }); } if (s.lift && Math.random() < .6) this.hit('rock', .26, { rate: rnd(.32, .55), pan: rnd(-.7, .7), rev: .4, f: 2000 }); }
  }
}
