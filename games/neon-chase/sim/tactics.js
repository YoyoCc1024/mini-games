// Police dispatcher (v5): one coordinated tactic at a time per player, each with its own warning and its own counter.
//   pit       — a patrol slides to your rear quarter, an orange arc fills 1.6 s, then it rams.   counter: swap side / boost away
//   spotlight — the heli lights you; lit = every unit reloads twice as fast.                   counter: hide (deck underside, tunnel, big truck, smoke, decoy) / outrun
//   pincer    — two patrols pull up on both sides, orange brackets 1.2 s, then squeeze.         counter: boost out / kill one / holo decoy
//   gapblock  — a row of blockers 260 m ahead; one gap that hops slot to slot.                 counter: thread the gap / jump / smash cards
//   spikewall — full-width spikes with a blocker on each shoulder.                             counter: jump / kill a blocker and use the shoulder
// Units in a tactic do no ordinary attacks; police.js steers them to u.want = { d, off, resp } (off = from road centre).
// All state is plain JSON on the player (p.tac, p.tac2) and the units (u.tac, u.want) so snapshots resume mid-tactic.
import { CFG } from './const.js';
import { roadAt, dLat } from './road.js';
import { HOOKS, emit } from './world.js';
import { addZone, hurtPlayer } from './bullets.js';
import { startSkid } from './traffic.js';
import { makeUnit, spawnPolice } from './police.js';
// same as danger.js registerThreat (not imported: importing danger.js here would change the hook order)
const registerThreat = (world, t) => (world.threats = world.threats || []).push(t);

export const TACTICS = { pit: { star: 1, sig: 0 }, spotlight: { star: 3, sig: 1 }, pincer: { star: 2, sig: 2 }, gapblock: { star: 3, sig: 3 }, spikewall: { star: 4, sig: 4 } };
export const TAC_NAME = { pit: 'PIT 撞尾', spotlight: '探照燈', pincer: '夾擊', gapblock: '移動缺口路障', spikewall: '釘刺帶封鎖' };
const K = {
  firstCd: 8, gapMax: 22, gapMin: 12, gapStep: 2.5, retry: 2, overlapStar: 4, overlapP: 0.25,
  pitBack: 6.2, pitSide: 3, pitApproach: 5, pitAim: 1.6, pitReach: 5.5, pitDist: 7.6, pitStrike: 0.4, pitSkid: 1.8,
  spotMax: 10, spotHide: 2, spotRange: 40, spotFind: 6, spotCaught: 4,
  pinSide: 3.9, pinClose: 4, pinWarn: 1.2, pinSqueeze: 0.4, pinIn: 2.1, pinSkid: 1.5, pinDmg: 10,
  gapAhead: 260, slots: [-6.8, -3.4, 0, 3.4, 6.8], gapEvery: 1.4, gapFreeze: 1.2,
  spikeT: 2.0, spikeHx: 5.6, spikeTele: 1.5, spikeSlow: 3, wallOff: 7.3,
};
const rel = (e) => e.x - roadAt(e.d).cx;
const live = (world, id) => world.police.find(u => u.id === id && !u.dead && u.state !== 'wreck');
const clearRoad = (d) => { const r = roadAt(d); return !r.fork && r.y2 == null; };

export function tacGap(wanted) { return Math.max(K.gapMin, Math.min(K.gapMax, K.gapMax - (wanted - 1) * K.gapStep)); }

function emitTac(world, p, tac) { emit(world, 'tactic', { pid: p.pid, id: tac.id, phase: tac.phase, t: tac.t, units: tac.units.slice(), data: { ...tac.data } }); }
function setPhase(world, p, tac, phase) { tac.phase = phase; tac.t = 0; emitTac(world, p, tac); }
function hit(world, p, tac) {
  if (tac.hit) return; tac.hit = true;
  p.stats.tacHits = p.stats.tacHits || {}; p.stats.tacHits[tac.id] = (p.stats.tacHits[tac.id] || 0) + 1;
  emit(world, 'tacticHit', { pid: p.pid, id: tac.id });
}
function beat(world, p, tac) { if (!tac.hit && !tac.beat) { tac.beat = true; emit(world, 'tacticBeat', { pid: p.pid, id: tac.id }); } }

// own ground patrols free for a tactic, nearest first
function freePatrols(world, p, lo, hi) {
  return world.police.filter(u => u.target === p.pid && u.type === 'patrol' && u.state === 'chase' && !u.dead && !u.tac && u.d > p.d + lo && u.d < p.d + hi)
    .sort((a, b) => Math.abs(a.d - p.d) - Math.abs(b.d - p.d));
}
function newUnit(world, p, type, d, x) { const u = makeUnit(world, type, p, d, x); world.police.push(u); emit(world, 'policeSpawn', { id: u.id, utype: type, pid: p.pid }); return u; }
function enlist(u, id) { u.tac = id; u.ramT = 0; u.lunge = 0; u.missileT = 0; return u.id; }

