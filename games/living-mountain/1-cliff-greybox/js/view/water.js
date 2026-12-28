// 大瀑布的畫面：一條沿著水路走的布，加上落下的灰色水塊、水霧，和豎井裡的水面
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { rng, clamp, lerp, smooth } from '../config.js';
import { W, SH, band, roar } from '../water.js';
import { bend } from './bend.js';
const O = new THREE.Object3D(), v = new THREE.Vector3(), Z = new THREE.Object3D(); Z.scale.setScalar(0); Z.position.y = -999; Z.updateMatrix();
// 水路的剖面：[y, z]，由上往下
const PATH = [[W.top + .4, -2.6], [W.top, -1.6], [W.top - .5, -.62], [W.eaveY + 1.1, -.55], [W.eaveY + .55, -.2], [W.eaveY + .42, 1.4], [W.eaveY + .2, 2.45], [W.eaveY - .5, 2.95], [W.eaveY - 1.6, 3.12], [W.shelfY + .6, 3.2], [W.shelfY + .3, 3.7], [W.shelfY + .22, 4.5], [W.shelfY - .5, 5.0], [W.shelfY - 2, 5.2], [.3, 5.35], [.12, 6.2], [.06, 8.6]];
export class Falls {
  constructor(scene) {
    this.scene = scene; const r = rng(909); this.on = 0;
    // 布：mode 由 uniform 決定。細流和大水共用
    const P = [], U = [], idx = [], cols = 20; let s = 0, pts = [];
    for (let i = 0; i < PATH.length; i++) { const [y, z] = PATH[i]; if (i) { const [y0, z0] = PATH[i - 1], L = Math.hypot(y - y0, z - z0), n = Math.max(1, Math.ceil(L / 3)); for (let k = 1; k <= n; k++) { const q = k / n; pts.push([lerp(y0, y, q), lerp(z0, z, q), s + L * q]); } s += L; } else pts.push([y, z, 0]); }
    this.len = s; pts.forEach(([y, z, d], j) => { for (let i = 0; i <= cols; i++) { const x = lerp(W.x0 - .05, W.x1 + .05, i / cols); bend(x, y, z, v); P.push(v.x, v.y, v.z); U.push(x, d, y); if (i && j) { const a = j * (cols + 1) + i; idx.push(a - 1, a, a - cols - 2, a, a - cols - 1, a - cols - 2); } } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('q', new THREE.Float32BufferAttribute(U, 3)); g.setIndex(idx);
    this.u = { t: { value: 0 }, front: { value: 99 }, tail: { value: 99 }, tr: { value: 0 }, fogC: { value: scene.fog.color }, fn: { value: 30 }, ff: { value: 420 } };
    const m = new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, side: THREE.DoubleSide, depthWrite: false, vertexShader: 'attribute vec3 q;varying vec3 vq;varying float vD;void main(){vq=q;vec4 p=modelViewMatrix*vec4(position,1.);vD=-p.z;gl_Position=projectionMatrix*p;}',
      fragmentShader: `varying vec3 vq;varying float vD;uniform float t,front,tail,tr,fn,ff;uniform vec3 fogC;
float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
float st(vec2 p,vec2 s,float sp){float l=floor(p.x/s.x);return h(vec2(l+3.,floor((p.y-t*sp*(.8+.5*h(vec2(l,7.))))/s.y)));}
void main(){ float x=vq.x,d=vq.y,y=vq.z; vec3 c;float a;
  float mass=step(front+h(vec2(floor(x/.4),1.))*3.,y)*step(y,tail-h(vec2(floor(x/.3),2.))*6.);
  if(mass>.5){ float n=st(vec2(x,d),vec2(.23,2.6),17.)*.45+st(vec2(x+.1,d),vec2(.09,1.4),20.)*.35+st(vec2(x,d),vec2(.6,5.),14.)*.35; c=mix(vec3(.30,.33,.37),vec3(.84,.87,.9),n); a=.5+.46*n; a*=smoothstep(0.,.22,min(x-${(W.x0 - .05).toFixed(2)},${(W.x1 + .05).toFixed(2)}-x)+h(vec2(floor(d*2.-t*30.),4.))*.25); }
  else { float g=h(vec2(floor(x/.9),5.)),W=mix(.09,.21,g),l=floor(x/W)+g*50.,k=h(vec2(l,11.)),w=smoothstep(.5,mix(.1,.4,k),abs(fract(x/W+.17*sin(d*.21+l))-.5)); float len=mix(-6.,82.,clamp((tr-k*.55)*2.6,0.,1.)); float on=step(d,len)*step(k*.75,tr); float n=st(vec2(x,d),vec2(.13,.9),7.); a=on*w*(.25+.6*n)*step(.32,n+tr*.35); c=vec3(.74,.78,.82); if(a<.02)discard; }
  float f=smoothstep(fn,ff,vD); gl_FragColor=vec4(mix(c,fogC,f*.8),a);
  #include <colorspace_fragment>
}` });
    this.sheet = new THREE.Mesh(g, m); this.sheet.frustumCulled = false; this.sheet.renderOrder = 3; scene.add(this.sheet);
    // 水塊：讓整片水有厚度和重量
    const N = this.N = 380; this.c = Array.from({ length: N }, () => ({ x: lerp(W.x0 + .3, W.x1 - .3, r()), p: r() * this.len, k: r(), w: .16 + r() * r() * .7, h: .9 + r() * 2.6, sp: 14.5 + r() * 5, o: (r() - .5) * .8, sh: .55 + r() * .4 }));
    this.m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, opacity: .82 }), N); this.m.frustumCulled = false; this.m.renderOrder = 4; const col = new THREE.Color(); this.c.forEach((q, i) => this.m.setColorAt(i, col.setRGB(q.sh * .95, q.sh * .98, q.sh * 1.02))); scene.add(this.m); this.m.visible = false;
    // 水霧
    const K = this.K = 150; this.fog = Array.from({ length: K }, () => ({ t: 0, l: 0 })); this.f = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xa9b0b7, transparent: true, opacity: .1, depthWrite: false }), K); this.f.frustumCulled = false; this.f.renderOrder = 5; for (let i = 0; i < K; i++) this.f.setMatrixAt(i, Z.matrix); scene.add(this.f); this.fi = 0;
    // 豎井的水
    const sg = new THREE.BufferGeometry(), a = []; this.sg = sg; for (const [x, z] of [[SH.x0, SH.z1], [SH.x1, SH.z1], [SH.x1, SH.z0], [SH.x0, SH.z0]]) a.push([x, z]); this.sc = a;
    const p = new Float32Array(3 * (4 + 4 + 4)); sg.setAttribute('position', new THREE.BufferAttribute(p, 3)); sg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 9, 4, 9, 8]); this.pool = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: this.u, transparent: true, side: THREE.DoubleSide, depthWrite: false, vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 p;uniform float t;float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
