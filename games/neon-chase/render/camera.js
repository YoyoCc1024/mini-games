// Camera rig (pure: no three.js), so it can be tested headless against the road geometry.
// Coordinates: x, y, d (three.z = -d). Keeps the camera out of tunnel walls/ceilings/portals and the
// viaduct slab, and keeps the line of sight to the car clear of them.
import { roadAt, headingAt } from '../sim/road.js';
import { CFG } from '../sim/const.js';

export const TUN_H = 7.2;          // tunnel ceiling above the road (scene.js builds it with this)
export const DECK_THICK = 0.9;     // slab: underside = top - DECK_THICK
const MARGIN = 0.7;

// is the focus riding on (or flying above) the upper deck?
// by height, not by whether deck is under the car: driving/jumping off the deck end is still 'above the deck'
export const onDeck = (f, r) => !!f && (f.level === 1 || (f.air && f.y > r.y + CFG.upperH - 0.5));

// Highest y the camera may be at, for every road point in [a, b] (deck underside if driving under it,
// tunnel ceiling). Also returns the lowest y (deck top if riding on it; road surface).
// rider: treat the deck as a floor (camera above it) instead of a ceiling; defaults to the focus being on it.
export function envelope(focus, a, b, rider) {
  let cap = 1e9, floor = -1e9;
  const deckUser = rider ?? (focus && onDeck(focus, roadAt(focus.d)));
  for (let d = Math.min(a, b); d <= Math.max(a, b) + 0.01; d += 2) {
    const r = roadAt(d);
    floor = Math.max(floor, r.y + 1.2);
    if (r.y2 != null) { if (deckUser) floor = Math.max(floor, r.y2 + 1.5); else cap = Math.min(cap, r.y2 - DECK_THICK - MARGIN); }
    if (r.tunnel || roadAt(d - 2).tunnel || roadAt(d + 2).tunnel) cap = Math.min(cap, r.y + TUN_H - MARGIN - 0.2);
  }
  return { cap, floor };
}
// lateral limit (from road centre) where walls/pillars stand at d
function latLimit(r) { return r.tunnel ? r.w - 0.3 : r.y2 != null ? r.w - 0.5 : 1e9; }

// cam: persistent state { x, y, d, chase, under, lift, fovAdd }. Returns { x, y, d, lx, ly, ld }.
export function rig(world, focus, cam, dt, lookBack) {
  const fd = focus ? focus.d : 0, fx = focus ? focus.x : 0, fy = focus ? focus.y : 0;
  const r = roadAt(Math.max(0, fd));
  const ra = roadAt(fd + 12), rb = roadAt(fd - 12), head = Math.atan2(ra.cx - rb.cx, 24);
  const under = focus && focus.level === 0 && r.y2 != null && !onDeck(focus, r);
  cam.under += ((under ? 1 : 0) - cam.under) * Math.min(1, dt * 5);
  // police on your tail: pull the camera back and up so the chasers are in the shot
  const tail = focus && world.police && world.police.some(u => u.target === focus.pid && !u.dead && u.state !== 'wreck' && !u.flying && u.d < focus.d + 4 && u.d > focus.d - 45);
  cam.chase += ((tail ? 1 : 0) - cam.chase) * Math.min(1, dt * 1.5);
  const back = 13.5 + cam.chase * 5 - cam.under * 3 + cam.fovAdd * 0.1, up = 6.6 + cam.chase * 2.6 - cam.under * 3.7 + cam.lift;
  const cd = fd - Math.cos(head) * back;
  // which side of the deck is the camera on? Follows the car, except when the car has left the deck's end:
  // then the camera keeps the side it is on (it is behind the car, still over / under the slab).
  const rcPrev = roadAt(cam.d || cd);
  const rider = onDeck(focus, r) || (r.y2 == null && rcPrev.y2 != null && cam.y > rcPrev.y2);
  let tx = fx * 0.55 + r.cx * 0.45 - Math.sin(head) * back, ty = Math.max(fy, r.y) + up;
  // look ahead: start lowering before a tunnel / deck reaches the camera, so it glides instead of snapping
  const soft = envelope(focus, cd - 2, fd + 30, rider); ty = Math.min(ty, soft.cap);
  cam.x += (tx - cam.x) * Math.min(1, dt * 6); cam.y += (ty - cam.y) * Math.min(1, dt * 4); cam.d = cd;
  // hard limits: nothing solid between the camera and the car
  const hard = envelope(focus, cd - 2, fd + 2, rider);
  cam.y = Math.max(Math.min(cam.y, hard.cap), Math.min(hard.floor, hard.cap));
  const rc = roadAt(cd), lim = latLimit(rc); cam.x = Math.max(rc.cx - lim, Math.min(rc.cx + lim, cam.x));
  const la = roadAt(fd + 9 - cam.chase * 4);
  let out = { x: cam.x, y: cam.y, d: cam.d, lx: fx * 0.75 + la.cx * 0.25, ly: Math.max(fy, r.y) + 0.4, ld: fd + 9 - cam.chase * 4 };
  if (lookBack && focus) { // hold 1 / 👀: rear view from just ahead of the car
    const hb = headingAt(fd), pd = fd + Math.cos(hb) * 7, e = envelope(focus, fd - 2, pd + 2), rp = roadAt(pd), l2 = latLimit(rp);
    const px = Math.max(rp.cx - l2, Math.min(rp.cx + l2, fx + Math.sin(hb) * 7));
    const bk = roadAt(fd - 30), by = (onDeck(focus, r) && bk.y2 != null ? bk.y2 : bk.y) + 1;
    out = { x: px, y: Math.max(Math.min(Math.max(fy, r.y) + 3.2, e.cap), Math.min(e.floor, e.cap)), d: pd, lx: fx * 0.6 + bk.cx * 0.4, ly: Math.min(by, e.cap), ld: fd - 30 };
  }
  return out;
}

// Test helper: is the view from (x,y,d) to the car blocked by (or the camera inside) tunnel/deck geometry?
export function blocked(focus, c) {
  // a sight line is blocked by the deck if it passes through the slab or crosses from one side to the other
  const N = 32; let side = 0;
  // aim at the car body; a car jumping up against the slab's underside is aimed at just below the slab
  const rf = roadAt(focus.d); let fy = focus.y + 1; if (rf.y2 != null && !onDeck(focus, rf)) fy = Math.min(fy, rf.y2 - DECK_THICK - 0.1);
  for (let i = 0; i <= N; i++) {
    const t = i / N, d = c.d + (focus.d - c.d) * t, y = c.y + (fy - c.y) * t, x = c.x + (focus.x - c.x) * t;
    const r = roadAt(d), off = Math.abs(x - r.cx);
    if (r.y2 != null && off < r.w + 0.6) { const top = r.y2, bot = top - DECK_THICK; const s2 = y > top + 0.2 ? 1 : y < bot - 0.05 ? -1 : 0;
      if (s2 === 0 || (side && s2 !== side)) return { why: 'deck', i, d, y, top }; side = s2; }
    const tun = r.tunnel || roadAt(d - 1.2).tunnel || roadAt(d + 1.2).tunnel;
    if (tun && (y > r.y + TUN_H - 0.05 || off > r.w + 0.6)) return { why: 'tunnel', i, d, y, ry: r.y, off };
  }
  return null;
}
