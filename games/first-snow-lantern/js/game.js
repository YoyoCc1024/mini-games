// game.js — 《初雪燈》主程式（寫程式代理）
// 啟動與載入、renderer、狐狸模型與動畫、第三人稱鏡頭、輸入（觸控＋鍵盤）、HUD、暫停與畫質、片尾名單。
// 劇情、婆婆 AI、狐狸移動規則都在 flow.js（可在 node 裡測試，見 tools/smoke.mjs）。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadBytes, loadGLB } from './assets.js';
import { STORY } from './story.js';
import { createSim, mulberry32, JUMPS, report, yawTo } from './flow.js';
import { createFallbackWorld, createFallbackActors, createFallbackAudio } from './fallback.js';

window.__gameBooted = true;

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
function angDiff(a, b) { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; }
const isMobile = (matchMedia && matchMedia('(pointer: coarse)').matches) || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const DEBUG = /debug/i.test(location.hash);
const SKIP = /skip/i.test(location.hash);
const QKEY = 'firstsnow.quality', TUTKEY = 'firstsnow.tutorial', MUTEKEY = 'firstsnow.muted';
const QNAMES = { high: '精緻', low: '省電', compat: '相容' };
const QNOTES = {
  high: '完整光影與柔光。較新的手機或電腦適用。',
  low: '降低解析度、關掉陰影，比較省電也比較不燙。',
  compat: '不走後製特效，直接畫。畫面全黑或太亮時請選這個。',
};
const PR_CAP = { high: 1.75, low: 1.25, compat: 1.0 };
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 無痕模式 */ } },
};
if (!isMobile) document.body.classList.add('desk');

// ---------------- 畫面切換 ----------------
function setProgress(k, text) {
  $('bar').style.width = (clamp(k, 0, 1) * 100).toFixed(1) + '%';
  if (text) $('loadHint').textContent = text;
}
function showError(msg) {
  try { clearTimeout(window.__bootTimer); } catch (e) { /* */ }
  $('errorText').textContent = msg;
  $('error').classList.remove('hidden');
  $('loading').classList.add('hidden'); $('start').classList.add('hidden');
}
function hasWebGL2() {
  try { const c = document.createElement('canvas'); return !!(window.WebGL2RenderingContext && c.getContext('webgl2')); } catch (e) { return false; }
}

// ---------------- 全域狀態 ----------------
let renderer, scene, camera, world, actors, audio, sim, fox, rng;
let quality = (() => { const q = store.get(QKEY); return QNAMES[q] ? q : (isMobile ? 'low' : 'high'); })();
let paused = false, started = false, muted = store.get(MUTEKEY) === '1';
const fallbacks = [];
let renderErrors = 0;
let keeperLight = null, keeperLampK = 1, keeperFlick = 0;

// ---------------- 啟動 ----------------
boot().catch(e => { report('boot', e); showError('載入的時候出了點問題，請重新整理再試一次。（' + (e && e.message ? e.message : e) + '）'); });

async function boot() {
  if (!hasWebGL2()) {
    showError('這台裝置的瀏覽器無法使用 WebGL 2，所以畫不出這個 3D 場景。可以試試更新瀏覽器、改用最新版的 Chrome 或 Safari，或在瀏覽器設定裡打開「硬體加速」。');
    return;
  }
  setProgress(0.02, '準備畫布');
  try {
    renderer = new THREE.WebGLRenderer({ antialias: !isMobile && quality === 'high', powerPreference: 'high-performance', alpha: false, stencil: false });
  } catch (e) {
    showError('瀏覽器拒絕建立 3D 畫面（WebGL）。請關掉其他分頁或重新整理，或改用其他瀏覽器。');
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PR_CAP[quality]));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = shadowsFor(quality);
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  $('stage').appendChild(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost', e => { e.preventDefault(); showError('畫面被瀏覽器中斷了（可能是記憶體不夠）。請重新整理；如果一直發生，暫停選單裡選「省電」或「相容」。'); });

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 700);
  camera.position.set(0, 3, 70);
  const seed = ((Date.now() & 0xffffffff) ^ Math.floor((performance.now() % 1) * 1e9) ^ Math.floor(Math.random() * 1e9)) >>> 0;
  rng = mulberry32(seed);

  // 狐狸模型（下載有真實進度）
  setProgress(0.04, '狐狸醒了');
  const FOX_BYTES = 217177;
  await loadBytes('fox.glb', n => setProgress(0.04 + 0.24 * Math.min(1, n / FOX_BYTES)));
  const gltf = await loadGLB(GLTFLoader, 'fox.glb');
  setProgress(0.3, '下雪了');

  // 世界
  try {
    const mod = await import('./world.js');
    world = await mod.createWorld({ THREE, renderer, scene, camera, quality, rng, onProgress: k => setProgress(0.3 + 0.52 * clamp(+k || 0, 0, 1), '山路上積了雪') });
    if (!world || typeof world.heightAt !== 'function' || !world.path || !world.lanterns || world.lanterns.length < 7) throw new Error('world 不符合契約');
  } catch (e) {
    report('world.js', e); fallbacks.push('world');
    clearScene();
    world = await createFallbackWorld({ THREE, renderer, scene, camera, rng, onProgress: k => setProgress(0.3 + 0.52 * k) });
  }
  setProgress(0.84, '婆婆提起了燈');
  fox = setupFox(gltf);
  try {
    const mod = await import('./actors.js');
    actors = await mod.createActors({ THREE, scene, world, foxGLTF: gltf, rng, foxScale: fox.scale });
    if (!actors || !actors.keeper || !actors.keeper.object) throw new Error('actors 不符合契約');
  } catch (e) { report('actors.js', e); fallbacks.push('actors'); actors = createFallbackActors({ THREE, scene }); }
  setProgress(0.9, '風聲');
  try {
    const mod = await import('./audio.js');
    audio = await mod.createAudio();
    if (!audio) throw new Error('audio 不符合契約');
  } catch (e) { report('audio.js', e); fallbacks.push('audio'); audio = createFallbackAudio(); }

  // 婆婆手提燈的即時光（world 只用 3 盞點光源，這是第 4 盞）
  if (actors && actors.keeper && !fallbacks.includes('actors')) {
    keeperLight = new THREE.PointLight(0xffa552, 0, 8, 2); keeperLight.castShadow = false; scene.add(keeperLight);
    const orig = actors.keeper.setLantern && actors.keeper.setLantern.bind(actors.keeper);
    if (orig) actors.keeper.setLantern = (k) => { keeperLampK = k; return orig(k); };
  }
  sim = createSim({ THREE, world, actors, audio, rng, story: STORY });
  attachMouth();
  placeKeeperObject();
  call(() => world.setQuality(quality));
  call(() => world.setTime(0.05));
  call(() => world.setBeacon('L1'));
  initCamera();
  setProgress(0.95, '點燈');
  // 先編譯著色器，避免一開始卡頓
  try { updateCamera(0.016); renderer.compile(scene, camera); } catch (e) { report('compile', e); }
  setProgress(1, '');
  setupInput();
  setupUI();
  onResize();
  addEventListener('resize', onResize);
  if (window.visualViewport) visualViewport.addEventListener('resize', onResize);
  clearTimeout(window.__bootTimer);
  requestAnimationFrame(frame);
  setTimeout(() => {
    $('loading').classList.add('fade-out');
    $('start').classList.remove('hidden');
    setTimeout(() => $('loading').classList.add('hidden'), 1000);
  }, 250);
}
function clearScene() { while (scene.children.length) scene.remove(scene.children[0]); scene.fog = null; scene.background = null; }
function shadowsFor(q) { return q === 'high' || (q === 'low' && !isMobile); }
function call(fn) { try { return fn(); } catch (e) { report('call', e); return undefined; } }

