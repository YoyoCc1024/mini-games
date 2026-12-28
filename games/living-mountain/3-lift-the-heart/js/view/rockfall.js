// 撞擊震下來的石頭：大的從背後兩側掉過去，和玩家之間至少留半公尺，月光把它的影子掃過眼前的岩面；小的貼著岩面從手的旁邊掉下去。只是畫面，碰不到人。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { lit } from './sweep.js';
import { CFG } from '../config.js';
const MAX = 12, G = CFG.g;
export class Rockfall {
  constructor(scene, map) {
    this.map = map; this.a = []; this.o = new THREE.Object3D(); this.side = 1;
    const m = this.m = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.6, 0), lit(new THREE.MeshLambertMaterial({ color: 0x8d9399, flatShading: true })), MAX); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.count = 0; scene.add(m);
  }
  // 從頭上 up 公尺到腳下都沒有東西擋著的一條直線
  clear(x, z, y, s, up, len) { for (const d of [-s * .5, 0, s * .5]) { const r = this.map.space.ray(x + d, y + up, z, 0, -1, 0, len); if (r) return false; } return true; }
  drop(me, amp, snd, M) {
    // 從 up 公尺高、初速 v0 開始掉，延遲 at 秒，幾秒後經過你。和 update 用同一條算式：重力 × 體重倍率
    const pass = (up, v0, at, to = 0) => { let t = at, y = up, v = v0; for (; y > to && t < 8; t += 1 / 120) { v += G * M.ahead(t) / 120; y -= v / 120; } return t; };
    this.a = this.a.filter(p => p.y > me.y - 20); const R = Math.random, push = (x, z, up, v0, s, at, w) => this.a.push({ x, z, y: me.y + up, vy: -v0, s, t: -at - .4, q: [R() * 6, R() * 6, R() * 6], w: [(R() - .5) * w, (R() - .5) * w, (R() - .5) * w], sh: [1 + R() * .5, .75 + R() * .3, .85 + R() * .3] });
    // 沿著岩面的左右和往外的方向擺。大的走外側，從越高的地方掉越好
    let N = me.mode === 'climb' ? [me.N[0], 0, me.N[2]] : [-Math.sin(me.yaw), 0, Math.cos(me.yaw)]; const nl = Math.hypot(N[0], N[2]) || 1; N = [N[0] / nl, 0, N[2] / nl]; const T = [N[2], 0, -N[0]], at0 = (u, d) => [me.x + T[0] * u + N[0] * d, me.z + T[2] * u + N[2] * d];
    for (let i = 0; i < 3 && this.a.length < MAX; i++) {
      const s = (i ? .5 + R() * .3 : .8 + R() * .3) * (.8 + .2 * amp), side = i === 1 ? 1 : -1, v0 = 1.5 + R(), at = i * .2 + R() * .06; let got = null;
      for (const d of i ? [-.1, .3, .8, 1.6, 2.8, 4] : [.5, .9, 1.6, 2.8, 4]) { for (const up of [10, 7, 5]) { const [x, z] = at0(side * (i ? 1 + s * .62 + R() * .3 : Math.max(1 + s * .62, (d + .74) * .84 + (R() - .5) * .4)), d); if (this.clear(x, z, me.y, s * 1.3, up, up + 3)) { got = [x, z, up]; break; } } if (got) break; }
      if (!got) continue; const [x, z, up] = got; push(x, z, up, v0, s, at, 5); const g = this.map.space.ray(x, me.y + up, z, 0, -1, 0, 60), deep = g ? g.t - up : 0; snd?.pass?.(pass(up, v0, at + .4), side * .8, s, g && deep > 1 ? { at: pass(up, v0, at + .4, -deep), deep } : null); // 落地聲照它真的要掉多遠來
    }
    for (let i = 0; i < 6 && this.a.length < MAX; i++) { const s = .1 + R() * .16, [x, z] = at0((i & 1 ? 1 : -1) * (.62 + s * .5 + R() * .6), -.05 + R() * .2); for (const up of [3.4, 2.4, 1.6]) if (this.clear(x, z, me.y, s, up, up + .6)) { push(x, z, up, .4, s, R() * .3, 14); break; } }
  }
  update(dt, fx, load = 1) {
    let n = 0; const o = this.o; this.a = this.a.filter(p => p.t < 3.2);
    for (const p of this.a) {
      p.t += dt; if (p.t < 0) continue; p.vy -= G * load * dt; p.y += p.vy * dt; const g = Math.min(1, p.t * 6); o.position.set(p.x, p.y, p.z); o.rotation.set(p.q[0] + p.w[0] * p.t, p.q[1] + p.w[1] * p.t, p.q[2] + p.w[2] * p.t); o.scale.set(p.s * p.sh[0] * g, p.s * p.sh[1] * g, p.s * p.sh[2] * g); o.updateMatrix(); this.m.setMatrixAt(n++, o.matrix);
      if (fx && dt && Math.random() < dt * 70) { const r = () => Math.random() - .5; fx.add(p.x + r() * p.s, p.y + r() * p.s, p.z + r() * p.s, r() * .5, p.vy * .3, r() * .5, .012 + Math.random() * .03, .6 + Math.random() * .6, .25, .6, 1.4); }
    }
    this.m.count = n; if (n) this.m.instanceMatrix.needsUpdate = true;
  }
}
