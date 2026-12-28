// 天空和遠方。山動的時候，動的是這些東西，不是岩壁。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { rng } from '../config.js';
export const MOON = [-.62, .66, .5]; // 月亮在哪個方向。畫面上的月亮和照出影子的光（world.js）都讀這一個
export const SKY = { top: 0x12161d, mid: 0x2a313b, low: 0x57616d };
export class Sky {
  constructor(scene) {
    this.scene = scene; const r = rng(21);
    scene.background = new THREE.Color(SKY.mid); scene.fog = new THREE.Fog(0x333b45, 30, 420);
    this.dome = new THREE.Group(); scene.add(this.dome);
    const sm = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { a: { value: new THREE.Color(SKY.top) }, b: { value: new THREE.Color(SKY.mid) }, c: { value: new THREE.Color(SKY.low) } }, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec3 p;uniform vec3 a,b,c;void main(){float h=normalize(p).y;vec3 q=h<.12?mix(c,b,smoothstep(-.12,.12,h)):mix(b,a,smoothstep(.12,.85,h));gl_FragColor=vec4(q,1.);\n#include <colorspace_fragment>\n}' });
    this.dome.add(new THREE.Mesh(new THREE.SphereGeometry(760, 24, 16), sm));
    // 月亮
    const moon = new THREE.Mesh(new THREE.CircleGeometry(46, 40), new THREE.MeshBasicMaterial({ color: 0xe9ebec, fog: false })); const md = new THREE.Vector3(...MOON).normalize(); moon.position.copy(md).multiplyScalar(700); moon.lookAt(0, 0, 0); this.dome.add(moon);
    const halo = new THREE.Mesh(new THREE.CircleGeometry(92, 40), new THREE.MeshBasicMaterial({ color: 0xb9bec4, fog: false, transparent: true, opacity: .16, depthWrite: false })); halo.position.copy(md).multiplyScalar(705); halo.lookAt(0, 0, 0); this.dome.add(halo);
    // 遠山：三層尖峰剪影
    this.ridge = new THREE.Group(); scene.add(this.ridge);
    const boxG = new THREE.BoxGeometry(1, 1, 1), peakG = new THREE.CylinderGeometry(.1, 1.05, 1, 5), o = new THREE.Object3D(), layer = (dist, n, h0, h1, w, col) => {
      const m = new THREE.InstancedMesh(peakG, new THREE.MeshBasicMaterial({ color: col, fog: false }), n); m.frustumCulled = false;
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + (r() - .5) * .03, k = .5 + .5 * Math.sin(i * .37 + dist) * Math.sin(i * .11 + 2), h = 60 + h0 + (h1 - h0) * k + r() * (h1 - h0) * .22; o.position.set(Math.cos(a) * dist, h / 2 - 150, Math.sin(a) * dist); o.scale.set(w * (.8 + r() * 1.5), h * (.8 + r() * .35), w * (.8 + r())); o.rotation.y = r() * 6; o.updateMatrix(); m.setMatrixAt(i, o.matrix); }
      this.ridge.add(m); return m;
    };
    layer(600, 46, 70, 230, 92, 0x4a535e); layer(430, 40, 60, 165, 70, 0x3e4650); layer(290, 34, 36, 96, 50, 0x323941);
    // 雲海
    this.sea = new THREE.Group(); scene.add(this.sea);
    const cloud = new THREE.InstancedMesh(boxG, new THREE.MeshLambertMaterial({ color: 0x8a94a0 }), 520); cloud.frustumCulled = false;
    for (let i = 0; i < 520; i++) { const a = r() * Math.PI * 2, d = 46 + Math.pow(r(), .8) * 330; o.position.set(Math.cos(a) * d, -26 - r() * 9 - d * .03, 20 - r() * 300 + Math.sin(a) * d); o.scale.set(18 + r() * 42, 5 + r() * 6, 14 + r() * 30); o.rotation.y = r() * .5; o.updateMatrix(); cloud.setMatrixAt(i, o.matrix); }
    this.sea.add(cloud); this.seaM = cloud.material; this.sea0 = cloud.material.color.clone(); this.sea1 = new THREE.Color(0x3a3836); this.t = 0;
    // 頭頂的雲層：抬頭就看得到，山往上頂時整片壓下來
    this.roof = new THREE.Group(); scene.add(this.roof);
    const rc = new THREE.InstancedMesh(boxG, new THREE.MeshBasicMaterial({ color: 0x474f59, transparent: true, opacity: .55, depthWrite: false }), 260); rc.frustumCulled = false; const cc = new THREE.Color();
    for (let i = 0; i < 260; i++) { const a = r() * Math.PI * 2, d = 16 + Math.pow(r(), .75) * 330; o.position.set(Math.cos(a) * d, 190 + r() * 26, Math.sin(a) * d - 10); o.scale.set(20 + r() * r() * 90, 3 + r() * 6, 5 + r() * 16); o.rotation.y = -.35 + (r() - .5) * .16; o.updateMatrix(); rc.setMatrixAt(i, o.matrix); const g = .3 + r() * .2; rc.setColorAt(i, cc.setRGB(g, g * 1.02, g * 1.05)); }
    this.roof.add(rc); this.roofM = rc.material; this.roof0 = rc.material.color.clone(); this.drift = 0;
  }
  // s：山往上頂了多少（0..1），wind：風有多大
  // 山要動的時候，就算你背對岩壁也看得出來：大震動的光從腳下的雲海透上來，大瀑布的光從頭頂的雲層透下來
  lit(dt, M) {
    this.t += dt; const g = Math.max(M.vein, M.hint * .42) * (.88 + .12 * Math.sin(this.t * 1.9)), up = M.vmode ? 0 : g, dn = M.vmode && M.water === null ? g : 0; this.up = (this.up || 0) + (up - (this.up || 0)) * Math.min(1, dt * 4); this.dn = (this.dn || 0) + (dn - (this.dn || 0)) * Math.min(1, dt * 4);
    this.seaM.color.copy(this.sea0).lerp(this.sea1, this.up * .8); this.seaM.emissive.setRGB(.5 * this.up, .12 * this.up, .025 * this.up); const c = this.roof0, k = this.dn; this.roofM.color.setRGB(c.r + 1.5 * k, c.g + .42 * k, c.b + .1 * k);
  }
  update(dt, s, wind, cam) {
    this.drift += dt * wind; this.dome.position.set(cam.x, cam.y - 150 * s, cam.z); this.ridge.position.set(cam.x * .85, cam.y * .45 - 78 * s, cam.z * .88); this.up1 = (this.up1 || 0) + (Math.max(0, cam.y - 24) * .62 - (this.up1 || 0)) * (dt ? 1 - Math.exp(-.35 * dt) : 0); this.sea.position.y = this.up1 - 30 * s; /* 走得越高，雲海跟著漲上來，把走過的路淹掉 */ this.sea.position.x = Math.sin(this.drift * .02) * 14;
    this.roof.position.set(this.drift * 1.6 % 60, cam.y * .5 - 96 * s, cam.z * .85);
  }
}
