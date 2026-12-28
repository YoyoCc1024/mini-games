import { CFG as C, clamp, lerp } from './config.js';
import { buildTest, buildWall } from './wall.js';
import { Sim } from './sim.js';
import { View } from './view/view.js';
import { Fx } from './view/fx.js';
import { Audio } from './audio.js';

const $ = id => document.getElementById(id), KEY = 'living-mountain-greybox';
function make() { try { return new View(cv, sim); } catch (e) { $('fail').hidden = false; $('go').hidden = true; throw e; } } // 瀏覽器開不了 3D 時，直接說清楚
const Q = new URLSearchParams(location.search), wall = Q.has('test') ? buildTest() : buildWall(), sim = new Sim(wall, (Date.now() / 1000) | 0), cv = $('c'), view = make(), fx = view.fx = new Fx(view.scene), snd = new Audio();
const set = { sens: 1, fov: 72, vol: .8, motion: true, toggle: false, heave: 1, hSnd: true, hHit: true, hHand: true, hMove: true, hLight: true, hCam: true }; try { Object.assign(set, JSON.parse(localStorage.getItem(KEY) || '{}').set); } catch { }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ set, best, climbs })); } catch { } };
const inp = { mx: 0, my: 0, yaw: sim.me.yaw, pitch: sim.me.pitch, grip: false, jump: false }, keys = {}, btn = {};
let best = null, climbs = 0; try { const q = JSON.parse(localStorage.getItem(KEY) || '{}'); best = q.best || null; climbs = q.climbs || 0; } catch { }
let state = 'start', acc = 0, last = 0, manual = false, latch = false, waitGrip = false, whyT = 0, lockOK = true, exitT = 0;

let sharp = 1; // 畫面跑不動時自動降低解析度
function size() { view.size(innerWidth, innerHeight, Math.max(.6, Math.min(devicePixelRatio || 1, 2) * sharp)); } addEventListener('resize', size); size();

/* ---------- 輸入 ---------- */
const MOVE = { KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r' };
addEventListener('keydown', e => { if (state !== 'play') return; if (MOVE[e.code]) keys[MOVE[e.code]] = 1; else if (e.code === 'Space') keys.j = 1; else if (e.key === 'Shift') { if (!e.repeat) press(1); } else if (e.code === 'Escape' && !document.pointerLockElement) pause(); else return; e.preventDefault(); });
addEventListener('keyup', e => { if (MOVE[e.code]) keys[MOVE[e.code]] = 0; else if (e.code === 'Space') keys.j = 0; else if (e.key === 'Shift') release(1); });
function press(k) { btn[k] = 1; if (set.toggle) latch = !latch; if (waitGrip) waitGrip = false; }
function release(k) { btn[k] = 0; }
cv.addEventListener('mousedown', e => { if (state !== 'play') return; if (lockOK && !document.pointerLockElement) lock(); press(0); e.preventDefault(); });
addEventListener('mouseup', () => release(0)); addEventListener('contextmenu', e => e.preventDefault());
// 視線只在滑鼠真的有動的時候才轉。有些地方不准鎖住滑鼠：游標走過整個視窗就剛好轉完一圈，停著不動就一定不會轉
const at = { x: null, y: null };
addEventListener('mousemove', e => {
  const px = at.x === null ? 0 : e.clientX - at.x, py = at.y === null ? 0 : e.clientY - at.y, held = !!document.pointerLockElement; at.x = e.clientX; at.y = e.clientY; if (state !== 'play' || (lockOK && !held)) return; const k = .0021 * set.sens;
  inp.yaw += held ? clamp(e.movementX, -250, 250) * k : px * Math.max(k, 6.4 / innerWidth); inp.pitch = clamp(inp.pitch - (held ? clamp(e.movementY, -250, 250) * k : py * Math.max(k, 3.2 / innerHeight)), -1.5, 1.5);
});
function read() {
  inp.mx = (keys.r || 0) - (keys.l || 0); inp.my = (keys.u || 0) - (keys.d || 0); inp.jump = !!keys.j;
  inp.grip = set.toggle ? latch : !!(btn[0] || btn[1]);
}
let lockT = 0;
function lock() { try { if (!cv.requestPointerLock) { lockOK = false; return; } cv.requestPointerLock()?.catch?.(refused); } catch { lockOK = false; } }
// 鎖不住滑鼠：剛按過 Esc 的話等一下再試一次；真的不准，就改成游標碰到視窗邊緣時繼續轉。Safari 只會送出事件，不會回報錯誤
function refused() { if (document.pointerLockElement) return; clearTimeout(lockT); if (performance.now() - exitT < 1600) lockT = setTimeout(() => { if (state === 'play' && !document.pointerLockElement) lock(); }, 1350); else lockOK = false; }
document.addEventListener('pointerlockerror', refused);
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) { exitT = performance.now(); if (state === 'play') pause(); } else lockOK = true; });
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'play') pause(); snd.on && snd.A.suspend(); } else if (state !== 'pause') snd.on && snd.A.resume(); });
addEventListener('blur', () => { for (const k in keys) keys[k] = 0; btn[0] = btn[1] = 0; if (state === 'play') pause(); });

