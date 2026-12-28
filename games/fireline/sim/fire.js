// Fire grid: spread (heat accumulation), spotting, embers, backfire, collisions,
// fire ETA field (used by seal detection, map validation and bots) and the
// ignition chain used for loss attribution.
import { W, H, N, T, FS, CAUSE, DX, DY, DX8, DY8, BURNABLE, CFG, FDT } from './const.js';

export function makeGrid() {
  return {
    type: new Uint8Array(N), elev: new Uint8Array(N), fs: new Uint8Array(N),
    heat: new Float32Array(N), burn: new Float32Array(N), age: new Float32Array(N),
    wet: new Float32Array(N), wetBase: new Float32Array(N),
    trail: new Uint8Array(N), cut: new Uint8Array(N), bf: new Uint8Array(N),
    spotT: new Float32Array(N), ridge: new Uint8Array(N), exit: new Uint8Array(N),
    ignCause: new Uint8Array(N), ignFrom: new Int16Array(N).fill(-1), ignT: new Float32Array(N),
    hsrc: new Int16Array(N).fill(-1), hcause: new Uint8Array(N), hmax: new Float32Array(N),
    orig: new Uint8Array(N), // type before burning / cutting (for render + stats)
  };
}

// fire speed: grows with the number of keepers (multiplayer = more to divide up, review 必修3)
// seg 3 act 1 (v1.2 11.4): a slower side fire until the storm, so the upper forest is still there for it
// (act 1 runs at the same speed for every team size: the storm carries the multiplayer pressure)
export const fireK = world => world.seg === 2 && world.stormAt < 0 ? CFG.fireK * CFG.act1Fire : CFG.fireK * CFG.mpFire[Math.min(4, world.players || 1) - 1];
export const inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
export const cx = c => c % W, cy = c => (c / W) | 0;
export const idx = (x, y) => y * W + x;

export function isBurnable(g, c) { return BURNABLE[g.type[c]] === 1 && g.fs[c] === FS.NONE; }

// multiplier for heat flowing from s to n in direction d (0..3), ignoring backfire
export function spreadMul(g, wind, s, n, d) {
  let m = 1;
  const es = g.elev[s], en = g.elev[n];
  const up = en > es, down = en < es;
  if (up) m *= CFG.upMul; else if (down) m *= CFG.downMul;
  let wm = 1;
  if (wind.lvl > 0) {
    if (d === wind.dir) wm = 1 + CFG.windFwd * wind.lvl;
    else if (d === ((wind.dir + 2) & 3)) wm = CFG.windBack;
  }
  m *= wm;
  if (up && d === wind.dir && wind.lvl > 0) m = Math.max(m, CFG.rushMul);
  return m;
}

// multi-source BFS distance (4-neighbour, manhattan) to main (non-backfire) burning cells
export function mainFireDist(g, out) {
  out.fill(255);
  const q = new Int16Array(N); let qh = 0, qt = 0;
  for (let c = 0; c < N; c++) if (g.fs[c] === FS.BURN && !g.bf[c]) { out[c] = 0; q[qt++] = c; }
  while (qh < qt) {
    const c = q[qh++], x = c % W, y = (c / W) | 0, d = out[c];
    if (d >= 12) continue;
    for (let k = 0; k < 4; k++) {
      const nx = x + DX[k], ny = y + DY[k];
      if (!inb(nx, ny)) continue;
      const n = ny * W + nx;
      if (out[n] > d + 1) { out[n] = d + 1; q[qt++] = n; }
    }
  }
  return out;
}

const _mfd = new Uint8Array(N);
const _touched = new Uint8Array(N);
// world.js installs these (keeps the world object plain data for structuredClone)
export const hooks = { onIgnite() {}, onBurnout() {}, disc() {} };

