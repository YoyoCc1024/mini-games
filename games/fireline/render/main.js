// Game shell: boot, screens, fixed-step loop (sim dt 50 ms; ?speed=N fast-forward), event
// fan-out to view / fx / audio / hud, pause + visibility, quality ladder, debug hooks.
//   ?seed=N  ?debug  ?speed=N  ?forceLow  ?bot=normal (autopilot for tests)  window.__game
import { createWorld, step, DT, W, H, CFG, makeDriver, setStandby } from '../sim/index.js';
import { createView } from './view.js';
import { createFx } from './fx.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { createInput } from './input.js';
import { icon } from './sprites.js';

const Q = new URLSearchParams(location.search);
export const G = {
  mode: 'title', world: null, me: 'p0', names: null, speed: Math.max(0.1, Math.min(32, +Q.get('speed') || 1)), debug: Q.has('debug'),
  quality: Q.has('forceLow') ? 3 : 0, paused: false, countdown: 0, hitstop: 0, slow: 0, acc: 0, inQ: [], inId: 0, bot: Q.get('bot') || null, driver: null,
  botNoCamp: Q.has('nocamp'), net: null, endAt: 0, tutorialDone: false, storySeen: false, frameMs: [], slowSince: 0, injectSlow: 0, icons: {},
};
const $ = id => document.getElementById(id);

export async function boot() {
  const canvas = $('game');
  G.view = createView(canvas, G);
  G.fx = createFx(G);
  G.audio = createAudio(G);
  G.hud = createHud(G);
  G.view.resize();
  G.input = createInput(G);
  for (const t of ['water', 'torch', 'saw', 'flare']) G.icons[t] = icon(t, 48);
  try { const net = await import('./net.js'); G.netMod = net; net.init(G); } catch (e) { console.warn('net', e); }
  addEventListener('resize', () => { G.view.resize(); });
  // first pointerdown anywhere: create / resume the AudioContext (S1)
  addEventListener('pointerdown', () => G.audio.init(), { capture: true });
  $('single').onclick = () => { G.audio.init(); G.audio.play('click'); G.startSingle(); };
  $('multi').onclick = () => { G.audio.init(); G.audio.play('click'); if (G.netMod) G.netMod.openLobby(); };
  $('btnPause').onclick = () => G.togglePause(true);
  $('resume').onclick = () => G.togglePause(false);
  $('quit').onclick = () => { G.audio.play('click'); G.toTitle(); };
  $('again').onclick = () => { if ($('again').disabled) return; G.audio.play('click'); if (G.net && G.net.active) G.netMod.again(); else G.startSingle(); };
  $('menu2').onclick = () => { G.audio.play('click'); G.toTitle(); };
  document.addEventListener('visibilitychange', () => {
    const mp = G.net && G.net.active;
    if (document.hidden) {
      // multiplayer: the shared world never waits; a hidden host hands the room over (must-fix 1)
      if (mp) { if (G.netMod) G.netMod.away(true); }
      else if (G.mode === 'play') { G.bgPaused = true; G.paused = true; }
      G.audio.pause(true);
    } else {
      G.audio.pause(false);
      if (mp && G.netMod) G.netMod.away(false);
      if (G.bgPaused) { G.bgPaused = false; G.resumeCountdown(); }
    }
  });
  if (G.debug) $('dbg').style.display = 'block';
  G.toTitle();
  // a living map behind the title
  G.world = createWorld(+Q.get('seed') || 1); G.world.introT = 0;
  requestAnimationFrame(loop);
  window.__game = API;
}

