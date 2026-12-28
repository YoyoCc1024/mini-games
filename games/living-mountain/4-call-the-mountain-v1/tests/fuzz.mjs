// 亂玩：找壞數字和卡住的地方（連續 6 秒一直在按，卻沒離開 1.2 公尺）。參數：種子起點、幾個
import { Sim } from '../js/sim.js'; import { rng } from '../js/config.js'; import { base, BOX } from '../js/land.js';
const S0 = +process.argv[2] || 1, N = +process.argv[3] || 6; let bad = [], backs = 0, far = 0, hits = 0;
for (let sd = S0; sd < S0 + N; sd++) { const s = new Sim(), r = rng(sd), m = s.me; if (sd % 3) { m.x = r() * 50 - 25; m.z = 50 - r() * 110; m.y = base(m.x, m.z) + 1; m.ground = false; } let i = {}, a = [m.x, m.z, 0], air = 0;
  for (let n = 0; n < 120 * 90; n++) { if (n % 40 === 0) i = { mx: r() < .3 ? r() * 2 - 1 : 0, my: r() < .8 ? 1 : -1, yaw: r() < .3 ? r() * 6.28 : m.yaw + (r() - .5), pitch: r() * 1.4 - .9, jump: r() < .2, call: r() < .3, rise: r() < .25, act: r() < .3 }; s.step(i); for (const e of s.events) { if (e.type === 'back') backs++; if (e.type === 'demon' && e.k === 'thrown') hits++; } s.events.length = 0;
    if (!isFinite(m.x + m.y + m.z + m.vx + s.demon.x + s.demon.y)) { bad.push('壞數字 種子' + sd); break; } if (m.y < s.land.y(m.x, m.z) - .6) far++; air = m.ground ? 0 : air + 1; if (air > 120 * 9) { bad.push(`一直在空中 ${m.x.toFixed(1)},${m.y.toFixed(1)},${m.z.toFixed(1)} 地${s.land.y(m.x, m.z).toFixed(1)} 種子${sd}`); air = 0; m.back(); }
    if (Math.hypot(m.x - a[0], m.z - a[1]) > 1.2) a = [m.x, m.z, n]; else if (n - a[2] > 720) { bad.push(`卡住 ${m.x.toFixed(1)},${m.y.toFixed(1)},${m.z.toFixed(1)} ${m.ground ? '地上' : '空中'} 種子${sd}`); a[2] = n; } } }
console.log(bad.join('\n') || '沒有問題', '| 掉下懸崖送回', backs, '| 腳陷進地', far, '步 | 掀翻', hits);
