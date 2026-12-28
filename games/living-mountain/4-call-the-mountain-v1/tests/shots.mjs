// 擺好幾個場面拍照。node tests/shots.mjs 輸出.png [名稱...]
import { open, sheet } from './lib.mjs';
const out = process.argv[2], only = process.argv.slice(3), W = 800, H = 450, { b, p } = await open({ w: W, h: H, q: '?fixed&hud' }), f = [];
const S = {
  start: () => { gb.steps(20); },
  cliff: () => { Object.assign(gb.sim.me, { x: 0, z: 40 }); gb.inp.pitch = .1; gb.steps(30); gb.inp.rise = true; gb.steps(80); },
  launch: () => { Object.assign(gb.sim.me, { x: 0, z: 37 }); gb.steps(30); gb.inp.rise = true; gb.steps(95); gb.inp.rise = false; gb.inp.my = 1; gb.steps(70); gb.inp.pitch = -.7; },
  wave: () => { Object.assign(gb.sim.me, { x: 0, z: 29 }); gb.inp.yaw = 1.2; gb.inp.pitch = -.1; gb.steps(30); gb.inp.call = true; gb.steps(95); gb.inp.call = false; gb.steps(26); },
  burst: () => { Object.assign(gb.sim.me, { x: 0, z: 46 }); gb.inp.pitch = -.05; gb.steps(30); gb.inp.call = true; gb.steps(95); gb.inp.call = false; for (let i = 0; i < 200; i++) { gb.steps(1); if (gb.sim.events.some(e => e.type === 'burst')) break; } gb.events(); for (let i = 0; i < 9; i++) { gb.steps(4); gb.fx.update(.033, 1.4); } },
  black: () => { Object.assign(gb.sim.me, { x: 3, z: 13.4 }); gb.inp.pitch = -.12; gb.steps(30); },
  arena: () => { Object.assign(gb.sim.me, { x: 0, z: 1 }); gb.steps(260); },
  rear: () => { Object.assign(gb.sim.me, { x: 0, z: -14 }); gb.steps(10); gb.sim.demon.set('rear'); gb.sim.demon.sink = 0; gb.inp.pitch = .12; gb.steps(100); },
  roam: () => { Object.assign(gb.sim.me, { x: 0, z: -17 }); gb.steps(10); gb.sim.demon.sink = 0; gb.sim.demon.set('roam'); gb.sim.demon.next = 9; gb.inp.pitch = .12; gb.steps(60); },
  spout: () => { Object.assign(gb.sim.me, { x: 0, z: -14 }); gb.steps(10); gb.sim.demon.sink = 0; gb.sim.demon.set('spout'); gb.inp.pitch = .3; gb.steps(100); },
  call: () => { Object.assign(gb.sim.me, { x: 0, z: 46 }); gb.steps(30); gb.inp.call = true; gb.steps(90); },
  hit: () => { Object.assign(gb.sim.me, { x: 0, z: 46 }); gb.steps(30); gb.inp.call = true; gb.steps(90); gb.inp.call = false; gb.steps(4); gb.inp.pitch = -.3; for (let i = 0; i < 5; i++) gb.view.render(.03, 1, 0, -.3); },
  thrown: () => { Object.assign(gb.sim.me, { x: 0, z: -14 }); gb.sim.land.wet.fade(0); gb.steps(10); const D = gb.sim.demon; D.sink = 0; D.set('roam'); D.poise = 1; gb.inp.call = true; gb.steps(95); gb.inp.call = false; gb.steps(100); gb.inp.pitch = .2; },
  slam: () => { Object.assign(gb.sim.me, { x: 0, z: -12 }); gb.steps(10); gb.sim.demon.set('rear'); gb.steps(150); gb.events(); gb.steps(12); gb.fx.update(.1, 1.4); },
  down: () => { Object.assign(gb.sim.me, { x: 1.5, z: -20.5 }); gb.sim.land.wet.fade(0); gb.steps(5); const D = gb.sim.demon; D.set('down'); D.sink = 0; gb.inp.pitch = .05; gb.steps(80); },
  pull: () => { Object.assign(gb.sim.me, { x: 0, z: -25.6 }); gb.sim.land.wet.fade(0); gb.steps(5); const D = gb.sim.demon; D.set('down'); D.sink = 0; gb.inp.pitch = -.15; gb.steps(50); gb.inp.act = true; gb.steps(70); },
  smash: () => { Object.assign(gb.sim.me, { x: 0, z: -8, y: 34, ground: false, vy: 0 }); Object.assign(gb.sim.demon, { x: 9, z: -30 }); gb.inp.pitch = -.7; gb.steps(4); gb.inp.call = true; for (let i = 0; i < 200; i++) { gb.steps(1); if (gb.sim.events.some(e => e.type === 'smash')) break; } gb.events(); gb.inp.pitch = -.25; for (let i = 0; i < 8; i++) { gb.steps(4); gb.fx.update(.033, 1.4); } },
  lift: () => { const D = gb.sim.demon; D.set('gone'); D.roots = 0; gb.sim.healed(); Object.assign(gb.sim.me, { x: 0, z: -24 }); gb.steps(480); gb.inp.yaw = 2.6; gb.inp.pitch = -.25; gb.steps(820); },
  top: () => { const D = gb.sim.demon; D.set('gone'); D.roots = 0; gb.sim.healed(); Object.assign(gb.sim.me, { x: 0, z: -53, y: 60 }); gb.steps(400); gb.inp.pitch = -.12; gb.steps(30); },
  home: () => { const D = gb.sim.demon; D.set('gone'); D.roots = 0; gb.sim.healed(); Object.assign(gb.sim.me, { x: 0, z: -57, y: 60 }); gb.steps(400); gb.inp.act = true; gb.inp.pitch = -.15; gb.steps(500); } };
for (const [n, fn] of Object.entries(S)) { if (only.length && !only.includes(n)) continue; await p.evaluate(() => { gb.restart(); Object.assign(gb.inp, { mx: 0, my: 0, yaw: 0, pitch: -.05, call: false, rise: false, act: false, jump: false }); gb.view.k.tr = 0; }); await p.evaluate(`(${fn})()`); await p.evaluate(() => { gb.events(); gb.view.k.tr = 0; for (let i = 0; i < 14; i++) gb.view.render(.03, 1, gb.inp.yaw, gb.inp.pitch); gb.fx.update(.05, 1.4); gb.frame(.016, 1); gb.view.k.tr = 0; gb.frame(.016, 1); gb.hud(.016); }); const o = `/tmp/s_${process.pid}_${n}.png`; await p.screenshot({ path: o }); f.push(o); console.log(n); }
console.log(JSON.stringify(await p.evaluate(() => ({ calls: gb.view.r.info.render.calls, tris: gb.view.r.info.render.triangles })))); await sheet(f, out, 2, 800); await b.close();
