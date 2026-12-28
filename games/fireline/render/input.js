// Touch / mouse input (DESIGN 4): drag >= 12 px on the map = path (cut); drag from a tool
// slot = path with that tool (release on the tray or off the map = cancel); tap (< 10 px)
// = walk there (tap the keeper = stop); right click = stop.
// Tool strokes (review-2 must-fix 3): the way out of the tray is not part of the route. The
// route starts at the anchor = the first clear turn (> 40°), clear slowdown (< 35% of the peak
// speed) or rest (>= 120 ms) after the finger is over the map. The snap ring turns gold the
// moment the anchor is set. Released with no anchor (one straight flick) = the tool is armed at
// that cell: the next stroke on the map uses it (two-step gesture); a tap disarms it.
// While drawing: a snap ring 56 px above the finger shows which cell is under it, and the path is drawn dashed.
import { W, H, snapPath, straightLine, CFG } from '../sim/index.js';

export function createInput(G) {
  const I = { drag: null, dragTool: null, preview: null, armed: null, taps: [] };
  const canvas = G.view.canvas;
  const local = e => [e.clientX, e.clientY];
  function begin(e, tool, slotIdx) {
    if (G.mode !== 'play' || !G.world || G.world.phase !== 'play' || G.paused) return;
    G.audio.init();
    const [x, y] = local(e);
    // an armed tool (two-step gesture) applies to the next stroke that starts on the map
    let armedStart = false;
    if (!tool && I.armed) { tool = I.armed.tool; slotIdx = I.armed.slot; armedStart = true; }
    I.drag = { id: e.pointerId, x0: x, y0: y, t0: performance.now(), x, y, moved: false, tool: tool || null, slot: slotIdx, pts: [], cells: [], tr: [], peak: 0, anchored: armedStart, armedStart };
    I.dragTool = tool || null;
    if (!tool || armedStart) addPt(x, y);
  }
  function addPt(x, y) {
    const d = I.drag; if (!d) return;
    // sample the cell under the finger (cell coordinates); skip repeats
    const c = G.view.cellAt(x, y); if (c < 0) return;
    const p = [c % W, (c / W) | 0], last = d.pts[d.pts.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) { if (d.pts.length < 80) d.pts.push(p); }
    d.cells = d.tool === 'flare' ? straightLine(d.pts) : snapPath(d.pts, 40);
  }
  const ANG = Math.cos(40 * Math.PI / 180);
  function setAnchor(d, x, y) { d.anchored = true; d.anchorT = performance.now(); d.pts = []; addPt(x, y); G.audio.play('tap'); try { navigator.vibrate && navigator.vibrate(8); } catch (_) {} }
  // dwell without any move event: checked every frame from draw()
  function dwellCheck(now) {
    const d = I.drag; if (!d || !d.tool || d.anchored || !d.tr.length) return;
    if (now - d.lastMoveT >= 120 && overMap(d.x, d.y)) setAnchor(d, d.x, d.y);
  }
  function move(e) {
    const d = I.drag; if (!d || e.pointerId !== d.id) return;
    const [x, y] = local(e), now = performance.now();
    if (d.tool && !d.anchored) {
      if (overMap(x, y)) {
        const cw = G.view.cw, tr = d.tr;
        const prev = tr[tr.length - 1];
        if (prev && now - prev.t >= 120 && Math.hypot(x - prev.x, y - prev.y) < cw * 0.33) setAnchor(d, prev.x, prev.y); // rested, then moved on
        else if (prev) {
          const dt = Math.max(1, now - prev.t), sp = Math.hypot(x - prev.x, y - prev.y) / dt;
          // heading so far: from where the finger entered the map to the previous sample
          const e0 = tr[0], ox = prev.x - e0.x, oy = prev.y - e0.y, ol = Math.hypot(ox, oy);
          const sx = x - prev.x, sy = y - prev.y, sl = Math.hypot(sx, sy);
          if (ol >= cw * 0.5 && sl >= cw * 0.2 && (ox * sx + oy * sy) / (ol * sl) < ANG) setAnchor(d, prev.x, prev.y);      // clear turn
          else if (d.peak > 0 && tr.length >= 3 && sp < d.peak * 0.35 && sl < cw * 0.3) setAnchor(d, x, y);               // clear slowdown
          d.peak = Math.max(d.peak, sp);
        }
        if (!d.anchored) tr.push({ x, y, t: now });
      } else if (d.tr.length) d.tr = []; // back over the tray: start over
    }
    d.lastMoveT = now;
    d.x = x; d.y = y;
    if (!d.moved && Math.hypot(x - d.x0, y - d.y0) >= 12) d.moved = true;
    if (d.moved && (!d.tool || d.anchored)) addPt(x, y);
    I.preview = d.moved || d.tool ? { cells: d.tool && !d.anchored ? [] : d.cells, finger: [x, y], tool: d.tool, over: overMap(x, y), anchored: !!d.anchored } : null;
  }
  const overMap = (x, y) => y > G.view.top && y < G.view.h - G.view.bot && G.view.cellAt(x, y) >= 0;
  function end(e) {
    const d = I.drag; if (!d || e.pointerId !== d.id) return;
    I.drag = null; I.preview = null; I.dragTool = null;
    const [x, y] = local(e);
    if (d.tool) {
      if (d.armedStart && !d.moved) { I.armed = null; G.hud.slotKey = ''; return; } // tap while armed: disarm
      if (!overMap(x, y)) { if (d.armedStart) { I.armed = null; G.hud.slotKey = ''; } return; } // released on the tray / off the map: cancel
      if (!d.anchored) { // one straight flick out of the tray: arm the tool here, the next stroke uses it
        const c = G.view.cellAt(x, y); I.armed = { tool: d.tool, slot: d.slot, c, t0: performance.now() }; G.audio.play('tap'); return;
      }
      I.armed = null;
      if (!d.pts.length) return;
      G.sendInput({ k: 'path', c: d.pts.slice(0, 80), tool: d.tool });
      G.tutorialDone = true;
      return;
    }
    if (d.moved && d.pts.length) { G.sendInput({ k: 'path', c: d.pts.slice(0, 80), tool: null }); G.tutorialDone = true; return; }
    if (!d.moved) {
      const c = G.view.cellAt(x, y);
      // tap feedback (should-fix 5): a ring at the tapped cell + a short knock
      if (c >= 0) { G.sendInput({ k: 'tap', x: c % W, y: (c / W) | 0 }); I.taps.push({ c, t0: performance.now() }); if (I.taps.length > 4) I.taps.shift(); G.audio.play('tap'); }
    }
  }
  function cancel(e) { if (I.drag && e.pointerId === I.drag.id) { I.drag = null; I.preview = null; I.dragTool = null; } }
  canvas.addEventListener('pointerdown', e => { if (e.button === 2) return; e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch (_) {} begin(e, null); });
  window.addEventListener('pointermove', e => { if (I.drag) { e.preventDefault(); move(e); } }, { passive: false });
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', cancel);
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); const w = G.world; if (!w || w.phase !== 'play') return; const k = w.keepers.find(q => q.pid === G.me); if (k) G.sendInput({ k: 'tap', x: k.c % W, y: (k.c / W) | 0 }); });
  // tool slots: drag a tool out onto the map
  for (const el of document.querySelectorAll('.slot')) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      const w = G.world; if (!w) return; const k = w.keepers.find(q => q.pid === G.me); const s = k && k.tools[+el.dataset.i];
      if (!s || s.n <= 0) return;
      try { el.releasePointerCapture(e.pointerId); } catch (_) {}
      begin(e, s.k, +el.dataset.i);
      G.hud.slotKey = '';
    });
  }
  // keyboard (optional): M = mute, Esc = pause
  window.addEventListener('keydown', e => { if (e.key === 'm' || e.key === 'M') { G.audio.init(); G.audio.setMute(!G.audio.muted); G.hud.syncMute(); } if (e.key === 'Escape' && G.mode === 'play') G.togglePause(); });
  // ---------------------------------------------------------------- preview drawing (called by main after the view)
  I.draw = (ctx) => {
    const now = performance.now(); dwellCheck(now);
    if (I.drag && I.drag.tool && I.preview) { I.preview.anchored = !!I.drag.anchored; if (I.drag.anchored) I.preview.cells = I.drag.cells; }
    const V = G.view, w = G.world; if (!w) return;
    const d = V.dpr; ctx.setTransform(d, 0, 0, d, 0, 0);
    // tap rings
    for (const tp of I.taps) { const k = (now - tp.t0) / 450; if (k > 1) continue; const x = V.cx(tp.c), y = V.cy(w.g, tp.c); ctx.strokeStyle = `rgba(255,241,201,${0.9 * (1 - k)})`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.ellipse(x, y, 6 + k * V.cw * 0.6, (6 + k * V.cw * 0.6) * 0.6, 0, 0, 7); ctx.stroke(); }
    // an armed tool waits at its cell
    if (I.armed && !I.drag) {
      if (G.mode !== 'play' || w.phase !== 'play') I.armed = null;
      else { const x = V.cx(I.armed.c), y = V.cy(w.g, I.armed.c), pu = 1 + 0.12 * Math.sin(now / 160); ctx.strokeStyle = '#FFD36B'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, V.cw * 0.42 * pu, 0, 7); ctx.stroke(); const img = G.icons && G.icons[I.armed.tool]; if (img) ctx.drawImage(img, x - 12, y - 34, 24, 24); }
    }
    const p = I.preview; if (!p) return;
    if (p.cells.length) {
      ctx.save(); ctx.strokeStyle = p.tool === 'water' ? '#4FC3E8' : p.tool === 'torch' ? '#ff8a2a' : p.tool === 'flare' ? '#ff5a3a' : '#FFF1C9'; ctx.lineWidth = 3; ctx.setLineDash([7, 6]); ctx.globalAlpha = p.over || !p.tool ? 0.95 : 0.35;
      ctx.beginPath(); p.cells.forEach((c, i) => { const x = V.cx(c), y = V.cy(w.g, c); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke(); ctx.restore();
    }
    // snap ring 56 px above the finger: shows the cell under the finger
    const [fx, fy] = p.finger, c = V.cellAt(fx, fy);
    const rx = fx, ry = fy - 56;
    ctx.save(); ctx.fillStyle = 'rgba(14,20,38,.75)'; ctx.beginPath(); ctx.arc(rx, ry, 22, 0, 7); ctx.fill();
    // the ring turns gold (and flashes) the moment a tool route's start is fixed
    const anc = p.tool && p.anchored, fl = anc && I.drag && now - (I.drag.anchorT || 0) < 250;
    if (anc) { ctx.fillStyle = fl ? 'rgba(255,211,107,.7)' : 'rgba(255,211,107,.28)'; ctx.fill(); }
    ctx.strokeStyle = anc ? '#FFD36B' : c >= 0 ? '#FFF1C9' : 'rgba(255,255,255,.3)'; ctx.lineWidth = anc ? 3.5 : 2; ctx.stroke();
    if (c >= 0) { ctx.strokeStyle = '#FFD36B'; ctx.lineWidth = 2; ctx.strokeRect(rx - V.cw * 0.4, ry - V.rh * 0.4, V.cw * 0.8, V.rh * 0.8); ctx.strokeStyle = 'rgba(255,211,107,.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(V.ox + (c % W) * V.cw + 1, V.cyTop(w.g, c) + 1, V.cw - 2, V.rh - 2); }
    if (p.tool) { const img = G.icons && G.icons[p.tool]; if (img) ctx.drawImage(img, rx - 12, ry - 12, 24, 24); }
    ctx.restore();
  };
  return I;
}
