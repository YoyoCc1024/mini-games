// 把所有石頭合成一個網格：每一面切成小三角形，每個頂點先算好「附近有多少石頭擋住天光」，溝谷和山洞才會暗下來。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { rng, dot, cross, norm } from '../config.js';
import { inject } from './sweep.js';
export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.idx = []; }
  v(p, n, g, k = 0) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.c.push(g, g, g); this.k.push(k); return this.p.length / 3 - 1; }
  quad(a, b, c, d, n, gs, k = 0) { const g = i => gs.length ? gs[i] : gs, i = this.v(a, n, g(0), k); this.v(b, n, g(1), k); this.v(c, n, g(2), k); this.v(d, n, g(3), k); this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3); }
  tri(a, b, c, g, k = 0) { const n = norm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])), i = this.v(a, n, g, k); this.v(b, n, g, k); this.v(c, n, g, k); this.idx.push(i, i + 1, i + 2); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('ak', new THREE.Float32BufferAttribute(this.k, 1)); g.setIndex(this.idx); return g; }
}
export const occl = (sp, p, n) => { let a = 1; for (const [s, w] of [[.3, .22], [.9, .3], [2.2, .34], [4.5, .3]]) { const d = sp.dist(p[0] + n[0] * s, p[1] + n[1] * s, p[2] + n[2] * s, s * 1.02); a -= w * (1 - Math.max(0, d) / s); } const up = .72 + .28 * n[1]; return Math.max(.27, a) * (.6 + .4 * up); };
/* 把銳邊磨圓。每一面往裡縮 w 公尺，兩面之間補一段圓弧（二次貝茲曲線，中間那個控制點在原本的銳邊上），角落補一塊圓角。
   只改看得到的樣子，碰撞和抓點還是原本的平面，所以看得到的石頭會比摸得到的小幾公分；手怎麼貼上去在 world.js 的 touch */
