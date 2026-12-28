// Feel layer (DESIGN 5.6): particle pool (no splice), trauma shake, screen flashes,
// hitstop / slow motion requests, firestorm ember rain, dawn rain. Pure visuals: Math.random ok.
import { W, H, T, FS, LABEL } from '../sim/index.js';
import { PAL } from './sprites.js';

const MAXP = 250;
const hsh = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
const noise1 = t => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return (hsh(i) * (1 - u) + hsh(i + 1) * u) * 2 - 1; }; // DESIGN 5.6 / guide: <= 250 particles
export function createFx(G) {
  const P = { x: new Float32Array(MAXP), y: new Float32Array(MAXP), vx: new Float32Array(MAXP), vy: new Float32Array(MAXP), life: new Float32Array(MAXP), max: new Float32Array(MAXP), size: new Float32Array(MAXP), g: new Float32Array(MAXP), col: new Array(MAXP).fill('#fff'), n: 0 };
  const F = {
    trauma: 0, shakeX: 0, shakeY: 0, flashCol: null, flashA: 0, flashT: 0, flashDur: 0, hitstop: 0, slow: 0, recent: [], reduced: false, stormOn: false, rain: 0,
    budget() { const q = G.quality || 0; return q >= 1 ? MAXP / 2 : MAXP; },
  };
  try { F.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  function spawn(x, y, vx, vy, life, size, col, grav = 0) {
    if (P.n >= F.budget()) return;
    const i = P.n++; P.x[i] = x; P.y[i] = y; P.vx[i] = vx; P.vy[i] = vy; P.life[i] = life; P.max[i] = life; P.size[i] = size; P.col[i] = col; P.g[i] = grav;
  }
  F.burst = (x, y, n, col, spd = 60, life = 0.6, size = 2.2, grav = 120) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = spd * (0.3 + Math.random()); spawn(x, y, Math.cos(a) * s, Math.sin(a) * s - spd * 0.4, life * (0.6 + Math.random() * 0.6), size, col, grav); } };
  F.shake = (t) => { if (F.reduced) return; const now = performance.now(); F.recent = F.recent.filter(r => now - r[0] < 10000); const sum = F.recent.reduce((a, r) => a + r[1], 0); const add = Math.max(0, Math.min(t, 2.5 - sum)); if (add <= 0) return; F.recent.push([now, add]); F.trauma = Math.min(1, F.trauma + add); };
  F.flash = (col, a, ms) => { if (F.reduced) return; F.flashCol = col; F.flashA = a; F.flashDur = ms; F.flashT = ms; };
  F.vibrate = (p) => { try { if (!F.reduced && navigator.vibrate) navigator.vibrate(p); } catch (e) {} };
  F.update = (dt) => {
    // shake: offset = max * trauma^2 * noise
    F.trauma = Math.max(0, F.trauma - dt * 1.4);
    if (F.stormOn && !F.reduced) F.trauma = Math.max(F.trauma, 0.12 * 0.6);
    // smooth noise (guide 7), not per-frame random
    const s = F.trauma * F.trauma * 10, tn = performance.now() / 1000 * 18; F.shakeX = noise1(tn) * s; F.shakeY = noise1(tn + 57.3) * s;
    if (F.flashT > 0) F.flashT -= dt * 1000;
    for (let i = 0; i < P.n; i++) {
      P.life[i] -= dt;
      if (P.life[i] <= 0) { const j = --P.n; P.x[i] = P.x[j]; P.y[i] = P.y[j]; P.vx[i] = P.vx[j]; P.vy[i] = P.vy[j]; P.life[i] = P.life[j]; P.max[i] = P.max[j]; P.size[i] = P.size[j]; P.col[i] = P.col[j]; P.g[i] = P.g[j]; i--; continue; }
      P.vy[i] += P.g[i] * dt; P.x[i] += P.vx[i] * dt; P.y[i] += P.vy[i] * dt;
    }
    const V = G.view; if (!V) return;
    // firestorm ember rain: slanted streaks blown down toward the dock (v1.2); the warning brings ash
    if (F.stormOn && Math.random() < 0.8) spawn(Math.random() * V.w, V.top - 10, 40 + Math.random() * 50, 140 + Math.random() * 80, 2.6, -2, Math.random() < 0.5 ? PAL.core : PAL.fire, 10);
    if ((F.ashOn || F.stormOn) && Math.random() < 0.5) spawn(Math.random() * V.w, V.top + Math.random() * 30, 10 + Math.random() * 20, 25 + Math.random() * 25, 4, 2.2, 'rgba(190,180,175,.7)', 0);
    // a wind cue on the map at all times (must-fix 2): ash flakes drifting downwind, more and faster with the level
    const wo = G.world;
    if (wo && wo.wind && wo.phase === 'play' && G.mode === 'play' && Math.random() < 0.12 * (wo.wind.lvl + 1)) {
      const dx = [0, 1, 0, -1][wo.wind.dir], dy = [-1, 0, 1, 0][wo.wind.dir], sp = 14 + 12 * wo.wind.lvl;
      spawn(V.ox + Math.random() * V.cw * W, V.oy + Math.random() * V.rh * H, dx * sp + (Math.random() - 0.5) * 4, dy * sp * 0.78 + (Math.random() - 0.5) * 4, 2.4, 1.6, 'rgba(225,215,205,.55)', 0);
    }
    if (F.rain > 0) for (let k = 0; k < 4; k++) spawn(Math.random() * V.w * 1.2 - V.w * 0.1, -10, -80, 520, 1.6, -1, 'rgba(190,220,255,.55)', 0);
  };
  F.draw = (ctx) => {
    const d = G.view.dpr;
    ctx.setTransform(d, 0, 0, d, F.shakeX * d, F.shakeY * d);
    for (let i = 0; i < P.n; i++) {
      const a = Math.min(1, P.life[i] / P.max[i] * 1.5);
      ctx.globalAlpha = a; ctx.fillStyle = P.col[i];
      if (P.size[i] < 0) { ctx.strokeStyle = P.col[i]; ctx.lineWidth = -P.size[i] * 0.75; ctx.beginPath(); ctx.moveTo(P.x[i], P.y[i]); ctx.lineTo(P.x[i] + P.vx[i] * 0.03 * -P.size[i], P.y[i] + P.vy[i] * 0.03 * -P.size[i]); ctx.stroke(); }
      else ctx.fillRect(P.x[i] - P.size[i] / 2, P.y[i] - P.size[i] / 2, P.size[i], P.size[i]);
    }
    ctx.globalAlpha = 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (F.stormOn) { ctx.fillStyle = 'rgba(160,30,10,.10)'; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); }
    if (F.flashT > 0 && F.flashCol) { ctx.globalAlpha = F.flashA * (F.flashT / F.flashDur); ctx.fillStyle = F.flashCol; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); ctx.globalAlpha = 1; }
  };
  F.count = () => P.n;
  // ---------------------------------------------------------------- events
  F.onEvent = (e, world) => {
    const V = G.view; if (!V || !world || !world.g) return;
    const g = world.g, at = c => [V.cx(c), V.cy(g, c)];
    const mine = e.pid == null || e.pid === G.me;
    switch (e.type) {
      case 'cut': { const [x, y] = at(e.c); F.burst(x, y, e.t === T.GRASS ? 6 : 9, e.t === T.GRASS ? '#c9a26a' : '#d8b07a', 55, 0.5, 2); break; }
      case 'seal': F.shake(0.1); F.vibrate(15); for (const c of (e.cells || []).slice(0, 12)) { const [x, y] = at(c); F.burst(x, y, 1, PAL.line, 30, 0.8, 2.5, -20); } break;
      case 'tool_get': if (mine) { G.hitstop = Math.max(G.hitstop, 0.03); F.vibrate(10); const k = world.keepers.find(q => q.pid === e.pid); if (k) { const [x, y] = at(k.c); F.burst(x, y - 20, 10, '#fff1c9', 50, 0.5, 2, 40); } } break;
      case 'bolt': { F.shake(0.5); F.flash('#ffffff', 0.85, 60); F.vibrate([40, 30, 60]); const [x, y] = at(e.c); F.burst(x, y, 20, '#dff4ff', 90, 0.5, 2, 60); F.bolt = { c: e.c, t0: performance.now() }; break; }
      case 'k_down': if (mine) { G.hitstop = Math.max(G.hitstop, 0.08); F.shake(0.5); F.flash('#ffffff', 0.6, 60); setTimeout(() => F.flash('#FF4B1F', 0.3, 300), 60); F.vibrate([60, 40, 80]); } { const [x, y] = at(e.c); F.burst(x, y, 20, '#FF4B1F', 70, 0.6, 2.2, 80); } break;
      case 'lost': if (!e.hiker) { if (world.players === 1) G.slow = Math.max(G.slow || 0, 0.6); F.shake(0.3); F.flash('#FF4B1F', 0.2, 300); F.vibrate(40); const [x, y] = at(e.c); F.burst(x, y, 15, '#8b8f9a', 40, 0.8, 2.5, -10); } break;
      case 'collide': { G.hitstop = Math.max(G.hitstop, 0.1); F.shake(0.7); F.flash('#ffffff', 0.7, 90); F.vibrate([90, 40, 120]); const [x, y] = at(e.c); F.burst(x, y, 50, PAL.core, 120, 0.8, 2.4, 60); break; }
      case 'gas_blast': { G.hitstop = Math.max(G.hitstop, 0.1); F.shake(0.7); F.flash('#ffffff', 0.7, 90); F.vibrate([90, 40, 120]); const [x, y] = at(e.c); F.burst(x, y, 50, PAL.fire, 140, 0.8, 2.6, 80); break; }
      case 'storm': F.stormOn = true; F.ashOn = false; F.vibrate(200); F.shake(0.4); F.flash('#FF4B1F', 0.25, 400); break;
      case 'storm_warn': F.ashOn = true; break;
      case 'seg_start': F.stormOn = false; F.ashOn = false; F.rain = 0; break;
      case 'revive': case 'k_revive': { const c = e.c ?? (e.id != null ? (world.vill.find(v => v.id === e.id) || {}).c : (world.keepers.find(q => q.pid === e.pid) || {}).c); if (c != null && c >= 0) { const [x, y] = at(c); F.burst(x, y - 10, 12, '#9fe0a0', 50, 0.6, 2.2, -20); } break; }
      case 'refill': if (mine) { const k = world.keepers.find(q => q.pid === e.pid); if (k) { const [x, y] = at(k.c); F.burst(x, y - 14, 10, PAL.water, 40, 0.6, 2, 60); } } break;
      case 'v_down': { const [x, y] = at(e.c); F.burst(x, y, 10, '#8b8f9a', 30, 0.8, 2.5, -10); break; }
      case 'ember': { const [x, y] = at(e.c); F.burst(x, y, 8, PAL.core, 50, 0.5, 2, 60); break; }
      case 'dawn': F.stormOn = false; F.ashOn = false; F.rain = 1; break;
      case 'spark': { const [x0, y0] = at(e.from), [x1, y1] = at(e.to); for (let i = 0; i < 4; i++) spawn(x0, y0 - 18, (x1 - x0) / 0.7 + (Math.random() - .5) * 10, (y1 - y0) / 0.7 - 70, 0.7, 2, PAL.core, 200); break; }
      case 'douse': case 'wet': { const [x, y] = at(e.c); F.burst(x, y, e.type === 'douse' ? 10 : 5, e.type === 'douse' ? '#e8f4ff' : PAL.water, 40, 0.6, 2, e.type === 'douse' ? -40 : 80); break; }
      case 'heli': for (const c of e.cells) { const [x, y] = at(c); F.burst(x, y, 6, '#e8f4ff', 40, 1, 3, -30); } break;
      case 'saved': { const ex = world.exits[0]; const [x, y] = at(ex); F.burst(x, y - 10, 8, PAL.lantern, 50, 0.7, 2, 60); break; }
      case 'knock': { const [x, y] = at(e.c); F.burst(x, y, 6, PAL.lantern, 30, 0.6, 2, -10); break; }
      case 'torch': { const [x, y] = at(e.c); F.burst(x, y, 5, '#ff8a2a', 30, 0.5, 2, -40); break; }
      case 'log_bridge': { const [x, y] = at(e.c); F.burst(x, y, 12, PAL.water, 60, 0.6, 2, 120); break; }
      case 'dodge': break;
    }
  };
  return F;
}
