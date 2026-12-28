// The building is one solid mass. Spaces are carved out of it, solids are put back into the carved air,
// and "clear" volumes keep ways through open. Everything (walls, collision, light, echo) asks the same field,
// so there is no such thing as a join between two rooms.
import { TAU, polyPlanes, polyBox } from './util.js';

export const CARVE = 0, SOLID = 1, CLEAR = 2;
const BOX = 0, CYL = 1, PRISM = 2, PATH = 3, TUBE = 4, SPH = 5;

// one hidden class for every primitive keeps the inner loops fast
function mk(t, op, o) {
  return {
    t, op, cx: 0, cy: 0, cz: 0, hx: 0, hy: 0, hz: 0, c: 1, s: 0, r: 0, n: 0, D: null, y0: 0, y1: 0, arch: 0, flat: 0, open: 0, th: 0,
    fx: o.fx ?? 0, fz: o.fz ?? 0, fc: o.fc ?? 1, fs: o.fs ?? 0, W: o.W ?? 0, us: 1,
    lx: 0, ly: 0, lz: 0, mx: 0, my: 0, mz: 0,
    ms: o.side ?? 0, mf: o.floor ?? o.side ?? 0, mc: o.ceil ?? o.side ?? 0,
    hide: o.hide ? 1 : 0, hf: o.hf ? 1 : 0, nomesh: o.nomesh ? 1 : 0, rim: o.rim !== undefined ? 1 : 0, ry: o.rim ?? 0, sp: 0, uw: 0, bi: 0, corners: null,
  };
}
function bounds(p, a, b, c, d, e, f) { p.lx = a; p.ly = b; p.lz = c; p.mx = d; p.my = e; p.mz = f; return p; }

export function box(op, cx, cz, hx, hz, y0, y1, yaw, o) {
  const p = mk(BOX, op, o); p.cx = cx; p.cz = cz; p.cy = (y0 + y1) / 2; p.hx = hx; p.hz = hz; p.hy = (y1 - y0) / 2; p.y0 = y0; p.y1 = y1; p.c = Math.cos(yaw); p.s = Math.sin(yaw);
  const ex = Math.abs(p.c) * hx + Math.abs(p.s) * hz, ez = Math.abs(p.s) * hx + Math.abs(p.c) * hz;
  return bounds(p, cx - ex, y0, cz - ez, cx + ex, y1, cz + ez);
}
export function cyl(op, cx, cz, R, y0, y1, o) {
  const p = mk(CYL, op, o); p.cx = cx; p.cz = cz; p.cy = (y0 + y1) / 2; p.hy = (y1 - y0) / 2; p.y0 = y0; p.y1 = y1; p.r = R;
  return bounds(p, cx - R, y0, cz - R, cx + R, y1, cz + R);
}
export function prism(op, poly, y0, y1, o) { // convex polygon footprint
  const p = mk(PRISM, op, o); const pl = polyPlanes(poly); p.n = pl.length; p.D = new Float64Array(p.n * 3); pl.forEach((q, i) => { p.D[i * 3] = q[0]; p.D[i * 3 + 1] = q[1]; p.D[i * 3 + 2] = q[2]; });
  p.corners = poly; p.y0 = y0; p.y1 = y1; p.cy = (y0 + y1) / 2; p.hy = (y1 - y0) / 2; const b = polyBox(poly); p.cx = (b[0] + b[2]) / 2; p.cz = (b[1] + b[3]) / 2;
  return bounds(p, b[0], y0, b[1], b[2], y1, b[3]);
}
export function sphere(op, cx, cy, cz, R, o) { const p = mk(SPH, op, o); p.cx = cx; p.cy = cy; p.cz = cz; p.r = R; return bounds(p, cx - R, cy - R, cz - R, cx + R, cy + R, cz + R); }

