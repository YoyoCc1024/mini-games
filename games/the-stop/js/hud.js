// 介面：血量、能量、對話框、選單
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const gearSVG = (fill) => {
  // 齒輪形狀的生命：fill = 0, 0.5, 1
  const teeth = [];
  for (let i = 0; i < 8; i++) { const a = i * 45; teeth.push(`<rect x="10.5" y="0" width="5" height="6" rx="1" transform="rotate(${a} 13 13)"/>`); }
  const clip = fill === 0.5 ? '<clipPath id="hh"><rect x="0" y="0" width="13" height="26"/></clipPath>' : '';
  const body = `<g>${teeth.join('')}<circle cx="13" cy="13" r="9.5"/></g>`;
  return `<svg viewBox="0 0 26 26"><defs>${clip}</defs>
    <g fill="#2a2140" stroke="#8a5a22" stroke-width="1">${body}</g>
    ${fill > 0 ? `<g fill="#ff5f7a" ${fill === 0.5 ? 'clip-path="url(#hh)"' : ''}>${body}</g>` : ''}
    <circle cx="13" cy="13" r="3.2" fill="#f3e6c8" opacity=".9"/></svg>`;
};

export class Hud {
  constructor(game) {
    this.game = game;
    this.el = { hud: $('#hud'), hearts: $('#hearts'), en: $('#energy i'), enBox: $('#energy'), sand: $('#sandN'), mem: $('#memV'), memBox: $('#memN'),
      prompt: $('#prompt'), hint: $('#hint'), toast: $('#toast'), dialog: $('#dialog'), menu: $('#menu'), slots: $('#slots'), stop: $('#stopOverlay'),
      hurt: $('#hurtOverlay'), fade: $('#fade'), boss: $('#bossBar'), sub: $('#subtitle') };
    this.lastHearts = '';
    $('#pauseBtn').addEventListener('click', () => game.togglePause());
    this.el.dialog.addEventListener('pointerdown', (e) => { e.preventDefault(); this.advance(); });
    addEventListener('keydown', (e) => this.menuKey(e));
    this.menuSel = 0;
  }
  show(on) { this.el.hud.classList.toggle('hide', !on); }
  update(p, save, ab) {
    const full = Math.floor(p.hp / 2), half = p.hp % 2 >= 1 ? 1 : 0, cnt = Math.ceil(p.hpMax / 2);
    const key = `${p.hp}/${p.hpMax}`;
    if (key !== this.lastHearts) {
      this.lastHearts = key;
      let h = '';
      for (let i = 0; i < cnt; i++) h += `<div class="heart">${gearSVG(i < full ? 1 : i === full && half ? 0.5 : 0)}</div>`;
      this.el.hearts.innerHTML = h;
    }
    this.el.en.style.width = (p.en / p.enMax * 100) + '%';
    this.el.sand.textContent = save.sand;
    const m = save.memories.length;
    this.el.memBox.classList.toggle('hide', m === 0);
    this.el.mem.textContent = `${m}/12`;
    const sk = `${save.abilities.gear}${save.abilities.stop}${save.abilities.rewind}${ab.gear ? 1 : 0}${p.en >= 35}${p.en >= 25}`;
    if (sk !== this.slotKey) {
      this.slotKey = sk;
      const A = save.abilities;
      const slot = (n, k, on, cool) => `<div class="slot ${on ? '' : 'off'} ${cool ? 'cool' : ''}"><kbd>${k}</kbd><b>${n}</b></div>`;
      this.el.slots.innerHTML = slot('齒輪', 'L / 右鍵', A.gear, !!ab.gear) + slot('停擺', 'Q', A.stop, p.en < 35) + slot('逆轉', 'E', A.rewind, p.en < 25);
      for (const [a, on] of [['gear', A.gear], ['stop', A.stop], ['rewind', true]]) document.querySelector(`[data-act=${a}]`)?.classList.toggle('off', !on);
    }
  }
  noEnergy() { this.el.enBox.classList.remove('flash'); void this.el.enBox.offsetWidth; this.el.enBox.classList.add('flash'); this.hint('發條能量不夠，攻擊敵人可以回復'); }
  prompt(t) {
    if (t === this.lastPrompt) return;
    this.lastPrompt = t;
    const touch = this.game.input.mode === 'touch';
    const k = touch ? '按「逆轉」' : this.game.input.mode === 'pad' ? 'LB' : 'E';
    this.el.prompt.classList.toggle('hide', !t);
    if (t) this.el.prompt.textContent = `${k}　${t}`;
  }
  hint(t, dur = 2.2) {
    this.el.hint.textContent = t;
    this.el.hint.classList.remove('hide');
    clearTimeout(this.hintT);
    this.hintT = setTimeout(() => this.el.hint.classList.add('hide'), dur * 1000);
  }
  toast(small, big) {
    const t = this.el.toast;
    t.querySelector('small').textContent = small || '';
    t.querySelector('b').textContent = big;
    t.classList.add('hide'); void t.offsetWidth; t.classList.remove('hide');
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => t.classList.add('hide'), 3500);
  }
  stopFx(on) { this.el.stop.style.opacity = on ? 1 : 0; }
  hurtFx() { const h = this.el.hurt; h.style.transition = 'none'; h.style.opacity = 1; requestAnimationFrame(() => { h.style.transition = 'opacity .5s'; h.style.opacity = 0; }); }
  fade(on, ms = 600) {
    this.el.fade.style.transition = `opacity ${ms}ms`;
    this.el.fade.style.opacity = on ? 1 : 0;
    return new Promise((r) => setTimeout(r, ms));
  }
  boss(name, frac) {
    this.el.boss.classList.toggle('hide', name == null);
    if (name != null) { this.el.boss.querySelector('.bn').textContent = name; this.el.boss.querySelector('i').style.width = Math.max(0, frac * 100) + '%'; }
  }
  subtitle(t) { this.el.sub.classList.toggle('hide', !t); if (t) this.el.sub.textContent = t; }

  // ---------- 對話 ----------
  say(lines, opts = {}) {
    return new Promise((resolve) => {
      this.dlg = { lines: lines.slice(), i: -1, resolve, opts };
      this.el.dialog.classList.remove('hide');
      this.el.dialog.classList.toggle('memory', !!opts.memory);
      this.nextLine();
    });
  }
  nextLine() {
    const d = this.dlg;
    d.i++;
    if (d.i >= d.lines.length) {
      this.el.dialog.classList.add('hide');
      this.dlg = null;
      d.resolve();
      return;
    }
    let l = d.lines[d.i];
    if (typeof l === 'string') l = { text: l };
    if (l.fn) { l.fn(); }
    this.el.dialog.querySelector('.who').textContent = l.who || '';
    d.full = l.text || '';
    d.shown = 0; d.t = 0;
    this.el.dialog.querySelector('.txt').textContent = '';
    if (!d.full) this.nextLine();
    this.game.audio?.sfx('blip');
  }
  advance() {
    const d = this.dlg;
    if (!d) return;
    if (d.shown < d.full.length) { d.shown = d.full.length; this.el.dialog.querySelector('.txt').textContent = d.full; return; }
    this.nextLine();
  }
  updateDialog(dt, inp) {
    const d = this.dlg;
    if (!d) return false;
    if (d.shown < d.full.length) {
      d.t += dt;
      const n = Math.min(d.full.length, Math.floor(d.t * 38));
      if (n !== d.shown) {
        d.shown = n; this.el.dialog.querySelector('.txt').textContent = d.full.slice(0, n);
        if (n % 3 === 0) this.game.audio?.sfx('type');
      }
    }
    if (inp.pressed.attack || inp.pressed.confirm || inp.pressed.dodge || inp.pressed.rewind) this.advance();
    return true;
  }
  get talking() { return !!this.dlg; }

  // ---------- 選單 ----------
  menu(html, cls = '') {
    const m = this.el.menu;
    m.className = cls;
    m.innerHTML = html;
    this.menuSel = 0;
    this.focusSel();
    return m;
  }
  closeMenu() { this.el.menu.className = 'hide'; this.el.menu.innerHTML = ''; }
  get menuOpen() { return !this.el.menu.classList.contains('hide'); }
  items() { return [...this.el.menu.querySelectorAll('.mbtn:not(:disabled), .upg button:not(:disabled), .seg button, .mem.got')]; }
  focusSel() {
    const it = this.items();
    it.forEach((b, i) => b.classList.toggle('sel', i === this.menuSel));
    if (this.game.input.mode !== 'touch') it[this.menuSel]?.focus({ preventScroll: false });
  }
  menuMove(d) {
    const it = this.items(); if (!it.length) return;
    this.menuSel = (this.menuSel + d + it.length) % it.length; this.focusSel();
    this.game.audio?.sfx('tick');
  }
  menuOk() { const it = this.items()[this.menuSel]; if (it) it.click(); }
  menuKey(e) {
    if (!this.menuOpen) return;
    if (['ArrowDown', 'KeyS', 'ArrowRight', 'KeyD'].includes(e.code)) { this.menuMove(1); e.preventDefault(); }
    else if (['ArrowUp', 'KeyW', 'ArrowLeft', 'KeyA'].includes(e.code)) { this.menuMove(-1); e.preventDefault(); }
    else if (['Enter', 'Space', 'KeyJ'].includes(e.code)) { this.menuOk(); e.preventDefault(); }
    else if (e.code === 'Escape' && this.onBack) { this.onBack(); e.preventDefault(); }
  }
  padMenu(inp) {
    if (!this.menuOpen || inp.mode !== 'pad') return;
    const v = inp.mz > 0.6 ? 1 : inp.mz < -0.6 ? -1 : 0;
    if (v && v !== this.padV) this.menuMove(v);
    this.padV = v;
    if (inp.pressed.attack || inp.pressed.confirm) this.menuOk();
  }
}
export { esc };