void main(){float l=floor(p.x/.14),n=h(vec2(l,floor((p.y-t*(2.2+h(vec2(l,3.))))/.7)))*.6+h(vec2(floor(p.x/.3)+floor(p.z/.3)*7.,floor((p.y-t*2.)/1.6)))*.4;gl_FragColor=vec4(mix(vec3(.12,.15,.18),vec3(.62,.68,.72),n*n),.8);
#include <colorspace_fragment>
}` })); this.pool.frustumCulled = false; this.pool.visible = false; this.pool.renderOrder = 2; scene.add(this.pool);
    this.r = r; this.dripT = 0; this.mistT = 0;
  }
  at(d) { // 水路上距離 d 的位置
    let s = 0; for (let i = 1; i < PATH.length; i++) { const [y0, z0] = PATH[i - 1], [y1, z1] = PATH[i], L = Math.hypot(y1 - y0, z1 - z0); if (d <= s + L) { const q = (d - s) / L; return [lerp(y0, y1, q), lerp(z0, z1, q), y1 - y0, z1 - z0]; } s += L; } const e = PATH.at(-1); return [e[0], e[1], 0, 1];
  }
  mist(x, y, z, s, life, vy) { const i = this.fi = (this.fi + 1) % this.K, q = this.fog[i]; q.x = x; q.y = y; q.z = z; q.s = s; q.t = q.l = life; q.vy = vy; q.vx = (this.r() - .5) * 1.6; q.vz = .4 + this.r() * 1.8; q.a = this.r() * 6; }
  update(dt, M, me, fx) {
    const w = M.water, u = this.u; u.t.value = (u.t.value + dt) % 600; u.front.value = w ? w.front : 999; u.tail.value = w ? w.tail : 999; u.tr.value = M.trickle; this.sheet.visible = !!w || M.trickle > .004;
    this.m.visible = !!w; if (w) {
      this.c.forEach((q, i) => {
        q.p += q.sp * dt; if (q.p > this.len) q.p -= this.len; const [y, z, dy, dz] = this.at(q.p); if (y < w.front || y > w.tail) { this.m.setMatrixAt(i, Z.matrix); return; }
        const flat = Math.abs(dy) < Math.abs(dz), b = band(y); bend(q.x + Math.sin(q.p * .3 + q.k * 9) * .12, y + (flat ? q.o * .3 : 0), flat ? z : clamp(z + q.o * .7, b[0] + .1, b[1]), O.position); O.rotation.set(flat ? Math.PI / 2 : 0, -q.x / 36, (q.k - .5) * .1, 'YXZ'); O.scale.set(q.w, q.h * (flat ? .6 : 1), .1 + q.w * .35); O.updateMatrix(); this.m.setMatrixAt(i, O.matrix);
      }); this.m.instanceMatrix.needsUpdate = true;
    }
    // 水霧：水頭、岩簷、平台、山腳
    this.mistT -= dt; const e = M.ev?.type === 'fall' ? M.ev.t : 0; if (this.mistT <= 0 && (w || (e > 7 && e < 11))) { this.mistT = .03; const x = lerp(W.x0, W.x1, this.r()); if (!w) this.mist(x, W.top + .5 + this.r(), -1.4 + this.r(), 1 + this.r() * 2, 1.8, .7); else { if (w.front > 1 && w.front < W.top - 2) for (let k = 0; k < 2; k++) this.mist(lerp(W.x0, W.x1, this.r()), w.front + this.r() * 2, band(clamp(w.front, 0, 72))[1], .9 + this.r() * 1.6, .7, -9); if (w.front < W.eaveY && w.tail > W.eaveY) this.mist(x, W.eaveY + .7, this.r() * 2, .6 + this.r() * 1.2, 1.3, 1.4); if (w.front < W.shelfY && w.tail > W.shelfY) this.mist(x, W.shelfY + .5, 3.4 + this.r(), .7 + this.r() * 1.3, 1.2, 1.2); if (w.front < 1 && w.tail > 1) this.mist(x, .6, 5 + this.r() * 3, 1.2 + this.r() * 2.4, 1.9, 1.6); } }
    let any = false; for (let i = 0; i < this.K; i++) { const q = this.fog[i]; if (q.t <= 0) continue; any = true; q.t -= dt; if (q.t <= 0) { this.f.setMatrixAt(i, Z.matrix); continue; } q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vy *= 1 - .8 * dt; const k = q.t / q.l, s = q.s * (1.7 - k * 1.1) * Math.min(1, k * 3); bend(q.x, q.y, q.z, O.position); O.rotation.set(q.a, q.a * 2 + k, 0); O.scale.setScalar(s); O.updateMatrix(); this.f.setMatrixAt(i, O.matrix); } if (any) this.f.instanceMatrix.needsUpdate = true;
    // 滴水：開始前一點點，結束後滴很久
    this.dripT -= dt; const drip = Math.max(M.trickle, M.wet * .8); if (fx && drip > .03 && this.dripT <= 0) { this.dripT = .012 / drip; const near = Math.abs(me.y - 34) < 14, x = lerp(W.x0, W.x1, this.r()); if (near) { fx.add(x, W.eaveY - .82, W.eaveZ + .02, 0, -.5, .1 * this.r(), .02 + this.r() * .03, 1.05, 1, .85, 0); } if (me.y > 36) fx.add(lerp(CHL, CHR, this.r()), Math.min(W.top, me.y + 3 + this.r() * 7), W.back + .1, 0, -1, .1, .018 + this.r() * .025, 1.5, .8, .85, 0); }
    // 豎井
    const L = M.level; this.pool.visible = L > SH.y0 + .02; if (this.pool.visible) { const p = this.sg.attributes.position.array, t = u.t.value; this.sc.forEach(([x, z], i) => { const y = L + Math.sin(t * 2.1 + i * 1.7) * .05; bend(x, y, z, v); p.set([v.x, v.y, v.z], i * 3); }); const yb = SH.y0, y1 = Math.min(L, 40.8); [[3.9, y1], [5.3, y1]].forEach(([x, y], i) => { bend(x, y, SH.z1 + .02, v); p.set([v.x, v.y, v.z], (4 + i) * 3); }); [[3.9, yb], [5.3, yb]].forEach(([x, y], i) => { bend(x, y, SH.z1 + .02, v); p.set([v.x, v.y, v.z], (8 + i) * 3); }); this.sg.attributes.position.needsUpdate = true; }
    return roar(w, me.x, me.y, me.z);
  }
}
const CHL = 1.3, CHR = 7.7;