// ---------- start ----------
export function canStart(world, p, id) {
  if (p.busted || p.finished || p.left) return false;
  const ground = (p.level || 0) === 0;
  switch (id) {
    case 'pit': return ground;
    case 'spotlight': return !roadAt(p.d).tunnel;
    case 'pincer': return ground && [0, 60, 120].every(s => clearRoad(p.d + s));
    case 'gapblock': return [-12, 0, 12].every(s => clearRoad(p.d + K.gapAhead + s));
    case 'spikewall': { const d = p.d + Math.max(60, p.speed * K.spikeT); return [-8, 0, 8].every(s => clearRoad(d + s)); }
  }
  return false;
}
export function startTactic(world, p, id, slot = 'tac', unit = null) {
  const tac = { id, slot, phase: '', t: 0, T: 0, units: [], data: {}, hit: false, beat: false };
  if (id === 'pit') {
    let u = freePatrols(world, p, -40, 40)[0];
    const side = u ? (Math.sign(dLat(u, p)) || 1) : (world.rng.chance(0.5) ? 1 : -1);
    if (!u) u = newUnit(world, p, 'patrol', p.d - 14, p.x + side * K.pitSide);
    tac.units.push(enlist(u, id)); tac.data.side = side; tac.phase = 'approach';
  } else if (id === 'spotlight') {
    let u = unit || world.police.find(o => o.target === p.pid && o.type === 'heli' && !o.dead && o.state !== 'wreck' && !o.tac); // (the boss lends its own light)
    if (!u) u = spawnPolice(world, p, 'heli');
    tac.units.push(enlist(u, id)); tac.data.lit = 0; tac.data.hid = 0; tac.data.inRange = false; tac.phase = 'lit';
  } else if (id === 'pincer') {
    const have = freePatrols(world, p, -60, 20).slice(0, 2);
    while (have.length < 2) have.push(newUnit(world, p, 'patrol', p.d - 15 - have.length * 3, p.x));
    // the one already further left takes the left side
    have.sort((a, b) => rel(a) - rel(b));
    tac.data.sides = {}; have.forEach((u, i) => { tac.units.push(enlist(u, id)); tac.data.sides[u.id] = i ? 1 : -1; });
    tac.phase = 'close';
  } else if (id === 'gapblock') {
    const d = p.d + K.gapAhead, rc = roadAt(d), gap = world.rng.int(K.slots.length);
    tac.data = { d, gap, dir: world.rng.chance(0.5) ? 1 : -1, mt: K.gapEvery, slot: {} };
    K.slots.forEach((o, i) => { if (i === gap) return; const u = makeUnit(world, 'roadblock', p, d, rc.cx + o); u.speed = 0; u.state = 'block'; u.yaw = 1.2 * (i % 2 ? 1 : -1); u.want = { d, off: o, resp: 4 }; world.police.push(u); tac.units.push(enlist(u, id)); tac.data.slot[u.id] = i; });
    tac.data.gapX = rc.cx + K.slots[gap]; tac.phase = 'set';
  } else if (id === 'spikewall') {
    const d = p.d + Math.max(60, p.speed * K.spikeT), rc = roadAt(d);
    const z = addZone(world, { owner: 'tac', target: p.pid, attack: 'spikes', shape: 'strip', frame: 'world', x: rc.cx, d, hx: K.spikeHx, hd: 1.2, tele: K.spikeTele, active: 9, tickEvery: 0.05, effect: 'skid', slowT: K.spikeSlow, once: true, from: { x: rc.cx, d, y: rc.y + 1 } });
    for (const s of [-1, 1]) { const u = makeUnit(world, 'roadblock', p, d, rc.cx + s * K.wallOff); u.speed = 0; u.state = 'block'; u.yaw = 0.3 * s; u.want = { d, off: s * K.wallOff, resp: 4 }; world.police.push(u); tac.units.push(enlist(u, id)); }
    tac.data = { d, zone: z.id }; tac.phase = 'set';
  } else return null;
  p[slot] = tac; emitTac(world, p, tac);
  return tac;
}

