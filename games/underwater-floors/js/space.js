// A Space is one designed piece of the building: what is carved, what is put back, where water stands,
// where light comes from, and which small things live in it. Rooms and connections are both Spaces.
import { TAU, clamp, lerp, smooth, polyPlanes, polyDist, polyBox, polyInset, rectPoly, circlePoly } from './util.js';
import { CARVE, SOLID, CLEAR, box, cyl, prism, path, tube, sphere } from './prims.js';
import { M, MATS, albedo } from './materials.js';

export function inShape(q) { // is a spot over this water, and if not, how far from it?
  if (q.r) { const { x, z, r } = q; return { has: (a, c) => (a - x) ** 2 + (c - z) ** 2 < r * r, far: (a, c) => Math.max(0, Math.hypot(a - x, c - z) - r) }; } const pl = polyPlanes(q.poly); return { has: (a, c) => polyDist(pl, a, c) < 0.02, far: (a, c) => Math.max(0, polyDist(pl, a, c)) };
}

export class Space {
  constructor(id, type, x, z, yaw, W) {
    this.id = id; this.type = type; this.x = x; this.z = z; this.yaw = yaw; this.W = W; this.c = Math.cos(yaw); this.s = Math.sin(yaw);
    this.prims = []; this.builders = []; this.lights = []; this.suns = []; this.waters = []; this.doors = []; this.ducks = []; this.marks = []; this.ladders = []; this.slides = []; this.rails = [];
    this.bright = 0.6; this.tint = [1, 1, 1]; this.cell = 0.42; this.key = null; this.link = false; this.links = []; this.bays = []; this.box = null; this.dim = 0;
  }
  P(u, v) { return [this.x + this.c * u - this.s * v, this.z + this.s * u + this.c * v]; }
  L(x, z) { const dx = x - this.x, dz = z - this.z; return [this.c * dx + this.s * dz, this.c * dz - this.s * dx]; }
  o(m) { // material shorthand: a name, or [side, floor, ceiling]
    const a = Array.isArray(m) ? m : [m, m, m]; const f = this.tf ?? [this.x, this.z, this.c, this.s]; return { side: M[a[0]], floor: M[a[1] ?? a[0]], ceil: M[a[2] ?? a[0]], fx: f[0], fz: f[1], fc: f[2], fs: f[3], W: this.W };
  }
  tiles(yaw) { // one grid of tiles for everything built at this angle, however many walls stand between
    const c = Math.cos(yaw), s = Math.sin(yaw), q = 2, u = Math.round((this.x * c + this.z * s) / q) * q, v = Math.round((this.z * c - this.x * s) / q) * q; this.tf = [u * c - v * s, u * s + v * c, c, s];
  }
  add(p) { this.prims.push(p); return p; }
  carve(u, v, hu, hv, y0, y1, m, e = {}) { const [x, z] = this.P(u, v); return this.add(box(CARVE, x, z, hu, hv, y0, y1, this.yaw + (e.yaw ?? 0), { ...this.o(m), ...e })); }
  solid(u, v, hu, hv, y0, y1, m, e = {}) { const [x, z] = this.P(u, v); return this.add(box(SOLID, x, z, hu, hv, y0, y1, this.yaw + (e.yaw ?? 0), { ...this.o(m), ...e })); }
  // a thin or small upright piece: exact boxes instead of extra lattice planes through the whole room
  slab(u, v, hu, hv, y0, y1, m, e = {}) { const p = this.solid(u, v, hu, hv, y0, y1, m, { ...e, nomesh: 1 }), a = Array.isArray(m) ? m : [m, m, m], [x, z] = this.P(u, v), W = this.W; this.builders.push(B => B.box(x, (y0 + y1) / 2, z, hu, (y1 - y0) / 2, hv, this.yaw + (e.yaw ?? 0), M[a[0]], { W, top: M[a[1] ?? a[0]], seg: e.seg ?? 0.45, skip: e.skip ?? 0 })); return p; }
  clear(u, v, hu, hv, y0, y1, m = 'white10', e = {}) { const [x, z] = this.P(u, v); return this.add(box(CLEAR, x, z, hu, hv, y0, y1, this.yaw, { ...this.o(m), ...e })); }
  round(u, v, r, y0, y1, m, e = {}) { const [x, z] = this.P(u, v); return this.add(cyl(e.op ?? CARVE, x, z, r, y0, y1, { ...this.o(m), ...e })); }
  poly(poly, y0, y1, m, e = {}) { return this.add(prism(e.op ?? CARVE, poly, y0, y1, { ...this.o(m), ...e })); }
  dome(u, y, v, r, m, e = {}) { const [x, z] = this.P(u, v); return this.add(sphere(e.op ?? CARVE, x, y, z, r, { ...this.o(m), ...e })); }
  way(pts, m, e = {}) { const p = path(e.op ?? CARVE, pts, { ...this.o(m), ...e }); if (p.arch) { const r = MATS[p.ms].h, q = pts.map(a => [2 * (a.y + a.h - a.w - this.W), Math.PI * a.w]), n = Math.round(q.reduce((s, [u, v]) => s + u + v, 0) / q.length / r) * r; if (q.every(([u, v]) => Math.abs(n - u - v) < v * 0.2)) p.over = n; } return this.add(p); } // over: height of the rows up one side of a vault, across and down the other, a whole number of them

