// 大震動傳到身體的感覺：越拉越緊、撞擊那一頓、鏡頭怎麼跟著沉。只給畫面用，不影響判定。
import { CFG, clamp, lerp, smooth } from '../config.js';
import { SW } from './sweep.js';
const hitEnv = s => s < 0 ? 0 : s < .055 ? smooth(s / .055) : Math.exp(-(s - .055) * 5.2) * Math.cos((s - .055) * 8.5);
export class Feel {
  constructor() { this.on = { hit: true, hand: true, move: true, light: true }; this.shake = 1; this.hv = [0, 0, 0]; this.hx = [0, 0, 0]; this.live = 0; this.jt = 9; this.ja = 0; this.side = 1; this.seg = -1; this.camR = 0; this.legK = 1; this.pull = 0; this.s = 9; this.a = 0; this.knock = 0; this.camY = 0; this.camP = 0; this.t = 0; this.run = 0; this.sw = 0; this.ru = 0; this.wt = 9; this.wy = 0; this.kn = [[], []]; }
  slam(a) { this.s = 0; this.a = a; }
  // 撞擊由下往上傳：y 是玩家的高度。front 是現在傳到多高
  wave(y) { this.wt = 0; this.wy = y - CFG.wave.from; }
  get front() { return this.wt < 1 ? this.wy + this.wt * CFG.wave.speed : 1e4; }
  update(dt, M, me, k) {
    this.t += dt; this.s += dt; this.wt += dt; const ph = M.phase, q = M.q || 0, ez = r => 1 - Math.exp(-r * dt);
    // 往上頂：一開始就重，然後一路越來越緊，到最高點才突然放開
    const goal = M.pull ? (.2 + .8 * Math.pow(M.pull, 1.25)) * smooth(M.pull * 8) : 0; this.pull = lerp(this.pull, goal, ez(goal < this.pull ? 26 : 12));
    const e = this.s < 1.6 ? hitEnv(this.s) * this.a : 0; this.knock = this.on.hit ? e : 0;
    this.head(dt, M, me, k);
    // 光影
    const L = this.on.light ? 1 : 0; this.sw = lerp(this.sw, ph && ph !== 'shiver' && ph !== 'lull' && ph !== 'catch' ? (ph === 'drop' ? .7 : 1) : (M.brace || 0) * .7, ez(ph === 'catch' ? 3.5 : 8));
    this.ru = lerp(this.ru, M.pull ? .4 + .6 * q : ph === 'catch' || this.wt < .4 ? 1 : ph === 'top' ? .12 : 0, ez(ph === 'catch' || this.wt < .4 ? 40 : ph === 'lift' ? 9 : 5)); this.run += dt * (ph === 'lift' ? 5 + 11 * q : ph === 'catch' ? -14 : 2.5);
    SW.swA.value = this.sw * L; SW.swO.value = (M.sky || 0) * 6; SW.ruA.value = this.ru * L; SW.ruP.value = this.run; SW.wv.value = this.front; // 光從腳下往上掃，還沒傳到的地方是暗的
  }
  // 頭的晃動：點頭、歪頭、上下，三條一樣的彈簧，都由身體實際受的力推動，所以和山完全同步，動完一定回正。不會左右轉動準心
  head(dt, M, me, k) {
    const H = CFG.head, ph = M.phase, ev = M.ev, on = ph ? ph !== 'shiver' : ev?.type === 'heave' && ev.t >= ev.run && ev.t < ev.run + 1.5, w = Math.PI * 2 * H.hz, g = me.feltT > 0 ? me.felt / me.feltT : 0, top = me.feltMax; me.felt = me.feltT = 0; me.feltMax = 0;
    this.live = lerp(this.live, on ? 1 : 0, 1 - Math.exp(-(on ? 20 : 3) * dt)); const d = on ? g > 0 ? g * .68 : g : 0; /* 變重時脖子會出力撐著，所以點得比變輕時抬得少 */
    // 往哪邊歪：只有一隻手撐著就往那隻手的反邊垂；不然每一波換一邊
    if (on && M.seg !== this.seg) { this.seg = M.seg; this.side = M.seg % 2 ? -1 : 1; } const h = me.h, one = me.mode === 'climb' && h[0].on !== h[1].on ? (h[0].on ? 1 : -1) : 0; if (one && ph === 'drop') this.side = one;
    // 撞擊（還有緊接著的站穩）：脖子 adapt 秒內就撐住，所以只有力道突然變大的那一瞬間甩得大，山持續推著的時候頭已經回來了；甩到最低點之後阻力變大，很快停住
    if (on && M.pinned && top > 2.1 && this.jt > .45) this.hitT = 0; this.hitT = (this.hitT ?? 9) + dt; const hit = d > 0 && ph !== 'lift' && ph !== 'top', fade = this.hitT < .9 && this.hitT > .12 && ph !== 'drop' ? H.stop : H.fade;
    this.ad = hit ? lerp(this.ad || 0, d, 1 - Math.exp(-dt / H.adapt)) : 0; const f = hit ? Math.max(0, d - .9 * this.ad) * H.hit * (me.mode === 'climb' ? 1.3 : 1) : d, F = [-H.nod * f, H.tilt * this.side * Math.max(-.6, f), -H.bob * f], n = Math.max(1, Math.ceil(dt * 120)), e = dt / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { this.hv[j] += ((F[j] - this.hx[j]) * w * w - this.hv[j] * 2 * fade) * e; this.hx[j] += this.hv[j] * e; }
    // 撞擊後的餘震：又慢又沉地晃幾下，0.6 秒內停。力道是剩下時間的三次方，所以一開始大、很快變小
    this.jt += dt; if (on && this.on.hit && top > (M.pinned ? 2.1 : 4) && this.jt > .45) { this.jt = 0; this.ja = clamp((top - 1.2) / 2.2, .3, 1); this.kn = [-1, this.side].map(s => { const a = Array.from({ length: 9 }, (_, i) => s * (i % 2 ? 1 : -1) * (.85 + Math.random() * .15)); a[0] = -a[1]; return a; }); }
    const Q = CFG.after, q = this.jt < Q.T ? this.ja * ((1 - this.jt / Q.T) / (1 - .25 / Q.hz / Q.T)) ** 3 : 0, wob = (j, f) => { const u = this.jt * 2 * f + .5, i = Math.floor(u), a = this.kn[j]; return q ? q * lerp(a[i], a[i + 1], smooth(u - i)) : 0; }, t = this.t, r = this.pull * H.rise * .5, K = k * this.shake, D = Math.PI / 180;
    this.camP = K * D * (this.hx[0] + Q.nod * wob(0, Q.hz) + r * (Math.sin(t * 61) + Math.sin(t * 97 + 1))); this.camR = K * D * (this.hx[1] + Q.tilt * wob(1, Q.hz * .85) + r * .7 * (Math.sin(t * 53 + 2) + Math.sin(t * 83))); this.camY = K * this.hx[2];
    this.legK = k ? lerp(1, this.shake, this.live) : .35; // 身體起伏也跟著滑桿，平常不變
  }
}
