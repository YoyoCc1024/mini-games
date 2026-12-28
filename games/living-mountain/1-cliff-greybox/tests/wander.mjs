// 從每個抓點附近，往八個方向各推 2.5 秒：有沒有「沒東西擋著卻不動」的情形。node tests/wander.mjs [舊]
import { Sim } from '../js/sim.js'; import { buildWall } from '../js/wall.js'; import { rng } from '../js/config.js';
const wall = buildWall(), old = process.argv[2] === 'old', step = +(process.argv[3] || 6), r = rng(3), bad = []; let n = 0, stuck = 0, tm = 0, dist = 0, bare = 0, grabs = 0; const s = new Sim(wall, 1);
const HS = wall.holds.filter((h, i) => h.n === 0 && h.kind !== 'edge' && h.y > 2 && i % step === 0);
for (const h of HS) for (let d = 0; d < 8; d++) {
  s.reset(1); s.mt.schedule = () => { }; const m = s.me; if (old) Object.defineProperty(m, 'limT', { get: () => 0, set() { } });
  m.x = h.x; m.y = h.y - .25; m.z = h.z + .75; m.mode = 'air'; m.foot = m.ground = false; m.peak = m.y; m.airT = 1; const I = { mx: 0, my: 0, yaw: 0, pitch: .2, grip: true, jump: false }; for (let k = 0; k < 60; k++) s.step(I); if (m.mode !== 'climb') continue; n++;
  const a = d * Math.PI / 4, mx = Math.abs(Math.cos(a)) > .3 ? Math.sign(Math.cos(a)) : 0, my = Math.abs(Math.sin(a)) > .3 ? Math.sign(Math.sin(a)) : 0; I.mx = mx; I.my = my; I.yaw = mx * .5; I.pitch = my * .7; let run = 0, w = 0; const x0 = m.bx, y0 = m.by;
  for (let k = 0; k < 300; k++) { const x = m.bx, y = m.by; s.step(I); if (m.mode !== 'climb' || m.tr || m.foot) break; const v = Math.hypot(m.bx - x, m.by - y) * 120; if (v < .05 && !m.blocked) { run++; w = Math.max(w, run); } else run = 0; }
  for (const e of s.events) if (e.type === 'grab') { grabs++; if (e.kind === 'bare') bare++; } s.events.length = 0; dist += Math.hypot(m.bx - x0, m.by - y0); if (w > 48) { stuck++; tm += w / 120; bad.push([(w / 120).toFixed(1), h.kind, h.x.toFixed(1), h.y.toFixed(1), 'dir', mx, my].join(' ')); }
}
console.log(old ? 'old' : 'new', 'tries', n, 'stuck > .4 s', stuck, `(${(stuck / n * 100).toFixed(1)}%)`, 'total', tm.toFixed(0) + 's', 'moved avg', (dist / n).toFixed(2) + 'm', 'bare grabs', (bare / grabs * 100).toFixed(0) + '%'); console.log(bad.slice(0, 12).join(' | '));
