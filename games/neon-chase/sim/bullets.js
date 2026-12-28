import { CFG } from './const.js';
import { roadAt, dLat } from './road.js';
import { HOOKS, emit } from './world.js';
import { startSkid } from './traffic.js';
// Attack zones (telegraphed) + moving projectiles (missiles, player rounds).
export const BIG_SRC = new Set(['missile', 'ram', 'crash', 'pincer', 'pit', 'block', 'boss']);
// every hit grants i-frames (v5): 1 s, 1.5 s after big hits; a shield charge absorbs the hit instead
export function hurtPlayer(world, p, dmg, src, big = BIG_SRC.has(src)) {
  if (p.busted || p.finished || p.inv > 0 || p.ghost || dmg <= 0) return false;
  if (p.shield > 0) { p.shield--; p.inv = CFG.inv.small; emit(world, 'shieldBlock', { pid: p.pid, src, x: p.x, d: p.d, y: p.y }); return false; }
  p.hp -= dmg; p.inv = big ? CFG.inv.big : CFG.inv.small; emit(world, 'hitPlayer', { pid: p.pid, dmg, src, x: p.x, d: p.d, y: p.y });
  return true;
}
export const BOSS_HIT_CAP = 100;
export function damagePolice(world, u, dmg, byPid) {
  if (u.state === 'wreck' || u.dead) return;
  if (u.boss) dmg = Math.min(dmg, BOSS_HIT_CAP); // no one-shots: 999 missiles/reflects count as one big hit
  if (u.weakT > 0) dmg *= 3; // boss WEAK window
  if (u.vulnT > 0) dmg *= 4; // paralyzed by a net combo
  else if (u.type === 'armored' && !u.vulnerable) dmg *= 0.25;
  if (u.boss) dmg = Math.min(dmg, BOSS_HIT_CAP * 3); // nothing stacks past one WEAK hit
  u.hp -= dmg; emit(world, 'policeHit', { id: u.id, x: u.x, d: u.d, y: u.y });
  if (u.hp <= 0) wreckPolice(world, u, byPid);
}
export function wreckPolice(world, u, byPid) {
  if (u.state === 'wreck' || u.dead) return;
  u.state = 'wreck'; u.wreckT = 1.6; u.tele = null; if (u.boss) u.flying = true; // it falls, whatever height it hung at
  for (const z of world.zones) if (z.owner === u.id && z.tele > 0) z.dead = true;
  const p = world.players.find(q => q.pid === (byPid || u.target));
  if (p) { p.stats.policeDown++; p.chain = (p.chain || []).filter(t => world.t - t < CFG.chainWindow); p.chain.push(world.t);
    if (p.chain.length >= 3) { p.chain = []; p.wanted = Math.max(1, p.wanted - 1); emit(world, 'chain', { pid: p.pid, wanted: p.wanted }); } }
  const tp = world.players.find(q => q.pid === u.target); if (tp) tp.policeCd = Math.max(tp.policeCd || 0, CFG.policeRespawn);
  emit(world, 'policeDown', { id: u.id, x: u.x, d: u.d, y: u.y, utype: u.type, pid: p && p.pid });
  emit(world, 'explode', { x: u.x, d: u.d, y: u.y + 1, big: u.type === 'armored' || u.type === 'heli' || u.boss });
  if (u.boss) { // the whole force stands down
    world.bossDown = true;
    for (const v of world.police) if (v !== u && !v.dead && v.state !== 'wreck' && v.state !== 'block' && !v.tac) v.state = 'leave'; // the rest of the force pulls off
    for (const q of world.players) if (!q.busted) q.wanted = 1;
    const by = world.players.find(q => q.pid === byPid); if (by) by.stats.boss = true;
    for (const z of world.zones) if (z.owner === u.id) z.dead = true;
    emit(world, 'bossDown', { id: u.id, by: byPid, x: u.x, d: u.d, y: u.y });
  }
}
// geometry: zone at (x,d) in world, possibly following target in 'player' frame
export function zonePos(world, z) {
  if (z.sweep) { // boss sweep: a line that rides with the target and moves across the road
    const p = world.players.find(q => q.pid === z.target), d = (p ? p.d : z.d) + (z.rel || 0), k = Math.max(0, Math.min(1, z.sweep.t / z.sweep.dur));
    return { x: roadAt(d).cx + z.sweep.from + (z.sweep.to - z.sweep.from) * k, d };
  }
  if (z.frame === 'player') { const p = world.players.find(q => q.pid === z.target); const d = (p ? p.d : z.d) + z.rel; return { x: z.x + roadAt(d).cx - roadAt(z.d + z.rel).cx, d }; } // the aim rides the bend with you
  return { x: z.x, d: z.d };
}
export function inZone(world, z, car, pad = 1.0) {
  const { x, d } = zonePos(world, z);
  const dx = (car.x - roadAt(car.d).cx) - (x - roadAt(d).cx); // lateral distance measured along the road
  if (z.shape === 'circle') return Math.hypot(dx, (car.d - d) * 0.6) < z.r + pad;
  return Math.abs(dx) < z.hx + pad && Math.abs(car.d - d) < z.hd + car.len / 2;
}
export function addZone(world, z) {
  z.id = world.nextId++; z.hitSet = {}; z.tick = 0; world.zones.push(z);
  const { x, d } = zonePos(world, z);
  emit(world, 'tele', { id: z.id, kind: z.shape, x, d, r: z.r, hx: z.hx, hd: z.hd, t: z.tele, frame: z.frame, target: z.target, rel: z.rel, attack: z.attack, from: z.from });
  return z;
}
// multiplayer bullet time: attacks aimed at a focused player wait (telegraphs freeze, police rounds crawl)
function focused(world, pid) { const p = pid != null && world.players.find(q => q.pid === pid); return !!(p && p.focusT > 0); }
function airborneSafe(p, z) { return p.air && p.y - (p.groundY ?? p.y) > 1.2 && z.attack !== 'missile'; }
export function stepZones(world, dt) {
  for (const z of world.zones) {
    if (z.dead) continue;
    if (z.tele > 0) { if (!focused(world, z.target)) z.tele -= dt; if (z.tele > 0) continue; z.fired = true; const pos = zonePos(world, z); emit(world, 'shot', { id: z.id, attack: z.attack, x: pos.x, d: pos.d, from: z.from, owner: z.owner }); if (!z.active) z.active = 0.001; }
    z.active -= dt; z.tick -= dt; if (z.sweep) z.sweep.t += dt;
    if (z.tick <= 0) {
      z.tick = z.tickEvery || 999;
      for (const p of world.players) {
        if (p.air && z.attack !== 'missile') continue;
        if (z.once && z.hitSet[p.pid]) continue;
        if (inZone(world, z, p)) {
          z.hitSet[p.pid] = 1;
          if (z.effect === 'skid') { startSkid(p, CFG.spikeSkid); if (z.slowT) p.slowT = z.slowT; emit(world, 'skidStart', { pid: p.pid, src: z.attack }); hurtPlayer(world, p, 2, z.attack); }
          else hurtPlayer(world, p, z.dmg, z.attack);
        }
      }
      // friendly fire + traffic
      for (const u of world.police) if (u.id !== z.owner && u.state !== 'wreck' && !u.flying && inZone(world, z, u, 0.8)) damagePolice(world, u, (z.dmg || 4) * 3, z.target);
      for (const c of world.traffic) if (inZone(world, z, c, 0.6) && c.skid <= 0) { startSkid(c, 1.2); emit(world, 'crash', { x: c.x, d: c.d, y: c.y, who: 'traffic' }); }
    }
    if (z.active <= 0) z.dead = true;
  }
  world.zones = world.zones.filter(z => !z.dead);
}
// moving projectiles: {kind, owner:'police'|pid, x,d,y, vx,vd,vy, ttl, dmg, homing?, target?}
export function addBullet(world, b) { b.id = world.nextId++; world.bullets.push(b); emit(world, 'bullet', { id: b.id, kind: b.kind }); return b; }
export function stepBullets(world, dt0) {
  for (const b of world.bullets) {
    const slow = b.owner === 'police' && focused(world, b.target), dt = slow ? dt0 * 0.35 : dt0;
    if (!slow) b.ttl -= dt;
    if (b.ttl <= 0) { b.dead = true; if (b.kind === 'missile') emit(world, 'explode', { x: b.x, d: b.d, y: b.y }); continue; }
    if (b.homing) {
      const tgt = b.owner === 'police' ? world.players.find(p => p.pid === b.target) : b.rival ? world.players.find(p => p.pid === b.rival && !p.busted) : world.police.find(u => u.id === b.target && u.state !== 'wreck');
      if (tgt && !(b.owner === 'police' && tgt.air)) {
        const dx = tgt.x - b.x, dd = tgt.d - b.d, dy = (tgt.y + 0.8) - b.y; const L = Math.hypot(dx, dd, dy) || 1;
        const sp = b.speed; const k = Math.min(1, dt * b.turn);
        b.vx += (dx / L * sp - b.vx) * k; b.vd += (dd / L * sp - b.vd) * k; b.vy += (dy / L * sp - b.vy) * k;
      } else if (b.owner === 'police') { b.vy -= 20 * dt; }
    }
    b.x += b.vx * dt; b.d += b.vd * dt; b.y += b.vy * dt;
    if (b.y < 0.2 + (b.groundY || 0) && b.kind === 'missile' && b.vy < 0 && b.ttl < 5.6) { b.dead = true; emit(world, 'explode', { x: b.x, d: b.d, y: b.y }); continue; }
    if (b.owner === 'police') {
      for (const p of world.players) if (Math.hypot(p.x - b.x, p.d - b.d, (p.y + 0.8) - b.y) < 2.2) { b.dead = true; hurtPlayer(world, p, b.dmg, b.kind); emit(world, 'explode', { x: b.x, d: b.d, y: b.y }); break; }
      if (!b.dead) for (const c of world.traffic) if (Math.abs(dLat(c, b)) < c.wid / 2 + 0.3 && Math.abs(c.d - b.d) < c.len / 2 + 0.3 && b.y < c.y + 2) { b.dead = true; startSkid(c, 1.5); emit(world, 'explode', { x: b.x, d: b.d, y: b.y }); break; }
    } else {
      if (b.rival) for (const p of world.players) if (p.pid === b.rival && Math.hypot(p.x - b.x, p.d - b.d, (p.y + 0.8) - b.y) < 2.2) { b.dead = true; hurtPlayer(world, p, 18, 'rivalMissile'); startSkid(p, 1.2); emit(world, 'explode', { x: b.x, d: b.d, y: b.y }); break; }
      if (!b.dead) for (const u of world.police) if (u.state !== 'wreck' && Math.hypot(u.x - b.x, u.d - b.d, (u.y + (u.flying ? 0 : 0.8)) - b.y) < (b.r || 1.8)) { b.dead = true; damagePolice(world, u, b.dmg, b.owner); if (b.kind === 'missile') emit(world, 'explode', { x: b.x, d: b.d, y: b.y }); break; }
    }
  }
  world.bullets = world.bullets.filter(b => !b.dead);
}
HOOKS.post.push((w, a, dt) => { for (const p of w.players) p.groundY = p.air ? (p.groundY ?? 0) : p.y; stepZones(w, dt); stepBullets(w, dt); });
