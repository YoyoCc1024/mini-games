// 山「活著」的樣子：岩脈、碎石、鳥、飄著的灰。全是看得到的提示，關掉聲音也讀得懂
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { CFG, rng, clamp, lerp, smooth, cross, norm, add } from '../config.js';
import { SW, lit, packet } from './sweep.js';
import { occl, SWELL } from './geo.js';
const UP = [0, 1, 0], v = new THREE.Vector3(), O = new THREE.Object3D(), rim = (f, p) => f.e.some(e => (p[0] - e[0]) * e[7] + (p[1] - e[1]) * e[8] + (p[2] - e[2]) * e[9] > -.36); // 離這一面的邊緣很近：那裡的石頭磨圓了，要重新貼上去

/* 岩脈：裂在每塊大石頭的面上。平常是黑縫，山要動時由下往上亮 */
export const HEAR = { hp: { value: new THREE.Vector3(0, -99, 0) }, hk: { value: 0 }, hr: { value: 6 }, hb: { value: 0 } }; // 心石在哪裡、多亮、光傳多遠、心跳
export class Veins {
  constructor(scene, map, touch, more = 1, sick = false) {
    const r = rng(404), core = { w: [], p: [], e: [], y: [], s: [], b: [], i: [] }, halo = { w: [], p: [], e: [], y: [], s: [], b: [], i: [] }, sp = map.space;
    const strip = (pts0, n, w, seed, glow, f) => { const pts = pts0.map(([p, k]) => [rim(f, p) ? add(p, n, -touch(p, n)) : p, k]); const q = pts[pts.length >> 1][0], sh = occl(sp, [q[0] + n[0] * .05, q[1] + n[1] * .05, q[2] + n[2] * .05], n);
      for (const [B, W0, off] of glow ? [[core, 0, .011], [halo, .1, .02]] : [[core, 0, .011]]) {
        const P = B === halo ? pts.filter((_, i) => i % 3 === 0 || i === pts.length - 1) : pts, q0 = B.p.length / 3; P.forEach(([p, k], i) => {
          const a = P[Math.max(0, i - 1)][0], c = P[Math.min(P.length - 1, i + 1)][0], s = norm(cross(n, norm([c[0] - a[0], c[1] - a[1], c[2] - a[2]]))), W = W0 ? W0 * Math.min(1, k + .3) : k * w; for (const e of [-1, 1]) { B.p.push(p[0] + s[0] * W * e + n[0] * off, p[1] + s[1] * W * e + n[1] * off, p[2] + s[2] * W * e + n[2] * off); B.w.push(...(f.wall ? n : [0, 0, 0])); B.e.push(e); B.y.push(p[1]); B.s.push(seed); B.b.push(sh); }
          if (i) { const q = q0 + i * 2; B.i.push(q - 2, q - 1, q, q, q - 1, q + 1); }
        });
      }
    };
    for (const k of map.rocks) { if (k.tag === 'gate' || k.tag === 'ground' || k.mover && map.holds) continue; for (const f of k.f) {
      if (f.area < 2.5 || f.n[1] > .8) continue; f.wall = k.tag === 'wall'; if (f.wall && f.n[2] < .8) continue; const n = f.n, t = norm(cross(Math.abs(n[1]) > .95 ? [1, 0, 0] : [0, 1, 0], n)), u = cross(n, t), inn = p => f.e.every(e => (p[0] - e[0]) * e[7] + (p[1] - e[1]) * e[8] + (p[2] - e[2]) * e[9] < -.03) && !sp.solid(p[0] + n[0] * .03, p[1] + n[1] * .03, p[2] + n[2] * .03, 0, k), m = f.wall ? Math.round(f.area / 4.5) : Math.min(5, Math.max(1, Math.round(f.area / 11))) * more;
      for (let q = 0; q < m; q++) {
        const a = 1 + Math.floor(r() * (f.v.length - 2)), g = Math.sqrt(r()), h = r(), p0 = [0, 1, 2].map(c => f.v[0][c] * (1 - g) + f.v[a][c] * g * (1 - h) + f.v[a + 1][c] * g * h); if (!inn(p0)) continue; const seed = r(), half = d => { const out = []; let p = p0, w = (r() - .5) * .9; for (let i = 0; i < 60; i++) { w = clamp(w + (r() - .5) * .8, -1.1, 1.1); w *= .93; const s = .1 + r() * .17; p = add(add(p, u, d * s * Math.cos(w)), t, s * Math.sin(w)); if (!inn(p)) break; out.push([p, .4 + r() * r() * 1.3]); } return out; };
        const up = half(1), dn = half(-1), pts = [...dn.reverse(), [p0, 1], ...up]; if (pts.length < 5) continue; pts[0][1] = pts.at(-1)[1] = 0; strip(pts, n, .013, seed, 1, f);
        for (let i = 3; i < pts.length - 3; i++) if (r() < .13) { let p = pts[i][0], w = (r() < .5 ? 1 : -1) * (1 + r() * .6), b = [[p, .7]]; const c = 4 + Math.floor(r() * 8); for (let j = 0; j < c; j++) { w += (r() - .5) * .7; const s = .08 + r() * .12; p = add(add(p, u, s * Math.cos(w)), t, s * Math.sin(w)); if (!inn(p)) break; b.push([p, .7 * (1 - (j + 1) / (c + .5))]); } if (b.length > 2) strip(b, n, .0095, seed, 0, f); }
      }
    } }
    const u = this.u = { front: { value: -99 }, amp: { value: 0 }, t: { value: 0 }, mode: { value: 0 }, vtop: { value: 200 }, hint: { value: 0 }, fogC: { value: scene.fog.color }, ruA: SW.ruA, ruP: SW.ruP, wv: SW.wv, ...HEAR, hw: SWELL.hw, hp2: SWELL.hp2 };
    const mk = (B, frag, o) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('wn', new THREE.Float32BufferAttribute(B.w, 3)); g.setAttribute('e', new THREE.Float32BufferAttribute(B.e, 1)); g.setAttribute('wy', new THREE.Float32BufferAttribute(B.y, 1)); g.setAttribute('sd', new THREE.Float32BufferAttribute(B.s, 1)); g.setAttribute('bk', new THREE.Float32BufferAttribute(B.b, 1)); g.setIndex(B.i);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide, vertexShader: 'attribute vec3 wn;uniform vec3 hp;uniform float hw,hp2;attribute float e,wy,sd,bk;varying float vE,vY,vS,vD,vB;varying vec3 vP;void main(){vec3 P=position;float sd2=distance(P,hp);P+=wn*exp(-sd2*sd2/7.)*hw*smoothstep(.7,1.9,distance(P,cameraPosition))*(.42+.07*hp2);vP=(modelMatrix*vec4(P,1.)).xyz;vE=e;vB=bk;vY=wy;vS=sd;vec4 q=modelViewMatrix*vec4(P,1.);vD=-q.z;gl_Position=projectionMatrix*q;}', fragmentShader: `varying vec3 vP;uniform vec3 hp;uniform float hk,hr,hb;varying float vE,vY,vS,vD,vB;uniform float front,amp,t,mode,vtop,hint,ruA,ruP,wv;
float glow0(){ if(mode>.5){ float e=vY-vtop-vS*2.; return amp*vB*(smoothstep(0.,5.,e)*(.86+.14*sin(t*1.9-vY*.35))+smoothstep(5.,0.,abs(e-2.))*.7*step(.05,amp)); } float d=front+vS*3.-vY; float a=smoothstep(0.,5.,d); float edge=smoothstep(5.,0.,abs(d-2.))*.7; float pulse=.86+.14*sin(t*1.9+vS*6.+vY*.35); return amp*(a*pulse+edge*step(.05,amp)); }
float glow(){ float n=hint*smoothstep(11.,2.5,vD)*(.3+.07*sin(t*2.6+vS*6.+vY*.6)); if(mode>.5)n*=vB; float r=pow(.5+.5*sin((vY-ruP+vS*1.5)*.9),4.)*ruA*smoothstep(wv,wv-4.,vY)+.8*smoothstep(3.,0.,abs(vY-wv+1.5)); float hd=distance(vP,hp)+vS*1.2; float he=hk*smoothstep(hr,hr*.25,hd)*(.55+.6*exp(-pow(hd-hb*(hr+2.),2.)*.7)); return max(max(glow0()*(1.-ruA*.6),n),he)+r*1.15; }
void main(){${frag}\n#include <colorspace_fragment>\n}`, ...o })); m.frustumCulled = false; scene.add(m); return m; };
    this.core = mk(core, `float g=clamp(glow(),0.,1.3);vec3 dark=mix(vec3(.028,.03,.034),vec3(.16,.17,.185),smoothstep(10.,120.,vD));dark*=min(1.,vB*1.7);vec3 hot=mix(${sick ? 'vec3(.05,.09,.1),vec3(.42,.62,.62)' : 'vec3(.3,.035,.008),vec3(.95,.3,.07)'},clamp(g*1.1-abs(vE)*.55,0.,1.));gl_FragColor=vec4(mix(dark,hot,clamp(g,0.,1.)),1.);`, {});
    this.halo = mk(halo, `float g=clamp(glow(),0.,1.3);float k=1.-abs(vE);gl_FragColor=vec4(${sick ? 'vec3(.1,.17,.18)' : 'vec3(.5,.11,.025)'}*g*k*k*k*(.3+.3*ruA),1.);`, { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.halo.visible = false; this.lamp = new THREE.PointLight(0xff8b52, 0, 3.2, 1.5); scene.add(this.lamp);
  }
  update(dt, M, me) {
    const u = this.u; u.t.value += dt; u.front.value = M.front; u.amp.value = M.vein; u.mode.value = 0; u.hint.value = M.hint; this.halo.visible = M.vein > .01 || M.hint > .01 || HEAR.hk.value > .01; const c = me.mode === 'climb', g = Math.max(M.vein * smooth((M.front - me.y) / 5), M.hint * .22);
    this.lamp.position.set(me.x - (c ? me.N[0] * .3 : 0), me.y - .1, me.z - (c ? me.N[2] * .3 : 0)); this.lamp.intensity = g * (1 - .55 * SW.swA.value) * (c ? .26 : .1) + SW.ruA.value * packet(me.y - .1, SW.ruP.value) * (SW.wv.value > me.y ? 1 : 0) * (c ? .34 : .18); // 裂縫的光往上竄過手邊
  }
}

