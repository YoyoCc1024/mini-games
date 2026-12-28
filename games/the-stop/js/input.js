// 輸入：鍵盤、滑鼠、觸控、手把，加上測試用的腳本輸入
const ACTS = ['attack', 'dodge', 'gear', 'stop', 'rewind', 'pause', 'confirm'];
const KEYMAP = {
  KeyJ: 'attack', KeyK: 'dodge', Space: 'dodge', KeyL: 'gear', KeyQ: 'stop', KeyE: 'rewind',
  Escape: 'pause', KeyP: 'pause', Enter: 'confirm', KeyF: 'rewind',
};

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.down = {}; this.pressed = {}; this.released = {};
    for (const a of ACTS) { this.down[a] = false; this.pressed[a] = false; this.released[a] = false; }
    this.raw = {};
    this.mx = 0; this.mz = 0;
    this.mouse = { x: 0, y: 0, active: false, moved: 0 };
    this.mode = 'kb'; // kb | touch | pad
    this.script = null; // 測試：{ mx, mz, acts:Set, aim:{x,z} }
    this.stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
    this.touchBtn = {};
    this.anyKey = false;

    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code); this.mode = 'kb'; this.anyKey = true;
      const a = KEYMAP[e.code]; if (a) this.raw[a] = true;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      const a = KEYMAP[e.code]; if (a) this.raw[a] = false;
    });
    addEventListener('blur', () => { this.keys.clear(); for (const a of ACTS) this.raw[a] = false; });
    canvas.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.active = true; this.mouse.moved = performance.now();
      if (this.mode !== 'touch') this.mode = 'kb';
    });
    canvas.addEventListener('mousedown', (e) => {
      if (this.mode === 'touch') return;
      this.anyKey = true;
      this.mouse.x = e.clientX; this.mouse.y = e.clientY; this.mouse.active = true; this.mouse.moved = performance.now();
      if (e.button === 0) this.raw.attack = true;
      if (e.button === 2) this.raw.gear = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.raw.attack = false;
      if (e.button === 2) this.raw.gear = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.bindTouch();
  }

  bindTouch() {
    const zone = document.getElementById('stickZone');
    const knob = document.getElementById('stickKnob');
    const base = document.getElementById('stickBase');
    this.knob = knob; this.base = base;
    if (!zone) return;
    const st = this.stick;
    const setKnob = () => {
      if (!knob) return;
      knob.style.transform = `translate(${st.x * 46}px, ${st.y * 46}px)`;
    };
    zone.addEventListener('touchstart', (e) => {
      this.mode = 'touch'; this.anyKey = true;
      document.body.classList.add('touch');
      const t = e.changedTouches[0];
      st.id = t.identifier; st.ox = t.clientX; st.oy = t.clientY; st.x = st.y = 0;
      if (base) { base.style.left = st.ox + 'px'; base.style.top = st.oy + 'px'; base.classList.add('on'); }
      setKnob(); e.preventDefault();
    }, { passive: false });
    zone.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) if (t.identifier === st.id) {
        let dx = (t.clientX - st.ox) / 46, dy = (t.clientY - st.oy) / 46;
        const l = Math.hypot(dx, dy);
        if (l > 1) { dx /= l; dy /= l; }
        st.x = dx; st.y = dy; setKnob();
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => {
      for (const t of e.changedTouches) if (t.identifier === st.id) {
        st.id = null; st.x = st.y = 0; setKnob(); base?.classList.remove('on');
      }
    };
    zone.addEventListener('touchend', end); zone.addEventListener('touchcancel', end);
    for (const b of document.querySelectorAll('[data-act]')) {
      const a = b.dataset.act;
      const on = (e) => { this.mode = 'touch'; this.anyKey = true; document.body.classList.add('touch'); this.touchBtn[a] = true; b.classList.add('on'); e.preventDefault(); };
      const off = (e) => { this.touchBtn[a] = false; b.classList.remove('on'); e.preventDefault(); };
      b.addEventListener('touchstart', on, { passive: false });
      b.addEventListener('touchend', off); b.addEventListener('touchcancel', off);
      b.addEventListener('mousedown', (e) => { this.touchBtn[a] = true; e.preventDefault(); });
      b.addEventListener('mouseup', () => { this.touchBtn[a] = false; });
      b.addEventListener('mouseleave', () => { this.touchBtn[a] = false; });
    }
    if (matchMedia('(pointer: coarse)').matches) { this.mode = 'touch'; document.body.classList.add('touch'); }
  }

  pollPad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected) continue;
      const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
      const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
      const any = Math.hypot(ax, ay) > 0.25 || p.buttons.some((x) => x.pressed);
      if (any) { this.mode = 'pad'; this.anyKey = true; }
      return {
        x: Math.abs(ax) > 0.18 ? ax : 0, y: Math.abs(ay) > 0.18 ? ay : 0,
        rx: p.axes[2] || 0, ry: p.axes[3] || 0,
        attack: b(2) || b(7), dodge: b(0) || b(6), gear: b(1) || b(5), stop: b(3), rewind: b(4),
        pause: b(9), confirm: b(0),
      };
    }
    return null;
  }

  // 每幀呼叫一次
  update() {
    let mx = 0, mz = 0;
    const k = this.keys;
    if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
    if (k.has('KeyW') || k.has('ArrowUp')) mz -= 1;
    if (k.has('KeyS') || k.has('ArrowDown')) mz += 1;
    const cur = {};
    for (const a of ACTS) cur[a] = !!this.raw[a] || !!this.touchBtn[a];
    if (this.stick.id !== null) { mx += this.stick.x; mz += this.stick.y; }
    const pad = this.pollPad();
    this.padAim = null;
    if (pad) {
      mx += pad.x; mz += pad.y;
      for (const a of ACTS) cur[a] = cur[a] || pad[a];
      if (Math.hypot(pad.rx, pad.ry) > 0.4) this.padAim = { x: pad.rx, z: pad.ry };
    }
    if (this.script) {
      mx = this.script.mx || 0; mz = this.script.mz || 0;
      for (const a of ACTS) cur[a] = !!this.script.acts?.has(a);
    }
    const l = Math.hypot(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    this.mx = mx; this.mz = mz;
    for (const a of ACTS) {
      this.pressed[a] = cur[a] && !this.down[a];
      this.released[a] = !cur[a] && this.down[a];
      this.down[a] = cur[a];
    }
  }
  // 吃掉一次按下（避免同一下觸發兩件事）
  eat(a) { const p = this.pressed[a]; this.pressed[a] = false; return p; }
}
