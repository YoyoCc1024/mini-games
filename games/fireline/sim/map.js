// Segment map generation + validation (DESIGN 3.7). One 11x17 map per segment.
// genSegment(seed, seg, players) -> { g, houses, items, exits, keeperStart, entries, hikerCell, attempts }
import { W, H, N, T, FS, DX, DY, DX8, DY8, BURNABLE, CFG } from './const.js';
import { makeGrid, inb, idx, fireEta } from './fire.js';
import { rnext, rint, rrange, rshuffle } from './rng.js';

const WALK_BLOCK = new Uint8Array(16); WALK_BLOCK[T.ROCK] = 1; WALK_BLOCK[T.RIVER] = 1;
const BARRIER = new Uint8Array(16);
for (const t of [T.ROCK, T.WATER, T.RIVER, T.ROAD, T.SAND, T.WELL, T.DIRT, T.BLACK]) BARRIER[t] = 1;

function valueNoise(o, gw, gh, amp) {
  const pts = []; for (let i = 0; i < gw * gh; i++) pts.push(rrange(o, -amp, amp));
  return (x, y) => {
    const fx = x / (W - 1) * (gw - 1), fy = y / (H - 1) * (gh - 1);
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1);
    const tx = fx - x0, ty = fy - y0;
    const a = pts[y0 * gw + x0], b = pts[y0 * gw + x1], c = pts[y1 * gw + x0], d = pts[y1 * gw + x1];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
}

export function genSegment(seed, seg, players = 1) {
  // DESIGN 3.7 says "up to 20 tries"; we keep trying (deterministically) up to 400 so the
  // 25 s fire-distance rule holds; only if nothing passes do we take the best near-miss.
  let last = null, lastU = null;
  for (let a = 0; a < 400; a++) {
    const o = { rs: ((seed * 2654435761) ^ (seg * 97 + a * 7919 + 1)) >>> 0 };
    const m = tryGen(o, seg, players, a < 200 ? 1 : 0.6);
    m.attempts = a + 1;
    m.valid = m.reason === null;
    if (m.valid) return m;
    if (m.reason === 'fire_too_close' && (!last || m.minFireToHouse > last.minFireToHouse)) last = m;
    if (m.reason === 'upper_burnt' && (!lastU || m.upperBurnt < lastU.upperBurnt)) lastU = m;
  }
  if (lastU) return lastU;
  if (last) return last;
  throw new Error('map generation failed seg ' + seg + ' seed ' + seed);
}

