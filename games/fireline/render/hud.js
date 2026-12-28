// DOM HUD and screens (DESIGN 5.2, 5.7, 3.9): villager paper dolls, wind flag, moon/sky arc
// with the village bell, tool tray with charge dots and the momentum ring, title, story,
// segment title card, camp (3 cards), results (dawn / defeat, dolls with loss icons,
// replay maps, numbers), pause + 3 s countdown.
import { W, H, N, T, FS, CFG, LABEL, TOOLS, genSegment, unpackSegEnd, SEG_NAMES } from '../sim/index.js';
import { iconURL, icon, PAL } from './sprites.js';
import { SCARF } from './view.js';

const $ = id => document.getElementById(id);
// F2: one line each, <= 14 characters
const TOOL_INFO = {
  water: ['水囊', '劃過就濕，能撲小火'],
  torch: ['火把', '沿線點逆火，迎上主火'],
  saw: ['電鋸', '砍得快，一次兩格寬'],
  flare: ['信號彈', '拉直線，直升機灑水'],
};
// F2: a 3-cell demo of what the tool does (drawn once per card)
function miniDemo(tool) {
  const c = document.createElement('canvas'); c.width = 168; c.height = 56; const x = c.getContext('2d'), s = 2;
  x.fillStyle = '#1b2236'; x.fillRect(0, 0, 168, 56);
  const cell = (i, j, col) => { x.fillStyle = col; x.fillRect(8 + i * 52, 6 + j * 22, 48, 20); };
  const flame = (cx, cy, h) => { x.fillStyle = '#FF4B1F'; x.beginPath(); x.moveTo(cx - 6, cy); x.quadraticCurveTo(cx - 5, cy - h * 0.6, cx, cy - h); x.quadraticCurveTo(cx + 5, cy - h * 0.6, cx + 6, cy); x.fill(); x.fillStyle = '#FFD36B'; x.beginPath(); x.arc(cx, cy - 3, 2.5, 0, 7); x.fill(); };
  if (tool === 'water') { for (let i = 0; i < 3; i++) { cell(i, 0, '#647845'); cell(i, 1, '#647845'); x.fillStyle = 'rgba(79,195,232,.65)'; x.fillRect(8 + i * 52, 6, 48, 20); } flame(34, 48, 14); x.fillStyle = '#d9f4ff'; for (let i = 0; i < 6; i++) x.fillRect(16 + i * 24, 10 + (i % 2) * 6, 3, 6); x.strokeStyle = '#fff'; x.lineWidth = 2; x.setLineDash([6, 6]); x.beginPath(); x.moveTo(12, 16); x.lineTo(156, 16); x.stroke(); }
  else if (tool === 'torch') { for (let i = 0; i < 3; i++) { cell(i, 0, '#2A2420'); cell(i, 1, '#647845'); } for (let i = 0; i < 3; i++) flame(32 + i * 52, 26, 14); for (let i = 0; i < 3; i++) flame(32 + i * 52, 50, 10); x.fillStyle = '#4FC3E8'; for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(40 + i * 52, 22, 2.5, 0, 7); x.fill(); } x.strokeStyle = '#FFD36B'; x.lineWidth = 2; x.beginPath(); x.moveTo(84, 6); x.lineTo(84, 0); x.stroke(); }
  else if (tool === 'saw') { for (let i = 0; i < 3; i++) { cell(i, 0, '#b8925a'); cell(i, 1, '#b8925a'); x.fillStyle = '#6a4a2c'; x.fillRect(28 + i * 52, 12, 8, 6); x.fillRect(24 + i * 52, 34, 8, 6); } }
  else if (tool === 'flare') { for (let i = 0; i < 3; i++) { cell(i, 0, '#36574a'); cell(i, 1, 'rgba(79,195,232,.6)'); } flame(84, 48, 12); x.fillStyle = '#0b0e18'; x.beginPath(); x.ellipse(84, 10, 16, 6, 0, 0, 7); x.fill(); x.fillStyle = 'rgba(150,215,240,.5)'; x.fillRect(10, 16, 148, 36); }
  return c;
}
const MUTE_ON = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#FFF1C9"/><path d="M16 8l6 8M22 8l-6 8" stroke="#FF4B1F" stroke-width="2.2" stroke-linecap="round"/></svg>';
const MUTE_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" fill="#FFF1C9"/><path d="M16 8c2 2 2 6 0 8M18.5 5.5c3.5 3.5 3.5 9.5 0 13" stroke="#FFF1C9" stroke-width="2" fill="none" stroke-linecap="round"/></svg>';

