/*
 * audio.js — 倒影湖 (Reflection Lake) soundscape & generative score.
 * 100% synthesized with Web Audio (no recorded files). Fully original.
 *
 * Contract (BRIEF.md):
 *   const audio = createAudio();
 *   audio.start()                       // MUST be called inside the first user gesture (tap/click/key)
 *   audio.setListener(pos, quat)        // per frame: camera WORLD position {x,y,z} + quaternion {x,y,z,w}
 *   audio.addVoice(id, object3D, pitchIndex 0..6) -> { setLevel(0..1), remove() }
 *        lantern hum, HRTF-positioned; position is read from object3D.matrixWorld every
 *        setListener() call. May be called before start() (voices are built on start).
 *        pitchIndex 6 = the reflection-only lantern (eerie reversed strikes).
 *   audio.oar(strength 0..1)            // once per stroke
 *   audio.pickup(n)                     // n = lanterns collected so far (1..7)
 *   audio.splash(), audio.surface(), audio.flip(), audio.lighthouse(), audio.ending()
 *   audio.setBoatSpeed(v)               // per frame OK; v in m/s, full effect at ~5 m/s
 *   audio.setPhase(name, k)             // per frame OK; 'night' | 'mirror' | 'dawn', k = 0..1 blend
 *                                       // from the night baseline toward that phase ('night' => plain night)
 *   audio.setProgress(n 0..7)           // adds one music layer per step
 *   audio.setMuted(bool)
 *
 * Extra methods:
 *   audio.dive()            // splash + underwater muffle (flip() already includes this)
 *   audio.setUnderwater(k)  // manual muffle 0 (open air) .. 1 (underwater)
 *   audio.isStarted()       // true after start()
 *
 * Call-order notes for the game code:
 *   - flip() = whoosh + reverse swell + boom AND muffles everything (underwater). Call surface()
 *     when the camera breaks through the surface (typically 1.5–3 s later); if surface() is never
 *     called the muffle lifts by itself after 7 s. Use the same flip()+surface() pair to go back.
 *   - setPhase('mirror', k) while in the reflection world, setPhase('dawn', k) for the sunrise.
 *   - ending() plays a ~30 s resolution with melody; after it the score stays silent (ambience
 *     continues). setProgress() is ignored after ending().
 *   - Per-frame calls are cheap (setListener, setBoatSpeed, setPhase, voice.setLevel): no node
 *     creation, and parameters are only touched when values actually change.
 *   - The context auto-suspends when the page is hidden and resumes when visible / on the next tap.
 */

const PENT = [62, 65, 67, 69, 72, 74, 77]; // lantern pitches: D4 F4 G4 A4 C5 D5 F5 (D minor pentatonic)
const EXT = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86, 89, 91, 93, 96];
const DORIAN = [2, 4, 5, 7, 9, 11, 0];
const PHRYG = [2, 3, 5, 7, 9, 10, 0];

// Pad voicings (4 voices, ascending) + bass, with Markov weights to next chord.
const NIGHT = {
  i:   { n: [57, 60, 64, 65], b: 38, nx: { IV: 4, VII: 3, III: 2, v: 1 } }, // Dm9
  IV:  { n: [59, 62, 64, 67], b: 43, nx: { i: 6, v: 2, VII: 2 } },         // G6/9
  VII: { n: [55, 59, 62, 64], b: 36, nx: { i: 4, III: 3, IV: 3 } },        // Cmaj9
  III: { n: [57, 60, 64, 65], b: 41, nx: { VII: 4, i: 3, ii: 3 } },        // Fmaj7
  v:   { n: [55, 60, 62, 64], b: 45, nx: { i: 5, IV: 5 } },                // Am11
  ii:  { n: [55, 59, 62, 64], b: 40, nx: { v: 5, i: 5 } },                 // Em7
};
const MIRROR = {
  i:   { n: [57, 63, 65, 69], b: 38, nx: { bII: 4, bVI: 3, iv: 3 } },     // Dm(b9)
  bII: { n: [58, 62, 63, 67], b: 39, nx: { i: 6, bVI: 4 } },              // Ebmaj7
  bVI: { n: [57, 62, 64, 65], b: 34, nx: { i: 4, bV: 3, iv: 3 } },        // Bbmaj7#11
  iv:  { n: [58, 62, 67, 70], b: 43, nx: { i: 5, bII: 5 } },              // Gm
  bV:  { n: [56, 60, 63, 67], b: 44, nx: { i: 7, bII: 3 } },              // Abmaj7
};

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const lerp = (a, b, k) => a + (b - a) * k;
function wpick(obj) {
  let tot = 0;
  for (const k in obj) tot += obj[k];
  let r = Math.random() * tot;
  for (const k in obj) { r -= obj[k]; if (r <= 0) return k; }
  return Object.keys(obj)[0];
}

