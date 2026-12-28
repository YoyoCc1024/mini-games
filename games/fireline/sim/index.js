// Public sim API + headless harness.
//   simulate(seed, botName, opts) -> { result, stats, world, ms, stepP99 }
// The harness enforces phone-player limits: >= 0.6 s between actions, 250 ms reaction
// delay (opts.jitter adds +-jitter s for M8), bots think every 0.25 s.
export * from './const.js';
export * from './rng.js';
export * from './fire.js';
export * from './map.js';
export * from './agents.js';
export * from './world.js';
export * from './bots.js';
export * from './pack.js';
import { createWorld, step, clone } from './world.js';
import { makeBot, _setAhead, _setCampLook, makeRng } from './bots.js';
import { fireEta } from './fire.js';
import { isActive, dangerCount } from './agents.js';
import { N, CFG } from './const.js';

export function makeDriver(world, botName, pid, opts = {}) {
  const bot = typeof botName === 'string' ? makeBot(botName) : botName;
  const rng = makeRng((world.seed * 31 + (opts.salt || 7)) >>> 0);
  return {
    bot, pid, mem: { rng }, q: [], lastAct: -99, nextThink: 0, id: 0, actions: 0,
    delay: opts.delay ?? 0.25, jitter: opts.jitter ?? 0, gap: opts.gap ?? 0.6, rng,
    tick(world) {
      if (world.t >= this.nextThink) {
        this.nextThink = world.t + 0.25;
        if (world.t - this.lastAct >= this.gap) {
          const a = this.bot.decide(world, this.pid, this.mem);
          if (a) {
            this.lastAct = world.t; this.actions++;
            const d = Math.max(0.05, this.delay + (this.jitter ? this.rng.range(-this.jitter, this.jitter) : 0));
            this.q.push({ at: world.t + d, inp: { ...a, pid: this.pid, id: this.id++ } });
          }
        }
      }
      const out = [];
      if (this.q.length) { this.q = this.q.filter(e => { if (e.at <= world.t + 1e-9) { out.push(e.inp); return false; } return true; }); }
      return out;
    },
  };
}

export function simulate(seed, botName, opts = {}) {
  const world = createWorld(seed, opts);
  const drivers = world.pids.map((p, i) => makeDriver(world, botName, p, { ...opts, salt: 7 + i }));
  const maxT = opts.maxT ?? 1000;
  const times = opts.timing ? [] : null;
  const t0 = Date.now();
  const onStep = opts.onStep;
  while (world.phase !== 'end' && world.t < maxT) {
    let inputs = [];
    for (const d of drivers) inputs = inputs.concat(d.tick(world));
    let ev;
    if (times) { const a = process.hrtime.bigint(); ev = step(world, inputs); times.push(Number(process.hrtime.bigint() - a) / 1e6); }
    else ev = step(world, inputs);
    if (onStep) onStep(world, ev);
  }
  let stepP99 = null, stepHist = null;
  if (times) {
    stepHist = new Array(401).fill(0); // 0.025 ms buckets up to 10 ms
    for (const x of times) stepHist[Math.min(400, Math.floor(x / 0.025))]++;
    times.sort((a, b) => a - b); stepP99 = times[Math.floor(times.length * 0.99)];
  }
  return { result: world.result, stats: world.stats, world, ms: Date.now() - t0, stepP99, stepHist, actions: drivers.map(d => d.actions) };
}

// ------------------------------------------------------------------ honest lookahead
// Bots may only plan with what is on screen (review 應修2): before a rollout the copy gets a
// fresh RNG state and every event that has not been announced yet (fire entries, wind
// shifts, lightning) is moved by up to ±8 s, so a rollout cannot know the real future.
export function blindCopy(world, salt) {
  const w = clone(world);
  const r = makeRng(((world.seed * 977) ^ (Math.floor(world.t * 20) * 131) ^ (salt * 7919)) >>> 0);
  w.rs = (r.next() * 4294967296) >>> 0;
  const j = () => r.range(-8, 8);
  for (const e of w.entries) if (!e.warned && !e.done) e.t = Math.max(w.segT + CFG.entryWarn * 0.5, e.t + j());
  for (const x of w.winds) if (!x.warned && !x.done) x.t = Math.max(w.segT + CFG.windWarn + 0.5, x.t + j());
  for (const b of w.bolts) if (!b.warned && !b.done) b.t = Math.max(w.segT + CFG.boltWarn + 0.5, b.t + j());
  if (w.hikerT !== Infinity && w.hikerT > w.segT) w.hikerT = Math.max(w.segT + 1, w.hikerT + j());
  return w;
}

