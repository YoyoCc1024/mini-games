// Finale boss (v5): gunship 鐵鷹 over the sea bridge. One per run; hunts the leading player.
//   phase 1 (hp > 400): a red line sweeps across the road (cross it at the right moment) + calls a pincer every 2nd cycle
//   phase 2 (hp > 200): 4-circle missile volley with one safe slot; afterwards it hangs low for 3 s (WEAK: damage x3)
//   phase 3: drops low (ground weapons reach it), lights you with its spotlight, alternates sweep and volley
// Optional: you can just survive to the harbour. Downing it: big explosion, +3000 score, wanted back to 1★.
// The boss is a police unit (u.boss) that police.js leaves alone; this module moves it and attacks.
import { roadAt, SEC_START } from './road.js';
import { HOOKS, emit } from './world.js';
import { addZone, zonePos } from './bullets.js';
import { makeUnit } from './police.js';
import { startTactic, canStart } from './tactics.js';

export const BOSS = {
  at: 1500, hp: 380, p1: 250, p2: 120, enter: 3, ahead: 26, high: 14, low: 8, ground: 6, retarget: 1.5,
  cyc: [0, 4, 5, 4], sweep: { hx: 1.2, hd: 6, tele: 1.0, dur: 2, every: 0.2, dmg: 2, span: 6.8 },
  volley: { offs: [-6.8, -3.4, 0, 3.4, 6.8], r: 2.2, tele: 1.2, lead: 1.2, dmg: 13 }, weak: 3,
};
const registerThreat = (world, t) => (world.threats = world.threats || []).push(t);
const alivePlayers = (world) => world.players.filter(p => !p.busted && !p.finished && !p.left);
function leader(world) { let b = null; for (const p of alivePlayers(world)) if (!b || p.d > b.d) b = p; return b; }
export const bossOf = (world) => world.bossId != null ? world.police.find(u => u.id === world.bossId && !u.dead) : null;