// ---------------- 狐狸 ----------------
function setupFox(gltf) {
  const inner = SkeletonUtils.clone(gltf.scene);   // 自己複製一份，原檔留給 actors（L7 回聲）
  inner.rotation.y = Math.PI;                     // 原檔面向 +Z → 轉成面向 −Z
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner, true);
  const size = box.getSize(new THREE.Vector3());
  let len = Math.max(size.x, size.z);
  if (!Number.isFinite(len) || len < 1e-3) len = 154.7;
  const s = 0.95 / len;
  inner.scale.setScalar(s);
  inner.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(inner, true);
  inner.position.y = Number.isFinite(box2.min.y) ? -box2.min.y : 0;
  const root = new THREE.Group(); root.name = 'fox'; root.add(inner); scene.add(root);
  let head = null;
  inner.traverse(o => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; }
    if (!head && o.isBone && /head/i.test(o.name)) head = o;
  });
  if (!head) inner.traverse(o => { if (!head && /head/i.test(o.name)) head = o; });
  const mixer = new THREE.AnimationMixer(inner);
  const clips = gltf.animations || [];
  const byName = n => clips.find(c => c.name.toLowerCase().includes(n));
  const cSurvey = byName('survey') || clips[0], cWalk = byName('walk') || clips[1] || clips[0], cRun = byName('run') || clips[2] || clips[0];
  const act = c => { const a = mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); return a; };
  const survey = act(cSurvey), walk = act(cWalk), run = act(cRun);
  survey.setEffectiveWeight(1); survey.timeScale = 0; survey.time = 0;
  walk.time = rng() * cWalk.duration;
  // 自然速度：腳在著地期往後掃的距離 ÷ 著地時間（原檔單位量過：walk ≈ 41.6、run ≈ 74；著地比 0.6 / 0.38）
  const walkNat = 41.6 * s / (0.6 * cWalk.duration), runNat = 74 * s / (0.38 * cRun.duration);
  const rate = 1 + (rng() * 2 - 1) * 0.05;          // 動畫速率 ±5%（每局）
  return {
    root, inner, head, mixer, survey, walk, run, walkNat: walkNat || 0.6, runNat: runNat || 1.05, rate, scale: s,
    w: { idle: 1, walk: 0, run: 0 }, surveyT: -1, surveyDur: cSurvey.duration, headTurn: 0, tilt: new THREE.Quaternion(), lastSpeed: 0,
  };
}
function attachMouth() {
  const m = sim.mouth;
  if (fox.head) {
    fox.inner.updateMatrixWorld(true);
    const p = fox.inner.localToWorld(new THREE.Vector3(0, 50, 60));   // 原檔座標：嘴在鼻尖下後方
    fox.head.add(m); m.position.copy(fox.head.worldToLocal(p));
  } else { fox.root.add(m); m.position.set(0, 0.3, -0.42); }
}
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
function updateFoxVisual(dt) {
  const F = sim.S.fox;
  fox.root.position.set(F.pos.x, F.pos.y + F.hop, F.pos.z);
  // 依法線傾斜，最多 15°
  let n = call(() => world.normalAt(F.pos.x, F.pos.z));
  if (!n || !Number.isFinite(n.y)) n = _up;
  _v.copy(n).normalize();
  const ang = Math.acos(clamp(_v.dot(_up), -1, 1));
  _v2.crossVectors(_up, _v);
  if (_v2.lengthSq() > 1e-8 && ang > 1e-4) _q2.setFromAxisAngle(_v2.normalize(), Math.min(ang, 15 * Math.PI / 180)); else _q2.identity();
  fox.tilt.slerp(_q2, 1 - Math.exp(-dt * 8));
  _q.setFromAxisAngle(_up, F.yaw);
  fox.root.quaternion.copy(fox.tilt).multiply(_q);
  // 動畫混合（依實際速度在 Survey / Walk / Run 間交叉淡入淡出）
  const sp = F.animSpeed;
  const wMove = smooth((sp - 0.04) / 0.3), wRun = smooth((sp - 2.3) / 1.0);
  const target = { idle: 1 - wMove, walk: wMove * (1 - wRun), run: wMove * wRun };
  const k = 1 - Math.exp(-dt / 0.12);
  for (const key of ['idle', 'walk', 'run']) fox.w[key] += (target[key] - fox.w[key]) * k;
  fox.survey.setEffectiveWeight(fox.w.idle); fox.walk.setEffectiveWeight(fox.w.walk); fox.run.setEffectiveWeight(fox.w.run);
  const dir = F.backward ? -1 : 1;
  fox.walk.timeScale = dir * Math.max(0.35, sp) / fox.walkNat;      // 步伐跟速度走：腳不滑
  fox.run.timeScale = Math.max(0.5, sp) / fox.runNat;
  if (fox.surveyT >= 0) {
    fox.surveyT += dt;
    if (fox.surveyT >= fox.surveyDur / fox.rate || sp > 0.2) { fox.surveyT = -1; fox.survey.timeScale = 0; fox.survey.time = 0; }
  }
  fox.mixer.update(dt);
  // Survey 時頭偏向隨機一側
  const wantTurn = fox.surveyT >= 0 ? Math.sin(Math.PI * clamp(fox.surveyT / (fox.surveyDur / fox.rate), 0, 1)) * 0.35 * fox.surveySide : 0;
  fox.headTurn += (wantTurn - fox.headTurn) * (1 - Math.exp(-dt * 6));
  if (fox.head && Math.abs(fox.headTurn) > 1e-3 && fox.head.parent) {
    fox.head.parent.getWorldQuaternion(_q2).invert();
    _v.copy(_up).applyQuaternion(_q2).normalize();
    _q.setFromAxisAngle(_v, fox.headTurn);
    fox.head.quaternion.premultiply(_q);
  }
}
function startSurvey(side) {
  if (fox.surveyT >= 0) return;
  fox.surveyT = 0; fox.surveySide = side || 1;
  fox.survey.reset(); fox.survey.play(); fox.survey.timeScale = fox.rate;
}
function placeKeeperObject() {
  const K = sim.S.keeper, ob = actors.keeper && actors.keeper.object;
  if (ob) { ob.position.copy(K.pos); ob.rotation.y = K.yaw; }
}