// Lookahead used by the smart bot: honest copy, apply candidate input, run the normal bot
// for `horizon` seconds, return a cost (lower is better).
const _eta = new Float32Array(N);
function ahead(world, pid, inp, horizon, salt = 1) {
  const w = blindCopy(world, salt);
  const before = { lost: w.stats.lost, saved: w.stats.saved, downs: w.stats.downs.length };
  const drv = makeDriver(w, 'normal', pid, { salt: 99 });
  const others = w.pids.filter(p => p !== pid).map((p, i) => makeDriver(w, 'normal', p, { salt: 100 + i }));
  drv.lastAct = w.t; // the candidate counts as this turn's action
  if (inp) { drv.q.push({ at: w.t + 0.25, inp: { ...inp, pid, id: 1e6 } }); drv.mem.task = { tag: 'cand', prio: 7, t: w.t }; }
  const end = w.t + horizon;
  while (w.phase === 'play' && w.t < end) { let ins = drv.tick(w); for (const o of others) ins = ins.concat(o.tick(w)); step(w, ins); }
  let cost = (w.stats.lost - before.lost) * 1000 + (w.stats.downs.length - before.downs) * 60 - (w.stats.saved - before.saved) * 15;
  if (w.phase === 'play') {
    fireEta(w, _eta);
    for (const v of w.vill) {
      if (!isActive(v) || v.hiker) continue;
      cost += v.smoke * 8 + (v.st === 'down' ? 300 : 0);
      const e = _eta[v.c];
      if (e < 10) cost += (10 - e) * 25; else if (e < 30) cost += (30 - e) * 3;
    }
  }
  return cost;
}
_setAhead(ahead);

// Camp choice by evaluation (review 應修1): for each offered tool, play the first `horizon`
// seconds of the next segment with the normal bot on `trials` maps the player has not seen
// (other seeds: the real next map is not on screen at camp) and keep the tool whose runs
// lose the fewest villagers (then: save the most). Returns the card index.
export function campLook(world, pid, trials = 3, horizon = 90) {
  const offer = world.camp.offers[pid];
  let best = 0, bs = Infinity;
  offer.forEach((tool, i) => {
    let cost = 0;
    for (let tr = 0; tr < trials; tr++) {
      const w = blindCopy(world, 31 + tr);
      w.seed = (Math.imul(world.seed, 2654435761) + 0x51ED * (tr + 1) + world.seg * 7) >>> 0; // unseen map
      for (const p of w.pids) if (w.phase === 'camp' && w.camp && w.camp.picked[p] == null) step(w, [{ k: 'camp', pid: p, pick: p === pid ? i : 0 }]);
      while (w.phase === 'camp') step(w, []);
      const seg = w.seg;
      const drvs = w.pids.map((p, j) => makeDriver(w, 'normal', p, { salt: 200 + j }));
      const end = w.t + horizon;
      while (w.phase === 'play' && w.seg === seg && w.t < end) { let ins = []; for (const d of drvs) ins = ins.concat(d.tick(w)); step(w, ins); }
      const ss = w.segStats[seg];
      let danger = 0; if (w.phase === 'play' && w.seg === seg) danger = dangerCount(w);
      cost += ss.lost * 100 + danger * 30 - ss.saved * 10 - w.stats.downs.length;
    }
    if (cost < bs) { bs = cost; best = i; }
  });
  return best;
}
_setCampLook(campLook);
