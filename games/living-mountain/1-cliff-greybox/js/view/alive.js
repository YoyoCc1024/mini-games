// 山「活著」的樣子：岩脈、碎石、垂根、鳥。全是看得到的提示，關掉聲音也讀得懂
import * as THREE from '../../vendor/three-0.187.0.min.js';
import { N, T, rng, clamp, lerp, smooth } from '../config.js';
import { bend, bendDir, bendYaw } from './bend.js';
import { rockMaterial } from './geo.js';
import { SW, lit, packet } from './sweep.js';
const v = new THREE.Vector3(), v2 = new THREE.Vector3(), O = new THREE.Object3D();

/* 岩脈：沿著柱子之間的縫裂開的細線。平常是黑縫，山要動時由下往上亮 */
export class Veins {
  constructor(scene, wall) {
    const r = rng(404), core = { p: [], e: [], y: [], s: [], b: [], i: [] }, halo = { p: [], e: [], y: [], s: [], b: [], i: [] }, sp = wall.space0 || wall.space, hole = (x, y) => (wall.gaps || []).some(q => q.S.some(s => x > s.x0 - .02 && x < s.x1 + .02 && y > q.y0 - .02 && y < s.y1 + .02));
    const face = (x, y) => { const h = sp.ray(x, y, 9, 0, 0, -1, 22); return h && !h.inside ? [9 - h.t, h.b.tag] : null; };
    let bank = 0; const strip = (pts, w, seed, glow = 1) => {
      // 光暈用抽稀過的中線，轉折處才不會打結
      const soft = [pts[0]]; for (let i = 1; i < pts.length - 1; i++) { const l = soft.at(-1), q = pts[i]; if (Math.hypot(q[0] - l[0], q[1] - l[1]) > .55) soft.push([(pts[i - 1][0] + q[0] + pts[i + 1][0]) / 3, q[1], q[2], 1]); } soft.push(pts.at(-1));
      for (const [B, P, k, off] of [[core, pts, 0, .010], [halo, soft, .085, .018]]) {
        if (B === halo && !glow) continue;
        const q0 = B.p.length / 3, H = P.map(q => hole(q[0], q[1])); P.forEach(([x, y, z, ww], i) => {
          if (H[i]) { const o = H[i - 1] === false ? P[i - 1] : H[i + 1] === false ? P[i + 1] : null; if (o) { let p = o[0], q = o[1]; for (let k = .5; k > .01; k /= 2) { const u = p + (x - p) * .5, t = q + (y - q) * .5; if (hole(u, t)) { x = u; y = t; } else { p = u; q = t; } } } } // 岩脈在缺口的邊緣就斷掉，不會懸在半空
          const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1, W = ww === 0 ? 0 : k || ww * w;
          for (const sd of [-1, 1]) { bend(x - dy / l * W * sd, y + dx / l * W * sd, z + off, v); B.p.push(v.x, v.y, v.z); B.e.push(sd); B.y.push(y); B.s.push(seed); B.b.push(bank); } if (i && !(H[i] && H[i - 1])) { const q = q0 + i * 2; B.i.push(q - 2, q - 1, q + 1, q - 2, q + 1, q); } });
      }
    };
    for (const s of wall.seams) {
      bank = s.bank ? 1 : wall.channel ? .6 * clamp(1 - Math.max(wall.channel.x0 - s.x, s.x - wall.channel.x1, 0) / 9, 0, 1) : 0; // 越靠近水道，大瀑布來之前越亮
      let x = s.x + .1, pts = [], seed = r();
      const flush = () => { if (pts.length > 2) strip(pts, .0125, seed); pts = []; };
      for (let y = s.y0; y < s.y1; y += .11 + r() * .2) {
        x = lerp(x + (r() - .5) * .2, s.x + .1, .09); const f = face(x, y); if (!f || (f[1] !== 'mass' && f[1] !== 'channel')) { flush(); continue; } if (pts.length && Math.abs(pts.at(-1)[2] - f[0]) > .02) flush();
        pts.push([x, y, f[0], .35 + r() * r() * 1.3]);
        if (r() < .15) { let bx = x, by = y, a = (r() < .5 ? 0 : Math.PI) + (r() - .3) * 1.3, b = [[x, y, f[0], .7]]; const n = 4 + Math.floor(r() * 8); for (let i = 0; i < n; i++) { a += (r() - .5) * 1.1; bx += Math.cos(a) * (.08 + r() * .13); by += Math.sin(a) * (.07 + r() * .12); const g = face(bx, by); if (!g || Math.abs(g[0] - f[0]) > .02) break; b.push([bx, by, g[0], .7 * (1 - (i + 1) / (n + .5))]); } if (b.length > 2) strip(b, .0095, seed, 0); }
      }
      flush();
    }
    const u = this.u = { front: { value: -99 }, amp: { value: 0 }, t: { value: 0 }, mode: { value: 0 }, vtop: { value: 200 }, hint: { value: 0 }, fogC: { value: scene.fog.color }, ruA: SW.ruA, ruP: SW.ruP };
    const mk = (B, frag, o) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3)); g.setAttribute('e', new THREE.Float32BufferAttribute(B.e, 1)); g.setAttribute('wy', new THREE.Float32BufferAttribute(B.y, 1)); g.setAttribute('sd', new THREE.Float32BufferAttribute(B.s, 1)); g.setAttribute('bk', new THREE.Float32BufferAttribute(B.b, 1)); g.setIndex(B.i);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide, vertexShader: 'attribute float e,wy,sd,bk;varying float vE,vY,vS,vD,vB;void main(){vE=e;vB=bk;vY=wy;vS=sd;vec4 q=modelViewMatrix*vec4(position,1.);vD=-q.z;gl_Position=projectionMatrix*q;}', fragmentShader: `varying float vE,vY,vS,vD,vB;uniform float front,amp,t,mode,vtop,hint,ruA,ruP;
float glow0(){ if(mode>.5){ float e=vY-vtop-vS*2.; return amp*vB*(smoothstep(0.,5.,e)*(.86+.14*sin(t*1.9-vY*.35))+smoothstep(5.,0.,abs(e-2.))*.7*step(.05,amp)); } float d=front+vS*3.-vY; float a=smoothstep(0.,5.,d); float edge=smoothstep(5.,0.,abs(d-2.))*.7; float pulse=.86+.14*sin(t*1.9+vS*6.+vY*.35); return amp*(a*pulse+edge*step(.05,amp)); }
float glow(){ float n=hint*smoothstep(11.,2.5,vD)*(.3+.07*sin(t*2.6+vS*6.+vY*.6)); if(mode>.5)n*=vB; float r=pow(.5+.5*sin((vY-ruP+vS*1.5)*.9),4.)*ruA; return max(glow0()*(1.-ruA*.6),n)+r*1.15; }
void main(){${frag}\n#include <colorspace_fragment>\n}`, ...o })); m.frustumCulled = false; scene.add(m); return m; };
    this.core = mk(core, 'float g=clamp(glow(),0.,1.3);vec3 dark=mix(vec3(.028,.03,.034),vec3(.16,.17,.185),smoothstep(10.,120.,vD));vec3 hot=mix(vec3(.3,.035,.008),vec3(.9,.25,.055),clamp(g*1.1-abs(vE)*.55,0.,1.));gl_FragColor=vec4(mix(dark,hot,clamp(g,0.,1.)),1.);', {});
    this.halo = mk(halo, 'float g=clamp(glow(),0.,1.3);float k=1.-abs(vE);gl_FragColor=vec4(vec3(.5,.11,.025)*g*k*k*k*(.17+.3*ruA),1.);', { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
    this.halo.visible = false; this.lamp = new THREE.PointLight(0xff8b52, 0, 3.2, 1.5); scene.add(this.lamp);
  }
  update(dt, M, me) {
    const u = this.u; u.t.value += dt; u.front.value = M.front; u.amp.value = M.vein; u.mode.value = M.vmode; u.hint.value = M.hint; u.vtop.value = M.vtop; this.halo.visible = M.vein > .01 || M.hint > .01;
    const k = N[me.n], g = M.vmode ? 0 : Math.max(M.vein * smooth((M.front - me.y) / 5), M.hint * .22); bend(me.x - (me.mode === 'climb' ? k[0] * .3 : 0), me.y - .1, me.z - (me.mode === 'climb' ? k[2] * .3 : 0), this.lamp.position); this.lamp.intensity = g * (1 - .55 * SW.swA.value) * (me.mode === 'climb' ? .26 : .1) + SW.ruA.value * packet(me.y - .1, SW.ruP.value) * (me.mode === 'climb' ? .34 : .18); // 裂縫的光往上竄過手邊
  }
}

