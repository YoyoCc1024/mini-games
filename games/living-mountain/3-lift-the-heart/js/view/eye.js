// 身體和眼睛在哪裡：把起伏、下沉、偏移加在一起，再確認鏡頭沒有鑽進石頭裡。沒有用到 three.js，所以測試可以直接算。
import { CFG as C, clamp, lerp } from '../config.js';
export class Eye {
  constructor(space) { this.space = space; this.body = [0, 0, 0]; this.eye = [0, 0, 0]; this.t = 0; this.fit = 1; this.hang = 0; }
  // 手臂慢鏡頭一點點才跟上（只在大震動時）
  lagY(dt, y, f) { if (this.ay === undefined || Math.abs(y - this.ay) > 1) this.ay = y; this.ay = lerp(this.ay, y, 1 - Math.exp(-dt / C.head.lag)); return clamp(this.ay - y, -.16, .16) * f.live * Math.min(1, f.shake); }
  // s：這一格的身體（內插過）。q：選單「鏡頭跟著身體晃動」。f：feel.js
  update(dt, s, yaw, q, f, walk) {
    this.t += dt; const rx = Math.cos(yaw), rz = Math.sin(yaw), K = q * f.shake, K1 = q * Math.min(1, f.shake), o = s.off, dip = s.dip * K1, hang = this.hang = s.hang * K1;
    const sink = y => y - Math.max(0, dip + Math.min(0, y)); // 大震動時腿已經蹲下去的份，不再重複蹲
    const b = this.body, e = this.eye, sw = s.sway * .05, by = s.y + s.leg; b[0] = s.x + rx * sw + o[0] * K; b[1] = s.y + sink(s.leg) + this.lagY(dt, by, f) - s.sag * .5 + o[1] * K - hang; b[2] = s.z + rz * sw + o[2] * K;
    const step = walk ? -Math.cos(s.stride / C.stride * Math.PI * 2) * C.bob * Math.min(1, walk / 3) : 0; // 每一步踩下去的那一刻最低，腳步聲也在那一刻
    const d = [rx * sw * q + o[0] * K, sink(s.leg * f.legK + f.camY) - s.sag * .5 * K - hang + (step + Math.sin(this.t * 1.7) * .004) * q + o[1] * K, rz * sw * q + o[2] * K], k = this.clear(dt, s, d); for (let j = 0; j < 3; j++) e[j] = (j ? j > 1 ? s.z : s.y : s.x) + d[j] * k;
  }
  // 整段位移能走多少（0–1）。擋住時馬上停，讓開後慢慢放回去，才不會跳一下
  clear(dt, s, d) {
    const L = Math.hypot(...d), sp = this.space, m = .2, near = .11; let k = 1; if (L > .004) { const r = sp.ray(s.x, s.y, s.z, d[0] / L, d[1] / L, d[2] / L, L + m); if (r && !r.inside) k = clamp((r.t - m) / L, 0, 1); if (L > .02) for (let i = 0; i < 6 && k > .02 && sp.dist(s.x + d[0] * k, s.y + d[1] * k, s.z + d[2] * k, near) < near - .005; i++) k *= .7; }
    return this.fit = k < this.fit ? k : lerp(this.fit, k, 1 - Math.exp(-10 * dt));
  }
}
