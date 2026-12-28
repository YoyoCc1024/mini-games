// Bot policies (DESIGN 8.1). Bots only emit what a phone player can: a drawn path
// (<= 40 cells, optionally started from a tool slot), a tap on a cell, a camp pick.
// The harness in index.js enforces >= 0.6 s between actions and 250 ms reaction delay.
//
// policy object: { name, decide(world, pid, mem) -> input | null }
//   input = { k:'path', c:[[x,y]...], tool } | { k:'tap', x, y } | { k:'camp', pick }
import { W, H, N, T, FS, DX, DY, DX8, DY8, BURNABLE, VEG, CFG, TOOLS } from './const.js';
import { fireEta, inb, nearBurning4, nearBurning8 } from './fire.js';
import { travelTime, toolSlot, cheb, isActive } from './agents.js';
import { snapPath } from './world.js';
import { makeRng } from './rng.js';

const ETA = new Float32Array(N), PREV = new Int16Array(N);
const xy = c => [c % W, (c / W) | 0];
const pathOf = cells => cells.map(xy);
const tap = c => ({ k: 'tap', x: c % W, y: (c / W) | 0 });
const P = (cells, tool = null) => ({ k: 'path', c: pathOf(cells), tool });

// ------------------------------------------------------------------ analysis
export function analyze(world, pid, eopts = {}) {
  const k = world.keepers.find(k => k.pid === pid);
  fireEta(world, ETA, { prev: PREV, ...eopts });
  const g = world.g;
  const targets = []; // {c, kind, ref, eta}
  for (const h of world.houses) {
    const home = world.vill.filter(v => v.house === h.i && v.seg === world.seg && v.st === 'home' && !v.hiker).length;
    if (home) targets.push({ c: h.c, kind: 'house', ref: h, n: home, eta: ETA[h.c] });
  }
  for (const v of world.vill) {
    if (v.hiker && v.st !== 'walk' && v.st !== 'down') continue;
    if (v.st === 'walk' || v.st === 'down' || v.st === 'dock') {
      targets.push({ c: v.c, kind: v.st === 'down' ? 'down' : 'vill', ref: v, n: 1, eta: ETA[v.c] });
      // smoke zone: burnable 8-neighbours (and 2 cells upwind at wind >= 2)
      if (v.st !== 'walk' || v.wave) {
        const [x, y] = xy(v.c), wd = world.wind;
        const zone = [];
        for (let i = 0; i < 8; i++) zone.push([x + DX8[i], y + DY8[i]]);
        if (wd.lvl >= 2) for (let s2 = 1; s2 <= 2; s2++) zone.push([x - DX[wd.dir] * s2, y - DY[wd.dir] * s2]);
        for (const [zx, zy] of zone) {
          if (!inb(zx, zy)) continue;
          const zc = zy * W + zx;
          if (BURNABLE[g.type[zc]] && g.fs[zc] === FS.NONE && ETA[zc] < 40) targets.push({ c: zc, kind: 'smoke', ref: v, n: 1, eta: ETA[zc] });
        }
      }
      if (v.st === 'walk') {
        // upcoming route cells (descend the villager field), weighted by when they get there
        let c = v.c;
        for (let i = 1; i <= 10; i++) {
          const nxt = descend(world, c); if (nxt < 0) break; c = nxt;
          const arrive = i / (CFG.keeperSpeed * CFG.villMul);
          if (ETA[c] < arrive + 8) targets.push({ c, kind: 'route', ref: v, n: 1, eta: ETA[c], arrive });
        }
      }
    }
  }
  return { k, g, eta: ETA, prev: PREV, targets };
}

function descend(world, c) {
  const f = world.field, g = world.g;
  const x = c % W, y = (c / W) | 0;
  let best = -1, bf = f[c];
  for (let i = 0; i < 8; i++) {
    const nx = x + DX8[i], ny = y + DY8[i]; if (!inb(nx, ny)) continue;
    const n = ny * W + nx; if (g.fs[n] !== FS.NONE) continue;
    if (f[n] < bf - 1e-6) { bf = f[n]; best = n; }
  }
  return best;
}

// effective urgency of a target: seconds of slack before fire arrives
function slack(t) { return t.kind === 'route' ? t.eta - t.arrive : t.eta; }