export const ROUND = { min: .16, var: .16, seg: 4 }; // 縮多少公尺：min ～ min+var，每個角不一樣；seg：一段圓弧切幾片
function round(G, sp, r, fg, k0) {
  const V = [], id = v => { let i = V.findIndex(q => Math.abs(q[0] - v[0]) + Math.abs(q[1] - v[1]) + Math.abs(q[2] - v[2]) < .012); if (i < 0) i = V.push(v) - 1; return i; }; // 同一個角在每一面各存了一份，先認出來
  const rr = rng(r.i * 131 + 5), size = Math.min(1, Math.min(r.hi[0] - r.lo[0], r.hi[1] - r.lo[1], r.hi[2] - r.lo[2]) / 1.2), S = size < 1 ? 3 : ROUND.seg, wv = [], E = new Map(), P = new Map(), out = new Map(), sm = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], lp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (const f of r.f) {
    const n = f.n, m = f.v.length, I = f.v.map(id), c = [0, 1, 2].map(k => f.v.reduce((a, v) => a + v[k], 0) / m), rin = Math.min(...f.e.map(e => -((c[0] - e[0]) * e[7] + (c[1] - e[1]) * e[8] + (c[2] - e[2]) * e[9])));
    const ins = f.v.map((v, i) => { const a = f.e[(i + m - 1) % m], b = f.e[i], qa = [-a[7], -a[8], -a[9]], qb = [-b[7], -b[8], -b[9]], h = wv[I[i]] ??= ROUND.min + ROUND.var * rr(), w = Math.min(rin * .45, h * size); return sm(v, [qa[0] + qb[0], qa[1] + qb[1], qa[2] + qb[2]], w / Math.max(.35, 1 + dot(qa, qb))); });
    out.set(f, ins); const low = ins.map(p => sm(sm(p, norm([c[0] - p[0], c[1] - p[1], c[2] - p[2]]), .015), n, -.002)); // 圓弧的起點藏到平面底下一點點，接縫才不會漏出細縫
    I.forEach((a, i) => { const j = (i + 1) % m, b = I[j]; if (a === b) return; const k = Math.min(a, b) * 4096 + Math.max(a, b); (E.get(k) || E.set(k, []).get(k)).push(a < b ? { a, b, p: low[i], q: low[j], n, f } : { a: b, b: a, p: low[j], q: low[i], n, f }); (P.get(a) || P.set(a, []).get(a)).push({ p: low[i], n, f }); });
  }
  const light = (p, n, g) => sp.solid(p[0] + n[0] * .02, p[1] + n[1] * .02, p[2] + n[2] * .02, 0, r) ? -g * .16 : g * occl(sp, p, n) * 1.06; // 負的代表埋在別的石頭裡
  const tri = (a, b, c, N) => { const A = a.p, x = cross([b.p[0] - A[0], b.p[1] - A[1], b.p[2] - A[2]], [c.p[0] - A[0], c.p[1] - A[1], c.p[2] - A[2]]), id = q => q.i ??= G.v(q.p, q.n, Math.abs(q.g), k0); dot(x, N) >= 0 ? G.idx.push(id(a), id(b), id(c)) : G.idx.push(id(a), id(c), id(b)); };
  // 一段圓弧：從 A 面的 a 到 B 面的 b，控制點 c。頭、中、尾各算一次亮度，其他用內插
  const arc = (a, b, c, na, nb, ga, gb) => { const o = []; for (let i = 0; i <= S; i++) { const t = i / S, u = 1 - t; o.push({ p: [0, 1, 2].map(j => a[j] * u * u + c[j] * 2 * u * t + b[j] * t * t), n: norm(lp(na, nb, t)) }); } const L = [light(a, na, ga), light(o[S >> 1].p, o[S >> 1].n, (ga + gb) / 2), light(b, nb, gb)]; o.hid = L.every(v => v < 0); o.forEach((q, i) => { const t = i / S * 2, k = t < 1 ? 0 : 1; q.g = Math.abs(L[k]) + (Math.abs(L[k + 1]) - Math.abs(L[k])) * (t - k); }); return o; };
  const rim = new Map();
  for (const [k, l] of E) {
    if (l.length !== 2) { for (const e of l) { const x = V[e.a], y = V[e.b], q = [e.p, e.q, y, x].map(p => ({ p, n: e.n, g: light(p, e.n, fg.get(e.f)) })); tri(q[0], q[1], q[2], e.n); tri(q[0], q[2], q[3], e.n); } continue; } // 對不到另一面（很少）：補平，不留洞
    const [A, B] = l, N = norm([A.n[0] + B.n[0], A.n[1] + B.n[1], A.n[2] + B.n[2]]), a = V[A.a], b = V[A.b], d = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), on = (p, q) => { const t = ((p[0] + q[0]) / 2 - a[0]) * d[0] + ((p[1] + q[1]) / 2 - a[1]) * d[1] + ((p[2] + q[2]) / 2 - a[2]) * d[2]; return sm(a, d, t); }, c0 = on(A.p, B.p), c1 = on(A.q, B.q), s = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (r.tag === 'ground' ? 3 : 1.35))), R = [];
    for (let i = 0; i <= s; i++) R.push(arc(lp(A.p, A.q, i / s), lp(B.p, B.q, i / s), lp(c0, c1, i / s), A.n, B.n, fg.get(A.f), fg.get(B.f)));
    for (let i = 0; i < s; i++) if (!(R[i].hid && R[i + 1].hid)) for (let j = 0; j < S; j++) { tri(R[i][j], R[i + 1][j], R[i + 1][j + 1], N); tri(R[i][j], R[i + 1][j + 1], R[i][j + 1], N); }
    for (const [v, x, c] of [[A.a, R[0], c0], [A.b, R[s], c1]]) (rim.get(v) || rim.set(v, []).get(v)).push({ x, c });
  }
  for (const [v, l] of P) {
    const R = rim.get(v); if (l.length < 3 || !R || R.length !== l.length) continue; const m = l.length, N = norm([0, 1, 2].map(j => l.reduce((a, q) => a + q.n[j], 0))), c = [0, 1, 2].map(j => (l.reduce((a, q) => a + q.p[j], 0) + 2 * R.reduce((a, q) => a + q.c[j], 0)) / m / 3), C = { p: c, n: N, g: light(c, N, l.reduce((a, q) => a + fg.get(q.f), 0) / m) }; // 角落：三面時剛好是一塊貝茲三角形的中心
    for (const { x } of R) if (!(x.hid && C.g < 0)) for (let j = 0; j < S; j++) tri(C, x[j], x[j + 1], N);
  }
  return out;
}
export function rockMesh(G, sp, rocks, tone) {
  const L = 1.35, L2 = L * L;
  for (const r of rocks) {
    const g0 = tone(r), rr = rng(r.i * 31 + 7), fg = new Map(); r.tri = [G.idx.length, 0]; for (const f of r.f) fg.set(f, g0 * (.95 + rr() * .1) * (f.n[1] > .5 ? 1.16 : 1)); const low = r.i ? round(G, sp, r, fg, r.tag === 'ground' ? 2 : r.tag === 'wall' ? -1 : 0) : null; // 最底下那塊大地板不磨
    for (const f of r.f) {
      const n = f.n, g = fg.get(f), V = [], T = [], mid = new Map(); for (const v of low ? low.get(f) : f.v) V.push(v); for (let i = 1; i < f.v.length - 1; i++) T.push([0, i, i + 1]);
      const L3 = r.tag === 'ground' ? 9 : r.tag === 'wall' && n[2] > .8 ? .36 : r.tag === 'wall' ? 5 : L2, dd = (a, b) => (V[a][0] - V[b][0]) ** 2 + (V[a][1] - V[b][1]) ** 2 + (V[a][2] - V[b][2]) ** 2, half = (a, b) => { const k = a < b ? a * 65536 + b : b * 65536 + a; let m = mid.get(k); if (m === undefined) { m = V.length; V.push([(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2, (V[a][2] + V[b][2]) / 2]); mid.set(k, m); } return m; }, hid = V0 => V0.map(v => v), done = [];
      while (T.length) { const [a, b, c] = T.pop(), x = dd(a, b), y = dd(b, c), z = dd(c, a), m = Math.max(x, y, z); if (m <= L3) { done.push([a, b, c]); continue; } if (m === x) { const h = half(a, b); T.push([a, h, c], [h, b, c]); } else if (m === y) { const h = half(b, c); T.push([a, b, h], [a, h, c]); } else { const h = half(c, a); T.push([a, b, h], [h, b, c]); } }
      const id = new Array(V.length).fill(-1), bur = V.map(v => sp.solid(v[0] + n[0] * .02, v[1] + n[1] * .02, v[2] + n[2] * .02, 0, r) ? 1 : 0), put = i => { if (id[i] < 0) id[i] = G.v(V[i], n, bur[i] ? g * .16 : g * occl(sp, V[i], n), r.tag === 'ground' ? 2 : r.tag === 'wall' ? -1 : 0); return id[i]; };
      for (const [a, b, c] of done) { if (bur[a] && bur[b] && bur[c]) { const m = [0, 1, 2].map(k => (V[a][k] + V[b][k] + V[c][k]) / 3); if (sp.solid(m[0] + n[0] * .02, m[1] + n[1] * .02, m[2] + n[2] * .02, 0, r)) continue; } G.idx.push(put(a), put(b), put(c)); }
    }
    r.tri[1] = G.idx.length;
  }
}
// 岩壁會朝心石微微鼓起來（只改畫面，最多約 30 公分，人靠近時收平）：hp 心石在哪、hw 多強、hp2 心跳
export const SWELL = { hp: { value: new THREE.Vector3(0, -99, 0) }, hw: { value: 0 }, hp2: { value: 0 } };
// 雜訊放在一張小的立體貼圖裡：同時存高低和坡度，拿來做岩面的凹凸，很省
let noiseT = null;
function noise3() {
  if (noiseT) return noiseT; const N = 32, r = rng(2024), h = new Float32Array(N * N * N), at = (x, y, z) => h[((z + N) % N) * N * N + ((y + N) % N) * N + (x + N) % N];
  for (const [S, w] of [[4, .5], [8, .3], [16, .2]]) { const L = Array.from({ length: S * S * S }, () => r()), q = (x, y, z) => L[(z % S) * S * S + (y % S) * S + x % S], sm = t => t * t * (3 - 2 * t); for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const k = S / N, X = x * k, Y = y * k, Z = z * k, a = Math.floor(X), b = Math.floor(Y), c = Math.floor(Z), u = sm(X - a), v = sm(Y - b), t = sm(Z - c), l = (p, q, t) => p + (q - p) * t; h[z * N * N + y * N + x] += w * l(l(l(q(a, b, c), q(a + 1, b, c), u), l(q(a, b + 1, c), q(a + 1, b + 1, c), u), v), l(l(q(a, b, c + 1), q(a + 1, b, c + 1), u), l(q(a, b + 1, c + 1), q(a + 1, b + 1, c + 1), u), v), t); } }
  const d = new Uint8Array(N * N * N * 4), b = v => Math.max(0, Math.min(255, Math.round(128 + v * 127 * 4))); for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (z * N * N + y * N + x) * 4; d[i] = b((at(x + 1, y, z) - at(x - 1, y, z)) / 2); d[i + 1] = b((at(x, y + 1, z) - at(x, y - 1, z)) / 2); d[i + 2] = b((at(x, y, z + 1) - at(x, y, z - 1)) / 2); d[i + 3] = Math.max(0, Math.min(255, Math.round(at(x, y, z) * 255))); }
  const t = noiseT = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
