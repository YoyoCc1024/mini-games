// 四個頭目
import * as THREE from 'three';
import { G, paint, place, merge, ownMat, mat, outline, setTint, PAL } from './gfx.js';
import { clamp, damp, turnTo, angDiff, inArc, R, lerp } from './util.js';
import { Enemy, Crawler, Bat } from './enemies.js';

class Boss extends Enemy {
  constructor(game, s, o) {
    super(game, s, { ...o, sand: o.sand ?? 30 });
    this.boss = true; this.name = o.name; this.superArmor = true; this.weight = 99;
    this.heartChance = 0; this.started = false; this.phase = 1;
    this.solid = true;
    this.lineMk = null;
  }
  start() { this.started = true; this.aggro = true; this.setState('idle'); this.game.boss = this; this.game.audio?.music(this.music || 'boss'); }
  wake() {}
  updateBar() { this.game.hud.boss(this.alive ? this.name : null, this.hp / this.hpMax); }
  update(dt) {
    if (!this.started) { this.anim(dt, false); this.place(); return; }
    super.update(dt);
  }
  die() {
    this.alive = false;
    const g = this.game;
    g.hud.boss(null);
    g.audio?.sfx('bossDie');
    g.gfx.addShake(1);
    g.hitstop = 0.25;
    for (let i = 0; i < 4; i++) setTimeout(() => g.fx.debris(this.x + (R() - 0.5) * 2, this.y + 1 + R() * 2, this.z + (R() - 0.5) * 2, [PAL.rust, PAL.copper, PAL.brass, 0xffd27a], 20), i * 120);
    g.fx.poof(this.x, this.y + 1.5, this.z, 0xffd27a);
    g.fx.ring(this.x, this.y, this.z, 0xffd27a, 8, 1.2);
    g.dropSand(this.x, this.y, this.z, this.sand);
    this.clearMarks?.();
    this.remove();
    g.boss = null;
    g.audio?.music(g.L.music);
    g.onEnemyDead(this);
    g.L.onBossDead?.(g, this);
  }
  // 地上的預警線
  markLine(len, w = 1.4) {
    this.clearMarks();
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.35, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    const grp = new THREE.Group(); grp.add(m); m.position.z = len / 2;
    grp.position.set(this.x, this.y + 0.05, this.z); grp.rotation.y = this.face;
    this.game.gfx.scene.add(grp); this.lineMk = grp;
  }
  markCircle(x, z, r) {
    this.clearMarks();
    const m = new THREE.Mesh(new THREE.RingGeometry(r * 0.85, r, 32), new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, this.y + 0.06, z);
    const f = new THREE.Mesh(new THREE.CircleGeometry(r * 0.85, 32), new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.15, depthWrite: false }));
    f.rotation.x = -Math.PI / 2; f.position.set(x, this.y + 0.05, z);
    const grp = new THREE.Group(); grp.add(m, f);
    this.game.gfx.scene.add(grp); this.lineMk = grp;
  }
  clearMarks() { if (this.lineMk) { this.game.gfx.scene.remove(this.lineMk); this.lineMk = null; } }
  remove() { super.remove(); this.clearMarks(); }
  hitWall(nx, nz) { return !this.game.level.canStand(nx, nz, this.y, this.r, true); }
}

