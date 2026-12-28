// Agents: keeper (path execution, cutting, momentum, tools, touches, self-preservation,
// down/respawn), villagers + hikers (knock, distance-field walking, smoke, down/revive,
// panic, dock/ferry). Pure functions over the plain-data world.
import { W, H, N, T, FS, DT, DX, DY, DX8, DY8, BURNABLE, VEG, CFG, CAUSE } from './const.js';
import { inb, Heap, nearBurning8, nearBurning4, burningWithin, ignite, extinguish, traceChain, fireLabel, crossPoint, hooks } from './fire.js';

const SQ2 = Math.SQRT2;
const heap = new Heap();
const _dist = new Float64Array(N), _prev = new Int16Array(N);

export const cheb = (a, b) => Math.max(Math.abs((a % W) - (b % W)), Math.abs(((a / W) | 0) - ((b / W) | 0)));
export const isAdj8 = (a, b) => a !== b && cheb(a, b) === 1;

function passable(g, c) {
  const t = g.type[c];
  return t !== T.ROCK && t !== T.RIVER && g.fs[c] === FS.NONE;
}
function walkMul(t) { return CFG.walkMul[t] ?? 1; }

// a burning cell the water bag can put out: grass, brush, and pine that is not yet a crown fire
export function doused(g, c) {
  const t = g.type[c];
  return t === T.GRASS || t === T.BRUSH || (t === T.PINE && g.age[c] < CFG.crownAge);
}

// time cost for the keeper to step a->b in a given mode
function keeperCost(g, a, b, mode, tool) {
  const t = g.type[b];
  const d = ((a % W) !== (b % W) && ((a / W) | 0) !== ((b / W) | 0)) ? SQ2 : 1;
  const v = CFG.keeperSpeed;
  let cost;
  if (mode === 'cut' && VEG[t]) cost = CFG.cut[t] * (tool === 'saw' ? 1 / CFG.sawSpeed : 1) + d / v;
  else if (mode === 'water') cost = d / v;
  else cost = d / (v * walkMul(t));
  if (g.heat[b] > 0.6) cost += 0.6;
  if (g.fs[b] === FS.BURN && mode !== 'water') cost += CFG.wetPassCost; // soaked keeper stepping through
  return cost;
}
// wet = keeper is soaked from the creek (DESIGN 3.2): may step through one burning grass cell
function keeperPass(g, c, mode, wet) {
  const t = g.type[c];
  if (t === T.ROCK || t === T.RIVER) return false;
  if (g.fs[c] === FS.EMBER) return false;
  if (g.fs[c] === FS.BURN) return (mode === 'water' && doused(g, c)) || (!!wet && t === T.GRASS);
  return true;
}

// Dijkstra first step from `from` toward `to` (8-neighbour). Returns -1 if unreachable.
export function nextHop(g, from, to, mode, tool, wet = false) {
  if (from === to) return to;
  if (isAdj8(from, to) && keeperPass(g, to, mode, wet)) return to;
  _dist.fill(Infinity); _prev.fill(-1);
  heap.clear(); _dist[from] = 0; heap.push(0, from);
  while (heap.n) {
    const a = heap.pop(), e = heap.lastKey;
    if (e > _dist[a]) continue;
    if (a === to) break;
    const x = a % W, y = (a / W) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k], ny = y + DY8[k];
      if (!inb(nx, ny)) continue;
      const b = ny * W + nx;
      if (!keeperPass(g, b, mode, wet)) continue;
      const ne = e + keeperCost(g, a, b, mode, tool);
      if (ne < _dist[b]) { _dist[b] = ne; _prev[b] = a; heap.push(ne, b); }
    }
  }
  if (_dist[to] === Infinity) return -1;
  let c = to;
  while (_prev[c] !== from && _prev[c] >= 0) c = _prev[c];
  return c;
}
// total keeper travel time estimate (used by bots)
export function travelTime(g, from, to, mode = 'walk') {
  if (from === to) return 0;
  _dist.fill(Infinity); heap.clear(); _dist[from] = 0; heap.push(0, from);
  while (heap.n) {
    const a = heap.pop(), e = heap.lastKey;
    if (e > _dist[a]) continue;
    if (a === to) return e;
    const x = a % W, y = (a / W) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k], ny = y + DY8[k];
      if (!inb(nx, ny)) continue;
      const b = ny * W + nx;
      if (!keeperPass(g, b, mode)) continue;
      const ne = e + keeperCost(g, a, b, mode, null);
      if (ne < _dist[b]) { _dist[b] = ne; heap.push(ne, b); }
    }
  }
  return Infinity;
}