// Ignite cell c. Hooks (agents on the cell etc.) are handled by world.onIgnite.
export function ignite(world, c, cause, from, ev) {
  const g = world.g;
  if (!BURNABLE[g.type[c]] || g.fs[c] !== FS.NONE) return false;
  g.fs[c] = FS.BURN;
  // v1.2: under the firestorm the forest burns longer (a wall of fire, not a flash)
  g.burn[c] = (CFG.burn[g.type[c]] ?? 5) * (world.stormAt >= 0 && world.seg === 2 ? CFG.stormBurnMul : 1);
  g.age[c] = 0;
  g.heat[c] = 1;
  g.spotT[c] = CFG.spotEvery;
  g.ignCause[c] = cause; g.ignFrom[c] = from; g.ignT[c] = world.t;
  g.bf[c] = cause === CAUSE.BACKFIRE ? 1 : 0;
  world.fd = 1; // villager fields dirty
  hooks.onIgnite(world, c, ev);
  return true;
}

// put out a burning cell (water / helicopter) -> black ground
export function extinguish(world, c) {
  const g = world.g;
  if (g.fs[c] === FS.NONE) return;
  g.fs[c] = FS.NONE; g.burn[c] = 0; g.heat[c] = 0; g.bf[c] = 0;
  g.type[c] = burntType(g.type[c]);
  world.fd = 1;
}
function burntType(t) { return (t === T.BRIDGE || t === T.LOGB) ? T.WATER : T.BLACK; }

