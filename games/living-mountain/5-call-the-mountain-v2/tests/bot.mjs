// 自動玩家：從山腳打到山頂。style：wave 只用遠的、dive 只從空中拍、mix 都用。way：0 叫醒石柱＋吐氣孔、1 走旁邊的小石柱＋石階、2 叫醒石柱＋舉起石塔
import { Sim } from '../js/sim.js'; import { base, ARENA, TOP, COLS, VENT, mid } from '../js/land.js'; import { R } from '../js/rules.js'; import { rng, clamp, lerp } from '../js/config.js';
const START = [[0, 37, 2], [0, 28, 3], [-1, 12, 3, 'wash'], [-1, 2, 4], [-3, -4, 3]], P1 = [-7, -27, 4], P2 = [8, -48, 4], END = [10, -108, 4];
export const WAYS = [
  [...START, P1, P2, [-5, -69, 4, 'col', 0], [7, -90, 4, 'col', 1], END, [10, -122, 2, 'vent'], [10, -152, 4]],
  [...START, P1, [-21, -41, 2], [-20, -63, 2], [-16, -85, 2.4], [2, -108, 4], [-6, -120, 3], [-6, -130, 2], [-6, -140, 2], [0, -153, 4]],
  [...START, P1, P2, [22, -67, 2.4], [26, -88, 2.4], END, [22, -122, 3], [27, -131, 3, 'tower', 2], [24, -153, 4]] ].map(w => [...w, ...[-166, -182, -198, -214, -228].map(z => [mid(z), z, 4]), [ARENA.x, ARENA.z + 23, 5]]);
