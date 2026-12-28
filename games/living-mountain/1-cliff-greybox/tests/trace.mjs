import { buildTest } from '../js/wall.js'; import { Sim } from '../js/sim.js'; import { Bot } from '../js/bot.js';
const w = buildTest();
const s = new Sim(w), b = new Bot(s, [{ walk: 1, x: -3.2, z: 1 }, { x: -3.4, y: 3.4 }, { x: -2.9, y: 7.3 }, { x: -1, y: 7.4, top: 1 }]);
console.log(w.holds.filter(h=>h.kind==='solid'&&h.x<-1.5).map(h=>h.x.toFixed(2)+','+h.y.toFixed(2)+' w'+(h.hw*2).toFixed(2)).join(' | '));
let last=0;
while (s.t < 16 && b.i < b.path.length) { s.step(b.tick()); const m=s.me; for (const e of s.events) if (e.type!=='reach'||1) console.log(e.t.toFixed(2), e.type, e.i??'', e.kind??e.cause??'', 'body', m.x.toFixed(2), m.y.toFixed(2), 'hands', m.h.map(h=>h.on?h.x.toFixed(2)+','+h.y.toFixed(2)+h.kind[0]:'-').join(' '), 'st', m.stam.toFixed(0), m.blocked||''); s.events.length=0;}