// ---------------------------------------------------------------- flow
G.toTitle = () => {
  if (G.net && G.net.active && G.netMod) G.netMod.leave();
  G.mode = 'title'; G.paused = false; G.hud.hud(false); G.hud.show('title'); G.hud.bestDone = false; G.hud.drawTitle(); G.hud.countdown(0);
};
G.startSingle = (seed) => {
  const go = () => {
    seed = seed ?? (Q.has('seed') && !G.playedOnce ? +Q.get('seed') : (Math.random() * 1e9) >>> 0);
    G.playedOnce = true;
    G.newGame(createWorld(seed, { players: 1 }), 'p0', null);
  };
  if (!G.storySeen && !Q.has('nostory') && !G.bot) { G.storySeen = true; G.hud.story(go); } else go();
};
G.newGame = (world, me, names) => {
  G.world = world; G.me = me; G.names = names; G.mode = 'play'; G.paused = false; G.acc = 0; G.inQ = []; G.endAt = 0; G.hitstop = 0; G.slow = 0;
  G.view.reset(); G.fx.stormOn = false; G.fx.rain = 0; G.hud.lastDolls = ''; G.hud.slotKey = ''; G.hud.resShown = false;
  G.driver = G.bot ? makeDriver(world, G.bot, me, { salt: 5 }) : null;
  G.hud.show(null); G.hud.hud(true); G.hud.segCard(world.seg);
  // events queued at creation (seg_start)
  const ev = world.events; world.events = []; dispatch(ev);
};
G.togglePause = (on) => {
  if (G.mode !== 'play') return;
  if (on === undefined && !(G.net && G.net.active)) on = !G.paused;
  G.audio.play('click');
  const mp = G.net && G.net.active;
  // multiplayer: pause is only a local menu; the sim and the broadcast keep running
  if (mp) { if (on === undefined) on = G.hud.screen !== 'pause'; G.paused = false; G.menu = on; G.hud.show(on ? 'pause' : (G.world && G.world.phase === 'camp' ? 'camp' : null)); return; }
  if (on) { G.paused = true; G.hud.show('pause'); }
  else { G.hud.show(G.world && G.world.phase === 'camp' ? 'camp' : null); G.resumeCountdown(); }
};
G.resumeCountdown = () => {
  if (G.mode !== 'play') return;
  if (G.net && G.net.active) { G.paused = false; return; } // a shared world does not wait
  G.paused = true; G.countdown = 3; G.hud.countdown(3);
};
// inputs: single / host queue them for the next step; guests send them to the host
G.sendInput = (inp) => {
  if (G.mode !== 'play' || !G.world) return;
  const full = { ...inp, pid: G.me, id: ++G.inId };
  if (G.net && G.net.active && !G.net.isHost) { G.netMod.sendInput(full); return; }
  G.inQ.push(full);
};
function dispatch(evs) {
  const w = G.world, now = performance.now();
  for (const e of evs) {
    G.view.onEvent(e, w, now); G.fx.onEvent(e, w); G.audio.onEvent(e, w);
    if (e.type === 'seg_start') { G.hud.segCard(e.seg); G.hud.show(null); }
    if (e.type === 'tool_get' && e.pid === G.me) { const k = w.keepers.find(q => q.pid === G.me); if (k) G.hud.slotFlash(k.tools.findIndex(s => s.k === e.k)); }
    if (e.type === 'dodge') G.view.hop = { pid: e.pid, t0: now };
  }
}
G.dispatch = dispatch;

