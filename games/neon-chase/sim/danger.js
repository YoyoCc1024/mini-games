// DANGER slow-mo (v5): starts when a threat on your path is ~0.9 s away, eases in, holds until you pass or
// dodge it, eases out; >= 6 s between slow-mos (boss attacks excepted); never in multiplayer (banner only).
// Threat sources: roadblock units, spike/strafe zones, closed car bands ("walls"), cars you are about to hit
// (react charges), and threats registered by tactics/boss via registerThreat().
import { CFG, DT } from './const.js';
import { roadAt, bounds, dLat } from './road.js';
import { HOOKS, emit } from './world.js';
import { zonePos } from './bullets.js';
import { willHit } from './run.js';

const D = () => CFG.danger;
export const HINT = { block: '找綠色缺口', spikes: '跳過去或打掉路肩的車', strafe: '換車道', wall: '找空隙', react: '閃開前車', pit: '換邊', pincer: '加速衝出', boss: '紅線找空隙・飛彈找綠光' };
const rel = (e) => e.x - roadAt(e.d).cx;

// tactics/boss: { pid, kind, d, x, onPath, v?, key, boss? } — valid for the current step only
export function registerThreat(world, t) { (world.threats = world.threats || []).push(t); }

function walls(world, p) {
  const out = [], seen = new Set(), lead = D().lead * 1.4;
  for (const c of world.traffic) {
    if (c.dead || c.d < p.d + 12 || c.d > p.d + 12 + Math.max(10, p.speed) * lead || Math.abs(c.y - p.y) > 1.5) continue;
    const band = world.traffic.filter(o => !o.dead && Math.abs(o.d - c.d) < 7 && Math.abs(o.y - p.y) < 1.5);
    if (band.length < 2) continue;
    const key = 'wall:' + Math.min(...band.map(o => o.id)); if (seen.has(key)) continue; seen.add(key);
    const cx = roadAt(c.d).cx, [lo, hi] = bounds(c.d, p.branch).map(v => v - cx);
    const iv = band.map(o => [rel(o) - o.wid / 2 - 0.2, rel(o) + o.wid / 2 + 0.2]).sort((a, b) => a[0] - b[0]);
    let x = lo, gap = false; for (const [a, b] of iv) { if (a - x >= CFG.carW + 1) { gap = true; break; } x = Math.max(x, b); } if (hi - x >= CFG.carW + 1) gap = true;
    if (gap) continue;
    const d = Math.min(...band.map(o => o.d - o.len / 2)), v = band.reduce((s, o) => s + o.speed, 0) / band.length;
    out.push({ kind: 'wall', key, d, x: c.x, v, onPath: true });
  }
  return out;
}
// every threat for player p this step
export function threatsFor(world, p) {
  const out = [], px = rel(p);
  // roadblocks (incl. tactic blockers): on path if you overlap a blocker laterally
  const blocks = world.police.filter(u => u.state === 'block' && !u.dead && u.d > p.d); // anyone's roadblock is solid for you too
  const rows = {}; for (const u of blocks) (rows[Math.round(u.d / 10)] = rows[Math.round(u.d / 10)] || []).push(u);
  for (const k in rows) { const r = rows[k], d = Math.min(...r.map(u => u.d - u.len / 2)); out.push({ kind: 'block', key: 'block:' + k, d, x: r[0].x, v: 0, onPath: p.level === 0 && r.some(u => Math.abs(dLat(u, p)) < (u.wid + p.wid) / 2 + 0.8) }); }
  for (const z of world.zones) {
    if (z.dead || z.target !== p.pid || (z.attack !== 'spikes' && z.attack !== 'strafe')) continue;
    const pos = zonePos(world, z), zx = pos.x - roadAt(pos.d).cx, d = pos.d - (z.hd || 0);
    if (d < p.d - 1 && pos.d + (z.hd || 0) < p.d) continue;
    out.push({ kind: z.attack, key: 'zone:' + z.id, d: Math.max(d, p.d), x: pos.x, v: 0, onPath: Math.abs(zx - px) < (z.hx || 1) + p.wid / 2 && (z.attack !== 'spikes' || !p.air) });
  }
  for (const t of walls(world, p)) out.push(t);
  if (p.react >= 1 && !p.air && p.skid <= 0) for (const c of world.traffic) if (!c.dead && willHit(p, c)) out.push({ kind: 'react', key: 'car:' + c.id, d: c.d - c.len / 2, x: c.x, v: c.speed, onPath: true, react: true });
  for (const t of world.threats || []) if (t.pid === p.pid) out.push(t);
  return out;
}
// holding a react slow-mo: the car is still in your way (the charge is already spent, so threatsFor no longer lists it)
function reactHold(world, p, dz) {
  const c = world.traffic.find(o => 'car:' + o.id === dz.key);
  const ttc = c ? (c.d - p.d - (c.len + p.len) / 2) / Math.max(1, p.speed - c.speed) : 99; // tailing it at its speed is no threat
  return c && !c.dead && c.d > p.d && ttc < 1.2 && Math.abs(dLat(c, p)) < (c.wid + p.wid) / 2 + 0.3 ? { d: c.d - c.len / 2, onPath: true } : null;
}
// holding a wall slow-mo: any car of the band (near dz.d) still ahead of your nose, no 12 m minimum
function wallHold(world, p, dz) {
  const band = world.traffic.filter(o => !o.dead && Math.abs(o.d - o.len / 2 - dz.d) < 8 && Math.abs(o.y - p.y) < 1.5 && o.d - o.len / 2 > p.d + p.len / 2 - 0.5);
  return band.length ? { d: Math.min(...band.map(o => o.d - o.len / 2)), onPath: true } : null;
}
const eta = (p, t) => (t.d - p.d) / Math.max(10, p.speed - (t.v || 0));

