import { clamp, lerp } from './config.js';
import { R } from './rules.js';
import { Sim } from './sim.js';
import { base, ARENA, TOP, TRIP, COLS, VENT, RIB, mid } from './land.js';
import { View } from './view/view.js';
import { Fx } from './view/fx.js';
import { Snd } from './snd.js';
import { Sharp } from './sharp.js';
import { beatOf } from './view/hands.js';

const $ = id => document.getElementById(id), KEY = 'living-mountain-call', VER = '喚山 第 2 版修正 1', sim = new Sim(), cv = $('c');
function make() { try { return new View(cv, sim); } catch (e) { $('fail').hidden = false; $('go').hidden = true; throw e; } } // 瀏覽器開不了 3D 時，直接說清楚
const Q = new URLSearchParams(location.search), view = make(), fx = new Fx(view.scene), snd = new Snd(), rnd = () => Math.random() - .5;
const set = { sens: 1, fov: 78, vol: .8, motion: true, shake: 1 }; let best = null, best1 = null, runs = 0, jumped = false; // 第 2 版的路長很多，最快紀錄和第 1 版分開記
 try { const q = JSON.parse(localStorage.getItem(KEY) || '{}'); Object.assign(set, q.set); best = q.best2 || null; best1 = q.best || null; runs = q.runs2 || 0; } catch { }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ set, best: best1, best2: best, runs2: runs })); } catch { } };
const inp = { mx: 0, my: 0, yaw: 0, pitch: -.05, jump: false, call: false, rise: false, act: false }, keys = {}, btn = {}; let state = 'start', acc = 0, last = 0, manual = false, whyT = 0, lockOK = true, exitT = 0, lockT = 0;
const sharp = new Sharp(); function size() { view.size(innerWidth, innerHeight, Math.max(.6, Math.min(devicePixelRatio || 1, 2) * sharp.k)); } addEventListener('resize', size); size();

/* ---------- 輸入 ---------- */
const MAP = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', Space: 'j', KeyE: 'e', KeyF: 'f', KeyR: 'r0', KeyQ: 'q' };
addEventListener('keydown', e => { if (state !== 'play') return; if (e.code === 'KeyR' && !e.repeat) { sim.me.back(); return; } if (MAP[e.code]) keys[MAP[e.code]] = 1; else if (e.code === 'Escape' && !document.pointerLockElement) { pause(); return; } else return; e.preventDefault(); });
addEventListener('keyup', e => { if (MAP[e.code]) keys[MAP[e.code]] = 0; });
cv.addEventListener('mousedown', e => { if (state !== 'play') return; if (lockOK && !document.pointerLockElement) lock(); if (e.button === 2) btn.r = 1; else if (e.button === 0) btn.l = 1; e.preventDefault(); });
addEventListener('mouseup', e => { if (e.button === 2) btn.r = 0; else if (e.button === 0) btn.l = 0; }); addEventListener('contextmenu', e => e.preventDefault());
// 有些地方不准鎖住滑鼠：游標走過整個視窗就剛好轉完一圈，停著不動就一定不會轉
const at = { x: null, y: null };
addEventListener('mousemove', e => { const px = at.x === null ? 0 : e.clientX - at.x, py = at.y === null ? 0 : e.clientY - at.y, held = !!document.pointerLockElement; at.x = e.clientX; at.y = e.clientY; if (state !== 'play' || (lockOK && !held)) return; const k = .0021 * set.sens; inp.yaw += held ? clamp(e.movementX, -250, 250) * k : px * Math.max(k, 6.4 / innerWidth); inp.pitch = clamp(inp.pitch - (held ? clamp(e.movementY, -250, 250) * k : py * Math.max(k, 3.2 / innerHeight)), -1.5, 1.5); });
function read() { inp.mx = (keys.r || 0) - (keys.l || 0); inp.my = (keys.u || 0) - (keys.d || 0); inp.jump = !!keys.j; inp.act = !!keys.e; inp.call = !!(btn.l || keys.q); inp.rise = !!(btn.r || keys.f); }
function lock() { try { if (!cv.requestPointerLock) { lockOK = false; return; } cv.requestPointerLock()?.catch?.(refused); } catch { lockOK = false; } }
function refused() { if (document.pointerLockElement) return; clearTimeout(lockT); if (performance.now() - exitT < 1600) lockT = setTimeout(() => { if (state === 'play' && !document.pointerLockElement) lock(); }, 1350); else lockOK = false; }
const drop = () => { for (const k in keys) keys[k] = 0; btn.l = btn.r = 0; }; document.addEventListener('pointerlockerror', refused);
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) { exitT = performance.now(); if (state === 'play') pause(); } else lockOK = true; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'play') pause(); snd.on && snd.A.suspend(); } else if (state !== 'pause') snd.on && snd.A.resume(); }); addEventListener('blur', () => { drop(); if (state === 'play') pause(); });

