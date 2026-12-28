import { CFG } from './const.js';
import { roadAt, SEC_START, dLat, FORK } from './road.js';
import { HOOKS, emit } from './world.js';
export const PED_SECS = [0, 3];
export function addWanted(world, p, n) {
  const before = p.wanted;
  p.wanted = Math.max(1, Math.min(5, p.wanted + n));
  p.stats.maxWanted = Math.max(p.stats.maxWanted, p.wanted);
  if (p.wanted !== before) emit(world, 'wanted', { pid: p.pid, wanted: p.wanted });
  if (n > 0) p.unseen = 0;
}
export function makeCrossings(world) {
  const r = world.rng; const out = [];
  for (const s of PED_SECS) {
    let d = SEC_START[s] + 300;
    const nearFork = (d) => d > FORK.d0 - 60 && d < FORK.d0 + FORK.len + 60; // nobody crosses a split highway
    while (d < SEC_START[s + 1] - 300) { if (!nearFork(d)) out.push({ d, waveT: 0, spawned: 0 }); d += r.range(CFG.crossGapMin, CFG.crossGapMax); }
  }
  world.crossings = out;
}
function lead(world) { let m = 0; for (const p of world.players) if (!p.busted) m = Math.max(m, p.d); return m; }
export function stepPeds(world, amap, dt) {
  const L = lead(world);
  // spawn waves at crossings 90..300 m ahead
  for (const c of world.crossings) {
    if (c.d < L + 90 || c.d > L + 300) continue;
    c.waveT -= dt;
    if (c.waveT <= 0 && c.spawned < 3) {
      c.waveT = world.rng.range(3, 6); c.spawned++;
      const n = 2 + world.rng.int(4), side = world.rng.chance(0.5) ? -1 : 1, r = roadAt(c.d);
      for (let i = 0; i < n; i++) world.peds.push({ id: world.nextId++, x: r.cx + side * (CFG.halfW + 1 + i * 0.8), d: c.d + world.rng.range(-1.5, 1.5), vx: -side * CFG.pedSpeed * world.rng.range(0.85, 1.2), state: 'walk', t: 0, look: world.rng.int(6) });
    }
  }
  // horn
  for (const p of world.players) {
    const a = amap[p.pid]; if (p.hornCd > 0) p.hornCd -= dt;
    if (a && a.horn && !(p.hornCd > 0)) {
      p.hornCd = 0.8; emit(world, 'horn', { pid: p.pid });
      for (const q of world.peds) if ((q.state === 'walk') && q.d > p.d && q.d < p.d + CFG.hornRange) { q.state = 'flee'; q.vx = (q.x >= p.x ? 1 : -1) * CFG.pedFlee; }
    }
  }
  for (const q of world.peds) {
    q.t += dt;
    if (q.state === 'tumble') { if (q.t > CFG.pedTumble) { q.state = 'run'; q.t = 0; q.vx = (q.vx >= 0 ? 1 : -1) * 3.5; } else { q.x += q.vx * dt; q.d += q.vd * dt; q.vd *= Math.pow(0.1, dt); q.vx *= Math.pow(0.1, dt); } continue; }
    q.x += q.vx * dt;
    const r = roadAt(q.d);
    if (Math.abs(q.x - r.cx) > CFG.halfW + 4) q.dead = true;
    if (q.d < L - 60) q.dead = true;
  }
  // hits
  for (const p of world.players) {
    if (p.busted || p.finished || p.air) continue;
    for (const q of world.peds) {
      if (q.state !== 'walk' && q.state !== 'flee') continue;
      if (Math.abs(dLat(q, p)) < p.wid / 2 + 0.35 && Math.abs(q.d - p.d) < p.len / 2 + 0.35) {
        q.state = 'tumble'; q.t = 0; q.vx = (q.x >= p.x ? 1 : -1) * 6; q.vd = p.speed * 0.4;
        p.stats.pedHits++;
        addWanted(world, p, 1);
        (world.pendingPolice = world.pendingPolice || []).push({ t: world.t + world.rng.range(0.5, 2), pid: p.pid, reason: 'ped' });
        emit(world, 'pedHit', { pid: p.pid, x: q.x, d: q.d, id: q.id });
      }
    }
  }
  world.peds = world.peds.filter(q => !q.dead);
}
(HOOKS.init = HOOKS.init || []).push(makeCrossings);
HOOKS.post.push(stepPeds);
