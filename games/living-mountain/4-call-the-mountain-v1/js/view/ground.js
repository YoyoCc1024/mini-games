// 山的表面。頂點先擺在平常的高度，每一格畫面再由顯示卡加上起伏，算式和 land.js 的 extra() 一樣，兩邊要一起改。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { base, BOX, NB, NR, noise } from '../land.js';
import { rng, clamp, smooth } from '../config.js';
const v4 = n => Array.from({ length: n }, () => new THREE.Vector4());
export const U = { ba: { value: v4(NB) }, ra: { value: v4(NR) }, bk: { value: v4(2) }, lf: { value: new THREE.Vector4(0, 0, 1, 0) }, bn: { value: 0 }, tm: { value: 0 }, li: { value: .25 }, ch: { value: new THREE.Vector4(0, 0, 0, 0) }, heal: { value: new THREE.Vector4(0, 0, 0, 0) }, wt: { value: null }, nz: { value: null } };
export const EXTRA = `
uniform vec4 ba[${NB}];uniform vec4 ra[${NR}];uniform vec4 lf;uniform float tm,li;uniform int bn;
float extra(vec2 p){ float h=li*sin(tm*.9+p.y*.06)*.5,cr=1.+.22*sin(p.x*2.1+p.y*.7)*sin(p.y*1.9-p.x*.6);
 for(int i=0;i<${NB};i++){ if(i>=bn) break; vec2 d=p-ba[i].xy; float q=dot(d,d)/(ba[i].z*ba[i].z); if(q<1.) h+=ba[i].w*(1.-q)*(1.-q)*cr; }
 for(int i=0;i<${NR};i++){ if(ra[i].w==0.) continue; float d=(length(p-ra[i].xy)-ra[i].z)/1.7; h+=ra[i].w*exp(-d*d); }
 if(lf.w>0.) h+=lf.w*(1.-smoothstep(.85,1.25,length(p-lf.xy)/lf.z)); return h; }`;
// 一張小的立體雜訊：岩面的紋路和裂縫都從這裡來
function noise3() {
  const N = 32, r = rng(2024), h = new Float32Array(N * N * N), at = (x, y, z) => h[((z + N) % N) * N * N + ((y + N) % N) * N + (x + N) % N];
  for (const [S, w] of [[4, .5], [8, .3], [16, .2]]) { const L = Array.from({ length: S * S * S }, () => r()), q = (x, y, z) => L[(z % S) * S * S + (y % S) * S + x % S], sm = t => t * t * (3 - 2 * t); for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = S / N, X = x * k, Y = y * k, Z = z * k, a = Math.floor(X), b = Math.floor(Y), c = Math.floor(Z), u = sm(X - a), v = sm(Y - b), t = sm(Z - c), l = (p, q, t) => p + (q - p) * t; h[z * N * N + y * N + x] += w * l(l(l(q(a, b, c), q(a + 1, b, c), u), l(q(a, b + 1, c), q(a + 1, b + 1, c), u), v), l(l(q(a, b, c + 1), q(a + 1, b, c + 1), u), l(q(a, b + 1, c + 1), q(a + 1, b + 1, c + 1), u), v), t); } }
  const d = new Uint8Array(N * N * N * 4), b = v => clamp(Math.round(128 + v * 508), 0, 255); for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (z * N * N + y * N + x) * 4; d[i] = b((at(x + 1, y, z) - at(x - 1, y, z)) / 2); d[i + 1] = b((at(x, y + 1, z) - at(x, y - 1, z)) / 2); d[i + 2] = b((at(x, y, z + 1) - at(x, y, z - 1)) / 2); d[i + 3] = Math.round(at(x, y, z) * 255); }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