function stepDanger(world) {
  const solo = world.players.length === 1, dz = world.dz;
  world.dzCd = (world.dzCd || 0) - DT;
  for (const p of world.players) {
    if (p.busted || p.finished) continue;
    p.dzSeen = p.dzSeen || {};
    for (const k in p.dzSeen) if (p.dzSeen[k] < p.d - 60) delete p.dzSeen[k];
    const ts = threatsFor(world, p);
    // active slow-mo: hold while the threat is still ahead and on your path
    if (dz && dz.pid === p.pid && !dz.out) {
      const t = dz.kind === 'react' ? reactHold(world, p, dz) : dz.kind === 'wall' ? wallHold(world, p, dz) : ts.find(o => o.key === dz.key);
      dz.real += DT;
      if (!t || !t.onPath || p.d > dz.d + 2 || dz.real > D().maxReal) { dz.out = true; dz.why = !t ? 'gone' : !t.onPath ? 'dodged' : p.d > dz.d + 2 ? 'passed' : 'max'; } else dz.d = t.d;
    }
    for (const t of ts) {
      if (!t.onPath || p.dzSeen[t.key] != null) continue;
      const e = eta(p, t); if (e <= 0 || e > D().lead) continue;
      p.dzSeen[t.key] = t.d;
      const canSlow = solo && !world.dz && (world.dzCd <= 0 || t.boss);
      if (canSlow) { world.dz = { pid: p.pid, kind: t.kind, key: t.key, d: t.d, x: t.x, real: 0, k: 0, out: false }; world.dzCd = D().gap; if (t.react) p.react -= 1; }
      if (!canSlow && t.react) continue; // a react warning only exists as a slow-mo
      emit(world, 'danger', { pid: p.pid, kind: t.kind, d: t.d, x: t.x, hint: HINT[t.kind] || '', slow: canSlow });
    }
  }
  if (world.dz && world.players.find(q => q.pid === world.dz.pid && (q.busted || q.finished))) world.dz.out = true;
  ease(world);
  world.threats = [];
}
function ease(world) {
  if (world.phase !== 'drive') { calm(world); return; } // the run ended this step: nothing stays slowed on the result screen
  const dz = world.dz;
  if (dz) { dz.k = dz.out ? Math.max(0, dz.k - DT / D().easeOut) : Math.min(1, dz.k + DT / D().easeIn); if (dz.out && dz.k <= 0) { world.dz = null; world.dzCd = D().gap; } } // gap counts from the end
  // bullet-time skill (solo): same easing
  if (world.bulletT > 0) world.bulletT -= DT;
  world.bulletK = world.bulletT > 0 ? Math.min(1, (world.bulletK || 0) + DT / D().easeIn) : Math.max(0, (world.bulletK || 0) - DT / D().easeOut);
  const k = Math.max(world.dz ? world.dz.k : 0, world.players.length === 1 ? world.bulletK : 0);
  world.timeScale = 1 - (1 - D().scale) * k;
}
// outside the drive phase (draft, end) nothing is slowed
// (bullet time keeps its remaining seconds through a draft)
function calm(world) { if (world.dz) world.dzCd = D().gap; world.dz = null; world.bulletK = 0; world.timeScale = 1; if (world.phase === 'end') world.bulletT = 0; }
HOOKS.pre.push((world) => { if (world.phase !== 'drive') calm(world); });
HOOKS.post.push(stepDanger);
