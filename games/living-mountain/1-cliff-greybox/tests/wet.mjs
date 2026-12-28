// 山升起來的時候還在濕的抓點上會怎樣；早一點走、晚一點走差多少。node tests/wet.mjs
import { buildWall } from '../js/wall.js'; import { Sim } from '../js/sim.js'; import { CFG as C } from '../js/config.js';
const w = buildWall(), NAME = { hold: '抓著不動', up: '繼續往上爬', down: '往下退' };
for (const y0 of [59.6, 60.2, 60.7, 61.3]) for (const act of ['hold', 'up', 'down']) {
  let line = ''; for (const seed of [1, 2, 3]) {
    const s = new Sim(w, seed), m = s.me, I = { mx: 0, my: 0, yaw: 0, pitch: .4, grip: true, jump: false }; s.mt.schedule = () => { }; m.x = 9.58; m.y = y0 - .1; m.z = 1.05; m.mode = 'air'; m.airT = 1; m.foot = m.ground = false; m.peak = m.y; for (let k = 0; k < 60; k++) s.step(I);
    if (m.mode !== 'climb') { line += ' 沒抓到'; continue; } m.stam = 85; s.mt.start('heave'); s.mt.ev.t = s.mt.ev.segs[0].t0 - .02; s.events.length = 0; let slips = 0, hit = null, res = null, low = 99, t = 0;
    for (let k = 0; k < 120 * 3.6; k++) { I.my = act === 'up' ? 1 : act === 'down' ? -1 : 0; s.step(I); t = k / 120; for (const e of s.events) { if (e.type === 'slip' || e.type === 'slide' || e.type === 'lose') slips++; if (e.type === 'land' || e.type === 'hurt') hit = e; } s.events.length = 0; low = Math.min(low, m.y); if (!res && m.mode === 'climb' && m.h.some(h => h.on && h.kind === 'solid')) res = `${t.toFixed(1)}秒抓到穩的（高 ${m.y.toFixed(1)}）`; if (!res && m.foot && m.mode !== 'climb') res = `${t.toFixed(1)}秒掉到 ${(m.y - C.eye).toFixed(0)}`; }
    line += `｜${res || '還在濕的上面'} 滑 ${slips} 體力 ${m.stam.toFixed(0)} 傷 ${(100 - m.max).toFixed(0)}`;
  } console.log(`從 ${y0} ${NAME[act]} ${line}`); }