// frontier of the fire at time T1: unburnt burnable cells with eta >= T1 touching (4-nbr)
// a cell with eta < T1. With wind >= 2 also the spot-landing cells.
function frontierSet(world, eta, prev, T1) {
  const g = world.g, set = new Uint8Array(N);
  for (let c = 0; c < N; c++) {
    if (!BURNABLE[g.type[c]] || g.fs[c] !== FS.NONE || eta[c] < T1 || eta[c] === Infinity) continue;
    if (g.type[c] === T.HOUSE || g.type[c] === T.SHED) continue;
    const x = c % W, y = (c / W) | 0;
    let on = false;
    for (let d = 0; d < 4 && !on; d++) { const nx = x + DX[d], ny = y + DY[d]; if (inb(nx, ny) && eta[ny * W + nx] < T1) on = true; }
    if (!on && prev[c] >= 0 && eta[prev[c]] < T1) on = true;
    if (on) set[c] = 1;
  }
  return set;
}

// pick up to `max` frontier cells connected (8-nbr) to `seed`, ordered along the curve
function frontierStroke(set, seed, max) {
  if (!set[seed]) {
    // nearest frontier cell to the seed
    let best = -1, bd = 99;
    for (let c = 0; c < N; c++) if (set[c] && cheb(c, seed) < bd) { bd = cheb(c, seed); best = c; }
    if (best < 0 || bd > 3) return [];
    seed = best;
  }
  const bfs = (from, lim) => {
    const d = new Int16Array(N).fill(-1); d[from] = 0; const q = [from];
    for (let i = 0; i < q.length && q.length < lim; i++) {
      const c = q[i], x = c % W, y = (c / W) | 0;
      for (let k = 0; k < 8; k++) { const nx = x + DX8[k], ny = y + DY8[k]; if (!inb(nx, ny)) continue; const n = ny * W + nx; if (!set[n] || d[n] >= 0) continue; d[n] = d[c] + 1; q.push(n); }
    }
    return q;
  };
  const sel = bfs(seed, max);
  const inSel = new Uint8Array(N); for (const c of sel) inSel[c] = 1;
  const a = sel[sel.length - 1];
  // order from endpoint a through the selection
  const d = new Int16Array(N).fill(-1); d[a] = 0; const q = [a];
  for (let i = 0; i < q.length; i++) {
    const c = q[i], x = c % W, y = (c / W) | 0;
    for (let k = 0; k < 8; k++) { const nx = x + DX8[k], ny = y + DY8[k]; if (!inb(nx, ny)) continue; const n = ny * W + nx; if (!inSel[n] || d[n] >= 0) continue; d[n] = d[c] + 1; q.push(n); }
  }
  return q;
}

// widen a stroke on the far side from the fire (downwind/higher eta) for wind >= 2
function widen(world, eta, cells, w) {
  const g = world.g, out = [];
  const have = new Set(cells);
  for (let i = cells.length - 1; i >= 0; i--) {
    const c = cells[i], x = c % W, y = (c / W) | 0;
    let best = -1, be = -1;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d]; if (!inb(nx, ny)) continue;
      const n = ny * W + nx;
      if (have.has(n) || !VEG[g.type[n]] || g.fs[n] !== FS.NONE) continue;
      if (eta[n] > eta[c] && eta[n] > be) { be = eta[n]; best = n; }
    }
    if (best >= 0 && w >= 2) { out.push(best); have.add(best); }
  }
  return out;
}

// build a cut (or tool) line protecting target t. Returns {cells, T1} or null.
function planLine(world, A, t, opt = {}) {
  const { k, eta, prev } = A;
  const g = world.g;
  // walk the fire path back from the target
  const chain = [];
  let c = t.c, guard = 0;
  while (c >= 0 && eta[c] > 0 && guard++ < 60) { chain.push(c); c = prev[c]; }
  if (!chain.length) return null;
  const cutT = opt.cutPer ?? 0.3;
  let pick = -1;
  const startAt = opt.skip ?? 1;
  for (let i = Math.min(startAt, chain.length - 1); i < chain.length; i++) {
    const cc = chain[i];
    if (g.type[cc] === T.HOUSE || !VEG[g.type[cc]]) continue;
    const arr = travelTime(g, k.c, cc, 'walk') + cutT * 8;
    if (eta[cc] - arr >= (opt.margin ?? 2)) { pick = cc; break; }
  }
  if (pick < 0) return null;
  const T1 = eta[pick] + (opt.T1off || 0);
  const set = frontierSet(world, eta, prev, T1);
  const w = world.wind.lvl;
  const maxLen = opt.maxLen || (w >= 2 && !opt.saw ? 18 : 30);
  let cells = frontierStroke(set, pick, maxLen);
  if (!cells.length) return null;
  if (w >= 2 && !opt.saw && !opt.noWiden) cells = cells.concat(widen(world, eta, cells, w));
  // start from the end nearer to the keeper
  if (cells.length > 1 && cheb(k.c, cells[cells.length - 1]) < cheb(k.c, cells[0]) && !opt.saw) cells.reverse();
  else if (cells.length > 1 && cheb(k.c, cells[cells.length - 1]) < cheb(k.c, cells[0])) cells.reverse();
  return { cells: snapPath(pathOf(cells), 40), T1, pick };
}

