// 平常爬、小顫動、大瀑布有沒有被改到：同一面舊的牆、同一串按鍵，用兩個版本的規則各跑一遍，每一步的位置、體力、手都要一模一樣。
// node tests/calmsame.mjs 舊版資料夾 [路線] ；可以拿「只有鏡頭修好」的那一版來比，因為修鏡頭時走路的算法本來就改過
import { Bot } from '../js/bot.js'; import * as R from '../js/routes.js'; const old = process.argv[2].replace(/\/$/, ''), name = process.argv[3] || 'HOLD', load = async d => { const { buildWall } = await import(d + '/js/wall.js'), { Sim } = await import(d + '/js/sim.js'); return { w: buildWall(), Sim }; };
const A = await load('..'), B = await load(old); A.w = (await load(old)).w; let bad = 0; // 兩邊都用舊的牆，比的是規則
const state = s => { const m = s.me; return [m.x, m.y, m.z, m.vx, m.vy, m.vz, m.stam, m.inj, m.mode, ...m.h.flatMap(h => [h.on ? 1 : 0, h.x, h.y, h.z, h.kind]), s.mt.load, s.mt.sky, s.mt.wind, s.mt.level, s.mt.trickle]; };
for (const [what, every] of [['山都不動', []], ['小顫動，每 20 秒一次', ['shiver', 20]], ['大瀑布，每 70 秒一次', ['fall', 70]]]) for (const seed of [3, 8]) {
  const a = new A.Sim(A.w, seed), b = new B.Sim(B.w, seed), bot = new Bot(a, R[name]); for (const s of [a, b]) s.mt.schedule = () => { }; let first = null, n = 0, ev = 0;
  while (a.t < 420 && !a.done && bot.i < bot.path.length) { if (every.length && Math.round(a.t * 120) % (every[1] * 120) === 1200 && !a.mt.ev) { a.mt.start(every[0]); b.mt.start(every[0]); ev++; } const i = { ...bot.tick() }; a.step({ ...i }); b.step({ ...i }); a.events.length = b.events.length = 0; n++; const p = state(a), q = state(b); if (!first && p.some((v, k) => v !== q[k])) { first = [a.t.toFixed(2), p.findIndex((v, k) => v !== q[k])]; break; } }
  if (first) bad++; console.log(first ? '不一樣' : '一模一樣', name, what, `亂數 ${seed}：${n} 步（${a.t.toFixed(0)} 秒，山動 ${ev} 次）${a.done ? '，到頂' : ''}`, first ? `第一個不同在 ${first[0]} 秒，第 ${first[1]} 項，眼 ${a.me.x.toFixed(2)},${a.me.y.toFixed(2)}` : ''); }
process.exit(bad ? 1 : 0);
