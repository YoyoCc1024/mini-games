import { CFG as C, clamp, lerp, cross, norm } from './config.js';
import { buildTrial } from './map.js';
import { Sim } from './sim.js';
import { View } from './view/view.js';
import { Fx } from './view/fx.js';
import { Audio } from './audio.js';
import { Ears } from './ears.js';
import { Sharp } from './sharp.js';
import { H, grippy } from './heart.js';
import { beatOf } from './view/core.js';

const $ = id => document.getElementById(id), KEY = 'living-mountain-heart';
function make() { try { return new View(cv, sim); } catch (e) { $('fail').hidden = false; $('go').hidden = true; throw e; } } // 瀏覽器開不了 3D 時，直接說清楚
const Q = new URLSearchParams(location.search), map = buildTrial(), sim = new Sim(map, (Date.now() / 1000) | 0), cv = $('c'), view = make(), fx = view.fx = new Fx(view.scene), snd = new Audio(), ears = new Ears(map.space);
const set = { sens: 1, fov: 72, vol: .8, motion: true, toggle: false, heave: 1, hSnd: true, hHit: true, hHand: true, hMove: true, hLight: true, hRock: true, raw: false, shake: 1 }; try { Object.assign(set, JSON.parse(localStorage.getItem(KEY) || '{}').set); } catch { }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ set, best, climbs })); } catch { } };
const inp = { mx: 0, my: 0, yaw: sim.me.yaw, pitch: sim.me.pitch, grip: false, jump: false, raise: false, act: false, back: false }, keys = {}, btn = {};
let best = null, climbs = 0; try { const q = JSON.parse(localStorage.getItem(KEY) || '{}'); best = q.best || null; climbs = q.climbs || 0; } catch { }
let state = 'start', acc = 0, last = 0, manual = false, latch = false, waitGrip = false, whyT = 0, lockOK = true, exitT = 0;

const sharp = new Sharp(); // 畫面跑不動時自動降低解析度，順了再升回來
function size() { view.size(innerWidth, innerHeight, Math.max(.6, Math.min(devicePixelRatio || 1, 2) * sharp.k)); } addEventListener('resize', size); size();

/* ---------- 輸入 ---------- */
const MOVE = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
addEventListener('keydown', e => { if (state !== 'play') return; if (MOVE[e.code]) keys[MOVE[e.code]] = 1; else if (e.code === 'Space') keys.j = 1; else if (e.code === 'KeyE') keys.e = 1; else if (e.code === 'KeyF') keys.f = 1; else if (e.code === 'KeyR') keys.r0 = 1; else if (e.key === 'Shift') { if (!e.repeat) press(1); } else if (e.code === 'Escape' && !document.pointerLockElement) pause(); else return; e.preventDefault(); });
addEventListener('keyup', e => { if (MOVE[e.code]) keys[MOVE[e.code]] = 0; else if (e.code === 'Space') keys.j = 0; else if (e.code === 'KeyE') keys.e = 0; else if (e.code === 'KeyF') keys.f = 0; else if (e.code === 'KeyR') keys.r0 = 0; else if (e.key === 'Shift') release(1); });
function press(k) { btn[k] = 1; if (set.toggle) latch = !latch; if (waitGrip) waitGrip = false; }
function release(k) { btn[k] = 0; }
cv.addEventListener('mousedown', e => { if (state !== 'play') return; if (lockOK && !document.pointerLockElement) lock(); if (e.button === 2) btn.r = 1; else press(0); e.preventDefault(); });
addEventListener('mouseup', e => { if (e.button === 2) btn.r = 0; else release(0); }); addEventListener('contextmenu', e => e.preventDefault());
// 視線只在滑鼠真的有動的時候才轉。有些地方不准鎖住滑鼠：游標走過整個視窗就剛好轉完一圈，停著不動就一定不會轉
const at = { x: null, y: null };
addEventListener('mousemove', e => {
  const px = at.x === null ? 0 : e.clientX - at.x, py = at.y === null ? 0 : e.clientY - at.y, held = !!document.pointerLockElement; at.x = e.clientX; at.y = e.clientY; if (state !== 'play' || (lockOK && !held)) return; const k = .0021 * set.sens;
  inp.yaw += held ? clamp(e.movementX, -250, 250) * k : px * Math.max(k, 6.4 / innerWidth); inp.pitch = clamp(inp.pitch - (held ? clamp(e.movementY, -250, 250) * k : py * Math.max(k, 3.2 / innerHeight)), -1.5, 1.5);
});
function read() {
  inp.mx = (keys.r || 0) - (keys.l || 0); inp.my = (keys.u || 0) - (keys.d || 0); inp.jump = !!keys.j; inp.act = !!keys.e; inp.back = !!keys.r0; inp.raise = !!(btn.r || keys.f);
  inp.grip = set.toggle ? latch : !!(btn[0] || btn[1]);
}
let lockT = 0, rawOK = true, asking = false; // asking：正在問瀏覽器能不能給沒有經過系統加速的滑鼠
function lock() {
  try {
    if (!cv.requestPointerLock) { lockOK = false; return; }
    if (set.raw && rawOK) { asking = true; const p = cv.requestPointerLock({ unadjustedMovement: true }); if (p?.catch) { p.then(() => { asking = false; }, e => { asking = false; if (e?.name === 'NotSupportedError') { rawOK = false; rawNote(); lock(); } else refused(); }); return; } asking = false; return; } // 不支援就照舊鎖
    cv.requestPointerLock()?.catch?.(refused);
  } catch { asking = false; lockOK = false; }
}
function rawNote() { $('rawT').textContent = rawOK ? '滑鼠不經過系統加速' : '滑鼠不經過系統加速（這個瀏覽器不支援）'; $('raw').disabled = !rawOK; }
// 鎖不住滑鼠：剛按過 Esc 的話等一下再試一次；真的不准，就改成游標碰到視窗邊緣時繼續轉。Safari 只會送出事件，不會回報錯誤
function refused() { if (asking || document.pointerLockElement) return; clearTimeout(lockT); if (performance.now() - exitT < 1600) lockT = setTimeout(() => { if (state === 'play' && !document.pointerLockElement) lock(); }, 1350); else lockOK = false; }
document.addEventListener('pointerlockerror', refused);
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) { exitT = performance.now(); if (state === 'play') pause(); } else lockOK = true; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'play') pause(); snd.on && snd.A.suspend(); } else if (state !== 'pause') snd.on && snd.A.resume(); });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; btn[0] = btn[1] = btn.r = 0; if (state === 'play') pause(); });