// ---------------- keeper ----------------
export function makeKeeper(pid, c, idx) {
  return {
    pid, i: idx, c, nx: -1, prog: 0, mvDur: 0,
    wps: [], wi: 0, mode: 'idle', tool: null, pathId: 0,
    cutting: null, tools: [], streak: 0, lastCutT: -99, wetT: 0,
    down: false, downT: 0, standby: false, lastAct: -99,
    saved: 0, seals: 0, maxStreak: 0,
  };
}

export function giveTool(world, k, kind, ev) {
  const max = CFG.toolMax[kind];
  const have = k.tools.find(s => s.k === kind);
  if (have) { have.n = Math.round(max * 1.5); }
  else if (k.tools.length < 3) k.tools.push({ k: kind, n: max });
  else {
    let lo = 0; for (let i = 1; i < 3; i++) if (k.tools[i].n < k.tools[lo].n) lo = i;
    k.tools[lo] = { k: kind, n: max };
    ev.push({ type: 'slot_swap', pid: k.pid, slot: lo });
  }
  ev.push({ type: 'tool_get', pid: k.pid, k: kind });
}
export function toolSlot(k, kind) { return k.tools.find(s => s.k === kind && s.n > 0) || null; }

function useCharge(k, kind) {
  const s = toolSlot(k, kind); if (!s) return false;
  s.n--; return true;
}

// assign a drawn path (already snapped cells) to keeper
export function setPath(world, k, cells, tool, ev) {
  if (k.down || !cells.length) return;
  if (tool && !toolSlot(k, tool)) tool = null;
  k.cutting = null;
  k.wps = cells.slice(); k.wi = 0; k.tool = tool; k.mode = 'path'; k.pathId++;
  k.lastAct = world.t;
  ev.push({ type: 'path', pid: k.pid, cells: k.wps, tool });
}
export function setWalk(world, k, cell, ev) {
  if (k.down) return;
  k.cutting = null;
  if (cell === k.c) { k.wps = []; k.mode = 'idle'; ev.push({ type: 'stop', pid: k.pid }); return; }
  k.wps = [cell]; k.wi = 0; k.tool = null; k.mode = 'walk'; k.pathId++;
  ev.push({ type: 'walk', pid: k.pid, c: cell });
}

// player-made terrain changes of the last 1.5 s, kept so the seal check can ask
// "would the fire still get there without them?" (review 必修4)
export function noteChange(world, c, pid) {
  const g = world.g;
  world.recent.push([c, world.t, pid, g.type[c], g.wet[c]]);
}
function setDirt(world, c, pid) {
  const g = world.g;
  noteChange(world, c, pid);
  g.type[c] = T.DIRT; g.cut[c] = 1; g.heat[c] = 0;
  world.fd = 1;
}

function logBridge(world, k, tree, ev) {
  const g = world.g;
  const tx = tree % W, ty = (tree / W) | 0;
  // fall direction: away from the keeper first, then any
  const fx = Math.sign(tx - (k.c % W)), fy = Math.sign(ty - ((k.c / W) | 0));
  const dirs = [];
  for (let d = 0; d < 4; d++) if (DX[d] === fx && DY[d] === fy) dirs.push(d);
  for (let d = 0; d < 4; d++) if (!dirs.includes(d)) dirs.push(d);
  for (const d of dirs) {
    const wx = tx + DX[d], wy = ty + DY[d], bx = tx + 2 * DX[d], by = ty + 2 * DY[d];
    if (!inb(wx, wy) || !inb(bx, by)) continue;
    const w = wy * W + wx, b = by * W + bx;
    if (g.type[w] !== T.WATER) continue;
    const bt = g.type[b];
    if (bt === T.WATER || bt === T.RIVER || bt === T.ROCK) continue;
    g.type[w] = T.LOGB; g.wet[w] = 0.2; g.wetBase[w] = 0; world.fd = 1;
    ev.push({ type: 'log_bridge', c: w, from: tree });
    hooks.disc(world, ev, 'log_bridge', w);
    return true;
  }
  return false;
}

