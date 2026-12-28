// 岩壁在判定裡是平的，畫面上把它彎成一個向內抱的弧，站在哪裡都看得到整面牆。
import { CFG, N } from '../config.js';
const R = CFG.R;
export function bend(x, y, z, out) { const a = x / R, r = R - z; out.x = Math.sin(a) * r; out.y = y; out.z = R - Math.cos(a) * r; return out; }
export const bendYaw = x => -x / R;
// 法線編號 n 在畫面上的水平方向
export function bendDir(x, dx, dz, out) { const a = -x / R, s = Math.sin(a), c = Math.cos(a); out.x = c * dx + s * dz; out.y = 0; out.z = -s * dx + c * dz; return out; }
export const bendN = (x, n, out) => bendDir(x, N[n][0], N[n][2], out);
