// 大瀑布的水在哪裡。判定和畫面都讀這一份，看到水的地方才有水。
import { clamp, lerp, smooth } from './config.js';
export const W = { x0: 2, x1: 7, top: 71.8, eaveY: 34.4, eaveZ: 2.5, shelfY: 30, shelfZ: 4.6, back: -1.2, thick: 1.35 };
export const fallen = u => u <= 0 ? 0 : u < 1.7 ? 5 * u * u : 14.45 + 17 * (u - 1.7); // 水頭落下的距離
// 某個高度的水，前後各到哪裡
export function band(y) {
  if (y > W.eaveY + .9) return [W.back, W.back + W.thick];
  if (y > W.eaveY) return [W.back, W.eaveZ + .7];
  if (y > W.shelfY + .7) return [W.eaveZ + .05, W.eaveZ + 1.15];
  if (y > W.shelfY) return [W.eaveZ + .05, W.shelfZ + .8];
  return [W.shelfZ + .05, W.shelfZ + 1.3];
}
// w: {front, tail}：水頭和水尾現在的高度
export function inMass(w, x, y, z) { if (!w || y < w.front || y > w.tail || x < W.x0 || x > W.x1) return false; const b = band(y); return z > b[0] && z < b[1]; }
// 離水多近（0 遠，1 就在旁邊），以及有沒有遮蔽
export function roar(w, x, y, z) {
  if (!w) return { near: 0, cover: 0 };
  const top = Math.min(w.tail, W.top), bot = Math.max(w.front, 0); if (top <= bot) return { near: 0, cover: 0 };
  const cy = clamp(y, bot, top), b = band(cy), dx = Math.max(W.x0 - x, 0, x - W.x1), dz = Math.max(b[0] - z, 0, z - b[1]), d = Math.hypot(dx, dz, y - cy), near = 1 / (1 + Math.pow(d / 5, 1.4)) * clamp((top - bot) / 14, .25, 1);
  const inCave = x > 2.8 && x < 6.4 && y > 38 && z < -1.5, under = x > .4 && x < 8.6 && y < 33.6 && y > 29.5 && z < W.eaveZ - .1;
  return { near, cover: inCave ? clamp((-1.4 - z) / 1.2, 0, 1) : under ? clamp((W.eaveZ - z) / .7, 0, 1) : 0 };
}
// 豎井裡的水面
export const SH = { x0: 3.5, x1: 5.7, z0: -7.4, z1: -5.2, y0: 38.6, out: 48, max: 48.22 };
export const inShaft = (x, z, m = 0) => x > SH.x0 - m && x < SH.x1 + m && z > SH.z0 - m && z < SH.z1 + m;
