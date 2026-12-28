// 蓋岩壁用的小工具。所有東西只在開場時蓋一次，之後沒有任何程式會改它們的位置。
import { Space } from './space.js';
import { N, T, rng, clamp } from './config.js';

export class Builder {
  constructor(seed = 7) { this.boxes = []; this.raw = []; this.platforms = []; this.zones = {}; this.marks = []; this.seams = []; this.r = rng(seed); }
  box(x0, x1, y0, y1, z0, z1, tag = 'rock', o = {}) { const b = { x0, x1, y0, y1, z0, z1, tag, ...o }; this.boxes.push(b); return b; }
  platform(name, x0, x1, y, depth, o = {}) {
    const b = this.box(x0, x1, y - (o.thick || 0.7), y, (o.back ?? -0.6), depth, 'platform', { name, ...o });
    this.platforms.push({ name, x0, x1, y, z0: 0, z1: depth, rest: o.rest !== false, ...(o.late ? { late: 1 } : {}) });
    return b;
  }
  // 記住每一塊原本的深淺。之後再挖洞、加東西，別的地方看起來都不會變
  look0() { const r = rng(5); for (const b of this.boxes) { b.r1 = r(); if (b.g) b.r2 = r(); } }
  hold(kind, x, y, o = {}) { this.raw.push({ kind, x, y, n: 0, ...o }); }
  // 沿折線撒抓點。kinds 是字串，循環使用：s 穩固、w 濕滑、l 鬆動
  line(pts, kinds = 's', gap = 0.8, o = {}) {
    const K = { s: 'solid', w: 'wet', l: 'loose' };
    const R = rng(Math.round(pts[0][0] * 131 + pts[0][1] * 977 + 50000)); let acc = 0, i = 0; const put = (x, y) => { const c = kinds[i++ % kinds.length], f = i === 1 && o.first; if (c !== '.') this.hold(K[c], x + (o.zig ? (i % 2 ? -1 : 1) * o.zig : 0) + (f ? 0 : (R() - .5) * (o.jx ?? .34)), y + (f ? 0 : (R() - .5) * (o.jy ?? .14)), f ? { ...o, w: o.first } : o); };
    put(...pts[0]);
    for (let k = 1; k < pts.length; k++) {
      const [ax, ay] = pts[k - 1], [bx, by] = pts[k], L = Math.hypot(bx - ax, by - ay);
      let d = gap - acc; while (d <= L) { put(ax + (bx - ax) * d / L, ay + (by - ay) * d / L); d += gap; }
      acc = L - (d - gap);
    }
  }
  finish() {
    const sp = this.space = new Space(this.boxes), r = rng(99);
    const W = { solid: [.62, .5], wet: [.66, .24], loose: [.42, .14] };
    this.holds = [];
    const add = h => { h.id = this.holds.length; this.holds.push(h); return h; };
    this.dropped = [];
    for (const q of this.raw) {
      const n = N[q.n], far = 9, x = q.x, y = q.y;
      const o = [x, y, 0]; if (q.z !== undefined) o[2] = q.z;
      const hit = q.n === 0 ? sp.ray(x, y, q.from ?? far, 0, 0, -1, 22) : sp.ray(x + n[0] * .8, y, q.z, -n[0], 0, 0, 3);
      if (!hit || hit.inside || hit.n[0] !== n[0] || hit.n[2] !== n[2]) { this.dropped.push(q); continue; }
      const face = q.n === 0 ? (q.from ?? far) - hit.t : x + n[0] * .8 - n[0] * hit.t;
      const w = q.w || W[q.kind][0] + r() * W[q.kind][1], dep = q.dep || (q.kind === 'solid' ? .24 + r() * .08 : q.kind === 'wet' ? .27 : .24);
      const p = q.n === 0 ? [x, y, face] : [face, y, q.z];
      add({ kind: q.kind, n: q.n, x: p[0], y: p[1], z: p[2], hw: w / 2, dep, seed: r(), ...(q.late ? { late: 1 } : {}) });
    }
    // 方塊露在外面的上緣，本來就抓得住，自動變成「岩緣」
    for (const b of this.boxes) {
      if (b.noEdge) continue;
      for (let n = 0; n < 3; n++) {
        const alongX = n === 0, a0 = alongX ? b.x0 : b.z0, a1 = alongX ? b.x1 : b.z1, st = .1; let run = null;
        const c = n === 0 ? b.z1 : n === 1 ? b.x1 : b.x0, nn = N[n];
        const flush = () => { if (run && run[1] - run[0] > .25) { const m = (run[0] + run[1]) / 2; add({ kind: 'edge', n, x: alongX ? m : c, y: b.y1, z: alongX ? c : m, hw: (run[1] - run[0]) / 2, dep: 0, seed: 0, box: b.i }); } run = null; };
        for (let a = a0 + st / 2; a < a1; a += st) {
          const px = alongX ? a : c, pz = alongX ? c : a;
          const free = !sp.solid(px - nn[0] * .12, b.y1 + .1, pz - nn[2] * .12) && !sp.solid(px + nn[0] * .06, b.y1 - .06, pz + nn[2] * .06) && !sp.solid(px + nn[0] * .06, b.y1 + .1, pz + nn[2] * .06);
          if (free) { if (!run) run = [a - st / 2, a + st / 2]; run[1] = a + st / 2; } else flush();
        }
        flush();
      }
    }
    this.hgrid = new Map();
    for (const h of this.holds) {
      const t = T[h.n], ex = Math.abs(t[0]) * h.hw;
      for (let cx = Math.floor((h.x - ex) / 2); cx <= Math.floor((h.x + ex) / 2); cx++) {
        const k = cx * 4096 + Math.floor(h.y / 2); let a = this.hgrid.get(k); if (!a) this.hgrid.set(k, a = []); a.push(h);
      }
    }
    return this;
  }
  holdsNear(x, y, r, out = []) {
    out.length = 0; const s = this._st = (this._st || 0) + 1;
    for (let cx = Math.floor((x - r) / 2); cx <= Math.floor((x + r) / 2); cx++) for (let cy = Math.floor((y - r) / 2); cy <= Math.floor((y + r) / 2); cy++) {
      const a = this.hgrid.get(cx * 4096 + cy); if (a) for (const h of a) if (h._s !== s) { h._s = s; out.push(h); }
    }
    return out;
  }
}
// 抓點上離 (x,y,z) 最近、手抓得到的位置
export function gripPoint(h, x, y, z, m = .07) {
  const t = T[h.n], n = N[h.n], k = Math.max(0, h.hw - m);
  const u = clamp((x - h.x) * t[0] + (z - h.z) * t[2], -k, k), d = h.kind === 'wet' ? h.dep * .62 : h.dep;
  return [h.x + t[0] * u + n[0] * d, h.y, h.z + t[2] * u + n[2] * d];
}
