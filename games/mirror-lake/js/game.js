// game.js — 倒影湖 (Reflection Lake): loop, input, boat, camera, lanterns, twist choreography, HUD.
import * as THREE from 'three';
import { createWorld } from './world.js';
import { createAudio } from './audio.js';

// ------------------------------------------------------------------ helpers
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
// picture quality: 'high' (精緻) | 'low' (省電) | 'basic' (相容, no post-processing). ?q= overrides the saved choice.
const Q_ORDER = ['high', 'low', 'basic'], Q_NAME = { high: '精緻', low: '省電', basic: '相容' };
let qChoice = 'high';
try { qChoice = localStorage.getItem('daoyinghu.quality') || 'high'; } catch (e) { /* private mode */ }
if (Q_ORDER.includes(params.get('q'))) qChoice = params.get('q');
if (!Q_ORDER.includes(qChoice)) qChoice = 'high';
const SKIP = Math.max(0, Math.min(6, parseInt(params.get('skip') || '0', 10) || 0));
const JUMP = (params.get('state') || '').toLowerCase(); // seek | mirror | ending
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = (t) => 1 - Math.pow(1 - clamp01(t), 3);
const easeIn = (t) => Math.pow(clamp01(t), 3);
const easeInOut = (t) => { t = clamp01(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const sineInOut = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(t));
const smooth = (rate, dt) => 1 - Math.exp(-rate * dt);
const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
const DEG = Math.PI / 180;
const keyframes = (kf, t) => {
  if (t <= kf[0][0]) return kf[0][1];
  for (let i = 1; i < kf.length; i++) {
    if (t <= kf[i][0]) { const [t0, v0] = kf[i - 1], [t1, v1] = kf[i]; return lerp(v0, v1, (t - t0) / (t1 - t0)); }
  }
  return kf[kf.length - 1][1];
};
const CN = ['', '一', '二', '三', '四', '五', '六', '七'];
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const hyp = Math.hypot;
const isTouch = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;

// ------------------------------------------------------------------ tuning (core.md)
const STROKE_PEAK = 9.0;          // m/s² — core.md says 4.2, but that cannot reach the stated 3.6 m/s max with the given drag
const MAX_V = 3.6;
const BOAT_R = 1.1;
const PICK_R = 2.2;

// ------------------------------------------------------------------ globals
let renderer, scene, camera, world, audio;
let W = innerWidth, H = innerHeight;
let PR = Math.min(window.devicePixelRatio || 1, 1.75);
let L, S7, M7, LAMP_Y, R_LAKE;
let clock = 0, lastT = 0, paused = false, muted = false, playStartClock = 0;
let state = 'LOADING', st = 0, fired = {};
let n = 0;                              // lanterns collected (0..7)
let lastPickup = 0, tP1 = -1, tP5 = -1;

// boat
let bx = 0, bz = 0, vx = 0, vz = 0, yaw = 0, yawRate = 0, vF = 0, boatRoll = 0;
let rowMul = 1, locked = true;
let strokeOn = false, strokeP = 0, strokes = 0, rowingTime = 0, steerTime = 0, stillTime = 0, drivePitch = 0;
let oarL = { s: 0.3, d: 0.2 }, oarR = { s: 0.3, d: 0.2 };
let edgeContact = false, bumpCooldown = 0;

// ------------------------------------------------------------------ DOM faders (driven by the game clock)
function makeFader(el) {
  el.style.transition = 'none';
  return {
    el, start: -1, hold: 0, fade: 0.6, outAt: -1, text: '',
    show(text, hold = 2, fade = 0.6) {
      this.text = text; el.textContent = text; this.start = clock; this.hold = hold; this.fade = fade; this.outAt = -1;
    },
    hide() { if (this.start >= 0 && this.outAt < 0) this.outAt = clock; },
    active() { return this.start >= 0; },
    update() {
      if (this.start < 0) { el.style.opacity = 0; return; }
      const t = clock - this.start, f = this.fade;
      let o = t < f ? t / f : (t < f + this.hold ? 1 : 1 - (t - f - this.hold) / f);
      if (this.outAt >= 0) o = Math.min(o, 1 - (clock - this.outAt) / f);
      if (o <= 0 && t > f) { this.start = -1; o = 0; }
      el.style.opacity = clamp01(o).toFixed(3);
    },
  };
}
let captionF, hintF;

// ------------------------------------------------------------------ boot
function webgl2OK() {
  try { const c = document.createElement('canvas'); return !!(window.WebGL2RenderingContext && c.getContext('webgl2')); }
  catch (e) { return false; }
}
function fail(e) {
  if (e) console.error(e);
  $('loading').classList.add('gone');
  $('err').classList.remove('gone');
}
function setLoad(k) {
  const p = Math.round(clamp01(k) * 100);
  $('bar').style.width = p + '%';
  $('pct').textContent = p + '%';
}

async function main() {
  captionF = makeFader($('caption'));
  hintF = makeFader($('hint'));
  if (!webgl2OK()) return fail();
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) { return fail(e); }
  renderer.setPixelRatio(PR);
  renderer.setSize(W, H);
  $('gl').appendChild(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail(); });
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, W / H, 0.1, 2000);
  audio = createAudio();
  try { muted = localStorage.getItem('daoyinghu.muted') === '1'; } catch (e) { /* private mode */ }
  setMuteIcon();

  world = await createWorld({ THREE, renderer, scene, camera, onProgress: (k) => setLoad(k * 0.96) });
  if (qChoice !== 'high') applyQuality(qChoice, false);
  setupGame();
  resize();
  // warm shaders, including reflection-only content
  try {
    const gv = world.ghostGroup.visible; world.ghostGroup.visible = true;
    renderer.compile(scene, camera);
    world.ghostGroup.visible = gv;
  } catch (e) { /* optional */ }
  setLoad(1);
  showStart();
  lastT = performance.now();
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------ setup
const lanterns = [];   // { obj, base, voice, mode, t0, from, ph, glow, idx }
let trail = [];        // ordered lanterns on the chain
let F1, F2, F3, ghostAnchor, ghostVoice = null, otherBoat = null, l7 = null, l7voice = null;
let trailLine, trailGeo, ringPool = [], flies = [], fliesPts;
const histBuf = [];    // player transform history for F3
const path = [];       // boat path for trail slots

