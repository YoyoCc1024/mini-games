// 自己的兩隻手（裝在鏡頭上）和背著的心石。手的動作只有五種：垂著、蓄力、拍下去、張開（在空中）、拔。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { clamp, lerp, smooth, rng } from '../config.js';
const V = () => new THREE.Vector3();
// [x, y, z, 手腕前後, 左右轉, 側傾, 指根彎, 指中彎, 張開]。x 是右手的，左手鏡射。手腕前後 -1.57 = 手心朝下
const P = {
  idle: [.3, -.5, -.42, -1.15, .25, .5, .4, .5, .03], call: [.2, -.1, -.4, .28, -.05, -.1, -.1, .12, .16], hit: [.13, -.3, -.6, -1.42, .12, .05, -.14, .06, .17],
  rise: [.26, -.2, -.44, -1.25, .3, .15, -.05, .12, .16], push: [.29, -.42, -.5, -1.6, .2, .1, -.12, .05, .18], air: [.42, -.3, -.5, -1.05, .5, .55, -.05, .18, .2], dive: [.2, .2, -.36, .5, -.1, -.2, .1, .2, .1], pull: [.07, -.3, -.6, -.95, -.35, .9, 1.2, 1.15, 0], hold: [.13, -.2, -.44, -.75, -.85, .75, .35, .35, .05] };