/* ---------- 畫面狀態 ---------- */
function play() { state = 'play'; $('start').hidden = $('pause').hidden = true; $('hud').hidden = false; cv.focus(); snd.start(); snd.setVol(set.vol); lock(); waitGrip = sim.me.mode === 'climb'; latch = false; }
function pause() { if (state !== 'play') return; state = 'pause'; $('pause').hidden = false; $('hud').hidden = true; $('fps').textContent = '幀率：' + rate(); for (const k in keys) keys[k] = 0; btn[0] = btn[1] = 0; if (document.pointerLockElement) document.exitPointerLock(); snd.on && snd.A.suspend(); }
function restart() { tips.clear(); fine = 0; view.birds.comeBack(); fx.live.fill(0); ears.reset(); $('why').textContent = ''; whyT = 0; sim.reset((Date.now() / 1000) | 0); inp.yaw = sim.me.yaw; inp.pitch = sim.me.pitch; view.snap(); }
$('more').onclick = () => { $('end').hidden = true; restart(); play(); }; $('stay').onclick = () => { $('end').hidden = true; play(); };
const clock = t => `${Math.floor(t / 60)} 分 ${String(Math.floor(t % 60)).padStart(2, '0')} 秒`;
function summit() {
  climbs++; const t = sim.doneT, rec = best === null || t < best; if (rec) best = t; save(); state = 'end'; $('end').hidden = false; $('hud').hidden = true; for (const k in keys) keys[k] = 0; btn[0] = btn[1] = 0; if (document.pointerLockElement) document.exitPointerLock();
  $('score').innerHTML = `<dt>這次</dt><dd>${clock(t)}</dd><dt>最快</dt><dd>${clock(best)}${rec && climbs > 1 ? '（新紀錄）' : ''}</dd><dt>摔下來</dt><dd>${sim.stats.falls} 次</dd><dt>放心石</dt><dd>${sim.heart.log.length} 次</dd>`; $('copy').textContent = '複製這次的紀錄';
}
$('copy').onclick = async () => { const S = sim.heart, t = `舉心 第 1 版修正 1｜${clock(sim.doneT)}｜摔 ${sim.stats.falls} 次｜喊心石下來 ${S.calls} 次｜放心石：` + S.log.map(p => `${p[3]}秒(${p.slice(0, 3).join(',')})`).join(' '); try { await navigator.clipboard.writeText(t); $('copy').textContent = '複製好了'; } catch { $('copy').textContent = '複製不了，請截圖'; } };
$('go').onclick = play; $('resume').onclick = play; $('again').onclick = () => { restart(); play(); };
for (const k of ['sens', 'fov', 'vol', 'shake']) { $(k).value = set[k]; $(k).oninput = e => { set[k] = +e.target.value; apply(); save(); }; }
for (const k of ['motion', 'toggle', 'raw']) { $(k).checked = set[k]; $(k).onchange = e => { set[k] = e.target.checked; apply(); save(); }; }
// 大震動的五個勾選可以各自開關（鏡頭晃動另外有滑桿和一個勾選），關掉就是上一版的樣子
function apply() { view.cam.fov = set.fov; view.cam.updateProjectionMatrix(); view.motion = set.motion ? 1 : 0; snd.setVol(set.vol); snd.fresh = set.hSnd; snd.rock = true; Object.assign(view.feel.on, { hit: set.hHit, hand: set.hHand, move: set.hMove, light: set.hLight}); sim.opt.move = set.hMove; sim.opt.amp = set.heave; view.feel.shake = set.shake; $('shakeV').textContent = Math.round(set.shake * 100) + '%'; $('shake').disabled = !set.motion; } apply();
if (matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches) { $('nomouse').hidden = false; $('go').hidden = true; }

