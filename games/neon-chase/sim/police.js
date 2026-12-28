import { CFG } from './const.js';
import { roadAt, bounds, dLat } from './road.js';
import { HOOKS, emit, cruiseOf } from './world.js';
import { addZone, addBullet, damagePolice, wreckPolice, hurtPlayer } from './bullets.js';
import { collideCars, startSkid } from './traffic.js';
import { addWanted } from './peds.js';
export const PTYPE = {
  patrol:      { hp: 30, len: 4.6, wid: 2.1, cool: 3.5, flying: false, catchUp: 8 },
  interceptor: { hp: 30, len: 4.6, wid: 2.0, cool: 4.0, flying: false },
  spiker:      { hp: 30, len: 5.0, wid: 2.1, cool: 9.0, flying: false },
  roadblock:   { hp: 40, len: 4.8, wid: 2.2, cool: 2.5, flying: false },
  armored:     { hp: 120, len: 6.2, wid: 2.5, cool: 7.0, flying: false, catchUp: 6 },
  heli:        { hp: 60, len: 10, wid: 3, cool: 5.0, flying: true, catchUp: 11 },
  drone:       { hp: 12, len: 1.2, wid: 1.2, cool: 6.0, flying: true, catchUp: 14 },
  gunship:     { hp: 600, len: 14, wid: 4, cool: 99, flying: true, catchUp: 14 }, // finale boss (boss.js drives it)
};
// desired roster per wanted star (per target player)
export function roster(wanted) {
  const g = ['patrol'];
  if (wanted >= 2) g.push('interceptor');
  if (wanted >= 3) g.push('spiker');
  if (wanted >= 5) g.push('armored');
  if (wanted >= 3) g.push('patrol');
  if (wanted >= 4) g.push('patrol');
  const air = []; if (wanted >= 3) air.push('heli'); if (wanted >= 4) air.push('drone');
  return { ground: g.slice(0, CFG.maxGround), air };
}
function unitsOf(world, pid) { return world.police.filter(u => u.target === pid && u.state !== 'wreck' && !u.dead); }
export function makeUnit(world, type, p, d, x) {
  const T = PTYPE[type];
  const r = roadAt(d);
  return { id: world.nextId++, kind: 'police', type, target: p.pid, x: x ?? r.cx, d, y: T.flying ? r.y + (type === 'heli' ? 22 : 7) : r.y, vy: 0, air: false, level: 0, flying: T.flying,
    speed: p.speed + (d < p.d ? 12 : -6), hp: T.hp, len: T.len, wid: T.wid, state: 'chase', cool: 2 + world.rng.range(0, 2), yaw: 0, skid: 0, stall: 0, side: world.rng.chance(0.5) ? -1 : 1, branch: null, dead: false };
}
export function spawnPolice(world, p, type, opts = {}) {
  let d, x;
  const r = roadAt(p.d);
  if (type === 'interceptor' || type === 'spiker') d = p.d + 140;
  else if (type === 'heli') d = p.d - 80;
  else if (type === 'drone') d = p.d - 30;
  else d = p.d - 70;
  x = roadAt(d).cx + world.rng.range(-5, 5);
  const u = makeUnit(world, type, p, d, x);
  world.police.push(u);
  emit(world, 'policeSpawn', { id: u.id, utype: type, pid: p.pid });
  return u;
}
export function spawnRoadblock(world, p) {
  const d = p.d + 260; const r = roadAt(d);
  if (r.fork || r.y2 != null) return;
  const gap = world.rng.int(4); const lanes = [-6.375, -2.125, 2.125, 6.375];
  const units = [];
  for (let i = 0; i < 4; i++) if (i !== gap) { const u = makeUnit(world, 'roadblock', p, d, r.cx + lanes[i]); u.speed = 0; u.state = 'block'; u.yaw = 1.2 * (i % 2 ? 1 : -1); units.push(u); world.police.push(u); }
  emit(world, 'setpiece', { kind: 'roadblock', pid: p.pid, d, x: r.cx + lanes[gap], gapX: r.cx + lanes[gap] });
  return units;
}
function aimTarget(world, u, p) {
  const dec = world.decoys.find(o => o.pid === p.pid && o.t > 0);
  return dec ? dec : p;
}
// where the player will be laterally at distance dz if they hold their line (bends shift the road)
const aheadX = (p, dz) => p.x + roadAt(dz).cx - roadAt(p.d).cx;
export function attack(world, u, p) {
  const T = aimTarget(world, u, p);
  const from = { x: u.x, d: u.d, y: u.y + 1.2 };
  const base = { owner: u.id, target: p.pid, from };
  const decoyShot = T !== p;
  if (decoyShot) { addZone(world, { ...base, attack: 'decoy', shape: 'circle', frame: 'world', x: T.x, d: T.d, r: 1.6, tele: 0.6, active: 0.01, dmg: 0, once: true }); return; }
  switch (u.type) {
    case 'patrol':
      if (world.rng.chance(0.12)) { u.ramT = 0.75; u.ramX = p.x; emit(world, 'tele', { kind: 'ram', id: u.id, t: 0.75, x: p.x, d: p.d, attack: 'ram' }); return; }
      for (let i = 0; i < 2; i++) addZone(world, { ...base, attack: 'pistol', shape: 'circle', frame: 'player', x: p.x, rel: 0, d: p.d, r: 1.5, tele: 0.75 + i * 0.35, active: 0.01, dmg: CFG.dmg.bullet * 2, once: true });
      return;
    case 'interceptor': {
      const t = 0.9; addZone(world, { ...base, attack: 'spray', shape: 'strip', frame: 'world', x: aheadX(p, p.d + p.speed * t), d: p.d + p.speed * t, hx: 1.6, hd: 3, tele: t, active: 0.35, tickEvery: 0.1, dmg: CFG.dmg.bullet, once: true }); return; }
    case 'spiker': {
      const t = 1.4; const dz = p.d + p.speed * t + 10;
      addZone(world, { ...base, attack: 'spikes', shape: 'strip', frame: 'world', x: aheadX(p, dz), d: dz, hx: 3.6, hd: 1.2, tele: t, active: 6, tickEvery: 0.05, effect: 'skid', once: true }); return; }
    case 'roadblock':
      addZone(world, { ...base, attack: 'rifle', shape: 'circle', frame: 'player', x: p.x, rel: 0, d: p.d, r: 1.5, tele: 0.8, active: 0.01, dmg: CFG.dmg.bullet * 2, once: true }); return;
    case 'heli': {
      if (world.tunnel) return;
      const t = 1.0; addZone(world, { ...base, attack: 'strafe', shape: 'strip', frame: 'world', x: aheadX(p, p.d + p.speed * t + 20), d: p.d + p.speed * t + 20, hx: 1.4, hd: 30, tele: t, active: 0.8, tickEvery: 0.2, dmg: CFG.dmg.strafe }); return; }
    case 'drone':
      addZone(world, { ...base, attack: 'shock', shape: 'circle', frame: 'player', x: p.x, rel: 0, d: p.d, r: 1.8, tele: 1.0, active: 0.01, dmg: CFG.dmg.shock, once: true });
      return;
    case 'armored':
      emit(world, 'tele', { kind: 'lock', id: u.id, t: 1.0, target: p.pid, attack: 'missile' });
      u.missileT = 1.0; return;
  }
}
function steerUnit(world, u, p, dt) {
  const T = aimTarget(world, u, p);
  let wantD, wantX;
  const r = roadAt(u.d);
  switch (u.type) {
    case 'patrol': wantD = T.d - 0.5; wantX = T.x + u.side * 3.9; break;
    case 'interceptor': wantD = T.d + 24; wantX = T.x; break;
    case 'spiker': wantD = T.d + 55; wantX = T.x; break;
    case 'armored': wantD = T.d - 10; wantX = T.x; break;
    case 'heli': wantD = T.d + 12; wantX = T.x; break;
    case 'drone': wantD = T.d + 1; wantX = T.x; break;
  }
  if (u.tac && u.want) { wantD = u.want.d; wantX = r.cx + u.want.off; } // a tactic (tactics.js) places this unit
  else wantX += r.cx - roadAt(T.d).cx; // same lane offset as the target, measured on the road where this unit is
  if (u.ramT > 0) { u.ramT -= dt; if (u.ramT <= 0) { u.lunge = 0.5; } }
  if (u.lunge > 0) { u.lunge -= dt; wantX = u.ramX; }
  const err = wantD - u.d;
  // police can only go a bit faster than the normal cruising speed: a boosting player really pulls away
  const cap = cruiseOf(world) + (PTYPE[u.type].catchUp ?? CFG.policeCatch);
  let vT = Math.min(cap, (T.speed || p.speed) + Math.max(-12, Math.min(18, err * 1.4)));
  if (u.tac && u.want && u.want.vmax != null) vT = Math.min(vT, u.want.vmax); // committed to a manoeuvre: no extra catch-up
  if (u.stall > 0) { u.stall -= dt; u.speed = Math.max(0, u.speed - 30 * dt); }
  else if (u.skid > 0) { u.speed = Math.max(10, u.speed - 8 * dt); }
  else u.speed += (vT - u.speed) * Math.min(1, dt * 2.5);
  const cxa = r.cx; u.d += u.speed * dt; const r2 = roadAt(u.d); u.x += r2.cx - cxa; // ride the bend
  // avoid traffic (imperfect)
  if (!u.flying && u.skid <= 0 && u.stall <= 0) {
    for (const c of world.traffic) if (c.d > u.d && c.d - u.d < 16 && Math.abs(dLat(c, u)) < 2.4) { if (world.rng.chance(dt * 4)) u.dodge = (u.x < c.x ? -1 : 1) * 3.6; }
  }
  if (u.dodge) { wantX += u.dodge; u.dodge *= Math.pow(0.3, dt); if (Math.abs(u.dodge) < 0.2) u.dodge = 0; }
  const resp = u.lunge > 0 ? 6 : u.skid > 0 ? 0.4 : (u.tac && u.want && u.want.resp) || 1.8;
  u.x += (wantX - u.x) * Math.min(1, dt * resp);
  if (u.skid > 0) { u.skid -= dt; u.yaw = Math.sin(world.t * 8) * 0.7; u.x += Math.sin(world.t * 7) * dt * 4; } else u.yaw = (wantX - u.x) * -0.04;
  if (!u.flying) {
    if (r.fork && !u.branch) u.branch = u.x < r.cx ? 'l' : 'r'; if (!r.fork) u.branch = null;
    const [lo, hi] = bounds(u.d, u.branch);
    if (u.x < lo + 1 || u.x > hi - 1) { u.x = Math.max(lo + 1, Math.min(hi - 1, u.x)); if (u.skid > 0 || u.lunge > 0) { damagePolice(world, u, 15, p.pid); emit(world, 'crash', { x: u.x, d: u.d, y: u.y, who: 'police' }); } }
    if (!u.air) u.y = r.y;
  } else u.y = r.y + (u.type === 'heli' ? 22 : 6.5);
}
// a parked blocker: slides to its slot (tactics), shoots unless it is part of a tactic, and is a solid wall:
// hitting it costs 12 hp (big hit) and 40% speed and knocks it aside; a smash/ram card just plows through
function stepBlock(world, u, p, dt) {
  const r = roadAt(u.d); u.y = r.y; if (u.d < p.d - 60) { u.dead = true; return; }
  if (u.want) u.x += (r.cx + u.want.off - u.x) * Math.min(1, dt * (u.want.resp || 4));
  u.cool -= dt;
  if (!u.tac && u.cool <= 0 && p.level !== 1 && u.d - p.d < 140 && u.d > p.d + 15) { u.cool = PTYPE.roadblock.cool + world.rng.range(0, 1.5); attack(world, u, p); }
  for (const q of world.players) {
    if (q.busted || q.finished || q.air || (q.level || 0) !== 0 || !collideCars(u, q)) continue;
    const smash = q.fx && q.fx.smash > 0;
    if (!smash) { hurtPlayer(world, q, CFG.dmg.block, 'block', true); q.speed *= 0.6; startSkid(q, 0.8); emit(world, 'skidStart', { pid: q.pid, src: 'block' }); }
    emit(world, smash ? 'smash' : 'crash', { x: u.x, d: u.d, y: u.y, pid: q.pid, who: 'police' });
    emit(world, 'blockHit', { pid: q.pid, id: u.id, tac: u.tac, smash });
    u.state = 'wreck'; u.wreckT = 1.2; u.speed = q.speed * 0.9; u.x += (u.x >= q.x ? 1.5 : -1.5); delete u.tac; delete u.want; break;
  }
}
export function stepPolice(world, amap, dt) {
  world.tunnel = roadAt(Math.max(0, ...world.players.map(p => p.d))).tunnel;
  // queued extra units (ped hits)
  if (world.pendingPolice) for (const q of world.pendingPolice) if (!q.done && world.t >= q.t) { const p = world.players.find(x => x.pid === q.pid); if (p && !p.busted && !world.noPolice) { spawnPolice(world, p, 'patrol').extra = true; } q.done = true; }
  if (world.pendingPolice) world.pendingPolice = world.pendingPolice.filter(q => !q.done);
  for (const p of world.players) {
    if (p.busted || p.finished) continue;
    const active = !world.noPolice && world.t >= (world.policeStart ?? 15);
    const mine = unitsOf(world, p.pid);
    if (world.sec === 5 && !world.bossDown && p.wanted < CFG.finaleMinWanted) p.wanted = CFG.finaleMinWanted; // finale: the whole force shows up
    const want = roster(p.wanted); if (world.sec === 5 && !world.bossDown && !want.ground.includes('armored')) want.ground.push('armored');
    p.policeCd = (p.policeCd || 0) - dt;
    if (active && p.policeCd <= 0) {
      const have = {}; for (const u of mine) have[u.type] = (have[u.type] || 0) + 1;
      const need = {}; for (const t of [...want.ground, ...want.air]) need[t] = (need[t] || 0) + 1;
      for (const t in need) if ((have[t] || 0) < need[t]) { spawnPolice(world, p, t); p.policeCd = CFG.policeRespawn; break; }
    }
    // (v5: the fixed roadblock set piece is replaced by the gapblock tactic in tactics.js)
    // wanted: seen/unseen
    const seen = mine.some(u => !u.flying && Math.abs(u.d - p.d) < 80) || (mine.some(u => u.type === 'heli') && !world.tunnel);
    const hidden = world.decoys.some(o => o.pid === p.pid && o.t > 0) || p.smoke > 0 || world.tunnel;
    if (!seen || hidden) { p.unseen += dt; p.seenT = 0; if (p.unseen >= CFG.wantedDecay) { p.unseen = 0; addWanted(world, p, -1); } }
    else { p.seenT = (p.seenT || 0) + dt; if (p.seenT > 60) { p.seenT = 0; addWanted(world, p, 1); } }
  }
  for (const u of world.police) {
    const p = world.players.find(q => q.pid === u.target);
    if (u.state === 'leave') continue;
    if (u.state === 'wreck') { u.wreckT -= dt; u.speed = Math.max(0, u.speed - 30 * dt); u.d += u.speed * dt; u.yaw += dt * 8; if (u.flying) { u.y -= dt * 12; } if (u.wreckT <= 0) u.dead = true; continue; }
    if (u.boss) continue; // boss.js moves and fires it; never 'lost'
    if (!p || p.busted || p.finished) { u.d += u.speed * dt; if (!p || u.d < p.d - 150) u.dead = true; continue; }
    if (u.state === 'block') { stepBlock(world, u, p, dt); continue; }
    if (u.vulnT > 0) u.vulnT -= dt;
    steerUnit(world, u, p, dt);
    if (!u.flying && u.d < p.d - CFG.loseDist) { u.dead = true; p.unseen += CFG.loseBonus; emit(world, 'lost', { pid: p.pid, id: u.id, utype: u.type }); continue; }
    if (u.flying && u.d < p.d - CFG.loseDist * 1.3) { u.dead = true; p.unseen += CFG.loseBonus; emit(world, 'lost', { pid: p.pid, id: u.id, utype: u.type }); continue; }
    if (u.missileT > 0) { u.missileT -= dt; if (u.missileT <= 0 && u.state !== 'wreck') addBullet(world, { kind: 'missile', owner: 'police', target: p.pid, src: u.id, x: u.x, d: u.d + 3, y: u.y + 2, vx: 0, vd: p.speed + 25, vy: 3, speed: p.speed + 28, turn: 2.2, ttl: 6, dmg: CFG.dmg.missile, homing: true }); }
    u.cool -= dt;
    const inRange = Math.abs(u.d - p.d) < (u.type === 'heli' ? 60 : 45);
    const deckSafe = p.level === 1 && !u.flying; // ground units can't hit you on the upper deck
    if (!u.tac && u.cool <= 0 && inRange && !deckSafe && u.stall <= 0 && u.skid <= 0 && !(u.netT > 0)) { u.cool = PTYPE[u.type].cool * CFG.policeCoolMul * world.rng.range(0.85, 1.25); attack(world, u, p); }
    if (u.netT > 0) { u.netT -= dt; u.speed = Math.max(0, u.speed - 35 * dt); }
    // collisions
    if (!u.flying) {
      for (const c of world.traffic) if (collideCars(u, c)) { damagePolice(world, u, 22, p.pid); startSkid(u, 1.2); startSkid(c, 1.2); c.push = c.x > u.x ? 2 : -2; u.d = Math.min(u.d, c.d - (c.len + u.len) / 2 - 0.1); emit(world, 'crash', { x: u.x, d: u.d, y: u.y, who: 'police' }); }
      for (const q of world.players) if (!q.air && collideCars(u, q)) {
        if (u.lunge > 0) { hurtPlayer(world, q, CFG.dmg.ram, 'ram'); startSkid(q, 1.2); emit(world, 'skidStart', { pid: q.pid }); u.lunge = 0; }
        u.x += (u.x > q.x ? 1 : -1) * 0.8; emit(world, 'crash', { x: (u.x + q.x) / 2, d: u.d, y: u.y, who: 'police', pid: q.pid });
      }
      for (const v of world.police) if (v !== u && !v.flying && v.state !== 'wreck' && collideCars(u, v) && (u.skid > 0 || v.skid > 0 || v.state === 'block' || v.netT > 0)) { damagePolice(world, u, 25, p.pid); damagePolice(world, v, 25, p.pid); startSkid(u, 1); }
    }
  }
  world.police = world.police.filter(u => !u.dead);
}
HOOKS.post.push(stepPolice);