function nearestBurning(g, c) {
  let best = -1, bd = 99;
  for (let i = 0; i < N; i++) if (g.fs[i] === FS.BURN) { const d = cheb(i, c); if (d < bd) { bd = d; best = i; } }
  return best;
}

// ------------------------------------------------------------------ camp choice
// a human needs a few seconds to read three cards
export const CAMP_READ = 5;
let _campLook = null;
export function _setCampLook(fn) { _campLook = fn; }
// style: 'look' (evaluate each card by playing the next segment's opening on unseen maps,
// see index.js campLook), 'random', 'torch' (lazy4), 'first'
function campDecide(world, pid, mem, style) {
  if (world.camp.picked[pid] != null) return null;
  if (CFG.campT - world.camp.t < CAMP_READ) return null;
  let pick = 0;
  if (style === 'random') pick = mem.rng.int(3);
  else if (style === 'torch') { const i = world.camp.offers[pid].indexOf('torch'); pick = i >= 0 ? i : 0; }
  else if (style === 'look') pick = _campLook(world, pid, mem.campTrials ?? 1, mem.campHorizon ?? 60);
  return { k: 'camp', pick };
}

// ------------------------------------------------------------------ team play (multiplayer only)
// Only what is on screen: teammates' positions and the dashed routes they have drawn.
function mates(world, k) { return world.keepers.filter(o => o !== k && !o.down && !o.standby); }
const routeEnd = o => o.mode !== 'idle' && o.wps.length ? o.wps[o.wps.length - 1] : -1;
// a teammate is already heading to this house (route ends next to it)
function houseTaken(world, k, h) { for (const o of mates(world, k)) { const e = routeEnd(o); if (e >= 0 && cheb(e, h.c) <= 1) return true; } return false; }
// a teammate's drawn route already covers most of this line
function lineTaken(world, k, cells) {
  if (cells.length < 2) return false;
  for (const o of mates(world, k)) { if (o.mode === 'idle' || o.wps.length < 2) continue; const set = new Set(o.wps.slice(o.wi)); let n = 0; for (const c of cells) if (set.has(c)) n++; if (n >= cells.length * 0.5) return true; }
  return false;
}
// someone else stands clearly nearer to this cell
function nearerMate(world, k, c) { const d = cheb(k.c, c); return mates(world, k).some(o => (o.mode === 'idle' || o.mode === 'walk') && cheb(o.c, c) + 3 < d); }

