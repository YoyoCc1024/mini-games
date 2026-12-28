// 岩體：一堆永遠不會動的方塊，加上射線和碰撞查詢。
const CELL = 2;
export class Space {
  constructor(boxes) {
    this.boxes = boxes;
    this.grid = new Map();
    boxes.forEach((b, i) => {
      b.i = i;
      for (let cx = Math.floor(b.x0 / CELL); cx <= Math.floor(b.x1 / CELL); cx++)
        for (let cy = Math.floor(b.y0 / CELL); cy <= Math.floor(b.y1 / CELL); cy++) {
          const k = cx * 4096 + cy; let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(b);
        }
    });
    this.stamp = 0;
  }
  near(x0, x1, y0, y1, out = []) {
    out.length = 0; const s = ++this.stamp;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++)
      for (let cy = Math.floor(y0 / CELL); cy <= Math.floor(y1 / CELL); cy++) {
        const a = this.grid.get(cx * 4096 + cy); if (!a) continue;
        for (const b of a) if (b._s !== s) { b._s = s; out.push(b); }
      }
    return out;
  }
  solid(x, y, z) {
    const a = this.grid.get(Math.floor(x / CELL) * 4096 + Math.floor(y / CELL)); if (!a) return null;
    for (const b of a) if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1) return b;
    return null;
  }
  // 任意方向的射線。回傳 {t, n:[x,y,z], b}；起點就在石頭裡時 inside 為 true
  ray(ox, oy, oz, dx, dy, dz, max) {
    const ex = ox + dx * max, ey = oy + dy * max;
    const list = max > 14 ? this.boxes : this.near(Math.min(ox, ex), Math.max(ox, ex), Math.min(oy, ey), Math.max(oy, ey), this._l || (this._l = []));
    let bt = max, hit = null, ax = 0, sg = 0;
    const o = [ox, oy, oz], d = [dx, dy, dz];
    for (const b of list) {
      let t0 = -1e9, t1 = 1e9, a = 0, s = 0, ok = true;
      for (let k = 0; k < 3; k++) {
        const lo = k === 0 ? b.x0 : k === 1 ? b.y0 : b.z0, hi = k === 0 ? b.x1 : k === 1 ? b.y1 : b.z1;
        // 半開區間：剛好落在兩塊石頭的接縫上也算碰到
        if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo || o[k] >= hi) { ok = false; break; } continue; }
        let u = (lo - o[k]) / d[k], v = (hi - o[k]) / d[k], sd = -1;
        if (u > v) { const q = u; u = v; v = q; sd = 1; }
        if (u > t0) { t0 = u; a = k; s = sd; }
        if (v < t1) t1 = v;
        if (t0 >= t1) { ok = false; break; }
      }
      if (!ok || t1 <= 1e-9) continue;
      if (t0 < 0) return { t: 0, n: [0, 0, 0], b, inside: true };
      if (t0 < bt) { bt = t0; hit = b; ax = a; sg = s; }
    }
    if (!hit) return null;
    const n = [0, 0, 0]; n[ax] = sg;
    return { t: bt, n, b: hit };
  }
  // 方盒子是否碰到石頭
  boxHit(x0, x1, y0, y1, z0, z1) {
    for (const b of this.near(x0, x1, y0, y1, this._b || (this._b = [])))
      if (x1 > b.x0 && x0 < b.x1 && y1 > b.y0 && y0 < b.y1 && z1 > b.z0 && z0 < b.z1) return b;
    return null;
  }
  // 沿單一軸移動一個盒子，撞到就停。c 是盒子（會被改）；回傳撞到的方塊
  slide(c, ax, d) {
    if (!d) return null;
    const lo = ax + '0', hi = ax + '1';
    let hit = null;
    const pad = Math.abs(d) + 0.01;
    const list = this.near(c.x0 - pad, c.x1 + pad, c.y0 - pad, c.y1 + pad, this._c || (this._c = []));
    const A = ['x', 'y', 'z'].filter(k => k !== ax), E = 1e-5;
    for (const b of list) {
      if (c[A[0] + '1'] <= b[A[0] + '0'] + E || c[A[0] + '0'] >= b[A[0] + '1'] - E || c[A[1] + '1'] <= b[A[1] + '0'] + E || c[A[1] + '0'] >= b[A[1] + '1'] - E) continue;
      if (d > 0 && c[hi] <= b[lo] + 1e-4 && c[hi] + d > b[lo]) { d = Math.max(0, b[lo] - c[hi] - 1e-6); hit = b; }
      else if (d < 0 && c[lo] >= b[hi] - 1e-4 && c[lo] + d < b[hi]) { d = Math.min(0, b[hi] - c[lo] + 1e-6); hit = b; }
    }
    c[lo] += d; c[hi] += d;
    return hit;
  }
}