/* 碎石：平常躺在岩架上。山往下墜得比它們快時會離開岩架，被接住時落下、彈幾下 */
export class Pebbles {
  constructor(scene, map, touch) {
    const r = rng(31), a = this.a = [], sp = map.space, put = (x, y, z, s) => { const h = sp.ray(x, y + .3, z, 0, -1, 0, .7); if (!h || h.inside || h.n[1] < .6 || h.r.mover) return; const Y = rim(h.f, [x, h.y, z]) ? h.y - touch([x, h.y, z], UP) : h.y; a.push({ x, y: Y + s * .4, z, s, r: [r() * 6, r() * 6, r() * 6], k: r(), vy: 0, dy: 0, dx: 0, dz: 0, on: false, still: true }); };
    for (const k of map.rocks) if (!k.mover) for (const f of k.f) { if (f.n[1] < .72) continue; const m = k.tag === 'ground' ? 150 : Math.min(60, Math.round(f.area * 3.4)); for (let i = 0; i < m; i++) { const q = 1 + Math.floor(r() * (f.v.length - 2)), g = Math.sqrt(r()), h = r(), p = [0, 1, 2].map(c => f.v[0][c] * (1 - g) + f.v[q][c] * g * (1 - h) + f.v[q + 1][c] * g * h); if (k.tag === 'ground' && Math.hypot(p[0], p[2] - 6) > 17) continue; if (sp.solid(p[0], p[1] + .08, p[2])) continue; put(p[0], p[1], p[2], .025 + r() * r() * .12); } }
    for (const h of map.holds) if (h.kind === 'solid') for (const q of [-.36, -.06, .07, .37]) { const u = clamp(q + (r() - .5) * .08, -h.hw + .03, h.hw - .03), c = h.dep * (.45 + r() * .4), s = .016 + r() * .016; a.push({ x: h.x + h.t[0] * u + h.n[0] * c, y: h.y + h.t[1] * u + h.n[1] * c + s * .4, z: h.z + h.t[2] * u + h.n[2] * c, s, r: [r() * 6, r() * 6, r() * 6], k: r(), vy: 0, dy: 0, dx: 0, dz: 0, on: false, still: true, near: 1 }); }
    const m = this.m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(.62, 0), lit(new THREE.MeshLambertMaterial({ color: 0xa4a8ac })), a.length); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; scene.add(m); a.forEach((_, i) => this.put(i)); this.g = CFG.g;
  }
  put(i) { const p = this.a[i]; O.position.set(p.x + p.dx, p.y + p.dy, p.z + p.dz); O.rotation.set(p.r[0] + p.dy * 2 * (p.k - .5), p.r[1], p.r[2] + p.dy * 1.5); O.scale.setScalar(p.s); O.updateMatrix(); this.m.setMatrixAt(i, O.matrix); }
  update(dt, M, me) {
    const L = M.load, tr = M.tremble; let ch = false; this.tt = (this.tt || 0) + dt; const T0 = this.tt;
    for (let i = 0; i < this.a.length; i++) {
      const p = this.a[i], near = Math.abs(p.y - me.y) < 12 && Math.abs(p.x - me.x) < 14 && Math.abs(p.z - me.z) < 14;
      if (near && !p.on && L < 0) { p.on = true; p.vy = p.k * .5; p.vx = (p.k * 7 % 1 - .5) * .5; p.vz = (p.k * 13 % 1) * .3; } // 山掉得比自由落體快：碎石和人一樣被留在半空
      if (p.on) { // 和人同一條算式：相對於山的加速度 = −(g + 山的加速度)
        const y0 = p.dy; p.vy -= this.g * L * dt; p.dy += p.vy * dt; p.dx += (p.vx || 0) * dt; p.dz += (p.vz || 0) * dt; if (p.vy < 0 && y0 > 0) { const q = clamp(p.dy / y0, 0, 1); p.dx *= q; p.dz *= q; } // 掉回原來躺著的地方，山再往上頂時才會貼著岩石，不會懸在半空
        if (p.dy <= 0) { p.dy = 0; if (p.vy < -1.2) p.vy = -p.vy * (.2 + p.k * .25); else { p.on = false; p.vy = p.vx = p.vz = 0; } }
        ch = true; this.put(i); p.still = false;
      }
      else if (near && tr > .02) { p.dy = Math.max(0, Math.sin(T0 * (17 + p.k * 14) + p.k * 40)) * tr * .016 * (1 - .8 * (M.w || 0)); ch = true; this.put(i); p.still = false; } // 變重時被壓得幾乎跳不起來
      else if (!p.still) { // 滾回原來的位置
        p.dy = 0; const f = Math.exp(-dt * 1.2); p.dx *= f; p.dz *= f; if (Math.abs(p.dx) + Math.abs(p.dz) < .004) { p.dx = p.dz = 0; p.still = true; } ch = true; this.put(i);
      }
    }
    if (ch) this.m.instanceMatrix.needsUpdate = true;
  }
}

