// 自己的兩隻手。每一節都是灰方塊；手掌貼到哪裡，手指就照那種岩面彎起來。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { CFG as C, clamp, lerp, smooth, norm, mix } from '../config.js';
import { lit } from './sweep.js';
import { Straps } from './strap.js';
const V = () => new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
// 手指姿勢：[手腕前傾, 指根彎, 指中彎, 張開, 拇指, 指尖彎, 手掌往下, 手掌往外]
const POSE = { carry: [.05, .5, .35, .1, .2, .3, 0, 0], solid: [.02, 1.22, .32, .02, .5, .22, 0, 0], edge: [.02, 1.22, .32, .02, .5, .22, 0, 0], loose: [.08, 1.1, .5, .07, .7, .35, 0, 0], wet: [.7, .42, .3, .1, .2, .21, 0, 0], bare: [.02, .2, .32, .13, .15, .22, 0, 0], open: [-.28, -.12, .1, .16, -.2, .07, 0, 0], idle: [.1, .35, .45, .04, .3, .32, 0, 0] };
// 大震動的時候，同一個抓點，手會變成三種樣子，手臂的方向也不同：
// 變重＝手臂從下面拉直，手掌被往下拖，只剩指尖鉤著｜變輕＝整隻手浮到岩架上面，手指張開、只有指尖點著｜往下掉＝身體被甩起來，手臂從上面斜下來，拳頭死命扣住
const lip = { up: [-.12, 0, .05, .05, -.25, 1.55, .1, .008], top: [1.1, .9, .25, .22, -.3, .15, -.06, .02], drop: [1, 1.4, 1.2, 0, 1.3, .9, -.01, 0] };
const HEAVE = { solid: lip, edge: lip, loose: lip,
  wet: { up: [.62, .3, .35, .14, .1, .5, .07, 0], top: [1.35, .6, .25, .24, -.3, .1, -.05, .02], drop: [1.1, 1, .9, .05, 1, .6, 0, 0] },
  bare: { up: [.02, .1, .45, .1, .1, .5, .06, 0], top: [.85, -.55, .15, .24, -.3, .1, -.03, .05], drop: [.5, .1, .85, .08, .7, .7, 0, .02] } };
const KEYS = 8;