// ---------------- 鏡頭 ----------------
const cam = { yaw: 0, height: 2.0, dist: 4.5, frac: 1, follow: new THREE.Vector3(), look: new THREE.Vector3(), lastDrag: -99, dragging: false,
  key: 'follow', blendT: 1, fromP: new THREE.Vector3(), fromL: new THREE.Vector3(), pos: new THREE.Vector3(), at: new THREE.Vector3(), shot: null, backward: false };
let clock = 0;
function initCamera() {
  const F = sim.S.fox;
  cam.yaw = F.yaw; cam.follow.copy(F.pos); cam.look.copy(F.pos).y += 0.45;
  followTarget(0.016, cam.pos, cam.at);
  camera.position.copy(cam.pos); camera.lookAt(cam.at);
}
function H(x, z) { const y = call(() => world.heightAt(x, z)); return Number.isFinite(y) ? y : 0; }
function blockDist(from, to) {
  const len = from.distanceTo(to);
  let best = len;
  const r = call(() => world.raycastBlock(from, to));
  if (typeof r === 'number' && Number.isFinite(r)) best = Math.min(best, r);
  for (let i = 1; i <= 10; i++) {              // 再用 heightAt 補一次地形
    const t = i / 10; _v.lerpVectors(from, to, t);
    if (_v.y < H(_v.x, _v.z) + 0.35) { best = Math.min(best, len * (i - 1) / 10); break; }
  }
  return best;
}
function followTarget(dt, outP, outL) {
  const S = sim.S, F = S.fox;
  if (!cam.dragging && clock - cam.lastDrag > 2 && !cam.backward) {
    const rate = F.animSpeed > 0.2 ? 1.1 : 0.45;
    cam.yaw += angDiff(cam.yaw, F.yaw) * (1 - Math.exp(-dt * rate));
  }
  const wantDist = (F.animSpeed > 2.6 ? 5.5 : 4.5) + (S.overlook ? 2.5 : 0);
  cam.dist += (wantDist - cam.dist) * (1 - Math.exp(-dt * 1.2));
  const wantH = cam.height + (S.overlook ? 1.2 : 0);
  cam.follow.lerp(F.pos, 1 - Math.exp(-dt / 0.25));
  const head = _v2.set(cam.follow.x, cam.follow.y + 0.55, cam.follow.z);
  const full = new THREE.Vector3(head.x + Math.sin(cam.yaw) * cam.dist, cam.follow.y + wantH, head.z + Math.cos(cam.yaw) * cam.dist);
  const L = head.distanceTo(full) || 1;
  const ok = Math.max(1.2, blockDist(head, full) - 0.25);
  const f = clamp(ok / L, 1.2 / L, 1);
  cam.frac = f < cam.frac ? cam.frac + (f - cam.frac) * (1 - Math.exp(-dt * 30)) : cam.frac + (f - cam.frac) * (1 - Math.exp(-dt * 1.2));
  outP.lerpVectors(head, full, cam.frac);
  outP.y = Math.max(outP.y, H(outP.x, outP.z) + 0.6);
  cam.look.lerp(_v.set(F.pos.x, F.pos.y + 0.45, F.pos.z), 1 - Math.exp(-dt / 0.4));
  outL.copy(cam.look);
}
function lanternShot(i, t, outP, outL) {
  const S = sim.S, K = S.keeper;
  const L = world.lanterns[i]; if (!L) return followTarget(0.016, outP, outL);
  const base = new THREE.Vector3().copy(L.base || L.position), fp = new THREE.Vector3().copy(L.position || base);
  if (!cam.shot || cam.shot.i !== i) {
    const v = new THREE.Vector3(K.pos.x - base.x, 0, K.pos.z - base.z);
    if (v.lengthSq() < 1e-4) v.set(0, 0, 1);
    v.normalize();
    let best = null;
    for (const sgn of [1, -1, 1.6, -1.6]) {
      const a = sgn * 50 * Math.PI / 180;
      const d = new THREE.Vector3(v.x * Math.cos(a) - v.z * Math.sin(a), 0, v.x * Math.sin(a) + v.z * Math.cos(a));
      const p = new THREE.Vector3(fp.x + d.x * 3.3, fp.y + 0.5, fp.z + d.z * 3.3);
      p.y = Math.max(p.y, H(p.x, p.z) + 0.8);
      const o = new THREE.Vector3(fp.x + d.x * 0.6, fp.y + 0.1, fp.z + d.z * 0.6);   // 從燈罩外面開始量，免得打到燈籠自己
      const free = blockDist(o, p) + 0.6;
      const score = free / fp.distanceTo(p);
      if (!best || score > best.score + 0.05) best = { d, score };
      if (score > 0.98) break;
    }
    cam.shot = { i, d: best.d };
  }
  const dist = 3.3 - 0.9 * smooth(t / 2);
  const d = cam.shot.d;
  outP.set(fp.x + d.x * dist, fp.y + 0.45, fp.z + d.z * dist);
  const lim = blockDist(new THREE.Vector3(fp.x + d.x * 0.6, fp.y + 0.1, fp.z + d.z * 0.6), outP) + 0.6;
  if (lim < dist) outP.set(fp.x + d.x * Math.max(1.0, lim - 0.2), fp.y + 0.45, fp.z + d.z * Math.max(1.0, lim - 0.2));
  outP.y = Math.max(outP.y, H(outP.x, outP.z) + 0.6);
  outL.set(fp.x * 0.7 + K.pos.x * 0.3, fp.y * 0.7 + (K.pos.y + 1.1) * 0.3 - 0.1, fp.z * 0.7 + K.pos.z * 0.3);
}
function endingShot(t, outP, outL) {
  if (!cam.endA) { cam.endA = camera.position.clone(); cam.endAL = cam.at.clone(); }
  const L7 = world.lanterns[6], top = (L7 && (L7.position || L7.base)) || sim.S.keeper.pos;
  const vv = (world.sites && world.sites.valleyView) || new THREE.Vector3(20, 0, 80);
  const d = new THREE.Vector3(vv.x - top.x, 0, vv.z - top.z).normalize();
  const endP = new THREE.Vector3(top.x - d.x * 5, top.y + 7, top.z - d.z * 5);
  endP.y = Math.max(endP.y, H(endP.x, endP.z) + 2);
  const endL = new THREE.Vector3(top.x + d.x * 40, top.y - 9, top.z + d.z * 40);
  const k = smooth(t / 8);
  outP.lerpVectors(cam.endA, endP, k); outL.lerpVectors(cam.endAL, endL, k);
}
function updateCamera(dt) {
  const S = sim.S, c = S.cine;
  let key = 'follow';
  if (c && c.mode === 'lantern') key = 'lantern' + c.index;
  else if (c && c.mode === 'echo') key = 'lantern' + c.index;   // 回聲時鏡頭不動
  else if (c && c.mode === 'ending') key = 'ending';
  if (key !== cam.key) {
    cam.fromP.copy(camera.position); cam.fromL.copy(cam.at); cam.blendT = 0; cam.key = key;
    if (key === 'follow') { cam.follow.copy(S.fox.pos); cam.yaw = Math.atan2(camera.position.x - S.fox.pos.x, camera.position.z - S.fox.pos.z); cam.lastDrag = clock - 1; cam.frac = 1; }
    if (key !== 'ending') cam.endA = null;
  }
  const P = cam.pos, Lk = cam.at.clone();
  if (key === 'follow') followTarget(dt, P, Lk);
  else if (key === 'ending') endingShot(S.t - c.t0, P, Lk);   // c.t0 是 sim 時間
  else {
    const t0 = cam.shotT0 && cam.shotKey === key ? cam.shotT0 : (cam.shotKey = key, cam.shotT0 = clock);
    const holdT = c.mode === 'echo' ? 2 : clock - t0;
    lanternShot(c.index, Math.min(holdT, 2), P, Lk);
  }
  if (cam.blendT < 1) {
    cam.blendT = Math.min(1, cam.blendT + dt / 0.6);
    const k = smooth(cam.blendT);
    camera.position.lerpVectors(cam.fromP, P, k);
    cam.at.lerpVectors(cam.fromL, Lk, k);
  } else { camera.position.copy(P); cam.at.copy(Lk); }
  camera.lookAt(cam.at);
  $('vignette').classList.toggle('on', !!(c && c.mode === 'echo'));
  $('letterbox').classList.toggle('on', !!(c && (c.mode === 'lantern' || c.mode === 'echo' || c.mode === 'ending')));
}