/* ---------- 畫面狀態 ---------- */
function play() { state = 'play'; $('start').hidden = $('pause').hidden = true; $('hud').hidden = false; cv.focus(); snd.start(); snd.setVol(set.vol); lock(); waitGrip = sim.me.mode === 'climb'; latch = false; }
function pause() { if (state !== 'play') return; state = 'pause'; $('pause').hidden = false; $('hud').hidden = true; const busy = !!sim.mt.ev || sim.done; $('callH').disabled = $('callF').disabled = busy; $('same').textContent = '自動比對：' + check.text(); $('fps').textContent = '幀率：' + rate(); for (const k in keys) keys[k] = 0; btn[0] = btn[1] = 0; if (document.pointerLockElement) document.exitPointerLock(); snd.on && snd.A.suspend(); }
function restart() { check.runs = check.bad = 0; check.a = null; check.log.length = 0; view.birds.comeBack(); fx.live.fill(0); $('why').textContent = ''; whyT = 0; sim.reset((Date.now() / 1000) | 0); inp.yaw = sim.me.yaw; inp.pitch = sim.me.pitch; view.snap(); }
$('more').onclick = () => { $('end').hidden = true; restart(); play(); }; $('stay').onclick = () => { $('end').hidden = true; play(); };
for (const [id, k] of [['callH', 'heave'], ['callF', 'fall']]) $(id).onclick = () => { if (!sim.mt.ev && !sim.done) sim.mt.start(k); play(); };
const clock = t => `${Math.floor(t / 60)} 分 ${String(Math.floor(t % 60)).padStart(2, '0')} 秒`;
function summit() {
  climbs++; const t = sim.doneT, rec = best === null || t < best; if (rec) best = t; save(); state = 'end'; $('end').hidden = false; $('hud').hidden = true; for (const k in keys) keys[k] = 0; btn[0] = btn[1] = 0; if (document.pointerLockElement) document.exitPointerLock();
  $('score').innerHTML = `<dt>這次</dt><dd>${clock(t)}</dd><dt>最快</dt><dd>${clock(best)}${rec && climbs > 1 ? '（新紀錄）' : ''}</dd><dt>摔下來</dt><dd>${sim.stats.falls} 次</dd><dt>山動之後</dt><dd>${check.text()}</dd>`;
}
/* ---------- 每次山動前後，比對每個抓點和平台 ---------- */
const check = { runs: 0, bad: 0, a: null, log: [],
  // 判定用的座標、畫面上的岩石網格、鬆動石頭的擺放矩陣，全部算進去（正被你抓著的鬆石頭除外）
  take() { const out = []; for (const h of wall.holds) out.push(h.x, h.y, h.z, h.hw, h.dep, h.n); for (const b of wall.boxes) out.push(b.x0, b.x1, b.y0, b.y1, b.z0, b.z1); for (const q of wall.platforms) out.push(q.x0, q.x1, q.y, q.z0, q.z1); const W = view.world, P = W.rock.geometry.attributes.position.array; let s = 0; for (let i = 0; i < P.length; i++) s = (s * 31 + P[i] * 4096 | 0) | 0; out.push(s, P.length, ...W.rock.matrixWorld.elements); const M = W.loose.mesh.instanceMatrix.array, L = W.loose.base.map((b, i) => sim.me.loose.has(b.h) || b.t ? null : Array.from(M.subarray(i * 48, i * 48 + 48))); return { out, L }; },
  begin() { this.a = this.take(); }, end(name) { if (!this.a) return; const b = this.take(), a = this.a; let d = 0; for (let i = 0; i < a.out.length; i++) if (a.out[i] !== b.out[i]) d++; a.L.forEach((q, i) => { const w = b.L[i]; if (q && w && q.some((v, k) => v !== w[k])) d++; }); this.runs++; this.bad += d; this.log.push(`${name}@${sim.t.toFixed(0)}:${d}`); this.a = null; },
  text() { return this.runs ? this.bad ? `${this.bad} 個位置跑掉了` : `動了 ${this.runs} 次，抓點都在原位` : '這次還沒動過'; } };
