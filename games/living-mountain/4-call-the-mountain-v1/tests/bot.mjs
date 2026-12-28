// 自動玩家：從山腳打到山頂。style：wave 只用遠的、dive 只從空中拍、mix 都用
import { Sim } from '../js/sim.js'; import { base, ARENA, TOP } from '../js/land.js'; import { R } from '../js/rules.js'; import { rng } from '../js/config.js';
export function bot(s, style = 'mix', seed = 1) {
  const r = rng(seed); let hold = null, until = 0, wait = 0, plan = null, aimAt = null, swap = 0;
  const face = (x, z, y) => { const m = s.me, d = Math.hypot(x - m.x, z - m.z); return [Math.atan2(x - m.x, -(z - m.z)), y === undefined ? 0 : Math.atan2(y - m.y - R.eye, d)]; };
  const press = (k, t) => { hold = k; until = s.t + t; };
  return () => {
    const m = s.me, D = s.demon, L = s.land, i = { mx: 0, my: 0, yaw: m.yaw, pitch: 0, jump: false, call: false, rise: false, act: false };
    const go = (x, z) => { const [a] = face(x, z); i.yaw = a; i.my = 1; };
    if (hold) { i[hold] = s.t < until; if (s.t >= until) { hold = null; wait = s.t + .35; } }
    const free = !hold && s.t > wait && m.cool <= 0;
    if (s.home) return i;
    if (s.calm) { if (base(m.x, m.z) > 40) { go(TOP.x, TOP.z); if (s.atTop) { i.my = 0; i.act = true; } } else if (s.liftSt === 2) { go(0, -58); if (free && m.ground) press('rise', .9); if (hold === 'rise') i.my = 1; } else if (s.liftSt === 1) {} else if (Math.hypot(m.x, m.z + 24) > 5) go(0, -24); if (s.liftSt === 2 || base(m.x, m.z) > 40) return i; return i; }
    if (m.z > 0 || base(m.x, m.z) < 15) { // 上山：遇到崖就把自己拋上去；黑水擋路就先拍開
      go(m.z > 33 ? 0 : -1, m.z - 10); const f = base(m.x, m.z - 3) - m.y, gap = base(m.x, m.z - 2.5) - m.y < -3;
      if (m.ground && free) { if (L.wet.at(m.x, m.z - 4) > .5 && m.z < 18) { i.my = 0; i.pitch = -.35; press('call', .8); } else if (f > 7) press('rise', .9); else if (f > 1.8 || gap) press('rise', f > 4.5 ? .4 : .05); }
      if (hold === 'call') { i.my = 0; i.pitch = -.35; } if (hold === 'rise' && f > 2) i.my = m.vz < -.5 ? 0 : .1; return i;
    }
    const d = Math.hypot(D.x - m.x, D.z - m.z);
    if (D.st === 'sleep') { go(D.x, D.z); return i; }
    if (D.open) { if (d > 3) go(D.x, D.z); i.act = s.canPull && !!m.was && true; if (s.canPull) { i.my = 0; } return i; }
    const [ya, pa] = face(D.x + D.vx * .3, D.z + D.vz * .3, D.y + .3); i.yaw = ya; i.pitch = pa; const black = s.black.some(q => Math.hypot(m.x - q.x, m.z - q.z) - q.s < 3.2 && !q.hit); if (black && m.ground && r() < .05) i.jump = true;
    if (!m.ground && hold === null && m.vy < 1 && plan === 'dive' && m.y - L.y(m.x, m.z) > 3) { press('call', .05); plan = null; return i; }
    if (!m.ground && plan === 'dive') { i.my = 1; return i; }
    if (m.ground) { if (d < 7) i.my = -1; else if (d > 17) i.my = 1; else i.mx = Math.sin(s.t * .7) > 0 ? .7 : -.7; if (free) { const dive = style === 'dive' || style === 'mix' && r() < .4; if (dive) { plan = 'dive'; press('rise', d > 9 ? .8 : .3); } else { plan = null; press('call', r() < .75 ? .85 : .05); } } if (hold === 'rise') { i.my = 1; i.mx = 0; } }
    return i;
  };
}
if (process.argv[1].endsWith('bot.mjs')) for (const st of (process.argv[2] || 'wave,dive,mix').split(',')) for (const sd of [1, 2, 3]) {
  const s = new Sim(); s.demon.r = rng(sd * 9); const b = bot(s, st, sd), log = [], marks = [35, 28, 12, 3, -4]; let bad = 0; while (s.t < 240 && !s.home) { s.step(b()); if (marks.length && s.me.z < marks[0] && s.me.ground) { log.push(`z${marks[0]}@${s.t.toFixed(0)}`); marks.shift(); } for (const e of s.events) if (e.type === 'demon' && ['wake', 'pulled', 'gone', 'up', 'thrown'].includes(e.k) || ['lift', 'lifted', 'home', 'back'].includes(e.type)) log.push((e.k || e.type) + '@' + s.t.toFixed(0)); s.events.length = 0; if (!isFinite(s.me.x + s.me.y + s.me.z + s.demon.x)) { bad = 1; break; } }
  console.log(st, sd, bad ? '壞數字' : s.home ? '✓ 到頂' : '✗', s.t.toFixed(0) + '秒', [s.me.x, s.me.y, s.me.z].map(v => v.toFixed(1)).join(','), JSON.stringify(s.stats), log.join(' '));
}
