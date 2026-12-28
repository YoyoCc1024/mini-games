// Seeded RNG (mulberry32). The sim never uses Math.random.
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  const r = {
    s,
    next() { s = (s + 0x6D2B79F5) >>> 0; r.s = s; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; },
    range(a, b) { return a + (b - a) * r.next(); },
    int(n) { return Math.floor(r.next() * n); },
    pick(arr) { return arr[Math.floor(r.next() * arr.length)]; },
    chance(p) { return r.next() < p; },
    // restore after JSON round trip
    set(v) { s = v >>> 0; r.s = s; },
  };
  return r;
}
