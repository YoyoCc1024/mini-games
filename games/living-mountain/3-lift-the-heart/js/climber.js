// 玩家的身體。輸入：{mx,my 移動, yaw,pitch 視線, grip 抓, jump 跳}。沒有任何畫面或亂數。
// 在岩石上時，身體永遠浮在離最近的岩面固定距離的地方，所以斜面、外傾、轉角、岩柱背面、洞頂都是同一套動作。
import { CFG as C, clamp, lerp, smooth, dot, cross, norm, add, sub, len, mix } from './config.js';
import { gripPoint } from './build.js';
import { Weight } from './weight.js';
import { H, grippy } from './heart.js';
const hand = side => ({ side, on: false, kind: 'bare', hold: null, x: 0, y: 0, z: 0, n: [0, 0, 1], u: [0, 1, 0], age: 0, slid: 0, reach: null, wait: 0 });
const UP = [0, 1, 0];

export class Climber {
  constructor(sim, map) { this.sim = sim; this.map = map; this.sp = map.space; this.wt = new Weight(); this.reset(); }
  reset() {
    const s = this.map.spawn; this.wt.reset();
    Object.assign(this, {
      mode: 'walk', x: s.x, y: s.y + C.eye, z: s.z, vx: 0, vy: 0, vz: 0, yaw: s.yaw, pitch: s.pitch, N: [0, 0, 1], U: [0, 1, 0], R: [1, 0, 0], G: null, mir: false, bx: 0, by: 0, bz: 0, gap: 1, lean: 0,
      h: [hand(-1), hand(1)], stam: 100, inj: 0, rest: 0, stun: 0, tr: null, airT: 0, peak: s.y + C.eye, jumped: false, noGrab: 0, gripWas: false, jumpWas: false, fresh: false, foot: true, foot0: false, ground: true, gn: [0, 1, 0],
      loose: new Map(), cause: null, sag: 0, sagV: 0, sway: 0, swayV: 0, leg: 0, legV: 0, pullG: 1, press: 1, felt: 0, feltT: 0, feltMax: 1, spent: false, moving: false, wish: [0, 0], aim: null, lastSafe: { x: s.x, y: s.y, z: s.z }, climbT: 0, pullK: 1, latch: false, limT: 0, limH: -1, sl: null, ripped: false, daze: 0, lost: 0, surge: 0, surgeD: [0, 0], effT: 0, lightOn: false, keyWas: false, wedge: 0, stagger: 0, late: false, steep: 0, lostT: 0, cv: [0, 0], stride: 0, jbuf: 0, rub: 0,
    });
  }
  get max() { return 100 - this.inj; }
  emit(type, o) { this.sim.emit(type, o); }
  look() { const cp = Math.cos(this.pitch); return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp]; }
  spend() {} // 這一版沒有體力條
  // 腳下或手裡的石頭動了多少，人就跟著動多少
  ride() {
    const add3 = (o, d, a = 'x', b = 'y', c = 'z') => { o[a] += d[0]; o[b] += d[1]; o[c] += d[2]; };
    if (this.tr) { const d = this.tr.r?.mover?.d; if (d) { add3(this.tr, d, 'x1', 'y1', 'z1'); this.tr.fy += d[1]; } }
    if (this.mode === 'walk' || this.mode === 'stun') { const d = this.gr?.mover?.d; if (d && this.ground) { add3(this, d); this.peak += d[1]; } return; }
    if (this.mode !== 'climb') return; let n = 0; const s = [0, 0, 0];
    for (const h of this.h) { const d = h.rk?.mover?.d; if (h.reach) { const e = h.reach.g.rk?.mover?.d; if (e) { add3(h.reach.g, e); add3(h.reach, e, 'fx', 'fy', 'fz'); if (!h.on) { for (let k = 0; k < 3; k++) s[k] += e[k]; n++; } } } if (h.on) { if (d) { add3(h, d); for (let k = 0; k < 3; k++) s[k] += d[k]; } n++; } }
    if (n) { const d = s.map(v => v / n); add3(this, d); add3(this, d, 'bx', 'by', 'bz'); }
  }
  // 石頭縮回去了，手就抓不住
  sunk() { for (const h of this.h) { if (h.on && !this.holds(h)) { h.on = false; h.wait = .1; } if (h.reach && !this.holds(h.reach.g)) h.reach = null; } if (!this.h.some(h => h.on || h.reach)) { this.letGo('sunk', this.off(.8)); return true; } return false; }
  holds(g) { return g.kind === 'edge' ? !g.rk?.mover || grippy(g.rk) : grippy(g.rk); }
  firm() { return this.h.some(h => h.on && (h.kind === 'solid' || h.kind === 'edge')); }

  tick(dt, inp) {
    const M = this.sim.mt; this.yaw = inp.yaw; this.pitch = inp.pitch;
    const jump = inp.jump && !this.jumpWas; this.jumpWas = inp.jump;
    this.fresh = inp.grip && !this.gripWas; this.gripWas = inp.grip; if (!inp.grip || this.mode === 'air') this.latch = false;
    this.noGrab = Math.max(0, this.noGrab - dt); this.rest += dt; this.jbuf = Math.max(0, this.jbuf - dt); this.rub = 0; // jbuf：剛才按了跳、還沒跳成；rub：手在濕岩上滑多快
    for (const [h, L] of this.loose) { if (!L.held || L.gone) { L.cool -= dt; if (L.cool <= 0) { L.t -= dt * 1.1; if (L.t <= 0) this.loose.delete(h); else L.n = C.crack.filter(k => k <= L.t).length; } } L.held = false; } // 鬆動的石頭沒人碰就慢慢擺回原位
    this['m_' + this.mode](dt, inp, jump, M);
    if (this.foot && this.rest > C.regenDelay) { this.stam = Math.min(this.max, this.stam + C.regen * dt); if (this.stam >= this.max - .01) this.inj = Math.max(0, this.inj - C.healPerS * dt); }
    this.stam = Math.min(this.stam, this.max); if (this.spent && this.stam > 14) this.spent = false;
    // 真的站穩 0.4 秒以上才算數；卡在石縫裡「當作站住」的不算
    this.safeT = this.mode === 'walk' && this.ground && this.gn[1] > .8 && !(this.wedge > 0) && this.gr && !this.gr.mover ? (this.safeT || 0) + dt : 0;
    if (this.safeT > .4) { this.lastSafe.x = this.x; this.lastSafe.y = this.y - C.eye; this.lastSafe.z = this.z; }
    this.sagTick(dt, M); if (this.y < this.map.floorY) this.respawn();
    // 卡在石頭縫裡：人在半空、一秒內卻哪裡都沒去，就送回上一個站得穩的地方
    { const j = this.jam; if (!j || this.mode === 'climb' || Math.hypot(this.x - j[0], this.y - j[1], this.z - j[2]) > .3) this.jam = [this.x, this.y, this.z, 0]; else if (this.mode === 'air' && (j[3] += dt) > .8) { this.jam = null; this.respawn(); } }
    if (inp.back && !this.backWas && this.mode !== 'stun') this.respawn(); this.backWas = !!inp.back;
  }
  respawn() { const s = this.lastSafe; this.x = s.x; this.y = s.y + C.eye; this.z = s.z; this.vx = this.vy = this.vz = 0; this.mode = 'walk'; this.peak = this.y; for (const h of this.h) { h.on = false; h.reach = null; } this.tr = this.sl = null; this.jbuf = 0; this.wt.reset(); this.emit('respawn'); }
  // 身體相對於腳（或手）的上下位移 leg，往上為正。山的加速度 M.a 從這裡傳到人身上
  // 站著：腿推地的力 = g − k·leg − c·速度，只能是正的；身體加速度 = 腿力 − g − 山的加速度。腿伸到底還在往上，腳就離地（回傳 true）
  stand(dt, M) {
    const L = C.leg, top = C.g / L.k, N = Math.max(0, C.g - L.k * this.leg - (this.legV < 0 ? L.c : L.back) * this.legV); this.legV += (N - C.g - M.a) * dt; this.leg += this.legV * dt; this.press = N / C.g;
    if (this.leg < L.min) { this.leg = L.min; this.legV = Math.max(0, this.legV); } return this.leg >= top && this.legV > 0;
  }
  // 抓著岩石：手臂兩個方向都拉得住。pullG 是手臂實際受幾倍體重
  arms(dt, M) { const f = -C.armK * this.leg - (this.legV * this.leg > 0 ? C.armC : C.armBack) * this.legV; this.legV += (f - M.a) * dt; this.leg = clamp(this.leg + this.legV * dt, C.leg.min, .3); this.pullG = 1 + f / C.g; }
  sagTick(dt, M) { // 身體的彈簧，不影響判定
    if (this.mode === 'climb') this.arms(dt, M); else if (this.mode === 'air') { this.legV += (-C.leg.k * this.leg - C.leg.c * 1.4 * this.legV) * dt; this.leg += this.legV * dt; } else if (this.mode === 'stun') { if (this.stand(dt, M)) this.legV = 0; } // 在空中腿自己伸直
    // 這一步身體實際受幾倍體重（在空中是 0）。畫面用來算頭怎麼晃，一格畫面可能跨好幾步，所以先累加起來
    const G = this.mode === 'climb' ? Math.max(0, this.pullG) : this.mode === 'air' ? 0 : this.press; this.felt += (Math.min(G, 3.4) - 1) * dt; this.feltT += dt; this.feltMax = Math.max(this.feltMax, G);
    const goal = this.mode === 'climb' && !this.moving ? .02 : 0;
    this.sagV += ((goal - this.sag) * 190 - this.sagV * 17) * dt; this.sag = clamp(this.sag + this.sagV * dt, -.3, .42);
    this.swayV += (-this.sway * 60 - this.swayV * 7) * dt; this.sway += this.swayV * dt; this.wt.tick(dt, this);
  }

  /* ---------- 走路和空中 ---------- */
  wishDir(inp) { const s = Math.sin(this.yaw), k = Math.cos(this.yaw); let l = Math.hypot(inp.mx, inp.my); l = l > 1 ? 1 / l : 1; return [(k * inp.mx + s * inp.my) * l, (s * inp.mx - k * inp.my) * l]; }
  // 把身體推出石頭外。feet：腳下那顆球要不要算（在空中才算；走路時腳離地一截，矮階自然跨得過去）
  push(feet) {
    const r = C.rad, hs = feet ? [r, .74, 1.45] : [C.stepUp + r, 1.02, 1.45]; let hit = null;
    for (let it = 0; it < 4; it++) {
      let any = false;
      for (const h of hs) {
        const y = this.y - C.eye + h, c = this.sp.contacts(this.x, y, this.z, r)[0]; if (!c || c.d > r - 1e-4) continue; any = true; const d = r - c.d + 1e-4; let nx = c.nx, ny = c.ny, nz = c.nz;
        if (!feet && Math.abs(ny) < .85) { const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; ny = 0; } // 走路時只往旁邊推，不會被牆擠上去
        else if (!feet) { nx = nz = 0; const l = Math.hypot(c.nx, c.nz); if (l > .05) { nx = c.nx / l; nz = c.nz / l; ny = 0; } }
        const k = Math.min(d, feet ? .06 : .035); this.x += nx * k; this.y += ny * k; this.z += nz * k; const v = this.vx * nx + this.vy * ny + this.vz * nz; if (v < 0) { this.vx -= nx * v; this.vy -= ny * v; this.vz -= nz * v; } if (!hit || c.ny > hit.ny) hit = { nx: c.nx, ny: c.ny, nz: c.nz, h };
      }
      if (!any) break;
    }
    return hit;
  }
  // 正對著牆走：身體靠上去就停住，不會沿著斜斜的牆面自己滑到旁邊。偏得夠多（C.wallSlip）才順著牆滑
  rubWall(h, wx, wz, ox, oz) {
    if (!h || Math.abs(h.ny) > .85) return; const l = Math.hypot(h.nx, h.nz), w = Math.hypot(wx, wz); if (l < .05 || w < .01) return; const nx = h.nx / l, nz = h.nz / l, tx = -nz, tz = nx; if (wx * nx + wz * nz >= 0) return;
    const [a, b] = C.wallSlip, k = 1 - smooth((Math.abs(wx * tx + wz * tz) / w - a) / (b - a)), d = ((this.x - ox) * tx + (this.z - oz) * tz) * k, v = (this.vx * tx + this.vz * tz) * k; this.x -= tx * d; this.z -= tz * d; this.vx -= tx * v; this.vz -= tz * v;
  }
  // 腳下的地面：正下方優先，踩在邊緣時看四周
  floorAt(x, f, z, up = C.stepUp, down = .45) {
    let best = null; const one = (dx, dz) => { const r = this.sp.ray(x + dx, f + up, z + dz, 0, -1, 0, up + down); return r && !r.inside && (r.n[1] >= C.walkable || this.wedge > 0 && r.n[1] > .2) ? { y: f + up - r.t, n: r.n, r: r.r } : null; };
    const c = one(0, 0); if (c) return c; for (const [a, b] of [[.18, 0], [-.18, 0], [0, .18], [0, -.18], [.12, .12], [-.12, .12], [.12, -.12], [-.12, -.12]]) { const q = one(a, b); if (q && (!best || q.y > best.y)) best = q; } return best;
  }
  m_walk(dt, inp, jump, M) {
    this.foot = true; const [wx, wz] = this.wishDir(inp), n = this.gn, climb = -(wx * n[0] + wz * n[2]), up = this.sim.heart.state === 'up', sp = C.walk * (up ? H.walk : 1) * (this.stagger > 0 ? .25 : M.heavy ? .5 : 1) * clamp(1 - climb * .75, .45, 1.1), k = Math.min(1, C.walkAccel * dt / C.walk) * clamp(this.press ?? 1, .05, 1); // 上坡慢一點；腳踩得不夠實就使不上力
    this.vx = lerp(this.vx, wx * sp, k); this.vz = lerp(this.vz, wz * sp, k); this.wedge = Math.max(0, this.wedge - dt * Math.hypot(wx, wz));
    if (!up && (jump || this.jbuf > 0)) return this.hop(M);
    if (inp.grip && !up && !this.latch && !this.noGrab && this.tryAttach(inp, false)) return;
    if (this.stand(dt, M)) return this.toss();
    if (M.pinned && this.press > 2.2 && !this.struck) { this.struck = true; this.vx *= .2; this.vz *= .2; this.stagger = .5; this.emit('stagger', { load: M.load }); } if (this.press < 1.3) this.struck = false; this.stagger = Math.max(0, this.stagger - dt);
    const ox = this.x, oz = this.z; this.x += this.vx * dt; this.z += this.vz * dt; this.vy = 0; this.rubWall(this.push(false), wx, wz, ox, oz);
    if (this.sp.dist(this.x, this.y, this.z, .3) < .16 && this.sp.dist(ox, this.y, oz, .3) >= this.sp.dist(this.x, this.y, this.z, .3)) { this.x = ox; this.z = oz; this.vx *= .5; this.vz *= .5; } // 前面太矮，頭過不去
    const f = this.y - C.eye, g = this.floorAt(this.x, f, this.z); this.stride += Math.hypot(this.vx, this.vz) * dt;
    if (!g) { this.mode = 'air'; this.airT = 0; this.vy = 0; this.jumped = false; this.late = true; this.peak = this.y; this.ground = false; this.noGrab = 0; return; }
    this.ground = true; this.gr = g.r; this.gn = mix(this.gn, g.n, 1 - Math.exp(-14 * dt)); const d = g.y - f; this.y += Math.abs(d) < .004 ? d : d * (1 - Math.exp(-20 * dt)) + clamp(d, -.004, .004) * .3; this.peak = this.y;
  }
  // 山掉得比人快：腳離開地面，之後就照空中的算式走
  toss() { this.y += this.leg; this.peak = this.y; this.vy = this.legV; this.leg = this.legV = 0; this.mode = 'air'; this.airT = 0; this.jumped = this.late = false; this.foot = this.ground = false; this.noGrab = 0; this.tossed = true; this.emit('toss', {}); }
  hop(M) { this.jbuf = 0; this.vy = C.push * .96; this.mode = 'air'; this.airT = 0; this.jumped = true; this.late = false; this.foot = this.ground = false; this.peak = this.jumpY = this.y; this.jumpLift = M.phase; this.noGrab = .16; this.spend(C.hopCost); this.wedge = 0; this.emit('jump', { from: 'ground', load: M.load, lift: M.phase }); }
  m_air(dt, inp, jump, M) {
    this.foot = this.ground = false; this.airT += dt;
    if (jump && this.late && this.airT < .16 && this.vy > -2.2) { this.late = false; return this.hop(M); } if (this.airT > .16) this.late = false; /* 剛離開邊緣的一瞬間還跳得起來 */ if (jump) this.jbuf = C.jumpBuf; // 還在空中就按了：先記著，馬上落地就跳
    const [wx, wz] = this.wishDir(inp), a = C.airAccel * dt, sp0 = Math.max(C.airMax, Math.hypot(this.vx, this.vz)); this.vx += wx * a; this.vz += wz * a; const s1 = Math.hypot(this.vx, this.vz); if (s1 > sp0) { this.vx *= sp0 / s1; this.vz *= sp0 / s1; }
    this.vy = Math.max(-26, this.vy - C.g * M.load * dt); if (this.y > this.peak) this.peak = this.y; const oy = this.y, ox = this.x, oz = this.z, v0 = this.vy;
    const st = Math.max(1, Math.ceil(Math.hypot(this.vx, this.vy, this.vz) * dt / .12)); let hit = null; for (let i = 0; i < st; i++) { this.x += this.vx * dt / st; this.y += this.vy * dt / st; this.z += this.vz * dt / st; hit = this.push(true) || hit; }
    if (inp.grip && !this.noGrab && !this.spent && this.tryAttach(inp, true)) return;
    if (this.vy <= .5) { const g = this.floorAt(this.x, this.y - C.eye, this.z, .3, v0 < 0 ? .06 : 0); if (g && (g.y > this.y - C.eye - .06)) { this.y = g.y + C.eye; this.gn = g.n; this.gr = g.r; return this.landed(M, v0); } }
    // 卡在兩塊陡石頭中間、哪裡都滑不出去：當作站住了
    if (hit && Math.hypot(this.x - ox, this.y - oy, this.z - oz) < .25 * dt) { if ((this.stuckT = (this.stuckT || 0) + dt) > .3) { this.stuckT = 0; this.wedge = .5; this.gn = [0, 1, 0]; this.landed(M, v0); } } else this.stuckT = 0;
    if (hit && hit.ny > .15 && hit.h < .5) { this.peak = Math.min(this.peak, this.y + Math.max(0, (this.peak - this.y) * Math.exp(-2.5 * dt))); if ((this.steep += dt) > .12 && !this.slidOn) { this.slidOn = true; this.emit('skid', {}); } } else { this.steep = 0; this.slidOn = false; } // 沿著陡坡往下滑，比直接摔下去輕
  }
  landed(M, v0 = 0) {
    const fall = Math.min(this.peak - this.y, v0 * v0 / (2 * C.g) + 1.2); this.mode = 'walk'; this.ground = this.foot = true; this.vy = 0; this.steep = 0; this.legV = M.pinned || this.tossed ? Math.min(0, v0) : 0; this.wt.land(Math.min(0, v0)); this.tossed = false;
    if (fall > C.safeFall) {
      const hurt = clamp((fall - C.safeFall) * C.hurtPerM, 3, C.hurtMax); this.inj = Math.min(C.injMax, this.inj + hurt); this.stam = Math.min(this.stam, this.max * .5); this.stun = clamp(.45 + fall * .05, .5, 1.1); this.mode = 'stun'; this.jbuf = 0; this.vx = this.vz = 0; this.rest = 0;
      this.emit('hurt', { fall, hurt, cause: this.cause || 'drop' }); this.sim.stats.falls++; this.sim.stats.fallM += fall;
    } else this.emit('land', { fall }); this.cause = null; this.jumped = false; this.peak = this.y;
  }
  m_stun(dt) { this.stun -= dt; this.foot = true; if (this.stun <= 0) this.mode = 'walk'; }

  /* ---------- 岩面在哪裡 ---------- */
  // 身體附近的岩面：離最近的多遠，和附近幾塊石頭合起來的朝向
  // P：現在貼著的那一面。擠在兩塊石頭中間時，跟著原本那一面走，不會在兩邊跳來跳去
  field(x, y, z, P = null) {
    const c = this.sp.contacts(x, y, z, 2.1); if (!c.length) return null; const m = c[0].d; let a = 0, b = 0, e = 0;
    for (const q of c) { let w = Math.max(0, 1 - (q.d - m) / .5) ** 2; if (!w) break; if (P) w *= clamp(.42 + .75 * (q.nx * P[0] + q.ny * P[1] + q.nz * P[2]), .06, 1); a += q.nx * w; b += q.ny * w; e += q.nz * w; } const l = Math.hypot(a, b, e);
    return { d: m, q: [c[0].x, c[0].y, c[0].z], n: [c[0].nx, c[0].ny, c[0].nz], N: l > .1 ? [a / l, b / l, e / l] : [c[0].nx, c[0].ny, c[0].nz], c };
  }
  // 岩面上的「上」和「右」。陡的岩面，「上」就是往上；洞頂和平頂沒有上下，「上」是你看的方向。
  // 按住不放、從岩壁一路爬到洞頂時，方向接著原本的走，不會突然反過來
  frame(N) {
    const tan = v => { const w = add(v, N, -dot(v, N)), l = len(w); return l > .05 ? [w[0] / l, w[1] / l, w[2] / l] : null; }, lu = Math.sqrt(Math.max(0, 1 - N[1] * N[1])), k = smooth((lu - .2) / .35), a = tan(UP); let g = this.G && tan(this.G), u;
    if (k >= 1) u = g = a; else {
      const f = tan([Math.sin(this.yaw), 0, -Math.cos(this.yaw)]) || a || [0, 0, -1]; if (!g || !this.moving) g = N[1] < 0 && this.pitch > 1.15 ? f.map(v => -v) : f; else if (dot(g, f) > .5) g = norm(mix(g, f, .06));
      u = !a || dot(a, g) < -.2 ? (k > .5 ? a : g) : norm(mix(g, a, k)); u = norm(add(u, N, -dot(u, N)));
    }
    this.G = g; this.U = u; let r = cross(u, N); // R：面對岩壁時的右手邊
    if (N[1] < 0 && k < .6) { const c = r[0] * Math.cos(this.yaw) + r[2] * Math.sin(this.yaw); if (c < -.25) this.mir = true; else if (c > .25) this.mir = false; } else this.mir = false; // 吊在洞頂往前看時，右手邊跟著畫面走，兩隻手才不會交叉
    this.R = this.mir ? r.map(v => -v) : r;
  }
  floorUnder(x, y, z, r = 1.75) { const q = this.sp.ray(x, y, z, 0, -1, 0, r); return q && !q.inside && q.n[1] >= C.walkable ? q.y : null; }
  // 站在 (x,f,z) 會不會撞到石頭
  standFree(x, f, z) { for (const h of [.62, 1.05, 1.48]) if (this.sp.dist(x, f + h, z, .3) < .22) return false; return true; }
  // 手想放在 p 附近：從外面往岩面探，探不到就找最近的岩面（例如岩緣上面）
  surf(p, N) {
    const r = this.sp.ray(p[0] + N[0] * .4, p[1] + N[1] * .4, p[2] + N[2] * .4, -N[0], -N[1], -N[2], 1.5); if (r && !r.inside && dot(r.n, N) > .05) return { x: r.x, y: r.y, z: r.z, n: r.n, rk: r.r };
    const c = this.sp.contacts(p[0], p[1], p[2], .9)[0]; return c && c.d > -.35 ? { x: c.x, y: c.y, z: c.z, n: c.f && c.d > 0 ? c.f.n : [c.nx, c.ny, c.nz], rk: c.r } : null;
  }
  shoulder(i) { const s = this.h[i].side * C.shoulder; return add(add([this.bx, this.by, this.bz], this.R, s), this.U, C.shoulderY); }
  get over() { return clamp((-this.N[1] - .35) / .5, 0, 1); } // 頭上是洞頂的程度：手要伸到前面一點，才看得到、撐得住
  want(i, a, b) { return add(add([this.bx, this.by, this.bz], this.R, a + this.h[i].side * (C.handX + .05 * this.over)), this.U, b + C.handY + .2 * this.over); }
  upOn(n) { const u = add(this.U, n, -dot(this.U, n)); return len(u) > .15 ? norm(u) : norm(add(this.N, n, -dot(this.N, n)).map(v => -v)); }
  pick(i, p, o = {}) {
    const me = this.h[i], ot = this.h[1 - i], s0 = this.shoulder(i), R = this.R, U = this.U; let best = null, bs = o.max ?? .62;
    for (const h of this.map.holdsNear(p[0], p[1], p[2], 1.2, this._hn || (this._hn = []))) {
      if (dot(h.n, this.N) < .15 || h.r?.mover && !grippy(h.r)) continue; const L = this.loose.get(h); if (L && L.gone) continue; let g = gripPoint(h, ...p), of = ot.on ? ot : ot.reach?.g;
      if (of) { const d = [g[0] - of.x, g[1] - of.y, g[2] - of.z], r = dot(d, R) * me.side; if (Math.abs(dot(d, U)) < .16 && r < .15) { g = gripPoint(h, g[0] + R[0] * (.15 - r) * me.side, g[1] + R[1] * (.15 - r) * me.side, g[2] + R[2] * (.15 - r) * me.side, .045); if (dot([g[0] - of.x, g[1] - of.y, g[2] - of.z], R) * me.side < .085) continue; } else if (r < -.12) continue; }
      const sd = sub(g, s0), L0 = len(sd); if (L0 > (o.arm || C.armMax) || dot(sd, U) < -.5) continue; if (dot(sub(g, [this.bx, this.by, this.bz]), this.N) > -.05) continue;
      if (o.wish && me.on) { const d = [g[0] - me.x, g[1] - me.y, g[2] - me.z]; if (dot(d, R) * o.wish[0] + dot(d, U) * o.wish[1] < .1) continue; }
      let s = Math.hypot(g[0] - p[0], g[1] - p[1], (g[2] - p[2])); s = Math.hypot(dot(sub(g, p), R), dot(sub(g, p), U)); if (s > (o.rad ?? .62)) continue; s += h.kind === 'loose' ? .07 : h.kind === 'wet' ? .12 : 0;
      if (s < bs) { bs = s; best = { kind: h.kind, hold: h, x: g[0], y: g[1], z: g[2], n: h.n, u: h.u, rk: h.r }; }
    }
    return best;
  }
  bare(i, p) {
    const s0 = this.shoulder(i), ot = this.h[1 - i], of = ot.on ? ot : ot.reach?.g, me = this.h[i]; let q = p;
    for (let k = 0; k < 4; k++) {
      const s = this.surf(q, this.N); if (s && grippy(s.rk)) { const g = [s.x, s.y, s.z]; if (of) { const d = [g[0] - of.x, g[1] - of.y, g[2] - of.z], r = dot(d, this.R) * me.side; if (r < .12 && Math.abs(dot(d, this.U)) < .14) { q = add(q, this.R, (.16 - r) * me.side); if (k < 2) continue; } } if (len(sub(g, s0)) <= C.armMax + .02 && !this.sp.solid(g[0] + s.n[0] * .03, g[1] + s.n[1] * .03, g[2] + s.n[2] * .03)) return { kind: 'bare', hold: null, x: g[0], y: g[1], z: g[2], n: s.n, u: this.upOn(s.n), rk: s.rk }; }
      q = mix(q, add(s0, this.N, -this.gap * .6), .3);
    }
    return null;
  }
  send(i, g, time) {
    const h = this.h[i], M = this.sim.mt, far = M.f > .3 ? Math.max(0, Math.hypot(g.x - h.x, g.y - h.y, g.z - h.z) - .7) * .09 : 0;
    h.reach = { fx: h.x, fy: h.y, fz: h.z, fn: h.n, fu: h.u, g, t: 0, dur: ((time ?? C.reachTime) + far) * lerp(1, C.heavy.reach, M.w), own: this.moving, w: this.sim.opt.move ? M.w : 0 }; h.on = false; this.emit('reach', { i, kind: g.kind, w: M.w, f: M.f });
  }
  close(i) {
    const h = this.h[i], g = h.reach.g; h.reach = null; h.on = true; h.kind = g.kind; h.hold = g.hold; h.rk = g.rk; h.x = g.x; h.y = g.y; h.z = g.z; h.n = g.n; h.u = g.u; h.age = 0; h.slid = 0;
    this.spend(C.reach[g.kind] * lerp(1, C.heavy.cost, this.sim.mt.w)); this.sagV += this.wt.heft(this, i); this.swayV += h.side * .35; this.emit('grab', { i, kind: g.kind, x: h.x, y: h.y, z: h.z, n: h.n });
  }

  /* ---------- 抓上岩面 ---------- */
  tryAttach(inp, air) {
    const lk = this.look();
    if (air && -this.vy > C.ripSpeed) { if (!this.ripT || this.sim.t - this.ripT > .5) { this.ripT = this.sim.t; this.emit('rip', {}); this.cause = this.cause || 'fast'; } return false; }
    if (air && !this.fresh && this.vy > .7) return false; // 還在往上飛：到快要最高點再抓，除非這時才按下去
    let best = null, bs = 1e9; for (const [dy, R] of [[.1, 1.3], [-.4, 1.2], [.5, 1.1]]) for (const c of this.sp.contacts(this.x, this.y + dy, this.z, R)) {
      const t = -(c.nx * lk[0] + c.ny * lk[1] + c.nz * lk[2]), th = -(c.nx * Math.sin(this.yaw) - c.nz * Math.cos(this.yaw)); /* 抬頭看上面的時候也抓得到面前的岩壁 */ if (c.ny > (air ? .72 : .62) || Math.max(t, th) < (air ? -.15 : .3)) continue; const s = c.d - .5 * Math.max(t, th) + Math.abs(dy) * .3; if (s < bs) { bs = s; best = { n: [c.nx, c.ny, c.nz], d: c.d }; }
    }
    if (!best) return false; const keep = [this.bx, this.by, this.bz, this.N]; this.bx = this.x; this.by = this.y; this.bz = this.z; const f = this.field(this.x, this.y + .05, this.z); this.N = f && dot(f.N, best.n) > .3 ? f.N : best.n; this.frame(this.N); this.gap = f ? f.d : best.d;
    const got = [], lu = clamp(dot(lk, this.R) * .4, -.3, .3), lv = clamp(dot(lk, this.U) * .4, -.1, .3); this.h[0].on = this.h[1].on = false; this.h[0].reach = this.h[1].reach = null;
    for (let i = 0; i < 2; i++) { const p = this.want(i, lu, (air ? .2 : .12) + lv); got[i] = this.pick(i, p, { rad: .75, max: 1.2, arm: 1.12 }) || this.bare(i, p) || this.bare(i, this.want(i, 0, -.1)); if (got[i]) Object.assign(this.h[i], { on: true, x: got[i].x, y: got[i].y, z: got[i].z }); }
    this.h[0].on = this.h[1].on = false; if (!got[0] && !got[1]) { [this.bx, this.by, this.bz, this.N] = keep; return false; }
    const vfall = Math.max(0, -this.vy); this.jbuf = 0; this.mode = 'climb'; this.climbT = 0; this.tr = this.sl = null; this.moving = false; this.cv = [0, 0]; this.daze = this.lost = this.lostT = 0; this.ripped = false; this.lean = 0; this.limT = 0;
    for (let i = 0; i < 2; i++) if (got[i]) { const s = this.h[i].side, q = add(add(add([this.x, this.y, this.z], this.R, s * .28), this.U, -.25), this.N, -.25); Object.assign(this.h[i], { x: q[0], y: q[1], z: q[2], n: this.N, u: this.U }); this.send(i, got[i], air ? .07 + i * .035 : .13 + i * .05); }
    if (air) { this.spend(C.catchCost + Math.max(0, vfall - 3) * 2.2); this.wt.grab(vfall); this.swayV += clamp(dot([this.vx, 0, this.vz], this.R), -3, 3) * .6; this.emit('catch', { v: vfall, kind: got.some(g => g && g.kind !== 'bare') ? 'hold' : 'bare', rise: this.jumped ? this.y - (this.jumpY ?? this.y) : 0, heave: this.jumpLift }); }
    this.vx = this.vy = this.vz = 0; this.jumped = false; this.cause = null; this.foot = this.foot0 = this.ground = false; return true;
  }
  letGo(cause, v = [0, 0, 0]) {
    for (const h of this.h) { h.on = false; h.reach = null; } this.sl = null; this.mode = 'air'; this.airT = 0; [this.vx, this.vy, this.vz] = v; this.peak = this.y; this.jumped = false; this.jbuf = 0; this.foot = this.ground = false; this.jumpLift = null; this.steep = 0;
    this.cause = cause; if (cause) { this.noGrab = cause === 'tired' ? .6 : .3; if (cause === 'tired') this.spent = true; this.emit('slip', { cause }); }
  }
  off(k) { return [this.N[0] * k, Math.min(0, this.N[1]) * k, this.N[2] * k]; }

  /* ---------- 在岩面上 ---------- */
  m_climb(dt, inp, jump, M) {
    if (this.tr) { if (jump) this.jbuf = C.jumpBuf; return this.trans(dt, inp, M); } const H = this.h; this.climbT += dt; this.foot = this.ground = false;
    if (!inp.grip) { if (this.foot0) this.standUp(); else this.letGo(null, this.off(.6)); return; }
    if (this.sl) return this.sliding(dt, M); if (this.sunk()) return;
    for (let i = 0; i < 2; i++) { const h = H[i]; h.age += dt; if (h.reach) { h.reach.t += dt; if (h.reach.t >= h.reach.dur) this.close(i); } }
    if (jump) return this.leap(inp, M); this.daze = Math.max(0, this.daze - dt);
    let ix = inp.mx, iy = inp.my; if (this.daze > 0) ix = iy = 0; let il = Math.hypot(ix, iy); if (il > 1) { ix /= il; iy /= il; } if (this.sim.opt.move) { [ix, iy] = this.boost(dt, ix, iy, M); il = Math.hypot(ix, iy); } this.moving = il > .1;
    if (!M.rip) this.ripped = false; else if (!this.ripped && this.climbT > .35) { const i = H.findIndex(h => h.reach?.own && h.reach.t < h.reach.dur * .6); if (i >= 0) { this.ripped = true; return this.slip(i, 'heave'); } } // 山猛然停住的那一撞，手還在半空：往下滑一段
    const w = this.wish = this.moving ? [ix / il, iy / il] : [0, 0];
    // 手感和體力。岩面越往外傾越花力氣，往裡斜的坡很省
    const act = H.filter(h => h.on), reaching = H.some(h => h.reach), tilt = clamp(1 - this.N[1] * C.lean, C.leanMin, C.leanMax); let sp = 0, hold = 0;
    for (const h of act) { sp += C.speed[h.kind]; hold += C.hold[h.kind] * (this.moving ? 1 : C.still[h.kind]) * (h.kind === 'bare' ? tilt : Math.sqrt(tilt)); } if (act.length) { sp /= act.length; hold /= act.length; } else sp = .3; if (act.length === 1 && !reaching) hold *= 1.5;
    if (this.N[1] > 0) sp *= 1 + this.N[1] * .5; else sp *= 1 + this.N[1] * .25;
    // 腳踩得到平的地方？
    const Hn = Math.hypot(this.N[0], this.N[2]) || 1, fl = this.floorUnder(this.bx, this.by, this.bz) ?? this.floorUnder(this.bx - this.N[0] / Hn * .3, this.by, this.bz - this.N[2] / Hn * .3); this.foot = this.foot0 = fl !== null && this.by - fl < C.eye + .08 && this.by - fl > .6; this.fl = fl;
    if (this.foot) { hold = 0; if (this.moving && iy < -.3) { this.standUp(); this.noGrab = .3; this.latch = true; return; } }
    void hold;
    this.pullK = lerp(this.pullK, reaching ? lerp(.66, .84, M.f) : lerp(1.22, 1.14, M.f), 1 - Math.exp(-14 * dt));
    const lift = M.phase === 'drop' ? .3 : lerp(lerp(1, C.heavy.speed * this.effort(dt, M), M.w), C.float.speed, M.f), v = sp * lift * this.pullK * (this.climbT < .12 ? 0 : 1), e = 1 - Math.exp(-dt / C.climbEase), cv = this.cv;
    cv[0] += (ix * v - cv[0]) * e; cv[1] += (iy * v * (iy < 0 ? C.downMul : 1) - cv[1]) * e; if (!this.moving && Math.hypot(cv[0], cv[1]) < .02) cv[0] = cv[1] = 0; // 起步慢慢加速，放開後慢慢停
    this.advance(cv[0] * dt, cv[1] * dt, dt); if (this.mode !== 'climb' || this.tr) return;
    if (!this.hug(dt)) { if ((this.lostT += dt) > .25) return this.letGo('miss', this.off(.4)); } else this.lostT = 0;
    this.sink(dt, M); this.stepHands(dt, M); this.settle(dt); this.slideAndLoose(dt, M); if (this.mode !== 'climb' || this.sl) return;
    if (H[0].on || H[1].on || H[0].reach || H[1].reach) this.lost = 0; else if ((this.lost += dt) > .45) return this.letGo('miss', this.off(.7));
    this.follow(dt);
  }
  follow(dt) { const s = 1 - Math.exp(-22 * dt); this.x = lerp(this.x, this.bx, s); this.y = lerp(this.y, this.by, s); this.z = lerp(this.z, this.bz, s); }
  // 和岩面保持距離，朝向慢慢轉過去。轉角、凹角、洞頂都靠這一個動作
  hug(dt) {
    const f = this.field(this.bx, this.by, this.bz, this.N); if (!f) return false; const lk = this.look(), away = clamp(1 + dot(lk, f.N) + Math.max(0, Math.abs(lk[1]) - .35) * .6, 0, 1); this.lean = lerp(this.lean, away * C.leanOff, 1 - Math.exp(-5 * dt)); const D = C.bodyOff + this.lean;
    if (f.d < D) { for (let it = 0; it < 3; it++) { const c = this.sp.contacts(this.bx, this.by, this.bz, D)[0]; if (!c || c.d > D - .002) break; const k = Math.min(D - c.d, (c.d < .35 ? 6 : 2.6) * dt); this.bx += c.nx * k; this.by += c.ny * k; this.bz += c.nz * k; } }
    else if (f.d > D + .01) { const k = Math.min(f.d - D, 2.6 * dt); this.bx -= f.n[0] * k; this.by -= f.n[1] * k; this.bz -= f.n[2] * k; }
    this.gap = f.d; const N = norm(mix(this.N, f.N, 1 - Math.exp(-9 * dt))); this.N = N; this.frame(N); return f.d < 1.6;
  }
  advance(du, dv, dt) {
    if (!du && !dv) { this.limT = 0; return; } const m = add([this.R[0] * du, this.R[1] * du, this.R[2] * du], this.U, dv); this.limH = -1;
    if (this.moving && this.tryTop(m)) return;
    // 手臂能撐到哪裡，身體就能走到哪裡
    for (const h of this.h) { if (!h.on) continue; const i = h.side < 0 ? 0 : 1, s = this.shoulder(i), d = [h.x - s[0], h.y - s[1], h.z - s[2]], L = len(d), long = lerp(C.armBody, C.float.arm, this.sim.mt.f); if (L > long && dot(d, m) < 0) { this.limH = i; } }
    if (this.limH >= 0) { this.limT += dt; return; } this.limT = 0; this.bx += m[0]; this.by += m[1]; this.bz += m[2];
  }
  // 往前進方向看：有沒有站得住的地方，有就翻上去、跨過去
  tryTop(m) {
    const L = len(m); if (L < 1e-6 || this.climbT < .3) return false; const N = this.N, hn = Math.hypot(N[0], N[2]), lk = this.look(), inn = hn > .25 ? [-N[0] / hn, 0, -N[2] / hn] : norm([lk[0], 0, lk[2]]), mh = Math.hypot(m[0], m[2]), up = m[1] / L;
    const T = []; if (up > .15 || N[1] > .5 && (m[0] * inn[0] + m[2] * inn[2]) / L > -.2) /* 正在往外、往下爬時，不會反而翻回上面 */ for (const k of [.32, .55, .8]) T.push([inn, k, .06]); if (mh / L > .5) { const s = [m[0] / mh, 0, m[2] / mh]; if (!this.foot) for (const k of [.45, .65]) T.push([s, k, .02]); }
    for (const [d, k, tol] of T) {
      const x = this.bx + d[0] * k, z = this.bz + d[2] * k, r = this.sp.ray(x, this.by + .42, z, 0, -1, 0, 1.9); if (!r || r.inside || r.n[1] < C.walkable) continue; const fy = r.y; if (this.foot && this.fl !== null && this.fl !== undefined && fy - this.fl < .55) continue; /* 只是腳邊的斜坡，不算翻上去 */ if (fy > this.by + tol || fy < this.by - 1.45) continue; if (up > .15 && d === inn && N[1] < .12 && fy < this.by - .5) continue;
      if (this.sp.ray(this.bx, this.by, this.bz, d[0], 0, d[2], k)) continue; // 中間隔著石頭
      if (!this.standFree(x, fy, z)) continue; return this.mantle(x, fy, z, r.n, r.r);
    } return false;
  }
  mantle(x, fy, z, n, rk) { this.spend(C.mantleCost); const rise = fy + C.eye - this.by; this.tr = { kind: 'mantle', t: 0, dur: clamp(.34 + rise * .2, .4, .72), x0: this.x, y0: this.y, z0: this.z, x1: x, y1: fy + C.eye, z1: z, fy, n, r: rk }; this.emit('mantle', { y: fy }); return true; }
  standUp() { // 腳已經搆到平的地方：放手就站好
    for (const h of this.h) { h.on = false; h.reach = null; } const f = this.fl, ok = f !== null && f !== undefined; if (!ok) return this.letGo(null, this.off(.4));
    this.tr = { kind: 'mantle', t: 0, dur: .18, x0: this.x, y0: this.y, z0: this.z, x1: this.bx, y1: f + C.eye, z1: this.bz, fy: f, quiet: true, n: [0, 1, 0] };
  }
  trans(dt, inp, M) {
    const r = this.tr; r.t += dt; const q = clamp(r.t / r.dur, 0, 1); for (let i = 0; i < 2; i++) { const h = this.h[i]; h.age += dt; if (h.reach) { h.reach.t += dt; if (h.reach.t >= h.reach.dur) this.close(i); } }
    const up = smooth(q / .72), fw = smooth((q - .3) / .7); this.y = lerp(r.y0, r.y1, up); this.x = lerp(r.x0, r.x1, fw); this.z = lerp(r.z0, r.z1, fw); if (q > .55) for (const h of this.h) { h.on = false; h.reach = null; } if (q < 1) return;
    this.gr = r.r; this.tr = null; this.mode = 'walk'; this.latch = true; this.foot = this.ground = true; this.vx = this.vy = this.vz = 0; this.rest = .1; this.x = r.x1; this.y = r.y1 + 1e-4; this.z = r.z1; this.gn = r.n; this.peak = this.y; for (const h of this.h) h.on = false; if (!r.quiet) this.emit('up', { y: r.fy });
  }
  settle(dt) { // 剛抓住時，身體往抓點下方落定
    if (this.moving || this.climbT > .9 || this.foot) return; const o = this.h.filter(h => h.on); if (!o.length) return; let a = 0, b = 0; for (const h of o) { const d = [h.x - this.bx, h.y - this.by, h.z - this.bz]; a += dot(d, this.U) / o.length; b += dot(d, this.R) / o.length; }
    const v = clamp((a - .24 - .2 * this.over) * 5, -1.6, .5) * dt, s = o.length === 2 ? clamp(b * 4, -1, 1) * dt : 0, m = add([this.U[0] * v, this.U[1] * v, this.U[2] * v], this.R, s); this.bx += m[0]; this.by += m[1]; this.bz += m[2];
  }
  sink(dt, M) { // 變輕時身體撐得比手高很多；重量一回來，就沉回手臂撐得住的位置
    if (M.f > .3) { this.risen = true; return; } if (!this.risen || this.foot) return; let top = -1e9; for (const h of this.h) if (h.on) top = Math.max(top, dot([h.x - this.bx, h.y - this.by, h.z - this.bz], this.U)); if (top < -1e8) return;
    const over = -top - C.pushDown; if (over <= 0) { this.risen = false; return; } const v = Math.min(over, (1.1 + 2 * over) * dt); this.bx -= this.U[0] * v; this.by -= this.U[1] * v; this.bz -= this.U[2] * v;
  }
  stepHands(dt, M) {
    const H = this.h, w = this.wish; if (H[0].reach || H[1].reach) return; const err = [0, 0], a = M.f > .3 ? C.float.lead : C.lead;
    for (let i = 0; i < 2; i++) { const h = H[i], p = this.want(i, 0, 0), d = [p[0] - h.x, p[1] - h.y, p[2] - h.z]; err[i] = h.on ? dot(d, this.R) * w[0] + dot(d, this.U) * w[1] : 9; }
    for (let i = 0; i < 2; i++) if (!H[i].on) { if (H[i].wait > 0) { H[i].wait -= dt; continue; } const p = this.want(i, w[0] * .3, .12 + w[1] * .3), g = this.pick(i, p, { rad: .8, max: 1.2 }) || this.bare(i, p) || this.bare(i, this.want(i, 0, -.25)); if (g) { this.send(i, g); return; } }
    if (!this.moving) { // 停下來時，把按在光滑岩面的手換到旁邊的抓點；轉過彎之後，離身體太遠的手也收回來
      for (let i = 0; i < 2; i++) { const h = H[i]; if (!h.on || h.age < .2) continue; const p = this.want(i, 0, .1); if (h.kind === 'bare') { const g = this.pick(i, p, { rad: .62, max: .7 }); if (g) { this.send(i, g); return; } } const s = this.shoulder(i), e = [p[0] - h.x, p[1] - h.y, p[2] - h.z]; if (Math.hypot(h.x - s[0], h.y - s[1], h.z - s[2]) > C.armMax + .06 || this.over > .5 && h.kind === 'bare' && Math.hypot(dot(e, this.U), dot(e, this.R)) > .3) { const g = this.pick(i, p) || this.bare(i, p); if (g) { this.send(i, g); return; } } } return;
    }
    const far = (i, g) => g && Math.hypot(g.x - H[i].x, g.y - H[i].y, g.z - H[i].z) > .14 ? g : null;
    if (this.limT > .12 && this.limH >= 0 && H[this.limH].on) { const j = this.limH, p = this.want(j, w[0] * a * .8, w[1] * a * .8), g = far(j, this.pick(j, p, { max: .9 })) || far(j, this.bare(j, p)) || far(j, this.bare(j, this.want(j, w[0] * .15, w[1] * .15))); if (g) { this.limT = 0; this.send(j, g); return; } if (this.limT > .6) { H[j].on = false; H[j].wait = 0; this.limT = 0; return; } }
    const i = err[0] > err[1] ? 0 : 1; if (!H[i].on || H[1 - i].age < .05) return;
    for (const j of [i, 1 - i]) { if (err[j] < C.stepAt) continue; const g = this.pick(j, this.want(j, w[0] * a, w[1] * a), { wish: w, rad: M.f > .3 ? .9 : .62, max: M.f > .3 ? 1.2 : .62 }); if (g) { this.send(j, g); return; } }
    if (err[i] > C.stepAt * 1.2) { const g = this.bare(i, this.want(i, w[0] * a, w[1] * a)) || this.bare(i, this.want(i, w[0] * .15, w[1] * .15)); if (g) this.send(i, g); }
  }
  slideAndLoose(dt, M) {
    const H = this.h; for (let i = 0; i < 2; i++) {
      const h = H[i]; if (!h.on) continue; const still = M.pinned && !this.moving, w = M.w;
      if (h.kind === 'wet' && (!still || w > 0)) { const s = C.wetSlide * (still ? C.heavy.wet * w : lerp(1, C.heavy.wet, w)) * dt; h.x -= h.u[0] * s; h.y -= h.u[1] * s; h.z -= h.u[2] * s; h.slid += s; this.rub = Math.max(this.rub, s / dt); if (!this.moving) this.by -= s * .5; if (h.slid > C.wetLimit) { if (M.pinned) H[1 - i].slid = Math.min(H[1 - i].slid, C.wetLimit * .35); if (this.lose(i, 'wet')) return; } }
      else if (h.kind === 'loose') {
        let L = this.loose.get(h.hold); if (!L) { this.loose.set(h.hold, L = { t: 0, n: 0, cool: 0, gone: false, held: false }); this.emit('creak', { x: h.x, y: h.y, z: h.z }); }
        if (!L.held && !L.gone) { L.held = true; L.t += (still ? C.heavy.loose * w : lerp(1, C.heavy.loose, w)) * dt / C.looseTime; L.cool = .8; } if (!L.gone && L.n < 3 && L.t >= C.crack[L.n]) this.emit('crack', { k: L.n++, i, x: h.x, y: h.y, z: h.z, n: h.n }); if (L.t >= 1 && !L.gone) { L.gone = true; L.t = 1; L.cool = 2.2; this.emit('crumble', { x: h.x, y: h.y, z: h.z }); } if (L.gone && this.lose(i, 'loose')) return;
      }
    }
  }
  lose(i, cause) { // 一隻手脫落。另一隻手還抓著就撐得住，不然就掉下去
    const h = this.h[i], o = this.h[1 - i]; h.on = false; h.reach = null; h.wait = .22; this.spend(C.slipCost); this.sagV += C.weight.lose; this.swayV += -h.side * 1.6; this.emit('lose', { i, cause });
    if (!o.on || (o.kind === 'loose' && this.loose.get(o.hold)?.gone)) { if (this.sim.mt.pinned && this.stam > 0) { this.stam = Math.min(this.max, this.stam + C.slipCost); this.slip(i, cause); return true; } this.letGo(cause, this.off(.7)); return true; } return false;
  }

  /* ---------- 大震動 ---------- */
  boost(dt, ix, iy, M) { // 最高點：按一下方向鍵，就把自己拉過去一大段
    const key = Math.hypot(ix, iy) > .1, light = M.f > .45 && M.back < .35, tap = key && !this.keyWas; this.keyWas = key; this.surge = light ? Math.max(0, this.surge - dt) : 0;
    if (light && key) { if (tap || !this.lightOn) { this.surge = C.float.tap; this.emit('surge', { up: iy }); } this.surgeD[0] = ix; this.surgeD[1] = iy; } this.lightOn = light; return !key && this.surge > 0 ? this.surgeD : [ix, iy];
  }
  effort(dt, M) { if (!this.sim.opt.move || M.w < .05) { this.effT = 0; return 1; } this.effT += dt; return 1 - Math.cos(this.effT * Math.PI * 2 / .62); }
  slip(i, cause) {
    const H = this.h, h = H[i], o = H[1 - i], P = C.slip, firm = o.on && (o.kind === 'solid' || o.kind === 'edge'), low = o.on ? .36 - dot([o.x - this.bx, o.y - this.by, o.z - this.bz], this.U) : 0, keep = firm && low > .4, D = clamp(keep ? low : .62, P.min, P.max); h.reach = null; h.on = false; h.wait = 0; o.reach = null;
    this.stam = Math.max(Math.min(this.stam, P.keep), this.stam - P.cost); this.rest = 0; this.moving = false; this.cv = [0, 0]; this.limT = 0; this.sl = { t: 0, T: .24 + D * .3, D, done: 0, keep, i, cause }; this.sim.stats.slips = (this.sim.stats.slips || 0) + 1; this.swayV -= h.side * 1.4;
    this.emit('slide', { i, cause, keep, D, x: o.on ? o.x : this.bx, y: o.on ? o.y : this.by, z: o.on ? o.z : this.bz, n: this.N });
  }
  sliding(dt, M) {
    const s = this.sl, H = this.h, o = H[1 - s.i], q = Math.min(1, (s.t += dt) / s.T), w = s.D * q * q * (3 - 2 * q), d = w - s.done; s.done = w; this.foot = false; const fl = this.floorUnder(this.bx, this.by - d, this.bz), stop = fl !== null && this.by - d - fl < C.eye;
    if (!stop) { this.bx -= this.U[0] * d; this.by -= this.U[1] * d; this.bz -= this.U[2] * d; } this.hug(dt);
    if (!s.keep && o.on) { const g = this.surf([o.x - this.U[0] * d, o.y - this.U[1] * d, o.z - this.U[2] * d], this.N); o.kind = 'bare'; o.hold = null; if (g) { o.x = g.x; o.y = g.y; o.z = g.z; o.n = g.n; o.u = this.upOn(g.n); } } this.follow(dt); if (q < 1 && !stop) return;
    this.sl = null; this.daze = C.slip.daze; this.sagV += 1.4; let any = false; // 停住了：手馬上抓回搆得到的東西
    for (let i = 0; i < 2; i++) { const h = H[i]; if (i !== s.i && s.keep && h.on) { any = true; continue; } h.on = false; const p = this.want(i, 0, .08), g = this.pick(i, p, { rad: .9, max: 1.4 }) || this.bare(i, p); if (g) { this.moving = false; this.send(i, g, .11 + i * .04); any = true; } } if (!any) this.letGo(s.cause, this.off(.7));
  }
  // 往你看的方向蹬出去：看著岩面就是沿著岩面往上，轉頭看外面就是往外跳，可以跳到背後的岩柱
  leap(inp, M) {
    const lk = this.look(), N = this.N, R = this.R, away = dot(lk, N), hl = Math.hypot(lk[0], lk[2]) || 1, P = C.push; this.spend(C.jumpCost); for (const h of this.h) { h.on = false; h.reach = null; }
    let v; if (away > .3) { const k = C.awayPush; v = [lk[0] / hl * k, P * clamp(.78 + lk[1] * .4, .5, 1), lk[2] / hl * k]; } else { const su = clamp(dot(lk, R) * 1.35 + inp.mx * .55, -1, 1), sv = clamp(1 - Math.abs(su) * .16 + Math.min(0, lk[1] + .5) * 1.2, .25, 1); v = [R[0] * su * C.sidePush + N[0] * C.outPush, P * sv, R[2] * su * C.sidePush + N[2] * C.outPush]; }
    this.mode = 'air'; this.airT = 0; this.jumped = true; this.late = false; this.foot = this.ground = false; this.noGrab = away > .3 ? .4 : .26; this.cause = 'miss'; [this.vx, this.vy, this.vz] = v; this.peak = this.jumpY = this.y; this.jumpLift = M.phase; this.emit('jump', { from: 'wall', load: M.load, lift: M.phase });
  }
}
