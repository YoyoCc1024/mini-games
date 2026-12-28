// Network / handoff snapshot (DESIGN 6.2, review 必修2).
//   pack(world)  -> plain JSON-safe object (~1.5–3.5 KB as JSON), everything the sim needs
//                   to continue bit-for-bit: grid state, agents, schedule, RNG, camp, stats
//                   that the results screen uses.
//   unpack(obj)  -> a live world. Static map layers (elevation, trail, ridge, exits, items'
//                   positions...) are regenerated from (seed, segment, players) - map
//                   generation is deterministic and cached.
// Binary layout: one byte stream (base64) written by a small schema-driven writer:
//   varints for ints, tagged numbers for floats (0 / small int / ±Infinity / f32-exact / f64)
//   so JSON round trips are exact (no Infinity -> null, no typed arrays -> objects).
import { W, H, N, T, FS, CAUSE, TOOLS, LABEL, CFG } from './const.js';
import { genSegment } from './map.js';

// ------------------------------------------------------------------ byte writer / reader
class Wr {
  constructor() { this.b = new Uint8Array(4096); this.n = 0; this.f64 = new Float64Array(1); this.f32 = new Float32Array(1); }
  u8(v) { if (this.n >= this.b.length) { const nb = new Uint8Array(this.b.length * 2); nb.set(this.b); this.b = nb; } this.b[this.n++] = v & 255; }
  vu(v) { v = Math.max(0, Math.floor(v)); while (v >= 128) { this.u8((v & 127) | 128); v = Math.floor(v / 128); } this.u8(v); }
  vi(v) { v = Math.trunc(v); this.vu(v < 0 ? -2 * v - 1 : 2 * v); }
  num(v) {
    if (v === 0) return this.u8(0);
    if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) { this.u8(1); return this.vi(v); }
    if (v === Infinity) return this.u8(2);
    if (v === -Infinity) return this.u8(3);
    if (v !== v) return this.u8(4);
    if (Math.fround(v) === v) { this.u8(6); this.f32[0] = v; const u = new Uint8Array(this.f32.buffer); for (let i = 0; i < 4; i++) this.u8(u[i]); return; }
    this.u8(5); this.f64[0] = v; const u = new Uint8Array(this.f64.buffer); for (let i = 0; i < 8; i++) this.u8(u[i]);
  }
  f32raw(v) { this.f32[0] = v; const u = new Uint8Array(this.f32.buffer); for (let i = 0; i < 4; i++) this.u8(u[i]); }
  list(a, fn) { this.vu(a.length); for (const x of a) fn(x); }
  bytes() { return this.b.subarray(0, this.n); }
}
class Rd {
  constructor(b) { this.b = b; this.i = 0; this.f64 = new Float64Array(1); this.f32 = new Float32Array(1); }
  u8() { if (this.i >= this.b.length) throw new Error('snapshot truncated'); return this.b[this.i++]; }
  vu() { let v = 0, m = 1, x; do { x = this.u8(); v += (x & 127) * m; m *= 128; } while (x & 128); return v; }
  vi() { const u = this.vu(); return u % 2 ? -(u + 1) / 2 : u / 2; }
  num() {
    const t = this.u8();
    if (t === 0) return 0; if (t === 1) return this.vi(); if (t === 2) return Infinity; if (t === 3) return -Infinity; if (t === 4) return NaN;
    if (t === 6) { const u = new Uint8Array(this.f32.buffer); for (let i = 0; i < 4; i++) u[i] = this.u8(); return this.f32[0]; }
    const u = new Uint8Array(this.f64.buffer); for (let i = 0; i < 8; i++) u[i] = this.u8(); return this.f64[0];
  }
  f32raw() { const u = new Uint8Array(this.f32.buffer); for (let i = 0; i < 4; i++) u[i] = this.u8(); return this.f32[0]; }
  list(fn) { const n = this.vu(); const a = []; for (let i = 0; i < n; i++) a.push(fn()); return a; }
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64I = new Int16Array(128).fill(-1); for (let i = 0; i < 64; i++) B64I[B64.charCodeAt(i)] = i;
export function b64enc(u) {
  let s = '';
  for (let i = 0; i < u.length; i += 3) {
    const a = u[i], b = i + 1 < u.length ? u[i + 1] : 0, c = i + 2 < u.length ? u[i + 2] : 0;
    s += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)] + (i + 1 < u.length ? B64[((b & 15) << 2) | (c >> 6)] : '=') + (i + 2 < u.length ? B64[c & 63] : '=');
  }
  return s;
}
export function b64dec(s) {
  if (typeof s !== 'string') throw new Error('bad snapshot');
  s = s.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor(s.length * 3 / 4));
  let o = 0, acc = 0, bits = 0;
  for (let i = 0; i < s.length; i++) {
    const v = B64I[s.charCodeAt(i) & 127]; if (v < 0) throw new Error('bad base64');
    acc = (acc << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 255; }
  }
  return out.subarray(0, o);
}

