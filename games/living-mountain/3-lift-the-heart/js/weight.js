// 身體的重量感：換手時往抓著的手靠、半空抓住時手臂被拉長、落地時蹲下。
// 只給畫面用，不影響爬不爬得到、掉不掉下去。和身體同一個時鐘（每秒 120 步），所以不受畫面張數影響。
import { CFG as C, clamp, lerp, smooth } from './config.js';
export class Weight {
  constructor() { this.off = [0, 0, 0]; this.reset(); }
  reset() { this.side = 0; this.vs = [0, 0, 0]; this.p = null; this.hang = 0; this.hangV = 0; this.drop = false; this.dip = 0; this.sq = null; this.off.fill(0); }
  // 落地：v 是撞到地面那一瞬間的速度。深度跟著 v² 走，也就是跟著掉下來的高度走
  land(v) { const L = C.land, d = Math.min(L.max, L.per * v * v); if (d < .004) return; this.sq = { t: 0, a: this.dip, b: Math.max(d, this.dip), up: lerp(L.up[0], L.up[1], d / L.max) }; }
  // 半空抓住：v 是抓住時往下掉的速度。手停在石頭上，身體用一部分的速度繼續往下
  grab(v) { this.hangV = Math.max(0, v) * C.hang.keep; this.drop = this.hangV > 0; }
  // 手抓牢時身體往下沉的力道。剛從半空抓住、或另一隻手也才剛抓到，就不要重複算
  heft(me, i) { const o = me.h[1 - i]; return C.weight.grab * (this.drop || this.hang > .02 || o.on && o.age < .12 ? .3 : 1); }
  tick(dt, me) {
    const W = C.weight, H = C.hang, climb = me.mode === 'climb' && !me.tr;
    // 每隻手撐多少：抓著是 1；伸手途中先放掉、快到時再慢慢接回來
    const w = me.h.map(h => h.on ? 1 : h.reach ? (1 - Math.sin(Math.PI * clamp(h.reach.t / h.reach.dur, 0, 1))) ** 2 : 0), sum = w[0] + w[1]; this.side += ((climb && sum > .01 ? (w[1] - w[0]) / sum : 0) - this.side) * (1 - Math.exp(-dt / W.ease));
    // 起步時身體慢一點跟上，停下時多晃過去一點
    const q = [me.x, me.y, me.z], p = this.p || q; this.p = q; let lag = [0, 0, 0]; for (let j = 0; j < 3; j++) { const v = climb ? clamp((q[j] - p[j]) / dt, -4, 4) : 0; this.vs[j] += (v - this.vs[j]) * (1 - Math.exp(-dt / W.lagT)); lag[j] = climb ? (this.vs[j] - v) * W.lag : 0; }
    const L = Math.hypot(...lag), k = L > W.lagMax ? W.lagMax / L : 1, e = 1 - Math.exp(-dt / .03); for (let j = 0; j < 3; j++) this.off[j] += (me.R[j] * this.side * W.shift + lag[j] * k - this.off[j]) * e;
    // 手臂被拉長：先被手臂拉著減速，停住後慢慢拉回來。快到底時煞得更用力，不會突然卡住
    if (this.drop) { const v = this.hangV, a = Math.max(H.drag * v + H.brake, v * v / (2 * Math.max(.004, H.max - this.hang))); this.hangV = v - a * dt; if (this.hangV <= 0) { this.hangV = 0; this.drop = false; } this.hang = Math.min(H.max, this.hang + this.hangV * dt); }
    else if (this.hang || this.hangV) { this.hangV -= (this.hang * H.back * H.back + 2 * H.back * this.hangV) * dt; this.hang += this.hangV * dt; if (this.hang < 1e-4) this.hang = this.hangV = 0; }
    // 落地：很快蹲到底，再慢慢站起來。掉得越深站得越慢
    const s = this.sq; if (s) { s.t += dt; const a = s.t / C.land.down, b = (s.t - C.land.down) / s.up; this.dip = a < 1 ? lerp(s.a, s.b, 1 - (1 - a) ** 2) : s.b * (1 - smooth(b)); if (b >= 1) { this.sq = null; this.dip = 0; } }
  }
}
