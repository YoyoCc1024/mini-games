// World: createWorld / step / snapshot / restore. Segments, schedule (fire entry,
// wind shifts, lightning, hikers, firestorm), inputs (path / tap / camp), tools,
// helicopter, gas canister, ferry, seal detection, camp, end conditions, stats.
import { W, H, N, T, FS, DT, FIRE_EVERY, FDT, DX, DY, DX8, DY8, BURNABLE, VEG, CFG, CAUSE, TOOLS } from './const.js';
import { rnext, rint, rrange, rshuffle } from './rng.js';
import { genSegment, actWindDir } from './map.js';
import { fireTick, fireEta, ignite, extinguish, hooks, nearBurning4, nearBurning8, traceChain, fireLabel, crossPoint, inb } from './fire.js';
import { makeKeeper, keeperStep, setPath, setWalk, giveTool, toolSlot, keeperDown, makeVillager, villagerStep, villField,
  loseVillager, saveVillager, villagerDown, isActive, cheb, dangerCount, noteChange, setStandby } from './agents.js';
import { pack, unpack, packSegEnd } from './pack.js';
export { setStandby };

export const SEG_NAMES = ['松嶺上村', '溪谷木橋', '河口渡船'];

const _eta = new Float32Array(N), _eta2 = new Float32Array(N);

// ---------------------------------------------------------------- create
function emptyWorld(seed, pids) {
  const players = pids.length;
  let total = 0;
  for (let s = 0; s < 3; s++) { total += CFG.famSizes[s].reduce((a, b) => a + b, 0) + 2 * Math.min(CFG.mpHouseMax, players - 1); }
  return {
    v: 2, seed: seed >>> 0, rs: (seed >>> 0) ^ 0x9E3779B9, players, pids,
    phase: 'play', seg: 0, t: 0, segT: 0, steps: 0, introT: 0, hikerT: Infinity,
    g: null, wind: { dir: 2, lvl: 1, next: null, lastChangeT: -99 }, stormAt: -99,
    entries: [], winds: [], bolts: [], events: [], heli: [],
    keepers: pids.map((p, i) => makeKeeper(p, 0, i)),
    vill: [], houses: [], items: [], exits: [], wellC: -99, hikerCell: -1,
    ferry: null, field: new Float32Array(N), fieldP: new Float32Array(N), fd: 1, fpOk: 0,
    recent: [], sealCool: {}, lastPlayerAct: -99,
    bag: [], total, need: Math.ceil(total * CFG.winPct - 1e-9),
    camp: null, ack: {}, result: null, nextId: 0, segEnd: [null, null, null],
    segStats: [0, 1, 2].map(() => ({ n: 0, saved: 0, lost: 0, rem: 0, seals: 0, dur: 0 })),
    stats: { saved: 0, lost: 0, hikers: 0, hikersLost: 0, seals: 0, losses: [], downs: [], disc: {}, discT: {},
      toolUse: [], picks: [], pressure: [], maxStreak: 0, bolts: 0, windShifts: 0 },
    mapInfo: [],
  };
}
export function createWorld(seed, opts = {}) {
  let pids = Array.isArray(opts.pids) && opts.pids.length ? opts.pids.slice(0, 4).map(String) : null;
  const players = Math.max(1, Math.min(4, pids ? pids.length : (opts.players | 0) || 1));
  if (!pids) pids = Array.from({ length: players }, (_, i) => 'p' + i);
  const world = emptyWorld(seed, pids);
  world.bag = rshuffle(world, TOOLS.slice());
  loadSegment(world, 0);
  return world;
}

function drawBag(world) {
  if (!world.bag.length) world.bag = rshuffle(world, TOOLS.slice());
  return world.bag.shift();
}

