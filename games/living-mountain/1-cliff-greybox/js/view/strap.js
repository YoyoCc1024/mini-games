// 手腕上綁的布條，兩條尾巴。變重時繃得筆直，變輕時飄起來，山往下掉時往上甩：不用抬頭，看手腕就知道現在多重。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { lit } from './sweep.js';
const SEG = 6, LEN = .042, H = 1 / 120;
export class Straps {
  constructor(scene) {
    this.t = 0; this.acc = 0; this.o = new THREE.Object3D(); this.d = new THREE.Vector3(); this.x = new THREE.Vector3(); this.z = new THREE.Vector3(); this.mx = new THREE.Matrix4();
    this.a = [0, 1, 2, 3].map(i => ({ hand: i >> 1, k: i & 1, p: Array.from({ length: SEG + 1 }, () => new THREE.Vector3()), v: Array.from({ length: SEG + 1 }, () => new THREE.Vector3()), new: true }));
    const m = this.m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lit(new THREE.MeshLambertMaterial({ color: 0xc9ccd0, emissive: 0x24272b })), 4 * SEG); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
  // at[手]：手腕的位置、往岩壁外的方向、手腕的右手邊
  update(dt, M, feel, at) {
    this.t += dt; this.acc = Math.min(.05, this.acc + dt); const n = Math.floor(this.acc / H); this.acc -= n * H; const ph = M.phase, t = this.t, w = M.wind ?? 1;
    const gy = M.pull ? -11 - 34 * feel.pull : ph === 'top' || ph === 'lift' ? (M.back > .3 ? -4 : 3.4 * (M.f || 0)) : ph === 'drop' ? 34 : ph === 'catch' ? -46 : -9, drag = ph === 'lift' ? 9 : ph === 'top' ? 4.2 : ph === 'drop' ? 5 : 3.4, tight = feel.pull;
    for (const s of this.a) {
      const A = at[s.hand], off = s.k ? .012 : -.012; const ax = A.p.x + A.n.x * .036 + A.r.x * off, ay = A.p.y, az = A.p.z + A.n.z * .036 + A.r.z * off;
      if (s.new || Math.hypot(s.p[0].x - ax, s.p[0].y - ay, s.p[0].z - az) > .7) { s.p.forEach((q, i) => q.set(ax, ay - i * LEN, az)); s.v.forEach(q => q.set(0, 0, 0)); s.new = false; }
      const ox = s.p[0].x, oy = s.p[0].y, oz = s.p[0].z;
      for (let k = 1; k <= n; k++) {
        const f = k / n; s.p[0].set(ox + (ax - ox) * f, oy + (ay - oy) * f, oz + (az - oz) * f); const e = Math.exp(-drag * H);
        for (let i = 1; i <= SEG; i++) {
          const p = s.p[i], v = s.v[i], u = i / SEG, q = t * 3.1 + s.hand * 2 + s.k * 1.3 + i * .7, wob = (ph === 'top' ? 2.6 : ph === 'drop' ? 7 : 2.3 * w) * u, buzz = tight * tight * 26 * Math.sin(t * 190 + i * 2.2 + s.k);
          const gx = Math.sin(q) * wob + 1.5 * w * u + buzz, gz = Math.cos(q * 1.3) * wob * .6 + (ph === 'top' ? .7 : 0); v.x = (v.x + (A.r.x * gx + A.n.x * gz) * H) * e; v.y = (v.y + gy * (.75 + .25 * s.k) * H) * e; v.z = (v.z + (A.r.z * gx + A.n.z * gz) * H) * e;
          v._x = p.x; v._y = p.y; v._z = p.z; p.addScaledVector(v, H);
        }
        for (let it = 0; it < 5; it++) for (let i = 1; i <= SEG; i++) { const a = s.p[i - 1], b = s.p[i], d = this.d.subVectors(b, a), l = d.length() || 1e-5, c = (l - LEN) / l; if (i === 1) b.addScaledVector(d, -c); else { a.addScaledVector(d, c * .5); b.addScaledVector(d, -c * .5); } }
        for (let i = 1; i <= SEG; i++) { const p = s.p[i], v = s.v[i], o = (p.x - ax) * A.n.x + (p.z - az) * A.n.z; if (o < -.012) { p.x -= A.n.x * (o + .012); p.z -= A.n.z * (o + .012); } v.set((p.x - v._x) / H, (p.y - v._y) / H, (p.z - v._z) / H); }
      }
      if (!n) s.p[0].set(ax, ay, az);
      for (let i = 0; i < SEG; i++) { const a = s.p[i], b = s.p[i + 1], o = this.o, d = this.d.subVectors(b, a), l = d.length() || 1e-5; d.divideScalar(l); this.x.copy(A.r).addScaledVector(d, -A.r.dot(d)); if (this.x.lengthSq() < 1e-4) this.x.set(-A.r.z, 0, A.r.x); this.x.normalize(); this.z.crossVectors(this.x, d); o.quaternion.setFromRotationMatrix(this.mx.makeBasis(this.x, d, this.z)); o.position.addVectors(a, b).multiplyScalar(.5); o.scale.set(.021 - i * .0012, l * 1.06, .004); if (!A.show) o.scale.setScalar(0); o.updateMatrix(); this.m.setMatrixAt((s.hand * 2 + s.k) * SEG + i, o.matrix); }
    }
    this.m.instanceMatrix.needsUpdate = true;
  }
}
