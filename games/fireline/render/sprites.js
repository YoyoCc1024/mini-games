// Procedural paper-cut sprite atlas (DESIGN 5.3 #4). Everything is drawn once at boot (and
// again when the cell size changes) into small offscreen canvases: trees (3 pines, 2 broad
// leaf, brush, grass tufts; 3 sway frames each), burnt trunks, stumps, house, shed, well,
// gas canister, fire tongues (6 frames), light/glow blobs, tool and label icons.
export const PAL = {
  night: '#0E1426', dawn: '#F2B8A0', pine: '#1F3A34', broad: '#2E5040', grass: '#5A6B3A', rock: '#4A4F5C',
  line: '#E8C27A', water: '#4FC3E8', fire: '#FF4B1F', core: '#FFD36B', lantern: '#FFF1C9', black: '#1A1614',
};
const mk = (w, h) => { const c = (typeof OffscreenCanvas !== 'undefined' && false) ? new OffscreenCanvas(w, h) : document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(1234567);

// paper cut look: fill, thin light stroke, dark drop shadow 2px to the lower right
function paper(ctx, path, fill, s, stroke = 'rgba(255,248,230,.55)') {
  ctx.save(); ctx.translate(2 * s, 2 * s); ctx.fillStyle = 'rgba(0,0,0,.45)'; path(); ctx.fill(); ctx.restore();
  ctx.fillStyle = fill; path(); ctx.fill();
  ctx.lineWidth = Math.max(0.8, 0.9 * s); ctx.strokeStyle = stroke; path(); ctx.stroke();
}

export function buildAtlas(cw, dpr) {
  const S = cw * dpr, s = dpr; // S: cell width in device px
  const A = { S, cw, dpr, pine: [], broad: [], brush: [], grass: [], fire: [], fireLow: [] };
  // ---- pines (B2): >= 1.6 cells tall, 3 stacked triangles, lit on the left / dark on the right
  for (let v = 0; v < 3; v++) {
    A.pine.push([]);
    const layers = 3, hh = S * (1.6 + v * 0.12), ww = S * (0.82 + v * 0.06);
    for (let f = 0; f < 3; f++) {
      const c = mk(S * 1.3, hh + S * 0.3), x = c.getContext('2d'); const cx = c.width / 2, base = c.height - S * 0.12;
      const sway = (f - 1) * S * 0.04;
      x.fillStyle = '#2a1c14'; x.fillRect(cx - S * 0.05, base - S * 0.25, S * 0.1, S * 0.25);
      for (let i = 0; i < layers; i++) {
        const t = i / layers, w = ww * (1 - t * 0.5), y0 = base - S * 0.18 - (hh - S * 0.25) * t * 0.92, y1 = y0 - hh * 0.46, sw = sway * (t + 0.3);
        const lit = ['#3f6a5a', '#467363', '#4d7b6a'][i], dark = ['#1d3a31', '#213f36', '#25453b'][i];
        // drop shadow, dark full triangle, lit left half, light paper edge
        x.save(); x.translate(2 * s, 2 * s); x.fillStyle = 'rgba(0,0,0,.45)'; x.beginPath(); x.moveTo(cx - w / 2, y0); x.lineTo(cx + sw, y1); x.lineTo(cx + w / 2, y0); x.closePath(); x.fill(); x.restore();
        x.fillStyle = dark; x.beginPath(); x.moveTo(cx - w / 2, y0); x.lineTo(cx + sw, y1); x.lineTo(cx + w / 2, y0); x.quadraticCurveTo(cx, y0 - S * 0.06, cx - w / 2, y0); x.fill();
        x.fillStyle = lit; x.beginPath(); x.moveTo(cx - w / 2, y0); x.lineTo(cx + sw, y1); x.lineTo(cx + sw * 0.5 - w * 0.04, y0 - S * 0.03); x.quadraticCurveTo(cx - w * 0.25, y0 - S * 0.05, cx - w / 2, y0); x.fill();
        x.lineWidth = Math.max(0.8, 0.9 * s); x.strokeStyle = 'rgba(200,220,240,.5)'; x.beginPath(); x.moveTo(cx - w / 2, y0); x.lineTo(cx + sw, y1); x.stroke();
        x.strokeStyle = 'rgba(0,0,0,.35)'; x.beginPath(); x.moveTo(cx + sw, y1); x.lineTo(cx + w / 2, y0); x.stroke();
      }
      A.pine[v].push(c);
    }
  }
  // ---- broad leaf: round paper clumps
  for (let v = 0; v < 2; v++) {
    A.broad.push([]);
    for (let f = 0; f < 3; f++) {
      const c = mk(S * 1.4, S * 1.85), x = c.getContext('2d'); const cx = c.width / 2, base = c.height - S * 0.12, sw = (f - 1) * S * 0.03;
      x.fillStyle = '#2a1c14'; x.fillRect(cx - S * 0.06, base - S * 0.55, S * 0.12, S * 0.55);
      const blobs = v ? [[0, 1.0, 0.4], [-0.25, 0.75, 0.3], [0.25, 0.78, 0.3], [0, 1.35, 0.26]] : [[0, 1.0, 0.36], [-0.24, 0.78, 0.31], [0.22, 0.72, 0.28], [0.02, 1.32, 0.26]];
      blobs.forEach(([bx, by, r], i) => { const cxx = cx + bx * S + sw * by, cyy = base - by * S; paper(x, () => { x.beginPath(); x.arc(cxx, cyy, r * S, 0, 7); }, ['#2f5444', '#355c4a', '#3b6450', '#31574a'][i], s); x.fillStyle = 'rgba(160,200,180,.22)'; x.beginPath(); x.arc(cxx - r * S * 0.3, cyy - r * S * 0.3, r * S * 0.55, 0, 7); x.fill(); });
      A.broad[v].push(c);
    }
  }
  // ---- brush + grass tufts
  for (let f = 0; f < 3; f++) {
    const c = mk(S, S * 0.7), x = c.getContext('2d'), base = c.height - S * 0.08, sw = (f - 1) * S * 0.03;
    [[0.3, 0.2], [0.55, 0.24], [0.75, 0.18]].forEach(([bx, r], i) => paper(x, () => { x.beginPath(); x.arc(bx * S + sw, base - r * S * 0.9, r * S, 0, 7); }, ['#4a5a33', '#556838', '#4e6034'][i], s));
    A.brush.push(c);
    const g = mk(S, S * 0.5), y = g.getContext('2d'), gb = g.height - 2 * s;
    y.strokeStyle = '#7d8f4c'; y.lineWidth = 1.4 * s; y.lineCap = 'round';
    for (let i = 0; i < 7; i++) { const gx = S * (0.12 + i * 0.12), h = S * (0.18 + (i * 37 % 10) / 50); y.beginPath(); y.moveTo(gx, gb); y.quadraticCurveTo(gx + sw, gb - h * 0.6, gx + sw * 2 + (i % 2 ? 2 : -2) * s, gb - h); y.stroke(); }
    A.grass.push(g);
  }
  // ---- burnt trunk, stump
  { const c = mk(S * 0.8, S * 1.4), x = c.getContext('2d'), cx = c.width / 2, b = c.height - S * 0.1;
    x.strokeStyle = '#0b0807'; x.lineWidth = S * 0.12; x.lineCap = 'round'; x.beginPath(); x.moveTo(cx, b); x.lineTo(cx + S * 0.03, b - S * 1.1); x.moveTo(cx, b - S * 0.6); x.lineTo(cx + S * 0.25, b - S * 0.85); x.moveTo(cx, b - S * 0.4); x.lineTo(cx - S * 0.2, b - S * 0.6); x.stroke();
    x.fillStyle = '#ff6a2a'; for (let i = 0; i < 4; i++) { x.fillRect(cx - S * 0.05 + (i % 2) * S * 0.06, b - S * (0.2 + i * 0.25), 1.6 * s, 1.6 * s); }
    A.trunk = c; }
  { const c = mk(S * 0.6, S * 0.45), x = c.getContext('2d'), cx = c.width / 2, b = c.height - S * 0.08;
    x.fillStyle = '#6a4a2c'; x.fillRect(cx - S * 0.12, b - S * 0.18, S * 0.24, S * 0.18); x.fillStyle = '#c9a26a'; x.beginPath(); x.ellipse(cx, b - S * 0.18, S * 0.12, S * 0.05, 0, 0, 7); x.fill(); A.stump = c; }
  // ---- falling tree (single frame, rotated at draw time)
  A.fall = A.pine[0][1];
  // ---- house (lit / dark), shed, well, gas
  const house = (lit) => { const c = mk(S * 1.2, S * 1.3), x = c.getContext('2d'), cx = c.width / 2, b = c.height - S * 0.1;
    paper(x, () => { x.beginPath(); x.rect(cx - S * 0.42, b - S * 0.6, S * 0.84, S * 0.6); }, '#5b4636', s);
    paper(x, () => { x.beginPath(); x.moveTo(cx - S * 0.55, b - S * 0.55); x.lineTo(cx, b - S * 1.08); x.lineTo(cx + S * 0.55, b - S * 0.55); x.closePath(); }, '#3a2b22', s);
    x.fillStyle = lit ? PAL.lantern : '#1c1712'; x.fillRect(cx - S * 0.26, b - S * 0.42, S * 0.16, S * 0.16); x.fillRect(cx + S * 0.1, b - S * 0.42, S * 0.16, S * 0.16);
    x.fillStyle = lit ? '#e8b060' : '#2a211a'; x.fillRect(cx - S * 0.07, b - S * 0.3, S * 0.14, S * 0.3); return c; };
  A.house = house(true); A.houseDark = house(false);
  { const c = mk(S, S), x = c.getContext('2d'), cx = c.width / 2, b = c.height - S * 0.1;
    paper(x, () => { x.beginPath(); x.rect(cx - S * 0.3, b - S * 0.42, S * 0.6, S * 0.42); }, '#6e5238', s);
    paper(x, () => { x.beginPath(); x.moveTo(cx - S * 0.38, b - S * 0.38); x.lineTo(cx + S * 0.38, b - S * 0.5); x.lineTo(cx + S * 0.38, b - S * 0.6); x.lineTo(cx - S * 0.38, b - S * 0.5); x.closePath(); }, '#8a6a40', s);
    x.fillStyle = PAL.line; x.beginPath(); x.arc(cx, b - S * 0.22, S * 0.08, 0, 7); x.fill(); A.shed = c; }
  { const c = mk(S, S * 0.8), x = c.getContext('2d'), cx = c.width / 2, b = c.height - S * 0.15;
    paper(x, () => { x.beginPath(); x.ellipse(cx, b - S * 0.08, S * 0.3, S * 0.16, 0, 0, 7); }, '#6d7180', s);
    x.fillStyle = '#173a4a'; x.beginPath(); x.ellipse(cx, b - S * 0.1, S * 0.2, S * 0.09, 0, 0, 7); x.fill();
    x.fillStyle = PAL.water; x.globalAlpha = 0.7; x.beginPath(); x.ellipse(cx - S * 0.05, b - S * 0.12, S * 0.07, S * 0.03, 0, 0, 7); x.fill(); x.globalAlpha = 1;
    x.strokeStyle = '#3a2b22'; x.lineWidth = 2 * s; x.beginPath(); x.moveTo(cx - S * 0.28, b - S * 0.1); x.lineTo(cx - S * 0.28, b - S * 0.6); x.lineTo(cx + S * 0.28, b - S * 0.6); x.lineTo(cx + S * 0.28, b - S * 0.1); x.stroke(); A.well = c; }
  { const c = mk(S * 0.6, S * 0.7), x = c.getContext('2d'), cx = c.width / 2, b = c.height - S * 0.08;
    paper(x, () => { x.beginPath(); x.roundRect ? x.roundRect(cx - S * 0.16, b - S * 0.48, S * 0.32, S * 0.48, S * 0.08) : x.rect(cx - S * 0.16, b - S * 0.48, S * 0.32, S * 0.48); }, '#b8322a', s);
    x.fillStyle = '#e9e2d0'; x.fillRect(cx - S * 0.12, b - S * 0.32, S * 0.24, S * 0.08); x.fillStyle = '#555'; x.fillRect(cx - S * 0.05, b - S * 0.56, S * 0.1, S * 0.08); A.gas = c; }
  // ---- fire tongues: 6 frames, upward curling pointed tongues (outer red-orange, core yellow)
  for (let f = 0; f < 6; f++) {
    const c = mk(S * 0.6, S * 1.2), x = c.getContext('2d'), cx = c.width / 2, b = c.height - 1;
    const ph = f / 6 * Math.PI * 2, wob = Math.sin(ph) * S * 0.06, h = c.height * (0.85 + 0.12 * Math.sin(ph * 2));
    const tongue = (w, hh, col, dx) => { x.fillStyle = col; x.beginPath(); x.moveTo(cx - w, b); x.bezierCurveTo(cx - w * 1.1, b - hh * 0.45, cx + dx - w * 0.2, b - hh * 0.7, cx + dx + wob, b - hh); x.bezierCurveTo(cx + dx + w * 0.4, b - hh * 0.6, cx + w * 1.15, b - hh * 0.4, cx + w, b); x.closePath(); x.fill(); };
    tongue(S * 0.22, h, PAL.fire, S * 0.05);
    tongue(S * 0.14, h * 0.7, '#ff8a2a', S * 0.03);
    tongue(S * 0.07, h * 0.42, PAL.core, 0);
    A.fire.push(c);
  }
  // ---- glow blobs (pre-rendered radial gradients; never created per frame)
  const glow = (r, stops) => { const c = mk(r * 2, r * 2), x = c.getContext('2d'); const g = x.createRadialGradient(r, r, 0, r, r, r); stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, r * 2, r * 2); return c; };
  A.light = glow(64, [[0, 'rgba(0,0,0,1)'], [0.5, 'rgba(0,0,0,.65)'], [1, 'rgba(0,0,0,0)']]);
  A.warm = glow(64, [[0, 'rgba(255,170,80,.55)'], [0.4, 'rgba(255,138,61,.24)'], [1, 'rgba(255,138,61,0)']]); // A1 warm edge #FF8A3D -> transparent
  A.lantern = glow(32, [[0, 'rgba(255,230,160,.7)'], [0.35, 'rgba(255,170,80,.25)'], [1, 'rgba(255,138,61,0)']]);
  A.blue = glow(32, [[0, 'rgba(180,230,255,.9)'], [0.5, 'rgba(79,195,232,.4)'], [1, 'rgba(79,195,232,0)']]);
  A.smoke = glow(32, [[0, 'rgba(120,120,130,.5)'], [1, 'rgba(90,90,100,0)']]);
  return A;
}

