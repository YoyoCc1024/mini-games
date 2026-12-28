import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.env.OUT || '/tmp/shots'; import fs from 'fs'; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }); p.on('console', m => console.log('page:', m.text())); p.on('pageerror', e => console.log('ERR', e.message));
await p.goto('http://localhost:8123/'); await p.waitForFunction(() => window.gb); await p.evaluate(async () => { gb.manual = true; const { Bot } = await import('/js/bot.js'); window.Bot = Bot; });
const go = async (name, path, times, look) => {
  await p.evaluate(({ path }) => { gb.sim.reset(); gb.bot = new Bot(gb.sim, path); }, { path });
  let t = 0; for (const T of times) { await p.evaluate(({ T, look }) => { const n = Math.round((T - gb.sim.t) * 120); for (let k = 0; k < n; k++) { gb.steps(1, () => gb.bot.tick()); if (k % 2 === 0) gb.view.arms.update(1 / 60, gb.sim.me, gb.view.body, gb.view.cam, { load: 1, grip: true }); if (n - k < 30 && k % 2 === 0) gb.frame(1 / 60, 1, gb.bot.inp); } const i = { ...gb.bot.inp }; if (look) { i.yaw = look[0]; i.pitch = look[1]; } for (let q = 0; q < 6; q++) gb.frame(1 / 60, 1, i); }, { T, look }); await p.screenshot({ path: `${out}/${name}_${T.toFixed(2)}.png` }); }
};
await go('a', [{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.4 }, { x: -2.9, y: 7.3 }, { x: -1, y: 7.4, top: 1 }], [.1, 1.9, 2.8, 3.8]);
await go('w', [{ walk: 1, x: 4.4, z: 1 }, { x: 4.0, y: 5.2 }, { x: 3.7, y: 7.3 }], [4]);
await go('l', [{ walk: 1, x: 7.2, z: 1 }, { x: 7.4, y: 9.6 }], [4.5]);
await b.close();
