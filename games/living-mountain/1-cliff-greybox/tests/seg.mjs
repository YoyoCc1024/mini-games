// 每一小段爬完剩多少體力（山不動）：node tests/seg.mjs 8,12,20 1,2,3 [路段]
import { Sim } from '../js/sim.js'; import { Bot } from '../js/bot.js'; import { buildWall } from '../js/wall.js'; import { S } from '../js/routes.js';
const wall = buildWall(), hz = (process.argv[2] || '8,12,20').split(',').map(Number), seeds = (process.argv[3] || '1').split(',').map(Number), only = process.argv[4];
const FROM = { start: 0, sweep1: 8, long2: 18.4, short2: 18.4, right3: 30, cave3: 30, long4: 48, short4: 48, sweep5: 57, finish: 67.4 }, P = [];
for (const [k, y0] of Object.entries(FROM)) { let y = y0, seg = []; for (const q of S[k]) { if (q.at !== undefined) { y = q.at; continue; } if (q.hop) { seg = []; continue; } if (q.until || q.float || q.calm) { seg = []; if (q.until) break; continue; } if (q.rest) { if (seg.length > 1) P.push([`${k} ${y}→`, y, seg]); seg = []; continue; } if (q.walk && seg.length === 1 && seg[0].walk) seg = []; seg.push(q); } if (seg.length > 2) P.push([`${k} ${y}→`, y, seg]); }
P.push(['mid 0→8', 0, [{ walk: 1, x: -.6, z: 1 }, { x: -.6, y: 1.6 }, { x: -1, y: 5.9 }, { x: -1.9, y: 6.8 }, { x: -2.1, y: 9.4 }, { x: -3.6, y: 9.7, top: 1 }]]);
for (const [name, y, path] of P) { if (only && !name.includes(only)) continue; const R = [];
  for (const h of hz) for (const seed of seeds) { const s = new Sim(wall, seed); s.mt.schedule = () => { }; const m = s.me; m.x = path[0].x; m.y = y + 1.6; m.z = path[0].z; let bare = 0, grabs = 0;
    const b = new Bot(s, path, { live: true }), every = Math.round(120 / h); let I = { ...b.inp }, k = seed * 3, mn = 100, sl = 0; while (s.t < 40 && b.i < path.length && !sl) { if (k++ % every === 0) { const q = b.tick(); I = { ...q, mx: Math.abs(q.mx) > .35 ? Math.sign(q.mx) : 0, my: Math.abs(q.my) > .35 ? Math.sign(q.my) : 0 }; } s.step(I); mn = Math.min(mn, m.stam); for (const e of s.events) { if (e.type === 'slip') sl = e.cause || 1; if (e.type === 'grab') { grabs++; if (e.kind === 'bare') bare++; } } s.events.length = 0; }
    R.push((sl ? 'X' + sl + '@' + m.y.toFixed(1) : mn.toFixed(0)) + '(' + bare + '/' + grabs + ' ' + s.t.toFixed(0) + 's)'); }
  console.log(name.padEnd(16), R.join(' ')); }
