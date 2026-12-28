import { CFG, DT } from './const.js';
import { SEC_START, TOTAL, roadAt, secOf, dLat } from './road.js';
import { HOOKS, emit } from './world.js';
import { CARDS, DRAFTABLE } from './cards.js';
const W8 = { 1: 6, 2: 3, 3: 1 };
export function rollDraft(world) {
  const pool = [...DRAFTABLE]; const out = [];
  while (out.length < 3) {
    const tot = pool.reduce((s, c) => s + W8[CARDS[c].rarity], 0); let r = world.rng.next() * tot;
    for (let i = 0; i < pool.length; i++) { r -= W8[CARDS[pool[i]].rarity]; if (r <= 0) { out.push(pool[i]); pool.splice(i, 1); break; } }
  }
  return out;
}
export function grade(p, t) {
  const score = (p.stats.boss ? 3000 : 0) + p.stats.policeDown * 100 + p.stats.near * 20 + Math.max(0, p.hp) * 5 - Math.max(0, t - 780) * 2 - p.stats.pedHits * 50;
  return score >= 2500 ? 'S' : score >= 1600 ? 'A' : score >= 900 ? 'B' : 'C';
}
function finishRun(world) {
  world.dz = null; world.bulletT = 0; world.bulletK = 0; world.timeScale = 1;
  const solo = world.players.length === 1;
  const res = world.players.map(p => ({ pid: p.pid, win: p.finished, time: p.finishT ?? world.t, nearMiss: p.stats.near, policeDown: p.stats.policeDown, maxWanted: p.stats.maxWanted, pedHits: p.stats.pedHits, hp: Math.max(0, Math.round(p.hp)), sec: Math.min(5, world.sec), grade: p.finished ? grade(p, p.finishT) : 'C' }));
  res.sort((a, b) => (b.win - a.win) || (a.time - b.time));
  world.result = solo ? { ...res[0], ranking: res } : { ranking: res, win: res[0].win };
  world.phase = 'end'; emit(world, 'end', { win: world.result.win });
}
export function runPre(world, amap) {
  if (world.phase !== 'draft') return;
  world.draftT -= DT;
  for (const p of world.players) {
    if (!world.draft[p.pid] || p.picked) continue;
    const a = amap[p.pid];
    const n = world.draft[p.pid].length; const ok = a && Number.isInteger(a.pick) && a.pick >= 0 && a.pick < n;
    const pick = ok ? a.pick : ((a && a.pick != null) || world.draftT <= 0 ? 0 : null);
    if (pick != null) { const c = world.draft[p.pid][pick]; p.deck.push(c); p.hp = Math.min(100, p.hp + CFG.draftHeal); p.picked = true; emit(world, 'picked', { pid: p.pid, card: c }); }
  }
  if (world.players.every(p => p.picked || !world.draft[p.pid])) { world.phase = 'drive'; world.draft = null; world.players.forEach(p => p.picked = false); emit(world, 'sectionStart', { sec: world.secShown }); }
}
export function willHit(p, c) { return Math.abs(dLat(c, p)) < (c.wid + p.wid) / 2 && c.d > p.d && Math.abs(c.y - p.y) < 1.5 && (c.d - p.d - (c.len + p.len) / 2) / Math.max(1, p.speed - c.speed) < CFG.reactLead; }
export function runPost(world, amap, dt) {
  // slow-mo lives in danger.js (v5)
  for (const p of world.players) {
    if (p.busted || p.finished) continue;
    // near-miss bookkeeping: react recharge + fever
    p.nearCount = p.nearCount || 0;
    for (const e of world.events) if (e.type === 'nearMiss' && e.pid === p.pid) { p.nearCount++; if (p.nearCount % CFG.nearPerReact === 0) p.react = Math.min(2, p.react + 1); }
    p.nearTimes = p.nearTimes.filter(t => world.t - t < CFG.feverWindow);
    if (p.nearTimes.length >= CFG.feverNear) { p.fever = CFG.feverTime; p.nearTimes = []; emit(world, 'fever', { pid: p.pid }); }
    if (p.fever > 0) p.fever -= dt;
    // busted / finished
    if (p.hp <= 0) { p.busted = true; p.hp = 0; emit(world, 'busted', { pid: p.pid }); continue; }
    if (p.d >= TOTAL) { p.finished = true; p.finishT = world.t; emit(world, 'escaped', { pid: p.pid }); continue; }
  }
  if (world.players.every(p => p.busted || p.finished)) { finishRun(world); return; }
  // section clear -> draft (based on the lead player)
  const lead = Math.max(...world.players.filter(p => !p.busted).map(p => p.d));
  world.secShown = world.secShown ?? secOf(Math.max(0, lead));
  if (world.secShown < 5 && lead >= SEC_START[world.secShown + 1]) {
    world.secShown++; emit(world, 'sectionClear', { sec: world.secShown - 1 });
    world.phase = 'draft'; world.draftT = 20; world.draft = {};
    for (const p of world.players) if (!p.busted && !p.finished) world.draft[p.pid] = rollDraft(world);
    // clear active danger so nothing is mid-air when resuming
    world.zones = world.zones.filter(z => z.tele <= 0);
  }
}
HOOKS.pre.push(runPre);
HOOKS.post.push(runPost);
