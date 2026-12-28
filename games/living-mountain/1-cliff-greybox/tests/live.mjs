// 用真的滑鼠和鍵盤事件玩。頁面裡的 Bot 只負責「想」，按鍵和滑鼠移動都由瀏覽器送出
import { open } from './lib.mjs';
export async function live(o = {}) {
  const { b, p } = await open({ live: 1, w: o.w || 560, h: o.h || 316, q: o.q ?? '?q=low', url: o.url });
  await p.evaluate(async () => { const { Bot } = await import('/js/bot.js'); window.Bot = Bot; window.LOG = []; const ev = gb.sim.events, push = ev.push; ev.push = function (e) { if (!['reach', 'grab'].includes(e.type)) LOG.push(`${e.t.toFixed(1)} ${e.type}${e.cause ? ':' + e.cause : ''}${e.name ? ':' + e.name : ''}${e.rise > 1.9 ? ' +' + e.rise.toFixed(1) + 'm' : ''}`); else if (e.type === 'grab') { window.G = window.G || {}; G[e.kind] = (G[e.kind] || 0) + 1; } return push.call(this, e); }; });
  const box = p.viewportSize(), cx = box.width / 2, cy = box.height / 2; await p.mouse.move(cx, cy);
  await p.evaluate(() => { document.getElementById('sens').value = 2.5; document.getElementById('sens').dispatchEvent(new Event('input')); });
  await p.focus('#go'); await p.keyboard.press('Enter'); await p.waitForFunction(() => gb.state === 'play');
  const base = await p.evaluate(() => ({ yaw: gb.inp.yaw, pitch: gb.inp.pitch })), S = Math.max(2.5, 7.2 / (.0021 * box.width)), k = .0021 * S, down = {}; await p.evaluate(S => { gb.set.sens = S; }, S);
  const key = async (c, v) => { if (!!down[c] === !!v) return; down[c] = v; v ? await p.keyboard.down(c) : await p.keyboard.up(c); };
  let mdown = !!process.env.NOGRIP, mx = cx, my = cy; // NOGRIP：故意不按左鍵，讓它停在山腳，用來比對同一個畫面的幀率
  const turn = a => Math.atan2(Math.sin(a), Math.cos(a)), nap = ms => new Promise(ok => setTimeout(ok, ms));
  // 每次都看遊戲裡真正的朝向再決定滑鼠要移多少，像真人一樣會修正；滑鼠快出視窗時改從另一邊轉過去
  const act = async (i, cur) => {
    let dx = turn(i.yaw - cur.yaw) / k, x = mx + dx; const full = 2 * Math.PI / k; if (x > box.width - 2) x -= full; else if (x < 2) x += full; x = Math.max(2, Math.min(box.width - 2, x));
    const y = Math.max(2, Math.min(box.height - 2, my - (i.pitch - cur.pitch) / k)), far = Math.abs(x - mx), n = Math.ceil(far / 200);
    if (n > 1) await Promise.all(['w', 'a', 's', 'd'].map(c => key(c, false)));
    if (far > .5 || Math.abs(y - my) > .5) for (let q = 1; q <= n || q === 1; q++) { if (q > 1) await nap(120); await p.mouse.move(mx + (x - mx) * q / Math.max(1, n), my + (y - my) * q / Math.max(1, n)); } mx = x; my = y;
    if (i.grip !== mdown) { mdown = i.grip; i.grip ? await p.mouse.down() : await p.mouse.up(); }
    await Promise.all([key('d', i.mx > .35), key('a', i.mx < -.35), key('w', i.my > .35), key('s', i.my < -.35), key('Space', i.jump)]);
  };
  return { b, p, act, base };
}
export async function drive(L, make, T, every) {
  const { p, act } = L; await p.evaluate(make); const t0 = Date.now(); let n = 0, next = 0;
  for (;;) {
    const s = await p.evaluate(() => { const i = gb.bot.tick(), m = gb.sim.me; return { i: { ...i }, t: gb.sim.t, wp: gb.bot.i, n: gb.bot.path.length, x: m.x, y: m.y, z: m.z, mode: m.mode, st: m.stam, done: gb.sim.done, falls: gb.sim.stats.falls, cur: { yaw: gb.inp.yaw, pitch: gb.inp.pitch } }; });
    await act(s.i, s.cur); n++; if (every && s.t > next) { next = s.t + every; console.log(s.t.toFixed(1), 'wp', s.wp, s.mode, s.x.toFixed(1), s.y.toFixed(1), 'st', s.st.toFixed(0)); }
    if (s.wp >= s.n || s.done || (Date.now() - t0) / 1000 > T) { return { ...s, wall: (Date.now() - t0) / 1000, hz: n / ((Date.now() - t0) / 1000), log: await p.evaluate(() => LOG.splice(0)), grabs: await p.evaluate(() => { const g = window.G; window.G = {}; return g; }) }; }
  }
}