export class Arms {
  constructor(scene) {
    this.HEAVE = HEAVE;
    this.g = new THREE.Group(); scene.add(this.g);
    const mat = o => lit(new THREE.MeshLambertMaterial(o)), skin = mat({ color: 0xffffff, emissive: 0x20242a }), nail = mat({ color: 0xdfe2e5, emissive: 0x1a1d22 }), cloth = mat({ color: 0x5b5e63 }), cuff = mat({ color: 0x3b3d41 }), tie = mat({ color: 0xc9ccd0, emissive: 0x24272b });
    this.straps = new Straps(scene); this.sAt = [0, 1].map(() => ({ p: V(), n: V(), r: V(), show: false }));
    this.a = [-1, 1].map(side => {
      const box = (w, h, d, m) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.castShadow = true; q.receiveShadow = true; return q; };
      const hand = new THREE.Group(), tilt = new THREE.Group(); hand.add(tilt); this.g.add(hand);
      const palm = box(.088, .092, .032, skin); palm.position.set(0, -.046, 0); tilt.add(palm);
      const fing = [];
      for (let i = 0; i < 4; i++) {
        const x = (-.033 + i * .022), L = [.034, .039, .037, .029][side > 0 ? i : 3 - i], a = new THREE.Group(), b = new THREE.Group(), c = new THREE.Group();
        a.position.set(x, 0, 0); const s1 = box(.0185, L, .021, skin); s1.position.y = L / 2; a.add(s1); b.position.y = L; const s2 = box(.0178, L * .8, .019, skin); s2.position.y = L * .4; b.add(s2); c.position.y = L * .8; const s3 = box(.017, L * .62, .017, nail); s3.position.y = L * .31; c.add(s3); b.add(c); a.add(b); tilt.add(a); fing.push([a, b, c, i - 1.5]);
      }
      const th = new THREE.Group(); th.position.set(-side * .046, -.05, -.002); const t1 = box(.022, .042, .023, skin); t1.position.y = .021; th.add(t1); const t2g = new THREE.Group(); t2g.position.y = .042; const t2 = box(.02, .03, .02, nail); t2.position.y = .015; t2g.add(t2); th.add(t2g); tilt.add(th);
      const seg = (r0, r1, m) => { const geo = new THREE.BoxGeometry(1, 1, 1); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = p.getY(i) > 0 ? r1 : r0; p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k); } geo.computeVertexNormals(); const q = new THREE.Mesh(geo, m); q.castShadow = q.receiveShadow = true; this.g.add(q); return q; };
      const fore = seg(.088, .06, cloth), upper = seg(.108, .09, cloth), wrist = seg(.066, .062, cuff), bare = seg(.05, .052, skin), band = seg(.072, .07, tie);
      return { band, fs: new Float32Array(4), av: 0, side, hand, tilt, fing, th, t2g, fore, upper, wrist, bare, pose: POSE.idle.slice(), mix: new Float32Array(KEYS), el: 0, p: V(), q: new THREE.Quaternion(), vis: 0, grip: 0, tw: V(), off: [0, 0, 0], fk: null, fv: null };
    });
    this.sh = V(); this.el = V(); this.wr = V(); this.tmp = V(); this.tmp2 = V(); this.m = new THREE.Matrix4(); this.noise = 0;
  }
  limb(mesh, a, b, ref) { // 把一節手臂放到兩點之間
    const d = this.tmp.subVectors(b, a), L = d.length() || 1e-4; d.divideScalar(L); const x = this._x || (this._x = V()), z = this._z || (this._z = V());
    x.crossVectors(d, ref).normalize(); z.crossVectors(x, d); this.m.makeBasis(x, d, z); mesh.quaternion.setFromRotationMatrix(this.m); mesh.position.addVectors(a, b).multiplyScalar(.5); mesh.scale.set(1, L, 1);
  }
  // 目標：手放在哪、岩面朝哪、哪邊是上
  frame(x, y, z, n, u, out) { out.p.set(x, y, z); const N = this.tmp2.set(n[0], n[1], n[2]).normalize(), U = (this._u || (this._u = V())).set(u[0], u[1], u[2]); U.addScaledVector(N, -U.dot(N)).normalize(); out.q.setFromRotationMatrix(this.m.makeBasis((this._t || (this._t = V())).crossVectors(U, N), U, N)); }
  // 石頭磨圓後，手要多往裡移一點才貼得到（world.js 的 fit）。位置沒變就用上次算好的；換位置時慢慢移過去，不會跳
  seat(a, h, dt, fit) {
    if (h && (!a.fk || Math.abs(a.fk[0] - h.x) + Math.abs(a.fk[1] - h.y) + Math.abs(a.fk[2] - h.z) > .012 || a.fk[3] !== h.kind)) { a.fk = [h.x, h.y, h.z, h.kind]; a.fv = fit(h); }
    const e = 1 - Math.exp(-18 * dt); for (let j = 0; j < 3; j++) a.off[j] += ((h && a.fv ? a.fv[j] : 0) - a.off[j]) * e;
  }
  update(dt, me, body, cam, o) {
    const weak = clamp((42 - me.stam) / 42, 0, 1) * (me.mode === 'climb' ? 1 : .5); this.noise += dt;
    const M = o.M || {}, F = o.feel?.on.hand ? o.feel : null, knock = o.feel?.knock || 0, hang = me.mode === 'climb' && !me.sl, ease = 1 - Math.exp(-13 * dt), up = this.up = lerp(this.up || 0, hang ? F && M.phase === 'lift' ? smooth(M.pull * 7) : (M.w || 0) * (M.phase === 'lift' ? .5 + .5 * Math.min(1, M.q * 1.5) : 1) : 0, F && !M.pull ? 1 - Math.exp(-24 * dt) : ease), top = this.top = lerp(this.top || 0, hang ? (M.f || 0) * (1 - .55 * (M.back || 0)) : 0, ease), drop = this.drop = lerp(this.drop || 0, hang && M.phase === 'drop' ? 1 : 0, 1 - Math.exp(-(M.phase === 'drop' ? 11 : 30) * dt));
    const strain = clamp((o.load - 1) * 1.6, 0, 1), sh = weak * weak * .017 + strain * .0035 + (o.shiver || 0) * .002 + (F && hang ? F.pull * F.pull * .006 : 0);
    // 身體朝向：在牆上時面向岩壁，其他時候面向視線
    const B = this.B || (this.B = { r: [1, 0, 0], u: [0, 1, 0], f: [0, 0, -1] }), sy = Math.sin(cam.rotY), cy = Math.cos(cam.rotY), ke = 1 - Math.exp(-(me.mode === 'climb' ? 16 : 10) * dt), on = me.mode === 'climb' && !me.tr;
    B.r = norm(mix(B.r, on ? me.R : [cy, 0, sy], ke)); B.u = norm(mix(B.u, on ? me.U : [0, 1, 0], ke)); B.f = norm(mix(B.f, on ? me.N.map(v => -v) : [sy, 0, -cy], ke)); const r = B.r, bu = B.u, bf = B.f, fx = bf[0], fz = bf[2], rx = r[0], rz = r[2];
    for (let i = 0; i < 2; i++) {
      const a = this.a[i], h = me.h[i], s = a.side; let want = POSE.idle, brace = 0, tgt = this._tg || (this._tg = { p: V(), q: new THREE.Quaternion() }), k = 18, show = 1, snap = false; this.seat(a, me.mode === 'climb' ? h.reach ? h.reach.g : h.on ? h : null : null, dt, o.fit);
      if (h.reach && me.mode === 'climb') {
        const r = h.reach, hold = r.w > .3 ? .46 : 0, q = clamp((r.t / r.dur - hold) / (1 - hold), 0, 1); brace = hold && q <= 0 ? smooth(r.t / r.dur / hold * 1.6) : 0; const e = 1 - Math.pow(1 - q, 2.4), arc = Math.sin(Math.min(1, q * 1.08) * Math.PI) * .13, g = r.g, n = norm(mix(r.fn, g.n, e)), u = mix(r.fu, g.u, e);
        this.frame(lerp(r.fx, g.x, e) + n[0] * arc + u[0] * arc * .25, lerp(r.fy, g.y, e) + n[1] * arc + u[1] * arc * .25, lerp(r.fz, g.z, e) + n[2] * arc + u[2] * arc * .25, n, u, tgt); want = brace ? POSE.solid : q > .82 ? POSE[g.kind] : POSE.open; snap = true; // 變重時伸手：先撐住原來的地方、發抖，擠夠了力氣才搆出去
      } else if (h.on) { this.frame(h.x, h.y, h.z, h.n, h.u, tgt); want = POSE[h.kind]; snap = true; k = 34; }
      else if (o.carry) { // 兩隻手從左右捧著心石
        const c = o.carry; tgt.p.set(c.x + rx * s * .135 - fx * .01, c.y - .05, c.z + rz * s * .135 - fz * .01); this._t = (this._t || V()).set(-fx * s, 0, -fz * s); tgt.q.setFromRotationMatrix(this.m.makeBasis(this._t, UP, this.tmp2.set(rx * s, 0, rz * s))); want = POSE.carry; k = 40; show = 1; snap = false;
      } else {
        // 沒抓著：準備伸手，或垂在身側
        const up = o.grip || me.mode === 'air' ? 1 : 0, y = up ? .02 + (me.mode === 'air' ? .2 : 0) : -.62, d = up ? .46 : .22, w = up ? .25 : .3; want = up ? POSE.open : POSE.idle;
        const px = body.x + rx * s * w + fx * d, pz = body.z + rz * s * w + fz * d; tgt.p.set(px, body.y + y, pz); this._t = (this._t || V()).set(rx, 0, rz); tgt.q.setFromRotationMatrix(this.m.makeBasis(this._t, UP, this.tmp2.set(-fx, 0, -fz))); show = up; k = up ? 16 : 10;
      }
      if (snap) { a.p.copy(tgt.p); a.p.x += a.off[0]; a.p.y += a.off[1]; a.p.z += a.off[2]; a.q.slerp(tgt.q, 1 - Math.exp(-40 * dt)); a.vis = 1; } else { const e = 1 - Math.exp(-k * dt); a.p.lerp(tgt.p, me.mode === 'air' ? Math.max(e, .5) : e); a.q.slerp(tgt.q, e); a.vis = lerp(a.vis, show, e); }
      // 手指一根一根被拖到邊緣：從小指開始，每根滑脫時整隻手也跟著往下頓一截
      let av = 1; if (F) { av = 0; for (let j = 0; j < 4; j++) { const rank = s > 0 ? 3 - j : j, g = h.on ? M.phase === 'lift' ? smooth((M.pull - .12 - rank * .2 - i * .055) / .06) : M.phase === 'catch' ? .55 * (1 - (M.q || 0)) : 0 : 0; a.fs[j] = lerp(a.fs[j], g, 1 - Math.exp(-(g > a.fs[j] ? 38 : 24) * dt)); av += a.fs[j] / 4; } a.av = av; }
      const pe = 1 - Math.exp(-(snap ? 42 : 14) * dt), H = h.on ? HEAVE[h.kind] : null, upK = up * (1 - drop) * (F ? av : 1); for (let j = 0; j < KEYS; j++) { let v = want[j]; if (H) { v = lerp(v, H.up[j], upK); v = lerp(v, H.top[j], top); v = lerp(v, H.drop[j], drop); } a.pose[j] = lerp(a.pose[j], v, pe); }
      // 沒力時手會抖
      const n1 = Math.sin(this.noise * 47 + i * 2.1) + Math.sin(this.noise * 71 + i), n2 = Math.sin(this.noise * 59 + i * 4) + Math.sin(this.noise * 38 + i * 3);
      const shk = brace * .008; a.hand.position.copy(a.p); a.hand.position.y -= knock * (h.on ? .042 : .02) + brace * .022; a.hand.position.x += n1 * (sh + shk) * .5; a.hand.position.y += n2 * sh * .55; a.hand.quaternion.copy(a.q); const P = a.pose, bob = top * Math.sin(this.noise * 2.6 + i * 2.2), bz = P[7] + bob * .006; a.hand.position.y += bob * .012; const kind = h.on ? h.kind : h.reach ? h.reach.g.kind : 'open', flat = kind === 'bare';
      a.tilt.rotation.set(-P[0], 0, s * (flat ? -.1 : .04) + n1 * sh * 3); a.tilt.position.set(0, (flat && snap ? -.03 : kind === 'wet' && snap ? .045 : .006) - P[6], (snap ? (flat ? .02 : kind === 'wet' ? .075 : .02) : 0) + bz);
      const flex = weak * .22 * Math.sin(this.noise * 23 + i);
      for (let j = 0; j < 4; j++) { const [g1, g2, g3, u] = a.fing[j]; if (F) { const k = H ? (a.fs[j] - av) * up * (1 - drop) : 0, B = H ? H.up : P, W = want, tr = a.fs[j] < .5 && M.phase === 'lift' ? F.pull * F.pull * .1 * Math.sin(this.noise * 83 + j * 2) : 0; g1.rotation.set(-P[1] - (B[1] - W[1]) * k - tr, 0, -u * P[3]); g2.rotation.x = -P[2] - (B[2] - W[2]) * k; g3.rotation.x = -P[5] - (B[5] - W[5]) * k - tr; g1.position.y = -.011 * k; continue; } g1.position.y = 0; g1.rotation.set(-P[1] - flex * .5, 0, -u * P[3]); g2.rotation.x = -P[2] - flex; g3.rotation.x = -P[5]; }
      a.th.rotation.set(-P[4] * .4, 0, s * (.75 - P[4] * .35)); a.t2g.rotation.x = -P[4] * .7;
      const vis = a.vis > .04; a.hand.visible = vis;
      // 手臂：肩膀、手肘、手腕
      const jerk = drop * smooth((a.hand.position.y - body.y + .06) / .22), S = this.sh.set(body.x, body.y - up * (F ? .05 + .3 * F.pull : .2) * (1 - drop) + top * .06 + jerk * .3 - knock * .3 + brace * .07, body.z).add(this.tmp.set(r[0], r[1], r[2]).multiplyScalar(s * C.shoulder)).add(this.tmp.set(bu[0], bu[1], bu[2]).multiplyScalar(C.shoulderY)).add(this.tmp.set(bf[0], bf[1], bf[2]).multiplyScalar(-.02));
      const W = this.wr.set(0, -.082, .002).applyQuaternion(a.tilt.quaternion).add(a.tilt.position).applyQuaternion(a.hand.quaternion).add(a.hand.position);
      const far = W.distanceTo(S) - .96; if (o.hang > 0 && far > 0) S.lerp(W, Math.min(far, o.hang) / (far + .96)); // 手臂被拉到底時，肩膀跟著被往上扯
      const d = this.tmp.subVectors(W, S), L = Math.max(.12, d.length()), la = .4, lb = .4, m = Math.min(L, la + lb - .004), st = Math.max(1, L / (la + lb - .004)), ca = clamp((la * la + m * m - lb * lb) / (2 * la * m), -1, 1), sa = Math.sqrt(1 - ca * ca);
      d.divideScalar(L); const wide = lerp(lerp(.75, 1.15, top), .9, jerk), pu = lerp(lerp(-.8, .3, top), 1.4, jerk), pole = this.tmp2.set(r[0] * s * wide + bu[0] * pu - bf[0] * .25, r[1] * s * wide + bu[1] * pu - bf[1] * .25, r[2] * s * wide + bu[2] * pu - bf[2] * .25); pole.addScaledVector(d, -pole.dot(d)).normalize();
      const E = this.el.copy(S).addScaledVector(d, la * ca * st).addScaledVector(pole, la * sa);
      this.limb(a.upper, S, E, pole); const cuffA = this._a1 || (this._a1 = V()), cuffB = this._a2 || (this._a2 = V()); cuffA.lerpVectors(E, W, .8); cuffB.lerpVectors(E, W, .9); this.limb(a.fore, E, cuffA, pole); this.limb(a.wrist, cuffA, cuffB, pole); this.limb(a.bare, cuffB, W, pole);
      for (const q of [a.upper, a.fore, a.wrist, a.bare]) q.visible = vis;
      const sA = this.sAt[i]; a.band.visible = vis && !!F; sA.show = vis && a.vis > .5; sA.p.lerpVectors(cuffB, W, .3); if (F) { this.limb(a.band, this._b1 = (this._b1 || V()).lerpVectors(cuffB, W, .12), this._b2 = (this._b2 || V()).lerpVectors(cuffB, W, .48), pole); sA.n.set(0, 0, 1).applyQuaternion(a.hand.quaternion); sA.r.set(1, 0, 0).applyQuaternion(a.hand.quaternion); }
    }
    this.straps.m.visible = !!F; if (F) this.straps.update(dt, M, F, this.sAt);
  }
}
