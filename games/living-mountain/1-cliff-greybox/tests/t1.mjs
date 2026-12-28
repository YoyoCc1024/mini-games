import { buildTest } from '../js/wall.js'; import { Sim } from '../js/sim.js'; import { Bot } from '../js/bot.js';
const w = buildTest(); console.log('holds', w.holds.length, 'dropped', w.dropped.length, w.holds.filter(h=>h.kind==='edge').map(h=>`${h.n}:${h.x.toFixed(1)},${h.y},${h.z.toFixed(1)} w${(h.hw*2).toFixed(1)}`).join(' | '));
function run(name, path, T = 60) {
  const s = new Sim(w), b = new Bot(s, path), g = {}; let ev = [];
  while (s.t < T && b.i < path.length) { s.step(b.tick()); for (const e of s.events) { ev.push(e); if (e.type === 'grab') g[e.kind] = (g[e.kind] || 0) + 1; } s.events.length = 0; }
  const m = s.me; console.log(name, 't', s.t.toFixed(1), 'wp', b.i + '/' + path.length, 'pos', m.x.toFixed(2), m.y.toFixed(2), m.z.toFixed(2), m.mode, 'stam', m.stam.toFixed(0), JSON.stringify(g), ev.filter(e => !['grab', 'reach'].includes(e.type)).map(e => e.t.toFixed(1) + e.type + (e.cause ? ':' + e.cause : '')).join(' '));
}
run('solid→A→B', [{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.4 }, { x: -2.9, y: 7.3 }, { x: -1, y: 7.4, top: 1 }, { rest: 1 }, { walk: 1, x: -.6, z: 1 }, { x: .4, y: 9.2 }, { x: 1.4, y: 12.3 }, { x: 3, y: 12.5, top: 1 }, { rest: 1 }]);
run('wet', [{ walk: 1, x: 4.4, z: 1 }, { x: 4.0, y: 5.2 }, { x: 3.7, y: 7.3 }, { x: 2, y: 7.4, top: 1 }, { rest: 1 }]);
run('loose', [{ walk: 1, x: 7.2, z: 1 }, { x: 7.4, y: 9.6 }, { x: 7, y: 12.2 }, { x: 5, y: 12.5, top: 1 }]);
run('bare', [{ walk: 1, x: -9, z: 1 }, { x: -9, y: 12 }]);
run('corner', [{ walk: 1, x: -10, z: 1 }, { x: -10, y: 4 }, { x: -16, y: 4 }]);
