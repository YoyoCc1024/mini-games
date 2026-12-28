// Card combos (v4). Two kinds:
//  - sequence: card b played within CFG.comboWindow s after card a
//  - situational: card b played while `when` holds
// The base card always plays; the combo adds its extra effect on top and emits {type:'combo'}.
import { CFG } from './const.js';
import { roadAt, dLat } from './road.js';
import { emit } from './world.js';
import { launch } from './air.js';
import { addBullet, damagePolice } from './bullets.js';
import { startSkid } from './traffic.js';

const alive = u => u.state !== 'wreck' && !u.dead && u.state !== 'leave';
const mine = (w, p) => w.police.filter(u => alive(u) && u.target === p.pid);
const nearest = (w, p, f) => { let b = null, bd = 1e9; for (const u of w.police) if (alive(u) && f(u)) { const d = Math.hypot(u.x - p.x, u.d - p.d); if (d < bd) { bd = d; b = u; } } return b; };
// The net card's own target (cards.js uses this too, so the combo and the net always agree).
export const netTarget = (w, p) => nearest(w, p, u => !u.flying && u.d < p.d && p.d - u.d < 40) || nearest(w, p, u => !u.flying);
const missileAt = (w, p, from, u) => addBullet(w, { kind: 'missile', owner: p.pid, target: u.id, rival: null, x: from.x, d: from.d + 2, y: (from.y || p.y) + 1.6, vx: 0, vd: p.speed + 30, vy: 4, speed: p.speed + 45, turn: 4, ttl: 4, dmg: 999, homing: true, r: 2.5 });
const fire = (w, p, d, hd, t) => { const r = roadAt(d); w.traps.push({ id: w.nextId++, kind: 'fire', owner: p.pid, x: r.cx, d, hx: CFG.halfW, hd, t }); };

