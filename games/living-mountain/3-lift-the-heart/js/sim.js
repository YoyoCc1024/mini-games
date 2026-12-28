import { CFG as C } from './config.js';
import { Climber } from './climber.js';
import { Mountain } from './mountain.js';
import { Heart } from './heart.js';
export class Sim {
  constructor(map, seed = 1) { this.map = map; this.seed = seed; this.events = []; this.opt = { move: true }; this.reset(); }
  reset(seed = this.seed) { this.seed = seed; this.t = 0; this.n = 0; this.events.length = 0; this.done = false; this.stats = { falls: 0, fallM: 0, best: 0 }; this.mt = new Mountain(this); this.mt.schedule = () => {}; /* 這一版的山不照時鐘發作 */ this.me = new Climber(this, this.map); this.heart = new Heart(this, this.map); }
  emit(type, o) { this.events.push({ type, t: this.t, ...o }); }
  step(inp) {
    const dt = C.dt, me = this.me; this.t += dt; this.n++; this.mt.tick(dt); this.heart.tick(dt, inp); me.ride(); me.tick(dt, inp); this.stats.best = Math.max(this.stats.best, me.y - C.eye);
  }
}
