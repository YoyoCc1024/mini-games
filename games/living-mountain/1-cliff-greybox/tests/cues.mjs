// 關掉聲音、關掉鏡頭晃動，光看畫面，每種預告最早在事情發生前幾秒看得出來。node tests/cues.mjs 姿勢名 "x,y,z,yaw,pitch,抓?" 事件
import { open } from './lib.mjs'; import { execFileSync } from 'child_process'; const [, , name, at, ev] = process.argv; const { b, p } = await open({ w: 480, h: 270, q: '?fixed&q=low' }); const [x, y, z, yaw, pitch, grip] = at.split(',').map(Number), f = [], T = [];
await p.evaluate(({ x, y, z, yaw, pitch, ev, grip }) => { const s = gb.sim; gb.set.motion = false; gb.view.motion = 0; s.reset(5); s.mt.schedule = () => { }; const m = s.me; m.x = x; m.y = y + 1.6; m.z = z; m.lastSafe = { x, y, z }; window.I = { mx: 0, my: 0, yaw, pitch, grip: !!grip, jump: false }; for (let k = 0; k < 700; k++) { gb.steps(2, () => I); gb.events(); gb.view.birds.update(1 / 60, s.mt, m, null); if (k > 660) gb.frame(1 / 60, 1, I); } s.mt.start(ev); }, { x, y, z, yaw, pitch, ev, grip });
const hit = await p.evaluate(ev => ev === 'heave' ? 9.6 : ev === 'fall' ? 10.6 : 3.6, ev), ts = [0.05]; for (let t = ev === 'shiver' ? .3 : .75; t < hit; t += ev === 'shiver' ? .3 : .75) ts.push(t);
for (const t of ts) { await p.evaluate(t => { const s = gb.sim, m = s.me, v = gb.view; while (s.mt.ev && s.mt.ev.t < t) { gb.steps(2, () => I); gb.events(); const left = t - s.mt.ev.t; if (left < .08) gb.frame(1 / 60, 1, I); else { v.sky.lit(1 / 60, s.mt); v.sky.update(1 / 60, s.mt.sky, s.mt.wind, v.cam.position); v.arms.update(1 / 60, m, v.body, v.cam, { load: s.mt.load, grip: I.grip }); v.birds.update(1 / 60, s.mt, m, null); v.pebbles.update(1 / 60, s.mt, m); v.falls.update(1 / 60, s.mt, m, gb.fx); gb.fx.update(1 / 60, s.mt.load); } } }, t); const o = `/tmp/shots/cue_${name}_${ev}_${f.length}.png`; await p.screenshot({ path: o }); f.push(o); }
await b.close();
console.log(execFileSync('python3', ['-c', `
import sys, numpy as np
from PIL import Image
n=sys.argv[1]; hit=float(sys.argv[2]); ts=[float(q) for q in sys.argv[3].split(',')]; fs=sys.argv[4:]
a0=np.asarray(Image.open(fs[0]).convert('RGB')).astype(int); out=[]; first=None; em1=None
for t,f in zip(ts,fs):
    a=np.asarray(Image.open(f).convert('RGB')).astype(int); d=np.abs(a-a0).max(axis=2); ch=(d>18).mean()*100; em=((a[...,0]-a[...,2]>30)&(a[...,0]>70)).mean()*100-((a0[...,0]-a0[...,2]>30)&(a0[...,0]>70)).mean()*100
    out.append(f'{t:.1f}s:{ch:.1f}%/{em:.1f}%')
    if first is None and ch>1: first=t
    if em1 is None and em>.15: em1=t
print(n.ljust(16), '畫面變化>1%% 在事情發生前 %s 秒；看得到餘燼色的光在前 %s 秒' % ('%.1f'%(hit-first) if first is not None else '沒有', '%.1f'%(hit-em1) if em1 is not None else '沒有')); print('   ', ' '.join(out))
`, name + ' ' + ev, String(hit), ts.join(','), ...f]).toString().trim());
