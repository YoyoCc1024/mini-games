// 找出容易掉的地方：多個種子 × 多種反應速度。node tests/spots.mjs USE 8,12 1,2,3
import * as R from '../js/routes.js'; import { Sim } from '../js/sim.js'; import { Bot } from '../js/bot.js'; import { buildWall } from '../js/wall.js';
const wall = buildWall(), [, , name, hzs, seeds, lim] = process.argv, spot = {}, T = []; let n = 0, ok = 0;
for (const hz of hzs.split(',').map(Number)) for (const seed of seeds.split(',').map(Number)) {
  const s = new Sim(wall, seed), b = new Bot(s, R[name], { live: true }), every = Math.round(120 / hz); let I = { ...b.inp }, k = seed; n++;
  while (s.t < (+lim || 420) && !s.done) { if (k++ % every === 0) { const q = b.tick(); I = { ...q, mx: Math.abs(q.mx) > .35 ? Math.sign(q.mx) : 0, my: Math.abs(q.my) > .35 ? Math.sign(q.my) : 0 }; } const px = s.me.x, py = s.me.y; s.step(I); for (const e of s.events) if (e.type === 'slip' || e.type === 'swept') { const id = `${e.cause || 'swept'} x${px.toFixed(0)} y${py.toFixed(0)} wp${b.i} ${JSON.stringify(b.path[b.i])}`; spot[id] = (spot[id] || 0) + 1; } s.events.length = 0; }
  if (s.done) { ok++; T.push(s.doneT.toFixed(0) + '/' + s.stats.falls); } else T.push('x@' + s.me.y.toFixed(0)); }
console.log(name, `${ok}/${n}`, T.join(' ')); console.log(Object.entries(spot).sort((a, b) => b[1] - a[1]).slice(0, 14).map(q => q[1] + '  ' + q[0]).join('\n'));
