import { live, drive } from './live.mjs'; const L = await live();
const R = async (n, path, T = 40) => { const r = await drive(L, `gb.bot = new Bot(gb.sim, ${JSON.stringify(path)}, { live: true }); gb.bot.inp.yaw = gb.inp.yaw; gb.bot.inp.pitch = gb.inp.pitch;`, T); console.log(n, 't', r.t.toFixed(1), 'wp', r.wp + '/' + r.n, 'at', r.x.toFixed(1), r.y.toFixed(1), 'st', r.st.toFixed(0), 'hz', r.hz.toFixed(0), JSON.stringify(r.grabs), r.log.join(' | ')); };
await R('solid to A', [{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.4 }, { x: -2.9, y: 7.3 }, { x: -1, y: 7.4, top: 1 }, { rest: 1 }]);
await R('A to B', [{ walk: 1, x: -.6, z: 1 }, { x: .4, y: 9.2 }, { x: 1.4, y: 12.3 }, { x: 3, y: 12.5, top: 1 }, { rest: 1 }]);
await L.p.screenshot({ path: '/tmp/shots/live1.png' });
await L.b.close();
