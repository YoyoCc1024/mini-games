// Turns the carved field into a mesh (dual contouring on a lattice that follows the architecture),
// and builds the fine parts that a lattice is too coarse for: columns, steps, ladders, rails, slides, lamps.
import { TAU, clamp } from './util.js';
import { CARVE, SOLID, faceAt, faceAttr } from './prims.js';

export class MeshB {
  constructor() { this.p = []; this.n = []; this.t = []; this.m = []; this.e = []; this.q = []; }   // positions, normals, tile uv, material, edge distance, quads
  get count() { return this.m.length; }
  v(x, y, z, nx, ny, nz, u, v, m, e = 255) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.t.push(u, v); this.m.push(m); this.e.push(e); return this.m.length - 1; }
  quad(a, b, c, d) { this.q.push(a, b, c, d); }
  // a flat or curved patch: f(i/nu, j/nv) -> [x,y,z,nx,ny,nz,u,v]; seen from the side the normal points to
  patch(nu, nv, f, m) {
    const o = this.count; for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const a = f(i / nu, j / nv); this.v(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], m); }
    const w = nu + 1; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = o + j * w + i; this.orient(a, a + 1, a + w + 1, a + w); }
  }
  orient(a, b, c, d) { // make winding agree with the stored normal
    const p = this.p, n = this.n; const g = i => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]; const A = g(a), B = g(b), C = g(c), D = g(d);
    const ux = C[0] - A[0], uy = C[1] - A[1], uz = C[2] - A[2], vx = D[0] - B[0], vy = D[1] - B[1], vz = D[2] - B[2]; const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[a * 3] + cy * n[a * 3 + 1] + cz * n[a * 3 + 2] >= 0) this.q.push(a, b, c, d); else this.q.push(a, d, c, b);
  }
  // oriented box: centre, half sizes, yaw. seg = max tessellation length. skip: bit per face (0:+u 1:-u 2:top 3:bottom 4:+v 5:-v)
  box(cx, cy, cz, hu, hy, hv, yaw, m, o = {}) {
    const c = Math.cos(yaw), s = Math.sin(yaw), W = o.W ?? 0, seg = o.seg ?? 0.6, skip = o.skip ?? 0, mt = o.top ?? m;
    const P = (u, y, v) => [cx + c * u - s * v, cy + y, cz + s * u + c * v];
    const F = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    F.forEach(([a, b, d], k) => {
      if (skip >> k & 1) return; const nx = c * a - s * d, nz = s * a + c * d;
      if (b) { const q = (i, j) => { const u = (i * 2 - 1) * hu, v = (j * 2 - 1) * hv, r = P(u, b * hy, v); return [...r, 0, b, 0, u + hu, v + hv]; }; this.patch(Math.max(1, Math.ceil(hu * 2 / seg)), Math.max(1, Math.ceil(hv * 2 / seg)), q, mt); }
      else { const L = a ? hv : hu; const q = (i, j) => { const l = (i * 2 - 1) * L, y = (j * 2 - 1) * hy; const r = a ? P(a * hu, y, l) : P(l, y, d * hv); return [...r, nx, 0, nz, l + L, cy + y - W]; }; this.patch(Math.max(1, Math.ceil(L * 2 / seg)), Math.max(1, Math.ceil(hy * 2 / seg)), q, m); }
    });
  }
  // round column / disc / drum between y0 and y1
  drum(cx, cz, r, y0, y1, m, o = {}) {
    const N = o.n ?? Math.max(14, Math.min(48, Math.round(r * 26 + 12))), ny = Math.max(1, Math.ceil((y1 - y0) / (o.seg ?? 0.7))), W = o.W ?? 0, per = o.tile ?? 0.1, U = Math.max(4, Math.round(TAU * r / per)) * per, r1 = o.r1 ?? r;
    const cut = o.cut !== undefined && o.cut > y0 + 0.02 && o.cut < y1 - 0.02 ? (o.cut - y0) / (y1 - y0) : 0, m0 = cut ? Math.max(1, Math.ceil(cut * (y1 - y0) / 0.3)) : 0, tot = cut ? m0 + Math.max(1, Math.ceil((1 - cut) * (y1 - y0) / (o.seg ?? 0.7))) : ny, warp = j => { if (!cut) return j; const k = Math.round(j * tot); return k <= m0 ? k / m0 * cut : cut + (k - m0) / (tot - m0) * (1 - cut); };
    if (!o.noside) this.patch(N, tot, (i, jj) => { const j = warp(jj), a = i * TAU, R = r + (r1 - r) * j, y = y0 + (y1 - y0) * j; return [cx + Math.cos(a) * R, y, cz + Math.sin(a) * R, Math.cos(a), 0, Math.sin(a), i * U, y - W]; }, m);
    const cap = (y, s, R, mt) => { const rings = Math.max(1, Math.ceil(R / 0.8)); this.patch(N, rings, (i, j) => { const a = i * TAU, q = R * j; return [cx + Math.cos(a) * q, y, cz + Math.sin(a) * q, 0, s, 0, Math.cos(a) * q, Math.sin(a) * q]; }, mt); };
    if (o.top !== undefined) cap(y1, 1, r1, o.top); if (o.bottom !== undefined) cap(y0, -1, r, o.bottom);
  }
  // round bar along points [x,y,z]
  bar(pts, r, m, o = {}) {
    const N = o.n ?? 8; let up = [0, 1, 0]; const fr = [];
    for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...t) || 1; t = t.map(v => v / l); if (Math.abs(t[1]) > 0.95) up = [1, 0, 0]; else if (i === 0) up = [0, 1, 0]; let s = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]]; const q = Math.hypot(...s) || 1; s = s.map(v => v / q); const w = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]]; fr.push([s, w]); up = w; }
    const base = this.count; let L = 0; for (let i = 0; i < pts.length; i++) { if (i) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]); const [s, w] = fr[i]; for (let k = 0; k <= N; k++) { const a = k / N * TAU, c = Math.cos(a), d = Math.sin(a), n = [s[0] * c + w[0] * d, s[1] * c + w[1] * d, s[2] * c + w[2] * d]; this.v(pts[i][0] + n[0] * r, pts[i][1] + n[1] * r, pts[i][2] + n[2] * r, n[0], n[1], n[2], L, k / N * TAU * r, m); } }
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < N; k++) { const a = base + i * (N + 1) + k; this.orient(a, a + 1, a + N + 2, a + N + 1); }
  }
  append(o) { const b = this.count; for (const k of ['p', 'n', 't', 'm', 'e']) for (const x of o[k]) this[k].push(x); for (const i of o.q) this.q.push(i + b); }
}

