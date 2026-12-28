// 大震動的畫面：在某條路的某一秒開始，拍每個階段
import { open, sheet } from './lib.mjs'; import { R } from './routes.mjs'; const [, , route = 'A', at = 9, out = '/tmp/hv.png'] = process.argv, { b, p } = await open({ w: 960, h: 540 });
await p.evaluate(async ([r, at]) => { const { Bot } = await import('/tests/bot.mjs'); window.bot = new Bot(gb.sim, r); while (gb.sim.t < at) { gb.view.snap(); bot.step(); } gb.events(); gb.sim.mt.start('heave'); }, [R[route], +at]);
const f = []; let last = '', n = 0; for (let k = 0; k < 1500 && f.length < 16; k++) {
  const s = await p.evaluate(() => { const m = gb.sim.me, M = gb.sim.mt; for (let i = 0; i < 4; i++) { gb.view.snap(); gb.sim.step({ mx: 0, my: 0, yaw: bot.yaw, pitch: bot.pitch, grip: true, jump: false }); } const ev = gb.sim.events.map(e => e.type).filter(t => !/grab|reach/.test(t)); gb.events(); gb.frame(4 / 120, 1, { yaw: bot.yaw, pitch: bot.pitch, grip: true }); return { ph: M.phase, t: gb.sim.t.toFixed(2), ev, load: M.load.toFixed(2), st: m.stam.toFixed(0), mode: m.mode, rocks: gb.view.rocks.a.length }; });
  if (s.ev.length) console.log(JSON.stringify(s)); if (s.ev.includes('slam') || s.ev.includes('drop')) n = 12; if (n > 0 && n % 2 === 0) { const o = `/tmp/hv${f.length}.png`; await p.screenshot({ path: o }); f.push(o); } n--; }
await sheet(f, out, 4, 640); await b.close();