/* ---------- 開始、暫停、結束 ---------- */
function play() { state = 'play'; $('start').hidden = $('pause').hidden = true; $('hud').hidden = false; cv.focus(); snd.start(); snd.setVol(set.vol); lock(); sim.me.ch = null; }
function pause() { if (state !== 'play') return; state = 'pause'; $('pause').hidden = false; $('hud').hidden = true; $('fps').textContent = '幀率：' + rate(); drop(); sim.me.ch = null; if (document.pointerLockElement) document.exitPointerLock(); snd.on && snd.A.suspend(); }
// 從某一段開始：暫停選單用。前面該叫醒的石柱先叫醒，這樣往回走也走得通
function from(i) { restart(); if (!i) return; const q = TRIP[i], m = sim.me; jumped = true; m.x = q.x; m.z = q.z; m.y = L.y(q.x, q.z) + .1; m.safe = [q.x, q.z]; inp.yaw = q.yaw || 0; for (const k of ['walk', 'rise', 'call', 'gap', 'dive']) did.add(k); view.snap(); }
function restart() { jumped = false; marks.length = 0; did.clear(); $('why').textContent = ''; whyT = 0; sim.reset(); inp.yaw = 0; inp.pitch = -.05; view.snap(); ended = false; }
const clock = t => `${Math.floor(t / 60)} 分 ${String(Math.floor(t % 60)).padStart(2, '0')} 秒`; let ended = false;
function finish() { ended = true; runs++; const t = sim.doneT, rec = !jumped && (best === null || t < best), S = sim.stats; if (rec) best = t; save(); state = 'end'; $('end').hidden = false; $('hud').hidden = true; drop(); if (document.pointerLockElement) document.exitPointerLock(); $('score').innerHTML = `<dt>這次</dt><dd>${clock(t)}</dd>${best === null ? '' : `<dt>最快</dt><dd>${clock(best)}${rec && runs > 1 ? '（新紀錄）' : ''}</dd>`}<dt>叫山</dt><dd>${S.call + S.rise + S.smash} 次</dd><dt>被病魔打到</dt><dd>${S.hit} 次</dd>`; $('copy').textContent = '複製這次的紀錄'; }
$('copy').onclick = async () => { const S = sim.stats, t = `${VER}｜${clock(sim.doneT)}${jumped ? '（中途開始）' : ''}｜${marks.map(q => q.n + ' ' + clock(q.t)).join('、')}｜叫遠處 ${S.call}｜拋自己 ${S.rise}｜往下拍 ${S.smash}｜打中病魔 ${S.hits}｜被打到 ${S.hit}｜幀率 ${rate()}`; try { await navigator.clipboard.writeText(t); $('copy').textContent = '複製好了'; } catch { $('copy').textContent = '複製不了，請截圖'; } };
TRIP.forEach((q, i) => { const b = document.createElement('button'); b.className = 'quiet'; b.textContent = q.n; b.onclick = () => { from(i); play(); }; $('trip').append(b); });
$('go').onclick = play; $('resume').onclick = play; $('again').onclick = () => { restart(); play(); }; $('more').onclick = () => { $('end').hidden = true; restart(); play(); }; $('stay').onclick = () => { $('end').hidden = true; play(); };
for (const k of ['sens', 'fov', 'vol', 'shake']) { $(k).value = set[k]; $(k).oninput = e => { set[k] = +e.target.value; apply(); save(); }; } $('motion').checked = set.motion; $('motion').onchange = e => { set.motion = e.target.checked; apply(); save(); };
function apply() { view.fov = set.fov; view.motion = set.motion ? 1 : 0; view.shake = set.shake; snd.setVol(set.vol); $('shakeV').textContent = Math.round(set.shake * 100) + '%'; $('shake').disabled = !set.motion; } apply();
if (matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches) { $('nomouse').hidden = false; $('go').hidden = true; }