// ---------------------------------------------------------------- icons (for DOM: data URLs)
const ICON_CACHE = {};
export function icon(name, size = 48) {
  const key = name + size; if (ICON_CACHE[key]) return ICON_CACHE[key];
  const c = mk(size, size), x = c.getContext('2d'), s = size / 48;
  x.lineCap = 'round'; x.lineJoin = 'round';
  const P = { ...PAL };
  const draw = {
    water() { x.fillStyle = '#7a5a3a'; x.beginPath(); x.ellipse(24 * s, 28 * s, 13 * s, 15 * s, 0, 0, 7); x.fill(); x.fillStyle = P.water; x.beginPath(); x.ellipse(24 * s, 31 * s, 9 * s, 10 * s, 0, 0, 7); x.fill(); x.fillStyle = '#4a3422'; x.fillRect(20 * s, 8 * s, 8 * s, 8 * s); x.fillStyle = '#d9f4ff'; x.beginPath(); x.arc(20 * s, 28 * s, 2.5 * s, 0, 7); x.fill(); },
    torch() { x.strokeStyle = '#8a6440'; x.lineWidth = 5 * s; x.beginPath(); x.moveTo(17 * s, 42 * s); x.lineTo(28 * s, 20 * s); x.stroke(); x.fillStyle = P.fire; x.beginPath(); x.moveTo(24 * s, 22 * s); x.quadraticCurveTo(22 * s, 8 * s, 33 * s, 4 * s); x.quadraticCurveTo(30 * s, 12 * s, 37 * s, 18 * s); x.quadraticCurveTo(33 * s, 26 * s, 24 * s, 22 * s); x.fill(); x.fillStyle = P.core; x.beginPath(); x.arc(30 * s, 17 * s, 3.5 * s, 0, 7); x.fill(); x.fillStyle = '#4FC3E8'; x.beginPath(); x.arc(26 * s, 21 * s, 2 * s, 0, 7); x.fill(); },
    saw() { x.fillStyle = '#d24a2a'; x.fillRect(8 * s, 18 * s, 16 * s, 14 * s); x.fillStyle = '#c7ccd6'; x.beginPath(); x.moveTo(24 * s, 20 * s); x.lineTo(42 * s, 22 * s); x.quadraticCurveTo(45 * s, 25 * s, 42 * s, 28 * s); x.lineTo(24 * s, 30 * s); x.fill(); x.fillStyle = '#555'; for (let i = 0; i < 6; i++) x.fillRect((26 + i * 3) * s, 19 * s, 1.5 * s, 2 * s); x.strokeStyle = '#333'; x.lineWidth = 3 * s; x.beginPath(); x.arc(14 * s, 18 * s, 6 * s, Math.PI, 0); x.stroke(); },
    flare() { x.fillStyle = '#c23a2a'; x.fillRect(19 * s, 20 * s, 10 * s, 22 * s); x.fillStyle = '#eee'; x.fillRect(19 * s, 28 * s, 10 * s, 3 * s); x.fillStyle = P.core; x.beginPath(); x.arc(24 * s, 14 * s, 7 * s, 0, 7); x.fill(); x.fillStyle = '#ff5a3a'; x.beginPath(); x.arc(24 * s, 14 * s, 4 * s, 0, 7); x.fill(); x.strokeStyle = 'rgba(255,211,107,.7)'; x.lineWidth = 2 * s; for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; x.beginPath(); x.moveTo((24 + Math.cos(a) * 9) * s, (14 + Math.sin(a) * 9) * s); x.lineTo((24 + Math.cos(a) * 13) * s, (14 + Math.sin(a) * 13) * s); x.stroke(); } },
    gap() { x.strokeStyle = P.line; x.lineWidth = 6 * s; x.beginPath(); x.moveTo(6 * s, 30 * s); x.lineTo(19 * s, 30 * s); x.moveTo(29 * s, 30 * s); x.lineTo(42 * s, 30 * s); x.stroke(); x.fillStyle = P.fire; x.beginPath(); x.moveTo(24 * s, 38 * s); x.quadraticCurveTo(17 * s, 22 * s, 24 * s, 10 * s); x.quadraticCurveTo(31 * s, 22 * s, 24 * s, 38 * s); x.fill(); },
    spot() { x.strokeStyle = P.core; x.lineWidth = 2.5 * s; x.setLineDash([3 * s, 3 * s]); x.beginPath(); x.moveTo(8 * s, 36 * s); x.quadraticCurveTo(22 * s, 2 * s, 38 * s, 30 * s); x.stroke(); x.setLineDash([]); x.fillStyle = P.fire; x.beginPath(); x.arc(38 * s, 32 * s, 5 * s, 0, 7); x.fill(); x.beginPath(); x.arc(8 * s, 38 * s, 4 * s, 0, 7); x.fill(); },
    wind() { x.strokeStyle = '#cfd8e8'; x.lineWidth = 4 * s; x.beginPath(); x.moveTo(6 * s, 18 * s); x.lineTo(32 * s, 18 * s); x.quadraticCurveTo(42 * s, 18 * s, 38 * s, 10 * s); x.moveTo(6 * s, 28 * s); x.lineTo(38 * s, 28 * s); x.quadraticCurveTo(46 * s, 30 * s, 40 * s, 38 * s); x.stroke(); },
    backfire() { x.fillStyle = '#ff8a2a'; x.beginPath(); x.moveTo(12 * s, 40 * s); x.quadraticCurveTo(6 * s, 22 * s, 16 * s, 8 * s); x.quadraticCurveTo(22 * s, 24 * s, 12 * s, 40 * s); x.fill(); x.fillStyle = P.fire; x.beginPath(); x.moveTo(36 * s, 40 * s); x.quadraticCurveTo(42 * s, 22 * s, 32 * s, 8 * s); x.quadraticCurveTo(26 * s, 24 * s, 36 * s, 40 * s); x.fill(); x.fillStyle = '#4FC3E8'; x.beginPath(); x.arc(12 * s, 36 * s, 3 * s, 0, 7); x.fill(); },
    lightning() { x.fillStyle = '#eaf6ff'; x.beginPath(); x.moveTo(28 * s, 4 * s); x.lineTo(14 * s, 26 * s); x.lineTo(23 * s, 26 * s); x.lineTo(18 * s, 44 * s); x.lineTo(34 * s, 20 * s); x.lineTo(25 * s, 20 * s); x.closePath(); x.fill(); },
    smoke() { x.fillStyle = '#8b8f9a'; [[16, 30, 9], [27, 24, 11], [34, 34, 8], [22, 16, 7]].forEach(([a, b, r]) => { x.beginPath(); x.arc(a * s, b * s, r * s, 0, 7); x.fill(); }); },
    timeout() { x.fillStyle = '#c99a3a'; x.beginPath(); x.moveTo(14 * s, 34 * s); x.quadraticCurveTo(14 * s, 10 * s, 24 * s, 8 * s); x.quadraticCurveTo(34 * s, 10 * s, 34 * s, 34 * s); x.closePath(); x.fill(); x.fillStyle = '#6a4a1a'; x.fillRect(10 * s, 34 * s, 28 * s, 4 * s); x.beginPath(); x.arc(24 * s, 41 * s, 3 * s, 0, 7); x.fill(); },
    down() { x.fillStyle = PAL.lantern; x.beginPath(); x.arc(14 * s, 30 * s, 6 * s, 0, 7); x.fill(); x.fillStyle = '#8b8f9a'; x.fillRect(20 * s, 26 * s, 22 * s, 8 * s); },
    gas() { x.fillStyle = '#b8322a'; x.fillRect(16 * s, 14 * s, 16 * s, 26 * s); x.fillStyle = '#eee'; x.fillRect(16 * s, 22 * s, 16 * s, 4 * s); x.fillStyle = P.core; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; x.beginPath(); x.moveTo(24 * s, 27 * s); x.lineTo((24 + Math.cos(a) * 22) * s, (27 + Math.sin(a) * 22) * s); x.lineTo((24 + Math.cos(a + 0.2) * 14) * s, (27 + Math.sin(a + 0.2) * 14) * s); x.fill(); } x.fillStyle = '#b8322a'; x.fillRect(18 * s, 16 * s, 12 * s, 22 * s); },
    axe() { x.strokeStyle = '#8a6440'; x.lineWidth = 4 * s; x.beginPath(); x.moveTo(14 * s, 42 * s); x.lineTo(30 * s, 10 * s); x.stroke(); x.fillStyle = '#dfe4ec'; x.beginPath(); x.moveTo(26 * s, 8 * s); x.lineTo(42 * s, 10 * s); x.quadraticCurveTo(44 * s, 20 * s, 36 * s, 26 * s); x.lineTo(24 * s, 18 * s); x.closePath(); x.fill(); x.strokeStyle = '#1b1f2a'; x.lineWidth = 1.5 * s; x.stroke(); },
    noline() { x.strokeStyle = '#8a6440'; x.lineWidth = 4 * s; x.beginPath(); x.moveTo(6 * s, 28 * s); x.lineTo(36 * s, 28 * s); x.stroke(); x.fillStyle = '#c7ccd6'; x.beginPath(); x.moveTo(34 * s, 18 * s); x.lineTo(44 * s, 20 * s); x.lineTo(44 * s, 36 * s); x.lineTo(34 * s, 38 * s); x.closePath(); x.fill(); x.strokeStyle = '#FF3D7F'; x.lineWidth = 4.5 * s; x.beginPath(); x.moveTo(8 * s, 42 * s); x.lineTo(40 * s, 8 * s); x.stroke(); },
    qaxe() { x.globalAlpha = 0.35; x.strokeStyle = '#2e1f14'; x.lineWidth = 4 * s; x.beginPath(); x.moveTo(12 * s, 42 * s); x.lineTo(26 * s, 14 * s); x.stroke(); x.fillStyle = '#2e1f14'; x.beginPath(); x.moveTo(22 * s, 12 * s); x.lineTo(36 * s, 14 * s); x.quadraticCurveTo(38 * s, 22 * s, 31 * s, 27 * s); x.lineTo(21 * s, 20 * s); x.closePath(); x.fill(); x.globalAlpha = 0.6; x.fillStyle = '#e8c27a'; x.font = `700 ${18 * s}px system-ui,sans-serif`; x.textAlign = 'center'; x.fillText('?', 36 * s, 42 * s); x.globalAlpha = 1; },
    saved() { x.fillStyle = '#9fe0a0'; x.beginPath(); x.arc(24 * s, 24 * s, 16 * s, 0, 7); x.fill(); },
    seal() { x.strokeStyle = P.line; x.lineWidth = 6 * s; x.beginPath(); x.arc(24 * s, 24 * s, 15 * s, 0, 7); x.stroke(); x.strokeStyle = P.water; x.lineWidth = 2 * s; x.beginPath(); x.arc(24 * s, 24 * s, 20 * s, 0, 7); x.stroke(); },
  };
  (draw[name] || draw.gap)();
  ICON_CACHE[key] = c; return c;
}
export const iconURL = (name, size = 48) => icon(name, size).toDataURL();
export { rnd };