function setupGame() {
  L = world.lighthouse.position.clone().setY(0);
  R_LAKE = world.bounds.radius;
  S7 = (world.ghostSpot ? world.ghostSpot.clone() : L.clone().add(V3().subVectors(V3(), L).normalize().multiplyScalar(25))).setY(0);
  M7 = V3(-S7.x, 0, -S7.z);
  if (M7.length() > 0.75 * R_LAKE) M7.setLength(0.75 * R_LAKE);
  LAMP_Y = world.lighthouse.lampPosition ? world.lighthouse.lampPosition.y : (() => {
    const b = new THREE.Box3().setFromObject(world.lighthouse.object || world.boat); return b.max.y - 1;
  })();

  const sp = world.start ? world.start.position : world.boat.position;
  bx = sp.x; bz = sp.z; yaw = world.start ? (world.start.yaw || 0) : 0;
  world.boat.rotation.order = 'YXZ';

  spawnLanterns();

  // F1: lit lamp in the reflection
  F1 = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffd9a0, fog: false }));
  F1.position.set(L.x, LAMP_Y, L.z); F1.visible = false;
  world.ghostGroup.add(F1);
  // F2: the extra lantern at S7
  F2 = newLantern(); F2.userData.setGlow(0.2);
  if (F2.userData.setFloatVisible) F2.userData.setFloatVisible(false);
  F2.position.set(S7.x, 0.8, S7.z); F2.visible = false;
  world.ghostGroup.add(F2);
  // F3: lagging boat
  F3 = cloneBoat(1); F3.visible = false;
  world.ghostGroup.add(F3);
  ghostAnchor = new THREE.Object3D(); ghostAnchor.position.set(S7.x, -1, S7.z); scene.add(ghostAnchor);

  // trail light line
  trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * 3), 3));
  trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({
    color: new THREE.Color().setRGB(1.0, 0.72, 0.4), transparent: true, opacity: 0.32,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  trailLine.frustumCulled = false; trailGeo.setDrawRange(0, 0);
  scene.add(trailLine);

  // fireflies spice (own Points cloud, one draw call)
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(18 * 3), 3));
  fg.setDrawRange(0, 0);
  fliesPts = new THREE.Points(fg, new THREE.PointsMaterial({
    size: 0.16, map: glowTexture(), color: new THREE.Color().setRGB(1.0, 0.95, 0.55), transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, fog: false,
  }));
  fliesPts.frustumCulled = false;
  scene.add(fliesPts);

  placeBoat(0);
  updateChase(0, true);
  camera.position.copy(chasePos); camera.quaternion.copy(chaseQuat);
  state = 'TITLE'; st = 0;
  bindInput();
}

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(0.25, 'rgba(255,240,170,0.65)'); gr.addColorStop(1, 'rgba(255,220,120,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function newLantern() {
  return world.makeLantern ? world.makeLantern() : world.lanternTemplate.clone();
}

function cloneBoat(dimK) {
  const src = world.boat, ud = src.userData;
  src.userData = {};                 // userData holds functions/Object3Ds; keep them out of the JSON copy
  let c;
  try { c = src.clone(true); } finally { src.userData = ud; }
  const lights = [];
  c.traverse((o) => { if (o.isLight) lights.push(o); });
  for (const l of lights) l.parent.remove(l);
  const mats = [];
  c.traverse((o) => {
    if (!o.material) return;
    const conv = (m) => {
      const k = m.clone();
      if (k.color) k.color.multiplyScalar(dimK);
      if (k.emissive) k.emissive.multiplyScalar(dimK);
      k.userData = { baseOp: m.opacity };
      k.transparent = true;
      mats.push(k); return k;
    };
    o.material = Array.isArray(o.material) ? o.material.map(conv) : conv(o.material);
  });
  c.userData = { mats, oarL: c.getObjectByName('oarPivotL'), oarR: c.getObjectByName('oarPivotR') };
  c.rotation.order = 'YXZ';
  return c;
}
function setBoatOpacity(c, a) { for (const m of c.userData.mats) m.opacity = m.userData.baseOp * a; }
function setCloneOars(c, sL, dL, sR, dR) {
  const { oarL: l, oarR: r } = c.userData;
  if (l) l.rotation.set(0, clamp(sL, -1.2, 1.2) * 0.6, 0.12 + clamp01(dL) * 0.22);
  if (r) r.rotation.set(0, -clamp(sR, -1.2, 1.2) * 0.6, -(0.12 + clamp01(dR) * 0.22));
}

// ------------------------------------------------------------------ lantern placement
function spawnLanterns() {
  const sp = world.start ? world.start.position : V3(bx, 0, bz);
  const f = V3(-Math.sin(yaw), 0, -Math.cos(yaw)), r = V3(Math.cos(yaw), 0, -Math.sin(yaw));
  const dSL = L.clone().sub(sp).setY(0).normalize();
  const left = V3(dSL.z, 0, -dSL.x);
  const targets = [
    sp.clone().addScaledVector(f, 18).addScaledVector(r, 3),
    L.clone().addScaledVector(left, 12).addScaledVector(dSL, -4),
    V3(R_LAKE * 0.86, 0, -6),
    L.clone().addScaledVector(dSL, 16),
    V3(-R_LAKE * 0.8, 0, 4),
    sp.clone().add(V3(-0.55, 0, -0.83).normalize().multiplyScalar(25)),
  ];
  const chosen = [];
  const valid = (p) => {
    if (hyp(p.x - S7.x, p.z - S7.z) < 15) return false;
    if (hyp(p.x - L.x, p.z - L.z) < 13) return false;
    if (hyp(p.x, p.z) > R_LAKE - 6) return false;
    if (hyp(p.x - sp.x, p.z - sp.z) < 10) return false;
    for (const c of world.colliders || []) if (hyp(p.x - c.x, p.z - c.z) < c.r + 3) return false;
    for (const q of chosen) if (hyp(p.x - q.x, p.z - q.z) < 9) return false;
    return true;
  };
  for (const t of targets) {
    let best = null, bd = 1e9;
    for (const p of world.spawnPoints || []) {
      if (chosen.includes(p) || !valid(p)) continue;
      const d = hyp(p.x - t.x, p.z - t.z);
      if (d < bd) { bd = d; best = p; }
    }
    let pick = null;
    if (best && bd <= 12) pick = best;
    else if (valid(t)) pick = t.clone();
    else if (best) pick = best;
    else {
      for (let k = 1; k < 40 && !pick; k++) {
        const a = k * 2.4, rr = 2 + k * 0.8;
        const q = V3(t.x + Math.cos(a) * rr, 0, t.z + Math.sin(a) * rr);
        if (valid(q)) pick = q;
      }
      if (!pick) pick = t.clone();
    }
    chosen.push(pick);
  }
  chosen.forEach((p, i) => {
    const obj = newLantern();
    obj.userData.setGlow(0.7);
    const rec = { obj, base: V3(p.x, 0, p.z), mode: 'float', t0: 0, from: V3(), ph: i * 1.7 + 0.4, glow: 0.7, idx: i, voice: null, lvl: 0.35 };
    floatPos(rec, 0, obj.position);
    scene.add(obj);
    rec.voice = audio.addVoice('lantern' + i, obj, i);
    rec.voice.setLevel(rec.lvl);
    lanterns.push(rec);
  });
}
function floatPos(rec, t, out) {
  const a = (t / 40) * Math.PI * 2 + rec.ph;
  return out.set(rec.base.x + Math.cos(a) * 1.5, 0.06 * Math.sin(t * 1.3 + rec.ph), rec.base.z + Math.sin(a) * 1.5);
}

// ------------------------------------------------------------------ input
const keys = new Set();
const touch = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
let inRow = 0, inSteer = 0;

