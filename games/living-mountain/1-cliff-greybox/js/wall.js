import { Builder } from './build.js';
import { SH } from './water.js';
import { Space } from './space.js';

// 岩體本身：一根根高低不同的方柱。柱子之間的縫就是岩脈。
export function mass(b, x0, x1, y0, y1, face, back = -9, w = 2) {
  for (let x = x0; x < x1 - .01; x += w) {
    const f = face(x + w / 2);
    b.box(x, Math.min(x + w, x1), y0, y1, back, f, 'mass');
    b.seams.push({ x, y0, y1, z: Math.max(f, face(x - w / 2)) });
  }
}

// 第 1 步：一小段測試岩壁
export function buildTest() {
  const b = new Builder(11);
  b.name = 'test';
  b.box(-26, 26, -8, 0, -9, 24, 'ground', { noEdge: true });
  const rel = [0, .18, -.1, .1, 0, .22, 0, -.12, .15, 0, .2, -.05, .1, 0];
  mass(b, -14, 14, 0, 14, x => rel[Math.floor((x + 14) / 2)]);
  b.platform('A', -2, 3, 6, 2.1);
  b.platform('B', 2, 6.4, 11, 2);
  b.box(-6.5, -3.6, 8.6, 9.2, -.4, 1.5, 'eave');
  // 穩固：左邊的主線，一路到平台 A
  b.line([[-3.2, 1.1], [-3.4, 3.4], [-2.9, 6.2], [-2.7, 7.4]], 's', .82);
  // 濕滑：右邊
  b.line([[4.4, 1.2], [4.0, 5.2], [3.7, 7.2]], 'w', .8);
  // 鬆動＋穩固：更右邊
  b.line([[7.2, 1.2], [7.4, 9.6], [7.0, 12.2]], 'lls', .85);
  // 平台 A 往上到 B
  b.line([[-.6, 7.2], [.4, 9.2], [1.3, 11.4], [1.5, 12.3]], 's', .85);
  b.spawn = { x: 0, y: 0, z: 7, yaw: 0, pitch: .25 };
  b.topY = 14; b.top = { x: 0, y: 14 };
  b.finish();
  return b;
}

// 把洞挖掉：方塊減方塊，剩下最多六塊
export function carve(b, holes, tags = ['mass', 'channel']) {
  let out = [];
  for (const q of b.boxes) {
    if (!tags.includes(q.tag)) { out.push(q); continue; }
    let parts = [q];
    for (const h of holes) {
      const next = [];
      for (const p of parts) {
        if (p.x1 <= h.x0 || p.x0 >= h.x1 || p.y1 <= h.y0 || p.y0 >= h.y1 || p.z1 <= h.z0 || p.z0 >= h.z1) { next.push(p); continue; }
        const c = { ...p }; const put = o => next.push({ ...c, ...o, skip: '' });
        if (c.y0 < h.y0) { put({ y1: h.y0 }); c.y0 = h.y0; } if (c.y1 > h.y1) { put({ y0: h.y1 }); c.y1 = h.y1; }
        if (c.x0 < h.x0) { put({ x1: h.x0 }); c.x0 = h.x0; } if (c.x1 > h.x1) { put({ x0: h.x1 }); c.x1 = h.x1; }
        if (c.z0 < h.z0) { put({ z1: h.z0 }); c.z0 = h.z0; } if (c.z1 > h.z1) put({ z0: h.z1 });
      }
      parts = next;
    }
    out.push(...parts);
  }
  b.boxes = out;
}

