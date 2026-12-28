// Audio: all synthesized with Web Audio. Engine, siren (panned), guns, explosions, skid, horn, whooshes, card stingers, synthwave loop.
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
export default {
  init(G) {
    this.G = G; G.audio = this; this.ctx = null;
    try { this.muted = localStorage.getItem('nc_mute') === '1'; } catch (e) { this.muted = false; }
  },
  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    const c = this.ctx; this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.9;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4; this.out.connect(comp); comp.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.gain.value = 0.8; this.sfx.connect(this.out);
    this.mus = c.createGain(); this.mus.gain.value = 0.32; this.musF = c.createBiquadFilter(); this.musF.type = 'lowpass'; this.musF.frequency.value = 12000; this.mus.connect(this.musF); this.musF.connect(this.out);
    // noise buffer
    const nb = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noiseBuf = nb;
    // engine
    this.engF = c.createBiquadFilter(); this.engF.type = 'lowpass'; this.engF.frequency.value = 900; this.engG = c.createGain(); this.engG.gain.value = 0; this.engF.connect(this.engG); this.engG.connect(this.sfx);
    this.eng = [c.createOscillator(), c.createOscillator()]; this.eng[0].type = 'sawtooth'; this.eng[1].type = 'square'; this.eng.forEach((o, i) => { const g = c.createGain(); g.gain.value = i ? 0.25 : 0.5; o.connect(g); g.connect(this.engF); o.start(); });
    // siren
    this.sirO = c.createOscillator(); this.sirO.type = 'triangle'; this.sirG = c.createGain(); this.sirG.gain.value = 0; this.sirP = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); this.sirO.connect(this.sirG); this.sirG.connect(this.sirP); this.sirP.connect(this.sfx); this.sirO.start();
    // skid + rain loops (filtered noise)
    const loop = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.sfx); s.start(); return { g, fl }; };
    this.skid = loop('bandpass', 2200, 6); this.rain = loop('highpass', 3000, 0.5); this.wind = loop('lowpass', 500, 0.7);
    // boss rotor drone (v5): low saw chopped by a 9 Hz LFO, silent until 鐵鷹 is in the air
    this.bossO = c.createOscillator(); this.bossO.type = 'sawtooth'; this.bossO.frequency.value = 46; const bf = c.createBiquadFilter(); bf.type = 'lowpass'; bf.frequency.value = 260;
    this.bossG = c.createGain(); this.bossG.gain.value = 0; const chop = c.createGain(); chop.gain.value = 0.5; const lfo = c.createOscillator(); lfo.frequency.value = 9; const lg = c.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(chop.gain);
    this.bossO.connect(bf); bf.connect(chop); chop.connect(this.bossG); this.bossG.connect(this.sfx); this.bossO.start(); lfo.start();
    this.beat = 0; this.nextT = c.currentTime + 0.1;
    addEventListener('nc:thunder', () => { if (this.muted || !this.G || this.G.mode !== 'run') return; const t = c.currentTime + 0.25 + Math.random() * 0.6; this.noise(t, 2.2, 'lowpass', 400, 0.9, 0, 60); this.tone(t, 'sine', 70, 30, 1.6, 0.5); });
    document.addEventListener('visibilitychange', () => { try { if (document.hidden) c.suspend(); else c.resume(); } catch (e) {} });
  },
  toggle() { this.muted = !this.muted; try { localStorage.setItem('nc_mute', this.muted ? '1' : '0'); } catch (e) {} if (this.out) this.out.gain.value = this.muted ? 0 : 0.9; return this.muted; },
  env(node, t, a, peak, dec) { node.gain.setValueAtTime(0.0001, t); node.gain.exponentialRampToValueAtTime(peak, t + a); node.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); },
  noise(t, dur, type, f, peak, pan = 0, f2) {
    const c = this.ctx; const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = c.createGain(); this.env(g, t, 0.004, peak, dur); s.connect(fl); fl.connect(g); this.pan(g, pan).connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  },
  tone(t, type, f0, f1, dur, peak, pan = 0, dest) {
    const c = this.ctx; const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); if (f1) o.frequency.exponentialRampToValueAtTime(f1, t + dur); const g = c.createGain(); this.env(g, t, 0.005, peak, dur); o.connect(g); this.pan(g, pan).connect(dest || this.sfx); o.start(t); o.stop(t + dur + 0.05);
  },
  pan(node, v) { if (!this.ctx.createStereoPanner || !v) return node; const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, v)); node.connect(p); return p; },
  ui() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(t, 'square', 880, 1320, 0.07, 0.12); },
  horn() { if (!this.ctx) return; const t = this.ctx.currentTime; this.tone(t, 'square', 392, 0, 0.35, 0.18); this.tone(t, 'square', 494, 0, 0.35, 0.14); },
  result(win) { if (!this.ctx) return; const t = this.ctx.currentTime; (win ? [60, 64, 67, 72, 76] : [64, 60, 57, 52]).forEach((n, i) => this.tone(t + i * 0.13, win ? 'sawtooth' : 'triangle', NOTE(n), 0, 0.4, 0.15, 0, this.mus)); },
  stinger(kind) { const t = this.ctx.currentTime; if (kind === 'gun') { this.tone(t, 'sawtooth', 220, 880, 0.12, 0.15); this.noise(t, 0.08, 'highpass', 2000, 0.3); } else if (kind === 'move') { this.tone(t, 'square', 330, 1320, 0.25, 0.14); this.noise(t, 0.35, 'bandpass', 600, 0.25, 0, 4000); } else { this.tone(t, 'sine', 1200, 300, 0.3, 0.18); this.tone(t + 0.05, 'triangle', 1800, 600, 0.25, 0.1); } },
  onEvents(G, evs) {
    if (!this.ctx || this.muted) return; const t = this.ctx.currentTime; const w = G.world, me = w.players.find(p => p.pid === G.me); if (!me) return;
    const panOf = (e) => e.x != null ? (e.x - me.x) / 10 : 0; const near = (e) => e.d == null || Math.abs(e.d - me.d) < 120;
    let shots = 0;
    for (const e of evs) {
      if (!near(e)) continue; const mine = e.pid === G.me;
      switch (e.type) {
        case 'crash': this.noise(t, 0.35, 'lowpass', 1800, mine ? 0.9 : 0.35, panOf(e)); this.tone(t, 'square', 90, 40, 0.25, mine ? 0.4 : 0.15, panOf(e)); if (mine) this.noise(t + 0.05, 0.25, 'highpass', 5000, 0.4); break;
        case 'smash': this.noise(t, 0.3, 'lowpass', 2500, 0.7, panOf(e)); this.noise(t, 0.4, 'highpass', 6000, 0.35, panOf(e)); break;
        case 'nearMiss': if (mine) this.noise(t, 0.35, 'bandpass', 500, 0.5, panOf(e), 3500); break;
        case 'shot': case 'mgShot': if (shots++ < 3) { const n = e.attack === 'strafe' ? 6 : e.attack === 'spray' ? 4 : 1; for (let i = 0; i < n; i++) { this.noise(t + i * 0.06, 0.08, 'highpass', 1200, e.type === 'mgShot' ? 0.25 : 0.4, panOf(e)); this.tone(t + i * 0.06, 'square', 160, 60, 0.05, 0.15, panOf(e)); } if (e.attack === 'shock') this.tone(t, 'sawtooth', 2000, 200, 0.4, 0.25); } break;
        case 'tele': if (e.target === G.me || e.attack === 'missile') { this.tone(t, 'square', 1500, 0, 0.06, 0.12); this.tone(t + 0.12, 'square', 1500, 0, 0.06, 0.12); } break;
        case 'explode': this.noise(t, e.big ? 1.6 : 1.0, 'lowpass', 900, 0.9, panOf(e), 120); this.tone(t, 'sine', 110, 30, e.big ? 1.2 : 0.7, 0.7, panOf(e)); break;
        case 'hitPlayer': if (mine) { this.tone(t, 'square', 300, 120, 0.12, 0.3); this.noise(t, 0.1, 'bandpass', 3000, 0.4); } break;
        case 'pedHit': this.tone(t, 'sine', 600, 1400, 0.18, 0.3); this.tone(t + 0.18, 'sine', 1400, 500, 0.2, 0.25); break;
        case 'launch': if (mine) this.noise(t, 0.6, 'bandpass', 300, 0.5, 0, 2000); break;
        case 'land': case 'hardLand': if (mine) { this.tone(t, 'sine', 120, 40, 0.3, 0.6); this.noise(t, 0.4, 'lowpass', 1200, 0.5); } break;
        case 'jet': this.noise(t, 0.8, 'bandpass', 200, 0.7, 0, 3000); this.tone(t, 'sawtooth', 80, 400, 0.6, 0.3); break;
        case 'rail': this.tone(t, 'sawtooth', 3000, 60, 0.7, 0.5); this.noise(t, 0.6, 'highpass', 1500, 0.5); break;
        case 'railCharge': this.tone(t, 'sine', 200, 2400, 1.0, 0.25); break;
        case 'emp': this.tone(t, 'sine', 1600, 40, 0.9, 0.5); this.noise(t, 0.4, 'bandpass', 4000, 0.4, 0, 300); break;
        case 'policeDown': this.tone(t, 'triangle', 880, 1760, 0.15, 0.15); break;
        case 'danger': if (mine) { this.tone(t, 'square', 1200, 0, 0.07, 0.16); this.tone(t + 0.12, 'square', 1200, 0, 0.07, 0.16); if (e.slow) this.tone(t, 'sine', 180, 60, 0.6, 0.3); } break; // beep-beep (+ the slow-mo drop)
        case 'tactic': if (mine && ['approach', 'lit', 'close', 'set'].includes(e.phase)) { this.noise(t, 0.25, 'bandpass', 1800, 0.35, 0, 900); this.tone(t + 0.02, 'square', 700, 0, 0.05, 0.06); this.noise(t + 0.3, 0.12, 'bandpass', 2200, 0.2); } // police radio crackle
          else if (mine && (e.phase === 'aim' || e.phase === 'warn')) this.tone(t, 'sawtooth', 500, 900, 0.25, 0.1); break;
        case 'tacticBeat': if (mine) [76, 83].forEach((n, i) => this.tone(t + i * 0.07, 'triangle', NOTE(n), 0, 0.12, 0.12)); break;
        case 'blockHit': if (mine) { this.noise(t, 0.4, 'lowpass', 1500, 0.8, panOf(e)); this.tone(t, 'square', 80, 35, 0.3, 0.4); } break;
        case 'pickup': if (mine) { const up = e.kind === 'repair' ? [72, 79] : [76, 84]; up.forEach((n, i) => this.tone(t + i * 0.08, 'sine', NOTE(n), 0, 0.18, 0.22)); } break;
        case 'skill': if (mine) { this.noise(t, 0.35, 'bandpass', 700, 0.45, 0, 4000); this.tone(t, 'triangle', 300, 1200, 0.2, 0.15); if (e.id === 'shock') this.tone(t, 'sawtooth', 2000, 150, 0.5, 0.25); if (e.id === 'bullet') this.tone(t, 'sine', 400, 80, 0.8, 0.3); } break;
        case 'shieldBlock': if (mine) { this.tone(t, 'square', 1800, 900, 0.08, 0.2); this.noise(t, 0.2, 'highpass', 5000, 0.35); this.tone(t, 'triangle', 600, 0, 0.3, 0.15); } break; // metallic clank
        case 'bossIn': [45, 52, 57].forEach((n, i) => this.tone(t + i * 0.25, 'sawtooth', NOTE(n), 0, 0.6, 0.12)); break;
        case 'bossPhase': this.tone(t, 'sawtooth', 220, 55, 0.8, 0.3); [57, 60, 63].forEach((n, i) => this.tone(t + 0.1 + i * 0.12, 'square', NOTE(n), 0, 0.15, 0.1)); break; // phase stinger
        case 'bossWeak': [79, 84, 91].forEach((n, i) => this.tone(t + i * 0.05, 'triangle', NOTE(n), 0, 0.15, 0.14)); break;
        case 'bossDown': this.tone(t, 'sine', 70, 20, 2.2, 0.9); this.noise(t + 0.1, 2.5, 'lowpass', 600, 0.9, 0, 60); [60, 64, 67, 72].forEach((n, i) => this.tone(t + 0.8 + i * 0.1, 'sawtooth', NOTE(n), 0, 0.3, 0.12, 0, this.mus)); break;
        case 'cardPlay': if (mine) this.stinger(e.kind); break;
        case 'burn': if (mine) { this.noise(t, 0.5, 'bandpass', 400, 0.5, 0, 2500); this.tone(t, 'sawtooth', 110, 220, 0.4, 0.2); } break;
        case 'draw': if (mine) this.tone(t, 'triangle', 1320, 1760, 0.08, 0.12); break;
        case 'fever': if (mine) [72, 76, 79, 84].forEach((n, i) => this.tone(t + i * 0.06, 'square', NOTE(n), 0, 0.12, 0.1)); break;
        case 'skidStart': if (mine) this.tone(t, 'sawtooth', 900, 500, 0.3, 0.1); break;
        case 'bonk': if (mine) this.tone(t, 'square', 140, 60, 0.15, 0.4); break;
        case 'combo': if (mine) { [60, 67, 72, 79, 84].forEach((n, i) => this.tone(t + i * 0.045, 'sawtooth', NOTE(n), 0, 0.18, 0.12)); this.noise(t, 0.6, 'bandpass', 800, 0.5, 0, 6000); this.tone(t, 'sine', 55, 30, 0.6, 0.6); } break;
        case 'scrape': if (mine) { this.noise(t, 0.5, 'bandpass', 2800, 0.5, e.side || 0, 1200); this.tone(t, 'sawtooth', 70, 50, 0.3, 0.2); } break;
        case 'lost': if (mine) { this.tone(t, 'triangle', 900, 300, 0.9, 0.12, 0); } break; // a siren dropping away = you shook one off
        case 'policeSpawn': if (mine) { this.tone(t, 'triangle', 600, 1100, 0.35, 0.06, 0); this.tone(t + 0.35, 'triangle', 1100, 600, 0.35, 0.06, 0); } break; // distant whoop: another unit joined
        case 'horn': if (!mine) this.tone(t, 'square', 349, 0, 0.3, 0.08, panOf(e)); break;
      }
    }
  },
  frame(G, dt) {
    if (!this.ctx) return; const c = this.ctx, t = c.currentTime, w = G.world; const run = G.mode === 'run' && w && !w.attract;
    const me = w && w.players.find(p => p.pid === G.me); const slow = w && w.timeScale < 1;
    const sp = me ? me.speed : 0, boost = me && me.boostT > 0;
    const f = 38 + sp * 2.2 + (boost ? 25 : 0); this.eng[0].frequency.setTargetAtTime(f * (slow ? 0.6 : 1), t, 0.08); this.eng[1].frequency.setTargetAtTime(f * 0.5 * (slow ? 0.6 : 1), t, 0.08);
    this.engG.gain.setTargetAtTime(run && me && !me.busted ? (me.air ? 0.05 : 0.11) : 0, t, 0.1); this.engF.frequency.setTargetAtTime(slow ? 350 : 700 + sp * 18, t, 0.1);
    this.musF.frequency.setTargetAtTime(slow ? 600 : 14000, t, 0.08);
    // siren: nearest live ground police
    let best = null, bd = 1e9; if (w && me) for (const u of w.police) if (u.state !== 'wreck' && u.state !== 'leave' && !u.dead) { const dd = Math.hypot(u.x - me.x, u.d - me.d); if (dd < bd) { bd = dd; best = u; } }
    const sg = best && run ? Math.max(0, 1 - bd / 90) * 0.16 : 0; this.sirG.gain.setTargetAtTime(sg, t, 0.1);
    if (best) { this.sirO.frequency.setTargetAtTime(((t * 1.6) % 1) < 0.5 ? 760 : 1010, t, 0.02); if (this.sirP.pan) this.sirP.pan.setTargetAtTime(Math.max(-1, Math.min(1, (best.x - me.x) / 12)), t, 0.1); }
    const boss = run && w && w.bossId != null && w.police.find(u => u.id === w.bossId && !u.dead && u.state !== 'wreck');
    this.bossG.gain.setTargetAtTime(boss && me ? Math.max(0, 1 - Math.abs(boss.d - me.d) / 150) * 0.22 : 0, t, 0.3);
    this.skid.g.gain.setTargetAtTime(me && me.skid > 0 && !me.air && run ? 0.25 : 0, t, 0.05);
    const tunnel = me && w.secShown === 2; this.rain.g.gain.setTargetAtTime(run || G.mode === 'title' ? (tunnel ? 0.01 : 0.05) : 0, t, 0.5); this.wind.g.gain.setTargetAtTime(run ? Math.min(0.25, sp / 260) : 0, t, 0.3);
    this.music(G, run || G.mode === 'title');
  },
  // synthwave loop: bass arps + chord stabs + hats; tempo rises with section; quieter on title
  music(G, on) {
    const c = this.ctx; if (!on) { this.nextT = c.currentTime + 0.1; return; }
    if (this.nextT < c.currentTime) this.nextT = c.currentTime + 0.05; // after a stall/hidden tab: don't burst-schedule
    const sec = (G.world && G.world.secShown) || 0, bpm = 100 + sec * 6 + (G.mode === 'title' ? -10 : 0), sx = 60 / bpm / 4;
    const prog = [[45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59], [40, 47, 52, 55]];
    while (this.nextT < c.currentTime + 0.25) {
      const b = this.beat++, bar = Math.floor(b / 16) % 4, s = b % 16, ch = prog[bar], t = this.nextT;
      this.tone(t, 'sawtooth', NOTE(ch[0] - 12 + (s % 2 ? 12 : 0)), 0, sx * 0.9, 0.22, 0, this.mus);
      if (s % 4 === 0) { this.tone(t, 'sine', 110, 40, 0.18, 0.5, 0, this.mus); }
      if (s % 2 === 1 && sec >= 1) this.noiseMus(t, 0.03, 0.08);
      if (s === 4 || s === 12) this.noiseMus(t, 0.12, 0.18, 1500);
      if (s % 4 === 2 && sec >= 2) this.tone(t, 'square', NOTE(ch[(s / 2 | 0) % 4] + 12), 0, sx * 1.5, 0.05, 0, this.mus);
      if (s === 0) ch.forEach((n, i) => this.tone(t, 'sawtooth', NOTE(n + 12), 0, sx * 14, 0.025, (i - 1.5) * 0.3, this.mus));
      this.nextT += sx;
    }
  },
  noiseMus(t, dur, peak, f = 7000) { const c = this.ctx; const s = c.createBufferSource(); s.buffer = this.noiseBuf; const fl = c.createBiquadFilter(); fl.type = 'highpass'; fl.frequency.value = f; const g = c.createGain(); this.env(g, t, 0.002, peak, dur); s.connect(fl); fl.connect(g); g.connect(this.mus); s.start(t, Math.random()); s.stop(t + dur + 0.02); },
};
