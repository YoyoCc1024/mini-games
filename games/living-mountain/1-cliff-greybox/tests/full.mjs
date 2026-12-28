// 在真的瀏覽器裡，用真的鍵盤和滑鼠從山腳爬到山頂：node tests/full.mjs HOLD|USE [上限秒] [額外網址參數]
import { live, drive } from './live.mjs'; import * as R from '../js/routes.js'; import fs from 'fs';
const k = process.argv[2], T = +(process.argv[3] || 540), L = await live({ w: 400, h: 225, q: '?q=low' + (process.argv[4] || '') });
if (process.env.PRE) await L.p.evaluate(process.env.PRE);
await L.p.evaluate(() => { const w = gb.wall, s = gb.sim; window.POS = () => JSON.stringify([w.holds.map(h => [h.x, h.y, h.z, h.hw, h.dep]), w.boxes.map(b => [b.x0, b.x1, b.y0, b.y1, b.z0, b.z1])]); window.P0 = POS(); });
const r = await drive(L, `gb.bot = new Bot(gb.sim, ${JSON.stringify(R[k])}, { live: true }); gb.bot.inp.yaw = gb.inp.yaw; gb.bot.inp.pitch = gb.inp.pitch;`, T, 15);
const same = await L.p.evaluate(() => POS() === P0); console.log(k, r.done ? 'SUMMIT' : 'NOT DONE', 'game time', r.t.toFixed(1), 'falls', r.falls, 'wp', r.wp + '/' + r.n, 'hz', r.hz.toFixed(0), 'holds same', same, JSON.stringify(r.grabs)); console.log(r.log.join(' | ')); await L.p.screenshot({ path: `/tmp/shots/full_${k}.png` }); await L.b.close();
