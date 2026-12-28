// Asset loading (base64 JS modules → GLTF/EXR) with progress + fallbacks, and model factories for every entity.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { CARS, PEDS } from '../assets/credits.js';

const b64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
const A = { proto: {}, anims: {}, env: null, ok: {} };
const BASE = new URL('../assets/', import.meta.url).href;

const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
export async function loadAssets(renderer, onProgress) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const names = ['police_car', ...CARS, ...PEDS];
  const total = names.length + 1; let done = 0; const tick = () => onProgress && onProgress(++done / total);
  const one = async (n) => {
    try {
      const s = (await within(import(BASE + n + '.glb.js'), 15000)).default;
      const g = await loader.parseAsync(b64(s), '');
      A.proto[n] = g.scene; A.anims[n] = g.animations; A.ok[n] = true;
    } catch (e) { console.warn('asset', n, e); A.ok[n] = false; }
    tick();
  };
  const envP = (async () => {
    try {
      const s = (await within(import(BASE + 'night.exr.js'), 15000)).default; const td = new EXRLoader().parse(b64(s));
      const t = new THREE.DataTexture(td.data, td.width, td.height, td.format, td.type);
      t.colorSpace = THREE.LinearSRGBColorSpace; t.minFilter = t.magFilter = THREE.LinearFilter; t.flipY = true; t.generateMipmaps = false; t.needsUpdate = true; t.mapping = THREE.EquirectangularReflectionMapping;
      const pm = new THREE.PMREMGenerator(renderer); A.env = pm.fromEquirectangular(t).texture; pm.dispose(); t.dispose();
    } catch (e) { console.warn('env', e); }
    tick();
  })();
  await Promise.all([envP, ...names.map(one)]);
  return { failed: names.filter(n => !A.ok[n]) };
}
export const envMap = () => A.env;

