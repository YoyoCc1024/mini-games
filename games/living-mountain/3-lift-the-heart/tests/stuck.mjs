// 找卡住的地方：亂走亂跳亂爬，每隔一陣子停下來試八個方向加跳，都走不開就算卡住。參數：秒、種子起點、種子數
import { buildTrial, LV } from '../js/map.js'; import { Sim } from '../js/sim.js'; import { rng } from '../js/config.js';
const T = +process.argv[2] || 40, S0 = +process.argv[3] || 1, N = +process.argv[4] || 12, map = buildTrial(), found = new Map();
const KEYS = ['mode', 'x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'N', 'U', 'R', 'G', 'bx', 'by', 'bz', 'gap', 'ground', 'gn', 'gr', 'peak', 'noGrab', 'wedge', 'latch', 'airT', 'jumped', 'late', 'leg', 'legV', 'stuckT', 'steep', 'press'];
for (let sd = S0; sd < S0 + N; sd++) for (const st of [[0, 0, 8], [0, LV.t1, 3], [0, LV.t2, -.5]]) {
  const s = new Sim(map, sd), m = s.me, r = rng(sd * 77 + st[1]); Object.assign(m, { x: st[0], y: st[1] + 1.65, z: st[2] }); let yaw = 0, mx = 0, my = 1, g = false, raise = false, act = false;
  for (let i = 0; i < T * 120; i++) {
    if (i % 60 === 0) { yaw = r() < .5 ? yaw + (r() - .5) * 1.2 : r() * 6.28; mx = r() < .3 ? r() * 2 - 1 : 0; my = r() < .92 ? 1 : -1; g = r() < .5; raise = r() < .15; act = r() < .15; }
    s.step({ mx, my, yaw, pitch: .2, grip: g, jump: i % 70 < 8, raise, act }); s.events.length = 0;
    if (i % 240 === 239 && m.mode !== 'climb') { const o = {}; for (const k of KEYS) o[k] = Array.isArray(m[k]) ? m[k].slice() : m[k]; const hs = s.heart.state; let best = 0;
      for (let a = 0; a < 16 && best < .7; a++) { Object.assign(m, o); for (const h of m.h) { h.on = false; h.reach = null; } for (let j = 0; j < 150; j++) { s.step({ mx: 0, my: 1, yaw: a * .3927, pitch: .1, grip: a % 2 === 1 && j > 10, jump: j % 60 > 20 && j % 60 < 28 }); const d = Math.hypot(m.x - o.x, m.z - o.z, m.y - o.y > .9 ? 1 : 0); if (d > best) best = d; } }
      s.events.length = 0; Object.assign(m, o); for (const h of m.h) { h.on = false; h.reach = null; } m.tr = null; if (m.mode === 'climb') m.mode = 'walk'; if (best < .7) { const k = [o.x, o.y - 1.65, o.z].map(v => v.toFixed(1)).join(','); found.set(k, [(found.get(k)?.[0] || 0) + 1, best.toFixed(2), o.mode, hs, m.sp.contacts(o.x, o.y - .6, o.z, .9).slice(0, 4).map(c => (c.r.mover?.name || c.r.tag || '岩') + (c.r.i) + '@' + c.d.toFixed(2)).join(' ')]); break; } }
  } }
console.log([...found].map(([k, v]) => k + ' | ' + v.join(' | ')).join('\n') || '沒找到');
