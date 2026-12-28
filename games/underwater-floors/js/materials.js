// Every surface in the building. White, aqua, soft pink, faded yellow; all of it ceramic, clean and maintained.
// pattern: 0 grid, 1 running bond, 2 checker, 3 random mix of A and B, 4 smooth plaster, 5 polished metal, 6 lamp, 7 moulded plastic, 8 slotted grate, 9 lane stripes, 10 child's marks
const WHITE = [0.83, 0.84, 0.83], WARM = [0.86, 0.84, 0.79], AQUA = [0.46, 0.75, 0.75], PALE = [0.69, 0.86, 0.85], DEEP = [0.13, 0.40, 0.45], INK = [0.05, 0.15, 0.19],
  PINK = [0.87, 0.67, 0.67], BLUSH = [0.88, 0.785, 0.77], YEL = [0.91, 0.78, 0.57], CREAM = [0.905, 0.85, 0.745], GR = [0.60, 0.62, 0.61], GRD = [0.30, 0.40, 0.42], GRP = [0.66, 0.58, 0.57], GRY = [0.66, 0.62, 0.52];
const D = { w: 0.1, h: 0.1, g: 0.004, pat: 0, A: WHITE, B: WHITE, G: GR, rough: 0.12, vary: 0.02, tilt: 0.006, lo: 0, hi: 0, cope: 0, bevel: 0.006 };
const list = [
  ['white10', {}],
  ['white20', { w: 0.2, h: 0.2, bevel: 0.008 }],
  ['whiteBond', { w: 0.2, h: 0.1, pat: 1, bevel: 0.009, tilt: 0.009 }],
  ['white40', { w: 0.4, h: 0.4, g: 0.005, bevel: 0.006, tilt: 0.004, rough: 0.09 }],
  ['whiteBand', { B: AQUA, lo: 0, hi: 0.2 }],                         // a line of colour exactly at the water
  ['whiteAquaWainscot', { B: PALE, lo: -9, hi: 1.2 }],
  ['aqua10', { A: AQUA, B: PALE, vary: 0.05 }],
  ['pale10', { A: PALE, B: AQUA, vary: 0.03 }],
  ['aquaMosaic', { w: 0.05, h: 0.05, g: 0.003, pat: 3, A: PALE, B: AQUA, vary: 0.08, tilt: 0.02, bevel: 0.004 }],
  ['whiteMosaic', { w: 0.05, h: 0.05, g: 0.003, pat: 3, A: WHITE, B: PALE, vary: 0.04, tilt: 0.018, bevel: 0.004 }],
  ['deepMosaic', { w: 0.05, h: 0.05, g: 0.003, pat: 3, A: DEEP, B: AQUA, G: GRD, vary: 0.12, tilt: 0.02, bevel: 0.004 }],
  ['ink10', { A: INK, B: DEEP, G: GRD, vary: 0.2, tilt: 0.01 }],
  ['pink10', { A: PINK, B: BLUSH, G: GRP, vary: 0.04 }],
  ['blush10', { A: BLUSH, B: PINK, G: GRP, vary: 0.03 }],
  ['pinkBond', { w: 0.2, h: 0.1, pat: 1, A: BLUSH, B: PINK, G: GRP, vary: 0.04, bevel: 0.009, tilt: 0.009 }],
  ['pinkMosaic', { w: 0.05, h: 0.05, g: 0.003, pat: 3, A: BLUSH, B: PINK, G: GRP, vary: 0.06, tilt: 0.018, bevel: 0.004 }],
  ['yellow10', { A: YEL, B: CREAM, G: GRY, vary: 0.05 }],
  ['cream10', { A: CREAM, B: YEL, G: GRY, vary: 0.03 }],
  ['yellowMosaic', { w: 0.05, h: 0.05, g: 0.003, pat: 3, A: CREAM, B: YEL, G: GRY, vary: 0.08, tilt: 0.018, bevel: 0.004 }],
  ['checkAqua', { w: 0.2, h: 0.2, pat: 2, B: PALE, bevel: 0.008 }],
  ['checkPink', { w: 0.2, h: 0.2, pat: 2, A: WARM, B: PINK, bevel: 0.008 }],
  ['plaster', { pat: 4, A: [0.85, 0.85, 0.84], rough: 0.7 }],
  ['plasterWarm', { pat: 4, A: [0.87, 0.84, 0.78], rough: 0.7 }],
  ['deckWhite', { w: 0.2, h: 0.2, B: PALE, cope: 0.3, rough: 0.2, bevel: 0.007 }],
  ['deckAqua', { w: 0.1, h: 0.1, B: AQUA, cope: 0.3, rough: 0.2 }],
  ['deckPink', { w: 0.1, h: 0.1, A: BLUSH, B: PINK, G: GRP, cope: 0.3, rough: 0.2 }],
  ['deckYellow', { w: 0.1, h: 0.1, A: CREAM, B: YEL, G: GRY, cope: 0.3, rough: 0.2 }],
  ['lanes', { w: 0.1, h: 0.1, pat: 9, A: PALE, B: DEEP, lo: 2.4, hi: 0.3, vary: 0.03 }],
  ['chrome', { pat: 5, A: [0.72, 0.74, 0.75], rough: 0.12 }],
  ['lamp', { pat: 6 }],
  ['slideAqua', { pat: 7, A: [0.40, 0.74, 0.76], rough: 0.08 }],
  ['slidePink', { pat: 7, A: [0.87, 0.58, 0.61], rough: 0.08 }],
  ['slideYellow', { pat: 7, A: [0.89, 0.76, 0.40], rough: 0.08 }],
  ['slideWhite', { pat: 7, A: [0.84, 0.86, 0.86], rough: 0.08 }],
  ['grate', { w: 0.04, h: 0.3, pat: 8, A: WHITE, rough: 0.4 }],
  ['duck', { pat: 7, A: [0.93, 0.72, 0.10], rough: 0.16 }],
  ['beak', { pat: 7, A: [0.90, 0.36, 0.08], rough: 0.2 }],
  ['eye', { pat: 7, A: [0.015, 0.015, 0.02], rough: 0.06 }],
  ['doorAqua', { pat: 7, A: [0.55, 0.76, 0.75], rough: 0.3 }],
  ['doorPink', { pat: 7, A: [0.85, 0.66, 0.66], rough: 0.3 }],
  ['doorYellow', { pat: 7, A: [0.87, 0.78, 0.52], rough: 0.3 }],
  ['doorWhite', { pat: 7, A: [0.82, 0.83, 0.82], rough: 0.3 }],
  ['lockersY', { w: 0.3, h: 0.9, g: 0.012, A: CREAM, B: YEL, G: [0.32, 0.29, 0.22], pat: 3, vary: 0.02, tilt: 0.012, bevel: 0.012, rough: 0.3 }],
  ['lockersP', { w: 0.3, h: 0.9, g: 0.012, A: BLUSH, B: PINK, G: [0.34, 0.25, 0.25], pat: 3, vary: 0.02, tilt: 0.012, bevel: 0.012, rough: 0.3 }],
  ['lockersA', { w: 0.3, h: 0.9, g: 0.012, A: PALE, B: AQUA, G: [0.2, 0.3, 0.31], pat: 3, vary: 0.02, tilt: 0.012, bevel: 0.012, rough: 0.3 }],
  ['deckCream', { w: 0.2, h: 0.2, A: WARM, B: CREAM, G: GRY, cope: 0.3, rough: 0.2 }],
  ['lanesPink', { w: 0.1, h: 0.1, pat: 9, A: BLUSH, B: PINK, G: GRP, lo: 2.0, hi: 0.3, vary: 0.03 }],
  ['graffiti', { pat: 10, A: [0.18, 0.35, 0.60], B: [0.72, 0.25, 0.28] }],
  ['stepWhite', { w: 0.2, h: 0.1, pat: 1, B: AQUA, cope: 0.05, rough: 0.2 }],
  ['stepPink', { w: 0.2, h: 0.1, pat: 1, A: BLUSH, B: PINK, G: GRP, cope: 0.05, rough: 0.2 }],
  ['stepYellow', { w: 0.2, h: 0.1, pat: 1, A: CREAM, B: YEL, G: GRY, cope: 0.05, rough: 0.2 }],
  ['black', { pat: 4, A: [0.02, 0.025, 0.03], rough: 0.5 }],
  // ordinary objects
  ['enamel', { pat: 7, A: [0.82, 0.83, 0.82], rough: 0.24 }], ['enamelAqua', { pat: 7, A: [0.47, 0.70, 0.68], rough: 0.2 }], ['plasticCream', { pat: 7, A: [0.86, 0.79, 0.60], rough: 0.32 }], ['plasticYellow', { pat: 7, A: [0.90, 0.68, 0.12], rough: 0.2 }], ['plasticRed', { pat: 7, A: [0.60, 0.06, 0.055], rough: 0.14 }],
  ['rubber', { pat: 7, A: [0.035, 0.037, 0.04], rough: 0.45 }], ['soleWhite', { pat: 7, A: [0.78, 0.76, 0.70], rough: 0.5 }], ['woodLight', { pat: 7, A: [0.60, 0.42, 0.24], rough: 0.45 }], ['woodDark', { pat: 7, A: [0.25, 0.13, 0.07], rough: 0.3 }], ['screen', { pat: 7, A: [0.03, 0.042, 0.042], rough: 0.05 }], ['paper', { pat: 7, A: [0.86, 0.85, 0.80], rough: 0.5 }],
  ['cloth', { pat: 4, A: [0.86, 0.85, 0.81], rough: 0.9 }], ['clothAqua', { pat: 4, A: [0.42, 0.66, 0.70], rough: 0.9 }], ['clothPink', { pat: 4, A: [0.84, 0.58, 0.60], rough: 0.9 }], ['clothYellow', { pat: 4, A: [0.88, 0.68, 0.20], rough: 0.8 }],
  ['signRed', { pat: 7, A: [0.58, 0.035, 0.045], rough: 0.3 }], ['signYellow', { pat: 7, A: [0.92, 0.66, 0.03], rough: 0.3 }], ['signBlue', { pat: 7, A: [0.03, 0.15, 0.46], rough: 0.3 }], ['signGreen', { pat: 7, A: [0.02, 0.28, 0.16], rough: 0.25 }],
  ['lensRed', { pat: 7, A: [0.19, 0.014, 0.012], rough: 0.06 }], ['lensAmber', { pat: 7, A: [0.24, 0.10, 0.01], rough: 0.06 }], ['lensGreen', { pat: 7, A: [0.012, 0.14, 0.085], rough: 0.06 }],
  ['pot', { pat: 4, A: [0.56, 0.27, 0.16], rough: 0.7 }], ['soil', { pat: 4, A: [0.06, 0.045, 0.035], rough: 1 }], ['leaf', { pat: 7, A: [0.10, 0.25, 0.09], rough: 0.35 }], ['fibre', { pat: 4, A: [0.30, 0.22, 0.15], rough: 1 }], ['fibreDark', { pat: 4, A: [0.17, 0.12, 0.085], rough: 1 }], ['rope', { pat: 4, A: [0.64, 0.54, 0.38], rough: 0.9 }],
  ['stone', { w: 1, h: 1, pat: 4, A: [0.50, 0.485, 0.455], B: [0.36, 0.35, 0.325], rough: 0.66 }], // w: 1 marks it as cut stone
  ['bigDuck', { pat: 7, A: [0.93, 0.72, 0.10], rough: 0.2 }], ['bigBeak', { pat: 7, A: [0.90, 0.36, 0.08], rough: 0.22 }], ['bigEye', { pat: 7, A: [0.015, 0.015, 0.02], rough: 0.06 }], ['deepDuck', { pat: 7, A: [3.2, 0.66, 0.06], rough: 0.2 }], ['deepBeak', { pat: 7, A: [3.2, 0.34, 0.05], rough: 0.22 }], /* deep water takes the red away; an eye that knows a duck is yellow puts some of it back */ // whatever comes from stone on is one fine skin (see bake.js)
];
export const MATS = list.map(([name, o]) => ({ name, ...D, ...o }));
export const M = Object.fromEntries(list.map(([name], i) => [name, i]));

const alb = MATS.map(m => { // average colour, used when light bounces
  if (m.pat === 6) return [0.8, 0.8, 0.8]; const g = m.pat < 4 || m.pat === 9 ? Math.min(0.12, m.g / m.w + m.g / m.h) : 0, k = m.pat === 2 ? 0.5 : m.pat === 3 ? 0.4 : m.pat === 9 ? 0.12 : 0; return [0, 1, 2].map(i => (m.A[i] * (1 - k) + m.B[i] * k) * (1 - g) + m.G[i] * g);
});
export const albedo = id => alb[id];
export function materialTexels() { const t = new Float32Array(MATS.length * 5 * 4); MATS.forEach((m, i) => t.set([m.w, m.h, m.g, m.pat, ...m.A, m.rough, ...m.B, m.vary, ...m.G, m.tilt, m.lo, m.hi, m.cope, m.bevel], i * 20)); return t; }
