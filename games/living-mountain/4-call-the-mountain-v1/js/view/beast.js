// 病魔「濕」的樣子：一團站起來的黑水，駝著背，頭垂在前面，兩條長手拖在地上；翻倒時肚子朝天，露出發紅的病根。
// 身體是一條會彎的管子，每一格畫面照姿勢重新算一次。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { clamp, lerp, smooth, rng } from '../config.js';
import { U } from './ground.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), GL = { value: 0 }, HU = { value: 0 }, T = { value: 0 };
function tar() {
  const m = new THREE.MeshLambertMaterial({ color: 0x07090d }); m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { nz: U.nz, gl: GL, hu: HU, bt: T }); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vO;').replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
vO=(instanceMatrix*vec4(position,1.)).xyz;
#else
vO=position;
#endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler3D;uniform sampler3D nz;uniform float gl,hu,bt;varying vec3 vO;').replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec4 q1=texture(nz,vec3(vO.x*.16,vO.y*.055+bt*.05,vO.z*.16)),q2=texture(nz,vec3(vO.x*.5,vO.y*.2+bt*.13,vO.z*.5)+.3); { vec3 g=(viewMatrix*vec4((q1.xyz-.5)*1.5+(q2.xyz-.5)*.9,0.)).xyz; g-=normal*dot(g,normal); normal=normalize(normal-g*1.1); }`)
      .replace('#include <opaque_fragment>', `{ vec3 V=normalize(vViewPosition),L=normalize((viewMatrix*vec4(-.62,.66,.5,0.)).xyz); float sp=pow(max(0.,dot(normal,normalize(L+V))),46.),f=pow(1.-max(0.,dot(normal,V)),3.); outgoingLight+=vec3(.7,.8,.92)*sp*.6+vec3(.10,.125,.16)*f; float v=smoothstep(.03,.0,abs(q2.a-.5))*smoothstep(.62,.45,q1.a); outgoingLight+=vec3(1.,.1,.03)*v*(gl*1.1+hu*1.6+.05); }\n#include <opaque_fragment>`); }; return m;
}
// 一條沿著曲線長出來的管子：n 圈、每圈 m 點
class Tube {
  constructor(n, m, mat, parent) { this.n = n; this.m = m; const g = this.g = new THREE.BufferGeometry(), I = []; this.p = new Float32Array(n * (m + 1) * 3); g.setAttribute('position', new THREE.BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nn = new Float32Array(this.p.length), 3)); for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) { const a = i * (m + 1) + j, b = a + 1, c = a + m + 1, d = c + 1; I.push(a, b, d, a, d, c); } g.setIndex(I); this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.castShadow = true; parent.add(this.mesh); this.c = Array.from({ length: n }, () => [V(), 0]); }
  // P：控制點 [x,y,z,粗細]。bump(角度, 沿線位置)：表面的凹凸
  set(P, bump) {
    const { n, m, p, c } = this, K = P.length - 1; for (let i = 0; i < n; i++) { const u = i / (n - 1) * K, k = Math.min(K - 1, Math.floor(u)), t = u - k, a = P[Math.max(0, k - 1)], b = P[k], d = P[k + 1], e = P[Math.min(K, k + 2)], f = j => .5 * (2 * b[j] + (d[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * d[j] - e[j]) * t * t + (3 * b[j] - a[j] - 3 * d[j] + e[j]) * t * t * t); c[i][0].set(f(0), f(1), f(2)); c[i][1] = Math.max(.01, f(3)); }
    const D = this.D || (this.D = V()), X = this.X || (this.X = V()), Z = this.Z || (this.Z = V()); for (let i = 0; i < n; i++) { D.subVectors(c[Math.min(n - 1, i + 1)][0], c[Math.max(0, i - 1)][0]).normalize(); if (i === 0) X.set(1, 0, 0); X.addScaledVector(D, -X.dot(D)).normalize(); Z.crossVectors(D, X); const [o, r] = c[i]; for (let j = 0; j <= m; j++) { const a = j / m * 6.28319, R = r * bump(a, i / (n - 1)), s = Math.sin(a) * R, q = Math.cos(a) * R, w = (i * (m + 1) + j) * 3; p[w] = o.x + X.x * q + Z.x * s; p[w + 1] = o.y + X.y * q + Z.y * s; p[w + 2] = o.z + X.z * q + Z.z * s; } }
    const g = this.g; g.attributes.position.needsUpdate = true; g.computeVertexNormals(); const N = g.attributes.normal; for (let i = 0; i < n; i++) { const a = i * (m + 1), b = a + m, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); } N.needsUpdate = true;
  }
}
// 五種姿勢的脊椎：腳邊 → 背 → 頭
const SPINE = {
  stand: [[0, -.2, 0, 3.1], [0, .5, .1, 2.35], [0, 1.9, .35, 1.75], [0, 3.6, .3, 1.85], [0, 4.9, -.35, 1.5], [0, 5.15, -1.35, .92], [0, 4.5, -2.05, .68], [0, 3.8, -2.3, .05]],
  rear: [[0, -.2, 0, 2.9], [0, .7, .1, 2.1], [0, 2.6, .4, 1.6], [0, 4.7, .6, 1.8], [0, 6.2, .1, 1.5], [0, 6.9, -.8, .95], [0, 6.5, -1.6, .7], [0, 5.9, -1.9, .05]],
  slam: [[0, -.2, 0, 3.3], [0, .5, 0, 2.6], [0, 1.6, -.2, 2], [0, 2.7, -.9, 1.9], [0, 3, -2, 1.5], [0, 2.6, -2.9, .95], [0, 1.9, -3.4, .7], [0, 1.4, -3.6, .05]],
  tall: [[0, -.2, 0, 3.1], [0, .9, 0, 2], [0, 3.4, .1, 1.35], [0, 6.2, .1, 1.2], [0, 8.8, -.1, 1.1], [0, 10.8, -.3, .85], [0, 12.2, -.4, .55], [0, 13.2, -.4, .05]],
  down: [[0, .1, -2.7, .2], [0, .25, -2, 1.05], [0, .3, -.8, 1.4], [0, .35, .7, 1.5], [0, .3, 2.2, 1.35], [0, .25, 3.4, .95], [0, .2, 4.2, .7], [0, .1, 4.8, .05]] };