function loadSegment(world, seg) {
  const m = genSegment(world.seed, seg, world.players);
  world.seg = seg; world.segT = 0; world.phase = 'play';
  world.g = m.g;
  world.mapInfo[seg] = { attempts: m.attempts, valid: m.valid, minFire: m.minFireToHouse };
  world.houses = m.houses.map((c, i) => ({ i, c, knocked: false }));
  world.exits = m.exits;
  world.items = m.items.map(it => ({ ...it }));
  for (const it of world.items) if (it.k === 'shed') {
    if (seg === 0) { it.tool = 'water'; const i = world.bag.indexOf('water'); if (i >= 0) world.bag.splice(i, 1); } // dealt from the bag
    else it.tool = drawBag(world);
  }
  const well = world.items.find(i => i.k === 'well'); world.wellC = well ? well.c : -99;
  world.entries = m.entries.map(e => ({ ...e, warned: false }));
  world.hikerCell = m.hikerCell;
  world.heli = []; world.recent = []; world.sealCool = {}; world.stormAt = -99;
  world.ferry = seg === 2 ? { st: 'away', t: 0, wait: 0, load: 0 } : null;
  // villagers (ids continue across segments)
  world.vill = world.vill.filter(v => false);
  const fams = CFG.famSizes[seg].slice();
  while (fams.length < world.houses.length) fams.push(2);
  world.houses.forEach((h, i) => { for (let k = 0; k < fams[i]; k++) world.vill.push(makeVillager(world.nextId++, seg, i, h.c)); });
  world.segStats[seg].n = world.vill.filter(v => v.seg === seg).length;
  if (seg === 1 && m.hikerCell >= 0) for (let k = 0; k < 2; k++) world.vill.push(makeVillager(world.nextId++, seg, -1, m.hikerCell, true));
  // keepers
  const starts = [m.keeperStart];
  { const x = m.keeperStart % W, y = (m.keeperStart / W) | 0;
    for (let i = 0; i < 8 && starts.length < world.keepers.length; i++) { const nx = x + DX8[i], ny = y + DY8[i]; if (inb(nx, ny)) { const c = ny * W + nx; const t = world.g.type[c]; if (t !== T.ROCK && t !== T.RIVER && t !== T.WATER && t !== T.HOUSE) starts.push(c); } }
    while (starts.length < world.keepers.length) starts.push(m.keeperStart); }
  world.keepers.forEach((k, i) => {
    Object.assign(k, { c: starts[i], nx: -1, prog: 0, wps: [], wi: 0, mode: 'idle', tool: null, cutting: null, down: false, downT: 0, wetT: 0, streak: 0 });
  });
  // wind + schedule
  // seg 3 act 1 (v1.2): wind blows out toward the side the fire comes from, so it stays in that third
  world.wind = { dir: CFG.entry[seg].storm ? actWindDir(m.sideX) : 2, lvl: CFG.segWind[seg], next: null, lastChangeT: -99 };
  const boltMul = Math.pow(0.85, world.players - 1);
  world.winds = CFG.windChanges[seg].map(t => ({ t: t + rrange(world, -10, 10), done: false, warned: false, storm: false }));
  if (seg === 2) world.winds.push({ t: CFG.stormT, done: false, warned: false, storm: true });
  world.winds.sort((a, b) => a.t - b.t);
  const bt = CFG.bolts[seg].map(t => t * boltMul + rrange(world, -8, 8));
  if (seg === 2) for (let t = CFG.stormT + 6; t < CFG.segLimit[seg] - 5; t += CFG.boltEveryStorm * boltMul) bt.push(t + rrange(world, -2, 2));
  world.bolts = bt.map(t => ({ t, c: -1, warned: false, done: false }));
  // v1.2 11.4 ember rain: every emberEvery s during the storm, 1-2 landing spots, each warned like a bolt
  if (seg === 2) for (let t = CFG.stormT + 2; t < CFG.segLimit[seg] - 5; t += CFG.emberEvery * CFG.emberMp[Math.min(4, world.players || 1) - 1]) { const n = rnext(world) < 0.5 ? 2 : 1; for (let i = 0; i < n; i++) world.bolts.push({ t: t + i * 0.6, c: -1, warned: false, done: false, ember: true }); }
  world.hikerT = seg === 1 ? CFG.hikerT + rrange(world, -10, 10) : Infinity;
  // v1.2: the radio flare now arrives with the firestorm (see schedule), not at the start of seg 3
  world.introT = CFG.segIntro; // camera slide + title card: the world waits
  world.events.push({ type: 'seg_start', seg, name: SEG_NAMES[seg], intro: CFG.segIntro });
  world.fd = 1; world.fpOk = 0;
  computeFields(world);
}

// ---------------------------------------------------------------- hooks
hooks.onIgnite = (world, c, ev) => {
  const g = world.g;
  ev.push({ type: 'ignite', c, cause: g.ignCause[c] });
  for (const k of world.keepers) {
    if (k.down || k.c !== c) continue;
    if (k.wetT > 0 && g.type[c] === T.GRASS) { k.wetT = 0; hooks.disc(world, ev, 'creek_wet_pass', c); ev.push({ type: 'wet_pass', pid: k.pid, c }); continue; }
    const chain = traceChain(g, c, 10);
    let kl = fireLabel(world, chain); if (kl === 'gap' && crossPoint(world.g, chain).at < 0) kl = 'noline';
    keeperDown(world, k, kl, ev, chain);
  }
  for (const v of world.vill) {
    if (!isActive(v) || v.c !== c) continue;
    if (v.st === 'home' && g.type[c] !== T.HOUSE) continue;
    loseVillager(world, v, null, ev, c);
  }
  if (g.type[c] === T.SHED) for (const it of world.items) if (it.k === 'shed' && it.c === c && !it.taken) { it.taken = true; it.burned = true; }
};
hooks.onBurnout = () => {};
hooks.disc = (world, ev, name, c) => {
  const d = world.stats.disc;
  if (!d[name]) { world.stats.discT[name] = world.t; ev.push({ type: 'disc', name, c }); }
  d[name] = (d[name] || 0) + 1;
};