export function rockMaterial(o = {}) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, shadowSide: THREE.FrontSide, ...o });
  m.onBeforeCompile = s => {
    s.uniforms.nz = { value: noise3() }; Object.assign(s.uniforms, SWELL);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float ak;uniform vec3 hp;uniform float hw,hp2;varying float vK;varying vec3 vW,vG;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=ak;if(ak<-.5){ float d=distance(transformed,hp),q=exp(-d*d/7.)*hw*smoothstep(.7,1.9,distance(transformed,cameraPosition)); transformed+=normal*q*(.42+.07*hp2); } vW=mat3(.8,.36,-.48,-.6,.48,-.64,0.,.8,.6)*transformed;/* 會動的石頭：紋路跟著石頭走 */vG=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler3D;uniform sampler3D nz;varying float vK;varying vec3 vW,vG;vec3 rkG;')
      .replace('#include <color_fragment>', `#include <color_fragment>
{ float D=1./gl_FragCoord.w, near=smoothstep(24.,3.,D), close=smoothstep(5.5,.9,D); vec3 q=vW; vec4 a=texture(nz,q*vec3(.045,.09,.045)),b=texture(nz,q*vec3(.16,.3,.16)+.37),c=texture(nz,q*.62+.11),e=vec4(.5),h=vec4(.5);
  if(near>0.) e=texture(nz,q*2.1+.23); if(close>0.) h=texture(nz,q*6.7+.61); // 走近才算的細紋
  float str=texture(nz,vec3(q.x*.012,(q.y+q.x*.16-q.z*.1)*.21+a.a*.35,q.z*.012)).a; // 斜斜的岩層
  float pit=smoothstep(.36,.2,e.a)*near, m=1.+(a.a-.5)*.4+(b.a-.5)*.42+(c.a-.5)*.34*near+(e.a-.5)*.34*near+(h.a-.5)*.42*close+(str-.5)*.5*(1.-abs(vG.y))-pit*.16;
  if(vK>.5&&vK<1.5) m*=.62+.1*c.a;
  diffuseColor.rgb*=clamp(m,.3,1.7); rkG=((a.xyz-.5)*.3+(b.xyz-.5)*.7+(c.xyz-.5)*.7*near+(e.xyz-.5)*.75*near+(h.xyz-.5)*.7*close); }`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n{ vec3 g=rkG-vG*dot(rkG,vG); normal=normalize(normal-(viewMatrix*vec4(g,0.)).xyz*1.5); }');
    inject(s);
  };
  return m;
}