function bindInput() {
  const cv = renderer.domElement;
  cv.addEventListener('pointerdown', (e) => {
    if (touch.id !== null || !isPlaying()) return;
    touch.id = e.pointerId; touch.ox = touch.x = e.clientX; touch.oy = touch.y = e.clientY;
    try { cv.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
    const s = $('stick'); s.style.left = e.clientX + 'px'; s.style.top = e.clientY + 'px'; s.classList.add('on');
    moveKnob();
  });
  cv.addEventListener('pointermove', (e) => { if (e.pointerId === touch.id) { touch.x = e.clientX; touch.y = e.clientY; moveKnob(); } });
  const up = (e) => { if (e.pointerId === touch.id) { touch.id = null; $('stick').classList.remove('on'); } };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('touchmove', (e) => { if (!(e.target && e.target.closest && e.target.closest('#credits'))) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (state === 'TITLE' && !e.repeat) { beginPlay(); return; }
    if (e.code === 'Escape' || e.code === 'KeyP') { setPaused(!paused); return; }
    if (e.code === 'KeyM') { toggleMute(); return; }
    keys.add(e.code);
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });

  $('start').addEventListener('click', beginPlay);
  $('btnPause').addEventListener('click', (e) => { e.stopPropagation(); setPaused(!paused); });
  $('btnResume').addEventListener('click', () => setPaused(false));
  $('btnQuality').textContent = '畫質：' + Q_NAME[qChoice];
  $('btnQuality').addEventListener('click', (e) => {
    e.stopPropagation();
    applyQuality(Q_ORDER[(Q_ORDER.indexOf(qChoice) + 1) % Q_ORDER.length], true);
  });
  $('btnMute').addEventListener('click', (e) => { e.stopPropagation(); toggleMute(); });
  $('btnAgain').addEventListener('click', () => location.reload());
}
function moveKnob() {
  let dx = touch.x - touch.ox, dy = touch.y - touch.oy;
  const l = hyp(dx, dy); if (l > 60) { dx *= 60 / l; dy *= 60 / l; }
  $('stick').querySelector('.knob').style.transform = `translate(${dx}px, ${dy}px)`;
}
function readInput() {
  let row = 0, steer = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) row += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) row -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) steer -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) steer += 1;
  if (touch.id !== null) {
    const dx = touch.x - touch.ox, dy = touch.y - touch.oy, l = hyp(dx, dy);
    if (l > 8) {
      const v = clamp01((l - 8) / 52);
      row += (-dy / l) * v; steer += (dx / l) * v;
    }
  }
  inRow = clamp(row, -1, 1); inSteer = clamp(steer, -1, 1);
}
const isPlaying = () => !['LOADING', 'TITLE', 'CREDITS'].includes(state);

function setPaused(p) {
  if (!isPlaying() || paused === p) return;
  paused = p;
  $('pause').classList.toggle('hidden', !p);
  audio.setMuted(p || muted);
  if (p) { keys.clear(); touch.id = null; $('stick').classList.remove('on'); }
  lastT = performance.now();
}
function toggleMute() {
  muted = !muted;
  try { localStorage.setItem('daoyinghu.muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
  audio.setMuted(muted || paused);
  setMuteIcon();
}
function applyQuality(q, save) {
  qChoice = q;
  if (save) { try { localStorage.setItem('daoyinghu.quality', q); } catch (e) { /* ignore */ } }
  if (world && typeof world.setQuality === 'function') world.setQuality(q);
  PR = Math.min(window.devicePixelRatio || 1, q === 'high' ? 1.75 : 1.25);
  perf.lowered = q !== 'high';                       // no automatic change after a manual pick
  resize();
  const b = $('btnQuality'); if (b) b.textContent = '畫質：' + Q_NAME[q];
}
function setMuteIcon() { $('btnMute').classList.toggle('muted', muted); $('btnMute').setAttribute('aria-label', muted ? '開啟聲音' : '靜音'); }

function resize() {
  W = innerWidth; H = innerHeight;
  if (!renderer) return;
  renderer.setPixelRatio(PR);
  renderer.setSize(W, H);
  camera.aspect = W / H; camera.updateProjectionMatrix();
  if (world && typeof world.setSize === 'function') world.setSize(W, H, renderer.getPixelRatio());
}

// ------------------------------------------------------------------ screens
function showStart() {
  $('ctlNote').textContent = isTouch ? '按住畫面拖動：往上划槳，左右轉向。' : 'W / ↑ 划槳，A D / ← → 轉向，Esc 暫停，M 靜音。';
  $('loading').classList.add('hidden');
  setTimeout(() => $('loading').classList.add('gone'), 1300);
  const s = $('start'); s.classList.remove('gone');
  requestAnimationFrame(() => s.classList.remove('hidden'));
}

function beginPlay() {
  if (state !== 'TITLE') return;
  try { audio.start(); } catch (e) { console.warn(e); }
  audio.setMuted(muted);
  audio.setProgress(0);
  $('start').classList.add('hidden');
  setTimeout(() => $('start').classList.add('gone'), 1300);
  $('hud').classList.remove('hidden');
  playStartClock = clock; lastPickup = clock;
  perf.t0 = clock;
  locked = false;
  go('COLLECT');
  // debug jumps
  const want = JUMP === 'seek' || JUMP === 'mirror' || JUMP === 'ending' ? 6 : SKIP;
  for (let i = 0; i < want; i++) collect(lanterns[i], true);
  if (JUMP === 'seek') { F2.visible = true; F2.userData.setGlow(1); startGhostVoice(); go('SEEK'); }
  else if (JUMP === 'mirror') { world.setPhase('mirror', 1); audio.setPhase('mirror', 1); F1.visible = true; go('MIRROR'); }
  else if (JUMP === 'ending') {
    l7 = newLantern(); l7.userData.setGlow(1); if (l7.userData.setFloatVisible) l7.userData.setFloatVisible(false);
    l7.position.set(bx, 1.5, bz); scene.add(l7);
    const rec = { obj: l7, base: V3(bx, 0, bz), mode: 'trail', t0: clock, from: V3(), ph: 9, glow: 1, idx: 6, voice: null, lvl: 0 };
    lanterns.push(rec); trail.unshift(rec); n = 7; markDot(7);
    go('ENDING');
  } else if (n >= 6) go('FAILED');
  else if (n === 0) { /* onboarding runs */ }
}

function markDot(k) {
  const d = $('dots').children;
  if (k === 7) { d[6].classList.add('shown'); d[6].classList.add('on'); }
  else if (d[k - 1]) d[k - 1].classList.add('on');
}

// ------------------------------------------------------------------ state machine
function go(s) { state = s; st = 0; fired = {}; (enter[s] || (() => {}))(); }
function once(key, time, fn) { if (st >= time && !fired[key]) { fired[key] = 1; fn(); } }

const camAdj = { height: 0, aim: 0, pitch: 0 };
let camMode = 'chase';
const scr = { pos: V3(), quat: new THREE.Quaternion(), fromPos: V3(), fromQuat: new THREE.Quaternion(), yaw0: 0, plunge: V3(), boatFrom: V3(), boatTo: V3(), endPos: V3(), endQuat: new THREE.Quaternion(), endYaw: 0 };
let seekD0 = 0, seekHinted = false, mirrorHinted = false;
let mirrorPickT = -1, otherMode = 'copy', otherP = 0;
let lhLit = 0;

const enter = {
  FAILED() { locked = false; },
  SEEK() {
    rowMul = 1; seekD0 = hyp(bx - S7.x, bz - S7.z); seekHinted = false;
    scr.relFromH = camAdj.height; scr.relFromA = camAdj.aim;
    $('dots').children[6].classList.add('shown');
  },
  DIVE() {
    locked = true; camMode = 'script';
    scr.fromPos.copy(camera.position); scr.fromQuat.copy(camera.quaternion);
    const dx = S7.x - bx, dz = S7.z - bz, d = hyp(dx, dz);
    const ax = d > 0.3 ? dx / d : -Math.sin(yaw), az = d > 0.3 ? dz / d : -Math.cos(yaw);
    scr.yaw0 = Math.atan2(-ax, -az);
    scr.plunge.copy(S7);
    scr.boatFrom.set(bx, 0, bz);
    scr.boatTo.set(S7.x - ax * 2.6, 0, S7.z - az * 2.6);
    scr.yawFrom = yaw;
    audio.setPhase('mirror', 0);
    hintF.hide();
  },
  MIRROR() {
    locked = false; camMode = 'chase';
    camAdj.height = 0; camAdj.aim = 0; camAdj.pitch = 0;
    world.setPhase('mirror', 1); audio.setPhase('mirror', 1);
    for (const rec of trail) { rec.mode = 'home'; rec.t0 = clock; rec.from.copy(rec.obj.position); }
    trail = [];
    // the other boat, carrying the seventh lantern
    otherBoat = cloneBoat(0.25);
    otherBoat.position.set(-bx, 0, -bz); otherBoat.rotation.y = yaw + Math.PI;
    world.ghostGroup.add(otherBoat);
    l7 = newLantern(); l7.userData.setGlow(1);
    if (l7.userData.setFloatVisible) l7.userData.setFloatVisible(false);
    const ll = world.boat.userData.lampLocal || [0, 1.07, -1.8];
    l7.position.set(0, 0.42, ll[2] + 0.55);
    otherBoat.add(l7);
    l7voice = audio.addVoice('seventh', l7, 6); l7voice.setLevel(0.8);
    otherMode = 'copy'; mirrorPickT = -1; mirrorHinted = false;
  },
  RETURN() {
    locked = true; camMode = 'script';
    scr.fromPos.copy(camera.position); scr.fromQuat.copy(camera.quaternion);
    scr.yaw0 = yaw;
    scr.plunge.set(bx - Math.sin(yaw) * 2.6, 0, bz - Math.cos(yaw) * 2.6);
    hintF.hide();
  },
  ENDING() {
    locked = true; camMode = 'script';
    scr.fromPos.copy(camera.position); scr.fromQuat.copy(camera.quaternion);
    scr.endA0 = Math.atan2(bx - L.x, bz - L.z);
    scr.endBoat = V3(bx, 0, bz);
    if (otherBoat) { otherBoat.parent && otherBoat.parent.remove(otherBoat); otherBoat = null; }
    world.setPhase('mirror', 0); audio.setPhase('mirror', 0);
    F1.visible = false; F2.visible = false; F3.visible = false;
  },
  CREDITS() {
    $('hud').classList.add('hidden');
    const secs = Math.max(0, Math.round(clock - playStartClock));
    $('runtime').textContent = `本次航行 ${Math.floor(secs / 60)} 分 ${secs % 60} 秒`;
    const ul = $('creditList');
    fetch('./assets/credits.json').then((r) => r.json()).then((list) => {
      ul.textContent = '';
      for (const c of list || []) {
        const li = document.createElement('li');
        const b = document.createElement('b'); b.textContent = c.title || c.file || '';
        li.appendChild(b);
        li.appendChild(document.createTextNode(` — ${c.author || ''}（${c.license || ''}）`));
        ul.appendChild(li);
      }
    }).catch(() => { /* list stays empty */ });
    const c = $('credits'); c.classList.remove('gone');
    requestAnimationFrame(() => c.classList.remove('hidden'));
  },
};

function startGhostVoice() {
  if (ghostVoice) return;
  ghostVoice = audio.addVoice('ghost', ghostAnchor, 6);
  ghostVoice.setLevel(0.6);
}

// ------------------------------------------------------------------ pickup / trail
function collect(rec, instant = false) {
  if (rec.mode !== 'float') return;
  n++;
  rec.slot = trail.length;
  trail.push(rec);
  if (rec.obj.userData.setFloatVisible) rec.obj.userData.setFloatVisible(false);
  lastPickup = clock;
  if (n === 1) tP1 = clock;
  if (n === 5) tP5 = clock;
  markDot(n);
  world.setBrightness(Math.min(1, n / 6));
  audio.setProgress(n);
  if (instant) {
    rec.mode = 'trail'; rec.glow = 0.9;
    rec.obj.position.set(bx, 1.6, bz);
    return;
  }
  audio.pickup(n);
  rec.mode = 'rise'; rec.t0 = clock; rec.from.copy(rec.obj.position);
  rec.glow = 1; rec.obj.userData.setGlow(1);
  spawnRing(rec.obj.position);
  for (let i = 0; i < 3; i++) spawnFly(rec.obj.position);
  captionF.show(`第${CN[n]}盞燈`, 1.3, 0.6);
  if (n === 1) { onb = 99; hintF.hide(); }
}

function recordPath() {
  const p = path[0];
  if (!p || hyp(p.x - bx, p.z - bz) >= 0.25) { path.unshift({ x: bx, z: bz }); if (path.length > 200) path.pop(); }
}
function pointBehind(s, out) {
  let px = bx, pz = bz, acc = 0;
  for (const p of path) {
    const d = hyp(p.x - px, p.z - pz);
    if (d > 1e-5 && acc + d >= s) { const u = (s - acc) / d; return out.set(lerp(px, p.x, u), 0, lerp(pz, p.z, u)); }
    acc += d; px = p.x; pz = p.z;
  }
  const rem = s - acc;
  return out.set(px + Math.sin(yaw) * rem, 0, pz + Math.cos(yaw) * rem);
}

function spawnRing(pos) {
  let r = ringPool.find((x) => !x.active);
  if (!r) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 64), new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(1.0, 0.75, 0.45), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    m.rotation.x = -Math.PI / 2; m.renderOrder = 3;
    scene.add(m);
    r = { m, active: false, t0: 0 }; ringPool.push(r);
  }
  r.active = true; r.t0 = clock; r.m.visible = true;
  r.m.position.set(pos.x, 0.03, pos.z);
}
function updateRings() {
  for (const r of ringPool) {
    if (!r.active) continue;
    const u = (clock - r.t0) / 1.0;
    if (u >= 1) { r.active = false; r.m.visible = false; continue; }
    const s = 0.05 + 4 * easeOut(u);
    r.m.scale.set(s, s, s);
    r.m.material.opacity = 0.7 * (1 - u);
  }
}

