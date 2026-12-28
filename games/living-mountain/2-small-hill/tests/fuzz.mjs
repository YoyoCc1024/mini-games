// 亂按亂爬：找穿牆、卡死、壞掉的數字。node tests/fuzz.mjs 幾個人 每人幾秒
import { buildTrial } from '../js/map.js'; import { Sim } from '../js/sim.js'; import { CFG as C, rng, norm } from '../js/config.js';
const n = +process.argv[2] || 40, T = +process.argv[3] || 90, map = buildTrial(), sp = map.space, tally = {}, ex = {}; const bad = (k, m, t, more = '') => { tally[k] = (tally[k] || 0) + 1; (ex[k] = ex[k] || []).length < 4 && ex[k].push(`${[m.x, m.y, m.z].map(v => v.toFixed(2))} ${m.mode}${m.tr ? '/tr' : ''} t${t.toFixed(1)} s${cur} ${more}`); }; let cur = 0, top = 0, hs = [], ev = {}, tops = 0, ms = 0, worst = 0;
for (let s = 0; s < n; s++) {
  cur = s; const r = rng(s * 7 + 1), sim = new Sim(map, s), m = sim.me, inp = { mx: 0, my: 1, yaw: 0, pitch: .2, grip: true, jump: false }; let next = 0, ox = m.x, oy = m.y, oz = m.z, st = 0, hx = 0, hy = 0, hz = 0, hT = 0, inT = 0, hi = 0;
  if (s % 3) { const P = [[-10, 11.8, -3], [5.5, 6.4, -4], [6, 10.8, 1], [14.5, 13.2, 1.4], [6, 9.4, -7], [-17, 8.4, -4], [-2, 7.6, -7]][s % 7]; const h = sp.ray(P[0], P[1] + 6, P[2], 0, -1, 0, 12); if (h && !h.inside) { m.x = P[0]; m.y = h.y + C.eye; m.z = P[2]; m.peak = m.y; } ox = m.x; oy = m.y; oz = m.z; }
  while (sim.t < T) {
    if (sim.t > next) { next = sim.t + .3 + r() * 2.2; const a = r() * Math.PI * 2, c = m.mode === 'climb'; inp.mx = c ? Math.sin(a) : (r() - .5) * .6; inp.my = c ? Math.cos(a) * .6 + .5 : 1; inp.jump = r() < .22; if (r() < .7) { inp.yaw = c ? Math.atan2(-m.N[0], m.N[2]) + (r() - .5) * 2.4 : r() < .5 ? Math.atan2(-m.x * .5 + (r() - .5) * 14, 6 + r() * 6 + m.z) : r() * 6.3; } inp.pitch = (r() - .4) * 1.6; inp.grip = r() < .9; } if (m.latch) inp.grip = false; else if (!inp.grip && r() < .03) inp.grip = true;
    const t0 = performance.now(); sim.step(inp); const dt = performance.now() - t0; ms += dt; if (dt > worst) worst = dt; if (sim.n % 60 === 0) inp.jump = false;
    if (![m.x, m.y, m.z, m.stam, m.vx, m.vy, ...m.N, ...m.U, m.bx].every(Number.isFinite)) { bad('NaN', m, sim.t); break; }
    const mv = Math.hypot(m.x - ox, m.y - oy, m.z - oz); if (mv > .3 && !sim.events.some(e => e.type === 'respawn' && sim.t - e.t < .1)) bad('瞬移', m, sim.t, mv.toFixed(2)); ox = m.x; oy = m.y; oz = m.z;
    const d = sp.dist(m.x, m.y - .15, m.z, .3); if (d < .02 && !m.tr) { if ((inT += C.dt) > .1) { bad('身體在石頭裡', m, sim.t, d.toFixed(2)); inT = -5; } } else if (inT > 0) inT = 0;
    const eye = sp.dist(m.x, m.y, m.z, .3); if (eye < .06 && !m.tr) bad('眼睛太靠近', m, sim.t, eye.toFixed(2));
    if (sim.t - hT > 6) { if (Math.hypot(m.x - hx, m.y - hy, m.z - hz) < .12 && m.stam > 20) bad('六秒沒動', m, sim.t, `N${m.N.map(v => v.toFixed(2))} foot${m.foot} g${inp.grip} h${m.h.map(h => +h.on + '' + (h.reach ? 'r' : ''))}`); hx = m.x; hy = m.y; hz = m.z; hT = sim.t; }
    if (m.mode === 'walk' && m.y > hi) hi = m.y;
  }
  for (const e of sim.events) { const k = e.type === 'slip' ? 'slip:' + e.cause : e.type; ev[k] = (ev[k] || 0) + 1; } hs.push(hi - 1.6); if (sim.done) tops++;
}
console.log('問題', tally); for (const k in ex) console.log(k, ex[k].join('\n    ')); console.log('事件', JSON.stringify(ev)); console.log('站到最高', hs.map(v => v.toFixed(0)).join(' '), '到頂', tops, '平均每步 us', (ms / (n * T * 120) * 1000).toFixed(1), '最慢 ms', worst.toFixed(1));