// ================= 鏽獅舞 =================
export class LionBoss extends Boss {
  constructor(game, s) {
    super(game, s, { hp: 44, r: 1.2, name: '鏽獅舞', rim: 0xffa05a });
    this.music = 'boss1';
    const red = 0xc0303a, gold = 0xf0b040, white = 0xf6efe0, green = 0x2f9a6a;
    // 頭：大圓頭、大眼睛、獨角、額頭鏡子、會開合的下顎
    const head = this.part([
      paint(place(G.sph(0.95, 12, 9), 0, 0.15, 0, 0, 1.05, 0.95, 1.0), red, 0.08),
      paint(place(G.sph(0.42, 10, 8), 0.42, 0.45, 0.72), white),
      paint(place(G.sph(0.42, 10, 8), -0.42, 0.45, 0.72), white),
      paint(place(G.sph(0.2, 8, 6), 0.45, 0.45, 1.05), 0x1a1020),
      paint(place(G.sph(0.2, 8, 6), -0.45, 0.45, 1.05), 0x1a1020),
      paint(place(G.box(0.55, 0.14, 0.3), 0.42, 0.82, 0.78, 0, 1, 1, 1, 0.3, 0.15), green),
      paint(place(G.box(0.55, 0.14, 0.3), -0.42, 0.82, 0.78, 0, 1, 1, 1, 0.3, -0.15), green),
      paint(place(G.cone(0.16, 0.7, 6), 0, 1.15, 0.35, 0, 1, 1, 1, 0.5), gold),
      paint(place(G.cyl(0.18, 0.18, 0.06, 10), 0, 0.88, 0.85, 0, 1, 1, 1, 1.2), 0xd8f0ff),
      paint(place(G.box(1.5, 0.35, 0.9), 0, -0.3, 0.55), red),
      paint(place(G.box(1.55, 0.12, 0.95), 0, -0.12, 0.6), gold),
      paint(place(G.sph(0.22, 8, 6), 0, 0.05, 1.05), 0xff8a5a),
    ], 0.035);
    for (let i = 0; i < 6; i++) head.add(this.part([paint(place(G.box(0.12, 0.16, 0.1), -0.55 + i * 0.22, -0.48, 0.98), white)], 0));
    // 下顎
    const jaw = new THREE.Group(); jaw.position.set(0, -0.45, 0.2);
    jaw.add(this.part([
      paint(place(G.box(1.3, 0.22, 0.95), 0, -0.1, 0.45), red),
      paint(place(G.box(1.35, 0.08, 1.0), 0, 0.02, 0.48), gold),
      paint(place(G.cone(0.35, 0.8, 6), 0, -0.55, 0.5, 0, 1, 1, 1, Math.PI), white),
    ], 0.035));
    for (let i = 0; i < 5; i++) jaw.add(this.part([paint(place(G.box(0.12, 0.14, 0.1), -0.45 + i * 0.22, 0.12, 0.88), white)], 0));
    head.add(jaw); this.jawG = jaw;
    // 鬃毛：彩色毛球
    const mane = [];
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2;
      mane.push(paint(place(G.ico(0.2, 0), Math.sin(a) * 1.0, 0.15 + Math.cos(a) * 0.95, -0.25), [gold, white, 0xff5f7a, green][i % 4]));
    }
    head.add(this.part(mane, 0));
    this.head = new THREE.Group(); this.head.add(head); this.head.position.set(0, 1.9, 0.9);
    this.mesh.add(this.head);
    this.jaw = head;
    // 身體（布）：金色鱗片花紋＋白色毛邊
    this.segs = [];
    for (let i = 0; i < 4; i++) {
      const parts = [paint(place(G.box(1.55 - i * 0.12, 1.0, 0.92), 0, 0, 0), i % 2 ? red : 0xd04048, 0.06)];
      for (let k = 0; k < 3; k++) parts.push(paint(place(G.cone(0.2, 0.3, 4), -0.45 + k * 0.45, 0.52, 0, Math.PI / 4), gold));
      parts.push(paint(place(G.box(1.65 - i * 0.12, 0.2, 0.96), 0, -0.48, 0), white));
      const seg = this.part(parts, 0.035);
      seg.position.set(0, 1.6 - i * 0.05, 0.1 - i * 0.85);
      this.mesh.add(seg); this.segs.push(seg);
    }
    const tail = this.part([paint(place(G.cone(0.3, 0.9, 6), 0, 0.1, -0.5, 0, 1, 1, 1, -Math.PI / 2 - 0.4), white), paint(place(G.ico(0.18, 0), 0, 0.45, -0.85), gold)], 0);
    this.segs[3].add(tail);
    // 舞者的腿：紅褲金邊、黑鞋
    this.legs = [];
    for (const [x, z] of [[-0.45, 0.6], [0.45, 0.6], [-0.45, -2.0], [0.45, -2.0]]) {
      const l = this.part([
        paint(place(G.cyl(0.17, 0.14, 0.9, 7), 0, -0.45, 0), red),
        paint(place(G.cyl(0.18, 0.18, 0.08, 7), 0, -0.85, 0), gold),
        paint(place(G.box(0.3, 0.18, 0.45), 0, -1.05, 0.08), 0x1a1020),
      ], 0.05);
      l.position.set(x, 1.2, z); this.mesh.add(l); this.legs.push(l);
    }
    this.lastAtk = '';
  }
  start() { super.start(); this.cd = 1.2; }
  pick() {
    const d = this.distP();
    const p2 = this.phase === 2;
    if (d < 3.6 && this.lastAtk !== 'bite') return 'bite';
    if (d > 5 && R() < 0.55) return 'charge';
    if (R() < 0.45) return 'leap';
    return d < 5 ? 'bite' : 'charge';
  }
  think(dt) {
    const easy = this.game.easy;
    const spd = this.phase === 2 ? 1.25 : 1;
    if (this.phase === 1 && this.hp <= this.hpMax / 2) {
      this.phase = 2; this.setState('roar'); this.game.audio?.sfx('roar'); this.game.gfx.addShake(0.6);
      return;
    }
    switch (this.state) {
      case 'idle':
        this.steer(this.angP(), this.distP() > 4 ? 3.2 : 0.5, dt, 3);
        if (this.st > (easy ? 1.2 : 0.8) / spd) { const a = this.pick(); this.lastAtk = a; this.setState(a + 'W'); this.tele = true; }
        break;
      case 'roar':
        this.brake(dt, 10);
        if (this.st > 0.4 && !this.didHit) {
          this.didHit = true;
          this.game.fx.ring(this.x, this.y, this.z, 0xff9a5a, 6, 0.6);
          for (const o of [-1, 1]) {
            const s = { x: this.x + o * 3, z: this.z + 2, h: this.y };
            if (this.game.level.canStand(s.x, s.z, this.y, 0.5, true)) { const c = new Crawler(this.game, s); c.aggro = true; this.game.enemies.push(c); this.game.fx.poof(s.x, this.y + 0.5, s.z, 0xff9a5a); }
          }
        }
        if (this.st > 1.4) this.setState('idle');
        break;
      // 衝撞
      case 'chargeW':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 4 * dt);
        if (this.st > 0.15 && !this.lineMk) this.markLine(14, 2.4);
        if (this.lineMk) { this.lineMk.position.set(this.x, this.y + 0.05, this.z); this.lineMk.rotation.y = this.face; }
        if (this.st > (easy ? 1.2 : 0.9) / spd) { this.tele = false; this.clearMarks(); this.setState('charge'); this.game.audio?.sfx('charge'); this.charges = (this.charges || 0) + 1; }
        break;
      case 'charge': {
        const sp = 15 * spd;
        const nx = this.x + Math.sin(this.face) * sp * dt, nz = this.z + Math.cos(this.face) * sp * dt;
        if (this.hitWall(nx, nz) || this.st > 1.6) {
          this.vx = this.vz = 0;
          if (this.st <= 1.6) { this.game.gfx.addShake(0.6); this.game.audio?.sfx('slam'); this.game.fx.debris(nx, this.y + 1, nz, [0x8a7a9a, PAL.rust], 16); this.setState('dazed'); }
          else this.setState('idle');
          this.charges = this.charges || 0;
          break;
        }
        this.vx = Math.sin(this.face) * sp; this.vz = Math.cos(this.face) * sp;
        if (!this.didHit && this.strike(1.8, 0.9, 2, 14)) this.didHit = true;
        if (this.st % 0.12 < dt) this.game.fx.dust(this.x, this.y, this.z, 3);
        break;
      }
      case 'dazed':
        this.brake(dt, 6);
        if (this.st % 0.3 < dt) this.game.fx.burst(this.x, this.y + 3, this.z, 3, { color: 0xffe07a, speed: 2, lift: 1, life: 0.6, g: 0 });
        if (this.st > (this.phase === 2 && this.charges % 2 === 1 ? 0.4 : 1.7)) {
          if (this.phase === 2 && this.charges % 2 === 1) { this.setState('chargeW'); this.tele = true; }
          else { this.setState('idle'); this.charges = 0; }
        }
        break;
      // 咬
      case 'biteW':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 5 * dt);
        if (this.st > (easy ? 0.75 : 0.55) / spd) { this.tele = false; this.setState('bite'); this.game.audio?.sfx('whoosh'); }
        break;
      case 'bite':
        this.vx = Math.sin(this.face) * 8 * (1 - this.st / 0.3); this.vz = Math.cos(this.face) * 8 * (1 - this.st / 0.3);
        if (!this.didHit && this.st > 0.08 && this.strike(3.0, 1.1, 1, 9)) this.didHit = true;
        if (this.st > 0.3) this.setState('rest');
        break;
      // 跳起砸地
      case 'leapW':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 5 * dt);
        if (this.st > (easy ? 0.7 : 0.5) / spd) {
          this.tele = false;
          const p = this.p;
          let tx = p.x + p.vx * 0.3, tz = p.z + p.vz * 0.3;
          if (!this.game.level.canStand(tx, tz, this.y, this.r, true)) { tx = p.x; tz = p.z; }
          this.leap = { sx: this.x, sz: this.z, tx, tz, T: easy ? 1.15 : 0.95 };
          this.markCircle(tx, tz, 3.2);
          this.setState('leap'); this.game.audio?.sfx('jump');
          this.untargetable = true;
        }
        break;
      case 'leap': {
        const L = this.leap, u = Math.min(1, this.st / L.T);
        this.x = lerp(L.sx, L.tx, u); this.z = lerp(L.sz, L.tz, u);
        this.hover = Math.sin(u * Math.PI) * 6;
        this.vx = this.vz = 0;
        if (u >= 1) {
          this.hover = 0; this.untargetable = false; this.clearMarks();
          this.game.fx.ring(this.x, this.y, this.z, 0xffb070, 3.6, 0.5);
          this.game.fx.dust(this.x, this.y, this.z, 18);
          this.game.gfx.addShake(0.7); this.game.audio?.sfx('slam');
          const p = this.p;
          if (Math.hypot(p.x - this.x, p.z - this.z) < 3.2 + p.r && Math.abs(p.y - this.y) < 1.2) p.hurt(2, this.x, this.z, { kb: 12 });
          this.setState('rest');
        }
        break;
      }
      case 'rest':
        this.brake(dt);
        if (this.st > (easy ? 1.1 : 0.8) / spd) this.setState('idle');
        break;
    }
  }
  anim(dt) {
    const t = this.game.time;
    const moving = Math.hypot(this.vx, this.vz);
    const run = this.state === 'charge' ? 3 : Math.min(1, moving / 3);
    for (let i = 0; i < 4; i++) this.legs[i].rotation.x = Math.sin(t * (6 + run * 6) + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.5 * run;
    for (let i = 0; i < 4; i++) this.segs[i].position.x = Math.sin(t * 3 - i * 0.8) * 0.15 * (1 + run);
    let hy = 1.9 + Math.sin(t * 2.5) * 0.08, hr = 0;
    if (this.state === 'chargeW' || this.state === 'leapW') { hy = 1.4; hr = 0.3; this.mesh.position.x += Math.sin(t * 50) * 0.03; }
    if (this.state === 'biteW') { hy = 2.3; hr = -0.4; }
    if (this.state === 'bite') { hy = 1.7; hr = 0.4; }
    if (this.state === 'dazed') { hr = Math.sin(t * 6) * 0.3; hy = 1.5; }
    if (this.state === 'roar') { hy = 2.5; hr = -0.6; }
    let jo = 0.1 + Math.max(0, Math.sin(t * 3)) * 0.1;
    if (this.state === 'biteW' || this.state === 'roar' || this.state === 'chargeW') jo = 0.7;
    if (this.state === 'bite') jo = 0.05;
    if (this.state === 'dazed') jo = 0.45;
    this.jawG.rotation.x = damp(this.jawG.rotation.x, jo, 14, dt);
    this.head.position.y = damp(this.head.position.y, hy, 10, dt);
    this.head.rotation.x = damp(this.head.rotation.x, hr, 10, dt);
    this.head.rotation.z = this.state === 'dazed' ? Math.sin(t * 5) * 0.25 : Math.sin(t * 1.7) * 0.08;
  }
}

