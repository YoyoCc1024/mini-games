// 測試用的兩條走法：只抓緊、借山的力。都是路標，手怎麼放由遊戲自己決定
const w = (x, z = 1.1) => ({ walk: 1, x, z }), c = (x, y) => ({ x, y }), top = (x, y) => ({ x, y, top: 1 }), rest = { rest: 1 };
export const S = {
  start: [w(-4.8, 1), c(-4.8, 3.4), c(-3.6, 5.4), c(-2.3, 6.8), c(-2.1, 9.5), top(-3.8, 9.7), rest],
  sweep1: [w(-13, 1.1), c(-13, 9.6), c(-16.2, 10.3), c(-16.8, 12.2), c(-16.8, 14.2), top(-18.2, 14.8), rest, { at: 13.2 }, w(-17.8, 1), c(-16.2, 14.9), c(-14.9, 15.2), top(-13.4, 15.4), rest, { at: 13.8 }, w(-13.9, .8), c(-14.6, 15.9), c(-16, 17.6), c(-15.2, 19.5), top(-12.6, 19.9), rest],
  long2: [w(-12.6, 1), c(-13, 22.4), c(-13.7, 25.2), top(-15.2, 25.9), rest, { at: 24.4 }, w(-14.7, 1), c(-13.4, 26.3), c(-11.2, 28.3), top(-9.4, 28.8), rest, { at: 27.4 }, w(-8.4, .8), c(-7, 29.4), c(-4.9, 31.3), top(-3.2, 31.5), rest],
  short2: [{ calm: 1 }, w(-5.4, 1), c(-5.2, 21), c(-5, 23.9), top(-3.8, 24.4), rest, w(-4, .8), c(-4.75, 24.9), c(-4.8, 26.9), top(-6.1, 28.1), rest, { at: 26.5 }, w(-5.9, .8), c(-5.2, 28.6), c(-4.8, 30.2), c(-4.7, 31.4), top(-3.2, 31.6), rest],
  under: [w(0, 1), w(4.5, .8), w(9, 1)],
  right3: [w(15.3, 1), c(15.6, 31.8), c(18, 32.8), c(19.3, 34.8), top(20.7, 35.8), rest, { at: 34.2 }, w(20.4, .8), c(19.2, 36.3), c(18.4, 38), c(17.4, 40.4), top(15.8, 40.7), rest, { at: 39.2 }, w(12.5, 1), c(12.8, 43), c(15, 45.2), top(16.9, 45.9), rest, { at: 44.3 }, w(16.5, .8), c(15.8, 46.4), c(15.6, 47.6), c(15.6, 49.1), top(14, 49.5), rest],
  cave3: [w(-1.7, 1), c(-1.9, 34.6), c(-1.5, 37.4), c(-1.5, 39.8), top(0, 40.1), { at: 38.6 }, w(1.1, .4), { until: 'mass', max: 30 }, w(3.4, -.6), w(4.4, -2.4), w(4.6, -4.4), w(4.6, -6.3), { float: 1 }, w(9, -6.3), w(11.6, -6), w(11.6, .9), rest],
  long4: [w(14.2, 1), { hop: 1, x: 17.4, z: .9 }, { at: 47.2 }, w(17.4, .9), c(17.5, 49), c(19.4, 50.4), c(19.7, 52.4), top(20.8, 53.4), rest, { at: 51.8 }, w(20.5, .8), c(19.2, 53.9), top(16.9, 54.8), rest, { at: 53.2 }, w(16.4, .8), c(15.7, 55.2), c(15.6, 56.4), c(15.6, 58.1), top(14, 58.5), rest],
  short4: [w(9.2, 1), c(9, 51), c(9.1, 53.4), top(10.6, 54.2), rest, { at: 52.6 }, w(10.2, .8), c(9.4, 54.8), c(8.9, 57), c(8.9, 58.3), top(10.6, 58.5), rest],
  sweep5: [w(14.3, 1), { hop: 1, x: 17.6, z: .9 }, { at: 56.2 }, w(18.4, .9), c(18.4, 58), c(20.3, 58.9), c(19.6, 60.6), c(17.6, 61.7), c(17.5, 63), top(19, 63.3), rest, { at: 61.7 }, w(20.4, .8), c(20.5, 65), c(19, 67.2), c(17, 68.6), top(15.4, 68.9), rest],
  finish: [w(11.4, .9), c(11.8, 70.6), c(12.6, 72.6), top(12.8, 75.8), w(10.6, -1.2), w(9.2, -3)],
};
// 借力：在平台邊等山把人抬起來，跳上普通跳不到的平台
const leap = (x, y, back) => ({ leap: { x, y }, from: 'foot', q: .45, back });
S.leap1 = [w(-6.4, 4), leap(-6.4, 13.3), top(-6.4, 15.4), { at: 13 }, w(-6.4, 2.6), leap(-6.4, 18.7), top(-6.4, 20.8), rest];
S.third1 = [w(-3.6, 1.5), { ...leap(-3.6, 23), else: 'A' }, top(-3.6, 25.2), rest, { goto: 'B' }, { label: 'A' }, ...S.short2.slice(0, 6), { label: 'B' }, { at: 22.8 }, ...S.short2.slice(6)];
S.third5 = [w(11.7, 1), { ...leap(12.1, 72.6), else: 'C' }, c(12.6, 73), { goto: 'D' }, { label: 'C' }, ...S.finish.slice(0, 3), { label: 'D' }, ...S.finish.slice(3)];
S.leap5 = [w(12.2, 4), leap(12.2, 62.4), top(12.2, 64.5), { at: 62.1 }, w(12.2, 2.6), leap(12.2, 67.7), top(12.2, 69.8), rest];
// 用大震動爬牆：等它來，爬到斷口下緣，最高點跳過去，再趁變輕把手伸到最遠
const ride = (x, y) => ({ x, y, ride: 1 }), rtop = (x, y) => ({ x, y, top: 1, ride: 1 }), wleap = (x, y, o) => ({ leap: { x, y }, q: .45, ...o });
S.wallA = [w(-3.4, 1), { until: 'heave', max: 70 }, c(-2.6, 9.72), wleap(-2.35, 12.7, { else: 'LA' }), ride(-2.4, 13.4), ride(-1.7, 14.8), ride(-1, 15.9), ride(.08, 17.3), ride(.1, 18.8), rtop(-1.3, 19.9), rest, { goto: 'DA' },
  { at: 12.8 }, w(-1.1, 1), rest, c(-1.45, 15.2), c(-.65, 16.4), c(.08, 17.6), c(.1, 18.8), top(-1.3, 19.9), rest, { goto: 'DA' }, // 沒力掉到小台上：歇一下，從那裡接著爬
  { label: 'LA' }, ...S.sweep1, { label: 'DA' }]; // 三次都沒過去：走左邊那一大圈