function spawnFly(pos) {
  if (flies.length >= 18) return;
  flies.push({
    p: V3(pos.x, 1.2, pos.z), a: Math.random() * Math.PI * 2, r: 2 + Math.random() * 1.5, h: 0.8 + Math.random() * 1.2,
    sp: (0.25 + Math.random() * 0.35) * (Math.random() < 0.5 ? -1 : 1), ph: Math.random() * 100,
  });
}
const _ft = V3();
function updateFlies(dt, target) {
  const arr = fliesPts.geometry.attributes.position.array;
  const k = stillTime > 4 && target ? 0.5 - 0.5 * Math.cos(Math.PI * 2 * (stillTime - 4) / 6) : 0;
  flies.forEach((f, i) => {
    f.a += f.sp * dt;
    const w1 = Math.sin(clock * 0.7 + f.ph) * 0.5, w2 = Math.cos(clock * 0.53 + f.ph * 1.3) * 0.5;
    _ft.set(bx + Math.cos(f.a) * f.r + w1, f.h + 0.3 * Math.sin(clock * 0.9 + f.ph), bz + Math.sin(f.a) * f.r + w2);
    if (k > 0) {
      const dx = target.x - bx, dz = target.z - bz, d = hyp(dx, dz) || 1;
      const reach = Math.min(6, d) * k;
      _ft.x += dx / d * reach; _ft.z += dz / d * reach;
    }
    f.p.lerp(_ft, smooth(2.2, dt));
    arr[i * 3] = f.p.x; arr[i * 3 + 1] = f.p.y; arr[i * 3 + 2] = f.p.z;
  });
  fliesPts.geometry.attributes.position.needsUpdate = true;
  fliesPts.geometry.setDrawRange(0, flies.length);
}