function finishCut(world, k, ev) {
  const g = world.g, cu = k.cutting;
  k.cutting = null;
  for (const c of [cu.c, cu.side]) {
    if (c < 0 || !VEG[g.type[c]] || g.fs[c] !== FS.NONE) continue;
    const t = g.type[c];
    setDirt(world, c, k.pid);
    ev.push({ type: 'cut', pid: k.pid, c, t, streak: k.streak });
    if (t === T.PINE || t === T.BROAD) logBridge(world, k, c, ev);
  }
  k.streak++; k.lastCutT = world.t; k.lastAct = world.t;
  if (k.streak > k.maxStreak) k.maxStreak = k.streak;
  world.lastPlayerAct = world.t;
}

function sawSide(world, a, b) {
  const g = world.g;
  const ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
  const dx = bx - ax, dy = by - ay;
  let cands;
  if (dx === 0) cands = [[bx - 1, by], [bx + 1, by]];
  else if (dy === 0) cands = [[bx, by - 1], [bx, by + 1]];
  else cands = [[bx, ay], [ax, by]];
  let best = -1, bd = Infinity;
  const fd = burnDist(g);
  for (const [x, y] of cands) {
    if (!inb(x, y)) continue;
    const c = y * W + x;
    if (!VEG[g.type[c]] || g.fs[c] !== FS.NONE) continue;
    const d = fd ? fd[c] : 0;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}

const _bd = new Int16Array(N);
function burnDist(g) {
  _bd.fill(999); const q = []; for (let c = 0; c < N; c++) if (g.fs[c] === FS.BURN) { _bd[c] = 0; q.push(c); }
  for (let i = 0; i < q.length; i++) { const c = q[i], x = c % W, y = (c / W) | 0; for (let d = 0; d < 4; d++) { const nx = x + DX[d], ny = y + DY[d]; if (!inb(nx, ny)) continue; const n = ny * W + nx; if (_bd[n] > _bd[c] + 1) { _bd[n] = _bd[c] + 1; q.push(n); } } }
  return _bd;
}
function cutDur(world, k, c, saw) {
  const g = world.g;
  let d = CFG.cut[g.type[c]] * Math.max(CFG.streakMin, 1 - CFG.streakStep * k.streak);
  if (nearBurning8(g, k.c)) d /= CFG.smokeCutMul;
  if (saw) d /= CFG.sawSpeed;
  return d;
}

function wetCell(world, k, c, ev) {
  const g = world.g;
  if (g.fs[c] === FS.BURN) {
    if (doused(g, c)) { extinguish(world, c); ev.push({ type: 'douse', c }); }
    else return;
  }
  if (BURNABLE[g.type[c]]) noteChange(world, c, k.pid);
  g.wet[c] = 1; g.heat[c] = 0; world.fd = 1;
  ev.push({ type: 'wet', pid: k.pid, c });
  // water runs downhill: lower 4-neighbours get 0.5
  const x = c % W, y = (c / W) | 0;
  for (let d = 0; d < 4; d++) {
    const nx = x + DX[d], ny = y + DY[d];
    if (!inb(nx, ny)) continue;
    const n = ny * W + nx;
    if (g.elev[n] < g.elev[c] && BURNABLE[g.type[n]] && g.fs[n] === FS.NONE && g.wet[n] < CFG.flowWet) {
      g.wet[n] = CFG.flowWet; ev.push({ type: 'wet_flow', c: n });
      hooks.disc(world, ev, 'wet_flow', n);
    }
  }
  world.lastPlayerAct = world.t;
}

function onArriveWaypoint(world, k, ev) {
  const g = world.g, c = k.c;
  if (k.mode !== 'path') return;
  if (k.tool === 'water') {
    if (useCharge(k, 'water')) { wetCell(world, k, c, ev); world.stats.toolUse.push({ t: world.t, seg: world.seg, k: 'water', pid: k.pid, danger: dangerCount(world) }); }
    else k.tool = null;
  } else if (k.tool === 'torch' && k.wi > 0) {
    const prev = k.wps[k.wi - 1];
    if (prev !== c && BURNABLE[g.type[prev]] && g.fs[prev] === FS.NONE && g.type[prev] !== T.HOUSE && g.type[prev] !== T.SHED) {
      if (useCharge(k, 'torch')) {
        ignite(world, prev, CAUSE.BACKFIRE, -1, ev);
        ev.push({ type: 'torch', pid: k.pid, c: prev });
        world.stats.toolUse.push({ t: world.t, seg: world.seg, k: 'torch', pid: k.pid, danger: dangerCount(world) });
        world.lastPlayerAct = world.t;
      } else k.tool = null;
    }
  }
}

export function keeperStep(world, k, ev) {
  const g = world.g;
  if (k.down) {
    k.downT -= DT;
    if (k.downT <= 0) respawn(world, k, ev);
    return;
  }
  if (k.wetT > 0) k.wetT = Math.max(0, k.wetT - DT);
  if (world.t - k.lastCutT > CFG.streakReset) k.streak = 0;
  keeperTouch(world, k, ev);
  if (k.cutting) {
    const cu = k.cutting;
    if (g.fs[cu.c] !== FS.NONE) { k.cutting = null; }
    else {
      cu.t += DT;
      if (cu.t >= cu.dur) finishCut(world, k, ev);
      return;
    }
  }
  if (k.nx >= 0) {
    if (!keeperPass(g, k.nx, k.mode === 'path' && k.tool === 'water' ? 'water' : 'walk', k.wetT > 0)) { k.nx = -1; k.prog = 0; }
    else {
      k.prog += DT / k.mvDur;
      if (k.prog < 1) return;
      const fromC = k.c;
      k.c = k.nx; k.nx = -1; k.prog = 0;
      arriveCell(world, k, fromC, ev);
    }
  }
  if (k.mode === 'idle') { selfPreserve(world, k, ev); return; }
  // advance waypoints
  while (k.wi < k.wps.length && k.c === k.wps[k.wi]) { onArriveWaypoint(world, k, ev); k.wi++; }
  if (k.wi >= k.wps.length) { finishPath(world, k, ev); return; }
  const tgt = k.wps[k.wi];
  const onPath = k.mode === 'path' && k.wi > 0;
  let mode = k.mode === 'walk' ? 'walk' : 'cut';
  let tool = k.mode === 'path' ? k.tool : null;
  if (tool === 'water') mode = onPath || k.wi === 0 && isAdj8(k.c, tgt) ? 'water' : 'walk';
  if (tool === 'torch') mode = 'walk';
  if (tool === 'saw' && !toolSlot(k, 'saw')) { tool = null; k.tool = null; }
  const hop = nextHop(g, k.c, tgt, mode, tool, k.wetT > 0);
  if (hop < 0) { k.wi++; return; }
  if (mode === 'cut' && VEG[g.type[hop]] && g.fs[hop] === FS.NONE) {
    const isWp = hop === tgt && k.mode === 'path';
    const saw = tool === 'saw' && isWp && useCharge(k, 'saw');
    if (saw) world.stats.toolUse.push({ t: world.t, seg: world.seg, k: 'saw', pid: k.pid, danger: dangerCount(world) });
    k.cutting = { c: hop, side: saw ? sawSide(world, k.c, hop) : -1, t: 0, dur: cutDur(world, k, hop, saw) };
    return;
  }
  if (mode === 'water' && g.fs[hop] === FS.BURN) {
    if (useCharge(k, 'water')) { wetCell(world, k, hop, ev); world.stats.toolUse.push({ t: world.t, seg: world.seg, k: 'water', pid: k.pid, danger: dangerCount(world) }); }
    else { k.wi++; }
    return;
  }
  startMove(world, k, hop, mode);
}

function startMove(world, k, hop, mode) {
  const g = world.g;
  const diag = (k.c % W) !== (hop % W) && ((k.c / W) | 0) !== ((hop / W) | 0);
  const d = diag ? SQ2 : 1;
  const mul = mode === 'water' || mode === 'cut' ? (g.type[hop] === T.WATER ? 0.5 : 1) : walkMul(g.type[hop]);
  k.nx = hop; k.prog = 0; k.mvDur = d / (CFG.keeperSpeed * mul);
}

function finishPath(world, k, ev) {
  k.mode = 'idle'; k.wps = []; k.wi = 0; k.tool = null;
  ev.push({ type: 'path_done', pid: k.pid });
}

function arriveCell(world, k, fromC, ev) {
  const g = world.g, t = g.type[k.c];
  if (g.fs[k.c] === FS.BURN && k.wetT > 0) {
    // soaked: walked through a burning grass cell; the soak is used up
    k.wetT = 0;
    ev.push({ type: 'wet_pass', pid: k.pid, c: k.c });
    hooks.disc(world, ev, 'creek_wet_pass', k.c);
  }
  if (t === T.WATER) {
    k.wetT = CFG.wetStatus;
    const s = k.tools.find(s => s.k === 'water'); if (s && s.n < CFG.toolMax.water) { s.n = CFG.toolMax.water; ev.push({ type: 'refill', pid: k.pid }); }
  }
  keeperTouch(world, k, ev);
}

// contact effects: knock, revive, pickup, hikers, well, teammates, black refuge
export function keeperTouch(world, k, ev) {
  const g = world.g, c = k.c;
  if (g.type[c] === T.WELL || cheb(c, world.wellC ?? -99) <= 1) {
    const s = k.tools.find(s => s.k === 'water'); if (s && s.n < CFG.toolMax.water) { s.n = CFG.toolMax.water; ev.push({ type: 'refill', pid: k.pid }); }
  }
  for (const it of world.items) {
    if (it.k === 'shed' && !it.taken && it.c === c) {
      it.taken = true; giveTool(world, k, it.tool, ev);
      ev.push({ type: 'shed', pid: k.pid, c, k: it.tool });
    }
  }
  for (const h of world.houses) {
    if (!h.knocked && cheb(h.c, c) <= CFG.knockR) knock(world, h, ev, k);
  }
  for (const v of world.vill) {
    if (v.st === 'down' && cheb(v.c, c) <= CFG.reviveR) {
      v.st = v.atDock ? 'dock' : 'walk'; v.smoke = CFG.smokeMax / 2; v.downT = 0; v.cause = null;
      ev.push({ type: 'revive', id: v.id, pid: k.pid });
    } else if (v.st === 'stranded' && cheb(v.c, c) <= 1) {
      v.st = 'walk'; v.by = k.pid; ev.push({ type: 'hiker_found', id: v.id, pid: k.pid });
    }
  }
  for (const o of world.keepers) {
    if (o !== k && o.down && cheb(o.c, c) <= 1) { o.down = false; o.downT = 0; ev.push({ type: 'k_revive', pid: o.pid, by: k.pid }); }
  }
  if (g.type[c] === T.BLACK && nearBurning8(g, c)) hooks.disc(world, ev, 'black_refuge', c);
}

export function knock(world, h, ev, k) {
  h.knocked = true; h.by = k ? k.pid : null;
  let i = 0;
  for (const v of world.vill) if (v.house === h.i && v.st === 'home') { v.leaveT = world.t + 0.4 + CFG.familyGap * i++; }
  ev.push({ type: 'knock', c: h.c, pid: k ? k.pid : null, panic: !k });
}

function selfPreserve(world, k, ev) {
  const g = world.g, c = k.c;
  const danger = cc => (g.fs[cc] !== FS.NONE ? 100 : 0) + (BURNABLE[g.type[cc]] ? (nearBurning4(g, cc) ? 5 : 0) + g.heat[cc] * 4 + 0.5 : 0) + (nearBurning8(g, cc) ? 0.3 : 0);
  if (!BURNABLE[g.type[c]] && g.fs[c] === FS.NONE) return;
  // soaked from the creek: he can take one grass fire, so he holds his ground on grass
  if (k.wetT > 0 && g.type[c] === T.GRASS) return;
  const here = danger(c);
  if (here < 2) return;
  let best = -1, bd = here;
  const x = c % W, y = (c / W) | 0;
  for (let i = 0; i < 8; i++) {
    const nx = x + DX8[i], ny = y + DY8[i];
    if (!inb(nx, ny)) continue;
    const n = ny * W + nx;
    if (!passable(g, n)) continue;
    const d = danger(n);
    if (d < bd - 0.5) { bd = d; best = n; }
  }
  if (best >= 0) { startMove(world, k, best, 'walk'); ev.push({ type: 'dodge', pid: k.pid, c: best }); }
}

export function keeperDown(world, k, label, ev, chain) {
  if (k.down) return;
  k.down = true; k.downT = CFG.keeperDown; k.cutting = null; k.nx = -1; k.prog = 0;
  k.wps = []; k.mode = 'idle'; k.tool = null; k.streak = 0;
  world.stats.downs.push({ t: world.t, seg: world.seg, pid: k.pid, label, c: k.c });
  ev.push({ type: 'k_down', pid: k.pid, c: k.c, label, chain: chain || [] });
}

// DESIGN 3.4: get up after 5 s on the safe cell nearest to the exit (walking distance)
function respawn(world, k, ev) {
  const best = safeNearExit(world, -1);
  k.down = false; k.downT = 0; k.c = best; k.nx = -1; k.prog = 0; k.mode = 'idle';
  ev.push({ type: 'k_up', pid: k.pid, c: best });
}
// safe = walkable, not burning, no burning 8-neighbour, low heat. BFS from the exits.
// near >= 0: the safe cell nearest to `near` instead (standby).
export function safeNearExit(world, near) {
  const g = world.g;
  const seen = new Uint8Array(N); const q = [];
  if (near >= 0) { q.push(near); seen[near] = 1; } else for (const e of world.exits) { q.push(e); seen[e] = 1; }
  for (let qi = 0; qi < q.length; qi++) {
    const c = q[qi];
    if (passable(g, c) && g.type[c] !== T.HOUSE && g.type[c] !== T.WATER && !nearBurning8(g, c) && g.heat[c] < 0.3) return c;
    const x = c % W, y = (c / W) | 0;
    for (let i = 0; i < 8; i++) { const nx = x + DX8[i], ny = y + DY8[i]; if (!inb(nx, ny)) continue; const n = ny * W + nx; if (seen[n] || g.type[n] === T.ROCK || g.type[n] === T.RIVER) continue; seen[n] = 1; q.push(n); }
  }
  return near >= 0 ? near : world.exits[0];
}

// 6.2 standby (guest offline > 4 s): path cleared, walk to the nearest safe cell and wait.
export function setStandby(world, pid, on) {
  const k = world.keepers.find(k => k.pid === pid);
  if (!k || !!k.standby === !!on) return;
  k.standby = !!on;
  if (!on || k.down) return;
  k.cutting = null; k.tool = null;
  const c = safeNearExit(world, k.c);
  if (c === k.c) { k.wps = []; k.wi = 0; k.mode = 'idle'; }
  else { k.wps = [c]; k.wi = 0; k.mode = 'walk'; k.pathId++; }
}

// villagers currently in danger (smoke, down, next to fire) - stats only
export function dangerCount(world) {
  let n = 0;
  for (const v of world.vill) if (!v.hiker && isActive(v) && (v.smoke > 0 || v.st === 'down' || nearBurning8(world.g, v.c))) n++;
  return n;
}

// ---------------- villagers ----------------
export function makeVillager(id, seg, house, c, hiker = false) {
  return { id, seg, house, c, nx: -1, prog: 0, mvDur: 0, st: hiker ? 'hidden' : 'home', smoke: 0, downT: 0,
    leaveT: Infinity, panic: 0, hiker, wave: false, atDock: false, cause: null, label: null, at: -1 };
}

// villager cost of entering cell b
function villCost(g, b, panic) {
  const t = g.type[b];
  if (t === T.ROCK || t === T.RIVER || g.fs[b] !== FS.NONE) return Infinity;
  if (panic) return 1;
  let c;
  if (t === T.DIRT || t === T.ROAD || t === T.SAND) c = 0.7;
  else if (t === T.BLACK || t === T.BRIDGE || t === T.LOGB) c = 0.8;
  else if (g.trail[b]) c = 0.8;
  else if (t === T.GRASS) c = CFG.offTrail[0];
  else if (t === T.BRUSH) c = CFG.offTrail[1];
  else if (t === T.PINE || t === T.BROAD) c = CFG.offTrail[2];
  else if (t === T.WATER) c = CFG.offTrail[3];
  else c = 1.1;
  const h = g.heat[b];
  if (h > 0.6) c += 6; else if (h > 0.3) c += 2;
  if (nearBurning4(g, b)) c += 4; else if (nearBurning8(g, b)) c += 1.5;
  return c;
}

// distance-to-exit field for villagers (reverse Dijkstra from exits)
const _vcost = new Float32Array(N);
export function villField(world, out, panic) {
  const g = world.g;
  for (let c = 0; c < N; c++) _vcost[c] = villCost(g, c, panic);
  out.fill(Infinity); heap.clear();
  for (const c of world.exits) { if (g.fs[c] === FS.NONE) { out[c] = 0; heap.push(0, c); } }
  while (heap.n) {
    const b = heap.pop(), e = heap.lastKey;
    if (e > out[b] + 1e-6) continue;
    const cb = _vcost[b];
    if (cb === Infinity) continue;
    const x = b % W, y = (b / W) | 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k], ny = y + DY8[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const a = ny * W + nx;
      const t = g.type[a];
      if (t === T.ROCK || t === T.RIVER) continue;
      const ne = e + (k & 1 ? SQ2 : 1) * cb;
      if (ne < out[a]) { out[a] = ne; heap.push(ne, a); }
    }
  }
  return out;
}

