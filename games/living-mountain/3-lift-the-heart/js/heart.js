// 心石和會動的石頭。這個檔案沒有畫面，測試可以直接算。
// 會動的石頭（mover）平常縮在岩壁裡，和岩壁齊平。醒著的心石靠近，它就朝心石伸出來；心石一離開，等一下就縮回去。
// 生病的石頭相反：平常伸在外面，心石一靠近就往裡縮。
import { clamp, smooth } from './config.js';
export const H = {
  full: 3.3, none: 5.2,          // 心石離石頭中心幾公尺內完全伸出、幾公尺外完全聽不見
  up: 1.0, down: .5,             // 伸出、縮回每秒幾公尺
  wait: 1.0,                     // 心石離開後，石頭還會等幾秒才開始縮
  lean: .5, leanY: .3,           // 伸出時往心石的方向再偏多少（左右、上下，公尺）
  grip: .3,                      // 伸出幾成以上才抓得住
  put: 3.2, take: 6.2,           // 放心石、拉回心石搆得到多遠
  fly: [.35, .85],               // 拉回來要幾秒（近的～遠的）
  walk: .55,                     // 舉著心石時走路多快
  beat: 1.35,                    // 幾秒跳一下
};
// 把一塊石頭變成會動的。蓋的時候擺在「完全伸出」的位置，縮回＝往 dir 的反方向退 out 公尺
export function mover(r, dir, out, o = {}) {
  const lo = r.lo.slice(), hi = r.hi.slice(), m = r.mover = { dir, out, sick: !!o.sick, name: o.name, off: [0, 0, 0], d: [0, 0, 0], e: 1, v: 0, lat: [0, 0], want: 0, hold: 0, c: [0, 1, 2].map(k => (lo[k] + hi[k]) / 2), side: [dir[2], 0, -dir[0]], busy: 0 };
  for (let k = 0; k < 3; k++) { const b = -dir[k] * out, l = k === 1 ? H.leanY : H.lean; r.lo[k] = lo[k] + Math.min(0, b) - l; r.hi[k] = hi[k] + Math.max(0, b) + l; } // 整段會經過的範圍
  const f = m.off, P = Object.getPrototypeOf(r);
  r.closest = function (x, y, z, q) { P.closest.call(this, x - f[0], y - f[1], z - f[2], q); q.x += f[0]; q.y += f[1]; q.z += f[2]; return q; };
  r.ray = function (x, y, z, dx, dy, dz, max) { return P.ray.call(this, x - f[0], y - f[1], z - f[2], dx, dy, dz, max); };
  r.solid = function (x, y, z, k = 0) { return P.solid.call(this, x - f[0], y - f[1], z - f[2], k); };
  return r;
}
export const pose = (m, e, l = [0, 0]) => [m.dir[0] * m.out * (e - 1) + m.side[0] * l[0], l[1], m.dir[2] * m.out * (e - 1) + m.side[2] * l[0]];
// 這塊石頭現在抓得住嗎。一般岩壁太光滑，抓不住
export const grippy = r => !!r && (r.mover ? r.mover.e > H.grip : !!r.rough);

