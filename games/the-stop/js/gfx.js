// 畫面：renderer、鏡頭、光、材質、程式生成的幾何體
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp } from './util.js';

export const PAL = {
  night: 0x141838, nightDeep: 0x0b0d24, fog: 0x1a1f45,
  brass: 0xd9a441, brassDark: 0x8a5a22, copper: 0xc0643a,
  frozen: 0x7fe6ee, frozenDeep: 0x3aa7c2,
  magenta: 0xff4fa3, gold: 0xffc94a, cream: 0xf3e6c8,
  stone: 0x5a5f86, stoneLight: 0x7c80a8, wood: 0x7a4a33, roof: 0x8e2f4a,
  rust: 0xb0532a, ink: 0x10122a, moon: 0xbfd0ff,
};

export const quality = {
  level: 'med', // high | med | low
  load() {
    let q = null;
    try { q = localStorage.getItem('stopped.quality'); } catch (e) {}
    const phone = matchMedia('(pointer: coarse)').matches || /iPhone|iPad|Android/.test(navigator.userAgent);
    this.phone = phone;
    this.level = q || (phone ? 'med' : 'high');
    return this.level;
  },
  set(l) { this.level = l; try { localStorage.setItem('stopped.quality', l); } catch (e) {} },
};

// 帶邊緣光的 Lambert 材質（平塗）
const rimMats = new Map();
export function mat(opts = {}) {
  const key = JSON.stringify(opts);
  if (rimMats.has(key)) return rimMats.get(key);
  const m = new THREE.MeshLambertMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: !!opts.vc,
    flatShading: opts.flat !== false,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.ei ?? 1,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    depthWrite: opts.depthWrite ?? true,
  });
  const rim = new THREE.Color(opts.rim ?? 0x6c7cff);
  const rimK = opts.rimK ?? 0.35;
  m.userData.rim = { value: rim.multiplyScalar(rimK) };
  m.userData.tint = { value: new THREE.Vector4(0, 0, 0, 0) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.rimColor = m.userData.rim;
    sh.uniforms.tint = m.userData.tint;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;\nuniform vec4 tint;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 vd = normalize(vViewPosition); float rr = 1.0 - abs(dot(normal, vd)); totalEmissiveRadiance += rimColor * rr * rr * rr; }`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, tint.rgb, tint.a);
        gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 1.0);`);
  };
  m.customProgramCacheKey = () => 'rim';
  if (!opts.unique) rimMats.set(key, m);
  return m;
}
// 每個角色自己的材質（受擊閃白、凍結變青要各自獨立）
export function ownMat(opts) { return mat({ ...opts, unique: true }); }

export function setTint(m, color, a) {
  const t = m.userData.tint?.value;
  if (!t) return;
  if (color != null) { const c = new THREE.Color(color); t.set(c.r, c.g, c.b, a); } else t.w = 0;
}

// 給幾何體塗頂點色（可加一點隨機明暗）
export function paint(geo, color, jitter = 0, rnd = Math.random) {
  geo = geo.index ? geo.toNonIndexed() : geo;
  const n = geo.attributes.position.count;
  const c = new THREE.Color(color);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const j = jitter ? 1 + (rnd() - 0.5) * jitter : 1;
    for (let k = 0; k < 3 && i + k < n; k++) {
      arr[(i + k) * 3] = c.r * j; arr[(i + k) * 3 + 1] = c.g * j; arr[(i + k) * 3 + 2] = c.b * j;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (geo.attributes.uv) geo.deleteAttribute('uv');
  return geo;
}
export function place(geo, x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz));
  geo.applyMatrix4(m);
  return geo;
}
export function merge(list) {
  const clean = list.filter(Boolean).map((g) => {
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  });
  if (!clean.length) return new THREE.BufferGeometry();
  return mergeGeometries(clean, false);
}
// 常用形狀
export const G = {
  box: (w, h, d) => new THREE.BoxGeometry(w, h, d),
  cyl: (rt, rb, h, s = 8) => new THREE.CylinderGeometry(rt, rb, h, s),
  sph: (r, w = 8, h = 6) => new THREE.SphereGeometry(r, w, h),
  ico: (r, d = 0) => new THREE.IcosahedronGeometry(r, d),
  cone: (r, h, s = 8) => new THREE.ConeGeometry(r, h, s),
  tor: (r, t, rs = 6, ts = 12) => new THREE.TorusGeometry(r, t, rs, ts),
  // 屋頂：沿 x 方向的三角柱
  prism(w, h, d) {
    const a = w / 2, b = d / 2;
    const v = [[-a, 0, b], [a, 0, b], [a, h, 0], [-a, h, 0], [-a, 0, -b], [a, 0, -b]];
    const tri = [[0, 1, 2], [0, 2, 3], [5, 4, 3], [5, 3, 2], [4, 0, 3], [1, 5, 2], [4, 5, 1], [4, 1, 0]];
    const pos = [];
    for (const t of tri) for (const i of t) pos.push(...v[i]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  },
  // 齒輪：外圈加齒
  gear(r, th, teeth = 10, toothH = 0.18) {
    const parts = [new THREE.CylinderGeometry(r, r, th, teeth * 2)];
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const t = new THREE.BoxGeometry(toothH * 1.2, th, toothH * 2);
      place(t, Math.sin(a) * (r + toothH * 0.6), 0, Math.cos(a) * (r + toothH * 0.6), a);
      parts.push(t);
    }
    return merge(parts);
  },
};

