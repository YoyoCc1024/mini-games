// Input: drag anywhere (outside the hand) to steer, drag a card up to play / onto the flame to burn, horn button, keyboard on desktop.
import * as THREE from 'three';
import { roadAt } from '../sim/road.js';

export default {
  init(G) {
    this.G = G; G.input = this; this.steer = 0; this.keys = {}; this.pend = null;
    const cv = G.scene.renderer.domElement; let sp = null; // steering pointer
    const steerFrom = (e) => { this.steer = Math.max(-1, Math.min(1, (e.clientX - sp.x) / 120)); };
    cv.addEventListener('pointerdown', (e) => { if (G.mode !== 'run') return; G.audio && G.audio.unlock(); sp = { id: e.pointerId, x: e.clientX }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => { if (sp && e.pointerId === sp.id) steerFrom(e); });
    const end = (e) => { if (sp && e.pointerId === sp.id) { sp = null; this.steer = 0; } };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    // keyboard (v4): ← → steer, R horn, hold 1 = look back, 2 = burn, 3/4/5 = play card 1/2/3
    const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    addEventListener('keydown', (e) => {
      if (typing(e)) return; this.keys[e.key] = true; if (G.mode !== 'run') return;
      if (e.key === '1') { G.scene.lookBack = true; return; }
      if (e.repeat) return;
      if (e.key === 'r' || e.key === 'R') { G.hornQ = true; G.audio && G.audio.horn(); }
      else if (e.key === '2') this.pend = { burn: 0 };
      else if ('345'.includes(e.key)) this.pend = { play: { slot: +e.key - 3, tx: null } };
      else if (e.key === '6') G.skillCast = true;
      if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault();
    });
    addEventListener('keyup', (e) => { this.keys[e.key] = false; if (e.key === '1') G.scene.lookBack = false; });
    addEventListener('blur', () => { this.keys = {}; G.scene.lookBack = false; });
    // card drag
    const hand = document.getElementById('hand'), burn = document.getElementById('burn');
    let drag = null;
    hand.addEventListener('pointerdown', (e) => {
      const c = e.target.closest('.card'); if (!c || c.classList.contains('empty') || G.mode !== 'run') return;
      e.preventDefault(); e.stopPropagation(); G.audio && G.audio.unlock();
      drag = { el: c, id: e.pointerId, x0: e.clientX, y0: e.clientY, slot: +c.dataset.slot, t0: performance.now() }; c.classList.add('drag'); G.hud.dragging = true; hand.setPointerCapture(e.pointerId);
    });
    hand.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
      drag.el.style.transform = `translate(${dx}px,${dy}px) rotate(${dx * 0.05}deg) scale(${dy < -90 ? 1.12 : 1})`;
      drag.el.classList.toggle('armed', dy < -90);
      const b = burn.getBoundingClientRect(); const over = e.clientX > b.left - 20 && e.clientX < b.right + 20 && e.clientY > b.top - 30 && e.clientY < b.bottom + 20; burn.classList.toggle('hot', over); drag.overBurn = over;
    });
    const drop = (e) => {
      if (!drag || e.pointerId !== drag.id) return; const dy = e.clientY - drag.y0;
      if (drag.overBurn) this.pend = { burn: drag.slot };
      else if (dy < -90) this.pend = { play: { slot: drag.slot, tx: this.worldX(e.clientX, e.clientY) } };
      drag.el.classList.remove('drag', 'armed'); drag.el.style.transform = ''; burn.classList.remove('hot');
      if (this.pend) { drag.el.style.visibility = 'hidden'; G.audio && G.audio.ui(); }
      drag = null; G.hud.dragging = false; G.hud.handKey = '';
    };
    hand.addEventListener('pointerup', drop); hand.addEventListener('pointercancel', (e) => { if (drag) { drag.el.classList.remove('drag', 'armed'); drag.el.style.transform = ''; drag = null; G.hud.dragging = false; burn.classList.remove('hot'); } });
    // no zoom / scroll / context menu
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    this.ray = new THREE.Raycaster();
  },
  // screen point → world x on the road plane near the player (for aimed cards like ramp / grapple)
  worldX(cx, cy) {
    const G = this.G, p = G.world.players.find(q => q.pid === G.me); if (!p) return null;
    const v = new THREE.Vector2(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1); this.ray.setFromCamera(v, G.scene.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -roadAt(p.d).y); const hit = new THREE.Vector3();
    if (!this.ray.ray.intersectPlane(plane, hit)) return null; const r = roadAt(p.d); return Math.max(r.cx - r.w, Math.min(r.cx + r.w, hit.x));
  },
  take(G) {
    const k = this.keys; let s = this.steer; if (k.ArrowLeft) s = -1; if (k.ArrowRight) s = 1;
    const a = { pid: G.me, steer: s };
    if (this.pend) { Object.assign(a, this.pend); this.pend = null; }
    if (G.hornQ) { a.horn = true; G.hornQ = false; }
    if (G.pickQ != null) { a.pick = G.pickQ; G.pickQ = null; }
    if (G.skillCast) { a.skill = true; G.skillCast = false; }
    if (G.skillQ) { a.setSkill = G.skillQ; G.skillQ = null; }
    return a;
  },
};
