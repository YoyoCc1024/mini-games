// 天空的動作，面向岩壁時看得到多少：同一瞬間，天空有掉和沒有掉各畫一張，數有幾成像素不一樣。PORT=8120 node tests/skyseen.mjs
import { open } from './lib.mjs'; import { execFileSync } from 'child_process';
const { b, p } = await open({ w: 640, h: 360, q: '?fixed&q=low', url: `http://localhost:${process.env.PORT || 8123}/` });
for (const [n, yaw, pitch] of [['面向岩壁，看著手', 0, .25], ['面向岩壁，抬頭找下一個抓點', 0, .7], ['往旁邊看', 1.2, .2], ['背對岩壁', 2.8, .1]]) {
  await p.evaluate(({ yaw, pitch }) => { const s = gb.sim; s.reset(5); s.mt.schedule = () => { }; const m = s.me; m.x = -16.8; m.y = 12.2; m.z = 1; m.mode = 'air'; m.airT = 1; m.peak = m.y; const J = window.I = { mx: 0, my: 0, yaw, pitch, grip: true, jump: false }, K = { ...J, yaw: 0, pitch: .3 }; for (let i = 0; i < 200; i++) gb.steps(1, () => K); s.mt.start('heave'); const S = s.mt.ev.segs[1], T = S.t0 + S.lift + S.top * .5; while (s.mt.ev.t < T) gb.steps(1, () => K); for (let i = 0; i < 30; i++) gb.frame(1 / 60, 1, J); }, { yaw, pitch });
  const f = []; for (const h of [1, 0]) { await p.evaluate(h => { gb.set.heave = h; const u = gb.view; gb.frame(0, 1, I); }, h); const o = `/tmp/shots/sky_${h}.png`; await p.screenshot({ path: o }); f.push(o); }
  console.log(n.padEnd(14, '　'), execFileSync('python3', ['-c', `
import sys,numpy as np
from PIL import Image
a,b=[np.asarray(Image.open(q).convert('RGB')).astype(int) for q in sys.argv[1:3]]; print('天空往下掉改變了 %.1f%% 的畫面'%((np.abs(a-b).max(axis=2)>8).mean()*100))`, ...f]).toString().trim()); }
await b.close();
