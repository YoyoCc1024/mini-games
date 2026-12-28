// 檢查地圖：有沒有抓點放不上去、石門多高、整體多陡。用法：node tests/map.mjs
import { buildTrial } from '../js/map.js';
const m = buildTrial(), k = {}, sp = m.space; for (const h of m.holds) k[h.kind] = (k[h.kind] || 0) + 1;
console.log(`石頭 ${m.rocks.length}，抓點`, k, `手排 ${m.raw.length}，移到旁邊才放得上 ${m.moved.length}，放不上 ${m.dropped.length}，石門高 ${m.gate.y.toFixed(1)}`);
// 整體陡度＝高度差 ÷ 往裡的距離。每隔半公尺取一條縱線，山腳是離地 1.5 公尺處最外面的岩面。「頂」取哪裡會影響答案，所以兩種都印
const slope = pick => {
  const out = []; for (let x = -12; x <= 12; x += .5) {
    const foot = sp.ray(x, 1.5, 24, 0, 0, -1, 60); if (!foot) continue; let hi = -99; const zs = []; for (let z = 14; z > -16; z -= .1) { const y = sp.ray(x, 40, z, 0, -1, 0, 60)?.y ?? -99; zs.push([z, y]); hi = Math.max(hi, y); }
    const e = zs.find(q => q[1] >= pick(hi)), run = foot.z - e[0]; if (run > 1) out.push((e[1] - 1.5) / run);
  }
  out.sort((a, b) => a - b); return `平均 ${(out.reduce((a, b) => a + b, 0) / out.length).toFixed(2)}（${out[0].toFixed(2)}～${out.at(-1).toFixed(2)}）`;
};
console.log('整體陡度，量到八成高：', slope(hi => hi * .8)); console.log('整體陡度，量到最頂的邊緣：', slope(hi => hi - 1));
if (m.dropped.length) process.exit(1);