// ================= 河閘守衛 =================
export class CrabBoss extends Boss {
  constructor(game, s) {
    super(game, s, { hp: 32, r: 1.5, name: '河閘守衛', rim: 0x7ad0ff });
    this.music = 'boss2';
    const shell = 0x4a6a7a, iron = 0x3a4250;
    this.shell = this.part([
      paint(place(G.sph(1.6, 10, 6), 0, 1.4, 0, 0, 1, 0.6, 1), shell, 0.1),
      paint(place(G.cyl(1.65, 1.7, 0.3, 14), 0, 1.15, 0), iron),
      paint(place(G.gear(0.6, 0.2, 10, 0.15), 0, 2.3, 0), PAL.copper),
      paint(place(G.box(2.6, 0.2, 0.3), 0, 1.6, 1.2), iron),
      paint(place(G.box(2.6, 0.2, 0.3), 0, 1.6, -1.2), iron),
    ]);
    this.mesh.add(this.shell);
    const belly = this.part([paint(place(G.cyl(1.3, 1.4, 0.4, 12), 0, 0.8, 0), 0xe8c8a0), paint(place(G.sph(0.25, 8, 6), 0, 0.85, 1.2), 0xff6a3a)]);
    this.mesh.add(belly); this.belly = belly;
    this.eyes = [];
    for (const sd of [-1, 1]) {
      const e = this.part([paint(place(G.cyl(0.08, 0.08, 0.7, 5), 0, 0.35, 0), iron), paint(place(G.sph(0.18, 6, 5), 0, 0.75, 0), 0xffd27a)]);
      e.position.set(sd * 0.5, 1.9, 1.2); this.mesh.add(e); this.eyes.push(e);
    }
    this.claws = [];
    for (const sd of [-1, 1]) {
      const c = new THREE.Group();
      c.position.set(sd * 1.6, 1.0, 0.9);
      c.add(this.part([paint(place(G.box(0.35, 0.35, 1.4), 0, 0, 0.6), shell), paint(place(G.box(0.7, 0.5, 0.9), 0, 0, 1.5), iron), paint(place(G.box(0.2, 0.25, 0.8), sd * 0.25, 0.25, 2.1, sd * 0.3), iron)]));
      this.mesh.add(c); this.claws.push(c);
    }
    this.legs = [];
    for (let i = 0; i < 6; i++) {
      const sd = i < 3 ? -1 : 1, k = i % 3;
      const l = this.part([paint(place(G.box(1.1, 0.15, 0.15), sd * 0.55, 0, 0, 0, 1, 1, 1, 0, sd * -0.6), iron)], 0);
      l.position.set(sd * 1.3, 0.8, -0.6 + k * 0.6); this.mesh.add(l); this.legs.push(l);
    }
    this.flipped = 0;
  }
  start() { super.start(); this.cd = 1.5; }
  blocks(sx, sz, src) {
    if (this.flipped > 0) return false;
    this.game.fx.spark(this.x, this.y + 1.6, this.z, 0xbfe8ff, 6);
    this.game.audio?.sfx('clang');
    if (!this.hintShown) { this.hintShown = true; this.game.L.events?.crabHint?.(this.game); }
    return true;
  }
  flip() {
    if (!this.alive || this.flipped > 0) return;
    this.flipped = this.game.easy ? 6.5 : 5;
    this.setState('flip'); this.tele = false; this.clearMarks();
    this.game.fx.splash(this.x, this.y + 0.5, this.z);
    this.game.fx.splash(this.x + 1, this.y + 0.5, this.z - 1);
    this.game.gfx.addShake(0.6); this.game.audio?.sfx('splashBig');
  }
  think(dt) {
    const easy = this.game.easy;
    if (this.phase === 1 && this.hp <= this.hpMax / 2) this.phase = 2;
    if (this.flipped > 0) {
      this.flipped -= dt; this.brake(dt, 6);
      if (this.flipped <= 0) { this.setState('idle'); this.game.L.onCrabRight?.(this.game); }
      return;
    }
    const d = this.distP();
    switch (this.state) {
      case 'idle': case 'flip': {
        // 橫著走，對準主角
        const side = this.angP() + Math.PI / 2;
        const want = d > 5 ? this.angP() : side;
        this.vx = damp(this.vx, Math.sin(want) * 2.2 * (Math.sin(this.st * 0.8) > 0 ? 1 : -1) * (d > 5 ? 0 : 1) + (d > 5 ? Math.sin(this.angP()) * 2 : 0), 4, dt);
        this.vz = damp(this.vz, Math.cos(want) * 2.2 * (Math.sin(this.st * 0.8) > 0 ? 1 : -1) * (d > 5 ? 0 : 1) + (d > 5 ? Math.cos(this.angP()) * 2 : 0), 4, dt);
        this.face = turnTo(this.face, this.angP(), 2 * dt);
        if (this.st > (easy ? 1.6 : 1.1)) {
          const a = d < 4 ? 'claw' : (R() < 0.5 || this.phase === 1 ? 'bubbles' : 'bolts');
          this.setState(a + 'W'); this.tele = true;
        }
        break;
      }
      case 'clawW':
        this.brake(dt, 10); this.face = turnTo(this.face, this.angP(), 3 * dt);
        if (this.st > (easy ? 0.95 : 0.7)) { this.tele = false; this.setState('claw'); this.game.audio?.sfx('whoosh'); }
        break;
      case 'claw':
        if (!this.didHit && this.st > 0.1 && this.strike(4.0, 1.6, 2, 12)) this.didHit = true;
        if (this.st > 0.35) this.setState('rest');
        break;
      case 'bubblesW':
        this.brake(dt, 10);
        if (this.st > 0.6) { this.tele = false; this.setState('bubbles'); this.n = 0; }
        break;
      case 'bubbles':
        if (this.st > this.n * 0.35 && this.n < (this.phase === 2 ? 5 : 3)) {
          const p = this.p;
          this.game.spawnLob({ x: this.x, z: this.z, y: this.y + 0.6, alive: true }, p.x + (R() - 0.5) * 3, p.z + (R() - 0.5) * 3);
          this.n++;
        }
        if (this.st > 2) this.setState('rest');
        break;
      case 'boltsW':
        this.brake(dt, 10);
        if (this.st > 0.7) { this.tele = false; this.setState('bolts'); }
        break;
      case 'bolts':
        if (!this.didHit) {
          this.didHit = true;
          for (let i = -2; i <= 2; i++) this.game.spawnBolt(this.x, this.y + 1.2, this.z, this.angP() + i * 0.22, { sp: 8, color: 0x7ad0ff, emissive: 0x104060, geo: new THREE.IcosahedronGeometry(0.3, 0), src: this });
          this.game.audio?.sfx('shoot');
        }
        if (this.st > 0.5) this.setState('rest');
        break;
      case 'rest':
        this.brake(dt);
        if (this.st > (easy ? 1.2 : 0.8)) this.setState('idle');
        break;
    }
  }
  anim(dt) {
    const t = this.game.time;
    const fl = this.flipped > 0;
    this.mesh.rotation.z = damp(this.mesh.rotation.z, fl ? Math.PI * 0.92 : 0, 6, dt);
    this.mesh.position.y += fl ? 2.4 : 0;
    const moving = Math.hypot(this.vx, this.vz);
    for (let i = 0; i < 6; i++) this.legs[i].rotation.y = Math.sin(t * 10 + i) * 0.4 * Math.min(1, moving + (fl ? 1 : 0));
    let cl = 0;
    if (this.state === 'clawW') cl = -0.9;
    if (this.state === 'claw') cl = 1.1;
    this.claws[0].rotation.y = damp(this.claws[0].rotation.y, -cl, 12, dt);
    this.claws[1].rotation.y = damp(this.claws[1].rotation.y, cl, 12, dt);
    for (const e of this.eyes) e.rotation.z = Math.sin(t * 3 + e.position.x) * 0.2;
  }
  place() { super.place(); if (this.flipped > 0) this.mesh.position.y = this.y + 2.0; }
}