// ------------------------------------------------------------------ normal
// returns {inp, prio, tag}
export function normalPlan(world, pid, mem, A, style = {}) {
  const { k, g, eta, targets } = A;
  if (!k || k.down) return null;
  const w = world.wind.lvl;
  // 1. revive the downed (villagers + teammates)
  for (const v of world.vill) {
    if (v.st !== 'down') continue;
    const tt = travelTime(g, k.c, v.c, 'walk');
    if (tt + 0.5 < v.downT) {
      // water the burning cells around them first if we can and it's hot
      return { inp: tap(v.c), prio: 9, tag: 'revive:' + v.id };
    }
  }
  // 2. water: villagers in smoke next to burning grass/brush
  const ws = toolSlot(k, 'water');
  if (ws && !style.noWater) {
    for (const v of world.vill) {
      if (!isActive(v) || v.st === 'home' || v.smoke < 2.5) continue;
      const cells = [];
      const [x, y] = xy(v.c);
      for (let i = 0; i < 8; i++) { const nx = x + DX8[i], ny = y + DY8[i]; if (!inb(nx, ny)) continue; const n = ny * W + nx; if (g.fs[n] === FS.BURN && (g.type[n] === T.GRASS || g.type[n] === T.BRUSH)) cells.push(n); }
      if (cells.length && cheb(k.c, v.c) <= 6) {
        const path = snapPath(pathOf(cells.sort((a, b) => cheb(k.c, a) - cheb(k.c, b))), Math.min(10, ws.n));
        return { inp: P(path, 'water'), prio: 8, tag: 'douse:' + v.id };
      }
    }
  }
  // 3. threats
  const threats = targets.filter(t => slack(t) < 45).sort((a, b) => slack(a) - slack(b) - (b.n - a.n) * 2);
  const team = world.keepers.length > 1;
  let unknocked = world.houses.filter(h => !h.knocked && world.vill.some(v => v.house === h.i && v.seg === world.seg && v.st === 'home'));
  if (team) unknocked = unknocked.filter(h => !houseTaken(world, k, h));
  unknocked.sort((a, b) => eta[a.c] - eta[b.c]);
  // urgent knock: house about to be hit
  for (const h of unknocked) {
    const tt = travelTime(g, k.c, h.c, 'walk');
    if (eta[h.c] < tt + 12) return { inp: tap(h.c), prio: 7, tag: 'knock:' + h.i };
  }
  // defensive lines
  for (const t of threats) {
    if (t.kind === 'house' && eta[t.c] > 30) continue;
    // emergency tools when a line is infeasible
    let plan = planLine(world, A, t, { saw: w >= 2 && !!toolSlot(k, 'saw') });
    if (team && plan && plan.cells.length && lineTaken(world, k, plan.cells)) continue;
    const flare = toolSlot(k, 'flare');
    if (!plan || w >= 3) {
      if (flare && (slack(t) < 8 || w >= 3) && !style.noFlare) {
        const fp = flarePlan(world, A, t);
        if (fp) return { inp: { k: 'path', c: pathOf(fp), tool: 'flare' }, prio: 8, tag: 'flare' };
      }
      const torch = toolSlot(k, 'torch');
      if (torch && w >= 2 && !style.noTorch) {
        const tp = planLine(world, A, t, { margin: 1, skip: 1, maxLen: torch.n + 1, noWiden: true, T1off: 0 });
        if (tp && tp.cells.length >= 3 && nearDist(world, tp.cells) <= CFG.bfRange) return { inp: P(tp.cells, 'torch'), prio: 6, tag: 'torch' };
      }
      if (!plan && ws) {
        const wp = planLine(world, A, t, { margin: 0.5, skip: 0, cutPer: 0, maxLen: Math.min(10, ws.n), noWiden: true });
        if (wp) return { inp: P(wp.cells, 'water'), prio: 6, tag: 'wetline' };
      }
    }
    const torchS = toolSlot(k, 'torch');
    if (plan && torchS && !style.noTorch && plan.cells.length >= 12) {
      // a long line through forest close to the fire: burn a black band instead (backfire)
      const tp = planLine(world, A, t, { margin: 1, skip: 1, maxLen: Math.min(torchS.n + 1, 9), noWiden: true });
      if (tp && tp.cells.length >= 4 && nearDist(world, tp.cells) <= CFG.bfRange - 1) return { inp: P(tp.cells, 'torch'), prio: 5, tag: 'torch2' };
    }
    if (plan && plan.cells.length) {
      const tool = w >= 2 && toolSlot(k, 'saw') ? 'saw' : null;
      return { inp: P(plan.cells, tool), prio: slack(t) < 15 ? 6 : 4, tag: 'line:' + plan.pick };
    }
  }
  // 3b. refill the water bag at a nearby creek/pond when calm
  if (ws && ws.n < CFG.toolMax.water && !style.noWater && (!threats.length || slack(threats[0]) > 25)) {
    let best = -1, bd = 4;
    for (let c = 0; c < N; c++) if (g.type[c] === T.WATER && cheb(c, k.c) < bd) { bd = cheb(c, k.c); best = c; }
    if (best >= 0) return { inp: tap(best), prio: 2, tag: 'refill' };
  }
  // 4. knock next house (in a team: leave the ones a teammate stands much nearer to)
  if (unknocked.length) { const h = (team && unknocked.find(h => !nearerMate(world, k, h.c))) || unknocked[0]; return { inp: tap(h.c), prio: 3, tag: 'knock:' + h.i }; }
  // 5. hikers
  for (const v of world.vill) if (v.hiker && v.st === 'stranded' && !style.noHikers) return { inp: tap(v.c), prio: 2, tag: 'hiker' };
  // 6. shed pickup when nothing else to do
  for (const it of world.items) if (it.k === 'shed' && !it.taken && eta[it.c] > 15) return { inp: tap(it.c), prio: 1, tag: 'shed' };
  // 7. nothing urgent: prepare a line early for the next thing the fire will reach
  if (!style.noPrep) {
    const later = targets.filter(t => slack(t) >= 45 && slack(t) < (world.seg === 2 ? CFG.prepSlack3 ?? 240 : 120)).sort((a, b) => slack(a) - slack(b));
    for (const t of later.slice(0, team ? 4 : 2)) {
      const plan = planLine(world, A, t, { margin: 6 });
      if (plan && plan.cells.length >= 3 && !plan.cells.every(c => g.cut[c]) && !(team && lineTaken(world, k, plan.cells))) return { inp: P(plan.cells, null), prio: 1, tag: 'prep:' + plan.pick };
    }
    // 8. seg 3 act 1: every seg 3 ends in the firestorm from the top edge (the game says so: the
    // horizon, the story), so a calm keeper cuts the dock's line early against a storm-wind fire
    if (world.seg === 2 && world.stormAt < 0 && !style.noStormPrep) {
      const B = analyze(world, pid, { allEntries: true, wind: { dir: 2, lvl: 3 } });
      const ts = B.targets.filter(t => slack(t) >= 20).sort((a, b) => slack(a) - slack(b));
      for (const t of ts.slice(0, team ? 4 : 3)) {
        const plan = planLine(world, B, t, { margin: 4 });
        if (plan && plan.cells.length >= 3 && !plan.cells.every(c => g.cut[c]) && !(team && lineTaken(world, k, plan.cells))) return { inp: P(plan.cells, null), prio: 1, tag: 'storm:' + plan.pick };
      }
    }
  }
  return null;
}

