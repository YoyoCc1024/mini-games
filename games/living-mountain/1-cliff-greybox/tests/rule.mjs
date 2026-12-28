// 震動時的規則：抓緊不花體力、伸手被甩開、最高點起跳跳得更遠、小顫動、動作前後手點不變
import { buildTest } from '../js/wall.js'; import { Sim } from '../js/sim.js'; import { Bot } from '../js/bot.js';
const wall = buildTest(); const D = 120;
const climbTo = (sim, x, y) => { const b = new Bot(sim, [{ walk: 1, x, z: 1 }, { x, y }]); for (let i = 0; i < 40 * D && b.i < 2; i++) sim.step(b.tick()); return b; };
const snap = () => JSON.stringify([wall.holds.map(h => [h.x, h.y, h.z, h.hw]), wall.boxes.map(b => [b.x0, b.x1, b.y0, b.y1, b.z0, b.z1]), wall.platforms]);
const S0 = snap();
{ // 1 抓緊不動，經過整個震動
  const s = new Sim(wall, 3); climbTo(s, -3.4, 3.4); const h = { mx: 0, my: 0, yaw: 0, pitch: .3, grip: true, jump: false }; for (let i = 0; i < 60; i++) s.step(h); s.me.stam = 60; const a = s.me.stam, y = s.me.y; s.mt.start('heave'); const w0 = s.me.stam; while (s.mt.ev && !s.mt.pinned) s.step(h); const w1 = s.me.stam; let lull = 0; while (s.mt.ev && s.mt.ev.t < s.mt.ev.run) s.step(h); console.log('hold still: before', a.toFixed(1), 'after 9.6 s warning', w1.toFixed(1), 'after heaves', s.me.stam.toFixed(1), 'mode', s.me.mode, 'dy', (s.me.y - y).toFixed(3));
}
for (const kind of ['solid', 'loose', 'wet']) { // 2 一直往上爬，不理會震動
  const s = new Sim(wall, 3), X = { solid: -3.4, loose: 3.4, wet: 0 }[kind]; const line = wall.holds.filter(h => h.kind === kind && h.n === 0).sort((a, b) => a.y - b.y); const x = line[2].x; climbTo(s, x, 2.6); s.mt.start('heave'); s.mt.ev.t = 9.5; const ev = []; const h = { mx: 0, my: 1, yaw: 0, pitch: .4, grip: true, jump: false }; let t = 0; while (s.mt.ev && s.mt.ev.t < s.mt.ev.run && t < 25) { s.step(h); t += 1 / D; for (const e of s.events) if (/fall|thrown|slip|letgo|lost|land/i.test(e.type)) ev.push(`${e.type}:${e.cause || e.kind || ''}@${s.mt.ev ? s.mt.ev.t.toFixed(1) : ''}`); s.events.length = 0; } console.log('climb through on', kind, 'x', x.toFixed(1), '→ y', s.me.y.toFixed(2), 'stam', s.me.stam.toFixed(0), 'mode', s.me.mode, ev.join(' '));
}
{ // 3 小顫動
  const s = new Sim(wall, 3); climbTo(s, -3.4, 3.4); const h = { mx: 0, my: 0, yaw: 0, pitch: .3, grip: true, jump: false }; s.me.stam = 80; s.mt.start('shiver'); while (s.mt.ev) s.step(h); console.log('shiver while hanging: 80 →', s.me.stam.toFixed(1));
}
console.log('holds unchanged', snap() === S0);
