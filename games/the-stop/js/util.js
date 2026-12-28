// 共用小工具
export const TAU = Math.PI * 2;
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => t * t * (3 - 2 * t);
export const easeOut = (t) => 1 - (1 - t) * (1 - t);
export const easeIn = (t) => t * t;
// 角度差，結果在 -PI..PI
export const angDiff = (a, b) => {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return d;
};
export const turnTo = (a, b, maxStep) => {
  const d = angDiff(a, b);
  return a + clamp(d, -maxStep, maxStep);
};
// 指數平滑：k 越大追得越快，跟幀率無關
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const dist2 = (ax, az, bx, bz) => {
  const dx = ax - bx, dz = az - bz;
  return dx * dx + dz * dz;
};
export const len = (x, z) => Math.hypot(x, z);

// 可重現的亂數（mulberry32）
export function rng(seed = 1) {
  let s = seed >>> 0;
  const f = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(a + (b - a + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.sign = () => (f() < 0.5 ? -1 : 1);
  return f;
}
export const R = rng(Date.now() & 0xffff);

// 點到扇形：是否在攻擊範圍內
export function inArc(ox, oz, facing, range, halfAngle, px, pz, pr = 0) {
  const dx = px - ox, dz = pz - oz;
  const d = Math.hypot(dx, dz);
  if (d > range + pr) return false;
  if (d < pr + 0.3) return true;
  const a = Math.atan2(dx, dz);
  return Math.abs(angDiff(facing, a)) <= halfAngle + Math.asin(Math.min(1, pr / Math.max(d, 0.001)));
}