const ACTIVE = { home: 1, walk: 1, down: 1, dock: 1, stranded: 1 };
export function isActive(v) { return ACTIVE[v.st] === 1; }

function smokeNear(world, c) {
  const g = world.g;
  if (nearBurning8(g, c)) return true;
  const w = world.wind;
  if (w.lvl >= 2) {
    const x = c % W, y = (c / W) | 0;
    // smoke reaches as far upwind as the wind level; the firestorm's smoke is a 3-wide band (v1.2)
    const reach = w.lvl >= 3 && world.stormAt >= 0 ? CFG.stormSmokeReach : 2, wide = w.lvl >= 3 && world.stormAt >= 0 ? 1 : 0;
    for (let s = 1; s <= reach; s++) for (let o = -wide; o <= wide; o++) {
      const ux = x - DX[w.dir] * s + DY[w.dir] * o, uy = y - DY[w.dir] * s + DX[w.dir] * o;
      if (inb(ux, uy) && g.fs[uy * W + ux] === FS.BURN) return true;
    }
  }
  return false;
}

export function villagerStep(world, v, ev) {
  const g = world.g;
  if (!isActive(v)) return;
  // smoke (DESIGN 3.4)
  if (smokeNear(world, v.c)) { v.smoke += DT; v.wave = true; }
  else v.smoke = Math.max(0, v.smoke - DT);
  if (v.st === 'down') {
    v.downT -= DT;
    if (v.downT <= 0) loseVillager(world, v, v.cause === 'gas' ? 'gas' : 'smoke', ev, null);
    return;
  }
  if (v.smoke >= CFG.smokeMax) { villagerDown(world, v, 'smoke', ev); return; }
  if (v.st === 'home') {
    const h = world.houses[v.house];
    if (!h.knocked && burningWithin(g, h.c, CFG.panicR)) {
      knock(world, h, ev, null);
      for (const u of world.vill) if (u.house === h.i && u.st === 'home') u.panic = CFG.panicT;
    }
    if (world.t >= v.leaveT) { v.st = 'walk'; ev.push({ type: 'leave', id: v.id }); }
    return;
  }
  if (v.st === 'stranded' || v.st === 'dock') return;
  // walking
  if (v.panic > 0) v.panic = Math.max(0, v.panic - DT);
  if (v.nx >= 0) {
    if (g.fs[v.nx] !== FS.NONE) { v.nx = -1; v.prog = 0; }
    else {
      v.prog += DT / v.mvDur;
      if (v.prog < 1) return;
      v.c = v.nx; v.nx = -1; v.prog = 0;
      if (g.type[v.c] === T.BLACK && nearBurning8(g, v.c)) hooks.disc(world, ev, 'black_refuge', v.c);
    }
  }
  if (g.exit[v.c]) {
    if (world.seg < 2) { saveVillager(world, v, ev); return; }
    v.st = 'dock'; v.atDock = true; ev.push({ type: 'dock', id: v.id }); return;
  }
  const f = v.panic > 0 ? world.fieldP : world.field;
  const x = v.c % W, y = (v.c / W) | 0;
  let best = -1, bf = f[v.c];
  for (let k = 0; k < 8; k++) {
    const nx = x + DX8[k], ny = y + DY8[k];
    if (!inb(nx, ny)) continue;
    const n = ny * W + nx;
    if (g.fs[n] !== FS.NONE) continue;
    const t = g.type[n]; if (t === T.ROCK || t === T.RIVER) continue;
    if (f[n] < bf - 1e-6) { bf = f[n]; best = n; }
  }
  if (best < 0 || bf === Infinity) { v.wave = true; return; }
  // stop and wave instead of stepping next to fire (panicked villagers don't)
  // (a soaked cell that is warm but will not catch does not stop them)
  if (v.panic <= 0 && (nearBurning4(g, best) || (g.heat[best] > CFG.villStopHeat && g.wet[best] < 0.5))) { v.wave = true; return; }
  v.wave = false;
  const diag = (v.c % W) !== (best % W) && ((v.c / W) | 0) !== ((best / W) | 0);
  v.nx = best; v.prog = 0;
  const tb = g.type[best], road = tb === T.DIRT || tb === T.BLACK ? CFG.villRoadMul : 1; // R1: your line is their road
  v.mvDur = (diag ? SQ2 : 1) / (CFG.keeperSpeed * CFG.villMul * (v.hiker ? CFG.hikerMul : 1) * walkMul(tb) * road);
}

