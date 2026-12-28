// 山的動作時鐘。岩壁不動；這裡只算「現在身體感覺多重、天空往下掉了多少、水在哪裡」。
import { clamp, lerp, smooth, rng } from './config.js';
import { W, SH, fallen, inMass, inShaft } from './water.js';

export const MT = {
  heave: { warn: 9.6, after: 6 },
  shiver: { warn: 3.6, run: 2.8, after: 1.4 },
  fall: { warn: 10.6, run: 15, after: 13 },
  shiverEvery: [60, 90],
  quiet: { first: 20, next: 20, again: 85, most: 130 },   // 大動作之間至少安靜幾秒；同一區再來一次要更久；最久多少秒一定會動一次
};
export class Mountain {
  constructor(sim) {
    this.sim = sim; this.r = rng(sim.seed * 7919 + 13); this.ev = null; this.t = 0; this.scale = 1;
    this.load = 1; this.push = 1; this.sky = 0; this.wind = 1; this.vein = 0; this.front = -40; this.veinFall = 0; this.shiver = 0; this.phase = null; this.q = 0; this.pull = 0; // pull：往上頂時越拉越緊（0–1），重量流掉的那一刻突然歸零
    this.w = 0; this.f = 0; this.back = 0; this.rip = false; // 大震動給身體的感覺：w 變重、f 變輕（都是 0–1）、back 重量正要回來、rip 山正往下掉，手不能離開岩壁
    this.heavy = false; this.light = false; this.pinned = false; this.strike = false; this.water = null; this.trickle = 0; this.level = SH.y0; this.vmode = 0; this.vtop = 200; this.wet = 0; this.tremble = 0; this.brace = 0; this.hint = 0;
    this.nextShiver = 9 + this.r() * 3; this.lastEnd = 0; this.majors = 0; this.seen = {}; this.armed = 0; this.plan = 'hf'; this.zones = {}; this.lastMajor = null;
  }
  rnd(a, b) { return a + (b - a) * this.r(); }
  // 現在抓著要花幾倍體力。大震動時抓著穩固的抓點不動，一點都不花；抓著濕的、鬆的、光滑的就會撐不住
  drain(me) {
    if (this.pinned && !me.moving) return me.firm() ? 0 : lerp(1 + .8 * this.w, .4, this.f);
    if (this.pinned) return lerp(1 + 2.4 * this.w, .4, this.f); if (this.shiver > .3) return 1.6; return 1;
  }
  start(type) {
    const e = this.ev = { type, t: 0, fired: {} };
    if (type === 'heave') {
      const amp = [.88, 1, .94]; let t = MT.heave.warn; e.segs = [];
      for (let i = 0; i < 3; i++) { const s = { t0: t, lift: this.rnd(2.2, 2.6), top: this.rnd(1.15, 1.3), drop: this.rnd(.9, 1.05), catch: .6, lull: this.rnd(1.9, 2.5), amp: amp[i] }; s.end = t + s.lift + s.top + s.drop + s.catch; t = s.end + (i < 2 ? s.lull : 0); e.segs.push(s); }
      e.run = t; e.end = t + MT.heave.after;
    } else if (type === 'fall') { e.run = MT.fall.warn + MT.fall.run; e.end = e.run + MT.fall.after; }
    else { e.run = MT.shiver.warn + MT.shiver.run; e.end = e.run + MT.shiver.after; }
    this.vmode = type === 'fall' ? 1 : 0; this.sim.emit('warn', { name: type });
  }
  once(k, f) { const e = this.ev; if (!e.fired[k]) { e.fired[k] = 1; f(); } }
  tick(dt) {
    this.t += dt; this.load = 1; this.push = 1; this.phase = null; this.heavy = this.light = this.pinned = this.strike = this.rip = false; this.w = this.f = this.back = this.pull = 0; this.shiver = 0; this.tremble = 0; this.brace = 0; this.hint = Math.max(0, this.hint - dt * .9);
    this.wet = Math.max(0, this.wet - dt / 26);
    if (this.ev?.type !== 'fall') { this.trickle = Math.max(0, this.trickle - dt / 20); this.level = Math.max(SH.y0, this.level - 1.7 * dt); }
    const e = this.ev; if (!e) { this.wind = lerp(this.wind, 1, dt * .5); this.vein = lerp(this.vein, 0, dt * .7); this.sky = lerp(this.sky, 0, dt * 3); this.schedule(dt); return; }
    e.t += dt; if (e.type === 'shiver') this.shiverTick(e, dt); else if (e.type === 'heave') this.heave(e, dt); else this.fall(e, dt);
    if (e.t >= e.end) { this.sim.emit('calm', { name: e.type }); if (e.type !== 'shiver') { this.lastEnd = this.t - (e.end - e.run); this.majors++; this.seen[e.type] = 1; this.lastMajor = e.type; } this.lastAny = this.t; this.ev = null; this.water = null; this.armed = 0; }
  }
  schedule(dt) {
    const me = this.sim.me, quiet = this.t - this.lastEnd, want = this.sim.wall.wants, since = this.t - (this.lastAny ?? -99); if (this.sim.done) return;
    // 在大震動區就來大震動，在水道附近就來大瀑布；同一區再來一次，中間要安靜更久
    const kind = !want ? this.plan[this.majors % this.plan.length] === 'h' ? 'heave' : 'fall' : want('heave', me) ? 'heave' : want('fall', me) ? 'fall' : null, id = kind + (me.y > 50), need = this.zones[id] ? MT.quiet.again : MT.quiet[this.majors ? 'next' : 'first'];
    const go = k => { this.delay = 0; this.zones[k + (me.y > 50)] = 1; this.start(k); };
    // 每種大動作第一次出現時，盡量等玩家站在安全的地方
    if (since > 6 && quiet > need && kind && (this.seen[kind] || me.foot)) { this.armed += dt; if (!this.delay) this.delay = this.rnd(.8, 3.6); if (this.armed > this.delay) return go(kind); }
    if (quiet > MT.quiet.most && since > 12) return go(kind || (this.lastMajor === 'heave' ? 'fall' : 'heave'));
    if (this.t > this.nextShiver) { if (since > 20 && !(quiet > need - 6 && kind && this.t > 20)) { this.start('shiver'); this.nextShiver = this.t + this.rnd(...MT.shiverEvery); } }
  }
  // 大動作共用的前奏：鳥飛走 → 風停 → 岩脈由下往上亮 → 低鳴
  prelude(t, W, dt) {
    this.once('flee', () => this.sim.emit('flee'));
    this.wind = Math.min(this.wind, 1 - smooth((t - .4) / 1.1)); this.hint = smooth((t - .5) / 1); // 最先看到的是：空氣裡的灰停住，身邊的裂縫微微發紅
    if (t > 2) { const q = clamp((t - 2) / (W - 2.6), 0, 1), y = this.sim.me.y; this.vein = Math.max(this.vein, smooth(q * 1.2) * .85); if (this.vmode) this.vtop = lerp(W.top + 6, Math.max(-6, Math.min(y - 14, 40)), Math.pow(q, 1.1)); else this.front = lerp(y - 22, y + 46, Math.pow(q, 1.25)); }
    if (t > 4.4) this.once('groan', () => this.sim.emit('groan'));
    if (t > 4.6) this.tremble = smooth((t - 4.6) / 3.5) * .8;
  }
  // 每一次抬升之前，山都先「吸一口氣」：岩脈由暗轉亮、碎石開始跳、天空微微往上浮。看到就該抓緊
  gather(left, i) {
    if (left > .9) return; const b = this.brace = smooth((.9 - left) / .75); this.once('B' + i, () => this.sim.emit('brace', { i, dur: .9 }));
    this.vein = lerp(this.vein, 1.25, b); this.tremble = Math.max(this.tremble, b * .9); this.sky = -.05 * b;
  }
  heave(e, dt) {
    const t = e.t, W = MT.heave.warn; this.warnLeft = Math.max(0, W - t);
    if (t < W) { this.prelude(t, W, dt); this.gather(W - t, 0); return; }
    this.vein = 1; this.hint = 1; this.front = this.sim.me.y + 80;
    if (t < e.run) {
      const i = e.segs.findIndex(s => t < s.end + s.lull), s = e.segs[i], u = t - s.t0, A = s.amp; this.seg = i;
      if (u < s.lift) {
        const q = this.q = u / s.lift; this.phase = 'lift'; this.once('L' + i, () => this.sim.emit('lift', { i, dur: s.lift, amp: A }));
        // 一開始就變重，一路重到快要到頂；最後半秒重量才流掉
        const a = u < s.lift - .62 ? .42 * smooth(u / .4) : lerp(.42, -.64, smooth((u - s.lift + .62) / .62));
        this.load = 1 + A * a; this.sky = A * (.5 - .5 * Math.cos(Math.PI * Math.pow(q, 1.12))); this.strike = u < .22;
        const p = u / (s.lift - .36); if (p < 1) this.pull = Math.max(.001, p); else this.once('Z' + i, () => this.sim.emit('loosen', { i }));
      } else if (u < s.lift + s.top) {
        this.phase = 'top'; this.q = (u - s.lift) / s.top; this.once('T' + i, () => this.sim.emit('top', { i, dur: s.top })); this.back = smooth((u - s.lift - s.top + .65) / .5); if (this.back > 0) this.once('K' + i, () => this.sim.emit('sink', { i })); this.load = 1 - A * lerp(.64, .5, this.back); this.sky = A * (1 + .025 * Math.sin(this.q * Math.PI));
      } else if (u < s.lift + s.top + s.drop) {
        const d = u - s.lift - s.top, q = this.q = d / s.drop; this.phase = 'drop'; this.once('D' + i, () => this.sim.emit('drop', { i, dur: s.drop }));
        this.load = 1 - A * lerp(.5, .45, q); this.push = lerp(1, .52, smooth(d / .34)); this.sky = A * (1 - Math.pow(q, 1.7)); this.rip = d > .1;
      } else if (u < s.end - s.t0) {
        const d = u - s.lift - s.top - s.drop, q = this.q = d / s.catch; this.phase = 'catch'; this.once('C' + i, () => this.sim.emit('slam', { i, amp: A }));
        this.load = 1 + A * 1.05 * Math.pow(1 - q, 1.6); this.push = lerp(.6, 1, q); this.sky = -A * .07 * Math.sin(q * Math.PI); this.strike = d < .2; this.rip = d < .2;
      } else { this.phase = 'lull'; this.q = (t - s.end) / s.lull; this.sky = 0; this.vein = lerp(1, .42, smooth((t - s.end) / .6)); this.gather(s.end + s.lull - t, i + 1); }
      this.pinned = this.phase !== 'lull'; this.heavy = this.load > 1.1; this.light = this.load < .85; this.w = smooth((this.load - 1.04) / .28); this.f = this.phase === 'lift' || this.phase === 'top' ? smooth((.97 - this.load) / .4) : 0; this.tremble = this.phase === 'lift' ? .5 : this.phase === 'lull' ? .12 + this.brace * .8 : 0;
      return;
    }
    this.rest(t - e.run, dt);
  }
  rest(u, dt) {
    this.sky = lerp(this.sky, 0, dt * 5); this.vein = lerp(this.vein, 0, dt * (u > 1.6 ? .9 : .15)); if (u > 1.3) this.once('heart', () => this.sim.emit('heart')); if (u > 2.6) this.wind = lerp(this.wind, 1, dt * .55); if (u > 4.2) this.once('return', () => this.sim.emit('return'));
  }
}
// 小顫動：同樣先有預告，但短、輕
Mountain.prototype.shiverTick = function (e, dt) {
  const t = e.t, W = MT.shiver.warn;
  this.hint = t < e.run ? smooth(t / .5) * .8 : this.hint; if (t < W) { const q = t / W; this.vein = Math.max(this.vein, .42 * smooth(q * 1.3)); this.front = this.sim.me.y + lerp(-9, 12, q); this.wind = Math.min(this.wind, 1 - .55 * smooth(q * 1.6)); this.tremble = .35 * smooth((q - .4) / .6); this.once('hum', () => this.sim.emit('hum')); return; }
  if (t < e.run) {
    const u = t - W, q = u / MT.shiver.run, env = Math.sin(Math.PI * clamp(q, 0, 1)); this.once('go', () => this.sim.emit('shake', { dur: MT.shiver.run }));
    this.phase = 'shiver'; this.shiver = env; this.load = 1 + .16 * env * Math.sin(u * 6.6); this.sky = .09 * env * (.5 - .5 * Math.cos(u * 6.6)); this.tremble = env * .7; this.vein = .42 + .15 * env; return;
  }
  this.sky = lerp(this.sky, 0, dt * 5); this.vein = lerp(this.vein, 0, dt * 1.6); this.wind = lerp(this.wind, 1, dt * 1.2);
};