  // ---- water: a flat footprint at height W. Everything on one level is one water. ----
  water(shape, W = this.W, b) {
    let poly; if (shape.r) poly = circlePoly(shape.x, shape.z, shape.r + 0.1, 40); else { poly = polyInset(shape.poly, -0.1); if (poly.length < 3) poly = shape.poly; }
    const w = { W, b, poly, shape, ...inShape(shape), bb: polyBox(poly) }; this.waters.push(w); return w;
  }
  waterRect(u, v, hu, hv, W, b) { const [x, z] = this.P(u, v); return this.water({ poly: rectPoly(x, z, hu, hv, this.yaw) }, W, b); }

  // ---- light ----
  // a luminous rectangle; n is the direction it shines
  lamp(x, y, z, a, b, n, e = {}) {
    const l = { x, y, z, ax: a[0], ay: a[1], az: a[2], bx: b[0], by: b[1], bz: b[2], nx: n[0], ny: n[1], nz: n[2], w: e.w ?? 1, col: e.col ?? [1, 0.985, 0.95], round: e.round ? 1 : 0, area: 4 * Math.hypot(...a) * Math.hypot(...b) * (e.round ? 0.785 : 1), L: [0, 0, 0], key: !!e.key, uw: !!e.uw, fine: e.fine, max: e.max, own: e.own }; this.lights.push(l);
    if (!e.dark) this.builders.push(m => { // the panel itself
      const T = M.lamp, i = this.lights.indexOf(l), off = 0.02; if (i < 0) return; const { x, y, z } = l, a = [l.ax, l.ay, l.az], b = [l.bx, l.by, l.bz], f = (p, q) => { const s = p * 2 - 1, t = q * 2 - 1; return [x + a[0] * s + b[0] * t + n[0] * off, y + a[1] * s + b[1] * t + n[1] * off, z + a[2] * s + b[2] * t + n[2] * off, ...n, i, 0]; };
      if (l.round) { const R = Math.hypot(...a); m.patch(28, 1, (p, q) => { const t = p * TAU, r = q; return [x + (a[0] * Math.cos(t) + b[0] * Math.sin(t)) * r + n[0] * off, y + (a[1] * Math.cos(t) + b[1] * Math.sin(t)) * r + n[1] * off, z + (a[2] * Math.cos(t) + b[2] * Math.sin(t)) * r + n[2] * off, ...n, i, 0]; }, T); } else m.patch(1, 1, f, T);
    }); return l;
  }
  ceilLamp(u, v, hu, hv, y, e = {}) { const [x, z] = this.P(u, v), c = this.c, s = this.s; return this.lamp(x, y, z, [c * hu, 0, s * hu], [-s * hv, 0, c * hv], [0, -1, 0], e); }
  wallLamp(u, v, y, hw, hh, dir, e = {}) { // dir: local angle it shines towards
    const a = this.yaw + dir, n = [Math.cos(a), 0, Math.sin(a)], [x, z] = this.P(u, v); return this.lamp(x, y, z, [-n[2] * hw, 0, n[0] * hw], [0, hh, 0], n, e);
  }
  // an opening in the ceiling with the sky (or something as bright) at the top of its shaft
  skylight(u, v, hu, hv, y, d, e = {}) {
    if (e.round) this.round(u, v, hu, y - 0.3, y + d, e.m ?? 'plaster'); else this.carve(u, v, hu, hv, y - 0.3, y + d, e.m ?? 'plaster');
    const l = this.ceilLamp(u, v, e.round ? hu : hu, e.round ? hu : hv, y + d - 0.01, e); { const [x, z] = this.P(u, v); l.mouth = { x, y, z, yaw: this.yaw, hu, hv: e.round ? hu : hv, round: e.round ? 1 : 0 }; } // its light only comes out where the shaft lets it
    if (e.sun) { const [x, z] = this.P(u, v), k = Math.hypot(...e.sun), dir = e.sun.map(q => q / k), S = { d: dir, x, z, y: y + d, yb: y, hu, hv: e.round ? hu : hv, yaw: this.yaw, round: e.round ? 1 : 0, rel: e.sunI ?? 9, I: 0 }; this.suns.push(S); }
    return l;
  }
  // a railing stops on either side of a ladder that comes up through it
  openRails(R) {
    let L = [R.p]; for (const l of this.ladders) { const near = []; for (const p of L) { const q = splitRail(p, l); near.push(...q); } L = near; } return L;
  }
  // turn relative light weights into real radiance so that the space reaches its intended brightness
  finish() {
    this.rails = this.rails.flatMap(R => this.openRails(R).map(p => ({ p, h: R.h })));
    if (this.odd) { // a thing without walls: the light around it is the light of its place
      const b = this.box; this.lb = [b[0] - this.x, b[1], b[2] - this.z, b[3] - this.x, b[4], b[5] - this.z]; for (const l of this.lights) for (let i = 0; i < 3; i++) l.L[i] = l.cap * l.col[i]; this.sensors = this.ducks.map(d => [d.x, d.y + 0.105 * d.size + 0.06, d.z]); return this;
    }
    if (this.link) { let i = 0; for (const p of this.prims) if (p.op === CARVE) p.bi = 4e-4 + 1e-6 * i++; } // where a passage and a room share a floor, the room's wins; where two pieces of a passage share a wall, the first one's
    const t = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const p of this.prims) if (p.op === CARVE) {
      let c = [[p.lx, p.lz], [p.mx, p.lz], [p.mx, p.mz], [p.lx, p.mz]]; if (p.t === 0) c = rectPoly(p.cx, p.cz, p.hx, p.hz, Math.atan2(p.s, p.c)); else if (p.t === 1 || p.t === 5) c = circlePoly(p.cx, p.cz, p.r * 1.01, 24); else if (p.t === 2) c = p.corners;
      else if (p.t === 3) { c = []; for (let i = 0; i < p.n; i++) for (const e of [0, 1]) { const k = i * 14, w = p.D[k + 6] + p.D[k + 7] * e, x = p.D[k] + p.D[k + 3] * e, z = p.D[k + 1] + p.D[k + 4] * e; c.push(...circlePoly(x, z, w * 1.05, 8)); } }
      for (const [x, z] of c) { const [u, v] = this.L(x, z); t[0] = Math.min(t[0], u); t[2] = Math.min(t[2], v); t[3] = Math.max(t[3], u); t[5] = Math.max(t[5], v); } t[1] = Math.min(t[1], p.ly); t[4] = Math.max(t[4], p.my);
    } this.lb = t;
    let ax = 1e9, ay = 1e9, az = 1e9, bx = -1e9, by = -1e9, bz = -1e9; for (const p of this.prims) if (p.op === CARVE) { ax = Math.min(ax, p.lx); ay = Math.min(ay, p.ly); az = Math.min(az, p.lz); bx = Math.max(bx, p.mx); by = Math.max(by, p.my); bz = Math.max(bz, p.mz); } this.box = [ax, ay, az, bx, by, bz];
    const [u0, y0, v0, u1, y1, v1] = this.lb, A = this.area ?? 2 * (u1 - u0) * (v1 - v0) + 2 * (u1 - u0 + v1 - v0) * Math.min(y1 - y0, 14); let s = 0; for (const l of this.lights) if (!l.own) s += l.area * l.w; const k = s > 0 ? 0.36 * this.bright * A / s : 0;
    for (const l of this.lights) for (let i = 0; i < 3; i++) l.L[i] = (l.own ?? Math.min(l.cap ?? 90, k * l.w)) * l.col[i] * this.tint[i]; for (const q of this.suns) q.I = q.rel * this.bright; { // the colour a room's own tiles give its light after many bounces
      const c = [0, 0, 0]; let n = 0; for (const p of this.prims) if (p.op === CARVE && !p.hide) { const w = (p.mx - p.lx) * (p.mz - p.lz) + 1; for (const m of [p.ms, p.mf, p.mc]) { const a = albedo(m); for (let i = 0; i < 3; i++) c[i] += a[i] * w; n += w; } } const h = c.map(v => 1 / (1 - 0.86 * Math.min(0.93, v / n))), m = (h[0] + h[1] + h[2]) / 3; this.hue = h.map(v => v / m); }
    this.amb = this.tint.map((t, i) => t * (this.hue?.[i] ?? 1) * 0.66 * this.bright * (this.ambK ?? 1)); { const lit = clamp((Math.log2(Math.max(this.amb[0] * 0.25 + this.amb[1] * 0.6 + this.amb[2] * 0.15, 1e-5)) + 12) / 20, 0, 1); for (const w of this.waters) w.lit = Math.min(1, lit + (w.lift ?? 0)); }
    this.sensors = [...this.ducks.map(d => [d.x, d.y + 0.12, d.z]), ...this.doors.map(d => [d.x + Math.cos(d.yaw + (d.a ?? 0)) * d.w * 0.5, d.y + d.h * 0.5, d.z + Math.sin(d.yaw + (d.a ?? 0)) * d.w * 0.5])]; for (const w of this.waters) if (w.b === undefined) w.b = this.box[1] - 0.2;
    const kl = this.lights.find(l => l.key) ?? (this.waters.length ? this.lights.filter(l => !l.uw && l.y > this.W + 0.5).sort((a, b) => b.area * b.w - a.area * a.w)[0] : null); if (kl) this.key = { x: kl.x, y: kl.y, z: kl.z, W: kl.kW ?? this.W, A: kl.area, L: kl.L, r: this.shimmer ?? 0.2 };
    return this;
  }
  inside(x, y, z, m = 0) { const b = this.box; return x > b[0] - m && x < b[3] + m && y > b[1] - m && y < b[4] + m && z > b[2] - m && z < b[5] + m; }
}

