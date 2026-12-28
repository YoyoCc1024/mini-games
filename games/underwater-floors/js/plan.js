// How the building grows. Nothing here draws a room; it decides the large structure first.
//   storeys      -> slabs of rock, taller and wider apart the deeper they lie
//   great pieces -> vast halls, shafts, two-storey halls, long avenues, stair halls, small vertical shafts; they cut through storeys and claim their ground first
//   levels       -> each storey is broken into plateaus that share one water level
//   rooms        -> fill what is left. Every room presses against its neighbours until only a wall is between them
//   ways through -> chosen between pieces that really touch
// Everything is a pure function of position and seed, so a place forgotten and found again is the same place.
import { HALLS } from './halls.js';
import { hash, Rng, clamp, lerp, smooth, snap, TAU, clipPoly, polyArea, polyPlanes, polyDist, polyInset, polyBox, rectPoly, circlePoly, inCircle, rayPoly, hashStr } from './util.js';
import { designRoom, ROOMS } from './rooms.js';
import { designLink, designView, LINKS } from './links.js';
import { designDeep } from './deeps.js';
import { designOdd, colour } from './odds.js';
import { designGreat, sceneAt } from './great.js'; const SEEN = new Set(HALLS.flatMap(h => h.see.map(s => s[0]))); // whatever can be seen from where a first visit begins
import { Field } from './prims.js';