// ---------------------------------------------------------------- loop
let last = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (G.injectSlow) { const t0 = performance.now(); while (performance.now() - t0 < G.injectSlow) { /* test hook: simulated slow device */ } }
  qualityWatch(now, dt);
  const w = G.world;
  if (G.countdown > 0 && !document.hidden) {
    const before = Math.ceil(G.countdown); G.countdown -= dt; const n = Math.ceil(G.countdown);
    if (n !== before) G.hud.countdown(n);
    if (G.countdown <= 0) { G.countdown = 0; G.paused = false; G.hud.countdown(0); }
  }
  if (w && G.mode === 'play' && !G.paused) simulate(w, dt);
  // the title / lobby cover the whole screen: no sim and no map behind them (suggestion 2), just the title scene
  if (G.mode === 'title' || G.mode === 'lobby') { if (G.mode === 'title' && G.hud.screen === 'title') G.hud.drawTitle(now); return; }
  // draw
  G.view.tick(now);
  G.view.draw(now);
  G.fx.update(dt);
  const ctx = G.view.ctx;
  G.fx.draw(ctx);
  drawBolt(ctx, now);
  G.input.draw(ctx);
  drawTutorial(ctx, now);
  if (G.world && G.mode === 'play') {
    G.hud.update(G.world, now);
    G.audio.update(G.world, dt);
    const ph = G.world.phase;
    if (ph === 'camp' && !G.paused && G.hud.screen !== 'pause') G.hud.camp(G.world);
    else if (ph === 'play' && G.hud.screen === 'camp') G.hud.show(null);
    if (ph === 'end') {
      if (!G.endAt) { G.endAt = now; }
      if (now - G.endAt > 1700 && !G.hud.resShown) { G.hud.resShown = true; G.hud.hud(false); G.hud.results(G.world); }
    }
  }
  if (G.debug) { const a = G.frameMs.slice().sort((x, y) => x - y); $('dbg').textContent = `p95 ${(a[Math.floor(a.length * 0.95)] || 0).toFixed(1)} ms  q${G.quality}  parts ${G.fx.count()}  t ${w ? w.t.toFixed(1) : '-'}  ${G.net && G.net.active ? (G.net.isHost ? 'host' : 'guest') : ''}`; }
}
function simulate(w, dt) {
  if (G.net && G.net.active && !G.net.isHost) { G.netMod.guestTick(dt); return; }
  // hitstop freezes the shared sim only in single player; in multiplayer it only holds the view
  if (G.hitstop > 0) { G.hitstop -= dt; if (!(G.net && G.net.active)) return; }
  let k = 1; if (G.slow > 0) { G.slow -= dt; k = 0.35; }
  G.acc += dt * G.speed * k;
  let n = 0;
  while (G.acc >= DT && n++ < 64) {
    G.acc -= DT;
    let ins = G.inQ; G.inQ = [];
    if (G.driver) { let bi = G.driver.tick(w); if (G.botNoCamp) bi = bi.filter(i => i.k !== 'camp'); for (const i of bi) i.id = ++G.inId; ins = ins.concat(bi); }
    if (G.net && G.net.active) ins = ins.concat(G.netMod.hostInputs());
    const ev = step(w, ins);
    if (G.net && G.net.active) G.netMod.afterStep(w, ev);
    dispatch(ev);
    if (w.phase === 'end') break;
  }
  if (G.acc > DT * 4) G.acc = DT * 4;
  if (G.net && G.net.active) G.netMod.hostTick(w);
}
function qualityWatch(now, dt) {
  G.frameMs.push(dt * 1000); if (G.frameMs.length > 120) G.frameMs.shift();
  if (G.mode !== 'play' || G.paused) { G.slowSince = 0; return; }
  if (dt > 1 / 50) { G.fastSince = 0; if (!G.slowSince) G.slowSince = now; else if (now - G.slowSince > 1000 && G.quality < 3) { G.quality++; G.slowSince = 0; G.view.resize(); } }
  else {
    G.slowSince = 0;
    // suggestion 2: climb back one level after 10 s of smooth frames (never above ?forceLow)
    if (!G.fastSince) G.fastSince = now; else if (now - G.fastSince > 10000 && G.quality > (Q.has('forceLow') ? 3 : 0) && !G.injectSlow) { G.quality--; G.fastSince = 0; G.view.resize(); }
  }
}
function drawBolt(ctx, now) {
  const b = G.fx.bolt; if (!b || now - b.t0 > 220 || !G.world) return;
  const V = G.view, d = V.dpr, x1 = V.cx(b.c), y1 = V.cy(G.world.g, b.c);
  ctx.setTransform(d, 0, 0, d, 0, 0); ctx.strokeStyle = '#f4fbff'; ctx.lineWidth = 3; ctx.shadowColor = '#9fdcff'; ctx.shadowBlur = 0;
  let x = x1 + 30, y = 0; ctx.beginPath(); ctx.moveTo(x, y);
  const seg = 8; for (let i = 1; i <= seg; i++) { const t = i / seg; x = x1 + 30 * (1 - t) + (i < seg ? (Math.random() - 0.5) * 26 : 0); y = y1 * t; ctx.lineTo(x, y); if (i === 4) { ctx.moveTo(x, y); ctx.lineTo(x - 24, y + 40); ctx.moveTo(x, y); } }
  ctx.stroke();
}
// R5 tutorial: a faint finger draws one stroke from the keeper to the first house's door
function drawTutorial(ctx, now) {
  const w = G.world; if (!w || G.mode !== 'play' || w.seg !== 0 || G.tutorialDone || w.phase !== 'play' || w.introT > 0 || G.bot) return;
  if (G.net && G.net.active) return;
  const k = w.keepers.find(q => q.pid === G.me); if (!k) return;
  const h = w.houses[0]; if (!h || h.knocked) { G.tutorialDone = true; return; }
  const V = G.view, d = V.dpr, g = w.g;
  const t = ((now / 1000) % 2.2) / 1.6, e = Math.min(1, t);
  const x0 = V.cx(k.c), y0 = V.cy(g, k.c), x1 = V.cx(h.c), y1 = V.cy(g, h.c) + V.rh * 0.3;
  const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e;
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.globalAlpha = 0.55 * (t > 1 ? Math.max(0, 1 - (t - 1) * 2) : 1);
  ctx.strokeStyle = '#FFF1C9'; ctx.lineWidth = 3; ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
  ctx.fillStyle = '#FFF1C9'; ctx.beginPath(); ctx.ellipse(x + 6, y + 14, 7, 10, -0.4, 0, 7); ctx.fill(); ctx.fillRect(x + 2, y - 4, 5, 16);
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------- test / debug API
const API = {
  get world() { return G.world; }, get mode() { return G.mode; }, get phase() { return G.mode === 'play' && G.world ? G.world.phase : G.mode; },
  get me() { return G.me; }, get quality() { return G.quality; }, get paused() { return G.paused; }, get speed() { return G.speed; }, set speed(v) { G.speed = v; },
  get keeper() { return G.world && G.world.keepers.find(k => k.pid === G.me); }, get net() { return G.net; }, get muted() { return G.audio.muted; },
  get masterGain() { return G.audio.master ? G.audio.master.gain.value : (G.audio.muted ? 0 : 1); },
  get view() { return { cw: G.view.cw, rh: G.view.rh, ox: G.view.ox, oy: G.view.oy, top: G.view.top, bot: G.view.bot }; },
  cellCenter(c) { return [G.view.cx(c), G.view.cy(G.world.g, c)]; },
  bot(name) { G.bot = name; G.driver = name && G.world ? makeDriver(G.world, name, G.me, { salt: 5 }) : null; },
  sendInput: (i) => G.sendInput(i), injectSlow(ms) { G.injectSlow = ms; }, G,
};
