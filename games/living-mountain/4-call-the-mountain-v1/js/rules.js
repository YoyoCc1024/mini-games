// 「喚山」所有規則的數字都在這裡。距離是公尺，時間是秒。
export const R = {
  dt: 1 / 120, g: 16, eye: 1.65, rad: .6,
  walk: 7, accel: 60, air: 16, airMax: 11, jump: 6.6, step: .55, steep: 1.35, mantle: 1.7,
  charge: .75, cool: .28,                       // 按住多久算蓄滿、兩次之間隔多久
  launch: { v: [14.5, 21.5], fwd: [4.5, 8], T: .26, R: [3.4, 4.6], wet: .5 }, // 把自己拋高：離地速度（輕、重）、往前帶多少、山隆起要幾秒、多寬、踩在黑水上剩幾成
  call: { speed: 34, far: 42, R: [4.6, 7.4], H: [2.6, 5], bite: [2.6, 7.5], T: .3, ridge: 1.15 }, // 叫遠處的山：浪多快、多遠、隆起多寬多高、能衝進黑水幾公尺
  dive: { speed: 36, min: 2.6, H: 2.6 },        // 從空中拍下去
  gain: .14,                                    // 每拔掉一條病根，力氣多幾成
  demon: { size: 1, speed: 3.1, poise: [100, 165, 230], regen: 7, down: 6, wet: [4.2, 5, 5.8], rear: 1.05, ring: 15, pull: .85, reach: 5.2 },
};