// ------------------------------------------------------------------ lanterns per frame
const _tmp = V3(), _tmp2 = V3(), _carry = V3();
function updateLanterns(dt) {
  // nearest uncollected
  let nearest = null, nd = 1e9;
  for (const rec of lanterns) {
    if (rec.mode !== 'float' || rec.idx > 5) continue;
    const d = hyp(rec.obj.position.x - bx, rec.obj.position.z - bz);
    if (d < nd) { nd = d; nearest = rec; }
  }
  const lost = state === 'COLLECT' && clock - lastPickup > 50 ? nearest : null;
  const pulseSync = state === 'FAILED' || state === 'SEEK';

  for (const rec of lanterns) {
    const o = rec.obj;
    let gT = rec.glow, lvl = 0.35;
    switch (rec.mode) {
      case 'float': {
        floatPos(rec, clock, o.position);
        o.rotation.y = clock * 0.15 + rec.ph;
        if (state === 'COLLECT' || state === 'TITLE') {
          gT = rec === lost ? 0.8 + 0.2 * Math.sin(Math.PI * clock) : 0.7;
          lvl = rec === nearest ? 1.0 : 0.35;
          if (nd !== 1e9 && rec === nearest && hyp(o.position.x - bx, o.position.z - bz) < PICK_R) collect(rec);
        } else { gT = 0.08; lvl = 0.1; }
        break;
      }
      case 'rise': {
        const u = (clock - rec.t0) / 0.8;
        o.position.set(rec.from.x, rec.from.y + 1.5 * easeOut(u), rec.from.z);
        gT = 1; lvl = 0.08;
        if (u >= 1) rec.mode = 'trail';
        break;
      }
      case 'trail': {
        const k = trail.indexOf(rec);
        pointBehind(2.4 + 1.6 * Math.max(0, k), _tmp);
        _tmp.y = 1.2 + 0.8 * (Math.max(0, k) / 6) + 0.08 * Math.sin(clock * 1.3 + k);
        if (pulseSync) {
          _tmp2.set(S7.x - _tmp.x, 0, S7.z - _tmp.z);
          if (_tmp2.lengthSq() > 1e-4) _tmp.addScaledVector(_tmp2.normalize(), 1.2);
        }
        const rate = rec.rejoinT != null ? Math.min(3, 0.5 + (clock - rec.rejoinT) * 0.6) : 3;
        o.position.lerp(_tmp, smooth(rate, dt));
        o.rotation.y += dt * 0.3;
        gT = pulseSync ? 0.85 + 0.15 * Math.sin(Math.PI * 2 * clock / 1.2) : (rec.relightT != null ? Math.min(1, 0.08 + (clock - rec.relightT) / 2) : 0.9);
        lvl = state === 'MIRROR' ? 0.12 : 0.08;
        break;
      }
      case 'home': {
        const u = (clock - rec.t0) / 4;
        floatPos(rec, clock, _tmp);
        o.position.lerpVectors(rec.from, _tmp, sineInOut(u));
        gT = 0.08; lvl = 0.1;
        break;
      }
      case 'release': {
        const u = clamp01((clock - rec.t0) / 12);
        o.position.set(rec.from.x + rec.drift.x * u * 6, lerp(rec.from.y, 30, easeIn(u * 0.7 + 0.3 * u * u)), rec.from.z + rec.drift.z * u * 6);
        gT = 1 - u; lvl = 0.3 * (1 - u);
        if (u >= 1 && o.visible) { o.visible = false; if (rec.voice) { rec.voice.remove(); rec.voice = null; } }
        break;
      }
      default: break;
    }
    if (rec.mode === 'rise' || pulseSync || rec === lost || rec.mode === 'release') rec.glow = gT;
    else rec.glow += (gT - rec.glow) * smooth(3, dt);
    o.userData.setGlow(rec.glow);
    if (rec.voice && Math.abs(rec.lvl - lvl) > 0.002) { rec.lvl += (lvl - rec.lvl) * smooth(4, dt); rec.voice.setLevel(rec.lvl); }
  }

  // light line linking the boat lamp and the trail
  const arr = trailGeo.attributes.position.array;
  let cnt = 0;
  const onChain = trail.filter((r) => r.mode === 'trail' || r.mode === 'rise');
  if (onChain.length) {
    const ll = world.boat.userData.lampLocal || [0, 1.07, -1.8];
    _tmp.set(ll[0], ll[1], -ll[2] * 0.9); world.boat.localToWorld(_tmp);   // stern side
    arr[0] = _tmp.x; arr[1] = _tmp.y; arr[2] = _tmp.z; cnt = 1;
    for (const r of onChain) { if (cnt >= 8) break; arr[cnt * 3] = r.obj.position.x; arr[cnt * 3 + 1] = r.obj.position.y - 0.05; arr[cnt * 3 + 2] = r.obj.position.z; cnt++; }
  }
  trailGeo.attributes.position.needsUpdate = true;
  trailGeo.setDrawRange(0, cnt >= 2 ? cnt : 0);
  trailLine.material.opacity = state === 'ENDING' ? 0.32 * clamp01(1 - (st - 2) / 3) : 0.32;

  // carried light
  if (typeof world.setCarryLight === 'function') {
    _carry.set(0, 0, 0);
    for (const r of onChain) _carry.add(r.obj.position);
    if (onChain.length) _carry.multiplyScalar(1 / onChain.length);
    let k = Math.min(1, onChain.length / 3);
    if (state === 'ENDING') k *= clamp01(1 - (st - 2) / 4);
    world.setCarryLight(_carry, k);
  }
  return nearest;
}

// ------------------------------------------------------------------ boat
function updateStroke(dt, intent, back, steer) {
  let eff = locked ? 0 : intent, pivot = null;
  if (!locked && eff < 0.15 && Math.abs(steer) > 0.15) { eff = Math.abs(steer) * 0.7; pivot = steer > 0 ? 'left' : 'right'; }
  const want = eff > 0.15;
  if (!strokeOn && want) { strokeOn = true; strokeP = 0; }
  let thrust = 0; drivePitch = 0;
  if (strokeOn) {
    const prev = strokeP;
    strokeP += dt / (1.1 / (0.7 + 0.3 * clamp01(eff)));
    if (prev < 0.15 && strokeP >= 0.15 && want) { audio.oar(clamp01(eff)); strokes++; }
    if (strokeP >= 1) { if (want) strokeP -= 1; else { strokeOn = false; strokeP = 0; } }
    if (strokeOn && strokeP >= 0.15 && strokeP < 0.55 && want) {
      const d = Math.sin(Math.PI * (strokeP - 0.15) / 0.4);
      thrust = STROKE_PEAK * clamp01(eff) * d * (pivot ? 0.12 : 1) * (back && !pivot ? -0.4 : 1);
      drivePitch = d;
    }
    if (want) rowingTime += dt;
  }
  // oar pose from phase
  let sw = 0.3, dp = 0.2;
  if (strokeOn) {
    const p = strokeP;
    if (p < 0.15) { sw = -1; dp = p / 0.15; }
    else if (p < 0.55) { sw = -1 + 2 * sineInOut((p - 0.15) / 0.4); dp = 1; }
    else { const u = (p - 0.55) / 0.45; sw = 1 - 2 * sineInOut(u); dp = Math.max(0, 1 - u / 0.15) * 0.9; }
    if (back && !pivot) sw = -sw;
  }
  const restK = smooth(6, dt);
  const setSide = (o, active) => {
    if (active && strokeOn) { o.s = sw; o.d = dp; }
    else { o.s += (0.3 - o.s) * restK; o.d += (0.2 - o.d) * restK; }
  };
  setSide(oarL, !pivot || pivot === 'left');
  setSide(oarR, !pivot || pivot === 'right');
  const sp = world.boat.userData.setOarPose;
  if (sp) { sp('left', oarL.s, oarL.d); sp('right', oarR.s, oarR.d); }
  return thrust;
}

