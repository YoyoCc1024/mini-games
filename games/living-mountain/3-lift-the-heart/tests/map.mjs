import { buildTrial, STONES, LV } from '../js/map.js'; import { Sim } from '../js/sim.js';
const m = buildTrial(), s = new Sim(m, 1); console.log('rocks', m.rocks.length, 'holds', m.holds.length, 'gate', m.gate, 'spawn', m.spawn);
for (const r of m.movers) { const q = r.mover; const at = e => { }; console.log(q.name, 'c', q.c.map(v => +v.toFixed(2)).join(), 'edges', r.holds.length, 'sick', q.sick, 'top', Math.max(...r.f.flatMap(f => f.v.map(v => v[1]))).toFixed(2), 'front', Math.max(...r.f.flatMap(f => f.v.map(v => v[2]))).toFixed(2), 'off', q.off.map(v => +v.toFixed(2)).join()); }
// 縮著的時候，正面比岩壁凸出多少
for (const r of m.movers) { const q = r.mover, h = m.space.ray(q.c[0], q.c[1], 12, 0, 0, -1, 23), w = q.c[2]; console.log(q.name, 'hit', h?.r === r ? 'self' : h?.r?.tag, h?.z?.toFixed(2)); }
