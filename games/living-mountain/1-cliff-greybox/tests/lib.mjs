import { createRequire } from 'module'; import fs from 'fs'; const { chromium } = createRequire(import.meta.url)('playwright');
export async function open(o = {}) {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: o.w || 960, height: o.h || 540 }, deviceScaleFactor: o.dpr || 1 });
  p.on('console', m => { const t = m.text(); if (!/GPU stall|GL Driver/.test(t)) console.log('page:', t); }); p.on('pageerror', e => console.log('ERR', e.message, e.stack?.split('\n')[1]));
  if (o.live && o.nolock !== false) await p.addInitScript(() => { HTMLCanvasElement.prototype.requestPointerLock = undefined; }); // 無頭瀏覽器鎖定指標時會自己把位移抵銷，改走遊戲的備用路徑
  if (o.init) await p.addInitScript(o.init);
  await p.goto((o.url || 'http://localhost:8123/') + (o.q || '')); await p.waitForFunction(() => window.gb); 
  if (!o.live) await p.evaluate(async () => { gb.manual = true; document.getElementById('start').hidden = true; if (!location.search.includes('hud')) document.getElementById('hud').hidden = true; else document.getElementById('hud').hidden = false; const { Bot } = await import('/js/bot.js'); window.Bot = Bot; window.adv = (T, f, look, tail = 40) => { const n = Math.round((T - gb.sim.t) * 120); for (let k = 0; k < n; k++) { gb.steps(1, f || (() => gb.bot.tick())); if (k % 2 === 0) { if (n - k < tail) gb.frame(1 / 60, 1, gb.bot?.inp || gb.inp); else gb.view.arms.update(1 / 60, gb.sim.me, gb.view.body, gb.view.cam, { load: gb.sim.mt.load, grip: true }); } } if (look) { const i = { ...(gb.bot?.inp || gb.inp) }; i.yaw = look[0]; i.pitch = look[1]; for (let q = 0; q < 8; q++) gb.frame(1 / 60, 1, i); } }; });
  return { b, p };
}
export async function sheet(files, out, W = 2, w = 800) {
  const { execFileSync } = await import('child_process');
  execFileSync('python3', ['-c', `
import sys
from PIL import Image
f=sys.argv[4:];W=int(sys.argv[2]);w=int(sys.argv[3]);ims=[Image.open(x).convert('RGB') for x in f];h=int(ims[0].height*w/ims[0].width);H=(len(ims)+W-1)//W
o=Image.new('RGB',(w*W,h*H))
for i,m in enumerate(ims): o.paste(m.resize((w,h),Image.LANCZOS),((i%W)*w,(i//W)*h))
o.save(sys.argv[1])`, out, String(W), String(w), ...files]);
}