const FRAG = `precision highp sampler3D;uniform sampler3D nz;uniform sampler2D wt;uniform vec4 bk[2];uniform vec4 ch,heal;uniform vec4 ba[${NB}];uniform vec4 ra[${NR}];uniform float tm;uniform int bn;varying vec3 vW;varying float vE;vec3 rkG;float wetK,glow;`;
const COLOR = `
{ vec3 q=mat3(.8,.36,-.48,-.6,.48,-.64,0.,.8,.6)*vW; float D=1./gl_FragCoord.w,near=smoothstep(34.,5.,D),close=smoothstep(7.,1.2,D);
  vec4 a=texture(nz,q*.045),b=texture(nz,q*.17+.37),c=texture(nz,q*.6+.11),e=vec4(.5),h=vec4(.5); if(near>0.) e=texture(nz,q*2.1+.23); if(close>0.) h=texture(nz,q*6.7+.61);
  float str=texture(nz,vec3(vW.x*.012,(vW.y+vW.x*.12)*.2+a.a*.3,vW.z*.012)).a;
  float m=1.+(a.a-.5)*.5+(b.a-.5)*.45+(c.a-.5)*.4*near+(e.a-.5)*.36*near+(h.a-.5)*.42*close+(str-.5)*.55; diffuseColor.rgb*=clamp(m,.3,1.7);
  rkG=(a.xyz-.5)*.3+(b.xyz-.5)*.7+(c.xyz-.5)*.75*near+(e.xyz-.5)*.75*near+(h.xyz-.5)*.7*close;
  // 岩脈：平常是深色的細縫，力量經過時發光
  vec2 w=vW.xz+vec2(c.a,b.a)*1.3; float n1=texture(nz,vec3(w*.052,.31)).a,n2=texture(nz,vec3(w*.13,.77)).a; float l1=smoothstep(.016,.002,abs(n1-.5)),l2=smoothstep(.022,.003,abs(n2-.52))*smoothstep(.12,.02,abs(n1-.5)); float vein=max(l1,l2*.8);
  float en=0.; for(int i=0;i<${NB};i++){ if(i>=bn) break; float A=abs(ba[i].w); if(A<.02) continue; float d=length(vW.xz-ba[i].xy)/(ba[i].z*1.7); en+=min(1.6,A*.8)*max(0.,1.-d*d); } for(int i=0;i<${NR};i++){ if(ra[i].w<.02) continue; float d=(length(vW.xz-ra[i].xy)-ra[i].z)/3.4; en+=min(1.4,ra[i].w)*exp(-d*d); }
  { float d=length(vW.xz-ch.xy); en+=ch.w*smoothstep(ch.z,ch.z*.2,d)*(.7+.3*sin(d*2.4+tm*9.)); } { float d=length(vW.xz-heal.xy); en+=heal.w*smoothstep(heal.z,heal.z-9.,d)*(.62+.38*sin(tm*2.1-d*.22)); }
  vec2 uv=(vW.xz-vec2(${BOX.x0}.,${BOX.z0}.))/vec2(${BOX.x1 - BOX.x0}.,${BOX.z1 - BOX.z0}.); float wv=texture(wt,uv).r; wetK=smoothstep(.36,.6,wv+(c.a-.5)*.42+(b.a-.5)*.3); for(int i=0;i<2;i++){ if(bk[i].w<.01) continue; float d=(length(vW.xz-bk[i].xy)-bk[i].z); wetK=max(wetK,bk[i].w*smoothstep(1.,.2,abs(d)+(c.a-.5)*1.)); }
  glow=vein*en*(1.-wetK)+en*en*.035*(1.-wetK); diffuseColor.rgb*=1.-vein*.62*(1.-min(1.,en)); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.016,.022),wetK*.97); rkG=mix(rkG,(texture(nz,vec3(vW.xz*.22,tm*.07)).xyz-.5)*.9,wetK); }`;