// A swept corridor: points {x,z,y,w,h}; y = floor, w = half width, h = height. arch: 1 = round vault.
const PS = 14;
export function path(op, pts, o) {
  const p = mk(PATH, op, o); p.arch = o.arch ? 1 : 0; p.flat = o.flat ?? 0; p.n = pts.length - 1; p.D = new Float64Array(p.n * PS); p.run = new Uint8Array(p.n); // run: stretches that go on in nearly the same direction count as one
  let a = 1e9, b = 1e9, c = 1e9, d = -1e9, e = -1e9, f = -1e9, cum = o.s0 ?? 0;
  for (let i = 0; i < p.n; i++) {
    const A = pts[i], B = pts[i + 1], ex = B.x - A.x, ez = B.z - A.z, l2 = ex * ex + ez * ez, l = Math.sqrt(l2) || 1e-6, k = i * PS, D = p.D;
    D[k] = A.x; D[k + 1] = A.z; D[k + 2] = A.y; D[k + 3] = ex; D[k + 4] = ez; D[k + 5] = B.y - A.y; D[k + 6] = A.w; D[k + 7] = B.w - A.w; D[k + 8] = A.h; D[k + 9] = B.h - A.h;
    D[k + 10] = 1 / (l2 || 1e-9); D[k + 11] = l / Math.hypot(l, B.y - A.y); D[k + 12] = cum; D[k + 13] = l; cum += l;
    for (const q of [A, B]) { a = Math.min(a, q.x - q.w); c = Math.min(c, q.z - q.w); d = Math.max(d, q.x + q.w); f = Math.max(f, q.z + q.w); b = Math.min(b, q.y); e = Math.max(e, q.y + q.h); }
  }
  for (let i = 1; i < p.n; i++) { const k = i * PS, j = k - PS, D = p.D; p.run[i] = p.run[i - 1] + ((D[k + 3] * D[j + 3] + D[k + 4] * D[j + 4] + D[k + 5] * D[j + 5]) / Math.hypot(D[k + 13], D[k + 5]) / Math.hypot(D[j + 13], D[j + 5]) < 0.955 ? 1 : 0); }
  return bounds(p, a, b, c, d, e, f);
}
// A tube along 3D points. th = 0: solid rod/bore of radius r. th > 0: shell. open: cut away above the centre line.
export function tube(op, pts, R, o) {
  const p = mk(TUBE, op, o); p.r = R; p.th = o.th ?? 0; p.open = o.open ? 1 : 0; p.n = pts.length - 1; p.D = new Float64Array(p.n * 9);
  let a = 1e9, b = 1e9, c = 1e9, d = -1e9, e = -1e9, f = -1e9, cum = 0; const g = R + p.th;
  for (let i = 0; i < p.n; i++) {
    const A = pts[i], B = pts[i + 1], ex = B.x - A.x, ey = B.y - A.y, ez = B.z - A.z, l2 = ex * ex + ey * ey + ez * ez, k = i * 9;
    p.D[k] = A.x; p.D[k + 1] = A.y; p.D[k + 2] = A.z; p.D[k + 3] = ex; p.D[k + 4] = ey; p.D[k + 5] = ez; p.D[k + 6] = 1 / (l2 || 1e-9); p.D[k + 7] = cum; p.D[k + 8] = Math.sqrt(l2); cum += Math.sqrt(l2);
    for (const q of [A, B]) { a = Math.min(a, q.x - g); b = Math.min(b, q.y - g); c = Math.min(c, q.z - g); d = Math.max(d, q.x + g); e = Math.max(e, q.y + g); f = Math.max(f, q.z + g); }
  }
  return bounds(p, a, b, c, d, e, f);
}