/* 鳥：停在附近的岩架上。山要動，牠們最先知道 */
export class Birds {
  constructor(scene, map) {
    this.n = 20; this.r = rng(12); this.perch = [];
    for (const h of map.holds) if ((h.kind === 'solid' || h.kind === 'edge') && h.y > 1.5 && !h.r?.mover) this.perch.push(h);
    const g = new THREE.BoxGeometry(1, 1, 1), m = new THREE.MeshLambertMaterial({ color: 0x24272b }); this.body = new THREE.InstancedMesh(g, m, this.n * 2); this.wing = new THREE.InstancedMesh(g, m, this.n * 2); for (const q of [this.body, this.wing]) { q.frustumCulled = false; q.castShadow = true; scene.add(q); }
    this.b = Array.from({ length: this.n }, (_, i) => ({ s: 'gone', x: 0, y: -50, z: 30, vx: 0, vy: 0, vz: 0, k: this.r(), t: 0, flap: 0, yaw: 0, w: i * .35 })); this.t = 0; this.home = false;
  }
  spot(me) {
    const l = me.look(); let best = null, bs = 1e9;
    for (let i = 0; i < 26; i++) { const h = this.perch[Math.floor(this.r() * this.perch.length)]; if (!h) return null; const u = (this.r() - .5) * 1.6 * h.hw, t = h.t, e = h.kind === 'edge' ? -.26 : h.dep * .6, x = h.x + t[0] * u + h.n[0] * e, z = h.z + t[2] * u + h.n[2] * e, dx = x - me.x, dy = h.y - me.y, dz = z - me.z, d = Math.hypot(dx, dy, dz); if (d < 2.6 || d > 15 || dy < -5) continue; if (this.b.some(b => b.s !== 'gone' && Math.hypot(b.x - x, b.y - h.y) < .4)) continue; const q = Math.abs(d - 5.5) + this.r() * 5 - dy * .35 - (dx * l[0] + dy * l[1] + dz * l[2]) / d * 3; if (q < bs) { bs = q; best = { x, y: h.y + t[1] * u + .06, z }; } }
    return best;
  }
  flee() { for (const b of this.b) if (b.s === 'sit' || b.s === 'come') { b.s = 'wait'; b.t = this.r() * 1.1; } this.away = true; }
  comeBack() { this.away = false; }
  update(dt, M, me, snd) {
    this.t += dt; const scared = this.away; let took = 0;
    this.b.forEach((b, i) => {
      if (b.s === 'gone') { b.w -= dt; if (!scared && b.w <= 0 && M.wind > .9) { const p = this.spot(me); if (p) { b.to = p; b.s = 'come'; b.x = p.x + (this.r() - .5) * 26; b.y = p.y + 9 + this.r() * 12; b.z = 26 + this.r() * 16; b.t = 0; b.dur = 3 + this.r() * 2.4; b.fx = b.x; b.fy = b.y; b.fz = b.z; } b.w = .6 + this.r() * 3; } }
      else if (b.s === 'come') { b.t += dt; const q = smooth(b.t / b.dur), e = Math.sin(q * Math.PI) * 1.6; const nx = lerp(b.fx, b.to.x, q), ny = lerp(b.fy, b.to.y, q) + e, nz = lerp(b.fz, b.to.z, q); b.yaw = Math.atan2(nx - b.x, nz - b.z); b.x = nx; b.y = ny; b.z = nz; b.flap += dt * (q > .8 ? 34 : 19); if (b.t >= b.dur) { b.s = 'sit'; b.t = 3 + this.r() * 9; b.yaw = (this.r() - .5) * 2.6; } }
      else if (b.s === 'sit') { b.t -= dt; if (b.t < 0) { b.t = 2 + this.r() * 7; b.yaw += (this.r() - .5) * 1.8; b.hop = .2; } if (b.hop > 0) b.hop -= dt; const d = Math.hypot(b.x - me.x, b.y - me.y, b.z - me.z); if (d < 1.7 || b.y < me.y - 9 || d > 21) { b.s = 'wait'; b.t = 0; b.solo = true; } if (M.tremble > .1 && !scared) b.hop = .1; }
      else if (b.s === 'wait') { b.t -= dt; if (b.t <= 0) { b.s = 'fly'; b.t = 0; b.vx = (this.r() - .5) * 5 + Math.sign(b.x - me.x) * 1.5; b.vy = 2.6 + this.r() * 2.2; b.vz = 3 + this.r() * 3; took++; if (snd) snd.bird(b, me, scared); } }
      else if (b.s === 'fly') { b.t += dt; b.vz += 5 * dt; b.vy += (b.t < .8 ? 3 : -.6) * dt; b.vx *= 1 + .3 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.yaw = Math.atan2(b.vx, b.vz); b.flap += dt * 27; if (b.t > 7) { b.s = 'gone'; b.w = b.solo && !scared ? 1 + this.r() * 3 : this.r() * 4; b.solo = false; } }
      const fly = b.s === 'come' || b.s === 'fly', s = 1.25; v.set(b.x, b.y + (b.hop > 0 ? .05 * Math.sin(b.hop * 15.7) : 0), b.z); const yaw = b.yaw, sn = Math.sin(yaw), cs = Math.cos(yaw), vis = b.s === 'gone' ? 0 : 1, bob = fly ? Math.sin(b.flap) * .03 : 0;
      O.rotation.set(fly ? .15 : -.35, yaw, 0, 'YXZ'); O.position.set(v.x, v.y + .05 + bob, v.z); O.scale.set(.085 * s * vis, .08 * s * vis, .2 * s * vis); O.updateMatrix(); this.body.setMatrixAt(i * 2, O.matrix);
      O.position.set(v.x + sn * .13 * s, v.y + (fly ? .08 : .13) * s + bob, v.z + cs * .13 * s); O.scale.set(.05 * s * vis, .055 * s * vis, .09 * s * vis); O.updateMatrix(); this.body.setMatrixAt(i * 2 + 1, O.matrix);
      for (const q of [-1, 1]) { const a = fly ? Math.sin(b.flap) * .95 : -1.35, w = fly ? .3 : .15; O.rotation.set(0, yaw, q * a * (fly ? 1 : -1) * -1, 'YXZ'); const ox = q * (Math.cos(a) * w * .5 + .035) * s, oy = Math.sin(a) * w * .5 * s * (fly ? 1 : .4); O.position.set(v.x + cs * ox, v.y + .07 + oy + bob, v.z - sn * ox); O.scale.set(w * s * vis, .014 * s * vis, .13 * s * vis); O.updateMatrix(); this.wing.setMatrixAt(i * 2 + (q > 0 ? 1 : 0), O.matrix); }
    });
    this.body.instanceMatrix.needsUpdate = this.wing.instanceMatrix.needsUpdate = true;
  }
}