// ================= 擺鐘騎士 =================
export class KnightBoss extends Boss {
  constructor(game, s) {
    super(game, s, { hp: 54, r: 1.0, name: '擺鐘騎士', rim: 0xffd2a0 });
    this.music = 'boss3';
    const armor = 0x6a6080, gold = 0xd9a441;
    this.body = this.part([
      paint(place(G.cyl(0.6, 0.8, 1.8, 8), 0, 1.6, 0), armor, 0.08),
      paint(place(G.cyl(0.9, 0.7, 0.4, 8), 0, 2.6, 0), armor),
      paint(place(G.cyl(0.45, 0.45, 0.6, 14), 0, 3.25, 0, 0, 1, 1, 1, Math.PI / 2), 0xf3e6c8), // 鐘面頭
      paint(place(G.tor(0.45, 0.08, 4, 14), 0, 3.25, 0.15), gold),
      paint(place(G.box(0.06, 0.35, 0.04), 0.08, 3.35, 0.32, 0, 1, 1, 1, 0, -0.4), 0x1a1a2a),
      paint(place(G.cone(0.2, 0.6, 4), 0, 3.85, 0), gold),
      paint(place(G.box(0.3, 1.0, 0.35), -0.3, 0.5, 0), armor),
      paint(place(G.box(0.3, 1.0, 0.35), 0.3, 0.5, 0), armor),
      paint(place(G.box(1.5, 0.15, 1.0), 0, 2.85, -0.1), gold),
    ]);
    this.mesh.add(this.body);
    this.cape = this.part([paint(place(G.box(1.3, 2.0, 0.08), 0, -1.0, 0), 0x5a1a3a)], 0);
    this.cape.position.set(0, 2.8, -0.55); this.mesh.add(this.cape);
    this.lance = new THREE.Group();
    this.lance.position.set(0.9, 2.4, 0);
    this.lance.add(this.part([
      paint(place(G.cyl(0.07, 0.07, 3.6, 6), 0, -1.6, 0), 0x3a3a4a),
      paint(place(G.cyl(0.7, 0.7, 0.14, 16), 0, -3.4, 0, 0, 1, 1, 1, Math.PI / 2), gold),
      paint(place(G.tor(0.7, 0.07, 4, 16), 0, -3.4, 0), PAL.copper),
    ]));
    this.mesh.add(this.lance);
    this.stagger = 0;
  }
  start() { super.start(); }
  hurt(d, sx, sz, kb, src) {
    if (this.stagger <= 0 && this.frozen <= 0) d *= 0.5;
    return super.hurt(d, sx, sz, kb, src);
  }
  think(dt) {
    const easy = this.game.easy;
    if (this.wasFrozen) { this.wasFrozen = false; this.stagger = 2.2; this.setState('stagger'); this.tele = false; this.clearMarks(); this.game.hud.hint('騎士亂了節奏！', 1.5); }
    if (this.phase === 1 && this.hp <= this.hpMax / 2) { this.phase = 2; this.setState('summon'); }
    const spd = this.phase === 2 ? 1.3 : 1;
    const d = this.distP();
    switch (this.state) {
      case 'idle':
        this.steer(this.angP(), d > 3 ? 2.6 : 0, dt, 3);
        if (this.st > (easy ? 1.1 : 0.7) / spd) {
          const a = d < 3.5 ? (R() < 0.5 ? 'sweep' : 'ticktock') : (R() < 0.6 ? 'thrust' : 'ticktock');
          this.setState(a + 'W'); this.tele = true; this.swings = 0;
        }
        break;
      case 'sweepW':
        this.brake(dt, 10);
        if (this.st > 0.2 && !this.lineMk) this.markCircle(this.x, this.z, 3.4);
        if (this.st > (easy ? 1.1 : 0.85) / spd) { this.tele = false; this.clearMarks(); this.setState('sweep'); this.game.audio?.sfx('whoosh'); }
        break;
      case 'sweep': {
        const p = this.p;
        if (!this.didHit && this.st > 0.1 && Math.hypot(p.x - this.x, p.z - this.z) < 3.4 + p.r) { if (p.hurt(2, this.x, this.z, { kb: 12 })) this.didHit = true; }
        if (this.st > 0.45) this.setState('rest');
        break;
      }
      case 'thrustW':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 3 * dt);
        if (this.st > 0.15 && !this.lineMk) this.markLine(10, 1.6);
        if (this.lineMk) { this.lineMk.position.set(this.x, this.y + 0.05, this.z); this.lineMk.rotation.y = this.face; }
        if (this.st > (easy ? 0.95 : 0.7) / spd) { this.tele = false; this.clearMarks(); this.setState('thrust'); this.game.audio?.sfx('charge'); }
        break;
      case 'thrust': {
        const sp = 18;
        const nx = this.x + Math.sin(this.face) * sp * dt, nz = this.z + Math.cos(this.face) * sp * dt;
        if (this.hitWall(nx, nz)) { this.vx = this.vz = 0; this.stagger = 1.8; this.setState('stagger'); this.game.gfx.addShake(0.5); this.game.audio?.sfx('slam'); break; }
        this.vx = Math.sin(this.face) * sp * (1 - this.st / 0.55); this.vz = Math.cos(this.face) * sp * (1 - this.st / 0.55);
        if (!this.didHit && this.strike(2.0, 0.6, 2, 12)) this.didHit = true;
        if (this.st > 0.55) this.setState('rest');
        break;
      }
      case 'ticktockW':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 4 * dt);
        if (this.st > (easy ? 0.8 : 0.6) / spd) { this.tele = false; this.setState('ticktock'); }
        break;
      case 'ticktock': {
        const per = (easy ? 0.6 : 0.48) / spd;
        const k = Math.floor(this.st / per);
        this.face = turnTo(this.face, this.angP(), 2.5 * dt);
        this.vx = Math.sin(this.face) * 2.5; this.vz = Math.cos(this.face) * 2.5;
        if (k > this.swings) {
          this.swings = k;
          this.didHit = false;
          this.game.audio?.sfx(k % 2 ? 'tick' : 'tock');
        }
        const ph = (this.st % per) / per;
        this.tele = ph < 0.45;
        if (!this.didHit && ph > 0.5 && ph < 0.75 && this.strike(3.2, 1.3, 1, 9)) this.didHit = true;
        if (this.swings >= (this.phase === 2 ? 5 : 4)) { this.tele = false; this.setState('rest'); }
        break;
      }
      case 'summon':
        this.brake(dt);
        if (this.st > 0.5 && !this.didHit) {
          this.didHit = true;
          this.game.audio?.sfx('roar');
          this.game.fx.ring(this.x, this.y, this.z, 0xffd27a, 7, 0.7);
          for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; const b = new Bat(this.game, { x: this.x + Math.sin(a) * 3, z: this.z + Math.cos(a) * 3, h: this.y }); b.aggro = true; this.game.enemies.push(b); }
        }
        if (this.st > 1.3) this.setState('idle');
        break;
      case 'stagger':
        this.brake(dt, 8);
        this.stagger -= dt;
        if (this.st % 0.35 < dt) this.game.fx.burst(this.x, this.y + 4.2, this.z, 3, { color: 0xffe07a, speed: 2, lift: 1, life: 0.6, g: 0 });
        if (this.stagger <= 0) this.setState('idle');
        break;
      case 'rest':
        this.brake(dt);
        if (this.st > (easy ? 1.0 : 0.7) / spd) this.setState('idle');
        break;
    }
  }
  update(dt) {
    const fr = this.frozen > 0;
    super.update(dt);
    if (fr && this.frozen <= 0) this.wasFrozen = true;
  }
  anim(dt) {
    const t = this.game.time;
    let lr = Math.sin(t * 3) * 0.3, ly = 0;
    if (this.state === 'sweepW') lr = -1.6;
    if (this.state === 'sweep') { ly = this.st * 20; lr = 1.4; }
    if (this.state === 'thrustW') lr = -0.6;
    if (this.state === 'thrust') lr = 1.55;
    if (this.state === 'ticktock') { const per = 0.48; const ph = (this.st % per) / per; lr = Math.sin(ph * Math.PI) * 1.4 * (this.swings % 2 ? 1 : -1); }
    if (this.state === 'stagger') { lr = 0.2; this.body.rotation.z = Math.sin(t * 8) * 0.12; } else this.body.rotation.z = 0;
    this.lance.rotation.x = damp(this.lance.rotation.x, -lr, 14, dt);
    if (this.state === 'sweep') this.mesh.rotation.y = this.face + ly;
    this.cape.rotation.x = 0.15 + Math.min(0.6, Math.hypot(this.vx, this.vz) * 0.08);
  }
  place() { super.place(); if (this.state === 'sweep') this.mesh.rotation.y = this.face + this.st * 20; }
}

