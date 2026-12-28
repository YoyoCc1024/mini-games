// flow.js — 《初雪燈》劇情狀態機、婆婆 AI、狐狸移動（寫程式代理）
// 不碰 DOM、不碰 WebGL：THREE 由呼叫端注入，所以可以在 node 裡用假的 world/actors/audio 測試（tools/smoke.mjs）。
// game.js 每幀呼叫 sim.update(dt, input)，再把 sim.S 的狀態套到畫面（狐狸模型、鏡頭、HUD），並消化 sim.events。
import { STORY } from './story.js';

export const NODES = ['intro', 'meet', 'wind_fail', 'wind_ok', 'scarf_lost', 'scarf_back', 'branch_block', 'branch_clear',
  'bridge', 'buried', 'dug', 'chimes', 'rest', 'summit', 'bell', 'ending'];
// 開發用跳關（#debug 數字鍵 0–9；#skip → ending）
export const JUMPS = ['intro', 'wind', 'scarf', 'branch', 'bridge', 'buried', 'chimes', 'rest', 'summit', 'bell', 'ending'];

const DEG = Math.PI / 180;
export const TUNE = {
  foxWalk: 1.6, foxRun: 4.2, foxCarry: 2.2, foxDrag: 0.85, accelT: 0.35, stopT: 0.25,
  turn: 540, turnRun: 360, pivot: 120, foxR: 0.3, keeperR: 0.35, maxSlope: 35, tiltMax: 15,
  surf: { snow: 0.9, stone: 1, wood: 0.95, dirt: 1 },
  keeperWalk: 0.7, keeperSlow: 0.5,
  followStart: 12, followStop: 15, farCall: 25, behindStop: 4, blockStop: 1.5, yieldAfter: 2,
  chatterGap: 30, callCooldown: 1.5, promptRange: 2.5,
};

// 卡住時的提示（她的口吻，story.js 沒有專屬句子時用）
const HINTS = {
  wind: '火柴怕風……要是有誰替婆婆擋一擋就好了。',
  scarf: '掛在那叢灌木上了。婆婆的手搆不著呢。',
  branch: '你咬得住嗎？往後拖拖看。',
  bridge: '你先過去吧。婆婆跟著你的腳印走。',
  buried: '用鼻子聞聞看？燈油的味道，你聞得出來的。',
  chimes: '那根柱子……輕輕碰一下，雪就會掉下來吧。',
  bell: '繩子拉到底，再放開。',
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fin = (v, d) => (Number.isFinite(v) ? v : d);
const smooth = k => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
function angDiff(a, b) { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; }
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);     // 模型前方 −Z
const fwdX = y => -Math.sin(y), fwdZ = y => -Math.cos(y);
const dxz = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// ---------- 防黑屏：把別人的模組包一層，函式丟錯只記一次、不往外拋 ----------
const reported = new Set();
export function report(tag, e) {
  if (reported.has(tag)) return; reported.add(tag);
  try { console.warn('[初雪燈] ' + tag, e); } catch (_) { /* ignore */ }
}
function allKeys(o) {
  const ks = new Set();
  for (let p = o; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) for (const k of Object.getOwnPropertyNames(p)) if (k !== 'constructor') ks.add(k);
  return ks;
}
// 契約上該有的函式：缺了就補一個什麼都不做的，免得 undefined() 讓整個流程停掉
export const METHODS = {
  world: ['heightAt', 'normalAt', 'surfaceAt', 'isWalkable', 'collide', 'raycastBlock', 'setWind', 'setTime', 'setEnding', 'setBeacon', 'setQuality', 'addFootprint', 'update', 'render', 'resize'],
  path: ['sample', 'tangent', 'project'], branch: ['setDrag', 'cleared'], pavilion: ['bump', 'chimes'], bell: ['pull', 'ring'], lantern: ['setLit'], mound: ['dig'],
  actors: ['showEcho', 'puff', 'update', 'setWind', 'setTime'],
  keeper: ['setPose', 'update', 'setLantern', 'lanternWorldPos', 'handWorldPos', 'setScarf', 'match', 'lookAt', 'sitAt', 'neckWorldPos'],
  scarf: ['setState', 'update'], windFan: ['show', 'hide', 'setActive'],
  audio: ['start', 'setMuted', 'setListener', 'update', 'footstep', 'yip', 'sniff', 'dig', 'dragStart', 'dragMove', 'dragStop', 'pickup', 'drop', 'bellRope', 'matchStrike', 'ignite', 'lanternLoop',
    'chime', 'bell', 'gust', 'setWind', 'setStream', 'echo', 'eaves', 'whoosh', 'keeperSit', 'setMusic', 'ending', 'ui'],
};
export function safeObj(o, tag, methods) {
  if (!o || typeof o !== 'object') o = {};
  const w = {};
  const keys = allKeys(o);
  const ms = new Set(methods || METHODS[tag.replace(/\d+$/, '')] || []);
  for (const m of ms) keys.add(m);
  for (const k of keys) {
    let v; try { v = o[k]; } catch (e) { continue; }
    if (typeof v === 'function' || (v === undefined && ms.has(k))) {
      Object.defineProperty(w, k, { configurable: true, enumerable: true, writable: true,
        value: (...a) => { try { const f = o[k]; return typeof f === 'function' ? f.apply(o, a) : undefined; } catch (e) { report(tag + '.' + k, e); return undefined; } } });
    } else {
      Object.defineProperty(w, k, { configurable: true, enumerable: true, get: () => o[k], set: x => { o[k] = x; } });
    }
  }
  return w;
}
const put = (o, k, v) => Object.defineProperty(o, k, { configurable: true, enumerable: true, writable: true, value: v });
export function wrapWorld(w) {
  const o = safeObj(w, 'world');
  put(o, 'path', safeObj(w.path, 'path'));
  put(o, 'branch', w.branch ? safeObj(w.branch, 'branch') : null);
  put(o, 'pavilion', safeObj(w.pavilion || {}, 'pavilion'));
  put(o, 'bell', safeObj(w.bell || {}, 'bell'));
  put(o, 'lanterns', (w.lanterns || []).map((l, i) => safeObj(l, 'lantern' + i)));
  put(o, 'mounds', (w.mounds || []).map((m, i) => safeObj(m, 'mound' + i)));
  put(o, 'sites', w.sites || {});
  put(o, 'scarfSpots', w.scarfSpots || []);
  return o;
}
export function wrapActors(a) {
  const o = safeObj(a || {}, 'actors');
  for (const k of ['keeper', 'scarf', 'windFan']) put(o, k, safeObj((a && a[k]) || {}, k));
  return o;
}