/* 空氣裡飄著的灰：平常被風帶著走，風一停就整片停在半空。失重時慢慢往上浮，變重時往下沉 */
export class Motes {
  constructor(scene) {
    const n = this.n = 220, r = rng(77); this.B = [16, 10, 16]; this.a = Array.from({ length: n }, () => ({ x: r() * 16, y: r() * 10, z: r() * 16, k: r(), s: .011 + r() * r() * .026 })); this.up = 0; this.t = 0;
    const m = this.m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xb4bac0 }), n); m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m);
  }
  update(dt, M, eye) {
    this.t += dt; const w = M.wind, want = M.load < .85 ? (1 - M.load) * 2.6 : M.load > 1.1 ? -(M.load - 1) * 1.6 : 0; this.up = lerp(this.up, want, 1 - Math.exp(-4 * dt)); const [bx, by, bz] = this.B, wrap = (v, c, b) => { const q = (v - c + b / 2) % b; return c - b / 2 + (q < 0 ? q + b : q); };
    this.a.forEach((p, i) => {
      const g = .75 + .5 * Math.sin(this.t * .5 + p.k * 6.3); p.x += (w * (2.1 + p.k) * g + .015) * dt; p.y += (w * -.22 + this.up * (.6 + p.k * .8) + Math.sin(this.t * .8 + p.k * 20) * .012) * dt; p.z += w * .5 * Math.sin(this.t * .7 + p.k * 9) * dt;
      p.x = wrap(p.x, eye.x, bx); p.y = wrap(p.y, eye.y, by); p.z = wrap(p.z, eye.z, bz); O.position.set(p.x, p.y, p.z); O.rotation.set(p.k * 6, p.k * 17 + this.t * w * .6, 0); const d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z); O.scale.setScalar(p.s * clamp((d - .5) * 1.4, 0, 1) * clamp((7.8 - d) * 1.2, 0, 1)); O.updateMatrix(); this.m.setMatrixAt(i, O.matrix);
    }); this.m.instanceMatrix.needsUpdate = true;
  }
}
