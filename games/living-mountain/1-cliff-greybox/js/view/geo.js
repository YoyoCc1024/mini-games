// 把一堆方塊合成一個網格。頂點先彎好，附上「岩壁座標」給著色器用。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { bend, bendDir } from './bend.js';
import { inject } from './sweep.js';
const v = new THREE.Vector3(), nn = new THREE.Vector3();
export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.w = []; this.k = []; this.idx = []; }
  // quad 四個角（岩壁座標，逆時針），g 是灰階（也可以四個角各給一個），kind 給著色器：0 岩石 1 水道 2 平台
  quad(a, b, c, d, n, gs, kind = 0) {
    const i = this.p.length / 3; let j = 0;
    for (const q of [a, b, c, d]) { const g = gs.length ? gs[j++] : gs; bend(q[0], q[1], q[2], v); this.p.push(v.x, v.y, v.z); bendDir(q[0], n[0], n[2], nn); this.n.push(nn.x, n[1], nn.z); this.c.push(g, g, g); this.w.push(q[0], q[1], q[2]); this.k.push(kind); }
    this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  tri(a, b, c, g, kind = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    let n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l);
    const i = this.p.length / 3;
    for (const q of [a, b, c]) { bend(q[0], q[1], q[2], v); this.p.push(v.x, v.y, v.z); bendDir(q[0], n[0], n[2], nn); this.n.push(nn.x, n[1], nn.z); this.c.push(g, g, g); this.w.push(q[0], q[1], q[2]); this.k.push(kind); }
    this.idx.push(i, i + 1, i + 2);
  }
  box(x0, x1, y0, y1, z0, z1, g, o = {}) {
    const k = o.kind || 0, nx = Math.max(1, Math.ceil((x1 - x0) / 2)), sk = o.skip || '';
    for (let i = 0; i < nx; i++) {
      const a = x0 + (x1 - x0) * i / nx, b = x0 + (x1 - x0) * (i + 1) / nx;
      if (!sk.includes('f')) this.quad([a, y0, z1], [b, y0, z1], [b, y1, z1], [a, y1, z1], [0, 0, 1], g, k);
      if (!sk.includes('b')) this.quad([b, y0, z0], [a, y0, z0], [a, y1, z0], [b, y1, z0], [0, 0, -1], g, k);
      if (!sk.includes('t')) this.quad([a, y1, z1], [b, y1, z1], [b, y1, z0], [a, y1, z0], [0, 1, 0], g * (o.top || 1.12), k);
      if (!sk.includes('u')) this.quad([a, y0, z0], [b, y0, z0], [b, y0, z1], [a, y0, z1], [0, -1, 0], g * .8, k);
    }
    if (!sk.includes('l')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], g * .95, k);
    if (!sk.includes('r')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], g * .95, k);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('aw', new THREE.Float32BufferAttribute(this.w, 3)); g.setAttribute('ak', new THREE.Float32BufferAttribute(this.k, 1));
    g.setIndex(this.idx); return g;
  }
}
// 灰岩材質：方格狀的明暗斑，讓貼著牆時也看得出自己在移動
export function rockMaterial(o = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, ...o });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aw;attribute float ak;varying vec3 vW;varying float vK;varying vec3 vNN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=aw;vK=ak;vNN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW;varying float vK;varying vec3 vNN;
float h31(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
float cell(vec3 p,vec3 s){return h31(floor(p/s)+.5);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ vec3 q=vW; float d=gl_FragCoord.w;
  float near=smoothstep(.02,.22,d);
  float a=cell(q,vec3(.5,.34,.5))-.5, b=cell(q+7.3,vec3(.16,.1,.16))-.5, c=cell(q+3.1,vec3(1.7,2.6,1.7))-.5;
  float m=1.+c*.13+a*.1+b*.11*near;
  if(vK>.5&&vK<1.5){ float st=cell(vec3(q.x,q.y*.04,q.z),vec3(.13,.31,.5)); float st2=cell(vec3(q.x+.4,q.y*.02,q.z),vec3(.42,.3,.9)); m=.62+st*.2+st2*.18+b*.05*near; }
  // 洞裡暗，豎井越往上越亮，井壁留著一圈圈水線
  if(q.x>2.9&&q.x<12.7&&q.z<-1.22&&q.y>38.55&&q.y<50.7){ float k=smoothstep(-1.2,-4.6,q.z); m*=mix(1.,.5,k);
    if(q.x<5.75&&q.z<-5.15){ m*=mix(1.7,7.5,smoothstep(39.5,50.,q.y)*smoothstep(39.5,50.,q.y)); float b2=cell(vec3(1.,q.y,1.),vec3(9.,.42,9.)); m*=q.y<48.3?(b2>.6?.72:.95):1.25; }
    else if(q.y>47.9) m*=mix(1.5,4.6,k); }
  diffuseColor.rgb*=m; }`);
    inject(s);
  };
  return m;
}
