// 滑鼠鎖定的各種情況：Safari 式的拒絕（只送事件）、Chrome 式的拒絕（回報錯誤）、可以鎖定。每種都要能轉頭。node tests/lock.mjs
import { open } from './lib.mjs';
const kinds = {
  'Safari 式拒絕': () => { HTMLCanvasElement.prototype.requestPointerLock = function () { window.TRY = (window.TRY || 0) + 1; setTimeout(() => document.dispatchEvent(new Event('pointerlockerror')), 15); }; },
  'Chrome 式拒絕': () => { HTMLCanvasElement.prototype.requestPointerLock = function () { window.TRY = (window.TRY || 0) + 1; setTimeout(() => document.dispatchEvent(new Event('pointerlockerror')), 15); return Promise.reject(new DOMException('no', 'NotAllowedError')); }; },
  '真的鎖定': null,
};
await Promise.all(Object.entries(kinds).map(async ([k, init]) => {
  const { b, p } = await open({ live: 1, nolock: false, w: 480, h: 270, q: '?q=low&fixed', init }); const Y = () => p.evaluate(() => gb.inp.yaw); await p.waitForTimeout(300); await p.mouse.move(240, 135); await p.click('#go'); await p.waitForFunction(() => gb.state === 'play'); await p.waitForTimeout(1900);
  const locked = await p.evaluate(() => !!document.pointerLockElement), y0 = await Y(); await p.mouse.move(200, 135); await p.waitForTimeout(200); await p.mouse.move(280, 135, { steps: 6 }); await p.waitForTimeout(300); const y1 = await Y(); await p.mouse.down(); await p.waitForTimeout(150); const grip = await p.evaluate(() => gb.inp.grip); await p.mouse.up();
  await p.keyboard.press('Escape'); await p.waitForTimeout(300); if (locked) await p.evaluate(() => document.exitPointerLock()); await p.waitForTimeout(200); const st = await p.evaluate(() => gb.state); await p.click('#resume'); await p.waitForTimeout(1900); const st2 = await p.evaluate(() => [gb.state, !!document.pointerLockElement]);
  console.log(k, '鎖住', locked, '要求鎖定', await p.evaluate(() => window.TRY || '-'), '次｜轉頭', (y1 - y0).toFixed(2), '｜左鍵抓', grip, '｜Esc 後', st, '｜繼續後', st2.join(' ')); await b.close();
}));