export const genStats = {};
function tryGen(o, seg, players, relax = 1) { const m = tryGen0(o, seg, players, relax); const k = seg + ':' + m.reason; genStats[k] = (genStats[k] || 0) + 1; return m; }
function tryGen0(o, seg, players, relax) {
  const g = makeGrid();
  const fail = r => ({ g, reason: r });
  // ---- 1. elevation + diagonal ridge ----
  const nz = valueNoise(o, 4, 6, 1.1);
  const ef = new Float32Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ef[idx(x, y)] = 4.2 * (1 - y / (H - 1)) + nz(x, y);
  const rdx = rnext(o) < 0.5 ? 1 : -1;
  let rx = rdx > 0 ? 1 + rint(o, 3) : 9 - rint(o, 3), ry = 2 + rint(o, 4);
  const ridgeCells = [];
  const rlen = 6 + rint(o, 3);
  for (let i = 0; i < rlen && inb(rx, ry); i++) {
    ridgeCells.push(idx(rx, ry));
    ef[idx(rx, ry)] += 1.3;
    for (const sx of [-1, 1]) if (inb(rx + sx, ry)) ef[idx(rx + sx, ry)] -= 0.7;
    rx += rdx; ry += 1;
  }
  for (let c = 0; c < N; c++) g.elev[c] = Math.max(0, Math.min(4, Math.round(ef[c])));
  // force ridge shape: each ridge cell higher than its left/right neighbours
  for (const c of ridgeCells) {
    const x = c % W, y = (c / W) | 0;
    let lo = 4;
    for (const sx of [-1, 1]) if (inb(x + sx, y)) lo = Math.min(lo, g.elev[idx(x + sx, y)]);
    if (g.elev[c] <= lo) {
      if (g.elev[c] < 4) g.elev[c]++;
      else for (const sx of [-1, 1]) if (inb(x + sx, y) && g.elev[idx(x + sx, y)] >= 4) g.elev[idx(x + sx, y)] = 3;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = idx(x, y), e = g.elev[c];
    const l = x > 0 ? g.elev[c - 1] : 9, r = x < W - 1 ? g.elev[c + 1] : 9;
    if (l < e && r < e) g.ridge[c] = 1;
  }
  for (let c = 0; c < N; c++) g.type[c] = 255; // unassigned

  // ---- 2. exit ----
  const exits = [];
  let trailStart;
  if (seg < 2) {
    const ex = 2 + rint(o, 6);
    for (const x of [ex, ex + 1]) { const c = idx(x, H - 1); g.type[c] = T.ROAD; g.exit[c] = 1; exits.push(c); }
    g.type[idx(ex, H - 2)] = T.ROAD; g.trail[idx(ex, H - 2)] = 1;
    trailStart = [ex, H - 2];
  } else {
    const dx = 2 + rint(o, 6);
    for (let x = 0; x < W; x++) { g.type[idx(x, H - 1)] = T.RIVER; if (x !== dx && x !== dx + 1) g.type[idx(x, H - 2)] = T.RIVER; }
    for (let y = H - 4; y <= H - 2; y++) for (const x of [dx, dx + 1]) { const c = idx(x, y); g.type[c] = T.SAND; g.exit[c] = 1; exits.push(c); }
    for (let c = 0; c < N; c++) if (g.type[c] === T.RIVER || g.type[c] === T.SAND) g.elev[c] = 0;
    trailStart = [dx + rint(o, 2), H - 5];
  }

  // ---- 3. trail: turning walk up the mountain + one loop ----
  const trail = [];
  const addT = (x, y) => { const c = idx(x, y); if (g.type[c] === 255 || g.type[c] === T.GRASS) { g.type[c] = T.GRASS; } if (!g.trail[c]) { g.trail[c] = 1; trail.push(c); } };
  let [tx, ty] = trailStart;
  addT(tx, ty);
  const yTop = (seg === 2 ? 1 : 2) + rint(o, seg === 2 ? 1 : 2);
  const legs = [];
  let turns = 0, side = rnext(o) < 0.5 ? -1 : 1;
  while (ty > yTop) {
    const up = Math.min(ty - yTop, 3 + (rnext(o) < 0.25 ? 1 : 0));
    for (let i = 0; i < up; i++) { ty--; addT(tx, ty); }
    if (ty <= yTop) break;
    // horizontal leg
    let len = (seg === 2 ? 7 : 6) + rint(o, 4);
    side = tx < W / 2 ? 1 : -1;
    len = Math.max(2, Math.min(len, side > 0 ? W - 2 - tx : tx - 1));
    const legStart = [tx, ty];
    for (let i = 0; i < len; i++) { tx += side; addT(tx, ty); }
    legs.push({ y: ty, x0: legStart[0], x1: tx });
    turns += 2; side = -side;
  }
  // loop: a second vertical connector between two consecutive legs (a fork that rejoins)
  let loopOk = false;
  for (let i = 0; i + 1 < legs.length && !loopOk; i++) {
    const L1 = legs[i], L2 = legs[i + 1];
    const lo = Math.max(Math.min(L1.x0, L1.x1), Math.min(L2.x0, L2.x1)), hi = Math.min(Math.max(L1.x0, L1.x1), Math.max(L2.x0, L2.x1));
    const opts = [];
    for (let x = lo; x <= hi; x++) if (Math.abs(x - L1.x1) >= 3) opts.push(x);
    if (!opts.length) continue;
    const xc = opts[rint(o, opts.length)];
    for (let y = L2.y + 1; y < L1.y; y++) addT(xc, y);
    loopOk = true;
  }
  if (trail.length < CFG.trailMin[seg] || trail.length > CFG.trailMax) return fail('trail_len');
  if (turns < 3 || !loopOk) return fail('trail_shape');

  // ---- 4. water ----
  if (seg === 0) {
    // small pond + well
    for (let k = 0; k < 30; k++) {
      const x = 1 + rint(o, W - 3), y = 6 + rint(o, 6);
      const cells = [idx(x, y), idx(x + 1, y), idx(x, y + 1)];
      if (cells.some(c => g.type[c] !== 255 || g.trail[c])) continue;
      for (const c of cells) { g.type[c] = T.WATER; g.elev[c] = Math.min(g.elev[c], 1); }
      break;
    }
  } else if (seg === 1) {
    // diagonal creek crossing the map, one wooden bridge where it meets the trail
    const ys = 5 + rint(o, 3), ye = ys + 3 + rint(o, 3);
    let y = ys;
    const creek = [];
    for (let x = 0; x < W; x++) {
      const target = Math.round(ys + (ye - ys) * x / (W - 1));
      const put = (xx, yy) => { const c = idx(xx, yy); if (g.type[c] === 255 || g.type[c] === T.GRASS) { g.type[c] = T.WATER; creek.push(c); } };
      put(x, y);
      while (y < target) { y++; put(x, y); }
    }
    // bridge: a trail cell on the creek with land on two opposite sides
    const isW = c => g.type[c] === T.WATER;
    let bridge = -1;
    for (const c of creek) {
      if (!g.trail[c]) continue;
      const x = c % W, yy = (c / W) | 0;
      const ns = yy > 0 && yy < H - 1 && !isW(c - W) && !isW(c + W);
      const ew = x > 0 && x < W - 1 && !isW(c - 1) && !isW(c + 1);
      if (ns || ew) { bridge = c; break; }
    }
    if (bridge < 0) return fail('no_bridge');
    g.type[bridge] = T.BRIDGE;
  }
  // wet banks
  for (let c = 0; c < N; c++) {
    if (g.type[c] !== T.WATER && g.type[c] !== T.RIVER && g.type[c] !== T.BRIDGE) continue;
    const x = c % W, y = (c / W) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k], ny = y + DY8[k];
      if (!inb(nx, ny)) continue;
      const n = idx(nx, ny);
      if (g.type[n] === T.WATER || g.type[n] === T.RIVER || g.type[n] === T.BRIDGE) continue;
      g.wetBase[n] = Math.max(g.wetBase[n], CFG.creekWet);
    }
  }

  const ent0 = CFG.entry[seg];
  // ---- 5. fuel + rocks ----
  const vz = valueNoise(o, 5, 7, 0.5);
  const waterDist = bfsDist(g, c => g.type[c] === T.WATER || g.type[c] === T.RIVER || g.type[c] === T.BRIDGE);
  for (let c = 0; c < N; c++) {
    if (g.type[c] !== 255) continue;
    const x = c % W, y = (c / W) | 0, e = g.elev[c];
    const v = 0.5 + vz(x, y) + rrange(o, -0.18, 0.18);
    let t;
    if (waterDist[c] <= 1) t = v < 0.65 ? T.BROAD : T.GRASS;
    else if (waterDist[c] === 2 && v < 0.35) t = T.BROAD;
    else if (e >= 3) t = v < 0.62 ? T.PINE : v < 0.8 ? T.BRUSH : T.GRASS;
    else if (e === 2) t = v < 0.4 ? T.PINE : v < 0.62 ? T.BRUSH : v < 0.88 ? T.GRASS : T.BROAD;
    else t = v < 0.12 ? T.PINE : v < 0.4 ? T.BRUSH : v < 0.8 ? T.GRASS : T.BROAD;
    if (g.ridge[c] && t !== T.BROAD) t = T.PINE;
    g.type[c] = t;
  }
  const nRock = 3 + rint(o, 4);
  let placed = 0;
  for (let k = 0; k < 60 && placed < nRock; k++) {
    const x = rint(o, W), y = 1 + rint(o, H - 5);
    const c0 = idx(x, y);
    if (g.trail[c0] || g.exit[c0] || !isFuel(g.type[c0])) continue;
    const size = 1 + rint(o, 3);
    const cells = [c0];
    for (let s = 1; s < size; s++) {
      const d = rint(o, 4), nx = x + DX[d] * s, ny = y + DY[d] * s;
      if (inb(nx, ny) && !g.trail[idx(nx, ny)] && isFuel(g.type[idx(nx, ny)])) cells.push(idx(nx, ny));
    }
    for (const c of cells) g.type[c] = T.ROCK;
    placed++;
  }
  for (let c = 0; c < N; c++) if (g.type[c] === T.BROAD) g.wetBase[c] = Math.max(g.wetBase[c], CFG.broadWet);

  // ---- 6. houses, shed, well, gas, hikers ----
  const nHouse = CFG.houses[seg] + Math.min(CFG.mpHouseMax, players - 1);
  const tdist = bfsDist(g, c => g.exit[c] === 1, c => g.trail[c] === 1 || g.exit[c] === 1, true);
  const cand = [];
  for (let c = 0; c < N; c++) {
    const y = (c / W) | 0;
    if (y < [2, 3, 4][seg] || y > H - 5 || g.trail[c] || g.exit[c] || !isFuel(g.type[c])) continue;
    if (!adj4(c, n => g.trail[n])) continue;
    cand.push(c);
  }
  rshuffle(o, cand);
  const houses = [];
  const far = (c, list, r) => list.every(h => cheb(h, c) >= r);
  // first house high on the mountain (keeper starts next to it), one below the midline
  const nearTrailDist = c => { let d = 999; const x = c % W, y = (c / W) | 0; for (let k = 0; k < 8; k++) { const nx = x + DX8[k], ny = y + DY8[k]; if (inb(nx, ny)) d = Math.min(d, tdist[idx(nx, ny)]); } return d; };
  const hiC = cand.filter(c => nearTrailDist(c) >= CFG.houseTrailMin[seg] * relax && ((c / W) | 0) >= [3, 4, 4][seg] && ((c / W) | 0) <= 7);
  const loC = cand.filter(c => ((c / W) | 0) >= 9); // strictly below the midline (y = 8)
  if (!hiC.length || !loC.length) return fail(!hiC.length ? 'house_hi' : 'house_lo');
  { let mx = 0; for (const c of hiC) mx = Math.max(mx, nearTrailDist(c)); houses.push(hiC.find(c => nearTrailDist(c) >= mx * CFG.hiHouseFar)); }
  const lo = loC.find(c => far(c, houses, 3) && nearTrailDist(c) >= CFG.houseTrailMin[seg] * relax * 0.7); if (lo === undefined) return fail('house_low');
  houses.push(lo);
  for (const c of cand) { if (houses.length >= nHouse) break; if (far(c, houses, 3) && nearTrailDist(c) >= CFG.houseTrailMin[seg] * relax) houses.push(c); }
  if (houses.length < nHouse) return fail('house_count');
  for (const c of houses) { g.type[c] = T.HOUSE; g.wetBase[c] = 0; }
  const items = [];
  // shed
  const shedC = cand.filter(c => g.type[c] !== T.HOUSE && far(c, houses, 3) && ((c / W) | 0) >= 4);
  if (!shedC.length) return fail('shed');
  const shed = shedC[0]; g.type[shed] = T.SHED; g.wetBase[shed] = 0;
  items.push({ k: 'shed', c: shed, tool: null, taken: false });
  if (seg === 0) {
    const wc = cand.filter(c => isFuel(g.type[c]) && far(c, houses, 2) && cheb(c, shed) >= 2);
    if (!wc.length) return fail('well');
    g.type[wc[0]] = T.WELL; g.wetBase[wc[0]] = 0;
    items.push({ k: 'well', c: wc[0] });
  } else if (seg === 2) {
    // the ferry dock has a well (refill point for the water bag in the last segment)
    const top = exits.reduce((a, b) => Math.min(a, (b / W) | 0), H);
    const wc = [];
    for (let c = 0; c < N; c++) { const y = (c / W) | 0; if (y >= top - 2 && y <= top + 1 && !g.trail[c] && !g.exit[c] && isFuel(g.type[c]) && exits.some(e => cheb(e, c) <= 2) && far(c, houses, 2) && c !== shed) wc.push(c); }
    if (!wc.length) return fail('well');
    const c = wc[rint(o, wc.length)];
    g.type[c] = T.WELL; g.wetBase[c] = 0;
    items.push({ k: 'well', c });
  }
  if (seg === 1) {
    const h = houses[1 + rint(o, houses.length - 1)];
    const gc = [];
    for (let k = 0; k < 8; k++) { const nx = (h % W) + DX8[k], ny = ((h / W) | 0) + DY8[k]; if (inb(nx, ny) && isFuel(g.type[idx(nx, ny)]) && !g.trail[idx(nx, ny)]) gc.push(idx(nx, ny)); }
    if (!gc.length) return fail('gas');
    const c = gc[rint(o, gc.length)];
    g.type[c] = T.GRASS;
    items.push({ k: 'gas', c, house: h, heatT: 0, done: false });
  }
  let hikerCell = -1;
  if (seg === 1) {
    const trailDist = bfsDist(g, c => g.trail[c] === 1);
    const hc = [];
    for (let c = 0; c < N; c++) { const y = (c / W) | 0; if (y >= 2 && y <= 9 && trailDist[c] >= 3 && isFuel(g.type[c]) && far(c, houses, 3)) hc.push(c); }
    if (!hc.length) return fail('hiker');
    hikerCell = hc[rint(o, hc.length)];
  }
  // remaining unassigned (shouldn't happen) -> grass
  for (let c = 0; c < N; c++) { if (g.type[c] === 255) g.type[c] = T.GRASS; }
  // v1.2 11.4: seg 3 keeps fuel for the firestorm: rows 0-7 at least 60% pine / brush
  if (ent0.storm) {
    const up = []; let have = 0;
    for (let c = 0; c < 8 * W; c++) { const t = g.type[c]; if (t === T.PINE || t === T.BRUSH) have++; else if ((t === T.GRASS || t === T.BROAD) && !g.trail[c] && !g.exit[c] && g.wetBase[c] < 0.3) up.push(c); }
    rshuffle(o, up);
    const need = Math.ceil(CFG.upperFuel * 8 * W);
    while (have < need && up.length) { const c = up.pop(); g.type[c] = rnext(o) < 0.7 ? T.PINE : T.BRUSH; have++; }
    if (have < need) return fail('upper_fuel');
  }
  for (let c = 0; c < N; c++) { g.orig[c] = g.type[c]; g.wet[c] = g.wetBase[c]; }

  // ---- fire entries ----
  const ent = CFG.entry[seg];
  const extra = players - 1;
  const topCols = [];
  const topCand = []; for (let x = 0; x < W; x++) if (BURNABLE[g.type[idx(x, 0)]]) topCand.push(x);
  rshuffle(o, topCand);
  const entries = [];
  // multiplayer: every extra keeper brings one more early fire source (DESIGN 6.2)
  const topTimes = ent.top.slice(); if (!ent.storm) for (let i = 0; i < extra; i++) topTimes.push(ent.top[0] + CFG.mpEntryGap * (i + 1));
  topTimes.sort((a, b) => a - b);
  for (let i = 0; i < topTimes.length && i < topCand.length; i++) { topCols.push(topCand[i]); entries.push({ c: idx(topCand[i], 0), t: topTimes[i], done: false }); }
  const sideX = rnext(o) < 0.5 ? 0 : W - 1;
  // seg 3 act 1 (v1.2): side sources in the lower half only (multiplayer extras go there too)
  const sideTimes = ent.side.slice(); // seg 3: multiplayer gets its extra pressure from the faster fire (mpFire), not extra act-1 sources
  const [sy0, sy1] = ent.storm ? [9, 13] : [2, 8];
  const usedSide = [];
  for (const t of sideTimes) {
    const sc = []; for (let y = sy0; y <= sy1; y++) { const c = idx(sideX, y); if (BURNABLE[g.type[c]] && g.type[c] !== T.HOUSE && !usedSide.includes(c) && (!ent.storm || far(c, houses, 3))) sc.push(c); }
    if (sc.length) { const c = sc[rint(o, sc.length)]; usedSide.push(c); entries.push({ c, t, done: false }); }
    else if (ent.storm) return fail('side_entry');
  }
  // seg 3 act 2: the whole top edge goes up at once
  if (ent.storm) for (let x = 0; x < W; x++) { const c = idx(x, 0); if (BURNABLE[g.type[c]]) entries.push({ c, t: CFG.stormT, done: false, storm: true }); }

  // keeper start: walkable cell 2 cells from the first house (first action = go knock)
  let keeperStart = -1;
  {
    const h = houses[0], hx = h % W, hy = (h / W) | 0;
    for (const [dx, dy] of [[2, 0], [-2, 0], [2, 1], [-2, 1], [0, 2], [1, 2], [-1, 2], [2, 2], [-2, 2], [1, 1], [-1, 1]]) {
      const nx = hx + dx, ny = hy + dy;
      if (inb(nx, ny) && !WALK_BLOCK[g.type[idx(nx, ny)]] && g.type[idx(nx, ny)] !== T.HOUSE && g.type[idx(nx, ny)] !== T.WATER) { keeperStart = idx(nx, ny); break; }
    }
    if (keeperStart < 0) return fail('kstart');
  }
  const m = { g, houses, items, exits, keeperStart, entries, hikerCell, trail, reason: null, seg, sideX };
  // ---- 7. validation ----
  // (a) every house can walk to an exit
  const wd = bfsDist(g, c => g.exit[c] === 1, c => !WALK_BLOCK[g.type[c]], true);
  for (const h of houses) if (wd[h] >= 999) { m.reason = 'house_unreachable'; return m; }
  if (wd[shed] >= 999) { m.reason = 'shed_unreachable'; return m; }
  // (b) natural barriers must not wall off the map: burnable path from top row to row H-5
  const fd = bfsDist(g, c => ((c / W) | 0) === 0 && !BARRIER[g.type[c]], c => !BARRIER[g.type[c]], false);
  let crosses = false; for (let x = 0; x < W; x++) if (fd[idx(x, H - 5)] < 999) crosses = true;
  if (!crosses) { m.reason = 'barrier_wall'; return m; }
  // (c) fire from the top edge needs >= 25 s to reach the nearest house
  const act1 = ent.storm ? entries.filter(e => !e.storm) : entries.filter(e => ((e.c / W) | 0) === 0);
  const fake = { g, seg, stormAt: -99, players, wind: { dir: ent.storm ? actWindDir(sideX) : 2, lvl: CFG.segWind[seg] }, entries: act1.map(e => ({ c: e.c, t: e.t, done: false })), bolts: [], segT: 0 };
  const eta = fireEta(fake, new Float32Array(N), { allEntries: true });
  let minH = Infinity; for (const h of houses) minH = Math.min(minH, eta[h]);
  m.minFireToHouse = minH;
  if (minH < CFG.minFireToHouse) { m.reason = 'fire_too_close'; return m; }
  // (d) seg 3: act 1 must leave the upper 8 rows for the firestorm (<= 15% burnt by stormT)
  if (ent.storm) {
    let burnt = 0; for (let c = 0; c < 8 * W; c++) if (eta[c] < CFG.stormT) burnt++;
    m.upperBurnt = burnt / (8 * W);
    if (m.upperBurnt > CFG.upperBurnMax) { m.reason = 'upper_burnt'; return m; }
  }
  return m;
}