function nearDist(world, cells) {
  const g = world.g; let best = 99;
  for (const c of cells) for (let i = 0; i < N; i++) if (g.fs[i] === FS.BURN && !g.bf[i]) best = Math.min(best, Math.abs((c % W) - (i % W)) + Math.abs(((c / W) | 0) - ((i / W) | 0)));
  return best;
}

// flare: straight line (<=7) covering the most burning/near-burning cells upstream of the target
function flarePlan(world, A, t) {
  const g = world.g, eta = A.eta;
  let best = null, bs = 0;
  const [tx, ty] = xy(t.c);
  for (let len = 4; len <= 7; len++) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    for (let oy = -4; oy <= 4; oy++) for (let ox = -4; ox <= 4; ox++) {
      const x0 = tx + ox, y0 = ty + oy, x1 = x0 + dx * (len - 1), y1 = y0 + dy * (len - 1);
      if (!inb(x0, y0) || !inb(x1, y1)) continue;
      let s = 0;
      for (let i = 0; i < len; i++) { const c = (y0 + dy * i) * W + x0 + dx * i; if (g.fs[c] === FS.BURN) s += 2; else if (eta[c] < 6) s += 1; }
      if (s > bs) { bs = s; best = [(y0) * W + x0, y1 * W + x1]; }
    }
  }
  if (!best || bs < 4) return null;
  return best;
}

function makeNormal(name = 'normal', style = {}) {
  return {
    name,
    decide(world, pid, mem) {
      if (world.phase === 'camp') return campDecide(world, pid, mem, style.camp || 'look');
      if (world.phase !== 'play') return null;
      const A = analyze(world, pid);
      const plan = normalPlan(world, pid, mem, A, style);
      return commit(world, A.k, mem, plan);
    },
  };
}

// avoid thrashing: only replace an in-progress task with a higher-priority or different-urgent one
function commit(world, k, mem, plan) {
  if (!plan) return null;
  const busy = k.mode !== 'idle' && !k.down;
  if (busy && mem.task) {
    if (plan.tag === mem.task.tag) return null;
    if (plan.prio <= mem.task.prio && world.t - mem.task.t < 12) return null;
  }
  mem.task = { tag: plan.tag, prio: plan.prio, t: world.t };
  return plan.inp;
}