const mixP = (a, b, k) => a.map((p, i) => p.map((v, j) => v + (b[i][j] - v) * k)), NG = 16;
export class Beast {
  constructor(scene) {
    const g = this.g = new THREE.Group(); scene.add(g); const mat = tar(); this.body = new Tube(46, 40, mat, g); this.arms = [-1, 1].map(() => new Tube(26, 16, mat, g)); this.t = 0;
    const gm = tar(); this.gl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 3), gm, NG); this.gl.frustumCulled = false; this.gl.castShadow = true; scene.add(this.gl); this.o = new THREE.Object3D();
    // 病根：每一條是三股纏在一起的紅色細根
    this.rm = new THREE.MeshLambertMaterial({ color: 0x5a0d08, emissive: 0xff2410 }); this.roots = [0, 1, 2].map(() => [0, 1, 2].map(() => { const t = new Tube(22, 7, this.rm, g); t.mesh.castShadow = false; return t; }));
    this.glow = 0; this.at = V(); this.slap = 0;
  }
  update(dt, D, me, yaw) {
    this.t += dt; const t = T.value = this.t, g = this.g, gone = D.st === 'gone'; HU.value = D.hurt; this.gone = gone ? (this.gone || 0) + dt : 0; const k = gone ? smooth(1 - this.gone / 2.4) : 1; g.visible = k > 0 && !(D.sink > .995 && D.st === 'sleep');
    this.size = lerp(this.size ?? D.s, D.s, 1 - Math.exp(-3 * dt)); const F = D.flip, R = D.rear * (1 - F), S = D.sink, Q = D.up; this.slap += ((D.st === 'slam' ? 1 : 0) - this.slap) * (1 - Math.exp(-(D.st === 'slam' ? 26 : 4) * dt)); const A = this.slap * (1 - F), sp = Math.hypot(D.vx, D.vz), wk = Math.sin(t * 2.6) * Math.min(1, sp / 3) * (1 - F);
    g.position.set(D.x, D.y - S * 1.1 * this.size, D.z); g.rotation.y = -D.face; g.scale.set(this.size * (1 + S * .25), this.size * Math.max(.02, (1 - S * .8) * k), this.size * (1 + S * .25)); GL.value = F * .4 + R * .8; if (!g.visible) { this.glow = 0; this.drops(D, dt); return; }
    let P = SPINE.stand; if (R > .003) P = mixP(P, SPINE.rear, R); if (A > .003) P = mixP(P, SPINE.slam, A); if (Q > .003) P = mixP(P, SPINE.tall, Q); if (F > .003) P = mixP(P, SPINE.down, F); const br = Math.sin(t * 1.4) * .05, sh = D.hurt * .16; P = P.map((p, i) => [p[0] + (wk * .12 + Math.sin(t * .9 + i * .6) * .05) * i * .5 + Math.sin(t * 47 + i) * sh, p[1] + br * i * .4, p[2] + Math.cos(t * 41 + i) * sh, p[3]]);
    // 往下流的水痕，加上慢慢鼓動
    this.body.set(P, (a, u) => 1 + .055 * Math.sin(a * 5 + Math.sin(u * 9 + 1) * 1.6) * Math.sin(u * 17 + t * 1.6) + .05 * Math.sin(a * 9 + u * 3) + .06 * Math.sin(a * 2 + t * .9 + u * 5) + (u < .1 ? .16 * Math.sin(a * 7 + Math.sin(t * .7) + 2) * (1 - u * 10) : 0));
    [-1, 1].forEach((s, i) => {
      const sho = V(P[4][0] * .5 + P[3][0] * .5 + s * lerp(1.25, 1.2, F), lerp(P[3][1], P[4][1], .55), lerp(P[3][2], P[4][2], .5)), st = s * wk, h = V(s * 2.7, .15, -2.3 - st * 1.1), e = V(s * 3.1, 2.4, .3); h.lerp(V(s * 1.9, 9.2, -.6), R).lerp(V(s * 1.7, .1, -5.6), A).lerp(V(s * .9, 12.4, -.3), Q).lerp(V(s * 4.4, .15, 1 + s * .8), F); e.lerp(V(s * 2.7, 6.6, .7), R).lerp(V(s * 2.6, 2.7, -3), A).lerp(V(s * 1.5, 8.6, .1), Q).lerp(V(s * 3.2, .9, 1.8), F); const m = (a, b, q) => a.clone().lerp(b, q), L = [[sho, 1.05], [m(sho, e, .55).add(V(0, .12, 0)), .72], [e, .6], [m(e, h, .55), .5], [m(e, h, .88), .62], [h, .7], [h.clone().add(V(0, -.1, -.55)), .05]].map(([v, r]) => [v.x, v.y, v.z, r]);
      this.arms[i].set(L, (a, u) => 1 + .1 * Math.sin(a * 3 + u * 11 + t * 1.2 + i) + .07 * Math.sin(a * 5 - u * 23) + (u > .82 ? .18 * Math.max(0, Math.sin(a * 4 + 1)) : 0));
    });
    const beat = .75 + .25 * Math.sin(t * 5.2); this.rm.emissive.setRGB(1.1 * beat, .1 * beat, .035 * beat); this.roots.forEach((b, a) => { const mid = D.roots >> 1, on = F > .1 && a < D.roots, w = (a - (D.roots - 1) / 2) * 1.2, pl = a === mid ? D.pull : 0, hk = this.hk = a === mid ? (this.hk || 0) + ((D.pull > 0 ? 1 : 0) - (this.hk || 0)) * (1 - Math.exp(-14 * dt)) : this.hk || 0, hp = a === mid && hk > .01 ? this.hand(g, me, yaw) : null; b.forEach((q, c) => { q.mesh.visible = on; if (!on) return; const L = []; for (let i = 0; i < 6; i++) { const u = i / 5, tw = u * 4.6 + c * 2.1 + t * .7, r = .2 + u * .34 * (1 - pl * .7); const q3 = [w + w * u * .5 + Math.cos(tw) * r + Math.sin(t * 1.7 + a + u * 3) * .16 * u, 1.1 + u * 2.2 * smooth(F * 1.2 - .1) + Math.sin(t * 2.3 + c) * .04, -.5 - u * .7 + Math.sin(tw) * r, .24 * (1 - u) + .035]; if (hp) { const z = hk * u, y = Math.cos(tw) * .1 * (1 - u), sag = Math.sin(u * 3.14) * (1.25 - pl * .3); q3[0] = lerp(q3[0], lerp(w, hp.x, u) + y, hk); q3[1] = lerp(q3[1], lerp(1.1, hp.y, u) + sag + (Math.random() - .5) * .04 * u, hk); q3[2] = lerp(q3[2], lerp(-.5, hp.z, u) + Math.sin(tw) * .1 * (1 - u), hk); q3[3] *= 1 - z * .5; } L.push(q3); } q.set(L, () => 1); }); });
    this.at.set(D.x, D.y + 3 * this.size, D.z); this.glow = 24 * F * beat * k + 5 * R; this.drops(D, dt);
  }
  // 玩家的手在哪裡（換成病魔自己的座標），被抓住的那條病根會被拉過去
  hand(g, me, yaw) { const v = this.hv || (this.hv = V()); v.set(me.x + Math.sin(yaw) * .5, me.y + 1.13, me.z - Math.cos(yaw) * .5); g.updateMatrixWorld(); return g.worldToLocal(v); }
  drops(D) { for (let q = 0; q < NG; q++) { const e = D.globs[q]; if (e) { const w = Math.sin(this.t * 9 + q); this.o.position.set(e.x, e.y, e.z); this.o.rotation.set(this.t * 3, q, 0); this.o.scale.set(.72 + .1 * w, .72 - .1 * w, .8); } else { this.o.position.set(0, -99, 0); this.o.scale.setScalar(0); } this.o.updateMatrix(); this.gl.setMatrixAt(q, this.o.matrix); } this.gl.instanceMatrix.needsUpdate = true; }
}
