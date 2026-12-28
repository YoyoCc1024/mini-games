// Light for one space, solved once when it is built: lamps and skylights are sampled directly, then light is
// bounced between small patches of the real architecture (neighbours included), then gathered at every vertex.
// All stored values are "irradiance / pi", so what leaves a surface is simply albedo * value.
import { TAU, clamp } from './util.js';
import { SOLID, faceAt, faceAttr } from './prims.js';
import { M as MAT } from './materials.js';

const HIT = 1, EXIT = 2, FREE = 0;
export const ABSORB = [0.34, 0.052, 0.038]; // water, per metre; stronger than nature so that depth reads as colour

const dirCache = new Map();
function cosDirs(n) { // cosine-weighted, evenly spread
  let d = dirCache.get(n); if (d) return d; d = new Float32Array(n * 3); const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) { const r = Math.sqrt((i + 0.5) / n), a = i * g; d[i * 3] = r * Math.cos(a); d[i * 3 + 1] = r * Math.sin(a); d[i * 3 + 2] = Math.sqrt(1 - r * r); } dirCache.set(n, d); return d;
}

// scene: {field, frame:{x,z,yaw}, lb, spaces:[{amb,waters}], lights, suns, albedo(mat)->[r,g,b], key, quality}
export function bake(scene, mesh) {
  const tm = [performance.now()], lap = () => tm.push(performance.now());
  const { field, frame, lb, lights, suns = [], waters = [], albedo, amb } = scene, q = scene.quality ?? 1;
  const c = Math.cos(frame.yaw), s = Math.sin(frame.yaw), fx = frame.x, fz = frame.z, M = scene.margin ?? 3.5;
  const U0 = lb[0] - M, Y0 = lb[1] - Math.min(M, 2.5), V0 = lb[2] - M, U1 = lb[3] + M, Y1 = lb[4] + Math.min(M, 2.5), V1 = lb[5] + M;
  const h = Math.max(scene.minCell ?? 0.3, Math.cbrt((U1 - U0) * (Y1 - Y0) * (V1 - V0) / (scene.nodes ?? 230000))), ih = 1 / h;
  const nx = Math.ceil((U1 - U0) / h) + 1, ny = Math.ceil((Y1 - Y0) / h) + 1, nz = Math.ceil((V1 - V0) / h) + 1, sy = nx, sz = nx * ny, G = new Float32Array(nx * ny * nz);
  const wx = (u, v) => fx + c * u - s * v, wz = (u, v) => fz + s * u + c * v, B = 5;
  // distance to the nearest surface on a grid: positive in the air
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const i1 = Math.min(nx, i0 + B), j1 = Math.min(ny, j0 + B), k1 = Math.min(nz, k0 + B), cu = U0 + (i0 + i1 - 1) / 2 * h, cy = Y0 + (j0 + j1 - 1) / 2 * h, cv = V0 + (k0 + k1 - 1) / 2 * h;
    const d = -field.air(wx(cu, cv), cy, wz(cu, cv)), R = Math.hypot(i1 - i0 - 1, j1 - j0 - 1, k1 - k0 - 1) / 2 * h, far = Math.abs(d) > R + h;
    for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) { const u = U0 + i * h, y = Y0 + j * h, v = V0 + k * h; G[i + j * sy + k * sz] = far ? Math.sign(d) * (Math.abs(d) - Math.hypot(u - cu, y - cy, v - cv)) : -field.air(wx(u, v), y, wz(u, v)); }
  }
  lap(); let hu = 0, hy = 0, hv = 0; const X1 = nx - 1.001, YY1 = ny - 1.001, Z1 = nz - 1.001;
  function trace(ou, oy, ov, du, dy, dv, tmax) {
    let t = 0; for (let i = 0; i < 72; i++) {
      hu = ou + du * t; hy = oy + dy * t; hv = ov + dv * t; const x = (hu - U0) * ih, y = (hy - Y0) * ih, z = (hv - V0) * ih; if (!(x > 0 && y > 0 && z > 0 && x < X1 && y < YY1 && z < Z1)) return EXIT;
      const ix = x | 0, iy = y | 0, iz = z | 0, a = x - ix, b = y - iy, e = z - iz, o = ix + iy * sy + iz * sz;
      const g0 = G[o] + (G[o + 1] - G[o]) * a, g1 = G[o + sy] + (G[o + sy + 1] - G[o + sy]) * a, g2 = G[o + sz] + (G[o + sz + 1] - G[o + sz]) * a, g3 = G[o + sz + sy] + (G[o + sz + sy + 1] - G[o + sz + sy]) * a;
      const f0 = g0 + (g1 - g0) * b, f1 = g2 + (g3 - g2) * b, d = f0 + (f1 - f0) * e;
      if (d < 0.035) return HIT; t += d > 0.06 ? d : 0.06; if (t >= tmax) return FREE;
    } return HIT;
  }
  const sampleG = (u, y, v) => { const x = clamp((u - U0) * ih, 0, X1), yy = clamp((y - Y0) * ih, 0, YY1), z = clamp((v - V0) * ih, 0, Z1), ix = x | 0, iy = yy | 0, iz = z | 0, a = x - ix, b = yy - iy, e = z - iz, o = ix + iy * sy + iz * sz; const L = (p) => G[p] + (G[p + 1] - G[p]) * a; const f0 = L(o) + (L(o + sy) - L(o)) * b, f1 = L(o + sz) + (L(o + sz + sy) - L(o + sz)) * b; return f0 + (f1 - f0) * e; };
  const wet = (u, y, v) => { const X = wx(u, v), Z = wz(u, v); for (const w of waters) if (y < w.W - 0.01 && y > w.b - 0.3 && (w.t === undefined || y < w.t - 0.2) && w.has(X, Z)) return w.W - y; return 0; };

  // lights into the local frame, each as a set of sample points
  const LS = []; for (const l of lights) {
    const u = c * (l.x - fx) + s * (l.z - fz), v = c * (l.z - fz) - s * (l.x - fx), au = c * l.ax + s * l.az, av = c * l.az - s * l.ax, bu = c * l.bx + s * l.bz, bv = c * l.bz - s * l.bx, nu = c * l.nx + s * l.nz, nv = c * l.nz - s * l.nx;
    const la = Math.hypot(l.ax, l.ay, l.az) * 2, lb_ = Math.hypot(l.bx, l.by, l.bz) * 2, A = la * lb_ * (l.round ? 0.785 : 1), step = l.fine ?? 1.6; const na = clamp(Math.round(la / step), 1, l.max ?? 6), nb = clamp(Math.round(lb_ / step), 1, l.max ?? 6); const q_ = l.mouth, z_ = q_ && l.ny < -0.9 ? { y: q_.y, u: c * (q_.x - fx) + s * (q_.z - fz), v: c * (q_.z - fz) - s * (q_.x - fx), au: Math.cos(q_.yaw - frame.yaw), av: Math.sin(q_.yaw - frame.yaw), ra: q_.hu + h * 0.17, rb: q_.hv + h * 0.17, round: q_.round } : null;
    for (let i = 0; i < na; i++) for (let j = 0; j < nb; j++) { const p = ((i + 0.5) / na * 2 - 1), r = ((j + 0.5) / nb * 2 - 1), sh = l.round ? 0.8 : 1; LS.push([u + (au * p + bu * r) * sh + nu * 0.12, l.y + (l.ay * p + l.by * r) * sh + l.ny * 0.12, v + (av * p + bv * r) * sh + nv * 0.12, nu, l.ny, nv, A / (na * nb), l.L[0], l.L[1], l.L[2], l.key ? 1 : 0, l.uw ? 1 : 0, l.sp ?? 0, z_, l.far ? 1 : 0]); }
  }
  const nL = LS.length, apart = !!scene.apart, C = apart ? 4 : 3; const oE = [0, 0, 0, 0, 0]; // r,g,b, the part that waves can focus: all of the key light, most of any other lamp; and what comes from another place, where that is counted apart
  const sw = clamp((scene.cell ?? 0.4) * 1.25, 0.45, 1.4), soft = m => { const t = clamp(m / sw * 0.5 + 0.5, 0, 1); return t * t * (3 - 2 * t); };
  function direct(u, y, v, nu, nyy, nv) {
    let r = 0, g = 0, b = 0, k = 0, fo = 0; const dw = wet(u, y, v);
    for (let i = 0; i < nL; i++) {
      const l = LS[i], du = l[0] - u, dy = l[1] - y, dv = l[2] - v, d2 = du * du + dy * dy + dv * dv, d = Math.sqrt(d2) || 1e-4, cp = (du * nu + dy * nyy + dv * nv) / d; if (cp <= 0) continue; const cl = -(du * l[3] + dy * l[4] + dv * l[5]) / d; if (cl <= 0.02) continue;
      const f = l[6] * cp * cl / (Math.PI * d2 + l[6]), m = f * (l[7] + l[8] + l[9]); if (m < 0.0012 * expo) continue; let open = 1, tr; const z = l[13]; if (z && y < z.y - 0.15) { // a lamp at the top of a shaft: how far inside the opening does the way to it lead, seen from here? Its shadow has a soft edge, a mesh cell wide
        const k_ = (z.y - y) / dy, pu = u + du * k_ - z.u, pv = v + dv * k_ - z.v, mg = 1 / Math.max(0.02, 1 - k_); let qa = pu * z.au + pv * z.av, qb = pv * z.au - pu * z.av; if (z.round) { const q_ = Math.hypot(qa, qb), m_ = Math.max(0, z.ra - 0.12); open = soft((z.ra - q_) * mg); if (q_ > m_) { qa *= m_ / q_; qb *= m_ / q_; } } else { open = soft((z.ra - Math.abs(qa)) * mg) * soft((z.rb - Math.abs(qb)) * mg); const ma = Math.max(0, z.ra - 0.12), mb = Math.max(0, z.rb - 0.12); qa = clamp(qa, -ma, ma); qb = clamp(qb, -mb, mb); }
        if (open < 0.002) continue; const tu = z.u + qa * z.au - qb * z.av - u, ty = z.y - 0.14 - y, tv = z.v + qa * z.av + qb * z.au - v, td = Math.hypot(tu, ty, tv); tr = trace(u, y, v, tu / td, ty / td, tv / td, td - 0.05);
      } else tr = trace(u, y, v, du / d, dy / d, dv / d, d - 0.1); if (tr === HIT || (tr === EXIT && (l[12] === 0 || scene.at(wx(hu, hv), hy, wz(hu, hv)) !== l[12]))) continue;
      let a = f * open, e = a, o = a; const path = l[11] ? (dw > 0 ? d : Math.min(d, 1.1)) : dw > 0 ? Math.min(dw / Math.max(0.45, Math.abs(dy) / d), dw * 2) : 0; if (path > 0) { a *= Math.exp(-ABSORB[0] * path); e *= Math.exp(-ABSORB[1] * path); o *= Math.exp(-ABSORB[2] * path); }
      r += a * l[7]; g += e * l[8]; b += o * l[9]; const m_ = a * l[7] + e * l[8] + o * l[9]; k += (l[10] ? 1 : 0.62) * m_; if (l[14]) fo += m_;
    } oE[0] = r; oE[1] = g; oE[2] = b; oE[3] = k; oE[4] = fo;
  }
  const expo = Math.max(1e-4, (amb[0] + amb[1] + amb[2]) / 3);
  let sunF = 0; function sunAt(u, y, v, nu, nyy, nv) { // direct sun on a patch, used only to feed the bounces: the visible patch is drawn exactly in the shader
    let t = 0; sunF = 0; for (const z of suns) { const du = c * z.d[0] + s * z.d[2], dv = c * z.d[2] - s * z.d[0], dy = z.d[1], cp = du * nu + dy * nyy + dv * nv; if (cp <= 0) continue; const T = (z.y - y) / dy; if (T < 0) continue; const X = wx(u + du * T, v + dv * T) - z.x, Z = wz(u + du * T, v + dv * T) - z.z, a = Math.cos(z.yaw) * X + Math.sin(z.yaw) * Z, b = Math.cos(z.yaw) * Z - Math.sin(z.yaw) * X; if (z.round ? a * a + b * b > z.hu * z.hu : Math.abs(a) > z.hu || Math.abs(b) > z.hv) continue; if (trace(u, y, v, du, dy, dv, T - 0.25) !== FREE) continue; t += cp * z.I; if (z.far) sunF += cp * z.I; } return t;
  }

  // patches: average the surface inside each voxel, per facing direction
  const H2 = h * 2, vx = Math.ceil(nx / 2) + 1, vy = Math.ceil(ny / 2) + 1, vz = Math.ceil(nz / 2) + 1, NV = vx * vy * vz, slot = new Int32Array(NV * 6).fill(-1), S = []; const at = { nx: 0, ny: 0, nz: 0, u: 0, v: 0 };
  const bin = (a, b, d) => { const A = Math.abs(a), Bb = Math.abs(b), D = Math.abs(d); return A >= Bb && A >= D ? (a > 0 ? 0 : 1) : Bb >= D ? (b > 0 ? 2 : 3) : d > 0 ? 4 : 5; };
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = i + j * sy + k * sz, a = G[o], b = G[o + 1], d = G[o + sy], e = G[o + sy + 1], f = G[o + sz], g = G[o + sz + 1], m = G[o + sz + sy], n = G[o + sz + sy + 1];
    const p = (a > 0) + (b > 0) + (d > 0) + (e > 0) + (f > 0) + (g > 0) + (m > 0) + (n > 0); if (p === 0 || p === 8) continue;
    const gx = b + e + g + n - a - d - f - m, gy = d + e + m + n - a - b - f - g, gz = f + g + m + n - a - b - d - e, l = Math.hypot(gx, gy, gz) || 1, cd = (a + b + d + e + f + g + m + n) / 8, nU = gx / l, nY = gy / l, nV = gz / l; if (Math.abs(cd) > h) continue;
    const u = U0 + (i + 0.5) * h - nU * cd, y = Y0 + (j + 0.5) * h - nY * cd, v = V0 + (k + 0.5) * h - nV * cd, X = wx(u, v), Z = wz(u, v); field.air(X, y, Z); const own = field.own; if (!own) continue; const fc = faceAt(own, X, y, Z), sg = field.kind === SOLID ? 1 : -1; const mat = fc === 2 ? (sg > 0 ? own.mf : own.mc) : fc === 3 ? (sg > 0 ? own.mc : own.mf) : own.ms;
    const al = albedo(mat), ar = h * h / (Math.abs(nU) + Math.abs(nY) + Math.abs(nV)), id = ((i >> 1) + vx * ((j >> 1) + vy * (k >> 1))) * 6 + bin(nU, nY, nV); let q_ = slot[id]; if (q_ < 0) { q_ = slot[id] = S.length; S.push([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]); }
    const w = S[q_]; w[0] += ar; w[1] += u * ar; w[2] += y * ar; w[3] += v * ar; w[4] += nU * ar; w[5] += nY * ar; w[6] += nV * ar; w[7] += al[0] * ar; w[8] += al[1] * ar; w[9] += al[2] * ar;
  }
  lap(); const n = S.length, L = new Float32Array(n * 3), D = new Float32Array(n * 3), R = new Float32Array(n * 3), P = new Float32Array(n * 6), LF = new Float32Array(apart ? n : 0), DF = new Float32Array(apart ? n : 0); // LF, DF: the sum of the three colours of light that came from another place
  for (let i = 0; i < n; i++) { const w = S[i], a = 1 / w[0]; let nu = w[4] * a, ny_ = w[5] * a, nv = w[6] * a; const l = Math.hypot(nu, ny_, nv) || 1; nu /= l; ny_ /= l; nv /= l; P[i * 6 + 3] = nu; P[i * 6 + 4] = ny_; P[i * 6 + 5] = nv; let u = w[1] * a, y = w[2] * a, v = w[3] * a; const lift = Math.max(0.1, 0.14 - sampleG(u, y, v)); u += nu * lift; y += ny_ * lift; v += nv * lift; P[i * 6] = u; P[i * 6 + 1] = y; P[i * 6 + 2] = v; const dw = wet(u, y, v); for (let k = 0; k < 3; k++) R[i * 3 + k] = Math.min(0.93, w[7 + k] * a) * (dw > 0 ? Math.exp(-ABSORB[k] * dw * 1.3) : 1); }
  // which patch does a ray see?
  function seen(du, dy, dv) {
    const i = clamp(((hu - U0) * ih) >> 1, 0, vx - 1), j = clamp(((hy - Y0) * ih) >> 1, 0, vy - 1), k = clamp(((hv - V0) * ih) >> 1, 0, vz - 1); const bx = du > 0 ? 1 : 0, by = dy > 0 ? 3 : 2, bz = dv > 0 ? 5 : 4, ax = du * du, ay = dy * dy, az = dv * dv;
    const look = o => { let b = -1, w = 0.0; const p = slot[o + bx], q = slot[o + by], r = slot[o + bz]; if (p >= 0 && ax * S[p][0] > w) { w = ax * S[p][0]; b = p; } if (q >= 0 && ay * S[q][0] > w) { w = ay * S[q][0]; b = q; } if (r >= 0 && az * S[r][0] > w) b = r; return b; };
    const o = i + vx * (j + vy * k); let b = look(o * 6); if (b >= 0) return b;
    const i2 = i + (du > 0 ? 1 : -1), j2 = j + (dy > 0 ? 1 : -1), k2 = k + (dv > 0 ? 1 : -1); if (i2 >= 0 && i2 < vx && (b = look((i2 + vx * (j + vy * k)) * 6)) >= 0) return b; if (j2 >= 0 && j2 < vy && (b = look((i + vx * (j2 + vy * k)) * 6)) >= 0) return b; if (k2 >= 0 && k2 < vz && (b = look((i + vx * (j + vy * k2)) * 6)) >= 0) return b; return -1;
  }
  const exitL = (o) => { const a = scene.exit(wx(hu, hv), hy, wz(hu, hv)); o[0] += a[0]; o[1] += a[1]; o[2] += a[2]; if (a.far) o[3] += a[0] + a[1] + a[2]; };
  const nr = Math.round(40 * q), dirs = cosDirs(nr), link = new Int32Array(n * nr), ex = [0, 0, 0, 0], X = new Float32Array(n * 3); const T = [0, 0, 0, 0, 0, 0];
  const tang = (a, b, d) => { if (Math.abs(b) < 0.9) { const l = Math.hypot(a, d); T[0] = d / l; T[1] = 0; T[2] = -a / l; } else { const l = Math.hypot(b, d); T[0] = 0; T[1] = -d / l; T[2] = b / l; } T[3] = b * T[2] - d * T[1]; T[4] = d * T[0] - a * T[2]; T[5] = a * T[1] - b * T[0]; };
  for (let i = 0; i < n; i++) {
    const o = i * 6, u = P[o], y = P[o + 1], v = P[o + 2], a = P[o + 3], b = P[o + 4], d = P[o + 5]; direct(u, y, v, a, b, d); D[i * 3] = oE[0]; D[i * 3 + 1] = oE[1]; D[i * 3 + 2] = oE[2]; if (suns.length) { const z = sunAt(u, y, v, a, b, d); D[i * 3] += z; D[i * 3 + 1] += z * 0.97; D[i * 3 + 2] += z * 0.9; oE[4] += sunF * 2.87; } if (apart) DF[i] = oE[4];
    tang(a, b, d); ex[0] = ex[1] = ex[2] = ex[3] = 0;
    for (let r = 0; r < nr; r++) { const p = dirs[r * 3], q_ = dirs[r * 3 + 1], w = dirs[r * 3 + 2], du = T[0] * p + T[3] * q_ + a * w, dy = T[1] * p + T[4] * q_ + b * w, dv = T[2] * p + T[5] * q_ + d * w; const e = trace(u, y, v, du, dy, dv, 400); if (e === EXIT) { link[i * nr + r] = -1; exitL(ex); } else link[i * nr + r] = seen(du, dy, dv); }
    X[i * 3] = ex[0] / nr; X[i * 3 + 1] = ex[1] / nr; X[i * 3 + 2] = ex[2] / nr; if (apart) DF[i] += ex[3] / nr;
  }
  for (let i = 0; i < n * 3; i++) L[i] = R[i] * (D[i] + X[i]);
  for (let it = 0; it < 9; it++) for (let i = 0; i < n; i++) { let a = 0, b = 0, d = 0; for (let r = i * nr; r < i * nr + nr; r++) { const l = link[r]; if (l >= 0) { a += L[l * 3]; b += L[l * 3 + 1]; d += L[l * 3 + 2]; } } const o = i * 3; L[o] = R[o] * (D[o] + X[o] + a / nr); L[o + 1] = R[o + 1] * (D[o + 1] + X[o + 1] + b / nr); L[o + 2] = R[o + 2] * (D[o + 2] + X[o + 2] + d / nr); }

  if (apart) { for (let i = 0; i < n; i++) LF[i] = (R[i * 3] + R[i * 3 + 1] + R[i * 3 + 2]) / 3 * DF[i]; for (let it = 0; it < 7; it++) for (let i = 0; i < n; i++) { let a = 0; for (let r = i * nr; r < i * nr + nr; r++) { const l = link[r]; if (l >= 0) a += LF[l]; } LF[i] = (R[i * 3] + R[i * 3 + 1] + R[i * 3 + 2]) / 3 * (DF[i] + a / nr); } }
  const even = [0, 0, 0]; if (scene.calm) { // in a tall hall a small patch of sun is hit by one ray in fifty: its light is spread evenly instead of in blotches
    let A = 0, m = 0; for (let i = 0; i < n; i++) { A += S[i][0]; m += S[i][0] * (L[i * 3] + L[i * 3 + 1] + L[i * 3 + 2]); } const cap = m / A * 1.7; for (let i = 0; i < n; i++) { const o = i * 3, t = L[o] + L[o + 1] + L[o + 2]; if (t <= cap) continue; const k = cap / t; for (let c_ = 0; c_ < 3; c_++) { even[c_] += S[i][0] * L[o + c_] * (1 - k) / A; L[o + c_] *= k; } } }
  lap(); // gather at the vertices
  // which vertices face the same way as their neighbours: bounced light is gathered on a sparse subset and spread along the surface
  const qd = mesh.q, ea = [], eb = [], NN = mesh.n; for (let i = 0; i < qd.length; i += 4) for (let k = 0; k < 4; k++) { const a = qd[i + k], b = qd[i + ((k + 1) & 3)]; if (a !== b && NN[a * 3] * NN[b * 3] + NN[a * 3 + 1] * NN[b * 3 + 1] + NN[a * 3 + 2] * NN[b * 3 + 2] > 0.86) { ea.push(a); eb.push(b); } }
  const nv = mesh.count, off = new Uint32Array(nv + 1), pick = new Uint8Array(nv); for (let e = 0; e < ea.length; e++) { off[ea[e] + 1]++; off[eb[e] + 1]++; } for (let i = 0; i < nv; i++) off[i + 1] += off[i]; const nb = new Uint32Array(off[nv]), fill = off.slice(); for (let e = 0; e < ea.length; e++) { nb[fill[ea[e]]++] = eb[e]; nb[fill[eb[e]]++] = ea[e]; }
  for (let i = 0; i < nv; i++) if (!pick[i]) { pick[i] = 1; for (let k = off[i]; k < off[i + 1]; k++) if (!pick[nb[k]]) pick[nb[k]] = 2; }
  const N = mesh.count, E = new Float32Array(N * 3), Ei = new Float32Array(N * C), Fd = new Float32Array(apart ? N : 0), Ek = new Float32Array(N), Rh = new Float32Array(N), Kd = new Float32Array(N), K = new Float32Array(N), VS = new Uint8Array(N), WI = new Uint8Array(N), levels = scene.levels ?? [], nf = Math.round(30 * q), fd = cosDirs(nf), key = scene.key;
  for (let i = 0; i < N; i++) {
    const X_ = mesh.p[i * 3] - fx, Z_ = mesh.p[i * 3 + 2] - fz, nX = mesh.n[i * 3], b = mesh.n[i * 3 + 1], nZ = mesh.n[i * 3 + 2], a = c * nX + s * nZ, d = c * nZ - s * nX; let u = c * X_ + s * Z_ + a * 0.07, y = mesh.p[i * 3 + 1] + b * 0.07, v = c * Z_ - s * X_ + d * 0.07;
    for (let k = 0; k < 3; k++) { const g = sampleG(u, y, v); if (g > 0.065) break; const e = 0.12, gu = sampleG(u + e, y, v) - sampleG(u - e, y, v), gy = sampleG(u, y + e, v) - sampleG(u, y - e, v), gv = sampleG(u, y, v + e) - sampleG(u, y, v - e), l = Math.hypot(gu, gy, gv) || 1, m = 0.09 - g; u += gu / l * m; y += gy / l * m; v += gv / l * m; }
    { const X2 = wx(u + a * 0.05, v + d * 0.05), Z2 = wz(u + a * 0.05, v + d * 0.05); for (const w of waters) if (y > w.b - 0.3 && y < (w.t === undefined ? w.W + 6 : w.t - 0.2) && w.has(X2, Z2)) { const k = levels.findIndex(l => Math.abs(l - w.W) < 0.02); if (k >= 0 && (!WI[i] || levels[WI[i] - 1] < w.W - 6 || Math.abs(w.W - y) < Math.abs(levels[WI[i] - 1] - y))) WI[i] = k + 1; } }
    for (const z of suns) { const du = c * z.d[0] + s * z.d[2], dv = c * z.d[2] - s * z.d[0], dy = z.d[1], T_ = (z.yb - y) / dy - 0.25; if (T_ <= 0) { VS[i] = 255; break; } let on = 0; for (let k = 0; k < 3; k++) if (trace(u + (k - 1) * 0.05, y, v + (k & 1) * 0.06, du, dy, dv, T_) !== HIT) on++; VS[i] = Math.max(VS[i], on * 85); }
    direct(u, y, v, a, b, d); const r0 = oE[0], g0 = oE[1], b0 = oE[2]; let kE = oE[3], r = 0, g = 0, bb = 0, ff = 0; if (apart) Fd[i] = oE[4]; tang(a, b, d);
    E[i * 3] = r0; E[i * 3 + 1] = g0; E[i * 3 + 2] = b0; if (key && wet(u, y, v) > 0) Kd[i] = kE; if (pick[i] === 2) continue;
    ex[0] = ex[1] = ex[2] = ex[3] = 0; let far = 0; const ro = (i % 4) * 0.39, cr = Math.cos(ro), sr = Math.sin(ro);
    for (let k = 0; k < nf; k++) { const p0 = fd[k * 3], q0 = fd[k * 3 + 1], w = fd[k * 3 + 2], p = p0 * cr - q0 * sr, q_ = p0 * sr + q0 * cr, du = T[0] * p + T[3] * q_ + a * w, dy = T[1] * p + T[4] * q_ + b * w, dv = T[2] * p + T[5] * q_ + d * w; const hit = trace(u, y, v, du, dy, dv, 400); far += 1 / (0.05 + Math.hypot(hu - u, hy - y, hv - v)); if (hit === EXIT) exitL(ex); else { const l = seen(du, dy, dv); if (l >= 0) { r += L[l * 3]; g += L[l * 3 + 1]; bb += L[l * 3 + 2]; if (apart) ff += LF[l]; } } }
    Rh[i] = nf / far; Ei[i * C] = (r + ex[0]) / nf + even[0]; Ei[i * C + 1] = (g + ex[1]) / nf + even[1]; Ei[i * C + 2] = (bb + ex[2]) / nf + even[2]; if (apart) Ei[i * C + 3] = (ff + ex[3]) / nf;
    // light that has been through the water, and will ripple when the water does
    if (key) {
      if (wet(u, y, v) <= 0) {
        const lu = c * (key.x - fx) + s * (key.z - fz), lv = c * (key.z - fz) - s * (key.x - fx), ly = 2 * key.W - key.y, t = (key.W - ly) / (y - ly);
        if (t > 0 && t < 1) { let sum = 0; for (let j = 0; j < 4; j++) { const jx = ((j & 1) - 0.5) * 0.9, jz = ((j >> 1) - 0.5) * 0.9, su = lu + jx + (u - lu - jx) * t, sv = lv + jz + (v - lv - jz) * t, wX = wx(su, sv), wZ = wz(su, sv); let on = false; for (const w of waters) if (Math.abs(w.W - key.W) < 0.05 && w.has(wX, wZ)) on = true; if (!on) continue;
          const du = su - u, dy = key.W - y, dv = sv - v, l = Math.hypot(du, dy, dv) || 1, cp = (du * a + dy * b + dv * d) / l; if (cp <= 0 || trace(u, y, v, du / l, dy / l, dv / l, l - 0.1) === HIT) continue; const au = lu + jx - su, ay = key.y - key.W, av = lv + jz - sv, l2 = Math.hypot(au, ay, av); if (trace(su, key.W + 0.06, sv, au / l2, ay / l2, av / l2, l2 - 0.3) === HIT) continue; sum += key.A * cp * Math.max(0.1, ay / l2) / (Math.PI * (l + l2) ** 2 + key.A); } Ek[i] = sum / 4 * key.r; }
      }
    }
  }
  lap(); // relax over neighbouring vertices that face the same way
  for (let i = 0; i < N; i++) if (pick[i] === 2) { let n = 0, a = 0, b = 0, c_ = 0, k_ = 0, h_ = 0, f_ = 0; for (let k = off[i]; k < off[i + 1]; k++) { const j = nb[k]; if (pick[j] !== 1) continue; n++; h_ += Rh[j]; a += Ei[j * C]; b += Ei[j * C + 1]; c_ += Ei[j * C + 2]; if (apart) f_ += Ei[j * C + 3]; k_ += Ek[j]; } Ei[i * C] = a / n; Ei[i * C + 1] = b / n; Ei[i * C + 2] = c_ / n; if (apart) Ei[i * C + 3] = f_ / n; Ek[i] = k_ / n; Rh[i] = h_ / n; }
  let skin = false; for (let i = 0; i < N && !skin; i++) skin = mesh.m[i] >= MAT.stone; const fine = i => skin && mesh.m[i] >= MAT.stone;
  const relax = (A, ch, times, keep) => { const T_ = new Float32Array(N * ch), W_ = new Float32Array(N); for (let t = 0; t < times; t++) { T_.fill(0); W_.fill(0); for (let e = 0; e < ea.length; e++) { const a = ea[e], b = eb[e]; W_[a]++; W_[b]++; for (let k = 0; k < ch; k++) { T_[a * ch + k] += A[b * ch + k]; T_[b * ch + k] += A[a * ch + k]; } } for (let i = 0; i < N; i++) if (W_[i]) for (let k = 0; k < ch; k++) A[i * ch + k] = A[i * ch + k] * keep + T_[i * ch + k] / W_[i] * (1 - keep); } };
  // and over everything close by on the same surface, so that separately meshed pieces of one wall agree. The more open a
  // spot is, the more slowly bounced light changes there, and the wider it may be averaged.
  const Rm = Math.max(1.5, (scene.cell ?? 0.4) * 2.3), R0 = Rm / 2, HN = 1 << Math.ceil(Math.log2(N * 2 + 2)), head = new Int32Array(HN).fill(-1), next = new Int32Array(N), G3 = new Int32Array(N * 3), P3 = mesh.p; const hk = (a, b, d) => (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(d, 83492791)) & (HN - 1);
  for (let i = 0; i < N; i++) { const a = G3[i * 3] = Math.floor(P3[i * 3] / R0 + 0.137), b = G3[i * 3 + 1] = Math.floor(P3[i * 3 + 1] / R0 + 0.291), d = G3[i * 3 + 2] = Math.floor(P3[i * 3 + 2] / R0 + 0.413), k = hk(a, b, d); if (fine(i)) continue; next[i] = head[k]; head[k] = i; }
  const spread = (A, ch, keep, wide) => { const T_ = new Float32Array(N * ch), s_ = [0, 0, 0, 0]; for (let i = 0; i < N; i++) { if (fine(i)) { for (let k = 0; k < ch; k++) T_[i * ch + k] = A[i * ch + k]; continue; } const x = P3[i * 3], y = P3[i * 3 + 1], z = P3[i * 3 + 2], a = NN[i * 3], b = NN[i * 3 + 1], d = NN[i * 3 + 2], ri = clamp(Rh[i] * wide, 0.3, Rm), rr = ri * ri, m = ri > R0 ? 2 : 1, ra = Math.abs(a) > 0.95 ? 0 : m, rb = Math.abs(b) > 0.95 ? 0 : m, rd = Math.abs(d) > 0.95 ? 0 : m, gx = G3[i * 3], gy = G3[i * 3 + 1], gz = G3[i * 3 + 2]; let W = 0; s_[0] = s_[1] = s_[2] = s_[3] = 0;
    for (let p = -ra; p <= ra; p++) for (let q_ = -rb; q_ <= rb; q_++) for (let r = -rd; r <= rd; r++) for (let j = head[hk(gx + p, gy + q_, gz + r)]; j >= 0; j = next[j]) { const X = P3[j * 3] - x, Y = P3[j * 3 + 1] - y, Z = P3[j * 3 + 2] - z, d2 = X * X + Y * Y + Z * Z; if (d2 >= rr || Math.abs(X * a + Y * b + Z * d) > 0.05 + d2 * 0.09 || NN[j * 3] * a + NN[j * 3 + 1] * b + NN[j * 3 + 2] * d < 0.86) continue; const w = 1 - d2 / rr; W += w; for (let k = 0; k < ch; k++) s_[k] += A[j * ch + k] * w; }
    for (let k = 0; k < ch; k++) T_[i * ch + k] = W > 0 ? A[i * ch + k] * keep + s_[k] / W * (1 - keep) : A[i * ch + k]; } A.set(T_); };
  const melt = (A, ch, times) => { if (!skin) return; const T_ = new Float32Array(N * ch), W_ = new Float32Array(N); for (let t = 0; t < times; t++) { T_.fill(0); W_.fill(0); for (let e = 0; e < ea.length; e++) { const a = ea[e], b = eb[e]; if (!fine(a) || !fine(b)) continue; W_[a]++; W_[b]++; for (let k = 0; k < ch; k++) { T_[a * ch + k] += A[b * ch + k]; T_[b * ch + k] += A[a * ch + k]; } } for (let i = 0; i < N; i++) if (W_[i]) for (let k = 0; k < ch; k++) A[i * ch + k] = A[i * ch + k] * 0.3 + T_[i * ch + k] / W_[i] * 0.7; } }; melt(Ei, C, 26); if (key) melt(Ek, 1, 12); // a skin with many thousand points only talks to its neighbours
  relax(Rh, 1, 2, 0.4); relax(Ei, C, 1, 0.34); spread(Ei, C, 0.1, 0.42); spread(Ei, C, 0.1, 0.42); spread(Ei, C, 0.1, 0.3); if (apart) relax(Fd, 1, 1, 0.55); if (key) spread(Ek, 1, 0.2, 0.25); relax(E, 3, 1, 0.55); relax(Kd, 1, 1, 0.55); relax(Ek, 1, 5, 0.3);
  for (let i = 0; i < N; i++) { const kr = key ? key.L[0] + key.L[1] + key.L[2] : 0, w = Ek[i] * kr; for (let k = 0; k < 3; k++) E[i * 3 + k] += Ei[i * C + k] + (key ? Ek[i] * key.L[k] : 0); K[i] = clamp((w + Kd[i]) / (E[i * 3] + E[i * 3 + 1] + E[i * 3 + 2] + 1e-6), 0, 1); if (apart) Fd[i] = clamp((Fd[i] + Ei[i * C + 3]) / (E[i * 3] + E[i * 3 + 1] + E[i * 3 + 2] + 1e-6), 0, 1); }
  lap(); return { t: tm.slice(1).map((v, i) => Math.round(v - tm[i])), E, K, VS, WI, F: apart ? Fd : null, patches: n, grid: nx * ny * nz, h };
}