$('go').onclick = play; $('resume').onclick = play; $('again').onclick = () => { restart(); play(); };
for (const k of ['sens', 'fov', 'vol', 'heave']) { $(k).value = set[k]; $(k).oninput = e => { set[k] = +e.target.value; apply(); save(); }; }
for (const k of ['motion', 'toggle', 'hSnd', 'hHit', 'hHand', 'hMove', 'hLight', 'hCam']) { $(k).checked = set[k]; $(k).onchange = e => { set[k] = e.target.checked; apply(); save(); }; }
// 大震動的六項可以各自開關，關掉就是上一版的樣子
function apply() { view.cam.fov = set.fov; view.cam.updateProjectionMatrix(); view.motion = set.motion ? 1 : 0; snd.setVol(set.vol); snd.fresh = set.hSnd; Object.assign(view.feel.on, { hit: set.hHit, hand: set.hHand, move: set.hMove, light: set.hLight, cam: set.hCam }); sim.opt.move = set.hMove; $('hCam').disabled = !set.motion; } apply();
if (matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches) { $('nomouse').hidden = false; $('go').hidden = true; }

/* ---------- 事件 → 聲音、碎屑、字 ---------- */
const WHY = { tired: '手沒力了', loose: '鬆動的石頭撐不住你', wet: '石頭太濕，手滑掉了', miss: '跳出去，沒有抓到', fast: '掉得太快，抓不住', water: '被大瀑布沖下來了', drop: '你放開手了', reach: '手還在半空，山就往下掉了', wet2: '山往上頂，濕的石頭撐不住', loose2: '山往上頂，鬆的石頭垮了' };
const NN = [[0, 1], [1, 0], [-1, 0], [0, -1]];
function events() {
  for (const e of sim.events) {
    snd.play(e, sim.me);
    if (e.type === 'warn') check.begin(); else if (e.type === 'calm') check.end(e.name); else if (e.type === 'summit') setTimeout(summit, 900);
    if (e.type === 'grab') { const n = NN[e.n], w = e.kind === 'wet'; fx.burst(e.x, e.y, e.z, e.kind === 'loose' ? 9 : 7, n[0], n[1], w ? { g: .95, size: .009, grav: 1, drag: .6, sp: .9 } : { size: .009 }); }
    else if (e.type === 'slide') { why(WHY[e.cause === 'heave' ? 'reach' : e.cause + '2'] || WHY.reach); fx.burst(e.x, e.y, e.z, 22, NN[e.n][0] * .1, NN[e.n][1] * .1, { grav: .8, drag: 1.6, size: .013, life: 1, sp: .7, w: .4 }); }
    else if (e.type === 'creak') fx.burst(e.x, e.y - .2, e.z, 7, 0, .4, { grav: 1, drag: .4, size: .024, life: 1.4, g: .6 });
    else if (e.type === 'crumble') fx.burst(e.x, e.y - .1, e.z, 26, 0, .8, { grav: 1, drag: .3, size: .045, life: 2, g: .6, w: .3, sp: 1.2 });
    else if (e.type === 'catch') { view.kick(clamp(e.v * .1, .15, .7)); }
    else if (e.type === 'hurt') { view.kick(1.5); why(WHY[e.cause] || WHY.drop); fx.burst(sim.me.x, sim.me.y - 1.5, sim.me.z, 26, 0, 0, { w: .9, sp: 1.6, up: .7, size: .035, life: 1.1 }); }
    else if (e.type === 'land') view.kick(.35);
    else if (e.type === 'up') latch = false; // 點按模式：翻上平台就算放開
    else if (e.type === 'flee') view.birds.flee();
    else if (e.type === 'return' || (e.type === 'calm' && e.name === 'shiver')) view.birds.comeBack();
    else if (e.type === 'top') floatDust();
    else if (e.type === 'douse' || e.type === 'float') { view.kick(.5); fx.burst(sim.me.x, sim.me.y - .2, sim.me.z, 22, 0, .6, { g: .95, size: .03, grav: 1, drag: .4, sp: 1.6, up: .8 }); }
    else if (e.type === 'lift') dust(16, .5); else if (e.type === 'slam') { dust(46, 1); view.slam(e.amp * (.5 + .5 * set.heave), snd); if (set.hHit) blast(e.amp); } else if (e.type === 'shake') dust(10, .3);
  }
  sim.events.length = 0;
}
// 撞擊：眼前整片岩面往外噴灰，手邊的碎屑一起彈起來。正前方只噴很細的，不會糊住視線
function blast(k) {
  const m = sim.me, R = () => Math.random() - .5;
  for (let i = 0; i < 260; i++) { const w = i % 2 ? 7 : 2.8, x = m.x + R() * w, y = m.y + (i % 2 ? -1.6 + Math.random() * 5 : -.9 + Math.random() * 2.2), h = wall.space.ray(x, y, 9, 0, 0, -1, 20); if (!h || h.inside) continue; const z = 9 - h.t + .04, near = Math.hypot(x - m.x, y - m.y) < .8, s = near ? .006 + Math.random() * .012 : .014 + Math.random() * Math.random() * .06; fx.add(x, y, z, R() * 1.6, .3 + Math.random() * 1.8, (near ? .5 : .8 + Math.random() * 2.6) * k, s, .7 + Math.random() * 1.6, .12 + Math.random() * .3, .5 + Math.random() * .3, 2.6); }
  for (let i = 0; i < 34; i++) { const x = m.x + R() * 5.4, y = m.y - .9 + Math.random() * 2.6, h = wall.space.ray(x, y, 9, 0, 0, -1, 20); if (h && !h.inside) fx.puff(x, y, 9 - h.t + .08, R() * .8, .25 + Math.random() * .5, .35 + Math.random() * .5, .45 + Math.random() * .5, 1.2 + Math.random() * 1.3, .55 * k); }
  for (const h of m.h) if (h.on) { const n = NN[h.n]; for (let i = 0; i < 26; i++) fx.add(h.x + R() * .34, h.y + .02, h.z + n[1] * .05 + R() * .1, n[0] * Math.random() * .9 + R() * .8, .6 + Math.random() * 2.1, n[1] * Math.random() * .9 + R() * .4, .005 + Math.random() * .011, .5 + Math.random() * .5, .8, .6 + Math.random() * .3, .8); }
}
// 灰塵從頭上的裂縫掉下來
function dust(n, k) { const m = sim.me; for (let i = 0; i < n; i++) { const x = m.x + (Math.random() - .5) * 9, y = m.y + .6 + Math.random() * 6, h = wall.space.ray(x, y, 9, 0, 0, -1, 20); if (h && !h.inside) fx.add(x, y, 9 - h.t + .06, (Math.random() - .5) * .3, -.2 - Math.random(), .25 + Math.random() * .7 * k, .012 + Math.random() * .035 * k, 1.6 + Math.random() * 1.8, .5 + Math.random() * .5, .5 + Math.random() * .25, .5); } }
// 最高點：岩架上的細塵離開石頭，慢慢往上飄
function floatDust() { const m = sim.me; for (const h of wall.holdsNear(m.x, m.y + .8, 3.4)) { const n = NN[h.n]; for (let i = 0; i < 9; i++) { const u = (Math.random() - .5) * 2 * Math.min(h.hw, 2.5); fx.add(h.x + (h.n === 0 ? u : 0), h.y + .03, h.z + (h.n === 0 ? h.dep * Math.random() : u), n[0] * .1, .5 + Math.random() * 1.6, n[1] * .15, .008 + Math.random() * .02, 2.2 + Math.random(), .34, .75, .25); } } }
// 手邊的細砂：變重時從指縫往下掉，變輕時停在手邊慢慢飄，山往下掉時整片往上衝。抓在哪種岩面上都有。滑下去時另外刮出一路灰
let gritT = 0;
function grit(dt) {
  const m = sim.me, M = sim.mt;
  // 頭上的斷口：變重時細砂從上緣一直往下流，變輕時停在半空
  if (m.mode === 'climb' || m.mode === 'walk') for (const q of wall.gaps || []) if (m.x > q.x0 - 5 && m.x < q.x1 + 5 && m.y > q.y0 - 5 && m.y < q.y1 + 4 && (M.phase === 'lift' && M.w > .2 || M.phase === 'catch')) for (let i = 0; i < 2; i++) if (Math.random() < dt * 40) { const c = q.cols[Math.floor(Math.random() * q.cols.length)], x = c.x0 + (c.x1 - c.x0) * Math.random(); if (Math.abs(x - m.x) < 4) fx.add(x, c.y1 - .02, c.f + .02, (Math.random() - .5) * .1, -.4 - Math.random() * .5, .1 + Math.random() * .15, .008 + Math.random() * .012, .9 + Math.random() * .5, .8, .9, .2); }
  const k = m.sl ? 4 : M.phase === 'lift' && M.w > .2 ? 1 : M.f > .4 ? 2 : M.phase === 'drop' ? 3 : 0; if (!k || m.mode !== 'climb') return; gritT += dt * [0, set.hHand ? 40 + 230 * M.pull ** 1.5 : 46, 26, 90, 150][k]; const R = () => Math.random() - .5;
  while (gritT > 1) { gritT--;
    if (k === 4) { const n = NN[m.n], t = [n[1], -n[0]], u = R() * .7, d = .5 + .1 * Math.random(); fx.add(m.x + t[0] * u - n[0] * d, m.y + .1 + Math.random() * .5, m.z + t[1] * u - n[1] * d, n[0] * .12 + R() * .3, .2 + Math.random() * .6, n[1] * .12 + R() * .3, .004 + Math.random() * .01, .6 + Math.random() * .6, .5, .82, 1.2); continue; } // 往下滑：手和膝蓋一路刮下來的灰
    const h = m.h[Math.random() < .5 ? 0 : 1]; if (!h.on) continue; const n = NN[h.n], t = [n[1], -n[0]], u = R() * .3, x = h.x + t[0] * u, z = h.z + t[1] * u, s = .004 + Math.random() * .007;
    if (k === 1) fx.add(x + n[0] * .03, h.y - .02 - Math.random() * .05, z + n[1] * .03, R() * .1, -.3 - Math.random() * .5, .06 + Math.random() * .1, s, .5 + Math.random() * .3, .9, .85, .3);
    else if (k === 2) fx.add(x + n[0] * Math.random() * .1, h.y + .01 + Math.random() * .05, z + n[1] * Math.random() * .1, R() * .12, .05 + Math.random() * .16, R() * .1, s, 1 + Math.random() * .5, .005, .85, .8);
    else fx.add(x + n[0] * (.02 + Math.random() * .1), h.y - .25 + Math.random() * .3, z + n[1] * (.02 + Math.random() * .1), R() * .2, 1.6 + Math.random() * 2.2, R() * .15, s, .35 + Math.random() * .3, -.05, .9, .2); }
}
function why(t) { $('why').textContent = t; whyT = 2.6; }
let stepAcc = 0, stepI = 0;
function hud(dt) {
  const m = sim.me; $('stam').firstElementChild.style.width = m.stam + '%'; $('stam').lastElementChild.style.width = m.inj + '%';
  if (whyT > 0 && (whyT -= dt) <= 0) $('why').textContent = '';
  if (m.mode === 'walk' && m.ground) { stepAcc += Math.hypot(m.vx, m.vz) * dt; if (stepAcc > 1.15) { stepAcc = 0; stepI ^= 1; snd.play({ type: 'step', i: stepI }); } }
  if (snd.puff) { if (m.mode === 'climb') { const l = m.look(); for (let i = 0; i < 5 * snd.puff; i++) fx.add(m.x + l[0] * .3, m.y - .14 + l[1] * .3, m.z + l[2] * .3, l[0] * .5 + (Math.random() - .5) * .3, .12 + l[1] * .4, l[2] * .5 + (Math.random() - .5) * .3, .02 + Math.random() * .02, .9, -.02, .9, 2.4); } snd.puff = 0; }
  hints(dt);
}
let climbedY = 0, held = 0;
function hints(dt = 0) {
  const m = sim.me; let h = ''; if (waitGrip) h = '<kbd>左鍵</kbd>按住，接著爬';
  else if (climbedY < 3.2) { if (m.mode === 'climb') { climbedY = Math.max(climbedY, m.y - 1.6); h = '抓緊時按<kbd>W A S D</kbd>爬'; } else if (m.z < 2.6 && m.mode === 'walk') h = '<kbd>左鍵</kbd>按住，抓住岩壁'; else if (m.mode === 'walk') h = '<kbd>W A S D</kbd>走到岩壁前'; }
  if (!h && m.mode === 'walk' && m.latch && inp.grip && inp.my > 0) { if ((held += dt) > .8) h = '<kbd>左鍵</kbd>放開，再按一次，才會再抓牆'; } else held = 0;
  if ($('hint').dataset.h !== h) { $('hint').dataset.h = h; $('hint').innerHTML = h; }
}

