// 大震動的最高點過得去嗎：掛在起跳的抓點上，在第幾下、最高點的哪一刻跳，一路試過去。node tests/cross.mjs 地點 [x] [鬆鬆掛著＝1]
import { buildWall } from '../js/wall.js'; import { Sim } from '../js/sim.js';
const SPOT = {
  A: { x: -2.4, y: 9.55, aim: [-2.35, 12.7], ok: m => m.h.some(h => h.on && h.y > 12.4 && h.x > -3.3) },
  B: { x: 14.22, y: 58.51, aim: [17.6, 61.6], ok: m => m.h.some(h => h.on && h.x > 17.1 && h.y > 60.5) }, B2: { x: 15.5, y: 58.04, aim: [17.6, 61.6], ok: m => m.h.some(h => h.on && h.x > 17.1 && h.y > 60.5) },
};
const w = buildWall(), [, , name = 'A', X, slack] = process.argv, S = SPOT[name], x0 = X && X !== '-' ? +X : S.x;
const run = (seg, off, seed, light = true) => {
  const s = new Sim(w, seed), m = s.me; s.mt.schedule = () => { }; m.x = x0; m.y = S.y - .1; m.z = 1; m.mode = 'air'; m.airT = 1; m.foot = m.ground = false; m.peak = m.y;
  const I = { mx: 0, my: 0, yaw: 0, pitch: .3, grip: true, jump: false }, look = () => { const dx = S.aim[0] - m.x, dy = S.aim[1] - m.y, dz = m.z - .3; I.yaw = Math.atan2(dx, dz); I.pitch = Math.atan2(dy, Math.hypot(dx, dz)); };
  for (let k = 0; k < 40; k++) s.step(I); for (let k = 0; k < (slack ? 0 : 100); k++) { look(); I.my = 1; s.step(I); } I.my = 0; for (let k = 0; k < 60; k++) { look(); s.step(I); } if (m.mode !== 'climb') return { bad: m.mode };
  m.stam = 100; if (light) { s.mt.start('heave'); const g = s.mt.ev.segs[seg], T = g.t0 + g.lift + off; while (s.mt.ev.t < T) { look(); s.step(I); } } m.stam = Math.max(m.stam, 60); const y0 = m.y; let hi = 0;
  for (let k = 0; k < 420; k++) { look(); I.my = 1; I.mx = Math.abs(S.aim[0] - m.x) > .5 ? Math.sign(S.aim[0] - m.x) : 0; I.jump = k < 8; s.step(I); hi = Math.max(hi, m.y); if (m.mode === 'climb' && k > 30 && S.ok(m)) return { ok: 1, t: k / 120, y0, x: m.x, y: m.y, st: m.stam }; if (m.mode === 'walk' && k > 30) break; } return { ok: 0, y0, hi, x: m.x, y: m.y, mode: m.mode }; };
for (const seg of [0, 1, 2]) { let line = ''; for (let o = -.9; o < 1.81; o += .1) { let n = 0; for (let sd = 1; sd <= 4; sd++) n += run(seg, o, sd).ok || 0; line += n === 4 ? '●' : n ? '◐' : '·'; } console.log(name, slack ? '鬆鬆掛著' : '先往上撐', `第 ${seg + 1} 下（從最高點前 0.9 秒到後 1.8 秒，每格 0.1）`, line); }
console.log(name, '最高點', JSON.stringify(run(1, .3, 3)), '平常', JSON.stringify(run(1, 0, 3, false)));
