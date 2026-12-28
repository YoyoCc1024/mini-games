// 所有石頭放進三維格子，提供射線、最近點、碰撞的查詢。
const CELL = 4, key = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
export class Space {
  constructor(rocks) {
    this.rocks = rocks; this.grid = new Map(); this.stamp = 0; const F = Math.floor;
    rocks.forEach((r, i) => { r.i = i; r._s = 0; for (let x = F(r.lo[0] / CELL); x <= F(r.hi[0] / CELL); x++) for (let y = F(r.lo[1] / CELL); y <= F(r.hi[1] / CELL); y++) for (let z = F(r.lo[2] / CELL); z <= F(r.hi[2] / CELL); z++) { const k = key(x, y, z); let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(r); } });
    this._r = []; this._c = Array.from({ length: 64 }, () => ({})); this._t = {};
  }
  box(x0, x1, y0, y1, z0, z1, out) {
    out.length = 0; const s = ++this.stamp, F = Math.floor;
    for (let x = F(x0 / CELL); x <= F(x1 / CELL); x++) for (let y = F(y0 / CELL); y <= F(y1 / CELL); y++) for (let z = F(z0 / CELL); z <= F(z1 / CELL); z++) { const a = this.grid.get(key(x, y, z)); if (a) for (const r of a) if (r._s !== s) { r._s = s; if (r.lo[0] <= x1 && r.hi[0] >= x0 && r.lo[1] <= y1 && r.hi[1] >= y0 && r.lo[2] <= z1 && r.hi[2] >= z0) out.push(r); } }
    return out;
  }
  // R 以內每塊石頭的最近點，由近到遠
  contacts(x, y, z, R) {
    const L = this.box(x - R, x + R, y - R, y + R, z - R, z + R, this._r), out = []; let n = 0;
    for (const r of L) { const o = this._c[n] || (this._c[n] = {}); r.closest(x, y, z, o); if (o.d < R) { o.r = r; out.push(o); n++; } }
    return out.sort((a, b) => a.d - b.d);
  }
  // 離最近的石頭多遠；R 以內沒有就回傳 R
  dist(x, y, z, R) { const L = this.box(x - R, x + R, y - R, y + R, z - R, z + R, this._r), o = this._t; let m = R; for (const r of L) { r.closest(x, y, z, o); if (o.d < m) m = o.d; } return m; }
  solid(x, y, z, m = 0, not = null) { const a = this.grid.get(key(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL))); if (a) for (const r of a) if (r !== not && r.solid(x, y, z, m)) return r; return null; }
  ray(ox, oy, oz, dx, dy, dz, max) {
    const ex = ox + dx * max, ey = oy + dy * max, ez = oz + dz * max; let bt = max, hf = null, hr = null;
    const L = max > 24 ? this.rocks : this.box(Math.min(ox, ex), Math.max(ox, ex), Math.min(oy, ey), Math.max(oy, ey), Math.min(oz, ez), Math.max(oz, ez), this._r);
    for (const r of L) { const t = r.ray(ox, oy, oz, dx, dy, dz, bt); if (t < 0) continue; if (!r.rf) return { t: 0, inside: true, n: [0, 0, 0], r }; if (t < bt) { bt = t; hf = r.rf; hr = r; } }
    return hr ? { t: bt, n: hf.n, f: hf, r: hr, x: ox + dx * bt, y: oy + dy * bt, z: oz + dz * bt } : null;
  }
}
