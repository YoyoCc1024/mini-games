// 舉心的測試山壁：三段岩壁、三層平台，山頂有一座石台。+z 是山外面，-z 是山裡面。
import { Builder } from './build.js';
import { mover } from './heart.js';
import { rng } from './config.js';

// 貼在大面上的石板：讓平平的大面有層次。只貼在兩旁，中間要爬的岩壁保持光滑
function plates(b, on, n, seed, no) {
  const r = rng(seed), F = []; let sum = 0; for (const k of on) for (const f of k.f) if (f.area > 9 && Math.abs(f.n[1]) < .5) { sum += f.area; F.push([sum, f, k]); }
  let made = 0; for (let i = 0; i < n * 8 && made < n; i++) {
    const w = r() * sum, [, f, k] = F.find(q => q[0] >= w), V = f.v, a = 1 + Math.floor(r() * (V.length - 2)), u = Math.sqrt(r()), v = r(), m = f.n, p = [0, 1, 2].map(k => V[0][k] * (1 - u) + V[a][k] * u * (1 - v) + V[a + 1][k] * u * v), l = Math.hypot(m[0], m[2]), S = Math.min(2.6, Math.sqrt(f.area) * .42), W = S * (.7 + r() * .9), H = S * (.5 + r() * .9), out = .16 + r() * r() * .42, d = 1.4;
    if (p[1] < .6 || no.some(q => p[0] > q[0] && p[0] < q[1] && p[1] > q[2] && p[1] < q[3] && p[2] > q[4] && p[2] < q[5]) || b.rocks.some(q => q !== k && q.solid(p[0] + m[0] * .5, p[1] + m[1] * .5, p[2] + m[2] * .5))) continue;
    b.rock(p[0] + m[0] * (out - d / 2), p[1] - H / 2 + m[1] * (out - d / 2), p[2] + m[2] * (out - d / 2), W, H, d, { yaw: Math.atan2(m[0], m[2]), lean: -m[1] / l + (r() - .4) * .12, seed: seed * 997 + i, taper: .12, rough: .1, cut: 4, box: .6, tag: 'mid', top: [(r() - .5) * .5, .7 + r() * .5] }); made++; // 上緣是斜的，站不住
  }
}
export const LV = { t1: 5.2, t2: 15, top: 22.4, w1: 4.6, w2: 1, w3: -2.6 }; // 三層平台的高度、三面岩壁的正面在哪裡
/* 會動的石頭：[名字, 左右, 底, 寬, 高, 哪一面岩壁, 伸出多少, 生病] */
export const STONES = [
  ['一左', -2.8, 0.4, 3.0, 1.8, 'w1', 1.35], ['一右', 2.1, 1.5, 2.5, 1.9, 'w1', 1.3],
  ['二左下', -4.0, 6.3, 2.8, 2.0, 'w2', 1.35], ['二左中', -0.8, 9.0, 2.6, 1.8, 'w2', 1.35], ['二左上', 2.3, 12.1, 2.3, 1.6, 'w2', 1.3],
  ['二右病', 2.8, 6.9, 2.5, 1.9, 'w2', 1.35, 1], ['二右上', 5.2, 10.3, 2.6, 1.8, 'w2', 1.3],
  ['三左', -3.9, 15.9, 2.7, 1.9, 'w3', 1.3], ['三中病', -1.1, 19.4, 2.4, 1.6, 'w3', 1.3, 1], ['三右下', 4.7, 16.4, 2.7, 1.9, 'w3', 1.3], ['三右上', 1.9, 18.9, 2.4, 1.6, 'w3', 1.3],
];
export function buildTrial() {
  const b = new Builder(3), V = LV; b.name = 'heart'; const ledge = r => { r.ledge = true; return r; };
  // 山腳
  b.rock(0, -8, 12, 60, 8, 50, { tag: 'ground', cut: 0, rough: 0, taper: .3, seed: 1, box: 1, top: [0, 0] });
  for (const [x, z, w, d, h, tx, tz, y] of [[-16, 15, 15, 12, .5, .03, .06, .5], [17, 14, 14, 12, .55, -.04, .07, .2]]) b.rock(x, -3, z, w, 3 + h, d, { tag: 'ground', seed: 100 + Math.round(x), yaw: y, top: [tx, tz], taper: .5, cut: 0, rough: .05 });
  // 三面要爬的岩壁：大、光滑、稍微前後錯開
  const wall = (x, w, y0, y1, z, seed, yaw = 0, d = 9) => ledge(b.rock(x, y0, z - d / 2, w, y1 - y0, d, { seed, tag: 'wall', box: 1, cut: 0, rough: .02, taper: .0, lean: -.02, yaw, top: [0, .015] }));
  wall(-.2, 13, -1, V.t1, V.w1, 11); wall(-4.4, 8.4, V.t1 - 2, V.t2, V.w2, 12, .03); wall(4, 9, V.t1 - 2, V.t2 - .02, V.w2 - .08, 13, -.03); wall(-4, 8.6, V.t2 - 2, V.top, V.w3 - .05, 14, -.03, 12); wall(4, 8.8, V.t2 - 2, V.top - .02, V.w3, 15, .03, 12);
  // 兩旁的大岩塊：把人框在中間，也讓它看起來是一座山
  const side = [[-10.4, -1, 3.4, 6.6, 12, 8, 21, .25, -.1], [10.6, -1, 3.2, 6.8, 13.5, 8.4, 22, -.25, -.1], [-12, 8, -2, 8, 16, 9, 23, .3, -.1], [12.4, 9, -2.4, 8.4, 14, 9, 24, -.3, -.12], [-9.6, 10.4, -.6, 4.8, 8.6, 6, 25, .15, -.06], [9.8, 11.8, -1.4, 4.6, 8, 6, 26, -.2, -.08], [-9.6, 17.6, -5.4, 6.4, 8.5, 8, 27, .3, -.12], [10.2, 17.6, -6, 6.6, 7.4, 8, 28, -.35, -.14], [-15.4, -1, 8.4, 6, 6, 6, 29, .6, -.2], [15.4, -1, 8.2, 6, 5, 6, 30, -.5, -.2], [0, 14, -15.5, 24, 13, 8, 31, 0, -.12]].map(([x, y, z, w, h, d, seed, yaw, lean]) => b.rock(x, y, z, w, h, d, { seed, yaw, lean, cut: 5, rough: .13 }));
  plates(b, side, 46, 5, [[-7, 7, -2, 24, -9, 9]]);
  // 平台上散著幾塊矮石頭，可以踩、可以把心石放上去
  for (const [x, y, z, s, q] of [[-5.6, V.t1 - .2, 3.6, 1, 1], [-5.9, V.t2 - .2, .2, 1, 3], [-6.4, -.2, 9.6, 1.6, 5], [6.6, -.2, 10.2, 1.9, 6]]) b.rock(x, y, z, s * 1.4, s * .8, s, { seed: 60 + q, yaw: q, rough: .18, cut: 6, tag: 'mid' });
  // 會動的石頭：蓋的時候擺在完全伸出的位置
  b.movers0 = STONES.map(([name, x, y, w, h, W, out, sick], i) => { const z = V[W], P = out + .05, d = P + 1.5; return mover(b.rock(x, y, z + P - d / 2, w, h, d, { seed: 200 + i, box: .6, cut: 5, rough: .15, taper: .08, lean: -.04, keepTop: 1, top: [0, .05], tag: 'mid' }), [0, 0, 1], out, { sick, name }); });
  // 山頂：一圈往中間靠的石頭，圍著一座石台
  const gx = 0, gz = -7, gy = V.top; for (let i = 0; i < 7; i++) { const a = (48 + i * 44) / 180 * Math.PI, x = gx + Math.sin(a) * 3.2, z = gz + Math.cos(a) * 2.8; b.rock(x, gy - .5, z, 1.1, 3 + (i % 3) * .7, .9, { seed: 70 + i, yaw: Math.atan2(gx - x, gz - z), lean: .16, back: -.2, taper: .16, rough: .1, cut: 4, tag: 'gate' }); }
  b.rock(gx, gy - .3, gz, 1.5, 1.2, 1.4, { seed: 90, rough: .06, cut: 3, keepTop: 1, tag: 'gate', top: [0, .04] });
  b.finish();
  const gt = b.space.ray(gx, gy + 3, gz, 0, -1, 0, 5); b.gate = { x: gx, y: gt.y + .1, z: gz }; b.topY = b.gate.y; b.floorY = -14; b.spawn = { x: 0, y: 0, z: 12.5, yaw: 0, pitch: .22 }; const sp = b.space.ray(0, 6, 12.5, 0, -1, 0, 9); b.spawn.y = sp.y; b.wants = () => false;
  return b;
}