// ------------------------------------------------------------------ codes
const PHASES = ['play', 'camp', 'end'];
const MODES = ['idle', 'path', 'walk'];
const VST = ['home', 'walk', 'down', 'dock', 'stranded', 'saved', 'lost', 'hidden', 'gone'];
const LABELS = [null, ...Object.keys(LABEL)];
const VCAUSE = [null, 'smoke', 'gas'];
const TOOLC = [null, ...TOOLS];
const DISC = ['crown_spot', 'wet_flow', 'ridge_slow', 'uphill_rush', 'black_refuge', 'backfire_collide', 'log_bridge', 'gas_blast', 'creek_wet_pass', 'seal'];
const FERRY = ['away', 'in', 'out'];
const code = (arr, v) => { const i = arr.indexOf(v ?? null); if (i < 0) throw new Error('pack: unknown code ' + v); return i; };

// ------------------------------------------------------------------ map cache
const _maps = new Map();
function mapFor(seed, seg, players) {
  const key = seed + ':' + seg + ':' + players;
  let m = _maps.get(key);
  if (!m) { m = genSegment(seed, seg, players); _maps.set(key, m); if (_maps.size > 12) _maps.delete(_maps.keys().next().value); }
  return m;
}

// ------------------------------------------------------------------ grid
// ignition source as a small code: 0 none, 1-4 = 4-neighbour N E S W, 5-12 = spotting jump
// (wind dir 0-3 × distance 2-3), 15 = raw index follows
const DXY = [[0, -1], [1, 0], [0, 1], [-1, 0]];
function fromCode(c, f) {
  if (f < 0) return 0;
  const dx = (f % W) - (c % W), dy = ((f / W) | 0) - ((c / W) | 0);
  for (let d = 0; d < 4; d++) {
    if (dx === DXY[d][0] && dy === DXY[d][1]) return 1 + d;
    for (const l of [2, 3]) if (dx === DXY[d][0] * l && dy === DXY[d][1] * l) return 5 + d * 2 + (l - 2);
  }
  return 15;
}
function fromDecode(c, code, r) {
  if (code === 0) return -1;
  if (code === 15) return r.u8();
  const x = c % W, y = (c / W) | 0;
  if (code <= 4) { const d = DXY[code - 1]; return (y + d[1]) * W + x + d[0]; }
  const d = DXY[(code - 5) >> 1], l = 2 + ((code - 5) & 1);
  return (y + d[1] * l) * W + x + d[0] * l;
}
function bitmap(w, keep) { const cs = []; for (let i = 0; i < N; i += 8) { let b = 0; for (let j = 0; j < 8 && i + j < N; j++) if (keep(i + j)) { b |= 1 << j; cs.push(i + j); } w.u8(b); } return cs; }
function readBitmap(r) { const cs = []; for (let i = 0; i < N; i += 8) { const b = r.u8(); for (let j = 0; j < 8 && i + j < N; j++) if (b & (1 << j)) cs.push(i + j); } return cs; }
function packGrid(w, g) {
  // dense: type | fs<<4 | cut<<6 | bf<<7
  for (let c = 0; c < N; c++) w.u8(g.type[c] | (g.fs[c] << 4) | (g.cut[c] << 6) | (g.bf[c] << 7));
  // ignition record for every ignited cell (chains for loss attribution)
  for (const c of bitmap(w, c => g.ignCause[c] !== 0)) {
    const fc = fromCode(c, g.ignFrom[c]);
    w.u8(g.ignCause[c] | (fc << 3)); if (fc === 15) w.u8(g.ignFrom[c]);
    if (g.ignCause[c] === CAUSE.LIGHTNING) w.f32raw(g.ignT[c]);
  }
  for (const c of bitmap(w, c => g.heat[c] !== 0)) w.f32raw(g.heat[c]);
  for (let c = 0; c < N; c++) if (g.fs[c] !== FS.NONE) { w.f32raw(g.burn[c]); w.f32raw(g.age[c]); if (g.fs[c] === FS.BURN) w.f32raw(g.spotT[c]); }
  for (const c of bitmap(w, c => g.wet[c] !== g.wetBase[c])) w.f32raw(g.wet[c]);
}
function unpackGrid(r, g) {
  for (let c = 0; c < N; c++) { const b = r.u8(); g.type[c] = b & 15; g.fs[c] = (b >> 4) & 3; g.cut[c] = (b >> 6) & 1; g.bf[c] = b >> 7; }
  for (let c = 0; c < N; c++) if (g.type[c] === T.LOGB) g.wetBase[c] = 0;
  g.ignCause.fill(0); g.ignFrom.fill(-1); g.ignT.fill(0);
  for (const c of readBitmap(r)) { const b = r.u8(); g.ignCause[c] = b & 7; g.ignFrom[c] = fromDecode(c, b >> 3, r); if (g.ignCause[c] === CAUSE.LIGHTNING) g.ignT[c] = r.f32raw(); }
  g.heat.fill(0); for (const c of readBitmap(r)) g.heat[c] = r.f32raw();
  g.burn.fill(0); g.age.fill(0); g.spotT.fill(0);
  for (let c = 0; c < N; c++) if (g.fs[c] !== FS.NONE) { g.burn[c] = r.f32raw(); g.age[c] = r.f32raw(); if (g.fs[c] === FS.BURN) g.spotT[c] = r.f32raw(); }
  g.wet.set(g.wetBase); for (const c of readBitmap(r)) g.wet[c] = r.f32raw();
  g.hmax.fill(0); g.hsrc.fill(-1); g.hcause.fill(0);
}

