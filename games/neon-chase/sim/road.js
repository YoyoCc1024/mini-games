import { CFG } from './const.js';
// Road layout. d = forward distance from start (metres, positive).
// roadAt(d) -> {sec, cx, w, y, y2, tunnel, fork, dSec}
export const SEC_START = [];
{ let a = 0; for (const L of CFG.secLen) { SEC_START.push(a); a += L; } SEC_START.push(a); }
export const TOTAL = SEC_START[SEC_START.length - 1];
export function secOf(d) { for (let i = 0; i < CFG.secLen.length; i++) if (d < SEC_START[i + 1]) return i; return CFG.secLen.length - 1; }
const smooth = (a, b, t) => { t = Math.max(0, Math.min(1, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
// Real bends: per-section heading profile (deterministic, same for every run/player).
// heading h(d) in radians; cx(d) = integral of tan(h). Curvature k = dh/dd drives the outward drift in movePlayer.
// [maxDeg, holdMin, holdMax, bendMin, bendMax]
const BEND = [[30, 110, 230, 90, 150], [24, 160, 300, 130, 200], [14, 260, 420, 200, 300], [28, 140, 260, 100, 160], [32, 120, 220, 110, 170], [20, 220, 380, 160, 240]];
const HILL = [0, 6, 0, 2, 5, 9];
const STEP = 2, D0 = -600;
const HT = [], CX = [];
{
  let s = 1234567; const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const segs = []; // {d0, d1, h0, h1}
  let d = 160, h = 0;
  while (d < TOTAL + 1200) {
    const sec = secOf(Math.min(d, TOTAL - 1)), [mx, hmin, hmax, bmin, bmax] = BEND[sec], M = mx * Math.PI / 180;
    d += hmin + rnd() * (hmax - hmin); // hold current heading
    let t; do { t = (rnd() * 2 - 1) * M; } while (Math.abs(t - h) < M * 0.6 || Math.abs(t) < M * 0.55);
    if (sec === 2) t *= 0.8;
    const L = bmin + rnd() * (bmax - bmin); segs.push({ d0: d, d1: d + L, h0: h, h1: t }); d += L; h = t;
  }
  let x = 0, i = 0;
  for (let dd = D0; dd <= TOTAL + 1200; dd += STEP) {
    while (i < segs.length - 1 && segs[i].d1 < dd) i++;
    const g = segs.find(q => dd >= q.d0 && dd <= q.d1);
    let hh;
    if (g) { const u = (dd - g.d0) / (g.d1 - g.d0); hh = g.h0 + (g.h1 - g.h0) * u * u * (3 - 2 * u); }
    else { const prev = [...segs].reverse().find(q => q.d1 < dd); hh = prev ? prev.h1 : 0; }
    HT.push(hh); CX.push(x); x += Math.tan(hh) * STEP;
  }
}
function lut(arr, d) { const f = (Math.max(D0, Math.min(TOTAL + 1199, d)) - D0) / STEP, i = Math.floor(f), t = f - i; return arr[i] + (arr[i + 1] - arr[i]) * t; }
export function headingAt(d) { return lut(HT, d); }
export function curvAt(d) { return (lut(HT, d + 3) - lut(HT, d - 3)) / 6; }
function blend(arr, d) {
  const s = secOf(d), d0 = SEC_START[s];
  const prev = s > 0 ? arr[s - 1] : arr[0];
  return prev + (arr[s] - prev) * smooth(0, 300, d - d0);
}
// upper level bands in section 1: every 1400 m, 700 m long (with 120 m ramps up)
export function upperAt(d) {
  const s = secOf(d); if (s !== 1) return 0;
  const k = (d - SEC_START[1] - 500) % 1400; if (k < 0) return 0;
  if (k > 700) return 0;
  return smooth(0, 60, k) * (1 - smooth(640, 700, k)); // 0..1 existence (fade for ends)
}
// fork in section 3: starts at +2200, 900 m long, 150 m split/merge
export const FORK = { d0: SEC_START[3] + 2200, len: 900, split: 150, sep: 9, branchHalf: 5 };
export function forkAt(d) {
  const k = d - FORK.d0; if (k < 0 || k > FORK.len) return 0;
  return smooth(0, FORK.split, k) * (1 - smooth(FORK.len - FORK.split, FORK.len, k));
}
export function roadAt(d) {
  const sec = secOf(d);
  const H = blend(HILL, d);
  const cx = lut(CX, d);
  const y = H * (Math.sin(d / 520) * 0.7 + Math.sin(d / 1300 + 2) * 0.3) + H;
  const u = upperAt(d);
  const f = forkAt(d);
  return {
    sec, cx, w: CFG.halfW, y,
    y2: u > 0.999 ? y + CFG.upperH : null, upper: u,
    tunnel: sec === 2 && d - SEC_START[2] > 300 && d - SEC_START[2] < CFG.secLen[2] - 300,
    fork: f > 0 ? { f, l: { cx: cx - FORK.sep * f, w: CFG.halfW - (CFG.halfW - FORK.branchHalf) * f }, r: { cx: cx + FORK.sep * f, w: CFG.halfW - (CFG.halfW - FORK.branchHalf) * f } } : null,
    dSec: d - SEC_START[sec],
  };
}
// lateral bounds for a car at d given its branch ('l'|'r'|null)
export function bounds(d, branch) {
  const r = roadAt(d);
  if (r.fork && branch) { const b = r.fork[branch]; return [b.cx - b.w, b.cx + b.w]; }
  return [r.cx - r.w, r.cx + r.w];
}

// lateral offset from the road centre: compare positions across a few metres of road with this, never raw x
export const lat = (e) => e.x - lut(CX, e.d);
export const cxAt = (d) => lut(CX, d);
export const dLat = (a, b) => lat(a) - lat(b);