// ---------------------------------------------------------------- inputs
// Bresenham-connected 8-neighbour cell list from sampled points, <= max cells.
// Points are validated (finite numbers, clamped to just outside the map) so a broken or
// hostile input can never hang the host (review 必修1).
const clampPt = p => {
  if (!Array.isArray(p) || p.length < 2) return null;
  const x = +p[0], y = +p[1];
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [Math.max(-1, Math.min(W, Math.round(x))), Math.max(-1, Math.min(H, Math.round(y)))];
};
export function snapPath(pts, max = 40) {
  const out = [];
  if (!Array.isArray(pts)) return out;
  max = Math.max(0, Math.min(40, max | 0));
  const push = (x, y) => { if (!inb(x, y)) return; const c = y * W + x; if (out[out.length - 1] !== c) out.push(c); };
  let prev = null;
  for (let i = 0; i < pts.length && i < 80 && out.length < max; i++) {
    const p = clampPt(pts[i]);
    if (!p) continue;
    if (!prev) { push(p[0], p[1]); prev = p; continue; }
    let [x0, y0] = prev; const [x1, y1] = p; prev = p;
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    for (let guard = 0; guard <= W + H + 4 && !(x0 === x1 && y0 === y1); guard++) {
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
      push(x0, y0);
      if (out.length >= max) break;
    }
  }
  return out.slice(0, max);
}
export function straightLine(pts, max = CFG.flareLen) {
  if (!Array.isArray(pts)) return [];
  const ok = pts.slice(0, 80).map(clampPt).filter(Boolean);
  if (!ok.length) return [];
  return snapPath([ok[0], ok[ok.length - 1]], max);
}

// validate one network/bot input; returns a clean copy or null (review 必修1)
const TOOLSET = new Set(TOOLS);
export function cleanInput(world, inp) {
  if (!inp || typeof inp !== 'object') return null;
  const pid = inp.pid == null ? world.pids[0] : String(inp.pid).slice(0, 64);
  if (!world.pids.includes(pid)) return null;
  const out = { pid, k: inp.k };
  if (inp.id != null) { const id = +inp.id; if (!Number.isFinite(id) || id < 0 || id > 1e9) return null; out.id = Math.floor(id); }
  if (inp.k === 'camp') { const p = +inp.pick; out.pick = Number.isFinite(p) ? Math.max(0, Math.min(2, Math.floor(p))) : 0; return out; }
  if (inp.k === 'tap') {
    const x = +inp.x, y = +inp.y;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    out.x = Math.round(x); out.y = Math.round(y);
    return inb(out.x, out.y) ? out : null;
  }
  if (inp.k === 'path') {
    if (!Array.isArray(inp.c)) return null;
    out.c = inp.c.slice(0, 80).map(clampPt).filter(Boolean);
    if (!out.c.length) return null;
    out.tool = TOOLSET.has(inp.tool) ? inp.tool : null;
    return out;
  }
  return null;
}

function handleInput(world, raw, ev) {
  const inp = cleanInput(world, raw);
  if (!inp) return;
  const pid = inp.pid;
  if (inp.id != null) { if ((world.ack[pid] ?? -1) >= inp.id) return; world.ack[pid] = inp.id; }
  const k = world.keepers.find(k => k.pid === pid);
  if (!k) return;
  if (inp.k === 'camp') {
    if (world.phase !== 'camp' || world.camp.picked[pid] != null) return;
    campPick(world, k, inp.pick, ev);
    return;
  }
  if (world.phase !== 'play') return;
  if (k.standby) setStandby(world, pid, false);
  if (inp.k === 'path') {
    const pts = inp.c;
    if (inp.tool === 'flare') {
      const cells = straightLine(pts);
      const s = toolSlot(k, 'flare');
      if (!s || !cells.length || k.down) return;
      s.n--;
      world.heli.push({ cells, t: world.t + CFG.flareDelay, pid, done: false });
      world.stats.toolUse.push({ t: world.t, seg: world.seg, k: 'flare', pid, danger: dangerCount(world) });
      ev.push({ type: 'flare', pid, cells, at: world.t + CFG.flareDelay });
      return;
    }
    const cells = snapPath(pts, 40);
    if (!cells.length) return;
    setPath(world, k, cells, inp.tool, ev);
  } else if (inp.k === 'tap') {
    setWalk(world, k, inp.y * W + inp.x, ev);
  }
}

