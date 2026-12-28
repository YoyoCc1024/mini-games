// Scene: renderer, post, sky, road ribbon chunks built from roadAt(), section props, lamps, rain, wet reflections.
// World mapping: three.x = x, three.y = y, three.z = -d.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { roadAt, SEC_START, TOTAL, FORK, curvAt, headingAt } from '../sim/road.js';
import { CFG } from '../sim/const.js';
import { weatherAt } from '../sim/weather.js';
import { rig, TUN_H } from './camera.js';
// weather look (v4): mostly mood. rain = streak amount, len = streak length, fog = density factor, refl = wet-road factor
const WX = { clear: { rain: 0, fog: 0.75, refl: 0.35 }, drizzle: { rain: 0.55, len: 0.8, fog: 1, refl: 0.8 }, storm: { rain: 1, len: 1.5, fog: 1.15, refl: 1, bolt: 1 }, fog: { rain: 0, fog: 2.0, refl: 0.5, col: 0x232836 }, snow: { rain: 0.8, snow: 1, fog: 1.35, refl: 0.25, col: 0x1a1f2c } };

const CH = 200, STEP = 4; // chunk length, sample step (m)
// per-section look
export const LOOK = [
  { fog: 0x0b0d1f, fogK: 0.0105, sky: ['#05060d', '#1a0f33', '#5a1f5e'], neon: [0xff2bd6, 0x00e5ff, 0xff6a00, 0x7c4dff], lamp: 0xffc27a, bld: 1 },
  { fog: 0x0d0c18, fogK: 0.0085, sky: ['#04050b', '#1b1430', '#7a3a2a'], neon: [0xff9a2b, 0xffd23f, 0xff2d55], lamp: 0xffa040, bld: 0.6 },
  { fog: 0x06070c, fogK: 0.016, sky: ['#020205', '#0a0c18', '#1a2438'], neon: [0x7ee8ff, 0xffffff], lamp: 0xd8f0ff, bld: 0 },
  { fog: 0x0a0e14, fogK: 0.011, sky: ['#030508', '#0c1a24', '#2a4a4a'], neon: [0x39ff88, 0xff6a00, 0x00e5ff], lamp: 0xffb066, bld: 0.3 },
  { fog: 0x0a0b16, fogK: 0.0075, sky: ['#03040a', '#101836', '#2a3a7a'], neon: [0x3aa0ff, 0x39ff88, 0xff2d55], lamp: 0xc8d8ff, bld: 0.2 },
  { fog: 0x0a0c12, fogK: 0.013, sky: ['#020306', '#0d1220', '#2a2f40'], neon: [0xff2d55, 0x00e5ff], lamp: 0xffe0b0, bld: 0 },
];
const rnd = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); }
  return t;
}
function makeTextures() {
  let seed = 7; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const asphalt = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#1b1c22'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { const v = 20 + R() * 40 | 0; g.fillStyle = `rgba(${v},${v},${v + 6},${R() * 0.6})`; g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2); }
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(8,8,14,${0.25 + R() * 0.3})`; g.beginPath(); g.ellipse(R() * w, R() * h, 10 + R() * 40, 6 + R() * 20, R() * 3, 0, 7); g.fill(); } // puddles
  });
  asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping;
  const marks = canvasTex(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(235,235,225,.92)';
    [0.035, 0.965].forEach(x => g.fillRect(x * w - 3, 0, 6, h));
    [0.275, 0.5, 0.725].forEach(x => g.fillRect(x * w - 2.5, 0, 5, h * 0.5));
  });
  marks.wrapS = THREE.ClampToEdgeWrapping; marks.wrapT = THREE.RepeatWrapping;
  const win = canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#07080e'; g.fillRect(0, 0, w, h);
    for (let y = 6; y < h; y += 14) for (let x = 6; x < w; x += 12) { const r = R(); if (r < 0.34) { g.fillStyle = r < 0.07 ? '#7ee8ff' : r < 0.12 ? '#ff9ef0' : '#ffd59a'; g.globalAlpha = 0.35 + R() * 0.65; g.fillRect(x, y, 7, 8); } }
    g.globalAlpha = 1;
  });
  win.wrapS = win.wrapT = THREE.RepeatWrapping;
  // v4 building faces: dimmer, sparser, and different per archetype
  const face = (w, h, base, draw) => canvasTex(w, h, (g, W, H) => { g.fillStyle = base; g.fillRect(0, 0, W, H); draw(g, W, H); g.globalAlpha = 1; });
  const glassF = face(128, 512, '#0b1422', (g, W, H) => { const gr = g.createLinearGradient(0, 0, W, 0); gr.addColorStop(0, 'rgba(60,110,170,.25)'); gr.addColorStop(0.5, 'rgba(20,40,70,.05)'); gr.addColorStop(1, 'rgba(60,110,170,.18)'); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.fillStyle = 'rgba(140,190,255,.18)'; for (let x = 0; x < W; x += 16) g.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += 10) { g.fillRect(0, y, W, 1); if (R() < 0.12) { g.fillStyle = 'rgba(200,230,255,.55)'; g.fillRect((R() * 8 | 0) * 16 + 2, y + 2, 12, 6); g.fillStyle = 'rgba(140,190,255,.18)'; } } });
  const officeF = face(128, 256, '#0a0b10', (g, W, H) => { for (let y = 6; y < H; y += 14) for (let x = 6; x < W; x += 12) { const r = R(); g.fillStyle = r < 0.1 ? '#e8e2cf' : '#14161f'; g.globalAlpha = r < 0.1 ? 0.6 : 1; g.fillRect(x, y, 8, 8); } });
  const aptF = face(128, 128, '#14100e', (g, W, H) => { for (let y = 4; y < H; y += 16) { g.fillStyle = '#26201c'; g.globalAlpha = 1; g.fillRect(0, y + 11, W, 3); for (let x = 5; x < W; x += 15) { const r = R(); g.fillStyle = r < 0.22 ? '#ffb46a' : '#1a1512'; g.globalAlpha = r < 0.22 ? 0.65 : 1; g.fillRect(x, y, 9, 9); } } });
  const garageF = face(128, 64, '#101114', (g, W, H) => { for (let y = 0; y < H; y += 16) { g.fillStyle = '#3a3d44'; g.globalAlpha = 1; g.fillRect(0, y, W, 4); g.fillStyle = '#050608'; g.fillRect(0, y + 4, W, 12); for (let x = 8; x < W; x += 32) if (R() < 0.5) { g.fillStyle = '#9fd8ff'; g.globalAlpha = 0.5; g.fillRect(x, y + 8, 10, 2); } } });
  const ads = ['#ff2bd6', '#00e5ff', '#ffd23f'].map((c, i) => face(256, 128, '#07070c', (g, W, H) => { g.fillStyle = c; g.globalAlpha = 0.85; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.fillText(['NEON', 'NITRO', '24H'][i], W / 2, H / 2 + 18); g.lineWidth = 6; g.strokeStyle = c; g.strokeRect(8, 8, W - 16, H - 16); }));
  const zebra = canvasTex(256, 64, (g, w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(240,240,235,.95)'; for (let x = 4; x < w; x += 22) g.fillRect(x, 0, 12, h); });
  const tile = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#9aa2a8'; g.fillRect(0, 0, w, h); g.strokeStyle = '#6c7378'; g.lineWidth = 3; for (let i = 0; i <= 8; i++) { g.beginPath(); g.moveTo(0, i * 32); g.lineTo(w, i * 32); g.stroke(); g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, h); g.stroke(); } g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, h * 0.75, w, h * 0.25); });
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  const dot = canvasTex(64, 64, (g, w, h) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  const streak = canvasTex(32, 256, (g, w, h) => { const r = g.createLinearGradient(0, 0, 0, h); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(0.15, 'rgba(255,255,255,.9)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); const s = g.getImageData(0, 0, w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = 1 - Math.abs(x - w / 2) / (w / 2); s.data[(y * w + x) * 4 + 3] *= k * k; } g.putImageData(s, 0, 0); });
  const chevron = canvasTex(256, 96, (g, w, h) => { g.fillStyle = '#111'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffd23f'; for (let i = 0; i < 3; i++) { const x = 30 + i * 78; g.beginPath(); g.moveTo(x, 10); g.lineTo(x + 40, h / 2); g.lineTo(x, h - 10); g.lineTo(x + 22, h - 10); g.lineTo(x + 62, h / 2); g.lineTo(x + 22, 10); g.closePath(); g.fill(); } g.strokeStyle = '#ffd23f'; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6); });
  const container = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#888'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(0,0,0,.25)'; for (let x = 0; x < w; x += 6) g.fillRect(x, 0, 2, h); });
  return { asphalt, marks, win, zebra, tile, dot, streak, container, chevron, glassF, officeF, aptF, garageF, ads };
}
function skyTexture(cols) {
  return canvasTex(1024, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, cols[0]); gr.addColorStop(0.55, cols[1]); gr.addColorStop(1, cols[2]); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    let s = 3; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let x = 0; x < w;) { const bw = 10 + R() * 34, bh = 30 + R() * 140; g.fillStyle = '#05050b'; g.fillRect(x, h - bh, bw, bh); for (let k = 0; k < bh / 9; k++) if (R() < 0.35) { g.fillStyle = R() < 0.5 ? 'rgba(255,200,140,.6)' : 'rgba(140,220,255,.5)'; g.fillRect(x + 2 + R() * (bw - 5), h - bh + k * 9 + 3, 2, 3); } x += bw + R() * 4; }
  });
}

// ---------- ribbon geometry along the road ----------
// cols: array of functions (r, d) -> [x, y] giving each column's position; builds a strip with uv.u = col / (n-1), uv.v = d / vScale
function ribbon(d0, d1, cols, vScale = 1) {
  const rows = Math.max(2, Math.round((d1 - d0) / STEP) + 1), n = cols.length;
  const pos = new Float32Array(rows * n * 3), uv = new Float32Array(rows * n * 2), idx = [];
  for (let i = 0; i < rows; i++) {
    const d = d0 + (d1 - d0) * i / (rows - 1), r = roadAt(d);
    for (let j = 0; j < n; j++) { const [x, y] = cols[j](r, d); const k = i * n + j; pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = -d; uv[k * 2] = j / (n - 1); uv[k * 2 + 1] = d / vScale; }
  }
  for (let i = 0; i < rows - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j, b = a + 1, c = a + n, e = c + 1; idx.push(a, b, c, b, e, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// lateral extents of the drivable surface at a road sample, for main road / fork branches
const mainL = (r) => r.fork ? r.cx - CFG.halfW * (1 - r.fork.f) : r.cx - r.w;
const mainR = (r) => r.fork ? r.cx + CFG.halfW * (1 - r.fork.f) : r.cx + r.w;
const SURF = {
  main: [(r) => [mainL(r), r.y], (r) => [mainR(r), r.y]],
  l: [(r) => r.fork ? [r.fork.l.cx - r.fork.l.w, r.y] : [r.cx, r.y], (r) => r.fork ? [r.fork.l.cx + r.fork.l.w, r.y] : [r.cx, r.y]],
  r: [(r) => r.fork ? [r.fork.r.cx - r.fork.r.w, r.y] : [r.cx, r.y], (r) => r.fork ? [r.fork.r.cx + r.fork.r.w, r.y] : [r.cx, r.y]],
};
function edges(r) { // outer barrier lines [[xL,xR], ...]
  if (!r.fork) return [[r.cx - r.w, r.cx + r.w]];
  return [[r.fork.l.cx - r.fork.l.w, r.fork.l.cx + r.fork.l.w], [r.fork.r.cx - r.fork.r.w, r.fork.r.cx + r.fork.r.w]];
}

export function createScene(parent, quality0) {
  const T = makeTextures();
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  parent.prepend(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x070914); scene.fog = new THREE.FogExp2(0x0b0d1f, 0.0105);
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 600);
  const composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.8, 0.55, 0.62); composer.addPass(bloom);
  // grade pass: vignette, desaturate (slow-mo), red flash, chromatic shift
  const grade = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, desat: { value: 0 }, vig: { value: 0.35 }, red: { value: 0 }, ab: { value: 0 }, tint: { value: new THREE.Vector3(0, 0, 0) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform float desat, vig, red, ab; uniform vec3 tint; varying vec2 vUv;
      void main(){ vec2 c=vUv-.5; float r2=dot(c,c);
        vec3 col; if(ab>0.){ col=vec3(texture2D(tDiffuse,vUv+c*ab).r, texture2D(tDiffuse,vUv).g, texture2D(tDiffuse,vUv-c*ab).b);} else col=texture2D(tDiffuse,vUv).rgb;
        float l=dot(col,vec3(.299,.587,.114)); col=mix(col, vec3(l)*vec3(.8,.9,1.15), desat);
        col*=1.-vig*r2*2.2; col=mix(col, vec3(1.,.08,.2), min(.6,red)*smoothstep(.12,.5,r2)); col+=tint;
        gl_FragColor=vec4(col,1.); }`,
  });
  composer.addPass(grade); composer.addPass(new OutputPass());

  const hemi = new THREE.HemisphereLight(0x5a6aa8, 0x1a1a24, 0.9); scene.add(hemi);
  const moon = new THREE.DirectionalLight(0x99aaff, 0.55); moon.position.set(-20, 40, 10); scene.add(moon); scene.add(moon.target);

  // sky band follows the camera
  const skyMats = LOOK.map(L => new THREE.MeshBasicMaterial({ map: skyTexture(L.sky), fog: false, depthWrite: false, transparent: true, opacity: 0 }));
  const skies = skyMats.map(m => { const s = new THREE.Mesh(new THREE.PlaneGeometry(1400, 340), m); s.renderOrder = -10; scene.add(s); return s; });

  // ---------- materials ----------
  const roadMat = new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: 0.32, metalness: 0.35, color: 0xa8a8b8 });
  T.asphalt.repeat.set(1, 1);
  const markMat = new THREE.MeshStandardMaterial({ map: T.marks, transparent: true, roughness: 0.4, emissive: 0x777770, emissiveMap: T.marks, emissiveIntensity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const zebraMat = new THREE.MeshStandardMaterial({ map: T.zebra, transparent: true, roughness: 0.4, emissive: 0x666660, emissiveMap: T.zebra, emissiveIntensity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const barMat = new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide });
  const concrete = new THREE.MeshStandardMaterial({ color: 0x3a3d46, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide });
  const deckMat = new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: 0.35, metalness: 0.3, color: 0x9a9aaa });
  const groundMat = new THREE.MeshStandardMaterial({ color: 0x0c0d14, roughness: 0.92 });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x05080e, roughness: 0.08, metalness: 0.9 });
  const tunnelMat = new THREE.MeshStandardMaterial({ map: T.tile, color: 0x7a8088, roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide });
  const tunLightMat = new THREE.MeshBasicMaterial({ color: 0xd8f0ff, toneMapped: false });
  const bldMat = new THREE.MeshStandardMaterial({ color: 0x111320, roughness: 0.8, emissive: 0xffffff, emissiveMap: T.win, emissiveIntensity: 0.5, map: T.win });
  const bMat = (map, k, extra = {}) => new THREE.MeshStandardMaterial({ color: 0x9aa0b0, roughness: 0.7, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: k, map, ...extra });
  const BMAT = { glass: bMat(T.glassF, 0.55, { roughness: 0.25, metalness: 0.6, color: 0x8090b0 }), office: bMat(T.officeF, 0.5), apt: bMat(T.aptF, 0.55, { color: 0xb0a090 }), garage: bMat(T.garageF, 0.5), roof: new THREE.MeshStandardMaterial({ color: 0x1a1c24, roughness: 0.9 }) };
  const adMats = T.ads.map(t => new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: 0xbbbbbb, side: THREE.DoubleSide }));
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2d36, metalness: 0.7, roughness: 0.4 });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffc27a, toneMapped: false });
  const contMat = new THREE.MeshStandardMaterial({ map: T.container, roughness: 0.6, metalness: 0.4 });
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xd8a020, roughness: 0.5, metalness: 0.5 });
  const redBlink = new THREE.MeshBasicMaterial({ color: 0xff2030, toneMapped: false });
  const cableMat = new THREE.MeshBasicMaterial({ color: 0x9aa0b0, transparent: true, opacity: 0.55 });
  const neonMats = {}; const neonMat = (c) => neonMats[c] || (neonMats[c] = new THREE.MeshBasicMaterial({ color: c, toneMapped: false, side: THREE.DoubleSide }));
  const streakMats = {}; const streakMat = (c) => streakMats[c] || (streakMats[c] = new THREE.MeshBasicMaterial({ map: T.streak, color: c, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 }));

  // ---------- wet reflection (high tier): planar reflection sampled by the road shader ----------
  let reflBase = 0, refl = null; const reflUni = { tRefl: { value: null }, reflM: { value: new THREE.Matrix4() }, reflK: { value: 0 } };
  const wet = (mat, k) => {
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, reflUni);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 reflM; varying vec4 vRefl;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRefl = reflM * modelMatrix * vec4(transformed,1.0);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D tRefl; uniform float reflK; varying vec4 vRefl;')
        .replace('#include <opaque_fragment>', `if(reflK>0.){ vec2 ruv=vRefl.xy/vRefl.w; float n=texture2D(map, vMapUv*3.1).r; ruv.x+= (n-.45)*.025; vec3 rc=texture2D(tRefl, ruv).rgb; outgoingLight += rc*reflK*${k.toFixed(2)}*(0.55+n); }\n#include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'wet' + k;
  };
  wet(roadMat, 1.0); wet(deckMat, 0.8);
  function setupReflector(q) {
    if (refl) { refl.dispose(); refl = null; }
    if (q !== 'high') { reflUni.reflK.value = 0; return; }
    refl = new Reflector(new THREE.PlaneGeometry(10, 10), { textureWidth: Math.floor(innerWidth * 0.5), textureHeight: Math.floor(innerHeight * 0.5), clipBias: 0.02 });
    refl.rotation.x = -Math.PI / 2; reflUni.tRefl.value = refl.getRenderTarget().texture; reflUni.reflK.value = 0.3; reflBase = 0.3;
  }

  // ---------- chunks ----------
  const chunks = new Map(); let crossings = [], crossKey = '';
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  function inst(geo, mat, mats) { const m = new THREE.InstancedMesh(geo, mat, mats.length); mats.forEach((x, i) => m.setMatrixAt(i, x)); m.frustumCulled = false; return m; }
  const M = (x, y, z, sx, sy, sz, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(sx, sy, sz));
  const chevG = new THREE.PlaneGeometry(1, 1);
  const chevMatR = new THREE.MeshBasicMaterial({ map: T.chevron, toneMapped: false, side: THREE.DoubleSide, color: 0xffffff });
  const chevTexL = T.chevron.clone(); chevTexL.wrapS = THREE.RepeatWrapping; chevTexL.repeat.x = -1; chevTexL.needsUpdate = true;
  const chevMatL = new THREE.MeshBasicMaterial({ map: chevTexL, toneMapped: false, side: THREE.DoubleSide, color: 0xffffff });
  function buildChunk(ci) {
    const d0 = ci * CH, d1 = Math.min(TOTAL + 400, d0 + CH), g = new THREE.Group(); g.userData.ci = ci;
    const r0 = roadAt(d0), sec = r0.sec, L = LOOK[sec];
    // road surfaces (main + fork branches)
    const hasFork = (FORK.d0 < d1 && FORK.d0 + FORK.len > d0);
    for (const k of hasFork ? ['main', 'l', 'r'] : ['main']) {
      const surf = SURF[k];
      const rg = ribbon(d0, d1, [surf[0], (r) => { const a = surf[0](r), b = surf[1](r); return [(a[0] + b[0]) / 2, a[1]]; }, surf[1]], 24);
      // asphalt uv: u across 1 tile per ~17 m width, v already d/24
      const road = new THREE.Mesh(rg, roadMat); road.receiveShadow = false; g.add(road);
      const mk = new THREE.Mesh(ribbon(d0, d1, [(r) => { const a = surf[0](r); return [a[0] + 0.25, a[1] + 0.02]; }, (r) => { const b = surf[1](r); return [b[0] - 0.25, b[1] + 0.02]; }], 12), markMat); g.add(mk);
    }
    // ground / water either side
    const water = sec === 5 || (sec === 2 && false);
    const gnd = ribbon(d0, d1, [(r) => [r.cx - 260, r.y - (water ? 6 : 0.2)], (r) => [r.cx - CFG.halfW - 1.5, r.y - (water ? 6 : 0.2)]]);
    const gnd2 = ribbon(d0, d1, [(r) => [r.cx + CFG.halfW + 1.5, r.y - (water ? 6 : 0.2)], (r) => [r.cx + 260, r.y - (water ? 6 : 0.2)]]);
    const gm = water ? waterMat : groundMat; g.add(new THREE.Mesh(gnd, gm), new THREE.Mesh(gnd2, gm));
    if (hasFork) { // median ground between branches
      const md = ribbon(d0, d1, [(r) => r.fork ? [r.fork.l.cx + r.fork.l.w + 0.4, r.y - 0.05] : [r.cx, r.y - 0.3], (r) => r.fork ? [r.fork.r.cx - r.fork.r.w - 0.4, r.y - 0.05] : [r.cx, r.y - 0.3]]);
      g.add(new THREE.Mesh(md, groundMat));
    }
    // barriers: vertical strips at each edge (inner and outer faces)
    const barCols = (side, bi) => [(r) => { const e = edges(r)[Math.min(bi, edges(r).length - 1)]; return [e[side] + (side ? 0.25 : -0.25), r.y]; }, (r) => { const e = edges(r)[Math.min(bi, edges(r).length - 1)]; return [e[side] + (side ? 0.25 : -0.25), r.y + 0.95]; }];
    for (const bi of hasFork ? [0, 1] : [0]) for (const side of [0, 1]) {
      const cols = barCols(side, bi); const gm1 = ribbon(d0, d1, side ? cols : [cols[1], cols[0]]); const mb = new THREE.Mesh(gm1, barMat); g.add(mb);
    }
    // upper deck (section 1): slab at y2 where present
    if (sec === 1 || roadAt(d1).sec === 1) {
      let a = null;
      for (let d = d0; d <= d1; d += STEP) {
        const on = roadAt(d).y2 != null;
        if (on && a == null) a = d;
        if ((!on || d + STEP > d1) && a != null) {
          const b = on ? d : d - STEP; if (b - a >= STEP) addDeck(g, a, b, a === d0 ? false : true, !on);
          a = null;
        }
      }
    }
    // tunnel (section 2 interior)
    if (sec === 2 || roadAt(d1).sec === 2) {
      let a = null;
      for (let d = d0; d <= d1; d += STEP) { const on = roadAt(d).tunnel; if (on && a == null) a = d; if ((!on || d + STEP > d1) && a != null) { addTunnel(g, a, on ? d : d - STEP, roadAt(a - STEP).tunnel === false, !on); a = null; } }
    }
    // crosswalks
    for (const c of crossings) if (c.d >= d0 && c.d < d1) {
      const zg = ribbon(c.d - 2.5, c.d + 2.5, [(r) => [r.cx - r.w + 0.4, r.y + 0.025], (r) => [r.cx + r.w - 0.4, r.y + 0.025]], 5);
      const uv = zg.getAttribute('uv'); for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 6, uv.getY(i)); T.zebra.wrapS = THREE.RepeatWrapping;
      g.add(new THREE.Mesh(zg, zebraMat));
      // traffic light poles with red/green heads
      const r = roadAt(c.d);
      for (const s of [-1, 1]) { const x = r.cx + s * (r.w + 1.2); const p = new THREE.Mesh(cyl, poleMat); p.scale.set(0.16, 5, 0.16); p.position.set(x, r.y + 2.5, -c.d - 3); g.add(p); const h = new THREE.Mesh(box, neonMat(0xff2030)); h.scale.set(0.35, 0.35, 0.2); h.position.set(x, r.y + 4.6, -c.d - 3); h.userData.signal = true; g.add(h); }
    }
    // lamps every 40 m both sides (not in tunnel)
    const poles = [], arms = [], bulbs = [], streaks = [];
    for (let d = Math.ceil(d0 / 40) * 40; d < d1; d += 40) {
      const r = roadAt(d); if (r.tunnel) continue;
      for (const s of [-1, 1]) {
        const e = edges(r), ex = s < 0 ? e[0][0] : e[e.length - 1][1], x = ex + s * 0.9, top = (r.y2 != null ? r.y2 : r.y) + 8.5;
        poles.push(M(x, (top + r.y) / 2, -d, 0.2, top - r.y, 0.2)); arms.push(M(x - s * 1.4, top, -d, 2.8, 0.14, 0.3)); bulbs.push(M(x - s * 2.2, top - 0.12, -d, 1.0, 0.12, 0.45));
        streaks.push({ x: x - s * 2.2, y: (r.y2 != null ? r.y2 : r.y) + 0.04, d });
      }
    }
    if (poles.length) { g.add(inst(cyl, poleMat, poles), inst(box, poleMat, arms)); const bm = inst(box, bulbMat, bulbs); g.add(bm); g.userData.lamps = streaks; }
    // bend warning chevrons on the outside of every real bend (readable ~2 s ahead: tells you which way to lean)
    { const cl = [], cr = [];
      for (let d = Math.ceil(d0 / 14) * 14; d < d1; d += 14) { const k = curvAt(d); if (Math.abs(k) < 0.0035) continue; const r = roadAt(d); const s = k > 0 ? -1 : 1, h = headingAt(d);
        const y = (r.y2 != null ? r.y2 : r.y) + 1.5; (k > 0 ? cr : cl).push(M(r.cx + s * (r.w + 0.9), y, -d, 2.6, 1.0, 1, -h)); }
      if (cr.length) g.add(inst(chevG, chevMatR, cr)); if (cl.length) g.add(inst(chevG, chevMatL, cl)); }
    // fake lamp reflections on wet road (both tiers; the cheap part of "wet")
    if (streaks.length) { const sm = streaks.map(s => M(s.x, s.y, -s.d + 6, 2.2, 1, 14)); const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2); g.add(inst(sg, streakMat(L.lamp), sm)); }
    // section props
    props(g, d0, d1, sec, ci);
    g.traverse(o => { if (o.isMesh) o.matrixAutoUpdate = false, o.updateMatrix(); });
    scene.add(g); return g;
  }
  function addDeck(g, a, b, rampStart, rampEnd) {
    const top = (r) => r.y2 != null ? r.y2 : r.y + CFG.upperH;
    g.add(new THREE.Mesh(ribbon(a, b, [(r) => [r.cx - r.w, top(r)], (r) => [r.cx + r.w, top(r)]], 24), deckMat));
    g.add(new THREE.Mesh(ribbon(a, b, [(r) => [r.cx - r.w + 0.25, top(r) + 0.02], (r) => [r.cx + r.w - 0.25, top(r) + 0.02]], 12), markMat));
    g.add(new THREE.Mesh(ribbon(a, b, [(r) => [r.cx + r.w + 0.6, top(r) - 0.9], (r) => [r.cx - r.w - 0.6, top(r) - 0.9]]), concrete)); // underside
    for (const s of [-1, 1]) { // deck side faces + barriers
      const c1 = (r) => [r.cx + s * (r.w + 0.6), top(r) - 0.9], c2 = (r) => [r.cx + s * (r.w + 0.6), top(r) + 0.95];
      g.add(new THREE.Mesh(ribbon(a, b, s > 0 ? [c1, c2] : [c2, c1]), concrete));
      const i1 = (r) => [r.cx + s * (r.w + 0.25), top(r)], i2 = (r) => [r.cx + s * (r.w + 0.25), top(r) + 0.95];
      g.add(new THREE.Mesh(ribbon(a, b, s > 0 ? [i2, i1] : [i1, i2]), barMat));
    }
    const pil = []; for (let d = Math.ceil(a / 30) * 30; d <= b; d += 30) { const r = roadAt(d); for (const s of [-1, 1]) pil.push(M(r.cx + s * (r.w + 0.2), (r.y + top(r)) / 2, -d, 0.9, top(r) - r.y, 0.9)); }
    if (pil.length) g.add(inst(box, concrete, pil));
    // chevron neon at deck lips so you can read where to jump on / where it ends
    for (const [d, end] of [[a, false], [b, true]]) if (end ? rampEnd : rampStart) { const r = roadAt(d); const m = new THREE.Mesh(box, neonMat(end ? 0xff2d55 : 0xffd23f)); m.scale.set(r.w * 2, 0.18, 0.18); m.position.set(r.cx, top(r) - 0.8, -d); g.add(m); }
  }
  function addTunnel(g, a, b, portalA, portalB) {
    const H = TUN_H;
    for (const s of [-1, 1]) { const c1 = (r) => [r.cx + s * (r.w + 0.7), r.y - 0.2], c2 = (r) => [r.cx + s * (r.w + 0.7), r.y + H]; const rg = ribbon(a, b, s > 0 ? [c2, c1] : [c1, c2], 6); g.add(new THREE.Mesh(rg, tunnelMat)); }
    g.add(new THREE.Mesh(ribbon(a, b, [(r) => [r.cx + r.w + 0.7, r.y + H], (r) => [r.cx - r.w - 0.7, r.y + H]]), concrete));
    // ceiling light strips (two rows), with gaps that some chunks flicker
    for (const s of [-0.45, 0.45]) { const lg = []; for (let d = Math.ceil(a / 12) * 12; d < b; d += 12) { const r = roadAt(d); lg.push(M(r.cx + s * r.w, r.y + H - 0.1, -d, 0.5, 0.1, 6)); } if (lg.length) { const m = inst(box, tunLightMat, lg); m.userData.flicker = true; g.add(m); } }
    const st = []; for (let d = Math.ceil(a / 12) * 12; d < b; d += 12) { const r = roadAt(d); for (const s of [-0.45, 0.45]) st.push(M(r.cx + s * r.w, r.y + 0.03, -d + 4, 1.4, 1, 12)); }
    const sg = new THREE.PlaneGeometry(1, 1); sg.rotateX(-Math.PI / 2); if (st.length) g.add(inst(sg, streakMat(0xb8e0ff), st));
    for (const [d, on] of [[a, portalA], [b, portalB]]) if (on) { const r = roadAt(d); const f = new THREE.Mesh(box, concrete); f.scale.set(r.w * 2 + 8, 4, 2); f.position.set(r.cx, r.y + H + 2, -d); g.add(f); const n = new THREE.Mesh(box, neonMat(0x7ee8ff)); n.scale.set(r.w * 2, 0.25, 0.1); n.position.set(r.cx, r.y + H + 0.4, -d + 1.05); g.add(n); }
  }
  function props(g, d0, d1, sec, ci) {
    const L = LOOK[sec], bld = [], neon = [];
    const rr = (k) => rnd(ci * 97 + k);
    // five archetypes; neon only on some (v4: dimmer + varied so the road stays readable)
    const by = { glass: [], office: [], apt: [], garage: [], roof: [] }, ads = [[], [], []];
    if (L.bld > 0) for (let i = 0; i < 14; i++) {
      if (rr(i) > L.bld + 0.2) continue;
      const d = d0 + (i / 14) * CH + rr(i + 50) * 8, r = roadAt(d), s = i % 2 ? 1 : -1, kind = (rr(i + 11) * 5) | 0, big = sec === 0;
      let w = 8 + rr(i + 1) * 10, h, dp = 10 + rr(i + 3) * 8;
      if (kind === 0) { w = 7 + rr(i + 1) * 5; h = (big ? 45 : 22) + rr(i + 2) * (big ? 50 : 20); } // glass tower: tall, slim
      else if (kind === 1) h = (big ? 24 : 12) + rr(i + 2) * (big ? 30 : 14); // stepped office
      else if (kind === 2) h = 12 + rr(i + 2) * 14; // billboard roof
      else if (kind === 3) { w = 16 + rr(i + 1) * 10; h = 7 + rr(i + 2) * 5; dp = 18; } // parking garage
      else h = 10 + rr(i + 2) * 12; // old apartment
      const x = r.cx + s * (CFG.halfW + 6 + w / 2 + rr(i + 4) * 10), y0 = r.y - 1;
      if (kind === 0) by.glass.push(M(x, y0 + h / 2, -d, w, h, w));
      else if (kind === 1) { by.office.push(M(x, y0 + h * 0.3, -d, w, h * 0.6, dp)); by.office.push(M(x, y0 + h * 0.6 + h * 0.2, -d, w * 0.72, h * 0.4, dp * 0.72)); by.office.push(M(x, y0 + h + h * 0.1, -d, w * 0.45, h * 0.2, dp * 0.45)); }
      else if (kind === 2) { by.apt.push(M(x, y0 + h / 2, -d, w, h, dp)); const ai = (rr(i + 12) * 3) | 0; ads[ai].push(M(x, y0 + h + 3.2, -d, 0.2, 5, Math.min(w, 11), Math.PI / 2 * 0 )); by.roof.push(M(x, y0 + h + 0.6, -d, 0.4, 1.2, 0.4)); }
      else if (kind === 3) by.garage.push(M(x, y0 + h / 2, -d, w, h, dp));
      else by.apt.push(M(x, y0 + h / 2, -d, w, h, dp));
      if ((kind === 0 || kind === 1) && rr(i + 5) < 0.3) neon.push({ x: x - s * (w / 2 + 0.05), y: r.y + 4 + rr(i + 6) * Math.min(h - 6, 20), d, c: L.neon[(rr(i + 7) * L.neon.length) | 0], s, w: 2 + rr(i + 8) * 4, h: 0.4 + rr(i + 9) * 2 });
    }
    for (const k in by) if (by[k].length) g.add(inst(box, BMAT[k], by[k]));
    ads.forEach((a, k) => { if (a.length) g.add(inst(box, adMats[k], a)); });
    for (const n of neon) { const p = new THREE.Mesh(box, neonMat(n.c)); p.scale.set(0.12, n.h, n.w); p.position.set(n.x, n.y, -n.d); g.add(p); }
    if (sec === 3) { // harbor: container stacks + cranes with blinking lights
      const ct = [], cols = [0xc23b22, 0x2c6fbb, 0x2f8f4e, 0xd8a020, 0x777777];
      for (let i = 0; i < 18; i++) { const d = d0 + rr(i) * CH, r = roadAt(d), s = i % 2 ? 1 : -1, x = r.cx + s * (CFG.halfW + 8 + rr(i + 20) * 40), st = 1 + (rr(i + 40) * 4 | 0); for (let k = 0; k < st; k++) { const m = M(x, r.y + 1.3 + k * 2.6, -d, 2.5, 2.6, 12); ct.push([m, cols[(rr(i * 3 + k) * 5) | 0]]); } }
      const byC = {}; ct.forEach(([m, c]) => (byC[c] = byC[c] || []).push(m));
      for (const c in byC) { const mt = contMat.clone(); mt.color.setHex(+c); const im = inst(box, mt, byC[c]); im.userData.ownMat = true; g.add(im); }
      if (ci % 2 === 0) { const d = d0 + 100, r = roadAt(d), s = ci % 4 ? 1 : -1, x = r.cx + s * (CFG.halfW + 18);
        const parts = [M(x - 6, r.y + 14, -d, 1.2, 28, 1.2), M(x + 6, r.y + 14, -d, 1.2, 28, 1.2), M(x - 6, r.y + 14, -d - 10, 1.2, 28, 1.2), M(x + 6, r.y + 14, -d - 10, 1.2, 28, 1.2), M(x - s * 14, r.y + 28, -d - 5, 50, 1.6, 2.2)];
        g.add(inst(box, craneMat, parts)); const bl = new THREE.Mesh(box, redBlink); bl.scale.setScalar(0.6); bl.position.set(x - s * 38, r.y + 29, -d - 5); bl.userData.blink = true; g.add(bl); }
    }
    if (sec === 4) { // airport: rows of runway lights off to the side
      const lt = []; for (let d = Math.ceil(d0 / 10) * 10; d < d1; d += 10) { const r = roadAt(d); lt.push(M(r.cx + 70, r.y + 0.1, -d, 0.4, 0.2, 0.4)); lt.push(M(r.cx + 115, r.y + 0.1, -d, 0.4, 0.2, 0.4)); }
      g.add(inst(box, neonMat(0x3aa0ff), lt)); const gl = []; for (let d = Math.ceil(d0 / 20) * 20; d < d1; d += 20) { const r = roadAt(d); gl.push(M(r.cx + 92, r.y + 0.1, -d, 0.5, 0.2, 0.5)); } g.add(inst(box, neonMat(0x39ff88), gl));
      const tw = roadAt(d0 + 60); if (ci % 5 === 0) { const t = new THREE.Mesh(box, concrete); t.scale.set(8, 30, 8); t.position.set(tw.cx - 60, tw.y + 15, -(d0 + 60)); g.add(t); const c = new THREE.Mesh(box, neonMat(0x39ff88)); c.scale.set(10, 4, 10); c.position.set(tw.cx - 60, tw.y + 32, -(d0 + 60)); g.add(c); }
    }
    if (sec === 5) { // cable-stayed bridge towers every 400 m + cables
      for (let d = Math.ceil(d0 / 400) * 400; d < d1; d += 400) {
        const r = roadAt(d); const parts = []; for (const s of [-1, 1]) parts.push(M(r.cx + s * (r.w + 2), r.y + 22, -d, 1.6, 50, 2.4));
        parts.push(M(r.cx, r.y + 46, -d, r.w * 2 + 6, 1.6, 2.4)); g.add(inst(box, concrete, parts));
        for (const s of [-1, 1]) { const b = new THREE.Mesh(box, redBlink); b.scale.setScalar(0.7); b.position.set(r.cx + s * (r.w + 2), r.y + 47.5, -d); b.userData.blink = true; g.add(b);
          const pts = []; for (let k = 1; k <= 8; k++) for (const dir of [-1, 1]) { const dd = d + dir * k * 22, rq = roadAt(dd); pts.push(r.cx + s * (r.w + 2), r.y + 44 - k * 2.5, -d, rq.cx + s * (rq.w + 1.2), rq.y + 1, -dd); }
          const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.add(new THREE.LineSegments(cg, cableMat)); }
      }
    }
  }
  function dropChunk(ci, g) { scene.remove(g); g.traverse(o => { if (o.geometry && o.geometry !== box && o.geometry !== cyl && o.geometry !== chevG) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); if (o.material && o.userData.ownMat) o.material.dispose(); }); chunks.delete(ci); }
  function updateChunks(camD) {
    const lo = Math.floor((camD - 120) / CH), hi = Math.floor((camD + 520) / CH);
    for (const [ci, g] of chunks) if (ci < lo || ci > hi) dropChunk(ci, g);
    let built = 0;
    for (let ci = lo; ci <= hi; ci++) if (!chunks.has(ci) && ci >= -1 && (built++ < 2 || ci <= lo + 2)) chunks.set(ci, buildChunk(ci));
  }

  // ---------- dynamic lights: a few point lights placed on the nearest lamps ahead ----------
  let lampLights = [];
  function setupLights(q) { lampLights.forEach(l => scene.remove(l)); lampLights = []; for (let i = 0; i < (q === 'high' ? 6 : 3); i++) { const l = new THREE.PointLight(0xffb066, 40, 30, 1.6); scene.add(l); lampLights.push(l); } }

  // ---------- rain ----------
  let rain = null, rainN = 0, rainPos = null;
  function setupRain(q) {
    if (rain) scene.remove(rain); rainN = q === 'high' ? 900 : 400; rainPos = new Float32Array(rainN * 6);
    for (let i = 0; i < rainN; i++) { const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = -Math.random() * 90 + 10; rainPos.set([x, y, z, x + 0.05, y - 0.9, z + 0.25], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x9fb6ff, transparent: true, opacity: 0.25 })); rain.frustumCulled = false; scene.add(rain);
  }

  let quality = quality0;
  function setQuality(q) {
    quality = q; renderer.setPixelRatio(q === 'high' ? Math.min(devicePixelRatio || 1, 1.5) : 1);
    bloom.strength = q === 'high' ? 0.8 : 0.65; setupReflector(q); setupLights(q); setupRain(q); resize();
  }
  function resize() {
    const w = innerWidth, h = innerHeight; renderer.setSize(w, h); composer.setSize(w, h); bloom.resolution.set(w / 2, h / 2);
    camera.aspect = w / h; camera.fov = w < h ? 72 : 56; camera.updateProjectionMatrix();
    if (refl) refl.getRenderTarget().setSize(Math.floor(w * 0.5), Math.floor(h * 0.5));
  }
  addEventListener('resize', resize);
  setQuality(quality);

  let curSec = -1, lookBlend = 0, flickT = 0;
  const fogCol = new THREE.Color(), tmpV = new THREE.Vector3();
  const wxK = { refl: 1 }; let boltT = 4, boltF = 0;
  // camera rig state
  const cam = { x: 0, y: 6, z: 14, d: 0, lx: 0, ly: 0, lz: 0, fovAdd: 0, shake: 0, lift: 0, roll: 0, under: 0, chase: 0 };
  function update(world, focus, dt, time) {
    const fd = focus ? focus.d : 0, fx = focus ? focus.x : 0, fy = focus ? focus.y : 0;
    const cw = world.crossings || [], ck = cw.length + ':' + (cw[0] ? cw[0].d : 0) + ':' + (cw.length ? cw[cw.length - 1].d : 0);
    if (ck !== crossKey) { crossKey = ck; crossings = cw; for (const [ci, g] of chunks) dropChunk(ci, g); } else crossings = cw;
    updateChunks(fd);
    // section look blend
    const r = roadAt(Math.max(0, fd)), sec = r.sec;
    if (sec !== curSec) { curSec = sec; }
    const L = LOOK[sec], wx = WX[weatherAt(world, sec)] || WX.clear; fogCol.setHex(wx.col && !r.tunnel ? wx.col : L.fog); scene.fog.color.lerp(fogCol, Math.min(1, dt * 1.5)); scene.background.copy(scene.fog.color);
    scene.fog.density += ((r.tunnel ? 0.02 : L.fogK * wx.fog) - scene.fog.density) * Math.min(1, dt * 1.5);
    wxK.refl += (wx.refl - wxK.refl) * Math.min(1, dt); if (reflBase) reflUni.reflK.value = reflBase * wxK.refl; for (const k in streakMats) streakMats[k].opacity = 0.32 * (0.4 + 0.6 * wxK.refl);
    // storm lightning: a brief bright flash (also lights up the road, so it never hides attacks)
    if (wx.bolt && !r.tunnel) { boltT -= dt; if (boltT <= 0) { boltT = 5 + Math.random() * 7; boltF = 0.35; try { dispatchEvent(new Event('nc:thunder')); } catch (e) {} } }
    boltF = Math.max(0, boltF - dt); hemi.intensity = 0.9 + (boltF > 0 ? (Math.sin(boltF * 60) > 0 ? 3.5 : 1.2) : 0);
    skies.forEach((s, i) => { s.material.opacity += ((i === sec && !r.tunnel ? 1 : 0) - s.material.opacity) * Math.min(1, dt * 1.2); s.visible = s.material.opacity > 0.01; s.position.set(r.cx, r.y + 70, -fd - 420); });
    scene.environmentIntensity = r.tunnel ? 0.25 : 0.55;
    // camera: behind and above, following the road's heading (render/camera.js keeps it out of tunnel/deck geometry)
    const o = rig(world, focus, cam, dt, api.lookBack); cam.z = -o.d;
    camera.position.set(o.x + (Math.random() - 0.5) * cam.shake, o.y + (Math.random() - 0.5) * cam.shake, -o.d);
    camera.lookAt(o.lx, o.ly, -o.ld);
    if (!api.lookBack) camera.rotation.z += cam.roll;
    camera.fov += ((innerWidth < innerHeight ? 72 : 56) + cam.fovAdd - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
    cam.shake = Math.max(0, cam.shake - dt * 2.5);
    // lamp lights: nearest lamps ahead of the camera
    const lamps = []; for (const g of chunks.values()) if (g.userData.lamps) for (const l of g.userData.lamps) if (l.d > fd - 10 && l.d < fd + 90) lamps.push(l);
    lamps.sort((a, b) => a.d - b.d);
    lampLights.forEach((l, i) => { const s = lamps[i]; if (s) { l.intensity = 40; l.position.set(s.x, s.y + 7.5, -s.d); l.color.setHex(L.lamp); } else l.intensity = 0; }); // never toggle .visible: a changing light count recompiles every lit shader (big hitch on phones)
    moon.position.set(fx - 20, 40, -fd + 10); moon.target.position.set(fx, 0, -fd - 20);
    // rain around camera
    if (rain) { const snow = !!wx.snow, fall = dt * (snow ? 6 : 38), ps = rainPos, sp = focus ? focus.speed * dt : 0, ln = snow ? 0.32 : 0.9 * (wx.len || 1);
      rain.material.opacity = r.tunnel ? 0 : snow ? 0.95 : 0.12 + wx.rain * 0.18; rain.material.color.setHex(snow ? 0xffffff : 0x9fb6ff); rain.visible = wx.rain > 0 && !r.tunnel;
      rain.geometry.setDrawRange(0, Math.floor(rainN * Math.min(1, wx.rain || 0)) * 2);
      for (let i = 0; i < rainN; i++) { const o = i * 6; ps[o + 1] -= fall; ps[o + 4] -= fall; ps[o + 2] += sp * 0.2; ps[o + 5] += sp * 0.2; if (ps[o + 1] < cam.y - 8 || ps[o + 2] > cam.z + 8) { const x = cam.x + (Math.random() - 0.5) * 50, y = cam.y + 4 + Math.random() * 18, z = cam.z - 8 - Math.random() * 80; ps.set([x, y, z, x + 0.05, y - ln - sp * 0.02, z + 0.25 * ln + sp * 0.03], o); } }
      rain.geometry.attributes.position.needsUpdate = true; }
    // blinkers / flicker
    flickT += dt; const blinkOn = (time % 1.2) < 0.25;
    for (const g of chunks.values()) g.children.forEach(o => { if (o.userData.blink) o.visible = blinkOn; if (o.userData.flicker) o.visible = !(Math.sin(time * 37 + g.userData.ci) > 0.97); if (o.userData.signal) o.material = neonMat(((time / 6) % 1) < 0.5 ? 0xff2030 : 0x39ff88); });
    // reflection: plane at the road under the focus, tilted to the slope
    if (refl) {
      const slope = Math.atan2(roadAt(fd + 15).y - roadAt(fd - 15).y, 30);
      refl.position.set(r.cx, r.y + 0.01, -fd); refl.rotation.set(-Math.PI / 2 + slope, 0, 0); refl.updateMatrixWorld();
      // reflM maps world positions to the reflection texture: Reflector.textureMatrix already includes refl.matrixWorld
      reflUni.reflM.value.copy(refl.material.uniforms.textureMatrix.value).multiply(tmpV && new THREE.Matrix4().copy(refl.matrixWorld).invert());
    }
  }
  function render() {
    if (refl) { refl.visible = true; refl.onBeforeRender(renderer, scene, camera); reflUni.reflM.value.copy(refl.material.uniforms.textureMatrix.value).multiply(new THREE.Matrix4().copy(refl.matrixWorld).invert()); refl.visible = false; }
    composer.render();
  }
  const api = { lookBack: false, renderer, scene, camera, composer, grade, bloom, cam, update, render, setQuality, get quality() { return quality; }, T, neonMat, resize, chunks, buildChunk, dropChunk, CH };
  return api;
}