/* 碎石：平常躺在岩架上。山往上頂時被壓住，到最高點就飄起來 */
export class Pebbles {
  constructor(scene, wall) {
    const r = rng(31), a = this.a = [];
    const put = (x, y, z, s) => a.push({ x, y, z, s, r: [r() * 6, r() * 6, r() * 6], k: r(), vy: 0, dy: 0, dx: 0, dz: 0, on: false, still: true });
    const rocks = h => { const n = N[h.n], t = T[h.n], m = Math.floor(r() * 3.4); for (let i = 0; i < m; i++) { const u = (r() - .5) * 1.7 * h.hw, c = h.dep * (.2 + r() * .5), s = .02 + r() * .035; put(h.x + t[0] * u + n[0] * c, h.y + s * .4, h.z + t[2] * u + n[2] * c, s); } }; for (const h of wall.holds) if (h.kind === 'solid' && !h.late) rocks(h);
    const ledge = p => { const m = Math.round((p.x1 - p.x0) * 5); for (let i = 0; i < m; i++) { const s = .03 + r() * r() * .11; put(p.x0 + r() * (p.x1 - p.x0), p.y + s * .4, p.z0 + .2 + r() * (p.z1 - p.z0 - .25), s); } }; for (const p of wall.platforms) if (!p.late) ledge(p);
    for (let i = 0; i < 130; i++) { const s = .04 + r() * r() * .16; put((r() - .5) * 26, s * .4, .8 + r() * 11, s); }
    for (const h of wall.holds) if (h.kind === 'solid' && h.late) rocks(h);
    for (const p of wall.platforms) if (p.late) ledge(p);
    // 每個抓點上再撒幾顆小的，就在手的旁邊：山把你往上頂、變輕、往下掉，看這幾顆就知道
    for (const h of wall.holds) if (h.kind === 'solid') { const n = N[h.n], t = T[h.n]; for (const q of [-.36, -.06, .07, .37]) { const u = clamp(q + (r() - .5) * .08, -h.hw + .03, h.hw - .03), c = h.dep * (.45 + r() * .4), s = .016 + r() * .016; put(h.x + t[0] * u + n[0] * c, h.y + s * .4, h.z + t[2] * u + n[2] * c, s); a.at(-1).near = 1; } }
    // 斷口裡的碎石：平常堆在斜的斷面上。變輕時整堆浮到半空，抬頭看著對面也知道現在輕不輕
    for (const q of wall.gaps || []) { const R = rng(Math.round(q.y0 * 91) + 7), n = Math.round((q.x1 - q.x0) * 7); for (let i = 0; i < n; i++) { const c = q.strips[Math.floor(R() * q.strips.length)], u = .04 + R() * .5, s = .035 + R() * R() * .13; put(lerp(c.a, c.b, .1 + .8 * R()), lerp(c.t, c.e, u) + s * .45, lerp(c.f, q.z, u), s); a.at(-1).high = .5 + R() * (c.y1 - q.y0) * .75; } }
    const m = this.m = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(.62, 0), lit(new THREE.MeshLambertMaterial({ color: 0xb4b8bc })), a.length); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; scene.add(m); a.forEach((_, i) => this.put(i)); this.g = 11;
  }
  put(i) { const p = this.a[i]; bend(p.x + p.dx, p.y + p.dy, p.z + p.dz, O.position); O.rotation.set(p.r[0] + p.dy * 2 * (p.k - .5), p.r[1], p.r[2] + p.dy * 1.5); O.scale.setScalar(p.s); O.updateMatrix(); this.m.setMatrixAt(i, O.matrix); }
  // 撞擊：附近的碎石一起跳起來，越近跳越高
  jump(me, amp) { for (const p of this.a) { const d = Math.hypot(p.x - me.x, p.y - me.y, p.z - me.z); if (d > 9) continue; p.on = true; p.still = false; p.hop = true; p.vy = (1.1 + p.k * 1.7) * amp * (1 - d / 14); } }
  update(dt, M, me) {
    const L = M.load, tr = M.tremble, f = M.f || 0, drop = M.phase === 'drop'; let ch = false; this.tt = (this.tt || 0) + dt; const T0 = this.tt, damp = Math.exp(-5.5 * dt);
    for (let i = 0; i < this.a.length; i++) {
      const p = this.a[i], near = Math.abs(p.y - me.y) < 15 && Math.abs(p.x - me.x) < 17;
      if (near && f > .25) { // 變輕：從岩架上浮起來，停在手的旁邊；重量快回來時先往下沉，看得出來要結束了
        const goal = (p.high || (p.s < .06 ? .035 + p.k * .17 : .05 + p.k * .5)) * f * (1 - (p.high ? .55 : .8) * (M.back || 0)) + Math.sin(T0 * 2.2 + p.k * 30) * .008; p.on = true; p.vy += ((goal - p.dy) * 34 - p.vy * 9.5) * dt; p.dy = Math.max(0, p.dy + p.vy * dt); p.dx += Math.sin(p.k * 50) * .035 * f * dt; p.dz += (.02 + (p.k * 13 % 1) * .06) * f * dt; ch = true; this.put(i); p.still = false;
      } else if (near && drop && p.on) { // 山往下掉：碎石來不及跟，被留在半空，看起來往上衝
        p.vy = Math.max(p.vy, Math.min(1.1 + p.k * 1.9, p.vy + 14 * dt)); p.dy += p.vy * dt; p.dx += (p.k * 7 % 1 - .5) * .5 * dt; p.dz += (p.k * 13 % 1) * .3 * dt; ch = true; this.put(i); p.still = false;
      } else if (p.on) {
        const y0 = p.dy; p.vy -= this.g * (p.hop ? .8 : L) * dt; p.dy += p.vy * dt; if (p.vy < 0 && y0 > 0) { const q = clamp(p.dy / y0, 0, 1); p.dx *= q; p.dz *= q; } // 掉回原來躺著的地方，山再往上頂時才會貼著岩石，不會懸在半空
        if (p.dy <= 0) { p.dy = 0; if (p.vy < -2 && L < 1.4) p.vy = -p.vy * .22; else { p.on = p.hop = false; p.vy = 0; } }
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

/* 垂根：平台和岩簷下面掛著的細根。平常被風吹著，風停就不動；失重時往上飄 */
export class Roots {
  constructor(scene, wall) {
    const r = rng(88), a = this.a = [], S = this.S = 6;
    const hang = (x, y, z) => a.push({ x, y, z, L: .14 + r() * .13, k: r(), up: 0, w: .010 + r() * .012, seg: new Float32Array(S), on: true });
    for (const b of wall.boxes) if (b.tag === 'platform' || b.tag === 'eave') { const n = Math.round((b.x1 - b.x0) * 2.4); for (let i = 0; i < n; i++) hang(b.x0 + .1 + r() * (b.x1 - b.x0 - .2), b.y0, b.z1 - .04 - r() * r() * (b.z1 - .3)); }
    const m = this.m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0x6d7176 }), Math.max(1, a.length * S)); m.frustumCulled = false; m.castShadow = true; m.count = a.length * S; scene.add(m); this.t = 0; for (const q of a) this.put(q, a.indexOf(q), 0, 1);
  }
  put(q, i, load, wind) {
    let x = q.x, y = q.y, z = q.z, len = q.L * (load > 1 ? 1 + (load - 1) * .16 : 1); const yaw = q.k * 6.28;
    for (let j = 0; j < this.S; j++) {
      const sway = Math.sin(this.t * 1.35 + q.k * 9 + j * .5) * .13 * wind * (j + 1) / this.S, a = q.seg[j] + sway; // 0 垂下，π 朝上
      const dx = Math.sin(a) * Math.cos(yaw) * len, dz = Math.sin(a) * (.35 + .65 * Math.abs(Math.sin(yaw))) * len, dy = -Math.cos(a) * len;
      bend(x + dx / 2, y + dy / 2, z + dz / 2, O.position); bend(x, y, z, v); bend(x + dx, y + dy, z + dz, v2); v2.sub(v); const l = v2.length(); O.quaternion.setFromUnitVectors(v.set(0, 1, 0), v2.divideScalar(l)); O.scale.set(q.w * (1 - j * .1), l * 1.04, q.w * (1 - j * .1)); O.updateMatrix(); this.m.setMatrixAt(i * this.S + j, O.matrix); x += dx; y += dy; z += dz;
    }
  }
  update(dt, M, me) {
    this.t += dt * (.25 + .75 * M.wind); const lift = clamp((1 - M.load) / .6, 0, 1); let ch = false;
    this.a.forEach((q, i) => {
      if (Math.abs(q.y - me.y) > 15 || Math.abs(q.x - me.x) > 16) return; ch = true;
      for (let j = 0; j < this.S; j++) { const goal = lift * (1.1 + j * .34) * (.75 + q.k * .4), k = goal > q.seg[j] ? 3.6 - j * .3 : 2.6; q.seg[j] = lerp(q.seg[j], goal, 1 - Math.exp(-k * dt)); }
      this.put(q, i, M.load, M.wind);
    });
    if (ch) this.m.instanceMatrix.needsUpdate = true;
  }
}

