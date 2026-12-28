// Active-skill slot (v5): pick 1 of 6 at the start, swap during a draft; cast with action { skill: true }.
// Cooldowns count in sim time. Bullet time: solo slows the world (danger.js eases it); in multiplayer it
// only freezes the attacks aimed at you (focusT), so nobody else is slowed.
import { CFG, DT } from './const.js';
import { roadAt, dLat } from './road.js';
import { HOOKS, emit, inBounds } from './world.js';
import { startSkid } from './traffic.js';
import { damagePolice } from './bullets.js';
import { spawnPickupAhead } from './pickups.js';

export const SKILLS = {
  repair: { cd: 40, name: '緊急修理' }, dash: { cd: 12, name: '側閃' }, shield: { cd: 30, name: '防護罩' },
  bullet: { cd: 35, name: '子彈時間' }, magnet: { cd: 30, name: '磁吸補給' }, shock: { cd: 25, name: '震波' },
};
const S = { repairHp: 30, repairT: 1.5, dash: 4, dashInv: 0.5, shieldN: 2, shieldT: 8, bulletT: 3, magnetT: 8, magnetAhead: 40, shockR: 14, shockPush: 4, shockSkid: 1.4, shockPolSkid: 1.5, shockDmg: 10 };

export function castSkill(world, p, a) {
  const id = p.skill, def = SKILLS[id];
  if (!def || world.phase !== 'drive' || p.busted || p.finished || (p.skillCd || 0) > 0) return false;
  if (id === 'repair') p.repairT = S.repairT;
  else if (id === 'dash') {
    const [lo, hi] = inBounds(p);
    const st = (a && a.steer) || 0; // the stick/drag input you hold right now; none -> away from the nearer wall
    let dir = Math.abs(st) > 0.2 ? Math.sign(st) : (p.x - lo < hi - p.x ? 1 : -1);
    if (Math.abs(Math.max(lo, Math.min(hi, p.x + dir * S.dash)) - p.x) < 1) dir = -dir; // pinned on a wall: dash the other way
    p.x = Math.max(lo, Math.min(hi, p.x + dir * S.dash)); p.inv = Math.max(p.inv || 0, S.dashInv);
  } else if (id === 'shield') { p.shield = S.shieldN; p.shieldT = S.shieldT; }
  else if (id === 'bullet') { if (world.players.length === 1) world.bulletT = S.bulletT; else p.focusT = S.bulletT; }
  else if (id === 'magnet') { p.magnetT = S.magnetT; spawnPickupAhead(world, p, 'card', S.magnetAhead); }
  else if (id === 'shock') {
    for (const c of world.traffic) {
      if (c.dead || Math.hypot(dLat(c, p), c.d - p.d) > S.shockR || Math.abs(c.y - p.y) > 2) continue;
      c.push = (dLat(c, p) >= 0 ? 1 : -1) * S.shockPush; startSkid(c, S.shockSkid);
    }
    for (const u of world.police) {
      if (u.dead || u.flying || u.state === 'wreck' || Math.hypot(dLat(u, p), u.d - p.d) > S.shockR) continue;
      u.skid = Math.max(u.skid || 0, S.shockPolSkid); damagePolice(world, u, S.shockDmg, p.pid);
    }
  }
  p.skillCd = def.cd;
  emit(world, 'skill', { pid: p.pid, id, x: p.x, d: p.d, y: p.y });
  return true;
}
// pre: setSkill (start of the run or during a draft) and casting, before the cars move
function skillsPre(world, amap) {
  for (const p of world.players) {
    const a = amap[p.pid]; if (!a) continue;
    if (a.setSkill != null && SKILLS[a.setSkill] && (world.t < 3 || world.phase === 'draft')) { p.skill = a.setSkill; emit(world, 'skillSet', { pid: p.pid, id: p.skill }); }
    if (a.skill) castSkill(world, p, a);
  }
}
export function stepSkills(world, amap, dt) {
  for (const p of world.players) {
    if (p.skillCd > 0) p.skillCd = Math.max(0, p.skillCd - dt);
    if (p.repairT > 0) { const k = Math.min(dt, p.repairT); p.repairT -= k; if (!p.busted) p.hp = Math.min(100, p.hp + S.repairHp * k / S.repairT); }
    if (p.shieldT > 0) { p.shieldT -= dt; if (p.shieldT <= 0) { p.shieldT = 0; p.shield = 0; } }
    if (p.magnetT > 0) p.magnetT = Math.max(0, p.magnetT - dt);
    if (p.focusT > 0) p.focusT = Math.max(0, p.focusT - DT); // real seconds (multiplayer never slows time anyway)
  }
}
HOOKS.pre.push(skillsPre);
HOOKS.post.push(stepSkills);
