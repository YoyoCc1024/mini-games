// 敵人：被時鏽附身的發條造物
import * as THREE from 'three';
import { G, paint, place, merge, ownMat, outline, setTint, PAL } from './gfx.js';
import { clamp, damp, turnTo, angDiff, inArc, R, lerp } from './util.js';

const FROZEN_TINT = 0x8ff0ff;

export class Enemy {
  constructor(game, s, o = {}) {
    this.game = game;
    this.x = s.x; this.z = s.z; this.y = s.h ?? 0;
    this.home = { x: s.x, z: s.z };
    this.vx = 0; this.vz = 0;
    this.r = o.r ?? 0.5;
    this.hpMax = this.hp = o.hp ?? 3;
    this.face = s.face ?? R() * Math.PI * 2;
    this.alive = true; this.team = 'e';
    this.state = 'idle'; this.st = R() * 0.5;
    this.stun = 0; this.frozen = 0; this.flash = 0;
    this.aggro = false;
    this.group = s.group ?? null;
    this.weight = o.weight ?? 1;
    this.sand = o.sand ?? 3;
    this.mat = ownMat({ vc: true, rim: o.rim ?? 0xff8a4a, rimK: 0.4 });
    this.mesh = new THREE.Group();
    this.game.gfx.scene.add(this.mesh);
    const blob = new THREE.Mesh(new THREE.CircleGeometry(this.r * 1.1, 14), new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.3, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; this.blob = blob;
    this.game.gfx.scene.add(blob);
  }
  part(geos, outlineS = 0.06) {
    const m = new THREE.Mesh(merge(geos), this.mat);
    m.castShadow = true;
    if (outlineS) outline(m, outlineS);
    return m;
  }
  get p() { return this.game.player; }
  distP() { return Math.hypot(this.p.x - this.x, this.p.z - this.z); }
  angP() { return Math.atan2(this.p.x - this.x, this.p.z - this.z); }
  canSeeP() {
    if (Math.abs(this.p.y - this.y) > 1.2) return false;
    return this.game.level.lineClear(this.x, this.z, this.p.x, this.p.z, this.y + 0.8);
  }
  setState(s) { this.state = s; this.st = 0; this.didHit = false; }

  update(dt) {
    if (!this.alive) return;
    this.flash = Math.max(0, this.flash - dt);
    if (this.frozen > 0) {
      this.frozen -= dt;
      setTint(this.mat, FROZEN_TINT, 0.5);
      this.place();
      return;
    }
    if (this.stun > 0) {
      this.stun -= dt;
      this.vx = damp(this.vx, 0, 7, dt); this.vz = damp(this.vz, 0, 7, dt);
      this.move(dt);
      this.anim(dt, true);
    } else {
      this.st += dt;
      if (!this.aggro) {
        const d = this.distP();
        if ((d < (this.sight ?? 9) && this.canSeeP()) || (this.group && this.game.groupAwake(this.group))) this.wake();
      }
      this.think(dt);
      this.move(dt);
      this.anim(dt, false);
    }
    let tint = null, a = 0;
    if (this.flash > 0) { tint = 0xffffff; a = 0.7; }
    else if (this.tele) { tint = 0xff7a2a; a = 0.25 + 0.25 * Math.sin(this.st * 40); }
    setTint(this.mat, tint, a);
    this.place();
  }
  wake() { this.aggro = true; if (this.group) this.game.wakeGroup(this.group); }
  think() {}
  anim() {}
  move(dt) {
    const lv = this.game.level;
    const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    if (lv.canStand(nx, this.z, this.y, this.r, !this.flier)) this.x = nx; else this.vx *= -0.3;
    if (lv.canStand(this.x, nz, this.y, this.r, !this.flier)) this.z = nz; else this.vz *= -0.3;
    // 互相推開
    for (const o of this.game.enemies) {
      if (o === this || !o.alive || o.flier !== this.flier) continue;
      const dx = this.x - o.x, dz = this.z - o.z, d = Math.hypot(dx, dz), m = this.r + o.r;
      if (d < m && d > 0.001) {
        const push = (m - d) * 0.5;
        const tx = this.x + dx / d * push, tz = this.z + dz / d * push;
        if (lv.canStand(tx, tz, this.y, this.r, !this.flier)) { this.x = tx; this.z = tz; }
      }
    }
    // 跟主角保持距離
    const p = this.p;
    if (!this.flier && p.state !== 'dodge') {
      const dx = this.x - p.x, dz = this.z - p.z, d = Math.hypot(dx, dz), m = this.r + p.r;
      if (d < m && d > 0.001) {
        const tx = this.x + dx / d * (m - d), tz = this.z + dz / d * (m - d);
        if (lv.canStand(tx, tz, this.y, this.r, true)) { this.x = tx; this.z = tz; }
      }
    }
  }
  steer(angle, speed, dt, turn = 8) {
    this.face = turnTo(this.face, angle, turn * dt);
    this.vx = damp(this.vx, Math.sin(this.face) * speed, 8, dt);
    this.vz = damp(this.vz, Math.cos(this.face) * speed, 8, dt);
  }
  brake(dt, k = 8) { this.vx = damp(this.vx, 0, k, dt); this.vz = damp(this.vz, 0, k, dt); }
  // 回傳 false 表示被擋下
  hurt(dmg, sx, sz, kb = 4, src = 'melee') {
    if (!this.alive) return false;
    if (this.blocks && this.blocks(sx, sz, src)) return false;
    this.hp -= dmg;
    this.flash = 0.12;
    const a = Math.atan2(this.x - sx, this.z - sz);
    const k = kb / this.weight;
    this.vx = Math.sin(a) * k; this.vz = Math.cos(a) * k;
    if (!this.superArmor || this.hp <= 0) { this.stun = Math.max(this.stun, 0.22 + kb * 0.015); this.tele = false; if (this.onStagger) this.onStagger(); }
    if (!this.aggro) this.wake();
    if (this.frozen > 0) this.frozen = Math.max(0.15, this.frozen - 0.25);
    if (this.hp <= 0) this.die();
    return true;
  }
  die() {
    this.alive = false;
    const g = this.game;
    g.fx.debris(this.x, this.y + 0.6, this.z, [PAL.rust, PAL.copper, PAL.brassDark], 14);
    g.fx.poof(this.x, this.y + 0.6, this.z, 0xff9a5a);
    g.dropSand(this.x, this.y, this.z, this.sand);
    if (R() < (this.heartChance ?? 0.16)) g.dropHeart(this.x, this.y, this.z);
    g.audio?.sfx('break');
    this.remove();
    g.onEnemyDead(this);
  }
  remove() {
    this.game.gfx.scene.remove(this.mesh, this.blob);
  }
  place() {
    this.mesh.position.set(this.x, this.y + (this.hover || 0), this.z);
    this.mesh.rotation.y = this.face;
    this.blob.position.set(this.x, this.y + 0.03, this.z);
  }
  // 近戰判定（敵人打主角）
  strike(range, arc, dmg, kb = 9) {
    const p = this.p;
    if (Math.abs(p.y - this.y) > 1.2) return false;
    if (inArc(this.x, this.z, this.face, range, arc, p.x, p.z, p.r)) return p.hurt(dmg, this.x, this.z, { kb });
    return false;
  }
}

// ---------------- 鏽蟲：爬過來撞人 ----------------
export class Crawler extends Enemy {
  constructor(game, s) {
    super(game, s, { hp: 3, r: 0.5, sand: 3 });
    const segs = [];
    for (let i = 0; i < 3; i++) {
      segs.push(paint(place(G.sph(0.32 - i * 0.05, 7, 5), 0, 0.38, -i * 0.38, 0, 1, 0.8, 1.1), i % 2 ? PAL.rust : PAL.copper, 0.2));
      segs.push(paint(place(G.tor(0.26 - i * 0.04, 0.04, 3, 10), 0, 0.38, -i * 0.38), PAL.brassDark));
    }
    for (let i = 0; i < 3; i++) for (const sd of [-1, 1]) segs.push(paint(place(G.box(0.5, 0.06, 0.07), sd * 0.3, 0.18, -i * 0.38, sd * 0.3, 1, 1, 1, 0, sd * 0.4), PAL.brassDark));
    this.body = this.part(segs);
    this.mesh.add(this.body);
    const eye = new THREE.Mesh(G.sph(0.09, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff8a2a }));
    eye.position.set(0, 0.45, 0.3); this.mesh.add(eye);
    this.sight = 8;
  }
  think(dt) {
    const d = this.distP();
    const easy = this.game.easy;
    switch (this.state) {
      case 'idle':
        this.brake(dt, 4);
        if (this.st > 1.5) { this.face += (R() - 0.5) * 2; this.setState('wander'); }
        if (this.aggro) this.setState('chase');
        break;
      case 'wander':
        this.steer(this.face, 1.2, dt, 2);
        if (this.st > 1) this.setState('idle');
        if (this.aggro) this.setState('chase');
        break;
      case 'chase':
        this.steer(this.angP() + Math.sin(this.st * 3) * 0.3, 3.4, dt, 6);
        if (d < 2.8 && this.st > 0.4) { this.setState('wind'); this.tele = true; }
        break;
      case 'wind':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 5 * dt);
        if (this.st > (easy ? 0.75 : 0.5)) { this.tele = false; this.setState('lunge'); this.game.audio?.sfx('lunge'); }
        break;
      case 'lunge':
        this.vx = Math.sin(this.face) * 11 * (1 - this.st / 0.32); this.vz = Math.cos(this.face) * 11 * (1 - this.st / 0.32);
        if (!this.didHit && this.strike(1.0, 1.0, 1, 7)) this.didHit = true;
        if (this.st > 0.32) this.setState('rest');
        break;
      case 'rest':
        this.brake(dt, 6);
        if (this.st > (easy ? 1.0 : 0.7)) this.setState('chase');
        break;
    }
  }
  anim(dt) {
    const b = this.body;
    const k = this.state === 'wind' ? 0.12 : 0;
    b.scale.set(1 + k, 1 - k, 1 + k);
    b.position.x = this.state === 'wind' ? Math.sin(this.st * 60) * 0.04 : 0;
    b.rotation.y = Math.sin(this.st * 10) * 0.08 * Math.min(1, Math.hypot(this.vx, this.vz) / 2);
  }
}