// seg 3 act 1 wind: blows toward the outside edge the fire entered from (W when sideX = 0)
export const actWindDir = sideX => CFG.act1Along ? 2 : sideX === 0 ? 3 : 1;
function isFuel(t) { return t === T.GRASS || t === T.BRUSH || t === T.PINE || t === T.BROAD || t === 255; }
function adj4(c, f) { const x = c % W, y = (c / W) | 0; for (let d = 0; d < 4; d++) { const nx = x + DX[d], ny = y + DY[d]; if (inb(nx, ny) && f(idx(nx, ny))) return true; } return false; }
function cheb(a, b) { return Math.max(Math.abs((a % W) - (b % W)), Math.abs(((a / W) | 0) - ((b / W) | 0))); }

// BFS distance from cells where src(c) is true; pass(c) limits traversal; diag = 8-neighbour
export function bfsDist(g, src, pass = () => true, diag = false) {
  const d = new Int16Array(N).fill(999);
  const q = new Int16Array(N); let qh = 0, qt = 0;
  for (let c = 0; c < N; c++) if (src(c)) { d[c] = 0; q[qt++] = c; }
  const K = diag ? 8 : 4, DXx = diag ? DX8 : DX, DYy = diag ? DY8 : DY;
  while (qh < qt) {
    const c = q[qh++], x = c % W, y = (c / W) | 0;
    for (let k = 0; k < K; k++) {
      const nx = x + DXx[k], ny = y + DYy[k];
      if (!inb(nx, ny)) continue;
      const n = idx(nx, ny);
      if (d[n] !== 999 || !pass(n)) continue;
      d[n] = d[c] + 1; q[qt++] = n;
    }
  }
  return d;
}