/* ---------- 主迴圈 ---------- */
// 岩壁畫成弧形，人往旁邊移動時「正前方」會跟著變。把差的角度補回去，視線才只會被滑鼠轉動
function step(i) { const x = sim.me.x; view.snap(); sim.step(i); if (i === inp) inp.yaw -= (sim.me.x - x) / C.R; }
function steps(n, f) { for (let i = 0; i < n; i++) step(f ? f() || inp : inp); }
function frame(dt, al, i = inp) { grit(dt); snd.update(dt, sim.me, { wind: sim.mt.wind ?? 1, trickle: sim.mt.trickle, M: sim.mt, ...view.roar }); fx.update(dt, sim.mt.load); view.render(dt, al, i.yaw, i.pitch, { grip: i.grip, heave: set.heave, snd }); }
const stat = { n: 0, t: 0, last: [], slow: 0 };
function rate() { const a = stat.last.slice().sort((x, y) => x - y); if (a.length < 60) return '還沒玩夠久'; const avg = a.reduce((x, y) => x + y, 0) / a.length, bad = a.slice(Math.floor(a.length * .99)), low = bad.reduce((x, y) => x + y, 0) / bad.length; return `平均 ${Math.round(1 / avg)}，最慢 ${Math.round(1 / low)}（每秒張數${sharp < 1 ? `，解析度已降到 ${Math.round(sharp * 100)}%` : ''}）`; }
function auto() { const a = stat.last.slice(-90), m = a.sort((x, y) => x - y)[45]; if (m > .021 && sharp > .55 && document.hasFocus()) { if (++stat.slow >= 2) { stat.slow = 0; sharp *= .85; size(); } } else stat.slow = 0; }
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
window.gb = { stat, check, at, rate, get sharp() { return sharp; },  sim, view, inp, wall, set, fx, snd, steps, frame, events, hud, grit, play, pause, get state() { return state; }, get manual() { return manual; }, set manual(v) { manual = v; } };
