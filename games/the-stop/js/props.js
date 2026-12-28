// 場景裡的機關和撿得到的東西
import * as THREE from 'three';
import { G, paint, place, merge, mat, ownMat, outline, setTint, PAL } from './gfx.js';
import { clamp, damp, R, lerp, angDiff } from './util.js';
import { T, HS } from './level.js';

// ---------------- 撿拾物 ----------------
const sandGeo = new THREE.OctahedronGeometry(0.13, 0);
const heartGeo = (() => { const g = G.gear(0.22, 0.12, 8, 0.07); g.rotateX(Math.PI / 2); return g; })();
export class Pickup {
  constructor(game, kind, x, y, z, o = {}) {
    this.game = game; this.kind = kind;
    this.x = x; this.y = y; this.z = z; this.alive = true; this.t = 0;
    this.vx = (R() - 0.5) * 5; this.vz = (R() - 0.5) * 5; this.vy = 4 + R() * 3;
    this.n = o.n ?? 1; this.id = o.id;
    if (kind === 'sand') this.mesh = new THREE.Mesh(sandGeo, new THREE.MeshBasicMaterial({ color: 0xffd98a }));
    else if (kind === 'heart') this.mesh = new THREE.Mesh(heartGeo, mat({ color: 0xff5f7a, emissive: 0x801030, rimK: 0.6, rim: 0xffffff }));
    else if (kind === 'memory') {
      this.mesh = new THREE.Mesh(G.gear(0.32, 0.1, 10, 0.1).rotateX(Math.PI / 2), mat({ color: 0x9fe8ff, emissive: 0x206080, rimK: 0.9, rim: 0xffffff }));
      this.vx = this.vz = 0; this.vy = 0; this.float = true;
      const halo = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.6, 24), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      this.mesh.add(halo); this.halo = halo;
    }
    game.gfx.scene.add(this.mesh);
  }
  update(dt) {
    this.t += dt;
    const p = this.game.player;
    if (this.carried) { this.mesh.position.set(this.x, this.y, this.z); return; }
    const d = Math.hypot(p.x - this.x, p.z - this.z);
    const mag = this.kind === 'sand' ? 3.6 : this.kind === 'heart' ? 2.2 : 0;
    if (!this.float) {
      if (mag && d < mag && this.t > 0.35 && Math.abs(p.y - this.y) < 2) {
        const k = 14 * dt;
        this.x += (p.x - this.x) * Math.min(1, k * 1.2 / Math.max(d, 0.3));
        this.z += (p.z - this.z) * Math.min(1, k * 1.2 / Math.max(d, 0.3));
        this.y = damp(this.y, p.y + 0.8, 10, dt);
      } else {
        this.vy -= 18 * dt;
        this.x += this.vx * dt; this.z += this.vz * dt; this.y += this.vy * dt;
        this.vx *= Math.exp(-3 * dt); this.vz *= Math.exp(-3 * dt);
        const g = this.game.level.ground(this.x, this.z, this.y + 1);
        const gh = g.k === 'void' || g.k === 'water' || g.k === 'wall' ? null : g.h;
        if (gh != null && this.y < gh + 0.2) { this.y = gh + 0.2; this.vy = Math.abs(this.vy) * 0.3; }
        if (g.k === 'wall' || g.k === 'obst') { this.vx *= -1; this.vz *= -1; }
        if (this.y < -20) this.alive = false;
      }
    }
    const bob = this.float ? Math.sin(this.t * 2) * 0.2 + 1.0 : 0;
    this.mesh.position.set(this.x, this.y + bob, this.z);
    this.mesh.rotation.y += dt * 3;
    if (this.halo) this.halo.rotation.y = -this.mesh.rotation.y + this.game.gfx.camera.rotation.y;
    if (d < (this.kind === 'memory' ? 1.1 : 0.6) && Math.abs(p.y - this.y) < 1.6 && (this.t > 0.35 || this.float)) this.collect();
    if (!this.alive) this.game.gfx.scene.remove(this.mesh);
  }
  collect() {
    this.alive = false;
    this.game.gfx.scene.remove(this.mesh);
    this.game.onPickup(this);
  }
}

// ---------------- 機關的共同部分 ----------------
class Prop {
  constructor(game, s) {
    this.game = game; this.s = s;
    this.id = s.id; this.x = s.x; this.z = s.z; this.y = s.h ?? 0;
    this.c = s.c; this.r = s.r;
    this.group = new THREE.Group();
    this.group.position.set(this.x, this.y, this.z);
    game.gfx.scene.add(this.group);
    this.frozen = 0;
  }
  update(dt) { if (this.frozen > 0) this.frozen -= dt; }
  freezeTint(m) { setTint(m, this.frozen > 0 ? 0x8ff0ff : null, 0.5); }
  remove() { this.game.gfx.scene.remove(this.group); }
}

