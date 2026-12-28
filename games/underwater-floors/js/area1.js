// The first connected area, laid out by hand: a hall, a lower pool, and three very different ways between them.
import { Space, column, stairCut, slide, smoothLine, steps, ladder, rail } from './space.js';
import { SOLID, CLEAR } from './prims.js';

export function area1() {
  const out = [];
  // --- column hall, ankle-deep ---
  const A = new Space('A', 'columns', 0, 0, 0, 0); A.bright = 0.62; A.cell = 0.44; out.push(A);
  A.carve(0, 0, 11, 15, -0.16, 5.2, ['whiteBand', 'whiteMosaic', 'white20']); A.waterRect(0, 0, 11, 15);
  for (let i = -2; i <= 2; i++) for (let j = -3; j <= 3; j++) { if (i === 2 && j === -3) continue; const hang = i === -1 && j === 1; column(A, i * 4.4, j * 4.4, 0.31, hang ? 0.85 : -0.2, 5.25, 'pale10', { foot: 'pale10' }); }
  A.skylight(2.2, 2.2, 1.35, 1.35, 5.2, 2.0, { round: 1, sun: [0.42, 1, -0.24], key: 1, w: 1.3 }); A.skylight(-6.6, -6.6, 1.35, 1.35, 5.2, 2.0, { round: 1 }); A.skylight(-6.6, 11, 1.35, 1.35, 5.2, 2.0, { round: 1 });
  // corner platform for the slide
  A.solid(9.4, -13.4, 1.6, 1.6, -0.16, 1.9, ['pale10', 'deckWhite', 'white10']);
  steps(A, [{ x: 4.4, z: -13.9, y: -0.16, w: 1.1 }, { x: 7.8, z: -13.9, y: 1.9, w: 1.1 }], 'deckWhite', { riser: 'pale10', sides: -0.2 }); A.way([{ x: 4.4, z: -13.9, y: -1.2, w: 1.1, h: 1.14 }, { x: 7.8, z: -13.9, y: 0.86, w: 1.1, h: 1.14 }], 'white10', { op: SOLID, nomesh: 1, flat: 3 });
  // --- lower pool ---
  const B = new Space('B', 'lanes', 44, 2, 0, -4.4); B.bright = 0.5; B.hue = [0.84, 1.02, 1.03]; B.cell = 0.46; out.push(B);
  B.carve(0, 0, 12, 9, -4.2, 2.4, ['white20', 'deckWhite', 'white20']);
  B.way([{ ...at(B, -8.2, 0), y: -5.7, w: 5.4, h: 2.8 }, { ...at(B, 9.2, 0), y: -7.8, w: 5.4, h: 4.9 }], ['aqua10', 'lanes', 'aqua10'], { flat: 3, rim: -4.2 }); B.waterRect(0.5, 0, 8.7, 5.4);
  B.skylight(1, 0, 7, 0.7, 2.4, 1.4, { key: 1 }); B.wallLamp(11.99, 0, 0.9, 6.5, 0.35, Math.PI, { w: 0.7 });
  const lp = B.P(-8.2, 3.2); ladder(B, lp[0], lp[1], 1, 0, -5.6, -4.2); const lp2 = B.P(9.2, -3.2); ladder(B, lp2[0], lp2[1], -1, 0, -7, -4.2);
  // --- 1. the blinding avenue: a channel at hall level, then wide steps down ---
  const V = new Space('V', 'avenue', 21.5, -2, 0, 0); V.link = true; V.bright = 5; V.cell = 0.4; out.push(V);
  V.way([{ x: 10.4, z: -2, y: 0.1, w: 2.6, h: 4.2 }, { x: 23.2, z: -2, y: 0.1, w: 2.6, h: 4.2 }], ['white20', 'deckWhite', 'white20'], { flat: 3 });
  V.carve(-5.2, 0, 5.9, 1.05, -0.55, 1.3, ['aqua10', 'aquaMosaic', 'white10'], { rim: 0.1 }); V.waterRect(-5.2, 0, 5.9, 1.05);
  stairCut(V, [{ x: 23.2, z: -2, y: 0.1, w: 2.6, h: 4.2 }, { x: 31.2, z: -2, y: -4.2, w: 2.6, h: 4.2 }], ['white20', 'white20', 'white20'], { flat: 3, step: 'deckWhite' });
  V.way([{ x: 31.2, z: -2, y: -4.2, w: 2.6, h: 4.2 }, { x: 32.6, z: -2, y: -4.2, w: 2.6, h: 4.2 }], ['white20', 'deckWhite', 'white20'], { flat: 3 });
  V.ceilLamp(-4.3, 0, 6.2, 1.9, 4.29, { fine: 2 }); V.lamp(27.2, 2.13, -2, [3.8, -2.04, 0], [0, 0, 1.9], [-0.473, -0.881, 0], { fine: 2 });
  // --- 2. the nearly black stair ---
  const K = new Space('K', 'dark', 23, 20, 0, 0); K.link = true; K.bright = 0.012; K.cell = 0.28; out.push(K); const m = ['white10', 'white10', 'white10'], w = 0.56, h = 2.3;
  K.way([{ x: 6.6, z: 14.4, y: 0.12, w, h }, { x: 6.6, z: 18.6, y: 0.12, w, h }, { x: 9.4, z: 21.6, y: 0.12, w, h }, { x: 13, z: 22.4, y: 0.12, w, h }], m, { flat: 1 });
  stairCut(K, [{ x: 13, z: 22.4, y: 0.12, w, h }, { x: 17.2, z: 23, y: -2.2, w, h }], m, { step: 'white10' });
  K.way([{ x: 17.2, z: 23, y: -2.2, w, h }, { x: 24, z: 23.4, y: -2.2, w, h }, { x: 31, z: 22.4, y: -2.2, w: 0.75, h: 2.1 }], m);
  stairCut(K, [{ x: 31, z: 22.4, y: -2.2, w: 0.75, h: 2.1 }, { x: 34.9, z: 21.4, y: -4.2, w, h }], m, { step: 'white10' });
  K.way([{ x: 34.9, z: 21.4, y: -4.2, w, h }, { x: 38.6, z: 19.4, y: -4.2, w, h }, { x: 40, z: 16, y: -4.2, w, h }, { x: 40, z: 10.4, y: -4.2, w, h }], m, { flat: 2 });
  // --- 3. the slide: sunlight, then none, then water ---
  const L = new Space('L', 'slide', 26, -15, 0, -4.4); L.link = true; L.bright = 0.5; L.cell = 0.33; out.push(L);
  L.carve(-11.5, 1.6, 3.6, 1.5, -0.6, 4.6, ['blush10', 'pinkMosaic', 'white10']); L.skylight(-11.5, 1.6, 2.6, 0.9, 4.6, 1.6, { sun: [0.3, 1, 0.12] });
  const line = smoothLine([[9.5, 2.5, -13.4], [11.4, 2.2, -13.4], [15, 1.35, -13.5], [19, 0.35, -14.8], [23, -0.55, -18.2], [28.5, -1.4, -20.4], [34.4, -2.25, -18.8], [37, -2.9, -14.4], [39, -3.05, -10.4], [41.6, -3.3, -7.2], [43.4, -3.42, -4.4], [44, -3.5, -2.7]], 0.5);
  slide(L, line, 0.66, 'slidePink', { open: i => line[Math.min(i, line.length - 1)][0] < 17.2 || line[Math.min(i, line.length - 1)][2] > -7.0 && i > 40 });
  const mo = (S, ...l) => { S.mouths = l.map(([id, x, z, w, u, y0, y1]) => ({ id, x, z, w, u, y0, y1 })); }; mo(V, ['A', 11, -2, 2.8, 2, 0, 4.3], ['B', 32, -2, 2.8, 2, -4.2, 0]); mo(K, ['A', 6.6, 15, 0.7, 2, 0, 2.4], ['B', 40, 11, 0.7, 2, -4.2, -1.8]); mo(L, ['A', 11, -13.4, 2, 2, 0.6, 5], ['B', 41.8, -7, 1.6, 2, -4.4, -2]);
  V.ducks.push({ x: 18, y: 0, z: -2, yaw: 2.4 });
  for (const s of out) s.finish();
  
  return out;
}
const at = (S, u, v) => { const [x, z] = S.P(u, v); return { x, z }; };