// ---------------------------------------------------------------- step
export function step(world, inputs) {
  const ev = world.events; // events emitted between steps (seg_start etc.) flush here
  world.events = [];
  if (inputs) for (const inp of inputs) handleInput(world, inp, ev);
  if (world.phase === 'end') return ev;
  if (world.phase === 'camp') { campStep(world, ev); world.t += DT; world.steps++; return ev; }
  if (world.introT > 0) { world.introT -= DT; world.t += DT; world.steps++; return ev; }
  world.t += DT; world.segT += DT; world.steps++;
  schedule(world, ev);
  if (world.steps % FIRE_EVERY === 0) {
    fireTick(world, ev);
    gasTick(world, ev);
    world.fd = 1;
  }
  heliTick(world, ev);
  for (const k of world.keepers) keeperStep(world, k, ev);
  for (const v of world.vill) villagerStep(world, v, ev);
  if (world.ferry) ferryStep(world, ev);
  if (world.steps % 10 === 0) sealCheck(world, ev);
  if (world.steps % 20 === 0) pressureSample(world);
  checkEnd(world, ev);
  if (world.phase === 'play') computeFields(world);
  return ev;
}

// Villager distance fields are a pure function of the grid. They are refreshed at the end
// of any step that changed the grid (fd = dirty), so a world rebuilt from a snapshot can
// recompute them and continue identically.
function needPanic(world) {
  return world.vill.some(v => v.panic > 0 && (v.st === 'walk' || v.st === 'home')) || world.vill.some(v => v.st === 'home' && world.houses[v.house] && !world.houses[v.house].knocked);
}
function computeFields(world) {
  if (world.fd) { villField(world, world.field, false); world.fpOk = 0; }
  world.fd = 0;
  if (!world.fpOk && needPanic(world)) { villField(world, world.fieldP, true); world.fpOk = 1; }
}

