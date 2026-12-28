// Boot + main loop. Fixed-step sim (DT), at most 5 steps per frame; renderer reads world state + per-step events.
import * as THREE from 'three';
import * as SIM from '../sim/index.js';
import { createWorld, step, bot, snapshot, restore } from '../sim/index.js';
import { DT, CFG } from '../sim/const.js';
import { roadAt, SEC_START, TOTAL, FORK } from '../sim/road.js';
import { createScene } from './scene.js';
import { loadAssets, envMap } from './assets.js';

const params = new URLSearchParams(location.search);
export const G = { world: null, scene: null, me: 'p1', mode: 'title', events: [], time: 0, paused: false, botPilot: params.get('bot'), speedMul: +(params.get('x') || 1), mods: [] };
// modules plug in here: { init(G), onEvents(G, events), frame(G, dt), actions(G) -> action for me }
export const use = (m) => { G.mods.push(m); if (G.scene && m.init) m.init(G); };

function pickQuality() {
  const q = params.get('q'); if (q === 'high' || q === 'low') return q;
  try { const s = localStorage.getItem('nc_q'); if (s) return s; } catch (e) {}
  const mobile = Math.min(innerWidth, innerHeight) < 700; const dpr = devicePixelRatio || 1;
  return mobile && dpr > 2.5 ? 'low' : 'high';
}
export async function boot(onProgress) {
  G.scene = createScene(document.body, pickQuality());
  const res = await loadAssets(G.scene.renderer, onProgress);
  if (envMap()) { G.scene.scene.environment = envMap(); G.scene.scene.environmentIntensity = 0.55; }
  G.world = createWorld(1, ['p1']); G.world.attract = true; // title-screen backdrop drive
  for (const m of G.mods) m.init && m.init(G);
  warm();
  requestAnimationFrame(loop);
  return res;
}
// Compile every shader the run can need up front (loading screen), so the first missile / tunnel /
// combo doesn't stall the frame while the GPU driver compiles. Uses the real light setup.
export function warm() {
  const S = G.scene, tmp = new THREE.Group(), chunks = [];
  try {
    for (const d of [SEC_START[1] + 800, SEC_START[2] + 1000, FORK.d0 + 400, SEC_START[4] + 500, SEC_START[5] + 500]) { const ci = Math.floor(d / S.CH); if (!S.chunks.has(ci)) { const g = S.buildChunk(ci); chunks.push([ci, g]); } }
    for (const m of G.mods) if (m.warmGroup) tmp.add(m.warmGroup());
    tmp.position.set(0, 0, -20); S.scene.add(tmp);
    // the scene is always drawn into the composer's (linear) render target, so compile for that, not the canvas
    const prev = S.renderer.getRenderTarget(); S.renderer.setRenderTarget(S.composer.readBuffer); S.renderer.compile(S.scene, S.camera); S.renderer.setRenderTarget(prev);
  } catch (e) { console.warn('warm', e); }
  S.scene.remove(tmp); for (const [ci, g] of chunks) S.dropChunk(ci, g);
}
export function newRun(seed, pids = ['p1'], me = 'p1') {
  G.world = createWorld(seed, pids); G.me = me; G.mode = 'run'; G.events = [];
  for (const m of G.mods) m.reset && m.reset(G);
}
let last = 0, acc = 0, fpsT = 0, fpsN = 0; G.fps = 60;
// auto quality: if fps stays under 40 for 4 s on high, drop to low
let slowFor = 0;
function loop(t) {
  requestAnimationFrame(loop);
  const now = t / 1000; let dt = Math.min(0.1, now - (last || now)); last = now; G.time = now;
  fpsT += dt; fpsN++; if (fpsT > 1) { G.fps = fpsN / fpsT; fpsT = 0; fpsN = 0; if (G.scene.quality === 'high' && G.mode === 'run') { slowFor = G.fps < 40 ? slowFor + 1 : 0; if (slowFor >= 4) { G.scene.setQuality('low'); warm(); slowFor = 0; } } }
  const w = G.world;
  if (w && !G.paused) {
    acc += dt * G.speedMul; let n = 0; const evs = [];
    while (acc >= DT && n < 5 * G.speedMul) {
      n++; acc -= DT;
      try { const acts = actionsFor(w); step(w, acts); } catch (e) { errOnce('step', e); break; }
      for (const e of w.events) evs.push(e);
      if (G.net && G.net.isHost) G.net.afterStep(w);
    }
    if (n >= 5 * G.speedMul) acc = 0; // tab was hidden: don't fast-forward
    G.events = (G.net && !G.net.isHost && G.mode === 'run') ? G.net.takeEvents() : evs;
  } else G.events = (G.net && !G.net.isHost) ? G.net.takeEvents() : [];
  for (const m of G.mods) if (m.onEvents && G.events.length) { try { m.onEvents(G, G.events); } catch (e) { errOnce('ev', e); } }
  const focus = w && (w.players.find(p => p.pid === G.me) || w.players[0]);
  try { G.scene.update(w, focus, dt, now); } catch (e) { errOnce('scene', e); }
  for (const m of G.mods) if (m.frame) { try { m.frame(G, dt); } catch (e) { errOnce('frame', e); } }
  try { G.scene.render(); } catch (e) { errOnce('render', e); }
}
const errSeen = new Set();
function errOnce(k, e) { if (errSeen.has(k)) return; errSeen.add(k); console.error('[nc]', k, e); }
function actionsFor(w) {
  if (w.attract) return w.players.map(p => bot('steerOnly', w, p.pid));
  const out = [];
  for (const p of w.players) {
    if (p.pid === G.me) { const a = G.botPilot ? bot(G.botPilot, w, p.pid) : (G.input ? G.input.take(G) : { pid: p.pid, steer: 0 }); if (G.net && !G.net.isHost && G.mode === 'run') G.net.sendInput(a); out.push(a); }
    else if (G.net) out.push(G.net.actionOf(p.pid));
    else out.push(bot('cardUser', w, p.pid));
  }
  return out;
}
// debug hooks for tests
window.__dbg = {
  G,
  goto(sec, off = 300) { const w = G.world; const p = w.players.find(q => q.pid === G.me) || w.players[0]; const d = SEC_START[sec] + off; p.d = d; p.x = roadAt(d).cx; p.y = roadAt(d).y; p.level = 0; p.air = false; p.tac = p.tac2 = null; w.secShown = sec; w.sec = sec; w.traffic = []; w.police = []; w.zones = []; w.bullets = []; w.peds = []; w.dz = null; },
  give(id) { const p = G.world.players.find(q => q.pid === G.me); p.hand = [id, ...p.hand].slice(0, 3); },
  snapshot: () => snapshot(G.world), restore, S: { ...SIM, roadAt },
};