export function createHud(G) {
  // HUD canvases at device resolution (suggestion 4)
  const hiDpr = (id, w, h) => { const c = $(id), d = Math.min(3, devicePixelRatio || 1); c.width = w * d; c.height = h * d; const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return x; };
  const U = { lastDolls: '', bellT: 0, flagCtx: hiDpr('flag', 64, 56), skyCtx: hiDpr('sky', 72, 48), avCtx: $('avatar').getContext('2d'), slots: [...document.querySelectorAll('.slot')], slotKey: '', screen: 'title', resAt: 0, campKey: '', cardT: 0 };
  U.$ = $;
  // ---------------------------------------------------------------- mute
  const muteBtns = [$('btnMute'), $('btnMute2')];
  U.syncMute = () => muteBtns.forEach(b => { b.innerHTML = G.audio.muted ? MUTE_ON : MUTE_OFF; b.setAttribute('aria-pressed', G.audio.muted ? 'true' : 'false'); });
  muteBtns.forEach(b => b.addEventListener('click', () => { G.audio.init(); G.audio.setMute(!G.audio.muted); U.syncMute(); G.audio.play('click'); }));
  U.syncMute();
  // ---------------------------------------------------------------- screens
  U.show = (id) => {
    if (id === 'pause') $('pauseNote').textContent = G.net && G.net.active ? '多人遊戲進行中，大家的時間不會停。' : '';
    for (const o of document.querySelectorAll('.ov')) if (o.id !== 'card' && o.id !== 'count') o.classList.toggle('on', o.id === id); U.screen = id || 'none'; $('resBtns').style.display = id === 'res' ? 'flex' : 'none';
  };
  // multiplayer guest on the results page: the host started a new game (should-fix 1)
  U.resOffer = (on = true, joining = false) => { $('resOffer').textContent = joining ? '加入中…' : on ? '房主開了新局，按「加入新局」一起玩' : ''; $('again').textContent = on && !joining ? '加入新局' : '再玩一次'; };
  U.hud = (on) => { $('hud').style.display = on ? 'block' : 'none'; };
  // E: an animated paper-cut scene filling the top half: swaying fire on the far ridge, smoke
  // rising, the keeper on the ridge swinging the axe, three lanterns walking down the trail
  U.drawTitle = (now = performance.now()) => {
    const c = $('titleArt'), d = Math.min(2, devicePixelRatio || 1), cw = c.clientWidth || 390, ch = c.clientHeight || 420;
    if (c.width !== Math.round(cw * d) || c.height !== Math.round(ch * d)) { c.width = Math.round(cw * d); c.height = Math.round(ch * d); }
    const x = c.getContext('2d'), t = now / 1000; x.setTransform(d, 0, 0, d, 0, 0);
    // sky bands (no gradient objects per frame)
    const sky = ['#0E1426', '#121832', '#18193a', '#22193a', '#341a32', '#4a1d28'];
    sky.forEach((col, i) => { x.fillStyle = col; x.fillRect(0, ch * i / sky.length * 0.8, cw, ch * 0.8 / sky.length + 1); });
    x.fillStyle = '#4a1d28'; x.fillRect(0, ch * 0.78, cw, ch * 0.22);
    // moon
    x.fillStyle = '#f3ecd0'; x.beginPath(); x.arc(cw * 0.18, ch * 0.16, 16, 0, 7); x.fill(); x.fillStyle = '#121832'; x.beginPath(); x.arc(cw * 0.18 + 6, ch * 0.16 - 4, 14, 0, 7); x.fill();
    const R = (k, amp, f, ph) => ch * k - amp * (0.5 + 0.5 * Math.sin(ph + 0)) ;
    // far ridge with the fire line
    const far = xx => ch * 0.42 - ch * 0.1 * Math.sin(xx / cw * 3.2 + 0.6) - ch * 0.03 * Math.sin(xx / 23);
    x.fillStyle = '#1c1f3c'; x.beginPath(); x.moveTo(0, ch); for (let xx = 0; xx <= cw; xx += 8) x.lineTo(xx, far(xx)); x.lineTo(cw, ch); x.fill();
    x.strokeStyle = 'rgba(159,182,217,.35)'; x.lineWidth = 1.5; x.beginPath(); for (let xx = 0; xx <= cw; xx += 8) xx ? x.lineTo(xx, far(xx)) : x.moveTo(xx, far(xx)); x.stroke();
    // smoke columns
    for (let k = 0; k < 4; k++) { const sx = cw * (0.52 + k * 0.12); for (let i = 0; i < 5; i++) { const ph = (t * 0.12 + i / 5 + k * 0.3) % 1; x.globalAlpha = 0.35 * (1 - ph); x.fillStyle = '#6d5a66'; x.beginPath(); x.arc(sx + ph * 30 + Math.sin(ph * 5 + k) * 6, far(sx) - 20 - ph * ch * 0.3, 8 + ph * 22, 0, 7); x.fill(); } }
    x.globalAlpha = 1;
    // fire tongues along the far ridge (right half)
    for (let i = 0; i < 14; i++) {
      const fx = cw * 0.45 + i * cw * 0.04, fy = far(fx) + 4, h = 18 + 10 * Math.sin(t * 7 + i * 1.7) + (i % 3) * 5, w = 7;
      x.fillStyle = '#FF4B1F'; x.beginPath(); x.moveTo(fx - w, fy); x.quadraticCurveTo(fx - w, fy - h * 0.6, fx + Math.sin(t * 5 + i) * 3, fy - h); x.quadraticCurveTo(fx + w, fy - h * 0.5, fx + w, fy); x.fill();
      x.fillStyle = '#FFD36B'; x.beginPath(); x.moveTo(fx - w * 0.4, fy); x.quadraticCurveTo(fx - w * 0.4, fy - h * 0.3, fx, fy - h * 0.5); x.quadraticCurveTo(fx + w * 0.4, fy - h * 0.3, fx + w * 0.4, fy); x.fill();
    }
    // near ridge with pines (paper cut: lit left / dark right)
    const near = xx => ch * 0.7 - ch * 0.12 * Math.sin(xx / cw * 2.4 + 2.2) - ch * 0.02 * Math.sin(xx / 17);
    x.fillStyle = '#16233a'; x.beginPath(); x.moveTo(0, ch); for (let xx = 0; xx <= cw; xx += 8) x.lineTo(xx, near(xx)); x.lineTo(cw, ch); x.fill();
    x.strokeStyle = 'rgba(159,182,217,.4)'; x.beginPath(); for (let xx = 0; xx <= cw; xx += 8) xx ? x.lineTo(xx, near(xx)) : x.moveTo(xx, near(xx)); x.stroke();
    for (let i = 0; i < 16; i++) { const px = 10 + i * cw / 15.5, py = near(px) + 6, h = 30 + (i * 13 % 17), sw = Math.sin(t * 1.3 + i) * 1.5; if (px > cw * 0.36 && px < cw * 0.5) continue;
      x.fillStyle = '#1d3a31'; x.beginPath(); x.moveTo(px - 11, py); x.lineTo(px + sw, py - h); x.lineTo(px + 11, py); x.fill(); x.fillStyle = '#3f6a5a'; x.beginPath(); x.moveTo(px - 11, py); x.lineTo(px + sw, py - h); x.lineTo(px, py); x.fill(); }
    // the trail down + three lanterns walking it
    const trail = k => [cw * (0.4 - 0.32 * k) + Math.sin(k * 6) * cw * 0.05, ch * (0.7 + 0.12 * k)];
    x.strokeStyle = 'rgba(232,194,122,.55)'; x.lineWidth = 4; x.lineCap = 'round'; x.beginPath(); for (let k = 0; k <= 1.001; k += 0.05) { const [a, b] = trail(k); k ? x.lineTo(a, b) : x.moveTo(a, b); } x.stroke();
    for (let i = 0; i < 3; i++) { const k = ((t * 0.05 + i * 0.09) % 1), [a, b] = trail(k), bob = Math.abs(Math.sin(t * 9 + i)) * 1.5;
      x.globalCompositeOperation = 'lighter'; x.fillStyle = 'rgba(255,170,80,.25)'; x.beginPath(); x.arc(a + 4, b - 8, 10, 0, 7); x.fill(); x.globalCompositeOperation = 'source-over';
      x.fillStyle = '#8a6a4a'; x.fillRect(a - 3, b - 12 - bob, 6, 9); x.fillStyle = '#e6c9a0'; x.beginPath(); x.arc(a, b - 15 - bob, 2.8, 0, 7); x.fill(); x.fillStyle = '#FFF1C9'; x.beginPath(); x.arc(a + 5, b - 7 - bob, 2.4, 0, 7); x.fill(); }
    // the keeper on the near ridge, swinging the axe
    const kx = cw * 0.43, ky = near(kx) + 2, sw = Math.sin(t * 4) > 0.3 ? -1.4 : 0.9;
    x.save(); x.translate(kx, ky); x.scale(1.6, 1.6);
    x.fillStyle = '#0b0f1c'; x.beginPath(); x.moveTo(-6, 0); x.lineTo(-5, -18); x.lineTo(5, -18); x.lineTo(6, 0); x.fill();
    x.fillStyle = '#E8C27A'; x.fillRect(-5, -18, 10, 3); x.beginPath(); x.moveTo(-4, -17); x.quadraticCurveTo(-12, -16 + Math.sin(t * 6) * 2, -16, -12 + Math.sin(t * 6) * 2); x.lineTo(-14, -10); x.quadraticCurveTo(-10, -13, -4, -15); x.fill();
    x.fillStyle = '#e6c9a0'; x.beginPath(); x.arc(0, -22, 4.5, 0, 7); x.fill();
    x.fillStyle = '#c9a26a'; x.beginPath(); x.moveTo(-9, -23); x.lineTo(0, -31); x.lineTo(9, -23); x.closePath(); x.fill();
    x.save(); x.translate(4, -15); x.rotate(sw); x.strokeStyle = '#7a5a3a'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -13); x.stroke(); x.fillStyle = '#c7ccd6'; x.beginPath(); x.moveTo(0, -13); x.lineTo(6, -15); x.lineTo(6, -9); x.lineTo(0, -10); x.fill(); x.restore();
    x.restore();
    // fade the bottom of the scene into the page
    for (let i = 0; i < 8; i++) { x.fillStyle = `rgba(14,20,38,${(i + 1) / 8})`; x.fillRect(0, ch * (0.86 + i * 0.0175), cw, ch * 0.0175 + 1); }
    if (!U.bestDone) { U.bestDone = true; let best = null; try { best = localStorage.getItem('fireline.best'); } catch (e) {} $('bestT').textContent = best ? '最高分　' + best : ''; }
  };
  // ---------------------------------------------------------------- story (3 paper-cut panels, 1.2 s each, tap to skip)
  const STORY = ['乾了一整個夏天的松嶺，夜裡一道落雷。', '山頂起火，風從山上往下吹。', '山谷裡唯一的守火人拿起斧頭，三個村子的人還在山上；渡口的船會等到天亮。'];
  U.story = (done) => {
    U.show('story'); let i = 0, finished = false;
    const end = () => { if (finished) return; finished = true; clearTimeout(tm); $('story').onclick = null; done(); };
    const draw = () => {
      const c = $('storyC'), x = c.getContext('2d'); x.fillStyle = '#0E1426'; x.fillRect(0, 0, 660, 480);
      x.fillStyle = '#18223a'; x.beginPath(); x.moveTo(0, 380); x.lineTo(200, 200); x.lineTo(330, 260); x.lineTo(480, 140); x.lineTo(660, 300); x.lineTo(660, 480); x.lineTo(0, 480); x.fill();
      for (let k = 0; k < 14; k++) { const px = 20 + k * 48, py = 400 - Math.sin(k / 2) * 60; x.fillStyle = '#1F3A34'; x.beginPath(); x.moveTo(px - 18, py); x.lineTo(px, py - 60); x.lineTo(px + 18, py); x.fill(); }
      if (i === 0) { x.strokeStyle = '#eaf6ff'; x.lineWidth = 5; x.beginPath(); x.moveTo(470, 0); x.lineTo(440, 60); x.lineTo(470, 70); x.lineTo(430, 150); x.stroke(); }
      if (i >= 1) { x.fillStyle = '#FF4B1F'; for (let k = 0; k < 6 + i * 4; k++) { const px = 400 + (k % 8) * 26 - i * 30, py = 150 + Math.floor(k / 8) * 40 + (k % 3) * 8; x.beginPath(); x.moveTo(px - 10, py + 24); x.quadraticCurveTo(px, py - 20, px + 4, py - 30); x.quadraticCurveTo(px + 8, py, px + 10, py + 24); x.fill(); } }
      if (i === 2) { x.fillStyle = '#2d3a52'; x.fillRect(160, 330, 24, 40); x.fillStyle = '#c9a26a'; x.beginPath(); x.moveTo(146, 334); x.lineTo(172, 306); x.lineTo(198, 334); x.fill(); x.fillStyle = '#E8C27A'; x.fillRect(156, 336, 32, 7); x.strokeStyle = '#c7ccd6'; x.lineWidth = 5; x.beginPath(); x.moveTo(186, 340); x.lineTo(214, 310); x.stroke(); }
      $('storyP').textContent = STORY[i];
    };
    draw();
    // frames 1-2: 1.4 s; frame 3 carries the goal (the ferry waits till dawn): 2.6 s (suggestion 12)
    let tm = 0; const next = () => { tm = setTimeout(() => { i++; if (i >= 3) end(); else { draw(); next(); } }, i === 1 ? 2600 : 1400); };
    G.audio.play('bolt'); next();
    $('story').onclick = end;
  };
  // ---------------------------------------------------------------- segment title card (1 s)
  U.segCard = (seg) => { $('cardT').textContent = ['第一段', '第二段', '第三段'][seg] + '　' + SEG_NAMES[seg]; $('cardS').textContent = ''; $('card').classList.add('on'); clearTimeout(U.cardT); U.cardT = setTimeout(() => $('card').classList.remove('on'), 2100); };
  // ---------------------------------------------------------------- per frame HUD
  U.update = (world, now) => {
    if (!world) return;
    const me = world.keepers.find(k => k.pid === G.me) || world.keepers[0];
    // dolls: villagers of the current segment
    const vs = world.vill.filter(v => !v.hiker);
    const key = vs.map(v => v.st[0] + v.st[1]).join('');
    if (key !== U.lastDolls) {
      const el = $('dolls'); const old = U.lastDolls; U.lastDolls = key;
      el.textContent = '';
      vs.forEach((v, i) => { const d = document.createElement('div'); d.className = 'doll ' + (v.st === 'saved' ? 'saved' : v.st === 'lost' ? 'lost' : v.st === 'down' ? 'down' : v.st === 'home' ? '' : 'walk'); if (v.st === 'saved' && old && old.slice(i * 2, i * 2 + 2) !== 'sa') d.classList.add('pop'); d.innerHTML = '<i></i><b></b>'; el.appendChild(d); });
    }
    drawFlag(world, now); drawSky(world, now); drawTray(world, me, now); drawGoal(world);
  };
  // wind flag (must-fix 2 / art H): 64x56, a pennant that always has width (N/S included),
  // streamers = wind level, spread across the wind so they can be counted
  function drawFlag(world, now) {
    const x = U.flagCtx, w = world.wind, t = now / 1000; x.clearRect(0, 0, 64, 56);
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    const storming = world.seg === 2 && world.stormAt >= 0;
    const draw = (dir, lvl, alpha, shake) => {
      const [dx, dy] = dirs[dir], px = -dy, py = dx; // perpendicular
      const sh = shake ? Math.sin(t * 38) * 2.2 : 0;
      const ax = 32 - dx * 15, ay = 26 - dy * 13; // anchor upwind of the centre
      x.save(); x.globalAlpha = alpha;
      // pole: a short stake + ring knob (seen from above-front)
      x.strokeStyle = '#c9a26a'; x.lineWidth = 3; x.beginPath(); x.moveTo(ax, ay + 12); x.lineTo(ax, ay - 2); x.stroke();
      x.fillStyle = '#FFF1C9'; x.beginPath(); x.arc(ax, ay - 2, 2.6, 0, 7); x.fill();
      // pennant: a triangle 26 long, 16 wide, rippling
      const L = 26, Wd = 8, wob = Math.sin(t * 7) * 2 + sh;
      const tx = ax + dx * L + px * wob, ty = ay - 2 + dy * L + py * wob;
      x.fillStyle = storming && alpha === 1 ? '#e0401c' : '#c0532e';
      x.beginPath(); x.moveTo(ax + px * Wd, ay - 2 + py * Wd);
      x.quadraticCurveTo(ax + dx * L * 0.5 + px * (Wd * 0.6 + wob), ay - 2 + dy * L * 0.5 + py * (Wd * 0.6 + wob), tx, ty);
      x.quadraticCurveTo(ax + dx * L * 0.5 - px * (Wd * 0.6 - wob), ay - 2 + dy * L * 0.5 - py * (Wd * 0.6 - wob), ax - px * Wd, ay - 2 - py * Wd);
      x.closePath(); x.fill(); x.strokeStyle = '#2e1f14'; x.lineWidth = 1.2; x.stroke();
      // streamers: one per wind level, fanned across the wind, each a light ribbon 12 px past the tip
      x.strokeStyle = '#FFE9B0'; x.lineWidth = 2.4; x.lineCap = 'round';
      for (let i = 0; i < lvl; i++) {
        const o = (i - (lvl - 1) / 2) * 7, bx = ax + dx * L * 0.62 + px * o, by = ay - 2 + dy * L * 0.62 + py * o;
        const wv = Math.sin(t * 10 + i * 1.7) * 2.5 + sh;
        x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx + dx * 9 + px * wv, by + dy * 9 + py * wv, bx + dx * 17 + px * o * 0.25, by + dy * 17 + py * o * 0.25); x.stroke();
      }
      x.restore();
    };
    draw(w.dir, w.lvl, w.next ? 0.75 : 1, !!w.next && w.next.lvl >= 3);
    if (w.next) {
      draw(w.next.dir, w.next.lvl, 0.5, w.next.lvl >= 3);
      const warn = world.seg === 2 && w.next.lvl >= 3 ? CFG.stormWarn : CFG.windWarn;
      const left = Math.max(0, w.next.t - world.t), f = Math.min(1, left / warn);
      x.strokeStyle = '#4FC3E8'; x.lineWidth = 3; x.beginPath(); x.arc(32, 28, 26, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); x.stroke();
    }
  }
  // goal bar (should-fix 6): every villager of the night, saved gold, lost grey, a flag at the
  // win threshold, "還差 N" until it is reached
  function drawGoal(world) {
    const cv = $('goal'), d = Math.min(2, devicePixelRatio || 1), cw = cv.clientWidth || 260;
    if (cv.width !== Math.round(cw * d)) { cv.width = Math.round(cw * d); cv.height = Math.round(22 * d); }
    const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, cw, 22);
    const tot = world.total, need = world.need, sv = world.stats.saved, lo = world.stats.lost;
    const tw = Math.min(cw - 64, tot * 8), x0 = 2, s = tw / tot;
    x.fillStyle = 'rgba(14,20,38,.6)'; x.fillRect(x0 - 2, 3, tw + 4, 10);
    for (let i = 0; i < tot; i++) {
      x.fillStyle = i < sv ? '#E8C27A' : i >= tot - lo ? '#4a4f5c' : 'rgba(255,241,201,.18)';
      x.fillRect(x0 + i * s + 0.5, 5, Math.max(1, s - 1.5), 6);
    }
    const fx = x0 + need * s - 0.5;
    x.strokeStyle = '#FFF1C9'; x.lineWidth = 2; x.beginPath(); x.moveTo(fx, 1); x.lineTo(fx, 17); x.stroke();
    x.fillStyle = sv >= need ? '#FFD36B' : '#FF8A3A'; x.beginPath(); x.moveTo(fx, 1); x.lineTo(fx + 8, 4); x.lineTo(fx, 7); x.fill();
    x.font = '700 12px system-ui,sans-serif'; x.textBaseline = 'middle'; x.fillStyle = '#FFF1C9';
    x.fillText(sv >= need ? '已達標' : '還差 ' + (need - sv), x0 + tw + 8, 9);
  }
  function drawSky(world, now) {
    const x = U.skyCtx, t = now / 1000; x.clearRect(0, 0, 72, 48);
    x.strokeStyle = 'rgba(255,241,201,.35)'; x.lineWidth = 2; x.beginPath(); x.arc(36, 48, 30, Math.PI, 0); x.stroke();
    const f = world.phase === 'play' ? Math.min(1, world.segT / CFG.segLimit[world.seg]) : 0;
    const a = Math.PI + f * Math.PI; x.fillStyle = '#f3ecd0'; x.beginPath(); x.arc(36 + Math.cos(a) * 30, 48 + Math.sin(a) * 30, 6, 0, 7); x.fill(); x.fillStyle = '#0E1426'; x.beginPath(); x.arc(39 + Math.cos(a) * 30, 46 + Math.sin(a) * 30, 5, 0, 7); x.fill();
    const left = CFG.segLimit[world.seg] - world.segT, ring = world.phase === 'play' && left < CFG.bellT;
    const sw = ring ? Math.sin(t * (10 + 20 * (1 - left / CFG.bellT))) * 0.5 : 0;
    x.save(); x.translate(64, 40); x.rotate(sw); x.fillStyle = ring ? '#FFD36B' : '#c99a3a'; x.beginPath(); x.moveTo(-6, 4); x.quadraticCurveTo(-6, -8, 0, -9); x.quadraticCurveTo(6, -8, 6, 4); x.closePath(); x.fill(); x.fillRect(-7, 4, 14, 2); x.restore();
  }
  function drawTray(world, me, now) {
    if (!me) return;
    // tool slots
    const key = me.tools.map(s => s.k + s.n).join(',') + '|' + (G.input && (G.input.dragTool || (G.input.armed && G.input.armed.tool)));
    if (key !== U.slotKey) {
      U.slotKey = key;
      U.slots.forEach((el, i) => {
        const s = me.tools[i]; el.textContent = ''; el.classList.toggle('empty', !s || s.n <= 0); el.classList.toggle('hot', !!(s && G.input && (G.input.dragTool || (G.input.armed && G.input.armed.tool)) === s.k));
        el.dataset.tool = s ? s.k : '';
        if (!s) { const q = document.createElement('img'); q.src = iconURL('qaxe', 96); q.alt = ''; q.className = 'q'; el.appendChild(q); return; } // H2: carved empty slot
        const img = document.createElement('img'); img.src = iconURL(s.k, 96); img.alt = TOOL_INFO[s.k][0]; el.appendChild(img);
        const dots = document.createElement('div'); dots.className = 'dots'; const n = Math.min(s.n, 18); for (let k = 0; k < n; k++) dots.appendChild(document.createElement('i')); el.appendChild(dots);
      });
    }
    // avatar with the momentum ring
    const x = U.avCtx, t = now / 1000; x.clearRect(0, 0, 112, 112);
    const idx = world.keepers.indexOf(me);
    x.fillStyle = '#2d3a52'; x.beginPath(); x.arc(56, 56, 40, 0, 7); x.fill();
    x.fillStyle = '#e6c9a0'; x.beginPath(); x.arc(56, 62, 18, 0, 7); x.fill();
    x.fillStyle = '#c9a26a'; x.beginPath(); x.moveTo(26, 56); x.lineTo(56, 26); x.lineTo(86, 56); x.closePath(); x.fill();
    x.fillStyle = SCARF[idx % 4]; x.fillRect(38, 78, 36, 9);
    const m = Math.min(1, me.streak / 6);
    x.strokeStyle = `rgba(255,211,107,${0.25 + 0.75 * m})`; x.lineWidth = 7; x.beginPath(); x.arc(56, 56, 49, -Math.PI / 2, -Math.PI / 2 + Math.max(0.05, m) * Math.PI * 2); x.stroke();
    if (me.down) { x.fillStyle = 'rgba(255,75,31,.5)'; x.beginPath(); x.arc(56, 56, 40, 0, 7); x.fill(); }
    if (me.wetT > 0) { x.strokeStyle = '#4FC3E8'; x.lineWidth = 3; x.beginPath(); x.arc(56, 56, 42, 0, 7); x.stroke(); }
  }
  U.slotFlash = (i) => { const el = U.slots[i]; if (!el) return; el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); };
  // ---------------------------------------------------------------- camp
  U.camp = (world) => {
    const me = G.me, c = world.camp; if (!c) return;
    const offers = c.offers[me] || c.offers[world.pids[0]];
    const key = world.seg + ':' + offers.join(',') + ':' + c.picked[me];
    if (U.screen !== 'camp') { U.show('camp'); U.campKey = ''; }
    if (key !== U.campKey) {
      U.campKey = key;
      const el = $('cards'); el.textContent = '';
      offers.forEach((tool, i) => {
        const b = document.createElement('button'); b.className = 'tc paper btn' + (c.picked[me] === i ? ' pick' : ''); b.dataset.i = i;
        b.innerHTML = `<img alt="" src="${iconURL(tool, 128)}"><b>${TOOL_INFO[tool][0]}</b><span>${TOOL_INFO[tool][1]}</span>`;
        b.appendChild(miniDemo(tool));
        b.onclick = () => { if (world.camp && world.camp.picked[me] == null) { G.audio.play('click'); G.sendInput({ k: 'camp', pick: i }); b.classList.add('pick'); } };
        el.appendChild(b);
      });
      // this segment's losses (grey, with the cause icon) under the scene; the saved sit at the fire
      const pp = $('campPpl'); pp.textContent = '';
      const seg = world.seg, losses = world.stats.losses.filter(l => l.seg === seg && !l.hiker);
      for (const l of losses) pp.appendChild(doll(true, l.label));
    }
    const x = $('campT').getContext('2d'); x.clearRect(0, 0, 128, 128); const f = Math.max(0, c.t / CFG.campT);
    x.strokeStyle = 'rgba(255,241,201,.25)'; x.lineWidth = 12; x.beginPath(); x.arc(64, 64, 50, 0, 7); x.stroke();
    x.strokeStyle = '#FFD36B'; x.beginPath(); x.arc(64, 64, 50, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); x.stroke();
    drawCampScene(world);
  };
  // F1: a clearing lit by the campfire; the keeper(s) and this segment's saved villagers sit around it
  function drawCampScene(world) {
    const cv = $('campScene'), d = Math.min(2, devicePixelRatio || 1), cw = cv.clientWidth || 390, ch = cv.clientHeight || 480;
    if (cv.width !== Math.round(cw * d) || cv.height !== Math.round(ch * d)) { cv.width = Math.round(cw * d); cv.height = Math.round(ch * d); }
    const x = cv.getContext('2d'), t = performance.now() / 1000; x.setTransform(d, 0, 0, d, 0, 0);
    x.fillStyle = '#0c1120'; x.fillRect(0, 0, cw, ch);
    const fx = cw / 2, fy = ch * 0.62, fl = 0.9 + 0.1 * Math.sin(t * 9) + 0.05 * Math.sin(t * 23);
    // warm light pool (stacked ellipses)
    for (let i = 6; i >= 1; i--) { x.fillStyle = `rgba(255,${120 + i * 10},60,${0.07 * fl})`; x.beginPath(); x.ellipse(fx, fy, cw * 0.09 * i, ch * 0.05 * i, 0, 0, 7); x.fill(); }
    // ground
    x.fillStyle = '#3b3326'; x.beginPath(); x.ellipse(fx, fy + 10, cw * 0.46, ch * 0.14, 0, 0, 7); x.fill();
    // ring of trees (lit on the side facing the fire)
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + 0.2, tx = fx + Math.cos(a) * cw * 0.5, ty = fy - ch * 0.08 + Math.sin(a) * ch * 0.22 - ch * 0.08, h = 70 + (i * 23 % 30); if (ty > fy + 10) continue;
      x.fillStyle = '#132a24'; x.beginPath(); x.moveTo(tx - 22, ty); x.lineTo(tx, ty - h); x.lineTo(tx + 22, ty); x.fill(); x.fillStyle = 'rgba(255,150,70,.22)'; x.beginPath(); x.moveTo(tx, ty - h); x.lineTo(tx + (tx < fx ? 22 : -22), ty); x.lineTo(tx, ty); x.fill(); }
    // seated figures around the fire: keepers then saved villagers of this segment
    const saved = world.vill.filter(v => v.seg === world.seg && v.st === 'saved' && !v.hiker).length, nk = world.keepers.length, n = nk + saved;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1.05 + 0.9 * (i + 0.5) / n), r = Math.min(cw * 0.36, 60 + n * 7), px = fx + Math.cos(a) * r, py = fy + Math.sin(a) * r * 0.35 + 6;
      x.fillStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.ellipse(px, py + 2, 9, 3, 0, 0, 7); x.fill();
      if (i < nk) { const sc = SCARF[i % 4]; x.fillStyle = '#2d3a52'; x.fillRect(px - 6, py - 14, 12, 14); x.fillStyle = sc; x.fillRect(px - 6, py - 15, 12, 3); x.fillStyle = '#e6c9a0'; x.beginPath(); x.arc(px, py - 19, 4.5, 0, 7); x.fill(); x.fillStyle = '#c9a26a'; x.beginPath(); x.moveTo(px - 9, py - 20); x.lineTo(px, py - 28); x.lineTo(px + 9, py - 20); x.fill(); }
      else { x.fillStyle = '#E8C27A'; x.fillRect(px - 4, py - 10, 8, 10); x.fillStyle = '#e6c9a0'; x.beginPath(); x.arc(px, py - 13, 3.5, 0, 7); x.fill(); x.fillStyle = '#FFF1C9'; x.beginPath(); x.arc(px + 7, py - 2, 2, 0, 7); x.fill(); }
      x.fillStyle = `rgba(255,170,80,${0.25 * fl})`; x.fillRect(px - 6, py - 14, 5, 12);
    }
    // the fire
    x.fillStyle = '#4a3322'; x.fillRect(fx - 26, fy - 2, 52, 7);
    for (let i = 0; i < 5; i++) { const h = (40 + Math.sin(t * 7 + i * 1.7) * 9) * (i === 2 ? 1.3 : 1), w = 10, ox = -20 + i * 10; x.fillStyle = i % 2 ? '#FF4B1F' : '#ff8a2a'; x.beginPath(); x.moveTo(fx + ox - w, fy); x.quadraticCurveTo(fx + ox - 3, fy - h * 0.6, fx + ox + Math.sin(t * 5 + i) * 4, fy - h); x.quadraticCurveTo(fx + ox + 4, fy - h * 0.5, fx + ox + w, fy); x.fill(); }
    x.fillStyle = '#FFD36B'; x.beginPath(); x.ellipse(fx, fy - 8, 13, 8, 0, 0, 7); x.fill();
    for (let i = 0; i < 6; i++) { const ph = (t * 0.6 + i / 6) % 1; x.fillStyle = `rgba(255,211,107,${1 - ph})`; x.fillRect(fx + Math.sin(i * 2 + t) * 14 * ph, fy - 30 - ph * 90, 2, 2); }
    // fade into the card area
    for (let i = 0; i < 8; i++) { x.fillStyle = `rgba(12,17,32,${(i + 1) / 8})`; x.fillRect(0, ch * (0.84 + i * 0.02), cw, ch * 0.02 + 1); }
  }
  function doll(lost, label) { const d = document.createElement('div'); d.className = 'pp' + (lost ? ' lost' : ''); d.innerHTML = '<i></i><b></b>'; if (lost && label) { const im = document.createElement('img'); im.src = iconURL(label, 48); im.alt = LABEL[label] || ''; d.appendChild(im); } return d; }
  // ---------------------------------------------------------------- results
  U.results = (world) => {
    const r = world.result; if (!r) return;
    U.show('res'); $('res').classList.toggle('lose', !r.win);
    $('resH').textContent = r.win ? '黎明' : '山谷失守';
    U.resOffer(false);
    $('resSub').textContent = r.win ? `救出 ${r.saved}／共 ${r.total} 人` : `救出 ${r.saved}／需要 ${r.need}　還差 ${Math.max(0, r.need - r.saved)} 人`;
    // G3: big stars pop one by one (easeOutBack, 0.25 s apart), a bell each
    const st = $('resStars'); st.textContent = ''; clearTimeout(U.starT);
    for (let i = 0; i < 3; i++) { const e = document.createElement('i'); e.textContent = '★'; if (i >= r.stars) e.className = 'off'; st.appendChild(e); }
    [...st.children].forEach((e, i) => { U.starT = setTimeout(() => { e.classList.add('on'); if (i < r.stars) G.audio.play('star', i); }, 500 + i * 250); });
    const segs = $('resSegs'); segs.textContent = '';
    for (let s = 0; s < 3; s++) {
      const ss = world.segStats[s]; if (!ss.n && s > world.seg) continue;
      const row = document.createElement('div'); row.className = 'segrow';
      const cv = document.createElement('canvas'); cv.width = 220; cv.height = 300; drawReplay(cv, world, s); row.appendChild(cv);
      const ppl = document.createElement('div'); ppl.className = 'ppl';
      for (let k = 0; k < ss.saved; k++) ppl.appendChild(doll(false));
      const losses = world.stats.losses.filter(l => l.seg === s && !l.hiker);
      for (const l of losses) ppl.appendChild(doll(true, l.label));
      for (let k = ss.saved + losses.length; k < ss.n; k++) ppl.appendChild(doll(true, null));
      row.appendChild(ppl); segs.appendChild(row);
    }
    // v1.2 11.2: the hikers get their own row (not counted in 救出 X／需要 Y)
    const hkLost = world.vill.filter(v => v.hiker && v.st === 'lost').length;
    if (r.hikers || hkLost) {
      const row = document.createElement('div'); row.className = 'hrow'; row.innerHTML = '<span style="opacity:.8">登山客</span>';
      for (let k = 0; k < (r.hikers || 0); k++) { const d = doll(false); d.classList.add('hk'); row.appendChild(d); }
      for (let k = 0; k < hkLost; k++) row.appendChild(doll(true, null));
      segs.appendChild(row);
    }
    let best = 0; try { best = +(localStorage.getItem('fireline.best') || 0); if (r.score > best) { localStorage.setItem('fireline.best', String(r.score)); } } catch (e) { best = null; }
    const nums = [['分數', r.score], ['救出', r.saved + '／需要 ' + r.need], ['最長連砍', r.maxStreak], ['封口', r.seals]];
    if (r.hikers) nums.push(['登山客', r.hikers]);
    if (best != null) nums.push(['最高分', Math.max(best, r.score)]);
    nums.push(['地圖碼', world.seed]);
    $('resNums').innerHTML = nums.map(([k, v]) => `<div><span>${k}</span>　${v}</div>`).join('');
    $('resPl').textContent = '';
    if (world.players > 1 && r.perPlayer) {
      $('resPl').innerHTML = r.perPlayer.map((p, i) => `<div style="color:${SCARF[i % 4]}">● ${escapeHtml((G.names && G.names[p.pid]) || '守火人 ' + (i + 1))}${p.pid === G.me ? '（你）' : ''}　救出 ${p.saved ?? 0}　封口 ${p.seals}　連砍 ${p.maxStreak}</div>`).join('');
    }
    const ag = $('again'); ag.disabled = true; U.resAt = performance.now(); setTimeout(() => { ag.disabled = false; }, 500);
  };
  const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function drawReplay(cv, world, seg) {
    const x = cv.getContext('2d'), cs = 20, rh = 17.4; x.fillStyle = '#0E1426'; x.fillRect(0, 0, cv.width, cv.height);
    let m = null; try { m = genSegment(world.seed, seg, world.players); } catch (e) { return; }
    const end = world.segEnd[seg] ? unpackSegEnd(world.segEnd[seg]) : null;
    // G2: the game's own palette and shapes (charcoal burns, earth lines, blue water, pines as triangles)
    const col = { [T.GRASS]: '#647845', [T.BRUSH]: '#58703f', [T.PINE]: '#36574a', [T.BROAD]: '#3d6452', [T.ROCK]: '#6a7080', [T.WATER]: '#2a6587', [T.RIVER]: '#235a7a', [T.HOUSE]: '#625240', [T.BRIDGE]: '#7a5a3a', [T.ROAD]: '#83705a', [T.SAND]: '#b49d6c', [T.WELL]: '#647845', [T.SHED]: '#647845' };
    const oy = 2;
    for (let c = 0; c < N; c++) {
      const px = (c % W) * cs, py = oy + ((c / W) | 0) * rh; let k = m.g.orig[c]; let fill = col[k] || '#333';
      const s = end ? end[c] : 0;
      if (s === 1) fill = '#2A2420'; else if (s === 2) fill = '#b8925a'; else if (s === 3) fill = '#6a4a2c';
      x.fillStyle = fill; x.fillRect(px, py, cs, rh); x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(px + cs - 0.6, py, 0.6, rh); x.fillRect(px, py + rh - 0.6, cs, 0.6);
      if (s === 1) { x.fillStyle = 'rgba(150,140,130,.35)'; x.fillRect(px + 5, py + 6, 3, 2); x.fillRect(px + 12, py + 11, 2, 2); }
      else if (!s && (k === T.PINE || k === T.BROAD)) { x.fillStyle = k === T.PINE ? '#24453a' : '#2d5141'; x.beginPath(); if (k === T.PINE) { x.moveTo(px + 4, py + rh - 2); x.lineTo(px + cs / 2, py + 1); x.lineTo(px + cs - 4, py + rh - 2); } else x.arc(px + cs / 2, py + rh / 2, 6, 0, 7); x.fill(); }
      else if (!s && k === T.HOUSE) { x.fillStyle = '#3a2b22'; x.beginPath(); x.moveTo(px + 3, py + 9); x.lineTo(px + cs / 2, py + 2); x.lineTo(px + cs - 3, py + 9); x.fill(); x.fillStyle = '#5b4636'; x.fillRect(px + 5, py + 9, cs - 10, 7); }
    }
    for (const l of world.stats.losses) if (l.seg === seg && !l.hiker) { const c = l.at >= 0 ? l.at : l.c; const px = (c % W) * cs + cs / 2, py = oy + ((c / W) | 0) * rh + rh / 2; x.fillStyle = '#0c060a'; x.beginPath(); x.arc(px, py, 7, 0, 7); x.fill(); x.fillStyle = '#FF3D7F'; x.beginPath(); x.arc(px, py, 5.5, 0, 7); x.fill(); x.fillStyle = 'rgba(12,6,10,.8)'; x.fillRect(px + 2, py - 20, 20, 20); x.drawImage(icon(l.label || 'gap', 48), px + 3, py - 19, 18, 18); }
  }
  // ---------------------------------------------------------------- pause / countdown
  U.countdown = (n) => { const el = $('count'); if (n <= 0) { el.classList.remove('on'); return; } el.classList.add('on'); $('countN').textContent = String(n); };
  return U;
}