const reflectSrc = (w, p) => {
  const ids = new Set(w.bullets.filter(b => b.owner === 'police' && b.kind === 'missile' && b.target === p.pid && b.src != null).map(b => b.src));
  const boss = new Set(w.zones.filter(z => z.attack === 'volley' && z.target === p.pid && z.tele > 0 && !z.dead).map(z => z.owner)); // boss volley in the air
  return w.police.filter(u => u.state !== 'wreck' && !u.dead && ((u.target === p.pid && u.type === 'armored' && (u.missileT > 0 || ids.has(u.id))) || boss.has(u.id)));
};
export const COMBOS = [
  // ---- sequence ----
  { id: 'firesea', name: '火海甩尾', a: 'grapple', b: 'firebomb', fx(w, p) {
    fire(w, p, p.d - 16, 14, 7);
    for (const u of mine(w, p)) if (!u.flying && u.d < p.d + 5 && p.d - u.d < 35) { damagePolice(w, u, 30, p.pid); if (alive(u)) startSkid(u, 1.6); } } },
  { id: 'chainblast', name: '連環引爆', a: 'net', b: 'mines', fx(w, p) {
    for (const u of mine(w, p)) if (!u.flying && u.d < p.d && p.d - u.d < 60) { damagePolice(w, u, 45, p.pid); if (alive(u)) startSkid(u, 1.5); emit(w, 'explode', { x: u.x, d: u.d, y: u.y }); } } },
  { id: 'returnfire', name: '回敬', a: 'flare', b: 'missile', fx(w, p) {
    mine(w, p).sort((a, b) => Math.abs(a.d - p.d) - Math.abs(b.d - p.d)).slice(0, 3).forEach(u => missileAt(w, p, p, u)); } },
  { id: 'volley', name: '分身齊射', a: 'holo', b: 'missile', fx(w, p) {
    const o = w.decoys.filter(o => o.pid === p.pid).pop() || p;
    mine(w, p).sort((a, b) => Math.abs(a.d - p.d) - Math.abs(b.d - p.d)).slice(0, 3).forEach(u => missileAt(w, p, o, u)); } },
  { id: 'hijack', name: '劫持衝撞', a: 'nitro', b: 'carjack', fx(w, p) {
    p.truckT = Math.max(p.truckT || 0, 6); p.fx.smash = 6; p.fx.ram = 6; p.boost = Math.max(p.boost, 18); p.boostT = Math.max(p.boostT, 6); } },
  { id: 'overload', name: '過載炮', a: 'emp', b: 'railgun', fx(w, p) { p.fx.railWide = 1; } },
  { id: 'doublejump', name: '二段跳', a: 'ramp', b: 'jet', fx(w, p) { launch(w, p, 24); } },
  { id: 'blackout', name: '全城停電', a: 'fakecall', b: 'emp', fx(w, p) {
    for (const u of mine(w, p)) { u.stall = Math.max(u.stall || 0, 4); u.cool = Math.max(u.cool, 4); u.missileT = 0; }
    for (const z of w.zones) if (z.target === p.pid && z.tele > 0) z.dead = true;
    const before = p.wanted; p.wanted = Math.max(1, p.wanted - 1); if (p.wanted !== before) emit(w, 'wanted', { pid: p.pid, wanted: p.wanted }); } },
  // ---- situational ----
  { id: 'divestrafe', name: '俯衝掃射', b: 'mg', when: (w, p) => p.air && p.y - roadAt(p.d).y > 1, fx(w, p) { p.fx.mgAir = 3; } },
  { id: 'spinshot', name: '迴旋霰彈', b: 'shotgun', when: (w, p) => p.skid > 0, fx(w, p) {
    for (const u of mine(w, p)) if (!u.flying && Math.hypot(dLat(u, p), u.d - p.d) < 18) { damagePolice(w, u, 30, p.pid); if (alive(u)) startSkid(u, 1.6); } } },
  { id: 'firerain', name: '火雨', b: 'firebomb', when: (w, p) => p.level === 1 && !p.air, fx(w, p) {
    fire(w, p, p.d + 5, 22, 6);
    for (const u of mine(w, p)) if (!u.flying && Math.abs(u.d - p.d) < 35) damagePolice(w, u, 25, p.pid); } },
  // armored lock-on only: an armored car charging a missile at you, or its missile already in flight
  { id: 'reflect', name: '反彈', b: 'flare', when: (w, p) => reflectSrc(w, p).length > 0, pre: reflectSrc, fx(w, p, src) {
    (src || reflectSrc(w, p)).filter(alive).slice(0, 2).forEach(u => { if (!u.boss) u.vulnT = Math.max(u.vulnT || 0, 2); missileAt(w, p, p, u); }); } }, // the boss only takes the missile (its WEAK window is the payoff)
  { id: 'sonicboom', name: '音爆', b: 'nitro', when: (w, p) => roadAt(p.d).tunnel, fx(w, p) {
    for (const u of mine(w, p)) if (!u.flying && Math.hypot(dLat(u, p), u.d - p.d) < 22) { damagePolice(w, u, 20, p.pid); if (alive(u)) startSkid(u, 1.8); }
    for (const c of w.traffic) if (Math.hypot(dLat(c, p), c.d - p.d) < 20) { startSkid(c, 1.5); c.push = c.x >= p.x ? 4 : -4; } } },
  { id: 'paralyze', name: '癱瘓', b: 'net', when: (w, p) => { const u = netTarget(w, p); return !!(u && u.type === 'armored'); }, fx(w, p) {
    const u = netTarget(w, p); if (u) { u.vulnT = 5; u.stall = Math.max(u.stall || 0, 5); u.missileT = 0; } } },
];
const BY_ID = Object.fromEntries(COMBOS.map(c => [c.id, c]));
export const comboById = (id) => BY_ID[id];
// Which combo would `card` trigger right now? Pure: no side effects (used by the HUD hint too).
export function comboFor(world, p, card) {
  const prev = p.lastCard && world.t - (p.lastCardT ?? -99) <= CFG.comboWindow ? p.lastCard : null;
  if (prev) { const s = COMBOS.find(c => c.a === prev && c.b === card); if (s) return s; }
  for (const c of COMBOS) if (!c.a && c.b === card && c.when(world, p)) return c;
  return null;
}
