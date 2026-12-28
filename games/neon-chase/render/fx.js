// FX: particles (sparks/fire additive, smoke alpha), tracers, beams, shock rings, skid marks, camera juice, grade (slow-mo/damage), hitstop.
import * as THREE from 'three';
import { roadAt, headingAt } from '../sim/road.js';

const N = 1400, NS = 500;
function pointsMat(additive) {
  return new THREE.ShaderMaterial({
    uniforms: { scale: { value: 400 }, maxPt: { value: 120 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, toneMapped: false,
    vertexShader: `attribute float size; attribute vec4 col; varying vec4 vC; uniform float scale; uniform float maxPt; void main(){ vC=col; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=min(size*scale/max(.1,-mv.z), maxPt); gl_Position=projectionMatrix*mv; }`,
    fragmentShader: `varying vec4 vC; void main(){ vec2 c=gl_PointCoord-.5; float r=dot(c,c)*4.; if(r>1.) discard; gl_FragColor=vec4(vC.rgb, vC.a*(1.-r)*(1.-r)); }`,
  });
}
function pool(n, additive, scene) {
  const g = new THREE.BufferGeometry(); const pos = new Float32Array(n * 3), size = new Float32Array(n), col = new Float32Array(n * 4);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('size', new THREE.BufferAttribute(size, 1)); g.setAttribute('col', new THREE.BufferAttribute(col, 4));
  const pts = new THREE.Points(g, pointsMat(additive)); pts.frustumCulled = false; scene.add(pts);
  const P = []; for (let i = 0; i < n; i++) P.push({ life: 0, max: 1, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, s: 1, s1: 1, r: 1, g: 1, b: 1, a: 1, drag: 1, grav: 0 });
  return { pts, P, i: 0, pos, size, col, g };
}
const C = (h) => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
const rand = (a, b) => a + Math.random() * (b - a);

export default {
  init(G) {
    this.G = G; const sc = G.scene.scene; this.add = pool(N, true, sc); this.smoke = pool(NS, false, sc);
    // tracers / beams: line segment pool
    this.trN = 120; const tg = new THREE.BufferGeometry(); this.trPos = new Float32Array(this.trN * 6); this.trCol = new Float32Array(this.trN * 6);
    tg.setAttribute('position', new THREE.BufferAttribute(this.trPos, 3)); tg.setAttribute('color', new THREE.BufferAttribute(this.trCol, 3));
    this.tracers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); this.tracers.frustumCulled = false; sc.add(this.tracers);
    this.tr = []; for (let i = 0; i < this.trN; i++) this.tr.push({ life: 0 }); this.trI = 0;
    // flash lights for explosions
    this.flashes = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff8030, 0, 40, 1.4); sc.add(l); return { l, t: 0 }; }); this.flI = 0;
    // expanding meshes: fireball spheres, shock rings, beams
    this.blobs = []; this.sphere = new THREE.SphereGeometry(1, 16, 12); this.ring = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2); this.cyl = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true).rotateX(Math.PI / 2);
    // skid marks: instanced dark quads on the road
    this.markN = 400; const mg = new THREE.PlaneGeometry(0.32, 1.1).rotateX(-Math.PI / 2);
    this.marks = new THREE.InstancedMesh(mg, new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5 }), this.markN); this.marks.frustumCulled = false; sc.add(this.marks); this.markI = 0;
    const hide = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < this.markN; i++) this.marks.setMatrixAt(i, hide);
    // speed lines (nitro / fever): screen-space via camera-attached lines
    const sl = new THREE.BufferGeometry(); this.slN = 40; this.slPos = new Float32Array(this.slN * 6); sl.setAttribute('position', new THREE.BufferAttribute(this.slPos, 3));
    this.speedLines = new THREE.LineSegments(sl, new THREE.LineBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); this.speedLines.frustumCulled = false; G.scene.camera.add(this.speedLines); sc.add(G.scene.camera);
    for (let i = 0; i < this.slN; i++) this.resetLine(i);
    this.hitstop = 0; this.red = 0; this.ab = 0; this.desat = 0; this.punch = 0; this.lift = 0; this.tint = new THREE.Vector3();
    G.fx = this;
  },
  reset() { this.red = 0; this.hitstop = 0; },
  warmGroup() { const g = new THREE.Group(); for (const k of ['sphere', 'ring', 'beam']) g.add(new THREE.Mesh(k === 'ring' ? this.ring : k === 'beam' ? this.cyl : this.sphere, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }))); return g; },
  resetLine(i) { const a = Math.random() * Math.PI * 2, r = rand(1.2, 3), z = -rand(3, 8); const x = Math.cos(a) * r, y = Math.sin(a) * r; this.slPos.set([x, y, z, x * 1.05, y * 1.05, z + 2.5], i * 6); },
  emit(pl, o) {
    const p = pl.P[pl.i++ % pl.P.length]; Object.assign(p, { drag: 1, grav: 0, s1: o.s }, o); p.life = p.max = o.life || 0.6; return p;
  },
  burst(x, y, z, n, opts) {
    const c = C(opts.color ?? 0xffc060); if (this.G.scene.quality === 'low') n = Math.ceil(n * 0.5);
    for (let k = 0; k < n; k++) {
      const sp = opts.speed ?? 8, up = opts.up ?? 4;
      this.emit(opts.smoke ? this.smoke : this.add, { x, y, z, vx: rand(-1, 1) * sp + (opts.vx || 0), vy: rand(0.2, 1) * up, vz: rand(-1, 1) * sp + (opts.vz || 0), s: rand(0.6, 1.2) * (opts.size || 0.25), s1: (opts.size1 ?? opts.size ?? 0.25) * rand(0.8, 1.4), r: c[0], g: c[1], b: c[2], a: opts.alpha ?? 1, life: rand(0.6, 1.2) * (opts.life || 0.6), drag: opts.drag ?? 0.9, grav: opts.grav ?? 9 });
    }
  },
  tracer(x0, y0, z0, x1, y1, z1, color = 0xffd080, life = 0.12) { const t = this.tr[this.trI++ % this.trN]; Object.assign(t, { x0, y0, z0, x1, y1, z1, c: C(color), life, max: life }); },
  flash(x, y, z, color = 0xff8030, k = 1) { const f = this.flashes[this.flI++ % 3]; f.l.position.set(x, y, z); f.l.color.setHex(color); f.t = 0.35 * k; f.k = 260 * k; },
  blob(kind, x, y, z, color, life, s0, s1, extra = {}) {
    const geo = kind === 'ring' ? this.ring : kind === 'beam' ? this.cyl : this.sphere;
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }));
    // cap simultaneous big additive meshes: overlapping full-screen fireballs are what kills phone GPUs
    if (this.blobs.length >= 24) { const i = this.blobs.findIndex(b => !b.follow); if (i >= 0) { const o = this.blobs[i]; this.G.scene.scene.remove(o.m); o.m.material.dispose(); this.blobs.splice(i, 1); } }
    m.position.set(x, y, z); m.scale.setScalar(s0); this.G.scene.scene.add(m); this.blobs.push({ m, life, max: life, s0, s1, ...extra });
    return m;
  },
  shake(k) { const c = this.G.scene.cam; c.shake = Math.max(c.shake, k); },
  skidMark(x, y, d, yaw) { const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.03, -d), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), new THREE.Vector3(1, 1, 1)); this.marks.setMatrixAt(this.markI++ % this.markN, m); this.marks.instanceMatrix.needsUpdate = true; },
  explode(x, y, z, big) {
    const k = big ? 1.8 : 1;
    this.burst(x, y + 0.5, z, 40 * k, { color: 0xff7020, speed: 9 * k, up: 10 * k, size: 0.6 * k, size1: 0.1, life: 0.8, grav: 4 });
    this.burst(x, y + 0.5, z, 24 * k, { color: 0xffe0a0, speed: 14 * k, up: 12, size: 0.18, life: 0.6, grav: 14 });
    this.burst(x, y + 1, z, 18 * k, { smoke: true, color: 0x1a1a1e, speed: 3, up: 5, size: 1.6 * k, size1: 4 * k, life: 2, alpha: 0.75, grav: -1.5, drag: 0.6 });
    this.blob('sphere', x, y + 1, z, 0xff8a30, 0.35, 0.5, 4.2 * k); this.blob('ring', x, y + 0.1, z, 0xffb060, 0.5, 1, 9 * k);
    this.flash(x, y + 2, z, 0xff7a30, k); this.shake(0.45 * k);
  },
  label(txt, color) { if (this.G.hud) this.G.hud.pop(txt, color); },
  onEvents(G, evs) {
    const w = G.world, me = w.players.find(p => p.pid === G.me);
    const Y = (e) => e.y ?? roadAt(e.d).y;
    for (const e of evs) {
      const mine = !e.pid || e.pid === G.me;
      switch (e.type) {
        case 'crash': this.burst(e.x, Y(e) + 0.7, -e.d, 26, { color: 0xffd070, speed: 10, up: 5, size: 0.12, life: 0.4, grav: 18 }); this.burst(e.x, Y(e) + 0.5, -e.d, 8, { smoke: true, color: 0x77777f, speed: 2, up: 2, size: 1, size1: 2.6, life: 1, alpha: 0.5, grav: -1 }); if (e.pid === G.me) { this.shake(0.6); this.hitstop = Math.max(this.hitstop, 0.08); this.red = 0.5; this.label('CRASH', '#ff5a3c'); } else if (e.who === 'police') this.shake(0.15); break;
        case 'smash': this.burst(e.x, Y(e) + 0.8, -e.d, 30, { color: 0x80d0ff, speed: 12, up: 6, size: 0.14, life: 0.45, grav: 16 }); if (mine) { this.shake(0.35); this.hitstop = 0.06; this.label('SMASH', '#5ad8ff'); } break;
        case 'skidStart': if (e.pid === G.me) this.label('SKID', '#ffb000'); break;
        case 'nearMiss': if (mine) { this.label('NEAR', '#5affb0'); for (let i = 0; i < 6; i++) this.tracer(e.x + rand(-1, 1), Y(e) + rand(0.4, 1.4), -e.d + rand(-1, 1), e.x + rand(-1, 1), Y(e) + rand(0.4, 1.4), -e.d + 7, 0x9ff0ff, 0.2); } break;
        case 'launch': if (e.pid === G.me) { this.lift = 2.4; this.punch = 8; this.burst(e.x, Y(e) + 0.2, -e.d, 14, { color: 0xffffff, speed: 3, up: 3, size: 0.2, life: 0.4 }); } break;
        case 'land': case 'hardLand': { const wet = 0xa8c8ff; this.burst(e.x, e.y + 0.1, -e.d, e.type === 'hardLand' ? 50 : 30, { color: wet, speed: 6, up: 6, size: 0.12, life: 0.5, grav: 20 }); if (e.pid === G.me) { this.shake(e.type === 'hardLand' ? 0.7 : 0.35); this.label(e.type === 'hardLand' ? 'HARD LANDING' : 'LANDED', '#a8c8ff'); } break; }
        case 'bonk': if (e.pid === G.me) { this.shake(0.4); this.burst(e.x, e.y + 1.3, -e.d, 20, { color: 0xffd070, speed: 6, up: -2, size: 0.12, life: 0.4 }); } break;
        case 'shot': { const fr = e.from || { x: e.x, d: e.d - 20, y: Y(e) + 1.2 }; const n = e.attack === 'strafe' ? 10 : e.attack === 'spray' ? 8 : 4;
          for (let i = 0; i < n; i++) this.tracer(fr.x, fr.y, -fr.d, e.x + rand(-1.5, 1.5), Y(e) + rand(0, 0.6), -e.d + rand(-3, 3), e.attack === 'shock' ? 0x80c0ff : 0xffd080, 0.1 + i * 0.012);
          this.burst(e.x, Y(e) + 0.2, -e.d, 12, { color: 0xffe0a0, speed: 5, up: 3, size: 0.1, life: 0.3, grav: 18 });
          if (e.attack === 'shock') { this.blob('ring', e.x, Y(e) + 0.2, -e.d, 0x60b0ff, 0.4, 0.5, 6); this.flash(e.x, Y(e) + 2, -e.d, 0x60a0ff, 0.6); }
          if (e.attack === 'spikes') this.burst(e.x, Y(e) + 0.2, -e.d, 16, { color: 0xc0c0c0, speed: 6, up: 2, size: 0.1, life: 0.5 });
          break; }
        case 'hitPlayer': if (e.pid === G.me) { this.red = Math.min(0.8, this.red + 0.35); this.ab = 0.012; this.shake(0.3); this.burst(e.x, e.y + 1, -e.d, 14, { color: 0xffe080, speed: 6, up: 4, size: 0.1, life: 0.3, grav: 18 }); this.label('HIT -' + Math.round(e.dmg), '#ff3050'); } break;
        case 'mgShot': { const p = w.players.find(q => q.pid === e.pid); if (p) { const tx = e.tx + rand(-0.5, 0.5), ty = e.ty, tz = -e.td + rand(-0.5, 0.5); this.tracer(p.x, p.y + 1.6, -p.d, tx, ty, tz, 0xfff0a0, 0.08); this.burst(p.x, p.y + 1.7, -p.d, 2, { color: 0xffe080, speed: 1, up: 1, size: 0.25, life: 0.08, grav: 0 }); if (e.id) this.burst(tx, ty, tz, 4, { color: 0xffd060, speed: 4, up: 2, size: 0.08, life: 0.25, grav: 16 }); } break; }
        case 'policeHit': this.burst(e.x, e.y + 1, -e.d, 6, { color: 0xffd060, speed: 5, up: 3, size: 0.09, life: 0.25, grav: 16 }); break;
        case 'explode': this.explode(e.x, e.y ?? Y(e), -e.d, e.big); if (e.small) this.shake(0.1); break;
        case 'policeDown': { if (e.pid === G.me) { this.label(this.downLabel(), '#ffd23f'); if (!G.net) this.hitstop = Math.max(this.hitstop, 0.12); this.punch = Math.max(this.punch, -6); } this.burst(e.x, e.y + 1, -e.d, 30, { color: 0x6a6f78, speed: 10, up: 9, size: 0.25, size1: 0.2, life: 1, grav: 18, drag: 0.95 }); break; }
        case 'chain': if (e.pid === G.me) this.label('CHAIN ★-1', '#ffd23f'); break;
        case 'pedHit': this.burst(e.x, roadAt(e.d).y + 1, -e.d, 18, { color: 0xffffff, speed: 5, up: 6, size: 0.15, life: 0.5 }); if (e.pid === G.me) { this.red = 0.7; this.shake(0.4); this.label('PEDESTRIAN ★+1', '#ff3050'); } break;
        case 'danger': if (mine && e.slow) { this.ab = 0.02; this.punch = Math.max(this.punch, -4); } break; // the HUD banner carries the words
        case 'pickup': { const c = e.kind === 'repair' ? 0x30ff90 : 0x40a0ff; this.burst(e.x, (e.y ?? 0) + 1, -e.d, 36, { color: c, speed: 6, up: 7, size: 0.16, life: 0.6, grav: 8 }); this.blob('ring', e.x, (e.y ?? 0) + 0.2, -e.d, c, 0.45, 1, 6); if (mine) this.punch = Math.max(this.punch, 5); break; }
        case 'skill': { const y = (e.y ?? roadAt(e.d).y);
          if (e.id === 'dash') { this.burst(e.x, y + 0.6, -e.d, 30, { color: 0x9ff0ff, speed: 3, up: 1, size: 0.3, size1: 0.05, life: 0.35, grav: 0, vz: 10 }); if (mine) { this.punch = 10; this.shake(0.2); } }
          else if (e.id === 'repair') { this.burst(e.x, y + 1, -e.d, 40, { color: 0x30ff90, speed: 3, up: 6, size: 0.2, life: 0.9, grav: -2 }); this.blob('ring', e.x, y + 0.2, -e.d, 0x30ff90, 0.6, 1, 5); }
          else if (e.id === 'shield') this.blob('sphere', e.x, y + 0.8, -e.d, 0x5ad8ff, 0.5, 1, 3.5);
          else if (e.id === 'bullet') { if (mine) { this.ab = 0.03; this.punch = -8; } this.blob('ring', e.x, y + 0.3, -e.d, 0xd0b0ff, 0.7, 1, 14); }
          else if (e.id === 'magnet') this.blob('ring', e.x, y + 0.4, -e.d, 0x40a0ff, 0.8, 20, 1);
          else if (e.id === 'shock') { this.blob('ring', e.x, y + 0.3, -e.d, 0x80c0ff, 0.5, 1, 16); this.blob('sphere', e.x, y + 1, -e.d, 0x6090ff, 0.25, 1, 6); this.flash(e.x, y + 2, -e.d, 0x6090ff, 0.9); if (mine) this.shake(0.5); }
          break; }
        case 'shieldBlock': this.blob('sphere', e.x, (e.y ?? 0) + 0.8, -e.d, 0x5ad8ff, 0.35, 2.2, 3.2); this.burst(e.x, (e.y ?? 0) + 1, -e.d, 24, { color: 0x9fe8ff, speed: 8, up: 4, size: 0.12, life: 0.35, grav: 10 }); if (mine) { this.shake(0.25); this.label('SHIELD', '#5ad8ff'); } break;
        case 'blockHit': if (mine) { this.shake(e.smash ? 0.4 : 0.8); this.red = Math.max(this.red, e.smash ? 0 : 0.6); if (!G.net) this.hitstop = Math.max(this.hitstop, 0.1); } break;
        case 'tacticHit': if (mine) this.shake(0.4); break;
        case 'bossIn': this.shake(0.3); break;
        case 'bossPhase': this.shake(0.6); this.flash(e.x, (e.y ?? 6), -e.d, 0xff4020, 1.2); break;
        case 'bossDown': { const y = e.y ?? roadAt(e.d).y; this.explode(e.x, y, -e.d, true); for (let i = 1; i <= 3; i++) this.explode(e.x + rand(-4, 4), y + rand(-1, 2), -e.d + rand(-6, 6), true); this.blob('ring', e.x, roadAt(e.d).y + 0.2, -e.d, 0xffd23f, 1.2, 2, 40); this.flash(e.x, y, -e.d, 0xffd060, 2.5); this.shake(1.2); if (!G.net) this.hitstop = Math.max(this.hitstop, 0.25); this.punch = 16; break; }
        case 'nitro': case 'fullthrottle': if (mine) { this.punch = 14; this.shake(0.25); } break;
        case 'burn': if (mine) { this.punch = 9; const p = me; if (p) this.burst(p.x, p.y + 0.5, -p.d + 2.5, 20, { color: 0xff7020, speed: 2, up: 2, size: 0.35, size1: 0.05, life: 0.4, vz: 18, grav: 0 }); } break;
        case 'jet': this.burst(e.x, roadAt(e.d).y + 0.2, -e.d, 50, { color: 0x60b0ff, speed: 7, up: 1, size: 0.4, size1: 0.05, life: 0.5, grav: 0 }); this.blob('ring', e.x, roadAt(e.d).y + 0.1, -e.d, 0x60b0ff, 0.5, 1, 8); this.shake(0.4); break;
        case 'skyhook': { const p = w.players.find(q => q.pid === e.pid); if (p) this.blob('beam', p.x, p.y + 20, -p.d, 0xffd23f, 4, 1, 1, { follow: p, beam: true }); break; }
        case 'rampDeploy': this.blob('ring', e.x, roadAt(e.d).y + 0.1, -e.d, 0x00e5ff, 0.6, 1, 5); break;
        case 'railCharge': { const p = w.players.find(q => q.pid === e.pid); if (p) this.blob('sphere', p.x, p.y + 1.2, -p.d - 2.5, 0x80f0ff, 1, 0.2, 1.2, { follow: p, off: [0, 1.2, -2.5] }); break; }
        case 'rail': { const r = roadAt(e.d + 60); const m = this.blob('beam', r.cx + (e.x - roadAt(e.d).cx), r.y + 1.2, -(e.d + 60), 0x9ff8ff, 0.45, 1, 1); m.scale.set(0.6, 0.6, 120); m.rotation.y = -headingAt(e.d + 60); this.blobs[this.blobs.length - 1].beamW = 0.6; this.shake(0.8); this.flash(e.x, r.y + 2, -e.d - 10, 0x9ff8ff, 1.2); this.label('RAILGUN', '#9ff8ff'); break; }
        case 'emp': this.blob('ring', e.x, roadAt(e.d).y + 0.5, -e.d, 0x80c0ff, 0.6, 1, 30); this.blob('sphere', e.x, roadAt(e.d).y + 1, -e.d, 0x6090ff, 0.3, 1, 12); this.flash(e.x, roadAt(e.d).y + 3, -e.d, 0x6090ff, 1.2); this.label('EMP', '#80c0ff'); break;
        case 'flare': for (let i = 0; i < 8; i++) this.burst(e.x, roadAt(e.d).y + 1.5, -e.d, 6, { color: 0xffa030, speed: 7, up: 9, size: 0.35, size1: 0.1, life: 1.4, grav: 6 }); break;
        case 'shotgun': this.burst(e.x, (e.y ?? 0) + 1, -e.d, 60, { color: 0xffd070, speed: 16, up: 1, size: 0.1, life: 0.25, grav: 0 }); this.shake(0.3); break;
        case 'net': { const r = roadAt(e.td); this.tracer(e.x, roadAt(e.d).y + 1.2, -e.d, e.tx, r.y + 1, -e.td, 0x40e8ff, 0.35); this.blob('ring', e.tx, r.y + 0.3, -e.td, 0x40e8ff, 0.5, 0.5, 3); break; }
        case 'mines': case 'firebomb': if (mine) this.shake(0.1); if (e.type === 'firebomb') { const r = roadAt(e.d); this.burst(e.x, r.y + 0.5, -e.d, 40, { color: 0xff6010, speed: 6, up: 6, size: 0.6, size1: 0.05, life: 0.9, grav: -2 }); this.flash(e.x, r.y + 2, -e.d, 0xff6010, 0.8); } break;
        case 'holo': this.blob('sphere', e.x, roadAt(e.d).y + 0.8, -e.d, 0x40e8ff, 0.3, 0.5, 3); break;
        case 'grapple': { const p = w.players.find(q => q.pid === e.pid); if (p) this.tracer(p.x, p.y + 1, -p.d, e.x, roadAt(e.d).y + 1, -e.d, 0xd0d0d0, 0.4); break; }
        case 'carjack': this.blob('sphere', e.x, roadAt(e.d).y + 1, -e.d, 0xffffff, 0.25, 0.5, 4); this.label('CARJACK', '#ffffff'); break;
        case 'rewind': this.ab = 0.03; this.desat = 1; this.label('REWIND', '#c0a0ff'); break;
        case 'clearAhead': this.burst(e.x, (e.y ?? roadAt(e.d).y) + 1, -e.d, 24, { color: 0xffb060, speed: 8, up: 6, size: 0.2, life: 0.5 }); this.flash(e.x, (e.y ?? 0) + 2, -e.d, 0xffa040, 0.5); break;
        case 'fever': if (mine) this.label('FEVER', '#ff2bd6'); break;
        case 'fakecall': this.label('FAKE CALL', '#ffd23f'); break;
        case 'scrape': this.burst(e.x, (e.y ?? 0) + 0.5, -e.d, 30, { color: 0xffc060, speed: 9, up: 3, size: 0.08, life: 0.35, grav: 14 }); if (mine) { this.shake(0.35); this.red = Math.max(this.red, 0.25); this.label('SCRAPE', '#ffb060'); } break;
        case 'combo': { const y = (e.y ?? roadAt(e.d).y) + 1; this.flash(e.x, y + 1, -e.d, 0xff2bd6, 2.2); this.burst(e.x, y, -e.d, 70, { color: 0xffd23f, speed: 14, up: 6, size: 0.18, life: 0.6, grav: 6 }); this.blob('ring', e.x, y - 0.8, -e.d, 0xff2bd6, 0.7, 1, 24); if (mine) { this.shake(0.5); this.punch = 12; if (!G.net) this.hitstop = Math.max(this.hitstop, 0.1); } break; }
        case 'lost': if (mine) this.label('LOST ×1', '#5affb0'); break;
      }
    }
  },
  downCount: 0, downT: 0,
  downLabel() { const now = this.G.time; this.downCount = now - this.downT < 3 ? this.downCount + 1 : 1; this.downT = now; return this.downCount > 1 ? 'WRECKED ×' + this.downCount : 'WRECKED'; },
  frame(G, dt) {
    const w = G.world; const ts = w ? (w.timeScale || 1) : 1, sdt = dt * ts;
    // hitstop: freeze sim for a few frames (single-player only)
    if (this.hitstop > 0) { this.hitstop -= dt; G.paused = this.hitstop > 0 && !G.net; } else if (G.paused && !G.menuPause) G.paused = false;
    // continuous emitters: tyre smoke while skidding, nitro flames, jet hover flame, fire traps
    if (w) {
      for (const p of w.players) {
        if (p.skid > 0 && !p.air) { this.burst(p.x + rand(-0.8, 0.8), p.y + 0.3, -p.d + 2, 1, { smoke: true, color: 0x9a9aa4, speed: 1, up: 1.5, size: 0.8, size1: 3, life: 1.2, alpha: 0.35, grav: -0.8, drag: 0.7 }); this.skidMark(p.x - 0.8, p.y, p.d, -p.yaw); this.skidMark(p.x + 0.8, p.y, p.d, -p.yaw); }
        if (p.boostT > 0 || (p.fx && p.fx.smash > 0)) for (const s of [-0.5, 0.5]) this.emit(this.add, { x: p.x + s, y: p.y + 0.45, z: -p.d + 2.4, vx: rand(-0.3, 0.3), vy: rand(0, 0.4), vz: 14 + rand(0, 4), s: 0.5, s1: 0.05, r: 0.4, g: 0.7, b: 1, a: 1, life: 0.18, drag: 1, grav: 0 });
        if (p.air && p.hover > 0) this.emit(this.add, { x: p.x + rand(-0.6, 0.6), y: p.y, z: -p.d + rand(-1, 1), vx: 0, vy: -10, vz: 0, s: 0.4, s1: 0.05, r: 1, g: 0.8, b: 0.3, a: 1, life: 0.2, drag: 1, grav: 0 });
      }
      for (const t of w.traps) if (t.kind === 'fire' && Math.random() < 0.8) this.emit(this.add, { x: t.x + rand(-t.hx, t.hx), y: roadAt(t.d).y + 0.2, z: -t.d + rand(-t.hd, t.hd), vx: 0, vy: rand(2, 5), vz: 0, s: 0.7, s1: 0.1, r: 1, g: rand(0.3, 0.6), b: 0.1, a: 1, life: 0.6, drag: 1, grav: -1 });
      for (const c of w.traffic) if (c.skid > 0 && Math.random() < 0.3) this.emit(this.smoke, { x: c.x, y: c.y + 0.3, z: -c.d + 2, vx: rand(-0.5, 0.5), vy: 1, vz: 0, s: 0.8, s1: 2.5, r: 0.6, g: 0.6, b: 0.64, a: 0.3, life: 1, drag: 0.7, grav: -0.6 });
      for (const u of w.police) if (u.state === 'wreck') { if (Math.random() < 0.6) this.emit(this.add, { x: u.x + rand(-1, 1), y: u.y + 1, z: -u.d, vx: 0, vy: 3, vz: 0, s: 0.8, s1: 0.1, r: 1, g: 0.45, b: 0.1, a: 1, life: 0.5, grav: -2 }); if (Math.random() < 0.4) this.emit(this.smoke, { x: u.x, y: u.y + 1.5, z: -u.d, vx: 0, vy: 2.5, vz: 0, s: 1, s1: 3.5, r: 0.1, g: 0.1, b: 0.12, a: 0.6, life: 1.6, grav: -1, drag: 0.8 }); }
      for (const b of w.bullets) if (b.kind === 'missile' && !b.dead) this.emit(this.smoke, { x: b.x, y: b.y, z: -b.d, vx: 0, vy: 0.3, vz: 0, s: 0.4, s1: 1.6, r: 0.7, g: 0.7, b: 0.72, a: 0.5, life: 0.8, grav: 0, drag: 0.8 });
    }
    // particles
    for (const pl of [this.add, this.smoke]) {
      const { P, pos, size, col } = pl;
      for (let i = 0; i < P.length; i++) {
        const p = P[i]; if (p.life <= 0) { size[i] = 0; continue; }
        p.life -= sdt; const k = Math.max(0, p.life / p.max); const dr = Math.pow(p.drag, sdt * 60);
        p.vx *= dr; p.vz *= dr; p.vy = p.vy * dr - p.grav * sdt; p.x += p.vx * sdt; p.y += p.vy * sdt; p.z += p.vz * sdt;
        pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z; size[i] = p.s1 + (p.s - p.s1) * k; col[i * 4] = p.r; col[i * 4 + 1] = p.g; col[i * 4 + 2] = p.b; col[i * 4 + 3] = p.a * Math.min(1, k * 2);
      }
      pl.g.attributes.position.needsUpdate = pl.g.attributes.size.needsUpdate = pl.g.attributes.col.needsUpdate = true;
      pl.pts.material.uniforms.scale.value = innerHeight * 0.9;
    }
    // tracers
    for (let i = 0; i < this.trN; i++) { const t = this.tr[i]; const o = i * 6; if (t.life > 0) { t.life -= dt; const k = Math.max(0, t.life / t.max); this.trPos.set([t.x0 + (t.x1 - t.x0) * (1 - k) * 0.6, t.y0 + (t.y1 - t.y0) * (1 - k) * 0.6, t.z0 + (t.z1 - t.z0) * (1 - k) * 0.6, t.x1, t.y1, t.z1], o); this.trCol.set([t.c[0] * k, t.c[1] * k, t.c[2] * k, t.c[0], t.c[1], t.c[2]], o); } else { this.trPos.fill(0, o, o + 6); } }
    this.tracers.geometry.attributes.position.needsUpdate = this.tracers.geometry.attributes.color.needsUpdate = true;
    // blobs
    { const H = this.G.scene.renderer.domElement.height || 800; this.add.pts.material.uniforms.maxPt.value = this.smoke.pts.material.uniforms.maxPt.value = Math.max(24, H * 0.16); }
    this.blobs = this.blobs.filter(b => { b.life -= dt; const k = 1 - Math.max(0, b.life / b.max); if (b.follow) { const p = b.follow; if (b.beam) { b.m.position.set(p.x, p.y + 20, -p.d); b.m.rotation.x = Math.PI / 2; b.m.scale.set(0.15, 0.15, 40); } else b.m.position.set(p.x + b.off[0], p.y + b.off[1], -p.d + b.off[2]); }
      if (!b.beam && !b.beamW) b.m.scale.setScalar(b.s0 + (b.s1 - b.s0) * (1 - Math.pow(1 - k, 3))); if (b.beamW) b.m.scale.set(b.beamW * (1 - k), b.beamW * (1 - k), 120);
      b.m.material.opacity = 1 - k; if (b.life <= 0) { this.G.scene.scene.remove(b.m); b.m.material.dispose(); return false; } return true; });
    for (const f of this.flashes) { f.t -= dt; f.l.intensity = f.t > 0 ? f.k * (f.t / 0.35) : 0; }
    // camera juice + grade
    const me = w && w.players.find(p => p.pid === G.me); const cam = G.scene.cam;
    const boosting = me && (me.boostT > 0 || (me.fx && me.fx.smash > 0));
    this.punch *= Math.pow(0.05, dt); cam.fovAdd += ((boosting ? 12 : 0) + this.punch - cam.fovAdd) * Math.min(1, dt * 5);
    this.lift *= Math.pow(0.3, dt); cam.lift = this.lift + (me && me.air ? Math.min(4, (me.y - roadAt(me.d).y) * 0.4) : 0);
    cam.roll = me && me.skid > 0 ? Math.sin(G.time * 9) * 0.03 : 0;
    const slow = w && w.timeScale < 1; this.desat += ((slow ? 0.85 : 0) - this.desat) * Math.min(1, dt * 8);
    this.red = Math.max(me && me.hp < 25 ? 0.25 + Math.sin(G.time * 6) * 0.1 : 0, this.red - dt * 1.4); this.ab = Math.max(slow ? 0.004 : 0, this.ab - dt * 0.05);
    const gr = G.scene.grade.uniforms; gr.desat.value = this.desat; gr.red.value = this.red; gr.ab.value = this.ab; gr.vig.value = slow ? 0.9 : 0.35;
    const fever = me && me.fever > 0; this.tint.set(fever ? 0.05 + Math.sin(G.time * 8) * 0.03 : 0, 0, fever ? 0.06 : 0); gr.tint.value.copy(this.tint);
    // speed lines
    this.speedLines.material.opacity += (((boosting || fever) ? 0.6 : 0) - this.speedLines.material.opacity) * Math.min(1, dt * 6);
    if (this.speedLines.material.opacity > 0.01) { for (let i = 0; i < this.slN; i++) { const o = i * 6; this.slPos[o + 2] += dt * 40; this.slPos[o + 5] += dt * 40; if (this.slPos[o + 2] > -1) this.resetLine(i); } this.speedLines.geometry.attributes.position.needsUpdate = true; }
  },
};
