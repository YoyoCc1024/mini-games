import { roadAt, bounds } from './road.js';
import { zonePos } from './bullets.js';
import { CARDS } from './cards.js';
import { comboFor } from './combos.js';
// Bots only use what a phone player can do: steer, horn, play/burn a slot, pick a draft card.
const alive = u => u.state !== 'wreck' && !u.dead && u.state !== 'leave';
const rel = (e) => e.x - roadAt(e.d).cx;
// x here is a lateral offset from the road centre (bends make absolute x meaningless across distances)
function danger(world, p, x, greedy) {
  let s = 0; const look = p.speed * 1.6;
  for (const c of world.traffic) {
    const dd = c.d - p.d; if (dd < -3 || dd > look) continue;
    if (Math.abs(c.y - p.y) > 1.5) continue;
    const t = Math.max(0.05, (dd - (c.len + p.len) / 2) / Math.max(1, p.speed - c.speed));
    const cx = rel(c) + (c.blink > 0 ? (c.nextLane - c.lane) * 4.25 * 0.5 : 0);
    const gap = Math.abs(cx - x) - (c.wid + p.wid) / 2;
    if (gap < 0.6) s += 30 / (0.3 + t);
  }
  for (const z of world.zones) {
    if (z.target !== p.pid || z.dead) continue; const pos = zonePos(world, z);
    const zx = pos.x - roadAt(pos.d).cx;
    if (z.shape === 'circle') { if (Math.abs(zx - x) < z.r + 1.4) s += 60; }
    else if (Math.abs(zx - x) < z.hx + 1.4 && pos.d - p.d < 80 && pos.d + z.hd > p.d - 3) s += 60;
  }
  for (const q of world.peds) if ((q.state === 'walk' || q.state === 'flee') && q.d > p.d && q.d - p.d < look && Math.abs(rel(q) - x) < 1.8) s += 12;
  for (const u of world.police) if (alive(u) && !u.flying && u.d > p.d - 3 && u.d - p.d < 25 && Math.abs(rel(u) - x) < 2.4) s += 8;
  // parked blockers (gap roadblock, spike wall shoulders): a wall to steer around well before you reach it
  for (const u of world.police) if (alive(u) && u.state === 'block' && u.d > p.d && u.d - p.d < 140 && Math.abs(rel(u) - x) < (u.wid + p.wid) / 2 + 0.6) s += 45;
  // pickups: worth a small detour (card players only)
  if (greedy && world.pickups) for (const k of world.pickups) if (!k.taken[p.pid] && k.d > p.d + 5 && k.d - p.d < 70 && (k.level === (p.level || 0)) && Math.abs(k.off - x) < 1.6 && !k.branch) s -= 10;
  return s;
}
function steerToward(p, x) { const e = x - rel(p); return Math.max(-1, Math.min(1, e * 0.6 + (p.drift || 0) / 12)); }
function bestX(world, p, greedy) {
  const c0 = roadAt(p.d + 20).cx; const [lo, hi] = bounds(p.d + 20, p.branch).map(v => v - c0); const cands = [];
  for (let x = lo + 1.3; x <= hi - 1.3; x += 1.0) cands.push(x);
  const me = rel(p); let best = me, bs = 1e9;
  for (const x of cands) { const s = danger(world, p, x, greedy) + Math.abs(x - me) * 0.8; if (s < bs) { bs = s; best = x; } }
  return [best, bs];
}
function pickDraft(world, p, smart) {
  const o = world.draft && world.draft[p.pid]; if (!o) return 0;
  if (!smart) return 0;
  let bi = 0, br = -1; o.forEach((c, i) => { if (CARDS[c].rarity > br) { br = CARDS[c].rarity; bi = i; } }); return bi;
}
// when a card player would hit the skill button
function wantSkill(world, p, bs) {
  const threat = world.zones.some(z => z.target === p.pid && z.tele > 0 && z.tele < 0.5 && (z.attack === 'volley' || z.attack === 'missile')) || (p.tac && ((p.tac.id === 'pincer' && p.tac.phase === 'squeeze') || (p.tac.id === 'pit' && p.tac.phase === 'aim' && p.tac.t > 1.3)));
  switch (p.skill) {
    case 'shield': return threat || bs > 120;
    case 'repair': return p.hp < 55;
    case 'dash': return bs > 80 || threat;
    case 'bullet': return !!world.dz;
    case 'magnet': return world.pickups && world.pickups.some(k => !k.taken[p.pid] && k.d > p.d && k.d - p.d < 20);
    case 'shock': return world.police.filter(u => u.target === p.pid && alive(u) && !u.flying && Math.abs(u.d - p.d) < 14).length >= 2;
  }
  return false;
}
export function bot(name, world, pid) {
  const p = world.players.find(q => q.pid === pid);
  const a = { pid, steer: 0 };
  if (!p) return a;
  if (world.phase === 'draft') { a.pick = name === 'random' ? world.rng.int(3) : pickDraft(world, p, name === 'cardUser'); return a; }
  if (name === 'random') {
    p.botT = (p.botT || 0) - 1 / 60; if (p.botT <= 0) { p.botT = 0.5; p.botSteer = world.rng.range(-1, 1); if (world.rng.chance(0.15) && p.hand.length) a.play = { slot: world.rng.int(p.hand.length), tx: p.x + world.rng.range(-6, 6) }; if (world.rng.chance(0.1)) a.horn = true; if (world.rng.chance(0.05)) a.skill = true; }
    a.steer = p.botSteer; return a;
  }
  if (world.t < 1 && name === 'cardUser' && !p.botSkill) { p.botSkill = 1; a.setSkill = 'shield'; }
  const [bx, bs] = bestX(world, p, name === 'cardUser');
  a.steer = steerToward(p, bx);
  // ---- police tactics: the counters a player would learn ----
  const tac = p.tac;
  if (tac && tac.id === 'pit' && tac.phase === 'aim' && tac.t > 0.9) a.steer = tac.data.side; // swap to the other side of it
  if (tac && tac.id === 'gapblock') { const D = tac.data, dd = D.d - p.d; if (dd > 0 && dd < 150) a.steer = steerToward(p, D.gapX - roadAt(D.d).cx); }
  if (name === 'cardUser') {
    if (tac && tac.id === 'pincer' && tac.phase === 'warn' && p.hand.length && !(p.boostT > 0)) { const h = p.hand.indexOf('holo'); if (h >= 0) a.play = { slot: h }; else a.burn = 0; return a; }
    if (tac && tac.id === 'spikewall' && tac.data.d - p.d < p.speed * 0.9 && tac.data.d > p.d) { const j = p.hand.indexOf('jet'); if (j >= 0) { a.play = { slot: j }; return a; } }
    if (!(p.skillCd > 0) && wantSkill(world, p, bs)) a.skill = true;
  }
  if (world.peds.some(q => q.state === 'walk' && q.d > p.d && q.d - p.d < 45)) a.horn = true;
  if (name !== 'cardUser') return a;
  // ---- card use heuristics ----
  p.botCd = (p.botCd || 0) - 1 / 60; if (p.botCd > 0) return a;
  const mine = world.police.filter(u => u.target === pid && alive(u));
  const near = mine.filter(u => Math.abs(u.d - p.d) < 45);
  const behind = mine.filter(u => !u.flying && u.d < p.d && p.d - u.d < 40);
  const ahead = mine.filter(u => !u.flying && u.d > p.d && u.d - p.d < 110 && Math.abs(u.x - p.x) < 2);
  const missileIn = world.bullets.some(b => b.owner === 'police' && b.target === pid) || mine.some(u => u.missileT > 0);
  const blocked = bs > 50;
  // boss: save the big guns for its WEAK window (it hangs low for 3 s after each volley)
  const boss = mine.find(u => u.boss), weakNow = boss && boss.weakT > 0.4, full = p.hand.length >= 3;
  const bossLine = boss && Math.abs((boss.x - roadAt(boss.d).cx) - (p.x - roadAt(p.d).cx)) < 3;
  const want = (c) => {
    if (boss && (c === 'missile' || c === 'railgun')) return weakNow && (c === 'missile' || bossLine) ? 9 : full && !(boss.weakIn > 0) ? 2 : 0;
    switch (c) {
      case 'fullthrottle': return 10;
      case 'flare': return missileIn ? 9 : 0;
      case 'jet': return (blocked || missileIn) ? 8 : 0;
      case 'ramp': return blocked ? 6 : 0;
      case 'skyhook': return blocked || near.length >= 3 ? 7 : 0;
      case 'emp': return near.length >= 2 || missileIn ? 7 : 0;
      case 'railgun': return ahead.length ? 7 : 0;
      case 'missile': return mine.some(u => u.type === 'heli' || u.type === 'armored') ? 7 : near.length ? 4 : 0;
      case 'mg': return near.length ? 6 : 0;
      case 'shotgun': return mine.some(u => !u.flying && Math.abs(u.d - p.d) < 7 && Math.abs(u.x - p.x) < 8) ? 7 : 0;
      case 'net': case 'mines': case 'firebomb': return behind.length ? 5 : 0;
      case 'holo': return p.wanted >= 3 && near.length ? 5 : 0;
      case 'fakecall': return mine.filter(u => !u.flying).length >= 3 ? 6 : 0;
      case 'rewind': return p.hp < 35 ? 8 : 0;
      case 'carjack': return world.traffic.some(c => c.len > 5 && Math.abs(c.d - p.d) < 12 && Math.abs(c.x - p.x) < 6) ? 3 : 0;
      case 'grapple': return near.some(u => !u.flying && Math.abs(u.d - p.d) < 30) ? 5 : 1;
      case 'nitro': return behind.length && bs < 20 ? 6 : bs < 5 ? 2 : 0;
    }
    return 0;
  };
  let bi = -1, bw = 0; p.hand.forEach((c, i) => { const v = want(c) + (want(c) > 0 && comboFor(world, p, c) ? 4 : 0); if (v > bw) { bw = v; bi = i; } });
  if (bi >= 0) { const c = p.hand[bi]; let tx; if (c === 'grapple') { const u = near.find(u => !u.flying); tx = u ? u.x : undefined; } a.play = { slot: bi, tx }; p.botCd = 0.6; p.idle = 0; return a; }
  p.idle = (p.idle || 0) + 1 / 60;
  if (p.hand.length === 3 && p.idle > 6) { a.burn = 0; p.idle = 0; p.botCd = 0.5; }
  return a;
}