// ---------------- 輸入 ----------------
const input = { keys: new Set(), press: false, held: false, call: false, actDown: false, keyAct: false,
  joy: { id: null, ox: 0, oy: 0, x: 0, y: 0 }, drag: { id: null, x: 0, y: 0 } };
function setupInput() {
  const layer = $('touch');
  layer.addEventListener('pointerdown', e => {
    if (!started || paused) return;
    e.preventDefault();
    if (sim.S.locked) { sim.tap(); return; }
    if (e.pointerType !== 'mouse' && e.clientX < innerWidth / 2 && input.joy.id === null) {
      input.joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
      const j = $('joy'); j.style.left = e.clientX + 'px'; j.style.top = e.clientY + 'px'; j.classList.add('on');
    } else if (input.drag.id === null) {
      input.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; cam.dragging = true;
    } else return;
    try { layer.setPointerCapture(e.pointerId); } catch (err) { /* */ }
  });
  layer.addEventListener('pointermove', e => {
    if (e.pointerId === input.joy.id) {
      let dx = e.clientX - input.joy.ox, dy = e.clientY - input.joy.oy; const d = Math.hypot(dx, dy);
      if (d > 60) { dx *= 60 / d; dy *= 60 / d; }
      input.joy.x = dx / 60; input.joy.y = dy / 60;
      const knob = $('joy').firstElementChild; knob.style.transform = `translate(${dx}px, ${dy}px)`;
      $('joy').classList.toggle('run', d / 60 > 0.7);
    } else if (e.pointerId === input.drag.id) {
      const dx = e.clientX - input.drag.x, dy = e.clientY - input.drag.y;
      input.drag.x = e.clientX; input.drag.y = e.clientY;
      const sens = e.pointerType === 'mouse' ? 0.0055 : 0.0075;
      cam.yaw -= dx * sens; cam.height = clamp(cam.height + dy * 0.012, 0.9, 3.6); cam.lastDrag = clock;
    }
  });
  const up = e => {
    if (e.pointerId === input.joy.id) { input.joy.id = null; input.joy.x = input.joy.y = 0; $('joy').classList.remove('on', 'run'); $('joy').firstElementChild.style.transform = ''; }
    if (e.pointerId === input.drag.id) { input.drag.id = null; cam.dragging = false; cam.lastDrag = clock; }
  };
  layer.addEventListener('pointerup', up); layer.addEventListener('pointercancel', up); layer.addEventListener('lostpointercapture', up);
  // 互動鍵：按下、按住、放開（多指同時操作：每顆鈕自己抓自己的 pointer）
  const act = $('btnAct');
  act.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); if (!started || paused) return;
    if (sim.S.locked) { sim.tap(); return; }
    input.actDown = true; input.press = true; act.classList.add('down');
    try { act.setPointerCapture(e.pointerId); } catch (err) { /* */ }
  });
  const actUp = () => { input.actDown = false; act.classList.remove('down'); };
  act.addEventListener('pointerup', actUp); act.addEventListener('pointercancel', actUp); act.addEventListener('lostpointercapture', actUp);
  const cb = $('btnCall');
  cb.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation(); if (!started || paused) return;
    if (sim.S.locked) { sim.tap(); return; }
    input.call = true; cb.classList.add('down');
  });
  const cbUp = () => cb.classList.remove('down');
  cb.addEventListener('pointerup', cbUp); cb.addEventListener('pointercancel', cbUp);

  addEventListener('keydown', e => {
    if (e.repeat) { if (['Space', 'KeyE'].includes(e.code)) e.preventDefault(); return; }
    const k = e.code;
    if (k === 'Escape' || k === 'KeyP') { if (started) togglePause(); return; }
    if (!started) { if (k === 'Space' || k === 'Enter') beginGame(); return; }
    if (paused) return;
    if (DEBUG && /^Digit\d$/.test(k)) { const n = +k.slice(5); if (JUMPS[n]) { sim.jump(JUMPS[n]); resetForJump(); } return; }
    if (DEBUG && k === 'KeyX') { sim.jump('ending'); resetForJump(); return; }
    if (sim.S.locked && (k === 'Space' || k === 'Enter' || k === 'KeyE')) { sim.tap(); e.preventDefault(); return; }
    if (k === 'Space' || k === 'KeyE') { input.keyAct = true; input.press = true; $('btnAct').classList.add('down'); e.preventDefault(); }
    if (k === 'KeyQ') input.call = true;
    input.keys.add(k);
  });
  addEventListener('keyup', e => {
    input.keys.delete(e.code);
    if (e.code === 'Space' || e.code === 'KeyE') { input.keyAct = false; $('btnAct').classList.remove('down'); }
  });
  addEventListener('blur', () => { input.keys.clear(); input.keyAct = false; input.actDown = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && started && !paused) togglePause(true); });
  addEventListener('contextmenu', e => e.preventDefault());
}
function buildInput() {
  const K = input.keys;
  let sx = (K.has('KeyD') || K.has('ArrowRight') ? 1 : 0) - (K.has('KeyA') || K.has('ArrowLeft') ? 1 : 0);
  let fy = (K.has('KeyW') || K.has('ArrowUp') ? 1 : 0) - (K.has('KeyS') || K.has('ArrowDown') ? 1 : 0);
  let mag = 0, run = K.has('ShiftLeft') || K.has('ShiftRight');
  if (sx || fy) { const l = Math.hypot(sx, fy); sx /= l; fy /= l; mag = 1; }
  if (input.joy.id !== null) {
    const jx = input.joy.x, jy = -input.joy.y, m = Math.hypot(jx, jy);
    if (m > 0.12) { sx = jx / m; fy = jy / m; mag = Math.min(1, m / 0.7); run = m > 0.7; }
  }
  // 鏡頭相對：前 = 鏡頭看向狐狸的水平方向
  const F = sim.S.fox;
  let fx = F.pos.x - camera.position.x, fz = F.pos.z - camera.position.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  const mx = fx * fy + (-fz) * sx, mz = fz * fy + fx * sx;
  cam.backward = mag > 0 && fy < -0.5 && Math.abs(sx) < 0.6;
  const out = { mx, mz, mag, run, press: input.press, held: input.actDown || input.keyAct, call: input.call };
  input.press = false; input.call = false;
  return out;
}