function spawnBoss(world, p) {
  const u = makeUnit(world, 'gunship', p, p.d - 60, roadAt(p.d - 60).cx);
  Object.assign(u, { boss: true, phase: 1, weakT: 0, weakIn: 0, bt: BOSS.enter, cyc: 0, hp: BOSS.hp, flying: true, retgt: null });
  u.y = roadAt(u.d).y + BOSS.high; u.speed = p.speed + 10;
  world.police.push(u); world.bossId = u.id; world.bossSpawned = true;
  emit(world, 'bossIn', { id: u.id, pid: p.pid, x: u.x, d: u.d, y: u.y });
  return u;
}
function sweep(world, u, p) {
  const s = BOSS.sweep, dir = (u.cyc % 2) ? 1 : -1;
  const z = addZone(world, { owner: u.id, target: p.pid, attack: 'sweep', shape: 'strip', frame: 'player', x: p.x, rel: 0, d: p.d, hx: s.hx, hd: s.hd, tele: s.tele, active: s.dur, tickEvery: s.every, dmg: s.dmg,
    sweep: { from: -dir * s.span, to: dir * s.span, dur: s.dur, t: 0 }, from: { x: u.x, d: u.d, y: u.y } });
  u.sweepZ = z.id;
}
function volley(world, u, p) {
  const v = BOSS.volley, safe = world.rng.int(v.offs.length), d = p.d + Math.max(20, p.speed * v.lead), r = roadAt(d);
  u.volley = [];
  v.offs.forEach((o, i) => { if (i === safe) return; const z = addZone(world, { owner: u.id, target: p.pid, attack: 'volley', shape: 'circle', frame: 'world', x: r.cx + o, d, r: v.r, tele: v.tele, active: 0.05, dmg: v.dmg, once: true, from: { x: u.x, d: u.d, y: u.y } }); u.volley.push(z.id); });
  u.safeX = r.cx + v.offs[safe]; u.weakIn = v.tele; // it hangs low right after the volley lands
  emit(world, 'bossVolley', { id: u.id, pid: p.pid, d, safeX: u.safeX });
}
export function stepBoss(world, amap, dt) {
  const lead = leader(world);
  if (!world.bossSpawned) { if (lead && lead.d >= SEC_START[5] + BOSS.at) spawnBoss(world, lead); return; }
  const u = bossOf(world); if (!u || u.state === 'wreck') return;
  if (u.state !== 'chase') u.state = 'chase'; // nothing sends the boss away
  if (!lead) { u.dead = true; world.bossId = null; return; } // everyone finished/busted: it leaves
  // target = leading player; switching is announced 1.5 s ahead
  let p = world.players.find(q => q.pid === u.target);
  if (lead.pid !== u.target) {
    if (!u.retgt || u.retgt.pid !== lead.pid) { u.retgt = { pid: lead.pid, t: BOSS.retarget }; emit(world, 'bossRetarget', { pid: lead.pid, t: BOSS.retarget, from: u.target }); }
    u.retgt.t -= dt; if (u.retgt.t <= 0) { u.target = lead.pid; u.retgt = null; p = lead; }
  } else u.retgt = null;
  if (!p || p.busted || p.finished || p.left) p = lead;
  // phase by hp
  const ph = u.hp > BOSS.p1 ? 1 : u.hp > BOSS.p2 ? 2 : 3;
  if (ph !== u.phase) { u.phase = ph; u.bt = Math.min(u.bt, 1.5); emit(world, 'bossPhase', { id: u.id, phase: ph, x: u.x, d: u.d, y: u.y }); }
  // weak window
  if (u.weakIn > 0) { u.weakIn -= dt; if (u.weakIn <= 0) { u.weakIn = 0; u.weakT = BOSS.weak; emit(world, 'bossWeak', { id: u.id, t: BOSS.weak }); } }
  if (u.weakT > 0) u.weakT -= dt;
  // flight: hover ahead of the target; low while weak, lowest in phase 3
  const r = roadAt(u.d), wantD = p.d + BOSS.ahead, wantOff = (p.x - roadAt(p.d).cx) * 0.4;
  const err = wantD - u.d; u.speed = p.speed + Math.max(-15, Math.min(25, err * 1.2)); u.d += u.speed * dt;
  const r2 = roadAt(u.d), off = u.x - r.cx, nOff = off + (wantOff - off) * Math.min(1, dt * 1.2); // road-relative: it follows the curve
  u.x = r2.cx + nOff; const wantX = r2.cx + wantOff;
  u.flying = u.phase < 3;
  const alt = u.phase === 3 ? BOSS.ground : u.weakT > 0 ? BOSS.low : BOSS.high;
  u.y += (r2.y + alt - u.y) * Math.min(1, dt * 2); u.yaw = (wantX - u.x) * -0.03;
  // attacks
  u.bt -= dt;
  if (u.bt <= 0 && u.weakT <= 0 && u.weakIn <= 0) {
    u.cyc++; u.bt = BOSS.cyc[u.phase];
    if (u.phase === 1) { sweep(world, u, p); if (u.cyc % 2 === 0 && !p.tac && canStart(world, p, 'pincer')) startTactic(world, p, 'pincer'); }
    else if (u.phase === 2) volley(world, u, p);
    else { if (u.cyc % 2) volley(world, u, p); else sweep(world, u, p); if (!p.tac2) startTactic(world, p, 'spotlight', 'tac2', u); }
  }
  // threats for the DANGER cue: the volley is a boss attack (slow-mo ignores the 6 s gap); the sweep is a normal one
  for (const z of world.zones) {
    if (z.owner !== u.id || z.dead) continue;
    if (z.attack === 'volley' && z.tele > 0) registerThreat(world, { pid: z.target, kind: 'boss', key: 'boss:' + (u.volley || []).join('-'), d: z.d, x: u.safeX, v: 0, onPath: true, boss: true });
    if (z.attack === 'sweep') { // only while the line is about to cross you
      const q = world.players.find(o => o.pid === z.target) || p, pos = zonePos(world, z), gap = Math.abs((pos.x - roadAt(pos.d).cx) - (q.x - roadAt(q.d).cx));
      registerThreat(world, { pid: q.pid, kind: 'boss', key: 'sweep:' + z.id, d: q.d + 1, x: pos.x, v: 0, onPath: z.tele <= 0.3 && gap < z.hx + 1.5 });
    }
  }
}
// after police.js / tactics.js
HOOKS.post.push(stepBoss);