function splitRail(p, l, half = 0.46) { // cut a line of points where the ladder l crosses it
  const x = l.x - l.nx * 0.2, z = l.z - l.nz * 0.2; let L = 0, at = -1, bd = 0.7; const len = [0]; for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i], dx = b[0] - a[0], dz = b[2] - a[2], n = Math.hypot(dx, dz) || 1e-6, t = clamp(((x - a[0]) * dx + (z - a[2]) * dz) / n / n, 0, 1), d = Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z); if (d < bd && Math.abs(lerp(a[1], b[1], t) - l.y1) < 0.4) { bd = d; at = L + n * t; } L += n; len.push(L); } if (at < 0) return [p];
  const cut = (s0, s1) => { if (s1 - s0 < 0.35) return null; const o = [], pt = s => { let i = 1; while (i < p.length - 1 && len[i] < s) i++; const t = (s - len[i - 1]) / (len[i] - len[i - 1] || 1); return p[i].map((v, k) => lerp(p[i - 1][k], v, t)); }; o.push(pt(s0)); for (let i = 0; i < p.length; i++) if (len[i] > s0 + 0.05 && len[i] < s1 - 0.05) o.push(p[i]); o.push(pt(s1)); return o; }; return [cut(0, at - half), cut(at + half, L)].filter(Boolean);
}

