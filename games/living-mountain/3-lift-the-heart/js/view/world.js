import * as THREE from '../../vendor/three-0.187.0.min.js';
import { rng, norm } from '../config.js';
import { Geo, rockMesh, rockMaterial, occl } from './geo.js';
import { lit } from './sweep.js';
import { MOON } from './sky.js';
export const GREY = { wall: .56, rock: .56, mid: .62, ground: .42, gate: .74, hold: .92, far: .34 };
// 抓點的形狀：穩固＝水平厚板，濕滑＝圓鼓鼓往下滴，鬆動＝歪斜裂開。跟著岩面的方向貼上去
const basis = h => (u, y, c) => [0, 1, 2].map(k => h['xyz'[k]] + h.t[k] * u + h.u[k] * y + h.n[k] * c);
function slab(G, P, h, u0, u1, y0, y1, c0, c1, g) {
  const n = h.n, t = h.t, u = h.u, m = v => v.map(q => -q); G.quad(P(u0, y0, c1), P(u1, y0, c1), P(u1, y1, c1), P(u0, y1, c1), n, g); G.quad(P(u0, y1, c1), P(u1, y1, c1), P(u1, y1, c0), P(u0, y1, c0), u, g * 1.15);
  G.quad(P(u0, y0, c0), P(u1, y0, c0), P(u1, y0, c1), P(u0, y0, c1), m(u), g * .5); G.quad(P(u0, y0, c0), P(u0, y0, c1), P(u0, y1, c1), P(u0, y1, c0), m(t), g * .9); G.quad(P(u1, y0, c1), P(u1, y0, c0), P(u1, y1, c0), P(u1, y1, c1), t, g * .9);
}
function solidHold(G, h, k) { const P = basis(h), g = GREY.hold * (.94 + h.seed * .08) * k, d = h.dep; slab(G, P, h, -h.hw, h.hw, -.1, 0, -.2, d, g); slab(G, P, h, -h.hw * .82, h.hw * .84, -.22, -.1, -.2, d * .55, g * .8); }
function wetHold(G, h, k) {
  const P = basis(h), g = GREY.hold * .8 * k, d = h.dep, r = rng(1 + h.seed * 1e6), prof = [[.03, -.03], [.0, .1], [-.05, .2], [-.12, .26], [-.2, .25], [-.28, .17], [-.34, .03]], cols = 7;
  const at = (i, j) => { const u = (i / cols) * 2 - 1, q = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u), 3))) * .92 + .08, [y, c] = prof[j]; return P(u * h.hw, y < -.14 ? -.14 + (y + .14) * q : y - (1 - q) * .1, c * q * d / .27); };
  for (let i = 0; i < cols; i++) for (let j = 0; j < prof.length - 1; j++) { const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j + 1), e = at(i + 1, j), q = g * (1.08 - j * .035); G.tri(b, c, e, q, 1); G.tri(b, e, a, q, 1); }
  for (let i = 0; i < 3; i++) { const u = (i - 1) * h.hw * .55 + (r() - .5) * .06, l = .06 + r() * .1, w = .02 + r() * .012, y0 = -.27, c = d * .55, tip = P(u, y0 - l, c * .8), q = [P(u - w, y0, c), P(u, y0, c + w), P(u + w, y0, c), P(u, y0, c - w)]; for (let k = 0; k < 4; k++) G.tri(tip, q[(k + 1) % 4], q[k], g * .9, 1); }
}
export class World {
  constructor(scene, map) {
    this.scene = scene; this.map = map; this.group = new THREE.Group(); scene.add(this.group); const G = new Geo(), sp = map.space; this.sp = sp;
    rockMesh(G, sp, map.rocks.filter(r => !r.mover), r => r.g ?? GREY[r.tag] ?? GREY.rock); this.tris = G.idx.length / 3; this.gp = G.p; this.gi = G.idx;
    for (const h of map.holds) { if (h.kind !== 'solid' && h.kind !== 'wet') continue; const k = .35 + .65 * occl(sp, [h.x + h.n[0] * .2, h.y + h.n[1] * .2, h.z + h.n[2] * .2], h.n); h.kind === 'solid' ? solidHold(G, h, k) : wetHold(G, h, k); }
    this.mat = rockMaterial(); this.rock = new THREE.Mesh(G.build(), this.mat); this.rock.castShadow = this.rock.receiveShadow = true; this.rock.frustumCulled = false; this.group.add(this.rock);
    this.loose = new LooseRocks(this.group, map.holds.filter(h => h.kind === 'loose')); this.lights();
  }
  /* 看得到的岩面比摸得到的往裡縮了一點（geo.js 的 round）。從 p 外面 out 公尺沿著 -d 打進來，回傳看得到的岩面離 p 多遠（往裡為正）。
     只在手抓到新的地方、開場擺碎石和岩脈時用，不是每一格都算 */
  touch(p, d, out = .3, max = .4) {
    const o = [p[0] + d[0] * out, p[1] + d[1] * out, p[2] + d[2] * out], P0 = this.gp, I0 = this.gi; let best = out + max; const L = this.sp.box(p[0] - .5, p[0] + .5, p[1] - .5, p[1] + .5, p[2] - .5, p[2] + .5, this._b || (this._b = []));
    for (const r of L) { const f = r.mover?.off, P = f ? r.gp : P0, I = f ? r.gi : I0; if (!P || !r.tri) continue; for (let i = r.tri[0]; i < r.tri[1]; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ax = P[a], ay = P[a + 1], az = P[a + 2], e1 = P[b] - ax, e2 = P[b + 1] - ay, e3 = P[b + 2] - az, f1 = P[c] - ax, f2 = P[c + 1] - ay, f3 = P[c + 2] - az, nx = e2 * f3 - e3 * f2, ny = e3 * f1 - e1 * f3, nz = e1 * f2 - e2 * f1, q = nx * d[0] + ny * d[1] + nz * d[2]; if (q < 1e-9) continue;
      const tx = o[0] - (f ? f[0] : 0) - ax, ty = o[1] - (f ? f[1] : 0) - ay, tz = o[2] - (f ? f[2] : 0) - az, t = (nx * tx + ny * ty + nz * tz) / q; if (t < 0 || t >= best) continue; const hx = tx - d[0] * t, hy = ty - d[1] * t, hz = tz - d[2] * t, l2 = nx * nx + ny * ny + nz * nz, u = ((hy * f3 - hz * f2) * nx + (hz * f1 - hx * f3) * ny + (hx * f2 - hy * f1) * nz) / l2, v = ((e2 * hz - e3 * hy) * nx + (e3 * hx - e1 * hz) * ny + (e1 * hy - e2 * hx) * nz) / l2; if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue; best = t;
    } }
    return best < out + max ? best - out : null;
  }
  // 手要往哪裡移多少，才會貼在磨圓的岩面上。岩緣往斜下方找，其他地方正對著岩面找
  fit(h) { if (h.kind !== 'edge' && h.kind !== 'bare') return null; const d = h.kind === 'edge' ? norm([h.n[0] + h.u[0], h.n[1] + h.u[1], h.n[2] + h.u[2]]) : h.n, k = this.touch([h.x, h.y, h.z], d); return k === null || k < .004 ? null : [-d[0] * k, -d[1] * k, -d[2] * k]; }
  lights() {
    this.hemi = new THREE.HemisphereLight(0x9fb2cc, 0x5a6068, 1.0); this.scene.add(this.hemi); const s = this.sun = new THREE.DirectionalLight(0xdfe8f2, 1.9); this.sunDir = new THREE.Vector3(...MOON).normalize(); this.sunBase = this.sunDir.clone();
    s.castShadow = true; const q = /[?&]q=low/.test(location.search) ? 1024 : 2048; s.shadow.mapSize.set(q, q); const c = s.shadow.camera; c.left = -27; c.right = 27; c.top = 24; c.bottom = -24; c.near = 1; c.far = 130; s.shadow.bias = -.0008; s.shadow.normalBias = .05; s.shadow.radius = 2.2; this.scene.add(s, s.target); this.at = new THREE.Vector3(0, 9, -3);
  }
  update(sky = 0) { if (sky === this.lastSky) return; this.lastSky = sky; const a = -sky * .09, c = Math.cos(a), s = Math.sin(a), b = this.sunBase; this.sunDir.set(b.x, b.y * c - b.z * s, b.y * s + b.z * c); this.sun.target.position.copy(this.at); this.sun.position.copy(this.at).addScaledVector(this.sunDir, 62); this.sun.target.updateMatrixWorld(); } // 山往上時，照出影子的光跟著月亮往下轉（轉得比畫面上的月亮少），影子會在岩壁上爬動
}
// 鬆動的石頭：唯一會晃的東西。沒人碰的時候，擺放矩陣永遠回到同一組數字
export class LooseRocks {
  constructor(group, holds) {
    this.holds = holds; const n = Math.max(1, holds.length), geo = new THREE.BoxGeometry(1, 1, 1), mat = lit(new THREE.MeshLambertMaterial({ color: 0xffffff })); this.mesh = new THREE.InstancedMesh(geo, mat, n * 3); this.mesh.count = holds.length * 3; this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; group.add(this.mesh);
    this.base = []; const col = new THREE.Color(), G = new Geo(); this.g = new THREE.Object3D(); this.o = new THREE.Object3D(); this.g.add(this.o); this.m4 = new THREE.Matrix4();
    holds.forEach((h, i) => {
      const r = rng(77 + h.seed * 1e6), s = r() < .5 ? 1 : -1, w = h.hw * 2, set = [[-.14 * w * s, -.075, .1, .62 * w, .17, .25, .23 * s], [.27 * w * s, -.15, .08, .46 * w, .15, .2, -.3 * s], [.04 * w, -.27, .05, .3 * w, .13, .13, .5 * s]]; set.forEach((q, j) => { col.setScalar(GREY.hold * [.9, .76, .68][j]); this.mesh.setColorAt(i * 3 + j, col); }); this.base.push({ h, s, set, t: -1 }); this.set(i, 0);
      const B = basis(h), P = (u, y) => B(u, y, .014), c = [0, -.13], R = 9, pts = []; for (let k = 0; k < R; k++) { const a = k / R * Math.PI * 2, q = (k % 2 ? 1.18 : .86) * (.9 + r() * .25); pts.push(P(Math.cos(a) * w * .62 * q, c[1] + Math.sin(a) * .25 * q)); } for (let k = 0; k < R; k++) G.tri(P(...c), pts[k], pts[(k + 1) % R], .1);
    });
    if (holds.length) { this.sock = new THREE.Mesh(G.build(), rockMaterial({ polygonOffset: true, polygonOffsetFactor: -1 })); this.sock.receiveShadow = true; group.add(this.sock); }
  }
  set(i, t) {
    const b = this.base[i]; if (b.t === t) return; b.t = t; const h = b.h, g = this.g, o = this.o; g.position.set(h.x, h.y, h.z); g.quaternion.setFromRotationMatrix(this.m4.makeBasis(new THREE.Vector3(...h.t), new THREE.Vector3(...h.u), new THREE.Vector3(...h.n))); const e = t < .85 ? t * .22 : .187 + (t - .85) / .15 * .75;
    for (let j = 0; j < 3; j++) { const q = b.set[j]; o.position.set(q[0], q[1] - e * .1, q[2] + e * .12); o.scale.set(q[3], q[4], q[5]); o.rotation.set(e * .7, 0, q[6] + e * .5 * b.s * (j ? -1 : 1)); g.updateMatrixWorld(true); this.mesh.setMatrixAt(i * 3 + j, o.matrixWorld); } this.mesh.instanceMatrix.needsUpdate = true;
  }
  update(loose) { for (let i = 0; i < this.base.length; i++) { const L = loose.get(this.base[i].h), t = L ? Math.max(0, Math.min(1, L.t)) : 0; if (t !== this.base[i].t) this.set(i, t); } }
}
