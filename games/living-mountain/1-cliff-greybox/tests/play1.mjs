// 真的按鍵盤和滑鼠玩第 1 步
import { open } from './lib.mjs'; const { b, p } = await open({ live: 1, w: 640, h: 360, q: '?q=low' });
const st = () => p.evaluate(() => { const m = gb.sim.me; return { t: +gb.sim.t.toFixed(2), mode: m.mode, x: +m.x.toFixed(2), y: +m.y.toFixed(2), z: +m.z.toFixed(2), stam: Math.round(m.stam), st: gb.state, lock: !!document.pointerLockElement, h: m.h.map(h => h.on ? h.kind : '-').join() }; });
await p.click('#go'); await p.waitForTimeout(300); console.log(await st());
await p.keyboard.down('w'); await p.waitForTimeout(1500); await p.mouse.move(300, 200); await p.mouse.down(); for (let i = 0; i < 8; i++) { await p.waitForTimeout(700); console.log(JSON.stringify(await st())); }
await p.keyboard.down('Space'); await p.waitForTimeout(120); await p.keyboard.up('Space'); for (let i = 0; i < 4; i++) { await p.waitForTimeout(250); console.log(JSON.stringify(await st())); }
await p.mouse.up(); await p.waitForTimeout(1500); console.log(JSON.stringify(await st()), await p.textContent('#why')); await p.screenshot({ path: '/tmp/shots/live.png' });
console.log(await p.evaluate(() => new Promise(r => { let n = 0, t0 = performance.now(); const f = () => { if (++n < 60) requestAnimationFrame(f); else r('fps ' + (60000 / (performance.now() - t0)).toFixed(1) + ' calls ' + gb.view.r.info.render.calls + ' tris ' + gb.view.r.info.render.triangles); }; requestAnimationFrame(f); })));
await b.close();