function schedule(world, ev) {
  const g = world.g, t = world.segT;
  for (const e of world.entries) {
    // every fire source (top edge and side) glows on its edge cell with a countdown first
    if (!e.warned && t >= e.t - CFG.entryWarn) { e.warned = true; ev.push({ type: 'entry_warn', c: e.c, in: Math.max(0, e.t - t), side: ((e.c / W) | 0) > 0 }); }
    if (e.done || t < e.t) continue;
    e.done = true;
    if (BURNABLE[g.type[e.c]] && g.fs[e.c] === FS.NONE) { ignite(world, e.c, CAUSE.EDGE, -1, ev); ev.push({ type: 'entry', c: e.c }); }
  }
  for (const w of world.winds) {
    if (w.done) continue;
    if (!w.warned && t >= w.t - (w.storm ? CFG.stormWarn : CFG.windWarn)) {
      w.warned = true;
      const cur = world.wind.dir;
      if (w.storm) { w.dir = 2; w.lvl = 3; }   // v1.2: the storm wind blows down toward the dock
      else {
        if (cur === 2) w.dir = rnext(world) < 0.5 ? 1 : 3;
        else w.dir = rnext(world) < 0.6 ? 2 : (cur + 2) & 3;
        w.lvl = world.wind.lvl;
      }
      world.wind.next = { dir: w.dir, lvl: w.lvl, t: world.t + (w.t - t) };
      ev.push({ type: w.storm ? 'storm_warn' : 'wind_warn', dir: w.dir, lvl: w.lvl, in: w.t - t });
    }
    if (t >= w.t) {
      w.done = true;
      const dir = w.dir;
      const lvl = w.storm ? 3 : Math.max(world.wind.lvl, w.lvl);
      // the firestorm is its own event, not a "wind shift" label source (review-1 應修9)
      world.wind = { dir, lvl, next: null, lastChangeT: w.storm ? world.wind.lastChangeT : world.t };
      if (w.storm) world.stormAt = world.t; else world.stats.windShifts++;
      ev.push({ type: w.storm ? 'storm' : 'wind', dir, lvl });
      // the radio flare (helicopter) is the storm's tool (v1.2 11.4)
      if (w.storm) for (const k of world.keepers) giveTool(world, k, 'flare', ev);
    }
  }
  for (const b of world.bolts) {
    if (b.done) continue;
    if (!b.warned && t >= b.t - CFG.boltWarn) {
      b.warned = true; b.c = b.ember ? pickEmber(world) : pickBolt(world);
      if (b.c < 0) { b.done = true; continue; }
      ev.push({ type: b.ember ? 'ember_warn' : 'bolt_warn', c: b.c, in: b.ember ? CFG.emberWarn : CFG.boltWarn });
    }
    if (b.warned && t >= b.t) {
      b.done = true;
      if (BURNABLE[g.type[b.c]] && g.fs[b.c] === FS.NONE && !(b.ember && personAt(world, b.c))) ignite(world, b.c, b.ember ? CAUSE.SPOT : CAUSE.LIGHTNING, -1, ev);
      if (!b.ember) world.stats.bolts++;
      ev.push({ type: b.ember ? 'ember' : 'bolt', c: b.c });
    }
  }
  if (world.hikerT >= 0 && t >= world.hikerT) {
    world.hikerT = Infinity;
    for (const v of world.vill) if (v.hiker && v.st === 'hidden') v.st = 'stranded';
    ev.push({ type: 'hikers', c: world.hikerCell });
  }
  // seg 3: once every family is at the dock (or gone), two hikers signal from high on the mountain,
  // so the wait for the ferry is a last run through the burnt forest, not dead time.
  // hikerT = -n counts the pairs that already came (it travels in the snapshot).
  // A new pair can turn up (up to hiker3Waves) once the last pair is at the dock, until hiker3Last.
  const wave = world.hikerT === Infinity ? 0 : -world.hikerT;
  if (world.seg === 2 && wave < CFG.hiker3Waves && t >= CFG.hiker3T && (wave === 0 || t < CFG.hiker3Last) &&
      world.vill.every(v => v.seg !== 2 || (v.hiker ? v.st !== 'stranded' : v.st !== 'home' && v.st !== 'walk' && v.st !== 'down'))) {
    world.hikerT = -(wave + 1);
    const c = hiker3Cell(world);
    if (c >= 0) {
      for (let k = 0; k < 2; k++) { const v = makeVillager(world.nextId++, 2, -1, c, true); v.st = 'stranded'; world.vill.push(v); }
      world.hikerCell = c; ev.push({ type: 'hikers', c });
    }
  }
}
// farthest walkable unburnt cell from the dock that the fire will not reach for a while
function hiker3Cell(world) {
  const g = world.g, f = world.field; fireEta(world, ETA3);
  let best = -1, bv = -1, bestW = -1, bw = -1;
  for (let c = 0; c < N; c++) {
    const ty = g.type[c];
    if (!(f[c] < 1e8) || g.fs[c] !== FS.NONE || ty === T.HOUSE || ty === T.WATER || ty === T.RIVER || ty === T.ROCK || ty === T.SHED || g.exit[c]) continue;
    if (nearBurning8(g, c) || world.keepers.some(k => Math.max(Math.abs(k.c % W - c % W), Math.abs(((k.c / W) | 0) - ((c / W) | 0))) <= 3)) continue;
    // v1.2 11.2: first choice = fire arrives in 25-50 s (in the storm front's path); farthest from the dock wins
    const inWin = ETA3[c] >= CFG.hiker3Eta[0] && ETA3[c] <= CFG.hiker3Eta[1];
    if (inWin) { const v = f[c]; if (v > bw) { bw = v; bestW = c; } }
    if (ETA3[c] < CFG.hiker3Safe) continue;
    const v = Math.min(f[c], CFG.hiker3Far); if (v > bv) { bv = v; best = c; }
  }
  return bestW >= 0 ? bestW : best;
}
const ETA3 = new Float32Array(N);

// lightning target: seeded, prefers pine and cells behind (below) the player's lines,
// never within 3 cells of a villager or stranded hiker, never on a keeper's cell or next to it
function pickBolt(world) {
  const g = world.g;
  const cand = [], wts = [];
  let sum = 0;
  for (let c = 0; c < N; c++) {
    if (!BURNABLE[g.type[c]] || g.fs[c] !== FS.NONE || g.type[c] === T.HOUSE || g.type[c] === T.SHED) continue;
    const y = (c / W) | 0; if (y < 3) continue;
    let near = false;
    for (const v of world.vill) if (isActive(v) && cheb(v.c, c) <= 3) { near = true; break; }
    for (const k of world.keepers) if (!k.down && cheb(k.c, c) <= 1) { near = true; break; }
    if (near) continue;
    let w = g.type[c] === T.PINE ? 3 : g.type[c] === T.BRUSH ? 2 : 1;
    for (let yy = y - 1; yy >= 0; yy--) if (g.cut[yy * W + (c % W)]) { w *= 3; break; }
    cand.push(c); wts.push(w); sum += w;
  }
  if (!cand.length) return -1;
  let r = rnext(world) * sum;
  for (let i = 0; i < cand.length; i++) { r -= wts[i]; if (r <= 0) return cand[i]; }
  return cand[cand.length - 1];
}