const H = Math.hypot;
export let segI = 0, segT = 0; // nearest segment of the last PATH/TUBE query
export function dist(p, x, y, z) {
  switch (p.t) {
    case BOX: {
      const dx = x - p.cx, dz = z - p.cz; let a = p.c * dx + p.s * dz, b = y - p.cy, c = p.c * dz - p.s * dx;
      a = (a < 0 ? -a : a) - p.hx; b = (b < 0 ? -b : b) - p.hy; c = (c < 0 ? -c : c) - p.hz;
      const m = a > b ? (a > c ? a : c) : (b > c ? b : c); if (m <= 0) return m;
      a = a > 0 ? a : 0; b = b > 0 ? b : 0; c = c > 0 ? c : 0; return Math.sqrt(a * a + b * b + c * c);
    }
    case CYL: {
      const dx = x - p.cx, dz = z - p.cz; let a = Math.sqrt(dx * dx + dz * dz) - p.r, b = y - p.cy; b = (b < 0 ? -b : b) - p.hy;
      if (a <= 0 || b <= 0) return a > b ? a : b; return Math.sqrt(a * a + b * b);
    }
    case PRISM: {
      const D = p.D; let a = -1e9; for (let i = 0; i < D.length; i += 3) { const d = D[i] * x + D[i + 1] * z - D[i + 2]; if (d > a) a = d; }
      let b = y - p.cy; b = (b < 0 ? -b : b) - p.hy; if (a <= 0 || b <= 0) return a > b ? a : b; return Math.sqrt(a * a + b * b);
    }
    case PATH: {
      const D = p.D; let best = 1e9; const n = p.n;
      for (let i = 0; i < n; i++) {
        const k = i * PS, ax = x - D[k], az = z - D[k + 1], ex = D[k + 3], ez = D[k + 4]; let t = (ax * ex + az * ez) * D[k + 10]; const t0 = t; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax - ex * t, pz = az - ez * t; let lat = Math.sqrt(px * px + pz * pz); const w = D[k + 6] + D[k + 7] * t, h = D[k + 8] + D[k + 9] * t, yr = y - D[k + 2] - D[k + 5] * t, cs = D[k + 11];
        let q1 = lat - w;
        if (p.flat && ((i === 0 && (p.flat & 1)) || (i === n - 1 && (p.flat & 2)))) { const L = D[k + 13], per = Math.abs(ex * az - ez * ax) / L; let over = -1e9; if (i === 0 && (p.flat & 1)) over = -t0 * L; if (i === n - 1 && (p.flat & 2)) over = Math.max(over, (t0 - 1) * L); if (over > 0) q1 = Math.max(per - w, over); else if (over > q1) q1 = over; }
        let q2, d; const spring = p.arch ? h - w : h;
        if (p.arch && yr > spring) { d = Math.sqrt(lat * lat + (yr - spring) * (yr - spring)) - w; if (q1 > d) d = q1; }
        else { q2 = p.arch ? -yr * cs : (yr * 2 > h ? yr - h : -yr) * cs; d = q1 <= 0 || q2 <= 0 ? (q1 > q2 ? q1 : q2) : Math.sqrt(q1 * q1 + q2 * q2); }
        if (d < best) { best = d; segI = i; segT = t; }
      }
      return best;
    }
    case TUBE: {
      const D = p.D; let best = 1e18, over = 0; for (let i = 0; i < p.n; i++) {
        const k = i * 9, ax = x - D[k], ay = y - D[k + 1], az = z - D[k + 2], ex = D[k + 3], ey = D[k + 4], ez = D[k + 5], t0 = (ax * ex + ay * ey + az * ez) * D[k + 6], t = t0 < 0 ? 0 : t0 > 1 ? 1 : t0;
        const a = ax - ex * t, b = ay - ey * t, c = az - ez * t, d = a * a + b * b + c * c; if (d < best) { best = d; segI = i; segT = t; over = i === 0 && t0 < 0 ? -t0 * D[k + 8] : i === p.n - 1 && t0 > 1 ? (t0 - 1) * D[k + 8] : 0; }
      }
      if (p.th > 0) { let d = Math.sqrt(Math.max(best - over * over, 0)); d = Math.abs(d - p.r - p.th * 0.5) - p.th * 0.5; if (over > d) d = over; if (p.open) { const k = segI * 9, up = y - D[k + 1] - D[k + 4] * segT - 0.12; if (up > d) d = up; } return d; } return Math.sqrt(best) - p.r;
    }
    default: { const a = x - p.cx, b = y - p.cy, c = z - p.cz; return Math.sqrt(a * a + b * b + c * c) - p.r; }
  }
}

