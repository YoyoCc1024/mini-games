// 玩家的身體。輸入：{mx,my 移動, yaw,pitch 視線, grip 抓, jump 跳}。沒有任何畫面或亂數。
import { CFG as C, N, T, clamp, lerp, smooth } from './config.js';
import { gripPoint } from './build.js';
import { W, SH, inShaft, band } from './water.js';

const hand = side => ({ side, on: false, kind: 'bare', hold: null, x: 0, y: 0, z: 0, n: 0, age: 0, slid: 0, reach: null, load: 0 });

export class Climber {
  constructor(sim, wall) { this.sim = sim; this.wall = wall; this.sp = wall.space; this.reset(); }
  reset() {
    const s = this.wall.spawn;
    Object.assign(this, {
      mode: 'walk', x: s.x, y: s.y + C.eye, z: s.z, vx: 0, vy: 0, vz: 0, yaw: s.yaw, pitch: s.pitch,
      n: 0, bx: 0, by: 0, bc: 0, face: 0, lean: 0, h: [hand(-1), hand(1)], stam: 100, inj: 0, rest: 0, stun: 0, tr: null,
      airT: 0, peak: s.y, jumped: false, noGrab: 0, gripWas: false, jumpWas: false, fresh: false, foot: true, ground: true,
      loose: new Map(), cause: null, sag: 0, sagV: 0, sway: 0, swayV: 0, hang: 0, hangV: 0, press: null, spent: false, moving: false, wish: [0, 0], aim: null, lastSafe: { x: s.x, y: s.y, z: s.z }, climbT: 0, pullK: 1, lookOff: 0, soak: 0, wetIn: false, dr: null, latch: false, limT: 0, limH: -1, sl: null, ripped: false, risen: false, daze: 0, lost: 0, surge: 0, surgeD: [0, 0], effT: 0, lightOn: false, keyWas: false,
    });
  }
  get max() { return 100 - this.inj; }
  emit(type, o) { this.sim.emit(type, o); }
  look() { const cp = Math.cos(this.pitch); return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp]; }
  spend(v) { this.stam = Math.max(0, this.stam - v); this.rest = 0; }
  // 至少有一隻手抓在穩固的抓點上
  firm() { return this.h.some(h => h.on && (h.kind === 'solid' || h.kind === 'edge')); }

  tick(dt, inp) {
    const M = this.sim.mt;
    this.yaw = inp.yaw; this.pitch = inp.pitch;
    const jump = inp.jump && !this.jumpWas; this.jumpWas = inp.jump;
    this.fresh = inp.grip && !this.gripWas; this.gripWas = inp.grip; if (!inp.grip || this.mode === 'air') this.latch = false;
    this.noGrab = Math.max(0, this.noGrab - dt);
    this.rest += dt;
    // 鬆動的石頭沒人碰就慢慢擺回原位
    for (const [h, L] of this.loose) {
      if (!L.held || L.gone) { L.cool -= dt; if (L.cool <= 0) { L.t -= dt * 1.1; if (L.t <= 0) this.loose.delete(h); } }
      L.held = false;
    }
    this.water(dt, inp, M);
    this['m_' + this.mode](dt, inp, jump, M);
    // 站穩時恢復
    if (this.foot && this.rest > C.regenDelay) {
      this.stam = Math.min(this.max, this.stam + C.regen * dt);
      if (this.stam >= this.max - .01) this.inj = Math.max(0, this.inj - C.healPerS * dt);
    }
    this.stam = Math.min(this.stam, this.max);
    if (this.spent && this.stam > 14) this.spent = false;
    if (this.foot && this.mode === 'walk' && this.ground) { this.lastSafe.x = this.x; this.lastSafe.y = this.y - C.eye; this.lastSafe.z = this.z; }
    this.sagTick(dt, M);
    if (this.y < -30) this.respawn();
  }
  respawn() { const s = this.lastSafe; this.x = s.x; this.y = s.y + C.eye; this.z = s.z; this.vx = this.vy = this.vz = 0; this.mode = 'walk'; this.emit('respawn'); }
  // 身體的彈簧，不影響判定。sag 是自己的動作（換手、接住）；hang 是山給的重量，拉著肩膀和手臂。鏡頭怎麼跟著山動在 view/feel.js
  sagTick(dt, M) {
    const L = M.load, goal = this.mode === 'climb' && !this.moving ? .02 : 0, gh = this.mode === 'climb' ? (L - 1) * (L > 1 ? .2 : .13) : 0;
    this.sagV += ((goal - this.sag) * 190 - this.sagV * 17) * dt; this.sag += this.sagV * dt; this.sag = clamp(this.sag, -.3, .42);
    this.hangV += ((gh - this.hang) * 190 - this.hangV * 17) * dt; this.hang += this.hangV * dt; this.hang = clamp(this.hang, -.3, .42);
    this.swayV += (-this.sway * 60 - this.swayV * 7) * dt; this.sway += this.swayV * dt;
  }

  /* ---------- 水 ---------- */
  water(dt, inp, M) {
    if (this.mode === 'ride' || this.mode === 'float' || this.tr?.kind === 'mantle') return;
    if (M.deep(this.x, this.y - C.eye, this.z) > .85) { for (const h of this.h) { h.on = false; h.reach = null; } this.tr = null; this.mode = 'float'; this.vx *= .4; this.vz *= .4; this.outT = 0; this.cause = null; this.jumped = false; this.foot = this.ground = false; this.emit('float'); return; }
    const by = this.y - .5, hit = M.inWater(this.x, by, this.z) || M.inWater(this.x, by, this.z - .2);
    if (hit && !this.wetIn) this.emit('douse', {}); this.wetIn = hit;
    if (!hit) { this.soak = Math.max(0, this.soak - dt * .8); return; }
    this.soak += dt; const firm = this.mode === 'climb' && this.h.some(h => h.on && (h.kind === 'solid' || h.kind === 'edge'));
    this.stam = Math.max(0, this.stam - C.waterDrain * dt); this.rest = 0;
    if (this.mode === 'air') { this.vy -= 9 * dt; if (this.soak > .35) this.sweep(M); return; }
    if (this.mode === 'climb') { if (this.bodyFree(this.bx, this.by - .3 * dt, this.bz) && !this.foot) this.by -= .3 * dt; this.sagV += 3 * dt; }
    if (this.stam <= 0 || this.soak > (firm ? 3 : this.mode === 'climb' ? 1.7 : 4)) this.sweep(M);
  }
  // 撐不住了：順著水被帶到下面有遮蔽的平台
  sweep(M) {
    for (const h of this.h) { h.on = false; h.reach = null; } this.tr = null; this.foot = this.ground = false;
    const hi = this.y > W.eaveY + .5; this.ride = { t: 0, y0: this.y, x0: this.x, z0: this.z, hi, x1: clamp(this.x, 2.6, 6.4) };
    if (!hi && this.y < W.shelfY - .5) { this.mode = 'air'; this.vx = 0; this.vz = this.y < 4 ? 4.5 : 1.5; this.vy = Math.min(this.vy, -3); this.peak = this.y; this.jumped = false; this.noGrab = .8; this.cause = 'water'; return; }
    this.mode = 'ride'; this.emit('swept', {});
  }
  m_ride(dt) {
    const r = this.ride; r.t += dt; const end = W.shelfY + C.eye, t1 = r.hi ? Math.max(.25, (r.y0 - (W.eaveY + 1)) / 13) : 0, t = r.t; this.foot = this.ground = false; this.rest = 0;
    if (t < t1) { const q = t / t1; this.y = lerp(r.y0, W.eaveY + 1, q); this.z = lerp(r.z0, -.2, smooth(q)); this.x = lerp(r.x0, r.x1, q); return; }
    const u = t - t1, z0 = r.hi ? -.2 : r.z0, y0 = r.hi ? W.eaveY + 1 : r.y0;
    if (r.hi && u < .45) { const q = u / .45; this.z = lerp(z0, 3, q); this.y = y0 - q * q * .5; return; }
    const v = u - (r.hi ? .45 : 0), y1 = r.hi ? y0 - .5 : y0, d = r.hi ? .62 : .3, q = Math.min(1, v / d);
    this.z = lerp(r.hi ? 3 : z0, 1.35, smooth(q)); this.y = lerp(y1, end, q * q); if (q < 1) return;
    this.x = clamp(this.x, 1.3, 7.7); this.y = end + 1e-4; this.vx = this.vy = this.vz = 0; this.ground = this.foot = true; const hurt = r.hi ? clamp(10 + (r.y0 - 38) * .8, 10, C.hurtMax) : 6; this.inj = Math.min(C.injMax, this.inj + hurt); this.stam = Math.min(this.stam, this.max * .4); this.stun = .85; this.mode = 'stun'; this.soak = 0; this.cause = null;
    this.emit('hurt', { fall: r.y0 - end, hurt, cause: 'water' }); this.sim.stats.falls++; this.sim.stats.fallM += r.y0 - end;
  }
  // 豎井裡的水把人托上去
  m_float(dt, inp, jump, M) {
    const L = M.level, feet = this.y - C.eye; this.foot = this.ground = false; this.rest = 1; this.stam = Math.min(this.max, this.stam + 12 * dt);
    const want = L + .3 - this.y, vy = clamp(want * 3.2, -2.6, 3.1); this.vy = lerp(this.vy, vy, 1 - Math.exp(-5 * dt));
    const [wx, wz] = this.wishDir(inp), out = L > SH.out - .1, k = 1 - Math.exp(-3 * dt); this.vx = lerp(this.vx, wx * 1.3 + (out ? .7 : 0), k); this.vz = lerp(this.vz, wz * 1.3, k);
    this.move(dt); this.peak = this.y; const stuck = out && this.x > SH.x1 - .3 && wx * 1.3 + .7 > .1; this.outT = stuck ? this.outT + dt : 0;
    if (this.outT > (inp.mx || inp.my ? .15 : .8)) { const r = this.sp.ray(this.x + .7, this.y + .3, this.z, 0, -1, 0, 2.4); if (r && !r.inside) { const fy = this.y + .3 - r.t; if (fy > feet && fy < this.y + .1) { this.mode = 'climb'; this.n = 2; this.tr = { kind: 'mantle', t: 0, dur: .75, x0: this.x, y0: this.y, z0: this.z, x1: this.x + .72, y1: fy + C.eye, z1: this.z, fy }; this.emit('mantle', { y: fy }); return; } } }
    if (!inShaft(this.x, this.z, .1) || L - feet < .7) { this.mode = 'air'; this.airT = 0; this.jumped = false; this.peak = this.y; this.noGrab = 0; }
  }

  /* ---------- 走路和空中 ---------- */
  box() { const f = this.y - C.eye; return { x0: this.x - C.halfW, x1: this.x + C.halfW, y0: f, y1: f + C.tall, z0: this.z - C.halfW, z1: this.z + C.halfW }; }
  move(dt) {
    // 岩壁是弧形的：在畫面裡走一步直線，換回岩壁座標。每一步都換到剛好，走再遠也不會偏離準心
    const c = this.box(), r0 = Math.max(8, C.R - this.z), s = this.vx * dt, q = r0 - this.vz * dt, a = Math.atan2(s, q), ca = Math.cos(a), sa = Math.sin(a), u = this.vx, w = this.vz;
    this.vx = u * ca + w * sa; this.vz = w * ca - u * sa; this.press = null;
    let r = this.sp.slide(c, 'x', C.R * a); if (r) { this.vx = 0; this.press = 'x'; }
    r = this.sp.slide(c, 'z', r0 - Math.hypot(s, q)); if (r) { this.vz = 0; this.press = 'z'; }
    const vy = this.vy, hy = this.sp.slide(c, 'y', this.vy * dt); let land = null;
    if (hy) { if (vy < 0) land = hy; this.vy = 0; }
    this.x = (c.x0 + c.x1) / 2; this.z = (c.z0 + c.z1) / 2; this.y = c.y0 + C.eye;
    return land;
  }
  wishDir(inp) {
    const s = Math.sin(this.yaw), k = Math.cos(this.yaw); let l = Math.hypot(inp.mx, inp.my); l = l > 1 ? 1 / l : 1;
    return [(k * inp.mx + s * inp.my) * l, (s * inp.mx - k * inp.my) * l];
  }
  m_walk(dt, inp, jump, M) {
    this.foot = true; let [wx, wz] = this.wishDir(inp); const sp = C.walk * (this.stagger > 0 ? .25 : this.wetIn ? .42 : M.heavy ? .5 : 1), k = Math.min(1, C.walkAccel * dt / sp);
    // 正面頂著岩壁時就停在那裡，不順著牆滑開，準心才會留在原本對準的地方。斜斜擦著牆走還是滑得過去
    if (this.press) { const z = this.press === 'z', into = Math.abs(z ? wz : wx), along = Math.abs(z ? wx : wz), k = smooth((Math.atan2(along, into) - .7) / .26); if (z) { wx *= k; this.vx *= k; } else { wz *= k; this.vz *= k; } }
    this.vx = lerp(this.vx, wx * sp, k * 2.2); this.vz = lerp(this.vz, wz * sp, k * 2.2);
    if (jump && !this.wetIn) return this.hop(M);
    if (inp.grip && !this.latch && !this.spent && !this.noGrab && this.tryAttach(inp, false)) return;
    if (M.strike && !this.struck) { this.struck = true; this.vx *= .2; this.vz *= .2; this.stagger = .5; this.emit('stagger', { load: M.load }); } if (!M.strike) this.struck = false;
    this.stagger = Math.max(0, (this.stagger || 0) - dt);
    this.brink(dt);
    this.vy = -2; let land = this.move(dt); if (land?.slope) { land = null; this.vz = Math.max(this.vz, 2.4); }
    if (!land) { this.mode = 'air'; this.airT = 0; this.vy = 0; this.jumped = false; this.late = true; this.peak = this.y; this.ground = false; this.noGrab = 0; }
    else { this.ground = true; this.vy = 0; }
  }
  hop(M) { this.vy = C.push * M.push * .96; this.mode = 'air'; this.airT = 0; this.jumped = true; this.late = false; this.dr = null; this.foot = this.ground = false; this.peak = this.jumpY = this.y; this.jumpLift = M.phase; this.noGrab = .16; this.spend(4); this.emit('jump', { from: 'ground', load: M.load, lift: M.phase }); }
  // 走到平台邊緣會先停一下，再推半秒才會踩空：後退著抬頭看路線時，不會莫名其妙掉下去
  brink(dt) {
    const f = this.y - C.eye, on = (x, z) => !!this.sp.ray(x, f + .3, z, 0, -1, 0, 1.35); let push = false;
    const sp = Math.hypot(this.vx, this.vz), ahead = sp > .3 && (this.vx * Math.sin(this.yaw) - this.vz * Math.cos(this.yaw)) / sp > .75 && this.pitch < .5; // 往前走、看得到邊緣，就不擋
    if (!ahead && on(this.x, this.z) && !(this.edgeT > .5)) {
      if (Math.abs(this.vx) > .05 && !on(this.x + Math.sign(this.vx) * .05 + this.vx * dt * 2, this.z)) { this.vx = 0; push = true; }
      if (Math.abs(this.vz) > .05 && !on(this.x, this.z + Math.sign(this.vz) * .05 + this.vz * dt * 2)) { this.vz = 0; push = true; }
    }
    this.edgeT = push || this.edgeT > .5 && Math.hypot(this.vx, this.vz) > .3 ? (this.edgeT || 0) + dt : Math.max(0, Math.min(.5, this.edgeT || 0) - dt * 2);
  }
  m_air(dt, inp, jump, M) {
    this.foot = this.ground = false; this.airT += dt;
    if (jump && this.late && this.airT < .16 && this.vy > -2.2) { this.late = false; return this.hop(M); } // 剛離開邊緣的一瞬間還跳得起來
    if (this.airT > .16) this.late = false;
    const [wx, wz] = this.wishDir(inp), a = this.dr?.b && !this.jumped ? 0 : C.airAccel * dt;
    const steer = (v, w) => Math.abs(w) < .05 ? v : clamp(v + w * a, Math.min(v, -C.airMax), Math.max(v, C.airMax));
    this.vx = steer(this.vx, wx); this.vz = steer(this.vz, wz);
    // 抓著鍵飛出去時，身體會往你看著的抓點靠過去。只管水平方向，不會讓你跳得更高
    if (inp.grip && this.aim && this.jumped) { const A = this.aim, k = N[A.hold ? A.hold.n : 0], dx = A.x + k[0] * .55 - this.x, dz = A.z + k[2] * .55 - this.z; this.vx += clamp(clamp(dx * 2.4, -C.airMax, C.airMax) - this.vx, -a * 1.5, a * 1.5); if (A.hold && dz < 1.6) this.vz += clamp(clamp(dz * 2.4, -C.airMax, C.airMax) - this.vz, -a * 1.5, a * 1.5); }
    // 往上飛的時候會避開頭上的岩簷，不會自己鑽到底下撞頭
    if (this.jumped && this.vy > 0) {
      const up = (x, z) => { const q = this.sp.ray(x, this.y + .1, z, 0, 1, 0, 3.4); return !!q; };
      if (!up(this.x, this.z)) { for (const [ax, v] of [['x', this.vx], ['z', this.vz]]) if (Math.abs(v) > .05) { const s = Math.sign(v), f = s * (C.halfW + .03) + v * .12; if (up(this.x + (ax === 'x' ? f : 0), this.z + (ax === 'z' ? f : 0))) this['v' + ax] = 0; } }
    }
    this.vy = Math.max(-24, this.vy - C.g * M.load * dt);
    if (this.vy < -1.5) this.drift(dt, wx, wz);
    if (this.y > this.peak) this.peak = this.y;
    const land = this.move(dt);
    if (inp.grip && !this.noGrab && !this.spent && this.tryAttach(inp, true)) return;
    if (land?.slope) { this.vz = Math.max(this.vz, 2.4); this.vy = Math.min(this.vy, -.6); return; } // 斜的斷面站不住，往外滑出去
    if (land) this.landed(M);
  }
  // 往下掉時，身體會偏向來得及搆到的那一層平台，不會從邊上擦過去一路掉到山腳
  drift(dt, wx = 0, wz = 0) {
    const feet = this.y - C.eye, D = this.dr || (this.dr = { n: 0, b: null });
    const time = y => { const v = Math.max(0, -this.vy); return (Math.sqrt(v * v + 2 * C.g * Math.max(.02, feet - y)) - v) / C.g; };
    if (D.b && feet < D.b.y + .03) D.b = null;
    if (!D.b && (D.n -= dt) <= 0) {
      const f = (dx, dz) => { const r = this.sp.ray(this.x + dx, feet + .1, this.z + dz, 0, -1, 0, 80); return r && !r.inside && !r.b.slope ? feet + .1 - r.t : -99; }, f0 = Math.max(f(0, 0), f(0, -.2)); let bs = 1e9; D.n = .06;
      for (const dz of [0, -.45, -.9, -1.4, -1.9, -2.4, -3]) for (const dx of [0, -.55, .55, -1.1, 1.1]) {
        if (!dx && !dz) continue; const q = f(dx, dz ? dz - .2 : 0), s = Math.hypot(dx, dz); if (q < f0 + 2 + s * 2) continue;
        const t = time(q); if (s > (t < .4 ? 4.5 * t * t : .72 + 3.4 * (t - .4))) continue; // 來不及就不勉強
        // 有按方向時，優先往那邊的平台
        const sc = s - q * .2 - (wx * dx + wz * dz) / s * .7; if (sc < bs) { bs = sc; D.b = { x: this.x + dx * 1.3, z: this.z + dz + (dz ? -.2 : 0), y: q }; }
      }
    }
    const b = D.b; if (!b) return; const left = Math.max(.1, time(b.y) * .8), a = 9.5 * dt;
    this.vx += clamp(clamp((b.x - this.x) / left, -3.8, 3.8) - this.vx, -a, a); this.vz += clamp(clamp((b.z - this.z) / left, -3.8, 3.8) - this.vz, -a, a);
  }
  landed(M) {
    this.dr = null; const fall = this.peak - this.y; this.mode = 'walk'; this.ground = this.foot = true; this.vy = 0;
    if (fall > C.safeFall) {
      const hurt = clamp((fall - C.safeFall) * C.hurtPerM, 3, C.hurtMax); this.inj = Math.min(C.injMax, this.inj + hurt); this.stam = Math.min(this.stam, this.max * .5);
      this.stun = clamp(.45 + fall * .05, .5, 1.1); this.mode = 'stun'; this.vx = this.vz = 0; this.rest = 0;
      this.emit('hurt', { fall, hurt, cause: this.cause || 'drop' }); this.sim.stats.falls++; this.sim.stats.fallM += fall;
    } else this.emit('land', { fall });
    this.cause = null; this.jumped = false;
  }
  m_stun(dt, inp, jump, M) { this.stun -= dt; this.foot = true; this.vy = -2; this.move(dt); if (this.stun <= 0) this.mode = 'walk'; }

  /* ---------- 找手可以放的地方 ---------- */
  // 從身體往岩面打一條線：回傳岩面在法線方向的座標
  probe(n, x, y, z, out = .3, max = 1.5) {
    const k = N[n], r = this.sp.ray(x + k[0] * out, y, z + k[2] * out, -k[0], 0, -k[2], out + max);
    if (!r) return null; if (r.inside) return { in: true };
    if (r.n[0] !== k[0] || r.n[2] !== k[2]) return null;
    return { c: x * k[0] + z * k[2] + out - r.t, b: r.b };
  }
  // 某一隻手，想伸到平面座標 (u,v)（u 沿右手邊，v 高度）附近，選最好的抓點
  pick(i, n, bx, by, bz, iu, iv, o = {}) {
    const t = T[n], k = N[n], me = this.h[i], ot = this.h[1 - i], side = me.side;
    const u0 = bx * t[0] + bz * t[2], px = bx + t[0] * (iu - u0), pz = bz + t[2] * (iu - u0), c0 = bx * k[0] + bz * k[2];
    const sh = [u0 + side * C.shoulder, by + C.shoulderY];
    let best = null, bs = o.max ?? .6; const lk = this.look();
    for (const h of this.wall.holdsNear(px, iv, 1.3, this._hn || (this._hn = []))) {
      if (h.n !== n) continue;
      const L = this.loose.get(h); if (L && L.gone) continue;
      let g = gripPoint(h, px, iv, pz), gu = g[0] * t[0] + g[2] * t[2];
      // 兩隻手不要疊在一起、不要交叉
      if (ot.on && ot.n === n && Math.abs(ot.y - g[1]) < .16) {
        const ou = ot.x * t[0] + ot.z * t[2], want = ou + side * .15;
        if ((gu - ou) * side < .15) { const s = want - gu; g = gripPoint(h, g[0] + t[0] * s, iv, g[2] + t[2] * s, .045); gu = g[0] * t[0] + g[2] * t[2]; if ((gu - ou) * side < .085) continue; }
      }
      if (ot.on && ot.n === n && (gu - (ot.x * t[0] + ot.z * t[2])) * side < -.12) continue;
      const gc = g[0] * k[0] + g[2] * k[2];
      const depth = c0 - gc; if (depth < .05 || depth > 1.2) continue;
      const dx = gu - sh[0], dy = g[1] - sh[1], len = Math.hypot(dx, dy, Math.max(0, depth - .5)); if (len > (o.arm || C.armMax)) continue;
      if (dy < -.5) continue;
      if (o.wish && me.on) { const pr = (gu - (me.x * t[0] + me.z * t[2])) * o.wish[0] + (g[1] - me.y) * o.wish[1]; if (pr < .1) continue; }
      let s = Math.hypot(gu - iu, g[1] - iv); if (s > (o.rad ?? .62)) continue;
      s += h.kind === 'loose' ? .07 : h.kind === 'wet' ? .12 : 0;
      // 看著哪個，手就偏向哪個
      const ax = g[0] - bx, ay = g[1] - by, az = g[2] - bz, al = Math.hypot(ax, ay, az) || 1, dot = (ax * lk[0] + ay * lk[1] + az * lk[2]) / al;
      s += .22 * clamp((1 - dot) * 2.2, 0, 1);
      if (this.sim.mt.f > .3 && this.aim?.hold === h) s -= .3;
      if (s < bs) { bs = s; best = { kind: h.kind, hold: h, x: g[0], y: g[1], z: g[2], n }; }
    }
    return best;
  }
  bare(n, bx, by, bz, iu, iv) {
    const t = T[n], k = N[n], u0 = bx * t[0] + bz * t[2], px = bx + t[0] * (iu - u0), pz = bz + t[2] * (iu - u0);
    const r = this.probe(n, px, iv, pz, .25, 1.15); if (!r || r.in || r.b.slope) return null; // 斜的斷面是碎的，手按上去只會滑掉
    const c = px * k[0] + pz * k[2], d = r.c - c;
    return { kind: 'bare', hold: null, x: px + k[0] * d, y: iv, z: pz + k[2] * d, n };
  }
  send(i, g, time) {
    const h = this.h[i], M = this.sim.mt, far = M.f > .3 ? Math.max(0, Math.hypot(g.x - h.x, g.y - h.y, g.z - h.z) - .7) * .09 : 0;
    h.reach = { fx: h.x, fy: h.y, fz: h.z, fn: h.n, g, t: 0, dur: ((time ?? C.reachTime) + far) * lerp(1, C.heavy.reach, M.w), own: this.moving, w: this.sim.opt.move ? M.w : 0 }; h.on = false;
    this.emit('reach', { i, kind: g.kind, w: M.w, f: M.f });
  }
  close(i) {
    const h = this.h[i], g = h.reach.g; h.reach = null; h.on = true; h.kind = g.kind; h.hold = g.hold; h.x = g.x; h.y = g.y; h.z = g.z; h.n = g.n; h.age = 0; h.slid = 0; h.load = 1;
    this.spend(C.reach[g.kind] * lerp(1, C.heavy.cost, this.sim.mt.w)); this.sagV += .55; this.swayV += h.side * .35;
    this.emit('grab', { i, kind: g.kind, x: h.x, y: h.y, z: h.z, n: h.n });
  }

  /* ---------- 從走路或空中抓上岩壁 ---------- */
  tryAttach(inp, air) {
    const lk = this.look(), lh = Math.hypot(lk[0], lk[2]) || 1; let bestN = -1, bd = .3, bc = 0;
    for (let n = 0; n < 4; n++) {
      const k = N[n], d = -(lk[0] * k[0] + lk[2] * k[2]) / lh; if (d < bd) continue;
      let r = this.probe(n, this.x, this.y + .1, this.z, 0, 1.25) || this.probe(n, this.x, this.y - .5, this.z, 0, 1.25) || this.probe(n, this.x, this.y + .5, this.z, 0, 1.25);
      if (!r || r.in || r.b.slope) continue; bd = d; bestN = n; bc = r.c;
    }
    if (bestN < 0) return false;
    const n = bestN, t = T[n], k = N[n], u = this.x * t[0] + this.z * t[2];
    const lu = clamp((lk[0] * t[0] + lk[2] * t[2]) * .6, -.35, .35), lv = clamp(lk[1] * .5, -.15, .35);
    // 空中：上升時只抓你正看著的抓點；快到頂點或往下掉時，搆得到的都抓
    const rising = air && this.jumped && !this.fresh && this.vy > .7;
    if (air && -this.vy > C.ripSpeed) { if (!this.ripT || this.sim.t - this.ripT > .5) { this.ripT = this.sim.t; this.emit('rip', {}); this.cause = this.cause || 'fast'; } return false; }
    const got = [];
    for (let i = 0; i < 2; i++) {
      const s = this.h[i].side; this.h[i].on = false;
      const g = this.pick(i, n, this.x, this.y, this.z, u + s * C.handX + lu, this.y + (air ? .42 : .3) + lv, { rad: air ? .78 : .75, max: 1.3, arm: air ? 1.12 : 1.02 });
      if (g) { got[i] = g; this.h[i].on = true; Object.assign(this.h[i], { x: g.x, y: g.y, z: g.z, n }); }
    }
    this.h[0].on = this.h[1].on = false;
    if (rising) {
      const a = this.aim; const ok = a && got.some(g => g && g.hold && g.hold === a.hold); if (!ok) return false;
    }
    // 還在往上飛的時候不去抓光滑的岩面，等看得到的抓點或快到頂點再說
    if (air && !got[0] && !got[1] && (this.vy > -1.2 && !this.fresh || this.jumped && this.vy > .4)) return false;
    for (let i = 0; i < 2; i++) if (!got[i]) got[i] = this.bare(n, this.x, this.y, this.z, u + this.h[i].side * C.handX + lu, this.y + .3 + lv);
    if (!got[0] && !got[1]) return false;
    const vfall = Math.max(0, -this.vy);
    this.mode = 'climb'; this.n = n; this.bx = this.x; this.by = this.y; this.bz = this.z; this.climbT = 0; this.tr = null; this.moving = false; this.sl = null; this.daze = 0; this.lost = 0; this.ripped = this.risen = false;
    this.face = bc; this.lean = 0; this.footY = null;
    const real = got.some(g => g && g.kind !== 'bare');
    for (let i = 0; i < 2; i++) if (got[i]) {
      const s = this.h[i].side; Object.assign(this.h[i], { x: this.x + t[0] * s * .28 - k[0] * .3, y: this.y - .25, z: this.z + t[2] * s * .28 - k[2] * .3, n });
      this.send(i, got[i], air ? .07 + i * .035 : .13 + i * .05);
    } else this.h[i].on = false;
    if (air) {
      this.spend(C.catchCost + Math.max(0, vfall - 3) * 2.2); this.sagV += clamp(vfall * .75 + .8, .8, 5.5); this.swayV += clamp(this.vx, -3, 3) * .6;
      const rise = this.y - this.jumpY; this.emit('catch', { v: vfall, kind: real ? 'hold' : 'bare', rise: this.jumped ? this.y - (this.jumpY ?? this.y) : 0, heave: this.jumpLift });
      this.catchV = this.vy;
    } else this.catchV = 0;
    this.vx = this.vy = this.vz = 0; this.jumped = false; this.cause = null; this.foot = false;
    return true;
  }
  letGo(cause, vx = 0, vy = 0, vz = 0) {
    for (const h of this.h) { h.on = false; h.reach = null; } this.sl = null;
    this.mode = 'air'; this.airT = 0; this.vx = vx; this.vy = vy; this.vz = vz; this.peak = this.y; this.jumped = false; this.foot = this.ground = false; this.jumpLift = null;
    this.cause = cause; if (cause) { this.noGrab = cause === 'tired' ? .6 : .3; if (cause === 'tired') this.spent = true; this.emit('slip', { cause }); }
  }

  /* ---------- 在岩壁上 ---------- */
  m_climb(dt, inp, jump, M) {
    if (this.tr) return this.trans(dt, inp, M);
    const n = this.n, t = T[n], k = N[n], H = this.h; this.climbT += dt; this.foot = false; this.ground = false;
    if (!inp.grip) { if (this.foot0) this.standUp(); else this.letGo(null, k[0] * .6, 0, k[2] * .6); return; }
    if (this.sl) return this.sliding(dt, M);
    // 正在伸的手
    for (let i = 0; i < 2; i++) { const h = H[i]; h.age += dt; if (h.reach) { h.reach.t += dt; if (h.reach.t >= h.reach.dur) this.close(i); } }
    if (jump) return this.leap(inp, M);
    this.daze = Math.max(0, this.daze - dt);
    let ix = inp.mx, iy = inp.my; if (this.daze > 0) ix = iy = 0; let il = Math.hypot(ix, iy); if (il > 1) { ix /= il; iy /= il; }
    if (this.sim.opt.move) { [ix, iy] = this.boost(dt, ix, iy, M); il = Math.hypot(ix, iy); }
    this.moving = il > .1;
    // 山往下掉的時候，手還在半空：搆不到，往下滑一段。快要抓到的那隻手不算
    if (!M.rip) this.ripped = false; else if (!this.ripped && this.climbT > .35) { const i = H.findIndex(h => h.reach?.own && h.reach.t < h.reach.dur * .6); if (i >= 0) { this.ripped = true; return this.slip(i, 'heave'); } }
    const w = this.wish = this.moving ? [ix / Math.min(1, il || 1), iy / Math.min(1, il || 1)] : [0, 0];
    const wl = Math.hypot(w[0], w[1]) || 1; w[0] /= wl; w[1] /= wl;
    // 目前手感
    const act = H.filter(h => h.on); let sp = 0, hold = 0;
    for (const h of act) { sp += C.speed[h.kind]; hold += C.hold[h.kind]; }
    const reaching = H.some(h => h.reach);
    if (act.length) { sp /= act.length; hold /= act.length; } else { sp = .3; hold = 0; }
    if (act.length === 1 && !reaching) hold *= 1.6;
    // 腳踩得到地？
    const floor = this.floorUnder(this.bx, this.by, this.bz); this.foot = floor !== null && this.by - floor < C.eye + .06 && this.by - floor > .75;
    this.foot0 = this.foot;
    if (this.foot) {
      hold = 0; const up = floor + C.eye - this.by; if (up > .01 && this.bodyFree(this.bx, this.by + .02, this.bz)) this.by += Math.min(up, 1.6 * dt);
      if (this.moving && iy < -.3) { this.standUp(); this.noGrab = .3; this.latch = true; return; }
    }
    this.spendHold(dt, hold, M);
    if (this.stam <= 0 && !this.foot) return this.letGo('tired', k[0] * .8, 0, k[2] * .8);
    // 身體移動
    this.pullK = lerp(this.pullK, reaching ? lerp(.62, .84, M.f) : lerp(1.24, 1.14, M.f), 1 - Math.exp(-14 * dt));
    const lift = M.phase === 'drop' ? .3 : lerp(lerp(1, C.heavy.speed * this.effort(dt, M), M.w), C.float.speed, M.f); let du = ix * sp * C.sideMul * lift * this.pullK * dt * (this.foot ? 1.6 : 1), dv = iy * sp * (iy < 0 ? C.downMul : 1) * lift * this.pullK * dt;
    if (this.climbT < .12) du = dv = 0;
    if (this.moving) this.advance(du, dv, inp); if (this.mode !== 'climb' || this.tr) return;
    this.sink(dt, M);
    this.followFace(dt);
    this.stepHands(dt, M);
    // 空中抓上來後，身體往抓點下方落定
    this.settle(dt);
    this.slideAndLoose(dt, M);
    if (this.mode !== 'climb' || this.sl) return;
    // 兩隻手都沒有東西可以抓：撐不住了
    if (H[0].on || H[1].on || H[0].reach || H[1].reach) this.lost = 0; else if ((this.lost += dt) > .45) return this.letGo('miss', k[0] * .7, 0, k[2] * .7);
    const s = 1 - Math.exp(-22 * dt); this.x = lerp(this.x, this.bx, s); this.y = lerp(this.y, this.by, s); this.z = lerp(this.z, this.bz, s);
  }
  // 最高點：按一下方向鍵，就把自己拉過去一大段。放開鍵也會做完這一下；重量快回來時就停，不會自己拖到山往下掉
  boost(dt, ix, iy, M) {
    const key = Math.hypot(ix, iy) > .1, light = M.f > .45 && M.back < .35, tap = key && !this.keyWas; this.keyWas = key; this.surge = light ? Math.max(0, this.surge - dt) : 0;
    if (light && key) { if (tap || !this.lightOn) { this.surge = C.float.tap; this.emit('surge', { up: iy }); } this.surgeD[0] = ix; this.surgeD[1] = iy; } this.lightOn = light;
    return !key && this.surge > 0 ? this.surgeD : [ix, iy];
  }
  // 變重時往上爬是一下一下撐上去的：先撐住，再擠上去一點。平均下來和等速一樣快
  effort(dt, M) { if (!this.sim.opt.move || M.w < .05) { this.effT = 0; return 1; } this.effT += dt; return 1 - Math.cos(this.effT * Math.PI * 2 / .62); }
  // 往下滑一段：手在半空時山往下掉，或最後一隻手抓不住了。只會滑一小段、掉一截體力，不會直接摔下去
  slip(i, cause) {
    const H = this.h, h = H[i], o = H[1 - i], P = C.slip, firm = o.on && (o.kind === 'solid' || o.kind === 'edge'), low = o.on ? this.by - (o.y - .36) : 0, keep = firm && low > .4;
    // 另一隻手抓著好抓點：手不會鬆，人往下墜到手臂拉直。不然連手一起刮下去
    const D = clamp(keep ? low : .62, P.min, P.max); h.reach = null; h.on = false; h.wait = 0; o.reach = null;
    this.stam = Math.max(Math.min(this.stam, P.keep), this.stam - P.cost); this.rest = 0; this.moving = false; this.limT = 0;
    this.sl = { t: 0, T: .24 + D * .3, D, y: this.by, oy: o.y, keep, i, cause }; this.sim.stats.slips = (this.sim.stats.slips || 0) + 1; this.swayV -= h.side * 1.4;
    this.emit('slide', { i, cause, keep, D, x: o.on ? o.x : this.bx, y: o.on ? o.y : this.by, z: o.on ? o.z : this.bz, n: this.n });
  }
  sliding(dt, M) {
    const s = this.sl, H = this.h, o = H[1 - s.i], q = Math.min(1, (s.t += dt) / s.T), t = T[this.n], want = s.y - s.D * q * q * (3 - 2 * q); this.foot = false;
    const f = this.floorUnder(this.bx, want, this.bz), stop = !this.bodyFree(this.bx, want, this.bz) || (f !== null && want - f < C.eye); if (!stop) this.by = want;
    if (!s.keep && o.on) { const y = s.oy - (s.y - this.by), g = this.bare(this.n, this.bx, this.by, this.bz, o.x * t[0] + o.z * t[2], y); o.kind = 'bare'; o.hold = null; o.y = y; if (g) { o.x = g.x; o.z = g.z; } }
    const e = 1 - Math.exp(-22 * dt); this.x = lerp(this.x, this.bx, e); this.y = lerp(this.y, this.by, e); this.z = lerp(this.z, this.bz, e);
    if (q < 1 && !stop) return;
    // 停住了：手馬上抓回搆得到的東西
    this.sl = null; this.daze = C.slip.daze; this.sagV += 1.4; const u = this.bx * t[0] + this.bz * t[2]; let any = false;
    for (let i = 0; i < 2; i++) { const h = H[i]; if (i !== s.i && s.keep && h.on) { any = true; continue; } h.on = false; const iu = u + h.side * C.handX, g = this.pick(i, this.n, this.bx, this.by, this.bz, iu, this.by + .3, { rad: .9, max: 1.4 }) || this.bare(this.n, this.bx, this.by, this.bz, iu, this.by + .25); if (g) { this.moving = false; this.send(i, g, .11 + i * .04); any = true; } }
    if (!any) { const k = N[this.n]; this.letGo(s.cause, k[0] * .7, 0, k[2] * .7); }
  }
  // 變輕時身體可以撐得比抓點高很多；重量一回來，就慢慢沉回手臂撐得住的位置
  sink(dt, M) {
    if (M.f > .3) this.risen = true; if (M.f > .3 || this.foot || !this.risen) return; const t = T[this.n], u = this.bx * t[0] + this.bz * t[2]; let top = -1e9, off = 9; // 只有剛才變輕、撐高過的身體才會沉；平常爬完全不管
    for (const h of this.h) if (h.on) { top = Math.max(top, h.y); const d = h.x * t[0] + h.z * t[2] - (u + h.side * C.shoulder); if (Math.abs(d) < Math.abs(off)) off = d; } if (top < -1e8) return;
    const over = this.by - top - C.pushDown - .02; if (over <= 0 && Math.abs(off) <= .69) this.risen = false; if (over > 0) { const v = Math.min(over, (1.1 + 2 * over) * dt); if (this.bodyFree(this.bx, this.by - v, this.bz)) this.by -= v; }
    if (Math.abs(off) > .69) { const v = Math.sign(off) * Math.min(Math.abs(off) - .68, 1.5 * dt); if (this.bodyFree(this.bx + t[0] * v, this.by, this.bz + t[2] * v)) { this.bx += t[0] * v; this.bz += t[2] * v; } }
  }
  spendHold(dt, hold, M) { if (hold > 0) { this.stam = Math.max(0, this.stam - hold * dt * M.drain(this)); this.rest = 0; } }
  // 腳已經搆到平台：放手就站好
  standUp() {
    for (const h of this.h) { h.on = false; h.reach = null; }
    const f = this.floorUnder(this.bx, this.by, this.bz); this.x = this.bx; this.z = this.bz; this.vx = this.vy = this.vz = 0; this.foot = this.ground = true;
    if (f === null || Math.abs(f + C.eye - this.y) < .03) { this.mode = 'walk'; if (f !== null) this.y = f + C.eye + 1e-4; return; }
    this.mode = 'climb'; this.tr = { kind: 'mantle', t: 0, dur: .18, x0: this.x, y0: this.y, z0: this.z, x1: this.x, y1: f + C.eye, z1: this.z, fy: f, quiet: true };
  }
  floorUnder(x, y, z) { const r = this.sp.ray(x, y - .7, z, 0, -1, 0, 1.25); return r && !r.inside && !r.b.slope ? y - .7 - r.t : null; }
  bodyFree(x, y, z) { return !this.sp.boxHit(x - .19, x + .19, y - 1.1, y + .16, z - .19, z + .19); }
  // 依雙手能撐到哪裡，限制身體能走多遠
  armLimit(u, v, wu, wv) {
    const t = T[this.n], f = this.sim.mt.f, long = lerp(.84, C.float.arm, f), down = lerp(C.pushDown, C.float.down, f), side = lerp(.66, C.float.side, f);
    for (const h of this.h) {
      if (!h.on) continue; this.limH = h.side < 0 ? 0 : 1;
      const hu = h.x * t[0] + h.z * t[2], du = hu - (u + h.side * C.shoulder), dy = h.y - (v + C.shoulderY), len = Math.hypot(du, dy);
      const old = Math.hypot(hu - (this.ub + h.side * C.shoulder), h.y - (this.by + C.shoulderY));
      if (len > long && len > old) return false;
      if (h.y - v < -down && wv > 0) return false;
      if (Math.abs(du) > side && Math.abs(du) > Math.abs(hu - (this.ub + h.side * C.shoulder))) return false;
    }
    return true;
  }
  advance(du, dv, inp) {
    const n = this.n, t = T[n], k = N[n]; this.ub = this.bx * t[0] + this.bz * t[2];
    this.blocked = null; const ox = this.bx, oy = this.by, oz = this.bz; let lim = -1;
    // 往上
    if (dv) {
      const ny = this.by + dv, up = dv > 0;
      let ok = this.armLimit(this.ub, ny, 0, Math.sign(dv)); if (!ok) lim = this.limH;
      if (up && this.tryTop(ny)) return;
      if (ok && !this.bodyFree(this.bx, ny, this.bz)) { ok = false; this.blocked = up ? 'roof' : 'floor'; }
      if (ok) this.by = ny;
    }
    if (du) {
      const s = Math.sign(du), nx = this.bx + t[0] * du, nz = this.bz + t[2] * du;
      if (this.armLimit(this.ub + du, this.by, s, 0)) {
        const free = this.bodyFree(nx + t[0] * s * .06, this.by, nz + t[2] * s * .06);
        if (free) {
          // 前面還有岩面嗎？沒有就繞過轉角
          const px = nx + t[0] * s * .3, pz = nz + t[2] * s * .3;
          const a = this.probe(n, px, this.by + .25, pz, .3, 1.25), b = this.probe(n, px, this.by - .35, pz, .3, 1.25);
          if (a || b || (this.sim.mt.f > .3 && this.h.some(h => h.on))) { this.bx = nx; this.bz = nz; } // 變輕時，手抓著就能往旁邊的空處盪出去
          else if (this.corner(s)) return;
          else this.blocked = 'end';
        } else {
          const st = this.stepOver(s); if (st) return;
          this.blockT = (this.blockT || 0) + 1; if (this.blockT > 10 && this.inner(s)) { this.blockT = 0; return; }
          this.blocked = 'side'; return;
        }
      } else lim = this.limH;
      this.blockT = 0;
    }
    const got = Math.hypot(this.bx - ox, this.by - oy, this.bz - oz); if (lim >= 0 && got < Math.hypot(du, dv) * .3) this.limT += C.dt; else this.limT = 0; this.limH = lim;
  }
  // 頭上是不是平台邊緣：可以翻上去
  tryTop(ny) {
    const k = N[this.n], y = this.by;
    const hi = this.probe(this.n, this.bx, y + .55, this.bz, .1, .62 + .75); if (hi) return false;
    const c = this.bx * k[0] + this.bz * k[2], px = this.bx - k[0] * (c - this.face + .38), pz = this.bz - k[2] * (c - this.face + .38);
    const r = this.sp.ray(px, y + .95, pz, 0, -1, 0, 1.7); if (!r || r.inside || r.b.slope) return false;
    const fy = y + .95 - r.t; if (fy < y - .55 || fy > y + .62) return false;
    if (this.by < fy + .02) { // 先把自己拉到眼睛高過邊緣
      return false;
    }
    return this.mantle(px, fy, pz);
  }
  stepOver(s) { // 往旁邊跨上平台
    const t = T[this.n], px = this.bx + t[0] * s * .62, pz = this.bz + t[2] * s * .62, r = this.sp.ray(px, this.by + .5, pz, 0, -1, 0, 2.0);
    if (!r || r.inside || r.b.slope) return false; const fy = this.by + .5 - r.t; if (fy < this.by - 1.75 || fy > this.by + .1) return false;
    return this.mantle(px, fy, pz);
  }
  mantle(px, fy, pz) {
    if (this.sp.boxHit(px - .22, px + .22, fy + .03, fy + 1.7, pz - .22, pz + .22)) return false;
    this.spend(C.mantleCost); const rise = fy + C.eye - this.by;
    this.tr = { kind: 'mantle', t: 0, dur: clamp(.34 + rise * .2, .4, .72), x0: this.x, y0: this.y, z0: this.z, x1: px, y1: fy + C.eye, z1: pz, fy };
    this.emit('mantle', { y: fy }); return true;
  }
  corner(s) { // 外轉角
    const n = this.n, t = T[n], k = N[n], c = this.bx * k[0] + this.bz * k[2] - this.face;
    const ox = this.bx + t[0] * s * .8 - k[0] * (c + .35), oz = this.bz + t[2] * s * .8 - k[2] * (c + .35);
    const nn = N.findIndex(q => q[0] === t[0] * s && q[2] === t[2] * s);
    const r = this.sp.ray(ox, this.by + .1, oz, -t[0] * s, 0, -t[2] * s, 1.2); if (!r || r.inside || r.n[0] !== N[nn][0] || r.n[2] !== N[nn][2]) return false;
    const fx = ox - t[0] * s * r.t, fz = oz - t[2] * s * r.t, ex = fx + N[nn][0] * C.bodyOff, ez = fz + N[nn][2] * C.bodyOff;
    if (!this.bodyFree(ex, this.by, ez)) return false;
    return this.turn(nn, ex, ez, fx * N[nn][0] + fz * N[nn][2], .62);
  }
  inner(s) { // 內轉角：貼到旁邊那面
    const t = T[this.n], nn = N.findIndex(q => q[0] === -t[0] * s && q[2] === -t[2] * s);
    const r = this.probe(nn, this.bx, this.by, this.bz, 0, 1.2); if (!r || r.in) return false;
    const c = this.bx * N[nn][0] + this.bz * N[nn][2], d = r.c + C.bodyOff * .8 - c, ex = this.bx + N[nn][0] * d, ez = this.bz + N[nn][2] * d;
    return this.turn(nn, ex, ez, r.c, .4);
  }
  turn(nn, ex, ez, face, dur) {
    const t2 = T[nn], u = ex * t2[0] + ez * t2[2], g = [];
    const on = this.h.map(h => h.on); this.h.forEach(h => h.on = false);
    for (let i = 0; i < 2; i++) {
      const iu = u + this.h[i].side * C.handX; g[i] = this.pick(i, nn, ex, this.by, ez, iu, this.by + .3, { rad: .7, max: 1.1 }) || this.bare(nn, ex, this.by, ez, iu, this.by + .25);
    }
    this.h.forEach((h, i) => h.on = on[i]);
    if (!g[0] || !g[1]) return false;
    const a0 = this.n, k0 = N[a0], k1 = N[nn];
    this.tr = { kind: 'turn', t: 0, dur, x0: this.x, y0: this.y, z0: this.z, x1: ex, y1: this.by, z1: ez, nn, face, g, sent: 0, cx: this.x * Math.abs(k1[0]) + ex * Math.abs(k0[0] ? 0 : 0) || 0 };
    // 曲線的控制點：外轉角往外繞
    this.tr.mx = Math.abs(k0[0]) ? this.x : ex; this.tr.mz = Math.abs(k0[2]) ? this.z : ez;
    this.emit('turn', { from: a0, to: nn, dur }); return true;
  }
  trans(dt, inp, M) {
    const r = this.tr; r.t += dt; const q = clamp(r.t / r.dur, 0, 1);
    for (let i = 0; i < 2; i++) { const h = this.h[i]; h.age += dt; if (h.reach) { h.reach.t += dt; if (h.reach.t >= h.reach.dur) this.close(i); } }
    if (r.kind === 'mantle') {
      const up = smooth(q / .72), fw = smooth((q - .3) / .7);
      this.y = lerp(r.y0, r.y1, up); this.x = lerp(r.x0, r.x1, fw); this.z = lerp(r.z0, r.z1, fw);
      if (q > .55) for (const h of this.h) { h.on = false; h.reach = null; }
      if (q >= 1) { this.tr = null; this.mode = 'walk'; this.latch = true; this.foot = this.ground = true; this.vx = this.vy = this.vz = 0; this.rest = .1; this.x = r.x1; this.y = r.y1 + 1e-4; this.z = r.z1; for (const h of this.h) h.on = false; if (!r.quiet) this.emit('up', { y: r.fy }); }
      return;
    }
    if (!inp.grip) { this.tr = null; return this.letGo(null); }
    const e = smooth(q), a = 1 - e; this.x = a * a * r.x0 + 2 * a * e * r.mx + e * e * r.x1; this.z = a * a * r.z0 + 2 * a * e * r.mz + e * e * r.z1; this.y = lerp(r.y0, r.y1, e);
    if (r.sent === 0 && q > .05) { const lead = this.lead(r); this.send(lead, r.g[lead], .2); r.first = lead; r.sent = 1; }
    if (r.sent === 1 && q > .55) { this.send(1 - r.first, r.g[1 - r.first], .2); r.sent = 2; }
    if (q >= 1) { this.tr = null; this.n = r.nn; this.face = r.face; this.bx = r.x1; this.by = r.y1; this.bz = r.z1; for (const h of this.h) if (h.reach) { h.reach.t = h.reach.dur; } this.blockT = 0; }
  }
  lead(r) { const t = T[this.n], du = (r.x1 - r.x0) * t[0] + (r.z1 - r.z0) * t[2]; return du > 0 ? 1 : 0; }
  // 身體和岩面保持距離：看身體高度範圍裡最凸的那一點
  followFace(dt) {
    const n = this.n, k = N[n]; let m = -1e9;
    for (const dy of [.42, .1, -.3, -.75]) { const r = this.probe(n, this.bx, this.by + dy, this.bz, .22, 1.5); if (r && !r.in) { const c = r.b.slope ? Math.max(r.c, this.face) : r.c; if (c > m) m = c; } } // 斷面往裡斜，身體不跟著鑽進去
    if (m > -1e8) this.face = m; // 全部落空時沿用上一次
    const lk = this.look(), away = clamp(1 + (lk[0] * k[0] + lk[2] * k[2]) + Math.max(0, Math.abs(lk[1]) - .35) * .9, 0, 1);
    this.lean = lerp(this.lean, away * C.leanOff * (this.h[0].on && this.h[1].on ? 1 : .6), 1 - Math.exp(-5 * dt));
    const c = this.bx * k[0] + this.bz * k[2], want = this.face + C.bodyOff + this.lean, d = clamp(want - c, -2.4 * dt, 2.4 * dt);
    const nx = this.bx + k[0] * d, nz = this.bz + k[2] * d; if (d < 0 || this.bodyFree(nx, this.by, nz)) { this.bx = nx; this.bz = nz; }
  }
  settle(dt) {
    if (this.moving) return; const t = T[this.n]; let y = 0, u = 0, c = 0; for (const h of this.h) if (h.on) { y += h.y; u += h.x * t[0] + h.z * t[2]; c++; }
    if (!c || this.foot) return; y /= c; u /= c; const goal = y - .24, d = goal - this.by; // 手臂微彎地掛著
    const v = clamp(d * 5, -1.6, .5) * dt; if (Math.abs(d) > .05 && this.climbT < .9 && this.bodyFree(this.bx, this.by + v, this.bz)) this.by += v;
    if (this.climbT < .9 && c === 2) { const e = u - (this.bx * t[0] + this.bz * t[2]), q = clamp(e * 4, -1, 1) * dt; if (Math.abs(e) > .05 && this.bodyFree(this.bx + t[0] * q, this.by, this.bz + t[2] * q)) { this.bx += t[0] * q; this.bz += t[2] * q; } }
  }
  stepHands(dt, M) {
    const H = this.h, n = this.n, t = T[n], w = this.wish; if (H[0].reach || H[1].reach) return;
    const u0 = this.bx * t[0] + this.bz * t[2], err = [0, 0], neu = [];
    for (let i = 0; i < 2; i++) { const h = H[i]; neu[i] = [u0 + h.side * C.handX, this.by + C.handY]; err[i] = h.on ? (neu[i][0] - (h.x * t[0] + h.z * t[2])) * w[0] + (neu[i][1] - h.y) * w[1] : 9; }
    // 有手懸空：先找地方放
    for (let i = 0; i < 2; i++) if (!H[i].on) {
      if (H[i].wait > 0) { H[i].wait -= dt; continue; }
      const iu = neu[i][0] + w[0] * .3, iv = neu[i][1] + .15 + w[1] * .3, g = this.pick(i, n, this.bx, this.by, this.bz, iu, iv, { rad: .8, max: 1.3 }) || this.bare(n, this.bx, this.by, this.bz, iu, iv) || this.bare(n, this.bx, this.by, this.bz, neu[i][0], this.by - .1);
      if (g) { this.send(i, g); return; }
    }
    if (!this.moving) { // 停下來時，把按在光滑岩面的手換到旁邊的抓點
      for (let i = 0; i < 2; i++) if (H[i].on && (H[i].kind === 'bare') && H[i].age > .2) { const g = this.pick(i, n, this.bx, this.by, this.bz, neu[i][0], neu[i][1] + .1, { rad: .62, max: .75 }); if (g) { this.send(i, g); return; } }
      return;
    }
    if (M.f > .3) return this.longReach(w, err);
    // 想走卻被某隻手拉住：把那隻手換到前面，不要卡在原地白花力氣
    if (this.limT > .25 && this.limH >= 0 && H[this.limH].on) {
      const j = this.limH, iu = neu[j][0] + w[0] * C.lead * .8, iv = neu[j][1] + w[1] * C.lead * .8, far = g => g && Math.hypot(g.x - H[j].x, g.y - H[j].y, g.z - H[j].z) > .14 ? g : null;
      const g = far(this.pick(j, n, this.bx, this.by, this.bz, iu, iv, { max: .9 })) || far(this.bare(n, this.bx, this.by, this.bz, iu, iv)); if (g) { this.limT = 0; this.stat && this.stat(j, g); this.send(j, g); return; }
    }
    const i = err[0] > err[1] ? 0 : 1, h = H[i]; if (!h.on || H[1 - i].age < .05) return;
    for (const j of [i, 1 - i]) {
      if (err[j] < C.stepAt) continue;
      const iu = neu[j][0] + w[0] * C.lead, iv = neu[j][1] + w[1] * C.lead;
      const g = this.pick(j, n, this.bx, this.by, this.bz, iu, iv, { wish: w });
      if (g) { this.send(j, g); return; }
    }
    if (err[i] > C.stepAt * 1.35) for (const j of [i, 1 - i]) { // 稍微遠一點、歪一點的抓點，也比光滑的岩面好
      if (err[j] < C.stepAt) continue; const g = this.pick(j, n, this.bx, this.by, this.bz, neu[j][0] + w[0] * C.lead, neu[j][1] + w[1] * C.lead, { wish: w, max: 1.5, rad: 1 }); if (g) { this.send(j, g); return; }
    }
    if (err[i] > C.bareAt) { // 附近真的沒有抓點
      const f = .8, g = this.bare(n, this.bx, this.by, this.bz, neu[i][0] + w[0] * C.lead * f, neu[i][1] + w[1] * C.lead * f) || this.bare(n, this.bx, this.by, this.bz, neu[i][0] + w[0] * .15, neu[i][1] + w[1] * .15);
      if (g) this.send(i, g);
    }
  }
  // 身體變輕：抓著的手可以一路撐到腰邊，另一隻手伸到最遠搆得到的地方。平常搆不到的抓點，這時搆得到
  longReach(w, err) {
    const H = this.h, n = this.n, t = T[n], u0 = this.bx * t[0] + this.bz * t[2], full = this.limT > .03, i = err[0] > err[1] ? 0 : 1; if (!H[i].on || H[1 - i].age < .04) return;
    for (const j of [i, 1 - i]) {
      if (err[j] < C.stepAt) continue; const iu = u0 + H[j].side * C.shoulder + w[0] * .84, iv = this.by + C.shoulderY + w[1] * .92 + (1 - Math.abs(w[1])) * .42, far = err[j] > 1 || full;
      const g = this.pick(j, n, this.bx, this.by, this.bz, iu, iv, { wish: w, rad: far ? .95 : .34, max: far ? 1.4 : .75 }); if (g) { this.send(j, g); return; }
    }
    if (full && err[i] > C.bareAt) { const g = this.bare(n, this.bx, this.by, this.bz, u0 + H[i].side * C.shoulder + w[0] * .72, this.by + C.shoulderY + w[1] * .82 + (1 - Math.abs(w[1])) * .42); if (g) { this.limT = 0; this.send(i, g); } }
  }
  slideAndLoose(dt, M) {
    const H = this.h, k = N[this.n];
    for (let i = 0; i < 2; i++) {
      const h = H[i]; if (!h.on) continue; const still = M.pinned && !this.moving, w = M.w;
      // 大震動：山往上頂時變重，濕的抓點往下滑、鬆的石頭撐不久，抓著不動也一樣。其他時候抓緊不動就不會滑
      if (h.kind === 'wet' && (!still || w > 0)) { const s = C.wetSlide * (still ? C.heavy.wet * w : lerp(1, C.heavy.wet, w)) * dt; h.y -= s; h.slid += s; if (!this.moving) this.by -= s * .5; if (h.slid > C.wetLimit) { if (M.pinned) H[1 - i].slid = Math.min(H[1 - i].slid, C.wetLimit * .35); if (this.lose(i, 'wet')) return; } } // 大震動時兩隻手不會同時滑掉
      else if (h.kind === 'loose') {
        let L = this.loose.get(h.hold); if (!L) { this.loose.set(h.hold, L = { t: 0, cool: 0, gone: false, held: false }); this.emit('creak', { x: h.x, y: h.y, z: h.z }); }
        if (!L.held && !L.gone) { L.held = true; L.t += (still ? C.heavy.loose * w : lerp(1, C.heavy.loose, w)) * dt / C.looseTime; L.cool = .8; }
        if (L.t >= 1 && !L.gone) { L.gone = true; L.t = 1; L.cool = 2.2; this.emit('crumble', { x: h.x, y: h.y, z: h.z }); }
        if (L.gone && this.lose(i, 'loose')) return;
      }
    }
  }
  // 一隻手脫落。另一隻手還抓著就撐得住，不然就掉下去
  lose(i, cause) {
    const h = this.h[i], o = this.h[1 - i]; h.on = false; h.reach = null; h.wait = .22; this.spend(C.slipCost); this.sagV += 1.6; this.swayV += -h.side * 1.6; this.emit('lose', { i, cause });
    if (!o.on || (o.kind === 'loose' && this.loose.get(o.hold)?.gone)) { if (this.sim.mt.pinned && this.stam > 0) { this.stam = Math.min(this.max, this.stam + C.slipCost); this.slip(i, cause); return true; } const k = N[this.n]; this.letGo(cause, k[0] * .7, 0, k[2] * .7); return true; }
    return false;
  }
  leap(inp, M) {
    const n = this.n, t = T[n], k = N[n], lk = this.look(); if (this.stam < 2) return;
    // 往你看的方向蹬出去；看著岩壁正前方就是往上
    const lu = lk[0] * t[0] + lk[2] * t[2], a = this.aim; let su = clamp(lu * 1.35 + inp.mx * .55, -1, 1), sv = clamp(1 - Math.abs(su) * .16 + Math.min(0, lk[1] + .5) * 1.2, .25, 1);
    if (a) { const du = a.x * t[0] + a.z * t[2] - (this.bx * t[0] + this.bz * t[2]); su = clamp(du / 3.2 + inp.mx * .35, -1, 1); }
    if (this.foot) this.by += .02;
    const P = C.push * M.push; this.spend(C.jumpCost);
    for (const h of this.h) { h.on = false; h.reach = null; }
    this.mode = 'air'; this.airT = 0; this.jumped = true; this.late = false; this.foot = this.ground = false; this.noGrab = .26; this.cause = 'miss'; // late 要清掉，不然從牆上跳出去還能在半空再跳一次
    this.vx = t[0] * su * C.sidePush + k[0] * C.outPush; this.vz = t[2] * su * C.sidePush + k[2] * C.outPush; this.vy = P * sv; this.peak = this.jumpY = this.y; this.jumpLift = M.phase;
    this.emit('jump', { from: 'wall', load: M.load, lift: M.phase });
  }
}
