// Web Audio synthesis (DESIGN 5.1 / 5.5, guide S1–S7): sfx / amb / mus buses through a
// compressor, at most 16 voices, one noise buffer built once, the context is created and
// resumed on the first pointerdown. State-driven ambience (fire roar + crackle density,
// wind) and layered music (drone, taiko > .3, flute trill > .6, fast drums > .85; 70 -> 110 BPM).
import { CFG, FS, N } from '../sim/index.js';

const PENTA = [0, 3, 5, 7, 10]; // A minor pentatonic (semitones from A)
const hz = (semi, base = 220) => base * Math.pow(2, semi / 12);
export function createAudio(G) {
  const A = { ctx: null, muted: false, voices: 0, master: null, pressure: 0, burning: 0, wind: 1, nextBeat: 0, beat: 0, bellNext: 0, started: false };
  try { A.muted = localStorage.getItem('fireline.mute') === '1'; } catch (e) {}
  A.init = () => {
    if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {}); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = A.ctx = new AC();
    A.master = ctx.createGain(); A.master.gain.value = A.muted ? 0 : 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    comp.connect(A.master); A.master.connect(ctx.destination);
    A.sfx = ctx.createGain(); A.sfx.gain.value = 0.9; A.sfx.connect(comp);
    A.amb = ctx.createGain(); A.amb.gain.value = 0.5; A.amb.connect(comp);
    A.mus = ctx.createGain(); A.mus.gain.value = 0.42; A.mus.connect(comp);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0527; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
    A.noise = buf;
    // ambience: fire roar (pink noise -> lowpass), wind (bandpass noise)
    const loop = (gainV) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const g = ctx.createGain(); g.gain.value = gainV; s.connect(g); s.start(); return { s, g }; };
    const r = loop(0); A.roarF = ctx.createBiquadFilter(); A.roarF.type = 'lowpass'; A.roarF.frequency.value = 300; r.g.disconnect(); r.s.disconnect(); r.s.connect(A.roarF); A.roarF.connect(r.g); r.g.connect(A.amb); A.roarG = r.g;
    const w = loop(0); A.windF = ctx.createBiquadFilter(); A.windF.type = 'bandpass'; A.windF.frequency.value = 500; A.windF.Q.value = 0.8; w.s.disconnect(); w.s.connect(A.windF); A.windF.connect(w.g); w.g.connect(A.amb); A.windG = w.g;
    A.nextBeat = ctx.currentTime + 0.1; A.started = true;
  };
  A.setMute = (m) => { A.muted = m; try { localStorage.setItem('fireline.mute', m ? '1' : '0'); } catch (e) {} if (A.master) A.master.gain.setTargetAtTime(m ? 0 : 0.9, A.ctx.currentTime, 0.02); };
  A.pause = (p) => { if (!A.ctx) return; try { p ? A.ctx.suspend() : A.ctx.resume(); } catch (e) {} };
  // ---------------------------------------------------------------- voice helpers
  const can = () => A.ctx && A.ctx.state !== 'closed' && A.voices < 16;
  function voice(dur, fn) { if (!can()) return; A.voices++; const t = A.ctx.currentTime; try { fn(t); } catch (e) {} setTimeout(() => A.voices--, (dur + 0.05) * 1000); }
  function env(g, t, a, peak, dec, end = 0.0001) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(end, t + a + dec); }
  function noise(t, dur, type, f, q, peak, bus = A.sfx, fEnd) {
    const s = A.ctx.createBufferSource(); s.buffer = A.noise; const bq = A.ctx.createBiquadFilter(); bq.type = type; bq.frequency.setValueAtTime(f, t); if (fEnd) bq.frequency.exponentialRampToValueAtTime(fEnd, t + dur); bq.Q.value = q; const g = A.ctx.createGain();
    s.connect(bq); bq.connect(g); g.connect(bus); env(g, t, Math.min(0.005, dur / 4), peak, dur); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05);
  }
  function tone(t, f, dur, type, peak, bus = A.sfx, fEnd, att = 0.005) {
    const o = A.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, t + dur); const g = A.ctx.createGain(); o.connect(g); g.connect(bus); env(g, t, att, peak, dur); o.start(t); o.stop(t + dur + att + 0.05);
  }
  // low notes always get harmonics (S5)
  const low = (t, f, dur, peak, bus, fEnd) => { tone(t, f, dur, 'sine', peak, bus, fEnd); tone(t, f * 2, dur * 0.8, 'sine', peak * 0.5, bus, fEnd ? fEnd * 2 : 0); tone(t, f * 3, dur * 0.6, 'sine', peak * 0.25, bus, fEnd ? fEnd * 3 : 0); };
  const bell = (t, f, dur, peak, bus = A.sfx) => { [1, 2.76, 5.4].forEach((m, i) => tone(t, f * m, dur / (1 + i), 'sine', peak / (1 + i * 1.5), bus)); };
  const flute = (t, f, dur, peak, bus = A.mus) => { const o = A.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; const lfo = A.ctx.createOscillator(); lfo.frequency.value = 5.5; const lg = A.ctx.createGain(); lg.gain.value = f * 0.012; lfo.connect(lg); lg.connect(o.frequency); const g = A.ctx.createGain(); o.connect(g); g.connect(bus); env(g, t, 0.06, peak, dur); o.start(t); lfo.start(t); o.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1); noise(t, 0.08, 'bandpass', f * 2, 2, peak * 0.15, bus); };
  // ---------------------------------------------------------------- sfx recipes
  const S = {
    chop(p = 0) { voice(0.3, t => { noise(t, 0.03, 'bandpass', 900 * Math.pow(2, PENTA[p % 5] / 12), 3, 0.5); low(t, 120, 0.12, 0.35); }); },
    scrape(p = 0) { voice(0.1, t => noise(t, 0.04, 'highpass', 2000 + p * 180, 1, 0.22)); },
    fall() { voice(0.8, t => { tone(t, 200, 0.35, 'sawtooth', 0.08, A.sfx, 80); noise(t + 0.25, 0.25, 'lowpass', 300, 1, 0.3); low(t + 0.25, 70, 0.25, 0.3); noise(t + 0.25, 0.35, 'highpass', 4000, 0.7, 0.08); }); },
    seal() { voice(1.6, t => { noise(t, 0.02, 'bandpass', 1200, 8, 0.5); [0, 3, 7].forEach((s, i) => bell(t + 0.08 + i * 0.09, hz(s, 880), 1.2, 0.12)); }); },
    whoosh() { voice(0.5, t => { noise(t, 0.35, 'bandpass', 400, 3, 0.18, A.sfx, 3000); noise(t + 0.35, 0.06, 'lowpass', 900, 1, 0.25); }); },
    windWarn() { voice(1.4, t => { noise(t, 1.2, 'bandpass', 300, 4, 0.12, A.sfx, 1200); tone(t + 0.2, 700, 0.9, 'sine', 0.05, A.sfx, 1300, 0.3); }); },
    boltWarn() { voice(1.2, t => { for (let i = 0; i < 6; i++) noise(t + i * 0.18, 0.08, 'highpass', 5000, 1, 0.08); }); },
    bolt() { voice(2.2, t => { noise(t, 0.12, 'lowpass', 8000, 0.5, 0.9, A.sfx, 500); low(t + 0.02, 80, 2.0, 0.55, A.sfx, 40); }); },
    torch() { voice(0.5, t => noise(t, 0.4, 'bandpass', 200, 2, 0.2, A.sfx, 1800)); },
    collide() { voice(1.4, t => { const s = A.ctx.createBufferSource(); s.buffer = A.noise; const g = A.ctx.createGain(); s.connect(g); g.connect(A.sfx); g.gain.setValueAtTime(0.01, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.3); g.gain.exponentialRampToValueAtTime(0.001, t + 0.32); s.start(t); s.stop(t + 0.35); low(t + 0.3, 60, 0.9, 0.7); for (let i = 0; i < 6; i++) noise(t + 0.4 + i * 0.08, 0.01, 'highpass', 3000, 1, 0.15); }); },
    water() { voice(0.6, t => { noise(t, 0.3, 'bandpass', 1400, 1.2, 0.2); for (let i = 0; i < 3; i++) tone(t + 0.05 + i * 0.07, 500 + Math.random() * 700, 0.06, 'sine', 0.08, A.sfx, 900 + Math.random() * 700); }); },
    hiss() { voice(0.8, t => noise(t, 0.7, 'highpass', 4000, 0.7, 0.18)); },
    heli() { voice(2.2, t => { const s = A.ctx.createBufferSource(); s.buffer = A.noise; const f = A.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(1500, t + 1.0); f.frequency.linearRampToValueAtTime(400, t + 2); const g = A.ctx.createGain(); const am = A.ctx.createOscillator(); am.frequency.value = 12; const ag = A.ctx.createGain(); ag.gain.value = 0.15; am.connect(ag); ag.connect(g.gain); s.connect(f); f.connect(g); g.connect(A.sfx); g.gain.setValueAtTime(0.05, t); g.gain.linearRampToValueAtTime(0.3, t + 1); g.gain.linearRampToValueAtTime(0.001, t + 2); s.start(t); am.start(t); s.stop(t + 2.05); am.stop(t + 2.05); noise(t + 0.7, 1.0, 'highpass', 1500, 0.5, 0.15); }); },
    gasHiss() { voice(1.2, t => noise(t, 1.1, 'highpass', 6000, 0.5, 0.12)); },
    blast() { voice(1.5, t => { noise(t, 0.005, 'highpass', 2000, 1, 0.7); noise(t, 0.8, 'lowpass', 1200, 0.7, 0.8, A.sfx, 200); low(t, 55, 1.2, 0.6); }); },
    knock() { voice(0.8, t => { noise(t, 0.03, 'bandpass', 700, 6, 0.5); noise(t + 0.16, 0.03, 'bandpass', 700, 6, 0.5); flute(t + 0.3, hz(7, 440), 0.25, 0.12, A.sfx); flute(t + 0.55, hz(10, 440), 0.35, 0.12, A.sfx); }); },
    saved() { voice(1.2, t => { [0, 3, 7].forEach((s, i) => flute(t + i * 0.12, hz(s, 880), 0.25, 0.1, A.sfx)); bell(t + 0.36, 2093, 0.8, 0.05); }); },
    lost() { voice(3, t => { bell(t, 220, 2.8, 0.35); if (A.amb) { A.amb.gain.setTargetAtTime(0.2, t, 0.05); A.amb.gain.setTargetAtTime(0.5, t + 1.5, 0.4); } }); },
    down() { voice(0.8, t => { low(t, 70, 0.3, 0.5); for (let i = 0; i < 3; i++) noise(t + 0.25 + i * 0.13, 0.07, 'bandpass', 900, 2, 0.2); }); },
    villBell(p = 0) { voice(1.6, t => bell(t, 523 + p * 10, 1.4, 0.12)); },
    dawn() { voice(4, t => { noise(t, 3.5, 'highpass', 3000, 0.5, 0.15); [0, 3, 5, 7, 10, 12].forEach((s, i) => flute(t + 0.6 + i * 0.28, hz(s, 440) * (s === 3 ? Math.pow(2, 1 / 12) : 1), 0.4, 0.12, A.sfx)); }); },
    click() { voice(0.15, t => { noise(t, 0.025, 'bandpass', 1100, 6, 0.35); tone(t, 520, 0.06, 'triangle', 0.08); }); },
    tool() { voice(0.5, t => { bell(t, 1320, 0.4, 0.08); noise(t, 0.05, 'highpass', 3000, 1, 0.1); }); },
    star(i = 0) { voice(1.2, t => bell(t, [1047, 1319, 1568][i % 3], 1.0, 0.14)); },
    tap() { voice(0.15, t => { noise(t, 0.02, 'bandpass', 520, 5, 0.32); low(t, 160, 0.06, 0.18); }); }, // 篤
    revive() { voice(1.0, t => { [7, 10, 12].forEach((s, i) => flute(t + i * 0.1, hz(s, 440), 0.22, 0.1, A.sfx)); low(t, 110, 0.2, 0.2); }); },
    refill() { voice(0.8, t => { for (let i = 0; i < 4; i++) tone(t + i * 0.07, 380 + i * 140, 0.08, 'sine', 0.09, A.sfx, 600 + i * 160); noise(t, 0.4, 'bandpass', 900, 1.5, 0.12); }); },
    ferry() { voice(2.2, t => { low(t, 98, 1.4, 0.3); tone(t, 196, 1.2, 'triangle', 0.06, A.sfx, 185, 0.2); noise(t + 0.2, 1.2, 'lowpass', 500, 1, 0.08); }); },
    storm() { voice(2.8, t => { noise(t, 2.5, 'lowpass', 200, 0.7, 0.6, A.sfx, 900); low(t, 45, 2.4, 0.6); for (let i = 0; i < 4; i++) low(t + 0.3 + i * 0.22, 70, 0.2, 0.4); }); },
    stormWarn() { voice(1.6, t => { noise(t, 1.4, 'bandpass', 200, 3, 0.18, A.sfx, 900); for (let i = 0; i < 3; i++) low(t + 0.2 + i * 0.4, 65, 0.25, 0.35); }); },
    vdown() { voice(1.0, t => { tone(t, 660, 0.5, 'triangle', 0.08, A.sfx, 330); bell(t + 0.1, 330, 0.8, 0.08); }); },
    flareUp() { voice(1.4, t => { noise(t, 0.6, 'bandpass', 800, 4, 0.2, A.sfx, 4000); noise(t + 0.62, 0.05, 'highpass', 2000, 1, 0.5); bell(t + 0.65, 1568, 0.6, 0.06); }); },
    ember() { voice(0.4, t => noise(t, 0.25, 'bandpass', 2500, 2, 0.1, A.sfx, 900)); },
    spot() { voice(0.6, t => { noise(t, 0.3, 'bandpass', 600, 4, 0.12, A.sfx, 3000); noise(t + 0.32, 0.05, 'lowpass', 1000, 1, 0.18); }); },
  };
  A.sfx = A.sfx || null; A.play = (n, p) => { if (A.ctx && S[n]) S[n](p); };
  A.onEvent = (e, world) => {
    if (!A.ctx) return;
    const mine = e.pid == null || e.pid === G.me;
    switch (e.type) {
      case 'cut': if (e.t === 2 || e.t === 3) { S.chop(e.streak || 0); S.fall(); } else if (e.t === 1) S.chop(e.streak || 0); else S.scrape(e.streak || 0); if ((e.streak || 0) === 8) S.tool(); break;
      case 'seal': S.seal(); break;
      case 'spark': if (Math.random() < 0.35) S.spot(); break;
      case 'wind_warn': S.windWarn(); break;
      case 'storm_warn': S.stormWarn(); break;
      case 'storm': S.storm(); break;
      case 'revive': case 'k_revive': S.revive(); break;
      case 'refill': if (mine) S.refill(); break;
      case 'ferry_in': case 'ferry_out': S.ferry(); break;
      case 'v_down': S.vdown(); break;
      case 'hikers': S.flareUp(); break;
      case 'ember': if (Math.random() < 0.5) S.ember(); break;
      case 'bolt_warn': S.boltWarn(); break;
      case 'bolt': S.bolt(); break;
      case 'torch': S.torch(); break;
      case 'collide': S.collide(); break;
      case 'wet': if (mine) S.water(); break;
      case 'douse': S.hiss(); break;
      case 'heli': S.heli(); break;
      case 'gas_hiss': S.gasHiss(); break;
      case 'gas_blast': S.blast(); break;
      case 'knock': S.knock(); break;
      case 'saved': S.saved(); break;
      case 'lost': S.lost(); break;
      case 'k_down': S.down(); break;
      case 'tool_get': if (mine) S.tool(); break;
      case 'dawn': S.dawn(); break;
      case 'entry_warn': S.whoosh(); break;
    }
  };
  // ---------------------------------------------------------------- per frame: ambience + music scheduler
  A.update = (world, dt) => {
    if (!A.ctx || !world || !world.g || A.ctx.state !== 'running') return;
    const t = A.ctx.currentTime, g = world.g;
    let burning = 0; for (let c = 0; c < N; c++) if (g.fs[c] === FS.BURN) burning++;
    A.burning = burning;
    const play = world.phase === 'play';
    // v1.2: the firestorm (stormAt) drives the thick roar and the fast drums, not only the burning count (should-fix 7)
    const storm = world.seg === 2 && world.stormAt >= 0 && play;
    const k = Math.min(1, burning / 40 + (storm ? 0.45 : 0));
    A.roarG.gain.setTargetAtTime(play ? 0.05 + 0.35 * k + (storm ? 0.12 : 0) : 0.01, t, 0.3); A.roarF.frequency.setTargetAtTime(300 + 900 * k - (storm ? 250 : 0), t, 0.3);
    A.windG.gain.setTargetAtTime(play ? 0.03 + 0.06 * world.wind.lvl : 0.01, t, 0.5); A.windF.frequency.setTargetAtTime(300 + 180 * world.wind.lvl + (world.wind.next ? 400 : 0), t, 0.5);
    // crackle: random impulses, density ~ burning cells
    const n = Math.min(4, Math.floor(burning * dt * 2.5 + Math.random()));
    for (let i = 0; i < n && A.voices < 12; i++) { A.voices++; const tt = t + Math.random() * dt; try { noise(tt, 0.003 + Math.random() * 0.005, 'highpass', 1500 + Math.random() * 3000, 0.7, 0.05 + Math.random() * 0.1, A.amb); } catch (e) {} setTimeout(() => A.voices--, 60); }
    // pressure 0..1: burning + villagers in danger
    let danger = 0; for (const v of world.vill) if (v.st === 'down' || v.smoke > 0.5 || v.wave) danger++;
    const pr = Math.min(1, (burning + danger * 5) / 45 + (world.seg === 2 && world.stormAt > 0 ? 0.3 : 0));
    A.pressure += (pr - A.pressure) * Math.min(1, dt * 0.8);
    // village bell: last 40 s of a segment, interval 4 s -> 0.6 s
    if (play && world.introT <= 0) {
      const left = CFG.segLimit[world.seg] - world.segT;
      // in the storm the bell is frantic (v1.2 11.4)
      if ((left < CFG.bellT && left > 0) || storm) { if (t >= A.bellNext) { const iv = storm ? 0.45 + 0.4 * Math.random() : 0.6 + 3.4 * (left / CFG.bellT); A.bellNext = t + iv; S.villBell(); G.hud && G.hud.bellRing && G.hud.bellRing(); } }
    }
    // music: schedule beats ahead (lookahead 0.2 s)
    const bpm = 70 + 40 * A.pressure, spb = 60 / bpm / 2; // eighth notes
    if (A.nextBeat < t) A.nextBeat = t + 0.05;
    while (A.nextBeat < t + 0.2) {
      const bt = A.nextBeat, b = A.beat++;
      if (world.phase !== 'end' && A.voices < 14) {
        if (b % 16 === 0) { A.voices++; low(bt, 55, spb * 15, 0.12, A.mus); tone(bt, 82.4, spb * 15, 'triangle', 0.05, A.mus); setTimeout(() => A.voices--, spb * 16000); } // L0 drone
        if (A.pressure > 0.3 && (b % 4 === 0)) { A.voices++; low(bt, 90, 0.25, 0.35, A.mus, 50); setTimeout(() => A.voices--, 300); } // L1 taiko
        if (A.pressure > 0.6 && b % 8 === 6) { A.voices++; const s = PENTA[(b >> 3) % 5]; flute(bt, hz(s + 12, 440 / 2), spb * 3, 0.06); setTimeout(() => A.voices--, spb * 4000); } // L2 flute trill
        if ((A.pressure > 0.85 || storm) && b % 2 === 1) { A.voices++; noise(bt, 0.05, 'bandpass', 180, 2, 0.25, A.mus); setTimeout(() => A.voices--, 100); } // L3 fast drums
      }
      A.nextBeat += spb;
    }
  };
  return A;
}
