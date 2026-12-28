// 聲音沒辦法用耳朵聽，改用數字量：每種聲音有沒有響、大瀑布在遮蔽處有沒有變悶。node tests/hear.mjs
import { open } from './lib.mjs'; const { b, p } = await open({ w: 320, h: 180, q: '?fixed&q=low' + (process.argv[2] ? '&' + process.argv[2] : '') });
const r = await p.evaluate(async () => {
  const S = gb.snd, s = gb.sim, nap = q => new Promise(ok => setTimeout(ok, q)); S.start(); S.setVol(.8); await nap(400); const A = S.A, an = A.createAnalyser(); an.fftSize = 8192; an.smoothingTimeConstant = 0; S.master.connect(an); const T = new Float32Array(8192), F = new Float32Array(4096);
  const lv = () => { an.getFloatTimeDomainData(T); let e = 0, pk = 0; for (const v of T) { e += v * v; pk = Math.max(pk, Math.abs(v)); } an.getFloatFrequencyData(F); let a = 0, c = 0, hi = 0; for (let i = 1; i < F.length; i++) { const P = Math.pow(10, F[i] / 10), f = i * A.sampleRate / 8192; a += P; c += P * f; if (f > 1500) hi += P; } return { db: 10 * Math.log10(e / T.length + 1e-12), pk, cen: c / a, hi: 10 * Math.log10(hi / a + 1e-9) }; };
  const put = (x, y, z) => { s.reset(5); s.mt.schedule = () => { }; const m = s.me; m.x = x; m.y = y + 1.6; m.z = z; m.lastSafe = { x, y, z }; }; const I = { mx: 0, my: 0, yaw: Math.PI, pitch: 0, grip: false, jump: false };
  // 即時播放：一邊走模擬一邊聽
  const run = async (sec, f) => { const t0 = performance.now(); let done = 0; while (performance.now() - t0 < sec * 1000) { const want = (performance.now() - t0) / 1000 * 60 | 0; while (done < want) { gb.steps(2, () => I); gb.events(); done++; } gb.frame(1 / 60, 1, I); f?.((performance.now() - t0) / 1000); await nap(8); } };
  const avg = L => { const n = L.length || 1; return { db: +(L.reduce((a, q) => a + q.db, 0) / n).toFixed(1), pk: +Math.max(...L.map(q => q.pk)).toFixed(2), cen: Math.round(L.reduce((a, q) => a + q.cen, 0) / n), hi: +(L.reduce((a, q) => a + q.hi, 0) / n).toFixed(1) }; };
  const out = { state: A.state, rate: A.sampleRate };
  for (const [k, x, y, z] of [['瀑布旁邊，沒有遮蔽', -1.5, 30, 1.5], ['岩簷底下', 4.5, 30, .6], ['水簾後的洞裡', 4.6, 38.6, -3.6]]) { put(x, y, z); s.mt.start('fall'); while (s.mt.ev.t < 15) gb.steps(4, () => I); gb.events(); gb.frame(1 / 60, 1, I); const L = []; await run(3.2, t => t > 1.6 && L.push(lv())); out[k] = { ...avg(L), 高度: +(s.me.y - 1.6).toFixed(1), 遮蔽: +gb.view.roar.cover.toFixed(2) }; }
  put(-3.5, 0, 8); { const L = []; await run(2.4, t => t > 1.2 && L.push(lv())); out['安靜時的風'] = avg(L); }
  for (const ev of (new URLSearchParams(location.search).has('all') ? ['shiver', 'heave'] : new URLSearchParams(location.search).has('shiver') ? ['shiver'] : [])) { put(-6, 8, 1.5); s.mt.start(ev); const seg = {}, T1 = ev === 'heave' ? 17 : 6; await run(T1, () => { const t = s.mt.ev?.t; if (t === undefined) return; const k = ev === 'heave' ? t < 1.2 ? 'a 剛開始' : t < 4.3 ? 'b 風停、安靜' : t < 8.7 ? 'c 低鳴' : t < 9.6 ? 'd 吸氣' : s.mt.phase === 'lift' ? 'e 抬起' : s.mt.phase === 'catch' ? 'g 落定' : 'f 其他' : t < 3.6 ? 'a 預告' : 'b 顫動'; (seg[k] = seg[k] || []).push(lv()); }); for (const k of Object.keys(seg).sort()) out[(ev === 'heave' ? '大震動 ' : '小顫動 ') + k.slice(2)] = avg(seg[k]); }
  return out;
});
for (const k in r) console.log(k.padEnd(14, '　'), JSON.stringify(r[k])); await b.close();