// ---------- helpers ----------
const box = new THREE.BoxGeometry(1, 1, 1);
const mBasic = (c, o = {}) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, ...o });
const part = (mat, sx, sy, sz, x, y, z) => { const m = new THREE.Mesh(box, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); return m; };
// fit obj into a group: length along -z (forward), base at y=0, centred
function fit(obj, len, flip) {
  const g = new THREE.Group(); const b = new THREE.Box3().setFromObject(obj), s = b.getSize(new THREE.Vector3());
  obj.scale.multiplyScalar(len / Math.max(s.x, s.z)); if (s.x > s.z) obj.rotation.y = Math.PI / 2; if (flip) obj.rotation.y += Math.PI;
  const b2 = new THREE.Box3().setFromObject(obj), c = b2.getCenter(new THREE.Vector3()); obj.position.set(-c.x, -b2.min.y, -c.z); g.add(obj);
  g.userData.size = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()); return g;
}
const paintCache = new Map();
function paint(m) { // shared material pass: clearcoat, sharper reflections for the Kenney cars
  if (paintCache.has(m)) return paintCache.get(m);
  const p = new THREE.MeshPhysicalMaterial({ map: m.map, color: m.color, roughness: Math.min(m.roughness ?? 0.5, 0.42), metalness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: 1.3 });
  paintCache.set(m, p); return p;
}
const tailMat = mBasic(0xff1030), headMat = mBasic(0xfff2d8), blinkMat = mBasic(0xffa020);
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.3, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const glowMats = {}; export const glowMat = (c) => glowMats[c] || (glowMats[c] = new THREE.SpriteMaterial({ map: glowTex, color: c, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, transparent: true }));
export function glow(c, s) { const sp = new THREE.Sprite(glowMat(c)); sp.scale.setScalar(s); return sp; }
// head/tail lamps + glow + a soft light pool on the road ahead (cheap fake headlight)
const poolTex = (() => { const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d'); const im = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const u = (x - 31.5) / 32, v = y / 127; const wdt = 0.35 + 0.65 * (1 - v); const a = Math.max(0, 1 - Math.abs(u) / wdt) ** 2 * Math.sin(Math.PI * Math.min(1, v * 1.1)) ** 1.5; const i = (y * 64 + x) * 4; im.data[i] = 255; im.data[i + 1] = 240; im.data[i + 2] = 215; im.data[i + 3] = a * 255; }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6 });
function lamps(g, pool) {
  const s = g.userData.size; const L = new THREE.Group(); L.name = 'lamps';
  for (const sx of [-1, 1]) {
    L.add(part(tailMat, 0.32, 0.09, 0.05, sx * s.x * 0.36, s.y * 0.45, s.z / 2 + 0.02));
    const tg = glow(0xff1030, 0.5); tg.position.set(sx * s.x * 0.36, s.y * 0.45, s.z / 2 + 0.1); L.add(tg);
    L.add(part(headMat, 0.26, 0.08, 0.05, sx * s.x * 0.34, s.y * 0.38, -s.z / 2 - 0.02));
    const hg = glow(0xfff0d0, 0.8); hg.position.set(sx * s.x * 0.34, s.y * 0.38, -s.z / 2 - 0.15); L.add(hg);
    const bl = part(blinkMat, 0.12, 0.08, 0.06, sx * s.x * 0.47, s.y * 0.42, s.z / 2); bl.name = sx < 0 ? 'blinkL' : 'blinkR'; bl.visible = false; L.add(bl);
  }
  if (pool) { const pg = new THREE.PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2); const p = new THREE.Mesh(pg, poolMat); p.scale.set(s.x * 3.2, 1, 18); p.position.set(0, 0.04, -s.z / 2 - 9); L.add(p); }
  g.add(L);
}
function fallbackCar(len, wid, color) {
  const g = new THREE.Group(); const m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.4, clearcoat: 1 });
  g.add(part(m, wid, 0.7, len, 0, 0.55, 0)); g.add(part(new THREE.MeshStandardMaterial({ color: 0x111318, roughness: 0.1 }), wid * 0.85, 0.5, len * 0.45, 0, 1.1, 0.1));
  g.userData.size = new THREE.Vector3(wid, 1.35, len); return g;
}
function kenney(name, len, wid, flip = true) {
  if (!A.ok[name]) return fallbackCar(len, wid, 0x667788);
  const o = A.proto[name].clone(true); o.traverse(x => { if (x.isMesh) x.material = paint(x.material); });
  const g = fit(o, len, flip); const s = g.userData.size; if (wid) g.scale.x = wid / s.x * 0.95; return g;
}