// ------------------------------------------------------------------ pack
export function pack(world) {
  const w = new Wr(), n = x => w.num(x), vi = x => w.vi(x), vu = x => w.vu(x), u8 = x => w.u8(x);
  vu(world.seed); vu(world.rs >>> 0); u8(world.players); u8(code(PHASES, world.phase)); u8(world.seg);
  n(world.t); n(world.segT); vu(world.steps); n(world.introT); n(world.hikerT); n(world.lastPlayerAct);
  vu(world.nextId); vu(world.total); vu(world.need); u8(world.fpOk ? 1 : 0);
  const wd = world.wind; u8(wd.dir); u8(wd.lvl); n(wd.lastChangeT); n(world.stormAt);
  u8(wd.next ? 1 : 0); if (wd.next) { u8(wd.next.dir); u8(wd.next.lvl); n(wd.next.t); }
  w.list(world.entries, e => { u8(e.c); n(e.t); u8((e.done ? 1 : 0) | (e.warned ? 2 : 0) | (e.storm ? 4 : 0)); });
  w.list(world.winds, x => { n(x.t); u8((x.done ? 1 : 0) | (x.warned ? 2 : 0) | (x.storm ? 4 : 0)); u8(x.dir ?? 255); u8(x.lvl ?? 255); });
  w.list(world.bolts, b => { n(b.t); vi(b.c); u8((b.done ? 1 : 0) | (b.warned ? 2 : 0) | (b.ember ? 4 : 0)); });
  w.list(world.heli, h => { w.list(h.cells, u8); n(h.t); u8(world.pids.indexOf(h.pid)); u8(h.done ? 1 : 0); });
  w.list(world.bag, t => u8(code(TOOLC, t)));
  w.list(world.recent, x => { u8(x[0]); n(x[1]); u8(world.pids.indexOf(x[2])); u8(x[3]); w.f32raw(x[4]); });
  // houses / items (positions come from the map)
  w.list(world.houses, h => u8((h.knocked ? 1 : 0) | ((world.pids.indexOf(h.by) + 1) << 1)));
  w.list(world.items, it => { u8((it.taken ? 1 : 0) | (it.burned ? 2 : 0) | (it.done ? 4 : 0)); u8(code(TOOLC, it.tool ?? null)); n(it.heatT || 0); });
  u8(world.ferry ? 1 : 0); if (world.ferry) { const f = world.ferry; u8(code(FERRY, f.st)); n(f.t); n(f.wait); u8(f.load); }
  // keepers
  for (const k of world.keepers) {
    vi(k.c); vi(k.nx); n(k.prog); n(k.mvDur); w.list(k.wps, u8); vu(k.wi); u8(code(MODES, k.mode)); u8(code(TOOLC, k.tool)); vu(k.pathId);
    u8(k.cutting ? 1 : 0); if (k.cutting) { u8(k.cutting.c); vi(k.cutting.side); n(k.cutting.t); n(k.cutting.dur); }
    w.list(k.tools, s => { u8(code(TOOLC, s.k)); vu(s.n); });
    vu(k.streak); n(k.lastCutT); n(k.wetT); u8((k.down ? 1 : 0) | (k.standby ? 2 : 0)); n(k.downT); n(k.lastAct); vu(k.saved); vu(k.seals); vu(k.maxStreak);
  }
  // villagers (current segment)
  w.list(world.vill, v => {
    vu(v.id); vi(v.house); u8(v.c); vi(v.nx); n(v.prog); n(v.mvDur); u8(code(VST, v.st)); n(v.smoke); n(v.downT); n(v.leaveT); n(v.panic);
    u8((v.hiker ? 1 : 0) | (v.wave ? 2 : 0) | (v.atDock ? 4 : 0)); u8(code(VCAUSE, v.cause)); u8(code(LABELS, v.label)); vi(v.at); u8(world.pids.indexOf(v.by) + 1);
  });
  w.list(Object.keys(world.sealCool), key => { u8(key[0] === 'h' ? 0 : 1); vu(+key.slice(1)); n(world.sealCool[key]); });
  // stats the results screen needs
  const s = world.stats;
  vu(s.saved); vu(s.lost); vu(s.hikers); vu(s.hikersLost); vu(s.seals);
  let dm = 0; DISC.forEach((d, i) => { if (s.disc[d]) dm |= 1 << i; }); vu(dm);
  w.list(s.losses, l => { u8(l.seg); vu(l.id); u8(code(LABELS, l.label)); u8(l.c); vi(l.at); vi(l.from ?? -1); u8(l.hiker ? 1 : 0); });
  for (const ss of world.segStats) { vu(ss.n); vu(ss.saved); vu(ss.lost); vu(ss.rem); vu(ss.seals); n(ss.dur); }
  const wg = new Wr(); packGrid(wg, world.g);
  const out = { v: 2, b: b64enc(w.bytes()), g: { p: b64enc(wg.bytes()) } };
  if (world.pids.some((p, i) => p !== 'p' + i)) out.p = world.pids;
  if (Object.keys(world.ack).length) out.a = world.ack;
  if (world.camp) out.c = [world.camp.t, world.pids.map(p => world.camp.offers[p].map(t => TOOLS.indexOf(t))), world.pids.map(p => world.camp.picked[p] ?? -1)];
  if (world.segEnd.some(x => x)) out.e = world.segEnd;
  if (world.result) out.r = world.result;
  return out;
}

