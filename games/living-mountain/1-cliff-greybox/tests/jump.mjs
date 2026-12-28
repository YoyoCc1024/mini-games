import { buildTest } from '../js/wall.js'; import { Sim } from '../js/sim.js'; import { CFG as C } from '../js/config.js';
const w = buildTest(); const ev = (s, f = e => !['reach'].includes(e.type)) => { const o = s.events.filter(f).map(e => `${e.t.toFixed(2)}${e.type}${e.kind ? ':' + e.kind : ''}${e.cause ? ':' + e.cause : ''}${e.rise !== undefined ? ' rise' + e.rise.toFixed(2) : ''}${e.fall ? ' fall' + e.fall.toFixed(1) : ''}${e.hurt ? ' hurt' + e.hurt.toFixed(0) : ''}`); s.events.length = 0; return o.join(' '); };
function on(x, y, yaw = 0, pitch = 0) { const s = new Sim(w), m = s.me; m.x = x; m.y = y; m.z = 1; m.mode = 'air'; m.yaw = yaw; const I = { mx: 0, my: 0, yaw, pitch, grip: true, jump: false }; for (let i = 0; i < 90; i++) s.step(I); s.events.length = 0; m.stam = 100; return [s, I]; }
{ // 牆上往上跳，抓上面的抓點
  for (const pt of [0, .6, 1.1]) { const [s, I] = on(-3.2, 2.6, 0, pt); const y0 = s.me.y, h0 = s.me.h[0].y; I.jump = true; let pk = y0; for (let i = 0; i < 200; i++) { s.step(I); if (i == 3) I.jump = false; pk = Math.max(pk, s.me.y); } console.log('up pitch', pt, 'y0', y0.toFixed(2), 'peak', (pk - y0).toFixed(2), 'hands', h0.toFixed(2), '→', s.me.h[0].y.toFixed(2), s.me.mode, 'st', s.me.stam.toFixed(0), ev(s)); }
}
{ const [s, I] = on(-3.2, 5.4, .9, .1); I.jump = true; for (let i = 0; i < 260; i++) { s.step(I); if (i == 3) I.jump = false; } console.log('side', s.me.x.toFixed(2), s.me.y.toFixed(2), s.me.mode, ev(s)); }
{ const [s, I] = on(7.3, 6, 0, .2); I.grip = false; let n = 0; while (s.me.mode !== 'walk' || n < 5) { s.step(I); n++; } console.log('drop', (n / 120).toFixed(2) + 's', ev(s), 'max', s.me.max.toFixed(0)); }
{ const [s, I] = on(7.3, 7.2, 0, .2); for (let i = 0; i < 400; i++) s.step(I); console.log('loose hold', s.me.mode, ev(s)); }
{ const [s, I] = on(4.1, 5, 0, .2); for (let i = 0; i < 900; i++) s.step(I); console.log('wet hold', s.me.mode, 'st', s.me.stam.toFixed(0), ev(s)); }
{ const [s, I] = on(-3.2, 5, 0, .2); for (let i = 0; i < 1200; i++) s.step(I); console.log('solid 10s', s.me.mode, 'st', s.me.stam.toFixed(0), ev(s)); }
{ const [s, I] = on(-9, 5, 0, .2); for (let i = 0; i < 1200; i++) s.step(I); console.log('bare 10s', s.me.mode, 'st', s.me.stam.toFixed(0), ev(s)); }