export const beatOf = b => Math.max(Math.exp(-((b - .06) ** 2) * 420), .7 * Math.exp(-((b - .3) ** 2) * 420));
export class Hands {
  constructor(cam) {
    this.g = new THREE.Group(); cam.add(this.g); const mat = o => new THREE.MeshLambertMaterial(o), skin = mat({ color: 0xb9b4ae, emissive: 0x15181c }), nail = mat({ color: 0xa39d97, emissive: 0x121519 }), cloth = mat({ color: 0x5b5e63 }), cuff = mat({ color: 0x3b3d41 });
    const box = (w, h, d, m) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    this.a = [-1, 1].map(side => {
      const hand = new THREE.Group(); this.g.add(hand); hand.rotation.order = 'YXZ'; const palm = box(.088, .092, .032, skin); palm.position.set(0, -.046, 0); hand.add(palm); const f = [];
      for (let i = 0; i < 4; i++) { const x = -.033 + i * .022, L = [.034, .039, .037, .029][side > 0 ? i : 3 - i], a = new THREE.Group(), b = new THREE.Group(), c = new THREE.Group(); a.position.x = x; const s1 = box(.0185, L, .021, skin); s1.position.y = L / 2; a.add(s1); b.position.y = L; const s2 = box(.0178, L * .8, .019, skin); s2.position.y = L * .4; b.add(s2); c.position.y = L * .8; const s3 = box(.017, L * .62, .017, nail); s3.position.y = L * .31; c.add(s3); b.add(c); a.add(b); hand.add(a); f.push([a, b, c, i - 1.5]); }
      const th = new THREE.Group(); th.position.set(-side * .046, -.05, -.002); const t1 = box(.022, .042, .023, skin); t1.position.y = .021; th.add(t1); const t2 = box(.02, .03, .02, nail); t2.position.y = .055; th.add(t2); hand.add(th); th.rotation.z = side * .7;
      const seg = (r0, r1, m) => { const geo = new THREE.BoxGeometry(1, 1, 1), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = p.getY(i) > 0 ? r1 : r0; p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } geo.computeVertexNormals(); const q = new THREE.Mesh(geo, m); this.g.add(q); return q; };
      return { side, hand, f, th, fore: seg(.1, .066, cloth), wrist: seg(.07, .064, cuff), q: P.idle.slice(), v: new Float32Array(9) };
    });
    this.m = new THREE.Matrix4(); this.w = V(); this.e = V(); this.t1 = V(); this.x = V(); this.z = V(); this.hit = 0; this.t = 0; this.heart = heart(); this.heart.g.visible = false; this.g.add(this.heart.g); this.sx = this.sy = 0;
  }
  limb(mesh, a, b) { const d = this.t1.subVectors(b, a), L = d.length() || 1e-4; d.divideScalar(L); this.x.crossVectors(d, this.z.set(0, 0, 1)).normalize(); this.z.crossVectors(this.x, d); this.m.makeBasis(this.x, d, this.z); mesh.quaternion.setFromRotationMatrix(this.m); mesh.position.addVectors(a, b).multiplyScalar(.5); mesh.scale.set(1, L, 1); }
  update(dt, me, o) {
    this.t += dt; const h = this.h1 || 0; if (me.slam) { this.hit = .26; me.slam = 0; } this.hit = Math.max(0, this.hit - dt); const c = clamp((me.cht - .1) / .65, 0, 1), sp = Math.hypot(me.vx, me.vz), b = beatOf(o.beat);
    let p = P.idle, both = true, k = 13; if (o.carry) p = P.hold; else if (me.pull > 0) { p = P.pull; k = 20; } else if (this.hit > 0) { p = P.hit; k = 38; } else if (me.dive) { p = P.dive; k = 22; } else if (me.ch === 'call') { p = P.call; both = c > .35; } else if (me.ch === 'rise') { p = P.rise; } else if (!me.ground && me.airT > .05) { p = me.mine && me.airT < .3 ? P.push : P.air; k = me.airT < .3 ? 30 : 7; }
    this.sx += (clamp(-o.dyaw * .5, -.05, .05) - this.sx) * (1 - Math.exp(-9 * dt)); this.sy += (clamp(o.dpitch * .5 + clamp(me.vy, -20, 20) * -.0035 * (me.ground ? 0 : 1), -.09, .09) - this.sy) * (1 - Math.exp(-9 * dt));
    for (const a of this.a) {
      const want = !both && a.side < 0 ? P.idle : p; for (let i = 0; i < 9; i++) { let w = want[i]; if (me.ch && want !== P.idle && !this.hit) w += i === 2 ? .12 * c : i === 1 && me.ch === 'rise' ? .1 * c : 0; const e = 1 - Math.exp(-k * dt); a.q[i] += (w - a.q[i]) * e; }
      const q = a.q, s = a.side, st = me.stride / 1.9 * Math.PI, wk = me.ground ? Math.min(1, sp / 7) : 0, sh = (me.ch ? .004 * c : 0) + (me.pull > 0 ? .012 : 0), R = () => (Math.random() - .5) * sh * o.motion, x = s * q[0] + this.sx + R(), y = q[1] + this.sy + Math.abs(Math.sin(st)) * .018 * wk + (p === P.idle ? s * Math.sin(st) * .05 * wk : 0) + R(), z = q[2] - (p === P.idle ? s * Math.sin(st) * .12 * wk : 0) + (me.pull || 0) * .2;
      a.hand.position.set(x, y, z); a.hand.rotation.set(q[3], s * -q[4], s * -q[5]); a.f.forEach(([A, B, C, n]) => { A.rotation.set(-q[6], 0, -n * q[8]); B.rotation.x = -q[7]; C.rotation.x = -q[7] * .8; }); a.th.rotation.z = s * (.45 + q[8] * 2 - q[6] * .2); a.th.rotation.x = -q[6] * .5;
      a.hand.updateMatrix(); const w = this.w.set(0, -.085, 0).applyMatrix4(a.hand.matrix), W = V().set(0, -.17, 0).applyMatrix4(a.hand.matrix), e = this.e.set(s * .36, -.62, .02).lerp(W, .12); this.limb(a.wrist, W, w); this.limb(a.fore, e, W);
    }
    const H = this.heart; H.g.visible = !!o.carry; if (o.carry) { H.g.position.set(this.sx, -.17 + this.sy, -.5); H.set(b, 1); }
  }
}
// 心石：黑石殼，縫裡透光
export function heart() {
  const g = new THREE.Group(), r = rng(8), hot = new THREE.MeshBasicMaterial({ color: 0xff8a3c, fog: false }), m = new THREE.MeshLambertMaterial({ color: 0x4a4642, flatShading: true, emissive: 0x2a0d04 }); g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(.105, 2), hot));
  for (let i = 0; i < 13; i++) { const y = 1 - 2 * (i + .5) / 13, q = Math.sqrt(1 - y * y), a = i * 2.39996, s = new THREE.Mesh(new THREE.DodecahedronGeometry(.048 + r() * .012, 0), m); s.position.set(q * Math.cos(a), y, q * Math.sin(a)).multiplyScalar(.09); s.lookAt(0, 0, 0); s.scale.set(1.05, 1.15, .62); g.add(s); }
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,150,80,.9)'); gr.addColorStop(.25, 'rgba(255,105,40,.32)'); gr.addColorStop(1, 'rgba(255,80,20,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const ha = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); ha.scale.setScalar(.62); g.add(ha);
  return { g, set(b, k) { ha.material.opacity = .45 + .5 * b; hot.color.setRGB((.7 + .9 * b) * k, (.24 + .4 * b) * k, (.07 + .12 * b) * k); g.scale.setScalar((1 + b * .06) * (k > 1 ? 2 : 1)); } };
}