// one 10Hz fire tick
export function fireTick(world, ev) {
  const g = world.g, wind = world.wind, dt = FDT, K = fireK(world);
  const mfd = mainFireDist(g, _mfd);
  let anyBf = false;
  g.hmax.fill(0);
  const touched = _touched;
  touched.fill(0);
  // 1. heat transfer
  for (let s = 0; s < N; s++) {
    if (g.fs[s] !== FS.BURN) continue;
    const x = s % W, y = (s / W) | 0;
    const bfs = g.bf[s] === 1; if (bfs) anyBf = true;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (!inb(nx, ny)) continue;
      const n = ny * W + nx;
      // fire dries neighbours (two-way fuel x wet rule)
      if (g.wet[n] > 0) g.wet[n] = Math.max(g.wetBase[n], g.wet[n] - CFG.fireDry * dt);
      touched[n] = 1;
      if (!BURNABLE[g.type[n]] || g.fs[n] !== FS.NONE) continue;
      let m;
      if (bfs && mfd[s] <= CFG.bfRange) {
        m = mfd[n] < mfd[s] ? CFG.bfToward : mfd[n] > mfd[s] ? CFG.bfAway : 1;
        const es = g.elev[s], en = g.elev[n];
        if (en > es) m *= CFG.upMul; else if (en < es) m *= CFG.downMul;
      } else m = spreadMul(g, wind, s, n, d);
      const dh = dt / CFG.ign[g.type[n]] * m * (1 - g.wet[n]) * K;
      if (dh <= 0) continue;
      g.heat[n] += dh;
      if (dh > g.hmax[n]) { g.hmax[n] = dh; g.hsrc[n] = s; g.hcause[n] = bfs ? CAUSE.BACKFIRE : CAUSE.SPREAD; }
    }
  }
  // 2. spotting (crown fires and burning houses, wind >= 2)
  if (wind.lvl >= 2) {
    for (let s = 0; s < N; s++) {
      if (g.fs[s] !== FS.BURN) continue;
      const t = g.type[s];
      const crown = (t === T.PINE && g.age[s] >= CFG.crownAge) || t === T.HOUSE;
      if (!crown) continue;
      g.spotT[s] -= dt;
      if (g.spotT[s] > 0) continue;
      g.spotT[s] += CFG.spotEvery;
      const tx = (s % W) + DX[wind.dir] * wind.lvl, ty = ((s / W) | 0) + DY[wind.dir] * wind.lvl;
      if (!inb(tx, ty)) continue;
      const n = ty * W + tx;
      ev.push({ type: 'spark', from: s, to: n });
      if (!BURNABLE[g.type[n]] || g.fs[n] !== FS.NONE) continue;
      g.heat[n] += CFG.spotHeat * (1 - g.wet[n]);
      g.hmax[n] = 9; g.hsrc[n] = s; g.hcause[n] = CAUSE.SPOT;
    }
  }
  // 3. ignition
  for (let n = 0; n < N; n++) {
    if (g.fs[n] !== FS.NONE || !BURNABLE[g.type[n]]) continue;
    if (g.heat[n] >= 1) {
      const src = g.hsrc[n], cause = g.hcause[n] || CAUSE.SPREAD;
      // keep the cause of the source chain for backfire (inherits)
      ignite(world, n, cause, src, ev);
      if (cause === CAUSE.SPOT) { hooks.disc(world, ev, 'crown_spot', n); }
      else if (src >= 0) {
        const es = g.elev[src], en = g.elev[n];
        if (g.ridge[src] && en < es) hooks.disc(world, ev, 'ridge_slow', n);
        const d = dirOf(src, n);
        if (en > es && d === wind.dir && wind.lvl > 0) hooks.disc(world, ev, 'uphill_rush', n);
      }
    } else if (!touched[n] && g.heat[n] > 0) {
      g.heat[n] = Math.max(0, g.heat[n] - CFG.heatDecay * dt);
    }
  }
  // 4. burning -> ember -> black ; wet drying
  const dry = dt / Math.max(4, CFG.dryBase - CFG.dryPerWind * wind.lvl);
  for (let c = 0; c < N; c++) {
    const f = g.fs[c];
    if (f === FS.BURN) {
      g.age[c] += dt; g.burn[c] -= dt;
      if (g.burn[c] <= 0) { g.fs[c] = FS.EMBER; g.burn[c] = CFG.ember; g.bf[c] = 0; hooks.onBurnout(world, c, ev); }
    } else if (f === FS.EMBER) {
      g.burn[c] -= dt;
      if (g.burn[c] <= 0) { g.fs[c] = FS.NONE; g.type[c] = burntType(g.type[c]); g.heat[c] = 0; }
    }
    if (g.wet[c] > g.wetBase[c]) g.wet[c] = Math.max(g.wetBase[c], g.wet[c] - dry);
  }
  // 5. backfire collision (DESIGN 3.4): where a backfire cell meets the main fire, the two
  //    meeting cells burn out together (nothing else is extinguished).
  if (anyBf) {
    for (let s = 0; s < N; s++) {
      if (g.fs[s] !== FS.BURN || !g.bf[s]) continue;
      const x = s % W, y = (s / W) | 0;
      let hit = -1;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX[d], ny = y + DY[d];
        if (!inb(nx, ny)) continue;
        const n = ny * W + nx;
        if (g.fs[n] === FS.BURN && !g.bf[n]) { hit = n; break; }
      }
      if (hit < 0) continue;
      for (const c of [s, hit]) { g.fs[c] = FS.EMBER; g.burn[c] = CFG.ember; g.bf[c] = 0; hooks.onBurnout(world, c, ev); }
      ev.push({ type: 'collide', c: s, n: hit });
      hooks.disc(world, ev, 'backfire_collide', s);
    }
  }
}

export function dirOf(a, b) {
  const dx = (b % W) - (a % W), dy = ((b / W) | 0) - ((a / W) | 0);
  if (dy < 0) return 0; if (dx > 0) return 1; if (dy > 0) return 2; return 3;
}

