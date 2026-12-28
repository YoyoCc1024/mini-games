import { CFG } from './const.js';
import { roadAt, bounds, dLat } from './road.js';
import { HOOKS, emit } from './world.js';
import { launch } from './air.js';
import { addBullet, damagePolice, wreckPolice, hurtPlayer } from './bullets.js';
import { makeTraffic, startSkid } from './traffic.js';
import { comboFor, netTarget } from './combos.js';
const alive = u => u.state !== 'wreck' && !u.dead && u.state !== 'leave';
function nearestPolice(world, p, f = () => true) {
  let best = null, bd = 1e9;
  for (const u of world.police) if (alive(u) && f(u)) { const dd = Math.hypot(u.x - p.x, u.d - p.d); if (dd < bd) { bd = dd; best = u; } }
  return best;
}
// nearest rival player ahead (multiplayer: attack cards also hit opponents)
function rivalAhead(world, p, range) {
  let best = null, bd = 1e9;
  for (const q of world.players) if (q !== p && !q.busted && !q.finished && q.d > p.d - 5 && q.d - p.d < range) { const dd = Math.hypot(q.x - p.x, q.d - p.d); if (dd < bd) { bd = dd; best = q; } }
  return best;
}
export const CARDS = {
  mg:       { name: '車頂機槍', kind: 'gun', rarity: 1, play(w, p) { p.fx.mg = 3; p.fx.mgTick = 0; } },
  missile:  { name: '追蹤飛彈', kind: 'gun', rarity: 2, play(w, p) {
    const u = nearestPolice(w, p, u => Math.abs(u.d - p.d) < 150); const rv = u ? null : rivalAhead(w, p, 150);
    addBullet(w, { kind: 'missile', owner: p.pid, target: u ? u.id : -1, rival: rv ? rv.pid : null, x: p.x, d: p.d + 2, y: p.y + 1.6, vx: 0, vd: p.speed + 30, vy: 4, speed: p.speed + 45, turn: 4, ttl: 4, dmg: 999, homing: !!(u || rv), r: 2.5 }); } },
  shotgun:  { name: '霰彈側轟', kind: 'gun', rarity: 1, play(w, p) {
    emit(w, 'shotgun', { pid: p.pid, x: p.x, d: p.d, y: p.y });
    for (const u of w.police) if (alive(u) && !u.flying && Math.abs(u.d - p.d) < 8 && Math.abs(dLat(u, p)) < 9) { damagePolice(w, u, 20, p.pid); if (u.state !== 'wreck') startSkid(u, 1.6); }
    for (const c of w.traffic) if (Math.abs(c.d - p.d) < 8 && Math.abs(dLat(c, p)) < 9 && Math.abs(dLat(c, p)) > 1) { startSkid(c, 1.2); c.push = c.x > p.x ? 3 : -3; } } },
  net:      { name: '電磁網槍', kind: 'gun', rarity: 1, play(w, p) {
    const u = netTarget(w, p);
    emit(w, 'net', { pid: p.pid, x: p.x, d: p.d, id: u && u.id, tx: u ? u.x : p.x, td: u ? u.d : p.d - 20 });
    if (u) { u.netT = 4; u.stall = 4; u.cool = Math.max(u.cool, 4); } } },
  mines:    { name: '地雷串', kind: 'gun', rarity: 1, play(w, p) {
    for (let i = 0; i < 5; i++) w.traps.push({ id: w.nextId++, kind: 'mine', owner: p.pid, x: p.x + roadAt(p.d - 8 - i * 6).cx - roadAt(p.d).cx + (i % 2 ? 2.4 : -2.4) * (i ? 1 : 0), d: p.d - 8 - i * 6, r: 1.6, t: 12 });
    emit(w, 'mines', { pid: p.pid }); } },
  firebomb: { name: '油彈', kind: 'gun', rarity: 2, play(w, p) {
    const r = roadAt(p.d - 12); w.traps.push({ id: w.nextId++, kind: 'fire', owner: p.pid, x: r.cx, d: p.d - 12, hx: CFG.halfW, hd: 6, t: 5 }); emit(w, 'firebomb', { pid: p.pid, x: r.cx, d: p.d - 12 }); } },
  flare:    { name: '干擾彈', kind: 'trick', rarity: 2, play(w, p) {
    for (const b of w.bullets) if ((b.owner === 'police' && b.target === p.pid) || b.rival === p.pid) { b.dead = true; emit(w, 'explode', { x: b.x, d: b.d, y: b.y, small: true }); }
    for (const z of w.zones) if (z.target === p.pid && (z.attack === 'shock' || z.attack === 'missile') && z.tele > 0) z.dead = true;
    for (const u of w.police) if (u.target === p.pid) u.missileT = 0;
    p.fx.flare = 3; emit(w, 'flare', { pid: p.pid, x: p.x, d: p.d }); } },
  railgun:  { name: '電磁炮', kind: 'gun', rarity: 3, play(w, p) { p.fx.rail = 1; emit(w, 'railCharge', { pid: p.pid }); } },
  jet:      { name: '垂直噴射', kind: 'move', rarity: 1, play(w, p) { launch(w, p, 15); emit(w, 'jet', { pid: p.pid, x: p.x, d: p.d }); } },
  ramp:     { name: '彈射坡道', kind: 'move', rarity: 2, play(w, p, tx) { const x = tx ?? (p.x + roadAt(p.d + 25).cx - roadAt(p.d).cx); w.ramps.push({ id: w.nextId++, x, d: p.d + 25, t: 6, owner: p.pid }); emit(w, 'rampDeploy', { pid: p.pid, x, d: p.d + 25 }); } },
  skyhook:  { name: '天鉤', kind: 'move', rarity: 3, play(w, p) { p.air = true; p.vy = 0; p.hover = 4; p.hoverY = 12; p.airT = 0; emit(w, 'skyhook', { pid: p.pid }); } },
  grapple:  { name: '抓鉤', kind: 'move', rarity: 2, play(w, p, tx) {
    const u = tx != null ? nearestPolice(w, p, u => !u.flying && Math.abs(u.x - tx) < 8 && Math.abs(u.d - p.d) < 40) : null;
    if (u) { const [lo, hi] = bounds(u.d, u.branch); u.lunge = 0.6; u.ramX = (u.x - lo < hi - u.x) ? lo : hi; u.ramT = 0; startSkid(u, 1.5); damagePolice(w, u, 35, p.pid); emit(w, 'grapple', { pid: p.pid, id: u.id, x: u.x, d: u.d }); }
    else { p.boost = 36; p.boostT = 0.5; p.inv = Math.max(p.inv, 0.5); emit(w, 'grapple', { pid: p.pid, x: p.x, d: p.d + 30 }); } } },
  carjack:  { name: '換車', kind: 'move', rarity: 2, play(w, p) {
    let best = null, bd = 1e9;
    for (const c of w.traffic) if (!c.carrier && Math.abs(c.d - p.d) < 15 && Math.abs(dLat(c, p)) < 6) { const dd = Math.abs(c.d - p.d) + Math.abs(dLat(c, p)) + (c.len > 5 ? -5 : 0); if (dd < bd) { bd = dd; best = c; } }
    const ox = p.x, od = p.d;
    if (best) { p.x = best.x; p.d = best.d; p.vehicle = best.type; best.dead = true; w.traffic = w.traffic.filter(c => c !== best); }
    else p.vehicle = 'truck';
    const big = ['truck', 'van', 'delivery_van'].includes(p.vehicle);
    p.truckT = big ? 6 : 3; p.skid = 0; p.inv = Math.max(p.inv, 0.6);
    const old = makeTraffic(w, od, 1, 'sedan_sports'); old.x = ox; old.off = old.toff = ox - roadAt(od).cx; old.speed = p.speed * 0.5; old.stall = 6; old.abandoned = true; w.traffic.push(old);
    emit(w, 'carjack', { pid: p.pid, from: { x: ox, d: od }, x: p.x, d: p.d, vehicle: p.vehicle }); } },
  nitro:    { name: '氮氣', kind: 'move', rarity: 1, play(w, p) { p.boost = 24; p.boostT = 4; p.fx.smash = 4; emit(w, 'nitro', { pid: p.pid }); } },
  holo:     { name: '全息分身', kind: 'trick', rarity: 1, play(w, p) {
    const r = roadAt(p.d); const x = p.x + (p.x > r.cx ? -5 : 5);
    w.decoys.push({ id: w.nextId++, pid: p.pid, x, d: p.d, speed: p.speed + 3, t: 6, kind: 'decoy' }); emit(w, 'holo', { pid: p.pid, x, d: p.d }); } },
  emp:      { name: 'EMP', kind: 'trick', rarity: 2, play(w, p) {
    for (const c of w.traffic) if (Math.hypot(c.x - p.x, c.d - p.d) < 30) c.stall = 3;
    for (const u of w.police) if (alive(u) && Math.hypot(u.x - p.x, u.d - p.d) < 30) { u.stall = 3; u.missileT = 0; u.cool = Math.max(u.cool, 3); if (u.flying) { damagePolice(w, u, u.type === 'drone' ? 99 : 20, p.pid); } }
    for (const z of w.zones) { const o = w.police.find(u => u.id === z.owner); if (o && o.stall > 0 && z.tele > 0) z.dead = true; }
    for (const b of w.bullets) if (b.owner === 'police' && Math.hypot(b.x - p.x, b.d - p.d) < 30) b.dead = true;
    emit(w, 'emp', { pid: p.pid, x: p.x, d: p.d }); } },
  rewind:   { name: '倒帶', kind: 'trick', rarity: 3, play(w, p) {
    const snap = p._hist && p._hist.length >= 170 ? p._hist[p._hist.length - 180] || p._hist[0] : null;
    if (snap && p.rewindSec !== w.sec) { Object.assign(p, JSON.parse(snap)); p.rewindSec = w.sec; p.inv = 1.5; emit(w, 'rewind', { pid: p.pid }); }
    else { p.hp = Math.min(100, p.hp + 25); emit(w, 'repair', { pid: p.pid }); } } },
  fakecall: { name: '假警報', kind: 'trick', rarity: 2, play(w, p) {
    const mine = w.police.filter(u => u.target === p.pid && alive(u) && !u.flying && !u.boss && u.state !== 'block');
    mine.sort((a, b) => a.id - b.id).slice(0, Math.ceil(mine.length / 2)).forEach(u => { u.state = 'leave'; });
    for (const z of w.zones) { const o = w.police.find(u => u.id === z.owner); if (o && o.state === 'leave') z.dead = true; }
    emit(w, 'fakecall', { pid: p.pid }); } },
  fullthrottle: { name: '全油門', kind: 'move', rarity: 9, play(w, p) { p.hp = Math.min(100, p.hp + 30); p.boost = 24; p.boostT = 5; p.fx.smash = 5; emit(w, 'fullthrottle', { pid: p.pid }); } },
};
export const DRAFTABLE = Object.keys(CARDS).filter(k => CARDS[k].rarity < 9);
export function shuffle(world, a) { for (let i = a.length - 1; i > 0; i--) { const j = world.rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export function initDeck(world, p) { p.deck = shuffle(world, [...CFG.startDeck]); p.hand = []; p.discard = []; p.energy = 1.0; drawCards(world, p); }
export function drawCards(world, p) {
  while (p.hand.length < CFG.handMax && p.energy >= CFG.drawEnergy) {
    if (!p.deck.length) { if (!p.discard.length) break; p.deck = shuffle(world, p.discard); p.discard = []; }
    if (p.hp < 25 && !p.ftGiven && !p.hand.includes('fullthrottle')) { p.ftGiven = true; p.hand.push('fullthrottle'); p.energy -= CFG.drawEnergy; emit(world, 'draw', { pid: p.pid, card: 'fullthrottle' }); continue; }
    const c = p.deck.pop(); p.hand.push(c); p.energy -= CFG.drawEnergy; emit(world, 'draw', { pid: p.pid, card: c });
  }
  if (p.hand.length >= CFG.handMax) p.energy = Math.min(p.energy, CFG.drawEnergy);
}
export function playCard(world, p, slot, tx) {
  const c = p.hand[slot]; if (!c || p.busted || p.finished) return false;
  p.hand.splice(slot, 1); if (c !== 'fullthrottle') p.discard.push(c);
  const combo = comboFor(world, p, c); // decided before the card changes the world
  const pre = combo && combo.pre ? combo.pre(world, p) : null; // targets read before the base card clears them
  const k = CARDS[c].kind, idle = !combo && (k === 'gun' || k === 'trick') && !world.police.some(u => alive(u) && u.target === p.pid && Math.abs(u.d - p.d) < 150) && !world.bullets.some(b => b.owner === 'police' && b.target === p.pid);
  CARDS[c].play(world, p, tx);
  if (idle) noTarget(world, p);
  if (combo) { combo.fx(world, p, pre); emit(world, 'combo', { pid: p.pid, id: combo.id, name: combo.name, x: p.x, d: p.d, y: p.y }); }
  p.lastCard = combo && combo.a ? null : c; p.lastCardT = world.t; // a finished pair can't chain into a third card
  emit(world, 'cardPlay', { pid: p.pid, card: c, kind: CARDS[c].kind });
  return true;
}
// No police to aim at: the card still pays out — a burn-sized boost and the first car in your path gets blasted aside.
function noTarget(world, p) {
  p.boost = Math.max(p.boost, CFG.burnBoost); p.boostT = Math.max(p.boostT, CFG.burnTime);
  let best = null; for (const c of world.traffic) if (!c.dead && c.d > p.d && c.d < p.d + 80 && Math.abs(dLat(c, p)) < 2.5 && (!best || c.d < best.d)) best = c;
  if (best) { launch(world, best, 8); startSkid(best, 2); best.push = best.x >= p.x ? 4 : -4; emit(world, 'clearAhead', { pid: p.pid, x: best.x, d: best.d, y: best.y }); }
  else emit(world, 'clearAhead', { pid: p.pid, x: p.x, d: p.d + 40, y: p.y });
}
export function burnCard(world, p, slot) {
  const c = p.hand[slot]; if (!c || p.busted || p.finished) return false;
  p.hand.splice(slot, 1); if (c !== 'fullthrottle') p.discard.push(c);
  p.boost = CFG.burnBoost; p.boostT = CFG.burnTime;
  emit(world, 'burn', { pid: p.pid, card: c }); return true;
}
function stepFx(world, p, dt) {
  const f = p.fx;
  if (f.mg > 0) { f.mg -= dt; f.mgTick -= dt; if (f.mgTick <= 0) { f.mgTick = 0.1; const u = nearestPolice(world, p, u => Math.abs(u.d - p.d) < 60); emit(world, 'mgShot', { pid: p.pid, tx: u ? u.x : p.x, td: u ? u.d : p.d - 30, ty: u ? u.y + 1 : p.y + 1, id: u && u.id }); if (u) damagePolice(world, u, 2.5, p.pid);
      if (f.mgAir > 0) for (const v of world.police) if (v !== u && v.target === p.pid && alive(v) && !v.flying && Math.abs(v.d - p.d) < 35) { damagePolice(world, v, 2.5, p.pid); emit(world, 'mgShot', { pid: p.pid, tx: v.x, td: v.d, ty: v.y + 1, id: v.id }); }
      if (!u) { const rv = rivalAhead(world, p, 60); if (rv) { hurtPlayer(world, rv, 1.2, 'mg'); emit(world, 'mgShot', { pid: p.pid, tx: rv.x, td: rv.d, ty: rv.y + 1, rival: rv.pid }); } } } }
  if (f.rail > 0) { f.rail -= dt; if (f.rail <= 0) {
    const wide = f.railWide ? 3.5 : 1.5; emit(world, 'rail', { pid: p.pid, x: p.x, d: p.d, wide: !!f.railWide });
    const off = (e) => e.x - roadAt(e.d).cx, po = off(p); // the rail follows the road
    for (const u of world.police) if (alive(u) && Math.abs(off(u) - po) < wide + u.wid / 2 && u.d > p.d && u.d < p.d + 120) { if (u.boss) damagePolice(world, u, 120, p.pid); else wreckPolice(world, u, p.pid); }
    for (const c of world.traffic) if (Math.abs(off(c) - po) < wide + c.wid / 2 && c.d > p.d && c.d < p.d + 120) { launch(world, c, 9); startSkid(c, 2); c.push = c.x > p.x ? 5 : -5; } f.railWide = 0; } }
  if (f.mgAir > 0) f.mgAir -= dt;
  if (f.ram > 0) f.ram -= dt;
  if (f.flare > 0) f.flare -= dt;
  if (f.smash > 0) f.smash -= dt;
}
export function stepCards(world, amap, dt) {
  for (const p of world.players) {
    if (p.busted || p.finished) continue;
    // history for rewind
    if (!world.noHist) { (p._hist = p._hist || []).push(JSON.stringify({ x: p.x, d: p.d, y: p.y, vy: p.vy, air: p.air, level: p.level, speed: p.speed, skid: p.skid, hp: p.hp, yaw: p.yaw, branch: p.branch })); if (p._hist.length > 200) p._hist.shift(); }
    const a = amap[p.pid];
    if (a && a.play && a.play.slot != null) playCard(world, p, a.play.slot, a.play.tx);
    else if (a && a.burn != null) burnCard(world, p, a.burn);
    p.energy += dt * 0.12 * (p.fever > 0 ? 2 : 1);
    drawCards(world, p);
    stepFx(world, p, dt);
  }
  // decoys move ahead and expire
  for (const o of world.decoys) { o.t -= dt; const c0 = roadAt(o.d).cx; o.d += o.speed * dt; o.x += roadAt(o.d).cx - c0; }
  world.decoys = world.decoys.filter(o => o.t > 0);
  // ramps
  for (const r of world.ramps) { r.t -= dt; for (const p of world.players) if (!p.air && Math.abs(dLat(p, r)) < 1.8 && Math.abs(p.d - r.d) < 1.5) { launch(world, p, Math.max(14, p.speed * CFG.rampVyK)); r.t = 0; } }
  world.ramps = world.ramps.filter(r => r.t > 0);
  // traps
  for (const t of world.traps) {
    t.t -= dt;
    for (const u of world.police) if (alive(u) && !u.flying) {
      if (t.kind === 'mine' && Math.hypot(u.x - t.x, u.d - t.d) < t.r + 1.2) { damagePolice(world, u, 40, t.owner); if (u.state !== 'wreck') startSkid(u, 1.5); t.t = 0; emit(world, 'explode', { x: t.x, d: t.d, y: u.y }); break; }
      if (t.kind === 'fire' && Math.abs(dLat(u, t)) < t.hx && Math.abs(u.d - t.d) < t.hd) { damagePolice(world, u, 15 * dt * 4, t.owner); if (u.state !== 'wreck' && u.skid <= 0) startSkid(u, 1.0); }
    }
  }
  world.traps = world.traps.filter(t => t.t > 0);
  // leaving police
  for (const u of world.police) if (u.state === 'leave' && !u.boss) { u.speed = Math.max(0, u.speed - 25 * dt); u.d += u.speed * dt; const p = world.players.find(q => q.pid === u.target); if (!p || u.d < p.d - 120) u.dead = true; }
}
(HOOKS.init = HOOKS.init || []).push(w => { w.traps = []; w.ramps = []; for (const p of w.players) initDeck(w, p); });
HOOKS.post.push(stepCards);