function updateBoat(dt) {
  let intent = 0, back = false;
  if (inRow > 0) intent = inRow;
  else if (inRow < -0.5) { intent = -inRow; back = true; }
  const steer = locked ? 0 : inSteer;
  if (Math.abs(steer) > 0.3) steerTime += dt;
  const thrust = updateStroke(dt, intent, back, steer) * rowMul;

  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  vF = vx * fx + vz * fz; let vS = vx * rx + vz * rz;
  vF += thrust * dt;
  vF -= vF * (0.35 + 0.08 * Math.abs(vF)) * dt;
  if (locked) vF -= vF * Math.min(1, 3 * dt);
  vS -= vS * Math.min(1, 3 * dt);
  vx = fx * vF + rx * vS; vz = fz * vF + rz * vS;

  const sk = clamp01(Math.abs(vF) / MAX_V);
  const yT = -steer * lerp(0.9, 0.55, sk);
  yawRate += (yT - yawRate) * smooth(4, dt);
  yaw += yawRate * dt;

  // lake edge (soft wall, scaled to world.bounds.radius)
  const R1 = R_LAKE - 1, R0 = R_LAKE - 4;
  let r = hyp(bx, bz);
  if (r > R0) {
    const k = clamp01((r - R0) / (R1 - R0));
    vx -= (bx / r) * 3 * k * dt; vz -= (bz / r) * 3 * k * dt;
    if ((-Math.sin(yaw) * bx - Math.cos(yaw) * bz) > 0) {
      const yc = Math.atan2(bx, bz), d = angDiff(yc, yaw);
      yaw += Math.sign(d) * Math.min(Math.abs(d), 0.4 * Math.max(0.3, k) * dt);
    }
    if (!edgeContact && k > 0.25) { edgeContact = true; audio.splash(); }
  } else if (r < R0 - 1.5) edgeContact = false;

  bx += vx * dt; bz += vz * dt;
  r = hyp(bx, bz);
  if (r > R_LAKE) {
    bx *= R_LAKE / r; bz *= R_LAKE / r;
    const vn = (vx * bx + vz * bz) / R_LAKE; if (vn > 0) { vx -= vn * bx / R_LAKE; vz -= vn * bz / R_LAKE; }
  }
  // colliders (islet, pier)
  bumpCooldown -= dt;
  for (const c of world.colliders || []) {
    const dx = bx - c.x, dz = bz - c.z, d = hyp(dx, dz), m = c.r + BOAT_R;
    if (d < m && d > 1e-4) {
      const nx = dx / d, nz = dz / d;
      bx = c.x + nx * m; bz = c.z + nz * m;
      const vn = vx * nx + vz * nz;
      if (vn < 0) { vx -= vn * nx * 1.3; vz -= vn * nz * 1.3; if (vn < -0.8 && bumpCooldown <= 0) { audio.splash(); bumpCooldown = 1.5; } }
    }
  }
  vF = vx * -Math.sin(yaw) + vz * -Math.cos(yaw);
  const moving = Math.abs(vF) > 0.15 || strokeOn;
  stillTime = moving ? 0 : stillTime + dt;
  placeBoat(steer);
  recordPath();
}

function placeBoat(steer) {
  const sk = Math.abs(vF) / MAX_V;
  boatRoll = 0.03 * Math.sin(1.1 * clock) + 0.05 * (steer || 0) * sk;
  world.boat.position.set(bx, 0.04 * Math.sin(1.7 * clock), bz);
  world.boat.rotation.set(0.02 * drivePitch, yaw, boatRoll);
}

// ------------------------------------------------------------------ camera
const chasePos = V3(), chaseQuat = new THREE.Quaternion();
let camYaw = 0;
const _des = V3(), _look = V3(), _aim = V3(), _up = V3(0, 1, 0), _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
function updateChase(dt, snap) {
  const portrait = H > W;
  const back = portrait ? 7.5 : 6.5, up = portrait ? 3.8 : 3.2;
  camYaw += angDiff(yaw, camYaw) * (snap ? 1 : smooth(3, dt));
  const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
  _des.set(bx - fx * back, up + camAdj.height + world.boat.position.y * 0.4, bz - fz * back);
  if (snap) chasePos.copy(_des); else chasePos.lerp(_des, smooth(2.5, dt));
  _look.set(bx + fx * 4, -0.6, bz + fz * 4);
  if (camAdj.aim > 0) {
    _aim.set(lerp(bx, S7.x, 0.4), 0, lerp(bz, S7.z, 0.4));
    _aim.y = chasePos.y - Math.tan(25 * DEG) * Math.max(2, hyp(_aim.x - chasePos.x, _aim.z - chasePos.z));
    _look.lerp(_aim, camAdj.aim);
  }
  _m4.lookAt(chasePos, _look, _up);
  chaseQuat.setFromRotationMatrix(_m4);
  _q.setFromEuler(_e.set(camAdj.pitch, 0, boatRoll * 0.5, 'YXZ'));
  chaseQuat.multiply(_q);
}
function eulerQuat(y, p, r, out) { return out.setFromEuler(_e.set(p, y, r, 'YXZ')); }
const _qa = new THREE.Quaternion();
let fovCur = 60;
function applyFov(extra) {
  const base = H > W ? 70 : 60;
  const f = base + extra;
  if (Math.abs(f - fovCur) > 0.01) { fovCur = f; camera.fov = f; camera.updateProjectionMatrix(); }
}

// flip choreography shared by DIVE and RETURN (t in seconds of the state)
function flipCamera(t, plunge, yaw0, flipYaw) {
  if (t < 1.5) {
    const e = sineInOut(t / 1.5);
    camera.position.lerpVectors(scr.fromPos, _tmp.set(plunge.x, 5, plunge.z), e);
    camera.quaternion.slerpQuaternions(scr.fromQuat, eulerQuat(yaw0, -80 * DEG, 0, _qa), e);
  } else if (t < 2.2) {
    const u = (t - 1.5) / 0.7;
    camera.position.set(plunge.x, lerp(5, 0.2, easeIn(u)), plunge.z);
    camera.quaternion.copy(eulerQuat(yaw0, -80 * DEG, 0, _qa));
  } else if (t < 2.4) {
    camera.position.set(plunge.x, 0.5, plunge.z);
    camera.quaternion.copy(eulerQuat(yaw0, 80 * DEG, Math.PI, _qa));
  } else {
    const u = easeInOut((t - 2.4) / 2.6);
    camera.position.lerpVectors(_tmp.set(plunge.x, 0.5, plunge.z), chasePos, u);
    const yy = yaw0 + angDiff(flipYaw, yaw0) * u;
    camera.quaternion.copy(eulerQuat(yy, lerp(80, -15, u) * DEG, lerp(Math.PI, 0, u), _qa));
  }
  // white flash 0 -> 0.85 -> 0 around 2.2 s
  const fl = t > 2.0 && t < 2.4 ? 0.85 * (1 - Math.abs(t - 2.2) / 0.2) : 0;
  $('flash').style.opacity = fl.toFixed(3);
}

