import { open, sheet } from './lib.mjs'; const { b, p } = await open(); const f = [];
const snap = async n => { const q = `/tmp/shots/h_${n}.png`; await p.screenshot({ path: q }); f.push(q); };
const still = { mx: 0, my: 0, grip: true, jump: false };
const hang = async (path, T, looks) => { await p.evaluate(({ path, T }) => { gb.sim.reset(); gb.bot = new Bot(gb.sim, path); adv(T); }, { path, T }); for (const [y, pt] of looks) { await p.evaluate(({ y, pt }) => { const i = { mx: 0, my: 0, yaw: y, pitch: pt, grip: true, jump: false }; gb.steps(100, () => i); for (let k = 0; k < 20; k++) gb.frame(1 / 60, 1, i); }, { y, pt }); await snap(f.length); } };
await hang([{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.4 }, { x: -2.9, y: 7.3 }], 4.4, [[0, .1], [0, .6], [.7, .3], [0, -1.1]]);
await hang([{ walk: 1, x: 4.4, z: 1 }, { x: 4.0, y: 5.2 }], 3.9, [[0, .15]]);
await hang([{ walk: 1, x: 7.2, z: 1 }, { x: 7.4, y: 9.6 }], 4.2, [[0, .15]]);
await hang([{ walk: 1, x: -9, z: 1 }, { x: -9, y: 9.6 }], 5, [[0, .15]]);
await sheet(f, '/tmp/sheet.png'); await b.close();