class Cache { // remembers the last n..2n things asked for: two generations, so that remembering costs nothing
  constructor(n) { this.a = new Map(); this.b = new Map(); this.n = n; }
  peek(k) { return this.a.get(k) ?? this.b.get(k); }
  put(k, v) { this.a.set(k, v); if (this.a.size > this.n) { this.b = this.a; this.a = new Map(); } return v; }
  get(k, f) { let v = this.a.get(k); if (v !== undefined) return v; v = this.b.get(k); return this.put(k, v !== undefined ? v : f()); }
}
const N3 = (a, i, j) => (a * 131072 + i + 65536) * 131072 + j + 65536; // three small whole numbers as one
const o_ = e => e.o, BEGIN = new Set(HALLS.map(h => h.see[0][0])); // the halls a first visit begins in are never touched
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Plan {
  constructor(seed = 71) { this.seed = seed | 0; this.name = 'gen'; this.c = {}; for (const [k, n] of [['cell', 3000], ['macro', 9000], ['tile', 900], ['poly', 800], ['room', 800], ['wish', 1600], ['links', 800], ['type', 2000], ['kind', 2000], ['edge', 2000], ['space', 600], ['near', 40], ['view', 300], ['deep', 300], ['odd', 1500], ['ducks', 1500], ['stock', 40]]) this.c[k] = new Cache(n); this.bases = new Map([[0, 0]]); }
  // ---- storeys ----
  H(k) { return snap(14.4 + 10 * smooth(0, 9, k), 0.2); }
  L(k) { return 30 + 15 * smooth(0, 10, k); }
  base(k) { let v = this.bases.get(k); if (v !== undefined) return v; v = k > 0 ? this.base(k - 1) - this.H(k) : this.base(k + 1) + this.H(k + 1); this.bases.set(k, v); return v; }
  storey(y) { let k = 0; while (y < this.base(k)) k++; while (y >= this.base(k) + this.H(k)) k--; return k; }
  // ---- plateaus: one water level each ----
  plateau(k, x, z) {
    const P = this.L(k) * 2.5, i0 = Math.floor(x / P), j0 = Math.floor(z / P); let b = 1e18, r = 0, id = 0; for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) { const h = hash(this.seed, 11, k, i, j), px = (i + 0.15 + 0.7 * ((h & 1023) / 1023)) * P, pz = (j + 0.15 + 0.7 * ((h >>> 10 & 1023) / 1023)) * P, d = (px - x) ** 2 + (pz - z) ** 2; if (d < b) { b = d; r = h; id = h; } }
    const g = new Rng(hash(r, 5)); const step = [0, 0.8, 1.6, 2.4][g.i(0, 3)] * (this.H(k) > 18 ? 1.5 : 1); const ty = hash(this.seed, 12, k); return { W: snap(this.base(k) + 4.6 + step, 0.2), yaw: (ty & 1023) / 1023 * TAU / 4 + (g.chance(0.3) ? g.pick([TAU / 8, 0.3, -0.42, TAU / 12]) : 0), theme: g.weighted([['aqua', 46], ['white', 16], ['pink', 15], ['yellow', 14], ['deep', 3 + Math.max(0, k) * 1.5]]), id };
  }

  // ---- great pieces, strongest first ----
  static KINDS = [
    { t: 'vast', far: 86, S: 9.5, dk: 3, span: 1, p: 0.62 }, { t: 'shaft', far: 9, S: 3.7, dk: 4, span: 3, p: 0.85 }, { t: 'tall', far: 23, S: 4.3, dk: 2, span: 2, p: 0.75 },
    { t: 'avenue', far: 45, S: 3.9, dk: 1, span: 1, p: 0.72 }, { t: 'stairs', far: 14.5, S: 2.7, dk: 1, span: 2, p: 0.66 }, { t: 'mini', far: 4.6, S: 1.65, dk: 1, span: 2, p: 0.72 }];
  macroAt(q, i, j, m) { const c = this.cand(q, i, j, m); return c && this.alive(c) ? c : null; }
  alive(M) { // stronger pieces were there first
    if (M.ok === undefined) { M.ok = true; for (let a = 0; a < M.q && M.ok; a++) for (const o of this.macros(a, M.x, M.z, M.R + 6, M.ks[0], M.ks[M.ks.length - 1])) if (this.touch(M, o, M.kind === 'mini' ? 1.6 : 2.4)) { M.ok = false; break; } } return M.ok;
  }
  // the candidate of kind q in its own lattice, or null. First only where it would stand; most are too far away to matter
  hint(q, i, j, m) {
    return this.c.macro.get(N3(q * 256 + m + 128, i, j), () => {
      const K = Plan.KINDS[q], h = hash(this.seed, 100 + q, i, j, m), g = new Rng(h); let k0 = m * K.dk; if (K.dk > K.span) k0 += g.i(0, K.dk - K.span); if (!g.chance(K.t === 'vast' ? K.p * smooth(-1, 6, k0) + 0.12 : K.p)) return null;
      const S = this.L(k0) * K.S, x = (i + 0.5 + g.f(-0.32, 0.32) + (m & 1) * 0.5) * S, z = (j + 0.5 + g.f(-0.32, 0.32) + ((m * 0.37 % 1 + 1) % 1)) * S; return { h, g, k0, x, z, i, j, m, q, far: K.far * (1 + 0.55 * smooth(0, 10, k0)), M: undefined };
    });
  }
  cand(q, i, j, m) { const c = this.hint(q, i, j, m); return c && (c.M ??= this.draw(c)); }
  draw(c) {
      const { h, g, k0, x, z, i, j, m, q } = c, K = Plan.KINDS[q]; const span = K.t === 'shaft' ? g.i(2, 4) : K.span, ks = []; for (let a = 0; a < span; a++) ks.push(k0 + a); // k0 is the top storey
      const top = this.plateau(k0, x, z), kb = ks[ks.length - 1], bot = this.plateau(kb, x, z), big = 1 + 0.55 * smooth(0, 10, k0); let foot, r = 0, hu, hv, yaw = top.yaw + (g.chance(0.5) ? TAU / 4 : 0), v = 0;
      if (K.t === 'vast') { hu = g.f(42, 66) * big; hv = g.f(34, 54) * big; yaw += g.f(-0.15, 0.15); foot = clipPoly(clipPoly(rectPoly(x, z, hu, hv, yaw), Math.cos(yaw + 0.7), Math.sin(yaw + 0.7), Math.cos(yaw + 0.7) * x + Math.sin(yaw + 0.7) * z + hu * 0.98), Math.cos(yaw + 3.6), Math.sin(yaw + 3.6), Math.cos(yaw + 3.6) * x + Math.sin(yaw + 3.6) * z + hu * 0.92); }
      else if (K.t === 'shaft') { r = g.f(5.4, 8.6) * big; foot = circlePoly(x, z, r, 20); }
      else if (K.t === 'tall') { v = g.i(0, 3); if (v === 1) { r = g.f(10, 15) * big; foot = circlePoly(x, z, r, 22); } else { hu = g.f(11, 18) * big; hv = g.f(8, 12) * big; foot = rectPoly(x, z, hu, hv, yaw); } }
      else if (K.t === 'avenue') { hu = g.f(20, 42) * big; hv = g.f(2.6, 4.6) * Math.sqrt(big); if (g.chance(0.34)) yaw += g.f(0.35, 1.2); foot = rectPoly(x, z, hu, hv, yaw); }
      else if (K.t === 'stairs') { v = g.i(0, 2); hu = g.f(8.6, 11.5) * Math.sqrt(big); hv = g.f(3.4, 5.2); if (v === 1) { hv = g.f(5.2, 7); } if (g.chance(0.3)) yaw += g.f(0.3, 1.2); foot = rectPoly(x, z, hu, hv, yaw); }
      else { v = g.weighted([['spiral', 30], ['drop', 22], ['ladder', 20], ['chute', 28]]); r = v === 'chute' ? g.f(3.5, 4.4) : v === 'spiral' ? g.f(1.9, 3.0) : v === 'drop' ? g.f(1.5, 2.5) : g.f(0.9, 1.5); foot = circlePoly(x, z, r, 14); }
      const M = { id: `m,${q},${i},${j},${m}`, ord: N3(q * 256 + m + 128, i, j), macro: true, kind: K.t, q, v, h, x, z, r, hu, hv, yaw, foot, planes: polyPlanes(foot), ks, k: k0, big }; M.R = Math.max(...foot.map(p => Math.hypot(p[0] - x, p[1] - z)));
      M.lv = ks.map(a => this.plateau(a, x, z)); return M;
  }
  touch(a, b, m) { if (Math.hypot(a.x - b.x, a.z - b.z) > a.R + b.R + m) return false; for (const [p, q] of [[a, b], [b, a]]) for (const pl of p.planes) if (q.foot.every(v => pl[0] * v[0] + pl[1] * v[1] - pl[2] > m)) return false; return true; }
  macros(q, x, z, r, ka, kb) { // living great pieces of one kind near a point, in storeys ka..kb
    const K = Plan.KINDS[q], out = [], sp = K.t === 'shaft' ? 4 : K.span, m0 = Math.floor((ka - sp + 1 - Math.max(0, K.dk - K.span)) / K.dk), m1 = Math.floor(kb / K.dk); for (let m = m0; m <= m1; m++) {
      const S = this.L(m * K.dk) * K.S, S2 = this.L(m * K.dk + K.dk) * K.S, reach = r + (K.t === 'vast' ? 104 : K.t === 'avenue' ? 66 : K.t === 'tall' ? 32 : 18); const i0 = Math.floor((x - reach) / (x - reach > 0 ? S2 : S) - 1.35), i1 = Math.ceil((x + reach) / (x + reach > 0 ? S : S2)), j0 = Math.floor((z - reach) / (z - reach > 0 ? S2 : S) - 1.35 - 0.9), j1 = Math.ceil((z + reach) / (z + reach > 0 ? S : S2));
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const c = this.hint(q, i, j, m); if (!c || c.k0 > kb || c.k0 + sp - 1 < ka || Math.hypot(c.x - x, c.z - z) >= c.far + r) continue; const M = c.M ??= this.draw(c); if (M.ks[0] <= kb && M.ks[M.ks.length - 1] >= ka && Math.hypot(M.x - x, M.z - z) < M.R + r && this.alive(M)) out.push(M); } } return out;
  }
  allMacros(x, z, r, k) { // all of them near a point, looked up by tiles of ground
    const T = 32, i0 = Math.floor((x - r) / T), i1 = Math.floor((x + r) / T), j0 = Math.floor((z - r) / T), j1 = Math.floor((z + r) / T), o = []; for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) for (const M of this.c.tile.get(N3(k + 128, i, j), () => { const l = [], cx = (i + 0.5) * T, cz = (j + 0.5) * T; for (let q = 0; q < Plan.KINDS.length; q++) l.push(...this.macros(q, cx, cz, T * 0.7072, k, k)); return l; })) if (Math.hypot(M.x - x, M.z - z) < M.R + r && !o.includes(M)) o.push(M); return o.sort((a, b) => a.ord - b.ord);
  }

  // ---- rooms: seeds first, then the ground each one can hold ----
  seeds(k, i, j) {
    return this.c.cell.get(N3(k + 128, i, j), () => {
      const L = this.L(k), g = new Rng(hash(this.seed, 20, k, i, j)), a = (hash(this.seed, 21, k) & 1023) / 1023 * TAU / 4, out = [], n = g.weighted([[1, 50], [2, 21], [3, 9], [5, 7], [0, 13]]); const sk = (hash(this.seed, 22, k, j) & 255) / 255; for (let e = 0; e < n; e++) { const w = n === 1 ? g.f(9, 17) : n === 5 ? g.f(3, 6) : g.f(4, 11), u = (i + sk + 0.5 + g.f(-0.42, 0.42)) * L, v = (j + 0.5 + g.f(-0.42, 0.42)) * L; out.push({ id: `r,${k},${i},${j},${e}`, k, x: u * Math.cos(a) - v * Math.sin(a), z: u * Math.sin(a) + v * Math.cos(a), w, h: hash(this.seed, 23, hash(k, i, j), e) }); }
      return out.filter(s => !this.allMacros(s.x, s.z, 5, k).some(M => polyDist(M.planes, s.x, s.z) < 3.2));
    });
  }
  seedsNear(k, x, z, r) { const L = this.L(k), a = (hash(this.seed, 21, k) & 1023) / 1023 * TAU / 4, u = x * Math.cos(a) + z * Math.sin(a), v = z * Math.cos(a) - x * Math.sin(a), o = []; for (let j = Math.floor((v - r) / L - 0.5); j <= Math.floor((v + r) / L + 0.5); j++) for (let i = Math.floor((u - r) / L - 1.5); i <= Math.floor((u + r) / L + 0.5); i++) for (const s of this.seeds(k, i, j)) if (Math.hypot(s.x - x, s.z - z) < r) o.push(s); return o; }
  seed_(id) { const [, k, i, j, e] = id.split(',').map(Number); return this.seeds(k, i, j).find(s => s.id === `r,${k},${i},${j},${e}`); }
  ground(s) { // the convex piece of plan this seed can claim, each edge knowing its neighbour
    return this.c.poly.get(s.id, () => {
      const L = this.L(s.k), P0 = this.plateau(s.k, s.x, s.z); let p = rectPoly(s.x, s.z, L * 0.95, L * 0.95, 0.3); const wall = 0.42; for (const o of this.seedsNear(s.k, s.x, s.z, L * 2.3)) { if (o.id === s.id) continue; const dx = o.x - s.x, dz = o.z - s.z, d = Math.hypot(dx, dz), P1 = this.plateau(s.k, o.x, o.z), nx = dx / d, nz = dz / d, t = (d * d + s.w * s.w - o.w * o.w) / (2 * d), gap = wall + Math.abs(P1.W - P0.W) * 0.92; p = clipPoly(p, nx, nz, nx * s.x + nz * s.z + clamp(t, d * 0.2, d * 0.8) - gap, o.id); if (p.length < 3) return null; }
      for (const M of this.allMacros(s.x, s.z, L * 1.4, s.k)) { let b = -1e9, k = 0; M.planes.forEach((q, i) => { const e = q[0] * s.x + q[1] * s.z - q[2]; if (e > b) { b = e; k = i; } }); const n = M.r ? [(M.x - s.x), (M.z - s.z)] : null; let nx, nz, e; if (n) { const d = Math.hypot(...n); nx = n[0] / d; nz = n[1] / d; e = nx * M.x + nz * M.z - M.r; } else { const q = M.planes[k]; nx = -q[0]; nz = -q[1]; e = -q[2]; } const lv = M.lv[M.ks.indexOf(s.k)]; const gap = 0.75 + Math.abs(lv.W - P0.W) * 1.85; p = clipPoly(p, nx, nz, e - gap, M.id); if (p.length < 3) return null; }
      const pl = polyPlanes(p), c = inCircle(pl, s.x, s.z); if (c[2] < 2.0 || polyArea(p) < 18) return null; return { p, pl, c, P: P0 };
    });
  }
  // ---- what a room is ----
  wish(id) { // the ground it holds, and what it would like to be if nobody else were there
    return this.c.wish.get(id, () => {
      const s = this.seed_(id); if (!s) return null; const g0 = this.ground(s); if (!g0) return null; const g = new Rng(s.h), k = s.k, P = g0.P, yc = [P.yaw]; let lo = 0, le = 0; g0.pl.forEach((q, i) => { if (q[3] > lo) { lo = q[3]; le = i; } }); yc.push(Math.atan2(g0.pl[le][1], g0.pl[le][0])); // squared to the plateau, or to its longest wall
      const fit = yaw => { const c = Math.cos(yaw), t = Math.sin(yaw), e = [1, 1, 1, 1]; const [x, z] = g0.c; for (let step = 1.6; step > 0.15; step *= 0.5) for (let go = true; go;) { go = false; for (let a = 0; a < 4; a++) { const f = e.slice(); f[a] += step; if (f[a] > 26) continue; const ok = [[f[0], f[1]], [-f[2], f[1]], [-f[2], -f[3]], [f[0], -f[3]]].every(([u, v]) => polyDist(g0.pl, x + c * u - t * v, z + t * u + c * v) < 0); if (ok) { e[a] = f[a]; go = true; } } } const u = (e[0] - e[2]) / 2, v = (e[1] - e[3]) / 2; let hu = Math.floor((e[0] + e[2]) / 2 / 0.2) * 0.2, hv = Math.floor((e[1] + e[3]) / 2 / 0.2) * 0.2, yw = yaw; if (hv > hu) { [hu, hv] = [hv, hu]; yw += TAU / 4; } return { x: x + c * u - t * v, z: z + t * u + c * v, hu, hv, yaw: yw, A: hu * hv * 4 }; };
      const fits = yc.map(fit).sort((a, b) => b.A - a.A), rect = fits[0], area = polyArea(g0.p), q = { r: g0.c[2], rect, area, k, h: this.H(k) }, T = ROOMS.pick(g, q); return { s, g0, fits, area, q, T, hall: this.seed === 71 && BEGIN.has(id) };
    });
  }
  kindFor(id, w) { // never the same kind of place twice in a row: of two that open into each other and want to be the same, one thinks again. The halls a visit begins in never have to
    if (w.hall) return w.T; const t = w.T.t, near = this.ways(id).filter(o => o[0] === 'r').map(o => [o, this.wish(o)]).filter(e => e[1]); if (!near.some(([o, n]) => n.T.t === t && (n.hall || n.s.h < w.s.h || (n.s.h === w.s.h && o < id)))) return w.T;
    const no = new Set(near.map(e => e[1].T.t)), far = new Set(near.flatMap(([o]) => this.ways(o)).filter(o => o[0] === 'r' && o !== id).map(o => this.wish(o)?.T.t)); return ROOMS.pick(new Rng(hash(w.s.h, 171)), w.q, no.add(t), far) ?? w.T;
  }
  room(id) {
    return this.c.room.get(id, () => {
      const w = this.wish(id); if (!w) return null; const { s, g0, fits, area } = w, rect = fits[0], P = g0.P, k = s.k, T = this.kindFor(id, w), shape = T.shape; let foot, x, z, yaw, r = 0, hu = 0, hv = 0;
      if (shape === 'rect') { ({ x, z, yaw, hu, hv } = rect); if (T.max) { hu = Math.min(hu, T.max[0]); hv = Math.min(hv, T.max[1]); } foot = rectPoly(x, z, hu, hv, yaw); } else if (shape === 'round') { [x, z, r] = g0.c; r = Math.min(r, T.max?.[0] ?? 99); yaw = P.yaw; foot = circlePoly(x, z, r, 36); } else { foot = g0.p.map(q => [q[0], q[1]]); [x, z] = [g0.c[0], g0.c[1]]; yaw = fits[0].yaw; r = 0; hu = rect.hu; hv = rect.hv; }
      if (shape === 'rect') { // sit on the tile grid that everything at this angle shares
        const c = Math.cos(yaw), t = Math.sin(yaw), u = snap(x * c + z * t, 0.2), v = snap(z * c - x * t, 0.2); x = u * c - v * t; z = u * t + v * c; foot = rectPoly(x, z, hu, hv, yaw); }
      const own = hash(s.h, 172), other = ['white', 'aqua', 'pink', 'yellow'].filter(t => t !== P.theme), theme = !w.hall && (own & 255) < 56 ? other[(own >>> 8) % other.length] : P.theme; // the same height mostly means the same tiles, but not so that one could rely on it
      return { id, k, h: s.h, x, z, yaw, r, hu, hv, foot, planes: polyPlanes(foot), P, W: P.W, theme, type: T.t, T, walk: T.walk, ground: g0, inr: g0.c[2], area, shape, rect, top: this.base(k) + this.H(k) - 0.9, bot: this.base(k) + 0.7 };
    });
  }
  piece(id) { return id[0] === 'r' ? this.room(id) : this.macroAt(...id.split(',').slice(1).map(Number)); }

  // ---- who touches whom, and which touches become ways through ----
  contacts(id) { // [{o, a, b, n, len}] in the plan of one storey
    const R = this.wish(id); if (!R) return []; if (R.ct) return R.ct; const p = R.g0.p, out = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], o = a[2]; if (o === undefined || o === null) continue; const len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 1.9) continue; const nx = (b[1] - a[1]) / len, nz = -(b[0] - a[0]) / len; if (o[0] === 'r') { const Q = this.wish(o); if (!Q || !Q.g0.p.some(q => q[2] === id)) continue; } else { const M = this.piece(o); if (!M) continue; } out.push({ o, a, b, n: [nx, nz], len }); }
    return R.ct = out;
  }
  score(a, b) { return hash(hashStr(a) ^ hashStr(b), this.seed, 40); }
  wants(id) { // the ways a room insists on
    const R = this.wish(id); if (!R) return []; if (R.wt) return R.wt; const c = this.contacts(id).map(e => e.o).sort((a, b) => this.score(id, a) - this.score(id, b)); return R.wt = c.slice(0, (R.s.h >>> 7 & 255) < 90 ? 3 : 2);
  }
  macroRooms(M, k) { // rooms that share a wall with a great piece on storey k
    const key = 'mr' + k; if (M[key]) return M[key]; const out = []; for (const s of this.seedsNear(k, M.x, M.z, M.R + this.L(k) * 1.25)) if (this.contacts(s.id).some(e => e.o === M.id)) out.push(s.id); return M[key] = out.sort((a, b) => this.score(M.id, a) - this.score(M.id, b));
  }
  macroWants(M, k) { const n = { vast: 9, shaft: 2, tall: 3, avenue: 6, stairs: 2, mini: 1 + (M.h >>> (k & 7) & 1) }[M.kind]; return this.macroRooms(M, k).slice(0, n); }
  ways(id) { // every way out of a room: neighbours' ids
    return this.c.links.get(id, () => {
      const R = this.wish(id); if (!R) return []; const W = this.wants(id), out = []; for (const e of this.contacts(id)) { const mine = W.includes(e.o), theirs = e.o[0] === 'r' ? this.wants(e.o).includes(id) : this.macroWants(this.piece(e.o), R.s.k).includes(id); if (mine || theirs) out.push([e.o, mine ? 0 : 1]); }
      out.sort((a, b) => a[1] - b[1] || this.score(id, a[0]) - this.score(id, b[0])); return out.map(e => e[0]);
    });
  }
  linked0(a, b) { // both ends must keep it among their first five
    if (a[0] === 'm') { const t = a; a = b; b = t; } const A = this.ways(a).indexOf(b); if (A < 0 || A > 4) return false; if (b[0] === 'r') { const B = this.ways(b).indexOf(a); if (B < 0 || B > 4) return false; } return !!this.edge(this.lid(a, b));
  }
  mends(id) { // a room left with fewer than two ways asks a quiet neighbour for one more; a great piece never leaves a storey unopened
    const P = this.piece(id); if (!P) return []; if (P.md) return P.md; const o = P.md = []; if (P.macro) { for (const k of P.ks) { const c = this.macroRooms(P, k); if (!c.some(r => this.linked0(r, id))) { const r = c.find(r => this.edge(this.lid(r, id))); if (r) o.push(r); } } return o; }
    const c = this.contacts(id).map(e => e.o), have = c.filter(x => this.linked0(id, x)); let need = 2 - have.length; if (need > 0) for (const x of c.filter(x => !have.includes(x) && this.edge(this.lid(id, x))).map(x => [x, x[0] === 'r' ? this.contacts(x).filter(e => this.linked0(x, e.o)).length : 2]).sort((u, v) => u[1] - v[1])) { if (need-- <= 0) break; o.push(x[0]); } return o;
  }
  linked(a, b) { return this.linked0(a, b) || this.mends(a).includes(b) || this.mends(b).includes(a); }
  linksOf(id) { // ids of the connections of a piece
    const P = this.piece(id); if (!P) return []; if (P.lk) return P.lk; const o = []; if (!P.macro) { for (const e of this.contacts(id)) if (this.linked(id, e.o)) o.push(this.lid(id, e.o)); } else for (const k of P.ks) for (const r of this.macroRooms(P, k)) if (this.linked(r, id)) o.push(this.lid(r, id, k)); return P.lk = o;
  }
  // some neighbours that no way leads to can at least be seen
  view(id) { return this.c.view.get(id, () => { const E = this.edge('l' + id.slice(1)); if (!E || (hash(E.h, 82) & 255) > 215) return null; const S = designView(this, E, this.space(E.a), this.space(E.b)); if (!S) return null; S.id = id; S.links = [E.a, E.b]; return S.finish(); }); }
  viewsOf(id) { const P = this.piece(id); if (!P) return []; if (P.vw) return P.vw; const o = [], c = P.macro ? P.ks.flatMap(k => this.macroRooms(P, k)) : this.contacts(id).map(e => e.o); for (const q of c) { if (P.macro ? this.linked(q, id) : this.linked(id, q)) continue; const w = 'w' + this.lid(id, q).slice(1); if (this.view(w)) o.push(w); } return P.vw = o; }
  lid(a, b) { return a < b ? `l|${a}|${b}` : `l|${b}|${a}`; }

  // ---- a way through: where it meets both walls, and what kind it is ----
  edge(lid) {
    return this.c.edge.get(lid, () => {
      let [, a, b] = lid.split('|'); if (a[0] === 'm') [a, b] = [b, a]; const A = this.room(a), B = this.piece(b), k = A.k, h = this.score(a, b), g = new Rng(hash(h, 7)), e = this.contacts(a).find(q => q.o === b); if (!e || !B) return null; const lvB = B.macro ? B.lv[B.ks.indexOf(k)] : B.P; const Wb = B.macro ? this.macroLevel(B, k) : B.W;
      const pick = (F, x, z, dx, dz) => { // walk from the shared wall to the real wall of a room
        const s = polyDist(F, x, z); if (s < 0) { const [t, i] = rayPoly(F, x, z, -dx, -dz); return [x - dx * -0, z, i, 0]; } let bt = 1e9, bi = -1; for (let i = 0; i < F.length; i++) { const q = F[i], v = q[0] * dx + q[1] * dz; if (v >= -0.05) continue; const t = (q[2] - q[0] * x - q[1] * z) / v; if (t < 0 || t > bt) continue; const X = x + dx * t, Z = z + dz * t; if (polyDist(F, X, Z) < 0.02) { bt = t; bi = i; } } return bi < 0 ? null : [x + dx * bt, z + dz * bt, bi, bt]; };
      const ux = (e.b[0] - e.a[0]) / e.len, uz = (e.b[1] - e.a[1]) / e.len; let s0 = 0, s1 = e.len; for (const F of [A, B]) { let lo = 1e9, hi = -1e9; for (const q of F.foot) { const v = (q[0] - e.a[0]) * ux + (q[1] - e.a[1]) * uz; lo = Math.min(lo, v); hi = Math.max(hi, v); } if (Math.min(hi, s1) - Math.max(lo, s0) > 0.6) { s0 = Math.max(s0, lo + 0.1); s1 = Math.min(s1, hi - 0.1); } } // look only where both pieces really face this wall
      let best = null; const N = 11; for (let i = 0; i < N; i++) { const t = (s0 + (s1 - s0) * (i + 0.5) / N) / e.len, x = e.a[0] + (e.b[0] - e.a[0]) * t, z = e.a[1] + (e.b[1] - e.a[1]) * t, pa = pick(A.planes, x, z, -e.n[0], -e.n[1]), pb = pick(B.planes, x, z, e.n[0], e.n[1]); if (!pa || !pb) continue; const na = A.planes[pa[2]], nb = B.planes[pb[2]]; const corner = (F, q) => { let m = 9; F.planes.forEach((p, j) => { if (j !== q[2] && !F.r) m = Math.min(m, Math.abs(p[0] * q[0] + p[1] * q[1] - p[2])); }); return m; }; const ca = corner(A, pa), cb = corner(B, pb), gap = pa[3] + pb[3], al = na[0] * e.n[0] + na[1] * e.n[1], be = -(nb[0] * e.n[0] + nb[1] * e.n[1]); const cost = gap * 0.5 + (1 - al) * 5 + (1 - be) * 5 + Math.max(0, 1.5 - ca) * 5 + Math.max(0, 1.5 - cb) * 5 + g.next() * 3.4; if (!best || cost < best.cost) best = { cost, pa, pb, na, nb, ca, cb, gap }; }
      if (!best) { // they never stand face to face: look for a slanting line from one to the other that leaves through their common wall
        const F = A.foot, m = F.length; for (let i = 0; i < m; i++) { const a = F[i], c = F[(i + 1) % m], L = Math.hypot(c[0] - a[0], c[1] - a[1]), q = A.planes.reduce((u, w) => (Math.abs(w[0] * (a[0] + c[0]) / 2 + w[1] * (a[1] + c[1]) / 2 - w[2]) < Math.abs(u[0] * (a[0] + c[0]) / 2 + u[1] * (a[1] + c[1]) / 2 - u[2]) ? w : u)); for (const t of A.r ? [0.5] : [0.14, 0.3, 0.5, 0.7, 0.86]) {
          const x = lerp(a[0], c[0], t), z = lerp(a[1], c[1], t), l0 = Math.hypot(x - B.x, z - B.z), dx = (x - B.x) / l0, dz = (z - B.z) / l0, [r, j] = rayPoly(B.planes, B.x, B.z, dx, dz), X = B.x + dx * r, Z = B.z + dz * r, g0 = l0 - r, al = -(q[0] * dx + q[1] * dz), be = B.planes[j][0] * dx + B.planes[j][1] * dz; if (g0 < 0.5 || g0 > 18 || al < 0.55 || be < 0.55) continue; const [w, k] = rayPoly(A.ground.pl, x, z, -dx, -dz); if (A.ground.p[k]?.[2] !== o_(e)) continue; const ca = A.r ? 9 : Math.min(t, 1 - t) * L; if (ca < 0.75) continue; const cost = g0 * 0.5 + (1 - al) * 6 + (1 - be) * 6 + Math.max(0, 1.5 - ca) * 5 + g.next() * 2; if (!best || cost < best.cost) best = { cost, pa: [x, z], pb: [X, Z], na: q, nb: B.planes[j], ca, cb: B.r ? 9 : 1.6 }; void w; } } }
      if (!best) return null; const { pa, pb, na, nb } = best; const ya = A.W + A.walk, yb = B.macro ? Wb + (B.kind === 'vast' ? -0.18 : 0.2) : B.W + B.walk;
      return { id: lid, a, b, A, B, k, h, pa: [pa[0], pa[1]], pb: [pb[0], pb[1]], na: [na[0], na[1]], nb: [nb[0], nb[1]], n: e.n, room: Math.min(best.ca, best.cb), gap: Math.hypot(pa[0] - pb[0], pa[1] - pb[1]), len: e.len, ya, yb, dy: yb - ya, Wa: A.W, Wb, top: this.base(k) + this.H(k) - 0.9, bot: this.base(k) + 0.7, theme: (h & 3) ? A.theme : B.theme ?? lvB.theme };
    });
  }
  macroLevel(M, k) { return M.lv[M.ks.indexOf(k)].W; }
  // Neighbouring ways never share a kind: a proper edge colouring, settled in order of rank so that it stays local.
  // a hall somebody may wake up in. These are finished: nothing is ever added to them or changed in them
  first(id) { if (id[0] !== 'r') return false; const R = this.room(id); return !!R && R.k === 0 && R.area > 260 && ['columns', 'lanes', 'terraces'].includes(R.type) && this.linksOf(id).length >= 3; }
  kind(lid) { // some stairs down to deep water are slides instead
    return this.c.kind.get(lid, () => { const t = this.kind0(lid); if (!this.slips(lid, t)) return t; const E = this.edge(lid); for (const p of [E.a, E.b]) for (const o of this.linksOf(p)) if (o !== lid) { const k = this.kind0(o); if (k === 'chute' || (this.slips(o, k) && this.edge(o).h < E.h)) return t; } return 'chute'; });
  }
  slips(lid, t) { if (!['stair', 'climb', 'ramp', 'grand'].includes(t)) return false; const E = this.edge(lid); if (!E || Math.abs(E.dy) < 1.4 || E.gap < 3 || E.room < 0.95 || (hash(E.h, 58) & 255) > 170 || this.first(E.a) || this.first(E.b) || this.subtle(lid)) return false; const low = E.dy > 0 ? E.A : E.B; return low.macro ? low.kind === 'shaft' || low.kind === 'tall' || (low.kind === 'mini' && low.v === 'chute') : ['lanes', 'ring', 'cistern', 'dry'].includes(low.type); }
  kind0(lid) {
    return this.c.type.get(lid, () => {
      const E = this.edge(lid); if (!E) return 'none'; const used = new Set(); for (const p of [E.a, E.b]) for (const o of this.linksOf(p)) if (o !== lid) { const F = this.edge(o); if (F && (F.h < E.h || (F.h === E.h && o < lid))) used.add(this.kind0(o)); }
      const sub = this.subtle(lid); const g = new Rng(hash(E.h, 9)), can = LINKS.options(E, sub).map(([t, w]) => [t, Math.pow(g.next(), 1 / w)]).sort((x, y) => y[1] - x[1]); const f = can.find(c => !used.has(c[0])); if (f) return f[0]; const spare = Math.abs(E.dy) < 0.75 ? ['passage', 'arch', 'door', 'slit', 'ramp', 'colon'] : ['stair', 'climb', 'ramp', 'passage', 'slit', 'door']; return spare.find(t => !used.has(t)) ?? can[0][0];
    });
  }
  subtle(lid) { const [, a, b] = lid.split('|'); for (const p of [a, b]) if (p[0] === 'r') { const l = this.linksOf(p); let m = null, mh = -1; for (const o of l) { const h = hash(hashStr(o), 77); if (h > mh) { mh = h; m = o; } } if (m === lid) return true; } return false; }
  glow(lid) { // how bright a way is. Independent of its size and kind; only two equal ones in a row are avoided
    const E = this.edge(lid); const g = new Rng(hash(E.h, 13)); return g.weighted([[0, 29], [1, 17], [2, 14], [3, 13], [4, 27]]);
  }

  // ---- finished spaces ----
  space(id) { if (id[0] === 'w') return this.view(id); if (id[0] === 'u') return this.deep(id); if (id[0] === 'o') return this.odd(id); return this.c.space.get(id, () => { if (id[0] === 'l') { const E = this.edge(id), S = designLink(this, E, this.kind(id), this.glow(id), this.subtle(id)); S.id = id; S.links = [E.a, E.b]; S.ducks = []; return S.finish(); } const P = this.piece(id), S = designRoom(this, P); S.id = id; S.links = this.linksOf(id); if (P.type !== 'ducks') { S.ducks = []; S.builders = S.builders.filter(f => !f.mark); } return S.finish(); }); }
  portsOf(id) { return this.linksOf(id).map(l => { const E = this.edge(l); if (!E) return null; const at = E.a === id, p = at ? E.pa : E.pb, o = at ? E.pb : E.pa, n = at ? E.na : E.nb, t = this.kind(l), d = LINKS.size(t, E); return { lid: l, x: p[0], z: p[1], fx: o[0], fz: o[1], nx: -n[0], nz: -n[1], y: at ? E.ya : E.yb, w: d.w, h: d.h, kind: t, k: E.k, glow: this.glow(l), subtle: this.subtle(l), under: t === 'under' }; }).filter(Boolean); }
  *warm(x, y, z) { // think a few rooms ahead in small bites, so that arriving there never costs a pause
    for (const k of new Set([y, y - 9, y + 9].map(v => this.storey(v)))) { for (const s of this.seedsNear(k, x, z, 44)) { const R = this.room(s.id); yield; if (!R) continue; const l = this.linksOf(s.id); yield; for (const o of l) { this.space(o); yield; } this.space(s.id); yield; const c = this.contacts(s.id); for (const e of c) if (!this.linked(s.id, e.o)) { this.view('w' + this.lid(s.id, e.o).slice(1)); yield; } this.viewsOf(s.id); yield; this.deepsOf(s.id); yield; } for (const M of this.allMacros(x, z, 24, k)) { this.space(M.id); yield; this.viewsOf(M.id); yield; } }
  }
  bounds(id) { // roughly where a piece is, without drawing it
    if (id[0] === 'u') return this.deep(id).box; const m = this.c.space.peek(id) ?? (id[0] === 'w' ? this.c.view.peek(id) : null); if (m) return m.box; if (id[0] === 'l' || id[0] === 'w') { const E = this.edge('l' + id.slice(1)), w = 2.2; return [Math.min(E.pa[0], E.pb[0]) - w, Math.min(E.ya, E.yb) - 1, Math.min(E.pa[1], E.pb[1]) - w, Math.max(E.pa[0], E.pb[0]) + w, Math.max(E.ya, E.yb) + 3, Math.max(E.pa[1], E.pb[1]) + w]; }
    const P = this.piece(id), f = P.fb ??= polyBox(P.foot); return P.macro ? [f[0], this.base(P.ks[P.ks.length - 1]) + 1, f[1], f[2], this.base(P.ks[0]) + this.H(P.ks[0]) - 1, f[3]] : [f[0], P.W - 3, f[1], f[2], P.W + 5, f[3]];
  }
  nexts(id, look) { if (id[0] === 'u') return this.deep(id).links; if (id[0] === 'l' || id[0] === 'w') { const E = this.edge('l' + id.slice(1)); return look && id[0] === 'l' ? [E.a, E.b, ...this.deepsOf(id)] : [E.a, E.b]; } return look ? [...this.linksOf(id), ...this.viewsOf(id), ...this.deepsOf(id)] : this.linksOf(id); }
  gather(k, x0, z0, r, ids) { // the pieces of one storey near a point: rooms, ways, windows, great pieces
    const off = (b, m) => Math.hypot(Math.max(b[0] - x0, 0, x0 - b[2]), Math.max(b[1] - z0, 0, z0 - b[3])) > m;
    for (const s of this.seedsNear(k, x0, z0, r + this.L(k) * 1.1 + 5)) { const R = this.room(s.id); if (!R || off(R.gb ??= polyBox(R.ground.p), r + 9)) continue; if (!off(R.fb ??= polyBox(R.foot), r + 12.5)) ids.add(s.id);
      for (const e of this.contacts(s.id)) { if (off([Math.min(e.a[0], e.b[0]), Math.min(e.a[1], e.b[1]), Math.max(e.a[0], e.b[0]), Math.max(e.a[1], e.b[1])], r + 13)) continue; const l = this.lid(s.id, e.o); if (this.linked(s.id, e.o)) ids.add(l); else if (this.view('w' + l.slice(1))) ids.add('w' + l.slice(1)); } }
    for (const M of this.allMacros(x0, z0, r + 5, k)) ids.add(M.id); return ids;
  }
  stock(k, x, z, r) { return this.c.stock.get(`${k}|${x.toFixed(1)}|${z.toFixed(1)}`, () => [...this.gather(k, x, z, Math.max(0, r - 9), new Set())]); }
  // ---- ways that exist only below the surface: at most one in every field of a coarse grid, never outside it, so that no two can meet ----
  deepD(k) { return this.L(k) * 1.45; }
  deep(id) { return this.c.deep.get(id, () => { const [k, i, j] = id.slice(2).split(',').map(Number), S = designDeep(this, k, i, j); if (!S) return null; S.id = id; return S.finish(); }); }
  deepsIn(k, x0, z0, x1, z1) { const D = this.deepD(k), o = []; for (let i = Math.floor(x0 / D); i <= Math.floor(x1 / D); i++) for (let j = Math.floor(z0 / D); j <= Math.floor(z1 / D); j++) { const S = this.deep(`u|${k},${i},${j}`); if (S) o.push(S); } return o; }
  deepsOf(id) { if (id[0] === 'l') { const E = this.edge(id); return E.dp ??= (([a, , b, c, , d]) => this.deepsIn(E.k, a, b, c, d))(this.bounds(id)).filter(S => S.links.includes(id)).map(S => S.id); } const P = this.piece(id); if (!P) return []; if (P.dp) return P.dp; const b = polyBox(P.foot); return P.dp = (P.macro ? P.ks : [P.k]).flatMap(k => this.deepsIn(k, ...b)).filter(S => S.links.includes(id)).map(S => S.id); }
  // ---- things that do not belong: at most one in every field of another coarse grid, and in whole quarters none at all ----
  oddQ(k) { return this.L(k) * (this.dense ?? 0.8); }
  // Ducks are shared out first: one field in five asks before the others, and whoever comes later only gets one if there is none near by yet
  duckless(k, i, j, x, z, m = 78) { const Q = this.oddQ(k), t = [0, 9, 2, 1, 9], n = t[colour(this, k, i, j)], r = Math.ceil((m + Q) / Q); if (n > 2) return false; for (let a = i - r; a <= i + r; a++) for (let b = j - r; b <= j + r; b++) { if (t[colour(this, k, a, b)] >= n || Math.hypot((a + 0.5) * Q - x, (b + 0.5) * Q - z) > m + Q * 0.6) continue; const o = this.duck0(`${k},${a},${b}`); if (o && Math.hypot(o.at[0] - x, o.at[2] - z) < m) return false; } return true; }
  early(p) { return HALLS.some(h => Math.abs(h.at[1] - p[1]) < 9 && Math.hypot(h.at[0] - p[0], h.at[2] - p[2]) < 75); } // the first thing should not keep a new visitor waiting
  between(k, p, i, j) { // does this lie between two ducks? Then it matters more than others: nobody should meet two of them running
    const l = []; for (let a = i - 4; a <= i + 4; a++) for (let b = j - 4; b <= j + 4; b++) { if ([1, 4].includes(colour(this, k, a, b)) || Math.hypot(a - i, b - j) > 4) continue; const o = this.duck0(`${k},${a},${b}`); if (o) l.push(o.at); } const d = (u, v) => Math.hypot(u[0] - v[0], u[2] - v[2]); return l.some((u, n) => l.slice(n + 1).some(v => d(u, p) + d(v, p) < 1.2 * d(u, v) && d(u, v) < 125)); }
  duck0(at) { return this.c.ducks.get(at, () => { const [k, i, j] = at.split(',').map(Number); return designOdd(this, k, i, j, 'ask'); }); }
  seat(M, k, i, j) { // a great hall holds one thing at most, however many fields and storeys it crosses
    const g = new Rng(hash(M.h, 420)), Q = this.oddQ(k), a = g.f(-0.6, 0.6) * (M.r ? M.r * 0.7 : M.hu), b = g.f(-0.6, 0.6) * (M.r ? M.r * 0.7 : M.hv), c = Math.cos(M.yaw), s = Math.sin(M.yaw); return M.ks[g.i(0, M.ks.length - 1)] === k && Math.floor((M.x + c * a - s * b) / Q) === i && Math.floor((M.z + s * a + c * b) / Q) === j; }
  odd0(id) { return this.c.odd.get(id, () => { if (id[2] === '!') { const S = sceneAt(this, id.slice(3), ...this.force.great[id.slice(3)]); S.id = id; return S.finish(); } if (id[2] === '+') { const S = designGreat(this, ...id.slice(3).split(',').map(Number)); if (!S) return null; S.id = id; return S.finish(); } const at = id.slice(2), [k, i, j] = at.split(',').map(Number), f = this.force?.[at], S = this.force ? f && designOdd(this, k, i, j, ...f) : designOdd(this, k, i, j); if (!S) return null; S.id = id; if (!this.force && S.odd[4] !== ':' && this.between(k, S.at, i, j)) S.rank += 2 ** 32; return S.finish(); }); }
  odd(id) { if (id[2] === '!') return this.odd0(id); // never two within sight of each other: of two that are too close only one was ever there
    const S = this.odd0(id); if (!S || this.force) return S ?? null; if (S.lone === undefined) { const [k, i, j] = id.slice(2).split(',').map(Number), ends = id => (id[0] === 'r' || id[0] === 'm' ? [id] : this.nexts(id).flatMap(ends)), own = ends(S.host), mine = new Set(own.flatMap(r => [r, ...this.linksOf(r).flatMap(ends), ...this.viewsOf(r).flatMap(ends)])), clash = o => { const d = Math.hypot(o.at[0] - S.at[0], (o.at[1] - S.at[1]) * 1.5, o.at[2] - S.at[2]); const c = this.early(S.at) && this.early(o.at) ? 0.6 : 1; if (d < 24 * c || (d < 66 && S.odd[4] !== ':' && o.odd.split(':')[0] === S.odd.split(':')[0])) return true; if (d > 60) return false; const e = ends(o.host); return o.host === S.host || (e.some(r => mine.has(r)) && (d < 30 * c || this.facing(S, o, [...own, ...e]))); }; S.lone = true; const ks = new Set([k]); if (S.host[0] === 'm') for (const q of this.piece(S.host).ks) if (Math.abs(q - k) < 3) ks.add(q); // a tall hall looks into several storeys
    look: for (const q of ks) { if (this.greatsIn(q, S.at[0] - 62, S.at[2] - 62, S.at[0] + 62, S.at[2] + 62).some(clash)) { S.lone = false; break; } /* the great ones were here first */ const Q = this.oddQ(q), m = 66; for (let a = Math.floor((S.at[0] - m) / Q); a <= Math.floor((S.at[0] + m) / Q); a++) for (let b = Math.floor((S.at[2] - m) / Q); b <= Math.floor((S.at[2] + m) / Q); b++) { if (q === k && a === i && b === j) continue; const o = this.odd0(`o|${q},${a},${b}`); if (o && (o.rank > S.rank || (o.rank === S.rank && o.id > S.id)) && clash(o) && this.odd(o.id)) { S.lone = false; break look; } } } } return S.lone ? S : null; }
  facing(S, o, ids) { // could one be seen from where the other stands?
    const P = [...new Set(ids.flatMap(r => [r, ...this.linksOf(r)]))].map(r => this.space(r)).filter(Boolean).flatMap(q => q.prims), F = new Field(P), a = [S.at[0], S.at[1] + 0.9, S.at[2]], b = [o.at[0], o.at[1] + 0.9, o.at[2]], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); for (let t = 0.4; t < l - 0.4; ) { const q = -F.air(...a.map((v, i) => v + (b[i] - v) * t / l)); if (q < 0.01) return false; t += Math.max(q, 0.05); } return true; }
  // ---- and the few that are too large, or stand where one is about to be: a grid of their own, and all the others give way to them ----
  greatQ(k) { return this.L(k) * 1.55; }
  empty(id) { return this.bare(id) || SEEN.has(id); }
  opening(id, at, r) { // would it be in the first picture of a visit? Those stay as they are
    if (!SEEN.has(id)) return false; for (const h of HALLS) { if (!h.see.some(s => s[0] === id)) continue; const F = h.F ??= new Field(h.see.map(s => this.space(s[0])).filter(Boolean).flatMap(q => q.prims)), a = [h.at[0], h.at[1] + 1.6, h.at[2]]; for (const [dx, dy, dz] of [[0, 0.1, 0], [0, r, 0], [0, r * 0.5, 0], [r * 0.5, r * 0.4, 0], [-r * 0.5, r * 0.4, 0], [0, r * 0.4, r * 0.5], [0, r * 0.4, -r * 0.5]]) { const b = [at[0] + dx, at[1] + dy, at[2] + dz], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); let t = 0.3; while (t < l - 0.3) { const q = -F.air(...a.map((v, i) => v + (b[i] - v) * t / l)); if (q < -0.02) break; t += Math.max(q, 0.06); } if (t >= l - 0.3) return true; } } return false; }
  hush(k, x, z) { const P = this.L(k) * 5.3, i0 = Math.floor(x / P), j0 = Math.floor(z / P); let b = 1e18, v = 0; for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) { const h = hash(this.seed, 710, k, i, j), d = ((i + 0.1 + 0.8 * ((h & 1023) / 1023)) * P - x) ** 2 + ((j + 0.1 + 0.8 * ((h >>> 10 & 1023) / 1023)) * P - z) ** 2; if (d < b) { b = d; v = (h >>> 20) / 4096; } } return v < 0.22 ? 0 : v < 0.5 ? 0.6 : 0.95; }
  great(id) { const S = this.odd0(id); if (!S) return null; if (S.lone === undefined) { const [k, i, j] = id.slice(3).split(',').map(Number), ends = id => (id[0] === 'r' || id[0] === 'm' ? [id] : this.nexts(id).flatMap(ends)), own = ends(S.host), mine = new Set(own.flatMap(r => [r, ...this.linksOf(r).flatMap(ends), ...this.viewsOf(r).flatMap(ends)])), clash = o => { const d = Math.hypot(o.at[0] - S.at[0], (o.at[1] - S.at[1]) * 1.5, o.at[2] - S.at[2]); return d < (o.great ? 46 : 28) || (d < 58 && ends(o.host).some(r => mine.has(r))); }, ks = new Set([k]); S.lone = true; for (const r of mine) if (this.piece(r)?.type === 'ducks') return S.lone = false, null; 
    look: for (const q of ks) { const Q1 = this.greatQ(q); const i0 = q === k ? i : Math.floor(S.at[0] / Q1), j0 = q === k ? j : Math.floor(S.at[2] / Q1); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { if (q === k && !a && !b) continue; const o = this.odd0(`o|+${q},${i0 + a},${j0 + b}`); if (o && (o.rank > S.rank || (o.rank === S.rank && o.id > S.id)) && clash(o) && this.great(o.id)) { S.lone = false; break look; } } } } return S.lone ? S : null; }
  greatsIn(k, x0, z0, x1, z1, raw) { const D = this.greatQ(k), m = 14, o = []; for (let i = Math.floor((x0 - m) / D); i <= Math.floor((x1 + m) / D); i++) for (let j = Math.floor((z0 - m) / D); j <= Math.floor((z1 + m) / D); j++) { const S = raw ? this.odd0(`o|+${k},${i},${j}`) : this.great(`o|+${k},${i},${j}`); if (S && S.box[3] > x0 && S.box[0] < x1 && S.box[5] > z0 && S.box[2] < z1) o.push(S); } return o; }
  oddsIn(k, x0, z0, x1, z1) { return [...this.smallOdds(k, x0, z0, x1, z1), ...(this.force ? [] : this.greatsIn(k, x0, z0, x1, z1))]; }
  smallOdds(k, x0, z0, x1, z1) { const D = this.oddQ(k), m = 2, o = []; for (let i = Math.floor((x0 - m) / D); i <= Math.floor((x1 + m) / D); i++) for (let j = Math.floor((z0 - m) / D); j <= Math.floor((z1 + m) / D); j++) { const S = this.odd(`o|${k},${i},${j}`); if (S && S.box[3] > x0 && S.box[0] < x1 && S.box[5] > z0 && S.box[2] < z1) o.push(S); } return o; }
  bare(id) { return this.first(id) || (id[0] === 'l' && id.split('|').slice(1).some(r => this.first(r))); } // the halls one wakes up in, and the ways out of them, hold nothing
  exists(id) { try { return !!this.space(id); } catch { return false; } }
  storeysOf(id) { if (id[0] === 'u') return [+id.slice(2).split(',')[0]]; if (id[0] === 'l' || id[0] === 'w') return [this.edge('l' + id.slice(1)).k]; const P = this.piece(id); return P.macro ? P.ks : [P.k]; }
  oddsOf(id) { const S = this.space(id); if (!S) return []; if (S.od) return S.od; if (this.force?.great) return S.od = this.force.great[id] ? ['o|!' + id] : []; if (this.bare(id)) return S.od = []; const b = S.box, ks = this.storeysOf(id); return S.od = ks.flatMap(k => this.oddsIn(k, b[0] - 1, b[2] - 1, b[3] + 1, b[5] + 1)).filter(o => o.host === id).map(o => o.id); }
  spacesNear(x, y, z, r) { // everything whose box may come within r
    const key = `${Math.floor(x / 6)}|${Math.floor(y / 4)}|${Math.floor(z / 6)}|${r}`; return this.c.near.get(key, () => {
      const ids = new Set(), x0 = (Math.floor(x / 6) + 0.5) * 6, z0 = (Math.floor(z / 6) + 0.5) * 6, k0 = this.storey(y + r + 2), k1 = this.storey(y - r - 2);
      for (let k = k0; k <= k1; k++) this.gather(k, x0, z0, r, ids);
      const out = [...ids].map(i => this.space(i)); for (let k = k0 - 1; k <= k1; k++) for (const d of this.deepsIn(k, x0 - r - 6, z0 - r - 6, x0 + r + 6, z0 + r + 6)) out.push(d);
      return out.filter(S => S.inside(x0, (Math.floor(y / 4) + 0.5) * 4, z0, r + 6)); });
  }
}