// Which face of a primitive a surface point lies on, and that face's normal and tile coordinates.
// faces: 2 top, 3 bottom, others sides
export function faceAt(p, x, y, z) {
  switch (p.t) {
    case BOX: { const dx = x - p.cx, dz = z - p.cz, a = p.c * dx + p.s * dz, c = p.c * dz - p.s * dx, qa = Math.abs(a) - p.hx, qb = Math.abs(y - p.cy) - p.hy, qc = Math.abs(c) - p.hz; if (qb >= qa && qb >= qc) return y > p.cy ? 2 : 3; if (qa >= qc) return a > 0 ? 0 : 1; return c > 0 ? 4 : 5; }
    case CYL: { const a = H(x - p.cx, z - p.cz) - p.r, b = Math.abs(y - p.cy) - p.hy; return b >= a ? (y > p.cy ? 2 : 3) : 0; }
    case PRISM: { let a = -1e9, k = 0; const D = p.D; for (let i = 0; i < p.n; i++) { const d = D[i * 3] * x + D[i * 3 + 1] * z - D[i * 3 + 2]; if (d > a) { a = d; k = i; } } const b = Math.abs(y - p.cy) - p.hy; return b >= a ? (y > p.cy ? 2 : 3) : 10 + k; }
    case PATH: {
      dist(p, x, y, z); const k = segI * PS, D = p.D, t = segT, w = D[k + 6] + D[k + 7] * t, h = D[k + 8] + D[k + 9] * t, yr = y - D[k + 2] - D[k + 5] * t, px = x - D[k] - D[k + 3] * t, pz = z - D[k + 1] - D[k + 4] * t, lat = H(px, pz);
      const e0 = p.flat & 1 && segI === 0 ? -((x - D[0]) * D[3] + (z - D[1]) * D[4]) / D[13] : -1e9, j = (p.n - 1) * PS, e1 = p.flat & 2 && segI === p.n - 1 ? ((x - D[j]) * D[j + 3] + (z - D[j + 1]) * D[j + 4]) / D[j + 13] - D[j + 13] : -1e9; { const m = Math.max(lat - w, Math.max(-yr, p.arch ? -1e9 : yr - h) * D[k + 11]); if (e0 > -0.03 && e0 >= m) return 5; if (e1 > -0.03 && e1 >= m) return 6; }
      if (p.arch && yr > h - w && lat * lat + (yr - h + w) ** 2 > (w * 0.7) ** 2) return 1; const q1 = lat - w, q2 = Math.max(-yr, p.arch ? -1e9 : yr - h) * D[k + 11]; if (q2 >= q1) return yr * 2 > h && !p.arch ? 2 : 3; return D[k + 3] * pz - D[k + 4] * px > 0 ? 0 : 4;
    }
    case TUBE: return 1;
    default: return 1;
  }
}
// out: nx,ny,nz (outward from the primitive), u, v in metres, face kind 0 wall 1 floor-like(bottom/top flat) 2 curved, seg: the stretch of a path.
// seg given: as if the point belonged to that stretch (in the corner of a bend it belongs to both)
export function faceAttr(p, f, x, y, z, out, seg) {
  const flatUV = () => { const dx = x - p.fx, dz = z - p.fz; out.u = p.fc * dx + p.fs * dz; out.v = p.fc * dz - p.fs * dx; };
  const wallUV = () => { out.u = (z - p.fz) * out.nx - (x - p.fx) * out.nz; out.v = y - p.W; };
  out.seg = 0; if (p.t === PATH) {
    if (seg === undefined) dist(p, x, y, z); else { const D = p.D, k = seg * PS, q = ((x - D[k]) * D[k + 3] + (z - D[k + 1]) * D[k + 4]) * D[k + 10]; segI = seg; segT = q < 0 ? 0 : q > 1 ? 1 : q; } out.seg = segI;
    const k = segI * PS, D = p.D, t = segT, w = D[k + 6] + D[k + 7] * t, h = D[k + 8] + D[k + 9] * t, yr = y - D[k + 2] - D[k + 5] * t, px = x - D[k] - D[k + 3] * t, pz = z - D[k + 1] - D[k + 4] * t, lat = H(px, pz) || 1e-6, l = D[k + 13], s = D[k + 12] + t * l;
    const sg = D[k + 3] * pz - D[k + 4] * px > 0 ? 1 : -1, round = () => (t <= 0 || t >= 1 ? Math.atan2((px * D[k + 3] + pz * D[k + 4]) / l, Math.abs(D[k + 3] * pz - D[k + 4] * px) / l) * w : 0); // round the outside of a bend the tiles go on
    if (f === 5 || f === 6) { const j = f === 5 ? 0 : (p.n - 1) * PS, L = D[j + 13], g = f === 5 ? -1 : 1; out.nx = D[j + 3] / L * g; out.ny = 0; out.nz = D[j + 4] / L * g; out.u = ((x - D[j]) * D[j + 4] - (z - D[j + 1]) * D[j + 3]) / L + D[j + 6]; out.v = y - p.W; return; }
    if (f === 2 || f === 3) { const sl = D[k + 5] / l, q = Math.hypot(1, sl), u = f === 2 ? 1 : -1; out.nx = -u * sl * D[k + 3] / l / q; out.ny = u / q; out.nz = -u * sl * D[k + 4] / l / q; if (sl > -1e-4 && sl < 1e-4) flatUV(); else { out.u = s * q; out.v = lat * sg; } }
    else if (f === 1) { const e = Math.max(yr - h + w, 0), r = H(lat, e) || 1e-6; out.nx = px / lat * lat / r; out.ny = e / r; out.nz = pz / lat * lat / r; const v0 = D[k + 2] + D[k + 5] * t + h - w - p.W; out.u = s + round(); out.v = v0 + (p.over !== undefined ? Math.atan2(e, lat * sg) * (p.over - 2 * v0) / (TAU / 2) : Math.atan2(e, lat) * w); } // over: the rows go on across the vault from one wall to the other, and meet the other wall's rows
    else { out.nx = px / lat; out.ny = 0; out.nz = pz / lat; out.u = s + round(); out.v = y - p.W; }
    return;
  }
  if (p.t === TUBE) { dist(p, x, y, z); const k = segI * 9, D = p.D, a = x - D[k] - D[k + 3] * segT, b = y - D[k + 1] - D[k + 4] * segT, c = z - D[k + 2] - D[k + 5] * segT, l = H(a, b, c) || 1e-6, sg = p.th > 0 && l < p.r + p.th / 2 ? -1 : 1; out.nx = a / l * sg; out.ny = b / l * sg; out.nz = c / l * sg; out.u = D[k + 7] + segT * D[k + 8]; out.v = Math.atan2(b, H(a, c)) * p.r; return; }
  if (p.t === SPH) { const a = x - p.cx, b = y - p.cy, c = z - p.cz, l = H(a, b, c) || 1e-6; out.nx = a / l; out.ny = b / l; out.nz = c / l; out.u = Math.atan2(c, a) * p.r; out.v = Math.asin(b / l) * p.r; return; }
  if (f === 2 || f === 3) { out.nx = 0; out.nz = 0; out.ny = f === 2 ? 1 : -1; flatUV(); return; }
  out.ny = 0;
  if (p.t === BOX) { const sg = f === 0 || f === 4 ? 1 : -1; if (f < 2) { out.nx = p.c * sg; out.nz = p.s * sg; } else { out.nx = -p.s * sg; out.nz = p.c * sg; } wallUV(); return; }
  if (p.t === CYL) { const a = x - p.cx, c = z - p.cz, l = H(a, c) || 1e-6; out.nx = a / l; out.nz = c / l; let th = Math.atan2(c, a); const C = TAU * p.r, per = p.uw || 0.2; out.u = th / TAU * Math.max(1, Math.round(C / per)) * per; out.v = y - p.W; return; }
  const i = f - 10; out.nx = p.D[i * 3]; out.nz = p.D[i * 3 + 1]; wallUV();
}

