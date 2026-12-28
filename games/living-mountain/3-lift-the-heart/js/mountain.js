// 山的動作時鐘。岩壁不動：站在山上看，山往上加速 a，和「每個沒被固定的東西多受一個往下的 a」是同一件事。
// 所以這裡只算山的加速度 a 和位移 y，人、碎石、灰塵、天空都讀同一條。
import { CFG as C, clamp, lerp, smooth, rng } from './config.js';

export const MT = {
  heave: { warn: 9.6, after: 6 },
  shiver: { warn: 3.6, run: 2.8, after: 1.4 },
  shiverEvery: [60, 90],
  quiet: { first: 20, next: 20, again: 85, most: 130 },   // 大動作之間至少安靜幾秒；同一區再來一次要更久；最久多少秒一定會動一次
};
const DT = C.dt;
// 一波的加速度：每一段 [目標值, 多久, 開頭用多久平滑過去]
const accel = (S, u) => { let t = 0, p = 0; for (const [a, d, r] of S) { if (u < t + d) return p + (a - p) * smooth((u - t) / r); t += d; p = a; } return 0; };
// 做出一波：用牛頓法解出「到頂那段要多久」和「接住要多大力」，讓速度和位移在結尾同時回到 0。每次大震動開始時各算一次，之後每一步只是查表
export function makeWave(A, riseT, fallT) {
  const H = C.heave, seg = (T, c) => [[H.kick * A, H.kickT, .05], [H.rise * A, riseT, .1], [H.crest * A, T, .3], [H.fall * A, fallT, .15], [c, H.catchT, .06], [0, .12, .12]], N = 720;
  const run = (T, c, out) => { const S = seg(T, c); let v = 0, y = 0; for (let i = 0; i < N; i++) { const a = accel(S, (i + .5) * DT); v += a * DT; y += v * DT; if (out) { out.a[i] = a; out.y[i] = y; } } return [v, y]; };
  let T = 1.4, c = 22 * A; for (let i = 0; i < 60; i++) { const f = run(T, c); if (Math.abs(f[0]) + Math.abs(f[1]) < 1e-7) break; const e = 1e-3, p = run(T + e, c), q = run(T, c + e), a = (p[0] - f[0]) / e, b = (q[0] - f[0]) / e, d = (p[1] - f[1]) / e, g = (q[1] - f[1]) / e, D = a * g - b * d, s = i < 8 ? .6 : 1; T = clamp(T - s * (g * f[0] - b * f[1]) / D, .3, 3); c -= s * (a * f[1] - d * f[0]) / D; }
  const w = { a: new Float32Array(N), y: new Float32Array(N), lift: H.kickT + riseT, top: T, drop: fallT, catch: H.catchT + .12, hit: c }; w.end = run(T, c, w); w.peak = Math.max(...w.y); w.dur = w.lift + w.top + w.drop + w.catch; return w;
}
export class Mountain {
  constructor(sim) {
    this.sim = sim; this.r = rng(sim.seed * 7919 + 13); this.ev = null; this.t = 0; this.scale = 1;
    this.a = 0; this.y = 0; this.load = 1; this.sky = 0; this.wind = 1; this.vein = 0; this.front = -40; this.veinFall = 0; this.shiver = 0; this.phase = null; this.q = 0; this.pull = 0; // pull：往上頂時越拉越緊（0–1），重量流掉的那一刻突然歸零
    this.w = 0; this.f = 0; this.back = 0; this.rip = false; // 大震動給身體的感覺：w 變重、f 變輕（都是 0–1）、back 快要往下掉了、rip 山正停住的那一撞，手不能離開岩壁
    this.heavy = false; this.light = false; this.pinned = false; this.strike = false; this.water = null; this.trickle = 0; this.level = 0; this.vmode = 0; this.vtop = 200; this.wet = 0; this.tremble = 0; this.brace = 0; this.hint = 0;
    this.nextShiver = 9 + this.r() * 3; this.lastEnd = 0; this.majors = 0; this.seen = {}; this.armed = 0; this.plan = 'h'; this.zones = {}; this.lastMajor = null;
  }
  rnd(a, b) { return a + (b - a) * this.r(); }
  // 現在抓著要花幾倍體力：看手臂實際受多少力（me.pullG，平常是 1）。大震動時抓著穩固的抓點不動，一點都不花
  drain(me) {
    if (this.pinned) { if (!me.moving && me.firm()) return 0; return clamp(Math.pow(Math.abs(me.pullG), me.moving ? 1.5 : 1), .4, 4); } if (this.shiver > .3) return 1.6; return 1;
  }
  start(type) {
    const e = this.ev = { type, t: 0, fired: {} };
    if (type === 'heave') {
      this.zones.heave = 1; // 不管是自己來的還是從選單叫的，下一次都要安靜夠久
      const k = this.sim.opt.amp ?? 1, amp = [.88, 1, .94], q = x => Math.round(x / DT) * DT; let t = q(MT.heave.warn); e.segs = [];
      for (let i = 0; i < 3; i++) { const w = makeWave(amp[i] * k, this.rnd(...C.heave.riseT), this.rnd(...C.heave.fallT)), s = { t0: t, w, lull: this.rnd(1.9, 2.5), amp: amp[i] }; s.end = t + q(w.dur); t = q(s.end + (i < 2 ? s.lull : 0)); e.segs.push(s); }
      e.run = t; e.end = t + MT.heave.after;
    } else { e.run = MT.shiver.warn + MT.shiver.run; e.end = e.run + MT.shiver.after; }
    this.vmode = 0; this.sim.emit('warn', { name: type });
  }
  // 再過 s 秒，體重倍率會是多少（這次大震動的曲線一開始就算好了，直接查表）。落石要先知道幾秒後會經過你
  ahead(s) { const e = this.ev; if (e?.segs) for (const g of e.segs) { const i = Math.round((e.t + s - g.t0) / DT) - 1; if (i >= 0 && i < g.w.a.length) return 1 + g.w.a[i] / C.g; } return 1; }
  once(k, f) { const e = this.ev; if (!e.fired[k]) { e.fired[k] = 1; f(); } }
  tick(dt) {
    this.t += dt; this.a = this.y = 0; this.load = 1; this.phase = null; this.heavy = this.light = this.pinned = this.strike = this.rip = false; this.w = this.f = this.back = this.pull = 0; this.shiver = 0; this.tremble = 0; this.brace = 0; this.hint = Math.max(0, this.hint - dt * .9);
    this.wet = Math.max(0, this.wet - dt / 26);
    const e = this.ev; if (!e) { this.wind = lerp(this.wind, 1, dt * .5); this.vein = lerp(this.vein, 0, dt * .7); this.sky = lerp(this.sky, 0, dt * 3); this.schedule(dt); return; }
    e.t += dt; if (e.type === 'shiver') this.shiverTick(e, dt); else this.heave(e, dt);
    if (e.t >= e.end) { this.sim.emit('calm', { name: e.type }); if (e.type !== 'shiver') { this.lastEnd = this.t - (e.end - e.run); this.majors++; this.seen[e.type] = 1; this.lastMajor = e.type; } this.lastAny = this.t; this.ev = null; this.water = null; this.armed = 0; }
  }
  schedule(dt) {
    const me = this.sim.me, quiet = this.t - this.lastEnd, want = this.sim.map.wants, since = this.t - (this.lastAny ?? -99); if (this.sim.done) return;
    // 同一種再來一次，中間要安靜更久
    const kind = want('heave', me) ? 'heave' : null, id = kind, need = this.zones[id] ? MT.quiet.again : MT.quiet[this.majors ? 'next' : 'first'];
    const go = k => { this.delay = 0; this.start(k); };
    // 每種大動作第一次出現時，盡量等玩家站在安全的地方
    if (since > 6 && quiet > need && kind && (this.seen[kind] || me.foot)) { this.armed += dt; if (!this.delay) this.delay = this.rnd(.8, 3.6); if (this.armed > this.delay) return go(kind); }
    if (quiet > MT.quiet.most && since > 12) return go('heave');
    if (this.t > this.nextShiver) { if (since > 20 && !(quiet > need - 6 && kind && this.t > 20)) { this.start('shiver'); this.nextShiver = this.t + this.rnd(...MT.shiverEvery); } }
  }
  // 大動作共用的前奏：鳥飛走 → 風停 → 岩脈由下往上亮 → 低鳴
  prelude(t, W, dt) {
    this.once('flee', () => this.sim.emit('flee'));
    this.wind = Math.min(this.wind, 1 - smooth((t - .4) / 1.1)); this.hint = smooth((t - .5) / 1); // 最先看到的是：空氣裡的灰停住，身邊的裂縫微微發紅
    if (t > 2) { const q = clamp((t - 2) / (W - 2.6), 0, 1), y = this.sim.me.y; this.vein = Math.max(this.vein, smooth(q * 1.2) * .85); this.front = lerp(y - 22, y + 46, Math.pow(q, 1.25)); }
    if (t > 4.4) this.once('groan', () => this.sim.emit('groan'));
    if (t > 4.6) this.tremble = smooth((t - 4.6) / 3.5) * .8;
  }
  // 每一次抬升之前，山都先「吸一口氣」：岩脈由暗轉亮、碎石開始跳、天空微微往上浮。看到就該抓緊
  gather(left, i) {
    if (left > .9) return; const b = this.brace = smooth((.9 - left) / .75); this.once('B' + i, () => this.sim.emit('brace', { i, dur: .9 }));
    this.vein = lerp(this.vein, 1.25, b); this.tremble = Math.max(this.tremble, b * .9); this.sky = -.05 * Math.sin(Math.PI * b);
  }
  heave(e, dt) {
    const t = e.t, W = MT.heave.warn; this.warnLeft = Math.max(0, W - t);
    if (t < W) { this.prelude(t, W, dt); this.gather(W - t, 0); return; }
    this.vein = 1; this.hint = 1; this.front = this.sim.me.y + 80;
    if (t < e.run) {
      const i = e.segs.findIndex(s => t < s.end + s.lull), s = e.segs[i], w = s.w, u = t - s.t0, A = s.amp; this.seg = i;
      if (u < w.dur) {
        const n = Math.min(w.a.length - 1, Math.max(0, Math.round(u / DT) - 1)), t1 = w.lift, t2 = t1 + w.top, t3 = t2 + w.drop; this.a = w.a[n]; this.y = w.y[n]; this.load = 1 + this.a / C.g; this.sky = this.y / 5.8;
        if (u < t1) { this.phase = 'lift'; this.q = u / t1; this.pull = Math.max(.001, this.q); this.strike = u < C.heave.kickT + .06; this.once('L' + i, () => this.sim.emit('lift', { i, dur: w.lift, amp: A })); }
        else if (u < t2) { this.phase = 'top'; this.q = (u - t1) / w.top; this.once('Z' + i, () => { this.sim.emit('loosen', { i }); this.sim.emit('top', { i, dur: w.top }); }); this.back = smooth((u - t2 + .5) / .4); if (this.back > 0) this.once('K' + i, () => this.sim.emit('sink', { i })); }
        else if (u < t3) { this.phase = 'drop'; this.q = (u - t2) / w.drop; this.once('D' + i, () => this.sim.emit('drop', { i, dur: w.drop })); if (t3 - u <= C.wave.from / C.wave.speed) this.once('W' + i, () => this.sim.emit('wave', { i, amp: A })); }
        else { this.phase = 'catch'; this.q = (u - t3) / w.catch; this.strike = this.rip = u < t3 + .2; this.once('C' + i, () => this.sim.emit('slam', { i, amp: A })); }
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
    this.phase = 'shiver'; this.shiver = env; this.a = .16 * C.g * env * Math.sin(u * 6.6); this.load = 1 + this.a / C.g; this.sky = .09 * env * (.5 - .5 * Math.cos(u * 6.6)); this.tremble = env * .7; this.vein = .42 + .15 * env; return;
  }
  this.sky = lerp(this.sky, 0, dt * 5); this.vein = lerp(this.vein, 0, dt * 1.6); this.wind = lerp(this.wind, 1, dt * 1.2);
};