// ---------------- UI ----------------
function setupUI() {
  const st = $('start');
  st.addEventListener('pointerdown', e => { e.preventDefault(); beginGame(); });
  $('btnPause').addEventListener('pointerdown', e => { e.stopPropagation(); togglePause(); });
  $('btnResume').addEventListener('click', () => togglePause(false));
  $('btnMute').addEventListener('pointerdown', e => { e.stopPropagation(); muted = !muted; store.set(MUTEKEY, muted ? '1' : '0'); call(() => audio.setMuted(muted)); $('btnMute').classList.toggle('muted', muted); });
  $('btnMute').classList.toggle('muted', muted);
  for (const b of document.querySelectorAll('#qseg button')) b.addEventListener('click', () => setQuality(b.dataset.q));
  markQuality();
  $('btnAgain').addEventListener('click', () => { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* */ } location.reload(); });
  if (DEBUG) $('debug').classList.remove('hidden');
  // 第一次的搖桿圖示
  $('tutorial').innerHTML = isMobile
    ? '<svg viewBox="0 0 96 96" fill="none" stroke="#e9eef6" stroke-width="1.6" stroke-linecap="round"><circle cx="48" cy="48" r="36" opacity=".45"/><circle cx="60" cy="38" r="14" fill="rgba(233,238,246,.25)"/><path d="M60 38 L82 18 M76 17 L82 18 L81 24" opacity=".7"/></svg>'
    : '<svg viewBox="0 0 132 92" fill="none" stroke="#e9eef6" stroke-width="1.4"><g font-family="system-ui" font-size="15" fill="#e9eef6" stroke="none" text-anchor="middle"><text x="66" y="27">W</text><text x="27" y="69">A</text><text x="66" y="69">S</text><text x="105" y="69">D</text></g><rect x="50" y="6" width="32" height="32" rx="6" opacity=".6"/><rect x="11" y="48" width="32" height="32" rx="6" opacity=".6"/><rect x="50" y="48" width="32" height="32" rx="6" opacity=".6"/><rect x="89" y="48" width="32" height="32" rx="6" opacity=".6"/></svg>';
}
let tutorialOn = false, tutorialDist = 0;
function beginGame() {
  if (started) return;
  started = true;
  call(() => audio.start()); call(() => audio.setMuted(muted)); call(() => audio.ui && audio.ui());
  // iOS 有時只認 touchend/click 才解鎖聲音：再補叫一次（audio.start 可重複呼叫）
  const unlock = () => { call(() => audio.start()); if (!muted && !paused) call(() => audio.setMuted(false)); };
  addEventListener('pointerup', unlock, { once: true }); addEventListener('touchend', unlock, { once: true }); addEventListener('click', unlock, { once: true });
  $('start').classList.add('fade-out'); setTimeout(() => $('start').classList.add('hidden'), 900);
  $('hud').classList.remove('hidden'); requestAnimationFrame(() => $('hud').classList.remove('off'));
  if (store.get(TUTKEY) !== '1') { tutorialOn = true; setTimeout(() => { if (tutorialOn) $('tutorial').classList.add('on'); }, 4000); }
  sim.start(SKIP ? 'ending' : 'intro');
  if (SKIP) resetForJump();
}
function resetForJump() {
  const S = sim.S;
  document.querySelectorAll('#lamps i').forEach((d, i) => d.classList.toggle('lit', !!S.lit[i]));
  cam.key = 'none'; cam.blendT = 1; cam.follow.copy(S.fox.pos); cam.yaw = S.fox.yaw; cam.look.copy(S.fox.pos);
  hideSubtitle();
}
function togglePause(force) {
  const want = force === undefined ? !paused : force;
  if (want === paused) return;
  paused = want;
  $('pause').classList.toggle('hidden', !paused);
  call(() => audio.ui());
  call(() => audio.setMuted(paused || muted));
  if (!paused) { last = performance.now(); input.keys.clear(); }
}
function markQuality() {
  for (const b of document.querySelectorAll('#qseg button')) b.classList.toggle('on', b.dataset.q === quality);
  $('qnote').textContent = QNOTES[quality];
}
function setQuality(q) {
  if (!QNAMES[q]) return;
  quality = q; store.set(QKEY, q); markQuality();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PR_CAP[q]));
  renderer.shadowMap.enabled = shadowsFor(q);
  scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { m.needsUpdate = true; }); } });
  call(() => world.setQuality(q));
  onResize();
}
function onResize() {
  if (!renderer) return;
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.fov = w / h < 0.75 ? 62 : 55;    // 直拿手機時視野寬一點
  camera.updateProjectionMatrix();
  call(() => world.resize(w, h));
}