// ---------------- 擺錘兵：正面有盾，要繞到背後 ----------------
export class Soldier extends Enemy {
  constructor(game, s) {
    super(game, s, { hp: 6, r: 0.6, weight: 2.2, sand: 6 });
    this.superArmor = false;
    const body = this.part([
      paint(place(G.cyl(0.38, 0.5, 1.3, 8), 0, 0.85, 0), PAL.copper, 0.15),
      paint(place(G.cyl(0.42, 0.42, 0.14, 8), 0, 1.5, 0), PAL.brassDark),
      paint(place(G.cyl(0.34, 0.34, 0.12, 12), 0, 1.85, 0, 0, 1, 1, 1, Math.PI / 2), PAL.cream), // 鐘面
      paint(place(G.cyl(0.36, 0.36, 0.42, 12), 0, 1.85, -0.12, 0, 1, 1, 1, Math.PI / 2), PAL.brass),
      paint(place(G.box(0.18, 0.4, 0.2), -0.16, 0.12, 0), PAL.brassDark),
      paint(place(G.box(0.18, 0.4, 0.2), 0.16, 0.12, 0), PAL.brassDark),
    ]);
    this.mesh.add(body);
    this.bodyM = body;
    // 盾
    const shield = this.part([
      paint(place(G.cyl(0.62, 0.62, 0.1, 10), 0, 0, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brass),
      paint(place(G.tor(0.6, 0.06, 4, 14), 0, 0, 0.05), PAL.brassDark),
      paint(place(G.gear(0.2, 0.12, 8, 0.07), 0, 0, 0.08, 0, 1, 1, 1, Math.PI / 2), PAL.copper),
    ]);
    shield.position.set(-0.35, 0.95, 0.55);
    this.mesh.add(shield);
    this.shield = shield;
    // 擺錘
    const arm = new THREE.Group();
    arm.position.set(0.5, 1.5, 0);
    const pend = this.part([
      paint(place(G.cyl(0.05, 0.05, 1.5, 6), 0, -0.75, 0), PAL.brassDark),
      paint(place(G.cyl(0.36, 0.36, 0.12, 12), 0, -1.55, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brass),
      paint(place(G.tor(0.36, 0.05, 4, 14), 0, -1.55, 0), PAL.copper),
    ]);
    arm.add(pend);
    this.mesh.add(arm);
    this.arm = arm;
    const eye = new THREE.Mesh(G.sph(0.07, 6, 4), new THREE.MeshBasicMaterial({ color: 0xff8a2a }));
    eye.position.set(0, 1.86, 0.36); this.mesh.add(eye);
    this.sight = 9;
  }
  blocks(sx, sz, src) {
    if (this.frozen > 0 || this.stun > 0.05 || this.state === 'swing' || this.state === 'rec') return false;
    const a = Math.atan2(sx - this.x, sz - this.z);
    if (Math.abs(angDiff(this.face, a)) < 1.05) {
      this.game.fx.spark(this.x + Math.sin(this.face) * 0.7, this.y + 1.0, this.z + Math.cos(this.face) * 0.7, 0xffe7a0, 8);
      this.game.audio?.sfx('clang');
      this.shieldKick = 0.15;
      if (src === 'melee') { const p = this.p; p.vx = Math.sin(a) * 7; p.vz = Math.cos(a) * 7; }
      this.game.onBlocked?.(this);
      return true;
    }
    return false;
  }
  think(dt) {
    const d = this.distP();
    const easy = this.game.easy;
    switch (this.state) {
      case 'idle':
        this.brake(dt);
        if (this.aggro) this.setState('chase');
        break;
      case 'chase':
        this.steer(this.angP(), d > 2.2 ? 2.1 : 0, dt, 1.8);
        if (d < 2.7 && Math.abs(angDiff(this.face, this.angP())) < 0.6 && this.st > 0.6) { this.setState('wind'); this.tele = true; }
        break;
      case 'wind':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 1.2 * dt);
        if (this.st > (easy ? 1.0 : 0.72)) { this.tele = false; this.setState('swing'); this.game.audio?.sfx('whoosh'); }
        break;
      case 'swing':
        if (!this.didHit && this.st > 0.08 && this.strike(2.9, 1.35, 2, 11)) this.didHit = true;
        if (this.st > 0.26) { this.setState('rec'); this.game.gfx.addShake(0.15); }
        break;
      case 'rec':
        this.brake(dt);
        if (this.st > (easy ? 1.3 : 1.0)) this.setState('chase');
        break;
    }
  }
  anim(dt) {
    let target = 0.25;
    if (this.state === 'wind') target = -1.6 - Math.sin(this.st * 30) * 0.05;
    else if (this.state === 'swing') target = 1.9;
    else if (this.state === 'rec') target = lerp(1.9, 0.25, Math.min(1, this.st / 0.9));
    else target = Math.sin(this.st * 2.4) * 0.35;
    this.arm.rotation.x = damp(this.arm.rotation.x, -target, this.state === 'swing' ? 30 : 8, dt);
    this.arm.rotation.z = 0.2;
    this.shieldKick = Math.max(0, (this.shieldKick || 0) - dt);
    this.shield.position.z = 0.55 - this.shieldKick;
    const walk = Math.hypot(this.vx, this.vz);
    this.bodyM.rotation.z = Math.sin(this.st * 7) * 0.05 * Math.min(1, walk);
  }
}

// ---------------- 彈簧砲：拋射彈簧球 ----------------
export class Turret extends Enemy {
  constructor(game, s) {
    super(game, s, { hp: 4, r: 0.6, weight: 99, sand: 5 });
    this.superArmor = true;
    const parts = [paint(place(G.cyl(0.6, 0.75, 0.5, 8), 0, 0.25, 0), PAL.stone, 0.1)];
    for (let i = 0; i < 5; i++) parts.push(paint(place(G.tor(0.3, 0.06, 4, 10), 0, 0.6 + i * 0.16, 0, 0, 1, 1, 1, Math.PI / 2), i % 2 ? PAL.brass : PAL.brassDark));
    this.base = this.part(parts);
    this.mesh.add(this.base);
    const cup = this.part([
      paint(place(G.cyl(0.42, 0.25, 0.35, 10), 0, 0, 0), PAL.copper),
      paint(place(G.sph(0.08, 6, 4), 0, 0.05, 0.35), 0xff8a2a),
    ]);
    cup.position.y = 1.5;
    this.mesh.add(cup); this.cup = cup;
    this.sight = 12;
    this.cd = 1 + R();
  }
  think(dt) {
    this.brake(dt, 20);
    if (!this.aggro) return;
    this.face = turnTo(this.face, this.angP(), 3 * dt);
    this.cd -= dt;
    if (this.cd < 0.5) this.tele = true;
    if (this.cd <= 0 && this.canSeeP() && this.distP() < 13) {
      this.tele = false;
      this.cd = this.game.easy ? 3.4 : 2.6;
      this.game.spawnLob(this, this.p.x + this.p.vx * 0.35, this.p.z + this.p.vz * 0.35);
      this.squash = 0.3;
    } else if (this.cd <= 0) this.cd = 0.5;
  }
  anim(dt) {
    this.squash = Math.max(0, (this.squash || 0) - dt);
    const s = this.tele ? 0.75 : 1 + this.squash;
    this.base.scale.y = damp(this.base.scale.y, s, 14, dt);
    this.cup.position.y = 0.6 + 0.9 * this.base.scale.y;
  }
}

// ---------------- 碎秒蝠：成群亂飛 ----------------
export class Bat extends Enemy {
  constructor(game, s) {
    super(game, s, { hp: 1, r: 0.4, sand: 1, rim: 0xb07aff });
    this.flier = true; this.hover = 1.2;
    this.heartChance = 0.06;
    const body = this.part([
      paint(place(G.ico(0.22, 0), 0, 0, 0), 0x6b4fa8),
      paint(place(G.sph(0.06, 5, 4), 0.08, 0.06, 0.18), 0xffd27a),
      paint(place(G.sph(0.06, 5, 4), -0.08, 0.06, 0.18), 0xffd27a),
    ], 0.08);
    this.mesh.add(body);
    this.wings = [];
    for (const sd of [-1, 1]) {
      const w = this.part([paint(place(G.gear(0.28, 0.04, 7, 0.08), sd * 0.3, 0, 0, 0, 1, 1, 1, 0, 0), 0x9c84d8)], 0);
      this.mesh.add(w); this.wings.push(w);
    }
    this.sight = 10;
    this.phase = R() * 10;
  }
  think(dt) {
    const d = this.distP();
    this.phase += dt;
    switch (this.state) {
      case 'idle':
        this.steer(this.face + Math.sin(this.phase * 2) * 2, 1.5, dt, 3);
        if (this.aggro) this.setState('orbit');
        break;
      case 'orbit': {
        const a = this.angP() + Math.PI / 2 + Math.sin(this.phase * 1.3) * 0.9;
        const want = d > 3.5 ? this.angP() : a;
        this.steer(want, 5, dt, 5);
        if (this.st > 1.4 + R() * 1.5 && d < 5) { this.setState('dive'); this.tele = true; }
        break;
      }
      case 'dive':
        if (this.st < 0.3) { this.brake(dt, 12); this.face = turnTo(this.face, this.angP(), 8 * dt); }
        else {
          this.tele = false;
          this.vx = Math.sin(this.face) * 10; this.vz = Math.cos(this.face) * 10;
          if (!this.didHit && this.strike(0.8, 1.2, 1, 5)) this.didHit = true;
        }
        if (this.st > 0.65) this.setState('orbit');
        break;
    }
  }
  anim(dt) {
    const f = Math.sin(this.st * 30 + this.phase) * 0.6;
    this.wings[0].rotation.z = f; this.wings[1].rotation.z = -f;
    this.hover = 1.2 + Math.sin(this.phase * 3) * 0.2;
  }
}

// ---------------- 鏽甲衛：盔甲要用齒輪打掉 ----------------
export class Armored extends Enemy {
  constructor(game, s) {
    super(game, s, { hp: 7, r: 0.75, weight: 3, sand: 10 });
    this.armor = true;
    this.superArmor = true;
    const core = this.part([
      paint(place(G.sph(0.6, 8, 6), 0, 1.0, 0, 0, 1, 1.1, 1), PAL.rust, 0.2),
      paint(place(G.box(0.3, 0.6, 0.3), -0.3, 0.3, 0), PAL.brassDark),
      paint(place(G.box(0.3, 0.6, 0.3), 0.3, 0.3, 0), PAL.brassDark),
      paint(place(G.sph(0.12, 6, 4), 0, 1.25, 0.55), 0xff7a2a),
    ]);
    this.mesh.add(core);
    this.core = core;
    const armor = this.part([
      paint(place(G.box(1.5, 1.1, 1.3), 0, 1.0, 0.0), 0x6c6f8f, 0.15),
      paint(place(G.box(1.6, 0.18, 1.4), 0, 1.6, 0), 0x50536f),
      paint(place(G.cyl(0.25, 0.25, 1.7, 6), 0, 1.0, 0, 0, 1, 1, 1, 0, Math.PI / 2), 0x50536f),
    ]);
    this.mesh.add(armor);
    this.armorM = armor;
    const arms = [];
    for (const sd of [-1, 1]) {
      const a = new THREE.Group();
      a.position.set(sd * 0.95, 1.3, 0);
      a.add(this.part([paint(place(G.box(0.4, 1.2, 0.4), 0, -0.55, 0), 0x50536f), paint(place(G.box(0.55, 0.4, 0.55), 0, -1.2, 0), PAL.rust)]));
      this.mesh.add(a); arms.push(a);
    }
    this.arms = arms;
    this.sight = 8;
  }
  blocks(sx, sz, src) {
    if (this.armor && src !== 'gear') {
      this.game.fx.spark(this.x, this.y + 1.1, this.z, 0xd0d8ff, 8);
      this.game.audio?.sfx('clang');
      this.game.onBlocked?.(this);
      return true;
    }
    if (this.armor && src === 'gear') {
      this.armor = false;
      this.superArmor = false;
      this.game.fx.debris(this.x, this.y + 1.2, this.z, [0x6c6f8f, 0x50536f], 20);
      this.game.audio?.sfx('break');
      this.armorM.visible = false;
      this.stun = 1.2;
      return true;
    }
    return false;
  }
  think(dt) {
    const d = this.distP();
    const easy = this.game.easy;
    switch (this.state) {
      case 'idle': this.brake(dt); if (this.aggro) this.setState('chase'); break;
      case 'chase':
        this.steer(this.angP(), this.armor ? 1.6 : 2.6, dt, 2.5);
        if (d < 3 && this.st > 0.5) { this.setState('wind'); this.tele = true; }
        break;
      case 'wind':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 2 * dt);
        if (this.st > (easy ? 1.1 : 0.85)) { this.tele = false; this.setState('slam'); }
        break;
      case 'slam':
        if (!this.didHit && this.st > 0.1) {
          this.didHit = true;
          const fx = this.x + Math.sin(this.face) * 1.6, fz = this.z + Math.cos(this.face) * 1.6;
          this.game.fx.ring(fx, this.y, fz, 0xffb070, 2.2, 0.4);
          this.game.fx.dust(fx, this.y, fz, 12);
          this.game.gfx.addShake(0.35);
          this.game.audio?.sfx('slam');
          const p = this.p;
          if (Math.hypot(p.x - fx, p.z - fz) < 2.0 + p.r && Math.abs(p.y - this.y) < 1) p.hurt(2, fx, fz, { kb: 10 });
        }
        if (this.st > 0.3) this.setState('rec');
        break;
      case 'rec': this.brake(dt); if (this.st > (easy ? 1.4 : 1.1)) this.setState('chase'); break;
    }
  }
  anim(dt) {
    let t = 0;
    if (this.state === 'wind') t = -2.4;
    else if (this.state === 'slam') t = 0.6;
    else t = Math.sin(this.st * 4) * 0.2;
    for (const a of this.arms) a.rotation.x = damp(a.rotation.x, t, this.state === 'slam' ? 30 : 8, dt);
  }
}

export const ENEMY_TYPES = { crawler: Crawler, soldier: Soldier, turret: Turret, bat: Bat, armored: Armored };