// ---- dual contouring -------------------------------------------------------
function axis(lo, hi, feats, cell) { // lattice planes: every architectural plane sits in the middle of its own cell
  const f = [lo, ...feats.filter(v => v > lo + 0.02 && v < hi - 0.02), hi].sort((a, b) => a - b); const u = [f[0]]; for (const v of f) if (v - u[u.length - 1] > 0.012) u.push(v);
  const P = [lo - cell * 0.5]; for (let i = 0; i < u.length - 1; i++) { const d = u[i + 1] - u[i], n = Math.max(1, Math.ceil(d / cell - 0.01)); for (let j = 0; j < n; j++) P.push(u[i] + (j + 0.5) * d / n); } P.push(hi + cell * 0.5);
  return Float64Array.from(P);
}

function beyond(A, lo, hi, feats, cell) { // carry a finished row of planes on past both its ends, minding whatever stands there
  const side = (from, to, dir) => { const f = feats.map(v => v * dir).filter(v => v > from + 0.02 && v < to - 0.02).sort((a, b) => a - b), o = []; let a = from, first = true, c = cell; const big = Math.max(cell, 0.36), grow = n => { c = Math.min(big, c * Math.pow(1.3, n)); }; for (const v of [...f, to]) { const d = v - a; if (d < 0.014) continue; if (first) { const st = []; let q = 0; while (q + c * 0.5 < d) { q += c; st.push(q); grow(1); } const k = st.length ? d / (st[st.length - 1] + (st.length > 1 ? st[st.length - 1] - st[st.length - 2] : cell) * 0.5) : 1; for (const e of st) o.push(a + e * k); if (!st.length && d > cell * 0.3) o.push(a + d * 0.6); first = false; } else { const n = Math.max(1, Math.ceil(d / c - 0.01)); for (let j = 0; j < n; j++) o.push(a + (j + 0.5) * d / n); grow(n); } a = v; } o.push(a + c * 0.5); return o.map(v => v * dir); };
  const l = lo < A[0] - 0.05 ? side(-A[0], -lo, -1).reverse() : [], r = hi > A[A.length - 1] + 0.05 ? side(A[A.length - 1], hi, 1) : []; return Float64Array.from([...l, ...A, ...r]);
}