export function rockish(m, inst) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;varying float vE;' + EXTRA)
      .replace('#include <begin_vertex>', inst ? `vec3 transformed=position; { vec3 o=vec3(instanceMatrix[3]); vE=extra(o.xz); }` : `vec3 transformed=position; vE=extra(position.xz); transformed.y+=vE; vW=position;`)
      .replace('#include <project_vertex>', inst ? `vec4 mvPosition=instanceMatrix*vec4(transformed,1.); vW=mvPosition.xyz; mvPosition.y+=vE; mvPosition=modelViewMatrix*mvPosition; gl_Position=projectionMatrix*mvPosition;` : '#include <project_vertex>')
      .replace('#include <worldpos_vertex>', inst ? `#if defined( USE_SHADOWMAP )\nvec4 worldPosition=instanceMatrix*vec4(transformed,1.); worldPosition.y+=vE; worldPosition=modelMatrix*worldPosition;\n#endif` : '#include <worldpos_vertex>');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG).replace('#include <color_fragment>', '#include <color_fragment>\n' + COLOR)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{ vec3 g=(viewMatrix*vec4(rkG,0.)).xyz; g-=normal*dot(g,normal); normal=normalize(normal-g*mix(1.35,.5,wetK)); }`)
      .replace('#include <opaque_fragment>', `outgoingLight+=vec3(1.,.36,.085)*glow*2.; if(wetK>.01){ vec3 V=normalize(vViewPosition),L=normalize((viewMatrix*vec4(-.62,.66,.5,0.)).xyz); float sp=pow(max(0.,dot(normal,normalize(L+V))),70.)*smoothstep(70.,14.,length(vViewPosition)); float f=pow(1.-max(0.,dot(normal,V)),4.); outgoingLight+=wetK*(vec3(.75,.82,.92)*sp*.28+vec3(.09,.11,.14)*f); }\n#include <opaque_fragment>`);
  }; return m;
}
const depth = inst => { const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); m.onBeforeCompile = s => { Object.assign(s.uniforms, U); s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + EXTRA).replace('#include <project_vertex>', inst ? `vec3 o_=vec3(instanceMatrix[3]); vec4 mvPosition=instanceMatrix*vec4(transformed,1.); mvPosition.y+=extra(o_.xz); mvPosition=modelViewMatrix*mvPosition; gl_Position=projectionMatrix*mvPosition;` : `transformed.y+=extra(position.xz);\n#include <project_vertex>`); }; return m; };
export class Ground {
  constructor(scene) {
    U.nz.value = noise3(); const S = .5, W = Math.round((BOX.x1 - BOX.x0) / S), H = Math.round((BOX.z1 - BOX.z0) / S), n = (W + 1) * (H + 1), P = new Float32Array(n * 3), C = new Float32Array(n * 3), I = new Uint32Array(W * H * 6), r = rng(3), HT = new Float32Array(n);
    for (let j = 0, k = 0; j <= H; j++) for (let i = 0; i <= W; i++, k++) { const e = i && j && i < W && j < H ? .3 : 0, x = BOX.x0 + (i + (r() - .5) * e * 2) * S, z = BOX.z0 + (j + (r() - .5) * e * 2) * S; P[k * 3] = x; P[k * 3 + 1] = HT[k] = base(x, z); P[k * 3 + 2] = z; }
    const at = (i, j) => HT[clamp(j, 0, H) * (W + 1) + clamp(i, 0, W)];
    for (let j = 0, k = 0; j <= H; j++) for (let i = 0; i <= W; i++, k++) { const h = HT[k]; let o = 0; for (const [d, w] of [[2, .3], [5, .3], [12, .28]]) { let s = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [.7, .7], [-.7, .7], [.7, -.7], [-.7, -.7]]) s += clamp((at(i + Math.round(a * d), j + Math.round(b * d)) - h) / (d * S), -.4, 1.6); o += w * Math.max(0, s / 8); } const sl = Math.hypot(at(i + 1, j) - at(i - 1, j), at(i, j + 1) - at(i, j - 1)), g = .5 * clamp(1 - o * 1.25, .2, 1) * (.86 + .28 * noise(P[k * 3] * .3, P[k * 3 + 2] * .3)) * (sl > 1.2 ? .82 : 1.04); C[k * 3] = g * .98; C[k * 3 + 1] = g; C[k * 3 + 2] = g * 1.03; }
    for (let j = 0, q = 0; j < H; j++) for (let i = 0; i < W; i++) { const a = j * (W + 1) + i, b = a + 1, c = a + W + 1, d = c + 1; if (Math.abs(HT[a] - HT[d]) < Math.abs(HT[b] - HT[c])) { I.set([a, c, d, a, d, b], q); } else I.set([a, c, b, b, c, d], q); q += 6; }
    const g = this.geo = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeVertexNormals();
    // 切成一塊一塊，看不到的那幾塊就不畫
    const mat = rockish(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })), dm = depth(false), K = 34; this.parts = []; for (let v = 0; v < H; v += K) for (let u = 0; u < W; u += K) { const w = Math.min(K, W - u), h = Math.min(K, H - v), id = new Uint32Array(w * h * 6), c = new THREE.BufferGeometry(); for (let j = 0; j < h; j++) id.set(I.subarray(((v + j) * W + u) * 6, ((v + j) * W + u + w) * 6), j * w * 6); for (const k of ['position', 'color', 'normal']) c.setAttribute(k, g.attributes[k]); c.setIndex(new THREE.BufferAttribute(id, 1)); const B = new THREE.Box3(), q = new THREE.Vector3(); for (const i of id) B.expandByPoint(q.fromArray(P, i * 3)); B.min.y -= 3; B.max.y += 9; c.boundingBox = B; c.boundingSphere = B.getBoundingSphere(new THREE.Sphere()); const m = new THREE.Mesh(c, mat); m.castShadow = m.receiveShadow = true; m.customDepthMaterial = dm; scene.add(m); this.parts.push(m); }
    // 散在地上的石頭：跟著腳下的山一起被頂起來
    const N = 620, sg = new THREE.IcosahedronGeometry(1, 1), sp = sg.attributes.position; { const seen = new Map(); for (let i = 0; i < sp.count; i++) { const k = [sp.getX(i), sp.getY(i), sp.getZ(i)].map(v => v.toFixed(3)).join(); let f = seen.get(k); if (!f) seen.set(k, f = .72 + r() * .5); sp.setXYZ(i, sp.getX(i) * f, sp.getY(i) * f * .8, sp.getZ(i) * f); } } sg.computeVertexNormals();
    const st = this.stones = new THREE.InstancedMesh(sg, rockish(new THREE.MeshLambertMaterial({ flatShading: true }), true), N), o = new THREE.Object3D(), col = new THREE.Color(); st.frustumCulled = false; st.castShadow = st.receiveShadow = true; st.customDepthMaterial = depth(true); let c = 0; for (let t = 0; t < 9000 && c < N; t++) { const x = -30 + r() * 60, z = -74 + r() * 131, a = base(x + .7, z) - base(x - .7, z), b = base(x, z + .7) - base(x, z - .7), s = Math.hypot(a, b); if (s > 1.1 || noise(x * .16, z * .16) < .42 && r() < .8) continue; const k = .1 + Math.pow(r(), 5) * .85; o.position.set(x, base(x, z) + k * .25, z); o.rotation.set(r() * 6, r() * 6, r() * 6); o.scale.set(k * (.8 + r() * .5), k, k * (.8 + r() * .5)); o.updateMatrix(); st.setMatrixAt(c, o.matrix); st.setColorAt(c, col.setScalar(.36 + r() * .2)); c++; } st.count = c; scene.add(st);
  }
  update(sim, ch) {
    const L = sim.land, W = L.wet; if (!this.wt) { this.wd = new Uint8Array(W.a.length); this.wt = new THREE.DataTexture(this.wd, W.w, W.h, THREE.RedFormat); this.wt.magFilter = this.wt.minFilter = THREE.LinearFilter; U.wt.value = this.wt; W.dirty = true; } if (W.dirty) { for (let i = 0; i < this.wd.length; i++) this.wd[i] = W.a[i] * 255; this.wt.needsUpdate = true; W.dirty = false; }
    for (let i = 0; i < NB; i++) { const q = L.b[i]; q ? U.ba.value[i].set(q.x, q.z, q.r, q.amp) : U.ba.value[i].set(0, 0, 1, 0); } for (let i = 0; i < NR; i++) { const q = L.r[i]; q ? U.ra.value[i].set(q.x, q.z, q.s, q.amp) : U.ra.value[i].set(0, 0, 1, 0); }
    for (let i = 0; i < 2; i++) { const q = sim.black[i]; q ? U.bk.value[i].set(q.x, q.z, q.s, Math.min(1, (q.far - q.s) / 3)) : U.bk.value[i].set(0, 0, 0, 0); } U.bn.value = L.b.length; for (const m of this.parts) m.frustumCulled = L.lift.h < 1; U.lf.value.set(L.lift.x, L.lift.z, L.lift.r, L.lift.h); U.tm.value = L.t; U.li.value = L.life; U.ch.value.set(...ch); const c = sim.home ? 26 + sim.home * 22 : sim.calm ? Math.min(60, sim.calm * 9) : 0; U.heal.value.set(sim.home ? 0 : 0, sim.home ? -60 : -22, c, sim.home ? 1 : sim.calm ? .55 : 0);
  }
}
