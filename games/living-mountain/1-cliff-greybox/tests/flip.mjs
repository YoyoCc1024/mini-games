// 連續畫面：看手怎麼伸、抓、拉
import { open, sheet } from './lib.mjs'; const { b, p } = await open({ w: 640, h: 360 });
const which = process.argv[2] || 'climb', f = [];
const S = {
  climb: { path: [{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.4 }, { x: -2.9, y: 7.3 }], t0: 3.4, dt: .09, n: 16, look: [.05, .55] },
  mantle: { path: [{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.4 }, { x: -2.9, y: 7.3 }, { x: -1, y: 7.4, top: 1 }], t0: 8.6, dt: .16, n: 16 },
  wet: { path: [{ walk: 1, x: 4.4, z: 1 }, { x: 4.0, y: 5.2 }], t0: 3.4, dt: .09, n: 16, look: [0, .5] },
}[which];
await p.evaluate(({ S }) => { gb.sim.reset(); gb.bot = new Bot(gb.sim, S.path); adv(S.t0); }, { S });
for (let i = 0; i < S.n; i++) { await p.evaluate(({ S }) => { const n = Math.round(S.dt * 120); for (let k = 0; k < n; k++) { gb.steps(1, () => { const q = gb.bot.tick(); if (S.look) { q.yaw = S.look[0]; q.pitch = S.look[1]; } return q; }); if (k % 2) { gb.events(); gb.view.arms.update(1 / 60, gb.sim.me, gb.view.body, gb.view.cam, { load: 1, grip: true }); } } gb.frame(1 / 60, 1, gb.bot.inp); }, { S }); const q = `/tmp/shots/f_${which}_${String(i).padStart(2, '0')}.png`; await p.screenshot({ path: q }); f.push(q); }
await sheet(f, `/tmp/flip_${which}.png`, 4, 480); await b.close();