// ember rain (v1.2): burnable unburnt cells 1-4 rows below the burning front, never on or next to a person
function personAt(world, c) { return world.vill.some(v => isActive(v) && cheb(v.c, c) <= 1) || world.keepers.some(k => cheb(k.c, c) <= 1); }
function pickEmber(world) {
  const g = world.g, cand = [];
  for (let c = 0; c < N; c++) {
    if (!BURNABLE[g.type[c]] || g.fs[c] !== FS.NONE || g.type[c] === T.HOUSE || g.type[c] === T.SHED || personAt(world, c)) continue;
    const x = c % W, y = (c / W) | 0; let ok = false;
    for (let d = 1; d <= CFG.emberReach && !ok; d++) { const yy = y - d; if (yy < 0) break; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < W && g.fs[yy * W + xx] === FS.BURN) { ok = true; break; } } }
    if (ok) cand.push(c);
  }
  return cand.length ? cand[(rnext(world) * cand.length) | 0] : -1;
}

function heliTick(world, ev) {
  if (!world.heli.length) return;
  const g = world.g;
  for (const h of world.heli) {
    if (h.done || world.t < h.t) continue;
    h.done = true;
    for (const c of h.cells) {
      if (g.fs[c] !== FS.NONE) extinguish(world, c);
      if (BURNABLE[g.type[c]]) noteChange(world, c, h.pid);
      if (g.type[c] !== T.ROCK) { g.wet[c] = 1; g.heat[c] = 0; }
    }
    world.fd = 1;
    world.lastPlayerAct = world.t;
    ev.push({ type: 'heli', cells: h.cells, pid: h.pid });
  }
  world.heli = world.heli.filter(h => !h.done);
}

function gasTick(world, ev) {
  const g = world.g;
  for (const it of world.items) {
    if (it.k !== 'gas' || it.done) continue;
    const hot = g.fs[it.c] === FS.BURN || nearBurning4(g, it.c);
    if (hot) { if (it.heatT === 0) ev.push({ type: 'gas_hiss', c: it.c }); it.heatT += FDT; }
    else it.heatT = Math.max(0, it.heatT - FDT);
    if (it.heatT < CFG.gasFuse) continue;
    it.done = true;
    const x = it.c % W, y = (it.c / W) | 0;
    for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
      if (!inb(xx, yy)) continue;
      const c = yy * W + xx;
      if (g.type[c] === T.HOUSE || g.type[c] === T.SHED) continue;
      if (VEG[g.type[c]] || g.fs[c] !== FS.NONE || g.type[c] === T.DIRT) {
        g.fs[c] = FS.NONE; g.burn[c] = 0; g.heat[c] = 0; g.bf[c] = 0;
        if (VEG[g.type[c]] || g.type[c] === T.BLACK) g.type[c] = T.BLACK;
        world.fd = 1;
      }
      for (const k of world.keepers) if (!k.down && k.c === c) keeperDown(world, k, 'gas', ev, []);
      for (const v of world.vill) if (v.c === c && (v.st === 'walk' || v.st === 'dock' || v.st === 'stranded')) villagerDown(world, v, 'gas', ev);
    }
    ev.push({ type: 'gas_blast', c: it.c });
    hooks.disc(world, ev, 'gas_blast', it.c);
  }
}

function ferryStep(world, ev) {
  const f = world.ferry;
  if (f.st === 'away') { if (world.segT >= CFG.ferryStart) { f.st = 'in'; f.wait = 0; ev.push({ type: 'ferry_in' }); } return; }
  if (f.st === 'out') {
    f.t -= DT;
    if (f.t <= 0) { f.st = 'in'; f.wait = 0; ev.push({ type: 'ferry_in' }); }
    return;
  }
  if (world.segT < CFG.ferryStart) return;
  const dock = world.vill.filter(v => v.st === 'dock');
  if (!dock.length) { f.wait = 0; return; }
  f.wait += DT;
  if (f.wait < CFG.ferryWait && dock.length < CFG.ferryCap) return;
  const go = dock.slice(0, CFG.ferryCap);
  for (const v of go) saveVillager(world, v, ev);
  f.st = 'out'; f.t = CFG.ferryTrip; f.load = go.length;
  ev.push({ type: 'ferry_out', n: go.length });
}