// 字幕
let subTimer = 0, subKind = '';
function showSubtitle(e) {
  const el = $('subtitle');
  el.className = 'show ' + (e.who === 'narration' ? 'narration' : e.who === 'echo' ? 'echo' : 'keeper');
  el.textContent = '';
  if (e.who === 'keeper') { const w = document.createElement('span'); w.className = 'who'; w.textContent = '婆婆'; el.appendChild(w); }
  el.appendChild(document.createTextNode(e.text));
  subTimer = e.dur + 0.3; subKind = e.kind;
}
function hideSubtitle() { $('subtitle').classList.remove('show'); subTimer = 0; }

// 互動提示（HTML 疊在螢幕座標上）
const promptEls = new Map();
const ICON = { paw: '#i-paw', mouth: '#i-mouth', nose: '#i-nose', drop: '#i-drop' };
function updatePrompts() {
  const S = sim.S, seen = new Set(), W = innerWidth, Hh = innerHeight;
  for (const p of (started && !S.locked ? S.prompts : [])) {
    const key = p.id + ':' + p.x.toFixed(1) + ':' + p.z.toFixed(1);
    _v.set(p.x, p.y + 0.95, p.z).project(camera);
    if (_v.z > 1 || _v.z < -1) continue;
    seen.add(key);
    let el = promptEls.get(key);
    if (!el) {
      el = document.createElement('div'); el.className = 'prompt'; el.innerHTML = '<svg viewBox="0 0 24 24"><use href="#i-paw"/></svg>';
      $('prompts').appendChild(el); promptEls.set(key, el); el._icon = '';
    }
    if (el._icon !== p.icon) { el._icon = p.icon; el.firstChild.firstChild.setAttribute('href', ICON[p.icon] || '#i-paw'); }
    const x = clamp((_v.x * 0.5 + 0.5) * W, 24, W - 24), y = clamp((-_v.y * 0.5 + 0.5) * Hh, 60, Hh - 24);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    if (el.classList.contains('near') !== p.near) el.classList.toggle('near', p.near);
    el.classList.toggle('warm', !!p.warm);
    el.style.opacity = p.far ? '0.75' : '';
  }
  for (const [k, el] of promptEls) if (!seen.has(k)) { el.remove(); promptEls.delete(k); }
  // 互動鍵與呼喚鍵
  const a = S.action, btn = $('btnAct');
  btn.classList.toggle('active', !!a.active && started && !S.locked);
  const icon = ICON[a.icon] || '#i-paw';
  const use = btn.querySelector('use');
  if (use.getAttribute('href') !== icon) use.setAttribute('href', icon);
  const lbl = btn.querySelector('.lbl'); const t = a.carry ? '放下' : ''; if (lbl.textContent !== t) lbl.textContent = t;
  $('btnCall').classList.toggle('ready', !!S.callReady);
  $('btnCall').classList.toggle('cool', !S.callReady);
}

