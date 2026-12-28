// 用真的鍵盤滑鼠玩第 2 步：抓緊撐過第一下，第二下最高點放手跳
import { live, drive } from './live.mjs'; const L = await live({ w: 800, h: 450 });
const R = async (n, path, T = 60, pre = '') => { const r = await drive(L, `${pre};gb.bot = new Bot(gb.sim, ${JSON.stringify(path)}, { live: true }); gb.bot.inp.yaw = gb.inp.yaw; gb.bot.inp.pitch = gb.inp.pitch;`, T); console.log(n, 't', r.t.toFixed(1), 'wp', r.wp + '/' + r.n, 'at', r.x.toFixed(1), r.y.toFixed(1), 'st', r.st.toFixed(0), 'hz', r.hz.toFixed(0), JSON.stringify(r.grabs), r.log.join(' | ')); return r; };
await R('climb', [{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.2 }]);
const y0 = await L.p.evaluate(() => { gb.sim.mt.start('heave'); gb.sim.mt.ev.t = 5; return gb.sim.me.y; });
await R('leap at the top', [{ leap: { x: -3.2, y: 6.6 }, q: .5 }], 40);
console.log('y', y0.toFixed(2), '→', (await L.p.evaluate(() => gb.sim.me.y)).toFixed(2)); await L.p.screenshot({ path: '/tmp/shots/live2.png' }); await L.b.close();
