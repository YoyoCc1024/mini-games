// 山往下掉的時候手正在半空：大震動區裡每個抓點都試，一直按著往上（或往旁邊）不放。滑多遠、掉多少體力、會不會摔下去受傷。node tests/mid.mjs
import { buildWall } from '../js/wall.js'; import { Sim } from '../js/sim.js'; import { CFG as C } from '../js/config.js';
const w = buildWall(), H = w.holds.filter(h => h.n === 0 && h.kind !== 'edge' && ((h.y > 8.5 && h.y < 20.5) || (h.y > 57.5 && h.y < 69.5))), R = [];
for (const h of H) for (const seg of [0, 1]) for (const dir of [[0, 1], [1, .6], [-1, .6]]) for (const from of [-.9, .2, .6]) {
  const s = new Sim(w, 3 + seg), m = s.me, I = { mx: 0, my: 0, yaw: 0, pitch: .4, grip: true, jump: false }; s.mt.schedule = () => { }; m.x = h.x; m.y = h.y - .1; m.z = h.z + .75; m.mode = 'air'; m.airT = 1; m.foot = m.ground = false; m.peak = m.y; for (let k = 0; k < 60; k++) s.step(I); if (m.mode !== 'climb') continue;
  m.stam = 70; s.mt.start('heave'); const S = s.mt.ev.segs[seg], D = S.t0 + S.lift + S.top; s.mt.ev.t = D + from - 1.0; s.events.length = 0; const y0 = m.y; let sl = 0, hurt = 0, fell = 0, dy = 0, top = m.y, st0 = 0, air = 0, cause = '';
  for (let k = 0; k < 120 * 4; k++) { const on = s.mt.ev.t > D + from - .8 && s.mt.ev.t < D + 1.1; I.mx = on ? dir[0] : 0; I.my = on ? dir[1] : 0; const a = m.y; s.step(I); for (const e of s.events) { if (e.type === 'slide') { sl++; dy = e.D; } if (e.type === 'hurt') { hurt = e.hurt; fell = e.fall; } if (e.type === 'slip') cause = e.cause; } s.events.length = 0; }
  R.push({ h, seg, dir, from, sl, dy, hurt, fell, stam: m.stam, mode: m.mode, cause, y0, y: m.y });
}
const S = R.filter(r => r.sl); console.log(`試了 ${R.length} 次，滑了 ${S.length} 次；滑的距離 ${Math.min(...S.map(r => r.dy)).toFixed(2)}–${Math.max(...S.map(r => r.dy)).toFixed(2)} 公尺；滑完的體力 ${Math.min(...S.map(r => r.stam)).toFixed(0)}–${Math.max(...S.map(r => r.stam)).toFixed(0)}（滑之前約 60–70）`);
const F = R.filter(r => r.hurt || r.mode === 'air'); console.log(`掉下去的 ${F.length} 次，其中受傷 ${F.filter(r => r.hurt).length} 次，最重 ${Math.max(0, ...F.map(r => r.hurt)).toFixed(0)}`);
const G = new Map(); for (const f of F) { const k = `${f.h.kind} ${f.h.x.toFixed(1)},${f.h.y.toFixed(1)}`; if (!G.has(k)) G.set(k, []); G.get(k).push(`${f.dir} ${f.from} ${f.cause} 掉${f.fell.toFixed(1)} 傷${f.hurt.toFixed(0)}${f.sl ? ' 滑過' : ''}`); } for (const [k, v] of G) console.log(' ', k, v.join('｜'));