/* ---------- 事件 → 聲音、碎屑、字 ---------- */
const WHY = { tired: '手沒力了', loose: '鬆動的石頭撐不住你', wet: '石頭太濕，手滑掉了', miss: '跳出去，沒有抓到', fast: '掉得太快，抓不住', drop: '', sunk: '岩石縮回去了', reach: '手還在半空，山就往下掉了', wet2: '山往上頂，濕的石頭撐不住', loose2: '山往上頂，鬆的石頭垮了' };
const rnd = () => Math.random() - .5;
function events() {
  for (const e of sim.events) {
    snd.play(e, sim.me); const m = sim.me;
    if (e.type === 'summit') { const n = climbs, go = () => { if (!sim.heart.home || climbs !== n || state === 'end') return; if (state === 'play') summit(); else setTimeout(go, 500); }; setTimeout(go, 7500); }
    if (stones(e)) continue; if (e.type === 'respawn') { why('回到上一個站得穩的地方'); continue; }
    if (e.type === 'grab') fx.burst(e.x, e.y, e.z, e.kind === 'loose' ? 9 : 7, e.n, e.kind === 'wet' ? { g: .95, size: .009, grav: 1, drag: .6, sp: .9 } : { size: .009 });
    else if (e.type === 'slide') { why(WHY[e.cause === 'heave' ? 'reach' : e.cause + '2'] || WHY.reach); fx.burst(e.x, e.y, e.z, 22, e.n.map(v => v * .1), { grav: .8, drag: 1.6, size: .013, life: 1, sp: .7, w: .4 }); }
    else if (e.type === 'skid') { why('太陡了，站不住'); snd.play({ type: 'slip' }); }
    else if (e.type === 'creak') fx.burst(e.x, e.y - .2, e.z, 7, m.N, { grav: 1, drag: .4, size: .024, life: 1.4, g: .6 });
    else if (e.type === 'crack') fx.burst(e.x, e.y - .16, e.z, 3 + e.k * 4, e.n, { grav: 1, drag: .4, size: .012 + e.k * .005, life: 1.1, g: .62 }); // 還沒垮，但越掉越多
    else if (e.type === 'crumble') fx.burst(e.x, e.y - .1, e.z, 26, m.N, { grav: 1, drag: .3, size: .045, life: 2, g: .6, w: .3, sp: 1.2 });
    else if (e.type === 'hurt') { why(WHY[e.cause] || WHY.drop); fx.burst(m.x, m.y - 1.5, m.z, 26, [0, 0, 0], { w: .9, sp: 1.6, up: .7, size: .035, life: 1.1 }); }
    else if (e.type === 'up') latch = false; else if (e.type === 'flee') view.birds.flee(); else if (e.type === 'return' || (e.type === 'calm' && e.name === 'shiver')) view.birds.comeBack(); else if (e.type === 'drop') floatDust();
    else if (e.type === 'lift') dust(16, .5); else if (e.type === 'slam') { dust(46, 1); view.slam(e.amp * (.5 + .5 * set.heave), snd); if (set.hHit) blast(e.amp); } else if (e.type === 'wave') { if (set.hHit) wave(e.amp); } else if (e.type === 'shake') dust(10, .3);
  }
  sim.events.length = 0;
}
// 從眼睛往周圍的岩面隨便打一條線，回傳打到的地方。spread 越大散得越開
function near(spread, up = 0) { const m = sim.me, c = m.mode === 'climb', N = c ? m.N : [-Math.sin(m.yaw), 0, Math.cos(m.yaw)], d = norm([-N[0] + rnd() * spread, -N[1] * (c ? 1 : 0) + rnd() * spread + up, -N[2] + rnd() * spread]), h = map.space.ray(m.x, m.y, m.z, d[0], d[1], d[2], 9); return h && !h.inside ? h : null; }
// 撞擊：眼前整片岩面往外噴灰，手邊的碎屑一起彈起來。正前方只噴很細的，不會糊住視線
function blast(k) {
  const m = sim.me; for (let i = 0; i < 240; i++) { const h = near(i % 2 ? 5 : 2.4, i % 2 ? .3 : 0); if (!h) continue; const n = h.n, cl = h.t < .95, s = cl ? .006 + Math.random() * .012 : .014 + Math.random() * Math.random() * .06, v = (cl ? .5 : .8 + Math.random() * 2.6) * k; fx.add(h.x + n[0] * .04, h.y + n[1] * .04, h.z + n[2] * .04, n[0] * v + rnd() * 1.6, n[1] * v + .3 + Math.random() * 1.8, n[2] * v + rnd() * 1.6, s, .7 + Math.random() * 1.6, .12 + Math.random() * .3, .5 + Math.random() * .3, 2.6); }
  for (let i = 0; i < 34; i++) { const h = near(3.4, .2); if (h) fx.puff(h.x + h.n[0] * .08, h.y + h.n[1] * .08, h.z + h.n[2] * .08, h.n[0] * .5 + rnd() * .5, .25 + Math.random() * .5, h.n[2] * .5 + rnd() * .5, .45 + Math.random() * .5, 1.2 + Math.random() * 1.3, .55 * k); }
  for (const h of m.h) if (h.on) for (let i = 0; i < 26; i++) { const n = h.n, a = Math.random() * .9; fx.add(h.x + rnd() * .3 + n[0] * .05, h.y + .02, h.z + rnd() * .3 + n[2] * .05, n[0] * a + rnd() * .6, .6 + Math.random() * 2.1, n[2] * a + rnd() * .6, .005 + Math.random() * .011, .5 + Math.random() * .5, .8, .6 + Math.random() * .3, .8); }
}
// 撞擊由下往上傳：先找好上上下下的岩面，光傳到哪個高度，那裡才噴灰。離源頭越遠噴得越少
let puffs = [];
function wave(k) {
  const m = sim.me, W = C.wave, y0 = m.y - W.from; view.feel.wave(m.y); puffs = [];
  for (let i = 0; i < 150; i++) { const y = y0 + Math.random() * (W.from + 20), h = i % 3 ? map.space.ray(m.x + rnd() * 16, y, m.z + 14, 0, 0, -1, 34) : map.space.ray(m.x + rnd() * .4, m.y, m.z + rnd() * .4, ...norm([rnd() * 2, y < m.y ? -1 : 1, rnd() * 2]), W.from); if (h && !h.inside) puffs.push({ h, k: k * (1 - (h.y - y0) / W.fade), y: h.y }); }
  puffs.sort((a, b) => b.y - a.y);
}
function waveDust() {
  const top = view.feel.front; while (puffs.length && puffs.at(-1).y < top) { const { h, k } = puffs.pop(), n = h.n, v = (1 + Math.random() * 2) * k; if (Math.hypot(h.x - sim.me.x, h.y - sim.me.y, h.z - sim.me.z) < .9) continue;
    const far = 1 + Math.abs(h.y - sim.me.y) / 8; for (let i = 0; i < 3; i++) fx.add(h.x + n[0] * .06, h.y + n[1] * .06, h.z + n[2] * .06, n[0] * v + rnd(), n[1] * v + .3 + Math.random(), n[2] * v + rnd(), (.02 + Math.random() * .05 * k) * far, .9 + Math.random() * 1.2, .2 + Math.random() * .3, .5 + Math.random() * .3, 2.2); if (Math.random() < .16) fx.puff(h.x + n[0] * .1, h.y + n[1] * .1, h.z + n[2] * .1, n[0] * .6, .3 + Math.random() * .4, n[2] * .6, .5 + Math.random() * .5, 1.1 + Math.random(), .5 * k); }
}
function dust(n, k) { for (let i = 0; i < n; i++) { const h = near(2.6, .9); if (h) fx.add(h.x + h.n[0] * .06, h.y + h.n[1] * .06, h.z + h.n[2] * .06, h.n[0] * .4 * k + rnd() * .3, -.2 - Math.random(), h.n[2] * .4 * k + rnd() * .3, .012 + Math.random() * .035 * k, 1.6 + Math.random() * 1.8, .5 + Math.random() * .5, .5 + Math.random() * .25, .5); } } // 灰塵從頭上的裂縫掉下來
function floatDust() { const m = sim.me; for (let i = 0; i < 130; i++) { const h = near(3, 0); if (h) fx.add(h.x + h.n[0] * .03, h.y + h.n[1] * .03, h.z + h.n[2] * .03, h.n[0] * .12, .1 + Math.random() * .7, h.n[2] * .12, .008 + Math.random() * .02, 1.6 + Math.random(), .9, .75, .25); } } // 山往下墜：細塵和人一樣被留在半空
// 手邊的細砂：變重時從指縫往下掉，變輕時停在手邊慢慢飄，山往下掉時整片往上衝。滑下去時另外刮出一路灰
let gritT = 0;
function grit(dt) {
  const m = sim.me, M = sim.mt, skid = m.mode === 'air' && m.steep > .05, k = m.sl || skid ? 4 : M.phase === 'lift' && M.w > .2 ? 1 : M.f > .4 ? 2 : M.phase === 'drop' ? 3 : 0; if (!k || m.mode !== 'climb' && !skid) return; gritT += dt * [0, set.hHand ? 40 + 230 * M.pull ** 1.5 : 46, 26, 90, 150][k];
  while (gritT > 1) { gritT--; const R = Math.random;
    if (k === 4) { const y = skid ? -1.4 : .1, n = skid ? [0, 1, 0] : m.N, t = m.R, u = rnd() * .7; fx.add(m.x + t[0] * u - n[0] * .5, m.y + y + R() * .5 * (skid ? .2 : 1), m.z + t[2] * u - n[2] * .5, n[0] * .12 + rnd() * .3, .2 + R() * .6, n[2] * .12 + rnd() * .3, .004 + R() * .012, .6 + R() * .6, .5, .82, 1.2); continue; }
    const h = m.h[R() < .5 ? 0 : 1]; if (!h.on) continue; const n = h.n, t = cross(h.u, n), u = rnd() * .3, x = h.x + t[0] * u, y = h.y + t[1] * u, z = h.z + t[2] * u, s = .004 + R() * .007;
    if (k === 1) fx.add(x + n[0] * .03, y - .02 - R() * .05, z + n[2] * .03, rnd() * .1, -.3 - R() * .5, .06 * n[2], s, .5 + R() * .3, .9, .85, .3); else if (k === 2) fx.add(x + n[0] * R() * .1, y + .01 + R() * .05, z + n[2] * R() * .1, rnd() * .12, .05 + R() * .16, rnd() * .1, s, 1 + R() * .5, .005, .85, .8); else fx.add(x + n[0] * (.02 + R() * .1), y - .25 + R() * .3, z + n[2] * (.02 + R() * .1), rnd() * .2, 1.6 + R() * 2.2, rnd() * .15, s, .35 + R() * .3, -.05, .9, .2); }
}
function why(t) { $('why').textContent = t; whyT = 2.6; }
let stepN = 0;
function hud(dt) {
  const m = sim.me; $('dot').className = sim.heart.aim ? 'ok' : '';
  if (whyT > 0 && (whyT -= dt) <= 0) $('why').textContent = '';
  if (m.mode === 'walk' && m.ground) { const n = Math.floor(m.stride / C.stride); if (n !== stepN) { stepN = n; snd.play({ type: 'step', i: n & 1, v: Math.hypot(m.vx, m.vz) / C.walk }); } }
  if (snd.puff) { if (m.mode === 'climb') { const l = m.look(); for (let i = 0; i < 5 * snd.puff; i++) fx.add(m.x + l[0] * .3, m.y - .14 + l[1] * .3, m.z + l[2] * .3, l[0] * .5 + (Math.random() - .5) * .3, .12 + l[1] * .4, l[2] * .5 + (Math.random() - .5) * .3, .02 + Math.random() * .02, .9, -.02, .9, 2.4); } snd.puff = 0; }
  hints(dt);
}
let held = 0, fine = 0; const tips = new Set();
// 一次教一件事：做過就不再出現
function hints(dt = 0) {
  const m = sim.me, S = sim.heart, has = S.state === 'back' || S.state === 'up', near = Math.hypot(S.x - m.x, S.y - m.y, S.z - m.z), foot = m.mode === 'walk'; let h = '';
  if (S.state === 'up') tips.add('up'); if (S.log.length) { tips.add('up'); tips.add('put'); } if (m.mode === 'climb') tips.add('grab'); if (S.state === 'fly' && m.y > 4) tips.add('take');
  if (waitGrip) h = '<kbd>左鍵</kbd>按住，接著爬'; else if (S.home) h = '';
  else if (!tips.has('up')) h = m.z < 9.6 ? '<kbd>右鍵</kbd>按住，舉起心石' : '<kbd>W A S D</kbd>走到岩壁前';
  else if (!tips.has('put')) h = S.aim ? '<kbd>E</kbd>把心石放上岩壁' : '走近岩壁，看著想放的地方';
  else if (!tips.has('grab')) h = S.state === 'set' ? '<kbd>空白鍵</kbd>跳，<kbd>左鍵</kbd>按住抓住伸出來的石頭' : '';
  else if (!tips.has('take') && S.state === 'set' && foot && m.y - 1.6 > 5 && near < H.take) h = '<kbd>E</kbd>把心石拉回來';
  if (!h && foot && m.latch && inp.grip && inp.my > 0 && !has) { if ((held += dt) > .8) h = '<kbd>左鍵</kbd>放開，再按一次，才會再抓牆'; } else held = 0;
  if ($('hint').dataset.h !== h) { $('hint').dataset.h = h; $('hint').innerHTML = h; }
}

