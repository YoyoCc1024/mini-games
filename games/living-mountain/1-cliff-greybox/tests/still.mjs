// 平常走和爬的時候，沒動滑鼠，視線不會自己轉（第一輪試玩時的暈眩問題）。大震動時鏡頭會故意跟著動，所以量之前先關掉那一項。
// 另外量「準心有沒有離開原本對準的地方」：從鏡頭往正前方打一條線，記下打到岩石的位置，走路時看它往旁邊跑了多少。
// node tests/still.mjs [只跑名字裡有這個字的] ；網頁要先開在 8123（PORT 可改）
import { open } from './lib.mjs'; const only = process.argv[2] || '', url = `http://localhost:${process.env.PORT || 8123}/`;
const LIM = .01, all = [
  // 名稱, 起點 [x,y,z,yaw,pitch]（null＝開局位置）, 動作
  ['直走', null, async (p, k) => { await k('KeyW', 3600); }],
  ['直走到牆前還按著', [-6, 0, 5, .12, .1], async (p, k) => { await k('KeyW', 2600); }],
  ['斜走 W+D', [-8, 0, 14, 0, .1], async (p, k) => { await p.keyboard.down('KeyD'); await k('KeyW', 2600); await p.keyboard.up('KeyD'); }],
  ['斜走 W+A', [6, 0, 14, .3, .05], async (p, k) => { await p.keyboard.down('KeyA'); await k('KeyW', 2600); await p.keyboard.up('KeyA'); }],
  ['往上爬', [-5, 0, .95, 0, .5], async (p, k) => { await p.mouse.down(); await p.waitForTimeout(500); await k('KeyW', 3600); await p.mouse.up(); }],
  ['往旁邊爬', [-3.4, 0, .95, 0, .2], async (p, k) => { await p.mouse.down(); await p.waitForTimeout(500); await k('KeyD', 3600); await p.mouse.up(); }],
  ['翻上平台', [-3.6, 20.5, 2.05, 0, .5], async (p, k) => { await p.mouse.down(); await p.waitForTimeout(500); await k('KeyW', 4200); await p.mouse.up(); await p.waitForTimeout(500); }, 'air', ['mantle', 'walk']],
  ['地上跳和落地', [-6, 0, 8, .4, .1], async (p, k) => { for (let i = 0; i < 3; i++) { await k('Space', 120); await p.waitForTimeout(1100); } }, '', ['air', 'walk']],
  ['牆上跳出去再抓住', [-5, 0, .95, 0, .7], async (p, k) => { await p.mouse.down(); await p.waitForTimeout(500); await k('KeyW', 1500); await k('Space', 120); await p.waitForTimeout(1300); await p.mouse.up(); await p.waitForTimeout(900); }, '', ['climb', 'air']],
  ['摔下去受傷', [-5, 6, 2.4, 0, -.2], async p => { await p.waitForTimeout(2600); }, 'air', ['stun']],
  ['大震動：站著', [-6, 8, 2, .2, .1], async p => { await heave(p); }],
  ['大震動：抓著牆', [-16.8, 10.6, 1, 0, .35], async p => { await p.mouse.down(); await heave(p); await p.mouse.up(); }, 'air', ['climb', 'lift', 'top', 'drop', 'catch', 'lull']],
  // 上上下下不停地爬，讓每個時刻都有一隻手在半空中
  ['大震動：一直爬', [-16.8, 10.2, 1, .2, .35], async p => { await p.mouse.down(); await p.waitForTimeout(400); let on = true; const loop = (async () => { while (on) for (const [c, t] of [['KeyW', 1500], ['KeyS', 1100]]) { if (!on) break; await p.keyboard.down(c); await p.waitForTimeout(t); await p.keyboard.up(c); } })(); await heave(p); on = false; await loop; await p.mouse.up(); }, 'air', ['climb', 'lift', 'top', 'drop', 'catch', 'lull', 'slide']],
  // 掛在斷掉的石柱下緣，最高點跳過去，接著一路往上爬
  ['大震動：最高點跳過斷口', [-2.4, 7.95, 1, .1, .75], async p => { await p.mouse.down(); await heave(p, async () => { await p.waitForFunction(() => gb.sim.mt.phase === 'top', null, { timeout: 60000 }); await p.keyboard.down('KeyW'); await p.keyboard.down('Space'); await p.waitForTimeout(150); await p.keyboard.up('Space'); }); await p.keyboard.up('KeyW'); await p.mouse.up(); }, 'air', ['climb', 'lift', 'top', 'drop', 'catch', 'lull', 'air', 'over']],
].filter(q => q[0].includes(only));
// 整段大震動：用真的主迴圈跑，只把預告的前八秒快轉
const heave = async (p, mid) => { await p.waitForTimeout(500); await p.evaluate(() => { REC.length = 0; gb.sim.mt.start('heave'); }); await p.waitForTimeout(900); await p.evaluate(() => { gb.sim.mt.ev.t = 8.2; }); if (mid) await mid(); await p.waitForFunction(() => !gb.sim.mt.ev || gb.sim.mt.ev.t > gb.sim.mt.ev.run + .8, null, { timeout: 90000 }); };
const one = async ([name, at, act, mode, need = []]) => {
  const { b, p } = await open({ live: 1, w: 320, h: 180, q: '?q=low&fixed', url }); await p.click('#go'); await p.waitForFunction(() => gb.state === 'play'); await p.mouse.move(160, 90);
  await p.evaluate(({ at, mode }) => {
    const s = gb.sim; s.reset(5); s.mt.schedule = () => { }; const m = s.me; if (gb.at) gb.at.x = gb.at.y = .5;
    if (at) { [m.x, m.y, m.z] = [at[0], at[1] + 1.6, at[2]]; gb.inp.yaw = at[3]; gb.inp.pitch = at[4]; if (mode) { m.mode = mode; m.airT = 1; m.foot = m.ground = false; m.peak = m.y; } } else { gb.inp.yaw = m.yaw; gb.inp.pitch = m.pitch; } gb.view.snap();
    gb.view.feel.on.cam = false; window.REC = []; const r = gb.view.r, f = r.render.bind(r); r.render = (S, C) => { f(S, C); const e = C.matrixWorld.elements, m = gb.sim.me, M = gb.sim.mt; REC.push([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14], m.tr?.kind === 'mantle' ? 'mantle' : m.sl ? 'slide' : m.mode === 'climb' && m.y > 12.4 && m.y < 20 && m.x > -3.3 ? 'over' : m.mode, m.x, m.y, m.z, M.ev?.type === 'heave' && M.phase || '']); };
  }, { at, mode });
  await p.waitForFunction(() => REC.length > 2); await p.evaluate(() => { REC.length = 0; });
  const k = async (c, ms) => { await p.keyboard.down(c); await p.waitForTimeout(ms); await p.keyboard.up(c); };
  const t0 = Date.now(); await act(p, k); const R = await p.evaluate(() => REC); await b.close();
  const A = R[0], d = 180 / Math.PI, g = q => ({ yaw: Math.atan2(-q[6], q[8]) * d, pitch: Math.asin(-Math.max(-1, Math.min(1, q[7]))) * d, roll: Math.atan2(q[1], q[4]) * d }), a = g(A); let mx = { yaw: 0, pitch: 0, roll: 0 }, tot = 0, by = {};
  for (const q of R) { const c = g(q); for (const j in mx) { let e = Math.abs(c[j] - a[j]); if (e > 180) e = 360 - e; mx[j] = Math.max(mx[j], e); } let tr = 0; for (let i = 0; i < 9; i++) tr += A[i] * q[i]; const e = Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) * d; tot = Math.max(tot, e); if (q[16]) by[q[16]] = Math.max(by[q[16]] || 0, e); }
  // 按住 W 直走：開頭對準的那個點，後來離準心的左右角度（只算還離那個點 1.2 公尺以上的時候）
  let off = 0; if (name.startsWith('直走')) { const h = Math.hypot(A[6], A[8]), fx = -A[6] / h, fz = -A[8] / h, e = R.at(-1), L = (e[9] - A[9]) * fx + (e[11] - A[11]) * fz + 1.2; const P = [A[9] + fx * L, A[11] + fz * L]; for (const q of R) { const dx = P[0] - q[9], dz = P[1] - q[11]; if (Math.hypot(dx, dz) < 1.1) continue; off = Math.max(off, Math.abs(Math.asin((dx * fz - dz * fx) / Math.hypot(dx, dz))) * d); } }
  const seen = new Set(R.flatMap(q => [q[12], q[16]])), miss = need.filter(q => !seen.has(q)); // 該發生的動作真的有發生，才算測到
  const ok = !miss.length && mx.yaw < LIM && mx.pitch < LIM && mx.roll < LIM && off < .5, modes = [...new Set(R.map(q => q[12]))].join('→'), mv = Math.max(...R.map(q => Math.hypot(q[9] - A[9], q[10] - A[10], q[11] - A[11])));
  return [ok, `${ok ? '過　' : '不過'} ${name.padEnd(10, '　')} 左右 ${mx.yaw.toFixed(2)}　俯仰 ${mx.pitch.toFixed(2)}　歪斜 ${mx.roll.toFixed(2)} 度${name.startsWith('直走') ? `　準心離開原本那個點 ${off.toFixed(2)} 度` : ''}　${miss.length ? '｜沒有測到 ' + miss.join('、') : ''}｜移動 ${mv.toFixed(1)} 公尺，${modes}，${R.length} 張，${((Date.now() - t0) / 1000).toFixed(0)} 秒${Object.keys(by).length ? '｜' + Object.entries(by).map(q => q[0] + ' ' + q[1].toFixed(2)).join(' ') : ''}`];
};
const out = [], q = all.map((c, i) => [i, c]); await Promise.all([0, 1, 2].map(async () => { while (q.length) { const [i, c] = q.shift(); out[i] = await one(c); } }));
console.log(out.map(q => q[1]).join('\n')); const bad = out.filter(q => !q[0]).length; console.log(bad ? `${bad} 項不過` : `${out.length} 項全部通過`); process.exit(bad ? 1 : 0);