// ---------- end ----------
export function endTactic(world, p, slot = 'tac') {
  const tac = p[slot]; if (!tac) return;
  for (const id of tac.units) {
    const u = world.police.find(o => o.id === id); if (!u) continue;
    delete u.tac; delete u.want;
    if (u.state === 'block' && (p.busted || p.finished || p.left)) u.dead = true;
  }
  emit(world, 'tactic', { pid: p.pid, id: tac.id, phase: 'end', t: 0, units: tac.units.slice(), data: {} });
  p[slot] = null;
}

// ---------- run ----------
function hiddenFromHeli(world, p) {
  const r = roadAt(p.d);
  if (((p.level || 0) === 0 && r.y2 != null) || r.tunnel || p.smoke > 0) return true;
  if (world.decoys.some(o => o.pid === p.pid && o.t > 0)) return true;
  return world.traffic.some(c => !c.dead && c.len > 6 && Math.abs(dLat(c, p)) < 1.5 && Math.abs(c.d - p.d) < 5);
}
function runTac(world, p, tac, dt) {
  tac.t += dt; tac.T += dt;
  const U = tac.units.map(id => live(world, id));
  if (tac.id === 'pit') {
    const u = U[0]; if (!u) { beat(world, p, tac); return true; }
    const side = tac.data.side;
    if (tac.phase === 'approach') {
      u.want = { d: p.d - K.pitBack, off: rel(p) + side * K.pitSide, resp: 2.5 };
      const dl = Math.abs(dLat(u, p));
      if (Math.abs(u.d - (p.d - K.pitBack)) < 1.5 && dl > 2 && dl < 4) { tac.data.side = Math.sign(dLat(u, p)); tac.data.off = rel(u); setPhase(world, p, tac, 'aim'); }
      else if (tac.t > K.pitApproach) return true; // never got into position: quietly called off
    } else if (tac.phase === 'aim') {
      u.want = { d: p.d - K.pitBack, off: tac.data.off, resp: 2.5 }; // commits to its line: the arc stays where it is
      if (tac.t >= K.pitAim) {
        const dl = dLat(u, p);
        if (Math.sign(dl) === tac.data.side && Math.abs(dl) < K.pitReach && p.d - u.d < K.pitDist && !p.air) {
          hit(world, p, tac); if (hurtPlayer(world, p, CFG.dmg.ram, 'pit', true)) { startSkid(p, K.pitSkid); emit(world, 'skidStart', { pid: p.pid, src: 'pit' }); }
        } else beat(world, p, tac);
        setPhase(world, p, tac, 'strike');
      }
    } else if (tac.phase === 'strike') {
      u.want = { d: p.d - K.pitBack + 1, off: rel(p), resp: 6 };
      if (tac.t >= K.pitStrike) return true;
    }
    return false;
  }
  if (tac.id === 'spotlight') {
    const u = U[0]; if (!u) { beat(world, p, tac); return true; }
    u.want = { d: p.d - 3, off: rel(p), resp: 3 };
    const inRange = Math.abs(p.d - u.d) < K.spotRange;
    if (inRange) tac.data.inRange = true;
    const hidden = hiddenFromHeli(world, p);
    tac.data.hid = hidden ? tac.data.hid + dt : 0;
    const lit = inRange && !hidden; tac.data.on = lit;
    if (lit) {
      tac.data.lit += dt;
      for (const o of world.police) if (o.target === p.pid && !o.tac && o.state !== 'wreck') o.cool -= dt; // reloads at double rate
      if (tac.data.lit >= K.spotCaught) hit(world, p, tac);
    }
    if (tac.data.hid >= K.spotHide) { beat(world, p, tac); return true; }
    if (tac.data.inRange && p.d - u.d > K.spotRange) { beat(world, p, tac); return true; } // outran it
    if (!tac.data.inRange && tac.T > K.spotFind) { beat(world, p, tac); return true; }
    return tac.T >= K.spotMax;
  }
  if (tac.id === 'pincer') {
    if (U.some(u => !u)) { beat(world, p, tac); return true; }
    const dec = world.decoys.find(o => o.pid === p.pid && o.t > 0), T = dec || p;
    const s = (u) => tac.data.sides[u.id];
    if (tac.phase === 'close') {
      for (const u of U) u.want = { d: T.d, off: rel(T) + s(u) * K.pinSide, resp: 2.2 };
      const ok = U.every(u => Math.abs(u.d - T.d) < 2.5 && Math.abs(rel(u) - rel(T) - s(u) * K.pinSide) < 1.4);
      if (ok || (tac.t >= K.pinClose && U.every(u => Math.abs(u.d - p.d) < 8))) { tac.data.v = p.speed; setPhase(world, p, tac, 'warn'); }
      else if (tac.t >= K.pinClose) { beat(world, p, tac); return true; }
    } else if (tac.phase === 'warn') {
      for (const u of U) u.want = { d: T.d, off: rel(T) + s(u) * K.pinSide, resp: 2.2, vmax: tac.data.v + 1 }; // locked in: a boost gets you out
      registerThreat(world, { pid: p.pid, kind: 'pincer', key: 'pincer:' + tac.units.join('-'), d: p.d + 1, x: p.x, v: 0, onPath: !dec });
      if (tac.t >= K.pinWarn) setPhase(world, p, tac, 'squeeze');
    } else if (tac.phase === 'squeeze') {
      for (const u of U) u.want = { d: T.d, off: rel(T) + s(u) * K.pinIn, resp: 7, vmax: tac.data.v + 1 };
      registerThreat(world, { pid: p.pid, kind: 'pincer', key: 'pincer:' + tac.units.join('-'), d: p.d + 1, x: p.x, v: 0, onPath: !dec });
      if (tac.t >= K.pinSqueeze) {
        if (!dec && !p.air && U.every(u => Math.abs(u.d - p.d) < 3 && Math.abs(dLat(u, p)) < 3.6)) {
          hit(world, p, tac); if (hurtPlayer(world, p, K.pinDmg, 'pincer', true)) { startSkid(p, K.pinSkid); emit(world, 'skidStart', { pid: p.pid, src: 'pincer' }); }
        } else beat(world, p, tac);
        return true;
      }
    }
    return false;
  }
  if (tac.id === 'gapblock') {
    const D = tac.data;
    if (world.events.some(e => e.type === 'blockHit' && e.pid === p.pid && e.tac === 'gapblock')) hit(world, p, tac);
    // the gap hops one slot every 1.4 s (bouncing at the edges); it holds still in the last 1.2 s before you arrive
    const eta = (D.d - p.d) / Math.max(10, p.speed);
    D.mt -= dt;
    if (D.mt <= 0 && eta > K.gapFreeze) {
      D.mt = K.gapEvery;
      if (D.gap + D.dir < 0 || D.gap + D.dir >= K.slots.length) D.dir = -D.dir;
      const from = D.gap + D.dir, mover = tac.units.find(id => D.slot[id] === from);
      const u = mover != null && live(world, mover);
      if (u) { D.slot[u.id] = D.gap; u.want = { d: D.d, off: K.slots[D.gap], resp: 4 }; }
      D.gap = from; D.gapX = roadAt(D.d).cx + K.slots[from];
      emit(world, 'tactic', { pid: p.pid, id: tac.id, phase: 'shift', t: 0, units: tac.units.slice(), data: { ...D } });
    }
    if (p.d > D.d + 6) { beat(world, p, tac); return true; }
    return false;
  }
  if (tac.id === 'spikewall') {
    const z = world.zones.find(o => o.id === tac.data.zone);
    if (z && z.hitSet && z.hitSet[p.pid]) hit(world, p, tac);
    if (p.d > tac.data.d + 4 || !z) { beat(world, p, tac); return true; }
    return false;
  }
  return true;
}