/* ---------- 心石和會動的石頭：聲音、灰塵、字 ---------- */
const side = p => { const m = sim.me, dx = p[0] - m.x, dz = p[2] - m.z; return clamp((dx * Math.cos(m.yaw) + dz * Math.sin(m.yaw)) / 6, -1, 1); }, loud = p => clamp(1.15 - Math.hypot(p[0] - sim.me.x, p[1] - sim.me.y, p[2] - sim.me.z) / 14, 0, 1);
function stones(e) {
  if (e.type === 'stir') { const c = e.r.mover.c, k = loud(c), pan = side(c); if (e.out) { snd.groan(2.2, .34 * k); snd.tone(88, 46, .4, .4 * k, { pan }); } else snd.noise(420, 160, .5, .22 * k, { pan, a: .2, q: .9 }); seam(e.r, 16); return true; }
  if (e.type === 'rest') { const c = e.r.mover.c, k = loud(c); snd.tone(78, 40, .3, .55 * k, { pan: side(c) }); snd.clacks(5, .14 * k, 1200, .5, side(c)); seam(e.r, 10); return true; }
  if (e.type === 'put') { snd.grab('solid', 1, 1.3); snd.tone(64, 34, .6, .6, { rev: .5 }); fx.burst(e.x, e.y, e.z, 20, e.n, { size: .014, life: 1.1 }); if (e.sick) why('這塊石頭生病了，會躲開心石'); return true; }
  if (e.type === 'take') { snd.noise(700, 1500, .4, .22, { a: .15, q: .7 }); snd.clacks(5, .16, 1300, .3); fx.burst(e.x, e.y, e.z, 14, [0, 0, 1], { size: .012 }); if (e.fall) why('心石鬆開，滾下來找你'); return true; }
  if (e.type === 'got') { snd.grab('bare', 0, 1); return true; } if (e.type === 'raise') { snd.breathOut(.2); return true; }
  if (e.type === 'noput') { why('太遠了，放不到'); return true; } if (e.type === 'far') { why('心石在太下面，拉不到'); return true; }
  if (e.type === 'home') { snd.groan(7, 1); snd.boom(.5); fine = .001; return true; } return false;
}
// 石頭和岩壁交界的縫：動的時候往下掉灰
function seam(r, n) { const o = r.mover.off, R = Math.random, x0 = r.lo[0] + H.lean, x1 = r.hi[0] - H.lean, y0 = r.lo[1] + H.leanY, y1 = r.hi[1] - H.leanY, z = r.mover.c[2] + r.mover.out * .1; for (let i = 0; i < n; i++) { const t = R() < .55, x = t ? x0 + (x1 - x0) * R() : R() < .5 ? x0 : x1, y = t ? (R() < .6 ? y1 : y0) : y0 + (y1 - y0) * R(); fx.add(x + o[0], y + o[1], z + .25 + R() * .3, rnd() * .5, R() * .3, .2 + R() * .5, .01 + R() * R() * .05, 1 + R() * 1.2, .7 + R() * .4, .4 + R() * .3, .8); } if (R() < .6) fx.puff((x0 + x1) / 2 + rnd() * 1.6 + o[0], y0 + (y1 - y0) * R(), z + .4, rnd() * .3, -.1, .3, .5, 1.4, .35); }
let gT = 0, bT = 0, b0 = 0;
function grind(dt) {
  const S = sim.heart; if (!dt) return; gT -= dt; bT += dt; const mv = map.movers.filter(r => r.mover.busy);
  if (gT <= 0 && mv.length) { gT = .1; for (const r of mv) { const m = r.mover, k = loud(m.c), v = Math.min(1, Math.abs(m.v) / H.up); if (snd.on && k > .02) snd.bit(.25 + .5 * v * Math.random(), .26, .5 * k * (.35 + .65 * v), { rate: .72 + .2 * v, pan: side(m.c), bus: 'sfx' }); if (Math.random() < .8) seam(r, 2); } }
  if (S.beat < b0 && snd.on) { const k = S.home ? 1 : S.state === 'set' ? .5 * loud([S.x, S.y, S.z]) : S.state === 'up' ? .5 : .08; if (k > .02) snd.heart(k); } b0 = S.beat;
}

