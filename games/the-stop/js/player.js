// 主角「滴答」：發條人偶
import * as THREE from 'three';
import { G, paint, place, merge, ownMat, outline, setTint, PAL } from './gfx.js';
import { clamp, damp, turnTo, angDiff, lerp, R } from './util.js';
import { STEP } from './level.js';

const SPEED = 6.3;
const COMBO = [
  // 前搖、判定、收招、距離、角度、傷害、向前衝
  { wind: 0.06, act: 0.09, rec: 0.2, range: 1.9, arc: 1.15, dmg: 1, lunge: 4, kb: 4 },
  { wind: 0.06, act: 0.09, rec: 0.22, range: 1.9, arc: 1.15, dmg: 1, lunge: 4, kb: 4 },
  { wind: 0.12, act: 0.11, rec: 0.36, range: 2.3, arc: 1.5, dmg: 2, lunge: 6, kb: 9 },
];

export class Player {
  constructor(game) {
    this.game = game;
    this.x = 0; this.z = 0; this.y = 0; this.vy = 0;
    this.vx = 0; this.vz = 0;
    this.r = 0.45;
    this.face = 0;
    this.hpMax = 8; this.hp = 8;
    this.enMax = 100; this.en = 40;
    this.state = 'idle'; this.st = 0;
    this.combo = 0; this.buffer = null; this.hitDone = false;
    this.inv = 0; this.dodgeCd = 0; this.walkT = 0;
    this.lastSafe = { x: 0, z: 0, y: 0 };
    this.team = 'p';
    this.dmgMul = 1;
    this.build();
  }
  build() {
    const g = new THREE.Group();
    const m = ownMat({ vc: true, rim: 0xffd27a, rimK: 0.45 });
    this.mat = m;
    const body = new THREE.Group();
    const torso = new THREE.Mesh(merge([
      paint(place(G.sph(0.46, 10, 8), 0, 0, 0, 0, 1, 0.92, 1), PAL.brass),
      paint(place(G.tor(0.44, 0.05, 4, 16), 0, 0.02, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brassDark),
      paint(place(G.cyl(0.16, 0.2, 0.1, 10), 0, 0.05, 0.42, 0, 1, 1, 1, Math.PI / 2), PAL.copper), // 胸口
    ]), m);
    torso.position.y = 0.78; torso.castShadow = true;
    outline(torso, 0.05);
    body.add(torso);
    const head = new THREE.Mesh(merge([
      paint(place(G.sph(0.34, 10, 8), 0, 0, 0), PAL.cream),
      paint(place(G.cyl(0.36, 0.36, 0.08, 12), 0, 0.12, 0), PAL.brass),
      paint(place(G.cone(0.12, 0.28, 6), 0, 0.33, 0), PAL.brassDark),
    ]), m);
    head.position.y = 1.42; head.castShadow = true;
    outline(head, 0.05);
    body.add(head);
    const eyeMat = new THREE.MeshBasicMaterial({ color: PAL.frozen });
    this.eyeMat = eyeMat;
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(G.sph(0.06, 6, 4), eyeMat);
      e.position.set(s * 0.12, 1.45, 0.3); e.scale.set(1, 1.3, 0.6);
      body.add(e);
    }
    // 背後的發條鑰
    const key = new THREE.Mesh(merge([
      paint(place(G.cyl(0.05, 0.05, 0.35, 6), 0, 0, -0.17, 0, 1, 1, 1, Math.PI / 2), PAL.brassDark),
      paint(place(G.tor(0.13, 0.04, 4, 10), -0.14, 0, -0.38, Math.PI / 2), PAL.brass),
      paint(place(G.tor(0.13, 0.04, 4, 10), 0.14, 0, -0.38, Math.PI / 2), PAL.brass),
    ]), m);
    key.position.set(0, 0.85, -0.38);
    body.add(key);
    this.key = key;
    // 腿
    this.legs = [];
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      const lm = new THREE.Mesh(merge([
        paint(place(G.cyl(0.08, 0.07, 0.36, 6), 0, -0.18, 0), PAL.brassDark),
        paint(place(G.box(0.2, 0.1, 0.28), 0, -0.38, 0.05), PAL.copper),
      ]), m);
      lm.castShadow = true;
      leg.add(lm); leg.position.set(s * 0.2, 0.42, 0);
      body.add(leg); this.legs.push(leg);
    }
    // 手臂 + 武器（大發條鑰）
    const arm = new THREE.Group();
    arm.position.set(0.48, 0.92, 0);
    const weapon = new THREE.Mesh(merge([
      paint(place(G.sph(0.11, 6, 5), 0, 0, 0), PAL.brassDark),
      paint(place(G.cyl(0.05, 0.05, 1.05, 6), 0, 0, 0.55, 0, 1, 1, 1, Math.PI / 2), PAL.brass),
      paint(place(G.box(0.28, 0.08, 0.18), 0.1, 0, 1.0), PAL.brass),
      paint(place(G.box(0.08, 0.08, 0.26), 0.2, 0, 0.92), PAL.brass),
      paint(place(G.tor(0.17, 0.05, 4, 10), 0, 0, -0.05, 0, 1, 1, 1, 0), PAL.copper),
    ]), m);
    weapon.castShadow = true;
    outline(weapon, 0.08);
    arm.add(weapon);
    body.add(arm);
    this.arm = arm; this.weapon = weapon;
    const left = new THREE.Mesh(paint(place(G.sph(0.11, 6, 5), 0, 0, 0), PAL.brassDark), m);
    left.position.set(-0.48, 0.82, 0.05);
    body.add(left);
    this.body = body;
    g.add(body);
    // 揮擊殘影
    const trailGeo = new THREE.RingGeometry(0.6, 2.1, 20, 1, -0.9, 1.8);
    trailGeo.rotateX(-Math.PI / 2);
    this.trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ color: 0xffe3a0, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.trail.position.y = 0.9;
    g.add(this.trail);
    // 腳下的影子圈（無陰影模式也看得清位置）
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2;
    this.blob = blob;
    this.game.gfx.scene.add(blob);
    this.mesh = g;
  }

  spawnAt(x, z, y, face = 0) {
    this.x = x; this.z = z; this.y = y; this.vy = 0; this.vx = this.vz = 0;
    this.face = face; this.state = 'idle'; this.st = 0;
    this.lastSafe = { x, z, y };
  }

  aimDir() {
    const inp = this.game.input;
    if (inp.script?.aim) return Math.atan2(inp.script.aim.x, inp.script.aim.z);
    if (inp.padAim) return Math.atan2(inp.padAim.x, inp.padAim.z);
    if (inp.mode === 'kb' && inp.mouse.active && performance.now() - inp.mouse.moved < 4000) {
      const p = this.game.screenToGround(inp.mouse.x, inp.mouse.y, this.y + 0.8);
      if (p) return Math.atan2(p.x - this.x, p.z - this.z);
    }
    if (Math.hypot(inp.mx, inp.mz) > 0.2) return Math.atan2(inp.mx, inp.mz);
    return this.face;
  }
  // 攻擊時自動轉向附近的敵人
  assist(dir, range = 4.5, cone = 0.9) {
    let best = null, bd = 1e9;
    for (const e of this.game.enemies) {
      if (!e.alive || e.untargetable) continue;
      const dx = e.x - this.x, dz = e.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d > range + e.r) continue;
      const a = Math.atan2(dx, dz);
      const off = Math.abs(angDiff(dir, a));
      if (off > cone) continue;
      const score = d + off * 2;
      if (score < bd) { bd = score; best = a; }
    }
    return best ?? dir;
  }

  hurt(dmg, sx, sz, opts = {}) {
    if (this.inv > 0 || this.state === 'dead' || this.game.cutscene) return false;
    dmg *= this.game.dmgTaken();
    this.hp = Math.max(0, this.hp - dmg);
    const a = Math.atan2(this.x - sx, this.z - sz);
    this.vx = Math.sin(a) * (opts.kb ?? 8); this.vz = Math.cos(a) * (opts.kb ?? 8);
    this.inv = 1.0;
    this.game.onPlayerHurt(dmg);
    if (this.hp <= 0) { this.state = 'dead'; this.st = 0; this.game.onPlayerDead(); }
    else { this.state = 'hurt'; this.st = 0; }
    return true;
  }
  heal(n) { this.hp = Math.min(this.hpMax, this.hp + n); }

  update(dt) {
    const inp = this.game.input;
    const lv = this.game.level;
    this.st += dt;
    this.inv = Math.max(0, this.inv - dt);
    this.dodgeCd = Math.max(0, this.dodgeCd - dt);
    const ctl = !this.game.cutscene && !this.game.locked;
    const mx = ctl ? inp.mx : 0, mz = ctl ? inp.mz : 0;
    const moving = Math.hypot(mx, mz) > 0.12;
    let speed = 0;

    // ---- 狀態 ----
    if (this.state === 'dead') {
      this.vx = damp(this.vx, 0, 6, dt); this.vz = damp(this.vz, 0, 6, dt);
    } else if (this.state === 'fall') {
      this.vy -= 30 * dt; this.y += this.vy * dt;
      this.x += this.vx * dt * 0.3; this.z += this.vz * dt * 0.3;
      if (this.st > 0.75) {
        const s = this.lastSafe;
        this.x = s.x; this.z = s.z; this.y = s.y; this.vy = 0; this.vx = this.vz = 0;
        this.state = 'idle'; this.inv = 0;
        this.hurt(1, this.x, this.z, { kb: 0 });
        this.inv = 1.2;
        this.game.fx.poof(this.x, this.y + 0.5, this.z, PAL.frozen);
      }
      this.pose(dt, 0);
      this.place();
      return;
    } else if (this.state === 'hurt') {
      this.vx = damp(this.vx, 0, 8, dt); this.vz = damp(this.vz, 0, 8, dt);
      if (this.st > 0.22) this.state = 'idle';
    } else if (this.state === 'dodge') {
      const k = 1 - this.st / 0.36;
      const sp = 4 + 11 * Math.max(0, k);
      this.vx = Math.sin(this.dodgeDir) * sp; this.vz = Math.cos(this.dodgeDir) * sp;
      if (this.st > 0.36) { this.state = 'idle'; this.vx *= 0.3; this.vz *= 0.3; }
    } else if (this.state === 'attack') {
      const c = COMBO[this.combo];
      const t = this.st;
      if (ctl && inp.pressed.attack && t > c.wind) this.buffer = 'attack';
      if (ctl && inp.pressed.dodge && t > c.wind + c.act * 0.5) this.buffer = 'dodge';
      if (t < c.wind) { this.vx = damp(this.vx, 0, 15, dt); this.vz = damp(this.vz, 0, 15, dt); }
      else if (t < c.wind + c.act) {
        const lunge = c.lunge * (1 - (t - c.wind) / c.act);
        this.vx = Math.sin(this.face) * lunge; this.vz = Math.cos(this.face) * lunge;
        if (!this.hitDone && t > c.wind + c.act * 0.3) {
          this.hitDone = true;
          this.game.playerSwing(this, c, this.combo);
        }
      } else {
        this.vx = damp(this.vx, 0, 12, dt); this.vz = damp(this.vz, 0, 12, dt);
        const canChain = t > c.wind + c.act + 0.03;
        if (canChain && this.buffer === 'attack' && this.combo < 2) { this.startAttack(this.combo + 1); }
        else if (canChain && this.buffer === 'dodge') { this.startDodge(); }
        else if (t > c.wind + c.act + c.rec) { this.state = 'idle'; this.combo = 0; }
        else if (t > c.wind + c.act + c.rec * 0.55 && moving) { this.state = 'idle'; this.combo = 0; }
      }
    } else if (this.state === 'cast') {
      this.vx = damp(this.vx, 0, 12, dt); this.vz = damp(this.vz, 0, 12, dt);
      if (this.st > (this.castT || 0.3)) this.state = 'idle';
    } else {
      // 一般移動
      speed = SPEED * (this.game.slowPlayer || 1);
      const tvx = mx * speed, tvz = mz * speed;
      this.vx = damp(this.vx, tvx, moving ? 14 : 18, dt);
      this.vz = damp(this.vz, tvz, moving ? 14 : 18, dt);
      if (moving) this.face = turnTo(this.face, Math.atan2(mx, mz), 16 * dt);
      this.state = moving ? 'move' : 'idle';
      if (ctl) {
        if (inp.pressed.attack) this.startAttack(0);
        else if (inp.pressed.dodge && this.dodgeCd <= 0) this.startDodge();
        else if (inp.pressed.gear) this.game.abilities.tryGear(this);
        else if (inp.pressed.stop) this.game.abilities.tryStop(this);
        else if (inp.pressed.rewind) this.game.abilities.tryRewind(this);
      }
    }

    // ---- 移動與碰撞 ----
    this.moveBy(this.vx * dt, this.vz * dt);

    // ---- 高度 ----
    const g = lv.ground(this.x, this.z, this.y);
    if (g.k === 'plat') { this.x += g.p.dx || 0; this.z += g.p.dz || 0; }
    const gh = g.k === 'void' || g.k === 'water' ? -99 : g.h;
    if (gh >= this.y - 0.05) { this.y = Math.min(gh, this.y + 0.6); this.vy = 0; this.onGround = true; }
    else {
      this.vy -= 30 * dt; this.y = Math.max(gh, this.y + this.vy * dt);
      this.onGround = this.y <= gh + 0.01;
      if (this.onGround) { this.vy = 0; }
    }
    if ((g.k === 'void' || g.k === 'water') && this.y < (this.lastGroundH ?? 0) - 1.2 && this.state !== 'dead') {
      this.state = 'fall'; this.st = 0;
      if (g.k === 'water') this.game.fx.splash(this.x, -0.7, this.z);
    }
    if (this.onGround && g.k !== 'void' && g.k !== 'water') {
      this.lastGroundH = this.y;
      // 記錄安全位置：要離邊緣有一點距離、不在平台上
      if (g.k === 'floor' && lv.canStand(this.x, this.z, this.y, 0.9, true)) {
        this.lastSafe.x = this.x; this.lastSafe.z = this.z; this.lastSafe.y = this.y;
      }
    }

    // ---- 能量自然回一點 ----
    this.en = Math.min(this.enMax, this.en + dt * 1.5);

    this.pose(dt, Math.hypot(this.vx, this.vz));
    this.place();
  }

  // 目前位置被牆、門、頭目或機關擠住時，推到最近能站的地方，避免卡死
  unstick() {
    const lv = this.game.level;
    const okAt = (x, z, cliff) => lv.canStand(x, z, this.y, this.r, cliff) && !this.game.solidAt(x, z, this.r, this);
    if (okAt(this.x, this.z, false)) { this.stuckT = 0; return false; }
    for (const cliff of [true, false]) {
      for (let d = 0.15; d <= 3.01; d += 0.15) {
        const n = Math.max(8, Math.round(d * 10));
        let best = null;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2, x = this.x + Math.sin(a) * d, z = this.z + Math.cos(a) * d;
          const g = lv.ground(x, z, this.y);
          if (g.k === 'void' || g.k === 'water' || Math.abs(g.h - this.y) > STEP + 0.05) continue;
          if (okAt(x, z, cliff)) { best = [x, z]; break; }
        }
        if (best) { this.x = best[0]; this.z = best[1]; return true; }
      }
    }
    const s = this.lastSafe;
    this.x = s.x; this.z = s.z; this.y = s.y;
    return true;
  }
  moveBy(dx, dz) {
    const lv = this.game.level;
    this.unstick();
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.2) || 1;
    for (let i = 0; i < steps; i++) {
      const sx = dx / steps, sz = dz / steps;
      if (lv.canStand(this.x + sx, this.z, this.y, this.r) && !this.game.solidAt(this.x + sx, this.z, this.r, this)) this.x += sx;
      if (lv.canStand(this.x, this.z + sz, this.y, this.r) && !this.game.solidAt(this.x, this.z + sz, this.r, this)) this.z += sz;
    }
  }

  startAttack(i) {
    this.state = 'attack'; this.st = 0; this.combo = i; this.buffer = null; this.hitDone = false;
    this.face = this.assist(this.aimDir());
    this.game.audio?.sfx('swing', { i });
  }
  startDodge() {
    const inp = this.game.input;
    this.state = 'dodge'; this.st = 0; this.buffer = null; this.combo = 0;
    this.dodgeDir = Math.hypot(inp.mx, inp.mz) > 0.2 ? Math.atan2(inp.mx, inp.mz) : this.face;
    this.face = this.dodgeDir;
    this.inv = Math.max(this.inv, 0.3);
    this.dodgeCd = 0.42;
    this.game.audio?.sfx('dodge');
    this.game.fx.dust(this.x, this.y, this.z, 6);
  }
  cast(t = 0.3) { this.state = 'cast'; this.st = 0; this.castT = t; }

  pose(dt, sp) {
    const b = this.body;
    this.walkT += dt * (4 + sp * 1.6);
    const walk = this.state === 'move' ? Math.min(1, sp / 4) : 0;
    const sw = Math.sin(this.walkT) * 0.7 * walk;
    this.legs[0].rotation.x = sw; this.legs[1].rotation.x = -sw;
    b.position.y = Math.abs(Math.sin(this.walkT)) * 0.08 * walk;
    this.key.rotation.z += dt * (2 + sp);
    b.rotation.x = 0; b.rotation.z = damp(b.rotation.z, 0, 10, dt);
    // 手臂
    let armY = -0.4, armX = 0.25;
    const tr = this.trail.material;
    tr.opacity = damp(tr.opacity, 0, 14, dt);
    if (this.state === 'attack') {
      const c = COMBO[this.combo];
      const t = this.st;
      const dirs = [[1.2, -1.3], [-1.3, 1.2], [1.6, -1.6]];
      const [from, to] = dirs[this.combo];
      if (t < c.wind) armY = lerp(armY, from, t / c.wind);
      else if (t < c.wind + c.act) {
        const u = (t - c.wind) / c.act;
        armY = lerp(from, to, u);
        tr.opacity = 0.55; this.trail.rotation.y = this.face + (this.combo === 1 ? Math.PI * 0.05 : -Math.PI * 0.05);
        this.trail.scale.setScalar(this.combo === 2 ? 1.15 : 0.95);
      } else armY = to;
      if (this.combo === 2) b.rotation.z = Math.sin(Math.min(1, t / (c.wind + c.act)) * Math.PI) * 0.2;
      armX = this.combo === 2 ? 0.0 : 0.15;
    } else if (this.state === 'dodge') {
      b.rotation.x = (this.st / 0.36) * Math.PI * 2;
      b.position.y = 0.1;
    } else if (this.state === 'hurt') {
      b.rotation.x = -0.35;
    } else if (this.state === 'cast') {
      armY = 0; armX = -1.2;
    } else if (this.state === 'dead') {
      b.rotation.z = damp(b.rotation.z, 1.4, 6, dt);
    }
    this.arm.rotation.y = damp(this.arm.rotation.y, armY, this.state === 'attack' ? 40 : 12, dt);
    this.arm.rotation.x = damp(this.arm.rotation.x, armX, 20, dt);
    // 受傷閃爍
    const blink = this.inv > 0 && this.state !== 'dodge' && Math.floor(this.inv * 14) % 2 === 0;
    if (this.frozenT > 0) { this.frozenT -= dt; setTint(this.mat, 0x8ff0ff, 0.6); }
    else setTint(this.mat, blink ? 0xffffff : null, 0.55);
  }
  place() {
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y = this.face;
    this.mesh.visible = !(this.state === 'fall' && this.st > 0.5);
    const g = this.game.level.ground(this.x, this.z, this.y);
    const gh = g.k === 'void' || g.k === 'water' ? -99 : g.h;
    this.blob.visible = gh > -50 && this.y - gh < 4;
    this.blob.position.set(this.x, gh + 0.03, this.z);
  }
}
export { COMBO };
