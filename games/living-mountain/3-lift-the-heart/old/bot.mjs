// 沒有畫面的自動玩家。它只是用來找程式錯誤的工具，不是用來保證地圖爬得上去。
import { CFG as C, dot, len, norm, sub } from '../js/config.js';
export class Bot {
  constructor(sim, pts, o = {}) { this.sim = sim; const k = sim.map.sy ?? 1; this.pts = pts.map(p => ({ ...p, y: p.y * k })); /* 路線寫的是沒乘 b.sy 的高度，這裡統一乘 */ this.i = 0; this.yaw = 0; this.pitch = 0; this.t = 0; this.o = o; this.log = []; this.stuck = 0; this.best = 1e9; }
  step() {
    const s = this.sim, m = s.me, P = this.pts[this.i], inp = { mx: 0, my: 0, yaw: this.yaw, pitch: this.pitch, grip: false, jump: false }; if (!P) return false;
    const eye = P.y + (P.eye ? 0 : C.eye), d = [P.x - m.x, eye - m.y, P.z - m.z], h = Math.hypot(d[0], d[2]), D = len(d), tol = P.tol ?? .8;
    if (D < tol && (!P.stand || m.mode === 'walk')) { this.log.push(`${this.i}:${P.name || ''}@${s.t.toFixed(1)} st${m.stam.toFixed(0)}`); this.i++; this.best = 1e9; this.stuck = 0; return true; }
    if (D < this.best - .05) { this.best = D; this.stuck = 0; } else this.stuck += C.dt; if (this.stuck > (P.wait ?? 14)) { this.fail = `卡在 ${this.i}:${P.name || ''} mode ${m.mode} at ${[m.x, m.y, m.z].map(v => v.toFixed(2))} N ${m.N.map(v => v.toFixed(2))} target ${[P.x, eye, P.z].map(v => v.toFixed(1))} st ${m.stam.toFixed(0)}`; return false; }
    if (m.mode === 'climb') {
      const N = m.N, w = [dot(d, m.R), dot(d, m.U)], l = Math.hypot(w[0], w[1]) || 1; this.yaw = Math.hypot(N[0], N[2]) > .2 ? Math.atan2(-N[0], N[2]) : this.yaw; this.pitch = P.pitch ?? Math.asin(Math.max(-1, Math.min(1, -N[1]))) * .8; inp.grip = true; inp.mx = w[0] / l; inp.my = w[1] / l;
      if (m.foot && m.stam < (P.rest ?? 95) && !this.o.norest) inp.mx = inp.my = 0; if (P.leap && D < P.leap.at + tol) { this.yaw = P.leap.yaw; this.pitch = P.leap.pitch || 0; inp.jump = this.lk > .3; this.lk = (this.lk || 0) + C.dt; inp.mx = inp.my = 0; } 
    } else {
      if (h > .35) this.yaw = Math.atan2(d[0], -d[2]); this.pitch = .2; inp.my = h > .15 ? 1 : 0; const rest = m.mode === 'walk' && m.stam < (P.rest ?? 95) && m.ground; if (rest && !this.o.norest) inp.my = 0; else inp.grip = P.grip !== false && !m.latch && (d[1] > .6 || m.mode === 'air' && !P.nograb);
      if (m.mode === 'walk' && this.stuck > .6 && !rest && m.ground && (this.jt = (this.jt || 0) + C.dt) > .4) { inp.jump = true; this.jt = 0; } // 被矮石頭擋住就跳
      if (P.jump && m.mode === 'walk' && m.ground && !rest) { const j = Math.hypot(P.jump[0] - m.x, P.jump[1] - m.z); if (!this.at) { this.yaw = Math.atan2(P.jump[0] - m.x, -(P.jump[1] - m.z)); if (j < .3) this.at = true; } else inp.jump = true; inp.grip = false; } else if (m.mode !== 'walk') this.at = false;
    }
    inp.yaw = this.yaw; inp.pitch = this.pitch; s.step(inp); this.t += C.dt; return true;
  }
  run(max = 200) { while (this.t < max && this.step()); if (this.i < this.pts.length && !this.fail) this.fail = `時間到 ${this.i} at ${[this.sim.me.x, this.sim.me.y, this.sim.me.z].map(v => v.toFixed(2))}`; return this; }
}