// 斷掉的地方：岩壁缺了一塊，裡面很深，手摸不到底。下緣是斜的斷面，腳站不住；所以平常過不去
export function broken(b, x0, x1, y0, y1, depth = 1.7, o = {}) {
  // o.steps：上緣可以一階一階高低不同，[[從哪個 x 開始, 上緣多高], …]
  const S = [[x0, y1], ...(o.steps || [])].map((s, i, a) => ({ x0: s[0], x1: a[i + 1] ? a[i + 1][0] : x1, y1: s[1] })), n = 5, h = Math.min(depth * .85, (Math.min(...S.map(s => s.y1)) - y0) * .85);
  const old = new Set(b.boxes), cols = []; carve(b, S.map(s => ({ x0: s.x0, x1: s.x1, y0, y1: s.y1, z0: -depth, z1: 9 })), ['mass']);
  // 側面只有一部分露在缺口裡的方塊，在缺口的上緣切成兩塊
  b.boxes = b.boxes.flatMap(q => { if (old.has(q)) return [q]; let P = [q]; for (const s of S) P = P.flatMap(p => (p.x0 === s.x1 || p.x1 === s.x0) && p.y0 < s.y1 - .001 && p.y1 > s.y1 + .001 && p.y0 >= y0 ? [{ ...p, y1: s.y1, noEdge: true }, { ...p, y0: s.y1 }] : [p]); return P; });
  // 露出來的斷面由畫面另外畫（越裡面越暗），這裡把方塊自己的那幾面關掉
  for (const q of b.boxes) if (!old.has(q)) {
    if (q.y1 === y0) { q.noEdge = true; q.skip = 'bt'; for (const s of S) { const a = Math.max(s.x0, q.x0), c = Math.min(s.x1, q.x1); if (c > a) cols.push({ x0: a, x1: c, f: q.z1, y1: s.y1 }); } continue; }
    let k = 'b'; for (const s of S) { const dx = Math.min(q.x1, s.x1) - Math.max(q.x0, s.x0), dy = Math.min(q.y1, s.y1) - Math.max(q.y0, y0); if (dx > 0 && q.y0 === s.y1) k += 'u'; if (dy > 0 && q.x1 === s.x0) k += 'r'; if (dy > 0 && q.x0 === s.x1) k += 'l'; if (dx > 0 && dy > 0 && q.z1 === -depth) k += 'f'; } q.skip = k;
  }
  cols.sort((a, c) => a.x0 - c.x0);
  for (const c of cols) for (let i = 0; i < n; i++) b.box(c.x0, c.x1, y0, y0 + .02 + h * i / n, -depth, c.f - (depth + c.f) * i / n, 'slope', { slope: true, noEdge: true });
  (b.gaps || (b.gaps = [])).push({ x0, x1, y0, y1: Math.max(...S.map(s => s.y1)), z: -depth, h, cols, S, ...o });
}

/* 整面岩壁，高 74 公尺。由下往上：
   0–8 熟悉手感 → 8–18.4 大震動區 → 18.4–30 安靜 → 30–48 大瀑布區 → 48–57 安靜 → 57–67.4 大震動區 → 67.4–74 安靜登頂 */