// 片尾
function showCard(lines) {
  const c = $('card'); $('cardText').textContent = '';
  for (const l of lines) { const d = document.createElement('div'); d.textContent = l; $('cardText').appendChild(d); }
  c.classList.remove('hidden'); requestAnimationFrame(() => c.classList.add('on'));
}
async function showCredits(lines) {
  hideSubtitle();
  $('hud').classList.add('off');
  const box = $('creditLines'); box.textContent = '';
  for (const l of lines) { const d = document.createElement('div'); d.className = 'line'; d.textContent = l; box.appendChild(d); }
  try {
    const res = await fetch('./assets/credits.json', { cache: 'no-cache' });
    if (res.ok) {
      const list = await res.json();
      if (Array.isArray(list) && list.length) {
        const wrap = $('assetList');
        for (const it of list) {
          const d = document.createElement('div');
          const b = document.createElement('b'); b.textContent = it.title || it.file || ''; d.appendChild(b);
          const meta = [it.author, it.license].filter(Boolean).join('　');
          if (meta) d.appendChild(document.createTextNode('　' + meta));
          if (it.file && it.title) { d.appendChild(document.createElement('br')); d.appendChild(document.createTextNode(it.file)); }
          if (it.url && /^https?:\/\//.test(it.url)) {
            d.appendChild(document.createElement('br'));
            const a = document.createElement('a'); a.href = it.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = it.url; d.appendChild(a);
          }
          wrap.appendChild(d);
        }
        wrap.classList.remove('hidden');
      }
    }
  } catch (e) { /* 讀不到就略過 */ }
  $('card').classList.remove('on'); setTimeout(() => $('card').classList.add('hidden'), 2400);
  const c = $('credits'); c.classList.remove('hidden'); requestAnimationFrame(() => c.classList.add('on'));
  // 慢慢往上捲
  const roll = $('roll'); let y = 0;
  const scroll = () => { if (!c.classList.contains('on')) return; y += 0.35; if (y < roll.scrollHeight) { roll.scrollTop = y; requestAnimationFrame(scroll); } };
  roll.addEventListener('pointerdown', () => { y = 1e9; }, { once: true });
  setTimeout(scroll, 2600);
}

