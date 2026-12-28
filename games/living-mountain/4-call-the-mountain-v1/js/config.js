// 主要的手感數字都在這裡；少數只用一次的寫在用它的地方，山的時間在 mountain.js 的 MT。長度是公尺，時間是秒。
export const CFG = {
  dt: 1 / 120, g: 11,

  // 身體
  eye: 1.6, tall: 1.72, rad: .26, stepUp: .4, walkable: .6, // walkable：地面法線的 y 至少要多少才站得住（.6 大約是 53 度）
  walk: 3.3, walkAccel: 57.2, /* 起步那一瞬間每秒加多少速度；越接近全速加得越少，約 0.13 秒到九成 */ airAccel: 6.5, airMax: 3.7,

  wallSlip: [.35, .65], // 走路撞到牆：前進方向和正對牆差多少（sin）以內完全不滑、多少以上完全順著牆滑（約 20 度、40 度）

  // 攀爬
  bodyOff: .66, leanOff: .2, shoulder: .2, shoulderY: -.22, handX: .22, handY: .2,
  lead: .46, stepAt: .24, armMax: .98, armBody: .9, pushDown: .34, reachTime: .23,
  speed: { solid: 1.05, edge: 1.05, loose: .86, wet: .68, bare: 1.05 },
  downMul: 1.15, climbEase: .06, // climbEase：爬行起步、停下各花多久（秒，越大越沉）

  // 體力（滿格 100）
  hold: { solid: 1, edge: 1, loose: 1.6, wet: 4.4, bare: 6 }, // 每秒
  still: { solid: .8, edge: .8, loose: 1, wet: 1, bare: .4 }, // 停著不動時的倍數
  reach: { solid: 1, edge: 1, loose: 1.2, wet: 1.8, bare: .55 }, // 每次伸手
  lean: 1.6, leanMin: .2, leanMax: 2.4, // 岩面往外傾多少，體力就多花多少；往裡斜的坡省力
  hopCost: 4, jumpCost: 11, catchCost: 4, slipCost: 9, mantleCost: 3,
  regen: 27, regenDelay: .35,
  wetSlide: .1, wetLimit: .26, looseTime: 1.7,

  heavy: { speed: .3, reach: 2.2, cost: 2.2, wet: 3.4, loose: 1.8 },
  float: { speed: 2.9, lead: .84, arm: 1.12, tap: .42 },
  slip: { cost: 12, min: .5, max: 1.25, keep: 5, daze: .35 },

  // 大震動。山只有這一條加速度（公尺/秒²，往上為正），速度、位移、天空、體重、跳躍全部從它算出來
  // kick 猛然一頂、rise 繼續上升、crest 到頂變慢、fall 急墜（比 g 大，人才會離地）。最後「接住」的力道由程式解出來，讓山剛好停回原位
  heave: { kick: 15, kickT: .14, rise: 3.5, riseT: [.62, .8], crest: -5.5, fall: -14, fallT: [.56, .64], catchT: .4 },
  // 腿和手臂：只有一條彈簧。腿只能推不能拉，所以山掉得比人快時腳會離地；手臂抓著岩石，兩個方向都拉得住
  leg: { k: 105, c: 6.5, back: 17, min: -.58 }, armK: 140, armC: 6, armBack: 17, /* back：撞下去之後站回來的阻力。大，才會一次到位不再晃 */
  // 大震動時的鏡頭（只改畫面）。頭是一顆有重量的球，用很鬆的彈簧接在身上：身體多受 1 倍體重，頭就往下點 nod 度、往旁邊歪 tilt 度
  // hz 一秒晃幾下、fade 多快停；hit 撞擊時再放大幾倍、stop 撞到最低點之後多快停、adapt 脖子幾秒撐住；rise 上升微顫幾度；lag 手慢幾秒
  head: { hz: 3, fade: 3.5, stop: 20, nod: 2.6, tilt: 1.3, hit: 3.4, adapt: .1, bob: .035, rise: .45, lag: .075 },
  // 撞擊後的餘震：點頭最多 nod 度、歪頭最多 tilt 度，T 秒內停，每秒晃 hz 下。不左右轉
  after: { nod: 1.2, tilt: .8, T: .6, hz: 4.5 },
  // 撞擊由下往上傳：從腳下 from 公尺開始，每秒 speed 公尺，傳得越遠越弱，fade 公尺外歸零。身體受力的時間不變
  wave: { from: 15, speed: 60, fade: 60 },

  // 以下三組只改畫面，不影響判定；選單「鏡頭晃動」調到 0 就完全沒有
  // 換手的重量：shift 往抓著的手靠幾公尺、ease 靠過去多快、grab 手抓牢時往下沉的力道、lose 手滑掉時的力道、lag/lagT/lagMax 起步停下時慢多少
  weight: { shift: .04, ease: .08, grab: 1.7, lose: 3, lag: .04, lagT: .15, lagMax: .03 },
  // 半空抓住時手臂被拉長：keep 留下幾成速度、drag/brake 手臂拉住的力道、max 最多滑幾公尺、back 拉回來多快
  hang: { keep: .35, drag: 1.5, brake: 9, max: .35, back: 8 },
  // 落地蹲多深：per × 撞擊速度²，最多 max 公尺。down 秒蹲到底，up 秒站起來（淺的～深的）
  land: { per: .0055, max: .7, down: .15, up: [.3, .6] },
  stride: 1.15, bob: .014, // 一步幾公尺、每步上下晃幾公尺（腳步聲和晃動共用）
  // 跳
  push: 5.8, sidePush: 3.1, outPush: .55, awayPush: 4.3,
  ripSpeed: 12,
  jumpBuf: .12, // 落地前（或翻上平台前）這麼多秒內按跳，落地那一刻就跳
  crack: [.35, .6, .8], // 鬆動的石頭撐到幾成時各裂一聲

  // 聲音知道你在哪裡：far 幾公尺內沒有石頭才算開闊；四面八方有 full 這麼多比例是空的就當作完全開闊；ease 幾秒跟上；hum 抬頭時山的低聲幾秒出現、幾秒消失
  ears: { far: 20, full: .45, ease: .4, hum: [2.6, 1.4] },

  // 墜落
  safeFall: 4.2, hurtPerM: 2.6, hurtMax: 32, injMax: 48, healPerS: 1.5,
};
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const rng = seed => { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };
// 三維向量，一律是 [x,y,z]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1e-9; return [a[0] / l, a[1] / l, a[2] / l]; };
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
