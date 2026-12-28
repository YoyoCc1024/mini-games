// 耳朵：你現在在開闊的地方還是山洞裡、眼前是不是一整面岩壁。只給聲音用，不影響判定，也沒有用到瀏覽器，所以測試可以直接算。
import { CFG as C, clamp } from './config.js';
const N = 12, DIRS = Array.from({ length: N }, (_, i) => { const y = 1 - 2 * (i + .5) / N, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a), y, r * Math.sin(a)]; });
export class Ears {
  constructor(space) { this.sp = space; this.reset(); }
  reset() { this.open = this.o1 = .8; this.out = this.u1 = .5; this.wall = this.w1 = 0; this.t = 0; this.raw = 0; }
  // 每秒 10 次往四面八方打 12 條線，看有幾條 far 公尺內沒打到石頭
  look(me) {
    const E = C.ears, x = me.x, y = me.y, z = me.z; let n = 0; for (const d of DIRS) if (!this.sp.ray(x, y, z, d[0], d[1], d[2], E.far)) n++; this.raw = n / N; this.o1 = clamp(this.raw / E.full, 0, 1);
    // 正前方多遠才有石頭：面向岩壁安靜一點，轉頭看外面風就大一點
    const at = (a, b) => { const p = clamp(me.pitch + b, -1.5, 1.5), c = Math.cos(p), h = this.sp.ray(x, y, z, Math.sin(me.yaw + a) * c, Math.sin(p), -Math.cos(me.yaw + a) * c, 30); return h && !h.inside ? h.t : 31; }; this.u1 = clamp(at(0, 0) / 20, 0, 1);
    // 抬頭時，眼前有多少是「離你有一段距離的岩壁」。鼻子貼著的石頭不算，天空也不算
    let w = 0; if (me.pitch > .12) for (const a of [-.5, 0, .5]) for (const b of [-.15, .15, .4]) { const t = at(a, b); if (t < 31) w += clamp((t - 1.2) / 3, 0, 1) / 9; } this.w1 = clamp((w - .3) / .5, 0, 1) * clamp((me.pitch - .12) / .25, 0, 1);
  }
  update(dt, me) {
    const E = C.ears; if ((this.t -= dt) <= 0 && dt) { this.t = .1; this.look(me); } const f = (a, b, T) => a + (b - a) * (1 - Math.exp(-dt / T));
    this.open = f(this.open, this.o1, E.ease); this.out = f(this.out, this.u1, E.ease); this.wall = f(this.wall, this.w1, this.w1 > this.wall ? E.hum[0] : E.hum[1]);
  }
}
// 往下掉有多接近抓不住：掉到會受傷的速度才開始（0），到抓不住的速度是 1
export const rush = v => { const a = Math.sqrt(2 * C.g * C.safeFall); return clamp((v - a) / (C.ripSpeed - a), 0, 1) ** 2; };