// ------------------------------------------------------------------ unpack
export function unpack(obj, makeEmptyWorld) {
  if (!obj || obj.v !== 2) throw new Error('snapshot version');
  const r = new Rd(b64dec(obj.b)), n = () => r.num(), vi = () => r.vi(), vu = () => r.vu(), u8 = () => r.u8();
  const seed = vu(), rs = vu(), players = u8();
  const pids = Array.isArray(obj.p) ? obj.p.map(String) : Array.from({ length: players }, (_, i) => 'p' + i);
  const world = makeEmptyWorld(seed, pids);
  world.rs = rs; world.phase = PHASES[u8()]; world.seg = u8();
  world.t = n(); world.segT = n(); world.steps = vu(); world.introT = n(); world.hikerT = n(); world.lastPlayerAct = n();
  world.nextId = vu(); world.total = vu(); world.need = vu(); world.fpOk = u8();
  world.wind = { dir: u8(), lvl: u8(), next: null, lastChangeT: n() }; world.stormAt = n();
  if (u8()) world.wind.next = { dir: u8(), lvl: u8(), t: n() };
  const m = mapFor(seed, world.seg, players);
  world.g = structuredCloneGrid(m.g);
  world.exits = m.exits.slice(); world.hikerCell = m.hikerCell;
  world.mapInfo[world.seg] = { attempts: m.attempts, valid: m.valid, minFire: m.minFireToHouse };
  world.entries = r.list(() => { const c = u8(), t = n(), f = u8(); const e = { c, t, done: !!(f & 1), warned: !!(f & 2) }; if (f & 4) e.storm = true; return e; });
  world.winds = r.list(() => { const t = n(), f = u8(), dir = u8(), lvl = u8(); const x = { t, done: !!(f & 1), warned: !!(f & 2), storm: !!(f & 4) }; if (dir !== 255) x.dir = dir; if (lvl !== 255) x.lvl = lvl; return x; });
  world.bolts = r.list(() => { const t = n(), c = vi(), f = u8(); const b = { t, c, done: !!(f & 1), warned: !!(f & 2) }; if (f & 4) b.ember = true; return b; });
  world.heli = r.list(() => { const cells = r.list(u8), t = n(), pid = pids[u8()], done = !!u8(); return { cells, t, pid, done }; });
  world.bag = r.list(() => TOOLC[u8()]);
  world.recent = r.list(() => [u8(), n(), pids[u8()], u8(), r.f32raw()]);
  const hk = r.list(u8); world.houses = m.houses.map((c, i) => { const h = { i, c, knocked: !!(hk[i] & 1) }; if (hk[i] >> 1) h.by = pids[(hk[i] >> 1) - 1]; else if (h.knocked) h.by = null; return h; });
  const its = r.list(() => [u8(), TOOLC[u8()], n()]);
  world.items = m.items.map((it, i) => {
    const o = { ...it }, [f, tool, heatT] = its[i] || [0, null, 0];
    if (o.k === 'shed') { o.taken = !!(f & 1); o.tool = tool; if (f & 2) o.burned = true; }
    if (o.k === 'gas') { o.done = !!(f & 4); o.heatT = heatT; }
    return o;
  });
  const well = world.items.find(i => i.k === 'well'); world.wellC = well ? well.c : -99;
  world.ferry = u8() ? { st: FERRY[u8()], t: n(), wait: n(), load: u8() } : null;
  for (const k of world.keepers) {
    k.c = vi(); k.nx = vi(); k.prog = n(); k.mvDur = n(); k.wps = r.list(u8); k.wi = vu(); k.mode = MODES[u8()]; k.tool = TOOLC[u8()]; k.pathId = vu();
    k.cutting = u8() ? { c: u8(), side: vi(), t: n(), dur: n() } : null;
    k.tools = r.list(() => ({ k: TOOLC[u8()], n: vu() }));
    k.streak = vu(); k.lastCutT = n(); k.wetT = n(); const f = u8(); k.down = !!(f & 1); k.standby = !!(f & 2); k.downT = n(); k.lastAct = n(); k.saved = vu(); k.seals = vu(); k.maxStreak = vu();
  }
  world.vill = r.list(() => {
    const v = { id: vu(), seg: world.seg, house: vi(), c: u8(), nx: vi(), prog: n(), mvDur: n(), st: VST[u8()], smoke: n(), downT: n(), leaveT: n(), panic: n() };
    const f = u8(); v.hiker = !!(f & 1); v.wave = !!(f & 2); v.atDock = !!(f & 4); v.cause = VCAUSE[u8()]; v.label = LABELS[u8()]; v.at = vi(); const by = u8(); if (by) v.by = pids[by - 1];
    return v;
  });
  world.sealCool = {}; r.list(() => { const key = (u8() ? 'v' : 'h') + vu(); world.sealCool[key] = n(); });
  const s = world.stats;
  s.saved = vu(); s.lost = vu(); s.hikers = vu(); s.hikersLost = vu(); s.seals = vu();
  const dm = vu(); DISC.forEach((d, i) => { if (dm & (1 << i)) s.disc[d] = 1; });
  s.losses = r.list(() => ({ seg: u8(), id: vu(), label: LABELS[u8()], c: u8(), at: vi(), from: vi(), hiker: !!u8(), chain: [] }));
  for (const ss of world.segStats) { ss.n = vu(); ss.saved = vu(); ss.lost = vu(); ss.rem = vu(); ss.seals = vu(); ss.dur = n(); }
  if (!obj.g || typeof obj.g.p !== 'string') throw new Error('snapshot grid');
  unpackGrid(new Rd(b64dec(obj.g.p)), world.g);
  if (obj.a && typeof obj.a === 'object') for (const p of pids) if (Number.isFinite(obj.a[p])) world.ack[p] = obj.a[p];
  if (Array.isArray(obj.c)) {
    const [t, offers, picked] = obj.c;
    world.camp = { t: +t || 0, offers: {}, picked: {} };
    pids.forEach((p, i) => { world.camp.offers[p] = (offers[i] || [0, 1, 2]).map(j => TOOLS[j] || TOOLS[0]); world.camp.picked[p] = picked[i] >= 0 ? picked[i] : null; });
  }
  if (Array.isArray(obj.e)) world.segEnd = obj.e.slice(0, 3).map(x => typeof x === 'string' ? x : null);
  if (obj.r && typeof obj.r === 'object') world.result = obj.r;
  return world;
}
function structuredCloneGrid(g) { const o = {}; for (const k in g) o[k] = g[k].slice(); return o; }

// segment-end summary for the results map, 2 bits per cell: 0 untouched, 1 burnt / burning,
// 2 dirt line (cut), 3 other (log bridge / soaked). The original vegetation comes from the map.
export function packSegEnd(g) {
  const u = new Uint8Array(Math.ceil(N / 4));
  for (let c = 0; c < N; c++) {
    const t = g.type[c];
    const v = g.cut[c] ? 2 : (g.fs[c] !== FS.NONE || t === T.BLACK) ? 1 : t === T.LOGB ? 3 : 0;
    u[c >> 2] |= v << ((c & 3) * 2);
  }
  return b64enc(u);
}
export function unpackSegEnd(s) { const u = b64dec(s); return Array.from({ length: N }, (_, c) => (u[c >> 2] >> ((c & 3) * 2)) & 3); }