// ---- tiny binary heap on (key,val) for Dijkstra ----
export class Heap {
  constructor(cap = 4096) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  clear() { this.n = 0; }
  push(key, val) {
    let i = this.n++;
    if (i >= this.k.length) { const k = new Float64Array(this.k.length * 2); k.set(this.k); this.k = k; const v = new Int32Array(this.v.length * 2); v.set(this.v); this.v = v; }
    const K = this.k, V = this.v;
    while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= key) break; K[i] = K[p]; V[i] = V[p]; i = p; }
    K[i] = key; V[i] = val;
  }
  pop() { // returns val, key in this.lastKey
    const K = this.k, V = this.v; const top = V[0]; this.lastKey = K[0];
    const n = --this.n; if (n === 0) return top;
    const key = K[n], val = V[n]; let i = 0;
    for (;;) { let l = 2 * i + 1; if (l >= n) break; if (l + 1 < n && K[l + 1] < K[l]) l++; if (K[l] >= key) break; K[i] = K[l]; V[i] = V[l]; i = l; }
    K[i] = key; V[i] = val; return top;
  }
}
const _heap = new Heap();

// Fire ETA field: seconds until each cell is expected to ignite under the current wind
// (no future wind change). Sources: burning cells, pending edge entries, warned bolts.
// opts.extraBlock: Uint8Array of cells treated as non-burnable (bot what-if lines).
// opts.wind overrides wind. Unreachable cells are Infinity.
export function fireEta(world, out, opts = {}) {
  const g = world.g, wind = opts.wind || world.wind, K = fireK(world);
  const blk = opts.extraBlock;
  out.fill(Infinity);
  const prev = opts.prev; if (prev) prev.fill(-1);
  const h = _heap; h.clear();
  for (let c = 0; c < N; c++) if (g.fs[c] === FS.BURN) { out[c] = 0; h.push(0, c); }
  if (opts.pending !== false) {
    // only entries already announced on screen (edge glow + countdown), unless allEntries
    for (const e of world.entries) if (!e.done && (e.warned || opts.allEntries)) { const t = Math.max(0, e.t - world.segT); if (t < out[e.c] && BURNABLE[g.type[e.c]] && g.fs[e.c] === FS.NONE && !(blk && blk[e.c])) { out[e.c] = t; h.push(t, e.c); } }
    for (const b of world.bolts) if (b.c >= 0 && !b.done) { const t = Math.max(0, b.t - world.segT); if (t < out[b.c]) { out[b.c] = t; h.push(t, b.c); } }
  }
  const spot = wind.lvl >= 2;
  while (h.n) {
    const s = h.pop(), e = h.lastKey;
    if (e > out[s] + 1e-3) continue;
    if (e > (opts.horizon || 1e9)) break;
    const x = s % W, y = (s / W) | 0;
    const burnLeft = g.fs[s] === FS.BURN ? g.burn[s] : (CFG.burn[g.type[s]] ?? 5);
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (!inb(nx, ny)) continue;
      const n = ny * W + nx;
      if (!BURNABLE[g.type[n]] || g.fs[n] !== FS.NONE || (blk && blk[n])) continue;
      const wf = 1 - g.wet[n];
      if (wf <= 0.02) continue;
      const m = spreadMul(g, wind, s, n, d) * wf * K;
      let dt = Math.max(0, 1 - g.heat[n]) * CFG.ign[g.type[n]] / m;
      if (dt > burnLeft) dt *= 1.6; // needs help from neighbours
      const cand = e + dt;
      if (cand < out[n]) { out[n] = cand; if (prev) prev[n] = s; h.push(cand, n); }
    }
    if (spot) {
      const t = g.type[s];
      if (t === T.PINE || t === T.HOUSE) {
        const tx = x + DX[wind.dir] * wind.lvl, ty = y + DY[wind.dir] * wind.lvl;
        if (inb(tx, ty)) {
          const n = ty * W + tx;
          if (BURNABLE[g.type[n]] && g.fs[n] === FS.NONE && !(blk && blk[n]) && g.wet[n] < 0.98) {
            const crownWait = t === T.PINE ? Math.max(0, CFG.crownAge - (g.fs[s] === FS.BURN ? g.age[s] : 0)) : 0;
            const cand = e + crownWait + CFG.spotEvery * 0.5 + 0.2;
            if (cand < out[n]) { out[n] = cand; if (prev) prev[n] = s; h.push(cand, n); }
          }
        }
      }
    }
  }
  return out;
}