// ------------------------------------------------------------------ state updates
let onb = 0, onbT = 0;
function updateOnboarding() {
  if (onb >= 99 || state !== 'COLLECT') return;
  const t = clock - playStartClock;
  if (onb === 0 && t > 1) { onb = 1; hintF.show(isTouch ? '按住畫面往上拖，划槳' : 'W / ↑ 划槳', Infinity, 0.6); }
  else if (onb === 1 && strokes >= 3) { onb = 2; hintF.hide(); onbT = clock; }
  else if (onb === 2 && clock - onbT > 0.8) { onb = 3; steerTime = 0; hintF.show(isTouch ? '左右拖，轉向' : 'A D / ← → 轉向', Infinity, 0.6); }
  else if (onb === 3 && steerTime > 1.0) { onb = 4; hintF.hide(); onbT = clock; }
  else if (onb === 4 && rowingTime > 6 && clock - onbT > 0.8) { onb = 5; hintF.show('聽——燈籠在霧裡唱歌', 4, 0.6); }
}

function updateForeshadow(dt) {
  // F1: from progress 1 + 15 s until progress 3; back on after the dive
  if (state === 'COLLECT' || state === 'FAILED' || state === 'SEEK') F1.visible = tP1 >= 0 && clock >= tP1 + 15 && n < 3;
  // F2
  if (n >= 3 && (state === 'COLLECT' || state === 'FAILED' || state === 'SEEK' || (state === 'DIVE' && st < 5))) {
    F2.visible = true;
    F2.position.set(S7.x, 0.8 + 0.1 * Math.sin(clock * Math.PI * 2 / 4), S7.z);
    F2.rotation.y = clock * 0.2;
    if (state === 'COLLECT') F2.userData.setGlow(n >= 5 ? 0.4 : 0.2);
    else if (state === 'FAILED') F2.userData.setGlow(st < 4 ? 0.4 : lerp(0.4, 1, clamp01((st - 4) / 4)));
    else if (state === 'SEEK') F2.userData.setGlow(1);
    else F2.userData.setGlow(clamp01(1 - (st - 3.5) / 1.5));
  }
  // F3: lagging boat
  histBuf.push({ t: clock, x: world.boat.position.x, y: world.boat.position.y, z: world.boat.position.z, yaw, roll: boatRoll });
  while (histBuf.length && histBuf[0].t < clock - 2) histBuf.shift();
  if (tP5 >= 0 && (state === 'COLLECT' || state === 'FAILED' || state === 'SEEK')) {
    const life = clock - (tP5 + 10);
    if (life >= 0 && life < 12) {
      F3.visible = true;
      if (life < 10) {
        const tt = clock - 0.8;
        let h = histBuf[0];
        for (let i = histBuf.length - 1; i >= 0; i--) if (histBuf[i].t <= tt) { h = histBuf[i]; break; }
        if (h) { F3.position.set(h.x, h.y, h.z); F3.rotation.set(0, h.yaw, h.roll); }
        setCloneOars(F3, oarL.s, oarL.d, oarR.s, oarR.d);
      } else {
        const want = Math.atan2(-(S7.x - F3.position.x), -(S7.z - F3.position.z));
        F3.rotation.y += angDiff(want, F3.rotation.y) * smooth(2.5, dt);
        setBoatOpacity(F3, life > 11 ? 1 - (life - 11) : 1);
      }
    } else F3.visible = false;
  }
}

function updateOther(dt) {
  if (!otherBoat) return;
  const ob = otherBoat, mt = st;
  const by = 0.04 * Math.sin(1.7 * clock + 1.3);
  if (mirrorPickT >= 0) {
    const u = (clock - mirrorPickT) / 1.5;
    setBoatOpacity(ob, 1 - u);
    if (u >= 1) { ob.parent && ob.parent.remove(ob); otherBoat = null; }
    return;
  }
  if (otherMode === 'copy') {
    ob.position.set(-bx, by, -bz);
    ob.rotation.set(0.02 * drivePitch, yaw + Math.PI, -boatRoll);
    setCloneOars(ob, oarL.s, oarL.d, oarR.s, oarR.d);
    if (mt >= 20 || hyp(bx - ob.position.x, bz - ob.position.z) < 9) otherMode = 'go'; // it turns away when you come close
  } else {
    const dx = M7.x - ob.position.x, dz = M7.z - ob.position.z, d = hyp(dx, dz);
    const pd = hyp(bx - ob.position.x, bz - ob.position.z);
    let want = Math.atan2(-dx, -dz), rowing = false;
    if (otherMode === 'go' && d > 0.6) {
      if (pd < 30) {
        const sp = Math.min(MAX_V * 0.85, d * 1.5);
        ob.position.x += (dx / d) * sp * dt; ob.position.z += (dz / d) * sp * dt;
        rowing = true;
      }
    } else { otherMode = 'wait'; }
    if (otherMode === 'wait') want = Math.atan2(-(bx - ob.position.x), -(bz - ob.position.z));
    ob.rotation.y += angDiff(want, ob.rotation.y) * smooth(1.5, dt);
    ob.position.y = by;
    otherP = rowing ? (otherP + dt / 1.1) % 1 : otherP;
    let sw = 0.3, dp = 0.2;
    if (rowing) {
      const p = otherP;
      if (p < 0.15) { sw = -1; dp = p / 0.15; } else if (p < 0.55) { sw = -1 + 2 * sineInOut((p - 0.15) / 0.4); dp = 1; } else { const u = (p - 0.55) / 0.45; sw = 1 - 2 * sineInOut(u); dp = Math.max(0, 1 - u / 0.15); }
    }
    setCloneOars(ob, sw, dp, sw, dp);
  }
  // pickup of the seventh
  if (otherMode !== 'copy' && hyp(bx - ob.position.x, bz - ob.position.z) < 2.5) pickSeventh();
}

function pickSeventh() {
  if (mirrorPickT >= 0) return;
  mirrorPickT = clock;
  n = 7; markDot(7);
  audio.pickup(7); audio.setProgress(7);
  captionF.show('第七盞燈', 1.3, 0.6);
  hintF.hide();
  scene.attach(l7);
  const rec = { obj: l7, base: V3(), mode: 'rise', t0: clock, from: l7.position.clone(), ph: 9, glow: 1, idx: 6, voice: l7voice, lvl: 0.8 };
  lanterns.push(rec);
  spawnRing(l7.position);
  for (let i = 0; i < 3; i++) spawnFly(l7.position);
  const six = lanterns.filter((r) => r.idx <= 5);
  for (const r of six) { r.mode = 'trail'; r.rejoinT = clock; r.relightT = clock; }
  trail = [rec, ...six];
}

