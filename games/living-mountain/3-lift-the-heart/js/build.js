// 蓋山用的小工具。石頭和抓點只在開場時蓋一次，之後沒有任何程式會改它們的位置。
import { Space } from './space.js';
import { chunk } from './rock.js';
import { CFG as C, rng, clamp, dot, cross, norm, add } from './config.js';
export class Builder {
  constructor(seed = 7) { this.sy = 1; this.rocks = []; this.raw = []; this.r = rng(seed); }
  rock(...a) { a[1] *= this.sy; a[4] *= this.sy; const q = chunk(...a); this.rocks.push(q); return q; }
  // 從 from 往 dir 打一條線，打到的岩面放一個抓點
  hold(kind, from, dir, o = {}) { this.raw.push({ kind, from: [from[0], from[1] * this.sy, from[2]], dir: norm(dir), o }); }
  // 沿著幾個點，每隔 gap 放一個
  line(pts, dir, kinds = 's', gap = .78, o = {}) {
    const K = { s: 'solid', w: 'wet', l: 'loose' }; let i = 0, acc = 0; const put = (p, d) => { const k = K[kinds[i % kinds.length]], j = (i % 2 ? 1 : -1) * (o.zig ?? .13); i++; if (k) this.hold(k, [p[0] + j * d[2] * -1, p[1], p[2] + j * d[0]], d, o); }; const D = pts.map((_, k) => norm(Array.isArray(dir[0]) ? dir[k] : dir)); put(pts[0], D[0]);
    for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); let d = gap - acc; while (d <= L) { const t = d / L; put(a.map((v, q) => v + (b[q] - v) * t), norm(D[k - 1].map((v, q) => v + (D[k][q] - v) * t))); d += gap; } acc = L - (d - gap); }
  }
  finish() {
    const sp = this.space = new Space(this.rocks), r = rng(99), W = { solid: [.5, .5], wet: [.5, .24], loose: [.4, .14] }; this.holds = []; this.dropped = []; this.moved = [];
    const put = h => { h.id = this.holds.length; this.holds.push(h); return h; }; this.movers = this.rocks.filter(r => r.mover); for (const r of this.movers) r.holds = [];
    const hit = (p, d) => { const h = sp.ray(...p, ...d, 14); return !h || h.inside || h.n[1] >= C.walkable || h.n[1] < -.75 ? null : h; }, miss = [];
    // 打到的地方太平、太外傾，或起點就在石頭裡：在附近（左右上下最多 1.25 公尺）找一個抓得住的岩面，而且不要貼著別的抓點
    const near = q => { const s = norm(cross([0, 1, 0], q.dir)); for (const back of [0, -2.4, 1.2, 2.4]) for (const R of [.25, .5, .75, 1, 1.25]) for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, u = Math.cos(a) * R, v = Math.sin(a) * R, p = [q.from[0] + s[0] * u - q.dir[0] * back, q.from[1] + v, q.from[2] + s[2] * u - q.dir[2] * back], h = hit(p, q.dir); if (h && Math.abs(h.n[1]) < .5 && !this.holds.some(o => Math.hypot(o.x - h.x, o.y - h.y, o.z - h.z) < .8) && !sp.solid(h.x + h.n[0] * .45, h.y + h.n[1] * .45, h.z + h.n[2] * .45)) return h; } return null; };
    const place = (q, h, r) => {
      const n = h.n, t = norm(cross([0, 1, 0], n)), u = cross(n, t), dep = q.kind === 'solid' ? .2 + r() * .08 : .24; put({ kind: q.kind, x: h.x, y: h.y, z: h.z, n, t, u, hw: (q.o.w || W[q.kind][0] + r() * W[q.kind][1]) / 2, dep, seed: r() });
    };
    for (const q of this.raw) { const h = hit(q.from, q.dir); h ? place(q, h, r) : miss.push(q); }
    const r2 = rng(98); for (const q of miss) { const h = near(q); if (h) { place(q, h, r2); this.moved.push({ q, h }); } else this.dropped.push(q); }
    if (this.dropped.length) console.warn(`有 ${this.dropped.length} 個抓點放不上去：` + this.dropped.map(q => `${q.kind} (${q.from.map(v => v.toFixed(1))})`).join('、'));
    // 石頭露在外面的上緣本來就好抓：自動變成「岩緣」
    for (const k of this.rocks) if (k.mover || k.ledge) for (const f of k.f) { // 只有平台和會動的石頭有抓得住的上緣
      if (f.n[1] < .5) continue;
      for (const e of f.e) {
        if (Math.abs(e[4]) > .5 || e[6] < .3) continue; const a = [e[0], e[1], e[2]], h = [e[3], e[4], e[5]]; const s = k.f.find(q => q !== f && q.e.some(w => Math.min(Math.hypot(w[0] - a[0], w[1] - a[1], w[2] - a[2]), Math.hypot(w[0] + w[3] * w[6] - a[0], w[1] + w[4] * w[6] - a[1], w[2] + w[5] * w[6] - a[2])) < .02 && Math.abs(w[3] * h[0] + w[4] * h[1] + w[5] * h[2]) > .999 && Math.abs(w[6] - e[6]) < .02)); if (!s || s.n[1] > .4) continue;
        let run = null; const st = .16, flush = () => { if (run && run[1] - run[0] > .25) { const m = (run[0] + run[1]) / 2, n = s.n, t0 = h, sg = dot(cross([0, 1, 0], n), t0) < 0 ? -1 : 1, t = t0.map(v => v * sg); put({ kind: 'edge', x: a[0] + h[0] * m, y: a[1] + h[1] * m, z: a[2] + h[2] * m, n, t, u: norm(cross(n, t)), hw: (run[1] - run[0]) / 2, dep: 0, seed: 0, top: f.n, r: k }); if (k.mover) k.holds.push(this.holds.at(-1)); } run = null; };
        for (let q = st / 2; q < e[6]; q += st) { const p = add(a, h, q), o = add(add(p, s.n, .07), f.n, .07), free = !sp.solid(o[0], o[1], o[2]) && !sp.solid(p[0] + s.n[0] * .06, p[1] + s.n[1] * .06 - .08, p[2] + s.n[2] * .06) && !sp.solid(p[0] - s.n[0] * .1 + f.n[0] * .06, p[1] - s.n[1] * .1 + f.n[1] * .06, p[2] - s.n[2] * .1 + f.n[2] * .06); if (free) { if (!run) run = [q - st / 2, q + st / 2]; run[1] = Math.min(e[6], q + st / 2); } else flush(); }
        flush();
      }
    }
    this.hg = new Map(); for (const h of this.holds) { if (h.r?.mover) continue; const s = new Set(); for (let q = -h.hw; q <= h.hw + 1e-6; q += Math.max(.2, Math.min(1, h.hw))) { const k = this.hk(h.x + h.t[0] * q, h.y + h.t[1] * q, h.z + h.t[2] * q); if (!s.has(k)) { s.add(k); let a = this.hg.get(k); if (!a) this.hg.set(k, a = []); a.push(h); } } }
    return this;
  }
  hk(x, y, z) { return ((Math.floor(x / 2) + 512) * 1024 + Math.floor(y / 2) + 512) * 1024 + Math.floor(z / 2) + 512; }
  holdsNear(x, y, z, r, out = []) {
    out.length = 0; const s = this._st = (this._st || 0) + 1, F = Math.floor;
    for (let a = F((x - r) / 2); a <= F((x + r) / 2); a++) for (let b = F((y - r) / 2); b <= F((y + r) / 2); b++) for (let c = F((z - r) / 2); c <= F((z + r) / 2); c++) { const L = this.hg.get(((a + 512) * 1024 + b + 512) * 1024 + c + 512); if (L) for (const h of L) if (h._s !== s) { h._s = s; out.push(h); } }
    for (const k of this.movers) if (x > k.lo[0] - r && x < k.hi[0] + r && y > k.lo[1] - r && y < k.hi[1] + r && z > k.lo[2] - r && z < k.hi[2] + r) for (const h of k.holds) out.push(h);
    return out;
  }
}
// 抓點上離 (x,y,z) 最近、手抓得到的位置
export function gripPoint(h, x, y, z, m = .07) {
  const t = h.t, k = Math.max(0, h.hw - m), u = clamp((x - h.x) * t[0] + (y - h.y) * t[1] + (z - h.z) * t[2], -k, k), d = h.kind === 'wet' ? h.dep * .62 : h.dep;
  return [h.x + t[0] * u + h.n[0] * d, h.y + t[1] * u + h.n[1] * d, h.z + t[2] * u + h.n[2] * d];
}
