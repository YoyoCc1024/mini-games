// 病魔「濕」。玩家碰不到牠；只有山動起來打得到。牠站過的地方都變成黑水，山在那裡聽不見。
// 打法：清掉黑水或蓄滿力衝進去 → 山把牠頂翻 → 病根露出來 → 親手拔掉。三條都拔掉，牠就散了。
import { R } from './rules.js';
import { clamp, lerp, smooth, rng } from './config.js';
import { ARENA } from './land.js';
const D = R.demon;
export class Demon {
  constructor(sim) { this.sim = sim; this.reset(); }
  reset() { Object.assign(this, { x: ARENA.x, z: ARENA.z - 7, y: 0, vx: 0, vz: 0, vy: 0, roots: 3, st: 'sleep', t: 0, face: 0, poise: D.poise[0], air: false, next: 2.5, paintT: 0, rear: 0, flip: 0, sink: 0, hurt: 0, globs: [], pull: 0, flat: 0, up: 0, last: '', seen: 0 }); this.r = rng(5); const L = this.sim.land; L.wet.paint(this.x, this.z, 11); L.wet.paint(ARENA.x - 9, ARENA.z + 4, 5); L.wet.paint(ARENA.x + 10, ARENA.z + 1, 5); }
  get stage() { return 3 - this.roots; }
  get s() { return [1, .88, .76, .5][this.stage]; } // 每拔一條就小一圈
  get rad() { return 3.1 * this.s; }
  get full() { return D.poise[Math.min(2, this.stage)]; }
  // 拔過一條病根後，牠會在身前豎起黑水擋住地上來的浪；出手的時候擋不了，從空中拍也擋不了
  get guard() { return this.stage >= 1 && ['roam', 'reel'].includes(this.st); }
  get open() { return this.st === 'down'; }
  set(st) { this.st = st; this.t = 0; }
  say(k, o = {}) { this.sim.emit('demon', { k, x: this.x, y: this.y, z: this.z, ...o }); }
  tick(dt) {
    const L = this.sim.land, me = this.sim.me, dx = me.x - this.x, dz = me.z - this.z, d = Math.hypot(dx, dz), S = this.stage; this.t += dt; this.hurt = Math.max(0, this.hurt - dt * 2); this.tickGlobs(dt);
    const ease = (k, v, r) => { this[k] += (v - this[k]) * (1 - Math.exp(-r * dt)); }; ease('rear', this.st === 'rear' ? 1 : 0, this.st === 'rear' ? 5 : 16); ease('flip', this.st === 'down' || this.st === 'thrown' ? 1 : 0, 5); ease('sink', ['burrow', 'sleep', 'flee'].includes(this.st) ? 1 : 0, 6); ease('up', this.st === 'spout' ? 1 : 0, 8);
    if (this.st === 'gone') return;
    if (this.st === 'sleep') { this.y = L.y(this.x, this.z); if (d < 24 && me.z < ARENA.z + 25 && me.y > this.y - 6) { this.set('wake'); this.say('wake'); } return; }
    if (this.air) { this.vy -= R.g * .8 * dt; this.y += this.vy * dt; this.x += this.vx * dt; this.z += this.vz * dt; this.pen(); const g = L.y(this.x, this.z); if (this.vy < 0 && this.y <= g) { this.y = g; this.air = false; this.vx = this.vz = 0; this.set('down'); L.ring(this.x, this.z, 9, .45); this.say('fall'); } return; }
    const g = L.y(this.x, this.z), gv = (g - this.y) / dt; this.y = g; if (this.st !== 'down') this.poise = Math.min(this.full, this.poise + D.regen * dt);
    const turn = r => { const w = Math.atan2(dx, -dz); let a = w - this.face; a = Math.atan2(Math.sin(a), Math.cos(a)); this.face += a * (1 - Math.exp(-r * dt)); };
    const ooze = r => { this.paintT -= dt; if (this.paintT <= 0) { this.paintT = .25; L.wet.paint(this.x, this.z, r); } };
    if (this.st === 'wake') { turn(3); if (this.t > 2) this.set('roam'); }
    else if (this.st === 'roam') {
      turn(3); const sp = D.speed * (1 + S * .28), go = d > 5 ? 1 : 0; this.vx = lerp(this.vx, dx / d * sp * go, 1 - Math.exp(-3 * dt)); this.vz = lerp(this.vz, dz / d * sp * go, 1 - Math.exp(-3 * dt)); this.x += this.vx * dt; this.z += this.vz * dt; this.pen(); ooze(D.wet[Math.min(2, S)] * .9);
      if (me.z > ARENA.z + 26 || me.y < this.y - 8) { this.next = Math.max(this.next, 1.5); } else if ((this.next -= dt) <= 0) this.choose(d, me);
    }
    else if (this.st === 'rear') { turn(this.t < .8 ? 4 : 0); if (this.t > D.rear) { this.set('slam'); this.sim.black.push({ x: this.x, z: this.z, s: 1.5, far: D.ring + S * 2, v: 13 + S * 1.5, hit: false, q: L.ring(this.x, this.z, D.ring + S * 2, 1.15, { v: 13 + S * 1.5, s: 1.5 }) }); L.wet.paint(this.x, this.z, D.wet[Math.min(2, S)] + 1.6); this.say('slam'); } }
    else if (this.st === 'slam') { if (this.t > .9) this.rest(1.4 - S * .2); }
    else if (this.st === 'spit') { turn(6); const n = Math.floor((this.t - .55) / .28); if (n >= 0 && n > (this.n ?? -1) && n < 3 + S) { this.n = n; const a = this.r() * 6.28, q = n ? 2 + this.r() * 3 : 0, T = 1.15 + d * .02, tx = me.x + me.vx * T * .6 + Math.cos(a) * q, tz = me.z + me.vz * T * .6 + Math.sin(a) * q, y = this.y + 5 * this.s; this.globs.push({ x: this.x, y, z: this.z, vx: (tx - this.x) / T, vz: (tz - this.z) / T, vy: (L.y(tx, tz) - y) / T + 7 * T, g: 14 }); this.say('spit'); } if (this.t > 2) { this.n = -1; this.rest(1.6); } }
    else if (this.st === 'spout') { turn(4); if (this.t > .75 && !this.done) { this.done = true; this.say('spout'); if (Math.hypot(me.x - this.x, me.z - this.z) < 5.2 && me.y < this.y + 15 && !me.ground) { me.knock(this.x, this.z, 13, 5); } L.wet.paint(this.x, this.z, D.wet[Math.min(2, S)] + 1); } if (this.t > 1.5) { this.done = false; this.rest(1.2); } }
    else if (this.st === 'burrow') { // 沉進地裡，游到玩家腳下再冒出來
      const f = this.t < 1.9 ? 7.5 + S : 0; this.x += dx / (d || 1) * Math.min(f * dt, d); this.z += dz / (d || 1) * Math.min(f * dt, d); this.pen(); ooze(2.6); if (this.t > 2.55) { this.set('slam'); L.bump(this.x, this.z, 4.6, 2, .16, { down: .6 }); if (d < 4 && me.y - L.y(me.x, me.z) < 2) me.knock(this.x, this.z, 9, 11); L.wet.paint(this.x, this.z, 5); this.say('burst'); } }
    else if (this.st === 'flee') { // 病根被拔掉：沉進地裡，逃到肩膀的另一邊
      const a = Math.atan2(ARENA.z - me.z, ARENA.x - me.x), tx = ARENA.x + Math.cos(a) * 11, tz = ARENA.z + Math.sin(a) * 11, l = Math.hypot(tx - this.x, tz - this.z) || 1; if (l > .5) { this.x += (tx - this.x) / l * 9 * dt; this.z += (tz - this.z) / l * 9 * dt; } ooze(3); if (this.t > 2.6) { L.wet.paint(this.x, this.z, D.wet[Math.min(2, S)] + 1); this.say('burst'); this.rest(.8); } }
    else if (this.st === 'reel') { if (this.t > .8) this.rest(.8); }
    else if (this.st === 'down') { // 翻倒了，病根露在外面
      if (!this.pull && this.t > D.down) { this.poise = this.full * .7; this.rest(1); this.say('up'); }
    }
  }
  pen() { const a = this.x - ARENA.x, b = this.z - ARENA.z, l = Math.hypot(a, b), m = 15; if (l > m) { this.x = ARENA.x + a / l * m; this.z = ARENA.z + b / l * m; } }
  rest(t) { this.next = t; this.set('roam'); }
  choose(d, me) {
    const S = this.stage, high = !me.ground && me.y > this.y + 3; let k;
    if (high && d < 9 && this.last !== 'spout') k = 'spout'; else if (S >= 1 && d > 8 && this.last !== 'spit') k = 'spit'; else if (S >= 2 && this.last !== 'burrow') k = 'burrow'; else if (d < 15) k = 'rear'; else { this.next = .5; return; }
    this.last = k; this.set(k); this.say(k + '0');
  }
  tickGlobs(dt) { const L = this.sim.land, me = this.sim.me; for (const q of this.globs) { q.vy -= q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; if (q.y < L.y(q.x, q.z)) { q.dead = true; L.wet.paint(q.x, q.z, 3.2); this.sim.emit('splat', { x: q.x, y: q.y, z: q.z }); if (Math.hypot(me.x - q.x, me.z - q.z) < 2 && me.y - q.y < 2) me.knock(q.x, q.z, 7, 5); } } this.globs = this.globs.filter(q => !q.dead); }
  // 山打到牠。k：多重（0～1 以上）。(x,z)：從哪裡頂上來
  hit(k, x, z, how) {
    if (['sleep', 'gone', 'thrown', 'down', 'wake', 'flee'].includes(this.st) || this.st === 'burrow' && this.t < 2) return false; const p = this.sim.me.power, block = how === 'wave' && this.guard, dmg = (block ? .35 : 1) * (k > .8 ? 102 : 34 + 66 * k) * (this.st === 'rear' ? 1.5 : 1) * p; this.poise -= dmg; this.hurt = 1; const a = this.x - x, b = this.z - z, l = Math.hypot(a, b) || 1; this.sim.stats.hits++;
    if (this.poise <= 0) { this.poise = this.full; this.air = true; this.vy = 11.5 + 3 * Math.min(1.4, k); this.vx = a / l * 3.2; this.vz = b / l * 3.2; this.set('thrown'); this.say('thrown'); this.sim.land.wet.clean(this.x, this.z, 6.5); }
    else { this.x += a / l * .8; this.z += b / l * .8; this.pen(); if (this.st !== 'spout') this.set('reel'); this.say(block ? 'guard' : 'reel', { k: this.poise / this.full }); }
    return true;
  }
  pulled() {
    this.roots--; this.pull = 0; const L = this.sim.land; this.sim.me.power = 1 + R.gain * this.stage; L.wet.clean(this.x, this.z, 13); L.ring(this.x, this.z, 26, 1.5, { v: 20 }); this.poise = this.full;
    if (this.roots <= 0) { this.set('gone'); this.say('gone'); this.sim.healed(); } else { this.set('flee'); this.say('pulled', { left: this.roots }); }
  }
}
