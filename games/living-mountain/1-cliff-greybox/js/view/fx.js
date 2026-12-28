// 小碎屑：灰塵、碎石、水珠都是小灰方塊，共用一個池子
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { bend, bendDir } from './bend.js';
const MAX = 900;
export class Fx {
  constructor(scene) {
    const m = this.m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), MAX); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m);
    this.a = new Float32Array(MAX * 12); this.i = 0; this.o = new THREE.Object3D(); this.c = new THREE.Color(); this.o.scale.setScalar(0); this.o.updateMatrix(); for (let i = 0; i < MAX; i++) { m.setMatrixAt(i, this.o.matrix); m.setColorAt(i, this.c.setScalar(.7)); }
    this.v = new THREE.Vector3(); this.d = new THREE.Vector3(); this.live = new Uint8Array(MAX); this.half = 1; this.puffs = new Puffs(scene);
  }
  puff(x, y, z, vx, vy, vz, size, life, a) { bend(x, y, z, this.v); bendDir(x, vx, vz, this.d); this.puffs.add(this.v, this.d.x, vy, this.d.z, size, life, a); }
  // 岩壁座標的位置、世界方向的速度
  add(x, y, z, vx, vy, vz, size, life, grav, g, drag = 1) {
    const i = this.i = (this.i + 1) % MAX, k = i * 12, a = this.a; bend(x, y, z, this.v); bendDir(x, vx, vz, this.d);
    a[k] = this.v.x; a[k + 1] = this.v.y; a[k + 2] = this.v.z; a[k + 3] = this.d.x; a[k + 4] = vy; a[k + 5] = this.d.z; a[k + 6] = size; a[k + 7] = life; a[k + 8] = life; a[k + 9] = grav; a[k + 10] = drag; a[k + 11] = Math.random() * 6.28; this.live[i] = 1; this.m.setColorAt(i, this.c.setScalar(g)); this.m.instanceColor.needsUpdate = true;
  }
  burst(x, y, z, n, nx, nz, o = {}) {
    for (let i = 0; i < n * this.half; i++) { const r = () => Math.random() - .5, s = o.sp || .7; this.add(x + r() * (o.w || .12), y + r() * .05, z + r() * (o.w || .12) * .4, (nx * .7 + r() * 1.3) * s, (r() + (o.up ?? .1)) * s * 1.6, (nz * .7 + r() * 1.3) * s, (o.size || .018) * (.5 + Math.random()), (o.life || .7) * (.6 + Math.random() * .7), o.grav ?? .5, (o.g ?? .72) * (.85 + Math.random() * .3), o.drag ?? 2.2); }
  }
  update(dt, load) {
    this.puffs.update(dt); const a = this.a, o = this.o, g = 11 * load; let any = false;
    for (let i = 0; i < MAX; i++) {
      if (!this.live[i]) continue; const k = i * 12; any = true; a[k + 7] -= dt;
      if (a[k + 7] <= 0) { this.live[i] = 0; o.scale.setScalar(0); o.position.set(0, -999, 0); o.updateMatrix(); this.m.setMatrixAt(i, o.matrix); continue; }
      const f = Math.exp(-a[k + 10] * dt); a[k + 3] *= f; a[k + 5] *= f; a[k + 4] = a[k + 4] * f - g * a[k + 9] * dt; a[k] += a[k + 3] * dt; a[k + 1] += a[k + 4] * dt; a[k + 2] += a[k + 5] * dt;
      const q = a[k + 7] / a[k + 8]; o.position.set(a[k], a[k + 1], a[k + 2]); o.scale.setScalar(a[k + 6] * Math.min(1, q * 2.2)); o.rotation.set(a[k + 11] + q * 5, a[k + 11] * 2, q * 4); o.updateMatrix(); this.m.setMatrixAt(i, o.matrix);
    }
    if (any) this.m.instanceMatrix.needsUpdate = true;
  }
}
// 灰塵團：一小片會散開、變淡的灰，永遠正對鏡頭。貼到眼前就淡掉，不會糊住畫面
const NP = 60;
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
