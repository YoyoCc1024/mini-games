import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
export async function open(o = {}) {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }), p = await b.newPage({ viewport: { width: o.w || 960, height: o.h || 540 }, deviceScaleFactor: o.dpr || 1 });
  p.on('console', m => { const t = m.text(); if (!/GPU stall|GL Driver/.test(t)) console.log('page:', t); }); p.on('pageerror', e => console.log('ERR', e.message, e.stack?.split('\n')[1])); if (o.live && o.nolock !== false) await p.addInitScript(() => { HTMLCanvasElement.prototype.requestPointerLock = undefined; });
  await p.goto((o.url || 'http://localhost:8123/') + (o.q || '?fixed')); await p.waitForFunction(() => window.gb, null, { timeout: 90000 }); if (!o.live) await p.evaluate(() => { gb.manual = true; document.getElementById('start').hidden = true; document.getElementById('hud').hidden = !location.search.includes('hud'); }); return { b, p };
}
export async function sheet(files, out, W = 2, w = 800) { const { execFileSync } = await import('child_process'); execFileSync('python3', ['-c', `
import sys
from PIL import Image
f=sys.argv[4:];W=int(sys.argv[2]);w=int(sys.argv[3]);ims=[Image.open(x).convert('RGB') for x in f];h=int(ims[0].height*w/ims[0].width);H=(len(ims)+W-1)//W
o=Image.new('RGB',(w*W,h*H))
for i,m in enumerate(ims): o.paste(m.resize((w,h),Image.LANCZOS),((i%W)*w,(i//W)*h))
o.save(sys.argv[1])`, out, String(W), String(w), ...files]); }
