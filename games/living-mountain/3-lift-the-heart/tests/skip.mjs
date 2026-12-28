// 找捷徑：心石不放、放在一個地方時，亂爬的人最高能到多高
import { buildTrial, LV } from '../js/map.js'; import { Sim } from '../js/sim.js'; import { rng } from '../js/config.js';
const map = buildTrial(), T = +process.argv[2] || 60;
function wild(seed, at, start, awake) { const s = new Sim(map, seed), r = rng(seed); s.heart.state = awake ? 'set' : 'back'; if (awake) [s.heart.x, s.heart.y, s.heart.z] = awake; Object.assign(s.me, { x: start[0], y: start[1] + 1.65, z: start[2] }); let top = 0, yaw = 0, mx = 0, my = 1, g = true, bad = 0; const n = T * 120;
  for (let i = 0; i < n; i++) { if (i % 50 === 0) { yaw = (r() - .5) * 2.4; mx = r() < .3 ? r() * 2 - 1 : 0; my = r() < .9 ? 1 : -1; } if (i % 160 === 0) g = false; else if (i % 160 === 10) g = true; s.step({ mx, my, yaw, pitch: .4, grip: g, jump: i % 70 < 8 && s.me.mode === 'walk' }); if (!isFinite(s.me.x + s.me.y + s.me.z)) { bad++; break; } if (s.me.mode === 'walk' && s.me.ground) top = Math.max(top, s.me.y - 1.6); s.events.length = 0; } return [top, bad]; }
const run = (name, start, awake) => { let t = 0, b = 0; for (let k = 1; k <= 12; k++) { const [a, c] = wild(k, 0, start, awake); t = Math.max(t, a); b += c; } console.log(name, '最高站到', t.toFixed(1), b ? '壞數字 ' + b : ''); };
run('山腳，心石睡著', [0, 0, 8]); run('第一層，心石睡著', [0, LV.t1, 3]); run('第二層，心石睡著', [0, LV.t2, -.5]);
run('第一層，心石留在左邊', [-3, LV.t1, 3], [-2.6, 8.7, 1.1]); run('第一層，心石在正中間', [0, LV.t1, 3], [.6, 8.9, 1.1]); run('第二層，心石在左邊', [-3, LV.t2, -.5], [-5.6, 16.4, -2.5]); run('第二層，心石在正中間', [0, LV.t2, -.5], [.6, 18, -2.5]);
