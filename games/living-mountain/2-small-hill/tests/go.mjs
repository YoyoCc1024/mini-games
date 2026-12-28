import { R } from './routes.mjs'; import { buildTrial } from '../js/map.js'; import { Sim } from '../js/sim.js'; import { Bot } from './bot.mjs';
const map = buildTrial();
const want = process.argv[2] ? process.argv[2].split(',') : Object.keys(R); for (const k of want) { const s = new Sim(map, 1), b = new Bot(s, R[k]).run(150); console.log(k, b.fail ? 'FAIL ' + b.fail : 'OK', s.t.toFixed(1), 'falls', s.stats.falls, s.events.filter(e => e.type === 'slip').map(e => e.cause + '@' + e.t.toFixed(0)).join(), '\n  ', b.log.join(' | ')); }