// 大瀑布：鳥走 → 風停 → 岩脈從上往下亮 → 細流越來越多 → 水頭從山頂落下 → 滴水
Mountain.prototype.fall = function (e, dt) {
  const t = e.t, A = MT.fall.warn, u = t - A, run = MT.fall.run; this.warnLeft = Math.max(0, A - t);
  if (t < A) { this.prelude(t, A, dt); this.tremble *= .5; }
  if (t > 2.4) this.once('trickle', () => this.sim.emit('trickle'));
  if (u < run) this.trickle = Math.max(this.trickle, .12 * smooth((t - 2.4) / 1.5) + .88 * smooth((t - 4) / (A - 4)));
  else this.trickle = Math.max(0, this.trickle - dt / 20);
  if (u >= 0) { this.once('gush', () => this.sim.emit('gush')); this.vein = u < run ? .8 : lerp(this.vein, 0, dt * .8); this.vtop = -10;
    const front = Math.max(-.5, W.top - fallen(u)), tail = u < run ? W.top + 9 : W.top - fallen(u - run); this.water = tail > front + .5 ? { front, tail } : null;
    if (front < W.eaveY + 1) this.once('hit', () => this.sim.emit('hit')); if (front < 1) this.once('pool', () => this.sim.emit('pool')); this.tremble = this.water ? .22 : 0; if (u > run) this.once('ebb', () => this.sim.emit('ebb')); this.wet = Math.max(this.wet, this.water ? 1 : 0); this.wind = lerp(this.wind, u < run + 3 ? .25 : 1, dt * .6); }
  // 豎井裡的水：先滲出來，再一路頂上去
  const up = u - 2.4, goal = u < 0 ? SH.y0 + .34 * smooth((t - 5) / 5) : up < 0 ? SH.y0 + .34 : u < run + 4 ? Math.min(SH.max, SH.y0 + .34 + 1.25 * up) : SH.y0; this.level = goal > this.level ? Math.min(goal, this.level + 1.6 * dt) : Math.max(goal, this.level - 1.7 * dt); this.rising = goal > this.level + .02;
  if (u > run + 4) this.once('return', () => this.sim.emit('return'));
};
Mountain.prototype.inWater = function (x, y, z) { return inMass(this.water, x, y, z); };
Mountain.prototype.deep = function (x, feet, z) { return inShaft(x, z) ? this.level - feet : 0; };