export const TOP = 74, CH = { x0: 1, x1: 8, w0: 2, w1: 7, z: -1.2 }; // 水道 7 公尺寬，水只走中間有水痕的 5 公尺
// 水道左邊的轉角碎掉了：從 x 到水道口的正面、轉過去的側面，還有旁邊那塊小台的斷頭，都抓不住。碎面由畫面另外畫
export function crumble(b, q) {
  const raw = (x0, x1, y0, y1, z0, z1) => b.box(x0, x1, y0, y1, z0, z1, 'slope', { slope: true, noEdge: true }), [a, c, d] = q.ledge;
  raw(q.x, CH.x0 + .06, q.y0, q.y1, .2, .36); raw(CH.x0, CH.x0 + .06, q.y0, q.y1, CH.z, .36); raw(q.x, q.x + .1, a, c, -.6, d);
  (b.crumbles || (b.crumbles = [])).push({ ...q, xc: CH.x0, zf: .3, zb: CH.z });
}
export function buildWall() {
  const b = new Builder(23); b.name = 'wall'; b.channel = CH;
  b.box(-34, 36, -8, 0, -9, 27, 'ground', { noEdge: true });
  // 岩體：左邊較矮，右邊一路到頂，天際線一眼看得出哪裡是山頂
  const top = x => x < -17 ? 38 : x < -13 ? 45 : x < -9 ? 51.5 : x < -5 ? 57 : x < -1 ? 66 : x < 1 ? TOP + 2.6 : x > 20 ? 68.6 : x > 18 ? 71.4 : TOP;
  const rel = x => { const i = Math.round(x * .5 + 40); return [0, .16, -.08, .1, .02, .2, -.04, .12, 0, .22, -.1, .08][((i * 7) % 12 + 12) % 12]; };
  for (let x = -21; x < CH.x0 - .01; x += 2) { const f = x > -2 ? .3 : rel(x); b.box(x, x + 2, 0, top(x + 1), -9, f, 'mass'); b.seams.push({ x, y0: 0, y1: top(x + 1) - .3 }); }
  for (let x = CH.x1; x < 22; x += 2) { const f = x < 9 ? .3 : rel(x); b.box(x, x + 2, 0, top(x + 1), -9, f, 'mass'); b.seams.push({ x, y0: 0, y1: top(x + 1) - .3 }); }
  b.seams.push({ x: .72, y0: 1, y1: TOP, bank: 1 }, { x: 8.2, y0: 1, y1: TOP, bank: 1 });
  // 水道：凹進去、光滑、中間有水痕。頂端是一道缺口
  b.box(CH.x0, CH.w0, 0, TOP - 2.2, -9, CH.z, 'channel', { noEdge: true }); b.box(CH.w0, CH.w1, 0, TOP - 2.2, -9, CH.z, 'channel', { noEdge: true, kind: 1, g: .4 }); b.box(CH.w1, CH.x1, 0, TOP - 2.2, -9, CH.z, 'channel', { noEdge: true });

  /* ---- 平台。下層一定比上層深，往上跳才搆得到上面的邊 ---- */
  b.platform('P1', -20.6, -3, 8, 4.6); b.platform('P2', -9.6, -3.4, 13, 3); b.platform('P2b', -20.8, -17.4, 13.2, 1.7); b.platform('P3', -13.4, -.6, 18.4, 1.7);
  b.platform('P4', -20, -14.4, 24.4, 1.9); b.platform('P4b', -10, -7.9, 27.4, 1.2, { thick: .5 }); b.platform('P3b', -4.3, -2.9, 22.8, 1.2, { thick: .5 });
  b.platform('P5', -4, CH.x0, 30, 2.2); b.platform('P5w', CH.x0, CH.x1, 30, 4.6, { back: -2, rest: false, stain: [CH.w0, CH.w1, 2.5, 4.6] }); b.platform('P6', CH.x1, 20.8, 30, 2.2);
  b.platform('R0', 1.2, 7.4, 19.4, 3.9, { rest: false }); b.platform('R1', 8.4, 22.4, 23.8, 3.4); // 右半邊下方的接住台
  b.platform('P2c', -14.3, -12.8, 13.8, 1.1, { thick: .5 }); b.platform('P7b', 16.2, 17.7, 44.3, 1.1, { thick: .5 }); b.platform('P8e', 16.1, 17.5, 53.2, 1.1, { thick: .5 }); // 長路中間的小歇腳台
  b.platform('P3c', -6.8, -5.5, 26.5, 1.1, { thick: .5 }); b.platform('P8d', 9.9, 11.4, 52.6, 1.1, { thick: .5 }); // 短路中間的小歇腳台
  b.platform('P6b', 20.1, 21.9, 34.2, 1.3, { thick: .5 }); b.platform('P8c', 20.2, 21.9, 51.8, 1.3, { thick: .5 }); b.platform('P10b', 18.2, 21.9, 61.7, 1.5, { thick: .5 }); // 長路轉彎處的小歇腳台
  b.platform('P7', 10.4, 16.6, 39.2, 1.9);
  b.platform('P8', 8, 14.8, 48, 3); b.platform('P8b', 16.4, 21.8, 47.2, 1.7);
  b.platform('P9', 9.6, 14.8, 57, 4.6); b.platform('P9b', 16.4, 21.8, 56.2, 1.9); b.platform('P10', 10, 14.4, 62.1, 3); b.platform('P11', 9.4, 16.2, 67.4, 1.6);
  // 大岩簷：擋住下面的平台，水從它的前緣沖出去
  b.box(CH.x0, CH.x1, 33.6, 34.4, -2, 2.5, 'eave', { noEdge: true, stain: [CH.w0, CH.w1, -1.2, 2.5] });

  /* ---- 水簾後的洞，和一條通到上面的光滑豎井 ---- */
  b.box(-.9, 1.9, 38, 38.6, -2, 1.35, 'platform', { name: 'sill' }); b.platforms.push({ name: 'sill', x0: -.9, x1: 1.9, y: 38.6, z0: 0, z1: 1.35, rest: true });
  b.box(1.9, 6.2, 38, 38.6, -2, .1, 'platform', { g: .5, stain: [CH.w0, 6.2, -1.2, .1] }); // 穿過水簾的窄台
  carve(b, [{ x0: 3, x1: 6.2, y0: 38.6, y1: 42.4, z0: -4.6, z1: 9 }, { x0: 3.9, x1: 5.3, y0: 38.6, y1: 40.8, z0: -5.2, z1: -4.6 }, { x0: SH.x0, x1: SH.x1, y0: SH.y0, y1: 50.6, z0: SH.z0, z1: SH.z1 }, { x0: 5.7, x1: 12.6, y0: 48, y1: 50.6, z0: -7.4, z1: -5.2 }, { x0: 10.6, x1: 12.6, y0: 48, y1: 50.6, z0: -5.2, z1: 9 }]);

  /* ---- 路線 ---- */
  const J = { jx: .24, jy: .1 }, F = { ...J, first: 1.5 }, Z = { jx: .1, jy: .1, zig: .1 }; // F：從平台起步的第一個抓點特別寬
  // 0–8 左：穩固，長一點；右：短，夾著鬆動和濕滑
  b.line([[-5.2, 1.5], [-4.8, 3.4], [-3.6, 5.4], [-2.8, 6.2]], 's', .76, F); b.line([[-2, 6.7], [-2.1, 9.5], [-3.5, 9.7]], 's', .74, { ...J, w: 1.2 }); b.line([[-.6, 1.5], [-1, 5.9]], 'sslsws', .72, F);
  // 8–18.4 慢而穩：左邊繞一大圈
  b.line([[-12.9, 9.5], [-16.2, 10.2], [-16.8, 12.2], [-16.8, 14], [-18, 14.7]], 's', .74, F);
  b.line([[-16.2, 14.9], [-13.6, 15.2], [-10.4, 14.4], [-8.9, 14.5]], 's', .74, J); b.line([[-14.6, 15.9], [-16, 17.6], [-15.2, 19.5], [-12.9, 19.9]], 's', .74, J);
  // 18.4–30 左：長、穩；右：短、鬆動和濕滑
  b.line([[-12.4, 19.9], [-13, 22.4], [-13.8, 25.4], [-14.9, 25.9]], 's', .74, F); b.line([[-14, 25.9], [-13.4, 26.3], [-10.6, 28.7], [-7.4, 29], [-4.9, 31.3], [-3.5, 31.5]], 's', .74, J);
  b.line([[-5.4, 19.9], [-5.2, 20.6]], 's', .72, F); b.line([[-5.2, 21.2], [-5, 23.4]], 'lll', .56, Z); b.hold('solid', -4.1, 24.35, { w: 1.9 }); b.line([[-4.7, 24.9], [-4.8, 26.7]], 'wws', .56, Z); b.line([[-4.95, 27.15], [-5.9, 28.1]], 's', .62, { ...J, w: 1 }); b.line([[-5.2, 28.7], [-4.8, 29.9]], 'lll', .56, Z); b.line([[-4.7, 30.5], [-4.6, 31.2]], 's', .7, { ...J, w: 1 });
  // 30–38.6 水道左岸，通往洞口
  b.line([[-1.7, 31.5], [-1.9, 34.6], [-1.5, 37.4], [-1.5, 39.8], [-.3, 40.1]], 's', .76, F);
  b.line([[21.4, 25], [21.3, 31.3], [20.4, 31.5]], 's', .8, { jx: .1, jy: .1 }); // 從接住台爬回 P6
  // 30–48 右邊：安全的長路
  b.line([[15.4, 31.5], [18, 32.7], [19.3, 34.6], [19.6, 35.5], [20.8, 35.8]], 's', .74, F); b.line([[19.2, 36.2], [18.4, 38], [17.4, 40.4], [16, 40.7]], 's', .74, J);
  b.line([[12.4, 40.7], [12.8, 43], [15.2, 45.4], [16.6, 45.8]], 's', .74, F); b.line([[15.9, 46.4], [15.6, 47.2], [15.6, 49.2], [14.3, 49.5]], 's', .74, J);
  // 48–57 左：短、鬆動和濕滑；右：長、穩
  b.line([[9.2, 49.5], [9, 50.6]], 's', .72, F); b.line([[8.95, 51.2], [9, 53]], 'wws', .56, Z); b.line([[9.15, 53.4], [10.4, 54.2]], 's', .66, { ...J, w: 1 }); b.line([[9.3, 54.8], [8.95, 56.6]], 'lll', .56, Z); b.line([[8.8, 57.2], [8.9, 58.3], [10.8, 58.5]], 's', .74, { ...J, w: 1 });
  b.line([[17.4, 48.7], [19.4, 50.2], [19.7, 52.4], [19.7, 53.1], [20.8, 53.3]], 's', .74, F); b.line([[19, 53.9], [17, 54.9], [15.6, 56.4], [15.6, 58.2], [14.3, 58.5]], 's', .74, J);
  // 57–67.4 慢而穩：右邊繞一大圈
  b.line([[18.4, 57.7], [20.4, 58.8], [19.6, 60.6], [17.6, 61.6], [17.5, 63], [18.8, 63.3]], 's', .74, F); b.line([[16.8, 63.1], [13.8, 63.7]], 's', .74, J); b.line([[20.4, 63.2], [20.6, 65], [19, 67.2], [17, 68.6], [15.6, 68.9]], 's', .74, F);
  // 67.4–74 最後一段
  b.line([[11.4, 68.9], [11.8, 70.6], [12.6, 72.6], [12.8, 73.6]], 's', .74, F);
  // 平台上的立石：遠遠就看得到哪裡可以休息
  for (const [x, y, h] of [[-19.7, 8, 2.1], [-4.2, 13, 1.7], [-9.6, 18.4, 1.9], [-19, 24.4, 2.2], [.2, 30, 2.1], [9, 30, 2.1], [14, 39.2, 2], [13.3, 48, 2], [11.7, 57, 2], [13.9, 62.1, 1.7], [13.8, 67.4, 1.9]]) { b.box(x - .22, x + .22, y, y + h, .12, .5, 'stone', { g: .7, noEdge: true }); b.box(x - .34, x + .34, y + h, y + h + .16, .04, .6, 'stone', { g: .74, noEdge: true }); }
  // 山頂的石門：跨在水道缺口上，水就是從門下流出來的。站在山腳往上看，它是最高的東西
  b.gate = { x: 9.2, z: -3 }; for (const [x, y] of [[-.4, TOP + 2.6], [11, TOP]]) { b.box(x - .8, x + .8, y, TOP + 9.4, -3.8, -2.2, 'gate', { g: .95 }); b.box(x - 1.1, x + 1.1, TOP + 9.4, TOP + 10, -4.1, -1.9, 'gate', { g: 1 }); }
  b.box(-3, 13.6, TOP + 10, TOP + 11.4, -4, -2, 'gate', { g: 1 }); b.box(-.4, 11, TOP + 7.6, TOP + 8.3, -3.4, -2.6, 'gate', { g: .95 });
  b.spawn = { x: -3.5, y: 0, z: 19, yaw: .16, pitch: .78 };
  b.topY = TOP;
  // 山什麼時候想動：大震動只在兩個大震動區，大瀑布只在水道附近。其餘是安靜的路
  b.wants = (kind, me) => { const y = me.y - 1.6; return kind === 'heave' ? (y > 7 && y < 19.5) || (y > 56.9 && y < 69) : y > 27.5 && y < 47 && me.x > -9; };
  /* ---- 大震動才過得去的地方。只加新的抓點，原來的一個都沒有動 ---- */
  b.look0(); b.space0 = new Space(b.boxes.map(q => ({ ...q })));
  // 斷掉的石柱：起點那條路的正上方。平常跳不到對面，最高點的時候可以。繞路：往左走平台，爬左邊那一大圈
  broken(b, -7, CH.x0, 9.74, 12.3, 1.7, { open: true }); // 右邊直接通到水道
  b.platform('P2d', -1.6, 0, 12.8, 1.75, { thick: .5, late: 1 }); // 斷口上緣凸出來的一小塊：過了斷口有地方站，也接得住從上面掉下來的人
  crumble(b, { x: 0, y0: 12.3, y1: 14.5, ledge: [12.3, 12.8, 1.75] }); // 小塊右邊到水道的轉角也碎了，抓不住。不然平常從水道貼著光滑岩壁就繞得上去
  // 過了斷口：一路都有穩固的抓點通到上面的平台。中間不留空，慢半拍的人才不會在光滑的岩面上把力氣耗光
  for (const [x, y, wd] of [[-2.45, 12.62, 1.4], [-2.42, 13.28, .9], [-2.35, 13.9, .9], [-1.9, 14.5, .9], [-1.5, 15.1, .9], [-1.05, 15.7, .9], [-.65, 16.3, .9], [-.25, 16.95, .85], [.08, 17.6, .85], [.16, 18.25, .85], [0, 18.9, .9], [-.4, 19.45, .9], [-1.04, 19.83, 1]]) b.hold('solid', x, y, { w: wd, late: 1 });
  // 往旁邊的裂口：右邊那一大圈繞著走的，就是這個塌掉的凹洞。左下角和右上角的抓點本來就在。平常跳不過去，最高點可以橫著過去；繞路：從右邊平台爬那一圈
  broken(b, 12.6, 19.3, 58.75, 61.4, 1.7, { steps: [[14.8, 62.6], [17, 60.95], [18, 60.25]] });
  // 濕的那段：高處平台左邊直上的近路。五個濕的抓點，頂上是穩固的。平常只是累；山一往上頂就抓不住，看到預告就要決定來不來得及離開
  for (const [x, y] of [[9.62, 59.06], [9.5, 59.62], [9.64, 60.18], [9.52, 60.74], [9.6, 61.3]]) b.hold('wet', x, y, { w: .62, late: 1 });
  for (const [x, y, wd] of [[9.46, 61.98, .95], [9.4, 62.66, .8], [9.62, 63.26, .8], [10.26, 63.56, .8], [10.95, 63.66, .8]]) b.hold('solid', x, y, { w: wd, late: 1 });
  b.finish(); return b;
}
