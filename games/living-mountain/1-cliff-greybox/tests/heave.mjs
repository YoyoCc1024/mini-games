import { buildTest } from '../js/wall.js'; import { Sim } from '../js/sim.js';
const w = buildTest();
// 從平台邊緣和牆上，各在不同時刻起跳：最高跳多高
function peak(t0rel, ground, seg = 1) { const s = new Sim(w, 5), m = s.me; m.x = 10; m.z = 6; m.y = 1.6; const I = { mx: 0, my: 0, yaw: 0, pitch: 0, grip: false, jump: false }; s.mt.start('heave'); const g = s.mt.ev.segs[seg], T = g.t0 + g.lift + t0rel; while (s.mt.ev.t < T) s.step(I); const y0 = m.y; if (!ground) { m.mode = 'air'; m.jumped = true; m.vy = 5.8 * s.mt.push; m.peak = y0; } I.jump = true; let pk = 0, air = 0; for (let i = 0; i < 600; i++) { s.step(I); I.jump = false; pk = Math.max(pk, m.y - y0); if (i > 3 && m.mode === 'walk') break; air++; } return [pk, air / 120, g]; }
const q = [-2, -1.5, -1, -.7, -.5, -.3, -.15, 0, .15, .3, .5, .7, .8, .9, 1, 1.2, 1.5, 1.9];
console.log('seg', JSON.stringify(peak(0, 0)[2]));
console.log('起跳（相對最高點開始，秒） 牆上跳高  地上跳高  滯空'); for (const a of q) { const p = peak(a, 0), g = peak(a, 1); console.log(String(a).padStart(5), p[0].toFixed(2), g[0].toFixed(2), p[1].toFixed(2)); }
{ const s = new Sim(w, 5), m = s.me; m.x = 10; m.z = 6; const I = { mx: 0, my: 0, yaw: 0, pitch: 0, grip: false, jump: true }; let pk = 0; for (let i = 0; i < 300; i++) { s.step(I); I.jump = false; pk = Math.max(pk, m.y - 1.6); } console.log('平常地上', pk.toFixed(2)); }
// 時間表
for (const seed of [1, 2, 3]) { const s = new Sim(w, seed), I = { mx: 0, my: 0, yaw: 0, pitch: 0, grip: false, jump: false }; const o = []; while (s.t < 420) { s.step(I); for (const e of s.events) if (['warn', 'calm'].includes(e.type)) o.push(`${e.t.toFixed(0)}${e.type === 'warn' ? '▲' : '▽'}${e.name}`); s.events.length = 0; } console.log('seed', seed, o.join(' ')); }
