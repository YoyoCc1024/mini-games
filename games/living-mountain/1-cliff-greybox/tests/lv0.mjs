import { live } from './live.mjs'; const L = await live(); const { p, act } = L;
await p.evaluate(() => { gb.bot = new Bot(gb.sim, [{ walk: 1, x: -3.2, z: 1 }], { live: true }); });
for (let i = 0; i < 14; i++) { const s = await p.evaluate(() => { const i = gb.bot.tick(), m = gb.sim.me; return { i: { ...i }, my: m.yaw, x: m.x, z: m.z, t: gb.sim.t, iy: gb.inp.yaw, st: gb.state, lk: !!document.pointerLockElement, wg: gb.sim.me.mode }; }); console.log(JSON.stringify(s)); await act(s.i); await p.waitForTimeout(60); } await L.b.close();