// 工作台：存檔、補血、升級
export class Bench extends Prop {
  constructor(game, s) {
    super(game, s);
    const m = mat({ vc: true, rim: 0xffd27a, rimK: 0.3 });
    const mesh = new THREE.Mesh(merge([
      paint(place(G.box(1.8, 0.15, 1.0), 0, 0.9, 0), PAL.wood),
      paint(place(G.box(0.15, 0.9, 0.15), -0.75, 0.45, -0.35), PAL.wood),
      paint(place(G.box(0.15, 0.9, 0.15), 0.75, 0.45, -0.35), PAL.wood),
      paint(place(G.box(0.15, 0.9, 0.15), -0.75, 0.45, 0.35), PAL.wood),
      paint(place(G.box(0.15, 0.9, 0.15), 0.75, 0.45, 0.35), PAL.wood),
      paint(place(G.gear(0.28, 0.06, 9, 0.08), -0.4, 1.01, 0), PAL.brass),
      paint(place(G.gear(0.18, 0.06, 7, 0.06), 0.05, 1.01, 0.1), PAL.copper),
      paint(place(G.cyl(0.06, 0.06, 0.8, 6), 0.6, 1.3, -0.3), PAL.brassDark),
    ]), m);
    mesh.castShadow = true;
    this.group.add(mesh);
    game.lightPool.add({ x: this.x + 0.6, y: this.y + 1.9, z: this.z - 0.3, color: 0xffc070, i: 2.2, d: 7 });
    const bulb = new THREE.Mesh(G.sph(0.12, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffe0a0 }));
    bulb.position.set(0.6, 1.75, -0.3); this.group.add(bulb);
    this.prompt = '工作台';
    this.solidR = 0.9;
  }
  interact() { this.game.useBench(this); }
}

