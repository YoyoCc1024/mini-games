// Oblique 2.5D view (DESIGN 5.3): projection, cached terrain (redrawn only when cells
// change), row-sorted trees / houses / people / fire, night mask with light cut-outs,
// warm glows, overlays (paths, warnings, red ignition chains + labels, seal flash).
import { W, H, N, T, FS, CFG, LABEL, DX, DY } from '../sim/index.js';
import { buildAtlas, PAL, icon } from './sprites.js';

export const SCARF = ['#E8C27A', '#E88AA8', '#A6D46E', '#B79AF0'];
export const HIKER = '#7CF7C8'; // hikers' signal colour: never the fire's red/orange (should-fix 5, V2)
const hash = c => ((c * 2654435761) >>> 0) % 997;
const lerp = (a, b, t) => a + (b - a) * t;
const cheb = (a, b) => Math.max(Math.abs((a % W) - (b % W)), Math.abs(((a / W) | 0) - ((b / W) | 0)));

export function createView(canvas, G) {
  const ctx = canvas.getContext('2d');
  const V = {
    canvas, ctx, dpr: 1, w: 0, h: 0, cw: 30, rh: 23, eh: 10, ox: 0, oy: 0, top: 64, bot: 104, atlas: null,
    terrain: document.createElement('canvas'), mask: document.createElement('canvas'), keys: new Int32Array(N).fill(-1), dirty: true, lastTerrain: 0,
    chains: [], seals: [], markers: [], falls: [], helis: [], flares: [], ripples: [], slide: 0, dawn: 0, storm: 0, mfd: new Uint8Array(N), q: G.quality || 0,
    curSeg: -1, hsig: [],
  };
  // ---------------------------------------------------------------- layout
  V.resize = () => {
    const q = G.quality || 0;
    V.dpr = Math.min(window.devicePixelRatio || 1, [2, 1.5, 1, 1][q] || 1);
    V.w = window.innerWidth; V.h = window.innerHeight;
    canvas.width = Math.round(V.w * V.dpr); canvas.height = Math.round(V.h * V.dpr);
    const cs = getComputedStyle(document.documentElement);
    const st = parseFloat(cs.getPropertyValue('--sat')) || 0, sb = parseFloat(cs.getPropertyValue('--sab')) || 0;
    V.top = 64 + st; V.bot = 104 + sb;
    const avail = V.h - V.top - V.bot - 10;
    V.cw = Math.min(V.w / W, avail / (H * 0.78 + 1.6), 64);
    V.rh = V.cw * 0.78; V.eh = V.cw * 0.35 * 0.5; // elevation step (0..4 -> 0..2 cell heights * .35)
    V.ox = (V.w - W * V.cw) / 2;
    const mapH = H * V.rh + 4 * V.eh;
    V.oy = V.top + Math.max(V.cw * 1.2, (avail - mapH) / 2 + V.cw * 0.9);
    V.atlas = buildAtlas(V.cw, V.dpr);
    V.terrain.width = canvas.width; V.terrain.height = canvas.height;
    const mq = q >= 3 ? 4 : 2;
    V.mask.width = Math.ceil(canvas.width / mq); V.mask.height = Math.ceil(canvas.height / mq); V.maskQ = mq;
    V.keys.fill(-1); V.dirty = true;
  };
  // cell geometry (CSS px)
  const elevOf = (g, c) => g.elev[c] * V.eh;
  V.cx = c => V.ox + ((c % W) + 0.5) * V.cw;
  V.cyTop = (g, c) => V.oy + ((c / W) | 0) * V.rh - elevOf(g, c) + V.slide;
  V.cy = (g, c) => V.cyTop(g, c) + V.rh * 0.5;
  // screen -> cell (topmost face hit, front rows first)
  V.cellAt = (px, py) => {
    const g = G.world && G.world.g; if (!g) return -1;
    const x = Math.floor((px - V.ox) / V.cw); if (x < 0 || x >= W) return -1;
    for (let y = H - 1; y >= 0; y--) { const c = y * W + x, t = V.cyTop(g, c); if (py >= t && py < t + V.rh) return c; }
    // above/below the map: nearest row
    const y = Math.round((py - V.oy - V.rh / 2) / V.rh);
    return y >= 0 && y < H ? y * W + x : -1;
  };
  V.cellXY = (px, py) => { // fractional cell coords for path sampling
    const c = V.cellAt(px, py); if (c < 0) return null; return [c % W, (c / W) | 0];
  };

  // ---------------------------------------------------------------- terrain cache
  const TOP = {
    [T.GRASS]: '#647845', [T.BRUSH]: '#58703f', [T.PINE]: '#36574a', [T.BROAD]: '#3d6452', [T.ROCK]: '#6a7080', [T.WATER]: '#2a6587', [T.RIVER]: '#235a7a',
    [T.DIRT]: '#b8925a', [T.BLACK]: '#2A2420', [T.HOUSE]: '#625240', [T.BRIDGE]: '#7a5a3a', [T.LOGB]: '#6a4a2c', [T.ROAD]: '#83705a', [T.SAND]: '#b49d6c', [T.WELL]: '#647845', [T.SHED]: '#647845',
  };
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b = Math.round((n & 255) * k); return `rgb(${r},${g},${b})`; };
  function cellKey(g, c) { const wb = Math.min(3, Math.floor(Math.max(0, g.wet[c] - g.wetBase[c]) * 4)); return g.type[c] | (g.cut[c] << 4) | (wb << 5) | ((g.fs[c] === FS.EMBER ? 1 : 0) << 7) | (g.elev[c] << 8); }
  // B1–B3: paper tiles with a front side (>= 5 px card thickness + 0.35 cw per height step,
  // 35% darker, 2 px cast shadow below), 1 px dark seams, a cold moonlight edge on the top and
  // left of every top face (A2), tree shadows falling on the cell behind (B2)
  const isTree = t => t === T.PINE || t === T.BROAD;
  function drawTerrain(world) {
    const g = world.g, x = V.terrain.getContext('2d'), d = V.dpr, cw = V.cw, rh = V.rh, th = Math.max(5, cw * 0.14);
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, V.terrain.width, V.terrain.height); x.setTransform(d, 0, 0, d, 0, 0);
    const drops = [];
    for (let y = 0; y < H; y++) for (let xx = 0; xx < W; xx++) {
      const c = y * W + xx, t = g.type[c], px = V.ox + xx * cw, py = V.oy + y * rh - elevOf(g, c);
      const fe = y < H - 1 ? g.elev[c + W] : -1, steps = y < H - 1 ? g.elev[c] - fe : g.elev[c] + 1;
      const drop = steps > 0 ? th + (steps - (y === H - 1 ? 1 : 0)) * V.eh * 2 * 0.5 + (y === H - 1 ? 0 : 0) : 0;
      const col = TOP[t] || '#333333';
      if (drop > 0) {
        x.fillStyle = shade(t === T.WATER || t === T.RIVER ? '#4a5466' : col, 0.65); x.fillRect(px, py + rh, cw + 0.5, drop + 0.5);
        if (steps >= 2) { x.fillStyle = 'rgba(0,0,0,.22)'; for (let i = 0; i < 3; i++) x.fillRect(px + cw * (0.15 + i * 0.3) + (hash(c) % 3), py + rh + 2, 1.5, drop - 3); } // cliff striations
        drops.push([px, py + rh + drop, cw]);
      }
      x.fillStyle = col; x.fillRect(px, py, cw + 0.5, rh + 0.5);
      x.fillStyle = `rgba(255,240,200,${0.03 * g.elev[c]})`; x.fillRect(px, py, cw + 0.5, rh + 0.5);
      const hsh = hash(c);
      if (t === T.WATER || t === T.RIVER) { x.fillStyle = 'rgba(150,215,245,.22)'; x.fillRect(px + cw * (0.15 + (hsh % 5) / 10), py + rh * 0.35, cw * 0.3, 1.5); }
      if (t === T.DIRT) { // D2: the cut line is the ground itself: earth, chips, a stump where a tree stood
        x.fillStyle = 'rgba(120,80,40,.4)'; for (let i = 0; i < 5; i++) x.fillRect(px + cw * ((hsh * (i + 3)) % 9) / 10, py + rh * ((hsh * (i + 7)) % 9) / 10, 2, 1.5);
        x.fillStyle = 'rgba(240,215,160,.55)'; for (let i = 0; i < 3; i++) { const a = (hsh * (i + 2)) % 7; x.fillRect(px + cw * (0.1 + ((hsh * (i + 5)) % 8) / 10), py + rh * (0.15 + ((hsh * (i + 1)) % 7) / 10), 3 - (a % 2), 1.2); }
      }
      if (t === T.ROAD || t === T.SAND) { x.fillStyle = 'rgba(255,230,180,.14)'; x.fillRect(px + cw * 0.2, py + rh * 0.3, cw * 0.6, rh * 0.4); }
      if (t === T.BLACK) { x.fillStyle = 'rgba(150,140,130,.28)'; for (let i = 0; i < 5; i++) x.fillRect(px + cw * ((hsh * (i + 1)) % 10) / 11, py + rh * ((hsh * (i + 5)) % 10) / 11, 2.5, 1.8); }
      if (t === T.BRIDGE || t === T.LOGB) { x.fillStyle = '#2a6587'; x.fillRect(px, py, cw + 0.5, rh + 0.5); x.fillStyle = t === T.BRIDGE ? '#8a6a44' : '#6a4a2c'; for (let i = 0; i < 3; i++) x.fillRect(px + cw * 0.08, py + rh * (0.15 + i * 0.27), cw * 0.84, rh * 0.18); }
      if (t === T.ROCK) { x.fillStyle = '#7a8090'; x.beginPath(); x.moveTo(px + cw * 0.15, py + rh * 0.9); x.lineTo(px + cw * 0.35, py + rh * 0.1); x.lineTo(px + cw * 0.7, py + rh * 0.2); x.lineTo(px + cw * 0.9, py + rh * 0.9); x.fill(); x.strokeStyle = 'rgba(255,255,255,.3)'; x.stroke(); }
      if (g.trail[c] && t !== T.DIRT && t !== T.BLACK && t !== T.BRIDGE) { x.fillStyle = 'rgba(180,160,115,.5)'; x.fillRect(px + cw * 0.3, py + rh * 0.3, cw * 0.4, rh * 0.4); }
      const wb = Math.max(0, g.wet[c] - g.wetBase[c]);
      if (wb > 0.05 && t !== T.WATER && t !== T.RIVER) { x.fillStyle = `rgba(79,195,232,${Math.min(0.55, wb * 0.6)})`; x.fillRect(px, py, cw + 0.5, rh + 0.5); }
      if (g.exit[c] && world.seg < 2) { x.fillStyle = 'rgba(232,194,122,.28)'; x.fillRect(px, py, cw + 0.5, rh + 0.5); }
      // tree shadow onto the cell behind (moon from the upper left)
      if (isTree(t)) { x.fillStyle = 'rgba(5,8,20,.32)'; x.beginPath(); x.ellipse(px + cw * 0.66, py + rh * 0.12, cw * 0.42, rh * 0.42, -0.35, 0, 7); x.fill(); }
      // seams (1 px, dark) except between two cut cells, so a line reads as one strip
      x.fillStyle = 'rgba(0,0,0,.38)';
      const dR = t === T.DIRT && xx < W - 1 && g.type[c + 1] === T.DIRT, dB = t === T.DIRT && y < H - 1 && g.type[c + W] === T.DIRT;
      if (!dR) x.fillRect(px + cw - 0.5, py, 1, rh); if (!dB) x.fillRect(px, py + rh - 0.5, cw, 1);
      // moonlight edge
      x.fillStyle = 'rgba(159,182,217,.35)'; x.fillRect(px, py, cw, 1); x.fillRect(px, py, 1, rh);
    }
    for (const [px, py, w] of drops) { x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(px, py, w + 0.5, 2); }
  }

  // ---------------------------------------------------------------- per frame
  let frame = 0;
  V.draw = (now, alpha) => {
    const world = G.world; if (!world || !world.g) return;
    frame++;
    const g = world.g, d = V.dpr, cw = V.cw, rh = V.rh, A = V.atlas, tt = now / 1000;
    if (V.curSeg !== world.seg) { V.curSeg = world.seg; V.markers = []; V.chains = []; V.seals = []; V.dirty = true; }
    // dirty check (cheap) -> terrain cache
    for (let c = 0; c < N; c++) { const k = cellKey(g, c); if (k !== V.keys[c]) { V.keys[c] = k; V.dirty = true; } }
    const slideNow = world.introT > 1.0 ? Math.pow((world.introT - 1.0) / 1.2, 2) * V.h * 0.6 : 0;
    if (Math.abs(slideNow - V.slide) > 0.5) { V.slide = slideNow; V.dirty = true; }
    if (V.dirty && (now - V.lastTerrain > 80 || V.slide > 0 || frame < 3)) { const s = V.slide; V.slide = 0; drawTerrain(world); V.slide = s; V.dirty = false; V.lastTerrain = now; }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // background: night sky -> dawn, far ridges (parallax)
    const dawn = V.dawn;
    ctx.fillStyle = dawn > 0 ? mix('#0E1426', '#F2B8A0', dawn) : '#0E1426'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const sx = (G.fx ? G.fx.shakeX : 0) * d, sy = (G.fx ? G.fx.shakeY : 0) * d;
    ctx.setTransform(d, 0, 0, d, sx, sy);
    drawRidges(world, tt);
    ctx.drawImage(V.terrain, 0, V.slide * d, V.terrain.width, V.terrain.height, 0, V.slide, V.terrain.width / d, V.terrain.height / d);
    // dynamic ground layer: water shimmer, embers, preheat, exits
    for (let c = 0; c < N; c++) {
      const t = g.type[c], px = V.ox + (c % W) * cw, py = V.cyTop(g, c);
      if ((t === T.WATER || t === T.RIVER) && (hash(c) + frame) % 90 < 2) { ctx.fillStyle = 'rgba(180,230,255,.25)'; ctx.fillRect(px + cw * 0.2, py + rh * 0.5, cw * 0.5, 1); }
      if (g.fs[c] === FS.EMBER) { const f = 0.5 + 0.5 * Math.sin(tt * 6 + c); ctx.fillStyle = `rgba(255,${80 + 60 * f | 0},30,${0.35 + 0.3 * f})`; for (let i = 0; i < 4; i++) ctx.fillRect(px + cw * ((hash(c) * (i + 2)) % 9) / 10, py + rh * ((hash(c) * (i + 4)) % 9) / 10, 2.4, 2.4); }
      else if (g.fs[c] === FS.NONE && g.heat[c] > 0.55) { ctx.fillStyle = `rgba(255,110,40,${Math.min(0.32, (g.heat[c] - 0.5) * 0.6)})`; ctx.fillRect(px, py, cw, rh); }
    }
    // keeper paths (dashed, scarf colour) under objects
    world.keepers.forEach((k, i) => {
      if (!k.wps || k.wi >= k.wps.length || k.down) return;
      // D1: a chalk stroke (white α .7, 2 px, dashes 6/6, round corners); the axe (or tool) at its far end;
      // in multiplayer a thin scarf-coloured underline says whose route it is
      ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const route = () => { ctx.beginPath(); ctx.moveTo(...kpos(world, k)); for (let j = k.wi; j < k.wps.length; j++) ctx.lineTo(V.cx(k.wps[j]), V.cy(g, k.wps[j]) + 1); };
      if (world.players > 1) { ctx.strokeStyle = SCARF[i % 4]; ctx.globalAlpha = 0.45; ctx.lineWidth = 4; ctx.setLineDash([]); route(); ctx.stroke(); }
      ctx.strokeStyle = '#ffffff'; ctx.globalAlpha = 0.7; ctx.lineWidth = 2; ctx.setLineDash([6, 6]); ctx.lineDashOffset = -tt * 12; route(); ctx.stroke(); ctx.restore();
      { const e = k.wps[k.wps.length - 1]; ctx.drawImage(icon(k.tool || 'axe', 48), V.cx(e) - 9, V.cy(g, e) - 16, 18, 18); }
    });
    // ---- row-sorted objects (trees, houses, items, people)
    const people = [];
    world.keepers.forEach((k, i) => { const [x, y] = kpos(world, k); people.push([y, 'k', k, i, x]); });
    for (const v of world.vill) { if (v.st === 'home' || v.st === 'saved' || v.st === 'lost' || v.st === 'hidden' || v.st === 'gone') continue; const [x, y] = vpos(world, v); people.push([y, 'v', v, 0, x]); }
    people.sort((a, b) => a[0] - b[0]);
    let pi = 0;
    const swayF = (G.quality || 0) >= 2 ? 1 : ((tt * 1.3 + 0) | 0) % 3;
    for (let y = 0; y < H; y++) {
      const rowBottom = V.oy + (y + 1) * rh + V.slide;
      while (pi < people.length && people[pi][0] < rowBottom - rh * 0.2) drawPerson(world, people[pi++], tt);
      for (let x = 0; x < W; x++) {
        const c = y * W + x, t = g.type[c], o = g.orig[c], px = V.cx(c), py = V.cy(g, c) + rh * 0.38, h = hash(c);
        const sf = (G.quality || 0) >= 2 ? 1 : (((tt * 1.1 + h * 0.37) | 0) % 3);
        if (t === T.PINE) blit(A.pine[h % 3][sf], px, py);
        else if (t === T.BROAD) blit(A.broad[h % 2][sf], px, py);
        else if (t === T.BRUSH) blit(A.brush[sf], px, py);
        else if (t === T.GRASS && h % 3 === 0) blit(A.grass[sf], px, py);
        else if (t === T.BLACK && (o === T.PINE || o === T.BROAD)) blit(A.trunk, px, py);
        else if (t === T.DIRT && (o === T.PINE || o === T.BROAD)) blit(A.stump, px, py);
        else if (t === T.HOUSE) { const hs = world.houses.find(q => q.c === c); const lit = hs && world.vill.some(v => v.house === hs.i && v.st === 'home'); blit(lit && g.fs[c] === FS.NONE ? A.house : A.houseDark, px, py); }
        else if (t === T.WELL) blit(A.well, px, py);
        else if (t === T.SHED) { const it = world.items.find(i => i.k === 'shed' && i.c === c); blit(A.shed, px, py); if (it && !it.taken && it.tool) { const b = Math.sin(tt * 3) * 2; ctx.drawImage(icon(it.tool, 48), px - 9, py - cw * 1.25 + b, 18, 18); } }
      }
      for (const it of world.items) if (it.k === 'gas' && !it.done && ((it.c / W) | 0) === y) { const px = V.cx(it.c), py = V.cy(g, it.c) + rh * 0.38; blit(A.gas, px, py); if (it.heatT > 0 && Math.sin(tt * 30) > 0) { ctx.fillStyle = 'rgba(255,60,40,.6)'; ctx.beginPath(); ctx.arc(px, py - cw * 0.3, cw * 0.3, 0, 7); ctx.fill(); } }
    }
    while (pi < people.length) drawPerson(world, people[pi++], tt);
    // people standing behind a tree: draw an outline silhouette over everything (should-fix 3 / V4)
    for (const p of people) if (behindTree(world, p)) drawSilhouette(p, tt);
    // falling trees
    V.falls = V.falls.filter(f => now - f.t0 < 600);
    for (const f of V.falls) {
      const k = Math.min(1, (now - f.t0) / 250), ang = k * k * 1.45 * f.dir, sq = k >= 1 ? 1 + 0.15 * Math.sin((now - f.t0 - 250) / 40) * Math.max(0, 1 - (now - f.t0 - 250) / 300) : 1;
      ctx.save(); ctx.translate(f.x, f.y); ctx.rotate(ang); ctx.scale(1, sq); ctx.globalAlpha = 1 - Math.max(0, (now - f.t0 - 400) / 200);
      const img = A.fall; ctx.drawImage(img, -img.width / d / 2, -img.height / d, img.width / d, img.height / d); ctx.restore();
    }
    // ---- night mask with light cut-outs
    drawMask(world, tt);
    // ---- warm glows (<= 15) + fire tongues + leading edge
    drawFire(world, tt);
    // D2: the cut line is the ground texture itself (drawTerrain); no ribbon on top
    drawOverlays(world, now, tt);
    drawExitBand(world, tt);
    drawHikerSignals(world, now, tt);
    // v1.2 storm: heat shimmer on the lower half of the map (strips shifted every 2nd frame)
    if (world.seg === 2 && world.stormAt >= 0 && world.phase === 'play' && (G.quality || 0) < 2) {
      if (frame % 2 === 0) V.shim = tt;
      const y0 = Math.round((V.oy + H * rh * 0.5) * d), y1 = Math.round((V.h - V.bot) * d), n = 8, sh = (y1 - y0) / n;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (let i = 0; i < n; i++) { const off = Math.round(Math.sin((V.shim || 0) * 9 + i * 1.3) * 1.5 * d); if (!off) continue; const yy = Math.round(y0 + i * sh), hh = Math.round(sh); ctx.drawImage(canvas, 0, yy, canvas.width, hh, off, yy, canvas.width, hh); }
      ctx.setTransform(d, 0, 0, d, 0, 0);
    }
  };
  function mix(a, b, t) { const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)); const A = p(a), B = p(b); return `rgb(${A.map((x, i) => Math.round(lerp(x, B[i], t))).join(',')})`; }
  function blit(img, x, y) { const d = V.dpr; ctx.drawImage(img, x - img.width / d / 2, y - img.height / d, img.width / d, img.height / d); }
  // C1: sky band above the map: paper ridges, smoke columns over burning columns, fire glow on
  // the horizon; the storm warning turns the whole horizon red (v1.2 11.4)
  function drawRidges(world, tt) {
    const g = world.g, base = V.oy - 4 * V.eh + V.slide * 0.5, top = V.top - 4, bandH = Math.max(20, base - top);
    let heat = 0; const colHot = new Float32Array(W);
    for (let c = 0; c < 6 * W; c++) if (g.fs[c] === FS.BURN) { const r = (c / W) | 0; colHot[c % W] += 1 - r / 6; heat++; }
    const warnK = world.seg === 2 && world.stormAt < 0 && world.phase === 'play' && world.segT >= CFG.stormT - CFG.stormWarn ? Math.min(1, (world.segT - (CFG.stormT - CFG.stormWarn)) / CFG.stormWarn) : 0;
    const stormK = world.seg === 2 && world.stormAt >= 0 && world.phase === 'play' ? 1 : 0;
    const red = Math.max(warnK * 0.85, stormK, Math.min(0.6, heat / 25));
    // horizon glow (a few stacked translucent bands = a gradient without createLinearGradient per frame)
    if (red > 0) for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgba(${200 + i * 9},${60 + i * 10},30,${red * 0.1})`; ctx.fillRect(0, base - bandH * (1 - i / 6), V.w, bandH * (1 - i / 6) + 6); }
    // far ridge, near ridge (paper cut, moonlit edge)
    const ridge = (yOff, amp, f1, f2, col, edge) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, base + 8);
      for (let x = 0; x <= V.w + 16; x += 16) ctx.lineTo(x, base - yOff - amp * (0.5 + 0.5 * Math.sin(x / f1 + 1)) - amp * 0.3 * Math.sin(x / f2));
      ctx.lineTo(V.w + 16, base + 8); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = edge; ctx.lineWidth = 1.5; ctx.stroke();
    };
    ridge(bandH * 0.45, bandH * 0.3, 53, 17, red > 0.3 ? '#2a1a2a' : '#141c32', 'rgba(159,182,217,.25)');
    ridge(bandH * 0.12, bandH * 0.22, 37, 11, red > 0.3 ? '#311a1c' : '#1a2540', 'rgba(159,182,217,.35)');
    // pine silhouettes on the near ridge
    ctx.fillStyle = red > 0.3 ? '#200f12' : '#111a2c';
    for (let x = 6; x < V.w; x += 23) { const y = base - bandH * 0.12 - bandH * 0.22 * (0.5 + 0.5 * Math.sin(x / 37 + 1)) - bandH * 0.066 * Math.sin(x / 11) + 3, h = 10 + (x * 7 % 9); ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x, y - h); ctx.lineTo(x + 5, y); ctx.fill(); }
    // smoke columns over burning columns near the top (fire you cannot see yet reads up here)
    for (let x = 0; x < W; x++) {
      const k = Math.min(1, colHot[x] / 1.5); if (k < 0.05) continue;
      const cx = V.ox + (x + 0.5) * V.cw;
      for (let i = 0; i < 4; i++) { const ph = (tt * 0.25 + i / 4 + x * 0.17) % 1, y = base - ph * bandH * 1.1, r = V.cw * (0.3 + ph * 0.6); ctx.globalAlpha = k * 0.4 * (1 - ph); ctx.fillStyle = '#6d6a72'; ctx.beginPath(); ctx.arc(cx + Math.sin(ph * 4 + x) * 6 + ph * 10 * DX[world.wind.dir], y, r, 0, 7); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    // storm warning: countdown bar along the ridge + 「火風暴」 tag
    if (warnK > 0) {
      const left = Math.max(0, CFG.stormT - world.segT);
      ctx.fillStyle = 'rgba(255,75,31,.85)'; ctx.fillRect(V.ox, base - 3, W * V.cw * (left / CFG.stormWarn), 4);
      tagAt(V.w / 2, top + Math.min(bandH * 0.4, 26), '火風暴　' + Math.ceil(left), 'wind');
    }
  }
  // C2: exit band below the map: the trail / river bank, saved people stand there, the ferry docks there
  function drawExitBand(world, tt) {
    const g = world.g, y0 = V.oy + H * V.rh + V.eh * 1.2 + V.slide, y1 = V.h - V.bot + 6, bh = y1 - y0; if (bh < 10) return;
    const seg = world.seg, river = seg === 2;
    ctx.fillStyle = river ? '#1f4f6c' : '#5c4a36'; ctx.fillRect(0, y0, V.w, bh);
    ctx.fillStyle = 'rgba(159,182,217,.3)'; ctx.fillRect(0, y0, V.w, 1.5);
    if (river) { ctx.fillStyle = 'rgba(160,215,245,.25)'; for (let i = 0; i < 9; i++) { const x = ((i * 53 + tt * 14) % (V.w + 40)) - 20; ctx.fillRect(x, y0 + 6 + (i % 3) * bh * 0.25, 18, 1.5); } }
    else { ctx.fillStyle = 'rgba(232,194,122,.35)'; ctx.fillRect(0, y0 + bh * 0.35, V.w, Math.min(10, bh * 0.25)); }
    // exit columns: a signpost
    const ex = world.exits, xs = ex.map(c => V.cx(c)), xm = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : V.w / 2;
    if (!river && bh > 24) { ctx.fillStyle = '#7a5a3a'; ctx.fillRect(xm - 1.5, y0 + 2, 3, Math.min(22, bh - 4)); ctx.fillStyle = '#c9a26a'; ctx.beginPath(); ctx.moveTo(xm - 12, y0 + 4); ctx.lineTo(xm + 10, y0 + 4); ctx.lineTo(xm + 15, y0 + 8); ctx.lineTo(xm + 10, y0 + 12); ctx.lineTo(xm - 12, y0 + 12); ctx.closePath(); ctx.fill(); }
    // saved people of this segment stand in a row (the HUD count made visible in the world)
    const n = world.vill.filter(v => v.seg === seg && v.st === 'saved').length, s = Math.min(1, bh / 40), dx = 11 * s;
    let x = river ? V.w * 0.62 : xm + 20, row = 0;
    for (let i = 0; i < n; i++) {
      const px = x + (i % 14) * dx, py = y0 + Math.min(bh - 4, 28 * s) + row;
      if (i && i % 14 === 0) row -= 0;
      ctx.fillStyle = '#E8C27A'; ctx.fillRect(px - 3 * s, py - 12 * s, 6 * s, 10 * s); ctx.fillStyle = '#e6c9a0'; ctx.beginPath(); ctx.arc(px, py - 15 * s, 3 * s, 0, 7); ctx.fill();
    }
    // the ferry (seg 3) on the river band
    if (world.ferry) {
      const f = world.ferry, dockX = Math.min(...world.exits.map(c => c % W)), cw = V.cw;
      let fx = V.ox + (dockX + 1) * cw; if (f.st === 'away') fx = -80; else if (f.st === 'out') fx = lerp(fx, -80, Math.min(1, (CFG.ferryTrip - f.t) / 6));
      const fy = y0 + Math.min(bh * 0.5, 18), bob = Math.sin(tt * 2) * 2;
      ctx.save(); ctx.translate(fx, fy + bob); ctx.fillStyle = '#5a3d28'; ctx.beginPath(); ctx.moveTo(-cw * 1.4, -5); ctx.lineTo(cw * 1.4, -5); ctx.lineTo(cw * 1.05, 7); ctx.lineTo(-cw * 1.05, 7); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,248,230,.55)'; ctx.lineWidth = 1; ctx.stroke(); ctx.strokeStyle = '#3a2b22'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cw * 0.9, -5); ctx.lineTo(cw * 0.9, -16); ctx.stroke(); ctx.fillStyle = PAL.lantern; ctx.beginPath(); ctx.arc(cw * 0.9, -17, 3.2, 0, 7); ctx.fill(); ctx.restore();
    }
  }
  // hikers (v1.2 11.2 / should-fix 5): a flare rises and pops in the hikers' own colour, a red
  // smoke column stands over them, and an arrow on the top edge of the map points at the column
  function drawHikerSignals(world, now, tt) {
    const g = world.g; V.hsig = V.hsig.filter(h => h.seg === world.seg);
    for (const h of V.hsig) {
      const e = (now - h.t0) / 1000, x = V.cx(h.c), y = V.cy(g, h.c);
      const stranded = world.vill.some(v => v.hiker && v.st === 'stranded' && cheb(v.c, h.c) <= 2);
      if (e > 2 && !stranded) continue;
      // smoke column (crimson, not fire orange)
      const k = Math.min(1, e / 0.6) * (stranded ? 1 : Math.max(0, 1 - (e - 1.5)));
      for (let i = 0; i < 6; i++) { const ph = (tt * 0.35 + i / 6) % 1; ctx.globalAlpha = 0.5 * k * (1 - ph); ctx.fillStyle = '#c23b5a'; ctx.beginPath(); ctx.arc(x + Math.sin(ph * 5 + i) * 4, y - V.cw * 0.6 - ph * V.cw * 3.5, V.cw * (0.18 + ph * 0.35), 0, 7); ctx.fill(); }
      ctx.globalAlpha = 1;
      // flare: rises 0.8 s, pops, star burst ring
      if (e < 0.8) { const fy = y - V.cw - e / 0.8 * V.cw * 3; ctx.fillStyle = HIKER; ctx.beginPath(); ctx.arc(x, fy, 3.5, 0, 7); ctx.fill(); ctx.strokeStyle = HIKER; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, fy); ctx.lineTo(x, fy + 16); ctx.stroke(); }
      else if (e < 2.3) { const p = (e - 0.8) / 1.5, cy = y - V.cw * 4; ctx.strokeStyle = HIKER; ctx.globalAlpha = 1 - p; ctx.lineWidth = 2.5; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; ctx.beginPath(); ctx.moveTo(x + Math.cos(a) * p * 18, cy + Math.sin(a) * p * 18); ctx.lineTo(x + Math.cos(a) * (p * 18 + 8), cy + Math.sin(a) * (p * 18 + 8)); ctx.stroke(); } ctx.globalAlpha = 1; }
      // edge arrow on the top edge of the map, over the hikers' column
      if (stranded || e < 6) {
        const ay = V.oy - 4 * V.eh - 6 + Math.sin(tt * 6) * 3; ctx.fillStyle = HIKER; ctx.strokeStyle = '#0E1426'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(x, ay + 12); ctx.lineTo(x - 9, ay); ctx.lineTo(x - 3, ay); ctx.lineTo(x - 3, ay - 10); ctx.lineTo(x + 3, ay - 10); ctx.lineTo(x + 3, ay); ctx.lineTo(x + 9, ay); ctx.closePath(); ctx.stroke(); ctx.fill();
      }
    }
  }
  const tagAt = (x, y, t, ic) => tag(x, y, t, ic);
  function kpos(world, k) {
    const g = world.g; let x = V.cx(k.c), y = V.cy(g, k.c);
    if (k.nx >= 0) { const t = Math.min(1, k.prog); x = lerp(x, V.cx(k.nx), t); y = lerp(y, V.cy(g, k.nx), t); }
    return [x, y];
  }
  function vpos(world, v) {
    const g = world.g; let x = V.cx(v.c), y = V.cy(g, v.c);
    if (v.nx >= 0) { const t = Math.min(1, v.prog); x = lerp(x, V.cx(v.nx), t); y = lerp(y, V.cy(g, v.nx), t); }
    // spread family members a little so they read as a line, not a blob
    const o = (v.id % 3) - 1; return [x + o * V.cw * 0.18, y + ((v.id >> 1) % 2) * V.cw * 0.08];
  }
  V.kpos = kpos;
  // a person is hidden when a tree in one of the next two rows (same or adjacent column) is drawn over them
  function behindTree(world, p) {
    const g = world.g, a = p[2], c = a.nx >= 0 && a.prog > 0.5 ? a.nx : a.c, x = c % W, y = (c / W) | 0;
    for (let dy = 1; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || nx >= W || ny >= H) continue; const t = g.type[ny * W + nx]; if ((t === T.PINE || t === T.BROAD) && (dx === 0 || dy === 1)) return true; }
    return false;
  }
  function drawSilhouette(p, tt) {
    const [py, kind, a, idx, px] = p, k = kind === 'k', s = k ? V.cw * 1.2 / 33 : V.cw / 34;
    ctx.save(); ctx.translate(px, py + V.rh * 0.2); ctx.scale(s, s); ctx.lineJoin = 'round';
    ctx.strokeStyle = k ? SCARF[idx % 4] : (a.hiker ? HIKER : PAL.lantern); ctx.lineWidth = 2.2 / s * (V.cw / 34); ctx.globalAlpha = 0.9;
    ctx.fillStyle = k ? 'rgba(232,194,122,.28)' : 'rgba(255,241,201,.2)';
    ctx.beginPath();
    if (k) { ctx.moveTo(-6, 0); ctx.lineTo(-6, -18); ctx.lineTo(-9, -23); ctx.lineTo(0, -31); ctx.lineTo(9, -23); ctx.lineTo(6, -18); ctx.lineTo(6, 0); ctx.closePath(); }
    else { ctx.moveTo(-4, 0); ctx.lineTo(-4, -14); ctx.arc(0, -17.5, 4, Math.PI, 0); ctx.lineTo(4, -14); ctx.lineTo(4, 0); ctx.closePath(); }
    ctx.fill(); ctx.stroke(); ctx.restore();
  }
  // ---------------------------------------------------------------- people (paper puppets)
  function drawPerson(world, p, tt) {
    const [py, kind, a, idx, px] = p, s = kind === 'k' ? V.cw * 1.2 / 33 : V.cw / 34; // B4: keeper 1.2 cells tall
    ctx.save(); ctx.translate(px, py + V.rh * 0.2); ctx.scale(s, s);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(0, 2, 9, 3.5, 0, 0, 7); ctx.fill();
    if (kind === 'k') drawKeeper(a, idx, tt); else drawVillager(world, a, tt);
    ctx.restore();
    // footstep dust behind walking villagers (v1.1 10.2: they read as hurrying)
    if (kind !== 'k' && a.nx >= 0 && a.st === 'walk' && G.fx && G.quality < 3 && Math.random() < 0.12) G.fx.burst(px + (Math.random() - 0.5) * 6, py + V.rh * 0.25, 1, 'rgba(210,190,150,.55)', 10, 0.45, 1.6, -8);
  }
  function drawKeeper(k, idx, tt) {
    const moving = k.nx >= 0, cutting = !!k.cutting, scarf = SCARF[idx % 4];
    if (k.down) { ctx.rotate(1.35); }
    let bob = moving ? Math.abs(Math.sin(tt * 14)) * 3 : 0;
    // R7: small hop when the keeper auto-steps back from the heat (event dodge, picture only)
    const hp = V.hop; if (hp && hp.pid === k.pid) { const e = (performance.now() - hp.t0) / 260; if (e < 1) bob += Math.sin(e * Math.PI) * 7; }
    ctx.translate(0, -bob);
    const lean = moving ? 0.12 : 0; ctx.rotate(lean * (k.nx >= 0 && (k.nx % W) < (k.c % W) ? -1 : 1));
    // legs
    ctx.strokeStyle = '#1b1f2a'; ctx.lineWidth = 3; ctx.lineCap = 'round';
    const lg = moving ? Math.sin(tt * 14) * 4 : 0; ctx.beginPath(); ctx.moveTo(-2, -6); ctx.lineTo(-3 - lg, 1); ctx.moveTo(2, -6); ctx.lineTo(3 + lg, 1); ctx.stroke();
    // body (coat)
    ctx.fillStyle = '#2d3a52'; ctx.beginPath(); ctx.moveTo(-6, -6); ctx.lineTo(-5, -18); ctx.lineTo(5, -18); ctx.lineTo(6, -6); ctx.closePath(); ctx.fill(); ctx.strokeStyle = 'rgba(255,248,230,.5)'; ctx.lineWidth = 0.8; ctx.stroke();
    // scarf trailing
    const fl = moving ? Math.sin(tt * 18) * 3 : Math.sin(tt * 3);
    ctx.fillStyle = scarf; ctx.beginPath(); ctx.moveTo(-5, -18); ctx.lineTo(5, -18); ctx.lineTo(5, -15); ctx.lineTo(-5, -15); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-4, -17); ctx.quadraticCurveTo(-12, -16 + fl, -16, -12 + fl); ctx.lineTo(-14, -10 + fl); ctx.quadraticCurveTo(-10, -13, -4, -15); ctx.fill();
    // head + straw hat
    ctx.fillStyle = '#e6c9a0'; ctx.beginPath(); ctx.arc(0, -22, 4.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#c9a26a'; ctx.beginPath(); ctx.moveTo(-9, -23); ctx.lineTo(0, -31); ctx.lineTo(9, -23); ctx.closePath(); ctx.fill(); ctx.strokeStyle = 'rgba(80,50,20,.6)'; ctx.stroke();
    // arm + axe (swing while cutting: anticipation, strike, follow-through)
    let ang = -0.6;
    if (cutting) { const ph = (k.cutting.t / Math.max(0.05, k.cutting.dur)); ang = ph < 0.33 ? -1.6 : ph < 0.55 ? 1.0 : 0.4; }
    ctx.save(); ctx.translate(4, -15); ctx.rotate(ang);
    ctx.strokeStyle = '#7a5a3a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -13); ctx.stroke();
    const glow = k.streak >= 5;
    ctx.fillStyle = glow ? '#fff1c9' : '#c7ccd6'; ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(6, -15); ctx.lineTo(6, -9); ctx.lineTo(0, -10); ctx.fill();
    if (cutting && k.cutting.t / k.cutting.dur > 0.33 && k.cutting.t / k.cutting.dur < 0.7) { ctx.strokeStyle = 'rgba(255,241,201,.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, 0, 14, -2.6, -0.6); ctx.stroke(); }
    ctx.restore();
    if (k.wetT > 0) { ctx.fillStyle = PAL.water; for (let i = 0; i < 3; i++) { const yy = ((tt * 30 + i * 7) % 18); ctx.fillRect(-6 + i * 6, -20 + yy, 1.5, 3); } }
    if (k.standby) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = 'bold 9px system-ui'; ctx.textAlign = 'center'; ctx.fillText('…', 0, -34); }
    if (k.down) { ctx.rotate(-1.35); const f = k.downT / CFG.keeperDown; ctx.strokeStyle = 'rgba(255,75,31,.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, -8, 12, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke(); }
  }
  function drawVillager(world, v, tt) {
    const walking = v.nx >= 0 && v.st === 'walk';
    const sway = walking ? Math.sin(tt * Math.PI * 6) * 0.12 : 0; // 3 Hz
    if (v.st === 'down') {
      ctx.save(); ctx.rotate(1.4); ctx.fillStyle = v.hiker ? '#3f8f7a' : '#8a6a4a'; ctx.fillRect(-4, -14, 8, 12); ctx.fillStyle = '#e6c9a0'; ctx.beginPath(); ctx.arc(0, -17, 3.5, 0, 7); ctx.fill(); ctx.restore();
      ctx.fillStyle = PAL.lantern; ctx.beginPath(); ctx.arc(10, -1, 2.6, 0, 7); ctx.fill();
      const f = Math.max(0, v.downT / CFG.villDownT); ctx.strokeStyle = 'rgba(255,241,201,.9)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, -4, 13, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
      return;
    }
    const bounce = walking ? Math.abs(Math.sin(tt * Math.PI * 6)) * 1.5 : 0;
    ctx.translate(0, -bounce); ctx.rotate(sway);
    // bundle on the back
    ctx.fillStyle = '#9a7b55'; ctx.beginPath(); ctx.arc(-4, -12 + Math.sin(tt * 19) * (walking ? 1 : 0), 4, 0, 7); ctx.fill();
    ctx.fillStyle = v.hiker ? '#3f8f7a' : '#8a6a4a'; ctx.beginPath(); ctx.moveTo(-4, -4); ctx.lineTo(-3, -14); ctx.lineTo(3, -14); ctx.lineTo(4, -4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,248,230,.5)'; ctx.lineWidth = 0.8; ctx.stroke();
    ctx.fillStyle = '#e6c9a0'; ctx.beginPath(); ctx.arc(0, -17.5, 3.6, 0, 7); ctx.fill();
    // arms: waving above the head when stopped by danger (R2)
    ctx.strokeStyle = '#8a6a4a'; ctx.lineWidth = 2; ctx.lineCap = 'round';
    if (v.wave || v.st === 'stranded') { const w1 = Math.sin(tt * 12) * 0.5; ctx.beginPath(); ctx.moveTo(-3, -13); ctx.lineTo(-7 + w1 * 3, -24); ctx.moveTo(3, -13); ctx.lineTo(7 - w1 * 3, -24); ctx.stroke(); }
    // lantern (swinging)
    const la = walking ? Math.sin(tt * Math.PI * 6 + 1) * 0.5 : (v.wave ? Math.sin(tt * 12) * 0.6 : 0.1);
    ctx.save(); ctx.translate(4, -11); ctx.rotate(la); ctx.strokeStyle = '#5a4a3a'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 5); ctx.stroke();
    ctx.fillStyle = PAL.lantern; ctx.beginPath(); ctx.arc(0, 7, 2.8, 0, 7); ctx.fill(); ctx.restore();
    // smoke ring (fills with the smoke meter)
    if (v.smoke > 0.05) { const f = Math.min(1, v.smoke / CFG.smokeMax); ctx.strokeStyle = 'rgba(160,160,170,.35)'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, -29, 5, 0, 7); ctx.stroke(); ctx.strokeStyle = 'rgba(200,200,210,.95)'; ctx.beginPath(); ctx.arc(0, -29, 5, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke(); }
    if (v.st === 'stranded') { const y = -44 - (tt * 18 % 14), pu = 0.6 + 0.4 * Math.sin(tt * 9); ctx.fillStyle = HIKER; ctx.globalAlpha = 0.35 * pu; ctx.beginPath(); ctx.arc(0, y, 9, 0, 7); ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(0, y, 4, 0, 7); ctx.fill(); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.2; ctx.stroke(); }
  }
  // ---------------------------------------------------------------- mask
  const LIT = [];
  function drawMask(world, tt) {
    const g = world.g, m = V.mask.getContext('2d'), q = V.maskQ, sc = V.dpr / q, A = V.atlas;
    m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = 'source-over';
    m.clearRect(0, 0, V.mask.width, V.mask.height);
    const storm = V.storm, dawn = V.dawn;
    const a = 0.45 * (1 - dawn * 0.85); // A1: 0.72 -> 0.45
    m.fillStyle = storm > 0 ? `rgba(${40 + 50 * storm | 0},10,${24 - 10 * storm | 0},${a})` : `rgba(8,10,30,${a})`; m.fillRect(0, 0, V.mask.width, V.mask.height);
    m.globalCompositeOperation = 'destination-out';
    m.setTransform(sc, 0, 0, sc, (G.fx ? G.fx.shakeX : 0) * sc, (G.fx ? G.fx.shakeY : 0) * sc);
    const light = (x, y, r, al = 1) => { m.globalAlpha = al; m.drawImage(A.light, x - r, y - r, r * 2, r * 2); };
    const cw = V.cw * 1.5; // A1: light radius x1.5
    for (let c = 0; c < N; c++) {
      if (g.fs[c] === FS.BURN) light(V.cx(c), V.cy(g, c) - V.cw * 0.3, cw * 1.9, 0.95);
      else if (g.fs[c] === FS.EMBER) light(V.cx(c), V.cy(g, c), cw * 0.9, 0.5);
    }
    for (const v of world.vill) if (v.st === 'walk' || v.st === 'down' || v.st === 'dock' || v.st === 'stranded') { const [x, y] = vpos(world, v); light(x, y - V.cw * 0.2, cw * 1.25, 0.9); }
    world.keepers.forEach(k => { const [x, y] = kpos(world, k); light(x, y - V.cw * 0.3, cw * 1.15, 0.85); });
    for (const h of world.houses) if (world.vill.some(v => v.house === h.i && v.st === 'home')) light(V.cx(h.c), V.cy(g, h.c) - V.cw * 0.3, cw * 0.95, 0.7);
    for (const e of world.entries) if (e.warned && !e.done && !e.storm) { light(V.cx(e.c), V.cy(g, e.c) - V.cw, cw * 1.4, 0.5); }
    // the exits are always a little lit (where the people go)
    for (const c of world.exits) light(V.cx(c), V.cy(g, c), cw * 0.8, 0.45);
    m.globalAlpha = 1; m.globalCompositeOperation = 'source-over';
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(V.mask, 0, 0, canvas.width, canvas.height); ctx.restore();
  }
  // ---------------------------------------------------------------- fire
  function mainFireDist(g) { // BFS from main (non-backfire) fire, 4-neighbour, capped
    const out = V.mfd; out.fill(255); const q = []; for (let c = 0; c < N; c++) if (g.fs[c] === FS.BURN && !g.bf[c]) { out[c] = 0; q.push(c); }
    for (let i = 0; i < q.length; i++) { const c = q[i]; if (out[c] >= 8) continue; const x = c % W, y = (c / W) | 0; for (let d = 0; d < 4; d++) { const nx = x + DX[d], ny = y + DY[d]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (out[n] > out[c] + 1) { out[n] = out[c] + 1; q.push(n); } } }
    return out;
  }
  function drawFire(world, tt) {
    const g = world.g, A = V.atlas, cw = V.cw, d = V.dpr, wind = world.wind, q = G.quality || 0;
    const burning = []; for (let c = 0; c < N; c++) if (g.fs[c] === FS.BURN) burning.push(c);
    // light budget: <= 15 'lighter' glows per frame: up to 4 lanterns (walking villagers nearest
    // my keeper), the rest for the fire (A1 warm edge #FF8A3D -> transparent, B4 lantern halo)
    const me = world.keepers.find(k => k.pid === G.me) || world.keepers[0];
    const lan = world.vill.filter(v => v.st === 'walk' || v.st === 'stranded' || v.st === 'dock').map(v => [cheb(v.c, me ? me.c : 0), v]).sort((a, b) => a[0] - b[0]).slice(0, 4);
    ctx.globalCompositeOperation = 'lighter';
    for (const [, v] of lan) { const [x, y] = vpos(world, v); const r = cw * 0.9; ctx.globalAlpha = 0.75; ctx.drawImage(A.lantern, x + cw * 0.12 - r, y - cw * 0.3 - r, r * 2, r * 2); }
    const budget = 15 - lan.length, step = Math.max(1, Math.ceil(burning.length / budget));
    for (let i = 0; i < burning.length; i += step) { const c = burning[i]; const r = cw * 2.6; ctx.globalAlpha = 0.6; ctx.drawImage(A.warm, V.cx(c) - r, V.cy(g, c) - r * 0.8, r * 2, r * 2); }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (!burning.length) return;
    const mfd = mainFireDist(g);
    const stormK = world.seg === 2 && world.stormAt >= 0 ? 1.4 : 1; // v1.2: flames x1.4 in the storm
    // leading edge: bright licking line on the edges the fire is about to cross
    ctx.lineCap = 'round';
    for (const c of burning) {
      const x = c % W, y = (c / W) | 0;
      for (let dd = 0; dd < 4; dd++) {
        const nx = x + DX[dd], ny = y + DY[dd]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx; if (g.fs[n] !== FS.NONE || g.heat[n] < 0.08) continue;
        const k = Math.min(1, g.heat[n] * 1.4), lick = 0.5 + 0.5 * Math.sin(tt * 9 + n * 1.7);
        const cx0 = V.cx(c), cy0 = V.cy(g, c), cx1 = V.cx(n), cy1 = V.cy(g, n);
        const mx = lerp(cx0, cx1, 0.5 + 0.18 * k * lick), my = lerp(cy0, cy1, 0.5 + 0.18 * k * lick);
        const px = -(cy1 - cy0), py = cx1 - cx0, pl = Math.hypot(px, py) || 1;
        ctx.strokeStyle = `rgba(255,${150 + 80 * lick | 0},60,${0.35 + 0.5 * k})`; ctx.lineWidth = 2 + 2 * k;
        ctx.beginPath(); ctx.moveTo(mx + px / pl * cw * 0.42, my + py / pl * rhHalf()); ctx.lineTo(mx - px / pl * cw * 0.42, my - py / pl * rhHalf()); ctx.stroke();
      }
    }
    // tongues (row order), tilt with the wind; backfire within 5 cells of the main fire leans toward it
    const wx = DX[wind.dir], wy = DY[wind.dir];
    const fr = (tt * 12) | 0; // full speed regardless of fireK (DESIGN 10.1)
    for (const c of burning) {
      const t = g.type[c], o = g.orig[c] || t, crown = t === T.PINE && g.age[c] >= CFG.crownAge;
      const total = CFG.burn[t] || 5, left = g.burn[c], grow = Math.min(1, g.age[c] / 0.8), fade = Math.min(1, left / (total * 0.35));
      let hgt = (t === T.GRASS ? 0.45 : t === T.BRUSH ? 0.65 : t === T.PINE ? (crown ? 1.9 : 1.0) : t === T.BROAD ? 0.85 : t === T.HOUSE ? 1.3 : 0.7) * grow * (0.4 + 0.6 * fade) * stormK;
      let tilt = wx * (0.25 + 0.15 * wind.lvl) * (crown ? 1.3 : 1);
      if (g.bf[c] && mfd[c] <= CFG.bfRange) {
        // lean toward the nearest main fire (downhill of the distance field)
        const x = c % W, y = (c / W) | 0; let bx = 0, by = 0;
        for (let dd = 0; dd < 4; dd++) { const nx = x + DX[dd], ny = y + DY[dd]; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; if (mfd[ny * W + nx] < mfd[c]) { bx += DX[dd]; by += DY[dd]; } }
        tilt = bx * 0.55 + (by < 0 ? 0.1 : by > 0 ? -0.1 : 0); hgt *= 1 + 0.6 * (by !== 0 ? 1 : 0);
        V._bfTilt = (V._bfTilt || 0) + 1;
        // should-fix 8: a stream of sparks pulled toward the main fire (reads in the vertical case too)
        if (bx || by) { const x0 = V.cx(c), y0 = V.cy(g, c) - V.rh * 0.2, len = Math.hypot(bx, by) || 1, ux = bx / len, uy = by / len; ctx.fillStyle = PAL.core;
          for (let i = 0; i < 4; i++) { const ph = ((tt * 1.6 + i / 4 + c * 0.13) % 1); ctx.globalAlpha = 1 - ph; ctx.fillRect(x0 + ux * ph * cw * 1.1 + Math.sin(tt * 7 + i) * 2 - 1.5, y0 + uy * ph * V.rh * 1.2 - 1.5, 3, 3); }
          ctx.globalAlpha = 1; }
      } else if (wy !== 0 && wx === 0) tilt = 0.08 * Math.sin(tt * 2 + c);
      const n = q >= 2 ? 1 : (t === T.GRASS ? 2 : t === T.HOUSE ? 4 : 3);
      const bx0 = V.cx(c), by0 = V.cy(g, c) + V.rh * 0.3;
      for (let i = 0; i < n; i++) {
        const img = A.fire[(fr + c * 3 + i * 2) % 6];
        const ox = (i - (n - 1) / 2) * cw * 0.24, sc = (0.7 + 0.3 * ((c + i) % 3) / 2) * hgt;
        const w = img.width / d * 0.9, h = img.height / d * sc;
        ctx.save(); ctx.translate(bx0 + ox, by0); ctx.transform(1, 0, -tilt, 1, 0, 0);
        if (g.bf[c]) { ctx.globalAlpha = 0.95; }
        ctx.drawImage(img, -w / 2, -h, w, h); ctx.restore();
      }
      if (g.bf[c]) { ctx.fillStyle = 'rgba(79,195,232,.55)'; ctx.beginPath(); ctx.arc(bx0, by0 - 2, cw * 0.1, 0, 7); ctx.fill(); }
    }
  }
  const rhHalf = () => V.rh * 0.42;
  // ---------------------------------------------------------------- overlays
  function drawOverlays(world, now, tt) {
    const g = world.g, cw = V.cw;
    // fire entry warnings: glow at the map edge with a countdown ring (top and sides)
    for (const e of world.entries) {
      if (!e.warned || e.done) continue;
      if (e.storm) { // storm front: a small countdown flame on every top cell, drawn on the ridge
        const px = V.cx(e.c), py = V.oy - 4 * V.eh - 2, left = Math.max(0, e.t - world.segT), k = 1 - Math.min(1, left / CFG.entryWarn);
        ctx.fillStyle = `rgba(255,${120 - 60 * k | 0},40,${0.5 + 0.5 * k})`; ctx.beginPath(); ctx.moveTo(px - 4, py); ctx.quadraticCurveTo(px - 3, py - 6 - 6 * k, px, py - 10 - 8 * k * (0.8 + 0.2 * Math.sin(tt * 12 + e.c))); ctx.quadraticCurveTo(px + 3, py - 6 - 6 * k, px + 4, py); ctx.fill();
        continue;
      }
      const left = Math.max(0, e.t - world.segT), k = 1 - Math.min(1, left / CFG.entryWarn);
      const x = e.c % W, y = (e.c / W) | 0, side = y > 0;
      let px = V.cx(e.c), py = V.cy(g, e.c);
      if (!side) py -= cw * 0.9; else px += (x === 0 ? -1 : 1) * cw * 0.75;
      const r = cw * (0.9 + 0.8 * k);
      ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 0.35 + 0.6 * k * (0.8 + 0.2 * Math.sin(tt * 8));
      ctx.drawImage(V.atlas.warm, px - r, py - r, r * 2, r * 2); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(255,75,31,.9)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px, py, cw * 0.32, -Math.PI / 2, -Math.PI / 2 + (1 - k) * Math.PI * 2); ctx.stroke();
      ctx.fillStyle = 'rgba(255,211,107,.9)'; ctx.beginPath(); ctx.arc(px, py, cw * 0.1 + k * cw * 0.08, 0, 7); ctx.fill();
    }
    // lightning warnings on the target cell (blue-white sparks)
    for (const b of world.bolts) {
      if (!b.warned || b.done || b.c < 0) continue;
      const px = V.cx(b.c), py = V.cy(g, b.c);
      if (b.ember) { // v1.2 ember rain: the landing cell glows orange for 1.2 s, a falling spark on a slant
        const left = Math.max(0, b.t - world.segT), k = 1 - Math.min(1, left / CFG.emberWarn);
        ctx.globalCompositeOperation = 'lighter'; const r = cw * (0.5 + 0.5 * k); ctx.globalAlpha = 0.6 + 0.4 * Math.sin(tt * 30); ctx.drawImage(V.atlas.warm, px - r, py - r, r * 2, r * 2); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = '#FFB347'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(px, py, cw * 0.38, V.rh * 0.38, 0, 0, 7); ctx.stroke();
        const sx = px - (1 - k) * cw * 2, sy = py - (1 - k) * cw * 3.2; ctx.strokeStyle = PAL.core; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sx - cw * 0.3, sy - cw * 0.5); ctx.lineTo(sx, sy); ctx.stroke();
        continue;
      }
      ctx.globalCompositeOperation = 'lighter'; const r = cw * (0.8 + 0.3 * Math.sin(tt * 40));
      ctx.drawImage(V.atlas.blue, px - r, py - r, r * 2, r * 2); ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = '#dff4ff'; ctx.lineWidth = 1.5; for (let i = 0; i < 4; i++) { const a = tt * 13 + i * 1.6; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * cw * 0.45, py + Math.sin(a) * cw * 0.3); ctx.stroke(); }
    }
    // flare markers (helicopter coming)
    V.flares = V.flares.filter(f => world.t < f.at + 0.2 && world.seg === f.seg);
    for (const f of V.flares) { const left = Math.max(0, f.at - world.t); for (const c of f.cells) { ctx.strokeStyle = `rgba(255,90,58,${0.5 + 0.4 * Math.sin(tt * 10)})`; ctx.lineWidth = 2; ctx.strokeRect(V.ox + (c % W) * cw + 3, V.cyTop(g, c) + 3, cw - 6, V.rh - 6); } const c0 = f.cells[0]; ctx.fillStyle = '#ff5a3a'; ctx.beginPath(); ctx.arc(V.cx(c0), V.cy(g, c0) - cw * 0.5 - (3 - left) * 6, 3, 0, 7); ctx.fill(); }
    // helicopters
    V.helis = V.helis.filter(h => now - h.t0 < 1600);
    for (const h of V.helis) {
      const k = (now - h.t0) / 1600, a = h.cells[0], b = h.cells[h.cells.length - 1];
      const x = lerp(-60, V.w + 60, k), y = lerp(V.cy(g, a), V.cy(g, b), k) - cw * 1.6;
      ctx.save(); ctx.translate(x, y); ctx.fillStyle = '#0b0e18'; ctx.beginPath(); ctx.ellipse(0, 0, 22, 8, 0, 0, 7); ctx.fill(); ctx.fillRect(-40, -2, 22, 3); ctx.fillRect(-6, -12, 2, 6);
      ctx.strokeStyle = 'rgba(200,210,230,.5)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-30 * Math.cos(now / 30), -12); ctx.lineTo(30 * Math.cos(now / 30), -12); ctx.stroke(); ctx.restore();
      if (k > 0.25 && k < 0.85) for (const c of h.cells) { ctx.fillStyle = 'rgba(150,215,240,.35)'; ctx.fillRect(V.ox + (c % W) * cw, V.cyTop(g, c) - cw * 1.2, cw, cw * 1.2 + V.rh); }
    }
    // persistent loss markers (red dots) for this segment
    for (const m of V.markers) { ctx.fillStyle = 'rgba(255,75,31,.85)'; ctx.beginPath(); ctx.arc(V.cx(m), V.cy(g, m), 3, 0, 7); ctx.fill(); }
    // red ignition chains + objective label at the crossing point, small arrow from -> at
    V.chains = V.chains.filter(c => now - c.t0 < 4200);
    for (const ch of V.chains) {
      const k = Math.min(1, (now - ch.t0) / 500), fade = 1 - Math.max(0, (now - ch.t0 - 3400) / 800);
      // should-fix 4: never the fire's colour alone: a dark outline, a hot-pink core, a white dashed heart
      ctx.save(); ctx.globalAlpha = fade; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const pts = ch.chain.slice().reverse(); const nShow = Math.max(1, Math.ceil(pts.length * k));
      const path = () => { ctx.beginPath(); pts.slice(0, nShow).forEach((c, i) => { const x = V.cx(c), y = V.cy(g, c); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); };
      ctx.strokeStyle = 'rgba(12,6,10,.9)'; ctx.lineWidth = 8; path(); ctx.stroke();
      ctx.strokeStyle = '#FF3D7F'; ctx.lineWidth = 4; path(); ctx.stroke();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]); ctx.lineDashOffset = -tt * 20; path(); ctx.stroke(); ctx.setLineDash([]);
      if (ch.at >= 0 && ch.from >= 0 && k >= 1) {
        const x0 = V.cx(ch.from), y0 = V.cy(g, ch.from), x1 = V.cx(ch.at), y1 = V.cy(g, ch.at), a = Math.atan2(y1 - y0, x1 - x0);
        ctx.fillStyle = '#FFD36B'; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - Math.cos(a - 0.5) * 9, y1 - Math.sin(a - 0.5) * 9); ctx.lineTo(x1 - Math.cos(a + 0.5) * 9, y1 - Math.sin(a + 0.5) * 9); ctx.fill();
        ctx.strokeStyle = '#FFD36B'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      }
      // label at the crossing point; with no line (無防線) on the chain halfway, not on the victim
      if (k >= 1) { const lc = ch.at >= 0 ? ch.at : (pts[Math.floor(pts.length / 2)] ?? ch.c); const rise = Math.min(1, (now - ch.t0 - 500) / 1200); tag(V.cx(lc), V.cy(g, lc) - cw * 0.75 - rise * 8, LABEL[ch.label] || ch.label, ch.label); }
      ctx.restore();
    }
    // seal: earth-coloured light runs along the line, then a blue ripple + 封口
    V.seals = V.seals.filter(s => now - s.t0 < 1800);
    for (const s of V.seals) {
      const k = Math.min(1, (now - s.t0) / 600), n = Math.max(1, Math.ceil(s.cells.length * k));
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      // suggestion 3: at most 6 glows per seal (the running head + every k-th cell)
      const st = Math.max(1, Math.ceil(n / 5));
      for (let i = n - 1; i >= 0; i -= st) { const c = s.cells[i], r = cw * (i === n - 1 ? 0.9 : 0.5); ctx.globalAlpha = 0.7; ctx.drawImage(V.atlas.warm, V.cx(c) - r, V.cy(g, c) - r, r * 2, r * 2); }
      ctx.restore();
      if (k >= 1) { const c = s.cells[Math.floor(s.cells.length / 2)], e = (now - s.t0 - 600) / 1200; ctx.strokeStyle = `rgba(79,195,232,${1 - e})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(V.cx(c), V.cy(g, c), cw * (0.5 + e * 2.5), V.rh * (0.5 + e * 2.5), 0, 0, 7); ctx.stroke(); tag(V.cx(c), V.cy(g, c) - cw * 0.9 - e * 10, '封口', 'seal'); }
    }
    // floating short labels (救出 / 倒下 etc.)
    V.ripples = V.ripples.filter(r => now - r.t0 < 1200);
    for (const r of V.ripples) { const e = (now - r.t0) / 1200; ctx.globalAlpha = e < 0.6 ? 1 : 1 - (e - 0.6) / 0.4; tag(r.x, r.y - e * 26, r.text, r.icon); ctx.globalAlpha = 1; }
  }
  function tag(x, y, text, iconName) {
    ctx.font = 'bold 13px system-ui, "PingFang TC", "Noto Sans TC", sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width, w = tw + 26, h = 22;
    x = Math.max(4 + w / 2, Math.min(V.w - 4 - w / 2, x));
    ctx.fillStyle = 'rgba(20,14,10,.86)'; roundRect(x - w / 2, y - h / 2, w, h, 7); ctx.fill();
    ctx.strokeStyle = iconName === 'seal' ? PAL.line : iconName === 'saved' ? '#9fe0a0' : '#FF4B1F'; ctx.lineWidth = 1.5; ctx.stroke();
    if (iconName && iconName !== 'saved') ctx.drawImage(icon(iconName, 48), x - w / 2 + 3, y - 8, 16, 16);
    ctx.fillStyle = '#fff1c9'; ctx.fillText(text, x - w / 2 + 21, y + 1);
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  // ---------------------------------------------------------------- events -> view effects
  V.onEvent = (e, world, now) => {
    const g = world.g;
    switch (e.type) {
      case 'cut': if (e.t === T.PINE || e.t === T.BROAD) { const k = world.keepers.find(q => q.pid === e.pid); const dir = k && (k.c % W) > (e.c % W) ? -1 : 1; V.falls.push({ x: V.cx(e.c), y: V.cy(g, e.c) + V.rh * 0.38, t0: now, dir }); } break;
      case 'lost': if (e.chain && e.chain.length) V.chains.push({ chain: e.chain, at: e.at, from: e.from ?? -1, label: e.label, c: e.c, t0: now }); else V.ripples.push({ x: V.cx(e.c), y: V.cy(g, e.c) - V.cw, text: LABEL[e.label] || e.label, icon: e.label, t0: now }); V.markers.push(e.c); break;
      case 'k_down': if (e.chain && e.chain.length) V.chains.push({ chain: e.chain, at: -1, from: -1, label: e.label, c: e.c, t0: now }); else V.ripples.push({ x: V.cx(e.c), y: V.cy(g, e.c) - V.cw, text: LABEL[e.label] || '倒下', icon: e.label || 'down', t0: now }); break;
      case 'seal': if (e.cells && e.cells.length) V.seals.push({ cells: e.cells, t0: now }); break;
      case 'saved': { const ex = world.exits[0]; V.ripples.push({ x: V.cx(ex), y: V.cy(g, ex) - V.cw, text: '救出', icon: 'saved', t0: now }); break; }
      case 'heli': V.helis.push({ cells: e.cells, t0: now }); break;
      case 'flare': V.flares.push({ cells: e.cells, at: e.at, seg: world.seg }); break;
      case 'storm': V.storm = 1; break;
      case 'hikers': V.hsig.push({ c: e.c, t0: now, seg: world.seg }); break;
      case 'seg_start': V.storm = 0; V.dawn = 0; break;
      case 'dawn': V.dawnT0 = now; break;
    }
  };
  V.tick = (now) => { if (V.dawnT0) V.dawn = Math.min(1, (now - V.dawnT0) / 1600); };
  V.reset = () => { V.hsig = []; V.chains = []; V.seals = []; V.markers = []; V.falls = []; V.helis = []; V.flares = []; V.ripples = []; V.dawn = 0; V.dawnT0 = 0; V.storm = 0; V.curSeg = -1; V.keys.fill(-1); V.dirty = true; };
  return V;
}
