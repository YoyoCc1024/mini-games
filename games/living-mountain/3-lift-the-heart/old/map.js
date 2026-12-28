// 試爬小山：手排的一小段，石門約 23.6 公尺高。+z 是山外面，-z 是山裡面。
import { Builder } from './build.js';
import { chunk } from './rock.js';
import { rng, dot } from './config.js';

// 在大石頭的表面塞中、小石頭：看起來像真的山，也多出可以踩、可以繞的東西
export function studs(b, on, n, s0, s1, seed, no = [], tag = 'mid') {
  const r = rng(seed), F = []; let sum = 0; for (const k of on) for (const f of k.f) { if (f.n[1] < -.3 || f.n[1] > .75) continue; sum += f.area; F.push([sum, f]); }
  let made = 0; for (let i = 0; i < n * 6 && made < n; i++) {
    const w = r() * sum, f = F.find(q => q[0] >= w)[1], V = f.v, a = 1 + Math.floor(r() * (V.length - 2)); let u = Math.sqrt(r()), v = r(); const p = [0, 1, 2].map(k => V[0][k] * (1 - u) + V[a][k] * u * (1 - v) + V[a + 1][k] * u * v), s = s0 + (s1 - s0) * r() * r();
    if (p[1] < .4 || no.some(q => p[0] > q[0] && p[0] < q[1] && p[1] > q[2] && p[1] < q[3] && p[2] > q[4] && p[2] < q[5])) continue;
    if (b.rocks.some(k => k.f !== undefined && !k.f.includes(f) && k.solid(p[0] + f.n[0] * .3, p[1] + f.n[1] * .3, p[2] + f.n[2] * .3))) continue; // 埋在別的石頭裡，看不到
    const h = s * (.5 + r() * .6), e = s * (.12 + r() * .16); b.rock(p[0] + f.n[0] * (e - s * .42), p[1] - h * .5, p[2] + f.n[2] * (e - s * .42), s * (.9 + r() * .7), h, s * (.9 + r() * .3), { yaw: Math.atan2(f.n[0], f.n[2]) + (r() - .5) * .7, seed: seed * 1000 + i, rough: .16, taper: .1, cut: 5, tag, top: [(r() - .5) * .3, (r() - .2) * .25] }); made++;
  }
}
// 貼在大面上的石板：只凸出來二十到五十公分，讓平平的大面有層次，上緣剛好可以勾住
export function plates(b, on, n, seed, no = []) {
  const r = rng(seed), F = []; let sum = 0; for (const k of on) for (const f of k.f) if (f.area > 9 && Math.abs(f.n[1]) < .5) { sum += f.area; F.push([sum, f, k]); }
  let made = 0; for (let i = 0; i < n * 8 && made < n; i++) {
    const w = r() * sum, [, f, k] = F.find(q => q[0] >= w), V = f.v, a = 1 + Math.floor(r() * (V.length - 2)), u = Math.sqrt(r()), v = r(), m = f.n, p = [0, 1, 2].map(k => V[0][k] * (1 - u) + V[a][k] * u * (1 - v) + V[a + 1][k] * u * v), l = Math.hypot(m[0], m[2]), S = Math.min(2.6, Math.sqrt(f.area) * .42), W = S * (.7 + r() * .9), H = S * (.5 + r() * .9), out = .16 + r() * r() * .42, d = 1.4;
    if (p[1] < .6 || no.some(q => p[0] > q[0] && p[0] < q[1] && p[1] > q[2] && p[1] < q[3] && p[2] > q[4] && p[2] < q[5]) || b.rocks.some(q => q !== k && q.solid(p[0] + m[0] * .5, p[1] + m[1] * .5, p[2] + m[2] * .5))) continue;
    b.rock(p[0] + m[0] * (out - d / 2), p[1] - H / 2 + m[1] * (out - d / 2), p[2] + m[2] * (out - d / 2), W, H, d, { yaw: Math.atan2(m[0], m[2]), lean: -m[1] / l + (r() - .4) * .12, seed: seed * 997 + i, taper: .12, rough: .1, cut: 4, box: .6, tag: 'mid', top: [(r() - .5) * .5, (r() - .5) * .3] }); made++;
  }
}
export function buildTrial() {
  const b = new Builder(3); b.name = 'trial';
  // 山腳：不是平的，幾片大石板斜斜疊著
  b.rock(0, -8, 12, 60, 8, 50, { tag: 'ground', cut: 0, rough: 0, taper: .3, seed: 1, box: 1, top: [0, 0] });
  for (const [x, z, w, d, h, tx, tz, y] of [[-19, 13, 17, 13, .75, .04, .1, .5], [21, 12, 15, 12, .8, -.05, .11, .2], [-7, 9.6, 13, 8, .22, .02, .09, 1.3], [9.4, 9.8, 13, 8, .26, -.02, .1, -.5], [22, -5, 13, 15, 1.9, -.16, .1, .1], [-25, -4, 12, 15, 1.6, .16, .08, .4]]) b.rock(x, -3, z, w, 3 + h, d, { tag: 'ground', seed: 100 + Math.round(x), yaw: y, top: [tx * Math.cos(y) - tz * Math.sin(y), tz * Math.cos(y) + tx * Math.sin(y)], taper: .5, cut: 0, rough: .05 });

  b.sy = 1.1; // 從這裡開始，高度乘 1.1（上面的山腳石板、後面自動貼的石板和小石頭不乘）：調整體陡度（高÷往裡）只要改這個數字

  /* 左邊的岩脊 A：往外伸出來八公尺。中間穿一條山洞，上面壓一大塊當洞頂 */
  const A1 = b.rock(-8.7, -1, 4.1, 7.2, 7.5, 5.6, { seed: 11, lean: -.22, yaw: .1, top: [.05, .1], cut: 3 }), A0 = b.rock(-12.8, -1, 3.2, 4.2, 9.4, 4.6, { seed: 17, yaw: .5, lean: -.12, top: [-.16, .1], cut: 4 });
  const Af = b.rock(-9.4, -1, 0, 10.4, 4.1, 3.8, { seed: 13, cut: 0, rough: .04, box: 1, top: [-.04, .02] }); // 洞的地板
  const A1b = b.rock(-9.4, -1, -4, 8.6, 6.8, 5.2, { seed: 12, yaw: -.04, box: .8, cut: 2 });
  const A2 = b.rock(-9.2, 5.6, -.9, 7.2, 6.6, 7.4, { seed: 14, lean: .12, yaw: .16, top: [.1, .1], cut: 5 });
  /* 左外側的台地：從山洞鑽出去就在它旁邊 */
  const T = b.rock(-17, -1, -2.6, 6.4, 9.4, 7.4, { seed: 15, yaw: .3, lean: -.14, top: [.1, .05] }), T0 = b.rock(-16.6, -1, 3.2, 4.4, 3.4, 4.4, { seed: 16, yaw: -.3 });

  for (const [x, y, z, w, h, d, q] of [[-7.6, 2.8, 1.9, 1.5, 1.3, 1, 1], [-10.6, 2.6, -1.5, 1.8, 1.7, 1.3, 2], [-9.2, 5.3, -.8, 2.4, 1.2, 1.5, 3], [-12, 5.2, .9, 1.9, 1.3, 1.6, 4], [-10.2, 2.7, 1.9, 1.3, 2.6, 1, 5]]) b.rock(x, y, z, w, h, d, { seed: 130 + q, yaw: q, rough: .18, cut: 6, tag: 'mid' }); // 洞裡凹凸不平

  /* 右邊的岩脊 B：下半直的，上半往外傾，頂上是小山頭 */
  const B1 = b.rock(6.2, -1, 2.2, 8, 7.5, 6.8, { seed: 21, lean: -.06, yaw: -.1, cut: 3 }), B0 = b.rock(9.6, -1, 4.2, 3.6, 5.4, 4, { seed: 24, yaw: .5, lean: -.2, top: [-.2, .12] });
  const B2 = b.rock(5.9, 6, 2.7, 7, 4.8, 4.4, { seed: 22, lean: .36, back: -.1, yaw: -.16, cut: 5, top: [-.05, .07] });
  /* 小山頭後面的山坳：上去之後要先往下、往裡走 */
  const S = b.rock(6.2, -1, -2.6, 9.4, 7.3, 4.8, { seed: 23, cut: 0, top: [.03, -.05], box: .9 });

  /* 主岩壁：高矮不一的大岩塊往裡退，中間留一條直的凹角 */
  const M1 = b.rock(6.8, -1, -6, 10.6, 11, 7.6, { seed: 31, lean: -.12, yaw: .1, cut: 3 }), M1b = b.rock(-2.2, -1, -4.8, 9.4, 8.8, 7.6, { seed: 32, lean: -.16, yaw: -.12, cut: 3 });
  const M2 = b.rock(4.6, 6.5, -8.2, 9.6, 10.4, 9, { seed: 33, lean: .07, yaw: -.1, top: [.02, .06], cut: 4 }), M2b = b.rock(-6.8, 4, -6.8, 9.8, 13, 8.8, { seed: 34, lean: -.14, yaw: .2, cut: 5, top: [.1, .08] });
  const M3 = b.rock(1.2, 11, -10.4, 11.6, 10.4, 10.4, { seed: 35, lean: -.08, yaw: .08, top: [0, -.03], cut: 3 }), M3b = b.rock(-8.4, 12, -11.2, 8.6, 7.4, 8, { seed: 36, yaw: -.2, top: [.14, .1] }), M3c = b.rock(11.8, 4, -9.6, 8, 13.4, 8, { seed: 37, yaw: -.35, lean: -.16, top: [-.16, .08] }), M0 = b.rock(16.4, -1, -6.8, 8.6, 9.4, 8.8, { seed: 38, yaw: -.3, lean: -.2, top: [-.14, .1] });
  const Mx = b.rock(-17, -1, -9.4, 11, 15, 10, { seed: 39, yaw: .35, lean: -.16, top: [.14, .06] });
  /* 鼻子：從高處往外伸出去四公尺，要先爬出去，再從它背上走回來 */
  const N1 = b.rock(8.8, 12.4, -3.4, 4.2, 3.9, 9, { seed: 45, yaw: .12, lean: .1, top: [-.05, .1], cut: 5 });

  /* 溝谷：往裡走的斜坡，上面有一塊卡在兩邊中間的大石頭，它和岩壁之間留一個洞，可以從後面鑽上去 */
  const G = b.rock(-1.4, -4, 1.2, 7.4, 6.4, 9.6, { seed: 41, cut: 0, rough: .05, box: .9, top: [.03, .36] });
  const K = b.rock(-1.6, 7.2, 2.6, 6.2, 3, 3.1, { seed: 42, cut: 6, rough: .16, top: [.12, .14], yaw: .2 });
  b.rock(-3.8, -1, 6.6, 3, 2.3, 2.6, { seed: 43, yaw: .6, rough: .16 }); b.rock(1.2, -1, 8, 2.6, 2.1, 2.2, { seed: 44, yaw: -.4, rough: .16 });

  /* 獨立岩柱：正面陡，背面有抓點；從柱頂可以跳回岩壁 */
  const P1 = b.rock(14.8, -1, 2.4, 4.6, 8.4, 4.8, { seed: 51, yaw: .35, taper: .05, cut: 3 }), P2 = b.rock(14.7, 6.4, 2.2, 3.7, 6.8, 3.9, { seed: 52, yaw: .1, taper: .06, lean: .08, back: -.12, cut: 4, top: [.06, .1] });

  /* 山頂 */
  b.rock(4.6, 20, -9.4, 4.4, 1.9, 3, { seed: 61, yaw: .3, rough: .15, taper: .3 }); b.rock(-3, 20, -8.2, 2.4, 1.6, 2, { seed: 62, yaw: -.5, rough: .15, taper: .2 });
  const gy = 21.2 * b.sy, gz = -9.6; b.gate = { x: .4, y: gy, z: gz }; for (const s of [-1, 1]) b.rock(.4 + s * 2, 20.8, gz, .9, 5, 1, { seed: 70 + s, cut: 3, rough: .03, taper: .03, tag: 'gate', box: 1 }); b.rock(.4, 25.7, gz, 6.4, .8, 1.25, { seed: 73, cut: 0, rough: .03, taper: -.05, tag: 'gate', box: 1, top: [0, 0] }); b.rock(.4, 24.5, gz, 4.6, .45, .7, { seed: 74, cut: 0, rough: .02, tag: 'gate', box: 1, top: [0, 0] });

  // 石頭縫裡塞中型和小型的石頭
  const up = q => [q[0], q[1], q[2] * b.sy, q[3] * b.sy, q[4], q[5]], cave = up([-15.4, -3, 2.2, 6.9, -2, 2.4]), back = up([11.4, 18, 0, 14.5, -3.6, 5.5]), ways = [[2.2, 4.6, 9.6, 17, -6, 0], [-1.8, .6, 7, 17, -7, 0], [-1.2, 2, 16, 22, -7, -3], [11, 13, 12, 17, -4, 2]].map(up), big = [A1, A0, A1b, A2, T, T0, B1, B0, S, M1, M1b, M2, M2b, M3, M3b, M3c, M0, Mx, N1];
  const Y = b.sy; b.sy = 1; plates(b, big, 52, 5, [cave, back]); // 先貼石板，再塞石頭
  studs(b, big, 34, 1.2, 3, 7, [cave, back, ...ways]); studs(b, [...big, P1, P2], 54, .5, 1.1, 8, [cave, ...ways]);

  b.sy = Y;
  /* 抓點：不是每條路都有，也不是每個都可靠 */
  const IN = [0, 0, -1], Z = { zig: .42 };
  b.line([[7.4, 1.6, 13], [6.6, 4.4, 13], [6, 5.9, 13]], IN, 's-ss', 1, Z); b.line([[4.6, 7, 13], [5.4, 10, 13]], IN, 's', 1.05, Z); // 岩脊 B 正面，和外傾的那一段
  b.line([[-8, 1.6, 13], [-8.8, 6, 13]], IN, 'sl-ls', 1, Z); b.line([[-7.4, 7.6, 13], [-8.8, 11.4, 13]], IN, 's-ls', .95, Z); // 岩脊 A 正面
  b.line([[-1.2, 4, 0], [-.8, 7.2, 0]], IN, 'w', .8, Z); // 溝谷盡頭，濕的
  b.line([[14.9, 1.2, -2], [14.2, 7, -2], [15, 12.4, -2.4]], [0, 0, 1], 'ss-s', .95, Z); // 岩柱背面
  b.line([[3.6, 10.6, -.6], [2.8, 13, 0], [3.6, 16.4, 0]], IN, 's-ss', 1, Z); b.line([[-.6, 9.4, 3], [-.2, 16.2, 3]], IN, 'll-', .8, Z); b.line([[-6.2, 12.6, 0], [-5.4, 16.6, 0]], IN, 's', 1.15, Z); b.line([[-.4, 17.2, 3], [1.2, 20.8, 3]], IN, 's-s', .9, Z);
  b.line([[8.6, 13, 6], [8.9, 16, 6]], IN, 's', 1.1, Z); b.line([[13, 13.3, -1.6], [13, 15.4, -2]], [-1, 0, 0], 's', 1, Z); // 鼻尖和側面
  b.finish();
  b.spawn = { x: 0, y: 0, z: 18, yaw: 0, pitch: .32 }; const sp = b.space.ray(0, 6, 18, 0, -1, 0, 9); if (sp) b.spawn.y = sp.y; const gt = b.space.ray(.4, gy + 2, gz, 0, -1, 0, 5); b.gate.y = gt.y; b.topY = b.gate.y; b.floorY = -14;
  b.wants = (kind, me) => kind === 'heave' && me.y > 5.5;
  return b;
}
