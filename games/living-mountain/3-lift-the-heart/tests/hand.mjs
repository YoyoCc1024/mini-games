// 照劇本玩的自動玩家：走到哪、看哪裡、放心石、等石頭、跳上去。找程式錯誤和「走不走得通」用的，不代表真人。
import { CFG as C, dot } from '../js/config.js';
export function* script(sim, L, log = () => { }) {
  const m = sim.me, S = sim.heart, I = { mx: 0, my: 0, yaw: 0, pitch: .2, grip: false, jump: false, raise: false, act: false }, stone = n => sim.map.movers.find(r => r.mover.name === n), st = t => t * 120 | 0;
  const face = p => { const d = [p[0] - m.x, p[1] - m.y, p[2] - m.z]; I.yaw = Math.atan2(d[0], -d[2]); I.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); }, idle = () => { I.mx = I.my = 0; I.grip = I.jump = I.act = false; };
  function* go(x, z, tol = .25, T = 8) { for (let i = 0; i < st(T); i++) { const d = Math.hypot(x - m.x, z - m.z); if (d < tol) { idle(); return true; } I.yaw = Math.atan2(x - m.x, -(z - m.z)); I.pitch = 0; I.mx = 0; I.my = 1; yield I; } idle(); return false; }
  for (const [k, ...a] of L) {
    idle(); let ok = true; const t0 = sim.t;
    if (k === 'go') ok = yield* go(...a);
    else if (k === 'wait') for (let i = 0; i < st(a[0]); i++) yield I;
    else if (k === 'raise') { I.raise = true; for (let i = 0; i < st(a[0]); i++) yield I; I.raise = false; yield I; }
    else if (k === 'put') { face(a); for (let i = 0; i < 30; i++) { face(a); if (m.mode === 'climb') I.grip = true; yield I; } I.act = true; yield I; I.act = false; ok = S.state === 'set'; }
    else if (k === 'take') { if (m.mode === 'climb') I.grip = true; I.act = true; yield I; I.act = false; ok = S.state === 'fly'; for (let i = 0; i < st(1); i++) yield I; }
    else if (k === 'out') { const r = stone(a[0]); let i = 0; for (; i < st(6) && r.mover.e < .85; i++) yield I; ok = r.mover.e >= .85; }
    else if (k === 'up' || k === 'top') { // 跳起來抓住這塊石頭（或岩壁上緣 [x,y,z]），爬到上面站好
      const r = k === 'up' ? stone(a[0]) : null, at = () => r ? [r.mover.c[0] + r.mover.off[0], r.mover.c[1] + r.mover.off[1], r.mover.c[2] + r.mover.off[2]] : a; const yTop = () => r ? Math.max(...r.f.flatMap(f => f.v.map(v => v[1]))) + r.mover.off[1] : a[1]; ok = false;
      for (let i = 0; i < st(a[3 - (r ? 2 : 0)] ?? 14); i++) {
        const p = at(), fy = m.y - C.eye; if (m.mode === 'walk' && m.ground && fy > yTop() - .5 && (r ? m.gr === r : fy > a[1] - .3)) { ok = true; break; }
        if (m.mode === 'climb') { const d = [p[0] - m.x, 0, p[2] - m.z]; I.yaw = Math.atan2(-m.N[0], m.N[2]); I.pitch = .3; I.grip = true; I.mx = Math.max(-1, Math.min(1, dot(d, m.R) * 1.5)); I.my = 1; I.jump = false; }
        else { const d = Math.hypot(p[0] - m.x, p[2] - m.z); I.yaw = Math.atan2(p[0] - m.x, -(p[2] - m.z)); I.pitch = .35; I.my = m.mode === 'walk' && d < 1 ? 0 : 1; I.grip = !m.latch; I.jump = m.mode === 'walk' && m.ground && !m.latch && i % 40 > 30; } yield I;
      }
    }
    log(`${ok ? '✓' : '✗'} ${k} ${a.map(v => typeof v === 'number' ? +v.toFixed(1) : v).join()} @${t0.toFixed(1)}→${sim.t.toFixed(1)} 人(${[m.x, m.y - C.eye, m.z].map(v => v.toFixed(1))}) ${m.mode} 心${S.state}`); if (!ok) return false;
  } idle(); return true;
}
const G = [0, 23.3, -7];
export const PLAYS = {
  左: [['go', -1, 6.6], ['raise', 3], ['put', .3, 2.6, 4.6], ['out', '一左'], ['up', '一左'], ['top', -2.6, 5.2, 3.6], ['take'], ['go', -2.5, 2.6], ['put', -2.6, 8.7, 1], ['out', '二左下'], ['go', -4, 3.6], ['up', '二左下'], ['out', '二左中'], ['up', '二左中'], ['take'], ['put', 0, 12.9, 1], ['out', '二左上'], ['up', '二左上'], ['top', 2.3, 15, 0], ['take'], ['go', -5.0, -1], ['put', -6.2, 16.6, -2.6], ['out', '三左'], ['go', -4.2, .6], ['up', '三左'], ['take'], ['up', '三中病'], ['top', -1.1, 22.4, -3.4], ['go', 0, -5.3], ['put', ...G]],
  右: [['go', 1, 6.6], ['put', 1, 3.4, 4.6], ['out', '一右'], ['up', '一右'], ['top', 2, 5.2, 3.6], ['take'], ['go', 2.8, 3.4], ['up', '二右病'], ['put', 5.2, 11.5, 1], ['out', '二右上'], ['up', '二右上'], ['top', 5.2, 15, 0], ['take'], ['go', 3.6, -.6], ['put', 3.2, 18.3, -2.6], ['out', '三右下'], ['up', '三右下'], ['out', '三右上'], ['up', '三右上'], ['take'], ['top', 2.0, 22.4, -3.4], ['go', 0, -5.3], ['put', ...G]],
};
if (globalThis.process?.argv[1]?.endsWith('hand.mjs')) {
  const { buildTrial } = await import('../js/map.js'), { Sim } = await import('../js/sim.js'), map = buildTrial(); let bad = 0;
  for (const [n, L] of Object.entries(PLAYS)) { const s = new Sim(map, 1); console.log('== ' + n); const g = script(s, L, console.log); let r; while (!(r = g.next()).done) s.step(r.value); for (let i = 0; i < 120; i++) s.step({ mx: 0, my: 0, yaw: 0, pitch: 0 }); console.log(r.value && s.done ? `到頂 ${s.doneT.toFixed(1)} 秒，放 ${s.heart.log.length} 次，摔 ${s.stats.falls}` : '沒走完'); if (!r.value || !s.done) bad++; }
  process.exit(bad);
}