/* ---------- 事件 → 聲音、碎石、灰塵、鏡頭、字 ---------- */
const L = sim.land, near = (x, z) => Math.hypot(x - sim.me.x, z - sim.me.z);
// 石頭從隆起的地方往外噴：n 塊，r 多寬，v 多快
function chunks(x, z, n, r, v, dark = 0) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, q = Math.sqrt(Math.random()) * r, X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q, big = Math.random() ** 3, o = .4 + q / r; fx.add(X, L.y(X, Z) + .1, Z, Math.cos(a) * v * .45 * o + rnd(), v * (.45 + Math.random() * .75) * (1.1 - q / r * .6), Math.sin(a) * v * .45 * o + rnd(), .05 + big * .42, 1 + Math.random() * 1.1, 1.4, dark ? .02 + Math.random() * .03 : .24 + Math.random() * .3, .25); } }
function smoke(x, z, n, r, k) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, q = r * (.3 + Math.random() * .7), X = x + Math.cos(a) * q, Z = z + Math.sin(a) * q; fx.puff(X, L.y(X, Z) + .4, Z, Math.cos(a) * 3.4 * k, .8 + Math.random() * 1.6, Math.sin(a) * 3.4 * k, 1.1 + Math.random() * 1.3, 1.2 + Math.random() * 1.3, .5); } }
const splash = (x, z, n, r, v) => chunks(x, z, n, r, v, 1);
function events() {
  const m = sim.me; for (const e of sim.events) {
    snd.play(e, m); const d = e.x === undefined ? 0 : near(e.x, e.z), k = clamp(1.15 - d / 34, .08, 1);
    if (e.type === 'rise') { did.add('rise'); if (e.up > .4) { did.add('heave'); view.hit(.75); smoke(e.x, e.z, 14, 4, 2); } view.hit(.35 + .3 * e.k); chunks(e.x, e.z, 34 + 40 * e.k, 3.4, 6 + 5 * e.k); smoke(e.x, e.z, 12, 3.6, 1); if (e.wet) { splash(e.x, e.z, 26, 2.6, 6); why('踩在黑水上，山聽不清楚'); } }
    else if (e.type === 'call') { did.add('call'); view.hit(.28); view.dip(1.6); chunks(e.x, e.z, 10, 1.4, 3); }
    else if (e.type === 'burst') { view.hit((.4 + .4 * e.k) * k); chunks(e.x, e.z, 50 + 60 * e.k, e.r * .75, 8 + 6 * e.k); smoke(e.x, e.z, 16, e.r * .8, 1.2); }
    else if (e.type === 'stuck') { splash(e.x, e.z, 46, 2.6, 7); view.hit(.18 * k); if (!did.has('stuck')) { did.add('stuck'); why('黑水把浪擋掉了一段。再叫一次，或按久一點'); } }
    else if (e.type === 'dive') did.add('dive');
    else if (e.type === 'smash') { did.add('smash'); view.hit(.6 + .4 * Math.min(1, e.k)); view.dip(5 + 4 * e.k); chunks(e.x, e.z, 110, 5, 7 + 6 * e.k); smoke(e.x, e.z, 26, 4, 2.2); }
    else if (e.type === 'land') { view.dip(clamp(e.v * .22, 0, 4.6)); if (e.fall > 3) { chunks(m.x, m.z, 12, 1, 2.5); smoke(m.x, m.z, 5, .8, .7); view.hit(.12); } }
    else if (e.type === 'knock') { view.hit(.85); splash(m.x, m.z, 20, 1, 5); }
    else if (e.type === 'splat') { splash(e.x, e.z, 26, 1.6, 5); view.hit(.15 * k); }
    else if (e.type === 'back') { why('山把你接回來了'); view.snap(); }
    else if (e.type === 'stir') { splash(e.x, e.z, 50, 4, 8); view.hit(.3); why('它動了一下。再叫一次'); }
    else if (e.type === 'stand') { did.add('stand'); view.hit(.8 * Math.max(.5, k)); splash(e.x, e.z, 120, e.r, 10); smoke(e.x, e.z, 18, e.r, 2); }
    else if (e.type === 'vent') { did.add('vent'); view.hit(1); splash(e.x, e.z, 200, VENT.r, 17); smoke(e.x, e.z, 26, VENT.r, 2.4); why('山吐氣了'); }
    else if (e.type === 'gust') { did.add('gust'); view.dip(3); view.hit(.25); }
    else if (e.type === 'lift') { why('山要送你上去，站穩'); view.hit(.5); }
    else if (e.type === 'lifted') view.hit(.45);
    else if (e.type === 'home') { did.add('home'); view.hit(.5); setTimeout(function go() { if (!sim.home || ended) return; if (state === 'play' && sim.home > 7) finish(); else setTimeout(go, 300); }, 7000); }
    else if (e.type === 'demon') {
      if (e.k === 'slam') { view.hit(.6 * k); splash(e.x, e.z, 70, 4, 8); smoke(e.x, e.z, 10, 4, 2); if (!did.has('slam')) { did.add('slam'); why('黑浪來了，跳起來'); } }
      else if (e.k === 'wake') view.hit(.3); else if (e.k === 'spout' || e.k === 'burst') { view.hit(.5 * k); splash(e.x, e.z, 90, 2.4, 14); }
      else if (e.k === 'reel') splash(e.x, e.z, 40, 2.4, 8); else if (e.k === 'guard') { splash(e.x, e.z, 60, 3, 10); why('牠用黑水擋住了。等牠出手再打，或從空中拍下去'); }
      else if (e.k === 'thrown') { splash(e.x, e.z, 110, 3, 12); view.hit(.6 * k); } else if (e.k === 'fall') { view.hit(.6 * k); chunks(e.x, e.z, 50, 4, 7); smoke(e.x, e.z, 14, 4, 1.6); }
      else if (e.k === 'pulled') { did.add('pull'); view.hit(.6); splash(e.x, e.z, 120, 3, 10); why(e.left === 2 ? '拔掉一條。山聽得更清楚了' : '再一條'); } else if (e.k === 'gone') { did.add('pull'); view.hit(.8); splash(e.x, e.z, 260, 4, 14); why('病根都拔掉了'); } else if (e.k === 'up') why('牠翻回來了');
    }
  } sim.events.length = 0;
}
// 浪往前跑時，沿路噴石頭；山托高時，邊緣掉石頭
let trail = 0; function along(dt) { trail += dt; if (trail < .016) return; trail = 0; for (const w of sim.waves) { chunks(w.x, w.z, 3, 1.6, 6); if (Math.random() < .3) smoke(w.x, w.z, 1, 1.6, .6); if (w.cut !== undefined && w.cut > .5) splash(w.x, w.z, 8, 2, 7); } const F = L.lift; if (sim.liftSt === 1 && F.h > .2) for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28, r = F.r * 1.02; fx.add(F.x + Math.cos(a) * r, base(F.x, F.z) + F.h - Math.random() * 2, F.z + Math.sin(a) * r, Math.cos(a) * 1.5, -1, Math.sin(a) * 1.5, .08 + Math.random() ** 3 * .5, 2, 1, .24 + Math.random() * .25, .2); } if (sim.liftSt === 1) view.hit(.24); }
// 石柱站起來時，柱身一路掉石頭；吐氣孔一直往上冒灰和碎石
let blow = 0; function alive(dt) {
  for (const c of L.cols) if (c.on && c.h < c.up) { view.hit(.42 * clamp(1.3 - near(c.x, c.z) / 60, .3, 1)); for (let i = 0; i < 4; i++) { const a = Math.random() * 6.28, r = c.r * 1.08; fx.add(c.x + Math.cos(a) * r, c.y + c.h * (.5 + Math.random() * .5), c.z + Math.sin(a) * r, Math.cos(a) * 2, -1, Math.sin(a) * 2, .08 + Math.random() ** 3 * .6, 1.8, 1.1, Math.random() < .5 ? .03 : .26 + Math.random() * .2, .2); } }
  const V = L.vent, d = near(V.x, V.z); if (V.on && d < 75 && (blow += dt) > .03) { blow = 0; const y0 = L.y(V.x, V.z); for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * V.r * .9, y = y0 + Math.random() * (V.top - y0); fx.add(V.x + Math.cos(a) * r, y, V.z + Math.sin(a) * r, -Math.sin(a) * 2, 17 + Math.random() * 8, Math.cos(a) * 2, .03 + Math.random() ** 3 * .16, 1.1, .25, .3 + Math.random() * .3, .3); fx.puff(V.x + Math.cos(a) * r, y, V.z + Math.sin(a) * r, 0, 15 + Math.random() * 8, 0, 1.6 + Math.random() * 1.6, 1.1, .34); } }
}
const marks = []; function mark() { if (!marks.length || sim.t < marks[marks.length - 1].t) { marks.length = 0; marks.push({ n: TRIP[0].n, t: 0, i: 0 }); } const q = marks[marks.length - 1], N = TRIP[q.i + 1]; if (N && sim.me.ground && sim.me.z < N.z + 3) marks.push({ n: N.n, t: sim.t, i: q.i + 1 }); }
function why(t) { $('why').textContent = t; whyT = 2.8; }
let stepN = 0; const did = new Set();
function hud(dt) {
  const m = sim.me, D = sim.demon; $('dot').className = m.aim?.col ? 'ok' : m.aim?.wet ? 'wet' : ''; const c = m.pull || (m.ch ? clamp((m.cht - .16) / (R.charge - .16), 0, 1) : 0), on = m.pull > 0 || m.ch && m.cht > .12; $('ring').classList.toggle('on', !!on); $('ring').lastElementChild.setAttribute('stroke-dasharray', `${(c * 100).toFixed(1)} 100`);
  if (whyT > 0 && (whyT -= dt) <= 0) $('why').textContent = ''; if (m.ground) { const n = Math.floor(m.stride / 1.9); if (n !== stepN) { stepN = n; snd.play({ type: 'step', i: n & 1, v: Math.hypot(m.vx, m.vz) / R.walk, wet: L.wet.at(m.x, m.z) > .5 }, m); } } mark(); hint();
}
// 一次教一件事：做過就不再出現
function hint() {
  const m = sim.me, D = sim.demon, air = !m.ground && m.y - L.y(m.x, m.z) > 3.5; let h = ''; if (m.stride > 5) did.add('walk'); if (m.z < 14) did.add('gap');
  if (sim.home) h = ''; else if (sim.canPull && !did.has('done')) h = '<kbd>E</kbd>按住，把病根拔出來'; else if (sim.atTop) h = '<kbd>E</kbd>把心石放上去'; else if (sim.calm) h = sim.calm > 4 && sim.liftSt === 0 && m.z > TOP.z + 15 ? '走到中間站好' : m.z < TOP.z + 14 && m.ground && sim.calm ? '走到石座前' : '';
  else if (D.open) h = '病根露出來了，快過去'; else if (!did.has('walk')) h = '<kbd>W A S D</kbd>跑'; else if (!did.has('rise')) h = m.z < 46 ? '<kbd>右鍵</kbd>按住再放，山把你拋上去' : ''; else if (!did.has('call') && m.z < 32 && m.z > 24 && m.ground) h = '<kbd>左鍵</kbd>按住再放，叫準星那裡的山隆起'; else if (!did.has('gap') && m.z < 32 && m.z > 23 && m.ground) h = '跑起來，按住<kbd>右鍵</kbd>再放，飛過裂谷'; else if (m.z < 16 && m.z > 7 && m.ground && L.wet.at(m.x, m.z - 3) > .4) h = '山在黑水底下聽不見。<kbd>左鍵</kbd>按久一點，把它沖掉';
  else if (m.z < 7 && air && !did.has('dive')) h = '人在空中時按<kbd>左鍵</kbd>，往下拍';
  else if (m.ground && m.z < -20 && m.z > -96) { const c = L.cols.find(c => !c.on && c.i !== 2 && m.y > c.y + 4 && near(c.x, c.z) < 34); if (c && !did.has('stand')) h = '下面有根石柱沉在黑水裡。準星對著它，<kbd>左鍵</kbd>叫它站起來'; }
  else if (m.z < -110 && m.z > -140 && !L.vent.on && near(VENT.x, VENT.z) < 15) h = m.ground ? '底下有風，被黑水堵住了。<kbd>右鍵</kbd>飛起來，再往下拍' : '<kbd>左鍵</kbd>往下拍';
  else if (L.vent.on && m.ground && near(VENT.x, VENT.z) < 20 && m.z > -141 && !did.has('gust')) h = '走進風裡';
  else if (m.z < RIB.a + 2 && m.z > RIB.a - 34 && m.ground && !did.has('heave')) h = '牠在呼吸。地面往上抬、岩脈亮起來的時候，放開<kbd>右鍵</kbd>';
  if ($('hint').dataset.h !== h) { $('hint').dataset.h = h; $('hint').innerHTML = h; }
}

