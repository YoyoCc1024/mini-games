// 粒子特效：火花、灰塵、水花、時間環
import * as THREE from 'three';
import { PAL } from './gfx.js';
import { R } from './util.js';

const MAX = 600;
export class Fx {
  constructor(scene) {
    this.scene = scene;
    const geo = new THREE.OctahedronGeometry(0.12, 0);
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.glow = new THREE.InstancedMesh(geo, m, MAX);
    this.glow.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.glow.frustumCulled = false;
    const m2 = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
    this.solid = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.14, 0), m2, MAX);
    this.solid.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.solid.frustumCulled = false;
    for (const im of [this.glow, this.solid]) {
      im.setColorAt(0, new THREE.Color());
      im.count = 0;
      scene.add(im);
    }
    this.ps = [];
    this.rings = [];
    this.tmp = new THREE.Object3D();
    this.col = new THREE.Color();
    this.ringGeo = new THREE.RingGeometry(0.9, 1, 48);
    this.ringGeo.rotateX(-Math.PI / 2);
  }
  add(p) {
    if (this.ps.length >= MAX * 2) this.ps.shift();
    p.t = 0; this.ps.push(p);
  }
  burst(x, y, z, n, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, e = (R() - 0.2) * (o.up ?? 1);
      const sp = (o.speed ?? 6) * (0.4 + R() * 0.8);
      this.add({
        x, y, z, vx: Math.cos(a) * sp * Math.cos(e), vy: Math.abs(Math.sin(e)) * sp + (o.lift ?? 2), vz: Math.sin(a) * sp * Math.cos(e),
        life: (o.life ?? 0.45) * (0.6 + R() * 0.8), size: (o.size ?? 1) * (0.6 + R() * 0.8),
        color: Array.isArray(o.color) ? o.color[(R() * o.color.length) | 0] : (o.color ?? 0xffd27a),
        g: o.g ?? 14, drag: o.drag ?? 2, glow: o.glow !== false, spin: R() * 6,
      });
    }
  }
  spark(x, y, z, color = 0xffd27a, n = 10) { this.burst(x, y, z, n, { color: [color, 0xffffff], speed: 8, life: 0.3, size: 0.8 }); }
  dust(x, y, z, n = 5) { this.burst(x, y + 0.1, z, n, { color: 0x8890b8, speed: 2.5, lift: 1, life: 0.5, size: 1.4, g: 2, glow: false }); }
  poof(x, y, z, color = PAL.frozen) { this.burst(x, y, z, 18, { color: [color, 0xffffff], speed: 4, life: 0.7, size: 1.2, g: -1, drag: 3 }); }
  splash(x, y, z) { this.burst(x, y, z, 16, { color: [0x9fd8ff, 0xffffff], speed: 4, lift: 6, life: 0.6, size: 1, g: 18 }); }
  debris(x, y, z, color, n = 10) { this.burst(x, y, z, n, { color, speed: 6, lift: 5, life: 0.9, size: 1.5, g: 20, glow: false }); }
  ring(x, y, z, color, r1, dur = 0.5, opacity = 0.8) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(this.ringGeo, m);
    mesh.position.set(x, y + 0.08, z);
    this.scene.add(mesh);
    this.rings.push({ mesh, r1, dur, t: 0, o: opacity });
  }
  update(dt) {
    let gi = 0, si = 0;
    const tmp = this.tmp, col = this.col;
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i];
      p.t += dt;
      if (p.t >= p.life) { this.ps.splice(i, 1); continue; }
      p.vy -= p.g * dt;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = 1 - p.t / p.life;
      tmp.position.set(p.x, p.y, p.z);
      tmp.rotation.set(p.spin * p.t, p.spin * p.t * 0.7, 0);
      tmp.scale.setScalar(p.size * (p.glow ? k : Math.min(1, k * 2)));
      tmp.updateMatrix();
      col.set(p.color);
      if (p.glow) col.multiplyScalar(k);
      const im = p.glow ? this.glow : this.solid;
      const j = p.glow ? gi++ : si++;
      if (j >= MAX) continue;
      im.setMatrixAt(j, tmp.matrix);
      im.setColorAt(j, col);
    }
    this.glow.count = Math.min(gi, MAX); this.solid.count = Math.min(si, MAX);
    for (const im of [this.glow, this.solid]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.t += dt;
      const u = r.t / r.dur;
      if (u >= 1) { this.scene.remove(r.mesh); r.mesh.material.dispose(); this.rings.splice(i, 1); continue; }
      const s = 0.3 + r.r1 * (1 - (1 - u) * (1 - u));
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.opacity = r.o * (1 - u);
    }
  }
  clear() {
    this.ps.length = 0;
    for (const r of this.rings) { this.scene.remove(r.mesh); r.mesh.material.dispose(); }
    this.rings.length = 0;
  }
}
