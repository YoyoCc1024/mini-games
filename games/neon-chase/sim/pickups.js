// Map pickups (v5): repair kits (+25 durability) and card boxes (a random card), ~every 400–600 m.
// A third sit in risky spots (upper deck, the fork's narrow alley, right after a crosswalk).
// Placement uses its own RNG so the rest of the world (traffic, police) is unchanged for a seed.
// Multiplayer: every player can take every item once (taken[pid]).
import { CFG } from './const.js';
import { roadAt, dLat, TOTAL, FORK } from './road.js';
import { HOOKS, emit } from './world.js';
import { makeRng } from './rng.js';
import { LANES, laneX } from './traffic.js';
import { DRAFTABLE } from './cards.js';

export function pickupPos(k) {
  const r = roadAt(k.d), x = k.branch ? laneX(k.d, k.off, k.branch) : r.cx + k.off;
  return { x, d: k.d, y: (k.level === 1 && r.y2 != null ? r.y2 : r.y) + 1.0 };
}
export function makePickups(world) {
  const rng = makeRng((world.seed ^ 0x9e3779b9) >>> 0), out = []; let i = 0;
  for (let d = 300 + rng.range(0, 200); d < TOTAL - 300; d += rng.range(CFG.pick.gapMin, CFG.pick.gapMax)) {
    const kind = rng.chance(0.5) ? 'repair' : 'card', risky = rng.chance(CFG.pick.risky);
    let dd = d, level = 0, branch = null, off = LANES[rng.int(4)];
    if (risky) {
      // nearest risky spot within 200 m: upper deck, fork alley, just past a crosswalk; else stay risky-flagged in a lane
      for (let s = 0; s < 200; s += 10) {
        const r = roadAt(d + s);
        if (r.y2 != null) { dd = d + s; level = 1; break; }
        if (r.fork && r.fork.f > 0.95) { dd = d + s; branch = 'l'; off = LANES[rng.int(2) + 1] * 0.6; break; }
        if ((world.crossings || []).some(c => Math.abs(c.d + 12 - (d + s)) < 5)) { dd = d + s; break; }
      }
    } else if (roadAt(d).fork) { branch = rng.chance(0.5) ? 'l' : 'r'; }
    const r = roadAt(dd); if (r.fork && !branch) branch = 'r';
    if (branch && !(r.fork && r.fork.f > 0.95)) { // don't place items inside the split/merge ramps
      dd = FORK.d0 + FORK.split + 20 + rng.range(0, FORK.len - 2 * FORK.split - 40);
    }
    out.push({ id: 'k' + i++, kind, d: dd, off, level, branch, risky, taken: {} });
  }
  // the upper deck always holds at least two items: a reason to take the ramp
  let deck = out.filter(k => k.level === 1).length;
  for (const k of out) { if (deck >= 2) break; if (k.level === 1 || roadAt(k.d).sec !== 1) continue; let s = 0; while (s < 700 && roadAt(k.d + s).y2 == null) s += 10; if (s < 700 && roadAt(k.d + s + 40).y2 != null) { k.d += s + 40; k.level = 1; k.risky = true; k.branch = null; deck++; } }
  world.pickups = out.sort((a, b) => a.d - b.d);
}
export function spawnPickupAhead(world, p, kind, dd) {
  const d = p.d + dd, r = roadAt(d), rp = roadAt(p.d);
  // keep the box on the player's line: inside the fork the offset is measured from the branch centre (laneX scales it)
  const branch = r.fork ? (p.branch || (p.x < rp.cx ? 'l' : 'r')) : null;
  let off = p.x - (rp.fork && branch ? rp.fork[branch].cx : rp.cx);
  if (branch) off *= CFG.halfW / r.fork[branch].w;
  world.pickups.push({ id: 'k' + world.pickups.length + 'm' + Math.round(world.t * 10), kind, d, off, level: p.level === 1 && r.y2 != null ? 1 : 0, branch, risky: false, taken: {} });
}
function give(world, p, k) {
  let gain;
  if (k.kind === 'repair') { if (p.hp >= 100) { p.energy += 1; gain = 'energy'; } else { p.hp = Math.min(100, p.hp + CFG.pick.repair); gain = 'hp'; } }
  else if (p.hand.length < CFG.handMax) { p.hand.push(DRAFTABLE[world.rng.int(DRAFTABLE.length)]); gain = 'card'; }
  else { p.energy += 1; gain = 'energy'; }
  k.taken[p.pid] = true; p.stats.pickups = (p.stats.pickups || 0) + 1;
  emit(world, 'pickup', { pid: p.pid, id: k.id, kind: k.kind, gain, x: p.x, d: p.d, y: p.y });
}
export function stepPickups(world) {
  if (!world.pickups) return;
  for (const p of world.players) {
    if (p.busted || p.finished) continue;
    const rad = p.magnetT > 0 ? CFG.pick.magnetR : CFG.pick.r;
    for (const k of world.pickups) {
      if (k.taken[p.pid] || Math.abs(k.d - p.d) > (p.magnetT > 0 ? rad : 2.5)) continue;
      const q = pickupPos(k);
      const sameLevel = p.air ? Math.abs(p.y - q.y) < 2.2 || (p.magnetT > 0 && (k.level === 1) === (p.y > roadAt(p.d).y + CFG.upperH - 0.5)) : (p.level || 0) === k.level;
      if (!sameLevel) continue;
      if (Math.hypot(dLat({ x: q.x, d: q.d }, p), p.magnetT > 0 ? k.d - p.d : 0) < rad) give(world, p, k);
    }
  }
  if (world.step % 120 === 0) { const lo = Math.min(...world.players.map(p => p.d)) - 100; world.pickups = world.pickups.filter(k => k.d > lo); }
}
(HOOKS.init = HOOKS.init || []).push(makePickups);
HOOKS.post.push(stepPickups);
