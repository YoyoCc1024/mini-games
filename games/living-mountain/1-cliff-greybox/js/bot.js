// 自動玩家：照著路標爬。只透過「視線、移動、抓、跳」這些和真人一樣的輸入
import { CFG as C, clamp } from './config.js';
export class Bot {
  constructor(sim, path, o = {}) { this.s = sim; this.path = path; this.i = 0; this.o = o; this.inp = { mx: 0, my: 0, yaw: 0, pitch: 0, grip: false, jump: false }; this.log = []; this.stuck = 0; this.last = [0, 0, 0]; this.wait = 0; }
  look(x, y, z, k = .12) {
    const m = this.s.me, dx = x - m.x, dy = y - m.y, dz = z - m.z, yaw = Math.atan2(dx, -dz), p = Math.atan2(dy, Math.hypot(dx, dz)); let d = yaw - this.inp.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); k = 1 - Math.pow(1 - k, Math.max(1, this.kt * .35));
    this.inp.yaw += d * k; this.inp.pitch += (clamp(p, -1.3, 1.3) - this.inp.pitch) * k;
  }
  // 看著手爬：變輕了才動，重量要回來就停；兩下之間的空檔也動。反應慢 0.2 秒
  riding(M) { const go = (M.f > .4 && M.back < .3) || (M.phase === 'lull' && M.brace < .4); if (go !== this.gs) { this.gs = go; this.gt = this.s.t; } return this.s.t - this.gt > .2 ? go : !go; }
  tick() {
    this.kt = clamp((this.s.t - (this.tl ?? this.s.t)) * 120, 1, 40); this.tl = this.s.t; // 想得比較慢的時候，每次轉頭轉多一點
    const m = this.s.me, I = this.inp, w = this.path[this.i]; I.mx = I.my = 0; I.jump = false; if (!w) { I.grip = m.mode === 'climb'; return I; }
    // 摔下來了：看自己站在哪一層，從那一層重新走
    if (m.mode === 'air' && !m.jumped && m.airT > .3 && !w.walk && !w.hop && !w.leap) this.lost = true;
    if ((m.mode === 'walk' || m.mode === 'climb') && m.foot && (this.lost || this.goal > m.y - C.eye + 1.2)) { this.lost = false; const f = m.y - C.eye; let k = -1; this.path.forEach((q, i) => { if (q.at !== undefined && q.at < f + .3 && (k < 0 || q.at >= this.path[k].at)) k = i; }); if (k >= 0) { this.i = k; this.goal = -9; this.tired = true; this.lp = null; this.climbed = false; return this.tick(); } }
    const G = w.leap || w, dx = G.x - m.x, dy = G.y - m.y;
    if (w.until) { I.grip = m.mode === 'climb'; if (w.until === 'trickle' ? this.s.mt.ev?.type === 'fall' && this.s.mt.ev.t > (w.t || 3) : w.until === 'heave' ? this.s.mt.ev?.type === 'heave' : w.until === 'mass' ? this.s.mt.water && this.s.mt.water.front < m.y - 3 : false) this.i++; else if (w.max && (this.wt = (this.wt || this.s.t)) + w.max < this.s.t) { this.wt = 0; this.i = w.else ?? this.i + 1; } return I; }
    if (w.float) { I.grip = false; this.look(m.x + 1, m.y, m.z, .3); if (m.mode === 'float') { this.fl = 1; I.my = m.y > 47.4 ? 1 : 0; } else if (m.mode === 'walk' && m.y > 49) { this.i++; this.fl = 0; } return I; }
    if (w.hop) { // 跳過平台之間的小缺口
      I.grip = false; const dz = w.z - m.z, d = Math.hypot(dx, dz); if (m.mode === 'walk' && Math.abs(dx) < .7) { this.i++; return I; } this.look(m.x + dx, m.y, m.z + dz, .4); let e = Math.atan2(dx, -dz) - m.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); I.my = Math.abs(e) < .3 ? 1 : 0;
      const f = this.s.wall.space.ray(m.x + Math.sign(dx) * .42, m.y - 1.2, m.z, 0, -1, 0, 1.2); I.jump = !!(m.mode === 'walk' && !f && I.my); return I;
    }
    if (w.walk) { // 在平台上走
      I.grip = false; const dz = (w.z ?? m.z) - m.z, d = Math.hypot(dx, dz), tol = this.o.live ? .42 : .22; if (d < tol) { this.i++; return I; }
      if (m.mode === 'float' || m.mode === 'ride') { if (m.mode === 'float' && this.path[this.i + 1]?.float) this.i++; return I; } this.look(m.x + dx, m.y - .1 * d, m.z + dz, this.o.live ? .6 : .2); let e = Math.atan2(dx, -dz) - m.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); I.my = Math.abs(e) < .5 ? (d < .8 && !this.o.live ? .5 : 1) : 0;
      return I;
    }
    const M = this.s.mt, act = !!(M.phase && M.phase !== 'lull' && M.phase !== 'shiver') || M.brace > .05;
    if (w.label || w.at !== undefined) { if (w.at !== undefined) this.goal = w.at; this.i++; return this.tick(); } if (w.goto) { this.i = this.path.findIndex(q => q.label === w.goto); return this.tick(); }
    if (w.leap) { // 等山把我抬到最高點才跳
      const t = w.leap, st = this.lp || (this.lp = { s: 'wait' }); this.look(t.x, t.y + .1, t.z ?? m.z - 1, .3); I.grip = true;
      if (st.s === 'wait') { if (w.opt && !(M.ev?.type === 'heave' && M.ev.t < M.ev.segs[2].t0 + M.ev.segs[2].lift + .3)) { this.lp = null; this.i++; return I; } if (w.else && !(M.ev?.type === 'heave' && M.ev.t < M.ev.segs[2].t0 + M.ev.segs[2].lift + .3)) { this.lp = null; this.i = this.path.findIndex(q => q.label === w.else); return I; } if (m.mode === 'walk' && w.from !== 'foot') { I.my = 1; return I; } if (w.from === 'foot') I.grip = false; if (!w.now ? (M.phase === 'top' && M.q < (w.q ?? .3)) : true) { st.s = 'go'; st.t = this.s.t; I.jump = true; I.my = 1; I.mx = Math.abs(dx) > .4 ? Math.sign(dx) : 0; } return I; }
      I.my = 1; I.mx = Math.abs(t.x - m.x) > .35 ? Math.sign(t.x - m.x) : 0; const dt = this.s.t - st.t; I.jump = dt < .06; I.grip = dt > .3;
      if (m.mode === 'climb' && dt > .3) { this.lp = null; this.i++; this.climbed = true; this.log.push({ leap: 'caught', y: m.y, t: this.s.t }); } else if (m.mode === 'walk' && dt > .4) { this.lp = null; this.log.push({ leap: 'missed', y: m.y, t: this.s.t }); if (w.back != null) this.i = w.back; }
      return I;
    }
    if (this.o.still !== false && act && !(w.ride && this.riding(M))) { I.grip = m.mode === 'climb'; return I; } // 山在動：抓緊，不動
    if (w.calm) { I.grip = m.mode === 'climb'; if (!M.ev || M.ev.type !== 'heave' || M.ev.t > M.ev.run) this.i++; return I; }
    if (w.rest) { I.grip = false; if (m.stam >= m.max - 1) this.i++; return I; }
    if (this.tired && m.mode === 'walk') { I.grip = false; if (m.stam >= m.max - 1) this.tired = false; return I; }
    // 爬
    I.grip = true; this.look(m.x + clamp(dx, -1, 1) * .8, m.y + clamp(dy, -1, 1) * .9 + .1, m.z - 1, .08);
    if (m.mode === 'walk' && this.climbed && w.top) { this.i++; this.climbed = false; I.grip = false; return I; }
    if (m.mode === 'climb') this.climbed = true;
    if (w.top && m.mode === 'climb' && m.foot0 && !m.tr && m.climbT > .5 && Math.abs(dx) < 1.1) { I.grip = false; I.mx = I.my = 0; return I; }
    if (!w.top && (Math.hypot(dx, dy) < .28 || w.ride && dy < -.1 && Math.abs(dx) < .6)) { this.i++; return I; } // 趁變輕的時候衝過頭也算到了
    const l = Math.max(.001, Math.hypot(dx, dy)); I.mx = dx / l; I.my = dy / l; if (m.mode === 'walk') { I.mx = 0; I.my = Math.abs(Math.atan2(Math.sin(m.yaw), Math.cos(m.yaw))) < .6 ? 1 : 0; if (!I.my) this.look(m.x, m.y + .2, m.z - 2, .25); }
    return I;
  }
}