/* 鳥：停在附近的岩架上。山要動，牠們最先知道 */
export class Birds {
  constructor(scene, wall) {
    this.n = 20; this.r = rng(12); this.perch = [];
    for (const h of wall.holds) if ((h.kind === 'solid' || (h.kind === 'edge' && h.n === 0)) && h.y > 1.5) this.perch.push(h);
    const g = new THREE.BoxGeometry(1, 1, 1), m = new THREE.MeshLambertMaterial({ color: 0x24272b }); this.body = new THREE.InstancedMesh(g, m, this.n * 2); this.wing = new THREE.InstancedMesh(g, m, this.n * 2); for (const q of [this.body, this.wing]) { q.frustumCulled = false; q.castShadow = true; scene.add(q); }
    this.b = Array.from({ length: this.n }, (_, i) => ({ s: 'gone', x: 0, y: -50, z: 30, vx: 0, vy: 0, vz: 0, k: this.r(), t: 0, flap: 0, yaw: 0, w: i * .35 })); this.t = 0; this.home = false;
  }
  spot(me) {
    const l = me.look(); let best = null, bs = 1e9;
    for (let i = 0; i < 26; i++) { const h = this.perch[Math.floor(this.r() * this.perch.length)]; if (!h) return null; const u = (this.r() - .5) * 1.6 * h.hw, t = T[h.n], x = h.x + t[0] * u, z = h.z + t[2] * u + (h.kind === 'edge' ? -.12 : h.dep * .6), dx = x - me.x, dy = h.y - me.y, d = Math.hypot(dx, dy); if (d < 2.6 || d > 15 || dy < -5) continue; if (this.b.some(b => b.s !== 'gone' && Math.hypot(b.x - x, b.y - h.y) < .4)) continue; const q = Math.abs(d - 5.5) + this.r() * 5 - dy * .35 - (dx * l[0] + dy * l[1]) / d * 2; if (q < bs) { bs = q; best = { x, y: h.y + .06, z }; } }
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
      const fly = b.s === 'come' || b.s === 'fly', s = 1.25; bend(b.x, b.y + (b.hop > 0 ? .05 * Math.sin(b.hop * 15.7) : 0), b.z, v); const yaw = b.yaw + bendYaw(b.x), sn = Math.sin(yaw), cs = Math.cos(yaw), vis = b.s === 'gone' ? 0 : 1, bob = fly ? Math.sin(b.flap) * .03 : 0;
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
