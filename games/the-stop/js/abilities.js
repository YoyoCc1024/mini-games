// 能力：齒輪回旋、停擺、逆轉；以及子彈
import * as THREE from 'three';
import { G, paint, place, merge, mat, PAL } from './gfx.js';
import { clamp, damp, R, lerp } from './util.js';

export const COST = { stop: 35, rewind: 25 };

export class Abilities {
  constructor(game) {
    this.game = game;
    this.gear = null;
    const gm = new THREE.Mesh(paint(G.gear(0.32, 0.1, 9, 0.12), PAL.brass), mat({ vc: true, emissive: 0x553300, rim: 0xffe0a0, rimK: 0.8 }));
    gm.rotation.x = Math.PI / 2;
    this.gearMesh = new THREE.Group();
    this.gearMesh.add(gm);
    this.gearMesh.visible = false;
    game.gfx.scene.add(this.gearMesh);
    this.stopCd = 0;
  }
  has(a) { return !!this.game.save.abilities[a]; }

  // ---------- 齒輪回旋 ----------
  tryGear(p) {
    if (!this.has('gear')) { this.game.hud.hint('還沒有齒輪回旋'); return; }
    if (this.gear) return;
    let dir = p.aimDir();
    // 自動瞄準：優先打開關和敵人
    dir = this.game.aimAssistGear(p, dir);
    p.face = dir;
    p.cast(0.18);
    const g = this.gear = {
      x: p.x + Math.sin(dir) * 0.6, z: p.z + Math.cos(dir) * 0.6, y: p.y + 0.9,
      dir, sp: 17, out: true, dist: 0, max: this.game.save.upg.gearRange ? 11 : 9, hit: new Set(), carry: [], t: 0,
    };
    this.gearMesh.visible = true;
    this.game.audio?.sfx('gearThrow');
    this.updateGear(0, g);
  }
  updateGear(dt, g = this.gear) {
    if (!g) return;
    const game = this.game, p = game.player, lv = game.level;
    g.t += dt;
    if (g.out) {
      const step = g.sp * dt;
      const nx = g.x + Math.sin(g.dir) * step, nz = g.z + Math.cos(g.dir) * step;
      if (lv.blocksShot(nx, nz, g.y)) {
        g.out = false; game.fx.spark(g.x, g.y, g.z, 0xffe0a0, 6); game.audio?.sfx('tink');
      } else { g.x = nx; g.z = nz; g.dist += step; }
      if (g.dist >= g.max) g.out = false;
      g.sp = damp(g.sp, 13, 2, dt);
    } else {
      // 飛回來（追著主角，穿牆）
      const tx = p.x, ty = p.y + 0.9, tz = p.z;
      const dx = tx - g.x, dz = tz - g.z, d = Math.hypot(dx, dz);
      g.sp = Math.min(22, g.sp + dt * 30);
      const step = g.sp * dt;
      if (d < 0.7 || d < step) { this.catchGear(g); return; }
      g.x += dx / d * step; g.z += dz / d * step; g.y = damp(g.y, ty, 8, dt);
    }
    // 命中
    for (const e of game.enemies) {
      if (!e.alive || g.hit.has(e)) continue;
      const hy = e.y + (e.hover || 0) + 0.8;
      if (Math.hypot(e.x - g.x, e.z - g.z) < e.r + 0.45 && Math.abs(hy - g.y) < 1.6) {
        g.hit.add(e);
        const ok = e.hurt(this.game.save.upg.gearDmg ? 2 : 1, g.x - Math.sin(g.dir) * 2, g.z - Math.cos(g.dir) * 2, 3, 'gear');
        if (ok) { game.onHitLanded(e, 3); game.fx.spark(g.x, g.y, g.z, 0xffd27a, 8); game.audio?.sfx('hit', { k: 0.7 }); }
        if (g.out) { g.out = false; }
      }
    }
    for (const pr of game.props) {
      if (pr.gearHit && !g.hit.has(pr) && Math.hypot(pr.x - g.x, pr.z - g.z) < (pr.hitR ?? 0.8)) {
        g.hit.add(pr);
        if (pr.gearHit(g) !== false) { g.out = false; }
      }
    }
    // 撿回物品
    for (const pk of game.pickups) {
      if (!pk.alive || pk.carried) continue;
      if (Math.hypot(pk.x - g.x, pk.z - g.z) < 0.9) { pk.carried = g; g.carry.push(pk); }
    }
    for (const pk of g.carry) { pk.x = g.x; pk.z = g.z; pk.y = g.y - 0.4; }
    this.gearMesh.position.set(g.x, g.y, g.z);
    this.gearMesh.rotation.y += dt * 25;
    if (g.t > 4) this.catchGear(g);
  }
  catchGear(g) {
    for (const pk of g.carry) { pk.carried = null; pk.x = this.game.player.x; pk.z = this.game.player.z; pk.y = this.game.player.y; }
    this.gear = null;
    this.gearMesh.visible = false;
    this.game.audio?.sfx('gearCatch');
  }