export class Field {
  constructor(prims) {
    this.C = prims.filter(p => p.op === CARVE); this.S = prims.filter(p => p.op === SOLID); this.K = prims.filter(p => p.op === CLEAR);
    this.own = null; this.kind = 0;
  }
  // signed distance: negative in open air, positive inside the building's mass
  air(x, y, z) {
    const C = this.C, S = this.S, K = this.K; let best = 1e9; this.own = null; this.kind = CARVE;
    for (let i = 0; i < C.length; i++) {
      const p = C[i], dx = x < p.lx ? p.lx - x : x > p.mx ? x - p.mx : 0, dy = y < p.ly ? p.ly - y : y > p.my ? y - p.my : 0, dz = z < p.lz ? p.lz - z : z > p.mz ? z - p.mz : 0, l = dx * dx + dy * dy + dz * dz;
      if (l > 0 && (best <= 0 || l >= best * best)) continue; const d = dist(p, x, y, z) + p.bi; if (d < best) { best = d; this.own = p; }
    }
    if (best > 0) return best;
    let sd = -best, so = null;
    for (let i = 0; i < S.length; i++) {
      const p = S[i], dx = x < p.lx ? p.lx - x : x > p.mx ? x - p.mx : 0, dy = y < p.ly ? p.ly - y : y > p.my ? y - p.my : 0, dz = z < p.lz ? p.lz - z : z > p.mz ? z - p.mz : 0, l = dx * dx + dy * dy + dz * dz;
      if (l > 0 && (sd <= 0 || l >= sd * sd)) continue; const d = dist(p, x, y, z); if (d < sd) { sd = d; so = p; }
    }
    if (so) {
      this.kind = SOLID; let ko = null;
      if (K.length) { let kd = 1e9; for (let i = 0; i < K.length; i++) { const p = K[i]; if (x < p.lx - 1 || x > p.mx + 1 || y < p.ly - 1 || y > p.my + 1 || z < p.lz - 1 || z > p.mz + 1) continue; const d = dist(p, x, y, z); if (d < kd) { kd = d; ko = p; } } if (-kd > sd) { sd = -kd; so = ko; this.kind = CLEAR; } }
      if (-sd > best) { best = -sd; this.own = so; } else this.kind = CARVE;
    }
    return best;
  }
  grad(x, y, z, o, e = 0.01) { const a = this.air(x + e, y, z) - this.air(x - e, y, z), b = this.air(x, y + e, z) - this.air(x, y - e, z), c = this.air(x, y, z + e) - this.air(x, y, z - e), l = H(a, b, c) || 1; o[0] = -a / l; o[1] = -b / l; o[2] = -c / l; return o; } // points into the air
}
