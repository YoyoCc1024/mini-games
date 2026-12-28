// 大震動傳到身體的感覺：越拉越緊、撞擊那一頓、鏡頭怎麼跟著沉。只給畫面用，不影響判定。
import { clamp, lerp, smooth } from '../config.js';
import { SW } from './sweep.js';
const hitEnv = s => s < 0 ? 0 : s < .055 ? smooth(s / .055) : Math.exp(-(s - .055) * 5.2) * Math.cos((s - .055) * 8.5);
export class Feel {
  constructor() { this.on = { hit: true, hand: true, move: true, light: true, cam: true }; this.pull = 0; this.s = 9; this.a = 0; this.knock = 0; this.camY = 0; this.camP = 0; this.y = 0; this.p = 0; this.t = 0; this.run = 0; this.sw = 0; this.ru = 0; }
  slam(a) { this.s = 0; this.a = a; }
  update(dt, M, me, k) {
    this.t += dt; this.s += dt; const ph = M.phase, q = M.q || 0, climb = me.mode === 'climb' ? 1 : .55, ez = r => 1 - Math.exp(-r * dt);
    // 往上頂：一開始就重，然後一路越來越緊，到最高點才突然放開
    const goal = M.pull ? (.2 + .8 * Math.pow(M.pull, 1.25)) * smooth(M.pull * 8) : 0; this.pull = lerp(this.pull, goal, ez(goal < this.pull ? 26 : 12));
    const e = this.s < 1.6 ? hitEnv(this.s) * this.a : 0; this.knock = this.on.hit ? e : 0;
    // 鏡頭：變重時慢慢被往下拉、微微發顫；最高點浮起來；往下掉時人被留在上面一點；撞上那一下往下一沉，半秒內自己回來
    const ty = M.pull ? -.075 * this.pull : ph === 'top' || ph === 'lift' ? .045 * (M.f || 0) : ph === 'drop' ? .05 + .035 * q : 0, tp = ph === 'lift' ? -.012 * this.pull : ph === 'drop' ? .02 * q : 0;
    this.y = lerp(this.y, ty, ez(ph === 'catch' ? 30 : 9)); this.p = lerp(this.p, tp, ez(ph === 'catch' ? 30 : 7)); const j = this.pull * this.pull * .0022, c = this.on.cam ? k * climb : 0;
    this.camY = c * (this.y - e * .125 + j * (Math.sin(this.t * 61) + Math.sin(this.t * 97 + 1))); this.camP = c * (this.p - e * .05);
    // 光影
    const L = this.on.light ? 1 : 0; this.sw = lerp(this.sw, ph && ph !== 'shiver' && ph !== 'lull' && ph !== 'catch' ? (ph === 'drop' ? .7 : 1) : (M.brace || 0) * .7, ez(ph === 'catch' ? 3.5 : 8));
    this.ru = lerp(this.ru, M.pull ? .4 + .6 * q : ph === 'catch' ? 1 : ph === 'top' ? .12 : 0, ez(ph === 'catch' ? 40 : ph === 'lift' ? 9 : 5)); this.run += dt * (ph === 'lift' ? 5 + 11 * q : ph === 'catch' ? -14 : 2.5);
    SW.swA.value = this.sw * L; SW.swO.value = (M.sky || 0) * 6; SW.ruA.value = this.ru * L; SW.ruP.value = this.run;
  }
}
