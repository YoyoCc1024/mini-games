import { CFG } from './const.js';
import { roadAt, dLat } from './road.js';
import { HOOKS, emit } from './world.js';
export function launch(world, car, vy) {
  car.air = true; car.vy = Math.max(car.vy || 0, vy); car.airT = 0;
  emit(world, 'launch', { pid: car.pid, id: car.id, x: car.x, d: car.d, y: car.y, vy });
}
export function groundAt(car) {
  const r = roadAt(car.d);
  return (car.level === 1 && r.y2 != null) ? r.y2 : r.y;
}
export function stepAirCar(world, car, dt) {
  if (!car.air) {
    // fell off the end of an upper deck
    if (car.level === 1 && roadAt(car.d).y2 == null) { car.level = 0; car.air = true; car.vy = 0; car.airT = 0; }
    return;
  }
  car.airT += dt;
  if (car.hover > 0) { car.hover -= dt; car.vy = 0; if (car.hoverY != null) { car.y += (car.hoverY + roadAt(car.d).y - car.y) * Math.min(1, dt * 3); } if (car.hover <= 0) car.hoverY = null; }
  else { car.vy -= CFG.g * dt; car.y += car.vy * dt; }
  const r = roadAt(car.d);
  // under the deck: the slab is a ceiling (only cars arriving from above may use level 1)
  if (r.y2 != null && car.level === 0 && car.y < r.y2 - 0.5 && car.y > r.y2 - CFG.deckClear) { car.y = r.y2 - CFG.deckClear; if (car.vy > 0) car.vy = 0; if (car.hoverY != null) car.hoverY = Math.min(car.hoverY, CFG.upperH - CFG.deckClear); emit(world, 'bonk', { pid: car.pid, x: car.x, d: car.d, y: car.y }); }
  // can land on upper deck if above it
  if (r.y2 != null && car.y >= r.y2 - 0.5 && car.vy <= 0 && car.y <= r.y2 + 0.05) { land(world, car, 1, r.y2); return; }
  const g = r.y;
  if (car.y <= g && car.vy <= 0) {
    if (r.y2 != null && car.level === 1 && car.y > r.y2 - 0.5) { land(world, car, 1, r.y2); return; }
    land(world, car, 0, g);
  }
  if (car.y < (car.level === 1 && r.y2 != null ? r.y2 : g) - 0.01 && !car.air) car.y = g;
}
function land(world, car, level, y) {
  const vy = car.vy; car.air = false; car.y = y; car.vy = 0; car.level = level; car.hover = 0;
  const hard = Math.abs(car.yaw) > CFG.hardLandYaw || vy < -16;
  emit(world, hard ? 'hardLand' : 'land', { pid: car.pid, id: car.id, x: car.x, d: car.d, y, level });
  if (hard && car.kind === 'player') { car.skid = Math.max(car.skid, 1.0); emit(world, 'skidStart', { pid: car.pid }); }
  if (car.kind === 'player') {
    for (const c of world.traffic) if (!c.dead && Math.abs(dLat(c, car)) < (c.wid + car.wid) / 2 && Math.abs(c.d - car.d) < (c.len + car.len) / 2 && Math.abs(c.y - y) < 1.5) { car.skid = Math.max(car.skid, 1.2); c.skid = 1.4; emit(world, 'crash', { x: c.x, d: c.d, y, pid: car.pid }); }
  }
}
// ramp contact for carrier trucks (rear ramp). Returns true if launched.
export function rampContact(world, p, c) {
  if (!c.carrier || p.air) return false;
  const rearD = c.d - c.len / 2;
  if (Math.abs(dLat(p, c)) < 1.4 && p.d + p.len / 2 >= rearD && p.d < rearD + 1.5 && Math.abs(p.y - c.y) < 1) {
    if (p.speed >= CFG.rampMinSpeed) { launch(world, p, p.speed * CFG.rampVyK); p.y = c.y + 0.6; p.rampId = c.id; return true; }
  }
  return false;
}
export function stepAir(world, amap, dt) {
  for (const p of world.players) stepAirCar(world, p, dt);
  for (const c of world.traffic) stepAirCar(world, c, dt);
  for (const p of world.police) stepAirCar(world, p, dt);
  // telegraph ramps 3 s ahead
  for (const p of world.players) {
    p.rampSeen = p.rampSeen || {};
    for (const c of world.traffic) if (c.carrier && !p.rampSeen[c.id] && c.d > p.d && (c.d - p.d) < Math.max(10, (p.speed - c.speed)) * 3) { p.rampSeen[c.id] = 1; emit(world, 'rampAhead', { pid: p.pid, id: c.id, x: c.x, d: c.d }); }
  }
}
HOOKS.post.push(stepAir);
