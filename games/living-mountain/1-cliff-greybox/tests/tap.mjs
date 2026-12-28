// 最高點按一下 W（0.08 秒）能把自己拉上去多少；變重時按住 W 兩秒爬多少。開和關各一次。node tests/tap.mjs
import { Sim } from '../js/sim.js'; import { buildWall } from '../js/wall.js'; const wall = buildWall();
const at = [[-16.8, 12.2], [-16.8, 10.6], [-6, 10], [12.6, 60], [-2.4, 9.2], [-9, 20], [8, 30]];
for (const move of [true, false]) for (const [x, y] of at) {
  const s = new Sim(wall, 5); s.opt.move = move; s.mt.schedule = () => { }; const m = s.me, I = { mx: 0, my: 0, yaw: 0, pitch: .3, grip: true, jump: false }; Object.assign(m, { x, y, z: 1, mode: 'air', airT: 1, peak: y }); for (let i = 0; i < 240; i++) s.step(I); if (m.mode !== 'climb') { console.log(x, y, '抓不到'); continue; }
  s.mt.start('heave'); const g = s.mt.ev.segs[0]; s.mt.ev.t = g.t0 - .1; const run = (T, my) => { I.my = my; while (s.mt.ev.t < T) s.step(I); }; run(g.t0 + .4, 0); const a = m.by; run(g.t0 + 1.6, 1); const b = m.by; run(g.t0 + g.lift + .2, 0); const c = m.by; run(g.t0 + g.lift + .28, 1); run(g.t0 + g.lift + 1, 0); const d = m.by; run(g.end + .3, 0); console.log(move ? '開' : '關', x, y, `變重時按 1.2 秒 ${(b - a).toFixed(2)}｜按一下 ${(d - c).toFixed(2)}｜之後 ${(m.by - c).toFixed(2)} ${m.mode} 滑 ${s.stats.slips || 0} 體力 ${m.stam.toFixed(0)}`);
}
