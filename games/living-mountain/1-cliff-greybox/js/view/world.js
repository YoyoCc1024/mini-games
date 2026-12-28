import * as THREE from '../../vendor/three-0.187.0.min.js';
import { N, T, rng } from '../config.js';
import { bend, bendYaw, bendN } from './bend.js';
import { Geo, rockMaterial } from './geo.js';
import { lit } from './sweep.js';

export const GREY = { sky: 0x5d6268, wall: .47, ground: .4, platform: .56, eave: .5, hold: .68, far: .3 };

// 抓點的形狀：穩固＝水平厚板，濕滑＝圓鼓鼓往下滴，鬆動＝歪斜裂開
function solidHold(G, h) {
  const n = N[h.n], t = T[h.n], g = GREY.hold * (.96 + h.seed * .06), d = h.dep;
  const P = (u, y, c) => [h.x + t[0] * u + n[0] * c, h.y + y, h.z + t[2] * u + n[2] * c];
  slab(G, P, n, t, -h.hw, h.hw, -.11, 0, -.05, d, g); slab(G, P, n, t, -h.hw * .84, h.hw * .84, -.23, -.11, -.05, d * .55, g * .86);
}
function slab(G, P, n, t, u0, u1, y0, y1, c0, c1, g) {
  G.quad(P(u0, y0, c1), P(u1, y0, c1), P(u1, y1, c1), P(u0, y1, c1), n, g);
  G.quad(P(u0, y1, c1), P(u1, y1, c1), P(u1, y1, c0), P(u0, y1, c0), [0, 1, 0], g * 1.1);
  G.quad(P(u0, y0, c0), P(u1, y0, c0), P(u1, y0, c1), P(u0, y0, c1), [0, -1, 0], g * .72);
  G.quad(P(u0, y0, c0), P(u0, y0, c1), P(u0, y1, c1), P(u0, y1, c0), [-t[0], 0, -t[2]], g * .94);
  G.quad(P(u1, y0, c1), P(u1, y0, c0), P(u1, y1, c0), P(u1, y1, c1), t, g * .94);
}
function wetHold(G, h) {
  const n = N[h.n], t = T[h.n], g = GREY.hold * .92, d = h.dep, r = rng(1 + h.seed * 1e6);
  const P = (u, y, c) => [h.x + t[0] * u + n[0] * c, h.y + y, h.z + t[2] * u + n[2] * c];
  // 圓鼓的剖面沿著寬度縮放
  const prof = [[.03, -.03], [.0, .1], [-.05, .2], [-.12, .26], [-.2, .25], [-.28, .17], [-.34, .03]], cols = 7;
  const at = (i, j) => { const u = (i / cols) * 2 - 1, k = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(u), 3))) * .92 + .08, [y, c] = prof[j]; return P(u * h.hw, y < -.14 ? -.14 + (y + .14) * k : y - (1 - k) * .1, c * k * d / .27); };
  for (let i = 0; i < cols; i++) for (let j = 0; j < prof.length - 1; j++) { const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j + 1), e = at(i + 1, j), q = g * (1.08 - j * .035); G.tri(b, c, e, q); G.tri(b, e, a, q); }
  // 垂下來的水滴
  const m = 3 + Math.floor(r() * 2);
  for (let i = 0; i < m; i++) {
    const u = (-.72 + 1.44 * (i + .5) / m + (r() - .5) * .1) * h.hw, L = .14 + r() * .2, w = .03 + r() * .018, c = d * (.45 + r() * .25), y0 = -.24, tip = P(u, y0 - L, c);
    const q = [P(u - w, y0, c + w), P(u + w, y0, c + w), P(u + w, y0, c - w), P(u - w, y0, c - w)];
    for (let k = 0; k < 4; k++) G.tri(tip, q[(k + 1) % 4], q[k], g * .9);
  }
}
// 岩壁斷掉的地方：越往裡面越黑，下緣是一片一片往裡斜上去的斷面
function broken(G, q) {
  const { x0, x1, y0, z, h, cols } = q, dark = .1, r = rng(Math.round(x0 * 77 + y0 * 13 + 9000)), X = [];
  for (const c of cols) { const n = Math.max(1, Math.round((c.x1 - c.x0) / .5)); for (let i = 0; i < n; i++) X.push([c.x0 + (c.x1 - c.x0) * i / n, c.x0 + (c.x1 - c.x0) * (i + 1) / n, c.f, r() * r() * .26, .5 + r() * .1, c.y1]); }
  q.strips = []; X.forEach(([a, b, f, j, g, y1], i) => {
    const t = y0 + j, e = Math.min(y1 - .2, t + h * (.9 + r() * .2)), m = lerp3(f, z, .45), k = lerp3(t, e, .45), L = X[i - 1], R = X[i + 1];
    q.strips.push({ a, b, f, t, e, y1 }); if (j > .01) G.quad([a, y0, f], [b, y0, f], [b, t, f], [a, t, f], [0, 0, 1], g);
    const ny = (f - z) / Math.hypot(e - t, f - z), nz = (e - t) / Math.hypot(e - t, f - z);
    G.quad([a, t, f], [b, t, f], [b, k, m], [a, k, m], [0, ny, nz], [g * 1.16, g * 1.16, g * .62, g * .62]); G.quad([a, k, m], [b, k, m], [b, e, z], [a, e, z], [0, ny, nz], [g * .62, g * .62, dark, dark]);
    for (const [o, x, s] of [[L, a, -1], [R, b, 1]]) if (o && (o[3] < j - .01 || o[2] < f - .01)) { const w = [[x, y0, f], [x, t, f], [x, e, z], [x, y0, z]]; if (s < 0) w.reverse(); G.quad(...w, [s, 0, 0], s < 0 ? [g * .3, g * .3, g * .8, g * .8] : [g * .8, g * .8, g * .3, g * .3]); } // 比旁邊高、或比旁邊凸出來的那一片，側面補起來
    // 裡面的牆和頂都往外墊一點點，後面方塊的側邊才不會在接縫上露出白點
    G.quad([a, y0, z + .025], [b, y0, z + .025], [b, y1, z + .025], [a, y1, z + .025], [0, 0, 1], dark); G.quad([a, y1 - .015, z], [b, y1 - .015, z], [b, y1 - .015, f], [a, y1 - .015, f], [0, -1, 0], [dark, dark, .36, .36]);
    if (R && R[5] < y1 - .01) G.quad([b, R[5], z], [b, R[5], R[2]], [b, y1, R[2]], [b, y1, z], [-1, 0, 0], [dark, .4, .4, dark]);
    if (L && L[5] < y1 - .01) G.quad([a, L[5], L[2]], [a, L[5], z], [a, y1, z], [a, y1, L[2]], [1, 0, 0], [.4, dark, dark, .4]); // 上緣高低差一階的地方，側面補起來
    if (i === X.length - 1 && q.open) G.quad([b, y0, f], [b, y0, z], [b, e, z], [b, t, f], [1, 0, 0], [.42, .3, .3, .42]); // 另一頭直接露在外面，看得到斷面的側邊
  });
  const A = X[0], Z = X.at(-1), fl = A[2], fr = Z[2]; G.quad([x0, y0, fl], [x0, y0, z], [x0, A[5], z], [x0, A[5], fl], [1, 0, 0], [.4, dark, dark, .4]); if (!q.open) G.quad([x1, y0, z], [x1, y0, fr], [x1, Z[5], fr], [x1, Z[5], z], [-1, 0, 0], [dark, .4, .4, dark]);
  // 柱子之間的細縫會漏光：上面和背後各墊一整片，接縫錯開
  const lo = Math.min(...cols.map(c => c.f)) - .03; for (const s of q.S) { const n = Math.ceil((s.x1 - s.x0) / 1.3), y1 = s.y1; for (let i = 0; i < n; i++) { const a = s.x0 + (s.x1 - s.x0) * i / n, b = s.x0 + (s.x1 - s.x0) * (i + 1) / n; G.quad([a, y1 + .04, z - .3], [b, y1 + .04, z - .3], [b, y1 + .04, lo], [a, y1 + .04, lo], [0, -1, 0], dark); G.quad([a, y0 - .3, z - .04], [b, y0 - .3, z - .04], [b, y1 + .3, z - .04], [a, y1 + .3, z - .04], [0, 0, 1], dark); } }
}
// 碎掉的轉角：皺皺的暗色碎面，和斷口同一種樣子，看得出抓不住
function crumble(G, q) {
  const r = rng(515), { x, xc, zf, zb, y0, y1 } = q, A = [[x, 0], [x + .27, 0], [x + .5, 0], [x + .76, 0], [xc, 0], [xc, 1], [xc, 1], [xc, 1], [xc, 1]], Zs = [zf, zf, zf, zf, zf, zf - .34, zf - .72, zf - 1.12, zb], ny = 6;
  // 每一欄、每一列一個頂點，深淺不一；邊緣貼回原來的岩面
  const V = A.map(([ax, side], i) => Array.from({ length: ny + 1 }, (_, j) => { const rim = j === 0 || i === 0 || i === A.length - 1, d = rim ? (j ? .004 : .02) : .015 + r() * .065, u = i === 0 || i === 4 || i === A.length - 1 ? 0 : (r() - .5) * .14, y = y0 + (y1 - y0) * j / ny + (j === 0 ? -.02 : j === ny ? (r() - .5) * .22 : (r() - .5) * .2); return side ? [ax + d, y, Zs[i] + u] : i === 4 ? [ax + d, y, zf + d] : [ax + (i ? u : (r() - .5) * .12), y, zf + d]; }));
  for (let i = 0; i < A.length - 1; i++) for (let j = 0; j < ny; j++) { const a = V[i][j], b = V[i + 1][j], c = V[i + 1][j + 1], e = V[i][j + 1], g = () => .13 + r() * .17; if ((i + j) % 2) { G.tri(a, b, c, g()); G.tri(a, c, e, g()); } else { G.tri(a, b, e, g()); G.tri(b, c, e, g()); } }
  // 小台的斷頭：上緣齊平，往下碎出來
  const [a0, a1, d] = q.ledge, n = 5, P = Array.from({ length: n + 1 }, (_, i) => { const z = d + (zf - d) * i / n, k = i && i < n ? (r() - .5) * .12 : 0; return [[x + .003, a1 + .002, z], [x + .03 + r() * .05, a0 + (a1 - a0) * (.45 + r() * .2), z + k], [x + .05 + r() * .05, a0, z]]; });
  for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const a = P[i][j + 1], b = P[i + 1][j + 1], c = P[i + 1][j], e = P[i][j], g = .16 + r() * .15; G.tri(a, b, c, g); G.tri(a, c, e, g * .86); }
  G.tri(P[0][2], P[0][1], [x, a0, d], .3); G.tri(P[0][1], P[0][0], [x, a0, d], .34); for (let i = 0; i < n; i++) G.quad([x, a0, P[i + 1][2][2]], P[i + 1][2], P[i][2], [x, a0, P[i][2][2]], [0, -1, 0], .4);
}
const lerp3 = (a, b, t) => a + (b - a) * t;
export class World {
  constructor(scene, wall) {
    this.scene = scene; this.wall = wall; this.group = new THREE.Group(); scene.add(this.group);
    const G = new Geo(), r = rng(5);
    for (const b of wall.boxes) {
      if (b.slope) continue; const g = (GREY[b.tag] ?? GREY.wall) * (.94 + (b.r1 ?? r()) * .12);
      G.box(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1, b.g ? b.g * (.96 + (b.r2 ?? r()) * .08) : g, { skip: b.skip ?? (b.tag === 'mass' ? 'b' : b.tag === 'ground' ? 'bu' : ''), kind: b.kind || 0, top: b.tag === 'ground' ? 1.05 : 1.14 });
    }
    for (const q of wall.gaps || []) broken(G, q);
    for (const q of wall.crumbles || []) crumble(G, q);
    // 水痕：水會流過的平面
    for (const b of wall.boxes) if (b.stain && b.y1 > 0) { const [x0, x1, z0, z1] = b.stain, y = b.y1 + .006, zf = b.z1 + .006, g = .34; for (let i = 0; i < 5; i++) { const a = x0 + (x1 - x0) * i / 5, c = x0 + (x1 - x0) * (i + 1) / 5; G.quad([a, y, z1], [c, y, z1], [c, y, z0], [a, y, z0], [0, 1, 0], g * 1.12, 1); if (Math.abs(z1 - b.z1) < .2) G.quad([a, b.y0, zf], [c, b.y0, zf], [c, b.y1, zf], [a, b.y1, zf], [0, 0, 1], g, 1); } }
    if (wall.channel) for (let i = 0; i < 6; i++) { const a = 1.7 + i * .94, c = a + .94; G.quad([a, .01, 9.4], [c, .01, 9.4], [c, .01, -1.2], [a, .01, -1.2], [0, 1, 0], .3, 1); }
    for (const h of wall.holds) if (h.kind === 'solid') solidHold(G, h); else if (h.kind === 'wet') wetHold(G, h);
    this.mat = rockMaterial(); this.rock = new THREE.Mesh(G.build(), this.mat); this.rock.castShadow = this.rock.receiveShadow = true; this.rock.frustumCulled = false; this.group.add(this.rock);
    this.loose = new LooseRocks(this.group, wall.holds.filter(h => h.kind === 'loose'));
    this.lights();
  }
  lights() {
    this.hemi = new THREE.HemisphereLight(0xb9c4d0, 0x565b63, 1.15); this.scene.add(this.hemi);
    const s = this.sun = new THREE.DirectionalLight(0xeef2f6, 2.35); this.sunDir = new THREE.Vector3(-.52, .74, .62).normalize(); this.sunBase = this.sunDir.clone();
    s.castShadow = true; const q = /[?&]q=low/.test(location.search) ? 1024 : 4096; s.shadow.mapSize.set(q, q); const c = s.shadow.camera; const tall = this.wall.topY > 40; this.tall = tall; c.left = tall ? -34 : -16; c.right = -c.left; c.top = tall ? 46 : 16; c.bottom = -c.top; c.near = 1; c.far = 190; s.shadow.bias = -.0006; s.shadow.normalBias = .045; s.shadow.radius = 2.4;
    this.scene.add(s, s.target); this.sc = new THREE.Vector3(1e9, 0, 0);
  }
  update(p, dirty, sky = 0) {
    if (sky !== this.lastSky) { this.lastSky = sky; const a = -sky * .09, c = Math.cos(a), s = Math.sin(a), b = this.sunBase; this.sunDir.set(b.x, b.y * c - b.z * s, b.y * s + b.z * c); dirty = true; } // 月亮跟著往下掉，影子也會爬動
    if (this.tall) p = this.mid || (this.mid = new THREE.Vector3(.5, 40, 6)); // 整面牆共用一張固定範圍的影子，遠處的影子不會忽有忽無
    if (dirty || this.sc.distanceTo(p) > 3) { if (this.sc.distanceTo(p) > 3) this.sc.copy(p); this.sun.target.position.copy(this.sc); this.sun.position.copy(this.sc).addScaledVector(this.sunDir, this.tall ? 95 : 60); this.sun.target.updateMatrixWorld(); }
  }
}
// 鬆動的石頭：唯一會晃的東西。沒人碰的時候，擺放矩陣永遠回到同一組數字
export class LooseRocks {
  constructor(group, holds) {
    this.holds = holds; const n = Math.max(1, holds.length);
    const geo = new THREE.BoxGeometry(1, 1, 1), mat = lit(new THREE.MeshLambertMaterial({ color: 0xffffff }));
    this.parts = 3; this.mesh = new THREE.InstancedMesh(geo, mat, n * this.parts); this.mesh.count = holds.length * this.parts; this.mesh.castShadow = this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; group.add(this.mesh);
    this.base = []; const col = new THREE.Color(), o = new THREE.Object3D(), pivot = new THREE.Object3D(); pivot.add(o); this.dark = [];
    const G = new Geo();
    holds.forEach((h, i) => {
      const r = rng(77 + h.seed * 1e6), s = r() < .5 ? 1 : -1, w = h.hw * 2, set = [];
      const sp = [[-.14 * w * s, -.075, .1, .62 * w, .17, .25, .23 * s], [.27 * w * s, -.15, .08, .46 * w, .15, .2, -.3 * s], [.04 * w, -.27, .05, .3 * w, .13, .13, .5 * s]];
      sp.forEach((q, j) => { set.push(q); col.setScalar(GREY.hold * (j === 0 ? .98 : j === 1 ? .84 : .76)); this.mesh.setColorAt(i * 3 + j, col); });
      this.base.push({ h, s, set, t: -1 }); this.set(i, 0);
      // 石頭後面黑黑的裂縫：岩窩
      const n = N[h.n], t = T[h.n], P = (u, y) => [h.x + t[0] * u + n[0] * .012, h.y + y, h.z + t[2] * u + n[2] * .012], c = [0, -.13], R = 9, pts = [];
      for (let k = 0; k < R; k++) { const a = k / R * Math.PI * 2, q = (k % 2 ? 1.18 : .86) * (.9 + r() * .25); pts.push(P(Math.cos(a) * w * .62 * q, c[1] + Math.sin(a) * .25 * q)); }
      for (let k = 0; k < R; k++) G.tri(P(...c), pts[k], pts[(k + 1) % R], .12);
    });
    if (holds.length) { this.sock = new THREE.Mesh(G.build(), rockMaterial({ polygonOffset: true, polygonOffsetFactor: -1 })); this.sock.receiveShadow = true; group.add(this.sock); }
  }
  set(i, t) {
    const b = this.base[i]; if (b.t === t) return; b.t = t; const h = b.h, o = this._o || (this._o = new THREE.Object3D()), g = this._g || (this._g = new THREE.Object3D(), this._g.add(this._o), this._g), v = new THREE.Vector3();
    bend(h.x, h.y, h.z, v); g.position.copy(v); bendN(h.x, h.n, v); g.rotation.set(0, Math.atan2(v.x, v.z), 0);
    // t 0..1：先微微鬆動，快到底才整塊往外倒
    const e = t < .85 ? t * .22 : .187 + (t - .85) / .15 * .75;
    for (let j = 0; j < 3; j++) { const q = b.set[j]; o.position.set(q[0], q[1] - e * .1, q[2] + e * .12); o.scale.set(q[3], q[4], q[5]); o.rotation.set(e * .7, 0, q[6] + e * .5 * b.s * (j ? -1 : 1)); g.updateMatrixWorld(true); this.mesh.setMatrixAt(i * 3 + j, o.matrixWorld); }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  update(loose) { let ch = false; for (let i = 0; i < this.base.length; i++) { const L = loose.get(this.base[i].h), t = L ? Math.max(0, Math.min(1, L.t)) : 0; if (t !== this.base[i].t) { this.set(i, t); ch = true; } } return ch; }
}
