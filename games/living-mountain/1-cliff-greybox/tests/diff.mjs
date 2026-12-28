// 臉貼岩壁、手不動：每 0.1 秒畫面有幾成像素變了（只跑第一下） node tests/diff.mjs 連接埠
import { open } from './lib.mjs'; import { execFileSync } from 'child_process';
const port = process.argv[2], { b, p } = await open({ w: 480, h: 270, q: '?fixed&q=low', url: `http://localhost:${port}/` }), f = [], info = [];
await p.evaluate(() => { const s = gb.sim; s.reset(5); s.mt.schedule = () => { }; const m = s.me; m.x = -16.8; m.y = 12.2; m.z = 1; m.mode = 'air'; m.airT = 1; m.peak = m.y; window.I = { mx: 0, my: 0, yaw: 0, pitch: .3, grip: true, jump: false }; for (let i = 0; i < 240; i++) gb.steps(1, () => I); s.mt.start('heave'); const S = s.mt.ev.segs[0]; window.S0 = S; s.mt.ev.t = S.t0 - .9; for (let i = 0; i < 20; i++) gb.frame(1 / 60, 1, I); });
for (let k = 0; k < 66; k++) { info.push(await p.evaluate(() => { const rr = gb.view.r, r = rr.render; for (let j = 0; j < 6; j++) { gb.steps(2, () => I); gb.events(); if (j < 5) rr.render = () => { }; gb.frame(1 / 60, 1, I); rr.render = r; } const M = gb.sim.mt; return `${(M.ev.t - S0.t0).toFixed(1)} ${M.phase || '前'}`; })); const o = `/tmp/shots/d${port}_${String(k).padStart(2, '0')}.png`; await p.screenshot({ path: o }); f.push(o); }
await b.close();
const out = execFileSync('python3', ['-c', `
import sys
from PIL import Image, ImageChops
f=sys.argv[1:];p=None
for x in f:
    i=Image.open(x).convert('L')
    if p: h=ImageChops.difference(i,p).histogram();print('%.0f'%(100*sum(h[11:])/sum(h)))
    else: print(0)
    p=i`, ...f]).toString().trim().split('\n'); console.log(out.map((q, i) => info[i] + ' ' + q).join('\n'));