// ------------------------------------------------------------------ random
function makeRandom() {
  return {
    name: 'random',
    decide(world, pid, mem) {
      const r = mem.rng;
      if (world.phase === 'camp') return campDecide(world, pid, mem, 'random');
      if (world.phase !== 'play') return null;
      if (world.t < (mem.next || 0)) return null;
      mem.next = world.t + r.range(0.6, 3);
      const k = world.keepers.find(k => k.pid === pid);
      if (r.next() < 0.4) return { k: 'tap', x: r.int(W), y: r.int(H) };
      // random scribble
      const pts = []; let x = r.int(W), y = r.int(H); const n = 2 + r.int(6);
      for (let i = 0; i < n; i++) { pts.push([x, y]); x = Math.max(0, Math.min(W - 1, x + r.int(9) - 4)); y = Math.max(0, Math.min(H - 1, y + r.int(9) - 4)); }
      let tool = null;
      if (k.tools.length && r.next() < 0.3) tool = r.pick(k.tools).k;
      return { k: 'path', c: pts, tool };
    },
  };
}

// ------------------------------------------------------------------ lazy bots
function knockNext(world, A) {
  const un = world.houses.filter(h => !h.knocked && world.vill.some(v => v.house === h.i && v.seg === world.seg && v.st === 'home'));
  un.sort((a, b) => A.eta[a.c] - A.eta[b.c]);
  return un[0] || null;
}

function makeLazy1() { // 2-wide horizontal line above the houses, then knock, then wait below the line
  return {
    name: 'lazy1_line',
    decide(world, pid, mem) {
      if (world.phase === 'camp') return campDecide(world, pid, mem, 'random');
      if (world.phase !== 'play') return null;
      const k = world.keepers.find(k => k.pid === pid);
      if (k.down) return null;
      if (mem.seg !== world.seg) { mem.seg = world.seg; mem.stage = 0; }
      const top = Math.min(...world.houses.map(h => (h.c / W) | 0));
      const r = Math.max(1, top - 2);
      if (mem.stage === 0) {
        mem.stage = 1;
        const pts = [[0, r], [W - 1, r], [W - 1, r + 1], [0, r + 1]];
        return { k: 'path', c: pts, tool: null };
      }
      if (k.mode !== 'idle') return null;
      const A = analyze(world, pid);
      const h = knockNext(world, A);
      if (h) return { k: 'tap', x: h.c % W, y: (h.c / W) | 0 };
      if (mem.stage === 1) { mem.stage = 2; return { k: 'tap', x: k.c % W, y: Math.min(H - 1, r + 3) }; }
      return null;
    },
  };
}

function makeLazy2() { // safe zones around houses, knock only after the fire has passed (or late)
  return {
    name: 'lazy2_safezone',
    decide(world, pid, mem) {
      if (world.phase === 'camp') return campDecide(world, pid, mem, 'random');
      if (world.phase !== 'play') return null;
      const k = world.keepers.find(k => k.pid === pid);
      if (k.down || k.mode !== 'idle') return null;
      if (mem.seg !== world.seg) { mem.seg = world.seg; mem.ringed = []; }
      const g = world.g;
      for (const h of world.houses) {
        if (mem.ringed.includes(h.i)) continue;
        mem.ringed.push(h.i);
        const [x, y] = xy(h.c);
        const ring = [[x - 1, y - 1], [x + 1, y - 1], [x + 1, y + 1], [x - 1, y + 1], [x - 1, y - 1]].map(([a, b]) => [Math.max(0, Math.min(W - 1, a)), Math.max(0, Math.min(H - 1, b))]);
        return { k: 'path', c: ring, tool: null };
      }
      const late = world.segT > CFG.segLimit[world.seg] - 70;
      for (const h of world.houses) {
        if (h.knocked) continue;
        let fireNear = false;
        const [x, y] = xy(h.c);
        for (let yy = y - 4; yy <= y + 4; yy++) for (let xx = x - 4; xx <= x + 4; xx++) if (inb(xx, yy) && g.fs[yy * W + xx] === FS.BURN) fireNear = true;
        const anyFire = world.entries.some(e => e.done);
        if (late || (anyFire && !fireNear && mem.fireSeen?.[h.i])) return { k: 'tap', x, y };
        if (fireNear) { mem.fireSeen = mem.fireSeen || {}; mem.fireSeen[h.i] = 1; }
      }
      return null;
    },
  };
}