/* ---------- 主迴圈 ---------- */
function step(i) { view.snap(); sim.step(i); } function steps(n, f) { for (let i = 0; i < n; i++) step(f ? f() || inp : inp); }
let b0 = 0; function frame(dt, al, i = inp) {
  const D = sim.demon, m = sim.me, dd = near(D.x, D.z); if (view.beat < b0) { const k = sim.home ? 1 : m.ch ? .35 : .1; snd.on && snd.heart(k); } b0 = view.beat; let wv = 0; for (const w of sim.waves) wv = Math.max(wv, clamp(1.2 - near(w.x, w.z) / 40, .1, 1)); if (dt) { along(dt); if (state === 'play' || manual) alive(dt); }
  snd.update(dt, m, { wave: wv, demon: ['sleep', 'gone'].includes(D.st) ? 0 : clamp(1.2 - dd / 26, 0, 1), near: L.b.reduce((a, q) => Math.max(a, Math.min(1, q.amp / 5) * clamp(1 - near(q.x, q.z) / 30, 0, 1)), 0), lift: sim.liftSt === 1 ? .9 : 0, waves: sim.waves, cols: L.cols.filter(c => c.on && c.h < c.up), vent: L.vent.open * clamp(1.1 - near(VENT.x, VENT.z) / 45, 0, 1) }); fx.update(dt, 1.4); view.render(dt, al, i.yaw, i.pitch);
}
const stat = { n: 0, last: [] }; function rate() { const a = stat.last.slice().sort((x, y) => x - y); if (a.length < 60) return '還沒玩夠久'; const avg = a.reduce((x, y) => x + y, 0) / a.length, bad = a.slice(Math.floor(a.length * .99)), low = bad.reduce((x, y) => x + y, 0) / bad.length; return `平均 ${Math.round(1 / avg)}，最慢 ${Math.round(1 / low)}（每秒張數${sharp.k < 1 ? `，解析度現在是 ${Math.round(sharp.k * 100)}%` : ''}）`; }
function auto() { const a = stat.last.slice(-90), T = a.reduce((x, y) => x + y, 0), m = a.sort((x, y) => x - y)[45]; if (document.hasFocus() && sharp.see(m, T)) size(); }
function loop(t) { requestAnimationFrame(loop); if (manual) return; const dt0 = (t - last) / 1000 || 0, dt = Math.min(.05, dt0); last = t; read(); if (state === 'play') { acc += dt; while (acc >= R.dt) { step(inp); acc -= R.dt; } events(); hud(dt); } frame(state === 'pause' ? 0 : dt, state === 'play' ? acc / R.dt : 1); if (state === 'play' && dt0 < .5) { stat.n++; stat.last.push(dt0); if (stat.last.length > 900) stat.last.shift(); if (stat.n % 90 === 0 && !Q.has('fixed')) auto(); } }
view.snap(); requestAnimationFrame(loop); $('go').disabled = false; $('go').textContent = '開始';
window.gb = { stat, rate, sharp, sim, view, inp, set, fx, snd, did, steps, frame, events, hud, play, pause, restart, from, marks, get state() { return state; }, get manual() { return manual; }, set manual(v) { manual = v; } };