// ---- shared pieces of architecture -----------------------------------------

// Steps following a line of points {x,z,y,w}. Visible steps are real steps; feet meet a smooth hidden ramp.
export function steps(S, pts, m, e = {}) {
  const seg = []; let L = 0; for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); seg.push([L, l, a, b]); L += l; }
  const y0 = pts[0].y, y1 = pts[pts.length - 1].y, dy = y1 - y0, n = Math.max(1, Math.round(Math.abs(dy) / (e.rise ?? 0.165))), r = dy / n, down = dy < 0, mm = M[m], ms = M[e.riser ?? m];
  const at = s => { let q = seg.find(g => s <= g[0] + g[1] + 1e-6) ?? seg[seg.length - 1]; const t = clamp((s - q[0]) / (q[1] || 1), 0, 1), a = q[2], b = q[3]; const dir = i => { const g = seg[clamp(i, 0, seg.length - 1)]; return [(g[3].x - g[2].x) / g[1], (g[3].z - g[2].z) / g[1]]; }; const i = seg.indexOf(q), d0 = dir(i), d1 = t > 0.5 ? dir(i + 1) : dir(i - 1), k = Math.abs(t - 0.5); let dx = d0[0] * (1 - k) + d1[0] * k, dz = d0[1] * (1 - k) + d1[1] * k; const l = Math.hypot(dx, dz) || 1; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, w: (a.w + (b.w - a.w) * t) + (e.over ?? 0.06), nx: -dz / l, nz: dx / l }; };
  const T = L / n; S.builders.push(B => {
    for (let k = 0; k < n; k++) { // tread k spans [k,k+1]*T
      const y = down ? y0 + r * (k + 1) : y0 + r * (k + 1), a = at(k * T), b = at((k + 1) * T), yy = down ? y0 + r * (k + (k === n - 1 ? 1 : 1)) : y, nu = Math.max(1, Math.ceil(a.w * 2 / 0.7)); const h = down ? y0 + r * (k + 1) : y;
      const o = B.count; for (const [q, f] of [[a, 0], [b, 1]]) for (let i = 0; i <= nu; i++) { const t = i / nu * 2 - 1, edge = down ? 1 - f : 1 - f; B.v(q.x + q.nx * q.w * t, h, q.z + q.nz * q.w * t, 0, 1, 0, q.w * (t + 1), f * T, mm, down ? (f ? 0 : 255) : (f ? 255 : 0)); } for (let i = 0; i < nu; i++) B.orient(o + i, o + i + 1, o + nu + 2 + i, o + nu + 1 + i);
      // riser at the start of the tread (going up) or at its start wall (going down)
      const ya = down ? h : h - r, yb = down ? h - r : h, dx = -a.nz, dz = a.nx, sg = down ? 1 : -1, o2 = B.count; for (const yq of [ya, yb]) for (let i = 0; i <= nu; i++) { const t = i / nu * 2 - 1; B.v(a.x + a.nx * a.w * t, yq, a.z + a.nz * a.w * t, -dx * sg, 0, -dz * sg, a.w * (t + 1), yq - S.W, ms); } for (let i = 0; i < nu; i++) B.orient(o2 + i, o2 + i + 1, o2 + nu + 2 + i, o2 + nu + 1 + i);
      if (e.sides !== undefined) for (const sd of [-1, 1]) { const o3 = B.count, wa = a.w * sd, wb = b.w * sd, N = [a.nx * sd, 0, a.nz * sd]; B.v(a.x + a.nx * wa, h, a.z + a.nz * wa, ...N, k * T, h - S.W, ms); B.v(b.x + b.nx * wb, h, b.z + b.nz * wb, ...N, (k + 1) * T, h - S.W, ms); B.v(b.x + b.nx * wb, e.sides, b.z + b.nz * wb, ...N, (k + 1) * T, e.sides - S.W, ms); B.v(a.x + a.nx * wa, e.sides, a.z + a.nz * wa, ...N, k * T, e.sides - S.W, ms); B.orient(o3, o3 + 1, o3 + 2, o3 + 3); }
    }
  });
  return { n, r, T, L };
}
// a corridor cut whose floor is a flight of steps
export function stairCut(S, pts, m, e = {}) {
  const st = steps(S, pts, e.step ?? (Array.isArray(m) ? m[1] : m), e), r = Math.abs(st.r), up = st.r > 0, lo = up ? 0.02 : r * 1.02, mid = up ? r * 0.6 : -r * 0.4; // lowest corners, and where feet rest
  const w = S.way(pts.map(p => ({ ...p, y: p.y - lo, h: p.h + lo })), m, { ...e }); w.hf = 1;
  const q = pts.map(p => ({ ...p, y: p.y - lo - 0.4, h: 0.4 + lo + mid, w: p.w + 0.1 })), a = q[0], b = q[1], l = Math.hypot(b.x - a.x, b.z - a.z), k = up ? Math.min(mid / ((b.y - a.y) / l || 1), 0.5) / l : 0; if (up) q[0] = { ...a, x: a.x - (b.x - a.x) * k, z: a.z - (b.z - a.z) * k, y: a.y - (b.y - a.y) * k }; if (up && e.flush) q[1] = { ...b, h: 0.4 + lo + 0.005 }; // the foot of the ramp meets the floor without a lip; and so does its head, where the floor above slopes
  const c = S.way(q, m, { op: SOLID, nomesh: 1, flat: 3 }); c.hide = 1; return w;
}
export function ladder(S, x, z, nx, nz, y0, y1, e = {}) { // rails and rungs on a wall; (nx,nz) points away from the wall
  const w = e.w ?? 0.24, tx = -nz, tz = nx, out = e.out ?? 0.12; S.ladders.push({ x: x + nx * 0.2, z: z + nz * 0.2, nx, nz, y0, y1 });
  S.builders.push(B => { for (const s of [-1, 1]) { const X = x + tx * w * s, Z = z + tz * w * s, p = []; p.push([X + nx * out, y0, Z + nz * out], [X + nx * out, y1 - 0.02, Z + nz * out]); if (e.hoop !== 0) { const h = 0.85; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; p.push([X + nx * (out - (1 - Math.cos(a)) * 0.3), y1 + h - 0.3 + Math.sin(a) * 0.3, Z + nz * (out - (1 - Math.cos(a)) * 0.3)]); } p.push([X + nx * (out - 0.6), y1 - 0.02, Z + nz * (out - 0.6)]); } B.bar(p, 0.021, M.chrome, { n: 8 }); } for (let y = y0 + 0.15; y < y1; y += 0.28) B.bar([[x + tx * w + nx * out, y, z + tz * w + nz * out], [x - tx * w + nx * out, y, z - tz * w + nz * out]], 0.016, M.chrome, { n: 6 }); });
}
export function rail(S, pts, e = {}) { // handrail with posts, pts [x,y,z] at floor level. It is exactly as solid as it looks: S.rails is what a body leans on
  const h = e.h ?? 0.95, R = { p: pts, h }; S.rails.push(R); S.builders.push(B => { for (const pts of S.openRails(R)) { B.bar(pts.map(p => [p[0], p[1] + h, p[2]]), 0.024, M.chrome, { n: 8 }); if (e.mid !== 0) B.bar(pts.map(p => [p[0], p[1] + h * 0.52, p[2]]), 0.014, M.chrome, { n: 6 }); let acc = 0; for (let i = 0; i < pts.length; i++) { if (i) acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]); if (i === 0 || i === pts.length - 1 || acc > (e.post ?? 1.6)) { acc = 0; B.bar([pts[i], [pts[i][0], pts[i][1] + h, pts[i][2]]], 0.02, M.chrome, { n: 8 }); } } } });
}
export function column(S, u, v, r, y0, y1, m, e = {}) {
  const [x, z] = S.P(u, v); const b = SOLID; const p = S.add(e.sq ? box(b, x, z, r, r, y0, y1, S.yaw, { ...S.o(m) }) : cyl(b, x, z, r, y0, y1, { ...S.o(m), nomesh: 1 }));
  if (!e.sq) S.builders.push(B => { B.drum(x, z, r, y0, y1, M[m], { W: S.W, tile: e.tile, seg: e.seg, n: e.n, cut: S.W, top: e.cap !== undefined ? M[e.cap] : undefined, bottom: e.foot !== undefined ? M[e.foot] : undefined }); if (e.ring) B.drum(x, z, r + 0.05, y0, y0 + e.ring, M[e.ringM ?? m], { W: S.W, top: M[e.ringM ?? m] }); }); return p;
}
// ---- slides: a centre line you can really ride ----
export function smoothLine(pts, step = 0.6) { // Catmull-Rom through control points, resampled evenly
  const P = [pts[0], ...pts, pts[pts.length - 1]], raw = []; for (let i = 1; i < P.length - 2; i++) for (let k = 0; k < 24; k++) { const t = k / 24, a = P[i - 1], b = P[i], c = P[i + 1], d = P[i + 2], f = q => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t); raw.push([f(0), f(1), f(2)]); } raw.push(pts[pts.length - 1].slice());
  const out = [raw[0]]; let acc = 0; for (let i = 1; i < raw.length; i++) { const d = Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1], raw[i][2] - raw[i - 1][2]); acc += d; if (acc >= step) { out.push(raw[i]); acc = 0; } } if (acc > 0.05) out.push(raw[raw.length - 1]); return out;
}
export function falls(plan, y0, y1, e = {}) { // plan: [x,z][]; e.lip: length of the first drop, e.steep: how much steeper than the rest, e.out: slope at the end, e.wave: (0..1) => extra steepness on the way
  const raw = [], n = 26, P = [plan[0], ...plan, plan[plan.length - 1]]; for (let i = 1; i < P.length - 2; i++) for (let k = 0; k < n; k++) { const t = k / n, a = P[i - 1], b = P[i], c = P[i + 1], d = P[i + 2], f = q => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t * t + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t * t * t); raw.push([f(0), f(1)]); } raw.push(plan[plan.length - 1].slice());
  const L = [0]; for (let i = 1; i < raw.length; i++) L.push(L[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1])); const T = L[L.length - 1], H = y0 - y1, step = e.step ?? 0.7, lip = e.lip ?? 3, m = Math.max(4, Math.round(T / step)), run = e.run ?? 2.4, w = [], mean = H / T, out = (e.out ?? 0.15) / mean;
  for (let i = 0; i < m; i++) { const q = (i + 0.5) / m * T, k = q < 0.8 ? 0.3 : 1; let v = k * (q < lip + 0.8 ? lerp(Math.max(e.steep ?? 1.8, (e.drop ?? 0.75) / mean), 1, smooth(lip * 0.6, lip + 0.8, q)) : 1) * (1 + (e.wave?.(q / T) ?? 0)); w.push([v, smooth(T - run, T - run * 0.25, q)]); }
  let a = 0, b = 0; for (const [v, k] of w) { a += v * (1 - k); b += out * k; } const g = Math.max(0.05, (m - b) / a), pts = [[raw[0][0], y0, raw[0][1]]]; let y = y0, j = 1; for (let i = 0; i < m; i++) { const [v, k] = w[i], q = (i + 1) / m * T; y -= (v * g * (1 - k) + out * k) * H / m; while (j < raw.length - 1 && L[j] < q) j++; const t = clamp((q - L[j - 1]) / (L[j] - L[j - 1] || 1), 0, 1); pts.push([lerp(raw[j - 1][0], raw[j][0], t), y, lerp(raw[j - 1][1], raw[j][1], t)]); } return smoothLine(pts, e.fine ?? 0.45);
}
// line: [x,y,z][]; R inner radius; open(i) -> true where the trough has no roof
export function slide(S, line, R, m, e = {}) {
  const th = 0.07, n = line.length, open = e.open ?? (() => false), pts = line.map(p => ({ x: p[0], y: p[1], z: p[2] })); const CH = 8;
  for (let i = 0; i < n - 1; i += CH) { const q = pts.slice(i, Math.min(n, i + CH + 1)); S.add(tube(CARVE, q, R + 0.055, S.o(m))); }
  let i = 0; while (i < n - 1) { const o = open(i); let j = i; while (j < n - 1 && open(j) === o && j - i < CH) j++; S.add(tube(SOLID, pts.slice(i, j + 1), R, { ...S.o(m), th: 0.2, open: o, nomesh: 1 })); i = j; }
  const len = [0]; for (let k = 1; k < n; k++) len.push(len[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1], line[k][2] - line[k - 1][2]));
  const sl = { line, len, R, open: line.map((_, k) => open(k) ? 1 : 0), S }; S.slides.push(sl); const mat = M[m];
  S.builders.push(B => {
    const N = 22, fr = line.map((p, k) => { const a = line[Math.max(0, k - 1)], b = line[Math.min(n - 1, k + 1)]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...t); t = t.map(v => v / l); const h = Math.hypot(t[0], t[2]) || 1e-6, s = [-t[2] / h, 0, t[0] / h]; const up = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]]; return [s, up[1] < 0 ? up.map(v => -v) : up]; });
    let k = 0; while (k < n - 1) {
      const o = open(k); let j = k; while (j < n - 1 && open(j) === o) j++; const a0 = o ? -Math.PI - 0.16 : -Math.PI, a1 = o ? 0.16 : Math.PI, cnt = o ? 14 : N;
      const ring = (r, sg) => B.patch(cnt, j - k, (p, q) => { const i = Math.min(n - 1, k + Math.round(q * (j - k))), a = a0 + (a1 - a0) * p, [s, up] = fr[i], c = Math.cos(a), d = Math.sin(a), nn = [s[0] * c + up[0] * d, s[1] * c + up[1] * d, s[2] * c + up[2] * d]; return [line[i][0] + nn[0] * r, line[i][1] + nn[1] * r, line[i][2] + nn[2] * r, -nn[0] * sg, -nn[1] * sg, -nn[2] * sg, len[i], a * R]; }, mat);
      const v0 = B.count; ring(R, 1); if (!o) { // a covered stretch is made of pieces, and the joints are not quite tight: a hair of light from outside on each of them, never all the way round and no two alike. They pass the faster the faster one goes
        const l0 = len[k], l1 = len[j], J = { l0: l0 + 2.2, d: 1.7, R }, at = (l, a, r) => { let i = k + 1; while (i < j && len[i] < l) i++; const t = clamp((l - len[i - 1]) / (len[i] - len[i - 1] || 1), 0, 1), c = Math.cos(a), d = Math.sin(a), w = (q, z) => fr[i - 1][q][z] * (1 - t) + fr[i][q][z] * t, nn = [0, 1, 2].map(z => w(0, z) * c + w(1, z) * d), m = Math.hypot(...nn); return { p: [0, 1, 2].map(z => line[i - 1][z] * (1 - t) + line[i][z] * t + nn[z] / m * r), n: nn.map(v => -v / m), t: [0, 1, 2].map(z => (line[i][z] - line[i - 1][z]) / (len[i] - len[i - 1] || 1)) }; }; (S.night ??= []).push([v0, B.count, l0, l1, J]);
        J.n = Math.max(0, Math.floor((l1 - 1.2 - J.l0) / J.d) + 1); const v1 = B.count; for (let q = 0; q < J.n; q++) { const l = J.l0 + q * J.d; B.patch(26, 1, (p, u) => { const a = p * TAU - Math.PI, e = at(l, a, R - 0.001 - 0.008 * u); return [...e.p, ...e.t.map(v => -v), l, a * R]; }, mat); B.patch(26, 1, (p, u) => { const a = p * TAU - Math.PI, e = at(l + 0.02 * u, a, R - 0.009); return [...e.p, ...e.n, l, a * R]; }, mat); } J.v = [v1, B.count]; } ring(R + th, -1);
      if (o) for (const a of [a0, a1]) B.patch(j - k, 1, (p, q) => { const i = k + Math.round(p * (j - k)), [s, up] = fr[i], c = Math.cos(a), d = Math.sin(a), nn = [s[0] * c + up[0] * d, s[1] * c + up[1] * d, s[2] * c + up[2] * d], r = R + th * q; return [line[i][0] + nn[0] * r, line[i][1] + nn[1] * r + 0.002, line[i][2] + nn[2] * r, 0, 1, 0, len[i], r]; }, mat);
      k = j;
    }
    // rolled lips at both ends
    for (const i of [0, n - 1]) { const [s, up] = fr[i], o = open(Math.min(i, n - 2)), a0 = o ? -Math.PI - 0.16 : -Math.PI, a1 = o ? 0.16 : Math.PI, P = []; for (let q = 0; q <= 28; q++) { const a = a0 + (a1 - a0) * q / 28, c = Math.cos(a), d = Math.sin(a), r = R + th / 2; P.push([line[i][0] + (s[0] * c + up[0] * d) * r, line[i][1] + (s[1] * c + up[1] * d) * r, line[i][2] + (s[2] * c + up[2] * d) * r]); } B.bar(P, th * 0.62, mat, { n: 8 }); }
  });
  return sl;
}
// the outside of a covered slide that belongs to somewhere else and only passes through here
export function pipe(S, line, R, m) {
  const n = line.length, pts = line.map(p => ({ x: p[0], y: p[1], z: p[2] })), mat = M[m]; for (let i = 0; i < n - 1; i += 8) S.add(tube(SOLID, pts.slice(i, Math.min(n, i + 9)), R, { ...S.o(m), nomesh: 1 }));
  const fr = line.map((p, k) => { const a = line[Math.max(0, k - 1)], b = line[Math.min(n - 1, k + 1)]; let t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const l = Math.hypot(...t); t = t.map(v => v / l); const h = Math.hypot(t[0], t[2]), s = h > 0.05 ? [-t[2] / h, 0, t[0] / h] : null; return [s, t]; }); let last = fr.find(f => f[0])?.[0] ?? [1, 0, 0]; for (const f of fr) { if (!f[0]) f[0] = last; else if (f[0][0] * last[0] + f[0][2] * last[2] < 0) f[0] = f[0].map(v => -v); last = f[0]; const [s, t] = f; f.push([s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]]); }
  const len = [0]; for (let k = 1; k < n; k++) len.push(len[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1], line[k][2] - line[k - 1][2]));
  S.builders.push(B => { B.patch(22, n - 1, (p, q) => { const i = Math.round(q * (n - 1)), a = p * TAU, [s, , u] = fr[i], c = Math.cos(a), d = Math.sin(a), w = [s[0] * c + u[0] * d, s[1] * c + u[1] * d, s[2] * c + u[2] * d]; return [line[i][0] + w[0] * R, line[i][1] + w[1] * R, line[i][2] + w[2] * R, ...w, len[i], a * R]; }, mat);
    let next = 0.9; for (let i = 0; i < n; i++) if (len[i] >= next) { next = len[i] + 2.2; const [s, , u] = fr[i], P = []; for (let q = 0; q <= 26; q++) { const a = q / 26 * TAU, c = Math.cos(a), d = Math.sin(a), r = R + 0.012; P.push([line[i][0] + (s[0] * c + u[0] * d) * r, line[i][1] + (s[1] * c + u[1] * d) * r, line[i][2] + (s[2] * c + u[2] * d) * r]); } B.bar(P, 0.035, mat, { n: 8 }); } });
}
export { CARVE, SOLID, CLEAR };