export function createAudio() {
  const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
  let ctx = null;
  let N = null;           // persistent nodes
  let B = null;           // buffers
  let timer = 0, underTimer = 0, diveTimer = 0;
  const safe = (pr) => { if (pr && pr.catch) pr.catch(() => {}); };
  let started = false, muted = false;
  const st = {
    speed: 0, mirror: 0, dawn: 0, under: 0, progress: 0, picked: 0, ending: false,
    lx: 0, ly: 1.5, lz: 0,
  };
  const voices = new Map();
  const humCache = new Map();
  const A = {};           // ambience scheduler state
  const M = {};           // music scheduler state

  // ---------- small helpers ----------
  const now = () => ctx.currentTime;
  function gain(v = 1) { const g = ctx.createGain(); g.gain.value = v; return g; }
  function filt(type, f, q = 0.7) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; }
  function osc(type, f) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; return o; }
  function pan(p) {
    if (ctx.createStereoPanner) { const s = ctx.createStereoPanner(); s.pan.value = clamp(p, -1, 1); return s; }
    return gain(1); // very old Safari: no stereo panner, stay mono
  }
  function panner(model, ref, roll) {
    const p = ctx.createPanner();
    p.panningModel = model; p.distanceModel = 'inverse';
    p.refDistance = ref; p.maxDistance = 10000; p.rolloffFactor = roll;
    return p;
  }
  function setPos(p, x, y, z) {
    if (p.positionX) { p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z; }
    else p.setPosition(x, y, z);
  }
  function sp(param, v, tc = 0.2, t) { param.setTargetAtTime(v, t === undefined ? ctx.currentTime : t, tc); }
  function cleanup(src, nodes) { src.onended = () => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } }; }
  function noiseSrc(buf, when, dur) {
    const s = ctx.createBufferSource(); s.buffer = buf;
    s.start(when, rand(0, Math.max(0, buf.duration - dur - 0.05)));
    s.stop(when + dur);
    return s;
  }
  function spot(dmin, dmax, y = 0.6) {
    const a = Math.random() * Math.PI * 2, d = rand(dmin, dmax);
    return { x: st.lx + Math.cos(a) * d, y, z: st.lz + Math.sin(a) * d };
  }
  function toBuses(node, dry, wet) {
    // connects node to a dry bus and to reverb with send amount wet
    node.connect(dry);
    if (wet > 0) { const s = gain(wet); node.connect(s); s.connect(N.revIn); return s; }
    return null;
  }

  // ---------- buffers ----------
  function makeNoise(kind, secs) {
    const sr = ctx.sampleRate, n = Math.floor(sr * secs), X = Math.floor(sr * 0.05);
    const g = new Float32Array(n + X);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0, mean = 0;
    for (let i = 0; i < n + X; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') g[i] = w;
      else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        g[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
      } else { last = (last + 0.02 * w) / 1.02; g[i] = last; }
      mean += g[i];
    }
    mean /= n + X;
    const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = g[i] - mean;
    for (let i = 0; i < X; i++) { const w = i / X; d[i] = (g[i] - mean) * w + (g[n + i] - mean) * (1 - w); } // seamless loop
    let s = 0;
    for (let i = 0; i < n; i++) s += d[i] * d[i];
    const k = 0.25 / Math.sqrt(s / n || 1);
    for (let i = 0; i < n; i++) d[i] *= k;
    return buf;
  }
  function makeIR(secs) {
    const sr = ctx.sampleRate, n = Math.floor(sr * secs), pre = Math.floor(sr * 0.018);
    const buf = ctx.createBuffer(2, n, sr);
    const tau = secs / 5.5;
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let y = 0;
      for (let i = pre; i < n; i++) {
        const t = (i - pre) / sr;
        const a = 0.55 * Math.exp(-t / (secs * 0.3)) + 0.035; // darkening tail
        y += a * ((Math.random() * 2 - 1) - y);
        d[i] = y * Math.exp(-t / tau) * Math.min(1, t / 0.03 + 0.2);
      }
      // a few sparse early reflections (shoreline / water)
      for (let r = 0; r < 6; r++) {
        const i = pre + Math.floor(sr * rand(0.01, 0.09));
        d[i] += rand(-0.6, 0.6) * (1 - r / 8);
      }
    }
    return buf;
  }
  function makeBell() {
    const sr = ctx.sampleRate, n = Math.floor(sr * 5), f = 440;
    const P = [[0.5, 0.1, 4.0], [1, 1, 3.0], [2, 0.3, 1.4], [2.76, 0.2, 0.85], [4.07, 0.08, 0.45], [5.4, 0.05, 0.28]];
    const d = new Float32Array(n);
    for (const [r, a, tau] of P) {
      const w = (2 * Math.PI * f * r) / sr, c = Math.cos(w), s = Math.sin(w), dk = Math.exp(-1 / (tau * sr));
      let re = 1, im = 0, e = a;
      for (let i = 0; i < n; i++) {
        d[i] += im * e;
        const nr = re * c - im * s; im = re * s + im * c; re = nr; e *= dk;
      }
    }
    const att = Math.floor(sr * 0.003);
    for (let i = 0; i < att; i++) d[i] *= i / att;
    const tail = Math.floor(sr * 0.2);
    for (let i = 0; i < tail; i++) d[n - 1 - i] *= i / tail;
    let pk = 0;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(d[i]));
    const fw = ctx.createBuffer(1, n, sr), rv = ctx.createBuffer(1, n, sr);
    const a = fw.getChannelData(0), b = rv.getChannelData(0);
    for (let i = 0; i < n; i++) { a[i] = (d[i] / pk) * 0.8; b[n - 1 - i] = a[i]; }
    return { fw, rv };
  }
  // Seamless 4 s loop of a glass hum; all partials quantized to 0.25 Hz so the loop is periodic.
  function makeHum(idx) {
    if (humCache.has(idx)) return humCache.get(idx);
    const sr = ctx.sampleRate, L = 4, n = sr * L;
    const q = (x) => Math.round(x * L) / L;
    const f = q(mtof(PENT[idx]));
    const parts = [[f, 0.55], [f + 0.5, 0.35], [q(f * 2), 0.09], [q(f * 3), 0.03], [q(f * 2.76), 0.025]];
    const ghost = idx === 6;
    const tr = ghost ? 2.75 : 4.5 + idx * 0.25, depth = ghost ? 0.45 : 0.16;
    const d = new Float32Array(n);
    for (const [pf, a] of parts) {
      const w = (2 * Math.PI * pf) / sr, c = Math.cos(w), s = Math.sin(w), ph = Math.random() * 6.283;
      let re = Math.cos(ph), im = Math.sin(ph);
      for (let i = 0; i < n; i++) {
        d[i] += im * a;
        const nr = re * c - im * s; im = re * s + im * c; re = nr;
      }
    }
    const buf = ctx.createBuffer(1, n, sr), out = buf.getChannelData(0);
    let pk = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const amp = (1 - depth * (0.5 + 0.5 * Math.sin(2 * Math.PI * tr * t))) * (0.82 + 0.18 * Math.sin(2 * Math.PI * 0.25 * t + idx));
      out[i] = d[i] * amp;
      pk = Math.max(pk, Math.abs(out[i]));
    }
    for (let i = 0; i < n; i++) out[i] = (out[i] / pk) * 0.5;
    humCache.set(idx, buf);
    return buf;
  }

  // ---------- graph ----------
  function build() {
    B = {};
    B.white = makeNoise('white', 2);
    B.pink = makeNoise('pink', 4);
    B.brown = makeNoise('brown', 4);
    const bell = makeBell(); B.bell = bell.fw; B.bellRev = bell.rv;

    N = {};
    // master: sum -> underwater LP -> compressor -> makeup -> limiter -> out(fade) -> mute -> dest
    N.sum = gain(1);
    N.lp = filt('lowpass', 18000, 1);
    N.comp = ctx.createDynamicsCompressor();
    N.comp.threshold.value = -20; N.comp.knee.value = 10; N.comp.ratio.value = 2.5;
    N.comp.attack.value = 0.02; N.comp.release.value = 0.3;
    N.makeup = gain(1.3);
    N.lim = ctx.createDynamicsCompressor();
    N.lim.threshold.value = -3; N.lim.knee.value = 0; N.lim.ratio.value = 20;
    N.lim.attack.value = 0.002; N.lim.release.value = 0.1;
    N.out = gain(0);
    N.mute = gain(muted ? 0 : 0.9);
    N.sum.connect(N.lp); N.lp.connect(N.comp); N.comp.connect(N.makeup); N.makeup.connect(N.lim);
    N.lim.connect(N.out); N.out.connect(N.mute); N.mute.connect(ctx.destination);

    // reverb
    N.revIn = gain(1);
    N.conv = ctx.createConvolver();
    N.conv.buffer = makeIR(4.6);
    N.revOut = gain(0.8);
    N.revIn.connect(N.conv); N.conv.connect(N.revOut); N.revOut.connect(N.sum);

    // buses
    N.music = gain(0.8); N.amb = gain(0.75); N.sfx = gain(0.9); N.vox = gain(1);
    for (const b of [N.music, N.amb, N.sfx, N.vox]) b.connect(N.sum);
    N.musicSend = gain(0.5); N.music.connect(N.musicSend); N.musicSend.connect(N.revIn);
    N.ambSend = gain(0.22); N.amb.connect(N.ambSend); N.ambSend.connect(N.revIn);
    N.sfxSend = gain(0.18); N.sfx.connect(N.sfxSend); N.sfxSend.connect(N.revIn);

    buildAmbience();
    buildMusic();
  }

  function lfo(f, depth, target, type = 'sine') {
    const o = osc(type, f), g = gain(depth);
    o.connect(g); g.connect(target); o.start(ctx.currentTime + rand(0, 0.5));
    return { o, g };
  }
  function loopSrc(buf, rate = 1) {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    s.start(ctx.currentTime, rand(0, buf.duration * 0.9));
    return s;
  }

  function buildAmbience() {
    // hull lapping: brown-noise body (left-ish) + pink mid lap (right-ish), slow swells
    N.lapF1 = filt('bandpass', 380, 0.9); N.lapG1 = gain(0.35);
    loopSrc(B.brown).connect(N.lapF1); N.lapF1.connect(N.lapG1);
    const p1 = pan(-0.35); N.lapG1.connect(p1); p1.connect(N.amb);
    lfo(0.21, 0.12, N.lapG1.gain);
    N.lapF2 = filt('bandpass', 900, 1.4); N.lapG2 = gain(0.12);
    loopSrc(B.pink).connect(N.lapF2); N.lapF2.connect(N.lapG2);
    const p2 = pan(0.35); N.lapG2.connect(p2); p2.connect(N.amb);
    lfo(0.33, 0.05, N.lapG2.gain);
    // bow-wake hiss (speed)
    N.hissF = filt('highpass', 1800, 0.5); N.hissG = gain(0);
    loopSrc(B.white).connect(N.hissF); N.hissF.connect(N.hissG); N.hissG.connect(N.amb);
    // distant wind: two decorrelated pink sources, wide
    N.windG = gain(0.07);
    N.windF = [];
    for (const p of [-0.8, 0.8]) {
      const f = filt('lowpass', 480, 0.5); N.windF.push(f);
      loopSrc(B.pink).connect(f); const pp = pan(p); f.connect(pp); pp.connect(N.windG);
    }
    N.windG.connect(N.amb);
    const wl = osc('sine', 0.06), wlg = gain(220); wl.connect(wlg); for (const f of N.windF) wlg.connect(f.frequency); wl.start();
    lfo(0.045, 0.03, N.windG.gain);

    const t = ctx.currentTime;
    A.lap = t + 0.5;
    A.crickets = [];
    for (let i = 0; i < 5; i++) {
      const c = spot(14, 45, 0.8);
      c.f = rand(3700, 5200); c.pulses = 2 + ((Math.random() * 3) | 0);
      c.plen = rand(0.016, 0.028); c.gap = rand(0.032, 0.05);
      c.period = rand(0.8, 2.1); c.next = t + rand(0.5, 3);
      A.crickets.push(c);
    }
    A.frogs = [];
    for (let i = 0; i < 3; i++) { const f = spot(10, 38, 0.3); f.f = rand(85, 150); f.next = t + rand(2, 8); A.frogs.push(f); }
    A.loon = t + rand(18, 32);
    A.bird = t + 1;
  }

  function buildMusic() {
    N.L = [];
    for (let i = 0; i < 8; i++) { const g = gain(0); g.connect(N.music); N.L.push(g); }
    // pad: 4 voices x 2 detuned saws -> lowpass -> swell -> L0
    N.padF = filt('lowpass', 650, 0.6);
    N.padSwell = gain(0.8);
    N.padF.connect(N.padSwell); N.padSwell.connect(N.L[0]);
    lfo(0.05, 200, N.padF.frequency);
    N.wobble = gain(0);
    const wo = osc('sine', 0.11); wo.connect(N.wobble); wo.start();
    N.pad = [];
    const ch = NIGHT.i;
    for (let i = 0; i < 4; i++) {
      const f = mtof(ch.n[i]);
      const o1 = osc('sawtooth', f), o2 = osc('sawtooth', f), g = gain(0.045);
      o1.detune.value = -6; o2.detune.value = 6;
      o1.connect(g); o2.connect(g); g.connect(N.padF); N.wobble.connect(o2.detune);
      o1.start(); o2.start();
      N.pad.push({ o1, o2 });
    }
    // drone: root sine + octave triangle -> L1
    N.d1 = osc('sine', mtof(ch.b)); N.d2 = osc('triangle', mtof(ch.b + 12));
    const dg1 = gain(0.16), dg2 = gain(0.06);
    N.d1.connect(dg1); N.d2.connect(dg2); dg1.connect(N.L[1]); dg2.connect(N.L[1]);
    N.d1.start(); N.d2.start();
    // choir-ish voice -> L3, shared vibrato
    N.vib = gain(6);
    const vo = osc('sine', 4.8); vo.connect(N.vib); vo.start();
    N.choir = osc('triangle', mtof(ch.n[2] + 12));
    const cf = filt('lowpass', 1500, 0.5), cg = gain(0.05);
    N.choir.connect(cf); cf.connect(cg); cg.connect(N.L[3]); N.vib.connect(N.choir.detune); N.choir.start();
    // L7: warm glass drone made of lantern hums an octave down
    for (const idx of [0, 3]) { const s = loopSrc(makeHum(idx), 0.5), g = gain(0.22); s.connect(g); g.connect(N.L[7]); }

    M.next = ctx.currentTime + 0.2; M.queued = 'i';
    M.bell = ctx.currentTime + 3; M.shim = ctx.currentTime + 6;
    applyProgress(0.1);
  }

  // ---------- one-shot instruments ----------
  function bell(m, when, g, dest, wet = 0.4, panv = 0, rev = false) {
    const s = ctx.createBufferSource(); s.buffer = rev ? B.bellRev : B.bell;
    s.playbackRate.value = mtof(m) / 440;
    const gg = gain(g), p = pan(panv);
    s.connect(gg); gg.connect(p);
    const send = toBuses(p, dest, wet);
    s.start(when);
    cleanup(s, [gg, p, send].filter(Boolean));
    return s;
  }
  function drop(when, f0, dur, peak, panv, dest = N.sfx, ratio = 2.2) {
    const o = osc('sine', f0), g = gain(0), p = pan(panv);
    o.frequency.setValueAtTime(f0, when);
    o.frequency.exponentialRampToValueAtTime(f0 * ratio, when + dur * 0.5);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), when + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g); g.connect(p); p.connect(dest);
    o.start(when); o.stop(when + dur + 0.02);
    cleanup(o, [g, p]);
  }
  function noiseHit(buf, when, { type = 'bandpass', f = 800, f2 = null, q = 1, a = 0.01, d = 0.3, peak = 0.3, panv = 0, dest = N.sfx, wet = 0 } = {}) {
    const dur = a + d + 0.05;
    const s = noiseSrc(buf, when, dur), fl = filt(type, f, q), g = gain(0), p = pan(panv);
    if (f2) { fl.frequency.setValueAtTime(f, when); fl.frequency.exponentialRampToValueAtTime(f2, when + a + d); }
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), when + a);
    g.gain.exponentialRampToValueAtTime(0.0001, when + a + d);
    s.connect(fl); fl.connect(g); g.connect(p);
    const send = toBuses(p, dest, wet);
    cleanup(s, [fl, g, p, send].filter(Boolean));
  }
  function flute(m, when, dur, peak, dest, wet = 0.5) {
    const o = osc('triangle', mtof(m)), f = filt('lowpass', 2200, 0.5), g = gain(0);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + Math.min(0.25, dur * 0.4));
    g.gain.setTargetAtTime(peak * 0.8, when + 0.3, 0.4);
    g.gain.setTargetAtTime(0, when + dur, 0.18);
    o.connect(f); f.connect(g);
    const send = toBuses(g, dest, wet);
    N.vib.connect(o.detune);
    o.start(when); o.stop(when + dur + 1.2);
    o.onended = () => {
      try { N.vib.disconnect(o.detune); } catch (e) { /* */ }
      for (const n of [f, g, send]) { try { n.disconnect(); } catch (e) { /* */ } }
    };
  }
  function reverseSwell(notes, peakAt, len, peak, dest = N.music) {
    const t0 = Math.max(ctx.currentTime + 0.02, peakAt - len);
    for (const m of notes) {
      const o = osc('triangle', mtof(m)), g = gain(0);
      o.detune.value = rand(-12, 12);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, peakAt);
      g.gain.linearRampToValueAtTime(0, peakAt + 0.05);
      o.connect(g);
      const send = toBuses(g, dest, 0.9);
      o.start(t0); o.stop(peakAt + 0.1);
      cleanup(o, [g, send]);
    }
  }

  // ---------- ambience events ----------
  function lap(T) {
    const s = st.speed;
    noiseHit(B.pink, T, { f: rand(450, 1100), q: 1.2, a: rand(0.04, 0.09), d: rand(0.18, 0.4), peak: (0.12 + 0.25 * s) * rand(0.5, 1), panv: rand(-0.6, 0.6), dest: N.amb });
    if (Math.random() < 0.25 + 0.3 * s) drop(T + rand(0.05, 0.3), rand(900, 1700), 0.07, 0.025 + 0.03 * s, rand(-0.5, 0.5), N.amb);
  }
  function chirp(c, T) {
    const o = osc('sine', c.f), g = gain(0), p = panner('equalpower', 8, 1);
    setPos(p, c.x, c.y, c.z);
    const gg = g.gain;
    gg.setValueAtTime(0, T);
    let t = T;
    for (let k = 0; k < c.pulses; k++) {
      gg.setValueAtTime(0, t);
      gg.linearRampToValueAtTime(0.08, t + 0.004);
      gg.setValueAtTime(0.08, t + c.plen - 0.004);
      gg.linearRampToValueAtTime(0, t + c.plen);
      t += c.plen + c.gap;
    }
    o.frequency.setValueAtTime(c.f, T); o.frequency.linearRampToValueAtTime(c.f * 0.985, t);
    o.connect(g); g.connect(p); p.connect(N.amb);
    o.start(T); o.stop(t + 0.02);
    cleanup(o, [g, p]);
  }
  function croak(fr, T) {
    const calls = 1 + ((Math.random() * 3) | 0);
    for (let c = 0; c < calls; c++) {
      const t0 = T + c * rand(0.3, 0.42), dur = rand(0.16, 0.28), f = fr.f * rand(0.95, 1.05);
      const o = osc('sawtooth', f), bp = filt('bandpass', f * 5.5, 3), am = gain(0), g = gain(0.45), p = panner('equalpower', 6, 1);
      setPos(p, fr.x, fr.y, fr.z);
      o.frequency.setValueAtTime(f, t0); o.frequency.exponentialRampToValueAtTime(f * 0.86, t0 + dur);
      const rate = rand(24, 34);
      for (let t = t0; t < t0 + dur; t += 1 / rate) {
        am.gain.setValueAtTime(0.08, t);
        am.gain.linearRampToValueAtTime(1, t + 0.005);
        am.gain.linearRampToValueAtTime(0.08, t + 0.6 / rate);
      }
      am.gain.setValueAtTime(0, t0 + dur + 0.01);
      o.connect(bp); bp.connect(am); am.connect(g); g.connect(p); p.connect(N.amb);
      o.start(t0); o.stop(t0 + dur + 0.03);
      cleanup(o, [bp, am, g, p]);
    }
  }
  function loon(T) {
    const pos = spot(90, 160, 2);
    const eerie = st.mirror > 0.5;
    const f0 = (eerie ? 420 : 560) * rand(0.95, 1.05);
    const o = osc('triangle', f0), o2 = osc('sine', f0 * 2.005), g2 = gain(0.12);
    const lf = filt('lowpass', 1700, 0.5), g = gain(0), p = panner('equalpower', 30, 1);
    setPos(p, pos.x, pos.y, pos.z);
    const vib = osc('sine', 5.2), vg = gain(f0 * 0.012);
    vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
    const fr = o.frequency, fr2 = o2.frequency;
    const two = Math.random() < 0.6;
    const pts = two
      ? [[0, 0.93], [0.3, 1], [1.4, 1], [1.6, 1.5], [2.6, 1.48], [3.0, 1.3]]
      : [[0, 0.9], [0.4, 1.12], [2.2, 1.1], [2.8, 0.92]];
    const end = pts[pts.length - 1][0];
    fr.setValueAtTime(f0 * pts[0][1], T); fr2.setValueAtTime(f0 * pts[0][1] * 2.005, T);
    for (let k = 1; k < pts.length; k++) {
      const [tt, r] = pts[k];
      fr.linearRampToValueAtTime(f0 * r, T + tt); fr2.linearRampToValueAtTime(f0 * r * 2.005, T + tt);
    }
    const pk = 0.16;
    if (eerie) { // reversed-sounding: slow exponential swell, abrupt cut
      g.gain.setValueAtTime(0.0001, T);
      g.gain.exponentialRampToValueAtTime(pk, T + end - 0.05);
      g.gain.linearRampToValueAtTime(0, T + end);
    } else {
      g.gain.setValueAtTime(0, T);
      g.gain.linearRampToValueAtTime(pk, T + 0.35);
      if (two) { g.gain.setValueAtTime(pk, T + 1.4); g.gain.linearRampToValueAtTime(pk * 0.5, T + 1.5); g.gain.linearRampToValueAtTime(pk, T + 1.65); }
      g.gain.setValueAtTime(pk, T + end - 0.5);
      g.gain.linearRampToValueAtTime(0, T + end);
    }
    o.connect(lf); o2.connect(g2); g2.connect(lf); lf.connect(g); g.connect(p); p.connect(N.amb);
    const send = gain(0.7); g.connect(send); send.connect(N.revIn);
    for (const x of [o, o2, vib]) { x.start(T); x.stop(T + end + 0.05); }
    cleanup(o, [o2, g2, lf, g, p, send, vg, vib]);
  }
  function birdCall(T) {
    const pos = spot(20, 60, 4);
    const n = 2 + ((Math.random() * 5) | 0), base = rand(2400, 3800);
    const o = osc('sine', base), g = gain(0), p = panner('equalpower', 10, 1);
    setPos(p, pos.x, pos.y, pos.z);
    let t = T;
    o.frequency.setValueAtTime(base, T);
    g.gain.setValueAtTime(0, T);
    for (let k = 0; k < n; k++) {
      const up = Math.random() < 0.5, d = rand(0.05, 0.1);
      o.frequency.setValueAtTime(base * (up ? 0.8 : 1.25), t);
      o.frequency.exponentialRampToValueAtTime(base * (up ? 1.25 : 0.8), t + d);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.035, t + 0.01);
      g.gain.linearRampToValueAtTime(0, t + d);
      t += d + rand(0.04, 0.12);
    }
    o.connect(g); g.connect(p); p.connect(N.amb);
    o.start(T); o.stop(t + 0.05);
    cleanup(o, [g, p]);
  }

  function ambTick(t, ahead) {
    while (A.lap < ahead) { const T = Math.max(A.lap, t); lap(T); A.lap = T + lerp(2.6, 0.5, st.speed) * rand(0.6, 1.4); }
    const life = (1 - st.mirror) * (1 - st.under);
    const cr = life * (1 - 0.85 * st.dawn);
    for (const c of A.crickets) {
      const dx = c.x - st.lx, dz = c.z - st.lz;
      if (dx * dx + dz * dz > 70 * 70) Object.assign(c, spot(14, 45, 0.8));
      while (c.next < ahead) {
        const T = Math.max(c.next, t);
        if (Math.random() < cr * 0.8) chirp(c, T);
        c.next = T + c.period * rand(0.85, 1.3);
      }
    }
    const fr = life * (1 - 0.7 * st.dawn);
    for (const f of A.frogs) {
      const dx = f.x - st.lx, dz = f.z - st.lz;
      if (dx * dx + dz * dz > 60 * 60) Object.assign(f, spot(10, 38, 0.3));
      while (f.next < ahead) { const T = Math.max(f.next, t); if (Math.random() < fr * 0.7) croak(f, T); f.next = T + rand(3, 9); }
    }
    while (A.loon < ahead) {
      const T = Math.max(A.loon, t);
      if (st.under < 0.5 && st.dawn < 0.6) loon(T);
      A.loon = T + (st.mirror > 0.5 ? rand(28, 55) : rand(55, 120));
    }
    while (A.bird < ahead) {
      const T = Math.max(A.bird, t);
      if (st.dawn > 0.05 && Math.random() < st.dawn * (1 - st.under)) birdCall(T);
      A.bird = T + rand(1.2, 4);
    }
  }

  // ---------- music ----------
  function applyChord(ch, T, d) {
    const tc = lerp(0.35, 1.8, st.mirror);
    for (let i = 0; i < 4; i++) {
      const f = mtof(ch.n[i]), Ti = T + rand(0, 0.6);
      N.pad[i].o1.frequency.setTargetAtTime(f, Ti, tc);
      N.pad[i].o2.frequency.setTargetAtTime(f, Ti, tc);
    }
    N.d1.frequency.setTargetAtTime(mtof(ch.b), T, tc * 0.7);
    N.d2.frequency.setTargetAtTime(mtof(ch.b + 12), T, tc * 0.7);
    N.choir.frequency.setTargetAtTime(mtof(ch.n[2] + 12), T + 0.4, tc);
    N.padSwell.gain.setTargetAtTime(1, T, 1.2);
    N.padSwell.gain.setTargetAtTime(0.7, T + d * 0.55, 2.5);
  }
  function scaleNotes(lo, hi) {
    const pcs = st.mirror > 0.5 ? PHRYG : DORIAN, out = [];
    for (let m = lo; m <= hi; m++) if (pcs.includes(m % 12)) out.push(m);
    return out;
  }
  function melodyPhrase(ch, T) {
    const sc = scaleNotes(67, 84);
    const tones = ch.n.map((m) => m + 12).filter((m) => m >= 67 && m <= 84);
    let m = tones.length ? pick(tones) : 74;
    let idx = Math.max(0, sc.indexOf(m));
    if (sc.indexOf(m) < 0) idx = (sc.length / 2) | 0;
    let t = T;
    const count = 2 + ((Math.random() * 3) | 0);
    for (let k = 0; k < count; k++) {
      const dur = rand(0.9, 2.0);
      flute(sc[idx], t, dur, 0.07, N.L[6], 0.6);
      t += dur + (Math.random() < 0.3 ? rand(0.3, 0.8) : 0);
      idx = clamp(idx + pick([-2, -1, -1, 1, 1, 2]), 0, sc.length - 1);
    }
  }
  function musicTick(t, ahead) {
    if (st.ending) return;
    while (M.next < ahead) {
      const T = Math.max(M.next, t);
      const pool = st.mirror > 0.5 ? MIRROR : NIGHT;
      const key = pool[M.queued] ? M.queued : 'i';
      const ch = pool[key];
      const d = st.mirror > 0.5 ? rand(7, 9.5) : rand(9, 12.5);
      applyChord(ch, T, d);
      M.queued = wpick(ch.nx);
      if (st.mirror > 0.15) {
        const nx = pool[M.queued];
        reverseSwell([nx.n[1] + 12, nx.n[3] + 12], T + d, 2.8, 0.05 * st.mirror);
      }
      if (st.progress >= 4) {
        bell(ch.b + 12, T, 0.3, N.L[4], 0.5);
        bell(ch.b + 19, T + d * 0.5, 0.18, N.L[4], 0.5);
      }
      if (st.progress >= 6 && Math.random() < 0.55) melodyPhrase(ch, T + rand(0.8, 2.5));
      M.next = T + d;
    }
    const avail = Math.max(st.progress, st.picked);
    if (avail >= 2) {
      while (M.bell < ahead) {
        const T = Math.max(M.bell, t);
        const set = PENT.slice(0, clamp(avail, 1, 7));
        let m = pick(set) + (Math.random() < 0.3 ? 12 : 0);
        const mir = st.mirror > 0.5;
        bell(mir ? m - 12 : m, T, 0.16, N.L[2], 0.55, rand(-0.5, 0.5), mir && Math.random() < 0.5);
        M.bell = T + rand(2.2, 4.5);
      }
    } else M.bell = t + 1;
    if (st.progress >= 5) {
      while (M.shim < ahead) {
        const T = Math.max(M.shim, t);
        const n = 2 + ((Math.random() * 2) | 0);
        let i = (Math.random() * 6) | 0;
        for (let k = 0; k < n; k++) { bell(EXT[i + 6], T + k * rand(0.12, 0.25), 0.08, N.L[5], 0.7, rand(-0.8, 0.8)); i += pick([1, 2]); }
        M.shim = T + rand(4, 8);
      }
    } else M.shim = t + 1;
  }
  const LAYER = [0.9, 0.55, 0.6, 0.4, 0.55, 0.45, 0.6, 0.25];
  function applyProgress(tc = 2) {
    if (!ctx || st.ending) return;
    const n = st.progress, t = ctx.currentTime;
    N.L[0].gain.setTargetAtTime(0.55 + 0.06 * n, t, tc);
    for (let i = 1; i < 8; i++) N.L[i].gain.setTargetAtTime(n >= i ? LAYER[i] : 0, t, tc);
    N.padF.frequency.setTargetAtTime(650 + 90 * n, t, tc);
  }

  // ---------- phase ----------
  const applied = { mirror: -1, dawn: -1, speed: -1 };
  function applyPhase() {
    if (!ctx) return;
    const m = st.mirror, d = st.dawn;
    if (Math.abs(m - applied.mirror) < 0.01 && Math.abs(d - applied.dawn) < 0.01) return;
    applied.mirror = m; applied.dawn = d;
    const tc = 0.5;
    sp(N.revOut.gain, 0.8 + 0.7 * m - 0.15 * d, tc);
    sp(N.musicSend.gain, 0.5 + 0.45 * m, tc);
    sp(N.wobble.gain, 30 * m, tc);
    for (const v of N.pad) { sp(v.o1.detune, -6 - 18 * m, tc); sp(v.o2.detune, 6 + 18 * m, tc); }
    sp(N.windG.gain, 0.07 * (1 - 0.45 * m) * (1 - 0.4 * d), tc);
    for (const f of N.windF) sp(f.frequency, 480 - 220 * m + 150 * d, tc);
    sp(N.amb.gain, 0.75 * (1 - 0.3 * m), tc);
  }
  function applySpeed() {
    if (!ctx) return;
    const s = st.speed;
    if (Math.abs(s - applied.speed) < 0.01) return;
    applied.speed = s;
    const tc = 0.25;
    sp(N.lapG1.gain, 0.35 + 0.45 * s, tc);
    sp(N.lapF1.frequency, 380 + 380 * s, tc);
    sp(N.lapG2.gain, 0.12 + 0.3 * s, tc);
    sp(N.hissG.gain, 0.16 * Math.pow(s, 1.5), tc);
  }
  function setUnderwaterInternal(k, tc = 0.15) {
    st.under = clamp(k, 0, 1);
    if (!ctx) return;
    const t = ctx.currentTime;
    N.lp.frequency.cancelScheduledValues(t);
    N.lp.frequency.setTargetAtTime(18000 * Math.pow(380 / 18000, st.under), t + 0.01, tc);
  }

  // ---------- lantern voices ----------
  function buildVoice(v) {
    const t = ctx.currentTime;
    v.idx = clamp(v.pitchIndex | 0, 0, 6);
    v.src = loopSrc(makeHum(v.idx));
    v.humG = gain(0.3); v.vg = gain(0); v.lp = filt('lowpass', 16000, 0.5);
    v.pan = panner('HRTF', 4, 1); v.send = gain(0.1);
    v.src.connect(v.humG); v.humG.connect(v.vg); v.vg.connect(v.lp); v.lp.connect(v.pan); v.pan.connect(N.vox);
    v.lp.connect(v.send); v.send.connect(N.revIn);
    v.vg.gain.setTargetAtTime(v.level, t, 0.3);
    v.applied = v.level; v.lpF = 16000;
    v.next = t + rand(0.5, 3); v.period = 3.2 + v.idx * 0.41;
    v.built = true;
    updateVoice(v);
  }
  function updateVoice(v) {
    const o = v.obj;
    let x = 0, y = 0, z = 0;
    const e = o && o.matrixWorld && o.matrixWorld.elements;
    if (e) { x = e[12]; y = e[13]; z = e[14]; } else if (o && o.position) { x = o.position.x; y = o.position.y; z = o.position.z; }
    setPos(v.pan, x, y, z);
    const dx = x - st.lx, dy = y - st.ly, dz = z - st.lz, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const f = 900 + 15000 * Math.exp(-d / 40);
    if (Math.abs(f - v.lpF) / v.lpF > 0.04) {
      v.lpF = f;
      sp(v.lp.frequency, f, 0.1);
      sp(v.send.gain, 0.12 * (0.35 + 0.65 * Math.exp(-d / 60)), 0.2);
    }
  }
  function voiceTick(t, ahead) {
    for (const v of voices.values()) {
      if (!v.built || v.removed) continue;
      while (v.next < ahead) {
        const T = Math.max(v.next, t);
        if (v.level > 0.02) bell(PENT[v.idx] + 12, T, 0.32, v.vg, 0, 0, v.idx === 6);
        v.next = T + v.period * rand(0.8, 1.3);
      }
    }
  }

  // ---------- scheduler & lifecycle ----------
  function tick() {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime, ahead = t + 0.3;
    ambTick(t, ahead);
    voiceTick(t, ahead);
    musicTick(t, ahead);
    for (const v of voices.values()) if (v.built && !v.removed) updateVoice(v);
  }
  function onVisibility() {
    if (!ctx) return;
    if (document.hidden) safe(ctx.suspend());
    else safe(ctx.resume());
  }
  function onGesture() {
    if (ctx && ctx.state !== 'running' && !document.hidden) safe(ctx.resume());
  }

  // ---------- public API ----------
  const api = {
    start() {
      if (!AC) return;
      if (!ctx) {
        try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
        try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { /* */ }
        build();
      }
      try { // iOS unlock: play one silent sample inside the gesture
        const b = ctx.createBuffer(1, 1, 22050), s = ctx.createBufferSource();
        s.buffer = b; s.connect(ctx.destination); s.start(0);
      } catch (e) { /* */ }
      if (ctx.state !== 'running') safe(ctx.resume());
      if (!started) {
        started = true;
        N.out.gain.setTargetAtTime(1, ctx.currentTime + 0.05, 1.2);
        for (const v of voices.values()) if (!v.built && !v.removed) buildVoice(v);
        applied.speed = -1; applied.mirror = -1;
        applySpeed(); applyPhase(); applyProgress(1);
        timer = setInterval(tick, 90);
        document.addEventListener('visibilitychange', onVisibility);
        document.addEventListener('pointerdown', onGesture, true);
        document.addEventListener('touchend', onGesture, true);
        document.addEventListener('keydown', onGesture, true);
      }
    },

    setListener(p, q) {
      if (!p) return;
      st.lx = p.x; st.ly = p.y; st.lz = p.z;
      if (!ctx) return;
      const L = ctx.listener;
      let fx = 0, fy = 0, fz = -1, ux = 0, uy = 1, uz = 0;
      if (q) {
        const { x, y, z, w } = q;
        fx = -2 * (x * z + w * y); fy = -2 * (y * z - w * x); fz = -(1 - 2 * (x * x + y * y));
        ux = 2 * (x * y - w * z); uy = 1 - 2 * (x * x + z * z); uz = 2 * (y * z + w * x);
      }
      if (L.positionX) {
        L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
        L.forwardX.value = fx; L.forwardY.value = fy; L.forwardZ.value = fz;
        L.upX.value = ux; L.upY.value = uy; L.upZ.value = uz;
      } else {
        L.setPosition(p.x, p.y, p.z);
        L.setOrientation(fx, fy, fz, ux, uy, uz);
      }
      for (const v of voices.values()) if (v.built && !v.removed) updateVoice(v);
    },

    addVoice(id, object3D, pitchIndex) {
      const old = voices.get(id);
      if (old) old.handle.remove();
      const v = { id, obj: object3D, pitchIndex, level: 1, built: false, removed: false };
      v.handle = {
        setLevel(k) {
          k = clamp(+k || 0, 0, 1);
          v.level = k;
          if (v.built && !v.removed && Math.abs(k - v.applied) > 0.005) { v.applied = k; sp(v.vg.gain, k, 0.15); }
        },
        remove() {
          if (v.removed) return;
          v.removed = true;
          if (voices.get(id) === v) voices.delete(id);
          if (!v.built) return;
          const t = ctx.currentTime;
          v.vg.gain.cancelScheduledValues(t);
          v.vg.gain.setTargetAtTime(0, t, 0.12);
          v.src.stop(t + 0.8);
          v.src.onended = () => { for (const n of [v.humG, v.vg, v.lp, v.pan, v.send]) { try { n.disconnect(); } catch (e) { /* */ } } };
        },
      };
      voices.set(id, v);
      if (ctx && started) buildVoice(v);
      return v.handle;
    },

    oar(strength = 0.7) {
      if (!ctx) return;
      const s = clamp(strength, 0.1, 1), t = ctx.currentTime + 0.01, side = rand(-0.25, 0.25);
      if (Math.random() < 0.5) { // wooden knock in the oarlock
        noiseHit(B.white, t, { f: 1300, q: 4, a: 0.002, d: 0.05, peak: 0.12 * s, panv: side });
        drop(t, 190, 0.08, 0.05 * s, side, N.sfx, 0.9);
      }
      noiseHit(B.pink, t + 0.03, { f: 260, f2: 820, q: 0.9, a: 0.14, d: 0.5, peak: 0.9 * s, panv: side });  // pull
      noiseHit(B.brown, t + 0.03, { type: 'lowpass', f: 300, q: 0.7, a: 0.12, d: 0.45, peak: 0.6 * s, panv: side }); // body
      const n = 3 + Math.round(5 * s);
      for (let i = 0; i < n; i++) drop(t + 0.6 + rand(0, 0.95), rand(650, 1600), rand(0.05, 0.09), rand(0.04, 0.11) * s, rand(-0.6, 0.6));
    },

    splash() {
      if (!ctx) return;
      const t = ctx.currentTime + 0.01;
      noiseHit(B.white, t, { type: 'lowpass', f: 7000, f2: 700, q: 0.5, a: 0.015, d: 0.9, peak: 0.5, wet: 0.3 });
      noiseHit(B.brown, t, { type: 'lowpass', f: 220, q: 1, a: 0.01, d: 0.4, peak: 0.7 });
      for (let i = 0; i < 10; i++) drop(t + rand(0.1, 1.3), rand(600, 1800), rand(0.05, 0.1), rand(0.04, 0.1), rand(-0.7, 0.7));
    },

    dive() {
      if (!ctx) return;
      api.splash();
      const t = ctx.currentTime;
      setUnderwaterInternal(1, 0.12);
      for (let i = 0; i < 14; i++) drop(t + rand(0.2, 1.6), rand(180, 520), rand(0.08, 0.18), rand(0.06, 0.14), rand(-0.8, 0.8), N.sfx, 2.6);
      clearTimeout(underTimer);
      underTimer = setTimeout(() => { if (st.under > 0.5) setUnderwaterInternal(0, 0.4); }, 7000);
    },

    setUnderwater(k) { setUnderwaterInternal(+k || 0, 0.15); },

    surface() {
      if (!ctx) return;
      clearTimeout(underTimer); clearTimeout(diveTimer);
      const t = ctx.currentTime + 0.01;
      setUnderwaterInternal(0, 0.13);
      noiseHit(B.white, t, { f: 2500, f2: 5000, q: 0.7, a: 0.05, d: 0.45, peak: 0.35, wet: 0.2 });  // gush
      noiseHit(B.pink, t + 0.05, { f: 500, f2: 1600, q: 0.6, a: 0.25, d: 0.6, peak: 0.25 });         // air
      for (let i = 0; i < 6; i++) drop(t + rand(0.2, 1.2), rand(800, 1700), rand(0.05, 0.09), rand(0.04, 0.09), rand(-0.6, 0.6));
    },

    flip() {
      if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      // whoosh with a rotating pan
      const s = noiseSrc(B.pink, t, 3), f = filt('bandpass', 200, 1.2), g = gain(0), p = pan(-0.9);
      f.frequency.setValueAtTime(200, t);
      f.frequency.exponentialRampToValueAtTime(3200, t + 1.2);
      f.frequency.exponentialRampToValueAtTime(150, t + 2.8);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.9, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.9);
      if (p.pan) { p.pan.setValueAtTime(-0.9, t); p.pan.linearRampToValueAtTime(0.9, t + 1.4); p.pan.linearRampToValueAtTime(-0.3, t + 2.8); }
      s.connect(f); f.connect(g); g.connect(p);
      const send = toBuses(p, N.sfx, 0.5);
      cleanup(s, [f, g, p, send]);
      // reverse swell into the plunge, then a deep boom
      reverseSwell([62, 63, 69, 74, 75], t + 1.1, 1.8, 0.06, N.sfx);
      const b = osc('sine', 70), bg = gain(0);
      b.frequency.setValueAtTime(70, t + 1.1); b.frequency.exponentialRampToValueAtTime(34, t + 3);
      bg.gain.setValueAtTime(0.0001, t + 1.1); bg.gain.exponentialRampToValueAtTime(0.5, t + 1.15);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
      b.connect(bg); bg.connect(N.sfx); b.start(t + 1.1); b.stop(t + 3.3); cleanup(b, [bg]);
      // underwater muffle + bubbles (surface() lifts it)
      clearTimeout(diveTimer);
      diveTimer = setTimeout(() => api.dive(), 900);
    },

    lighthouse() {
      if (!ctx) return;
      const t = ctx.currentTime + 0.02;
      const f = filt('lowpass', 300, 0.7), g = gain(0);
      f.frequency.setValueAtTime(300, t);
      f.frequency.exponentialRampToValueAtTime(1800, t + 3.5);
      f.frequency.exponentialRampToValueAtTime(600, t + 12);
      g.gain.setValueAtTime(0, t);
      g.gain.setTargetAtTime(0.22, t, 1.2);
      g.gain.setTargetAtTime(0, t + 5, 2.5);
      f.connect(g);
      const send = toBuses(g, N.music, 0.7);
      const os = [];
      for (const [m, ty] of [[38, 'sine'], [45, 'sine'], [50, 'triangle'], [54, 'triangle'], [57, 'triangle'], [62, 'sine']]) {
        const o = osc(ty, mtof(m)); o.detune.value = rand(-5, 5);
        const og = gain(m < 46 ? 0.5 : 0.25); o.connect(og); og.connect(f);
        o.start(t); o.stop(t + 16); os.push(o, og);
      }
      os[0].onended = () => { for (const n of [...os, f, g, send]) { try { n.disconnect(); } catch (e) { /* */ } } };
      const b = osc('sine', 60), bg = gain(0);
      b.frequency.setValueAtTime(60, t); b.frequency.exponentialRampToValueAtTime(38, t + 2.5);
      bg.gain.setValueAtTime(0.0001, t); bg.gain.exponentialRampToValueAtTime(0.4, t + 0.08);
      bg.gain.exponentialRampToValueAtTime(0.0001, t + 3);
      b.connect(bg); bg.connect(N.sfx); b.start(t); b.stop(t + 3.1); cleanup(b, [bg]);
      bell(50, t + 0.05, 0.3, N.music, 0.8);
      bell(62, t + 0.4, 0.15, N.music, 0.8);
    },

    pickup(n) {
      if (!ctx) return;
      n = clamp(n | 0, 1, 7);
      st.picked = Math.max(st.picked, n);
      const t = ctx.currentTime + 0.01, base = n + 1;
      [base, base + 1, base + 2, base + 4].forEach((i, k) => bell(EXT[i], t + k * 0.085, 0.24 * (1 - k * 0.12), N.sfx, 0.5, -0.3 + k * 0.2));
      bell(EXT[base] - 24, t, 0.22, N.sfx, 0.6);
    },

    ending() {
      if (!ctx || st.ending) return;
      st.ending = true;
      const t0 = ctx.currentTime + 0.3, beat = 0.82, tc = 0.5;
      const L = N.L, now0 = ctx.currentTime;
      const lv = [0.95, 0.5, 0, 0.35, 0.5, 0.2, 0.7, 0.2];
      L.forEach((g, i) => { g.gain.cancelScheduledValues(now0); g.gain.setTargetAtTime(lv[i], now0, 1.5); });
      N.padF.frequency.cancelScheduledValues(now0);
      N.padF.frequency.setTargetAtTime(1300, now0, 2);
      N.wobble.gain.setTargetAtTime(0, now0, 0.5);
      const chords = [
        [0, [57, 61, 64, 66], 38],   // Dmaj9
        [8, [55, 59, 62, 66], 43],   // Gmaj7
        [16, [57, 59, 62, 66], 47],  // Bm7
        [20, [55, 59, 62, 66], 40],  // Em9
        [24, [57, 61, 64, 67], 45],  // A7
        [28, [57, 62, 64, 66], 38],  // Dadd9
      ];
      for (const [b, n, bass] of chords) {
        const T = t0 + b * beat;
        for (let i = 0; i < 4; i++) {
          const f = mtof(n[i]);
          N.pad[i].o1.frequency.setTargetAtTime(f, T + i * 0.05, tc);
          N.pad[i].o2.frequency.setTargetAtTime(f, T + i * 0.05, tc);
        }
        N.d1.frequency.setTargetAtTime(mtof(bass), T, tc);
        N.d2.frequency.setTargetAtTime(mtof(bass + 12), T, tc);
        N.choir.frequency.setTargetAtTime(mtof(n[3] + 12), T, tc);
        bell(bass + 12, T, 0.3, L[4], 0.5);
      }
      const mel = [
        [78, 2], [81, 1], [79, 1], [78, 2], [76, 2],
        [74, 1], [76, 1], [78, 2], [83, 3], [81, 1],
        [79, 2], [78, 1], [76, 1], [74, 2], [71, 2],
        [73, 2], [76, 2], [74, 6],
      ];
      let b = 0;
      for (const [m, len] of mel) {
        const T = t0 + b * beat;
        flute(m, T, len * beat * 0.95, 0.09, L[6], 0.55);
        if (b % 4 === 0) bell(m, T, 0.1, L[6], 0.6, rand(-0.3, 0.3));
        b += len;
      }
      // sparkle at the resolution, then let the score fade out (ambience continues)
      const Tr = t0 + 28 * beat;
      [74, 78, 81, 86].forEach((m, k) => bell(m + 12, Tr + 0.2 + k * 0.18, 0.08, L[5], 0.8, -0.4 + k * 0.25));
      const Tf = t0 + 36 * beat;
      for (const i of [0, 1, 3, 4, 5, 6, 7]) L[i].gain.setTargetAtTime(0, Tf, 2);
    },

    setBoatSpeed(v) {
      st.speed = clamp(Math.abs(+v || 0) / 5, 0, 1);
      if (started) applySpeed();
    },

    setPhase(name, k) {
      k = clamp(+k || 0, 0, 1);
      st.mirror = name === 'mirror' ? k : 0;
      st.dawn = name === 'dawn' ? k : 0;
      if (started) applyPhase();
    },

    setProgress(n) {
      const p = clamp(n | 0, 0, 7);
      if (p === st.progress) return;
      st.progress = p;
      if (started) applyProgress(2);
    },

    setMuted(b) {
      muted = !!b;
      if (ctx && N) { N.mute.gain.cancelScheduledValues(ctx.currentTime); N.mute.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.08); }
    },

    isStarted() { return started; },
  };
  return api;
}