export function stepTactics(world, amap, dt) {
  const active = !world.noPolice && world.t >= (world.policeStart ?? 15);
  for (const p of world.players) {
    for (const slot of ['tac', 'tac2']) {
      const tac = p[slot]; if (!tac) continue;
      if (p.busted || p.finished || p.left) { endTactic(world, p, slot); continue; }
      if (runTac(world, p, tac, dt)) endTactic(world, p, slot);
    }
    if (p.busted || p.finished || p.left || !active) continue;
    if (p.tacCd == null) p.tacCd = K.firstCd;
    if (p.tac) continue;
    p.tacCd -= dt; if (p.tacCd > 0) continue;
    const pool = Object.keys(TACTICS).filter(id => TACTICS[id].star <= p.wanted && !(p.tac2 && id === 'spotlight') && canStart(world, p, id));
    if (!pool.length) { p.tacCd = K.retry; continue; }
    const wts = pool.map(id => (TACTICS[id].sig === world.sec ? 3 : 1));
    let x = world.rng.range(0, wts.reduce((a, b) => a + b, 0)), pick = pool[0];
    for (let i = 0; i < pool.length; i++) { x -= wts[i]; if (x <= 0) { pick = pool[i]; break; } }
    startTactic(world, p, pick, 'tac');
    p.tacCd = tacGap(p.wanted);
    if (pick !== 'spotlight' && !p.tac2 && p.wanted >= K.overlapStar && canStart(world, p, 'spotlight') && world.rng.chance(K.overlapP)) startTactic(world, p, 'spotlight', 'tac2');
  }
}
HOOKS.post.push(stepTactics);
