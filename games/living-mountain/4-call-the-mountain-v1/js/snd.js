// 喚山的聲音。底層（噪音、低音、磨石錄音、回音）沿用 audio.js，這裡只決定每件事聽起來怎樣。
import { Audio } from './audio.js';
import { clamp, lerp } from './config.js';
export class Snd extends Audio {
  start() { const first = !this.on; super.start(); if (first && this.on) { this.rum = this.loop('lowpass', 120, .8, 'amb'); this.chg = this.loop('bandpass', 240, 1.4, 'sfx'); this.run = this.loop('bandpass', 300, .8, 'sfx'); this.ooz = this.loop('lowpass', 360, 3, 'sfx'); this.to(this.air.frequency, 9000); } }
  at(e, me, far = 60) { const dx = e.x - me.x, dz = e.z - me.z, d = Math.hypot(dx, dz); return { k: clamp(1.1 - d / far, .06, 1), pan: d < 1 ? 0 : clamp((dx * Math.cos(me.yaw) + dz * Math.sin(me.yaw)) / d, -1, 1) * Math.min(.8, d / 14), at: d / 340 }; }
  // 山隆起：一聲裂、低音、石頭互相磨、碎石落下
  heave(k, o) { const v = lerp(.45, 1, k) * o.k; this.noise(3400, 900, .1, 1 * v, { a: .001, q: .6, pan: o.pan, at: o.at, rev: .5 }); this.tone(84, 27, 1.1 + .5 * k, 1.05 * v, { h: [[1, 1], [2, .7], [3, .5], [4.1, .3], [6.2, .16]], rev: .7, a: .006, pan: o.pan, at: o.at }); this.noise(620, 80, .9 + .5 * k, .95 * v, { type: 'lowpass', q: .7, rev: .5, pan: o.pan, at: o.at }); for (let i = 0; i < 4; i++) this.bit(.45 + .4 * Math.random(), .34, .62 * v, { rate: .62 + .15 * Math.random(), at: o.at + i * .12, pan: o.pan }); this.clacks(9 + 8 * k, .2 * v, 1300, 1.3, o.pan); }
  play(e, me) {
    if (!this.on) return; const o = e.x === undefined ? { k: 1, pan: 0, at: 0 } : this.at(e, me);
    switch (e.type) {
      case 'charge': this.breathIn(.5, .5); break;
      case 'call': this.breathOut(.5); this.noise(1500, 300, .09, .9, { a: .001, q: .6 }); this.tone(110, 40, .4, .85, { h: [[1, 1], [2, .6], [3, .4]] }); break;
      case 'rise': this.heave(.35 + .65 * e.k, { k: .95, pan: 0, at: 0 }); break;
      case 'off': if (e.mine) this.noise(420, 1900, .5, .5, { a: .08, q: .6 }); break;
      case 'burst': this.heave(e.k, o); break;
      case 'stuck': this.noise(700, 160, .5, .5 * o.k, { q: 1.4, pan: o.pan }); this.tone(70, 38, .3, .4 * o.k, { pan: o.pan }); this.gurgle(.5 * o.k, o.pan); break;
      case 'dive': this.breathIn(.5, .16); this.noise(500, 2600, .4, .5, { a: .25, q: .7 }); break;
      case 'smash': this.boom(.5 + .5 * Math.min(1, e.k)); this.heave(Math.min(1, e.k), { k: 1, pan: 0, at: .02 }); break;
      case 'land': { const k = clamp(Math.sqrt(Math.max(0, e.fall) / 9), .2, 1); this.tone(118 - 30 * k, 48, .1 + .12 * k, .6 * k); this.noise(760 - 240 * k, 200, .1 + .1 * k, .5 * k); this.gritty(.16 * k, 0, 3); if (k > .7) this.breathOut(.3, .05); break; }
      case 'jump': this.breathOut(.2); this.noise(500, 1500, .2, .14, { a: .06, q: .7 }); break;
      case 'mantle': this.noise(900, 500, .3, .2, { a: .08, q: .7 }); this.breathOut(.16); this.grab('solid', 1); break;
      case 'knock': this.tone(95, 42, .34, .9, { h: [[1, 1], [2, .6], [3, .35]] }); this.noise(900, 200, .4, .8, { q: .6 }); this.breathOut(.5, .1); this.gurgle(.7, 0); break;
      case 'back': this.groan(2, .4); break;
      case 'grab': this.gurgle(.6, 0); this.breathIn(.5, .4); break;
      case 'splat': this.noise(1200, 240, .25, .6 * o.k, { q: .8, pan: o.pan }); this.gurgle(.5 * o.k, o.pan); break;
      case 'lift': this.groan(8, 1); this.noise(120, 380, 8, .7, { type: 'lowpass', a: 2, q: .7, rev: .4 }); this.clacks(40, .14, 1100, 8); break;
      case 'lifted': this.boom(.5); this.groan(3, .5); break;
      case 'home': this.groan(7, 1); this.boom(.6); this.heart(1); break;
      case 'step': { let j = Math.floor(Math.random() * 7); if (j === this.lastStep) j = (j + 3) % 7; this.lastStep = j; const pan = e.i ? .1 : -.1, v = clamp(e.v, .45, 1), f = [430, 480, 520, 560, 460, 610, 500][j]; if (e.wet) { this.noise(900, 300, .1, .22 * v, { q: 1.5, pan }); this.gurgle(.12, pan); break; } this.noise(f, f * .42, .055 + j % 3 * .01, .13 * v, { q: 1 + j % 2 * .4, pan }); this.noise(f * 1.7, f * .8, .05, .045 * v, { q: .9, pan, at: .045 }); this.gritty(.075 * v, pan, 1 + j % 3); break; }
      case 'demon': this.demon(e, o); break;
    }
  }
  gurgle(v, pan) { for (let i = 0; i < 6; i++) this.tone(130 + Math.random() * 160, 260 + Math.random() * 240, .07 + Math.random() * .05, v * .22, { at: Math.random() * .4, pan, h: [[1, 1]] }); }
  // 牠的聲音：很低的喉音，加上水
  growl(v, f, d, pan) { this.tone(f, f * .62, d, .7 * v, { type: 'sawtooth', h: [[1, .5], [1.06, .4], [2.02, .2]], a: d * .25, rev: .7, pan }); this.noise(f * 5, f * 2.4, d, .8 * v, { a: d * .3, q: 2.5, rev: .6, pan }); this.gurgle(v * .8, pan); }
  demon(e, o) {
    const v = Math.max(.35, o.k), p = o.pan; switch (e.k) {
      case 'wake': this.growl(1, 62, 2.2, p); this.groan(3, .5); break;
      case 'rear0': this.growl(.8 * v, 74, 1, p); break; case 'spit0': this.growl(.6 * v, 98, .5, p); break; case 'spout0': this.growl(.8 * v, 88, .7, p); break; case 'burrow0': this.noise(700, 120, 1, .8 * v, { q: .8, pan: p }); this.gurgle(v, p); break;
      case 'slam': this.boom(.8 * v); this.noise(1400, 200, .6, .9 * v, { q: .5, pan: p, rev: .4 }); break;
      case 'spit': this.noise(800, 1700, .16, .4 * v, { q: 1.2, pan: p }); break;
      case 'spout': case 'burst': this.noise(400, 2200, .6, 1 * v, { a: .06, q: .5, pan: p, rev: .5 }); this.boom(.5 * v); break;
      case 'reel': this.growl(.8 * v, 120, .4, p); break;
      case 'guard': this.noise(1700, 300, .35, .7 * v, { q: .7, pan: p }); this.gurgle(v, p); break;
      case 'thrown': this.growl(1 * v, 150, .9, p); break;
      case 'fall': this.boom(.9 * v); this.noise(900, 160, .7, .8 * v, { q: .6, pan: p }); break;
      case 'up': this.growl(.7 * v, 70, .9, p); break;
      case 'pulled': this.growl(1 * v, 170, 1.3, p); this.noise(2600, 500, .3, .7, { q: .9 }); this.groan(3.5, .7); this.heart(.8); break;
      case 'gone': this.growl(1, 140, 2.6, p); this.groan(7, 1); this.heart(1); break;
    }
  }
  update(dt, me, s) {
    if (!this.on || !this.rum) return; const t = this.wt = (this.wt || 0) + dt, gust = .7 + .3 * Math.sin(t * .37) + .2 * Math.sin(t * .83 + 2), hi = clamp((me.y - 2) / 45, 0, 1); this.to(this.wind.g, .1 * (.7 + hi) * gust, .4); this.to(this.wind.f, 340 + 190 * gust, .5); this.to(this.wind2.g, .03 * (.5 + hi) * gust, .4);
    const v = me.ground ? 0 : Math.hypot(me.vy, Math.hypot(me.vx, me.vz) * .6), k = clamp((v - 6) / 22, 0, 1); this.to(this.fw1.g, .55 * k * Math.sqrt(k), .06); this.to(this.fw1.f, 480 + 900 * k, .06); this.to(this.fw2.g, 1.1 * k * k, .06);
    const c = me.ch ? clamp(me.cht / .75, 0, 1) : 0; this.to(this.chg.g, .5 * c * c + (me.pull > 0 ? .4 : 0), .04); this.to(this.chg.f, 180 + 420 * c, .05); this.to(this.rum.g, .16 + .5 * c + .5 * (s.near || 0) + (s.lift || 0), .15); this.to(this.run.g, .75 * (s.wave || 0), .05); this.to(this.run.f, 260 + 160 * (s.wave || 0), .05); this.to(this.ooz.g, .28 * (s.demon || 0), .2); this.to(this.ooz.f, 200 + 160 * Math.sin(t * 2.3) * Math.sin(t * 1.1), .1);
    if (this.breathT > 0) this.breathT -= dt;
  }
}