// spec: {frame:{x,z,yaw}, lb:[u0,y0,v0,u1,y1,v1], cell, sp}
export function contour(field, prims, spec, out) {
  const { frame, lb, cell } = spec, c = Math.cos(frame.yaw), s = Math.sin(frame.yaw), fx = frame.x, fz = frame.z;
  const features = (list, levels) => { const fu = [], fy = [...(levels ?? [])], fv = []; // water levels get their own row of vertices, because sight bends there
  for (const p of list) {
    if (p.nomesh) continue; const y0 = p.ly, y1 = p.my; if (p.t !== 4) fy.push(y0, y1); if (p.rim) fy.push(p.ry); // horizontal planes
    if (p.t === 0) { const dot = Math.abs(p.c * c + p.s * s); if (dot > 0.9999 || dot < 0.012) { const u = c * (p.cx - fx) + s * (p.cz - fz), v = c * (p.cz - fz) - s * (p.cx - fx), a = dot > 0.5 ? p.hx : p.hz, b = dot > 0.5 ? p.hz : p.hx; fu.push(u - a, u + a); fv.push(v - b, v + b); } }
    else if (p.t === 2) for (let i = 0; i < p.n; i++) { const nx = p.D[i * 3], nz = p.D[i * 3 + 1], d = p.D[i * 3 + 2] - nx * fx - nz * fz, nu = c * nx + s * nz, nv = c * nz - s * nx; if (Math.abs(nu) > 0.9999) fu.push(d / nu); else if (Math.abs(nv) > 0.9999) fv.push(d / nv); }
    else if (p.t === 3) { for (let i = 0; i < p.n; i++) { const k = i * 14; fy.push(p.D[k + 2], p.D[k + 2] + p.D[k + 5]); if (!p.arch) fy.push(p.D[k + 2] + p.D[k + 8]); const L = p.D[k + 13], ex = p.D[k + 3] / L, ez = p.D[k + 4] / L, du = c * ex + s * ez, dv = c * ez - s * ex; if (Math.abs(p.D[k + 7]) < 1e-4) { const u = c * (p.D[k] - fx) + s * (p.D[k + 1] - fz), v = c * (p.D[k + 1] - fz) - s * (p.D[k] - fx), w = p.D[k + 6]; if (Math.abs(du) > 0.9999) fv.push(v - w, v + w); else if (Math.abs(dv) > 0.9999) fu.push(u - w, u + w); if (Math.abs(du) > 0.9999 || Math.abs(dv) > 0.9999) for (const [on, t] of [[i === 0 && p.flat & 1, 0], [i === p.n - 1 && p.flat & 2, 1]]) if (on) { if (Math.abs(du) > 0.5) fu.push(u + du * L * t); else fv.push(v + dv * L * t); } } } }
  }
  return [fu, fy, fv]; };
  const F1 = features(spec.feats ?? prims, spec.levels), F2 = spec.only ? features(prims, spec.wide) : null;
  const part = (A, a, b) => { let i = 0, j = A.length - 1; while (i < j - 2 && A[i + 1] <= a) i++; while (j > i + 2 && A[j - 1] >= b) j--; return A.subarray(i, j + 1); }, only = spec.only ?? [-1e9, -1e9, -1e9, 1e9, 1e9, 1e9]; // a window of the very same lattice
  const line = k => { const A = axis(lb[k], lb[k + 3], F1[k], cell); return F2 ? part(beyond(A, only[k], only[k + 3], F2[k], cell), only[k], only[k + 3]) : A; }; const X = line(0), Y = line(1), Z = line(2), nx = X.length, ny = Y.length, nz = Z.length, sx = 1, sy = nx, sz = nx * ny, N = nx * ny * nz;
  const val = new Float32Array(N), wx = (u, v) => fx + c * u - s * v, wz = (u, v) => fz + s * u + c * v, B = 4;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const i1 = Math.min(nx, i0 + B) - 1, j1 = Math.min(ny, j0 + B) - 1, k1 = Math.min(nz, k0 + B) - 1, cu = (X[i0] + X[i1]) / 2, cy = (Y[j0] + Y[j1]) / 2, cv = (Z[k0] + Z[k1]) / 2;
    const d = field.air(wx(cu, cv), cy, wz(cu, cv)), R = Math.hypot(X[i1] - X[i0], Y[j1] - Y[j0], Z[k1] - Z[k0]) / 2; const far = Math.abs(d) > R + 0.01;
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) val[i + j * sy + k * sz] = far ? d : field.air(wx(X[i], Z[k]), Y[j], wz(X[i], Z[k]));
  }
  // cells
  const cx = nx - 1, cy = ny - 1, cz = nz - 1, cid = new Int32Array(cx * cy * cz).fill(-1), Q = [], cells = []; // Q: 13 numbers per active cell
  const cell_ = (i, j, k) => { const id = i + cx * (j + cy * k); let q = cid[id]; if (q < 0) { q = cid[id] = cells.length; cells.push(id); for (let a = 0; a < 14; a++) Q.push(0); } return q; };
  const quads = []; const at = { nx: 0, ny: 0, nz: 0, u: 0, v: 0 }; const pid = new Map(); prims.forEach((p, i) => pid.set(p, i));
  const add = (q, n, p) => { const o = q * 14, a = n[0], b = n[1], d = n[2], e = a * p[0] + b * p[1] + d * p[2]; Q[o] += a * a; Q[o + 1] += a * b; Q[o + 2] += a * d; Q[o + 3] += b * b; Q[o + 4] += b * d; Q[o + 5] += d * d; Q[o + 6] += a * e; Q[o + 7] += b * e; Q[o + 8] += d * e; Q[o + 9] += p[0]; Q[o + 10] += p[1]; Q[o + 11] += p[2]; Q[o + 12]++; };
  const edge = (i, j, k, ax) => {
    const a = i + j * sy + k * sz, b = a + (ax === 0 ? sx : ax === 1 ? sy : sz), va = val[a], vb = val[b]; if ((va < 0) === (vb < 0)) return;
    const pa = [X[i], Y[j], Z[k]], pb = [pa[0], pa[1], pa[2]]; pb[ax] = ax === 0 ? X[i + 1] : ax === 1 ? Y[j + 1] : Z[k + 1];
    let t0 = 0, t1 = 1, f0 = va, f1 = vb, t = 0.5, f = 0; const P = [0, 0, 0];
    for (let it = 0; it < 12; it++) { t = it & 1 ? (t0 + t1) / 2 : t0 + (t1 - t0) * clamp(f0 / (f0 - f1), 0.02, 0.98); P[0] = pa[0] + (pb[0] - pa[0]) * t; P[1] = pa[1] + (pb[1] - pa[1]) * t; P[2] = pa[2] + (pb[2] - pa[2]) * t; f = field.air(wx(P[0], P[2]), P[1], wz(P[0], P[2])); if (Math.abs(f) < 1e-5) break; if ((f < 0) === (f0 < 0)) { t0 = t; f0 = f; } else { t1 = t; f1 = f; } }
    const own = field.own, sg = field.kind === SOLID ? 1 : -1, WX = wx(P[0], P[2]), WZ = wz(P[0], P[2]); if (!own) return; const face = faceAt(own, WX, P[1], WZ); faceAttr(own, face, WX, P[1], WZ, at);
    const nW = [at.nx * sg, at.ny * sg, at.nz * sg], n = [c * nW[0] + s * nW[2], nW[1], c * nW[2] - s * nW[0]];
    let q; if (ax === 0) q = [[i, j - 1, k - 1], [i, j, k - 1], [i, j, k], [i, j - 1, k]]; else if (ax === 1) q = [[i - 1, j, k - 1], [i - 1, j, k], [i, j, k], [i, j, k - 1]]; else q = [[i - 1, j - 1, k], [i, j - 1, k], [i, j, k], [i - 1, j, k]];
    const id = []; for (const w of q) { if (w[0] < 0 || w[1] < 0 || w[2] < 0 || w[0] >= cx || w[1] >= cy || w[2] >= cz) return; id.push(cell_(w[0], w[1], w[2])); }
    for (const w of id) add(w, n, P);
    quads.push({ id, own, face, sg, seg: at.seg, P: [P[0], P[1], P[2]], n });
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (i < nx - 1) edge(i, j, k, 0); if (j < ny - 1) edge(i, j, k, 1); if (k < nz - 1) edge(i, j, k, 2); }
  // Where a floor runs on from one space into the next at the same height there is no corner to hold the line between them.
  // Find the line itself, so that both sides end on it exactly.
  const first = new Int16Array(cells.length).fill(-1), mix = new Map(); for (const q of quads) for (const w of q.id) { if (first[w] < 0) first[w] = q.own.sp; else if (first[w] !== q.own.sp && !mix.has(w)) mix.set(w, []); }
  if (mix.size) for (const q of quads) for (const w of q.id) { const l = mix.get(w); if (l) l.push(q); }
  for (const [w, l] of mix) { let k = 0, a0 = 0, a1 = 0, a2 = 0; for (const a of l) for (const b of l) { if (a.own.sp >= b.own.sp || a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] < 0.96) continue; let t0 = 0, t1 = 1, t = 0.5, x = 0, y = 0, z = 0; for (let i = 0; i < 11; i++) { t = (t0 + t1) / 2; x = a.P[0] + (b.P[0] - a.P[0]) * t; y = a.P[1] + (b.P[1] - a.P[1]) * t; z = a.P[2] + (b.P[2] - a.P[2]) * t; field.air(wx(x, z), y, wz(x, z)); if (field.own && field.own.sp === a.own.sp) t0 = t; else t1 = t; } k++; a0 += x; a1 += y; a2 += z; } if (k) { const o = w * 14; Q[o + 9] = a0; Q[o + 10] = a1; Q[o + 11] = a2; Q[o + 12] = k; } }
  // place one vertex per cell
  const pos = new Float64Array(cells.length * 3);
  for (let q = 0; q < cells.length; q++) {
    const o = q * 14, id = cells[q], i = id % cx, j = ((id / cx) | 0) % cy, k = (id / (cx * cy)) | 0, n = Q[o + 12] || 1, mx = Q[o + 9] / n, my = Q[o + 10] / n, mz = Q[o + 11] / n, L = 0.002;
    const a = Q[o] + L, b = Q[o + 1], d = Q[o + 2], e = Q[o + 3] + L, f = Q[o + 4], g = Q[o + 5] + L; const r0 = Q[o + 6] - (Q[o] * mx + b * my + d * mz), r1 = Q[o + 7] - (b * mx + Q[o + 3] * my + f * mz), r2 = Q[o + 8] - (d * mx + f * my + Q[o + 5] * mz);
    const A = e * g - f * f, BB = d * f - b * g, C = b * f - d * e, det = a * A + b * BB + d * C; let x = mx, y = my, z = mz;
    if (Math.abs(det) > 1e-12) { x += (A * r0 + BB * r1 + C * r2) / det; y += (BB * r0 + (a * g - d * d) * r1 + (b * d - a * f) * r2) / det; z += (C * r0 + (b * d - a * f) * r1 + (a * e - b * b) * r2) / det; }
    pos[q * 3] = clamp(x, X[i], X[i + 1]); pos[q * 3 + 1] = clamp(y, Y[j], Y[j + 1]); pos[q * 3 + 2] = clamp(z, Z[k], Z[k + 1]);
  }
  // Openings: the room leaves out every coarse cell an opening touches, and fills exactly that gap from a second, finer lattice
  // laid along the passage ("collar"). Same surface, same light, so nothing shows where one ends and the other begins.
  const near = new Uint32Array(cells.length), mode = spec.mode, loc = (m, w) => { const k = w * 3, dx = wx(pos[k], pos[k + 2]) - m.x, dz = wz(pos[k], pos[k + 2]) - m.z; return [dx * m.c + dz * m.s, pos[k + 1], dz * m.c - dx * m.s]; };
  if (mode !== 'collar') spec.mouths?.forEach((m, j) => { for (const q of quads) {
    if (q.own.sp === m.via) { const [u, y, v] = loc(m, q.id[0]); if (y > m.y0 - 0.6 && y < m.y1 + 0.6 && Math.abs(u) < m.u - 0.5 && Math.abs(v) < m.w + 0.55) for (const w of q.id) near[w] |= 1 << j; }
    else if (m.win && q.own.sp === spec.sp) { // a small opening can hide between the lattice lines: ask for it by place
      const e = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const w of q.id) loc(m, w).forEach((t, i) => { if (t < e[i]) e[i] = t; if (t > e[i + 3]) e[i + 3] = t; }); if (e[3] > 0.5 - m.u && e[0] < m.u - 0.5 && e[5] > -m.w && e[2] < m.w && e[4] > m.y0 && e[1] < m.y1) for (const w of q.id) near[w] |= 1 << j; }
  } });
  let covers = null; if (mode === 'collar') { // the gap, as a set of small dice
    const set = new Set(), cs = 0.2, K = (a, b, d) => (a & 1023) << 20 | (b & 1023) << 10 | d & 1023; for (const q of spec.gap) { const n = Math.ceil(Math.max(Math.hypot(q[3] - q[0], q[4] - q[1], q[5] - q[2]), Math.hypot(q[9] - q[6], q[10] - q[7], q[11] - q[8])) / 0.16), l = Math.ceil(Math.max(Math.hypot(q[6] - q[3], q[7] - q[4], q[8] - q[5]), Math.hypot(q[9] - q[0], q[10] - q[1], q[11] - q[2])) / 0.16); for (let i = 0; i <= n; i++) for (let j = 0; j <= l; j++) { const s_ = i / n, t = j / l, f = k => Math.floor(((q[k] * (1 - s_) + q[k + 3] * s_) * (1 - t) + (q[k + 9] * (1 - s_) + q[k + 6] * s_) * t) / cs), a = f(0), b = f(1), d = f(2); if (set.has(K(a, b, d) + 0.5)) continue; set.add(K(a, b, d) + 0.5); for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) set.add(K(a + x, b + y, d + z)); } }
    const at3 = (u, y, v) => set.has(K(Math.floor(wx(u, v) / cs), Math.floor(y / cs), Math.floor(wz(u, v) / cs))); covers = q => { let a = 0, b = 0, d = 0; for (const w of q.id) { const k = w * 3; if (at3(pos[k], pos[k + 1], pos[k + 2])) return true; a += pos[k] / 4; b += pos[k + 1] / 4; d += pos[k + 2] / 4; } return at3(a, b, d); };
  }
  const touch = new Uint8Array(cells.length); for (const q of quads) if (q.own.sp === spec.sp) for (const w of q.id) touch[w] = 1;
  if (spec.gates) for (const q of quads) if (q.own.sp !== spec.sp) for (const w of q.id) if (touch[w]) { let g = spec.gates.get(q.own.sp); if (!g) spec.gates.set(q.own.sp, g = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]); const x = wx(pos[w * 3], pos[w * 3 + 2]), y = pos[w * 3 + 1], z = wz(pos[w * 3], pos[w * 3 + 2]); g[0] = Math.min(g[0], x); g[1] = Math.min(g[1], y); g[2] = Math.min(g[2], z); g[3] = Math.max(g[3], x); g[4] = Math.max(g[4], y); g[5] = Math.max(g[5], z); } // where one can see from here into there
  // the first strip of the passage goes along, tucked just behind the passage's own
  const key = new Map(); const rims = prims.filter(p => p.rim);
  for (const q of quads) {
    if (q.own.hide || (q.own.hf && q.face === 3)) continue; const nr = near[q.id[0]] | near[q.id[1]] | near[q.id[2]] | near[q.id[3]], mine = q.own.sp === spec.sp;
    if (mode === 'collar') { if (mine ? !covers(q) : q.own.sp !== spec.via || !q.id.some(w => touch[w])) continue; } else if (mode === 'link' && !mine) continue; else if (nr) { if (mine) { const g = []; for (const w of q.id) g.push(wx(pos[w * 3], pos[w * 3 + 2]), pos[w * 3 + 1], wz(pos[w * 3], pos[w * 3 + 2])); for (let j = 0; j < spec.mouths.length; j++) if (nr >> j & 1) (spec.gaps[j] ??= []).push(g); } continue; } else if (!mine && !(touch[q.id[0]] || touch[q.id[1]] || touch[q.id[2]] || touch[q.id[3]])) continue; // unplanned meetings: overlap by one strip
    const solid = q.sg > 0, f = q.face, mat = f === 2 ? (solid ? q.own.mf : q.own.mc) : f === 3 ? (solid ? q.own.mc : q.own.mf) : q.own.ms, base = pid.get(q.own) * 64 + f, run = q.own.run, r0 = run ? run[q.seg] : 0; const vi = [];
    for (const w of q.id) {
      const kk = (w * 65536 + base) * 64 + (r0 & 63); let v = key.get(kk);
      if (v === undefined) {
        const x = wx(pos[w * 3], pos[w * 3 + 2]), y = pos[w * 3 + 1], z = wz(pos[w * 3], pos[w * 3 + 2]); faceAttr(q.own, f, x, y, z, at); if (run && run[at.seg] !== r0) faceAttr(q.own, f, x, y, z, at, q.seg); // the edge of a bend is an edge: each side keeps its own light
        let e = 255; if (at.ny * q.sg > 0.9) { let m = 9; for (const r of rims) if (Math.abs(r.ry - y) < 0.06) { const d = rimDist(r, x, z); if (d < m) m = d; } e = clamp(Math.round(m * 100), 0, 255); }
        const k = q.own.sp === spec.sp ? 0 : (f === 2 || f === 3 || q.own.t === 0 || q.own.t === 2 ? 0.004 : mode === 'collar' ? 0.006 : 0.015) * q.sg; v = out.v(x - at.nx * k, y - at.ny * k, z - at.nz * k, at.nx * q.sg, at.ny * q.sg, at.nz * q.sg, at.u, at.v, mat, e); key.set(kk, v);
      } vi.push(v);
    }
    if (vi[0] === vi[1] || vi[1] === vi[2] || vi[2] === vi[3] || vi[3] === vi[0]) { const u = [...new Set(vi)]; if (u.length < 3) continue; if (u.length === 3) { out.orient(u[0], u[1], u[2], u[2]); continue; } }
    out.orient(vi[0], vi[1], vi[2], vi[3]);
  }
}
function rimDist(p, x, z) { // horizontal distance to a pool edge
  if (p.t === 1) return Math.abs(Math.hypot(x - p.cx, z - p.cz) - p.r);
  if (p.t === 0) { const dx = x - p.cx, dz = z - p.cz, a = Math.abs(p.c * dx + p.s * dz) - p.hx, b = Math.abs(p.c * dz - p.s * dx) - p.hz; return a <= 0 || b <= 0 ? Math.abs(Math.max(a, b)) : Math.hypot(a, b); }
  if (p.t === 3) { let m = 9; for (let i = 0; i < p.n; i++) { const k = i * 14, D = p.D, ax = x - D[k], az = z - D[k + 1], ex = D[k + 3], ez = D[k + 4], t0 = (ax * ex + az * ez) * D[k + 10], t = clamp(t0, 0, 1), w = D[k + 6] + D[k + 7] * t, L = D[k + 13], lat = Math.abs(ex * az - ez * ax) / L, over = (t0 < 0 ? -t0 : t0 > 1 ? t0 - 1 : 0) * L, inn = Math.min(t0, 1 - t0) * L; const q = over > 0 || lat > w ? Math.hypot(over, Math.max(lat - w, 0)) : Math.min(w - lat, p.n === 1 ? inn : 9); m = Math.min(m, q); } return m; }
  if (p.t === 2) { let m = -1e9; for (let i = 0; i < p.n; i++) m = Math.max(m, p.D[i * 3] * x + p.D[i * 3 + 1] * z - p.D[i * 3 + 2]); return Math.abs(m); }
  return 9;
}

