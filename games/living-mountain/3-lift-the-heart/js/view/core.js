// 心石的樣子、它的光，和會動的石頭的畫面。
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { rng, clamp, smooth } from '../config.js';
import { Geo, rockMesh, SWELL } from './geo.js';
import { GREY } from './world.js';
import { Veins } from './alive.js';
import { H } from '../heart.js';
export const beatOf = b => Math.max(Math.exp(-((b - .06) ** 2) * 420), .7 * Math.exp(-((b - .3) ** 2) * 420)); // 一次心跳：噗、通
export class HeartView {
  constructor(scene, space) {
    this.space = space; this.up = 0; const g = this.g = new THREE.Group(); scene.add(g); const r = rng(8);
    this.hot = new THREE.MeshBasicMaterial({ color: 0xff8a3c, fog: false }); g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(.125, 2), this.hot));
    const m = new THREE.MeshLambertMaterial({ color: 0x4a4642, flatShading: true, emissive: 0x2a0d04 }); // 外殼：一片片黑石頭，縫裡透光
    const N = 13; for (let i = 0; i < N; i++) { const y = 1 - 2 * (i + .5) / N, q = Math.sqrt(1 - y * y), a = i * 2.39996, d = new THREE.Vector3(q * Math.cos(a), y, q * Math.sin(a)), s = new THREE.Mesh(new THREE.DodecahedronGeometry(.056 + r() * .014, 0), m); s.position.copy(d).multiplyScalar(.107); s.lookAt(0, 0, 0); s.scale.set(1.05, 1.15, .62); s.rotateZ(r() * 6); s.castShadow = false; g.add(s); }
    g.scale.set(1, 1.18, 1);
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,150,80,.9)'); gr.addColorStop(.25, 'rgba(255,105,40,.32)'); gr.addColorStop(1, 'rgba(255,80,20,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false })); scene.add(this.halo);
    this.light = new THREE.PointLight(0xff8440, 0, 13, 1.5); scene.add(this.light);
    this.strap = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xb9a68c })); this.strap.visible = false; scene.add(this.strap); this.v = new THREE.Vector3(); this.q = new THREE.Vector3(); this.k = 0; this.pulse = 0;
  }
  // eye、cam：現在的眼睛位置和鏡頭，舉著的時候心石跟著畫面走
  update(dt, S, cam, body) {
    const u = S.raised, held = S.state === 'back' || S.state === 'up', p = this.v, b = this.pulse = beatOf(S.beat); if (held) { const D = this.q.set(0, .3, -.95).applyQuaternion(cam.quaternion).normalize(), c = cam.position, h = this.space.ray(c.x, c.y, c.z, D.x, D.y, D.z, 1.1), w = h ? 1 - clamp((h.t - .5) / .45, 0, 1) : 0; this.up += (w - this.up) * (1 - Math.exp(-dt * 9)); /* 眼前就是石頭時改舉到頭頂，手才不會插進石頭裡 */ p.set(0, .06 + .17 * u + .2 * this.up, -.62 + .27 * this.up).applyQuaternion(cam.quaternion).add(cam.position); if (u < .98) p.y -= (1 - u) * .7; } else p.set(S.x, S.y, S.z);
    const sw = S.state === 'set' && !S.rock?.mover && S.rock?.tag === 'wall' ? 1 : 0; this.sw = (this.sw || 0) + ((S.state === 'set' ? 1 : S.state === 'up' ? .8 * u : 0) - (this.sw || 0)) * (1 - Math.exp(-dt * 1.4)); SWELL.hp.value.copy(p); SWELL.hw.value = this.sw; SWELL.hp2.value = b; if (sw) p.addScaledVector(this.q.set(S.n[0], S.n[1], S.n[2]), this.sw * (.42 + .07 * b) * smooth((p.distanceTo(cam.position) - .7) / 1.2));
    this.at = p; this.g.position.copy(p); this.g.visible = !held || u > .03; const on = S.home ? 1 : S.state === 'set' ? 1 : S.state === 'up' ? u : .12; this.k += (on - this.k) * (1 - Math.exp(-dt * 7)); const k = this.k * (.72 + .5 * b);
    { const z = held ? 1 : 1.35; this.g.scale.set((1 + b * .06) * z, (1.18 + b * .06) * z, (1 + b * .06) * z); } this.g.rotation.y = held ? cam.rotY * -1 : .6; this.hot.color.setRGB(.55 + .75 * k, .16 + .4 * k, .05 + .13 * k);
    this.halo.visible = this.g.visible; this.halo.position.copy(p); this.halo.scale.setScalar((held ? .55 : .95) * (.7 + .5 * k)); this.halo.material.opacity = Math.min(1, .25 + .6 * k) * (held ? .5 : 1);
    this.light.position.copy(p); if (S.state === 'set' || S.home) this.light.position.addScaledVector(this.q.set(S.n[0], S.n[1], S.n[2]), 1); this.light.intensity = k * (S.home ? 30 : held ? 5 : 7); this.light.distance = S.home ? 26 : 13;
    const f = S.state === 'fly'; this.strap.visible = f; if (f) { const a = this.q.set(body.x, body.y - .4, body.z), d = a.distanceTo(p); this.strap.position.addVectors(a, p).multiplyScalar(.5); this.strap.lookAt(p); this.strap.scale.set(.035, .008, d); }
  }
}
// 會動的石頭：蓋的時候是「完全伸出」，畫面只要整塊平移
export class MoverView {
  constructor(scene, map, world) {
    this.map = map; this.a = map.movers.map(r => {
      const m = r.mover, G = new Geo(); rockMesh(G, map.space, [r], () => m.sick ? .8 : GREY.mid); r.gp = G.p; r.gi = G.idx; const g = new THREE.Group(); scene.add(g); const q = new THREE.Mesh(G.build(), world.mat); q.castShadow = q.receiveShadow = true; q.frustumCulled = false; g.add(q);
      const touch = (p, n) => world.touch(p, n) ?? 0, v = new Veins({ fog: scene.fog, add: (...o) => { for (const x of o) if (x.isMesh) g.add(x); } }, { rocks: [r], space: map.space }, touch, m.sick ? 2 : 3, m.sick); return { r, m, g, v, k: 0 };
    });
  }
  update(dt, S, pulse) { for (const o of this.a) { const m = o.m; o.g.position.set(m.off[0], m.off[1], m.off[2]); const sh = m.busy ? .006 : 0; if (sh) { o.g.position.x += (Math.random() - .5) * sh; o.g.position.y += (Math.random() - .5) * sh; } const want = m.sick ? .3 + .5 * (m.hears || 0) : Math.max(m.hears || 0, m.e * .5) * (.75 + .5 * pulse); o.k += (want - o.k) * (1 - Math.exp(-dt * 5)); o.v.update(dt, { front: 999, vein: o.k, hint: 0 }, { mode: 'walk', x: 0, y: -99, z: 0 }); } }
}
