// Small shared helpers: deterministic hashing, random streams, vectors, matrices, 2D polygons.

export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const snap = (x, m) => Math.round(x / m) * m;

// ---- hashing: the whole building is a pure function of these ----
export function hash(a, b = 0, c = 0, d = 0, e = 0) {
  let h = 0x9e3779b9 | 0;
  h = Math.imul(h ^ (a | 0), 0x85ebca6b); h ^= h >>> 13;
  h = Math.imul(h ^ (b | 0), 0xc2b2ae35); h ^= h >>> 16;
  h = Math.imul(h ^ (c | 0), 0x27d4eb2f); h ^= h >>> 15;
  h = Math.imul(h ^ (d | 0), 0x165667b1); h ^= h >>> 13;
  h = Math.imul(h ^ (e | 0), 0x9e3779b1); h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
export const hash01 = (a, b, c, d, e) => hash(a, b, c, d, e) / 4294967296;
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return hash(h, s.length); }

export class Rng {
  constructor(seed) { this.s = seed >>> 0; }
  next() { let t = (this.s = (this.s + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  f(a, b) { return a + (b - a) * this.next(); }
  i(a, b) { return a + Math.floor(this.next() * (b - a + 1)); }          // inclusive
  chance(p) { return this.next() < p; }
  pick(a) { return a[Math.floor(this.next() * a.length)]; }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  weighted(list) { let s = 0; for (const e of list) s += e[1]; let r = this.next() * s; for (const e of list) { r -= e[1]; if (r <= 0) return e[0]; } return list[list.length - 1][0]; }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.next() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
}

// ---- 2D convex polygons, points as [x,z], counter-clockwise in (x,z) ----
export function clipPoly(poly, nx, nz, d, tag) { // keep n·p <= d ; each point may carry [2] = tag of the edge that STARTS there
  const out = []; const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n];
    const da = nx * a[0] + nz * a[1] - d, db = nx * b[0] + nz * b[1] - d;
    if (da <= 0) {
      out.push(a);
      if (db > 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, tag]); }
    } else if (db <= 0) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2]]); }
  }
  return dedupe(out);
}
function dedupe(p) { const o = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-4) o.push(a); } return o; }
export function polyArea(p) { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
export function polyCentroid(p) { let x = 0, z = 0, s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], w = a[0] * b[1] - b[0] * a[1]; s += w; x += (a[0] + b[0]) * w; z += (a[1] + b[1]) * w; } return [x / (3 * s), z / (3 * s)]; }
export function polyPlanes(p) { // outward normals, n·p <= d inside
  const r = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; const nx = dz / l, nz = -dx / l; r.push([nx, nz, nx * a[0] + nz * a[1], l]); } return r;
}
export function polyDist(planes, x, z) { let m = -1e9; for (const p of planes) { const d = p[0] * x + p[1] * z - p[2]; if (d > m) m = d; } return m; }
export function polyInset(p, k) { let q = p; for (const pl of polyPlanes(p)) { q = clipPoly(q, pl[0], pl[1], pl[2] - k); if (q.length < 3) return []; } return q; }
export function polyBox(p) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const q of p) { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); d = Math.max(d, q[1]); } return [a, b, c, d]; }
export function rectPoly(cx, cz, hx, hz, yaw) { const c = Math.cos(yaw), s = Math.sin(yaw); return [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]].map(([u, v]) => [cx + c * u - s * v, cz + s * u + c * v]); }
export function circlePoly(cx, cz, r, n, a0 = 0) { const o = []; for (let i = 0; i < n; i++) { const a = a0 + i / n * TAU; o.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } return o; }
export function inCircle(planes, x, z, it = 60) { // move to the deepest point of a convex polygon
  let step = 2; let best = -polyDist(planes, x, z);
  for (let k = 0; k < it; k++) { let mv = false; for (let a = 0; a < 8; a++) { const nx = x + Math.cos(a * TAU / 8) * step, nz = z + Math.sin(a * TAU / 8) * step; const d = -polyDist(planes, nx, nz); if (d > best + 1e-6) { best = d; x = nx; z = nz; mv = true; break; } } if (!mv) step *= 0.5; if (step < 0.02) break; }
  return [x, z, best];
}
export function rayPoly(planes, x, z, dx, dz) { // from inside, distance to boundary and plane index
  let t = 1e9, k = -1; for (let i = 0; i < planes.length; i++) { const p = planes[i]; const v = p[0] * dx + p[1] * dz; if (v > 1e-6) { const s = (p[2] - p[0] * x - p[1] * z) / v; if (s < t) { t = s; k = i; } } } return [t, k];
}

// ---- matrices, column-major Float32Array(16) ----
export const m4 = {
  id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); const o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
  ortho(l, r, b, t, n, f) { const o = new Float32Array(16); o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n); o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); o[15] = 1; return o; },
  mul(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
  // view matrix from a camera basis (right, up, back) with the camera at the origin: the world is drawn camera-relative
  basis(r, u, b) { return new Float32Array([r[0], u[0], b[0], 0, r[1], u[1], b[1], 0, r[2], u[2], b[2], 0, 0, 0, 0, 1]); },
};
