import { CFG as C, N, T } from './config.js';
import { Climber } from './climber.js';
import { Mountain } from './mountain.js';
import { gripPoint } from './build.js';

export class Sim {
  constructor(wall, seed = 1) { this.wall = wall; this.seed = seed; this.events = []; this.opt = { move: true }; this.reset(); } // opt.move：大震動時操作的感覺（Esc 選單可以關）
  reset(seed = this.seed) {
    this.seed = seed; this.t = 0; this.n = 0; this.events.length = 0; this.done = false;
    this.stats = { falls: 0, fallM: 0, best: 0 };
    this.mt = new Mountain(this); this.me = new Climber(this, this.wall);
  }
  emit(type, o) { this.events.push({ type, t: this.t, ...o }); }
  step(inp) {
    const dt = C.dt, me = this.me; this.t += dt; this.n++;
    this.mt.tick(dt); if (this.n % 4 === 0) this.aimTick(); me.tick(dt, inp);
    this.stats.best = Math.max(this.stats.best, me.y - C.eye);
    const g = this.wall.gate; if (!this.done && g && me.mode === 'walk' && me.y - C.eye > this.wall.topY - .1 && Math.abs(me.x - g.x) < 1.6 && Math.abs(me.z - g.z) < 1.4) { this.done = true; this.doneT = this.t; this.emit('summit', { t: this.t }); }
  }
  // 準星正看著哪個抓點（只用在伸手的偏好和跳躍方向）
  aimTick() {
    const me = this.me, d = me.look(), hit = this.wall.space.ray(me.x, me.y, me.z, d[0], d[1], d[2], 12); me.aim = null;
    let best = null, bs = .11;
    for (const h of this.wall.holdsNear(me.x + d[0] * 4, me.y + d[1] * 4, 6, this._a || (this._a = []))) {
      const g0 = gripPoint(h, me.x + d[0] * 3, h.y, me.z + d[2] * 3), k = N[h.n];
      // 抓點沿線上離視線最近的位置
      const g = nearLine(h, me, d) || g0, ax = g[0] - me.x, ay = g[1] - me.y, az = g[2] - me.z, L = Math.hypot(ax, ay, az); if (L < .5 || L > 9) continue;
      if (hit && hit.t < L - 1.2) continue;
      if (ax * k[0] + az * k[2] > .2) continue;
      const c = (ax * d[0] + ay * d[1] + az * d[2]) / L, ang = Math.acos(Math.min(1, c)); if (ang < bs) { bs = ang; best = { hold: h, x: g[0], y: g[1], z: g[2], d: L }; }
    }
    me.aim = best;
    if (!best && hit && !hit.inside && hit.t < 9) me.aim = { hold: null, x: me.x + d[0] * hit.t, y: me.y + d[1] * hit.t, z: me.z + d[2] * hit.t, d: hit.t };
  }
}
function nearLine(h, me, d) {
  const t = T[h.n], wx = h.x - me.x, wy = h.y - me.y, wz = h.z - me.z, b = t[0] * d[0] + t[2] * d[2], dw = d[0] * wx + d[1] * wy + d[2] * wz, tw = t[0] * wx + t[2] * wz, den = 1 - b * b; if (den < .02) return null;
  const s = Math.max(-h.hw + .07, Math.min(h.hw - .07, (b * dw - tw) / den)); return [h.x + t[0] * s, h.y, h.z + t[2] * s];
}
