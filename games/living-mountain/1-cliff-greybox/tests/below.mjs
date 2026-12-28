import { open, sheet } from './lib.mjs'; const { b, p } = await open({ w: 960, h: 540 }); const f = [];
const cam = async (x, y, z, yaw, pitch, n) => { await p.evaluate(({ x, y, z, yaw, pitch }) => { const m = gb.sim.me; m.x = x; m.y = y; m.z = z; m.mode = 'walk'; gb.view.snap(); const i = { mx: 0, my: 0, yaw, pitch, grip: false, jump: false }; for (let k = 0; k < 4; k++) gb.frame(1 / 60, 1, i); }, { x, y, z, yaw, pitch }); const q = `/tmp/shots/b_${n}.png`; await p.screenshot({ path: q }); f.push(q); };
await cam(5.6, 1.6, 3.2, 0, .95, 0); await cam(5.6, 1.6, 1.3, 0, 1.15, 1); await cam(1, 1.6, 9, 0, .5, 2); await cam(-1, 7.6, 1.6, .5, .75, 3);
await sheet(f, '/tmp/below.png', 2, 900); await b.close();