/* ---------- 主迴圈 ---------- */
function step(i) { view.snap(); sim.step(i); }
function steps(n, f) { for (let i = 0; i < n; i++) step(f ? f() || inp : inp); }
function frame(dt, al, i = inp) { grind(dt); if (snd.on) ears.update(dt, sim.me); snd.update(dt, sim.me, { wind: sim.mt.wind ?? 1, trickle: 0, M: sim.mt, near: 0, cover: 0, E: ears }); fx.update(dt, sim.mt.load); view.render(dt, al, i.yaw, i.pitch, { grip: i.grip, heave: set.heave, snd }); }
const stat = { n: 0, t: 0, last: [] };
function rate() { const a = stat.last.slice().sort((x, y) => x - y); if (a.length < 60) return '還沒玩夠久'; const avg = a.reduce((x, y) => x + y, 0) / a.length, bad = a.slice(Math.floor(a.length * .99)), low = bad.reduce((x, y) => x + y, 0) / bad.length; return `平均 ${Math.round(1 / avg)}，最慢 ${Math.round(1 / low)}（每秒張數${sharp.k < 1 ? `，解析度現在是 ${Math.round(sharp.k * 100)}%` : ''}）`; }
function auto() { const a = stat.last.slice(-90), T = a.reduce((x, y) => x + y, 0), m = a.sort((x, y) => x - y)[45]; if (document.hasFocus() && sharp.see(m, T)) size(); }
function loop(t) {
  requestAnimationFrame(loop); if (manual) return; const dt0 = (t - last) / 1000 || 0, dt = Math.min(.05, dt0); last = t; read();
  if (state === 'play' && !waitGrip) { acc += dt; while (acc >= C.dt) { step(inp); acc -= C.dt; } events(); hud(dt); }
  else if (waitGrip) hints();
  frame(state === 'pause' ? 0 : dt, state === 'play' ? acc / C.dt : 1);
  // 量幀率用
  if (state === 'play' && dt0 < .5) { const f = stat; f.n++; f.t += dt0; f.last.push(dt0); if (f.last.length > 900) f.last.shift(); if (f.n % 90 === 0 && !Q.has('fixed')) auto(); }
}
view.snap(); requestAnimationFrame(loop);
$('go').disabled = false; $('go').textContent = '開始爬';
window.gb = { stat, at, rate, sharp, ears,  sim, view, inp, map, set, fx, snd, steps, frame, events, hud, grit, play, pause, get state() { return state; }, get manual() { return manual; }, set manual(v) { manual = v; } };