// ================= 停擺之影 =================
export class ShadowBoss extends Boss {
  constructor(game, s) {
    super(game, s, { hp: 60, r: 0.9, name: '停擺之影', rim: 0x9ff0ff });
    this.music = 'boss4';
    const m = ownMat({ color: 0x14142e, emissive: 0x0a0a20, rim: 0x9ff0ff, rimK: 1.4, transparent: true, opacity: 0.92 });
    this.mat = m;
    const body = new THREE.Mesh(merge([
      place(G.cone(1.0, 2.6, 8), 0, 1.3, 0),
      place(G.sph(0.42, 8, 6), 0, 2.85, 0),
      place(G.cyl(0.55, 0.3, 0.2, 10), 0, 3.25, 0),
      place(G.box(0.25, 1.3, 0.25), 0.85, 2.0, 0.2, 0, 1, 1, 1, 0.4, -0.5),
      place(G.box(0.25, 1.3, 0.25), -0.85, 2.0, 0.2, 0, 1, 1, 1, 0.4, 0.5),
    ]), m);
    body.castShadow = true;
    this.mesh.add(body); this.bodyM = body;
    // 背後的時鐘光環
    const halo = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.55, 48), new THREE.MeshBasicMaterial({ color: 0x9ff0ff, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
    halo.position.set(0, 2.6, -0.4);
    this.mesh.add(halo); this.halo = halo;
    this.hands = new THREE.Group(); this.hands.position.copy(halo.position);
    const hm = new THREE.MeshBasicMaterial({ color: 0x9ff0ff });
    const h1 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 0.05), hm); h1.position.y = 0.6;
    const h2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.8, 0.05), hm); h2.position.y = 0.4;
    const ph1 = new THREE.Group(); ph1.add(h1); const ph2 = new THREE.Group(); ph2.add(h2);
    this.hands.add(ph1, ph2); this.h1 = ph1; this.h2 = ph2;
    this.mesh.add(this.hands);
    // 護盾
    this.shieldM = new THREE.Mesh(new THREE.IcosahedronGeometry(2.0, 1), new THREE.MeshBasicMaterial({ color: 0x9ff0ff, transparent: true, opacity: 0.18, wireframe: true }));
    this.shieldM.position.y = 2; this.shieldM.visible = false;
    this.mesh.add(this.shieldM);
    this.pips = 0; this.stun = 0; this.hover = 0.3;
  }
  start() { super.start(); this.setState('p1'); }
  blocks(sx, sz, src) {
    if (this.phase === 2 && this.shield) { this.game.fx.spark(this.x, this.y + 2, this.z, 0x9ff0ff, 8); this.game.audio?.sfx('clang'); return src !== 'rewind'; }
    if (this.state === 'fade') return true;
    return false;
  }
  hurt(d, sx, sz, kb, src) {
    if (this.phase === 2 && this.shield && src === 'rewind') {
      this.pips++;
      this.game.fx.spark(this.x, this.y + 2, this.z, 0xffffff, 20);
      this.game.audio?.sfx('glass');
      if (this.pips >= 3) { this.shield = false; this.pips = 0; this.setState('exposed'); this.shieldM.visible = false; this.game.hud.hint('護盾碎了！', 1.5); }
      this.flash = 0.2;
      return true;
    }
    if (this.phase === 3 && this.state !== 'stunned') d *= 0.6;
    const ok = super.hurt(d, sx, sz, 2, src);
    // 階段轉換
    if (this.alive && this.phase === 1 && this.hp <= 40) this.toPhase(2);
    else if (this.alive && this.phase === 2 && this.hp <= 20) this.toPhase(3);
    return ok;
  }
  toPhase(n) {
    this.phase = n; this.clearMarks(); this.tele = false;
    this.game.L.onShadowPhase?.(this.game, n);
    if (n === 2) { this.setState('toCenter'); this.shield = true; this.shieldM.visible = true; this.pips = 0; }
    if (n === 3) { this.shield = false; this.shieldM.visible = false; this.setState('p3'); }
    this.game.fx.ring(this.x, this.y, this.z, 0x9ff0ff, 8, 0.8);
    this.game.gfx.addShake(0.6);
  }
  teleportNear() {
    const p = this.p;
    for (let i = 0; i < 12; i++) {
      const a = R() * Math.PI * 2, r = 3 + R() * 1.5;
      const x = p.x + Math.sin(a) * r, z = p.z + Math.cos(a) * r;
      if (this.game.level.canStand(x, z, this.y, this.r, true)) { this.x = x; this.z = z; this.face = Math.atan2(p.x - x, p.z - z); return; }
    }
  }
  fan(n, spread, sp = 8) {
    const a0 = this.angP();
    for (let i = 0; i < n; i++) this.game.spawnBolt(this.x, this.y + 1.6, this.z, a0 + (i - (n - 1) / 2) * spread, { sp, src: this, color: 0x9ff0ff, emissive: 0x206a80 });
    this.game.audio?.sfx('shoot');
  }
  think(dt) {
    const easy = this.game.easy;
    const d = this.distP();
    this.halo.rotation.z += dt * (this.phase === 3 ? 2 : 0.6);
    this.h1.rotation.z -= dt * 2; this.h2.rotation.z -= dt * 0.3;
    switch (this.state) {
      // ---- 第一階段：瞬移近戰 ----
      case 'p1':
        this.steer(this.angP(), d > 3 ? 3 : 0, dt, 4);
        if (this.st > (easy ? 1.3 : 0.9)) {
          const r = R();
          if (r < 0.4) this.setState('fade');
          else if (r < 0.75 || d < 4) { this.setState('slashW'); this.tele = true; }
          else { this.setState('fanW'); this.tele = true; }
        }
        break;
      case 'fade':
        this.brake(dt, 10);
        this.mat.opacity = Math.max(0.05, 0.92 - this.st * 2);
        if (this.st > 0.45) { this.teleportNear(); this.mat.opacity = 0.92; this.game.fx.poof(this.x, this.y + 1.5, this.z, 0x9ff0ff); this.setState('slashW'); this.tele = true; }
        break;
      case 'slashW':
        this.brake(dt, 10); this.face = turnTo(this.face, this.angP(), 5 * dt);
        if (this.st > (easy ? 0.75 : 0.55)) { this.tele = false; this.setState('slash'); this.n = 0; this.game.audio?.sfx('whoosh'); }
        break;
      case 'slash':
        this.vx = Math.sin(this.face) * 7 * (1 - (this.st % 0.35) / 0.35); this.vz = Math.cos(this.face) * 7 * (1 - (this.st % 0.35) / 0.35);
        if (this.st > this.n * 0.35 + 0.08 && this.n < 2) { this.n++; this.didHit = false; this.face = turnTo(this.face, this.angP(), 0.8); }
        if (!this.didHit && this.strike(2.6, 1.2, 1, 9)) this.didHit = true;
        if (this.st > 0.75) this.setState(this.phase === 3 ? 'p3rest' : 'rest');
        break;
      case 'fanW':
        this.brake(dt, 10); this.face = turnTo(this.face, this.angP(), 5 * dt);
        if (this.st > 0.6) { this.tele = false; this.fan(3, 0.3); this.setState('rest'); }
        break;
      case 'rest':
        this.brake(dt);
        if (this.st > (easy ? 1.0 : 0.7)) this.setState(this.phase === 1 ? 'p1' : this.phase === 2 ? 'p2' : 'p3');
        break;
      // ---- 第二階段：中央護盾，螺旋彈幕 ----
      case 'toCenter': {
        const c = this.game.L.center;
        const dx = c.x - this.x, dz = c.z - this.z, dd = Math.hypot(dx, dz);
        if (dd > 0.3) { this.vx = dx / dd * 6; this.vz = dz / dd * 6; } else { this.vx = this.vz = 0; this.setState('p2'); }
        this.untargetable = false;
        break;
      }
      case 'p2':
        this.brake(dt, 10);
        this.face = turnTo(this.face, this.angP(), 2 * dt);
        if (this.st > (easy ? 1.6 : 1.1)) { this.setState(R() < 0.6 ? 'spiral' : 'fan2'); this.tele = true; this.n = 0; }
        break;
      case 'spiral': {
        this.tele = false;
        const per = easy ? 0.32 : 0.24;
        if (this.st > this.n * per && this.n < 12) {
          const a = this.n * 0.55 + this.st;
          for (let k = 0; k < 2; k++) this.game.spawnBolt(this.x, this.y + 1.6, this.z, a + k * Math.PI, { sp: 6, src: this, color: 0x9ff0ff, emissive: 0x206a80 });
          this.n++;
          if (this.n % 3 === 0) this.game.audio?.sfx('shoot');
        }
        if (this.n >= 12 && this.st > 12 * per + 0.5) this.setState('p2');
        break;
      }
      case 'fan2':
        if (this.st > 0.6 && !this.didHit) { this.didHit = true; this.tele = false; this.fan(5, 0.25, 7); }
        if (this.st > 1.4) {
          this.setState('p2');
          if (R() < 0.3 && this.game.enemies.filter((e) => e.alive && e !== this).length < 3) {
            for (let i = 0; i < 2; i++) { const b = new Bat(this.game, { x: this.x + (i ? 3 : -3), z: this.z + 2, h: this.y }); b.aggro = true; this.game.enemies.push(b); }
          }
        }
        break;
      case 'exposed':
        this.brake(dt);
        this.hover = 0;
        if (this.st > (easy ? 6 : 4.5)) { this.hover = 0.3; this.shield = true; this.shieldM.visible = true; this.setState('p2'); }
        break;
      // ---- 第三階段：時間停止脈衝 ----
      case 'p3':
        this.steer(this.angP(), d > 3 ? 3.4 : 0, dt, 4);
        if (this.st > (easy ? 1.1 : 0.7)) {
          this.p3n = (this.p3n || 0) + 1;
          if (this.p3n % 3 === 0) { this.setState('pulseW'); this.tele = true; this.markCircle(this.x, this.z, 9); this.game.L.onPulse?.(this.game); }
          else if (R() < 0.5) this.setState('fade');
          else { this.setState('fanW'); this.tele = true; }
        }
        break;
      case 'pulseW': {
        this.brake(dt, 10);
        const T0 = easy ? 3.2 : 2.6;
        this.halo.scale.setScalar(1 + this.st / T0 * 2.5);
        if (this.lineMk) this.lineMk.children[0].material.opacity = 0.3 + 0.5 * (this.st / T0);
        if (this.st > T0) {
          this.tele = false; this.clearMarks(); this.halo.scale.setScalar(1);
          this.game.fx.ring(this.x, this.y, this.z, 0x9ff0ff, 10, 0.6, 1);
          this.game.gfx.addShake(0.8); this.game.audio?.sfx('stop');
          const p = this.p;
          if (Math.hypot(p.x - this.x, p.z - this.z) < 9.5) { p.hurt(2, this.x, this.z, { kb: 4 }); this.game.freezePlayer?.(1.2); }
          this.setState('p3rest');
        }
        break;
      }
      case 'stunned':
        this.brake(dt, 8);
        this.hover = 0;
        if (this.st % 0.35 < dt) this.game.fx.burst(this.x, this.y + 3.6, this.z, 3, { color: 0x9ff0ff, speed: 2, lift: 1, life: 0.6, g: 0 });
        if (this.st > (easy ? 5 : 4)) { this.hover = 0.3; this.setState('p3'); }
        break;
      case 'p3rest':
        this.brake(dt);
        if (this.st > (easy ? 0.9 : 0.55)) this.setState('p3');
        break;
    }
  }
  update(dt) {
    // 第三階段蓄力時被停擺：打斷
    if (this.state === 'pulseW' && this.frozen > 0) {
      this.frozen = 0; this.clearMarks(); this.halo.scale.setScalar(1); this.tele = false;
      this.setState('stunned'); this.game.hud.hint('打斷了！趁現在！', 1.5);
      this.game.fx.ring(this.x, this.y, this.z, 0xffffff, 4, 0.5);
    }
    super.update(dt);
    this.mat.opacity = this.state === 'fade' ? this.mat.opacity : 0.92;
  }
  anim(dt) {
    this.bodyM.rotation.y = Math.sin(this.game.time * 1.3) * 0.1;
    this.bodyM.position.y = Math.sin(this.game.time * 2) * 0.12;
  }
}

export const BOSS_TYPES = { lion: LionBoss, crab: CrabBoss, knight: KnightBoss, shadow: ShadowBoss };