// Walk the ignition chain back from cell c (max n links)
export function traceChain(g, c, n = 10) {
  const out = [];
  let cur = c;
  const seen = new Set();
  while (cur >= 0 && out.length < n && !seen.has(cur)) {
    out.push(cur); seen.add(cur);
    cur = g.ignFrom[cur];
  }
  return out;
}

// Decide the objective label for a fire-caused loss at time t (DESIGN 7: priority
// backfire > spot > lightning(<=20s) > wind(<=10s after change) > gap)
export function fireLabel(world, chain) {
  const g = world.g, t = world.t;
  let bf = false, sp = false, li = false;
  for (const c of chain) {
    const k = g.ignCause[c];
    if (k === CAUSE.BACKFIRE) bf = true;
    else if (k === CAUSE.SPOT) sp = true;
    else if (k === CAUSE.LIGHTNING && t - g.ignT[c] <= 20) li = true;
  }
  if (bf) return 'backfire';
  if (sp) return 'spot';
  if (li) return 'lightning';
  if (world.wind.lastChangeT >= 0 && t - world.wind.lastChangeT <= 10) return 'wind';
  return 'gap';
}

// Where the red chain crosses the player's line (DESIGN 3.1, review 必修5): walk the
// ignition chain from its source toward the victim and return the first link a->b that
// slips past a cut cell (a cut cell touching both a and b, or lying between them for a
// spotting jump). Returns { at: b, from: a } or { at: -1, from: -1 } when no player line
// is near the chain.
export function crossPoint(g, chain) {
  for (let i = chain.length - 1; i > 0; i--) {
    const a = chain[i], b = chain[i - 1];
    const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
    const x0 = Math.min(ax, bx) - 1, x1 = Math.max(ax, bx) + 1, y0 = Math.min(ay, by) - 1, y1 = Math.max(ay, by) + 1;
    const far = Math.max(Math.abs(ax - bx), Math.abs(ay - by)) > 1;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (!inb(x, y)) continue;
      const c = y * W + x;
      if (!g.cut[c]) continue;
      const touchA = Math.max(Math.abs(x - ax), Math.abs(y - ay)) <= 1, touchB = Math.max(Math.abs(x - bx), Math.abs(y - by)) <= 1;
      if ((touchA && touchB) || (far && onSegment(ax, ay, bx, by, x, y))) return { at: b, from: a };
    }
  }
  return { at: -1, from: -1 };
}
function onSegment(ax, ay, bx, by, x, y) {
  const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
  for (let i = 1; i < n; i++) if (Math.round(ax + (bx - ax) * i / n) === x && Math.round(ay + (by - ay) * i / n) === y) return true;
  return false;
}

export function nearBurning8(g, c) {
  const x = c % W, y = (c / W) | 0;
  for (let k = 0; k < 8; k++) {
    const nx = x + DX8[k], ny = y + DY8[k];
    if (inb(nx, ny) && g.fs[ny * W + nx] === FS.BURN) return true;
  }
  return false;
}
export function nearBurning4(g, c) {
  const x = c % W, y = (c / W) | 0;
  for (let k = 0; k < 4; k++) {
    const nx = x + DX[k], ny = y + DY[k];
    if (inb(nx, ny) && g.fs[ny * W + nx] === FS.BURN) return true;
  }
  return false;
}
// any burning cell within Chebyshev radius r
export function burningWithin(g, c, r) {
  const x = c % W, y = (c / W) | 0;
  for (let yy = Math.max(0, y - r); yy <= Math.min(H - 1, y + r); yy++)
    for (let xx = Math.max(0, x - r); xx <= Math.min(W - 1, x + r); xx++)
      if (g.fs[yy * W + xx] === FS.BURN) return true;
  return false;
}