// =====================================================================================
export function createSim({ THREE, world: rawWorld, actors: rawActors, audio: rawAudio, rng = Math.random, story = STORY, opts = {} }) {
  const V3 = THREE.Vector3;
  const T = Object.assign({}, TUNE, opts.tune || {});
  const world = wrapWorld(rawWorld);
  const actors = wrapActors(rawActors);
  const audio = safeObj(rawAudio || {}, 'audio');
  const path = world.path;
  const pathLen = fin(path.length, 0) > 1 ? path.length : 170;
  const sites = world.sites;
  const lanterns = world.lanterns;
  const events = [];
  const r = (a, b) => a + (b - a) * rng();
  const pick = arr => arr[Math.floor(rng() * arr.length) % arr.length];
  const tmp = new V3(), tmp2 = new V3();

  // ---------- 安全的地形查詢 ----------
  let lastH = 0;
  const H = (x, z) => { const y = world.heightAt(x, z); if (Number.isFinite(y)) { lastH = y; return y; } return lastH; };
  const N = (x, z) => { const n = world.normalAt(x, z); return n && Number.isFinite(n.y) ? n : new V3(0, 1, 0); };
  const surf = (x, z) => world.surfaceAt(x, z) || 'snow';
  const walkable = (x, z) => world.isWalkable(x, z) !== false;
  const cosMax = Math.cos(T.maxSlope * DEG);
  const canStand = (x, z) => walkable(x, z) && N(x, z).y >= cosMax - 1e-4;
  function collide(p, rad) {
    const x = p.x, z = p.z; world.collide(p, rad);
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) { p.x = x; p.z = z; }
  }
  const sample = u => { const p = path.sample(clamp(u, 0, 1)); return p && Number.isFinite(p.x) ? new V3(p.x, p.y, p.z) : new V3(0, 0, 0); };
  const tangent = u => { const t = path.tangent(clamp(u, 0, 1)); return t && Number.isFinite(t.x) ? new V3(t.x, 0, t.z).normalize() : new V3(0, 0, -1); };
  const project = p => fin(path.project(p), 0);
  const lanternU = i => { const L = lanterns[i]; if (!L) return 1; return Number.isFinite(L.u) ? L.u : project(L.base || L.position); };
  const lanternBase = i => { const L = lanterns[i]; return (L && (L.base || L.position)) || sample(lanternU(i)); };
  const siteOr = (name, fb) => (sites[name] && Number.isFinite(sites[name].x) ? sites[name] : fb());

  // ---------- 狀態 ----------
  const fs = siteOr('foxStart', () => sample(0).add(new V3(2, 0, 2)));
  const ks = siteOr('keeperStart', () => sample(0));
  const S = {
    t: 0, dt: 0, node: null, visited: {}, locked: false, skip: false, cine: null, finished: false, started: false,
    lit: lanterns.map(() => false), litCount: 0, timeK: 0, timeTarget: 0.05, restBoost: 0, endingK: 0, endingT0: -1,
    sayUntil: 0, lastSpeech: -99, lastIdle: -99, lastIdleText: '', obj: null, prompts: [], action: { icon: 'paw', label: '', active: false, carry: false },
    callReady: true, callCD: 0, overlook: false, mouth: null, rings: 0, pullK: 0, ringCD: 0, bumped: false, foundL5: false,
    sniffHint: null, scarf: { state: 'worn', pos: null, stuckT: 0, flyT: 0 }, dragTotal: 0, moved: 0,
    fox: { pos: new V3(fs.x, H(fs.x, fs.z), fs.z), yaw: yawTo(ks.x - fs.x, ks.z - fs.z), speed: 0, animSpeed: 0, backward: false,
      carry: null, drag: false, busy: false, pivot: false, still: 0, nextSurvey: 2.5, survey: 0, stepAcc: 0, side: 1, stride: 1,
      hop: 0, jumpT: 0, jumpDone: true, lying: false, breathT: r(1, 3), slope: 0, surface: 'snow', dist: 0 },
    keeper: { pos: new V3(ks.x, H(ks.x, ks.z), ks.z), u: project(ks), targetU: project(ks), mode: 'path', speed: 0, yaw: 0, faceYaw: 0,
      lateral: 0, latTarget: 0, follow: false, arrived: true, blocked: false, blockKind: null, blockT: 0, foxBlockT: 0, waitT: 0,
      lastCall: -99, scriptPose: null, poseK: 1, react: null, lastPose: '', stepAcc: 0, side: 1, goto: null, ghost: false },
    wind: { from: 0, dirX: 0, dirZ: 0, base: 0.32, strength: 0.3, next: r(4, 9), g: null, ph: [r(0, 6), r(0, 6), r(0, 6)], shelter: false, calm: 0 },
  };
  const F = S.fox, K = S.keeper, W = S.wind;
  K.pos.copy(sample(K.u)); K.pos.y = H(K.pos.x, K.pos.z);
  K.yaw = K.faceYaw = yawTo(F.pos.x - K.pos.x, F.pos.z - K.pos.z);
  // 風從西北 ±40° 吹來（from 指向風的來處），每局不同
  {
    const a = Math.atan2(-1, -1) + r(-40, 40) * DEG;   // (x,z)=(-1,-1) = 西北
    W.from = a;
  }
  const mouthObj = new THREE.Object3D(); S.mouth = mouthObj;
  let stepHooked = false;
  if (rawActors && rawActors.keeper && 'onStep' in rawActors.keeper) {
    stepHooked = true;
    rawActors.keeper.onStep = (side) => {
      try {
        if (K.speed < 0.05) return;
        const sf = surf(K.pos.x, K.pos.z);
        world.addFootprint(K.pos.x, K.pos.z, K.yaw + r(-5, 5) * DEG, 'keeper', side === -1 ? -1 : 1);
        audio.footstep('keeper', sf, K.speed, K.pos);
      } catch (e) { report('keeper.onStep', e); }
    };
  }

  // ---------- 小工具 ----------
  function emit(e) { events.push(e); }
  function enter(id) { S.node = id; S.visited[id] = (S.visited[id] || 0) + 1; emit({ type: 'node', id }); }
  function vibrate(ms) { emit({ type: 'vibrate', ms }); }
  function lineDur(text) { return clamp(1.8 + [...text].length * 0.17, 2.4, 6.5); }
  function sayRaw(who, text, kind = 'line', dur) {
    if (!text) return 0;
    dur = dur || lineDur(text);
    emit({ type: 'say', who, text, dur, kind });
    S.lastSpeech = S.t;
    return dur;
  }
  function chatter(cat, force) {
    if (!force && (S.t - S.lastIdle < T.chatterGap || S.t - S.lastSpeech < 6)) return false;
    if (S.sayUntil > S.t || S.locked) return false;
    const arr = (story.idle && story.idle[cat]) || [];
    if (!arr.length) return false;
    let text = pick(arr); if (text === S.lastIdleText && arr.length > 1) text = pick(arr);
    S.lastIdleText = text; S.lastIdle = S.t;
    sayRaw('keeper', text, 'idle');
    return true;
  }
  function headPos(out) { return out.set(K.pos.x, K.pos.y + 1.38, K.pos.z); }
  function mouthPos(out) {
    if (mouthObj.parent) { mouthObj.getWorldPosition(out); if (Number.isFinite(out.x)) return out; }
    return out.set(F.pos.x + fwdX(F.yaw) * 0.42, F.pos.y + 0.3 + F.hop, F.pos.z + fwdZ(F.yaw) * 0.42);
  }
  function foxHead(out) { return out.set(F.pos.x + fwdX(F.yaw) * 0.35, F.pos.y + 0.3, F.pos.z + fwdZ(F.yaw) * 0.35); }
  function setObjective(kind, posFn, hint) { S.obj = { kind, posFn, hint, since: S.t, did: {} }; }
  function progress() { if (S.obj) { S.obj.since = S.t; S.obj.did = {}; } }
  function clearObjective() { S.obj = null; }
  function objPos() { try { return S.obj && S.obj.posFn ? S.obj.posFn() : null; } catch (e) { return null; } }

  // ---------- 生成器工具（劇情腳本用 yield 等一幀） ----------
  function* wait(s) { const end = S.t + s; while (S.t < end) { if (S.locked && S.skip) { S.skip = false; } yield; } }
  function* waitUntil(fn, timeout = Infinity) { const end = S.t + timeout; while (!fn() && S.t < end) yield; }
  function* sayLine(L) {
    const opts2 = [L.text, ...(L.variants || [])].filter(Boolean);
    const text = opts2.length ? pick(opts2) : '';
    const dur = sayRaw(L.who === 'narration' ? 'narration' : 'keeper', text, 'line');
    S.sayUntil = S.t + dur; S.skip = false;
    while (S.t < S.sayUntil) { if (S.skip) { S.skip = false; break; } yield; }
    S.sayUntil = 0;
    emit({ type: 'sayEnd' });
  }
  function* sayBeat(id, from = 0, to) {
    const lines = (story.beats && story.beats[id]) || [];
    for (let i = from; i < (to === undefined ? lines.length : Math.min(to, lines.length)); i++) {
      yield* sayLine(lines[i]);
      if (i < lines.length - 1) yield* wait(0.35);
    }
  }
  function* keeperWalkTo(u, extraStop) {
    K.mode = 'path'; K.targetU = clamp(u, 0, 1); K.arrived = false;
    yield;
    yield* waitUntil(() => K.arrived || (extraStop && extraStop()));
    K.targetU = K.u; K.speed = 0;
  }
  function* keeperGoto(p, maxT = 8) {
    K.mode = 'goto'; K.goto = new V3(p.x, 0, p.z);
    yield* waitUntil(() => !K.goto, maxT);
    if (K.goto) { K.pos.x = K.goto.x; K.pos.z = K.goto.z; K.pos.y = H(K.pos.x, K.pos.z); K.goto = null; }
    K.mode = 'hold';
  }
  function* backToPath() {
    const p = sample(K.u); p.addScaledVector(pathNormal(K.u), K.lateral);
    yield* keeperGoto(p, 6);
    K.mode = 'path'; K.targetU = K.u;
  }
  function pathNormal(u) { const t = tangent(u); return new V3(-t.z, 0, t.x); }
  function* posePlay(name, dur) {
    K.scriptPose = name; const t0 = S.t;
    while (S.t - t0 < dur) { K.poseK = clamp((S.t - t0) / dur, 0, 1); yield; }
    K.poseK = 1;
  }
  function faceTo(p) { if (p) K.faceYaw = yawTo(p.x - K.pos.x, p.z - K.pos.z); }

  // ---------- 點火與點燈 ----------
  function handPos() { const p = actors.keeper.handWorldPos(); return p && Number.isFinite(p.x) ? p : headPos(new V3()).add(new V3(0, -0.35, 0)); }
  function* strike(ok) {
    const hp = handPos();
    audio.matchStrike(hp, ok);
    yield* posePlay('strike', 0.8);
    actors.keeper.match('lit'); actors.puff(handPos(), 'spark');
    if (!ok) {
      yield* wait(r(0.3, 0.7));
      actors.keeper.match('blown'); actors.puff(handPos(), 'breath', new V3(W.dirX, 0, W.dirZ));
      yield* wait(0.7);
      actors.keeper.match('off');
      K.scriptPose = null;
    }
  }
  function* keeperGoLantern(i) {
    const base = lanternBase(i);
    yield* keeperWalkTo(lanternU(i), () => dxz(K.pos, base) < 1.25);
    if (dxz(K.pos, base) > 1.8) {          // 燈在路旁比較遠：走近一點（短距離離開 path，點完回來）
      const d = tmp.set(K.pos.x - base.x, 0, K.pos.z - base.z).normalize();
      const p = new V3(base.x + d.x * 1.1, 0, base.z + d.z * 1.1);
      if (walkable(p.x, p.z)) yield* keeperGoto(p, 8);
    }
    K.mode = 'hold'; faceTo(base);
  }
  function nextBeacon() {
    for (let i = 0; i < lanterns.length; i++) if (!S.lit[i]) return lanterns[i].id;
    return null;
  }
  function refreshProgressFx() {
    S.timeTarget = clamp(0.06 + S.litCount * 0.115 + S.restBoost, 0, 0.96);
    world.setBeacon(nextBeacon());
    audio.setMusic(S.litCount);
  }
  function* lightLantern(i, o = {}) {
    const L = lanterns[i]; if (!L) return;
    if (!o.here) yield* keeperGoLantern(i);
    const base = lanternBase(i); faceTo(base);
    S.locked = true; S.cine = { mode: 'lantern', index: i, t0: S.t };
    yield* wait(0.3);
    if (!o.matchLit) yield* strike(true);
    yield* posePlay('light', 1.0);
    const fp = L.position || base;
    audio.ignite(fp); actors.puff(fp, 'spark');
    const t0 = S.t;
    while (S.t - t0 < 2) { L.setLit(smooth((S.t - t0) / 2)); K.poseK = 1; yield; }
    L.setLit(1); actors.keeper.match('off');
    S.lit[i] = true; S.litCount = S.lit.filter(Boolean).length;
    emit({ type: 'lit', index: i, id: L.id });
    refreshProgressFx();
    yield* wait(0.7);
    K.scriptPose = null;
    yield* echo(i);
    S.cine = null; S.locked = false;
    if (rng() < 0.4) chatter('lit');
    if (K.mode === 'hold') yield* backToPath();
  }
  function* echo(i) {
    const L = lanterns[i]; const id = L.id;
    const dur = r(6, 8); const t0 = S.t; let end = t0 + dur;
    S.cine = { mode: 'echo', index: i, t0 };
    audio.echo(id);
    const cap = story.echoes && story.echoes[id] && story.echoes[id].caption;
    let capShown = false;
    while (S.t < end) {
      const e = S.t - t0;
      if (!capShown && e > 1.2) { capShown = true; if (cap) sayRaw('echo', cap, 'echo', Math.max(2.5, end - S.t - 1)); }
      if (S.skip) { S.skip = false; end = Math.min(end, S.t + 1.2); }
      const k = Math.min(smooth(e / 1.2), smooth((end - S.t) / 1.2));
      actors.showEcho(id, k);
      yield;
    }
    actors.showEcho(id, 0);
    emit({ type: 'sayEnd' });
  }

  // ---------- 各節點 ----------
  function* stIntro() {
    enter('intro');
    actors.keeper.setLantern(1); actors.keeper.setScarf(true); actors.scarf.setState('hidden', {});
    refreshProgressFx();
    yield* wait(1.0);
    yield* sayBeat('intro');
    setObjective('meet', () => K.pos, null);
    yield* waitUntil(() => dxz(F.pos, K.pos) < 3);
    clearObjective();
    enter('meet'); faceTo(F.pos);
    yield* sayBeat('meet');
  }

  let fan = null;
  function fanCenter() { return new V3(K.pos.x + Math.sin(W.from) * 1.25, K.pos.y, K.pos.z + Math.cos(W.from) * 1.25); }
  function inFan() {
    const vx = F.pos.x - K.pos.x, vz = F.pos.z - K.pos.z, d = Math.hypot(vx, vz);
    if (d < 0.6 || d > 2.0) return false;
    const fx = Math.sin(W.from), fz = Math.cos(W.from);
    return (vx * fx + vz * fz) / d >= Math.cos(30 * DEG);
  }
  function* stWind() {
    yield* keeperGoLantern(0);
    enter('wind_fail');
    yield* strike(false);
    yield* sayBeat('wind_fail', 0, 1);
    fan = true; actors.windFan.show(new V3(K.pos.x, K.pos.y, K.pos.z), Math.sin(W.from), Math.cos(W.from));
    yield* sayBeat('wind_fail', 1);
    setObjective('wind', fanCenter, HINTS.wind);
    let inT = 0, retry = r(9, 13);
    for (;;) {
      const inside = inFan();
      inT = inside ? inT + S.dt : Math.max(0, inT - S.dt * 2);
      actors.windFan.setActive(clamp(inT / 0.5, 0, 1));
      if (inside) progress();
      if (inT >= 0.5) break;
      retry -= S.dt;
      if (retry <= 0 && !inside) { retry = r(10, 15); yield* strike(false); continue; }
      yield;
    }
    W.shelter = true; vibrate(20); clearObjective();
    yield* wait(r(0.3, 0.6));
    yield* strike(true);
    actors.windFan.hide(); fan = null;
    enter('wind_ok');
    yield* sayBeat('wind_ok');
    W.shelter = false;
    yield* lightLantern(0, { matchLit: true, here: true });
  }

  function pickScarfSpot() {
    const spots = (world.scarfSpots || []).filter(p => p && Number.isFinite(p.x));
    const dx = W.dirX, dz = W.dirZ;
    const down = spots.filter(p => (p.x - K.pos.x) * dx + (p.z - K.pos.z) * dz > 0 && dxz(p, K.pos) < 25);
    const pool = down.length ? down : spots;
    if (pool.length) { const p = pick(pool); return new V3(p.x, fin(p.y, H(p.x, p.z)), p.z); }
    for (const d of [4, 3, 2.5, 1.8]) {
      const x = K.pos.x + dx * d, z = K.pos.z + dz * d;
      if (walkable(x, z)) return new V3(x, H(x, z) + 0.3, z);
    }
    return new V3(K.pos.x, K.pos.y + 0.3, K.pos.z);
  }
  function scarfReachable(p) {
    for (let a = 0; a < 8; a++) { const x = p.x + Math.cos(a * Math.PI / 4) * 1.1, z = p.z + Math.sin(a * Math.PI / 4) * 1.1; if (canStand(x, z)) return true; }
    return false;
  }
  function* stScarf() {
    const uA = lanternU(0), uB = lanternU(1);
    yield* keeperWalkTo(uA + (uB - uA) * r(0.35, 0.55));
    enter('scarf_lost');
    gustNow(1);
    const nk = actors.keeper.neckWorldPos(new V3());
    const from = nk && Number.isFinite(nk.x) ? nk.clone() : headPos(new V3()).add(new V3(0, -0.1, 0));
    const spot = pickScarfSpot();
    actors.keeper.setScarf(false);
    actors.scarf.setState('flying', { from, to: spot, duration: 2.2, wind: [W.dirX, W.dirZ] });
    audio.whoosh(from);
    S.scarf.state = 'flying'; S.scarf.pos = spot.clone(); S.scarf.home = spot.clone();
    faceTo(spot); K.scriptPose = 'look'; K.lookTarget = spot;
    const t0 = S.t;
    yield* sayBeat('scarf_lost');
    yield* waitUntil(() => S.t - t0 >= 2.2);
    actors.scarf.setState('resting', { at: spot });
    S.scarf.state = 'resting';
    K.scriptPose = null; K.lookTarget = null;
    setObjective('scarf', () => (S.scarf.state === 'carried' ? K.pos : S.scarf.pos), HINTS.scarf);
    yield* waitUntil(() => S.scarf.state === 'given');
    clearObjective();
    enter('scarf_back');
    faceTo(F.pos);
    yield* posePlay('receive', 1.1);
    actors.keeper.setScarf(true); K.scriptPose = null;
    yield* sayBeat('scarf_back');
    yield* lightLantern(1);
  }

  // 斷枝
  const branchBox = new THREE.Box3();
  function getBranchBox() {
    const b = world.branch; if (!b || !b.object) return null;
    try { b.object.updateMatrixWorld && b.object.updateMatrixWorld(true); branchBox.setFromObject(b.object); } catch (e) { branchBox.makeEmpty(); }
    if (branchBox.isEmpty() || !Number.isFinite(branchBox.min.x)) {
      const p = b.object.position; branchBox.min.set(p.x - 0.4, p.y - 0.2, p.z - 0.4); branchBox.max.set(p.x + 0.4, p.y + 0.4, p.z + 0.4);
    }
    return branchBox;
  }
  function branchNearest(from, out) {
    const bx = getBranchBox(); if (!bx) return null;
    out.set(clamp(from.x, bx.min.x, bx.max.x), clamp(from.y, bx.min.y, bx.max.y), clamp(from.z, bx.min.z, bx.max.z));
    return out;
  }
  function branchCleared() {
    const b = world.branch; if (!b) return true;
    const c = typeof b.cleared === 'function' ? b.cleared() : undefined;
    if (c === true) return true;
    if (c === undefined && S.dragTotal >= 2) return true;
    return false;
  }
  function* stBranch() {
    const b = world.branch;
    const bu = b && Number.isFinite(b.blockU) ? b.blockU : (lanternU(1) + lanternU(2)) / 2;
    if (b && !branchCleared()) {
      yield* keeperWalkTo(bu - 1.6 / pathLen, () => K.blocked && K.blockKind === 'obj' && Math.abs(K.u - bu) * pathLen < 6);
      enter('branch_block');
      yield* sayBeat('branch_block');
      setObjective('branch', () => branchNearest(F.pos, new V3()) || K.pos, HINTS.branch);
      yield* waitUntil(branchCleared);
      endDrag();
      clearObjective();
      yield* wait(0.6);
    } else enter('branch_block');
    enter('branch_clear');
    yield* sayBeat('branch_clear');
    yield* lightLantern(2);
  }

  function* stBridge() {
    const bsP = siteOr('bridgeStart', () => sample((lanternU(2) + lanternU(3)) / 2 - 3 / pathLen));
    const beP = siteOr('bridgeEnd', () => sample((lanternU(2) + lanternU(3)) / 2 + 3 / pathLen));
    let uS = project(bsP), uE = project(beP);
    if (uE < uS) [uS, uE] = [uE, uS];
    yield* keeperWalkTo(uS - 1.0 / pathLen);
    enter('bridge');
    yield* sayBeat('bridge', 0, 1);
    const ahead = () => { const t = tangent(uE); return new V3(beP.x + t.x * 1.5, beP.y, beP.z + t.z * 1.5); };
    setObjective('bridge', ahead, HINTS.bridge);
    yield* waitUntil(() => project(F.pos) > uE + 0.4 / pathLen || dxz(F.pos, beP) < 1.0);
    clearObjective();
    yield* sayBeat('bridge', 1);
    yield* lightLantern(3);
  }

  // 雪堆
  function initMounds() {
    const list = world.mounds.map(m => ({ ref: m, pos: m.position, hasLantern: !!m.hasLantern, k: 0, taps: 0, need: m.hasLantern ? (rng() < 0.5 ? 3 : 4) : (rng() < 0.5 ? 2 : 3), done: !!m.done, sniffed: false, holdT: 0, fxT: 0 }));
    if (!list.some(m => m.hasLantern)) {
      const b = lanternBase(4);
      list.push({ ref: { dig() {} }, pos: new V3(b.x, H(b.x, b.z), b.z), hasLantern: true, k: 0, taps: 0, need: 3, done: false, sniffed: false, holdT: 0, fxT: 0, virtual: true });
    }
    return list;
  }
  let mounds = null;
  const moundR = (m) => (m.ref && m.ref.radius ? Math.min(2.2, m.ref.radius) : 0.9);   // 雪堆是實體，刨的距離從邊緣算
  function* stBuried() {
    mounds = mounds || initMounds();
    yield* keeperWalkTo(lanternU(4) - 1.5 / pathLen);
    enter('buried');
    yield* sayBeat('buried');
    const target = mounds.find(m => m.hasLantern);
    if (!target.done) {
      setObjective('mounds', () => (S.sniffHint ? S.sniffHint.pos : target.pos), HINTS.buried);
      yield* waitUntil(() => S.foundL5);
      clearObjective();
    }
    try { lanterns[4].buried = false; } catch (e) { /* 唯讀就算了 */ }
    yield* wait(0.8);
    enter('dug');
    yield* sayBeat('dug');
    yield* lightLantern(4);
  }
  function digHit(m, amount) {
    if (m.done) return;
    m.k = clamp(m.k + amount, 0, 1);
    m.ref.dig(m.k);
    const p = m.pos;
    audio.dig(p);
    actors.puff(new V3(p.x, H(p.x, p.z) + 0.25, p.z), 'snow', new V3(p.x - F.pos.x, 0.6, p.z - F.pos.z).normalize());
    vibrate(10); progress();
    if (m.k >= 0.999) {
      m.done = true; m.ref.dig(1);
      if (m.hasLantern) { S.foundL5 = true; vibrate(20); }
    }
  }

  function* stChimes() {
    const pv = siteOr('pavilion', () => sample((lanternU(4) + lanternU(5)) / 2));
    yield* keeperWalkTo(project(pv));
    enter('chimes');
    faceTo(pv); K.scriptPose = 'look'; K.lookTarget = new V3(pv.x, fin(pv.y, K.pos.y) + 2.6, pv.z);
    if (!S.bumped) {
      setObjective('pillar', () => siteOr('pavilionPillar', () => pv), HINTS.chimes);
      yield* waitUntil(() => S.bumped);
      clearObjective();
    }
    yield* wait(1.4);
    yield* sayBeat('chimes');
    K.scriptPose = null; K.lookTarget = null;
  }

  function* stRest() {
    const seat = siteOr('benchSeat', () => siteOr('bench', () => sample(lanternU(5))));
    const syaw = fin(seat.userData && seat.userData.yaw, K.yaw);
    yield* keeperWalkTo(project(seat), () => dxz(K.pos, seat) < 1.0);
    const front = new V3(seat.x + fwdX(syaw) * 0.5, 0, seat.z + fwdZ(syaw) * 0.5);
    yield* keeperGoto(front, 6);
    // 原點在椅子正下方的地面（actors：臀部 = 原點上方 sitHeight，或用 sitAt 精準貼椅面）
    K.mode = 'hold'; K.pos.set(seat.x, H(seat.x, seat.z), seat.z); K.yaw = K.faceYaw = syaw;
    const ob = actors.keeper.object; if (ob && ob.position) { ob.position.copy(K.pos); ob.rotation.y = syaw; }
    if (rawActors && rawActors.keeper && typeof rawActors.keeper.sitAt === 'function') { actors.keeper.sitAt(seat, syaw); K.placeLock = true; }
    K.scriptPose = 'sit'; audio.keeperSit(seat);
    enter('rest');
    yield* sayBeat('rest');
    setObjective('rest', () => seat, null);
    const t0 = S.t; let lieT = 0;
    while (S.t - t0 < 20) {
      const near = dxz(F.pos, seat) < 1.7 && F.speed < 0.05 && !F.carry;
      lieT = near ? lieT + S.dt : 0; F.lying = lieT > 0.6;
      if (lieT >= 2) break;
      yield;
    }
    clearObjective();
    yield* wait(1.2);
    F.lying = false;
    S.restBoost = 0.1; refreshProgressFx();
    K.scriptPose = null; K.placeLock = false;
    yield* keeperGoto(front, 4);
    yield* backToPath();
    yield* lightLantern(5);
  }

  function* stSummit() {
    yield* keeperGoLantern(6);
    enter('summit');
    faceTo(F.pos);
    yield* sayBeat('summit');
    yield* lightLantern(6, { here: true });
  }

  function ropePos() {
    const p = siteOr('bellRope', () => siteOr('bellTree', () => lanternBase(6)));
    return p;
  }
  function* stBell() {
    enter('bell');
    if (S.rings < 3) {
      setObjective('rope', ropePos, HINTS.bell);
      yield* waitUntil(() => S.rings >= 3);
      clearObjective();
    }
    yield* wait(2.2);
    faceTo(F.pos);
    yield* sayBeat('bell');
  }

  function* stEnding() {
    enter('ending');
    S.locked = true; S.cine = { mode: 'ending', t0: S.t }; S.endingT0 = S.t;
    F.carry = null; endDrag();
    audio.ending(); audio.setMusic(8); world.setBeacon(null);
    W.calm = 1;
    const vv = siteOr('valleyView', () => sample(0));
    faceTo(vv); K.mode = 'hold'; K.scriptPose = 'pray';
    const lines = (story.beats && story.beats.ending) || [];
    const gaps = [2.5, 2.0, 2.5, 1.5, 0.8, 1.5, 1.2, 1.5];
    for (let i = 0; i < lines.length; i++) { yield* wait(gaps[i] !== undefined ? gaps[i] : 1); yield* sayLine(lines[i]); }
    yield* waitUntil(() => S.endingK >= 0.98, 12);
    yield* wait(1.5);
    emit({ type: 'card', lines: story.ending || [] });
    yield* wait(5);
    emit({ type: 'credits', lines: story.credits || [] });
    S.finished = true;
  }

  const STAGES = { intro: stIntro, wind: stWind, scarf: stScarf, branch: stBranch, bridge: stBridge, buried: stBuried, chimes: stChimes, rest: stRest, summit: stSummit, bell: stBell, ending: stEnding };
  function* main(from) {
    for (let i = Math.max(0, JUMPS.indexOf(from)); i < JUMPS.length; i++) yield* STAGES[JUMPS[i]]();
  }
  let gen = null;

  // ---------- 風 ----------
  function gustNow(peak) { W.g = { t: 0, dur: r(1.6, 3.0), peak }; audio.gust(peak, { x: W.dirX, z: W.dirZ }); W.next = r(4, 9) + W.g.dur; }
  function updateWind(dt) {
    W.next -= dt;
    if (W.next <= 0 && W.calm < 0.5) {
      gustNow(r(0.45, 1.0));
      if (W.g.peak > 0.85 && rng() < 0.3) chatter('heavySnow');
    }
    let env = 0;
    if (W.g) { W.g.t += dt; const k = W.g.t / W.g.dur; if (k >= 1) W.g = null; else env = Math.sin(Math.PI * k) ** 1.5 * W.g.peak; }
    const t = S.t, ph = W.ph;
    const wob = 0.08 * Math.sin(t * 0.37 + ph[0]) + 0.05 * Math.sin(t * 0.91 + ph[1]) + 0.03 * Math.sin(t * 2.3 + ph[2]);
    const calm = 1 - 0.9 * W.calm;
    W.strength = clamp((W.base + wob + env * 0.6) * calm, 0, 1);
    const a = W.from + 0.07 * Math.sin(t * 0.21 + ph[1]);
    W.dirX = -Math.sin(a); W.dirZ = -Math.cos(a);           // 吹向（下風）
    world.setWind(W.dirX, W.dirZ, W.strength);
    actors.setWind(W.dirX, W.dirZ, W.strength);
    audio.setWind(W.strength * (W.shelter ? 0.45 : 1), { x: W.dirX, z: W.dirZ });
    world.pavilion.chimes(S.bumped ? W.strength : 0);
  }

  // ---------- 狐狸 ----------
  function pushCircle(p, c, R) {
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz);
    if (d < R) { if (d < 1e-4) { p.x += R; return; } p.x = c.x + dx / d * R; p.z = c.z + dz / d * R; }
  }
  function moveFox(nx, nz) {
    const px = F.pos.x, pz = F.pos.z;
    const next = tmp2.set(nx, F.pos.y, nz);
    if (!canStand(nx, nz)) {
      if (canStand(nx, pz)) next.set(nx, F.pos.y, pz);
      else if (canStand(px, nz)) next.set(px, F.pos.y, nz);
      else next.set(px, F.pos.y, pz);
    }
    collide(next, T.foxR);
    pushCircle(next, K.pos, T.foxR + T.keeperR);
    if (!canStand(next.x, next.z)) next.set(px, F.pos.y, pz);
    const moved = Math.hypot(next.x - px, next.z - pz);
    F.pos.x = next.x; F.pos.z = next.z;
    const gy = H(F.pos.x, F.pos.z);
    F.pos.y = Math.abs(gy - F.pos.y) > 0.6 ? gy : F.pos.y + (gy - F.pos.y) * Math.min(1, S.dt * 25);
    return moved;
  }
  function footstepFox(moved) {
    F.stepAcc += moved; F.dist += moved;
    const len = (F.animSpeed > 2.6 ? 0.85 : 0.36) * F.stride;
    if (F.stepAcc >= len) {
      F.stepAcc -= len; F.side = -F.side; F.stride = 1 + r(-0.08, 0.08);
      const s = surf(F.pos.x, F.pos.z);
      world.addFootprint(F.pos.x, F.pos.z, F.yaw + r(-6, 6) * DEG, 'fox', F.side);
      audio.footstep('fox', s, F.animSpeed, F.pos);
    }
  }
  function updateFox(dt, inp) {
    let mx = inp.mx || 0, mz = inp.mz || 0;
    let mag = Math.hypot(mx, mz);
    if (mag > 1e-4) { mx /= mag; mz /= mag; }
    mag = clamp(inp.mag !== undefined ? inp.mag : mag, 0, 1);
    // 狐狸擋在婆婆前面、玩家又沒在操作：像真的動物一樣自己往前小跑幾步讓路
    if (mag < 0.05 && F.nudge && !F.carry && !F.drag) {
      const nx = F.nudge.x - F.pos.x, nz = F.nudge.z - F.pos.z, nd = Math.hypot(nx, nz);
      if (nd > 0.35 && S.t < F.nudgeUntil) { mx = nx / nd; mz = nz / nd; mag = 0.7; } else F.nudge = null;
    } else if (mag >= 0.05) F.nudge = null;
    if (S.locked || F.busy || F.jumpT > 0) mag = 0;
    if (F.drag) return updateDrag(dt, mx, mz, mag);
    F.backward = false;
    const run = !!inp.run && mag > 0.05;
    let top = run ? (F.carry ? T.foxCarry : T.foxRun) : T.foxWalk * mag;
    if (F.carry) top = Math.min(top, T.foxCarry);
    if (mag > 0.05) {
      const want = yawTo(mx, mz), d = angDiff(F.yaw, want);
      const rate = (F.speed > 2.6 ? T.turnRun : T.turn) * DEG;
      if (Math.abs(d) > T.pivot * DEG && F.speed < 0.8) F.pivot = true;
      if (F.pivot) { top = 0; if (Math.abs(d) < 25 * DEG) F.pivot = false; }
      else if (Math.abs(d) > T.pivot * DEG) top = Math.min(top, 0.4);
      F.yaw += clamp(d, -rate * dt, rate * dt);
    } else { top = 0; F.pivot = false; }
    // 坡度與地面
    const fx = fwdX(F.yaw), fz = fwdZ(F.yaw);
    const h0 = H(F.pos.x, F.pos.z), h1 = H(F.pos.x + fx * 0.4, F.pos.z + fz * 0.4);
    const grade = (h1 - h0) / 0.4; F.slope = grade;
    let k = grade > 0 ? Math.max(0.5, 1 - grade * 0.8) : 1;
    F.surface = surf(F.pos.x, F.pos.z);
    k *= T.surf[F.surface] !== undefined ? T.surf[F.surface] : 1;
    top *= k;
    if (top > F.speed) F.speed = Math.min(top, F.speed + dt * Math.max(top, T.foxWalk) / T.accelT);
    else F.speed = Math.max(top, F.speed - dt * Math.max(F.speed, T.foxWalk) / T.stopT);
    const moved = F.speed > 1e-4 ? moveFox(F.pos.x + fx * F.speed * dt, F.pos.z + fz * F.speed * dt) : moveFox(F.pos.x, F.pos.z);
    F.animSpeed += (moved / Math.max(dt, 1e-4) - F.animSpeed) * Math.min(1, dt * 12);
    if (moved < 0.02 * dt && F.speed > 0.3) F.speed *= 0.85;   // 撞牆時別原地狂奔
    footstepFox(moved);
    S.moved = moved;
  }
  function startDrag() {
    if (!world.branch) return;
    F.drag = true; const p = branchNearest(F.pos, new V3()) || F.pos;
    audio.dragStart(p); progress();
  }
  function endDrag() { if (F.drag) { F.drag = false; audio.dragStop(); } }
  let dustAcc = 0;
  function updateDrag(dt, mx, mz, mag) {
    const near = branchNearest(F.pos, tmp);
    if (!near) { endDrag(); return; }
    const tx = near.x - F.pos.x, tz = near.z - F.pos.z, tl = Math.hypot(tx, tz) || 1;
    F.yaw += clamp(angDiff(F.yaw, yawTo(tx, tz)), -6 * dt, 6 * dt);
    let moved = 0;
    if (mag > 0.05 && (mx * tx + mz * tz) / tl < 0.2) {     // 往後或往旁邊退才拖得動
      const sp = T.foxDrag * Math.min(1, mag / 0.7);
      const dx = mx * sp * dt, dz = mz * sp * dt, want = Math.hypot(dx, dz);
      const res = world.branch.setDrag(new V3(dx, 0, dz));
      let ratio = 1;
      if (typeof res === 'number' && Number.isFinite(res)) ratio = clamp(res / want, 0, 1);
      else if (res && Number.isFinite(res.x)) ratio = clamp(Math.hypot(res.x, res.z) / want, 0, 1);
      if (ratio > 0.01) moved = moveFox(F.pos.x + dx * ratio, F.pos.z + dz * ratio);
      audio.dragMove(near, (want * ratio) / Math.max(dt, 1e-4));
      S.dragTotal += want * ratio; dustAcc += want * ratio;
      if (dustAcc > 0.35) { dustAcc = 0; actors.puff(new V3(near.x, H(near.x, near.z) + 0.1, near.z), 'dust', new V3(-mx, 0.3, -mz)); }
      if (ratio > 0.01) progress();
    } else moveFox(F.pos.x, F.pos.z);
    F.speed = moved / Math.max(dt, 1e-4);
    F.animSpeed += (F.speed - F.animSpeed) * Math.min(1, dt * 12);
    F.backward = moved > 0;
    footstepFox(moved);
    S.moved = moved;
  }

  // ---------- 互動 ----------
  function interactables() {
    const out = [];
    const node = S.obj && S.obj.kind;
    if (S.scarf.state === 'resting' && S.scarf.pos) out.push({ id: 'scarf', pos: S.scarf.pos, icon: 'mouth', range: 1.4, kind: 'tap', press: pickScarf });
    if (node === 'branch' && world.branch) {
      const p = branchNearest(F.pos, new V3());
      if (p) out.push({ id: 'branch', pos: p, icon: 'mouth', range: 1.0, kind: 'hold', press: startDrag, release: endDrag, keep: () => F.drag });
    }
    if ((node === 'mounds' || S.node === 'buried') && mounds) {
      for (const m of mounds) if (!m.done) out.push({ id: 'mound', m, pos: m.pos, icon: 'paw', range: moundR(m) + 0.75, kind: 'hold', warm: S.sniffHint === m,
        press: () => { m.holdT = 0; m.fxT = 0; digHit(m, 1 / m.need); },
        hold: dt => {
          m.holdT += dt; if (m.holdT <= 0.3 || m.done) return;
          m.fxT += dt; m.k = Math.min(1, m.k + dt / 2); m.ref.dig(m.k);
          if (m.fxT > 0.5 || m.k >= 1) { m.fxT = 0; digHit(m, 0); }
        } });
    }
    if (node === 'pillar' && !S.bumped) {
      const p = siteOr('pavilionPillar', () => siteOr('pavilion', () => K.pos));
      out.push({ id: 'pillar', pos: p, icon: 'paw', range: 1.5, kind: 'tap', press: () => bump(p) });
    }
    if (node === 'rope' && S.rings < 3) {
      const p = ropePos();
      out.push({ id: 'rope', pos: p, icon: 'mouth', range: 1.2, kind: 'hold', press: () => { F.busy = true; }, hold: pullRope, release: releaseRope, keep: () => F.busy });
    }
    return out;
  }
  function pickScarf() {
    S.scarf.state = 'carried'; F.carry = 'scarf';
    actors.scarf.setState('carried', { mouth: mouthObj });
    audio.pickup(mouthPos(new V3())); vibrate(10); progress();
  }
  function dropScarf() {
    const p = mouthPos(new V3());
    let at = new V3(p.x, H(p.x, p.z) + 0.03, p.z);
    if (!walkable(at.x, at.z)) at = S.scarf.home ? S.scarf.home.clone() : new V3(F.pos.x, F.pos.y + 0.03, F.pos.z);
    S.scarf.state = 'resting'; S.scarf.pos = at; S.scarf.stuckT = 0; F.carry = null;
    actors.scarf.setState('resting', { at }); audio.drop(at);
  }
  function bump(p) {
    if (F.jumpT > 0) return;
    F.jumpT = 0.6; F.jumpDone = false; F.yaw = yawTo(p.x - F.pos.x, p.z - F.pos.z);
  }
  function pullRope(dt) {
    if (S.t < S.ringCD) return;
    const p = ropePos(); F.yaw += clamp(angDiff(F.yaw, yawTo(p.x - F.pos.x, p.z - F.pos.z)), -6 * dt, 6 * dt);
    const before = S.pullK;
    S.pullK = Math.min(1, S.pullK + dt / 1.2);
    world.bell.pull(S.pullK);
    if (before <= 0.02 && S.pullK > 0.02) audio.bellRope(S.rings + 1, F.pos);   // 一次拉繩一次聲音
    progress();
  }
  function releaseRope() {
    F.busy = false;
    if (S.pullK >= 1 && S.t >= S.ringCD) {
      world.bell.ring();
      const bp = siteOr('bellTree', () => ropePos());
      audio.bell(new V3(bp.x, fin(bp.y, 0) + 2.5, bp.z));
      S.rings++; S.ringCD = S.t + 1.6; vibrate(20); progress();
      emit({ type: 'ring', n: S.rings });
    }
  }
  let holdTarget = null;
  function handleInteract(dt, inp) {
    const head = foxHead(new V3());
    const list = (S.locked || F.drag || F.jumpT > 0) ? [] : interactables();
    let best = null, bestD = 1e9; const prompts = [];
    for (const it of list) {
      const d = Math.hypot(it.pos.x - head.x, it.pos.z - head.z);
      if (d <= T.promptRange || it.warm) prompts.push({ id: it.id, x: it.pos.x, y: fin(it.pos.y, H(it.pos.x, it.pos.z)), z: it.pos.z, icon: it.warm ? 'nose' : it.icon, near: d <= it.range, warm: !!it.warm, far: d > T.promptRange });
      if (d <= it.range && d < bestD) { best = it; bestD = d; }
    }
    // 嗅提示：對的那堆就算在範圍外也標出來
    S.prompts = prompts;
    const carrying = !!F.carry;
    S.action = carrying ? { icon: 'drop', label: '放下', active: true, carry: true }
      : best ? { icon: best.icon, label: '', active: true, carry: false } : { icon: 'paw', label: '', active: false, carry: false };
    if (S.locked) return;
    if (inp.press) {
      if (carrying) dropScarf();
      else if (best) { holdTarget = best; best.press && best.press(); }
    }
    if (holdTarget) {
      if (inp.held) { if (holdTarget.hold) holdTarget.hold(dt); }
      else { if (holdTarget.release) holdTarget.release(); holdTarget = null; }
    }
    if (F.drag && !inp.held) endDrag();
    if (!inp.held) { F.busy = false; }
    if (S.pullK > 0 && !(holdTarget && holdTarget.id === 'rope')) { S.pullK = Math.max(0, S.pullK - dt * 2.5); world.bell.pull(S.pullK); }
  }
  function handleCall(dt, inp) {
    S.callCD = Math.max(0, S.callCD - dt);
    S.callReady = !F.carry && !S.locked && S.callCD <= 0 && !F.drag;
    if (!inp.call || !S.callReady) return;
    S.callCD = T.callCooldown;
    if (mounds && (S.node === 'buried')) {
      let m = null, md = 1e9;
      for (const x of mounds) { if (x.done) continue; const d = dxz(x.pos, F.pos) - moundR(x); if (d < 1.0 && d < md) { md = d; m = x; } }
      if (m) {
        audio.sniff(F.pos); m.sniffed = true; progress();
        F.yaw = yawTo(m.pos.x - F.pos.x, m.pos.z - F.pos.z);
        if (m.hasLantern) { S.sniffHint = m; vibrate(15); emit({ type: 'sniff', found: true }); }
        else emit({ type: 'sniff', found: false });
        return;
      }
    }
    audio.yip(F.pos);
    emit({ type: 'call' });
    if (!K.scriptPose) {
      K.react = { pose: 'raise', until: S.t + 1.8, face: F.pos.clone() };
      chatter('foxCall');
    }
  }
  function updateScarf(dt) {
    if (S.scarf.state === 'carried' && dxz(F.pos, K.pos) <= 1.5) {
      S.scarf.state = 'given'; F.carry = null;
      actors.scarf.setState('hidden', {}); audio.pickup(handPos()); vibrate(10);
    }
    if (S.scarf.state === 'resting' && S.scarf.pos && !scarfReachable(S.scarf.pos)) {
      S.scarf.stuckT += dt;
      if (S.scarf.stuckT > 10 && S.scarf.home) { S.scarf.pos = S.scarf.home.clone(); S.scarf.stuckT = 0; actors.scarf.setState('resting', { at: S.scarf.pos }); }
    }
  }
  function updateJump(dt) {
    if (F.jumpT <= 0) { F.hop = 0; return; }
    F.jumpT = Math.max(0, F.jumpT - dt);
    const ph = 1 - F.jumpT / 0.6;
    F.hop = Math.sin(ph * Math.PI) * 0.32;
    if (!F.jumpDone && ph >= 0.5) {
      F.jumpDone = true; S.bumped = true;
      world.pavilion.bump();
      const pv = siteOr('pavilion', () => F.pos);
      const ep = new V3(pv.x, fin(pv.y, F.pos.y) + 2.6, pv.z);
      audio.eaves(ep); actors.puff(ep, 'eaves');
      const n = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < n; i++) audio.chime(Math.floor(rng() * 6), ep);
      vibrate(20); progress();
    }
  }

  // ---------- 婆婆 ----------
  function keeperSpeedAt(x, z) {
    const s = surf(x, z), n = N(x, z);
    return (s === 'stone' || n.y < Math.cos(14 * DEG)) ? T.keeperSlow : T.keeperWalk;
  }
  function segDist(p, a, b) {
    const abx = b.x - a.x, abz = b.z - a.z, l2 = abx * abx + abz * abz || 1;
    const t = clamp(((p.x - a.x) * abx + (p.z - a.z) * abz) / l2, 0, 1);
    return Math.hypot(p.x - (a.x + abx * t), p.z - (a.z + abz * t));
  }
  function updateKeeperPath(dt) {
    const dir = Math.sign(K.targetU - K.u);
    const remain = Math.abs(K.targetU - K.u) * pathLen;
    let want = 0;
    K.arrived = remain < 0.04;
    K.blocked = false; K.blockKind = null;
    if (!K.arrived) {
      const d = dxz(F.pos, K.pos);
      const along = (project(F.pos) - K.u) * pathLen * dir;
      if (K.follow) { if (d > T.followStop || along < -T.behindStop - 2) K.follow = false; }
      else if (d <= T.followStart && along >= -T.behindStop) K.follow = true;
      if (K.follow) {
        K.waitT = 0;
        const probeU = K.u + dir * T.blockStop / pathLen;
        const nrm = pathNormal(K.u);
        const probe = sample(probeU).addScaledVector(nrm, K.lateral);
        const c = probe.clone(); collide(c, T.keeperR);
        const objBlock = !K.ghost && Math.hypot(c.x - probe.x, c.z - probe.z) > 0.05;
        const foxBlock = segDist(F.pos, K.pos, probe) < T.foxR + T.keeperR + 0.15 && along > 0;
        K.clearT = foxBlock ? 0 : (K.clearT || 0) + dt;
        // 讓路後：狐狸不再擋 1.5 s，或側邊被東西擋住 → 回到路中央（中央要是空的）
        if (K.latTarget !== 0 && (K.clearT > 1.5 || objBlock)) {
          const cp = sample(probeU), cc = cp.clone(); collide(cc, T.keeperR);
          if (Math.hypot(cc.x - cp.x, cc.z - cp.z) < 0.05 && segDist(F.pos, K.pos, cp) >= T.foxR + T.keeperR + 0.15) K.latTarget = 0;
        }
        if (objBlock) {
          K.blocked = true; K.blockKind = 'obj'; K.blockT += dt;
          if (K.blockT > 3 && K.latTarget === 0) trySidestep(nrm, probeU, 1);
          if (K.blockT > 30) { K.ghost = true; K.ghostU = K.u; }     // 最後保險：絕不卡死（理論上不該發生）
        } else if (foxBlock) {
          K.blocked = true; K.blockKind = 'fox'; K.foxBlockT += dt;
          if (K.foxBlockT > T.yieldAfter) {
            if (remain < 2.5) { K.targetU = K.u; K.arrived = true; }          // 快到了：就停在這裡，不用繞
            else if (K.latTarget === 0 || K.foxBlockT > T.yieldAfter + 4) {    // 從旁讓開；讓了還被擋就換邊
              const side = K.latTarget ? Math.sign(K.latTarget) : Math.sign((F.pos.x - K.pos.x) * nrm.x + (F.pos.z - K.pos.z) * nrm.z) || 1;
              if (K.latTarget) K.latTarget = 0;
              const sideOk = trySidestep(nrm, probeU, -side);
              K.foxBlockT = T.yieldAfter + 0.01;
              K.noSideT = sideOk ? 0 : (K.noSideT || 0) + 1;
              if (!sideOk && !F.nudge) {   // 窄處（橋頭、石階）讓不開：請狐狸往前走幾步
                const nu = Math.min(1, Math.max(project(F.pos), K.u) + 4.5 / pathLen);
                F.nudge = sample(nu); F.nudgeUntil = S.t + 5;
              }
            }
            if (S.t - K.lastCall > 30 && K.waitT === 0 && rng() < dt / 10) { K.lastCall = S.t; chatter('waiting'); }
          }
        } else { K.blockT = 0; K.foxBlockT = 0; want = keeperSpeedAt(K.pos.x, K.pos.z); }
        if (K.ghost && Math.abs(K.u - K.ghostU) * pathLen > 3) K.ghost = false;
      } else {
        K.waitT += dt;
        if ((d > T.farCall || K.waitT > 20) && S.t - K.lastCall > 20) {
          K.lastCall = S.t; K.waitT = 0;
          chatter('foxFar', true);
          K.react = { pose: 'raise', until: S.t + 2.4, face: F.pos.clone() };
        } else if (K.waitT > 10 && S.t - K.lastCall > 30) chatter('waiting');
      }
    } else { K.follow = false; K.blockT = 0; K.foxBlockT = 0; }
    // 讓路時側移；狐狸不在前面就回到路中央
    const latStep = 0.6 * dt;
    const oldLat = K.lateral;
    K.lateral += clamp(K.latTarget - K.lateral, -latStep, latStep);
    K.speed += clamp(want - K.speed, -1.5 * dt, 1.0 * dt);
    if (K.speed > 0 && remain > 0) {
      const du = Math.min(K.speed * dt, remain) / pathLen;
      K.u = clamp(K.u + dir * du, 0, 1);
    } else if (want === 0) K.speed = Math.max(0, K.speed - 2 * dt);
    const p = sample(K.u).addScaledVector(pathNormal(K.u), K.lateral);
    const moved = Math.hypot(p.x - K.pos.x, p.z - K.pos.z);
    K.pos.set(p.x, H(p.x, p.z), p.z);
    if (moved > 1e-4 && (K.speed > 0.05 || Math.abs(K.lateral - oldLat) > 1e-4)) {
      const t = tangent(K.u); K.faceYaw = yawTo(t.x * (dir || 1), t.z * (dir || 1));
    } else if (!K.follow && !K.arrived) faceTo(F.pos);
    return moved;
  }
  function trySidestep(nrm, probeU, side) {
    for (const s of [side, -side]) {
      for (const off of [0.9, 1.3]) {
        const q = sample(probeU).addScaledVector(nrm, s * off);
        const c = q.clone(); collide(c, T.keeperR);
        if (walkable(q.x, q.z) && Math.hypot(c.x - q.x, c.z - q.z) < 0.05) { K.latTarget = s * off; K.yields = (K.yields || 0) + 1; return true; }
      }
    }
    return false;
  }
  function updateKeeperGoto(dt) {
    const g = K.goto; if (!g) return 0;
    const dx = g.x - K.pos.x, dz = g.z - K.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { K.goto = null; K.speed = 0; return 0; }
    K.speed += clamp(T.keeperSlow - K.speed, -2 * dt, 1 * dt);
    const st = Math.min(d, K.speed * dt);
    K.pos.x += dx / d * st; K.pos.z += dz / d * st; K.pos.y = H(K.pos.x, K.pos.z);
    K.faceYaw = yawTo(dx, dz);
    return st;
  }
  function updateKeeper(dt) {
    let moved = 0;
    if (K.mode === 'path') moved = updateKeeperPath(dt);
    else if (K.mode === 'goto') moved = updateKeeperGoto(dt);
    else { K.speed = 0; K.follow = false; }
    // 卡關提示：20 s 看向目標、40 s 一句提示、70 s 提燈照過去
    if (S.obj && !S.locked && K.scriptPose !== 'sit') {
      const e = S.t - S.obj.since, op = objPos(), did = S.obj.did;
      if (e > 20 && !did.look && op) { did.look = 1; K.react = { pose: 'look', until: S.t + 4, face: op.clone() }; }
      if (e > 40 && !did.hint && S.obj.hint) { did.hint = 1; if (S.t - S.lastSpeech > 4 && S.sayUntil <= S.t) { sayRaw('keeper', S.obj.hint, 'hint'); S.lastIdle = S.t; } }
      if (e > 70 && !did.raise && op) { did.raise = 1; K.react = { pose: 'raise', until: S.t + 6, face: op.clone() }; actors.keeper.setLantern(1); }
      if (e > 90) { S.obj.since = S.t - 15; S.obj.did = {}; }
    }
    // 姿勢
    let pose;
    if (K.scriptPose) pose = K.scriptPose;
    else if (K.react && S.t < K.react.until && K.speed < 0.1) { pose = K.react.pose; faceTo(K.react.face); }
    else pose = K.speed > 0.05 ? 'walk' : (!K.follow && K.mode === 'path' && !K.arrived && K.waitT > 1 ? 'look' : 'idle');
    if (K.react && S.t >= K.react.until) K.react = null;
    if (pose !== K.lastPose) { K.lastPose = pose; actors.keeper.setPose(pose, (pose === 'strike' || pose === 'light' || pose === 'receive') ? K.poseK : 1); }
    else if (pose === 'strike' || pose === 'light' || pose === 'receive') actors.keeper.setPose(pose, K.poseK);
    // 轉身
    const turn = (K.speed > 0.05 ? 2.4 : 3.2) * dt;
    if (K.scriptPose !== 'sit') K.yaw += clamp(angDiff(K.yaw, K.faceYaw), -turn, turn);
    const ob = actors.keeper.object;
    if (ob && ob.position && !K.placeLock) { ob.position.copy(K.pos); ob.rotation.y = K.yaw; }
    // 回頭／仰頭看向目標
    const lt = pose === 'look' || pose === 'raise' ? (K.lookTarget || (K.react && K.react.face) || null) : null;
    if (lt !== K.lastLook) { K.lastLook = lt; actors.keeper.lookAt(lt); }
    // 腳印與腳步聲（actors 有 onStep 就跟著她真正落腳的時機，否則依距離）
    if (moved > 0 && !stepHooked) {
      K.stepAcc += moved;
      if (K.stepAcc > 0.5) {
        K.stepAcc = r(-0.04, 0.04); K.side = -K.side;
        const s = surf(K.pos.x, K.pos.z);
        world.addFootprint(K.pos.x, K.pos.z, K.yaw + r(-5, 5) * DEG, 'keeper', K.side);
        audio.footstep('keeper', s, K.speed, K.pos);
      }
    }
    K.vis = (K.vis || 0) + (moved / Math.max(dt, 1e-4) - (K.vis || 0)) * Math.min(1, dt * 10);
    actors.keeper.update(dt, K.scriptPose === 'sit' ? 0 : K.vis);   // 用實際位移（含讓路側移）驅動腳步，不滑步
  }

  // ---------- 外部 API ----------
  let lampT = 0;
  function update(dt, inp = {}) {
    dt = clamp(fin(dt, 0), 0, 0.05);
    S.t += dt; S.dt = dt;
    if (!S.started) return;
    updateWind(dt);
    updateFox(dt, inp);
    updateJump(dt);
    handleInteract(dt, inp);
    handleCall(dt, inp);
    updateScarf(dt);
    if (gen) {
      try { const r2 = gen.next(); if (r2.done) gen = null; }
      catch (e) { report('flow', e); gen = null; S.locked = false; }
    }
    updateKeeper(dt);
    actors.scarf.update(dt);
    // 靜止時偶爾 Survey
    if (S.moved < 1e-4 && !F.drag && !F.busy) F.still += dt; else { F.still = 0; F.nextSurvey = 2.5; }
    if (F.still >= F.nextSurvey && !F.lying) { F.survey++; F.nextSurvey = F.still + r(6, 10) + 3.4; emit({ type: 'survey', dir: rng() < 0.5 ? -1 : 1 }); }
    // 呼吸白霧
    F.breathT -= dt;
    if (F.breathT <= 0) { F.breathT = r(2, 3.5) * (F.animSpeed > 2.6 ? 0.5 : 1); const m = mouthPos(new V3()); actors.puff(m, 'breath', new V3(fwdX(F.yaw) + W.dirX * 0.5, 0.15, fwdZ(F.yaw) + W.dirZ * 0.5)); }
    // 天色、結尾
    if (S.endingT0 >= 0) { S.endingK = clamp((S.t - S.endingT0) / 30, 0, 1); world.setEnding(S.endingK); }
    const nt = S.timeK + clamp(S.timeTarget - S.timeK, -dt * 0.03, dt * 0.03);
    if (Math.abs(nt - S.timeK) > 1e-5 || S.t < 0.1) { S.timeK = nt; world.setTime(S.timeK); actors.setTime(S.timeK); }
    // 燈火細聲
    lampT -= dt;
    if (lampT <= 0) {
      lampT = 0.3;
      lanterns.forEach((L, i) => { if (S.lit[i]) { const p = L.position || lanternBase(i); const d = dxz(p, F.pos); if (d < 30) audio.lanternLoop(L.id, p, 1 - d / 30); } });
    }
    const ov = sites.overlook; S.overlook = !!(ov && Number.isFinite(ov.x) && dxz(F.pos, ov) < 5);
  }
  function start(from = 'intro') {
    S.started = true;
    audio.setMusic(0);
    if (from !== 'intro') jump(from); else gen = main('intro');
  }
  function tap() { S.skip = true; }

  // 開發用：直接跳到某個階段（把之前的燈點好、人放到對的地方）
  function jump(name) {
    if (JUMPS.indexOf(name) < 0) return;
    const litBefore = { intro: 0, wind: 0, scarf: 1, branch: 2, bridge: 3, buried: 4, chimes: 5, rest: 5, summit: 6, bell: 7, ending: 7 }[name];
    const uStart = {
      intro: () => project(ks), wind: () => project(ks), scarf: () => lanternU(0), branch: () => lanternU(1), bridge: () => lanternU(2), buried: () => lanternU(3),
      chimes: () => lanternU(4), rest: () => project(siteOr('pavilion', () => sample(lanternU(4)))), summit: () => lanternU(5), bell: () => lanternU(6), ending: () => lanternU(6),
    }[name]();
    lanterns.forEach((L, i) => { const on = i < litBefore; L.setLit(on ? 1 : 0); S.lit[i] = on; actors.showEcho(L.id, 0); });
    S.litCount = litBefore; S.restBoost = JUMPS.indexOf(name) > JUMPS.indexOf('rest') ? 0.1 : 0; refreshProgressFx(); S.timeK = S.timeTarget; world.setTime(S.timeK);
    const k = JUMPS.indexOf(name);
    actors.keeper.setScarf(true); actors.scarf.setState('hidden', {}); S.scarf.state = k > JUMPS.indexOf('scarf') ? 'given' : 'worn'; F.carry = null;
    endDrag(); F.busy = false; holdTarget = null;
    if (k > JUMPS.indexOf('branch') && world.branch && !branchCleared()) {
      const t = tangent(world.branch.blockU || 0.3); const n = new V3(-t.z, 0, t.x);
      for (let i = 0; i < 40 && !branchCleared(); i++) world.branch.setDrag(n.clone().multiplyScalar(0.1));
    }
    if (k > JUMPS.indexOf('buried')) { mounds = mounds || initMounds(); for (const m of mounds) if (m.hasLantern) { m.done = true; m.k = 1; m.ref.dig(1); } S.foundL5 = true; try { lanterns[4].buried = false; } catch (e) { /* */ } }
    if (k > JUMPS.indexOf('chimes')) S.bumped = true;
    if (k > JUMPS.indexOf('bell')) S.rings = 3;
    actors.windFan.hide(); fan = null; W.shelter = false; W.calm = 0;
    S.locked = false; S.cine = null; S.obj = null; S.endingT0 = -1; S.endingK = 0; world.setEnding(0);
    K.mode = 'path'; K.u = K.targetU = uStart; K.lateral = K.latTarget = 0; K.scriptPose = null; K.react = null; K.goto = null;
    const kp = sample(K.u); K.pos.set(kp.x, H(kp.x, kp.z), kp.z);
    const t = tangent(K.u);
    let fx = kp.x - t.x * 2, fz = kp.z - t.z * 2;
    if (!canStand(fx, fz)) { fx = kp.x + t.x * 1.5; fz = kp.z + t.z * 1.5; }
    F.pos.set(fx, H(fx, fz), fz); F.yaw = yawTo(t.x, t.z); F.speed = 0;
    emit({ type: 'jump', name, lit: S.lit.slice() });
    S.started = true;
    gen = main(name);
  }

  return {
    S, events, start, update, tap, jump, world, actors, audio,
    mouth: mouthObj,   // game.js 把它掛到狐狸頭骨上；叼東西、呼吸白霧都從這裡取位置
    objective() { return S.obj ? { kind: S.obj.kind, pos: objPos(), since: S.obj.since } : null; },
    mounds: () => mounds,
    branchBox: () => getBranchBox(),
    lanternU, pathLen, NODES,
  };
}