function makeLazy3() { // only taps: knock and revive
  return {
    name: 'lazy3_escort',
    decide(world, pid, mem) {
      if (world.phase === 'camp') return campDecide(world, pid, mem, 'random');
      if (world.phase !== 'play') return null;
      const k = world.keepers.find(k => k.pid === pid);
      if (k.down) return null;
      const A = analyze(world, pid);
      for (const v of world.vill) if (v.st === 'down' && travelTime(A.g, k.c, v.c) + 0.5 < v.downT) return commit(world, k, mem, { inp: tap(v.c), prio: 9, tag: 'rv' + v.id });
      const h = knockNext(world, A);
      if (h) return commit(world, k, mem, { inp: tap(h.c), prio: 3, tag: 'kn' + h.i });
      for (const v of world.vill) if (v.hiker && v.st === 'stranded') return commit(world, k, mem, { inp: tap(v.c), prio: 2, tag: 'hk' });
      return null;
    },
  };
}

function makeLazy4() { // backfire spam: torch toward the fire whenever possible, otherwise cut toward it
  return {
    name: 'lazy4_backfire',
    decide(world, pid, mem) {
      if (world.phase === 'camp') return campDecide(world, pid, mem, 'torch');
      if (world.phase !== 'play') return null;
      const k = world.keepers.find(k => k.pid === pid);
      if (k.down || k.mode !== 'idle') return null;
      const A = analyze(world, pid);
      const h = knockNext(world, A);
      if (h) return { k: 'tap', x: h.c % W, y: (h.c / W) | 0 };
      for (const it of world.items) if (it.k === 'shed' && !it.taken) return tap(it.c);
      const f = nearestBurning(world.g, k.c);
      if (f < 0) return null;
      const [kx, ky] = xy(k.c), [fx, fy] = xy(f);
      const torch = toolSlot(k, 'torch');
      const len = torch ? Math.min(torch.n + 1, 8) : 10;
      const d = Math.max(1, cheb(k.c, f));
      const ex = Math.round(kx + (fx - kx) * Math.min(1, (len - 1) / d)), ey = Math.round(ky + (fy - ky) * Math.min(1, (len - 1) / d));
      // a perpendicular sweep near the keeper, heading toward the fire
      const px = -(fy - ky), py = fx - kx, pl = Math.hypot(px, py) || 1;
      const sx = Math.round(ex + px / pl * 3), sy = Math.round(ey + py / pl * 3), tx = Math.round(ex - px / pl * 3), ty = Math.round(ey - py / pl * 3);
      return { k: 'path', c: [[kx, ky], [sx, sy], [tx, ty]].map(([a, b]) => [Math.max(0, Math.min(W - 1, a)), Math.max(0, Math.min(H - 1, b))]), tool: torch ? 'torch' : null };
    },
  };
}

// ------------------------------------------------------------------ explorer (M4)
function makeExplorer() {
  const base = makeNormal('explore', {});
  return {
    name: 'explore',
    decide(world, pid, mem) {
      if (world.phase !== 'play') return base.decide(world, pid, mem);
      const k = world.keepers.find(k => k.pid === pid);
      const d = world.stats.disc, g = world.g, r = mem.rng;
      if (!k.down && k.mode === 'idle' && r.next() < 0.35) {
        // try something not yet seen
        if (!d.black_refuge) { for (let c = 0; c < N; c++) if (g.type[c] === T.BLACK && nearBurning8(g, c) && cheb(c, k.c) <= 6) return tap(c); }
        if (!d.log_bridge) { for (let c = 0; c < N; c++) if ((g.type[c] === T.PINE || g.type[c] === T.BROAD) && g.fs[c] === 0 && cheb(c, k.c) <= 8) { const [x, y] = xy(c); for (let q = 0; q < 4; q++) { const nx = x + DX[q], ny = y + DY[q]; if (inb(nx, ny) && g.type[ny * W + nx] === T.WATER) return P([c]); } } }
        if (!d.wet_flow && toolSlot(k, 'water')) { for (let c = 0; c < N; c++) if (BURNABLE[g.type[c]] && g.fs[c] === 0 && cheb(c, k.c) <= 4) { const [x, y] = xy(c); if (y < H - 1 && g.elev[c + W] < g.elev[c] && BURNABLE[g.type[c + W]]) return P([c], 'water'); } }
        if (!d.backfire_collide && toolSlot(k, 'torch')) {
          const A = analyze(world, pid);
          for (const t of A.targets) { const tp = planLine(world, A, t, { margin: 0.5, maxLen: 8, noWiden: true }); if (tp && nearDist(world, tp.cells) <= 4) return P(tp.cells, 'torch'); }
        }
      }
      return base.decide(world, pid, mem);
    },
  };
}

