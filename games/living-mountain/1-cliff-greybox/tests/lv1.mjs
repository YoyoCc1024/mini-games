import { live } from './live.mjs'; const L = await live(); const { p } = L;
await p.evaluate(() => { window.MM = []; addEventListener('mousemove', e => MM.push([e.movementX, e.movementY, e.clientX, e.isTrusted]), true); });
for (const x of [300, 340, 400, 350]) { await p.mouse.move(x, 150); await p.waitForTimeout(80); }
console.log(JSON.stringify(await p.evaluate(() => [MM, gb.inp.yaw, gb.set.sens]))); await L.b.close();