// ---- finished index buffer: split each quad along the diagonal with the gentler light change ----
export function triangulate(mesh, E) {
  const q = mesh.q, P = mesh.p, idx = new Uint32Array(q.length / 4 * 6); let n = 0; const L = i => E[i * 3] + E[i * 3 + 1] + E[i * 3 + 2];
  const bent = (a, b, c, d) => { // a quad that is not flat is split by its shape alone, so that two spaces sharing it agree
    const ux = P[c * 3] - P[a * 3], uy = P[c * 3 + 1] - P[a * 3 + 1], uz = P[c * 3 + 2] - P[a * 3 + 2], vx = P[d * 3] - P[b * 3], vy = P[d * 3 + 1] - P[b * 3 + 1], vz = P[d * 3 + 2] - P[b * 3 + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
    if (Math.abs((P[b * 3] - P[a * 3]) * x + (P[b * 3 + 1] - P[a * 3 + 1]) * y + (P[b * 3 + 2] - P[a * 3 + 2]) * z) / l < 0.0008) return 0; return ux * ux + uy * uy + uz * uz <= vx * vx + vy * vy + vz * vz + 1e-4 ? 1 : 2; };
  for (let i = 0; i < q.length; i += 4) {
    const a = q[i], b = q[i + 1], c = q[i + 2], d = q[i + 3]; if (c === d) { idx[n++] = a; idx[n++] = b; idx[n++] = c; continue; }
    const g = bent(a, b, c, d); if (g ? g === 1 : Math.abs(L(a) - L(c)) <= Math.abs(L(b) - L(d))) { idx[n++] = a; idx[n++] = b; idx[n++] = c; idx[n++] = a; idx[n++] = c; idx[n++] = d; } else { idx[n++] = a; idx[n++] = b; idx[n++] = d; idx[n++] = b; idx[n++] = c; idx[n++] = d; }
  }
  return idx.subarray(0, n);
}
