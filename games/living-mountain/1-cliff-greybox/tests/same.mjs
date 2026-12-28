// 每一種山動各跑幾次，動之前、動到最大時、動完之後，三次比對所有抓點、平台、畫出來的岩石頂點、鬆石的位置。node tests/same.mjs [每種幾次]
import { open } from './lib.mjs';
const N = +(process.argv[2] || 2), { b, p } = await open({ w: 320, h: 180, q: '?fixed&q=low' });
const r = await p.evaluate(async N => {
  const w = gb.wall, s = gb.sim, out = [];
  const snap = () => { const a = []; for (const h of w.holds) a.push(h.x, h.y, h.z, h.hw, h.dep); for (const q of w.boxes) a.push(q.x0, q.x1, q.y0, q.y1, q.z0, q.z1); let n = a.length, verts = 0;
    const W = gb.view.world; gb.view.scene.updateMatrixWorld(true);
    for (const o of [W.rock, W.loose.mesh]) { const g = o.geometry.attributes.position.array; verts += g.length / 3; for (let i = 0; i < g.length; i++) a.push(g[i]); for (const e of o.matrixWorld.elements) a.push(e); if (o.instanceMatrix) for (const e of o.instanceMatrix.array) a.push(e); }
    return { a, n, verts }; };
  const diff = (x, y) => { let d = x.a.length === y.a.length ? 0 : 1e9, m = 0; for (let i = 0; i < x.a.length; i++) { const k = Math.abs(x.a[i] - y.a[i]); if (k > 0) d++; if (k > m) m = k; } return d + (m ? ` (最大差 ${m})` : ''); };
  s.reset(9); s.mt.schedule = () => { }; const I = { mx: 0, my: 0, yaw: Math.PI, pitch: 0, grip: false, jump: false };
  for (let i = 0; i < 240; i++) gb.steps(1, () => I);
  for (const kind of ['shiver', 'heave', 'fall']) for (let k = 0; k < N; k++) { gb.events(); const A = snap(); let mids = 0, worst = 0, guard = 0; s.mt.start(kind);
    while (s.mt.ev && guard++ < 14000) { gb.steps(1, () => I); if (guard % 2 === 0) gb.events(); if (guard % 60 === 0) gb.frame(1 / 60, 1, I); if (guard % 120 === 0) { const m = snap(); mids++; for (let i = 0; i < m.a.length; i++) if (m.a[i] !== A.a[i]) worst++; } }
    gb.events(); gb.frame(1 / 60, 1, I); const Z = snap(); out.push([kind, k + 1, '長度', (guard / 120).toFixed(1) + 's', '動的途中每秒比對', mids + ' 次，不同的數字', worst, '動完之後', diff(A, Z), '比對的數字', A.a.length, '岩石頂點', A.verts].join(' ')); }
  return { out, log: gb.check.log.slice(), text: gb.check.text(), holds: w.holds.length, boxes: w.boxes.length };
}, N);
console.log(r.out.join('\n')); console.log('遊戲自己的比對', JSON.stringify(r.log), r.text, '抓點', r.holds, '岩塊', r.boxes); await b.close();
