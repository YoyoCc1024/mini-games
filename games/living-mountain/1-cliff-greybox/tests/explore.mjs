// 平常（山沒有動）到底過不過得去：從一個地方出發，不停試各種按法，記住每一個到得了的位置和剩下的體力，從那裡再往外試。
// node tests/explore.mjs 名稱 [秒數] [亂數]   名稱見下面的 SPOT；找得到路就印出來，算失敗
import { buildWall } from '../js/wall.js'; import { Sim } from '../js/sim.js'; import { rng } from '../js/config.js';
export const SPOT = {
  // at 出發的地方；box 只在這一塊裡面找；goal 到了就算過去了
// 先爬上左邊那個平台再走過來（out）是繞路，不算
  A: { at: [-3.6, 8, 1.2], box: [-7.6, 9, 7.9, 15.5], out: m => m.x < -3.3 && m.y > 12.3, goal: m => (m.mode === 'climb' || m.mode === 'walk') && m.y > 12.3 && m.y < 15.5 && m.x > -3.3 && m.x < 1 },
  // 從下層平台出發，只准從凹洞這邊過去。踩到右邊的平台、凹洞下面、右邊那一圈的起點，或是先爬上左邊的上層平台（out），都是繞路，不算；抓到凹洞上面或右邊的任何地方就算過去了
  B: { at: [13.6, 57, 1.4], low: 0, box: [8.2, 58, 20.4, 63.4], out: m => (m.x > 15.9 && (m.y < 58.6 || (m.mode === 'climb' && (m.x > 17.4 && m.y < 60.3 || m.h.some(h => h.on && h.y < 58.9))))) || (m.x < 14.7 && m.y > 61.6), goal: m => m.mode === 'climb' && ((m.x > 16.95 && m.y > 60.9) || (m.x > 14.9 && m.y > 61.6)) },
};
const cl = v => { if (v === null || typeof v !== 'object') return v; if (Array.isArray(v)) return v.map(cl); if (v instanceof Map) return new Map([...v].map(([k, q]) => [k, { ...q }])); if ('hw' in v || 'tag' in v) return v; const o = {}; for (const k in v) o[k] = cl(v[k]); return o; };
const SKIP = new Set(['sim', 'wall', 'sp', '_hn']);
export const snap = m => { const o = {}; for (const k in m) if (!SKIP.has(k)) o[k] = cl(m[k]); return o; }, back = (m, o) => { for (const k in o) m[k] = cl(o[k]); };
export function explore(wall, S, secs, seed, log) {
  const r = rng(seed * 7717 + 5), s = new Sim(wall, 1), m = s.me; s.mt.schedule = () => { }; const cells = new Map(), list = [], pick = a => a[Math.floor(r() * a.length)];
  const key = () => `${m.mode}|${m.n}|${Math.round(m.x / .4)}|${Math.round(m.y / .3)}|${m.mode === 'air' ? Math.round(m.vy / 1.5) + '|' + Math.round(m.z / .5) : Math.round(m.z / .8)}|${Math.floor(m.stam / 9)}`;
  const put = (par, act) => { const k = key(), c = cells.get(k); if (c && c.st >= m.stam - 1) return; const o = { k, st: m.stam, o: snap(m), sn: s.n, stt: s.t, par, act, y: m.y, n: c ? c.n : 0 }; cells.set(k, o); list.push(o); };
  m.x = S.at[0]; m.y = S.at[1] + 1.6 + .001; m.z = S.at[2]; m.mode = 'walk'; m.stam = 100; put(null, null); const t0 = Date.now(); let runs = 0, top = 0, hi = null;
  const I = { mx: 0, my: 0, yaw: 0, pitch: 0, grip: false, jump: false }, [x0, x1, y0, y1] = S.box;
  while (Date.now() - t0 < secs * 1000) {
    // 從少試過、又比較高的地方出發
    let c = null, bs = -1; for (let i = 0; i < 7; i++) { const q = pick(list); if (cells.get(q.k) !== q) continue; const v = (q.y - y0 + 1) * (.5 + r()) / Math.sqrt(1 + q.n) * (q.st > 12 ? 1 : .3); if (v > bs) { bs = v; c = q; } } if (!c) continue; c.n++; back(m, c.o); s.n = c.sn; s.t = c.stt; runs++;
    const steps = 1 + Math.floor(r() * 3), acts = [];
    for (let j = 0; j < steps; j++) {
      const face = pick([0, 0, 0, 0, -1.57, 1.57]), a = { yaw: face + pick([0, 0, -.35, .35, -.8, .8]), pitch: pick([-.3, .2, .7, 1.1, 1.4]), mx: pick([0, 0, 0, 1, -1]), my: pick([1, 1, 1, 0, -1]), grip: r() < .93, jump: r() < .35, T: pick([.15, .3, .5, .9, 1.4]) }; acts.push(a);
      I.yaw = a.yaw; I.pitch = a.pitch; I.mx = a.mx; I.my = a.my; const N = Math.round(a.T * 120); let out = false;
      for (let k = 0; k < N; k++) { I.jump = a.jump && k > 1 && k < 6; I.grip = a.grip && !(a.jump && k < 1 && m.mode === 'walk'); s.step(I); if (m.x < x0 || m.x > x1 || m.y < y0 + (S.low ?? 1) || m.y > y1 + 1.6 || (S.out && S.out(m))) { out = true; break; } if (S.goal(m)) { s.events.length = 0; const path = [...acts]; for (let q = c; q && q.act; q = q.par) path.unshift(...q.act); return { ok: true, runs, cells: cells.size, path, x: m.x, y: m.y, stam: m.stam }; } }
      s.events.length = 0; if (out) break; if (m.mode !== 'air' && m.y > top) { top = m.y; hi = { x: m.x, z: m.z, st: m.stam }; } put(c, [...acts]);
    }
  }
  return { ok: false, runs, cells: cells.size, top, hi };
}
if (process.argv[1].endsWith('explore.mjs')) {
  const [, , name = 'A', secs = 40, seed = 1] = process.argv, S = SPOT[name], w = buildWall(), a = explore(w, S, +secs, +seed);
  console.log(name, `試了 ${a.runs} 次，到過 ${a.cells} 種狀態`, a.ok ? `過去了！停在 x ${a.x.toFixed(2)} 眼睛高 ${a.y.toFixed(2)} 體力 ${a.stam.toFixed(0)}` : `過不去；抓得住的最高處，眼睛在 ${a.top.toFixed(2)}（x ${a.hi.x.toFixed(1)}，剩 ${a.hi.st.toFixed(0)} 體力）`);
  if (a.ok) { console.log(a.path.map(q => `${q.T}s 轉${q.yaw.toFixed(2)} 抬${q.pitch} 按${q.mx},${q.my}${q.jump ? ' 跳' : ''}${q.grip ? '' : ' 放手'}`).join('\n')); process.exitCode = 1; }
}