// ------------------------------------------------------------------ smart (lookahead)
// normal bot + every 2 s: 6 candidate actions, each simulated 15 s ahead (normal bot
// continuing), pick the one with the fewest losses. Uses simulateAhead from index.js.
let _ahead = null;
export function _setAhead(fn) { _ahead = fn; }

function candidates(world, pid, mem, A) {
  const out = [];
  const base = normalPlan(world, pid, mem, A, {});
  if (base) out.push(base);
  const k = A.k, g = world.g;
  out.push(null); // keep doing what we are doing
  const h = knockNext(world, A);
  if (h) out.push({ inp: tap(h.c), prio: 3, tag: 'knock:' + h.i });
  const threats = A.targets.filter(t => slack(t) < 60).sort((a, b) => slack(a) - slack(b));
  const w = world.wind.lvl;
  for (const t of threats.slice(0, 3)) {
    for (const off of [0, 4]) {
      const pl = planLine(world, A, t, { T1off: off, skip: off ? 2 : 1, saw: w >= 2 && !!toolSlot(k, 'saw') });
      if (pl) out.push({ inp: P(pl.cells, w >= 2 && toolSlot(k, 'saw') ? 'saw' : null), prio: 5, tag: 'line:' + pl.pick + ':' + off });
    }
    if (toolSlot(k, 'flare')) { const fp = flarePlan(world, A, t); if (fp) out.push({ inp: { k: 'path', c: pathOf(fp), tool: 'flare' }, prio: 8, tag: 'flare' }); }
    if (toolSlot(k, 'torch')) { const tp = planLine(world, A, t, { margin: 1, maxLen: toolSlot(k, 'torch').n + 1, noWiden: true }); if (tp && nearDist(world, tp.cells) <= CFG.bfRange) out.push({ inp: P(tp.cells, 'torch'), prio: 6, tag: 'torch' }); }
    if (toolSlot(k, 'water')) { const wp = planLine(world, A, t, { margin: 0.5, skip: 0, cutPer: 0, maxLen: 10, noWiden: true }); if (wp) out.push({ inp: P(wp.cells, 'water'), prio: 6, tag: 'wetline' }); }
  }
  // dedupe by tag, keep 6
  const seen = new Set(), res = [];
  for (const c of out) { const tag = c ? c.tag : 'none'; if (seen.has(tag)) continue; seen.add(tag); res.push(c); if (res.length >= 6) break; }
  return res;
}

function makeSmart() {
  const normal = makeNormal('normal', {});
  return {
    name: 'smart',
    decide(world, pid, mem) {
      if (world.phase === 'camp') { mem.campTrials = 3; mem.campHorizon = 90; return normal.decide(world, pid, mem); }
      if (world.phase !== 'play') return null;
      const k = world.keepers.find(k => k.pid === pid);
      if (k.down) return null;
      if (world.t < (mem.nextLook || 0)) {
        // between lookaheads behave like the normal bot
        return normal.decide(world, pid, mem);
      }
      mem.nextLook = world.t + 2;
      const A = analyze(world, pid);
      const cands = candidates(world, pid, mem, A);
      if (cands.length <= 1) return normal.decide(world, pid, mem);
      let best = null, bs = Infinity;
      for (const c of cands) {
        const s = _ahead(world, pid, c ? c.inp : null, 15);
        if (s < bs - 1e-9) { bs = s; best = c; }
      }
      if (!best) return null;
      mem.task = { tag: best.tag, prio: best.prio, t: world.t };
      return best.inp;
    },
  };
}

export function makeBot(name) {
  switch (name) {
    case 'random': return makeRandom();
    case 'normal': return makeNormal('normal');
    case 'smart': return makeSmart();
    case 'lazy1': return makeLazy1();
    case 'lazy2': return makeLazy2();
    case 'lazy3': return makeLazy3();
    case 'lazy4': return makeLazy4();
    case 'explore': return makeExplorer();
    default: throw new Error('bot ' + name);
  }
}
export const BOTS = ['random', 'normal', 'smart', 'lazy1', 'lazy2', 'lazy3', 'lazy4', 'explore'];
export { makeRng };
