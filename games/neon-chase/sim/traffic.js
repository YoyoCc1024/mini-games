import { CFG } from './const.js';
import { roadAt, dLat } from './road.js';
import { HOOKS, emit } from './world.js';
import { rampContact } from './air.js';
export const TYPES = ['sedan', 'sedan_sports', 'suv', 'suv_luxury', 'taxi', 'van', 'delivery_van', 'truck'];
const BIG = { truck: 1, van: 1, delivery_van: 1, carrier: 1 };
export const LANES = [-6.375, -2.125, 2.125, 6.375];
export function laneX(d, off, branch) {
  const r = roadAt(d);
  if (r.fork && branch) { const b = r.fork[branch]; return b.cx + Math.max(-b.w + 1.6, Math.min(b.w - 1.6, off * (b.w / CFG.halfW))); }
  return r.cx + off;
}
export function collideCars(a, b) {
  if (a.dead || b.dead) return false;
  if (Math.abs((a.y || 0) - (b.y || 0)) > 1.5) return false;
  return Math.abs(dLat(a, b)) < (a.wid + b.wid) * 0.5 * 0.92 && Math.abs(a.d - b.d) < (a.len + b.len) * 0.5;
}
export function makeTraffic(world, d, laneIdx, type) {
  const big = BIG[type];
  const r = roadAt(d);
  const branch = r.fork ? (laneIdx < 2 ? 'l' : 'r') : null;
  const off = LANES[laneIdx];
  return {
    id: world.nextId++, kind: 'traffic', type, lane: laneIdx, off, toff: off, blink: 0, branch,
    x: laneX(d, off, branch), d, y: r.y, vy: 0, level: 0, air: false, yaw: 0, skid: 0, spin: 0, hitT: 0,
    speed: world.rng.range(CFG.trafficVmin, CFG.trafficVmax) * (big ? 0.85 : 1), len: big ? 6.4 : 4.5, wid: big ? 2.3 : 2.0, dead: false,
  };
}
function lead(world) { let m = -1e9; for (const p of world.players) if (!p.busted) m = Math.max(m, p.d); return m === -1e9 ? 0 : m; }
function rear(world) { let m = 1e9; for (const p of world.players) if (!p.busted) m = Math.min(m, p.d); return m === 1e9 ? 0 : m; }
export function spawnTraffic(world) {
  if (world.noSpawn) return;
  const L = lead(world);
  const ahead = world.traffic.filter(c => c.d > L && c.d < L + CFG.trafficAhead + 30);
  world.lastCarrier = world.lastCarrier ?? 0;
  if (world.sec >= 1 && L - world.lastCarrier > CFG.carrierEvery) {
    world.lastCarrier = L;
    const lane = world.rng.int(4); const c = makeTraffic(world, L + CFG.trafficAhead + 10, lane, 'carrier');
    c.carrier = true; c.len = 12; c.wid = 2.6; c.speed = 22;
    if (!world.traffic.some(o => Math.abs(o.d - c.d) < 14 && Math.abs(dLat(o, c)) < 3)) world.traffic.push(c);
  }
  let tries = 0;
  while (ahead.length < CFG.trafficMin + Math.min(CFG.trafficMax - CFG.trafficMin, world.sec + (world.players[0] ? world.players[0].wanted - 1 : 0)) && tries++ < 8) {
    const d = L + world.rng.range(CFG.trafficAhead - 20, CFG.trafficAhead + 30);
    const lane = world.rng.int(4);
    const type = world.rng.pick(TYPES);
    const c = makeTraffic(world, d, lane, type);
    if (world.traffic.some(o => Math.abs(o.d - c.d) < (o.len + c.len) / 2 + 4 && Math.abs(dLat(o, c)) < 2.6)) continue;
    // never fully block all 4 lanes in the same 14 m band
    const band = world.traffic.filter(o => Math.abs(o.d - c.d) < 14);
    if (new Set(band.map(o => o.lane).concat([lane])).size >= 4) continue;
    world.traffic.push(c); ahead.push(c);
  }
}
export function startSkid(car, t) { car.skid = car.skid > 0 ? CFG.skidTimeStack : t; }
export function stepTraffic(world, dt) {
  const R = rear(world);
  for (const c of world.traffic) {
    if (c.dead) continue;
    if (c.stall > 0) { c.stall -= dt; c.speed = Math.max(0, c.speed - 25 * dt); }
    if (c.hitT > 0) c.hitT -= dt;
    if (c.skid > 0) { c.skid -= dt; c.spin += dt * 7; c.yaw = Math.sin(c.spin) * 0.8; c.speed = Math.max(6, c.speed - 10 * dt); } else c.yaw *= Math.pow(0.05, dt);
    // lane changes (telegraphed by blinker)
    if (c.blink > 0) { c.blink -= dt; if (c.blink <= 0) c.toff = LANES[c.nextLane], c.lane = c.nextLane; }
    else if (c.skid <= 0 && world.rng.chance(dt * 0.05) && !c.carrier) { const n = c.lane + (world.rng.chance(0.5) ? 1 : -1); if (n >= 0 && n < 4) { c.blink = CFG.blinkTime; c.nextLane = n; emit(world, 'blink', { id: c.id, dir: n > c.lane ? 1 : -1 }); } }
    c.off += (c.toff - c.off) * Math.min(1, dt * 1.6);
    const cx0 = roadAt(c.d).cx; c.d += c.speed * dt;
    const r = roadAt(c.d); c.x += r.cx - cx0; // ride the bend (no lag to the inside)
    if (r.fork && !c.branch) c.branch = c.off < 0 ? 'l' : 'r';
    if (!r.fork) c.branch = null;
    const tx = laneX(c.d, c.off, c.branch) + (c.push || 0);
    if (c.push) c.push *= Math.pow(0.2, dt);
    c.x += (tx - c.x) * Math.min(1, dt * 5);
    if (!c.air) c.y = r.y;
    if (c.d < R - 80) c.dead = true;
  }
  // traffic-traffic: skidding cars knock others
  for (const a of world.traffic) if (!a.dead && a.skid > 0) for (const b of world.traffic) if (b !== a && !b.dead && b.skid <= 0 && collideCars(a, b)) { startSkid(b, 1.2); b.push = (b.x > a.x ? 2 : -2); emit(world, 'crash', { x: b.x, d: b.d, y: b.y, who: 'traffic' }); }
  world.traffic = world.traffic.filter(c => !c.dead);
}
export function crashPlayer(world, p, c) {
  if (p.fx && p.fx.smash > 0 && (c.len < 5 || p.fx.ram > 0)) { startSkid(c, 1.6); c.push = c.x >= p.x ? 4 : -4; c.hitT = 1; c.speed = p.speed * 1.1; c.d = Math.max(c.d, p.d + (c.len + p.len) / 2 + 0.3); emit(world, 'smash', { x: c.x, d: c.d, y: c.y, pid: p.pid }); return; }
  startSkid(p, CFG.skidTime);
  if (p.inv <= 0 && p.shield > 0) { p.shield--; p.inv = CFG.inv.small; emit(world, 'shieldBlock', { pid: p.pid, src: 'crash', x: p.x, d: p.d, y: p.y }); } // shield eats the crash (still skids)
  else if (p.inv <= 0) { p.hp -= p.truckT > 0 ? 0 : CFG.crashDmg; p.speed *= CFG.crashSlow; p.stats.crashes++; p.inv = CFG.inv.big; } // i-frames: still skid, no damage
  if (p.truckT > 0) { p.skid = 0; }
  c.hitT = 0.8; startSkid(c, 1.4); c.push = (c.x >= p.x ? 2.5 : -2.5); c.speed = Math.max(c.speed, p.speed * 0.9);
  if (c.d < p.d) c.d = Math.min(c.d, p.d - (c.len + p.len) / 2 - 0.2); else c.d = Math.max(c.d, p.d + (c.len + p.len) / 2 + 0.2);
  emit(world, 'crash', { x: (p.x + c.x) / 2, d: (p.d + c.d) / 2, y: p.y, pid: p.pid });
  emit(world, 'skidStart', { pid: p.pid });
}
export function playerVsTraffic(world, dt) {
  for (const p of world.players) {
    if (p.busted || p.finished) continue;
    p.nearSeen = p.nearSeen || {};
    for (const c of world.traffic) {
      if (c.dead) continue;
      const wasAhead = p.nearSeen[c.id];
      if (rampContact(world, p, c)) { p.nearSeen[c.id] = 'hit'; continue; }
      if (p.rampId === c.id && p.air) continue;
      if (c.hitT <= 0 && !p.ghost && collideCars(p, c)) { crashPlayer(world, p, c); p.nearSeen[c.id] = 'hit'; continue; }
      const ahead = c.d > p.d;
      if (wasAhead === true && !ahead) {
        const gap = Math.abs(dLat(p, c)) - (p.wid + c.wid) / 2;
        if (gap >= CFG.nearMin && gap <= CFG.nearMax && Math.abs(p.y - c.y) < 1.5) {
          p.energy += CFG.nearEnergy; p.stats.near++; p.nearTimes.push(world.t);
          emit(world, 'nearMiss', { pid: p.pid, x: c.x, d: c.d, y: c.y });
        }
      }
      if (wasAhead !== 'hit') p.nearSeen[c.id] = ahead;
    }
    if (p.inv > 0) p.inv -= dt;
    if (p.truckT > 0) p.truckT -= dt;
  }
}
HOOKS.post.push((w, a, dt) => { spawnTraffic(w); stepTraffic(w, dt); playerVsTraffic(w, dt); });