  // ---------- 停擺 ----------
  tryStop(p) {
    if (!this.has('stop')) { this.game.hud.hint('還沒有停擺'); return; }
    if (p.en < COST.stop) { this.game.hud.noEnergy(); return; }
    p.en -= COST.stop;
    p.cast(0.35);
    const game = this.game;
    const R0 = game.save.upg.stopR ? 7.5 : 6;
    const dur = game.save.upg.stopT ? 4.5 : 3.5;
    let n = 0;
    for (const e of game.enemies) if (e.alive && Math.hypot(e.x - p.x, e.z - p.z) < R0 + e.r) { e.frozen = dur * (e.boss ? 0.45 : 1); n++; }
    for (const s of game.shots) if (Math.hypot(s.x - p.x, s.z - p.z) < R0 + 1) s.frozen = dur;
    for (const pr of game.props) if (pr.freeze && Math.hypot(pr.x - p.x, pr.z - p.z) < R0 + (pr.size ?? 1)) pr.freeze(dur);
    game.fx.ring(p.x, p.y, p.z, PAL.frozen, R0, 0.6, 0.9);
    game.fx.ring(p.x, p.y + 0.3, p.z, 0xffffff, R0 * 0.8, 0.45, 0.5);
    game.fx.poof(p.x, p.y + 1, p.z, PAL.frozen);
    game.stopFlash(dur);
    game.audio?.sfx('stop');
    game.onAbilityUsed?.('stop', n);
  }

  // ---------- 逆轉 ----------
  tryRewind(p) {
    const game = this.game;
    // 有可以互動的東西就先互動
    if (game.tryInteract()) return;
    if (!this.has('rewind')) return;
    // 找目標：子彈優先，其次是可修復的東西
    let best = null, bd = 1e9;
    for (const s of game.shots) {
      if (!s.rewindable || s.team !== 'e' || s.reversed) continue;
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < 7 && d < bd) { bd = d; best = s; }
    }
    if (!best) for (const pr of game.props) {
      if (!pr.rewindable || !pr.rewindable()) continue;
      const d = Math.hypot(pr.x - p.x, pr.z - p.z);
      if (d < (pr.rewindR ?? 6) && d < bd) { bd = d; best = pr; }
    }
    if (!best) { game.hud.hint('附近沒有能逆轉的東西'); return; }
    if (p.en < COST.rewind) { game.hud.noEnergy(); return; }
    p.en -= COST.rewind;
    p.cast(0.35);
    game.audio?.sfx('rewind');
    game.fx.ring(best.x, best.y ?? p.y, best.z, 0xffd27a, 2, 0.5);
    this.spiral(p, best);
    if (best.reverse) best.reverse();
    else best.doRewind();
  }
  spiral(p, t) {
    const fx = this.game.fx;
    for (let i = 0; i < 16; i++) {
      const u = i / 16;
      fx.add({ x: lerp(p.x, t.x, u), y: (p.y + 1) + Math.sin(u * 9) * 0.4, z: lerp(p.z, t.z, u), vx: 0, vy: 1, vz: 0, life: 0.5 + u * 0.3, size: 1.1, color: u > 0.5 ? 0xffd27a : 0xffffff, g: 0, drag: 0, glow: true, spin: 4 });
    }
  }
  update(dt) {
    this.updateGear(dt);
  }
  reset() { if (this.gear) this.catchGear(this.gear); }
}