// ---------- factories ----------
export function makePlayerCar(color = 0xc4001a) { return memo('pl:' + color, () => buildPlayerCar(color)); }
function buildPlayerCar(color) {
  let g, g0;
  // 公開版：玩家的車改用 Kenney 的 CC0 跑車，再染成車色（原本的跑車模型授權無法確認，所以沒有放進來）
  if (A.ok.sedan_sports) {
    const o = A.proto.sedan_sports.clone(true);
    o.traverse(x => { if (x.isMesh) { const m = paint(x.material).clone(); m.color.set(color).lerp(new THREE.Color(0xffffff), 0.12); m.metalness = 0.5; m.roughness = 0.3; x.material = m; g0 = g0 || m; } });
    g = fit(o, 4.6, true); g.scale.x = 2 / g.userData.size.x * 0.95; g.userData.body = g0;
  } else g = fallbackCar(4.6, 2, color);
  lamps(g, true);
  // black box strapped in the passenger seat glows faintly (story prop)
  const bx = part(new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0x33ff99, emissiveIntensity: 0.15, roughness: 0.3 }), 0.35, 0.3, 0.35, 0.35, 0.9, 0.2); g.add(bx);
  return g;
}
const PROTO = new Map(); // built once per key, then cloned (clones share geometry + materials → nothing to dispose per object)
function memo(key, build) { let g = PROTO.get(key); if (!g) { g = build(); PROTO.set(key, g); } const c = g.clone(true); c.userData.size = g.userData.size; return c; }
export function makeTrafficCar(type, len, wid) {
  return memo('t:' + type + ':' + len + ':' + wid, () => { if (type === 'carrier') return makeCarrier(len, wid); const g = kenney(type, len, wid); lamps(g, false); return g; });
}
function makeCarrier(len, wid) { // car-carrier truck with its ramp lowered at the back
  const g = new THREE.Group(); const cab = new THREE.MeshPhysicalMaterial({ color: 0x2b5ea8, roughness: 0.4, metalness: 0.4, clearcoat: 0.6 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x6a6f78, roughness: 0.45, metalness: 0.8 });
  g.add(part(cab, wid, 2.4, 2.6, 0, 1.6, -len / 2 + 1.3)); g.add(part(new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.05 }), wid * 0.9, 0.8, 0.1, 0, 2.2, -len / 2 - 0.01));
  g.add(part(steel, wid, 0.25, len - 2.8, 0, 1.0, 1.4)); // flat bed
  for (const s of [-1, 1]) g.add(part(steel, 0.12, 1.6, len - 3, s * wid / 2, 1.9, 1.5));
  const ramp = new THREE.Mesh(box, steel); ramp.scale.set(wid * 0.9, 0.12, 3.2); ramp.position.set(0, 0.55, len / 2 + 0.9); ramp.rotation.x = 0.33; g.add(ramp);
  // chevron lights on the ramp so it reads as "drive up here"
  for (let i = 0; i < 3; i++) { const c = part(mBasic(0xffd23f), wid * 0.6, 0.05, 0.12, 0, 0.35 + i * 0.32, len / 2 + 2.1 - i * 0.9); c.rotation.x = 0.33; g.add(c); }
  const wh = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }); for (const z of [-len / 2 + 1.5, 1, len / 2 - 1.5]) for (const s of [-1, 1]) g.add(part(wh, 0.4, 1, 1, s * wid / 2, 0.5, z));
  g.userData.size = new THREE.Vector3(wid, 3, len); lamps(g, false); return g;
}
// police: Kenney police car (patrol/interceptor/spiker/roadblock) or code-built armored/heli/drone, all with strobing bars
export function makePolice(type, len, wid) { return memo('p:' + type + ':' + len + ':' + wid, () => buildPolice(type, len, wid)); }
function buildPolice(type, len, wid) {
  let g;
  if (type === 'armored') g = makeArmored(len, wid);
  else if (type === 'heli') g = makeHeli();
  else if (type === 'gunship') g = makeGunship();
  else if (type === 'drone') g = makeDrone();
  else {
    g = kenney(type === 'spiker' ? 'suv' : 'police_car', len, wid); lamps(g, false);
    if (type === 'interceptor') g.traverse(o => { if (o.isMesh && o.material.isMeshPhysicalMaterial && o.material.map) { o.material = o.material.clone(); o.material.color = new THREE.Color(0x30333c); } });
    if (type === 'spiker') g.traverse(o => { if (o.isMesh && o.material.map) { o.material = o.material.clone(); o.material.color = new THREE.Color(0x24324a); } });
  }
  if (type !== 'heli' && type !== 'drone' && type !== 'gunship') {
    const s = g.userData.size; const bar = new THREE.Group(); bar.name = 'bar';
    const red = part(mBasic(0xff1020), s.x * 0.32, 0.12, 0.25, -s.x * 0.18, s.y + 0.04, 0), blue = part(mBasic(0x1040ff), s.x * 0.32, 0.12, 0.25, s.x * 0.18, s.y + 0.04, 0);
    const gr = glow(0xff1020, 2.2), gb = glow(0x2050ff, 2.2); gr.position.copy(red.position); gb.position.copy(blue.position); gr.position.y += 0.2; gb.position.y += 0.2;
    red.name = 'red'; blue.name = 'blue'; gr.name = 'gr'; gb.name = 'gb'; bar.add(red, blue, gr, gb); g.add(bar);
  }
  return g;
}
function makeArmored(len, wid) {
  const g = new THREE.Group(); const m = new THREE.MeshPhysicalMaterial({ color: 0x1a1d24, roughness: 0.5, metalness: 0.7, clearcoat: 0.3 });
  g.add(part(m, wid, 1.6, len, 0, 1.2, 0)); g.add(part(m, wid * 0.92, 0.9, len * 0.62, 0, 2.4, 0.3));
  const fr = part(m, wid, 1.0, 1.2, 0, 1.1, -len / 2 - 0.3); fr.rotation.x = -0.5; g.add(fr);
  g.add(part(new THREE.MeshStandardMaterial({ color: 0x0b0d12, roughness: 0.05, metalness: 0.5 }), wid * 0.8, 0.35, 0.05, 0, 2.5, -len * 0.31 + 0.3 - 0.03));
  g.add(part(mBasic(0xd8d8e0, { toneMapped: true }), wid + 0.02, 0.18, len * 0.6, 0, 1.5, 0)); // stripe
  const pod = part(new THREE.MeshStandardMaterial({ color: 0x30343c, metalness: 0.8, roughness: 0.3 }), 1.0, 0.5, 1.4, 0, 3.1, 0.6); pod.name = 'launcher'; g.add(pod);
  const wh = new THREE.MeshStandardMaterial({ color: 0x0d0d0d, roughness: 0.9 }); for (const z of [-len * 0.32, 0, len * 0.32]) for (const s of [-1, 1]) g.add(part(wh, 0.45, 1.1, 1.1, s * wid / 2, 0.55, z));
  g.userData.size = new THREE.Vector3(wid, 2.9, len); lamps(g, false); return g;
}
function makeHeli() {
  const g = new THREE.Group(); const m = new THREE.MeshPhysicalMaterial({ color: 0x1d2433, roughness: 0.4, metalness: 0.6, clearcoat: 0.6 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), m); body.scale.set(1.5, 1.4, 2.6); body.position.y = 0; g.add(body);
  g.add(part(new THREE.MeshStandardMaterial({ color: 0x0a0e18, roughness: 0.05, metalness: 0.6 }), 1.9, 0.9, 1.2, 0, 0.25, -2.0));
  const tail = part(m, 0.35, 0.35, 5.5, 0, 0.3, 4.6); g.add(tail); g.add(part(m, 0.12, 1.4, 0.9, 0, 0.9, 7.2));
  g.add(part(mBasic(0xd8d8e0, { toneMapped: true }), 3.02, 0.25, 2.2, 0, -0.2, 0.2));
  for (const s of [-1, 1]) g.add(part(new THREE.MeshStandardMaterial({ color: 0x222222 }), 0.1, 0.1, 4, s * 1.1, -1.5, 0));
  const rot = new THREE.Group(); rot.name = 'rotor'; rot.position.y = 1.55; for (let i = 0; i < 4; i++) { const b = part(new THREE.MeshStandardMaterial({ color: 0x111111 }), 0.35, 0.05, 11, 0, 0, 0); b.rotation.y = i * Math.PI / 4 * 2 / 2 * 2; rot.add(b); } g.add(rot);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(5.6, 32), new THREE.MeshBasicMaterial({ color: 0x8899aa, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide })); disc.rotation.x = -Math.PI / 2; disc.position.y = 1.56; g.add(disc);
  const tr = new THREE.Group(); tr.name = 'trotor'; tr.position.set(0.25, 0.9, 7.2); tr.add(part(new THREE.MeshStandardMaterial({ color: 0x111111 }), 0.04, 2.0, 0.2, 0, 0, 0)); g.add(tr);
  // searchlight: long additive cone pointing down-forward (aimed each frame)
  const cone = new THREE.Mesh(new THREE.ConeGeometry(4, 30, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  cone.geometry.translate(0, -15, 0); cone.name = 'search'; cone.position.set(0, -1.2, -1.8); g.add(cone);
  const r = glow(0xff1020, 2.5), b = glow(0x2050ff, 2.5); r.position.set(-1.3, -0.9, 0); b.position.set(1.3, -0.9, 0); r.name = 'gr'; b.name = 'gb'; g.add(r, b);
  g.userData.size = new THREE.Vector3(3, 3, 10); return g;
}
// boss 鐵鷹: the heli at 1.8x, gunmetal, stub wings with missile pods, a WEAK core that glows orange when it hangs low
function makeGunship() {
  const h = makeHeli(); h.traverse(o => { if (o.isMesh && o.material.isMeshPhysicalMaterial) { o.material = o.material.clone(); o.material.color = new THREE.Color(0x2a2e36); } if (o.isMesh && o.geometry.type === 'CircleGeometry') { o.material = o.material.clone(); o.material.opacity = 0.03; } }); // fainter rotor disc: it is huge up close
  const m = new THREE.MeshStandardMaterial({ color: 0x30343c, metalness: 0.85, roughness: 0.3 });
  for (const s of [-1, 1]) {
    h.add(part(m, 2.2, 0.12, 0.9, s * 1.9, -0.3, 0.2)); // stub wing
    const pod = part(m, 0.55, 0.55, 2.2, s * 2.7, -0.65, 0.1); pod.name = 'pod'; h.add(pod);
    for (const k of [-0.13, 0.13]) h.add(part(mBasic(0xff3020), 0.12, 0.12, 0.05, s * 2.7 + k, -0.65 + k, -1.0)); // tube mouths
  }
  h.add(part(m, 0.5, 0.4, 1.4, 0, -1.35, -1.6)); // chin gun
  const core = glow(0xff8a1a, 5); core.name = 'weak'; core.position.set(0, -0.6, 0.4); core.visible = false; h.add(core);
  h.scale.setScalar(1.8); const g = new THREE.Group(); g.add(h); g.userData.size = new THREE.Vector3(5.4, 5.4, 18); return g;
}
function makeDrone() {
  const g = new THREE.Group(); const m = new THREE.MeshStandardMaterial({ color: 0x20242c, metalness: 0.7, roughness: 0.35 });
  g.add(part(m, 0.6, 0.25, 0.6, 0, 0, 0));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const a = part(m, 0.08, 0.06, 0.75, x * 0.3, 0, z * 0.3); a.rotation.y = Math.atan2(x, z); g.add(a); const p = new THREE.Mesh(new THREE.CircleGeometry(0.28, 16), new THREE.MeshBasicMaterial({ color: 0x99aabb, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false })); p.rotation.x = -Math.PI / 2; p.position.set(x * 0.55, 0.1, z * 0.55); g.add(p); }
  const eye = glow(0xff2030, 1.4); eye.position.set(0, -0.15, -0.3); eye.name = 'eye'; g.add(eye);
  g.userData.size = new THREE.Vector3(1.2, 0.3, 1.2); return g;
}
// pedestrians: animated Kenney mini characters (scaled to ~1.75 m); returns {obj, mixer, actions}
export function makePed(i) {
  const n = PEDS[i % PEDS.length];
  if (!A.ok[n]) { const g = new THREE.Group(); g.add(part(new THREE.MeshStandardMaterial({ color: 0xddccaa }), 0.5, 1.7, 0.35, 0, 0.85, 0)); return { obj: g, mixer: null, play() {} }; }
  const o = SkeletonUtils.clone(A.proto[n]); const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3());
  const k = 1.75 / Math.max(s.y, 0.01); o.scale.setScalar(k);
  const g = new THREE.Group(); g.add(o); const mixer = new THREE.AnimationMixer(o); const acts = {};
  for (const c of A.anims[n]) acts[c.name] = mixer.clipAction(c);
  let cur = null;
  return { obj: g, mixer, play(name, once) { const a = acts[name]; if (!a || cur === a) return; if (once) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; } a.reset().fadeIn(0.15).play(); if (cur) cur.fadeOut(0.15); cur = a; } };
}
export function makeHolo() { return memo('holo', buildHolo); }
function buildHolo() {
  const g = buildPlayerCar(0xc4001a); const m = new THREE.MeshBasicMaterial({ color: 0x40e8ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, wireframe: false });
  g.traverse(o => { if (o.isMesh) o.material = m; }); return g;
}