// 濕的那段：站在平台上看到預告就爬，趕在山升起來之前離開濕的抓點；最高點再從上層平台跳到最後一個平台
S.wet5 = [w(10.05, 1), { until: 'heave', max: 70 }, c(9.95, 58.6), c(9.6, 59.4), c(9.55, 61.95), ride(9.5, 62.8), rtop(10.9, 63.8), { at: 62.1 }, w(12.2, 2.6), leap(12.2, 67.7), top(12.2, 69.8), rest];
// 橫著過凹洞：掛在平台右邊的抓點，最高點往右跳過去；下一次最高點再往上
S.side5 = [w(14.3, 1), { until: 'heave', max: 70 }, c(14.3, 58.5), wleap(17.6, 61.6, { else: 'LB' }), ride(17.5, 63), rtop(19, 63.3), { at: 61.7 }, w(20.4, .8), ride(20.5, 64.9), wleap(18.95, 67.2, { opt: 1 }), ride(17, 68.6), rtop(15.4, 68.9), rest, { goto: 'DB' }, { label: 'LB' }, ...S.sweep5, { label: 'DB' }];
const at = y => ({ at: y }); // 記號：站在這個高度的平台時，從這裡接著走（摔下來之後用）
const cat = (...a) => a.flat();
export const HOLD = cat(at(0), S.start, at(8), S.sweep1, at(18.4), S.long2, at(30), S.under, S.right3, at(48), S.long4, at(57), S.sweep5, at(67.4), S.finish);
export const RIDE_A = cat(at(0), S.start, at(8), S.wallA, at(18.4), rest);
export const RIDE_B = cat(at(57), S.side5, at(67.4), rest), RIDE_C = cat(at(57), S.wet5, at(67.4), rest), REST5 = cat(at(57), S.sweep5, at(67.4), rest);
export const USE = cat(at(0), S.start, at(8), S.wallA, at(18.4), S.third1, at(30), S.cave3, at(48), S.short4, at(57), S.wet5, at(67.4), S.third5);
export const USE_B = cat(at(0), S.start, at(8), S.wallA, at(18.4), S.third1, at(30), S.cave3, at(48), S.long4, at(57), S.side5, at(67.4), S.third5); // 第二次大震動改成橫著過凹洞
export const SHORT = cat(at(0), S.start, at(8), S.sweep1, at(18.4), S.short2, at(30), S.under, S.right3, at(48), S.short4, at(57), S.sweep5, at(67.4), S.finish); // 走兩條夾著鬆動和濕滑抓點的近路
export const USE_OLD = cat(at(0), S.start, at(8), S.leap1, at(18.4), S.third1, at(30), S.cave3, at(48), S.short4, at(57), S.leap5, at(67.4), S.third5); // 上一版的走法：只從平台跳