// what the page and the workers use
export function makeSource(seed, force) {
  const P = new Plan(seed ?? 71); P.force = force; // force: only while testing
  return {
    name: 'gen', seed: P.seed, plan: P, space: id => P.space(id), around: (x, y, z, r) => { const l = P.spacesNear(x, y, z, r).filter(S => S.inside(x, y, z, r)), o = []; for (let k = P.storey(y + r); k <= P.storey(y - r); k++) o.push(...P.oddsIn(k, x - r, z - r, x + r, z + r).filter(S => S.inside(x, y, z, r))); return [...l, ...o]; },
    others: id => { // what a builder has to know besides the place itself: whatever comes near its walls. Other storeys are out of reach behind their rock, unless the place reaches into them
      const S = P.space(id), b = S.box, m = 6.5, cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2, r = Math.hypot(b[3] - b[0], b[5] - b[2]) / 2 + m, ks = P.storeysOf(id), ids = new Set(), by = (q, e) => q[0] < b[3] + e && q[3] > b[0] - e && q[2] < b[5] + e && q[5] > b[2] - e; for (const k of ks) P.gather(k, cx, cz, r, ids);
      const out = [...ids].filter(i => i !== id && by(P.bounds(i), m + 1.5)).map(i => P.space(i)).filter(Boolean); if (!P.first(id)) for (let k = Math.min(...ks) - 1; k <= Math.max(...ks); k++) for (const d of P.deepsIn(k, b[0] - m, b[2] - m, b[3] + m, b[5] + m)) if (d.id !== id) out.push(d); return out.filter(o => by(o.box, m) && o.box[1] < b[4] + m && o.box[4] > b[1] - m); },
    want(p, now, see = []) { // the space I am in, what opens from it, and what opens from that; whatever is in sight, however far away, comes first
      const near = id => { const b = P.bounds(id); return Math.hypot(Math.max(b[0] - p.x, 0, p.x - b[3]), Math.max(b[1] - p.y - 1, 0, p.y + 1 - b[4]) * 1.4, Math.max(b[2] - p.z, 0, p.z - b[5])); };
      const here = P.spacesNear(p.x, p.y + 1, p.z, 16).map(S => [near(S.id), S.id]).sort((a, b) => a[0] - b[0]), cur = now ?? here[0]?.[1]; if (!cur) return []; const cost = new Map([[cur, 0]]), q = [[0, cur]];
      while (q.length) { q.sort((a, b) => a[0] - b[0]); const [c, id] = q.shift(); if (c > (cost.get(id) ?? 1e9)) continue; for (const n of P.nexts(id, c < 26)) { const e = Math.max(c + 5, near(n)) + (n[0] === 'l' || n[0] === 'w' || n[0] === 'u' ? 0 : 3); if (e < 62 && e < (cost.get(n) ?? 1e9)) { cost.set(n, e); q.push([e, n]); } } }
      for (const [d, id] of here) if (d < 5 && !cost.has(id)) cost.set(id, d + 6); for (const id of see) if (P.exists(id)) cost.set(id, Math.min(cost.get(id) ?? 1e9, 20)); return [...cost].sort((a, b) => a[1] - b[1]).slice(0, 46).map(e => e[0]);
    },
    start(saved) { // where I left off, or the nearest open floor if that spot is no longer open; otherwise somewhere new
      const fits = p => { const L = P.spacesNear(p.x, p.y + 1, p.z, 2); if (!L.length) return false; const F = new Field(L.flatMap(S => S.prims)); return F.air(p.x, p.y + 0.5, p.z) < -0.15 && F.air(p.x, p.y + 1.1, p.z) < -0.1; };
      if (saved && [saved.x, saved.y, saved.z].every(Number.isFinite)) { if (fits(saved)) return saved; const near = P.seedsNear(P.storey(saved.y + 1), saved.x, saved.z, 60).filter(s => P.room(s.id)).sort((a, b) => Math.hypot(a.x - saved.x, a.z - saved.z) - Math.hypot(b.x - saved.x, b.z - saved.z)); for (const s of near.slice(0, 6)) { const f = P.space(s.id).stand; if (f && fits(f)) return { x: f.x, y: f.y, z: f.z, yaw: f.yaw ?? 0 }; } }
      const g = new Rng((Math.random() * 4294967296) >>> 0); for (let t = 0; t < 400; t++) { const x = g.f(-900, 900), z = g.f(-900, 900); for (const s of P.seedsNear(0, x, z, 30)) { const R = P.room(s.id); if (R && ['columns', 'lanes', 'terraces'].includes(R.type) && P.linksOf(s.id).length >= 3 && R.area > 260) { const S = P.space(s.id), f = S.stand ?? { x: R.x, z: R.z, y: R.W + 0.3 }; return { x: f.x, y: f.y, z: f.z, yaw: f.yaw ?? 0 }; } } } return { x: 0, y: 5, z: 0, yaw: 0 }; },
  };
}
