// 把山、玩家、病魔放在一起，一步一步往前算。沒有畫面，測試可以直接跑。
import { R } from './rules.js';
import { Land, base, ARENA, TOP } from './land.js';
import { Body } from './body.js';
import { Demon } from './demon.js';
import { clamp, lerp, smooth } from './config.js';
export class Sim {
  constructor() { this.events = []; this.land = new Land(); this.stats = {}; this.waves = []; this.black = []; this.me = new Body(this); this.demon = new Demon(this); this.reset(); }
  reset() { this.t = 0; this.events.length = 0; this.waves = []; this.black = []; Object.assign(this.stats, { call: 0, rise: 0, smash: 0, hits: 0, hit: 0 }); this.land.reset(); this.me.reset(); this.demon.reset(); this.calm = 0; this.done = false; this.home = 0; this.atTop = this.canPull = false; this.doneT = 0; this.liftSt = 0; }
  emit(type, o) { this.events.push({ type, ...o }); }
  step(i) {
    const dt = R.dt, L = this.land, me = this.me, D = this.demon; this.t += dt; L.tick(dt); me.tick(dt, i); D.tick(dt); this.tickWaves(dt); this.tickBlack(dt); this.root(dt, i); if (this.calm) this.finale(dt, i);
  }
  tickWaves(dt) {
    const L = this.land, D = this.demon, q = R.call; for (const w of this.waves) {
      const v = q.speed * dt; w.x += w.ux * v; w.z += w.uz * v; w.left -= v; if (L.wet.at(w.x, w.z) > .45) { w.bite -= v; w.cut = (w.cut || 0) - v; if (w.cut <= 0) { w.cut = .8; L.wet.clean(w.x, w.z, 2.1 + 1.1 * w.k); } }
      const near = Math.hypot(w.x - D.x, w.z - D.z) < D.rad * .8 && !['sleep', 'gone', 'down'].includes(D.st) && !D.air, wall = !w.col && base(w.x + w.ux * .8, w.z + w.uz * .8) - base(w.x, w.z) > 2.2; if (wall) this.emit('wall', { x: w.x, z: w.z });
      if (w.bite <= 0) { w.dead = true; L.bump(w.x, w.z, 3, .7, .12, { down: .5 }); L.wet.clean(w.x, w.z, 2.6 + 1.4 * w.k); if (w.col) this.stand(w.x, w.z, w.k > .55 ? .6 : .4); this.emit('stuck', { x: w.x, z: w.z, y: L.y(w.x, w.z) }); }
      else if (w.left <= 0 || near || wall) { w.dead = true; this.burst(w.x, w.z, w.k, w.p); }
      if (w.dead) { w.b.end = w.b.t || .001; w.b.vx = w.b.vz = 0; }
    } this.waves = this.waves.filter(w => !w.dead);
  }
  // 山在這裡猛然隆起
  burst(x, z, k, p) { this.stand(x, z, k > .55 ? 1 : .5); const L = this.land, q = R.call, r = lerp(...q.R, k) * (1 + (p - 1) * .6), h = lerp(...q.H, k) * p; L.bump(x, z, r, h, q.T, { down: 1.3 + .6 * k }); L.wet.clean(x, z, r * .75); this.emit('burst', { x, z, y: L.y(x, z), k, r, h }); const D = this.demon; if (Math.hypot(D.x - x, D.z - z) < r * .7 + D.rad * .5) D.hit(k, x - (D.x - x) * .2, z - (D.z - z) * .2, 'wave'); }
  // 沉下去的石柱：頂端的黑水沖掉了，就自己站回來
  stand(x, z, hp) { const L = this.land; for (const c of L.cols) if (!c.on && Math.hypot(c.x - x, c.z - z) < c.r + 1.6) { c.hp -= hp; if (c.hp <= 0) { c.on = true; L.wet.clean(c.x, c.z, c.r * 2.2); this.emit('stand', { x: c.x, z: c.z, y: L.y(c.x, c.z), T: c.T, r: c.r }); } else this.emit('stir', { x: c.x, z: c.z }); } }
  // 從空中拍下來的震波。越高越重
  smash(x, z, fall) { const L = this.land, k = clamp((fall - 2) / 13, .1, 1.15), V = L.vent; this.stand(x, z, 1); if (!V.on && Math.hypot(V.x - x, V.z - z) < V.r + 2) { if (k > .2) { V.on = true; L.wet.clean(V.x, V.z, V.r * 2.6); this.emit('vent', { x: V.x, z: V.z, y: L.y(V.x, V.z) }); } } const p = this.me.power, far = (7 + 8 * k) * p; L.ring(x, z, far, (1 + 1.5 * k) * p, { v: 22 }); L.bump(x, z, 4, -.55, .05, { down: .5 }); L.wet.clean(x, z, (4 + 4.5 * k) * p); this.emit('smash', { x, z, y: L.y(x, z), k, far }); this.stats.smash++; const D = this.demon, d = Math.hypot(D.x - x, D.z - z); if (d < 4.5 + 4 * k + D.rad * .5) D.hit(k * (d < 5 ? 1 : .75), x, z); }
  // 病魔拍地的黑浪：貼著地面，跳起來就躲得過
  tickBlack(dt) { const me = this.me, L = this.land; for (const q of this.black) { q.s += q.v * dt; const d = Math.hypot(me.x - q.x, me.z - q.z); if (!q.hit && Math.abs(d - q.s) < .7) { if (me.y - L.y(me.x, me.z) < .7 && me.y < this.demon.y + 6 && !me.dive) { q.hit = true; me.knock(q.x, q.z, 10, 6); } } q.dead = q.s > q.far; } this.black = this.black.filter(q => !q.dead); }
  // 拔病根：病魔翻倒時靠近，按住 E
  root(dt, i) { const D = this.demon, me = this.me; this.canPull = D.open && Math.hypot(me.x - D.x, me.z - D.z) < R.demon.reach && me.ground; if (this.canPull && i.act) { if (!D.pull) this.emit('grab'); D.pull += dt / R.demon.pull; me.pull = D.pull; if (D.pull >= 1) { me.pull = 0; D.pulled(); } } else { D.pull = Math.max(0, D.pull - dt * 3); me.pull = 0; } }
  healed() { this.calm = .001; this.black = []; this.demon.globs = []; }
  // 治好了：山把你托到山頂
  finale(dt, i) {
    this.calm += dt; const L = this.land, F = L.lift, me = this.me; L.life = Math.min(.55, L.life + dt * .08); if (this.calm < 4) { L.wet.fade(1 - dt * 1.4); }
    if (this.home) { this.home += dt; return; }
    const A = ARENA, on = Math.hypot(me.x - A.x, me.z - (A.z - 2)) < 14 && me.ground, off = Math.hypot(me.x - F.x, me.z - F.z), H = base(TOP.x, TOP.z + 10) + 1.5;
    if (this.liftSt === 0) { if (this.calm > 4 && on && base(me.x, me.z) < H - 12) { F.x = me.x; F.z = Math.min(me.z, A.z + 2); F.x = clamp(F.x, A.x - 10, A.x + 10); this.liftSt = 1; this.lt = 0; this.h0 = base(F.x, F.z); this.emit('lift'); } }
    else if (this.liftSt === 1) { this.lt += dt; if (off > F.r * .95 && F.h < 2) { this.liftSt = 3; } F.h = (H - this.h0) * smooth(this.lt / 8.5); if (this.lt > 8.5) { this.liftSt = 2; this.emit('lifted'); } if (me.ground && off > F.r * 1.2) this.liftSt = 3; }
    else if (this.liftSt === 2) { if (me.ground && off > F.r * 1.3 && base(me.x, me.z) < H - 8) this.liftSt = 3; }
    else { F.h = Math.max(0, F.h - dt * 9); if (F.h === 0) this.liftSt = 0; }
    this.atTop = Math.hypot(me.x - TOP.x, me.z - TOP.z) < 3.4 && me.ground && me.y > H - 6; if (this.atTop && i.act && !this.home) { this.home = .001; this.done = true; this.doneT = this.t; this.emit('home', { x: TOP.x, z: TOP.z }); }
  }
}
