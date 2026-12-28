// Seeded RNG (mulberry32). State lives in the world as a plain number (world.rs)
// so snapshot/restore is just structuredClone. The sim never uses Math.random.
export function rnext(o) {
  o.rs = (o.rs + 0x6D2B79F5) >>> 0;
  let t = o.rs;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const rrange = (o, a, b) => a + (b - a) * rnext(o);
export const rint = (o, n) => Math.floor(rnext(o) * n);
export const rpick = (o, arr) => arr[Math.floor(rnext(o) * arr.length)];
export function rshuffle(o, arr) {
  for (let i = arr.length - 1; i > 0; i--) { const j = rint(o, i + 1); const t = arr[i]; arr[i] = arr[j]; arr[j] = t; }
  return arr;
}
// standalone rng object for tools/bots that should not touch the world stream
export function makeRng(seed) { const o = { rs: (seed >>> 0) || 1 }; return { o, next: () => rnext(o), range: (a, b) => rrange(o, a, b), int: n => rint(o, n), pick: a => rpick(o, a), shuffle: a => rshuffle(o, a) }; }