// ---------------- 主迴圈 ----------------
let last = performance.now(), fpsAcc = 0, fpsN = 0, fps = 0, streamT = 0;
const STREAM = [[-50, 16, -24], [0, 7, 10], [50, 1, 44]].map(a => new THREE.Vector3(...a));
function nearestStream(p) {
  const st = world && world._debug && world._debug.stream;
  if (st && st.nearestAll && st.posAt) {   // 真實溪流中線（水面高度用 levelAt）
    try {
      const q = st.nearestAll(p.x, p.z), xz = st.posAt(q.s);
      const lv = world._debug.levelAt ? world._debug.levelAt(q.s) : world.heightAt(xz[0], xz[1]);
      return new THREE.Vector3(xz[0], lv, xz[1]);
    } catch (e) { /* 用下面的折線 */ }
  }
  let best = null, bd = Infinity;
  for (let i = 1; i < STREAM.length; i++) {
    const a = STREAM[i - 1], b = STREAM[i], ab = _v2.subVectors(b, a), t = clamp(_v.subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
    const q = a.clone().addScaledVector(ab, t), d = q.distanceTo(p);
    if (d < bd) { bd = d; best = q; }
  }
  return best;
}
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000; last = now;
  if (!(dt > 0)) dt = 0.016;
  dt = Math.min(dt, 0.05);
  if (paused) return;
  clock += dt;
  fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  const inp = started ? buildInput() : {};
  try { sim.update(started ? dt : 0, inp); } catch (e) { report('sim', e); }
  for (const e of sim.events.splice(0)) handleEvent(e);
  if (subTimer > 0) { subTimer -= dt; if (subTimer <= 0) hideSubtitle(); }
  if (tutorialOn) { tutorialDist = sim.S.fox.dist; if (tutorialDist > 2) { tutorialOn = false; $('tutorial').classList.remove('on'); store.set(TUTKEY, '1'); } }
  try { updateFoxVisual(dt); } catch (e) { report('foxVisual', e); }
  try { updateCamera(dt); } catch (e) { report('camera', e); }
  call(() => actors.update(dt, clock));
  if (keeperLight) call(() => {
    const p = actors.keeper.lanternWorldPos(); keeperLight.position.copy(p);
    keeperFlick += (Math.random() - 0.5) * dt * 6; keeperFlick *= Math.pow(0.2, dt);   // 燈火的隨機搖曳
    keeperLight.intensity = 2.6 * keeperLampK * (1 + keeperFlick * 0.6 + Math.sin(clock * 7.3) * 0.04);
  });
  call(() => world.update(dt, clock, sim.S.fox.pos));
  call(() => audio.setListener(camera.position, camera.quaternion));
  streamT -= dt; if (streamT <= 0) { streamT = 0.25; const p = nearestStream(camera.position); call(() => audio.setStream(p)); }
  call(() => audio.update(dt));
  updatePrompts();
  render();
  if (DEBUG) {
    const S = sim.S, info = renderer.info.render;
    $('debug').textContent = `FPS ${fps.toFixed(0)}  calls ${info.calls}  tris ${(info.triangles / 1000).toFixed(0)}k\n節點 ${S.node || '-'}  目標 ${S.obj ? S.obj.kind : '-'}  燈 ${S.litCount}/7\n婆婆 u=${S.keeper.u.toFixed(3)} ${S.keeper.mode}${S.keeper.blockKind ? ' 擋:' + S.keeper.blockKind : ''}  狐 ${S.fox.animSpeed.toFixed(1)} m/s\n畫質 ${QNAMES[quality]}${fallbacks.length ? '  備援:' + fallbacks.join(',') : ''}\n數字鍵 0–9 跳：${JUMPS.join(' ')}`;
  }
}
function render() {
  try { world.render(); renderErrors = 0; }
  catch (e) {
    report('render', e); renderErrors++;
    try { renderer.render(scene, camera); } catch (e2) { /* */ }
    if (renderErrors > 30 && quality !== 'compat') setQuality('compat');   // 後製一直出錯 → 自動退回相容
  }
}
function handleEvent(e) {
  switch (e.type) {
    case 'say': showSubtitle(e); break;
    case 'sayEnd': if (subKind === 'line' || subKind === 'echo') hideSubtitle(); break;
    case 'lit': { const d = document.querySelectorAll('#lamps i')[e.index]; if (d) d.classList.add('lit'); break; }
    case 'vibrate': try { if (navigator.vibrate && !muted) navigator.vibrate(e.ms); } catch (err) { /* */ } break;
    case 'survey': startSurvey(e.dir); break;
    case 'card': showCard(e.lines); break;
    case 'credits': showCredits(e.lines); break;
    case 'jump': resetForJump(); break;
    default: break;
  }
}
