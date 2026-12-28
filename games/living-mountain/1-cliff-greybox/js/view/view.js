import * as THREE from '../../vendor/three-0.187.0.min.js';
import { CFG as C, N, clamp, lerp, smooth } from '../config.js';
import { bend, bendYaw } from './bend.js';
import { World } from './world.js';
import { Arms } from './arms.js';
import { Sky } from './sky.js';
import { Veins, Pebbles, Roots, Birds, Motes } from './alive.js';
import { Falls } from './water.js';
import { Feel } from './feel.js';
import { Rockfall } from './rockfall.js';

const WET = new THREE.Color(0x9aa4ac);
export class View {
  constructor(canvas, sim) {
    this.sim = sim; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = true;
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(72, 16 / 9, .045, 1400); this.cam.rotation.order = 'YXZ'; this.scene.add(this.cam);
    this.sky = new Sky(this.scene); this.world = new World(this.scene, sim.wall); this.arms = new Arms(this.scene);
    this.veins = new Veins(this.scene, sim.wall); this.pebbles = new Pebbles(this.scene, sim.wall); this.roots = new Roots(this.scene, sim.wall); this.birds = new Birds(this.scene, sim.wall); this.motes = new Motes(this.scene); this.falls = new Falls(this.scene); this.roar = { near: 0, cover: 0 }; this.feel = new Feel(); this.rocks = new Rockfall(this.scene, sim.wall);
    this.body = new THREE.Vector3(); this.eye = new THREE.Vector3(); this.motion = 1; this.yawAdd = 0; this.dip = 0; this.dipV = 0; this.bob = 0; this.t = 0; this.camY = null;
    this.p0 = { x: 0, y: 0, z: 0 }; this.dpr = 1;
  }
  size(w, h, dpr) { this.dpr = dpr; this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  snap() { const m = this.sim.me; this.p0.x = m.x; this.p0.y = m.y; this.p0.z = m.z; this.p0.sag = m.sag; this.p0.sway = m.sway; this.p0.hang = m.hang; }
  kick(v) { this.dipV -= v; }
  // 山撞回來的那一下
  slam(amp, snd) { const m = this.sim.me; this.feel.slam(amp); if (this.feel.on.hit) { this.pebbles.jump(m, amp); this.rocks.drop(m, amp, snd); } }
  // 眼睛在水裡時，四周變濁
  under(M, m) {
    const u = m.mode === 'float' && this.eye.y < M.level - .05 ? 1 : m.mode === 'ride' ? .85 : m.wetIn ? .55 : 0, k = this.uw = lerp(this.uw || 0, u, .2), f = this.scene.fog; f.near = lerp(30, .05, k); f.far = lerp(420, k > .7 ? 3.4 : 7, Math.min(1, k * 1.6)); f.color.setHex(0x5b6169).lerp(WET, k * .8);
  }
  render(dt, al, yaw, pitch, o) {
    const m = this.sim.me, p = this.p0, M = this.sim.mt; this.t += dt;
    const x = lerp(p.x, m.x, al), z = lerp(p.z, m.z, al), sag = lerp(p.sag || 0, m.sag, al), sway = lerp(p.sway || 0, m.sway, al), hang = lerp(p.hang || 0, m.hang, al), y = lerp(p.y, m.y, al);
    this.dipV += (-this.dip * 120 - this.dipV * 15) * dt; this.dip += this.dipV * dt;
    this.feel.update(dt, M, m, this.motion * (o.heave ?? 1)); // 大震動時鏡頭跟著身體沉、浮、一頓（feel.js），平常不動
    const stun = m.mode === 'stun' ? smooth(Math.min(1, m.stun * 2.2)) : 0; this.low = lerp(this.low || 0, stun, 1 - Math.exp(-9 * dt));
    bend(x + sway * .05, y - (sag + hang) * .5, z, this.body); this.body.y -= this.low * .75;
    const q = this.motion, breath = Math.sin(this.t * 1.7) * .004;
    bend(x + sway * .05 * q, y - sag * .5 * q + (this.dip + breath) * q - this.low * (.35 + .4 * q), z, this.eye);
    const sp = Math.hypot(m.vx, m.vz); if (m.mode === 'walk' && m.ground) { this.bob += dt * sp * 2.1; this.eye.y += Math.sin(this.bob * 2) * .014 * Math.min(1, sp / 3) * q; }
    this.eye.y += this.feel.camY; this.cam.position.copy(this.eye); const ry = -yaw + bendYaw(m.x); this.cam.rotation.set(pitch + this.feel.camP, ry, 0); this.cam.rotY = -ry;
    this.arms.update(dt, m, this.body, this.cam, { load: M.load, grip: o.grip, shiver: M.shiver || 0, M, feel: this.feel }); this.rocks.update(dt, this.fx);
    const lo = this.world.loose.update(m.loose); this.world.update(this.eye, lo || o.dirty, (M.sky || 0) * (o.heave ?? 1));
    this.veins.update(dt, M, m); this.pebbles.update(dt, M, m); this.roots.update(dt, M, m); this.motes.update(dt, M, this.eye); this.birds.update(dt, M, m, o.snd); this.roar = this.falls.update(dt, M, m, this.fx);
    this.under(M, m);
    this.sky.lit(dt, M); this.sky.update(dt, (M.sky || 0) * (o.heave ?? 1), M.wind ?? 1, this.cam.position);
    this.r.render(this.scene, this.cam);
  }
}