// 角色用描邊（反向外殼）
const outlineMat = new THREE.MeshBasicMaterial({ color: PAL.ink, side: THREE.BackSide });
export function outline(mesh, s = 0.06) {
  const o = new THREE.Mesh(mesh.geometry, outlineMat);
  o.scale.setScalar(1 + s);
  o.raycast = () => {};
  mesh.add(o);
  return o;
}

// 點光源池：只開最近的幾盞，數量固定避免重新編譯著色器
export class LightPool {
  constructor(scene, n = 4) {
    this.list = [];
    this.pts = [];
    for (let i = 0; i < n; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 1.3);
      scene.add(l); this.pts.push(l);
    }
    this.t = 0;
  }
  add(l) { this.list.push(l); return l; }
  clear() { this.list.length = 0; for (const p of this.pts) p.intensity = 0; }
  update(x, z, dt) {
    const cand = this.list.filter((l) => l.i > 0).map((l) => ({ l, s: Math.hypot(l.x - x, l.z - z) - l.d * 0.6 }));
    cand.sort((a, b) => a.s - b.s);
    for (let i = 0; i < this.pts.length; i++) {
      const p = this.pts[i], c = cand[i];
      if (!c) { p.intensity = damp(p.intensity, 0, 6, dt); continue; }
      const l = c.l;
      if (p.userData.src !== l) { p.userData.src = l; p.intensity = 0; }
      p.position.set(l.x, l.y, l.z);
      p.color.set(l.color);
      p.distance = l.d;
      const flick = l.flicker ? 1 + Math.sin(performance.now() * 0.013 + l.x) * 0.08 : 1;
      p.intensity = damp(p.intensity, l.i * 4 * flick, 6, dt);
    }
  }
}

export class Gfx {
  constructor(container) {
    quality.load();
    const q = quality.level;
    this.renderer = new THREE.WebGLRenderer({ antialias: q === 'high', powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(PAL.nightDeep);
    this.scene.fog = new THREE.Fog(PAL.fog, 22, 58);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 260);
    this.camOffset = new THREE.Vector3(0, 19, 13);
    this.camTarget = new THREE.Vector3();
    this.shake = 0;

    this.hemi = new THREE.HemisphereLight(0x8b93ff, 0x3a2340, 1.15);
    this.scene.add(this.hemi);
    this.moon = new THREE.DirectionalLight(0xc7d4ff, 1.5);
    this.moon.position.set(-8, 20, 6);
    this.scene.add(this.moon, this.moon.target);
    this.applyQuality();
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  applyQuality() {
    const q = quality.level;
    const r = this.renderer;
    const dpr = devicePixelRatio || 1;
    r.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : q === 'med' ? Math.min(dpr, quality.phone ? 1.6 : 1.5) : 1);
    r.shadowMap.enabled = q !== 'low';
    r.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    const m = this.moon;
    m.castShadow = q !== 'low';
    const s = q === 'high' ? 2048 : 1024;
    m.shadow.mapSize.set(s, s);
    if (m.shadow.map) { m.shadow.map.dispose(); m.shadow.map = null; }
    const c = m.shadow.camera;
    c.left = -16; c.right = 16; c.top = 16; c.bottom = -16; c.near = 1; c.far = 60;
    c.updateProjectionMatrix();
    m.shadow.bias = -0.0008;
    m.shadow.normalBias = 0.03;
    this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // 直拿手機時拉遠一點
    const portrait = h > w * 1.1;
    this.zoom = portrait ? 1.45 : 1;
    this.camera.updateProjectionMatrix();
  }
  follow(x, y, z, lookX, lookZ, dt, snap = false) {
    const tx = x + lookX, tz = z + lookZ;
    if (snap) this.camTarget.set(tx, y, tz);
    this.camTarget.x = damp(this.camTarget.x, tx, 5, dt);
    this.camTarget.y = damp(this.camTarget.y, y, 4, dt);
    this.camTarget.z = damp(this.camTarget.z, tz, 5, dt);
    const o = this.camOffset;
    const k = this.zoom * (this.zoomExtra || 1);
    let sx = 0, sy = 0;
    if (this.shake > 0) {
      sx = (Math.random() - 0.5) * this.shake; sy = (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 2.2);
    }
    this.camera.position.set(this.camTarget.x + o.x * k + sx, this.camTarget.y + o.y * k + sy, this.camTarget.z + o.z * k);
    this.camera.lookAt(this.camTarget.x + sx * 0.5, this.camTarget.y + 0.6, this.camTarget.z);
    // 陰影相機跟著玩家
    this.moon.position.set(this.camTarget.x - 8, this.camTarget.y + 20, this.camTarget.z + 6);
    this.moon.target.position.set(this.camTarget.x, this.camTarget.y, this.camTarget.z);
  }
  addShake(v) { this.shake = clamp(Math.max(this.shake, v), 0, 1.2); }
  render() { this.renderer.render(this.scene, this.camera); }
}