// "封口" (DESIGN 3.4, review 必修4). Targets: houses with people inside, and the next cells
// of every walking villager's route. Counterfactual: put back the original fuel/wetness of
// the cells players changed in the last 1.5 s and ask whether fire could reach a target
// then but cannot now. Only that counts; the flash runs along exactly those cells.
const SEAL_WIN = 1.5;
function sealTargets(world) {
  const out = []; // [key, cells[]]
  for (const h of world.houses) if (world.vill.some(v => v.house === h.i && v.st === 'home' && !v.hiker)) out.push(['h' + h.i, [h.c], world.vill.filter(v => v.house === h.i && v.st === 'home').map(v => v.id)]);
  const f = world.field, g = world.g;
  for (const v of world.vill) {
    if (v.hiker || (v.st !== 'walk' && v.st !== 'down')) continue;
    const cells = [v.c];
    let c = v.c;
    for (let i = 0; i < 8; i++) {
      const x = c % W, y = (c / W) | 0; let best = -1, bf = f[c];
      for (let k = 0; k < 8; k++) { const nx = x + DX8[k], ny = y + DY8[k]; if (!inb(nx, ny)) continue; const n = ny * W + nx; if (g.fs[n] === FS.NONE && f[n] < bf - 1e-6) { bf = f[n]; best = n; } }
      if (best < 0) break; c = best; cells.push(c);
    }
    out.push(['v' + v.id, cells, [v.id]]);
  }
  return out;
}
function sealCheck(world, ev) {
  world.recent = world.recent.filter(r => world.t - r[1] <= SEAL_WIN);
  if (!world.recent.length) return;
  const g = world.g;
  const targets = sealTargets(world);
  if (!targets.length) return;
  const now = fireEta(world, _eta);
  // a target is in reach when fire can get to it or right next to it (a scraped strip under
  // the villagers' feet does not protect them from the fire beside it)
  const reach = (eta, cells) => cells.some(c => { if (eta[c] < Infinity) return true; const x = c % W, y = (c / W) | 0; for (let k = 0; k < 8; k++) { const nx = x + DX8[k], ny = y + DY8[k]; if (inb(nx, ny) && eta[ny * W + nx] < Infinity) return true; } return false; });
  const cand = targets.filter(t => !reach(now, t[1]) && !(world.sealCool[t[0]] > world.t));
  if (!cand.length) return;
  // counterfactual: undo the recent changes, recompute, put them back
  const saved = world.recent.map(r => [r[0], g.type[r[0]], g.wet[r[0]]]);
  for (let i = world.recent.length - 1; i >= 0; i--) { const r = world.recent[i]; if (g.fs[r[0]] === FS.NONE) { g.type[r[0]] = r[3]; g.wet[r[0]] = r[4]; } }
  const was = fireEta(world, _eta2);
  for (const [c, ty, wt] of saved) { g.type[c] = ty; g.wet[c] = wt; }
  const sealed = cand.filter(t => reach(was, t[1]));
  if (!sealed.length) return;
  const ids = [];
  for (const t of sealed) { world.sealCool[t[0]] = world.t + 20; for (const id of t[2]) ids.push(id); }
  world.stats.seals++; world.segStats[world.seg].seals++;
  // credit the keeper who made most of those changes
  const by = {}; for (const r of world.recent) by[r[2]] = (by[r[2]] || 0) + 1;
  let pid = world.recent[world.recent.length - 1][2]; for (const p in by) if (by[p] > by[pid]) pid = p;
  const k = world.keepers.find(k => k.pid === pid) || world.keepers[0];
  k.seals++;
  const cells = []; for (const r of world.recent) if (!cells.includes(r[0])) cells.push(r[0]);
  ev.push({ type: 'seal', ids, pid: k.pid, cells });
  hooks.disc(world, ev, 'seal', cells[0]);
}

function pressureSample(world) {
  const g = world.g;
  let burning = 0; for (let c = 0; c < N; c++) if (g.fs[c] === FS.BURN) burning++;
  let danger = 0;
  for (const v of world.vill) if (!v.hiker && isActive(v) && (v.smoke > 0 || v.st === 'down' || nearBurning8(g, v.c))) danger++;
  world.stats.pressure.push([world.seg, Math.round(world.segT), burning, danger, burning + danger * 5, Math.round(world.t)]);
}

