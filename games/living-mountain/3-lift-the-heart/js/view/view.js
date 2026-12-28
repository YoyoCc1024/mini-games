import * as THREE from '../../vendor/three-0.187.0.min.js';
import { clamp, lerp } from '../config.js';
import { World } from './world.js';
import { Arms } from './arms.js';
import { Sky } from './sky.js';
import { Veins, Pebbles, Birds, Motes } from './alive.js';
import { Feel } from './feel.js';
import { Rockfall } from './rockfall.js';
import { Eye } from './eye.js';
import { HeartView, MoverView, beatOf } from './core.js';
import { HEAR } from './alive.js';
const KEYS = ['x', 'y', 'z', 'sag', 'sway', 'leg', 'stride'];
export class View {
  constructor(canvas, sim) {
    this.sim = sim; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(72, 16 / 9, .045, 1400); this.cam.rotation.order = 'YXZ'; this.scene.add(this.cam); const m = sim.map;
    this.sky = new Sky(this.scene); this.world = new World(this.scene, m); this.arms = new Arms(this.scene); const touch = this.touch = (p, d) => this.world.touch(p, d) ?? 0, fit = this.fit = h => this.world.fit(h); this.veins = new Veins(this.scene, m, touch); this.pebbles = new Pebbles(this.scene, m, touch); this.birds = new Birds(this.scene, m); this.motes = new Motes(this.scene); this.feel = new Feel(); this.rocks = new Rockfall(this.scene, m); const off = m.movers.map(r => r.mover.off.slice()); for (const r of m.movers) r.mover.off.fill(0); this.mv = new MoverView(this.scene, m, this.world); m.movers.forEach((r, i) => off[i].forEach((v, k) => { r.mover.off[k] = v; })); /* 樣子照完全伸出來的位置做，做完擺回去 */ this.hv = new HeartView(this.scene, m.space); this.hr = 6;
    this.body = new THREE.Vector3(); this.eye = new THREE.Vector3(); this.motion = 1; this.p0 = { off: [0, 0, 0] }; this.now = { off: [0, 0, 0] }; this.at = new Eye(m.space);
    this.scene.fog.near = 9; this.scene.fog.far = 150; // 遠的石頭淡一點，前後的距離才看得出來
  }
  size(w, h, dpr) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  // 上一步的身體，畫面在兩步之間內插
  snap() { this.copy(this.p0); }
  copy(p) { const m = this.sim.me, w = m.wt; for (const k of KEYS) p[k] = m[k]; p.hang = w.hang; p.dip = w.dip; for (let j = 0; j < 3; j++) p.off[j] = w.off[j]; }
  slam(amp, snd) { const m = this.sim.me; this.feel.slam(amp); if (this.feel.on.hit) { this.rocks.drop(m, amp, snd, this.sim.mt); } }
  render(dt, al, yaw, pitch, o) {
    const m = this.sim.me, p = this.p0, M = this.sim.mt, s = this.now, A = this.at; this.copy(s); for (const k of [...KEYS, 'hang', 'dip']) s[k] = lerp(p[k] ?? s[k], s[k], al); for (let j = 0; j < 3; j++) s.off[j] = lerp(p.off[j], s.off[j], al);
    this.feel.update(dt, M, m, this.motion); A.update(dt, s, yaw, this.motion, this.feel, m.mode === 'walk' && m.ground ? Math.hypot(m.vx, m.vz) : 0); this.body.fromArray(A.body); this.eye.fromArray(A.eye); // 大震動時鏡頭跟著身體沉、浮、一頓（feel.js），平常的重量感在 weight.js
    this.cam.position.copy(this.eye); this.cam.rotation.set(clamp(pitch + this.feel.camP, -1.56, 1.56), -yaw, this.feel.camR); this.cam.rotY = yaw;
    this.cam.updateMatrixWorld(); const S = this.sim.heart; this.hv.update(dt, S, this.cam, this.body); this.mv.update(dt, S, this.hv.pulse); this.hr += ((S.home ? 34 : 6) - this.hr) * (1 - Math.exp(-dt * (S.home ? .8 : 5))); HEAR.hp.value.copy(this.hv.at); HEAR.hk.value = S.home ? 1.1 : S.state === 'set' ? this.hv.k : this.hv.k * .8 * S.raised; HEAR.hr.value = this.hr; HEAR.hb.value = S.beat;
    this.arms.update(dt, m, this.body, this.cam, { load: M.load, grip: o.grip, shiver: M.shiver || 0, M, feel: this.feel, hang: A.hang, fit: this.fit, carry: S.raised > .05 && m.mode === 'walk' ? this.hv.at : null }); this.rocks.update(dt, this.fx, M.load); this.world.loose.update(m.loose); this.world.update(M.sky || 0);
    this.veins.update(dt, M, m); this.pebbles.update(dt, M, m); this.motes.update(dt, M, this.eye); this.birds.update(dt, M, m, o.snd); this.sky.lit(dt, M); this.sky.update(dt, M.sky || 0, M.wind ?? 1, this.cam.position);
    this.r.render(this.scene, this.cam);
  }
}
