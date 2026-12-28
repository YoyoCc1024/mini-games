// 平常走路時，沒有動滑鼠，視線不會自己轉；按住 W 會往準心走。量的是真正畫出來的鏡頭。node tests/straight.mjs
import { open } from './lib.mjs'; const { b, p } = await open({ live: 1, w: 320, h: 180, q: '?q=low&fixed' });
await p.click('#go'); await p.waitForFunction(() => gb.state === 'play'); let bad = 0;
const run = async (name, at, key, T, grip) => {
  await p.evaluate(({ at, grip }) => { const s = gb.sim; s.reset(5); s.mt.schedule = () => { }; const m = s.me; if (at) { [m.x, m.y, m.z] = [at[0], at[1] + 1.6, at[2]]; gb.inp.yaw = at[3]; gb.inp.pitch = at[4] ?? .1; } else { gb.inp.yaw = m.yaw; gb.inp.pitch = m.pitch; } gb.view.snap();
    // 每一張真正畫出來的畫面，都記下鏡頭朝哪裡、在哪裡
    window.REC = []; const r = gb.view.r; if (!r.rec) { const f = r.render.bind(r); r.rec = 1; r.render = (S, C) => { f(S, C); const e = C.matrixWorld.elements; REC.push([Math.atan2(-e[8], e[10]), e[12], e[14], gb.sim.me.mode, gb.sim.me.x]); }; } }, { at, grip });
  await p.waitForTimeout(300); if (grip) { await p.mouse.down(); await p.waitForTimeout(700); } await p.evaluate(() => { REC.length = 0; }); await p.keyboard.down(key); await p.waitForTimeout(T); await p.keyboard.up(key); if (grip) await p.mouse.up();
  const R = await p.evaluate(() => REC), d = 180 / Math.PI, h0 = R[0][0], turn = Math.max(...R.map(q => Math.abs(q[0] - h0))) * d, z = R.at(-1), i = R.findIndex(q => Math.hypot(q[1] - R[0][1], q[2] - R[0][2]) > .5);
  let off = 0; if (key === 'KeyW' && i > 0) for (let k = i; k < R.length; k++) { const j = R.slice(0, k).findLastIndex(q => Math.hypot(q[1] - R[k][1], q[2] - R[k][2]) > .45); if (j < 0 || Math.hypot(R[k][1] - R[Math.max(0, k - 1)][1], R[k][2] - R[k - 1][2]) < .001) continue; off = Math.max(off, Math.abs(Math.atan2(R[k][1] - R[j][1], -(R[k][2] - R[j][2])) - R[k][0]) * d); }
  const ok = turn < .05 && (key !== 'KeyW' || off < 1.5); if (!ok) bad++; console.log(ok ? '過' : '不過', name, `走了 ${Math.hypot(z[1] - R[0][1], z[2] - R[0][2]).toFixed(1)} 公尺｜視線自己轉了 ${turn.toFixed(2)} 度${key === 'KeyW' ? `｜行進方向離準心最多 ${off.toFixed(2)} 度` : ''}｜${z[3]} ${R.length} 張`);
};
await run('開局直接按住 W', null, 'KeyW', 4000);
await run('偏左 20 度按住 W', [0, 0, 18, -.35], 'KeyW', 4000);
await run('偏右 40 度按住 W', [-6, 0, 16, .7], 'KeyW', 3500);
await run('山腳往旁邊走', [-6, 0, 8, 0], 'KeyD', 3000);
await run('抓著岩壁往旁邊爬', [-3.4, 0, .9, 0, .2], 'KeyD', 4000, 1);
console.log(bad ? `${bad} 項不過` : '全部通過'); await b.close(); process.exit(bad ? 1 : 0);