// ---------------------------------------------------------------- segment / camp / end
function checkEnd(world, ev) {
  const seg = world.seg;
  const segV = world.vill.filter(v => v.seg === seg && !v.hiker);
  const done = segV.every(v => v.st === 'saved' || v.st === 'lost');
  // stranded hikers never hold the segment open (review-2 必修4); found ones being walked out do
  const hikersBusy = world.vill.some(v => v.hiker && (v.st === 'walk' || v.st === 'down'));
  if (world.stats.lost > world.total - world.need) { endSegment(world, ev, 'early'); return; }
  // seg 3: when everybody is on the ferry or lost, jump straight to the dawn rain (DESIGN 10.1 R3)
  // v1.2: in seg 3 the storm always plays: the dawn jump comes at 2:40 at the earliest
  if (done && !hikersBusy && (seg !== 2 || world.segT >= CFG.dawnMin)) {
    if (seg === 2) { for (const v of world.vill) if (v.hiker && v.st === 'stranded') { v.st = 'lost'; v.label = 'timeout'; world.stats.hikersLost++; } ev.push({ type: 'dawn' }); }
    endSegment(world, ev, 'clear'); return;
  }
  if (world.segT >= CFG.segLimit[seg]) {
    for (const v of world.vill) {
      if (!isActive(v)) continue;
      let near = v.st === 'dock' || world.exits.some(e => cheb(e, v.c) <= CFG.exitSaveR);
      if (v.st === 'stranded' || v.st === 'home') near = v.st !== 'home' && near;
      if (v.st === 'stranded') { v.st = 'lost'; v.label = 'timeout'; world.stats.hikersLost++; continue; }
      if (near) saveVillager(world, v, ev);
      else loseVillager(world, v, 'timeout', ev, -1);
    }
    for (const v of world.vill) if (v.hiker && v.st === 'hidden') v.st = 'gone';
    if (seg === 2) ev.push({ type: 'dawn' });
    endSegment(world, ev, 'time');
  }
}

function endSegment(world, ev, why) {
  const seg = world.seg, ss = world.segStats[seg];
  ss.dur = world.segT;
  ss.rem = why === 'clear' ? Math.max(0, Math.floor(CFG.segLimit[seg] - world.segT)) : 0;
  world.segEnd[seg] = packSegEnd(world.g);
  for (const v of world.vill) if (v.hiker && (v.st === 'stranded' || v.st === 'hidden')) v.st = 'gone';
  ev.push({ type: 'seg_end', seg, why, saved: ss.saved, lost: ss.lost, rem: ss.rem });
  if (why === 'early' || seg === 2) { endGame(world, ev, why === 'early' ? 'early' : 'dawn'); return; }
  // camp
  world.phase = 'camp';
  const offers = {}, picked = {};
  for (const k of world.keepers) {
    const t = rshuffle(world, TOOLS.slice());
    offers[k.pid] = t.slice(0, 3);
    picked[k.pid] = null;
  }
  world.camp = { t: CFG.campT, offers, picked };
  ev.push({ type: 'camp', offers });
}

function campPick(world, k, pick, ev) {
  const tool = world.camp.offers[k.pid][pick];
  world.camp.picked[k.pid] = pick;
  giveTool(world, k, tool, ev);
  world.stats.picks.push({ seg: world.seg, pid: k.pid, tool, offer: world.camp.offers[k.pid].slice() });
  ev.push({ type: 'camp_pick', pid: k.pid, tool });
}

function campStep(world, ev) {
  const c = world.camp;
  c.t -= DT;
  const all = world.keepers.every(k => c.picked[k.pid] != null || k.standby);
  if (c.t <= 0) for (const k of world.keepers) if (c.picked[k.pid] == null) campPick(world, k, 0, ev);
  if (all || c.t <= 0) { world.camp = null; loadSegment(world, world.seg + 1); for (const e of world.events) ev.push(e); world.events = []; }
}

function endGame(world, ev, reason) {
  world.phase = 'end';
  const s = world.stats;
  const rem = world.segStats.reduce((a, b) => a + b.rem, 0);
  const score = s.saved * CFG.scoreSaved + s.hikers * CFG.scoreHiker + rem * CFG.scoreRem + s.seals * CFG.scoreSeal;
  const pct = s.saved / world.total;
  const win = s.saved >= world.need;
  const stars = !win ? 0 : pct >= 1 ? 3 : pct >= 0.8 ? 2 : 1;
  let maxStreak = 0; for (const k of world.keepers) maxStreak = Math.max(maxStreak, k.maxStreak);
  s.maxStreak = maxStreak;
  world.result = { win, stars, saved: s.saved, total: world.total, need: world.need, lost: s.lost, hikers: s.hikers, score, seals: s.seals, rem,
    maxStreak, seed: world.seed, reason, t: world.t,
    perPlayer: world.keepers.map(k => ({ pid: k.pid, saved: k.saved, seals: k.seals, maxStreak: k.maxStreak })) };
  ev.push({ type: 'end', ...world.result });
}

// ---------------------------------------------------------------- snapshot
// snapshot(): compact JSON-safe network/handoff packet (see pack.js); restore() rebuilds a
// live world that continues identically. clone(): fast in-process deep copy (bot lookahead).
export function snapshot(world) { return pack(world); }
export function restore(snap) {
  const w = unpack(snap, emptyWorld);
  const fp = w.fpOk;
  w.fd = 1; w.fpOk = 0;
  villField(w, w.field, false); w.fd = 0;
  if (fp) { villField(w, w.fieldP, true); w.fpOk = 1; }
  return w;
}
export function clone(world) { return structuredClone(world); }