// ---------- 子彈 ----------
const ballGeo = new THREE.IcosahedronGeometry(0.28, 1);
export class Lob {
  // 拋物線彈簧球
  constructor(game, from, tx, tz) {
    this.game = game;
    this.src = from;
    this.sx = from.x; this.sz = from.z; this.sy = from.y + 1.7;
    this.tx = tx; this.tz = tz;
    const g = game.level.ground(tx, tz, from.y + 2);
    this.ty = g.k === 'void' || g.k === 'water' ? from.y : g.h;
    this.T = game.easy ? 1.25 : 1.0; this.t = 0;
    this.team = 'e'; this.rewindable = true; this.frozen = 0; this.alive = true;
    this.mesh = new THREE.Mesh(ballGeo, mat({ color: 0xff9a4a, emissive: 0x802a00, rim: 0xffe0a0, rimK: 0.6 }));
    this.mesh.castShadow = true;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.3, 28), new THREE.MeshBasicMaterial({ color: 0xff6a3a, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.set(tx, this.ty + 0.06, tz);
    game.gfx.scene.add(this.mesh, this.marker);
    this.pos();
  }
  pos() {
    const u = clamp(this.t / this.T, 0, 1);
    this.x = this.sx + (this.tx - this.sx) * u;
    this.z = this.sz + (this.tz - this.sz) * u;
    this.y = this.sy + (this.ty - this.sy) * u + Math.sin(u * Math.PI) * 4;
    this.mesh.position.set(this.x, this.y, this.z);
  }
  reverse() {
    // 逆轉：飛回砲台，落地時打中附近敵人
    this.reversed = true; this.team = 'p';
    const nx = this.src.alive ? this.src.x : this.sx, nz = this.src.alive ? this.src.z : this.sz;
    this.sx = this.x; this.sz = this.z; this.sy = this.y;
    this.tx = nx; this.tz = nz; this.ty = this.src.y ?? 0;
    this.t = 0; this.T = 0.8; this.frozen = 0;
    this.mesh.material = mat({ color: 0xffe08a, emissive: 0x806000, rim: 0xffffff, rimK: 0.8 });
    this.marker.material.color.set(0xffd27a);
    this.marker.position.set(nx, this.ty + 0.06, nz);
  }
  update(dt) {
    if (this.frozen > 0) {
      this.frozen -= dt;
      this.mesh.material.emissive?.set?.(0x2a8aa0);
      return;
    }
    this.t += dt;
    this.pos();
    this.marker.material.opacity = 0.35 + 0.4 * (this.t / this.T);
    this.marker.scale.setScalar(1.2 - 0.25 * (this.t / this.T));
    if (this.t >= this.T) this.land();
  }
  land() {
    const g = this.game;
    this.alive = false;
    g.fx.burst(this.x, this.y, this.z, 16, { color: this.reversed ? [0xffe08a, 0xffffff] : [0xff9a4a, 0xffd27a], speed: 6, life: 0.4 });
    g.fx.ring(this.x, this.ty, this.z, this.reversed ? 0xffe08a : 0xff6a3a, 1.4, 0.35);
    g.audio?.sfx('pop');
    if (this.reversed) {
      for (const e of g.enemies) if (e.alive && Math.hypot(e.x - this.x, e.z - this.z) < 1.5 + e.r) { e.hurt(3, this.x, this.z, 6, 'rewind'); g.onHitLanded(e, 0); }
    } else {
      const p = g.player;
      if (Math.hypot(p.x - this.x, p.z - this.z) < 1.3 + p.r && Math.abs(p.y - this.ty) < 1.2) p.hurt(1, this.x, this.z, { kb: 7 });
    }
    this.remove();
  }
  remove() { this.alive = false; this.game.gfx.scene.remove(this.mesh, this.marker); }
}

// 直線飛行的子彈（頭目用）
export class Bolt {
  constructor(game, x, y, z, dir, o = {}) {
    this.game = game;
    this.x = x; this.y = y; this.z = z; this.dir = dir;
    this.sp = o.sp ?? 9; this.dmg = o.dmg ?? 1; this.life = o.life ?? 4;
    this.team = 'e'; this.rewindable = o.rewindable ?? true; this.frozen = 0; this.alive = true;
    this.src = o.src;
    this.r = o.r ?? 0.4;
    const geo = o.geo ?? new THREE.ConeGeometry(0.18, 1.2, 5).rotateX(Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, mat({ color: o.color ?? 0xff5f8a, emissive: o.emissive ?? 0x801030, rim: 0xffffff, rimK: 0.6 }));
    game.gfx.scene.add(this.mesh);
    this.place();
  }
  place() { this.mesh.position.set(this.x, this.y, this.z); this.mesh.rotation.y = this.dir; }
  reverse() {
    this.reversed = true; this.team = 'p'; this.dir += Math.PI; this.sp *= 1.5; this.life = 3; this.frozen = 0;
    this.mesh.material = mat({ color: 0xffe08a, emissive: 0x806000, rim: 0xffffff, rimK: 0.8 });
  }
  update(dt) {
    if (this.frozen > 0) { this.frozen -= dt; return; }
    this.life -= dt;
    this.x += Math.sin(this.dir) * this.sp * dt; this.z += Math.cos(this.dir) * this.sp * dt;
    this.place();
    const g = this.game;
    if (this.life <= 0 || g.level.blocksShot(this.x, this.z, this.y)) { g.fx.spark(this.x, this.y, this.z, 0xff9aba, 5); this.remove(); return; }
    if (this.team === 'e') {
      const p = g.player;
      if (Math.hypot(p.x - this.x, p.z - this.z) < this.r + p.r && Math.abs(p.y + 0.8 - this.y) < 1.2) { if (p.hurt(this.dmg, this.x, this.z, { kb: 6 })) this.remove(); }
    } else {
      for (const e of g.enemies) if (e.alive && Math.hypot(e.x - this.x, e.z - this.z) < this.r + e.r + 0.2) {
        e.hurt(this.reversed ? 3 : 1, this.x, this.z, 5, 'rewind'); g.onHitLanded(e, 0); g.fx.spark(this.x, this.y, this.z, 0xffe08a, 10); this.remove(); return;
      }
    }
  }
  remove() { this.alive = false; this.game.gfx.scene.remove(this.mesh); }
}