// 開關：被打或被齒輪打中就切換
export class Switch extends Prop {
  constructor(game, s, gearOnly = false) {
    super(game, s);
    this.gearOnly = gearOnly;
    this.on = false;
    this.targets = s.targets || [];
    this.mode = s.mode || 'once';
    this.m = ownMat({ vc: true, rim: 0xffd27a, rimK: 0.4 });
    const parts = [paint(place(G.cyl(0.22, 0.32, 1.1, 8), 0, 0.55, 0), PAL.stone)];
    if (gearOnly) {
      parts.push(paint(place(G.cyl(0.55, 0.55, 0.12, 14), 0, 1.55, 0, 0, 1, 1, 1, Math.PI / 2), PAL.cream));
      parts.push(paint(place(G.cyl(0.35, 0.35, 0.14, 14), 0, 1.55, 0.01, 0, 1, 1, 1, Math.PI / 2), PAL.roof));
      parts.push(paint(place(G.cyl(0.15, 0.15, 0.16, 10), 0, 1.55, 0.02, 0, 1, 1, 1, Math.PI / 2), PAL.cream));
    } else {
      parts.push(paint(place(G.gear(0.42, 0.14, 9, 0.12), 0, 1.3, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brass));
    }
    const mesh = new THREE.Mesh(merge(parts), this.m);
    mesh.castShadow = true;
    outline(mesh, 0.04);
    this.mesh = mesh;
    this.group.add(mesh);
    this.gem = new THREE.Mesh(G.ico(0.18, 0), new THREE.MeshBasicMaterial({ color: 0xff7a5a }));
    this.gem.position.y = gearOnly ? 2.25 : 1.95;
    this.group.add(this.gem);
    this.group.rotation.y = s.face ?? 0;
    this.hitR = 0.9;
    this.solidR = 0.4;
  }
  gearHit() { this.hit(); }
  meleeHit() { if (!this.gearOnly) this.hit(); else { this.game.fx.spark(this.x, this.y + 1.5, this.z, 0xffffff, 4); this.game.hud.hint('打不到，需要從遠處擊中'); } }
  hit() {
    if (this.mode === 'once' && this.on) return;
    this.on = this.mode === 'toggle' ? !this.on : true;
    this.gem.material.color.set(this.on ? 0x7fffb0 : 0xff7a5a);
    this.game.fx.spark(this.x, this.y + 1.6, this.z, 0x7fffb0, 12);
    this.game.audio?.sfx('switch');
    this.spin = 1;
    for (const t of this.targets) this.game.signal(t, this.on);
    if (this.mode === 'timed' && this.on) this.timer = this.s.time ?? 6;
  }
  update(dt) {
    super.update(dt);
    this.spin = Math.max(0, (this.spin || 0) - dt);
    if (!this.gearOnly) this.mesh.rotation.y += this.spin * dt * 10;
    this.gem.rotation.y += dt * 2;
    if (this.timer > 0) {
      this.timer -= dt;
      this.gem.visible = this.timer > 1.5 || Math.floor(this.timer * 8) % 2 === 0;
      if (this.timer <= 0) { this.on = false; this.gem.visible = true; this.gem.material.color.set(0xff7a5a); for (const t of this.targets) this.game.signal(t, false); }
    }
  }
}

// 柵門：關著的時候那格是牆
export class Gate extends Prop {
  constructor(game, s) {
    super(game, s);
    this.open = !!s.open;
    const parts = [];
    for (let i = -2; i <= 2; i++) parts.push(paint(place(G.cyl(0.07, 0.07, 3.2, 6), i * 0.38, 1.6, 0), PAL.brass));
    parts.push(paint(place(G.box(2, 0.16, 0.16), 0, 2.9, 0), PAL.brassDark));
    parts.push(paint(place(G.box(2, 0.16, 0.16), 0, 1.2, 0), PAL.brassDark));
    parts.push(paint(place(G.gear(0.35, 0.12, 9, 0.1), 0, 2.05, 0, 0, 1, 1, 1, Math.PI / 2), PAL.copper));
    const m = mat({ vc: true, rim: 0xffd27a, rimK: 0.3 });
    this.bars = new THREE.Mesh(merge(parts), m);
    this.bars.castShadow = true;
    // 方向：看左右是牆就橫放
    const lv = game.level;
    const open = (t) => t && (t.k === 'floor' || t.k === 'ramp');
    // 南北向的通道：柵欄沿 x 排；東西向的通道才轉 90 度
    const ns = open(lv.tileAt(this.c, this.r - 1)) || open(lv.tileAt(this.c, this.r + 1));
    if (!ns) this.bars.rotation.y = Math.PI / 2;
    this.group.add(this.bars);
    this.k = this.open ? 1 : 0;
    this.apply();
  }
  apply() {
    if (this.open) this.game.level.clearDyn(this.c, this.r);
    else this.game.level.setDyn(this.c, this.r, { solid: true });
  }
  signal(on) { const o = this.s.invert ? !on : on; if (o !== this.open) { this.open = o; this.apply(); this.game.audio?.sfx('gate'); } }
  update(dt) {
    this.k = damp(this.k, this.open ? 1 : 0, 6, dt);
    this.bars.position.y = -this.k * 3.3;
    this.bars.visible = this.k < 0.98;
  }
}

// 斷橋：用逆轉修好
export class Bridge extends Prop {
  constructor(game, s) {
    super(game, s);
    this.fixed = !!s.fixed;
    this.fixH = this.y;
    const m = mat({ vc: true, rim: 0xffd27a, rimK: 0.3 });
    const R2 = Math.random;
    this.planks = [];
    for (let i = 0; i < 3; i++) {
      const pl = new THREE.Mesh(paint(G.box(T * 0.98, 0.22, T / 3 - 0.06), i % 2 ? PAL.wood : 0x8a5a3c, 0.15), m);
      pl.castShadow = true; pl.receiveShadow = true;
      pl.userData.home = new THREE.Vector3(0, -0.11, (i - 1) * T / 3);
      pl.userData.broken = new THREE.Vector3((R2() - 0.5) * 3, -3 - R2() * 4, (i - 1) * T / 3 + (R2() - 0.5) * 2);
      pl.userData.rot = new THREE.Euler((R2() - 0.5) * 2, (R2() - 0.5) * 2, (R2() - 0.5) * 2);
      this.group.add(pl); this.planks.push(pl);
    }
    const lv = game.level;
    const along = lv.tileAt(this.c - 1, this.r)?.k === 'void' || lv.tileAt(this.c + 1, this.r)?.k === 'void';
    if (!along) this.group.rotation.y = Math.PI / 2;
    this.k = this.fixed ? 1 : 0;
    this.apply();
    this.rewindR = 7;
    this.glowT = 0;
  }
  apply() {
    if (this.fixed) this.game.level.setDyn(this.c, this.r, { floor: this.fixH });
    else this.game.level.setDyn(this.c, this.r, { void: true });
  }
  rewindable() { return !this.fixed; }
  signal(on) { if (on && !this.fixed) this.doRewind(); }
  doRewind() {
    this.game.save.flags['bridge_' + this.game.levelId + '_' + this.id] = true;
    // 同一組的橋一起修好
    for (const b of this.game.props) if (b instanceof Bridge && b.id === this.id && !b.fixed) {
      b.fixed = true; b.delay = Math.hypot(b.x - this.x, b.z - this.z) * 0.06; b.apply();
    }
  }
  update(dt) {
    if (this.delay > 0) { this.delay -= dt; return; }
    this.k = damp(this.k, this.fixed ? 1 : 0, 4, dt);
    this.glowT += dt;
    for (const pl of this.planks) {
      const u = pl.userData;
      const bob = this.fixed ? 0 : Math.sin(this.glowT * 1.5 + u.home.z * 3) * 0.3;
      pl.position.lerpVectors(u.broken, u.home, this.k); pl.position.y += bob * (1 - this.k);
      pl.rotation.set(u.rot.x * (1 - this.k), u.rot.y * (1 - this.k), u.rot.z * (1 - this.k));
    }
  }
}

// 移動平台：在兩點之間來回
export class Platform extends Prop {
  constructor(game, s) {
    super(game, s);
    const [dc, dr] = s.to || [0, 3];
    this.ax = this.x; this.az = this.z; this.bx = this.x + dc * T; this.bz = this.z + dr * T;
    this.period = s.period ?? 5; this.t = s.phase ?? 0;
    this.hw = (s.w ?? 1) * T / 2; this.hd = (s.d ?? 1) * T / 2;
    this.active = true; this.size = 1.5;
    const m = mat({ vc: true, rim: 0xffd27a, rimK: 0.35 });
    const w = this.hw * 2, d = this.hd * 2;
    this.mesh = new THREE.Mesh(merge([
      paint(place(G.box(w * 0.98, 0.4, d * 0.98), 0, -0.2, 0), PAL.brass),
      paint(place(G.box(w * 0.7, 0.2, d * 0.7), 0, -0.5, 0), PAL.brassDark),
      paint(place(G.gear(Math.min(w, d) * 0.28, 0.05, 10, 0.12), 0, 0.01, 0), PAL.copper),
    ]), ownMat({ vc: true, rim: 0xffd27a, rimK: 0.35 }));
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    this.plat = { active: true, x: this.x, z: this.z, y: this.y, hw: this.hw, hd: this.hd, dx: 0, dz: 0 };
    game.level.platforms.push(this.plat);
    this.running = s.running !== false;
  }
  freeze(d) { this.frozen = d; }
  signal(on) { this.running = on; }
  update(dt) {
    super.update(dt);
    this.freezeTint(this.mesh.material);
    const ox = this.plat.x, oz = this.plat.z;
    if (this.frozen <= 0 && this.running) this.t += dt;
    const u = 0.5 - 0.5 * Math.cos((this.t / this.period) * Math.PI * 2);
    this.x = lerp(this.ax, this.bx, u); this.z = lerp(this.az, this.bz, u);
    this.plat.x = this.x; this.plat.z = this.z;
    this.plat.dx = this.x - ox; this.plat.dz = this.z - oz;
    this.group.position.set(this.x, this.y, this.z);
  }
}

// 旋轉橫樑：轉到對齊時停擺它才能過
export class Spinner extends Prop {
  constructor(game, s) {
    super(game, s);
    this.len = (s.len ?? 3) * T; this.wid = 1.6;
    this.speed = s.speed ?? 0.7; this.ang = s.ang ?? 0; this.size = this.len / 2;
    this.m = ownMat({ vc: true, rim: 0xffd27a, rimK: 0.35 });
    this.mesh = new THREE.Mesh(merge([
      paint(place(G.box(this.wid, 0.4, this.len), 0, -0.2, 0), PAL.brass),
      paint(place(G.gear(1.0, 0.5, 12, 0.2), 0, -0.25, 0), PAL.copper),
      paint(place(G.cyl(0.3, 0.3, 4, 8), 0, -2.4, 0), PAL.brassDark),
    ]), this.m);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    const self = this;
    this.plat = {
      active: true, x: this.x, z: this.z, y: this.y, hw: this.len / 2, hd: this.len / 2, dx: 0, dz: 0,
      contains(px, pz) {
        const dx = px - self.x, dz = pz - self.z;
        const c = Math.cos(self.ang), s2 = Math.sin(self.ang);
        const lx = dx * c - dz * s2, lz = dx * s2 + dz * c;
        return Math.abs(lx) <= self.wid / 2 && Math.abs(lz) <= self.len / 2;
      },
    };
    game.level.platforms.push(this.plat);
  }
  freeze(d) { this.frozen = d; }
  update(dt) {
    super.update(dt);
    this.freezeTint(this.m);
    if (this.frozen <= 0) {
      const da = this.speed * dt;
      this.ang += da;
      // 站在上面的人跟著轉
      const p = this.game.player;
      if (this.plat.contains(p.x, p.z) && Math.abs(p.y - this.y) < 0.3) {
        const dx = p.x - this.x, dz = p.z - this.z;
        const c = Math.cos(-da), s2 = Math.sin(-da);
        p.x = this.x + dx * c - dz * s2; p.z = this.z + dx * s2 + dz * c;
        p.face -= da;
      }
    }
    this.mesh.rotation.y = -this.ang;
  }
}

// 擺錘刀：左右擺動的危險物
export class Pendulum extends Prop {
  constructor(game, s) {
    super(game, s);
    this.amp = s.amp ?? 1.1; this.period = s.period ?? 2.4; this.t = s.phase ?? 0;
    this.axis = s.axis ?? 0; // 擺動平面的方向
    this.m = ownMat({ vc: true, rim: 0xff9a6a, rimK: 0.4 });
    const pivot = new THREE.Group(); pivot.position.y = 4.4;
    const blade = new THREE.Mesh(merge([
      paint(place(G.cyl(0.05, 0.05, 3.6, 6), 0, -1.8, 0), PAL.brassDark),
      paint(place(G.cyl(0.7, 0.7, 0.1, 16, 1), 0, -3.7, 0, 0, 1, 1, 1, 0, Math.PI / 2), PAL.brass),
      paint(place(G.tor(0.7, 0.07, 4, 18), 0, -3.7, 0, Math.PI / 2), PAL.copper),
      paint(place(G.box(0.5, 0.3, 0.3), 0, 0, 0), PAL.brassDark),
    ]), this.m);
    blade.castShadow = true;
    outline(blade, 0.04);
    pivot.add(blade);
    this.group.add(pivot);
    this.group.rotation.y = this.axis;
    this.pivot = pivot; this.size = 3;
    this.hx = this.x; this.hz = this.z;
  }
  freeze(d) { this.frozen = d; }
  update(dt) {
    super.update(dt);
    this.freezeTint(this.m);
    if (this.frozen <= 0) this.t += dt;
    const a = Math.sin(this.t / this.period * Math.PI * 2) * this.amp;
    this.pivot.rotation.z = a;
    // 刀的位置
    const off = Math.sin(a) * 3.7;
    this.hx = this.x + Math.cos(this.axis) * off; this.hz = this.z - Math.sin(this.axis) * off;
    const hy = this.y + 4.4 - Math.cos(a) * 3.7;
    const p = this.game.player;
    if (this.frozen <= 0 && Math.hypot(p.x - this.hx, p.z - this.hz) < 0.9 + p.r && Math.abs(p.y + 0.8 - hy) < 1.3) p.hurt(1, this.hx, this.hz, { kb: 9 });
    this.solidR = this.frozen > 0 ? 0.7 : 0;
  }
  solidAt(x, z, r) { return this.frozen > 0 && Math.hypot(x - this.hx, z - this.hz) < 0.6 + r; }
}

// 蒸氣孔：定時噴發
export class Vent extends Prop {
  constructor(game, s) {
    super(game, s);
    this.period = s.period ?? 3; this.t = s.phase ?? 0; this.on = false;
    const mesh = new THREE.Mesh(merge([
      paint(place(G.cyl(0.7, 0.8, 0.2, 10), 0, 0.1, 0), PAL.brassDark),
      paint(place(G.tor(0.5, 0.08, 4, 12), 0, 0.2, 0, 0, 1, 1, 1, Math.PI / 2), PAL.copper),
    ]), mat({ vc: true }));
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.size = 1;
  }
  freeze(d) { this.frozen = d; }
  update(dt) {
    super.update(dt);
    if (this.frozen > 0) return;
    this.t += dt;
    const ph = (this.t % this.period) / this.period;
    const wasOn = this.on;
    this.on = ph > 0.6;
    const warn = ph > 0.45 && ph <= 0.6;
    const fx = this.game.fx;
    if (warn && R() < 0.3) fx.burst(this.x, this.y + 0.3, this.z, 1, { color: 0xbfd0ff, speed: 1, lift: 2, life: 0.4, g: -2, glow: false, size: 0.8 });
    if (this.on) {
      if (R() < 0.8) fx.burst(this.x + (R() - 0.5) * 0.6, this.y + 0.3, this.z + (R() - 0.5) * 0.6, 2, { color: [0xeaf2ff, 0xbfd0ff], speed: 1.5, lift: 9, life: 0.55, g: -3, glow: false, size: 2 });
      const p = this.game.player;
      if (Math.hypot(p.x - this.x, p.z - this.z) < 0.9 + p.r && p.y < this.y + 2.5) p.hurt(1, this.x, this.z, { kb: 7 });
    }
    if (this.on && !wasOn && Math.hypot(this.game.player.x - this.x, this.game.player.z - this.z) < 10) this.game.audio?.sfx('steam');
  }
}

// 被凍住的居民：可以查看
export class Citizen extends Prop {
  constructor(game, s) {
    super(game, s);
    const rr = R;
    const cloth = s.color ?? rr.pick([0x9a3d5a, 0x3d6a9a, 0x6a4a9a, 0x9a6a3d, 0x3d8a7a]);
    const m = mat({ vc: true, transparent: true, opacity: 0.93, emissive: 0x10303a, rim: 0x9ff8ff, rimK: 0.7 });
    const h = s.kid ? 0.7 : 1;
    if (s.ada) {
      // 艾妲：駝背、披肩、盤髮，一手拿火柴一手拿煙火
      const ap = [
        paint(place(G.cyl(0.28, 0.5, 1.0, 8), 0, 0.5, 0), 0x5a3a5a),
        paint(place(G.cyl(0.42, 0.36, 0.35, 8), 0, 1.05, 0.02, 0, 1, 1, 1, 0.25), 0x9a4a5a),
        paint(place(G.sph(0.24, 8, 6), 0, 1.35, 0.15), 0xe8d2b8),
        paint(place(G.sph(0.2, 8, 6), 0, 1.45, 0.05), 0xd8d8e0),
        paint(place(G.sph(0.11, 6, 5), 0, 1.6, -0.08), 0xd8d8e0),
        paint(place(G.tor(0.09, 0.025, 4, 10), 0.1, 1.37, 0.36, 0, 1, 1, 1, 0, 0), 0xd9a441),
        paint(place(G.tor(0.09, 0.025, 4, 10), -0.1, 1.37, 0.36, 0, 1, 1, 1, 0, 0), 0xd9a441),
        paint(place(G.cyl(0.07, 0.06, 0.6, 5), 0.32, 1.0, 0.3, 0, 1, 1, 1, -1.2, 0.3), 0x5a3a5a),
        paint(place(G.cyl(0.07, 0.06, 0.6, 5), -0.32, 1.0, 0.3, 0, 1, 1, 1, -1.3, -0.3), 0x5a3a5a),
        paint(place(G.cyl(0.04, 0.04, 0.7, 5), -0.38, 1.12, 0.7, 0, 1, 1, 1, 0.7, 0), 0xff4fa3),
        paint(place(G.cyl(0.015, 0.015, 0.25, 4), 0.36, 1.12, 0.62, 0, 1, 1, 1, -0.5, 0.6), 0xe8dcc0),
      ];
      const am = new THREE.Mesh(merge(ap), mat({ vc: true, transparent: true, opacity: 0.9, emissive: 0x1a4a5a, rim: 0x9ff8ff, rimK: 0.9 }));
      am.castShadow = true;
      this.group.add(am);
      const flame = new THREE.Mesh(G.sph(0.06, 5, 4), new THREE.MeshBasicMaterial({ color: 0xffd27a }));
      flame.position.set(0.42, 1.22, 0.74); flame.scale.set(1, 1.6, 1);
      this.group.add(flame);
      this.group.rotation.y = s.face ?? 0;
      this.prompt = '看看艾妲婆婆'; this.solidR = 0.45; this.interactR = 2;
      this.ada = true;
      return;
    }
    const parts = [
      paint(place(G.cyl(0.25, 0.45, 1.1, 8), 0, 0.55, 0), cloth),
      paint(place(G.sph(0.26, 8, 6), 0, 1.35, 0), 0xe8d2b8),
      paint(place(G.cyl(0.08, 0.07, 0.6, 5), 0.35, 0.95, 0.1, 0, 1, 1, 1, -0.9 + (s.armUp ? -1.2 : 0), 0.5), cloth),
      paint(place(G.cyl(0.08, 0.07, 0.6, 5), -0.35, 0.9, 0, 0, 1, 1, 1, 0.3, -0.3), cloth),
    ];
    if (s.hat) parts.push(paint(place(G.cone(0.3, 0.35, 8), 0, 1.65, 0), 0x2a2a44));
    if (s.holds === 'lantern') parts.push(paint(place(G.sph(0.14, 6, 5), 0.5, 1.45, 0.3), 0xffd27a));
    if (s.holds === 'firework') parts.push(paint(place(G.cyl(0.05, 0.05, 0.6, 5), 0.45, 1.5, 0.3, 0, 1, 1, 1, 0.6), 0xff4fa3));
    const mesh = new THREE.Mesh(merge(parts), m);
    mesh.scale.setScalar(h);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.group.rotation.y = s.face ?? rr() * Math.PI * 2;
    this.lines = s.lines;
    this.prompt = s.lines ? '查看' : null;
    this.solidR = 0.45 * h;
    this.interactR = 1.8;
  }
  interact() {
    if (this.ada) return this.game.L.events?.ada?.(this.game);
    if (this.lines) this.game.say(this.lines);
  }
}

// 記憶齒輪、能力碑等由 Pickup / Relic 處理
export class Relic extends Prop {
  constructor(game, s) {
    super(game, s);
    this.taken = !!game.save.flags['relic_' + s.id];
    const m = mat({ color: 0xffd27a, emissive: 0x805020, rim: 0xffffff, rimK: 0.9 });
    this.mesh = new THREE.Mesh(G.gear(0.6, 0.18, 12, 0.18).rotateX(Math.PI / 2), m);
    this.mesh.position.y = 1.6;
    this.group.add(this.mesh);
    const ped = new THREE.Mesh(merge([
      paint(place(G.cyl(0.7, 0.9, 0.8, 8), 0, 0.4, 0), PAL.stoneLight),
      paint(place(G.cyl(0.55, 0.7, 0.2, 8), 0, 0.9, 0), PAL.brassDark),
    ]), mat({ vc: true }));
    ped.castShadow = true; ped.receiveShadow = true;
    this.group.add(ped);
    this.light = game.lightPool.add({ x: this.x, y: this.y + 2, z: this.z, color: 0xffc070, i: this.taken || s.hidden ? 0 : 2.5, d: 8 });
    this.mesh.visible = !this.taken;
    this.prompt = this.taken ? null : (s.label ?? '取下');
    this.solidR = 0.8; this.t = 0;
    this.hidden = !!s.hidden && !this.taken;
    if (this.hidden) this.group.visible = false;
  }
  show() { this.hidden = false; this.group.visible = true; this.light.i = 2.5; this.game.fx.poof(this.x, this.y + 1.6, this.z, 0xffd27a); }
  interact() {
    if (this.taken || this.hidden) return;
    this.taken = true; this.mesh.visible = false; this.light.i = 0; this.prompt = null;
    this.game.save.flags['relic_' + this.s.id] = true;
    this.game.fx.poof(this.x, this.y + 1.6, this.z, 0xffd27a);
    this.game.onRelic(this.s);
  }
  update(dt) {
    this.t += dt;
    this.mesh.rotation.y += dt * 1.2;
    this.mesh.position.y = 1.6 + Math.sin(this.t * 2) * 0.12;
  }
  get interactable() { return !this.hidden && !this.taken; }
}

// 觸發區：進入時做事
export class Trigger {
  constructor(game, s, cells) {
    this.game = game; this.s = s; this.id = s.id; this.cells = cells;
    // 出口、戰鬥區和頭目開場不能存檔：死掉重來或從別章回來時要能再觸發
    this.temp = s.type === 'arena' || s.type === 'exit' || s.id === 'boss';
    this.done = !this.temp && !!game.save.flags['trig_' + game.levelId + '_' + s.id];
  }
  inside(x, z) {
    const lv = this.game.level;
    const [c, r] = lv.toTile(x, z);
    return this.cells.has(lv.idx(c, r));
  }
  update() {
    const exit = this.s.type === 'exit';
    if (this.done && !this.s.repeat && !exit) return;
    const p = this.game.player;
    if (exit && (this.game.locked || this.game.state !== 'play')) return;
    if (this.inside(p.x, p.z)) {
      if (exit) { if (this.done) return; this.done = true; }
      else if (!this.s.repeat) { this.done = true; if (!this.temp && this.s.persist !== false) this.game.save.flags['trig_' + this.game.levelId + '_' + this.s.id] = true; }
      this.game.trigger(this.s);
    }
  }
}

export const PROP_TYPES = {
  bench: (g, s) => new Bench(g, s),
  switch: (g, s) => new Switch(g, s, false),
  target: (g, s) => new Switch(g, s, true),
  gate: (g, s) => new Gate(g, s),
  bridge: (g, s) => new Bridge(g, s),
  plat: (g, s) => new Platform(g, s),
  spinner: (g, s) => new Spinner(g, s),
  pendulum: (g, s) => new Pendulum(g, s),
  vent: (g, s) => new Vent(g, s),
  citizen: (g, s) => new Citizen(g, s),
  relic: (g, s) => new Relic(g, s),
};

// ---------------- 裝飾物 ----------------
export class Deco extends Prop {
  constructor(game, s) {
    super(game, s);
    const k = s.kind;
    const parts = [], glow = [];
    const RR = R;
    let solidR = 0;
    if (k === 'stall') {
      const col = RR.pick([0xb03a4a, 0x2a6a7a, 0xd09a3a, 0x6a3a8a]);
      parts.push(paint(place(G.box(1.8, 0.9, 1.0), 0, 0.45, 0), PAL.wood));
      for (const [x, z] of [[-0.85, -0.45], [0.85, -0.45], [-0.85, 0.45], [0.85, 0.45]]) parts.push(paint(place(G.cyl(0.05, 0.05, 2.3, 5), x, 1.15, z), PAL.brassDark));
      parts.push(paint(place(G.box(2.1, 0.08, 1.4), 0, 2.3, 0.1, 0, 1, 1, 1, 0.12), col));
      parts.push(paint(place(G.box(2.1, 0.3, 0.05), 0, 2.15, 0.8), 0xf3e6c8));
      for (let i = 0; i < 5; i++) parts.push(paint(place(G.sph(0.13, 6, 4), -0.7 + i * 0.35, 0.98, (RR() - 0.5) * 0.5), RR.pick([0xff5f6a, 0xffd86a, 0x8fd06a, 0xff9a4a])));
      glow.push(paint(place(G.sph(0.12, 6, 4), 0.7, 1.95, 0.6), 0xffc46a));
      game.lightPool.add({ x: this.x + 0.7, y: this.y + 1.9, z: this.z + 0.6, color: 0xffb060, i: 1.4, d: 6, flicker: true });
      solidR = 0.95;
    } else if (k === 'lamp') {
      parts.push(paint(place(G.cyl(0.08, 0.12, 3.0, 6), 0, 1.5, 0), 0x2a2a3a));
      parts.push(paint(place(G.box(0.5, 0.08, 0.5), 0, 3.0, 0), 0x2a2a3a));
      parts.push(paint(place(G.cone(0.34, 0.3, 4), 0, 3.55, 0, Math.PI / 4), 0x2a2a3a));
      glow.push(paint(place(G.box(0.36, 0.45, 0.36), 0, 3.25, 0), 0xffd08a));
      game.lightPool.add({ x: this.x, y: this.y + 3.1, z: this.z, color: 0xffc070, i: 2, d: 9, flicker: true });
      solidR = 0.25;
    } else if (k === 'fountain') {
      parts.push(paint(place(G.cyl(1.9, 2.0, 0.6, 12), 0, 0.3, 0), 0x8a8aa8));
      parts.push(paint(place(G.cyl(1.6, 1.6, 0.1, 12), 0, 0.62, 0), 0x3a6aa8));
      parts.push(paint(place(G.cyl(0.3, 0.4, 1.6, 8), 0, 1.2, 0), 0x8a8aa8));
      parts.push(paint(place(G.cyl(0.9, 0.5, 0.3, 10), 0, 2.0, 0), 0x8a8aa8));
      parts.push(paint(place(G.gear(0.5, 0.15, 10, 0.12), 0, 2.4, 0), PAL.brass));
      // 凍住的水柱
      const ice = mat({ color: 0x9ff0ff, emissive: 0x1a6a8a, transparent: true, opacity: 0.6, rimK: 0.9, rim: 0xffffff });
      const jets = [];
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2;
        jets.push(place(G.cyl(0.06, 0.1, 1.4, 5), Math.sin(a) * 0.7, 2.6, Math.cos(a) * 0.7, 0, 1, 1, 1, Math.cos(a) * 0.8, -Math.sin(a) * 0.8));
      }
      for (let i = 0; i < 14; i++) jets.push(place(G.ico(0.08, 0), (RR() - 0.5) * 2.4, 1.2 + RR() * 2, (RR() - 0.5) * 2.4));
      const j = new THREE.Mesh(merge(jets), ice);
      this.group.add(j);
      solidR = 2.0;
    } else if (k === 'desk') {
      parts.push(paint(place(G.box(2.4, 0.12, 1.2), 0, 1.0, 0), PAL.wood));
      for (const [x, z] of [[-1.1, -0.5], [1.1, -0.5], [-1.1, 0.5], [1.1, 0.5]]) parts.push(paint(place(G.box(0.12, 1.0, 0.12), x, 0.5, z), PAL.wood));
      parts.push(paint(place(G.gear(0.3, 0.06, 9, 0.08), -0.6, 1.1, 0.1), PAL.brass));
      parts.push(paint(place(G.gear(0.2, 0.06, 7, 0.06), -0.1, 1.1, -0.2), PAL.copper));
      parts.push(paint(place(G.box(0.6, 0.02, 0.45), 0.5, 1.07, 0.1, 0.2), 0xe8dcc0));
      for (let i = 0; i < 4; i++) parts.push(paint(place(G.cyl(0.05, 0.05, 0.5, 5), 0.9 - i * 0.12, 1.3, -0.4, 0, 1, 1, 1, 0.2, 0.1), RR.pick([0xff4fa3, 0xffc94a, 0x7fe6ee])));
      glow.push(paint(place(G.sph(0.14, 6, 4), -1.0, 1.75, -0.4), 0xffd890));
      parts.push(paint(place(G.cyl(0.03, 0.03, 0.6, 4), -1.0, 1.4, -0.4), 0x2a2a3a));
      game.lightPool.add({ x: this.x - 1, y: this.y + 1.8, z: this.z - 0.4, color: 0xffc070, i: 2.2, d: 8, flicker: true });
      solidR = 1.1;
    } else if (k === 'shelf') {
      parts.push(paint(place(G.box(2.2, 2.6, 0.5), 0, 1.3, 0), PAL.wood));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) parts.push(paint(place(RR() < 0.5 ? G.gear(0.16, 0.08, 7, 0.06) : G.box(0.25, 0.3, 0.25), -0.75 + j * 0.5, 0.5 + i * 0.8, 0.3, 0, 1, 1, 1, RR() < 0.5 ? Math.PI / 2 : 0), RR.pick([PAL.brass, PAL.copper, 0x8a6aa8, 0xe8dcc0])));
      solidR = 1.0;
    } else if (k === 'cage') {
      parts.push(paint(place(G.cyl(0.5, 0.55, 0.12, 10), 0, 1.0, 0), PAL.brassDark));
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; parts.push(paint(place(G.cyl(0.025, 0.025, 1.0, 4), Math.sin(a) * 0.48, 1.5, Math.cos(a) * 0.48), PAL.brass)); }
      parts.push(paint(place(G.sph(0.5, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), 0, 2.0, 0), PAL.brass));
      parts.push(paint(place(G.cyl(0.08, 0.15, 1.0, 6), 0, 0.5, 0), PAL.wood));
      solidR = 0.5;
    } else if (k === 'gearwall') {
      parts.push(paint(place(G.gear(0.9, 0.2, 14, 0.18), 0, 1.6, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brass));
      parts.push(paint(place(G.gear(0.55, 0.2, 10, 0.14), 1.2, 0.9, 0.05, 0, 1, 1, 1, Math.PI / 2), PAL.copper));
      solidR = 0.8;
    } else if (k === 'crates') {
      parts.push(paint(place(G.box(1.0, 0.9, 1.0), -0.3, 0.45, 0, RR() * 0.4), PAL.wood, 0.2, RR));
      parts.push(paint(place(G.box(0.8, 0.7, 0.8), 0.5, 0.35, 0.3, RR() * 0.4), 0x8a5a3c, 0.2, RR));
      parts.push(paint(place(G.box(0.7, 0.6, 0.7), -0.2, 1.2, 0.05, RR() * 0.6), 0x9a6a44, 0.2, RR));
      solidR = 0.9;
    } else if (k === 'barrel') {
      parts.push(paint(place(G.cyl(0.45, 0.5, 1.0, 8), 0, 0.5, 0), PAL.wood));
      parts.push(paint(place(G.tor(0.48, 0.04, 3, 10), 0, 0.75, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brassDark));
      solidR = 0.5;
    } else if (k === 'bigclock') {
      parts.push(paint(place(G.cyl(2.2, 2.2, 0.3, 24), 0, 3, 0, 0, 1, 1, 1, Math.PI / 2), PAL.cream));
      parts.push(paint(place(G.tor(2.2, 0.18, 4, 24), 0, 3, 0.1), PAL.brass));
      for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; parts.push(paint(place(G.box(0.12, 0.4, 0.05), Math.sin(a) * 1.85, 3 + Math.cos(a) * 1.85, 0.18, 0, 1, 1, 1, 0, -a), 0x2a2a3a)); }
      parts.push(paint(place(G.box(0.12, 1.5, 0.05), 0.3, 3.6, 0.22, 0, 1, 1, 1, 0, -0.4), 0x2a2a3a));
      parts.push(paint(place(G.box(0.15, 1.0, 0.05), -0.35, 2.7, 0.24, 0, 1, 1, 1, 0, -2.4), 0x2a2a3a));
    } else if (k === 'wheel') {
      // 水車
      const w = [];
      w.push(paint(G.tor(2.0, 0.14, 4, 20), PAL.wood));
      w.push(paint(G.tor(1.2, 0.1, 4, 16), PAL.wood));
      for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; w.push(paint(place(G.box(0.12, 2.2, 0.12), Math.sin(a) * 1.0, Math.cos(a) * 1.0, 0, 0, 1, 1, 1, 0, -a), PAL.wood)); w.push(paint(place(G.box(0.7, 0.5, 0.08), Math.sin(a) * 2.1, Math.cos(a) * 2.1, 0, 0, 1, 1, 1, 0, -a), 0x8a5a3c)); }
      const wm = new THREE.Mesh(merge(w), mat({ vc: true, rimK: 0.3 }));
      wm.position.y = 1.4; wm.rotation.y = s.face ?? Math.PI / 2;
      wm.castShadow = true;
      this.spinner = wm; this.group.add(wm);
    } else if (k === 'pipe') {
      parts.push(paint(place(G.cyl(0.3, 0.3, 4, 8), 0, 2, 0), PAL.copper));
      parts.push(paint(place(G.tor(0.34, 0.08, 4, 10), 0, 1, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brassDark));
      parts.push(paint(place(G.tor(0.34, 0.08, 4, 10), 0, 3, 0, 0, 1, 1, 1, Math.PI / 2), PAL.brassDark));
      parts.push(paint(place(G.cyl(0.3, 0.3, 1.5, 8), 0.75, 4, 0, 0, 1, 1, 1, 0, Math.PI / 2), PAL.copper));
      solidR = 0.35;
    } else if (k === 'biggear') {
      const gm = new THREE.Mesh(paint(G.gear(s.size ?? 2.2, 0.4, 18, 0.3), PAL.brass), mat({ vc: true, rimK: 0.35 }));
      gm.rotation.x = Math.PI / 2; gm.position.y = (s.size ?? 2.2) + 0.2;
      const pivot = new THREE.Group(); pivot.add(gm); pivot.rotation.y = s.face ?? 0;
      gm.castShadow = true;
      this.spinner = gm; this.spinAxis = 'y'; this.group.add(pivot);
      this.spinSpeed = s.speed ?? 0.3;
    } else if (k === 'rack') {
      // 煙火架
      parts.push(paint(place(G.box(1.4, 0.2, 0.6), 0, 0.6, 0), PAL.wood));
      for (let i = 0; i < 5; i++) parts.push(paint(place(G.cyl(0.08, 0.08, 1.2, 6), -0.5 + i * 0.25, 1.2, 0, 0, 1, 1, 1, -0.2, 0), RR.pick([0xff4fa3, 0xffc94a, 0x7fe6ee, 0xff7a4a])));
      solidR = 0.7;
    } else if (k === 'plant') {
      parts.push(paint(place(G.cyl(0.3, 0.25, 0.5, 8), 0, 0.25, 0), 0x8a4a3a));
      for (let i = 0; i < 6; i++) parts.push(paint(place(G.ico(0.25, 0), (RR() - 0.5) * 0.4, 0.7 + RR() * 0.3, (RR() - 0.5) * 0.4), RR.pick([0x3a7a5a, 0x4a8a5a, 0x2a6a4a])));
      solidR = 0.35;
    }
    if (parts.length) {
      const m = new THREE.Mesh(merge(parts), mat({ vc: true, rimK: 0.25 }));
      m.castShadow = true; m.receiveShadow = true;
      this.group.add(m);
    }
    if (glow.length) this.group.add(new THREE.Mesh(merge(glow), new THREE.MeshBasicMaterial({ vertexColors: true })));
    if (k !== 'biggear') this.group.rotation.y = s.face ?? 0;
    this.solidR = s.solid === false ? 0 : solidR;
  }
  update(dt) {
    if (this.spinner) {
      if (this.spinAxis === 'y') this.spinner.rotation.z += dt * this.spinSpeed;
      else this.spinner.rotation.z += dt * 0.4;
    }
  }
}
PROP_TYPES.deco = (g, s) => new Deco(g, s);
