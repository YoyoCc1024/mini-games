// 玩家：跑、跳、翻上崖邊、喚山、從空中拍下去。沒有體力，也不會死。
import { R } from './rules.js';
import { clamp, lerp, smooth } from './config.js';
import { SPAWN, base, level } from './land.js';
export class Body {
  constructor(sim) { this.sim = sim; this.reset(); }
  reset() { const s = SPAWN; Object.assign(this, { x: s.x, z: s.z, y: base(s.x, s.z), vx: 0, vy: 0, vz: 0, ground: true, gy: null, gv: 0, yaw: 0, pitch: 0, cool: 0, ch: null, cht: 0, was: {}, dive: null, peak: 0, airT: 0, mine: null, stride: 0, power: 1, safe: [s.x, s.z], pull: 0, hop: 0, coy: 0, buf: 0, aim: null, slam: 0, dizzy: 0, plant: 0, keep: 0, gust: 0 }); }
  look() { const c = Math.cos(this.pitch); return [Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c]; }
  get eye() { return [this.x, this.y + R.eye, this.z]; }
  tick(dt, i) {
    const L = this.sim.land, W = this.was; this.yaw = i.yaw; this.pitch = i.pitch; this.cool = Math.max(0, this.cool - dt); this.dizzy = Math.max(0, this.dizzy - dt); this.plant = Math.max(0, this.plant - dt); this.coy = this.ground ? .1 : Math.max(0, this.coy - dt); this.buf = i.jump && !W.jump ? .12 : Math.max(0, this.buf - dt);
    this.target(L); this.hands(dt, i, L); this.move(dt, i, L); for (const k of ['jump', 'call', 'rise', 'act']) W[k] = i[k];
    // 卡在半空中的石頭夾縫，三秒沒動就送回來
    if (this.ground || this.gust || Math.hypot(this.x - this.hx, this.y - this.hy, this.z - this.hz) > .6 || this.hx === undefined) { this.hx = this.x; this.hy = this.y; this.hz = this.z; this.ht = 0; } else if ((this.ht += dt) > 3) { this.ht = 0; this.back(); }
    this.apart(); if (this.y < level(this.x, this.z) - 21) this.back();
  }
  // 病魔的身體擋路：碰得到地的時候往外推，不會站進牠裡面
  apart() { const D = this.sim.demon; if (['sleep', 'gone', 'burrow', 'flee'].includes(D.st) || D.air) return; const a = this.x - D.x, b = this.z - D.z, l = Math.hypot(a, b) || 1, r = 3.1 * D.s; if (l < r && this.y < D.y + (D.open ? 2.4 : 5) * D.s) { this.x += a / l * (r - l) * .3; this.z += b / l * (r - l) * .3; } }
  back() { const [x, z] = this.safe; Object.assign(this, { x, z, y: this.sim.land.y(x, z) + .1, vx: 0, vy: 0, vz: 0, dive: null, ground: false, gy: null, peak: -99 }); this.sim.emit('back'); }
  // 準星指著哪一塊地
  target(L) { const e = this.eye, l = this.look(), h = L.ray(e, l, R.call.far); if (h) this.aim = h; else { let d = Math.hypot(l[0], l[2]) || 1, f = 24; let x = this.x + l[0] / d * f, z = this.z + l[2] / d * f; this.aim = { x, z, y: L.y(x, z), t: f, far: true }; } // 還沒醒的石柱：大概指到就算
    this.aim.col = null; if (this.ground) for (const c of L.cols) { if (c.on) continue; const a = c.x - e[0], b = L.y(c.x, c.z) - e[1], q = c.z - e[2], d = Math.hypot(a, b, q); if (d > R.call.far || d < c.r + 3 || (a * l[0] + b * l[1] + q * l[2]) / d < Math.cos(Math.atan(c.r / d) + .06) || this.aim.t < d - c.r - 4 && !this.aim.far) continue; this.aim = { x: c.x, z: c.z, y: b + e[1], t: d, col: c }; }
    this.aim.wet = L.wet.at(this.aim.x, this.aim.z) > .5; }
  hands(dt, i, L) {
    const W = this.was, down = i.call && !W.call ? 'call' : i.rise && !W.rise ? 'rise' : null, air = !this.ground && this.y - L.y(this.x, this.z) > R.dive.min;
    if (this.dive) { this.ch = null; return; }
    if (down === 'call' && air && !this.dive) { this.plunge(L); return; }
    if (down && !this.ch) { this.ch = down; this.cht = 0; this.sim.emit('charge', { k: down }); }
    if (!this.ch) return; this.cht += dt; if (i[this.ch]) return; // 還按著：繼續蓄力
    const near = this.y - L.y(this.x, this.z) < 1.1, k = smooth((this.cht - .16) / (R.charge - .16)); if (this.cool > 0) return;
    if (this.ch === 'rise') { if (!near) { if (this.cht > .5) this.ch = null; return; } this.rise(k, i, L); } else this.call(k, L); this.ch = null; this.cool = R.cool;
  }
  // 托起自己：腳下的山猛然隆起
  rise(k, i, L) {
    const q = R.launch, wet = L.wet.at(this.x, this.z) > .5, v = lerp(q.v[0], q.v[1], k) * (1 + (this.power - 1) * .5) * (wet ? q.wet : 1) + 5 * Math.max(0, L.heave(this.z)); /* 趁山吸氣的時候跳，會更高 */ const [wx, wz] = this.wish(i);
    this.mine = { k, wx, wz, f: lerp(q.fwd[0], q.fwd[1], k) * (wet ? .5 : 1), t: .6 }; L.bump(this.x, this.z, lerp(...q.R, k) * 1.25, v * q.T / 1.5, q.T, { down: 1.1 + k * .5, hold: .05 }); if (wet) L.wet.clean(this.x, this.z, 2.6 + 1.6 * k);
    this.sim.emit('rise', { k, wet, up: L.heave(this.z), x: this.x, y: this.y, z: this.z }); this.sim.stats.rise++;
  }
  // 叫遠處的山：一道浪從腳下衝出去
  call(k, L) {
    const q = R.call, a = this.aim, dx = a.x - this.x, dz = a.z - this.z, d = Math.max(.01, Math.hypot(dx, dz)), s = Math.min(2.2, d * .5), p = this.power; this.slam = 1;
    this.sim.waves.push({ col: this.sim.land.cols.some(c => Math.hypot(c.x - a.x, c.z - a.z) < c.r + 1.5), x: this.x + dx / d * s, z: this.z + dz / d * s, ux: dx / d, uz: dz / d, left: d - s, k, bite: lerp(...q.bite, k) * p, p, b: L.bump(this.x + dx / d * s, this.z + dz / d * s, 2.5 + k * .9, q.ridge * (1 + .6 * k), 0, { vx: dx / d * q.speed, vz: dz / d * q.speed }) });
    this.sim.emit('call', { k, x: this.x, y: this.y, z: this.z }); this.sim.stats.call++;
  }
  // 從空中拍下去
  plunge(L) { const e = this.eye, a = this.aim, l = this.look(); let tx = a.x, tz = a.z; const h = this.y - L.y(this.x, this.z), m = Math.hypot(tx - this.x, tz - this.z), M = h * 1.5 + 5; if (a.far && l[1] > -.12) { tx = this.x + l[0] * h * .7; tz = this.z + l[2] * h * .7; } else if (m > M) { tx = this.x + (tx - this.x) * M / m; tz = this.z + (tz - this.z) * M / m; } this.dive = { x: tx, z: tz, from: this.y, t: 0 }; this.vy = Math.max(this.vy * .2, 1.5); this.sim.emit('dive'); }
  wish(i) { const s = Math.sin(this.yaw), c = Math.cos(this.yaw); let l = Math.hypot(i.mx, i.my); l = l > 1 ? 1 / l : 1; return [(c * i.mx + s * i.my) * l, (s * i.mx - c * i.my) * l]; }
  move(dt, i, L) {
    const [wx, wz] = this.wish(i), hold = this.pull > 0 ? 0 : this.ch && this.ground ? .55 : 1, wet = this.ground && L.wet.at(this.x, this.z) > .5; if (this.mine && (this.mine.t -= dt) < 0) this.mine = null;
    const up = L.wind(this.x, this.y, this.z); this.gust = up; if (up && !this.dive) { if (this.ground) { this.ground = false; this.gy = null; this.airT = 0; this.v0 = 0; this.peak = this.y; this.vy = Math.max(this.vy, 4); this.sim.emit('gust'); } if (this.vy < up) this.vy = Math.min(up, this.vy + (R.g + 26) * dt); this.peak = this.y; }
    if (this.dive) { // 俯衝：先頓一下，再筆直往目標衝
      const d = this.dive; d.t += dt; if (d.t > .1) { const y = L.y(d.x, d.z), a = d.x - this.x, b = y - this.y, c = d.z - this.z, l = Math.hypot(a, b, c) || 1, s = R.dive.speed * clamp((d.t - .1) / .12, .3, 1); this.vx = a / l * s; this.vy = Math.min(-6, b / l * s); this.vz = c / l * s; } else { this.vx *= .96; this.vz *= .96; }
      this.x += this.vx * dt; this.z += this.vz * dt; this.y += this.vy * dt; const g = L.y(this.x, this.z); if (this.y <= g) { const fall = Math.max(0, d.from - g); this.y = g; this.vx = this.vy = this.vz = 0; this.dive = null; this.ground = true; this.gy = null; this.slam = 1; this.cool = .2; this.plant = .7; this.sim.smash(this.x, this.z, fall); } return;
    }
    if (this.ground) {
      if (this.keep) this.keep = Math.max(0, this.keep - dt); const a = 1 - Math.exp(-(wet ? 2.2 : this.keep && this.ch === 'rise' ? 1.2 : 11) * dt), sp = R.walk * hold * (this.dizzy ? .4 : 1); this.vx += (wx * sp - this.vx) * a; this.vz += (wz * sp - this.vz) * a;
      if (this.buf > 0) { this.jump(); }
    } else { this.vx += wx * R.air * dt; this.vz += wz * R.air * dt; const s = Math.hypot(this.vx, this.vz), m = Math.max(R.airMax, this.v0 || 0); if (s > m) { this.vx *= m / s; this.vz *= m / s; } if (this.buf > 0 && this.coy > 0) this.jump(); this.airT += dt; }
    // 往旁邊移動：太陡太高的地方過不去，矮一點的翻上去
    const old = L.y(this.x, this.z); let nx = this.x + this.vx * dt, nz = this.z + this.vz * dt; const feet = this.ground ? old : this.y;
    const blocked = (x, z) => { const h = L.y(x, z) - feet; return h > (this.ground ? .02 + R.steep * Math.hypot(x - this.x, z - this.z) : 0) && this.ahead(x, z, feet, L) > R.step; };
    if (blocked(nx, nz)) {
      const l = Math.hypot(wx, wz), up = l > .3 ? this.ahead(this.x + wx / l * .5, this.z + wz / l * .5, feet, L) : 9;
      if (up < R.mantle && up > .3 && this.vy < 7 && this.hop <= 0) { this.vy = Math.sqrt(2 * R.g * (up + .3)); this.ground = false; this.gy = null; this.hop = .5; this.y = Math.max(this.y, feet); this.sim.emit('mantle'); nx = this.x; nz = this.z; }
      else { const g = L.grad(nx, nz, .25), q = Math.hypot(...g) || 1, ux = -g[0] / q, uz = -g[1] / q, d = this.vx * ux + this.vz * uz; if (d < 0) { this.vx -= ux * d; this.vz -= uz * d; } nx = this.x + this.vx * dt + ux * .01; nz = this.z + this.vz * dt + uz * .01; if (blocked(nx, nz)) { nx = this.x + ux * .012; nz = this.z + uz * .012; this.vx *= .8; this.vz *= .8; } }
    }
    this.hop = Math.max(0, this.hop - dt); if (this.ground) this.stride += Math.hypot(nx - this.x, nz - this.z); this.x = nx; this.z = nz; const g = L.y(nx, nz);
    if (this.ground) {
      // 腳下的地自己動了多快：衝上來又慢下來的那一刻，人就被拋出去
      const gv = this.gy === null ? 0 : (L.extra(nx, nz) - this.gy) / dt; if (this.gv > 3 && gv < this.gv - R.g * dt * 1.5 && !this.plant) { /* 自己拍下去的震波不會把自己彈走 */ this.ground = false; this.vy = this.mine ? this.gv : Math.min(this.gv, 9); this.gy = null; this.gv = 0; this.y = g; this.airT = 0; const m = this.mine; if (m) { this.vx += m.wx * m.f; this.vz += m.wz * m.f; } { const v = Math.hypot(this.vx, this.vz); if (v > 19) { this.vx *= 19 / v; this.vz *= 19 / v; } } this.v0 = Math.hypot(this.vx, this.vz); this.peak = this.y; this.sim.emit('off', { v: this.vy, mine: !!m }); return; }
      this.gv = gv; this.gy = L.extra(nx, nz);
      if (this.y - g > .5 && this.vy <= 0) { this.ground = false; this.vy = 0; this.gy = null; this.airT = 0; this.v0 = Math.hypot(this.vx, this.vz); this.peak = this.y; return; } this.y = g;
      const G = L.grad(nx, nz, .4), s = Math.hypot(...G); if (s > R.steep) { const k = (s - R.steep + .3) * 9 * dt; this.vx -= G[0] / s * k * 2; this.vz -= G[1] / s * k * 2; } else if (!wet && s < .7 && L.lift.h < .1) { this.st = (this.st || 0) + dt; if (this.st > .5) { this.st = 0; this.safe = [nx, nz]; } }
    } else {
      this.vy -= R.g * dt; this.y += this.vy * dt; this.peak = Math.max(this.peak, this.y); if (this.y <= g) { const G = L.grad(nx, nz, .3), s = Math.hypot(...G) || 1, fall = this.peak - g, below = g - L.y(nx - G[0] / s * .35, nz - G[1] / s * .35); this.y = g; if (below > .6 && this.vy < 0) { this.vy = Math.max(this.vy, -9); this.x -= G[0] / s * 5 * dt; this.z -= G[1] / s * 5 * dt; } /* 貼著崖面往下滑，腳下真的還有落差才滑 */ else if (this.vy <= 1) { this.ground = true; this.gy = null; this.gv = 0; this.keep = this.ch === 'rise' ? .3 : 0; this.sim.emit('land', { fall, v: -this.vy }); this.vy = 0; } }
    }
  }
  ahead(x, z, feet, L) { const dx = x - this.x, dz = z - this.z, l = Math.hypot(dx, dz) || 1, r = R.rad; return Math.max(L.y(x, z), L.y(x + dx / l * r, z + dz / l * r)) - feet; }
  jump() { this.buf = this.coy = 0; this.vy = R.jump; this.ground = false; this.gy = null; this.airT = 0; this.v0 = Math.hypot(this.vx, this.vz); this.peak = this.y; this.sim.emit('jump'); }
  knock(x, z, v, up) { const a = this.x - x, b = this.z - z, l = Math.hypot(a, b) || 1; this.vx = a / l * v; this.vz = b / l * v; this.vy = up; this.v0 = v; this.ground = false; this.gy = null; this.dive = null; this.ch = null; this.pull = 0; this.dizzy = .8; this.peak = this.y; this.sim.emit('knock'); this.sim.stats.hit++; }
}
