import * as THREE from '../../vendor/three-0.187.0.min.js';
import { clamp, lerp, smooth, rng } from '../config.js';
import { R } from '../rules.js';
import { base, TOP, VENT } from '../land.js';
import { Ground, rockish } from './ground.js';
import { Beast } from './beast.js';
import { Hands, heart, beatOf } from './hands.js';
import { Sky, MOON } from './sky.js';
export { beatOf };
export class View {
  constructor(canvas, sim) {
    this.sim = sim; const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap;
    const s = this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(78, 16 / 9, .05, 1500); this.cam.rotation.order = 'YXZ'; s.add(this.cam); this.sky = new Sky(s); s.fog.near = 26; s.fog.far = 230;
    this.hemi = new THREE.HemisphereLight(0x9fb2cc, 0x5a6068, 1); s.add(this.hemi); const l = this.sun = new THREE.DirectionalLight(0xdfe8f2, 2.1); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); const c = l.shadow.camera; c.left = c.bottom = -44; c.right = c.top = 44; c.near = 5; c.far = 190; l.shadow.bias = -.0012; l.shadow.normalBias = .06; s.add(l, l.target); this.dir = new THREE.Vector3(...MOON).normalize();
    this.ground = new Ground(s); this.beast = new Beast(s); this.hands = new Hands(this.cam); this.glow = new THREE.PointLight(0xff8440, 0, 11, 1.4); s.add(this.glow); this.flash = new THREE.PointLight(0xff7a30, 0, 26, 1.3); s.add(this.flash); this.altar(s); this.breath(s);
    this.p0 = { x: 0, y: 0, z: 0 }; this.motion = 1; this.shake = 1; this.k = { tr: 0, dip: 0, dv: 0, roll: 0, fov: 0, bob: 0, low: 0 }; this.beat = 0; this.t = 0; this.fov = 78; this.ch = [0, 0, 0, 0]; this.yaw = this.pitch = 0;
  }
  // 吐氣孔的風：看得見的一道道往上衝的氣
  breath(s) {
    const y = base(VENT.x, VENT.z) - 1, H = VENT.top + 5 - y; this.air = new THREE.Group(); this.airU = { t: { value: 0 }, k: { value: 0 } };
    for (const [q, sp] of [[1, 1], [.72, 1.35], [.4, 1.7]]) { const m = new THREE.Mesh(new THREE.CylinderGeometry(VENT.r * q * 1.25, VENT.r * q, H, 28, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { ...this.airU, sp: { value: sp } }, vertexShader: 'varying vec2 u;varying float d;void main(){u=uv;vec4 q=modelViewMatrix*vec4(position,1.);d=-q.z;gl_Position=projectionMatrix*q;}', fragmentShader: `varying vec2 u;varying float d;uniform float t,k,sp;float h(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);float a=mod(i.x,28.),b=mod(i.x+1.,28.);return mix(mix(h(vec2(a,i.y)),h(vec2(b,i.y)),f.x),mix(h(vec2(a,i.y+1.)),h(vec2(b,i.y+1.)),f.x),f.y);}
void main(){vec2 p=vec2(u.x*28.,u.y*7.-t*2.3*sp);float a=n(p+sin(u.y*5.+t)*.4)*.6+n(vec2(p.x,p.y*2.7+7.))*.4;a=smoothstep(.52,.86,a)*smoothstep(1.,.72,u.y)*smoothstep(0.,.04,u.y)*smoothstep(.3,4.,d)*smoothstep(150.,60.,d);gl_FragColor=vec4(mix(vec3(1.,.42,.14),vec3(.62,.66,.7),smoothstep(0.,.45,u.y))*a*k*.42,1.);}` })); m.position.set(VENT.x, y + H / 2, VENT.z); m.rotation.y = q * 5; this.air.add(m); }
    this.air.visible = false; s.add(this.air);
  }
  // 山頂的石座
  altar(s) {
    const g = this.alt = new THREE.Group(), r = rng(12), y = base(TOP.x, TOP.z), m = rockish(new THREE.MeshLambertMaterial({ flatShading: true, color: 0x55585c }), true), parts = []; const add = (x, h, z, a, b, c, ry) => parts.push([x, h, z, a, b, c, ry]);
    add(0, -.12, 0, 1.7, .6, 1.7, .2); add(0, .5, 0, 1.15, .55, 1.1, .8); add(0, .85, 0, .62, .5, .6, .1); for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28 + .4; add(Math.cos(a) * 3.1, .3, Math.sin(a) * 3.1, .3 + r() * .2, .9 + r() * .9, .3 + r() * .2, r() * 6); }
    const im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), m, parts.length), o = new THREE.Object3D(), c = new THREE.Color(); parts.forEach(([x, h, z, a, b, d, ry], i) => { o.position.set(TOP.x + x, y + h, TOP.z + z); o.rotation.set((r() - .5) * .2, ry, (r() - .5) * .2); o.scale.set(a, b, d); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, c.setScalar(.85 + r() * .3)); }); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; s.add(im);
    this.placed = heart(); this.placed.g.position.set(TOP.x, y + 1.5, TOP.z); this.placed.g.visible = false; s.add(this.placed.g); this.altAt = [TOP.x, y + 3.4, TOP.z]; this.altY = y;
  }
  size(w, h, dpr) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  snap() { const m = this.sim.me; this.p0.x = m.x; this.p0.y = m.y; this.p0.z = m.z; }
  // 鏡頭：k 是震多大（0～1）
  hit(k) { this.k.tr = Math.min(1, Math.max(this.k.tr, k)); }
  dip(v) { this.k.dv -= v; }
  render(dt, al, yaw, pitch) {
    const S = this.sim, m = S.me, p = this.p0, q = this.k, M = this.motion * this.shake; this.t += dt; const x = lerp(p.x, m.x, al), y = lerp(p.y, m.y, al), z = lerp(p.z, m.z, al);
    // 彈簧：落地往下沉、再站回來。蓄力時蹲低
    const n = Math.max(1, Math.ceil(dt / .008)), h = dt / n; for (let i = 0; i < n; i++) { q.dv += (-150 * q.dip - 17 * q.dv) * h; q.dip += q.dv * h; } q.dip = clamp(q.dip, -.75, .25); const c = m.ch && m.ground ? smooth(m.cht / .5) : 0; q.low += ((c * .34 + (m.pull > 0 ? .1 : 0)) - q.low) * (1 - Math.exp(-10 * dt)); q.tr = Math.max(0, q.tr - dt * 1.7);
    const sp = Math.hypot(m.vx, m.vz), wk = m.ground ? Math.min(1, sp / R.walk) : 0, st = m.stride / 1.9 * Math.PI, side = m.vx * Math.cos(yaw) + m.vz * Math.sin(yaw); q.roll += (clamp(-side * .0032, -.03, .03) - q.roll) * (1 - Math.exp(-6 * dt)); q.fov += ((m.dive ? 13 : clamp((Math.abs(m.vy) - 6) * .7, 0, 9)) * this.motion - q.fov) * (1 - Math.exp(-7 * dt));
    const T = this.t, tr = q.tr * q.tr * M, nz = (a, f) => Math.sin(T * f + a) * .6 + Math.sin(T * f * 1.73 + a * 3) * .4, hum = m.ch ? c * .0022 * M : 0, C = this.cam; C.position.set(x + nz(1, 37) * tr * .1, y + R.eye + q.dip * lerp(.35, 1, Math.min(1, M)) - q.low + Math.abs(Math.sin(st)) * .035 * wk * this.motion + nz(2, 41) * tr * .12, z);
    C.rotation.set(clamp(pitch + nz(3, 34) * (tr * .035 + hum), -1.56, 1.56), -yaw, q.roll * this.motion + nz(5, 29) * tr * .035); const f = this.fov + q.fov; if (Math.abs(f - C.fov) > .02) { C.fov = f; C.updateProjectionMatrix(); }
    this.beat = (this.beat + dt * (S.home ? .55 : 1.05)) % 1; const b = beatOf(this.beat), top = !S.home && S.calm && Math.hypot(m.x - TOP.x, m.z - TOP.z) < 6.5 && m.ground; const e = 1 - Math.exp(-14 * dt); this.dy = (yaw - this.yaw) / Math.max(dt, .004); this.dp = (pitch - this.pitch) / Math.max(dt, .004); this.yaw = yaw; this.pitch = pitch;
    this.hands.update(dt, m, { beat: this.beat, carry: top, dyaw: clamp(this.dy * .02, -.2, .2), dpitch: clamp(this.dp * .02, -.2, .2), motion: this.motion });
    this.glow.position.set(x - Math.sin(yaw) * .9, y + 1.5, z + Math.cos(yaw) * .9); this.glow.intensity = S.home ? 0 : 2.6 + 2.4 * b + 2.5 * c; this.placed.g.visible = !!S.home; if (S.home) { this.placed.set(b, 1.3); this.placed.g.position.y = this.altY + 1.45; } 
    // 蓄力時，腳下（或準星那裡）的岩脈先亮起來
    const G = this.ch, w = m.ch ? c : 0; if (m.ch) { G[0] = m.x; G[1] = m.z; } G[2] += ((m.ch ? 2.5 + 5 * c : 9) - G[2]) * e; G[3] += (w * 1.25 - G[3]) * (1 - Math.exp(-(m.ch ? 12 : 5) * dt)); this.ground.update(S, G);
    this.air.visible = S.land.vent.open > 0; this.airU.t.value = this.t; this.airU.k.value = S.land.vent.open;
    this.beast.update(dt, S.demon, m, yaw); let bi = null; for (const u of S.land.b) if (u.amp > .4 && (!bi || u.amp > bi.amp)) bi = u;
    const Fl = this.flash, be = this.beast, top1 = bi ? Math.min(60, bi.amp * 14) : 0, red = be.glow, al2 = S.home ? (26 + 22 * b) * smooth(S.home / 3) : S.calm ? 4 + 4 * b : 0; let I = top1; if (red > top1 * .6) { I = red; Fl.color.setHex(0xff3a1c); Fl.position.copy(be.at); } else if (al2 > top1) { I = al2; Fl.color.setHex(0xff8440); Fl.position.fromArray(this.altAt); } else if (bi) { Fl.color.setHex(0xff7a30); Fl.position.set(bi.x, base(bi.x, bi.z) + bi.amp + 1.6, bi.z); } Fl.intensity += (I - Fl.intensity) * (1 - Math.exp(-12 * dt));  this.sky.update(dt, 0, 1, C.position); const g = this.gl = lerp(this.gl || 0, S.home ? 1 : S.calm ? .35 : 0, 1 - Math.exp(-.6 * dt)); this.sky.seaM.emissive.setRGB(.42 * g, .13 * g, .035 * g); this.hemi.intensity = 1 + .35 * g;
    const u = 88 / 2048, L = this.sun, fx = Math.round((x + Math.sin(yaw) * 14) / u) * u, fz = Math.round((z - Math.cos(yaw) * 14) / u) * u, fy = Math.round(y); L.target.position.set(fx, fy, fz); L.position.copy(L.target.position).addScaledVector(this.dir, 95); L.target.updateMatrixWorld();
    this.r.render(this.scene, C);
  }
}
