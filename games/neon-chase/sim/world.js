import { DT, CFG } from './const.js';
import { makeRng } from './rng.js';
import { rollWeather, weatherAt } from './weather.js';
import { roadAt, bounds, TOTAL, secOf, FORK, curvAt } from './road.js';
/**
 * Action = {pid, steer:-1..1, horn?:bool, play?:{slot, tx?}, burn?:slot, pick?:0..2}
 * Car    = {id, kind, x, d, y, vy, yaw, speed, len, wid, level, skid, air, dead}
 * World  = {seed, rng, t, sec, phase, slow, timeScale, players, traffic, peds, police, bullets, zones, events, nextId}
 * Sim uses d = forward distance (positive); renderer maps z = -d.
 */
export const HOOKS = { pre: [], post: [] }; // modules register step functions in order

export function makePlayer(world, pid, i) {
  return {
    id: world.nextId++, pid, kind: 'player', x: (i - 0.5 * 0) * 3.5 - 1.75 + i * 0, d: 0 + 0, y: 0, vy: 0, yaw: 0,
    speed: CFG.v0, len: CFG.carLen, wid: CFG.carW, level: 0, skid: 0, air: false, dead: false,
    steerV: 0, hp: 100, energy: 0, hand: [], deck: [], discard: [], wanted: 1, inv: 0, boost: 0, boostT: 0,
    react: 1, nearTimes: [], fever: 0, finished: false, busted: false, branch: null, horn: 0,
    stats: { near: 0, policeDown: 0, maxWanted: 1, pedHits: 0, crashes: 0 }, fx: {}, unseen: 0, lastAction: null,
    skill: 'dash', skillCd: 0, shield: 0, shieldT: 0, magnetT: 0, repairT: 0, focusT: 0,
  };
}
export function createWorld(seed, pids = ['p1']) {
  const world = {
    seed, rng: makeRng(seed), t: 0, sec: 0, phase: 'drive', slow: 0, timeScale: 1,
    players: [], traffic: [], peds: [], police: [], bullets: [], zones: [], decoys: [], events: [], nextId: 1,
    draft: null, result: null, demo: false, weather: rollWeather(seed),
  };
  pids.forEach((pid, i) => { const p = makePlayer(world, pid, i); p.x = roadAt(0).cx + (i - (pids.length - 1) / 2) * 3.5; p.d = -i * 2; world.players.push(p); });
  for (const f of HOOKS.init || []) f(world);
  return world;
}
export function emit(world, type, o = {}) { world.events.push({ ...o, type }); }
export function inBounds(car) {
  const [lo, hi] = bounds(car.d, car.branch);
  return [lo + CFG.edgePad, hi - CFG.edgePad];
}
// base cruising speed (what police pursuit speed is measured against; boost goes on top)
export function cruiseOf(world) { return Math.min(CFG.vMax, CFG.v0 + world.t * 0.06 + world.sec * 1.2); }
export function movePlayer(world, p, a, dt) {
  if (p.finished || p.busted) { p.d += p.speed * dt; p.speed = Math.max(0, p.speed - 20 * dt); return; }
  let steer = Math.max(-1, Math.min(1, (a && a.steer) || 0));
  if (p.skid > 0) {
    p.skid = Math.max(0, p.skid - dt);
    steer = steer * CFG.skidSteerK + Math.sin(world.t * CFG.skidFreq) * CFG.skidWobble;
    p.yaw = Math.sin(world.t * CFG.skidFreq * 0.8) * 0.65 * Math.min(1, p.skid + 0.3);
  } else p.yaw *= Math.pow(0.02, dt);
  if (p.air) steer *= CFG.airSteerK;
  // solo bullet time: steering keeps its real-time feel while the world slows down
  const sdt = world.bulletK > 0 && world.players.length === 1 ? dt / world.timeScale : dt;
  p.steerV += (steer - p.steerV) * Math.min(1, sdt / CFG.steerResp);
  p.x += p.steerV * CFG.steerSpeed * sdt;
  // speed
  p.cruise = cruiseOf(world);
  const target = p.cruise + (p.boostT > 0 ? p.boost : 0) - (p.scrape > 0 ? 8 : 0) - (p.slowT > 0 ? 10 : 0); // slowT: blown tyres (spike wall)
  if (p.slowT > 0) p.slowT -= dt;
  const k = p.speed < target ? CFG.vRecover : 2.5;
  p.speed += (target - p.speed) * Math.min(1, dt * k * 0.5);
  if (p.boostT > 0) p.boostT -= dt;
  // left fork branch is a 15% shorter alley
  const mult = (p.branch === 'l' && roadAt(p.d).fork) ? 1 / 0.85 : 1;
  const cx0 = roadAt(p.d).cx;
  p.d += p.speed * dt * mult;
  // the car follows the road through bends, but speed pushes it to the outside: faster = harder to hold the line
  p.x += roadAt(p.d).cx - cx0;
  if (!p.air) { const drift = CFG.curveDrift * (CFG.weatherDrift[weatherAt(world, secOf(p.d))] || 1) * p.speed * p.speed * curvAt(p.d); p.x -= drift * dt; p.drift = drift; } else p.drift = 0;
  // branch choice at fork start
  const r = roadAt(p.d);
  if (r.fork && !p.branch) p.branch = p.x < r.cx ? 'l' : 'r';
  if (!r.fork) p.branch = null;
  const [lo, hi] = inBounds(p);
  if (!p.air) {
    const out = p.x < lo ? -1 : p.x > hi ? 1 : 0;
    if (out) { p.x = out < 0 ? lo : hi; p.steerV *= 0.3;
      // scraping the barrier: sparks, speed loss, a little damage
      if (!(p.scrape > 0)) { emit(world, 'scrape', { pid: p.pid, x: p.x + out * 1, d: p.d, y: p.y, side: out }); emit(world, 'hitPlayer', { pid: p.pid, dmg: 1, src: 'scrape', x: p.x, d: p.d, y: p.y }); }
      p.scrape = 0.25; p.speed -= CFG.scrapeSlow * dt; p.hp -= CFG.scrapeDmg * dt; p.scrapeT = (p.scrapeT || 0) + dt;
    } else if (p.scrape > 0) p.scrape -= dt;
  } else p.x = Math.max(lo, Math.min(hi, p.x));
  if (!p.air && p.level === 1 && r.y2 == null) { p.level = 0; p.air = true; p.vy = 0; p.airT = 0; } // drove off the deck: fall
  if (!p.air) p.y = (p.level === 1 && r.y2 != null) ? r.y2 : r.y;
}
export function step(world, actions = []) {
  if (world.phase === 'end') { world.events.length = 0; return world; }
  world.events.length = 0;
  const amap = {}; for (const a of actions) if (a) amap[a.pid] = a;
  for (const p of world.players) if (amap[p.pid]) p.lastAction = amap[p.pid];
  for (const f of HOOKS.pre) f(world, amap);
  if (world.phase !== 'drive') return world;
  const dt = DT * world.timeScale;
  world.t += dt;
  for (const p of world.players) movePlayer(world, p, p.lastAction, dt);
  const lead = Math.max(...world.players.map(p => p.d));
  world.sec = secOf(Math.max(0, lead));
  for (const f of HOOKS.post) f(world, amap, dt);
  if ((world.step = (world.step || 0) + 1) % 60 === 0) prune(world);
  return world;
}
// drop per-player bookkeeping about cars that no longer exist (keeps snapshots small)
function prune(world) {
  const live = new Set(world.traffic.map(c => String(c.id)));
  for (const p of world.players) {
    for (const k of ['nearSeen', 'rampSeen']) if (p[k]) for (const id in p[k]) if (!live.has(id)) delete p[k][id];
    if (p.wallSeen) for (const b in p.wallSeen) if (+b * 20 < p.d - 50) delete p.wallSeen[b];
  }
}
// Host snapshot: whole world minus local-only fields (player keys starting with '_', events). JSON-safe.
export function snapshot(world) {
  return JSON.parse(JSON.stringify(world, (k, v) => (k === 'rng' ? { s: v.s } : k === 'events' ? [] : k[0] === '_' ? undefined : v)));
}
export function restore(snap) {
  const w = snap; const s = w.rng.s; w.rng = makeRng(1); w.rng.set(s); w.events = w.events || []; return w;
}
export { roadAt, TOTAL, FORK };