export function villagerDown(world, v, cause, ev) {
  if (v.st === 'down' || !isActive(v)) return;
  v.atDock = v.st === 'dock';
  v.st = 'down'; v.downT = CFG.villDownT; v.cause = cause; v.nx = -1; v.prog = 0;
  ev.push({ type: 'v_down', id: v.id, c: v.c, cause });
}

export function saveVillager(world, v, ev) {
  v.st = 'saved';
  // credit (results screen, multiplayer): whoever knocked on the family's door / found the hiker
  const by = v.hiker ? v.by : (world.houses[v.house] && world.houses[v.house].by);
  const k = by != null && world.keepers.find(q => q.pid === by); if (k) k.saved++;
  if (v.hiker) world.stats.hikers++; else { world.stats.saved++; world.segStats[world.seg].saved++; }
  ev.push({ type: 'saved', id: v.id, hiker: v.hiker });
}

// label: 'smoke' | 'timeout' | 'down' | null (fire: derive from the ignition chain)
export function loseVillager(world, v, label, ev, fireCell) {
  if (v.st === 'saved' || v.st === 'lost') return;
  const g = world.g;
  let chain = [], at = -1, from = -1;
  if (label === null) {
    chain = traceChain(g, fireCell, 12);
    label = fireLabel(world, chain);
    ({ at, from } = crossPoint(g, chain));
    // v1.2 11.3: no player line anywhere near the chain -> 無防線, not 缺口
    if (label === 'gap' && at < 0) label = 'noline';
  }
  v.st = 'lost'; v.label = label; v.at = at; v.nx = -1;
  const rec = { t: world.t, seg: world.seg, id: v.id, label, at, from, c: v.c, chain, hiker: v.hiker };
  if (!v.hiker) { world.stats.lost++; world.segStats[world.seg].lost++; world.stats.losses.push(rec); }
  else world.stats.hikersLost++;
  ev.push({ type: 'lost', ...rec });
}
