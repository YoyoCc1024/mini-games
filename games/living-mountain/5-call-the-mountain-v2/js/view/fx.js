// 小碎屑：灰塵、碎石、水珠都是小灰方塊，共用一個池子
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { CFG } from '../config.js';
const MAX = 900;
// 一塊有稜有角的碎石，每一塊大小、轉向不同就夠像了
function shard() { const g = new THREE.IcosahedronGeometry(.62, 0), p = g.attributes.position, m = new Map(); for (let i = 0; i < p.count; i++) { const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(3)).join(); if (!m.has(k)) m.set(k, .62 + ((m.size * 7919) % 97) / 97 * .7); const f = m.get(k); p.setXYZ(i, p.getX(i) * f * 1.15, p.getY(i) * f * .8, p.getZ(i) * f); } return g; }
export class Fx {
  constructor(scene) {
    const m = this.m = new THREE.InstancedMesh(shard(), new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), MAX); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m);
    this.a = new Float32Array(MAX * 12); this.i = 0; this.o = new THREE.Object3D(); this.c = new THREE.Color(); this.o.scale.setScalar(0); this.o.updateMatrix(); for (let i = 0; i < MAX; i++) { m.setMatrixAt(i, this.o.matrix); m.setColorAt(i, this.c.setScalar(.7)); }
    this.v = new THREE.Vector3(); this.d = new THREE.Vector3(); this.live = new Uint8Array(MAX); this.puffs = new Puffs(scene);
  }
  puff(x, y, z, vx, vy, vz, size, life, a) { this.puffs.add(this.v.set(x, y, z), vx, vy, vz, size, life, a); }
  add(x, y, z, vx, vy, vz, size, life, grav, g, drag = 1) {
    const i = this.i = (this.i + 1) % MAX, k = i * 12, a = this.a; 
    a[k] = x; a[k + 1] = y; a[k + 2] = z; a[k + 3] = vx; a[k + 4] = vy; a[k + 5] = vz; a[k + 6] = size; a[k + 7] = life; a[k + 8] = life; a[k + 9] = grav; a[k + 10] = drag; a[k + 11] = Math.random() * 6.28; this.live[i] = 1; this.m.setColorAt(i, this.c.setScalar(g)); this.m.instanceColor.needsUpdate = true;
  }
  burst(x, y, z, n, N, o = {}) { // N：岩面朝外的方向
    for (let i = 0; i < n; i++) { const r = () => Math.random() - .5, s = o.sp || .7, w = o.w || .12; this.add(x + r() * w, y + r() * w * .5, z + r() * w, (N[0] * .7 + r() * 1.3) * s, (N[1] * .5 + r() + (o.up ?? .1)) * s * 1.4, (N[2] * .7 + r() * 1.3) * s, (o.size || .018) * (.5 + Math.random()), (o.life || .7) * (.6 + Math.random() * .7), o.grav ?? .5, (o.g ?? .72) * (.85 + Math.random() * .3), o.drag ?? 2.2); }
  }
  update(dt, load) {
    this.puffs.update(dt); const a = this.a, o = this.o, g = CFG.g * load; let any = false;
    for (let i = 0; i < MAX; i++) {
      if (!this.live[i]) continue; const k = i * 12; any = true; a[k + 7] -= dt;
      if (a[k + 7] <= 0) { this.live[i] = 0; o.scale.setScalar(0); o.position.set(0, -999, 0); o.updateMatrix(); this.m.setMatrixAt(i, o.matrix); continue; }
      const f = Math.exp(-a[k + 10] * dt); a[k + 3] *= f; a[k + 5] *= f; a[k + 4] = a[k + 4] * f - g * a[k + 9] * dt; a[k] += a[k + 3] * dt; a[k + 1] += a[k + 4] * dt; a[k + 2] += a[k + 5] * dt;
      const q = a[k + 7] / a[k + 8]; o.position.set(a[k], a[k + 1], a[k + 2]); o.scale.setScalar(a[k + 6] * Math.min(1, q * 2.2)); o.rotation.set(a[k + 11] + q * 5, a[k + 11] * 2, q * 4); o.updateMatrix(); this.m.setMatrixAt(i, o.matrix);
    }
    if (any) this.m.instanceMatrix.needsUpdate = true;
  }
}
// 灰塵團：一小片會散開、變淡的灰，永遠正對鏡頭。它浮在空氣裡，不算重力，所以也不吃體重倍率。貼到眼前就淡掉，不會糊住畫面
const NP = 170;
class Puffs {
  constructor(scene) {
    this.p = Array.from({ length: NP }, () => ({ t: 1, life: 0 })); this.i = 0; const g = this.g = new THREE.BufferGeometry(); this.pos = new Float32Array(NP * 3); this.dat = new Float32Array(NP * 2); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('d', new THREE.BufferAttribute(this.dat, 2));
    const m = this.m = new THREE.Points(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { h: { value: 500 } }, vertexShader: 'attribute vec2 d;varying float a;uniform float h;void main(){vec4 q=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*q;gl_PointSize=d.x*h/max(.1,-q.z);a=d.y*smoothstep(.12,.6,-q.z);}', fragmentShader: 'varying float a;void main(){float r=length(gl_PointCoord-.5)*2.;float k=max(0.,exp(-r*r*3.2)-.041);gl_FragColor=vec4(vec3(.36,.355,.35),a*k);\n#include <colorspace_fragment>\n}' }));
    m.frustumCulled = false; m.visible = false; m.onBeforeRender = (r, s, c) => { m.material.uniforms.h.value = r.domElement.height * c.projectionMatrix.elements[5] * .5; }; scene.add(m);
  }
  add(v, vx, vy, vz, size, life, a) { this.p[this.i = (this.i + 1) % NP] = { x: v.x, y: v.y, z: v.z, vx, vy, vz, size, life, a, t: 0 }; }
  update(dt) {
    let any = false; this.p.forEach((p, i) => { if (p.t >= p.life) { this.dat[i * 2 + 1] = 0; this.dat[i * 2] = 0; return; } any = true; p.t += dt; const f = Math.exp(-1.8 * dt); p.vx *= f; p.vy *= f; p.vz *= f; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; const q = Math.min(1, p.t / p.life); this.pos.set([p.x, p.y, p.z], i * 3); this.dat[i * 2] = p.size * (.6 + 2.2 * Math.sqrt(q)); this.dat[i * 2 + 1] = p.a * Math.min(1, p.t / .05) * (1 - q) * (1 - q); });
    this.m.visible = any; if (any) { this.g.attributes.position.needsUpdate = true; this.g.attributes.d.needsUpdate = true; }
  }
}
