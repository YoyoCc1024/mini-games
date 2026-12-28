// 一塊石頭＝一個凸多面體。整座山都是石頭疊出來的，所以斜面、外傾、山洞、岩柱背面全是真的，每一面都摸得到。
import { rng, dot, cross, norm, sub, len } from './config.js';
export class Rock {
  // planes：[法線, 到中心的距離]，全部以 c 為原點
  constructor(c, planes, tag = 'rock', o = {}) {
    this.c = c; this.tag = tag; Object.assign(this, o); this.f = []; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    planes.forEach(([n, d], i) => {
      const a = Math.abs(n[1]) > .9 ? [1, 0, 0] : [0, 1, 0], s = norm(cross(a, n)), t = cross(n, s), B = 400;
      let P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [0, 1, 2].map(k => n[k] * d + s[k] * u * B + t[k] * v * B));
      for (let j = 0; j < planes.length && P.length; j++) {
        if (j === i) continue; const [m, e] = planes[j], out = [];
        for (let q = 0; q < P.length; q++) { const A = P[q], C = P[(q + 1) % P.length], da = dot(m, A) - e, dc = dot(m, C) - e; if (da <= 0) out.push(A); if (da < 0 !== dc < 0 && Math.abs(da - dc) > 1e-12) { const k = da / (da - dc); out.push([A[0] + (C[0] - A[0]) * k, A[1] + (C[1] - A[1]) * k, A[2] + (C[2] - A[2]) * k]); } }
        P = out;
      }
      const V = []; for (const p of P) { const q = [p[0] + c[0], p[1] + c[1], p[2] + c[2]]; if (!V.length || len(sub(q, V.at(-1))) > .004) V.push(q); } if (V.length > 2 && len(sub(V[0], V.at(-1))) < .004) V.pop();
      if (V.length < 3) return; let ar = [0, 0, 0]; for (let q = 1; q < V.length - 1; q++) { const x = cross(sub(V[q], V[0]), sub(V[q + 1], V[0])); ar = [ar[0] + x[0], ar[1] + x[1], ar[2] + x[2]]; } const area = len(ar) / 2; if (area < 1e-3) return;
      const E = V.map((v, q) => { const w = V[(q + 1) % V.length], g = sub(w, v), L = len(g), h = [g[0] / L, g[1] / L, g[2] / L], x = cross(h, n); return [...v, ...h, L, ...x]; });
      for (const v of V) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
      this.f.push({ n, d: dot(n, V[0]), v: V, e: E, area });
    });
    this.lo = lo; this.hi = hi;
  }
  // 離 (x,y,z) 最近的表面點。寫進 o：{d, x,y,z 表面點, nx,ny,nz 往外的方向, f}。在石頭裡面時 d 是負的
  closest(x, y, z, o) {
    let md = -1e9, mf = null; const F = this.f; for (let i = 0; i < F.length; i++) { const f = F[i], s = f.n[0] * x + f.n[1] * y + f.n[2] * z - f.d; f.s = s; if (s > md) { md = s; mf = f; } }
    if (md <= 0) { const n = mf.n; o.d = md; o.nx = n[0]; o.ny = n[1]; o.nz = n[2]; o.x = x - n[0] * md; o.y = y - n[1] * md; o.z = z - n[2] * md; o.f = mf; return o; }
    let bd = 1e18, bx = 0, by = 0, bz = 0, bf = null;
    for (let i = 0; i < F.length; i++) {
      const f = F[i], s = f.s; if (s <= 0 || s * s >= bd) continue; const n = f.n, px = x - n[0] * s, py = y - n[1] * s, pz = z - n[2] * s; let inside = true, eb = 1e18, ex = 0, ey = 0, ez = 0;
      for (const e of f.e) {
        const ax = px - e[0], ay = py - e[1], az = pz - e[2]; if (ax * e[7] + ay * e[8] + az * e[9] <= 0) continue; inside = false;
        let t = ax * e[3] + ay * e[4] + az * e[5]; t = t < 0 ? 0 : t > e[6] ? e[6] : t; const qx = e[0] + e[3] * t, qy = e[1] + e[4] * t, qz = e[2] + e[5] * t, dd = (px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2; if (dd < eb) { eb = dd; ex = qx; ey = qy; ez = qz; }
      }
      const D = inside ? s * s : s * s + eb; if (D < bd) { bd = D; bf = f; if (inside) { bx = px; by = py; bz = pz; } else { bx = ex; by = ey; bz = ez; } }
    }
    const d = Math.sqrt(bd) || 1e-6; o.d = d; o.x = bx; o.y = by; o.z = bz; o.nx = (x - bx) / d; o.ny = (y - by) / d; o.nz = (z - bz) / d; o.f = bf; return o;
  }
  // 射線打進來的地方。回傳 t（打不到是 -1），this.rf 是打到的面；起點在裡面時 t 是 0、rf 是 null
  ray(ox, oy, oz, dx, dy, dz, max) {
    let t0 = -1e9, t1 = max, hf = null; const F = this.f;
    for (let i = 0; i < F.length; i++) { const f = F[i], n = f.n, dn = n[0] * dx + n[1] * dy + n[2] * dz, s = n[0] * ox + n[1] * oy + n[2] * oz - f.d; if (dn > -1e-9 && dn < 1e-9) { if (s > 0) return -1; continue; } const t = -s / dn; if (dn < 0) { if (t > t0) { t0 = t; hf = f; } } else if (t < t1) t1 = t; if (t0 > t1) return -1; }
    if (t1 < 0) return -1; if (t0 < 0) { this.rf = null; return 0; } this.rf = hf; return t0;
  }
  solid(x, y, z, m = 0) { for (const f of this.f) if (f.n[0] * x + f.n[1] * y + f.n[2] * z - f.d > -m) return false; return true; }
}
const rotY = (n, a) => { const s = Math.sin(a), c = Math.cos(a); return [n[0] * c + n[2] * s, n[1], n[2] * c - n[0] * s]; };
/* 做一塊石頭。寬高深是完整尺寸，(x,y,z) 是底面中心。側面是 6～8 個大小不一的面，不是方盒子。
   o.yaw 轉向；o.lean 正面往外傾（正）或往裡斜（負），用每公尺高往外幾公尺，back/left/right 是另外三邊；o.taper 往上收窄；o.cut 上下緣削幾刀；o.top 頂面斜度；o.rough 每一面歪多少；o.box 越接近 1 越方 */