function stateUpdate(dt) {
  switch (state) {
    case 'COLLECT': {
      updateOnboarding();
      if (n >= 6) go('FAILED');
      break;
    }
    case 'FAILED': {
      if (st >= 2 && st <= 3.3) { world.lighthouse.setLit(keyframes([[0, 0], [0.25, 0.6], [0.5, 0], [0.8, 0.4], [1.2, 0]], st - 2)); }
      once('lhOff', 3.3, () => world.lighthouse.setLit(0));
      once('slow', 4, () => { rowMul = 0.3; startGhostVoice(); });
      if (st >= 4) { const w = easeInOut((st - 4) / 3); camAdj.height = -1.5 * w; camAdj.aim = w; }
      once('hint', 7, () => { hintF.show('燈塔沒有亮……看看水裡。', 3.5, 1.2); go('SEEK'); });
      break;
    }
    case 'SEEK': {
      const u = easeInOut(st / 2);
      camAdj.height = lerp(scr.relFromH, 0, u); camAdj.aim = lerp(scr.relFromA, 0, u); camAdj.pitch = lerp(0, -10 * DEG, u);
      const d = hyp(bx - S7.x, bz - S7.z);
      if (!seekHinted && st > 40 && d > seekD0 - 10) { seekHinted = true; hintF.show('第七盞燈，只在倒影裡。', 3.5, 1.2); }
      if (d < 3.0) go('DIVE');
      break;
    }
    case 'DIVE': {
      if (st < 1.5) {
        const e = sineInOut(st / 1.5);
        bx = lerp(scr.boatFrom.x, scr.boatTo.x, e); bz = lerp(scr.boatFrom.z, scr.boatTo.z, e);
        yaw = scr.yawFrom + angDiff(scr.yaw0, scr.yawFrom) * e;
        vx = vz = 0; placeBoat(0);
      }
      updateChase(dt, false);
      if (st < 5.0) flipCamera(st, scr.plunge, scr.yaw0, camYaw);
      else {
        if (!fired.hand) { fired.hand = 1; scr.endPos.copy(camera.position); scr.endQuat.copy(camera.quaternion); }
        const u = easeInOut((st - 5) / 1.5);
        camera.position.lerpVectors(scr.endPos, chasePos, u);
        camera.quaternion.slerpQuaternions(scr.endQuat, chaseQuat, u);
      }
      once('splash', 2.2, () => { audio.splash(); audio.flip(); });
      once('surf', 4.2, () => audio.surface());
      if (st >= 2.2) { const k = clamp01((st - 2.2) / 3); world.setPhase('mirror', k); audio.setPhase('mirror', k); }
      if (st > 2.2 && st < 5.0) camAdj.pitch = 0;
      once('cleanup', 5.0, () => {
        F2.visible = false; F3.visible = false; F1.visible = true;
        if (ghostVoice) { ghostVoice.remove(); ghostVoice = null; }
      });
      once('next', 6.5, () => { $('flash').style.opacity = 0; go('MIRROR'); });
      break;
    }
    case 'MIRROR': {
      updateOther(dt);
      if (!mirrorHinted && mirrorPickT < 0 && st > 45) { mirrorHinted = true; hintF.show('倒影裡，另一艘船載著第七盞燈。', 3.5, 1.2); }
      if (mirrorPickT >= 0 && clock - mirrorPickT >= 3) go('RETURN');
      break;
    }
    case 'RETURN': {
      updateChase(dt, false);
      flipCamera(Math.min(st, 4.999), scr.plunge, scr.yaw0, camYaw);
      once('flip', 1.5, () => audio.flip());
      once('surf', 2.2, () => { audio.splash(); audio.surface(); });
      if (st >= 2.2) { const k = 1 - clamp01((st - 2.2) / 2.3); world.setPhase('mirror', k); audio.setPhase('mirror', k); }
      once('ghostOff', 3.0, () => { F1.visible = false; });
      if (st >= 5) { $('flash').style.opacity = 0; go('ENDING'); }
      break;
    }
    case 'ENDING': {
      const a = scr.endA0 + 10 * DEG * clamp01(st / 20);
      _tmp.set(scr.endBoat.x + Math.sin(a) * 12, 5, scr.endBoat.z + Math.cos(a) * 12);
      _look.set(L.x, LAMP_Y * 0.55, L.z);
      _m4.lookAt(_tmp, _look, _up); _qa.setFromRotationMatrix(_m4);
      const b = easeInOut(st / 2.5);
      camera.position.lerpVectors(scr.fromPos, _tmp, b);
      camera.quaternion.slerpQuaternions(scr.fromQuat, _qa, b);
      once('lh', 1.0, () => audio.lighthouse());
      if (st >= 1.0 && st <= 3.6) {
        lhLit = keyframes([[0, 0], [0.1, 0.7], [0.2, 0.1], [0.35, 0.8], [0.45, 0.15], [0.6, 0.35], [2.5, 1]], st - 1);
        world.lighthouse.setLit(lhLit);
      }
      once('release', 2.0, () => {
        for (const r of trail) {
          r.mode = 'release'; r.t0 = clock; r.from.copy(r.obj.position);
          const ang = Math.random() * Math.PI * 2; r.drift = V3(Math.cos(ang), 0, Math.sin(ang));
        }
        trail = [];
      });
      if (st >= 3) { const k = clamp01((st - 3) / 20); world.setPhase('dawn', k); audio.setPhase('dawn', k); }
      once('c1', 6, () => captionF.show('倒影記得每一盞燈。', 2.8, 0.6));
      once('c2', 13, () => captionF.show('天亮了。', 1.8, 0.6));
      once('end', 20, () => audio.ending());
      if (st >= 24) $('fade').style.opacity = clamp01((st - 24) / 1.5).toFixed(3);
      if (st >= 25.5) go('CREDITS');
      break;
    }
    default: break;
  }
}

// ------------------------------------------------------------------ main loop
const perf = { acc: 0, frames: 0, t0: 0, lowered: false, win: 0 };
let fpsEl = null;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = Math.max(0, (now - lastT) / 1000);
  lastT = now;
  const dt = Math.min(0.05, raw);
  if (state === 'CREDITS' && st > 2) return;   // overlay covers the scene; save battery

  if (!paused) {
    clock += dt; st += dt;
    readInput();
    if (state === 'COLLECT' || state === 'FAILED' || state === 'SEEK' || state === 'MIRROR' || state === 'DIVE' || state === 'RETURN' || state === 'ENDING') {
      if (state !== 'DIVE' || st >= 1.5) updateBoat(dt);
    } else placeBoat(0);
    stateUpdate(dt);
    const target = updateLanterns(dt);
    updateRings();
    updateFlies(dt, target ? target.obj.position : null);
    if (state !== 'LOADING') updateForeshadow(dt);

    if (camMode === 'chase' || state === 'TITLE' || state === 'COLLECT' || state === 'FAILED' || state === 'SEEK' || state === 'MIRROR') {
      if (!['DIVE', 'RETURN', 'ENDING', 'CREDITS'].includes(state)) {
        updateChase(dt, false);
        camera.position.copy(chasePos); camera.quaternion.copy(chaseQuat);
      }
    }
    applyFov(['DIVE', 'RETURN', 'ENDING'].includes(state) ? 0 : 3 * clamp01(Math.abs(vF) / MAX_V));
    captionF.update(); hintF.update();

    world.update(dt, clock, camera.position);
    scene.updateMatrixWorld();
    audio.setListener(camera.position, camera.quaternion);
    audio.setBoatSpeed(Math.abs(vF));

    if (world.render) world.render(renderer, scene, camera);
    else renderer.render(scene, camera);
  }

  // adaptive quality: avg frame time over 3 s windows
  if (isPlaying() && !paused && !perf.lowered && clock - perf.t0 > 4) {
    perf.acc += raw; perf.frames++; perf.win += raw;
    if (perf.win >= 3) {
      const avg = perf.acc / perf.frames;
      if (avg > 0.040) {
        perf.lowered = true;
        if (typeof world.setQuality === 'function') world.setQuality('low');
        qChoice = 'low'; $('btnQuality').textContent = '畫質：' + Q_NAME.low;   // shown, not saved
        PR = 1; resize();
        if (DEBUG) console.log('[quality] low, avg ms', (avg * 1000).toFixed(1));
      }
      perf.acc = 0; perf.frames = 0; perf.win = 0;
    }
  }
  if (DEBUG) {
    if (!fpsEl) { fpsEl = document.createElement('div'); fpsEl.id = 'fps'; document.body.appendChild(fpsEl); }
    fpsEl.textContent = `${(1 / Math.max(raw, 1e-3)).toFixed(0)} fps  ${state} ${st.toFixed(1)}s  n=${n}  v=${vF.toFixed(2)}  calls=${renderer.info.render.calls}`;
  }
}

main().catch((e) => fail(e));