const inv = k => .17 + .58 * (k < .001 ? 0 : Math.acos(1 - 2 * Math.min(1, k)) / Math.PI);
export function bot(s, style = 'mix', seed = 1, way = 0) {
  const r = rng(seed), W = WAYS[way]; let hold = null, until = 0, wait = 0, plan = null, n = 0, since = 0, tries = 0; const log = bot.log = [];
  const face = (x, z, y) => { const m = s.me, d = Math.hypot(x - m.x, z - m.z); return [Math.atan2(x - m.x, -(z - m.z)), y === undefined ? 0 : Math.atan2(y - m.y - R.eye, d)]; };
  const press = (k, t) => { hold = k; until = s.t + t; };
  const f = () => {
    const m = s.me, D = s.demon, L = s.land, i = { mx: 0, my: 0, yaw: m.yaw, pitch: 0, jump: false, call: false, rise: false, act: false }; f.n = n;
    const go = (x, z) => { const [a] = face(x, z); i.yaw = a; i.my = 1; };
    if (hold) { i[hold] = s.t < until; if (s.t >= until) { hold = null; wait = s.t + .35; } }
    const free = !hold && s.t > wait && m.cool <= 0;
    if (s.home) return i;
    if (s.calm) { const up = base(m.x, m.z) > base(ARENA.x, ARENA.z) + 18; if (up) { go(TOP.x, TOP.z); if (s.atTop) { i.my = 0; i.act = true; } } else if (s.liftSt === 2) { go(TOP.x, TOP.z + 2); if (free && m.ground) press('rise', .9); if (hold === 'rise') i.my = 1; } else if (s.liftSt === 1) {} else if (Math.hypot(m.x - ARENA.x, m.z - ARENA.z + 2) > 5) go(ARENA.x, ARENA.z - 2); return i; }
    if (n < W.length) { // 趕路
      const [tx, tz, tr, act, ci] = W[n], d = Math.hypot(tx - m.x, tz - m.z), ty = L.y(tx, tz), [a] = face(tx, tz); i.yaw = a; const c = act && ci !== undefined ? L.cols[ci] : null, V = L.vent;
      if (act === 'col' && !c.on) { if (d < 40) { [i.yaw, i.pitch] = face(tx, tz, ty); const ok = !m.aim?.far && Math.hypot((m.aim?.x ?? 0) - tx, (m.aim?.z ?? 0) - tz) < c.r + 1; if (!ok && !hold && L.y(m.x + (tx - m.x) / d * 1.4, m.z + (tz - m.z) / d * 1.4) > m.y - 1.5) i.my = .4; else if (m.ground && free) press('call', .9); return i; } }
      if (act === 'tower' && !c.on && d < tr && m.ground && free && plan !== 'smash') { press('rise', .8); plan = 'smash'; }
      if (act === 'vent' && !V.on && d < tr && m.ground && free) { press('rise', .85); plan = 'smash'; }
      if (plan === 'smash') { const X = act === 'vent' ? V.x : tx, Z = act === 'vent' ? V.z : tz; [i.yaw, i.pitch] = face(X, Z, L.y(X, Z)); if (!m.ground && m.vy < 0 && !m.dive && !hold) { press('call', .05); } if (act === 'vent' ? V.on : c.on) plan = null; if (m.ground && free && !hold) plan = null; return i; }
      if (act === 'wash' && m.z < 18 && L.wet.at(tx, 9) > .5) { i.yaw = 0; i.pitch = -.35; if (m.ground && free) press('call', .85); return i; }
      if (act === 'vent' && V.on) { n++; log.push(`${n}@${s.t.toFixed(0)}`); return i; }
      if (c && c.on && c.h < c.up * .98) return i;
      if (m.ground && d < tr) { n++; since = s.t; log.push(`${n}@${s.t.toFixed(0)}`); return i; }
      if (V.on && Math.hypot(V.x - m.x, V.z - m.z) < 30 && m.y < V.top - 6 && m.z > -138) { // 走進風裡
        const q = Math.hypot(V.x - m.x, V.z - m.z); go(V.x, V.z); if (m.gust) { i.my = clamp(q - 1.5, 0, 1); } return i; }
      if (!m.ground) { const h = m.y - ty, T = Math.max(.15, (m.vy + Math.sqrt(Math.max(0, m.vy * m.vy + 2 * R.g * Math.max(0, h)))) / R.g), ux = (tx - m.x) / T, uz = (tz - m.z) / T, dx = ux - m.vx, dz = uz - m.vz, e = Math.hypot(dx, dz); if (e > .4) { const k = Math.min(1, e / 2), sx = dx / e * k, sz = dz / e * k, cs = Math.cos(a), sn = Math.sin(a); i.my = sx * sn - sz * cs; i.mx = sx * cs + sz * sn; } return i; }
      let gap = false; for (let q = 1; q < Math.min(d, 7); q += .5) { const x = m.x + (tx - m.x) / d * q, z = m.z + (tz - m.z) / d * q, y = L.y(x, z); if (y < m.y - 3 || y > m.y + 2.2) { gap = q; break; } }
      if (hold === 'rise') { i.my = s.t >= until ? 1 : 0; return i; }
      if (gap && gap < 5) { if (free) { for (const k of [0, .2, .4, .6, .8, 1]) { const v = lerp(...R.launch.v, k) * (L.wet.at(m.x, m.z) > .5 ? .5 : 1) * .97, h = ty + 1.2 - m.y, q = v * v - 2 * R.g * h; if (q < 0) { if (k < 1) continue; } const T = (v + Math.sqrt(Math.max(0, q))) / R.g; if (d / T < 11 || k === 1) { press('rise', inv(k)); break; } } } i.my = 0; return i; }
      i.my = 1; return i;
    }
    const d = Math.hypot(D.x - m.x, D.z - m.z);
    if (D.st === 'sleep') { go(D.x, D.z); return i; }
    if (D.open) { if (d > 3) go(D.x, D.z); i.act = s.canPull; if (s.canPull) i.my = 0; return i; }
    const [ya, pa] = face(D.x + D.vx * .3, D.z + D.vz * .3, D.y + .3); i.yaw = ya; i.pitch = pa; const black = s.black.some(q => Math.hypot(m.x - q.x, m.z - q.z) - q.s < 3.2 && !q.hit); if (black && m.ground && r() < .05) i.jump = true;
    if (!m.ground && hold === null && m.vy < 1 && plan === 'dive' && m.y - L.y(m.x, m.z) > 3) { press('call', .05); plan = null; return i; }
    if (!m.ground && plan === 'dive') { i.my = 1; return i; }
    if (m.ground) { if (d < 7) i.my = -1; else if (d > 17) i.my = 1; else i.mx = Math.sin(s.t * .7) > 0 ? .7 : -.7; if (free) { const dive = style === 'dive' || style === 'mix' && r() < .4; if (dive) { plan = 'dive'; press('rise', d > 9 ? .8 : .3); } else { plan = null; press('call', r() < .75 ? .85 : .05); } } if (hold === 'rise') { i.my = 1; i.mx = 0; } }
    return i;
  }; return f;
}
if (process.argv[1].endsWith('bot.mjs')) for (const way of (process.argv[2] || '0,1,2').split(',').map(Number)) for (const st of (process.argv[3] || 'wave,dive,mix').split(',')) {
  const s = new Sim(), sd = way * 3 + st.length; s.demon.r = rng(sd * 9); const b = bot(s, st, sd, way), log = bot.log; let bad = 0, backs = 0; while (s.t < 420 && !s.home) { s.step(b()); for (const e of s.events) { if (e.type === 'demon' && ['wake', 'gone'].includes(e.k) || ['stand', 'vent', 'lift', 'lifted', 'home'].includes(e.type)) log.push((e.k || e.type) + '@' + s.t.toFixed(0)); if (e.type === 'back') { backs++; log.push('掉@' + s.t.toFixed(0)); } } s.events.length = 0; if (!isFinite(s.me.x + s.me.y + s.me.z + s.demon.x)) { bad = 1; break; } }
  console.log(`路${way} ${st}`, bad ? '壞數字' : s.home ? '✓ 到頂' : '✗ 第' + b.n + '站', s.t.toFixed(0) + '秒 掉下去' + backs, [s.me.x, s.me.y, s.me.z].map(v => v.toFixed(1)).join(','), JSON.stringify(s.stats), log.join(' '));
}
