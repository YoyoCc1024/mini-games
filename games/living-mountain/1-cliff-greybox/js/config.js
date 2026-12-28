// 所有可以調的數字都在這裡。長度是公尺，時間是秒。
export const CFG = {
  dt: 1 / 120,          // 模擬固定步長，和畫面更新率無關
  g: 11,
  R: 36,                // 岩壁彎曲半徑（只影響畫面和水平距離換算）

  // 身體
  eye: 1.6, halfW: 0.24, tall: 1.72,
  walk: 3.3, walkAccel: 26, airAccel: 6.5, airMax: 3.7,

  // 攀爬
  bodyOff: 0.74,        // 眼睛離岩面的距離
  leanOff: 0.2,        // 轉頭看遠處時，身體多往外靠多少
  shoulder: 0.2, shoulderY: -0.22,
  handX: 0.22, handY: 0.2,      // 雙手相對眼睛的自然位置
  lead: 0.46,           // 伸手時往移動方向多伸多少
  stepAt: 0.24,         // 手落後自然位置多少才換手
  bareAt: 0.44,         // 找不到抓點時，落後多少才直接按在光滑岩面
  armMax: 0.95,
  pushDown: 0.3,        // 抓點最低可以低於眼睛多少
  reachTime: 0.23,
  speed: { solid: 0.86, edge: 0.86, loose: 0.86, wet: 0.7, bare: 0.44 },
  sideMul: 0.95, downMul: 1.15,

  // 體力（滿格 100）
  hold: { solid: 1.0, edge: 0.8, loose: 1.6, wet: 5.2, bare: 11 }, // 每秒
  reach: { solid: 1.5, edge: 1.5, loose: 1.5, wet: 2.4, bare: 3.6 }, // 每次伸手
  jumpCost: 11, catchCost: 4, slipCost: 9, mantleCost: 3,
  regen: 27, regenDelay: 0.35,
  wetSlide: 0.1, wetLimit: 0.26,
  looseTime: 1.7,

  waterDrain: 30,       // 站在大瀑布裡每秒花的體力

  // 大震動時怎麼爬。變重：動得慢、又累；變輕：身體撐得更高，手伸得更遠；山往下掉時手還在半空：往下滑一段
  heavy: { speed: 0.3, reach: 2.2, cost: 2.2, wet: 3.4, loose: 1.8 },          // 移動速度、伸手時間、伸手體力、濕手滑動、鬆石頭鬆脫的倍數
  float: { speed: 2.9, lead: 1.0, down: 0.95, side: 0.95, arm: 0.92, tap: 0.42 },          // 移動速度倍數；手往前伸多遠；抓著的手可以低於眼睛、偏離肩膀多少；按一下會拉多久
  slip: { cost: 12, min: 0.5, max: 1.25, keep: 5, daze: 0.35 },                // 體力、最少和最多滑幾公尺；體力最多扣到剩多少（滑一下不會讓你直接掉下去）；滑完愣多久

  // 跳
  push: 5.8,            // 放手跳出去的蹬力，永遠一樣大
  sidePush: 3.1,
  outPush: 0.55,
  ripSpeed: 11,         // 掉太快就抓不住
  catchR: 0.62,

  // 墜落
  safeFall: 2.4, hurtPerM: 2.6, hurtMax: 32, injMax: 48, healPerS: 1.5,
};
export const KIND_NAME = { solid: '穩固', wet: '濕滑', loose: '鬆動', bare: '光滑岩面', edge: '岩緣' };
// 四個朝向：0 正面、1 朝 +x、2 朝 -x、3 朝 -z
export const N = [[0, 0, 1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]];
export const T = [[1, 0, 0], [0, 0, -1], [0, 0, 1], [-1, 0, 0]]; // 面向岩壁時的右手邊
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