export function chunk(x, y, z, w, h, d, o = {}) {
  const r = rng(o.seed ?? Math.round((x * 73 + y * 179 + z * 283 + w * 37) * 10) + 9999), R = () => r() * 2 - 1, j = o.rough ?? .11, P = [], yaw = o.yaw || 0, push = (n, e) => P.push([rotY(norm(n), yaw), e]), tp = o.taper ?? .1, box = o.box ?? .5;
  const W = w / 2, D = d / 2, flat = (cx, sz) => box * (Math.abs(cx) * W + Math.abs(sz) * D) + (1 - box) * Math.hypot(cx * W, sz * D) * 1.08; // 這個方向上的半徑：方盒子和橢圓之間
  const ln = a => { const c = Math.cos(a), s = Math.sin(a), g = [[c, 0, o.right], [-c, 0, o.left], [s, 0, o.lean], [-s, 0, o.back]]; let v = 0, k = 0; for (const [q, , l] of g) if (q > 0) { v += q * q * (l ?? -tp); k += q * q; } return v / k; };
  const side = (a, k = 1) => { const cx = Math.cos(a), sz = Math.sin(a), m = norm([cx, -ln(a) + R() * j * .8, sz]); push(m, flat(cx, sz) * k * Math.hypot(m[0], m[2])); };
  if (o.box === 1) for (let i = 0; i < 4; i++) side(i * Math.PI / 2 + R() * j * .5); else { const n = o.sides ?? 6 + Math.floor(r() * 2.4), a0 = Math.PI / 2; side(a0 + R() * j * .6); for (let i = 1; i < n; i++) side(a0 + (i + R() * .3) / n * Math.PI * 2, .93 + r() * .13); }
  const T = o.top || [R() * .12, R() * .12]; push([T[0] + R() * j * .3, 1, T[1] + R() * j * .3], h / 2); push([R() * j * .4, -1, R() * j * .4], h / 2);
  const cut = o.cut ?? 4, up = o.keepTop ? 0 : Math.ceil(cut * .6); // 上下緣削掉的大斜面
  for (let i = 0; i < cut; i++) { const a = (i / Math.max(1, i < up ? up : cut - up) + r() * .8) * Math.PI * 2, top = i < up, e = top ? .55 + r() * 1.1 : -.5 - r() * .9, m = norm([Math.cos(a), e, Math.sin(a)]), l = Math.hypot(m[0], m[2]); push(m, (flat(m[0] / l, m[2] / l) * l + Math.abs(m[1]) * h / 2) * (top ? .8 + r() * .13 : .74 + r() * .16)); }
  for (const q of o.planes || []) push(q.slice(0, 3), q[3]);
  return new Rock([x, y + h / 2, z], P, o.tag || 'rock', { g: o.g, hard: o.hard });
}
