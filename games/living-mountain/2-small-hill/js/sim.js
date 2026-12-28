import { CFG as C } from './config.js';
import { Climber } from './climber.js';
import { Mountain } from './mountain.js';
export class Sim {
  constructor(map, seed = 1) { this.map = map; this.seed = seed; this.events = []; this.opt = { move: true }; this.reset(); }
  reset(seed = this.seed) { this.seed = seed; this.t = 0; this.n = 0; this.events.length = 0; this.done = false; this.stats = { falls: 0, fallM: 0, best: 0 }; this.mt = new Mountain(this); this.me = new Climber(this, this.map); }
  emit(type, o) { this.events.push({ type, t: this.t, ...o }); }
  step(inp) {
    const dt = C.dt, me = this.me, g = this.map.gate; this.t += dt; this.n++; this.mt.tick(dt); me.tick(dt, inp); this.stats.best = Math.max(this.stats.best, me.y - C.eye);
    if (!this.done && g && me.mode === 'walk' && Math.abs(me.y - C.eye - g.y) < 1.2 && Math.hypot(me.x - g.x, me.z - g.z) < 1.5) { this.done = true; this.doneT = this.t; this.emit('summit', { t: this.t }); }
  }
}