export class Heart {
  constructor(sim, map) { this.sim = sim; this.map = map; this.reset(); }
  reset() {
    const s = this.map.spawn; Object.assign(this, { state: 'back', x: s.x, y: s.y + 1.2, z: s.z, n: [0, 1, 0], rock: null, t: 0, beat: 0, actWas: false, log: [], calls: 0, aim: null, home: false, reachR: H.none, raised: 0 });
    for (const r of this.map.movers) { const m = r.mover; m.e = m.sick ? 1 : 0; m.v = 0; m.hold = 0; m.lat = [0, 0]; m.busy = 0; m.want = m.e; this.move(r, pose(m, m.e)); m.d = [0, 0, 0]; }
  }
  get awake() { return this.state === 'up' || this.state === 'set'; }
  emit(t, o) { this.sim.emit(t, o); }
  hear(m) { if (!this.awake) return 0; const d = Math.hypot(this.x - m.c[0], this.y - m.c[1], this.z - m.c[2]); return 1 - smooth((d - H.full) / (H.none - H.full)); }
  move(r, to) { const m = r.mover; for (let k = 0; k < 3; k++) { m.d[k] = to[k] - m.off[k]; m.off[k] = to[k]; } if (r.holds) for (const h of r.holds) { h.x += m.d[0]; h.y += m.d[1]; h.z += m.d[2]; } }
  stones(dt) {
    for (const r of this.map.movers) {
      const m = r.mover, k = this.home ? 1 : this.hear(m); m.hears = k; let want = m.sick && !this.home ? 1 - k : k;
      // 要縮回去之前先停一下，給人時間離開
      if (want < m.e - .02) { if (m.hold < H.wait) { m.hold += dt; want = m.e; } } else m.hold = 0; m.want = want;
      const sp = want > m.e ? H.up : H.down, v = clamp((want - m.e) * m.out * 2.6, -sp, sp); m.v += (v - m.v) * (1 - Math.exp(-dt * 5)); if (Math.abs(want - m.e) < .002 && Math.abs(m.v) < .01) { m.v = 0; m.e = want; } else m.e = clamp(m.e + m.v / m.out * dt, 0, 1);
      // 往心石的方向歪過去
      let a = 0, b = 0; if (this.awake && !m.sick && !this.home) { const d = [this.x - m.c[0], this.y - m.c[1], this.z - m.c[2]]; a = clamp((d[0] * m.side[0] + d[2] * m.side[2]) / 2, -1, 1) * H.lean * m.e * k; b = clamp(d[1] / 2, -1, 1) * H.leanY * m.e * k; }
      const e = 1 - Math.exp(-dt * 1.3); m.lat[0] += (a - m.lat[0]) * e; m.lat[1] += (b - m.lat[1]) * e;
      const go = Math.abs(m.v) > .06; if (go && !m.busy) this.emit('stir', { r, out: m.v > 0, sick: m.sick }); else if (!go && m.busy) this.emit('rest', { r, e: m.e }); m.busy = go;
      this.move(r, pose(m, m.e, m.lat));
    }
  }
  // 視線打到、又搆得到的岩面
  look(me) { const l = me.look(), h = this.map.space.ray(me.x, me.y, me.z, l[0], l[1], l[2], H.put); return h && !h.inside ? h : null; }
  tick(dt, inp) {
    const me = this.sim.me, act = !!inp.act && !this.actWas; this.actWas = !!inp.act; this.t += dt; this.beat = (this.beat + dt / H.beat) % 1;
    if (this.home) return this.stones(dt);
    const near = Math.hypot(this.x - me.x, this.y - me.y, this.z - me.z), has = this.state === 'back' || this.state === 'up';
    this.aim = has && me.mode !== 'air' && me.mode !== 'stun' && !me.tr ? this.look(me) : null;
    if (act) {
      if (has) { const h = this.aim; if (h) { this.state = 'set'; this.t = 0; this.rock = h.r; this.n = h.n; this.x = h.x + h.n[0] * .13; this.y = h.y + h.n[1] * .13; this.z = h.z + h.n[2] * .13; this.log.push([+this.x.toFixed(1), +this.y.toFixed(1), +this.z.toFixed(1), +this.sim.t.toFixed(0)]); this.emit('put', { x: this.x, y: this.y, z: this.z, n: h.n, sick: !!h.r.mover?.sick }); this.altar(); } else this.emit('noput', {}); }
      else if (this.state === 'set') { if (near <= H.take) this.pull(near, false); else if (this.y > me.y) { this.calls++; this.pull(near, true); } else this.emit('far', { d: near }); }
    }
    if (this.state === 'set' && this.rock?.mover) { const d = this.rock.mover.d; this.x += d[0]; this.y += d[1]; this.z += d[2]; }
    if (this.state === 'fly') { const q = Math.min(1, this.t / this.dur), k = q * q * (3 - 2 * q), a = this.from; this.x = a[0] + (me.x - a[0]) * k; this.y = a[1] + (me.y - .35 - a[1]) * k + Math.sin(q * Math.PI) * .25; this.z = a[2] + (me.z - a[2]) * k; if (q >= 1) { this.state = 'back'; this.t = 0; this.emit('got', {}); } }
    if (this.state === 'back' && inp.raise && me.mode === 'walk') { this.state = 'up'; this.t = 0; this.emit('raise', {}); } else if (this.state === 'up' && (!inp.raise || me.mode !== 'walk')) { this.state = 'back'; this.t = 0; }
    this.raised += ((this.state === 'up' ? 1 : 0) - this.raised) * (1 - Math.exp(-dt * 9));
    if (this.state === 'back' || this.state === 'up') { const l = me.look(), u = this.state === 'up'; this.x = me.x + l[0] * (u ? .5 : -.2); this.y = me.y + (u ? .35 + l[1] * .3 : -.3); this.z = me.z + l[2] * (u ? .5 : -.2); }
    this.stones(dt);
  }
  pull(near, fall) { this.state = 'fly'; this.t = 0; this.rock = null; this.from = [this.x, this.y, this.z]; this.dur = fall ? 1.6 : H.fly[0] + (H.fly[1] - H.fly[0]) * clamp(near / H.take, 0, 1); this.emit('take', { x: this.x, y: this.y, z: this.z, fall }); }
  altar() { const g = this.map.gate; if (g && Math.hypot(this.x - g.x, this.y - g.y, this.z - g.z) < 1.35) { this.home = true; this.homeT = this.sim.t; this.sim.done = true; this.sim.doneT = this.sim.t; this.emit('home', {}); this.emit('summit', { t: this.sim.t }); } }
}
