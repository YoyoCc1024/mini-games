// 山的形狀。平常是固定的高低起伏；喚山、病魔、呼吸都是在上面再加一層會自己退掉的起伏。
// 畫面（view/ground.js）用同一條算式在顯示卡上算，兩邊要一起改。
import { clamp, smooth, rng } from './config.js';
import { R } from './rules.js';
const P = new Float32Array(65536); { const r = rng(77); for (let i = 0; i < 65536; i++) P[i] = r(); }
const at = (x, z) => P[(x & 255) * 256 + (z & 255)];
export function noise(x, z) { const a = Math.floor(x), b = Math.floor(z), u = smooth(x - a), v = smooth(z - b), p = at(a, b), q = at(a + 1, b), r = at(a, b + 1), s = at(a + 1, b + 1); return (p + (q - p) * u) * (1 - v) + (r + (s - r) * u) * v; }
export const BOX = { x0: -52, x1: 50, z0: -82, z1: 66 };
export const ARENA = { x: 0, z: -22, r: 19 }, TOP = { x: 0, z: -60 }, SPAWN = { x: 0, z: 53 };
const EDGE = { a: 32, b: 7, c: -45 }, UP = { a: 5.6, b: 11.5, c: 24 };
const crag = (x, z) => (noise(x * .11 + 9, z * .11) - .5) * 5 + (noise(x * .37, z * .37 + 5) - .5) * 1.8; // 崖邊彎彎曲曲
const cliff = (x, z, e, w = 1.7) => { const k = (e + crag(x, z) * .8 - z) / w; return k <= 0 ? 0 : k >= 1 ? 1 : smooth(k); };
// 大石頭：[x, z, 半徑, 高]
const LUMPS = [[-14, 44, 4.5, 3.2], [17, 47, 5, 4.4], [12, 38, 2.4, 1.6], [-19, 26, 4, 3.4], [16, 25, 3.4, 2.4], [-9, 11.5, 2.6, 1.8], [21, 11, 4.4, 4.6], [-24, -10, 4.8, 5], [23, -14, 5, 6.4], [-22, -34, 4.4, 4.2], [21, -36, 4.6, 4.4], [-10, -54, 2.6, 4.6], [10, -54, 2.6, 5], [-13, -62, 3, 6.4], [13, -62, 3, 6], [-7, -69, 3.2, 7.4], [7, -69, 3.2, 7]];
export function base(x, z) {
  const A = Math.hypot(x - ARENA.x, z - ARENA.z), flat = clamp((A - 15) / 9, .16, 1), n = (noise(x * .05, z * .05) - .5) * 3.2 * flat + (noise(x * .19 + 3, z * .19) - .5) * 1.1 * flat + (noise(x * .6, z * .6 + 7) - .5) * .28;
  let h = n + clamp(56 - z, 0, 200) * .035;
  h += UP.a * cliff(x, z, EDGE.a) + UP.b * cliff(x, z, EDGE.b, 2.2) + UP.c * cliff(x, z, EDGE.c, 4);
  const g = clamp((z - 14.5 + crag(x, z) * .35) / 1.5, 0, 1) * clamp((23.5 + crag(z, x) * .3 - z) / 1.5, 0, 1); h -= 9 * smooth(g); // 裂谷
  for (const [a, b, r, H] of LUMPS) { const d = Math.hypot(x - a, z - b) / r + (noise(x * .8 + a, z * .8) - .5) * .3; if (d < 1) h += H * Math.min(1, smooth((1 - d) * 2.4)) * (.86 + .14 * noise(x * .7, z * .7)); }
  const right = x - 28 - crag(z * 1.3, 4) * .9, back = -74 - z; if (right > 0) h += 9 * smooth(right / 2.6) + 14 * smooth((right - 5) / 4) + 16 * smooth((right - 12) / 5); if (back > 0) h += 12 * smooth(back / 3); // 右邊是更高的山壁
  const left = -31 + crag(z * 1.1, 8) * .9 - x, front = z - 59.5; const drop = Math.max(left, front); if (drop > 0) h -= 70 * smooth(drop / 9); // 左邊和背後是懸崖
  return h;
}
/* ---------- 黑水：病魔占住的地方，山聽不見 ---------- */
const WX = BOX.x1 - BOX.x0, WZ = BOX.z1 - BOX.z0;
export class Wet {
  constructor() { this.w = WX; this.h = WZ; this.a = new Float32Array(WX * WZ); this.dirty = true; }
  at(x, z) { const u = x - BOX.x0 - .5, v = z - BOX.z0 - .5, i = Math.floor(u), j = Math.floor(v); if (i < 0 || j < 0 || i >= WX - 1 || j >= WZ - 1) return 0; const a = this.a, k = j * WX + i, p = u - i, q = v - j; return (a[k] * (1 - p) + a[k + 1] * p) * (1 - q) + (a[k + WX] * (1 - p) + a[k + WX + 1] * p) * q; }
  each(x, z, r, f) { for (let j = Math.max(0, Math.floor(z - r - BOX.z0)); j <= Math.min(WZ - 1, Math.ceil(z + r - BOX.z0)); j++) for (let i = Math.max(0, Math.floor(x - r - BOX.x0)); i <= Math.min(WX - 1, Math.ceil(x + r - BOX.x0)); i++) { const X = i + BOX.x0 + .5, Z = j + BOX.z0 + .5, d = Math.hypot(X - x, Z - z) / r + (noise(X * .5, Z * .5) - .5) * .35; if (d < 1) { this.a[j * WX + i] = f(this.a[j * WX + i], clamp((1 - d) * 3, 0, 1)); } } this.dirty = true; }
  paint(x, z, r) { this.each(x, z, r, (v, k) => Math.max(v, k)); }
  clean(x, z, r) { let n = 0; this.each(x, z, r, (v, k) => { const w = Math.min(v, 1 - k); n += v - w; return w; }); return n; }
  fade(k) { for (let i = 0; i < this.a.length; i++) this.a[i] *= k; this.dirty = true; }
  get sum() { let s = 0; for (const v of this.a) s += v; return s; }
}
/* ---------- 起伏：圓丘（喚山、往前跑的浪）、圓環（拍下去的震波）、托高的平台 ---------- */
export const NB = 12, NR = 4, RW = 1.7;
export class Land {
  constructor() { this.wet = new Wet(); this.reset(); }
  reset() { this.b = []; this.r = []; this.lift = { x: 0, z: 0, r: 8.5, h: 0 }; this.t = 0; this.life = .25; this.wet.a.fill(0); this.wet.dirty = true; for (const [x, z, r] of [[-5, 10.6, 5], [3, 10, 5.4], [11, 10.4, 5], [-13, 10.4, 5], [19, 10, 4], [-20, 10, 5], [-27, 10, 5], [25, 10, 5]]) this.wet.paint(x, z, r); }
  bump(x, z, r, h, T, o = {}) { const q = { x, z, r, h, T, t: 0, hold: .1, down: 1.5, ...o, amp: 0 }; this.b.push(q); if (this.b.length > NB) this.b.shift(); return q; }
  ring(x, z, far, h, o = {}) { const q = { x, z, far, h, s: 0, v: 17, ...o, amp: 0 }; this.r.push(q); if (this.r.length > NR) this.r.shift(); return q; }
  tick(dt) {
    this.t += dt;
    for (const q of this.b) { q.t += dt; const t = q.t; if (q.vx !== undefined) { q.x += q.vx * dt; q.z += q.vz * dt; q.amp = q.h * Math.min(1, t / .1) * (q.end ? Math.max(0, 1 - (t - q.end) / .22) : 1); q.dead = q.end && t > q.end + .22; } else { const f = (t - q.T - q.hold) / q.down; q.amp = q.h * (t < q.T ? smooth(t / q.T) : f < 0 ? 1 : (1 - smooth(f)) * (1 + .1 * Math.sin(f * 9) * (1 - f))); q.dead = f >= 1; } }
    for (const q of this.r) { q.s += q.v * dt; q.amp = q.h * Math.min(1, q.s / 2) * clamp((q.far - q.s) / 4, 0, 1); q.dead = q.s > q.far; }
    if (this.b.some(q => q.dead)) this.b = this.b.filter(q => !q.dead); if (this.r.some(q => q.dead)) this.r = this.r.filter(q => !q.dead);
  }
  extra(x, z) {
    let h = this.life * Math.sin(this.t * .9 + z * .06) * .5;
    for (const q of this.b) { const a = x - q.x, b = z - q.z, d = (a * a + b * b) / (q.r * q.r); if (d < 1) h += q.amp * (1 - d) * (1 - d) * (1 + .22 * Math.sin(x * 2.1 + z * .7) * Math.sin(z * 1.9 - x * .6)); }
    for (const q of this.r) { const d = (Math.hypot(x - q.x, z - q.z) - q.s) / RW; if (d > -2.6 && d < 2.6) h += q.amp * Math.exp(-d * d); }
    const L = this.lift; if (L.h) { const d = Math.hypot(x - L.x, z - L.z) / L.r; if (d < 1.25) h += L.h * (1 - smooth((d - .85) / .4)); } return h;
  }
  y(x, z) { return base(x, z) + this.extra(x, z); }
  grad(x, z, e = .3) { return [(this.y(x + e, z) - this.y(x - e, z)) / (2 * e), (this.y(x, z + e) - this.y(x, z - e)) / (2 * e)]; }
  // 從 o 沿 d 打到地面的第一個點
  ray(o, d, far) { let p = 0; for (let t = .5; t < far; t += .25 + t * .015) { const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t; if (y < this.y(x, z)) { let a = p, b = t; for (let i = 0; i < 8; i++) { const m = (a + b) / 2; if (o[1] + d[1] * m < this.y(o[0] + d[0] * m, o[2] + d[2] * m)) b = m; else a = m; } return { t: b, x: o[0] + d[0] * b, y: o[1] + d[1] * b, z: o[2] + d[2] * b }; } p = t; } return null; }
}
