// audio.js — 《初雪燈》音樂與音效（音樂音效代理）
// 全部用 Web Audio API 即時合成（原創），沒有任何外部素材、沒有套件，不依賴 three.js。
//
// ─────────────────────────────────────────────────────────────────────────────
// 契約（design.md §7 audio.js）全部實作，以下是增補與補充說明：
//  · createAudio(opts?)：opts.hrtf（預設 true；false 改用 equalpower，較省電）、
//    opts.volume（主音量 0..1，預設 0.9）。
//  · start() 回傳 Promise<boolean>（是否已在播放）。必須在使用者手勢內呼叫；可重複呼叫，
//    iOS 被來電等打斷（interrupted）後，下一次點擊／按鍵也會自動 resume。
//  · 所有 pos 是 {x,y,z}（公尺、世界座標，可直接傳 THREE.Vector3）。pos 省略或 null = 不定位
//    （貼著聽者播放）。
//  · setListener(pos, quat)：請傳「鏡頭」的位置與四元數 {x,y,z,w}（鏡頭朝 −Z、上方 +Y）。
//  · yip(pos?)、sniff(pos?)、bellRope(k, pos?)：可選位置（傳狐狸位置會更有方位感）。
//    bellRope(k)：k = 第幾下（1..3），或拉動進度 0..1；一次呼叫 = 一次拉繩（約 1.1 s 的繩索緊繃與木樑吱嘎）。
//  · 新增 dragMove(pos, speed)：拖樹枝期間每幀呼叫，讓摩擦聲跟著樹枝走，speed（m/s）決定摩擦強弱；
//    沒呼叫時以 1 m/s 處理。dragStart 重複呼叫會先停掉前一個。
//  · setWind(strength, dir?)、gust(strength, dir?)：strength 0..1（可略大於 1）；dir 可選 {x,z}
//    = 風「吹往」的方向，用來把風聲擺到上風側；setWind 給過一次 dir 之後 gust/whoosh 也會沿用。
//  · setStream(pos)：可每幀更新為「溪流上離聽者最近的點」；傳 null 關閉。
//  · lanternLoop(id, pos, level)：level 0..1；同一 id 再呼叫只更新位置與大小；level 0 淡出並釋放節點。
//  · echo(id)：id 可為 'L1'..'L7' 或 1..7，決定回聲的和弦色彩。
//  · footstep(kind, surface, speed, pos)：surface 'snow' | 'stone' | 'wood'（其他值當 snow）；speed 為 m/s。
//  · chime(i, pos)：i 為第幾支風鈴（任意整數），每次會隨機連帶敲到鄰近的管子。
//  · setMusic(stage)：0..7（點亮的燈數），null / 負數 = 停止音樂；同一 stage 重複呼叫不會有影響，
//    可以每幀呼叫。ending() 播放期間（約 59 s）setMusic 會被忽略，播完後音樂停止。
//  · 新增 setVolume(v)、dispose()、getter muted。
//  · setMuted(true) 淡出後會暫停 AudioContext 省電；setMuted(false) 請在使用者手勢中呼叫（iOS）。
//  · 靜音中或 context 未運作時，一次性音效直接略過（不會累積成一次爆出）；持續聲（風、溪、燈火、拖動）保留狀態。
//  · 頁面隱藏（visibilitychange）時暫停 context，回來時恢復（未靜音才恢復）。
// ─────────────────────────────────────────────────────────────────────────────

const R = Math.random;
const rnd = (a, b) => a + (b - a) * R();
const pick = (a) => a[(R() * a.length) | 0];
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const semi = (s = 2) => Math.pow(2, rnd(-s, s) / 12); // 音高 ±s 半音
const dbv = (d = 2) => Math.pow(10, rnd(-d, d) / 20); // 音量 ±d dB
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const copyPos = (p) => (p ? { x: +p.x || 0, y: +p.y || 0, z: +p.z || 0 } : null);

// ── 音色變體表（每類 3–5 種） ────────────────────────────────────────────────
const SNOW_V = [
  { f: 2400, q: 0.9, grains: 3, gap: 0.020, dec: 0.10, lp: 7000 },
  { f: 1800, q: 1.3, grains: 4, gap: 0.024, dec: 0.13, lp: 5500 },
  { f: 3100, q: 0.8, grains: 2, gap: 0.016, dec: 0.08, lp: 8000 },
  { f: 2100, q: 1.6, grains: 5, gap: 0.013, dec: 0.11, lp: 6500 },
  { f: 1500, q: 1.0, grains: 3, gap: 0.032, dec: 0.15, lp: 5000 },
];
const STONE_V = [
  { f: 3200, q: 7, d: 0.030, hp: 1600 },
  { f: 2600, q: 9, d: 0.040, hp: 1300 },
  { f: 3900, q: 6, d: 0.025, hp: 2000 },
  { f: 2200, q: 5, d: 0.050, hp: 1100 },
];
const WOOD_V = [
  { f: 120, body: 380, q: 4, d: 0.16 },
  { f: 100, body: 300, q: 5, d: 0.20 },
  { f: 145, body: 470, q: 3.5, d: 0.13 },
  { f: 110, body: 520, q: 6, d: 0.18 },
];
const YIP_V = [
  { n: 1, f: 620, up: 1.25, down: 0.70, len: 0.11 },
  { n: 2, f: 560, up: 1.35, down: 0.75, len: 0.09 },
  { n: 1, f: 700, up: 1.15, down: 0.60, len: 0.14 },
  { n: 3, f: 600, up: 1.30, down: 0.80, len: 0.07 },
  { n: 1, f: 520, up: 1.45, down: 0.85, len: 0.18 },
];
const SNIFF_V = [
  { n: 3, gap: 0.13, f: 3200 },
  { n: 2, gap: 0.16, f: 2600 },
  { n: 4, gap: 0.11, f: 3800 },
  { n: 3, gap: 0.10, f: 2900 },
  { n: 5, gap: 0.09, f: 3400 },
];
const DIG_V = [
  { f: 1200, len: 0.16, spray: 4 },
  { f: 1700, len: 0.12, spray: 6 },
  { f: 900, len: 0.20, spray: 3 },
  { f: 1400, len: 0.14, spray: 7 },
  { f: 2000, len: 0.10, spray: 5 },
];
const PICK_V = [
  { f: 1800, len: 0.08 }, { f: 2400, len: 0.06 }, { f: 1400, len: 0.10 }, { f: 2000, len: 0.07 },
];
const DROP_V = [
  { lp: 220, len: 0.12, f: 1200 }, { lp: 180, len: 0.15, f: 900 }, { lp: 260, len: 0.10, f: 1500 }, { lp: 200, len: 0.13, f: 1100 },
];
const MATCH_V = [
  { f: 4200, len: 0.12, bumps: 4 }, { f: 3500, len: 0.15, bumps: 5 },
  { f: 5000, len: 0.09, bumps: 3 }, { f: 3900, len: 0.13, bumps: 6 },
];
const GUST_V = [
  { f0: 300, f1: 900, q: 1.2, att: 1.0, rel: 2.2 },
  { f0: 250, f1: 700, q: 0.8, att: 1.4, rel: 2.8 },
  { f0: 400, f1: 1300, q: 1.8, att: 0.7, rel: 1.8 },
  { f0: 350, f1: 1000, q: 2.5, att: 1.1, rel: 2.5 },
];
const EAVES_V = [
  { slide: 0.45, f: 1500, patter: 6 }, { slide: 0.30, f: 1900, patter: 4 },
  { slide: 0.65, f: 1200, patter: 8 }, { slide: 0.50, f: 1700, patter: 5 },
];
const WHOOSH_V = [
  { f: 1200, flut: 18, len: 0.9 }, { f: 900, flut: 14, len: 1.1 },
  { f: 1600, flut: 22, len: 0.7 }, { f: 1100, flut: 16, len: 1.0 },
];
const UI_V = [
  { f: 1500, type: 'sine', d: 0.07 }, { f: 2100, type: 'triangle', d: 0.05 },
  { f: 1250, type: 'sine', d: 0.09 },
];

// 風鈴：D 大調五聲音階（高音域）
const PENTA = [81, 83, 86, 88, 90, 93, 95, 98];
const CHIME_RATIO = [1, 2.76, 5.40, 8.93]; // 自由端金屬管的非諧和泛音
const CHIME_AMP = [1, 0.55, 0.3, 0.14];
const CHIME_DEC = [1, 0.55, 0.3, 0.16];
// 鐘：hum / prime / tierce / quint / nominal ...（相對 hum）
const BELL_P = [
  // ratio, amp, decay(相對 T), beat?
  [1.0, 0.55, 1.0, true], [2.0, 0.65, 0.8, true], [2.39, 0.42, 0.55, true], [3.0, 0.22, 0.42, false],
  [4.0, 0.45, 0.35, true], [5.03, 0.15, 0.2, false], [5.98, 0.10, 0.14, false], [8.1, 0.05, 0.08, false],
];

// ── 音樂：D 大調的和聲進行（音符從這些表裡隨機挑） ─────────────────────────────
const CH = {
  I: { bass: 38, pad: [54, 57, 61, 64], mel: [69, 71, 73, 74, 76, 78, 81, 83, 85, 86] },
  ii: { bass: 40, pad: [55, 59, 62, 66], mel: [71, 74, 76, 78, 79, 83, 86] },
  iii: { bass: 42, pad: [52, 57, 61, 64], mel: [69, 73, 76, 78, 81, 85] },
  IV: { bass: 43, pad: [54, 57, 59, 62], mel: [71, 74, 76, 78, 79, 81, 83, 86] },
  V: { bass: 45, pad: [52, 57, 59, 62], mel: [69, 71, 74, 76, 81, 83, 86] },
  vi: { bass: 35, pad: [50, 54, 57, 61], mel: [71, 73, 74, 76, 78, 81, 83] },
};
const PROGS = [
  ['I', 'vi', 'IV', 'V'], ['I', 'IV', 'vi', 'V'], ['IV', 'I', 'vi', 'V'],
  ['vi', 'IV', 'I', 'V'], ['I', 'iii', 'IV', 'V'], ['I', 'V', 'vi', 'IV'], ['IV', 'ii', 'I', 'V'],
];
// stage 0..7：每拍旋律機率、反拍機率、弦樂墊、低音、八音盒對位、琶音、高音鈴
const STAGE = [
  { mel: 0.00, off: 0.00, pad: 0.00, bass: 0.0, box: 0.00, arp: 0.00, spark: 0.10 },
  { mel: 0.28, off: 0.00, pad: 0.00, bass: 0.0, box: 0.00, arp: 0.00, spark: 0.06 },
  { mel: 0.32, off: 0.05, pad: 0.55, bass: 0.0, box: 0.00, arp: 0.00, spark: 0.06 },
  { mel: 0.36, off: 0.08, pad: 0.70, bass: 0.6, box: 0.00, arp: 0.00, spark: 0.07 },
  { mel: 0.42, off: 0.12, pad: 0.80, bass: 0.7, box: 0.12, arp: 0.00, spark: 0.08 },
  { mel: 0.45, off: 0.14, pad: 0.90, bass: 0.8, box: 0.18, arp: 0.15, spark: 0.09 },
  { mel: 0.48, off: 0.16, pad: 1.00, bass: 0.85, box: 0.22, arp: 0.25, spark: 0.11 },
  { mel: 0.52, off: 0.18, pad: 1.00, bass: 0.9, box: 0.26, arp: 0.32, spark: 0.13 },
];
// 結尾：寫好的旋律（拍位、MIDI、力度），每次播放仍會隨機替換一兩個音、加裝飾
const END_PROG = ['IV', 'I', 'vi', 'V', 'IV', 'V', 'I'];
const END_MEL = [
  [[0, 74, 0.7], [2, 76, 0.6], [3, 78, 0.65], [4, 81, 0.8], [6, 78, 0.6]],
  [[0, 76, 0.7], [1.5, 74, 0.5], [2, 73, 0.55], [4, 69, 0.6], [6, 74, 0.6]],
  [[0, 74, 0.65], [2, 78, 0.6], [3, 76, 0.5], [4, 74, 0.6], [5, 71, 0.5], [6, 73, 0.55]],
  [[0, 76, 0.7], [2, 74, 0.55], [4, 71, 0.6], [6, 69, 0.55]],
  [[0, 79, 0.7], [2, 78, 0.6], [3, 76, 0.55], [4, 74, 0.65], [6, 76, 0.6]],
  [[0, 76, 0.65], [2, 78, 0.6], [4, 81, 0.7], [6, 83, 0.55], [7, 81, 0.45]],
  [[0, 78, 0.75], [3, 74, 0.5], [6, 86, 0.35]],
];
// 回聲（L1..L7）的和弦色彩
const ECHO_CH = {
  1: [62, 66, 69, 74], 2: [59, 62, 66, 71], 3: [55, 62, 66, 71], 4: [57, 61, 64, 69],
  5: [54, 59, 62, 66], 6: [55, 59, 62, 67], 7: [62, 66, 69, 73, 78],
};

export function createAudio(opts = {}) {
  const hasWin = typeof window !== 'undefined';
  const AC = hasWin ? (window.AudioContext || window.webkitAudioContext) : null;
  const useHRTF = opts.hrtf !== false;
  let volume = clamp(opts.volume ?? 0.9, 0, 1);

  let ctx = null, started = false, muted = false, disposed = false;
  let mix, comp, master, sfxBus, ambBus, musicBus, revIn, longIn;
  const B = {}; // 共用 buffer（噪聲、紋理、殘響）
  const W = {}; // PeriodicWave
  const LS = { pos: { x: 0, y: 0, z: 0 }, fwd: { x: 0, y: 0, z: -1 }, up: { x: 0, y: 1, z: 0 }, right: { x: 1, y: 0, z: 0 } };
  const want = { wind: 0, windDir: null, stream: null, music: null, lanterns: new Map() };
  const lanterns = new Map();
  let voices = 0, tickTimer = null, muteTimer = null, lastTick = 0, lastAir = 0;
  const MUSIC_LEVEL = 0.3;
  const LIMIT = [26, 40, 60]; // 依優先序的同時發聲上限

  // ── 基礎建構 ──────────────────────────────────────────────────────────────
  function build() {
    mix = ctx.createGain(); mix.gain.value = 1;
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 4;
    comp.attack.value = 0.004; comp.release.value = 0.25;
    master = ctx.createGain(); master.gain.value = muted ? 0 : volume;
    mix.connect(comp); comp.connect(master); master.connect(ctx.destination);

    sfxBus = ctx.createGain(); sfxBus.gain.value = 1; sfxBus.connect(mix);
    ambBus = ctx.createGain(); ambBus.gain.value = 0.9; ambBus.connect(mix);
    musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(mix);

    genBuffers();

    // 共用短殘響：雪地戶外，短而柔、高頻很快被雪吸掉
    revIn = ctx.createGain();
    const conv = ctx.createConvolver(); conv.buffer = B.ir;
    const revOut = ctx.createGain(); revOut.gain.value = 0.55;
    revIn.connect(conv); conv.connect(revOut); revOut.connect(mix);
    // 長殘響：山頂鐘、回聲、音樂的空氣感
    longIn = ctx.createGain();
    const conv2 = ctx.createConvolver(); conv2.buffer = B.irLong;
    const longOut = ctx.createGain(); longOut.gain.value = 0.6;
    longIn.connect(conv2); conv2.connect(longOut); longOut.connect(mix);

    const mRev = ctx.createGain(); mRev.gain.value = 0.35; musicBus.connect(mRev); mRev.connect(revIn);
    const mLong = ctx.createGain(); mLong.gain.value = 0.3; musicBus.connect(mLong); mLong.connect(longIn);

    W.pluck = mkWave([1, 0.42, 0.22, 0.13, 0.07, 0.05, 0.03, 0.02]);
    W.string = mkWave(Array.from({ length: 18 }, (_, i) => (1 / (i + 1)) * (i % 2 ? 0.8 : 1)));

    applyListener();
    if (hasWin && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVis);
      for (const e of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(e, onGesture, { passive: true });
    }
    if (want.wind > 0) ensureWind();
    if (want.stream) { ensureStream(); setPannerPos(ST.p, want.stream); }
    if (want.music != null) { const s = want.music; want.music = null; setMusic(s); }
    for (const [id, a] of want.lanterns) lanternLoop(id, a.pos, a.level);
    want.lanterns.clear();
  }

  function start() {
    if (disposed || !AC) return Promise.resolve(false);
    if (!ctx) {
      try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
      build();
    }
    // iOS 解鎖：在手勢內播一個空 buffer
    try {
      const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      s.connect(ctx.destination); s.onended = () => s.disconnect(); s.start(0);
    } catch (e) { /* ignore */ }
    started = true;
    if (!tickTimer) tickTimer = setInterval(() => { if (performance.now() - lastTick > 120) tick(); }, 100);
    const hidden = typeof document !== 'undefined' && document.hidden;
    const p = (ctx.state !== 'running' && !hidden && !muted) ? ctx.resume().catch(() => {}) : Promise.resolve();
    return p.then(() => ctx.state === 'running');
  }

  function onVis() {
    if (!ctx || ctx.state === 'closed') return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else if (started && !muted) ctx.resume().catch(() => {});
  }
  function onGesture() {
    if (started && ctx && !muted && ctx.state !== 'running' && ctx.state !== 'closed' && !document.hidden) ctx.resume().catch(() => {});
  }

  function setMuted(b) {
    muted = !!b;
    if (!ctx) return;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.setTargetAtTime(muted ? 0 : volume, t, 0.12);
    clearTimeout(muteTimer);
    if (muted) muteTimer = setTimeout(() => { if (muted && ctx.state === 'running') ctx.suspend().catch(() => {}); }, 900);
    else if (started && ctx.state !== 'running' && !(typeof document !== 'undefined' && document.hidden)) ctx.resume().catch(() => {});
  }
  function setVolume(v) {
    volume = clamp(+v || 0, 0, 1);
    if (ctx && !muted) master.gain.setTargetAtTime(volume, ctx.currentTime, 0.1);
  }

  // ── 聽者 ──────────────────────────────────────────────────────────────────
  function setListener(pos, q) {
    if (pos) { LS.pos.x = +pos.x || 0; LS.pos.y = +pos.y || 0; LS.pos.z = +pos.z || 0; }
    if (q) {
      const { x, y, z, w } = q;
      LS.fwd = { x: -2 * (x * z + w * y), y: -2 * (y * z - w * x), z: -(1 - 2 * (x * x + y * y)) };
      LS.up = { x: 2 * (x * y - w * z), y: 1 - 2 * (x * x + z * z), z: 2 * (y * z + w * x) };
      LS.right = { x: 1 - 2 * (y * y + z * z), y: 2 * (x * y + w * z), z: 2 * (x * z - w * y) };
    }
    if (ctx) applyListener();
  }
  function applyListener() {
    const li = ctx.listener, p = LS.pos, f = LS.fwd, u = LS.up;
    if (li.positionX) {
      li.positionX.value = p.x; li.positionY.value = p.y; li.positionZ.value = p.z;
      li.forwardX.value = f.x; li.forwardY.value = f.y; li.forwardZ.value = f.z;
      li.upX.value = u.x; li.upY.value = u.y; li.upZ.value = u.z;
    } else {
      li.setPosition(p.x, p.y, p.z);
      li.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z);
    }
  }

  // ── 共用 buffer 生成（全部程式生成，只做一次） ─────────────────────────────
  function normalize(d, peak) {
    let m = 0; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > m) m = a; }
    if (m > 0) { const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; }
  }
  // 產生可無縫循環的 buffer（尾端交叉淡入開頭）
  function loopBuf(sec, fill, fade = 0.08, peak = 0.9) {
    const sr = ctx.sampleRate, N = Math.floor(sec * sr), F = Math.floor(fade * sr);
    const a = new Float32Array(N + F); fill(a, sr);
    const b = ctx.createBuffer(1, N, sr), d = b.getChannelData(0);
    d.set(a.subarray(0, N));
    for (let i = 0; i < F; i++) { const x = i / F; d[i] = a[i] * Math.sqrt(x) + a[N + i] * Math.sqrt(1 - x); }
    if (peak) normalize(d, peak);
    return b;
  }
  function pinkFill(a) {
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < a.length; i++) {
      const w = R() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852; b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      a[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
    }
  }
  function brownFill(a) {
    let l = 0;
    for (let i = 0; i < a.length; i++) { l = (l + 0.02 * (R() * 2 - 1)) / 1.02; a[i] = l * 3.5; }
  }
  // 雪的微裂紋理：密集的細小破裂聲（腳步、刨雪、拖動共用）
  function crunchBuf(sec) {
    const sr = ctx.sampleRate, N = Math.floor(sec * sr), b = ctx.createBuffer(1, N, sr), d = b.getChannelData(0);
    let t = 0;
    for (;;) {
      t += -Math.log(1 - R()) / 2200;
      const i0 = Math.floor(t * sr); if (i0 >= N) break;
      const a = Math.pow(R(), 2.2) * (R() < 0.5 ? -1 : 1);
      const len = 4 + Math.floor(R() * R() * 60), tau = len / 3;
      for (let k = 0; k < len && i0 + k < N; k++) d[i0 + k] += a * (R() * 2 - 1) * Math.exp(-k / tau);
    }
    let prev = 0;
    for (let i = 0; i < N; i++) { const x = d[i] + (R() * 2 - 1) * 0.015; d[i] = x - 0.6 * prev; prev = x; }
    normalize(d, 0.95);
    return b;
  }
  // 燈火：細細的焰嘶聲＋隨機劈啪（循環）
  function crackleBuf(sec) {
    const b = loopBuf(sec, (a) => {
      let lp = 0, lp2 = 0, fl = 0.6, flT = 0.6;
      for (let i = 0; i < a.length; i++) {
        if (i % 2048 === 0) flT = rnd(0.3, 1);
        fl += (flT - fl) * 0.0008;
        lp += 0.15 * ((R() * 2 - 1) - lp); lp2 += 0.02 * (lp - lp2);
        a[i] = (lp - lp2) * 0.12 * fl;
      }
    }, 0.05, 0);
    const sr = ctx.sampleRate, d = b.getChannelData(0), N = d.length;
    let t = 0;
    for (;;) {
      t += -Math.log(1 - R()) / rnd(4, 9);
      const i0 = Math.floor(t * sr); if (i0 >= N) break;
      const cl = R() < 0.25 ? 2 + ((R() * 3) | 0) : 1;
      for (let c = 0; c < cl; c++) {
        const s0 = i0 + Math.floor(c * rnd(0.004, 0.02) * sr);
        const a = Math.pow(R(), 1.8) * (R() < 0.5 ? -1 : 1) * 0.9;
        const len = Math.floor(rnd(0.0008, 0.006) * sr), tau = len / 3;
        for (let k = 0; k < len; k++) d[(s0 + k) % N] += a * (R() * 2 - 1) * Math.exp(-k / tau);
      }
    }
    normalize(d, 0.9);
    return b;
  }
  // 溪水：底下的流動噪聲＋大量小氣泡（循環）
  function streamBuf(sec) {
    const b = loopBuf(sec, (a) => {
      pinkFill(a);
      let lp = 0, prev = 0;
      for (let i = 0; i < a.length; i++) {
        lp += 0.25 * (a[i] - lp);
        const w = R() * 2 - 1;
        a[i] = lp * 0.55 + (w - prev) * 0.04; prev = w;
      }
    }, 0.1, 0);
    const sr = ctx.sampleRate, d = b.getChannelData(0), N = d.length, TAU = Math.PI * 2;
    let t = 0;
    for (;;) {
      t += -Math.log(1 - R()) / 110;
      const i0 = Math.floor(t * sr); if (i0 >= N) break;
      const f0 = Math.exp(rnd(Math.log(300), Math.log(1800)));
      const tau = rnd(0.004, 0.016) * Math.sqrt(900 / f0);
      const len = Math.floor(tau * 5 * sr), rise = rnd(0.1, 0.6);
      const amp = rnd(0.03, 0.14) * (R() < 0.08 ? 2.5 : 1);
      let ph = 0;
      for (let k = 0; k < len; k++) {
        const tt = k / sr;
        ph += TAU * f0 * (1 + rise * tt / (tau * 5)) / sr;
        d[(i0 + k) % N] += amp * Math.sin(ph) * Math.exp(-tt / tau) * (k < 24 ? k / 24 : 1);
      }
    }
    normalize(d, 0.9);
    return b;
  }
  // 程式生成的 impulse response
  function makeIR(sec, rt60, pre, damp, early) {
    const sr = ctx.sampleRate, N = Math.floor(sec * sr), b = ctx.createBuffer(2, N, sr);
    const decStep = Math.exp(-6.91 / rt60 / sr), dampStep = Math.exp(-damp / sr);
    const p0 = Math.floor(pre * sr), fadeN = Math.floor(0.006 * sr), endF = Math.floor(0.05 * sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0, env = 0.5, kd = 0.85;
      for (let i = p0; i < N; i++) {
        const k = Math.max(0.02, kd);
        lp += k * ((R() * 2 - 1) - lp);
        const compK = 1 / Math.sqrt(k / (2 - k));
        const j = i - p0;
        d[i] = lp * compK * env * (j < fadeN ? j / fadeN : 1) * (i > N - endF ? (N - i) / endF : 1);
        env *= decStep; kd *= dampStep;
      }
      // 少量柔和的早期反射（樹林、雪堆）
      for (const [ms, g] of early) {
        const s0 = Math.floor((pre + ms / 1000 + R() * 0.003) * sr), len = Math.floor(0.002 * sr);
        let l2 = 0;
        for (let k = 0; k < len * 4 && s0 + k < N; k++) { l2 += 0.3 * ((R() * 2 - 1) - l2); d[s0 + k] += g * l2 * Math.exp(-k / len); }
      }
    }
    return b;
  }
  function genBuffers() {
    const sr = ctx.sampleRate;
    B.white = ctx.createBuffer(1, Math.floor(2 * sr), sr);
    { const d = B.white.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = R() * 2 - 1; }
    B.pink = loopBuf(4, pinkFill);
    B.brown = loopBuf(4, brownFill);
    B.crunch = crunchBuf(2.5);
    B.ir = makeIR(1.6, 1.15, 0.012, 2.6, [[11, 0.35], [23, 0.22], [37, 0.15], [58, 0.1]]);
    B.irLong = makeIR(6.5, 6, 0.03, 0.45, [[40, 0.12], [95, 0.08]]);
  }
  function crackle() {
    if (!B.crackle) B.crackle = [crackleBuf(5), crackleBuf(4.3)];
    return pick(B.crackle);
  }
  function mkWave(amps) {
    const n = amps.length + 1, re = new Float32Array(n), im = new Float32Array(n);
    amps.forEach((a, i) => { im[i + 1] = a; });
    return ctx.createPeriodicWave(re, im);
  }

  // ── 節點工具 ──────────────────────────────────────────────────────────────
  // 一次性的「發聲」：記錄所有節點，時間到就全部斷開
  function voiceAt(t, dur, prio = 1) {
    if (!ctx || muted || ctx.state !== 'running' || voices >= LIMIT[prio]) return null;
    voices++;
    const nodes = [];
    const v = { t, nodes, add(n) { nodes.push(n); return n; } };
    setTimeout(() => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } nodes.length = 0; voices--; },
      (Math.max(0, t - ctx.currentTime) + dur + 0.3) * 1000);
    return v;
  }
  // 細微時序抖動 0–12 ms
  const voice = (dur, prio = 1, jit = 0.012) => (ctx ? voiceAt(ctx.currentTime + 0.004 + R() * jit, dur, prio) : null);

  function mkGain(v, val = 1) { const g = ctx.createGain(); g.gain.value = val; return v ? v.add(g) : g; }
  function mkFilt(v, type, f, q = 0.707) {
    const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = clamp(f, 10, ctx.sampleRate * 0.45); x.Q.value = q;
    return v ? v.add(x) : x;
  }
  function mkOsc(v, wave, f, t0, t1) {
    const o = ctx.createOscillator();
    if (typeof wave === 'string') o.type = wave; else o.setPeriodicWave(wave);
    o.frequency.value = f; o.start(t0); o.stop(t1);
    return v ? v.add(o) : o;
  }
  // 從共用 buffer 取一段（隨機起點）
  function mkSeg(v, buf, t0, dur, rate = 1) {
    const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
    const maxOff = buf.duration - (dur * rate + 0.05);
    if (maxOff > 0) s.start(t0, R() * maxOff); else { s.loop = true; s.start(t0, R() * buf.duration * 0.9); }
    s.stop(t0 + dur + 0.02);
    return v ? v.add(s) : s;
  }
  function mkLoop(buf, rate = 1) {
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    s.start(ctx.currentTime + 0.01, R() * buf.duration);
    return s;
  }
  function mkPanner(v, pos, ref = 2.5, roll = 1) {
    const p = ctx.createPanner();
    p.panningModel = useHRTF ? 'HRTF' : 'equalpower';
    p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; p.maxDistance = 10000;
    setPannerPos(p, pos);
    return v ? v.add(p) : p;
  }
  function setPannerPos(p, pos, smooth = 0) {
    if (!p || !pos) return;
    if (p.positionX) {
      if (smooth) {
        const t = ctx.currentTime;
        p.positionX.setTargetAtTime(pos.x, t, smooth); p.positionY.setTargetAtTime(pos.y, t, smooth); p.positionZ.setTargetAtTime(pos.z, t, smooth);
      } else { p.positionX.value = pos.x; p.positionY.value = pos.y; p.positionZ.value = pos.z; }
    } else p.setPosition(pos.x, pos.y, pos.z);
  }
  function mkStereo(v, pan = 0) {
    let p;
    if (ctx.createStereoPanner) { p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); } else p = ctx.createGain();
    return v ? v.add(p) : p;
  }
  function chain(...n) { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; }
  function perc(param, t, peak, att, dec) {
    param.setValueAtTime(0, t); param.linearRampToValueAtTime(peak, t + att);
    param.setTargetAtTime(0, t + att, Math.max(0.002, dec / 5));
  }
  function setT(param, v, tc = 0.2) { param.setTargetAtTime(v, ctx.currentTime, tc); }
  // 輸出：音量 →（距離造成的高頻衰減）→ 3D 定位 → 匯流排；殘響送出量隨距離慢慢遞減（越遠越「濕」）
  function route(v, pos, o = {}) {
    const { ref = 2.5, rev = 0.1, long = 0, bus = sfxBus, gain = 1, roll = 1 } = o;
    const g = mkGain(v, gain);
    let tail = g, wet = 1;
    if (pos) {
      const d = dist3(pos, LS.pos);
      if (d > 10) { const lp = mkFilt(v, 'lowpass', clamp(20000 * Math.exp(-(d - 10) / 40), 1200, 20000), 0.5); tail.connect(lp); tail = lp; }
      wet = clamp(3 / (3 + 0.25 * d), 0.15, 1);
      tail.connect(mkPanner(v, pos, ref, roll)).connect(bus);
    } else tail.connect(bus);
    if (rev > 0) { const s = mkGain(v, rev * wet); tail.connect(s); s.connect(revIn); }
    if (long > 0) { const s = mkGain(v, long * wet); tail.connect(s); s.connect(longIn); }
    return g;
  }
  function windPan(dir, scale = 1) {
    if (!dir) return 0;
    const sx = -dir.x, sz = -dir.z, l = Math.hypot(sx, sz) || 1;
    const rx = LS.right.x, rz = LS.right.z, rl = Math.hypot(rx, rz) || 1;
    return clamp(((rx * sx + rz * sz) / (l * rl)) * scale, -1, 1);
  }
  // 吱嘎（stick-slip）：鐘繩、長椅、木橋共用
  function creak(v, out, t, dur, f0, bright, amp) {
    const o = mkOsc(v, 'sawtooth', f0, t, t + dur + 0.05);
    const steps = 6 + ((R() * 6) | 0);
    o.frequency.setValueAtTime(f0, t);
    for (let i = 1; i <= steps; i++) o.frequency.linearRampToValueAtTime(f0 * rnd(0.75, 1.35), t + (dur * i) / steps);
    const b1 = mkFilt(v, 'bandpass', bright, 5), b2 = mkFilt(v, 'bandpass', bright * rnd(1.9, 2.4), 7);
    const g = mkGain(v, 0);
    o.connect(b1); o.connect(b2); b1.connect(g); b2.connect(g); g.connect(out);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(amp, t + dur * 0.25);
    g.gain.linearRampToValueAtTime(amp * rnd(0.5, 0.9), t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
  }
  // 細碎顆粒（雪粒、雪塊落下）：一段噪聲＋多個尖峰包絡
  function patter(v, out, t0, spread, n, f, amp) {
    const src = mkSeg(v, B.crunch, t0, spread + 0.06, rnd(0.8, 1.3));
    const bp = mkFilt(v, 'bandpass', f, 0.9), g = mkGain(v, 0);
    chain(src, bp, g, out);
    const times = Array.from({ length: n }, () => t0 + R() * spread).sort((a, b) => a - b);
    for (const tk of times) { const pk = amp * rnd(0.3, 1); g.gain.setTargetAtTime(pk, tk, 0.001); g.gain.setTargetAtTime(0, tk + 0.004, rnd(0.004, 0.012)); }
  }

  // ── 腳步 ──────────────────────────────────────────────────────────────────
  function footstep(kind, surface, speed = 1.2, pos) {
    if (!ctx) return;
    const keeper = kind === 'keeper';
    const s = clamp((+speed || 1) / (keeper ? 0.7 : 1.6), 0.4, 2.4);
    const surf = surface === 'stone' || surface === 'wood' ? surface : 'snow';
    const v = voice(keeper ? 0.8 : 0.45, 0); if (!v) return;
    const base = keeper ? 0.85 : 0.5;
    const out = route(v, pos, { ref: 2.5, rev: keeper ? 0.1 : 0.07, gain: base * (0.65 + 0.35 * Math.min(s, 1.6)) * dbv() });
    if (surf === 'snow') snowStep(v, out, keeper, s);
    else if (surf === 'stone') stoneStep(v, out, keeper, s);
    else woodStep(v, out, keeper, s);
    // 婆婆的手提燈偶爾輕輕一響
    if (keeper && R() < 0.15) {
      const t = v.t + rnd(0.03, 0.12), o = mkOsc(v, 'sine', rnd(2400, 3400), t, t + 0.2), g = mkGain(v, 0);
      chain(o, g, out); perc(g.gain, t, 0.04, 0.002, 0.12);
    }
  }
  function snowStep(v, out, keeper, s) {
    const p = pick(SNOW_V), t = v.t, ps = semi();
    const fc = p.f * ps * (keeper ? 0.72 : 1.15) * (0.9 + 0.1 * s);
    const dur = p.dec * (keeper ? 1.6 : 0.85) * rnd(0.85, 1.2);
    const src = mkSeg(v, B.crunch, t, dur + (keeper ? 0.22 : 0.08), rnd(0.8, 1.25) * ps);
    const bp = mkFilt(v, 'bandpass', fc, p.q * rnd(0.8, 1.2)), lp = mkFilt(v, 'lowpass', p.lp * (keeper ? 0.75 : 1), 0.5);
    const g = mkGain(v, 0);
    chain(src, bp, lp, g, out);
    const clusters = keeper ? [0, rnd(0.045, 0.09) / clamp(s, 0.7, 1.5)] : [0];
    let tl = t;
    for (const c of clusters) {
      const n = Math.max(1, p.grains + ((R() * 3) | 0) - 1 - (keeper ? 0 : 1));
      for (let j = 0; j < n; j++) {
        const tj = t + c + j * p.gap * rnd(0.6, 1.4);
        const pk = rnd(0.45, 1) * (j === 0 ? 1 : 0.8) * (c ? 0.8 : 1);
        g.gain.setTargetAtTime(pk, tj, 0.0015);
        g.gain.setTargetAtTime(pk * 0.25, tj + 0.005, dur / (n * 2.2));
        tl = Math.max(tl, tj);
      }
    }
    g.gain.setTargetAtTime(0, tl + 0.01, dur * 0.25);
    if (keeper) {
      const th = mkSeg(v, B.brown, t, 0.14), lpf = mkFilt(v, 'lowpass', rnd(140, 220), 0.7), tg = mkGain(v, 0);
      chain(th, lpf, tg, out); perc(tg.gain, t, rnd(0.7, 1.0), 0.006, 0.1);
    }
  }
  function stoneStep(v, out, keeper, s) {
    const p = pick(STONE_V), t = v.t, ps = semi(), k = keeper ? 0.75 : 1;
    const src = mkSeg(v, B.white, t, 0.08);
    const hp = mkFilt(v, 'highpass', p.hp * k * ps, 0.7), g = mkGain(v, 0);
    chain(src, hp, g, out); perc(g.gain, t, 0.5 * (0.8 + 0.2 * s), 0.0008, p.d * (keeper ? 1.4 : 1));
    const bp = mkFilt(v, 'bandpass', p.f * k * ps, p.q), g2 = mkGain(v, 0);
    chain(src, bp, g2, out); perc(g2.gain, t, 1.2, 0.001, p.d * 1.2);
    // 石階上的薄雪
    const gr = mkSeg(v, B.crunch, t, 0.07, rnd(0.9, 1.2)), gbp = mkFilt(v, 'bandpass', rnd(4000, 6000), 1), gg = mkGain(v, 0);
    chain(gr, gbp, gg, out); perc(gg.gain, t + 0.003, rnd(0.08, 0.2), 0.003, 0.05);
    if (keeper) {
      const o = mkOsc(v, 'sine', rnd(110, 150), t, t + 0.12), og = mkGain(v, 0);
      o.frequency.setTargetAtTime(70, t, 0.03); chain(o, og, out); perc(og.gain, t, 0.5, 0.002, 0.07);
    }
  }
  function woodStep(v, out, keeper, s) {
    const p = pick(WOOD_V), t = v.t, ps = semi(), k = keeper ? 0.85 : 1.15;
    const o = mkOsc(v, 'sine', p.f * k * ps, t, t + p.d + 0.1), og = mkGain(v, 0);
    o.frequency.setTargetAtTime(p.f * k * ps * 0.7, t, 0.05);
    chain(o, og, out); perc(og.gain, t, keeper ? 0.9 : 0.55, 0.002, p.d);
    const n = mkSeg(v, B.white, t, p.d + 0.05), bp = mkFilt(v, 'bandpass', p.body * ps, p.q), ng = mkGain(v, 0);
    chain(n, bp, ng, out); perc(ng.gain, t, 1.6, 0.002, p.d * 0.8);
    const hp = mkFilt(v, 'highpass', 3000, 0.7), cg = mkGain(v, 0);
    chain(n, hp, cg, out); perc(cg.gain, t, 0.25 * (0.7 + 0.3 * s), 0.0006, 0.012);
    if (R() < (keeper ? 0.4 : 0.15)) creak(v, out, t + rnd(0.02, 0.08), rnd(0.15, 0.35), rnd(60, 110), rnd(700, 1300), keeper ? 0.12 : 0.06);
  }

  // ── 狐狸 ──────────────────────────────────────────────────────────────────
  function yip(pos) {
    if (!ctx) return;
    const p = pick(YIP_V), ps = semi(), total = p.n * (p.len + 0.12) + 0.3;
    const v = voice(total, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 3, rev: 0.18, long: 0.05, gain: 0.42 * dbv() });
    const o = mkOsc(v, 'sawtooth', p.f * ps, v.t, v.t + total);
    const nasal = mkFilt(v, 'peaking', rnd(260, 340), 1.2); nasal.gain.value = 6;
    const notch = mkFilt(v, 'notch', rnd(620, 820), 1.5);
    const b1 = mkFilt(v, 'bandpass', rnd(950, 1300) * ps, 4), b2 = mkFilt(v, 'bandpass', rnd(2200, 2900) * ps, 6), b3 = mkFilt(v, 'bandpass', rnd(3400, 4200) * ps, 8);
    const g = mkGain(v, 0), g1 = mkGain(v, 2.5), g2 = mkGain(v, 1.5), g3 = mkGain(v, 0.6);
    chain(o, nasal, notch);
    notch.connect(b1); notch.connect(b2); notch.connect(b3);
    b1.connect(g1); b2.connect(g2); b3.connect(g3); g1.connect(g); g2.connect(g); g3.connect(g); g.connect(out);
    const br = mkSeg(v, B.white, v.t, total), bbp = mkFilt(v, 'bandpass', rnd(2500, 3500), 1), bg = mkGain(v, 0);
    chain(br, bbp, bg, out);
    let t = v.t;
    for (let k = 0; k < p.n; k++) {
      const len = p.len * rnd(0.85, 1.2), f = p.f * ps * rnd(0.95, 1.06) * (k ? rnd(0.92, 1.04) : 1);
      o.frequency.setValueAtTime(f * 0.85, t);
      o.frequency.linearRampToValueAtTime(f * p.up, t + len * 0.3);
      o.frequency.linearRampToValueAtTime(f * p.down, t + len);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(rnd(0.8, 1), t + 0.012);
      g.gain.setTargetAtTime(0.5, t + 0.015, len * 0.4);
      g.gain.setTargetAtTime(0, t + len * 0.8, 0.015);
      bg.gain.setValueAtTime(0, t); bg.gain.linearRampToValueAtTime(0.12, t + 0.01); bg.gain.setTargetAtTime(0, t + 0.02, 0.03);
      t += len + rnd(0.05, 0.12);
    }
  }
  function sniff(pos) {
    if (!ctx) return;
    const p = pick(SNIFF_V), ps = semi(), life = p.n * p.gap * 1.2 + 0.5;
    const v = voice(life, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 3, rev: 0.06, gain: 0.5 * dbv() });
    const src = mkSeg(v, B.white, v.t, life - 0.1), bp = mkFilt(v, 'bandpass', p.f * ps, 1.4), hp = mkFilt(v, 'highpass', 900), g = mkGain(v, 0);
    chain(src, bp, hp, g, out);
    let t = v.t;
    for (let k = 0; k < p.n; k++) {
      const att = rnd(0.03, 0.05);
      bp.frequency.setValueAtTime(p.f * ps * rnd(0.88, 1.12), t);
      g.gain.setTargetAtTime(rnd(0.5, 1), t, att / 3);
      g.gain.setTargetAtTime(0, t + att, 0.022);
      t += p.gap * rnd(0.85, 1.15);
    }
    if (R() < 0.3) { // 偶爾一下鼻息噴氣
      bp.frequency.setValueAtTime(rnd(1300, 1800), t + 0.05);
      g.gain.setTargetAtTime(0.7, t + 0.05, 0.005); g.gain.setTargetAtTime(0, t + 0.09, 0.04);
    }
  }
  function dig(pos) {
    if (!ctx) return;
    const p = pick(DIG_V), ps = semi(), v = voice(0.9, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 2.5, rev: 0.1, gain: 0.7 * dbv() }), t = v.t;
    const src = mkSeg(v, B.crunch, t, p.len + 0.1, rnd(0.7, 1.1)), bp = mkFilt(v, 'bandpass', p.f * ps, 0.8), g = mkGain(v, 0);
    bp.frequency.setValueAtTime(p.f * ps * 1.2, t); bp.frequency.linearRampToValueAtTime(p.f * ps * 0.8, t + p.len);
    chain(src, bp, g, out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.9, t + 0.012);
    g.gain.setTargetAtTime(0.5, t + 0.015, p.len * 0.5); g.gain.setTargetAtTime(0, t + p.len, 0.025);
    const th = mkSeg(v, B.brown, t, 0.15), lp = mkFilt(v, 'lowpass', 260, 0.7), tg = mkGain(v, 0);
    chain(th, lp, tg, out); perc(tg.gain, t + p.len * 0.3, 0.8, 0.006, 0.08);
    patter(v, out, t + p.len + 0.05, rnd(0.2, 0.4), p.spray + ((R() * 3) | 0), rnd(3500, 5500), 0.5);
  }

  // 拖樹枝：持續循環，跟著樹枝移動
  let DR = null;
  function dragStart(pos) {
    if (!ctx) return;
    if (DR) dragStop();
    const nodes = [], add = (n) => { nodes.push(n); return n; };
    const s1 = add(mkLoop(B.crunch, rnd(0.6, 0.85))), bp = add(mkFilt(null, 'bandpass', rnd(900, 1400), 0.7)), g1 = add(mkGain(null, 0.9));
    const s2 = add(mkLoop(B.brown, 1)), lp = add(mkFilt(null, 'lowpass', 350, 0.7)), g2 = add(mkGain(null, 0.7));
    const out = add(mkGain(null, 0));
    chain(s1, bp, g1, out); chain(s2, lp, g2, out);
    const p = pos ? add(mkPanner(null, copyPos(pos), 2.5)) : null;
    if (p) chain(out, p, sfxBus); else out.connect(sfxBus);
    const rs = add(mkGain(null, 0.08)); out.connect(rs); rs.connect(revIn);
    DR = { nodes, srcs: [s1, s2], s1, bp, out, p, speed: 1, lvl: 0 };
    out.gain.setTargetAtTime(0.25, ctx.currentTime, 0.05);
  }
  function dragMove(pos, speed) {
    if (!DR || !ctx) return;
    if (pos && DR.p) setPannerPos(DR.p, pos, 0.03);
    if (speed != null) DR.speed = Math.max(0, +speed || 0);
  }
  function dragStop() {
    if (!DR || !ctx) return;
    const d = DR; DR = null;
    const t = ctx.currentTime;
    d.out.gain.cancelScheduledValues(t); d.out.gain.setValueAtTime(d.out.gain.value, t); d.out.gain.setTargetAtTime(0, t, 0.06);
    for (const s of d.srcs) { try { s.stop(t + 0.4); } catch (e) { /* */ } }
    setTimeout(() => { for (const n of d.nodes) { try { n.disconnect(); } catch (e) { /* */ } } }, 600);
  }
  function dragTick(dt) {
    if (!DR) return;
    const k = clamp(DR.speed / 1.2, 0, 1.3);
    DR.lvl += (k - DR.lvl) * Math.min(1, dt * 8);
    const t = ctx.currentTime;
    DR.out.gain.setTargetAtTime((0.06 + 0.7 * DR.lvl) * rnd(0.75, 1.1), t, 0.04);
    DR.bp.frequency.setTargetAtTime(rnd(800, 1600) * (0.85 + 0.3 * DR.lvl), t, 0.05);
    DR.s1.playbackRate.setTargetAtTime(0.55 + 0.5 * DR.lvl, t, 0.1);
    // 細枝刮過、小枝斷裂
    if (R() < dt * 4 * DR.lvl) {
      const v = voice(0.2, 0); if (!v) return;
      const out = route(v, DR.p ? { x: DR.p.positionX ? DR.p.positionX.value : LS.pos.x, y: DR.p.positionY ? DR.p.positionY.value : LS.pos.y, z: DR.p.positionZ ? DR.p.positionZ.value : LS.pos.z } : null, { gain: 0.35 * dbv(), rev: 0.06 });
      const src = mkSeg(v, crackle(), v.t, 0.08, rnd(0.8, 1.4)), hp = mkFilt(v, 'highpass', rnd(1500, 2800)), g = mkGain(v, 0);
      chain(src, hp, g, out); perc(g.gain, v.t, 0.8, 0.002, rnd(0.03, 0.07));
    }
  }

  function pickup(pos) {
    if (!ctx) return;
    const p = pick(PICK_V), ps = semi(), v = voice(0.4, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 2.5, rev: 0.06, gain: 0.5 * dbv() }), t = v.t;
    const src = mkSeg(v, B.crunch, t, p.len + 0.05, rnd(0.9, 1.3)), bp = mkFilt(v, 'bandpass', p.f * ps, 0.9), g = mkGain(v, 0);
    chain(src, bp, g, out); perc(g.gain, t, 0.6, 0.004, p.len);
    const m = mkSeg(v, B.brown, t, 0.1), mbp = mkFilt(v, 'bandpass', rnd(450, 700) * ps, 2), mg = mkGain(v, 0);
    chain(m, mbp, mg, out); perc(mg.gain, t + rnd(0.015, 0.035), 0.8, 0.008, 0.05);
  }
  function drop(pos) {
    if (!ctx) return;
    const p = pick(DROP_V), ps = semi(), v = voice(0.6, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 2.5, rev: 0.08, gain: 0.7 * dbv() }), t = v.t;
    const th = mkSeg(v, B.brown, t, p.len + 0.05), lp = mkFilt(v, 'lowpass', p.lp * ps, 0.7), tg = mkGain(v, 0);
    chain(th, lp, tg, out); perc(tg.gain, t, 1, 0.005, p.len);
    const c = mkSeg(v, B.crunch, t, 0.2, rnd(0.8, 1.2)), bp = mkFilt(v, 'bandpass', p.f * ps, 0.8), cg = mkGain(v, 0);
    chain(c, bp, cg, out); perc(cg.gain, t + 0.004, 0.45, 0.005, 0.15);
    if (R() < 0.6) patter(v, out, t + 0.06, 0.25, 2 + ((R() * 4) | 0), rnd(3000, 5000), 0.25);
  }

  // ── 鐘繩、火柴、點火、燈火 ──────────────────────────────────────────────────
  let lastRope = 0;
  function bellRope(k = 1, pos) {
    if (!ctx) return;
    const now = ctx.currentTime; if (now - lastRope < 0.25) return; lastRope = now;
    const idx = k > 1 ? clamp(k, 1, 3) : 1 + clamp(+k || 0, 0, 1) * 2, ten = (idx - 1) / 2;
    const v = voice(1.6, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 3, rev: 0.12, long: 0.04, gain: 0.45 * dbv() }), t = v.t, ps = semi();
    // 繩子的纖維緊繃
    const src = mkSeg(v, B.crunch, t, 1.2, rnd(0.25, 0.4)), bp = mkFilt(v, 'bandpass', 600 * ps, 1.2), g = mkGain(v, 0);
    bp.frequency.setValueAtTime(600 * ps, t); bp.frequency.linearRampToValueAtTime((900 + 500 * ten) * ps, t + 1.1);
    chain(src, bp, g, out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.25); g.gain.linearRampToValueAtTime(0.7, t + 1.0); g.gain.linearRampToValueAtTime(0, t + 1.15);
    // 木樑吱嘎
    creak(v, out, t + rnd(0.1, 0.3), rnd(0.5, 0.8), rnd(55, 85) * (1 + 0.2 * ten), rnd(650, 1000) * ps, 0.18);
    // 起拉時木軛的一聲輕響
    const o = mkOsc(v, 'sine', rnd(160, 220) * ps, t, t + 0.2), og = mkGain(v, 0);
    o.frequency.setTargetAtTime(110, t, 0.04); chain(o, og, out); perc(og.gain, t, 0.35, 0.002, 0.12);
  }
  function matchStrike(pos, success = true) {
    if (!ctx) return;
    const p = pick(MATCH_V), ps = semi(), v = voice(success ? 2.2 : 1.4, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 2.5, rev: 0.1, gain: 0.6 * dbv() }), t = v.t;
    // 擦
    const sc = mkSeg(v, B.white, t, p.len + 0.05), sbp = mkFilt(v, 'bandpass', p.f * ps, 1.1), shp = mkFilt(v, 'highpass', 1500), sg = mkGain(v, 0);
    chain(sc, sbp, shp, sg, out);
    for (let k = 0; k < p.bumps; k++) {
      const tk = t + (k * p.len / p.bumps) * rnd(0.7, 1.3);
      sg.gain.setTargetAtTime(rnd(0.4, 1) * 0.7, tk, 0.003); sg.gain.setTargetAtTime(0.12, tk + 0.008, 0.01);
    }
    sg.gain.setTargetAtTime(0, t + p.len, 0.01);
    // 火頭燃起「嘶」
    const tf = t + p.len * rnd(0.8, 1);
    const fl = mkSeg(v, B.pink, tf, success ? 1.6 : 0.6), fbp = mkFilt(v, 'bandpass', 3000, 0.8), fg = mkGain(v, 0);
    fbp.frequency.setValueAtTime(3000 * ps, tf); fbp.frequency.exponentialRampToValueAtTime(1100 * ps, tf + 0.35);
    chain(fl, fbp, fg, out);
    fg.gain.setValueAtTime(0, tf); fg.gain.linearRampToValueAtTime(0.8, tf + 0.03);
    const ck = mkSeg(v, B.white, tf, 0.02), ckh = mkFilt(v, 'highpass', 2000), ckg = mkGain(v, 0);
    chain(ck, ckh, ckg, out); perc(ckg.gain, tf, 0.4, 0.0005, 0.006);
    if (success) {
      fg.gain.setTargetAtTime(0.28, tf + 0.05, 0.15); fg.gain.setTargetAtTime(0, tf + 0.9, 0.25);
      const cr = mkSeg(v, crackle(), tf + 0.1, 1.0, rnd(1.2, 1.6)), chp = mkFilt(v, 'highpass', 1200), cg = mkGain(v, 0);
      chain(cr, chp, cg, out); cg.gain.setValueAtTime(0, tf + 0.1); cg.gain.linearRampToValueAtTime(0.25, tf + 0.2); cg.gain.setTargetAtTime(0, tf + 0.8, 0.15);
    } else {
      // 被風吹熄：一口風、火苗驟滅、劈啪兩下、淡淡的煙嘶
      const tb = tf + rnd(0.18, 0.32);
      fg.gain.setTargetAtTime(0.35, tf + 0.04, 0.05);
      fg.gain.setTargetAtTime(0, tb + 0.02, 0.03);
      const pf = mkSeg(v, B.brown, tb - 0.05, 0.4), pbp = mkFilt(v, 'bandpass', rnd(350, 500), 0.7), pg = mkGain(v, 0);
      chain(pf, pbp, pg, out); perc(pg.gain, tb - 0.05, 0.9, 0.05, 0.25);
      patter(v, out, tb, 0.15, 2 + ((R() * 2) | 0), rnd(2500, 4000), 0.35);
      const sm = mkSeg(v, B.pink, tb + 0.05, 0.7), shp2 = mkFilt(v, 'highpass', 4000), smg = mkGain(v, 0);
      chain(sm, shp2, smg, out); perc(smg.gain, tb + 0.05, 0.08, 0.05, 0.6);
    }
  }
  function ignite(pos) {
    if (!ctx) return;
    const v = voice(2.4, 2); if (!v) return;
    const ps = semi(), out = route(v, copyPos(pos), { ref: 3, rev: 0.15, long: 0.05, gain: 0.8 * dbv() }), t = v.t;
    // 「噗」
    const b = mkSeg(v, B.brown, t, 0.5), lp = mkFilt(v, 'lowpass', 150, 0.8), bg = mkGain(v, 0);
    lp.frequency.setValueAtTime(150, t); lp.frequency.exponentialRampToValueAtTime(rnd(800, 1100) * ps, t + 0.06); lp.frequency.exponentialRampToValueAtTime(250, t + 0.4);
    chain(b, lp, bg, out); perc(bg.gain, t, 1, 0.02, 0.35);
    const o = mkOsc(v, 'sine', rnd(65, 85) * ps, t, t + 0.4), og = mkGain(v, 0);
    o.frequency.setTargetAtTime(45, t + 0.02, 0.08); chain(o, og, out); perc(og.gain, t, 0.7, 0.008, 0.28);
    // 火焰湧起
    const r = mkSeg(v, B.pink, t + 0.05, 2), rbp = mkFilt(v, 'bandpass', rnd(600, 850) * ps, 0.6), rg = mkGain(v, 0);
    chain(r, rbp, rg, out);
    rg.gain.setValueAtTime(0, t + 0.05); rg.gain.linearRampToValueAtTime(0.45, t + 0.18); rg.gain.setTargetAtTime(0, t + 0.3, 0.4);
    const c = mkSeg(v, crackle(), t + 0.1, 1.8, rnd(0.9, 1.2)), cg = mkGain(v, 0);
    chain(c, cg, out); cg.gain.setValueAtTime(0, t + 0.1); cg.gain.linearRampToValueAtTime(0.5, t + 0.3); cg.gain.setTargetAtTime(0, t + 0.9, 0.3);
  }
  function lanternLoop(id, pos, level = 1) {
    if (!ctx) { // start() 之前：先記下，start 時套用
      if (+level > 0) want.lanterns.set(id, { pos: copyPos(pos), level }); else want.lanterns.delete(id);
      return;
    }
    let L = lanterns.get(id);
    const lv = clamp(+level || 0, 0, 1.5);
    if (lv <= 0) {
      if (L) {
        lanterns.delete(id);
        const t = ctx.currentTime; L.g.gain.cancelScheduledValues(t); L.g.gain.setValueAtTime(L.g.gain.value, t); L.g.gain.setTargetAtTime(0, t, 0.25);
        try { L.src.stop(t + 1.5); } catch (e) { /* */ }
        setTimeout(() => { for (const n of L.nodes) { try { n.disconnect(); } catch (e) { /* */ } } }, 1700);
      }
      return;
    }
    if (!L) {
      const nodes = [], add = (n) => { nodes.push(n); return n; };
      const p0 = copyPos(pos) || { ...LS.pos };
      const src = add(mkLoop(crackle(), rnd(0.85, 1.15)));
      const hp = add(mkFilt(null, 'highpass', 300, 0.6)), lp = add(mkFilt(null, 'lowpass', 6000, 0.5)), g = add(mkGain(null, 0));
      const p = add(mkPanner(null, p0, 1.2));
      chain(src, hp, lp, g, p, ambBus);
      const rs = add(mkGain(null, 0.06)); g.connect(rs); rs.connect(revIn);
      L = { nodes, src, lp, g, p, pos: p0 };
      lanterns.set(id, L);
    }
    if (pos) { L.pos = copyPos(pos); setPannerPos(L.p, L.pos, 0.05); }
    setT(L.g.gain, 0.55 * lv, 0.4);
    L.bright = 2500 + 4000 * Math.min(1, lv);
  }

  // ── 風鈴、鐘 ──────────────────────────────────────────────────────────────
  function chimeStrike(midi, vel, delay, pos) {
    const T = rnd(2.5, 5.5), v = voice(T + delay + 0.2, 1, 0.006); if (!v) return;
    const t = v.t + delay, out = route(v, pos, { ref: 3, rev: 0.3, long: 0.2, gain: 0.22 * vel * dbv() });
    const f = mtof(midi) * Math.pow(2, rnd(-0.15, 0.15) / 12);
    const lite = voices > LIMIT[1] - 8;
    for (let j = 0; j < (lite ? 2 : 4); j++) {
      const fr = f * CHIME_RATIO[j] * (1 + rnd(-0.003, 0.003));
      if (fr > ctx.sampleRate * 0.45) continue;
      const o = mkOsc(v, 'sine', fr, t, t + T * CHIME_DEC[j] + 0.05), g = mkGain(v, 0);
      chain(o, g, out); perc(g.gain, t, CHIME_AMP[j], 0.002, T * CHIME_DEC[j]);
    }
    const n = mkSeg(v, B.white, t, 0.02), hp = mkFilt(v, 'highpass', 5000), ng = mkGain(v, 0);
    chain(n, hp, ng, out); perc(ng.gain, t, 0.25, 0.0008, 0.012);
  }
  function chime(i = 0, pos) {
    if (!ctx) return;
    const base = (((i | 0) % 5) + 5) % 5 + 1, P = copyPos(pos);
    const strikes = 2 + ((R() * 4) | 0);
    let d = 0;
    for (let k = 0; k < strikes; k++) {
      const idx = clamp(base + ((R() * 5) | 0) - 2, 0, PENTA.length - 1);
      chimeStrike(PENTA[idx], k === 0 ? rnd(0.7, 1) : rnd(0.25, 0.7), d, P);
      d += rnd(0.08, 0.55);
    }
  }
  function bell(pos) {
    if (!ctx) return;
    const T = rnd(9, 15), v = voice(T + 0.5, 2); if (!v) return;
    const t = v.t, hum = mtof(rnd(43, 44.6));
    const out = route(v, copyPos(pos), { ref: 12, rev: 0.15, long: 0.55, gain: 0.5 * dbv() });
    for (const [ratio, amp, dec, beat] of BELL_P) {
      const f = hum * ratio * (1 + rnd(-0.005, 0.005));
      if (f > ctx.sampleRate * 0.45) continue;
      const len = T * dec * rnd(0.85, 1.15), att = ratio === 1 ? 0.04 : 0.003;
      const g = mkGain(v, 0); g.connect(out); perc(g.gain, t, amp, att, len);
      mkOsc(v, 'sine', f, t, t + len + 0.1).connect(g);
      if (beat) { // 拍頻：一對略為失諧的分音
        const o2 = mkOsc(v, 'sine', f + rnd(0.5, 1.8) * (R() < 0.5 ? -1 : 1), t, t + len + 0.1), g2 = mkGain(v, 0.8);
        chain(o2, g2, g);
      }
    }
    const n = mkSeg(v, B.white, t, 0.08), bp = mkFilt(v, 'bandpass', rnd(1400, 2200), 0.8), ng = mkGain(v, 0);
    chain(n, bp, ng, out); perc(ng.gain, t, 0.35, 0.001, 0.05);
    const th = mkOsc(v, 'sine', 70, t, t + 0.3), tg = mkGain(v, 0);
    th.frequency.setTargetAtTime(48, t, 0.05); chain(th, tg, out); perc(tg.gain, t, 0.4, 0.003, 0.2);
  }

  // ── 風 ────────────────────────────────────────────────────────────────────
  const WD = { on: false, w: 0.5, wT: 0.5, next: 0, f: 800, fT: 800 };
  function ensureWind() {
    if (WD.on || !ctx) return;
    WD.on = true;
    WD.lowSrc = mkLoop(B.brown, rnd(0.95, 1.05));
    WD.lowLP = mkFilt(null, 'lowpass', 380, 0.5); WD.lowG = mkGain(null, 0); WD.lowPan = mkStereo(null, 0);
    WD.hiSrc = mkLoop(B.pink, rnd(0.95, 1.05));
    WD.hiBP = mkFilt(null, 'bandpass', 800, 2.5); WD.hiG = mkGain(null, 0); WD.hiPan = mkStereo(null, 0);
    WD.boost = mkGain(null, 1);
    chain(WD.lowSrc, WD.lowLP, WD.lowG, WD.lowPan, WD.boost);
    chain(WD.hiSrc, WD.hiBP, WD.hiG, WD.hiPan, WD.boost);
    WD.boost.connect(ambBus);
  }
  function setWind(strength = 0, dir) {
    want.wind = clamp(+strength || 0, 0, 1.5);
    if (dir) want.windDir = { x: +dir.x || 0, z: +dir.z || 0 };
    if (ctx && want.wind > 0) ensureWind();
  }
  function windTick(dt) {
    if (!WD.on) return;
    const now = ctx.currentTime, s = want.wind;
    if (now > WD.next) { WD.wT = rnd(0.15, 1); WD.fT = rnd(450, 1300); WD.next = now + rnd(0.8, 3); }
    const k = Math.min(1, dt * 0.9);
    WD.w += (WD.wT - WD.w) * k; WD.f += (WD.fT - WD.f) * k;
    setT(WD.lowG.gain, s * 0.55 * (0.65 + 0.35 * WD.w), 0.3);
    setT(WD.lowLP.frequency, 250 + 350 * s * WD.w, 0.3);
    setT(WD.hiG.gain, s * s * 0.12 * (0.3 + 0.9 * WD.w), 0.3);
    setT(WD.hiBP.frequency, WD.f * (0.7 + 0.5 * s), 0.4);
    if (WD.lowPan.pan) {
      const pn = windPan(want.windDir, 0.6);
      setT(WD.lowPan.pan, pn * 0.5, 0.5); setT(WD.hiPan.pan, pn, 0.5);
    }
  }
  function gust(strength = 0.7, dir) {
    if (!ctx) return;
    const s = clamp(+strength || 0, 0, 1.5), p = pick(GUST_V), ps = semi(), dur = (p.att + p.rel) * rnd(0.85, 1.2);
    const v = voice(dur + 0.4, 1, 0.05); if (!v) return;
    const t = v.t, D = dir ? { x: +dir.x || 0, z: +dir.z || 0 } : want.windDir;
    const pan0 = D ? windPan(D, 0.85) : rnd(-0.7, 0.7), sp = mkStereo(v, pan0);
    if (sp.pan) { sp.pan.setValueAtTime(pan0, t); sp.pan.linearRampToValueAtTime(-pan0 * 0.5, t + dur); }
    const g = mkGain(v, 0); chain(g, sp, ambBus);
    const rs = mkGain(v, 0.12); g.connect(rs); rs.connect(revIn);
    const src = mkSeg(v, B.pink, t, dur + 0.1, rnd(0.9, 1.1)), bp = mkFilt(v, 'bandpass', p.f0 * ps, p.q);
    bp.frequency.setValueAtTime(p.f0 * ps, t);
    bp.frequency.exponentialRampToValueAtTime(p.f1 * (0.7 + 0.5 * s) * ps, t + p.att);
    bp.frequency.exponentialRampToValueAtTime(p.f0 * 0.9 * ps, t + dur);
    chain(src, bp, g);
    const wh = mkSeg(v, B.white, t, dur + 0.1), wbp = mkFilt(v, 'bandpass', rnd(700, 1300) * ps, 14), wg = mkGain(v, 0.06 * s);
    for (let i = 1; i <= 4; i++) wbp.frequency.linearRampToValueAtTime(rnd(650, 1500) * ps, t + (dur * i) / 4);
    chain(wh, wbp, wg, g);
    const lo = mkSeg(v, B.brown, t, dur + 0.1), lp = mkFilt(v, 'lowpass', 200), lg = mkGain(v, 0.6);
    chain(lo, lp, lg, g);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.55 * s * dbv(), t + p.att); g.gain.setTargetAtTime(0, t + p.att, p.rel / 4);
    if (WD.on) { WD.boost.gain.setTargetAtTime(1 + 0.6 * s, t, p.att / 2); WD.boost.gain.setTargetAtTime(1, t + p.att, p.rel / 3); }
  }

  // ── 溪水 ──────────────────────────────────────────────────────────────────
  const ST = { on: false };
  function ensureStream() {
    if (ST.on) return;
    if (!B.stream) B.stream = streamBuf(5);
    ST.on = true;
    ST.nodes = [];
    const add = (n) => { ST.nodes.push(n); return n; };
    ST.s1 = add(mkLoop(B.stream, rnd(0.95, 1.0))); ST.s2 = add(mkLoop(B.stream, rnd(1.05, 1.1)));
    const g2 = add(mkGain(null, 0.6));
    ST.lp = add(mkFilt(null, 'lowpass', 12000, 0.5)); ST.g = add(mkGain(null, 0));
    ST.p = add(mkPanner(null, want.stream || LS.pos, 4, 1.1));
    ST.s1.connect(ST.lp); chain(ST.s2, g2, ST.lp); chain(ST.lp, ST.g, ST.p, ambBus);
    const rs = add(mkGain(null, 0.1)); ST.g.connect(rs); rs.connect(revIn);
    setT(ST.g.gain, 0.7, 0.4);
  }
  function setStream(pos) {
    want.stream = copyPos(pos);
    if (!ctx) return;
    if (want.stream) { const fresh = !ST.on; ensureStream(); setPannerPos(ST.p, want.stream, fresh ? 0 : 0.05); setT(ST.g.gain, 0.7, 0.4); }
    else if (ST.on) {
      const s = ST, t = ctx.currentTime; ST.on = false;
      s.g.gain.setTargetAtTime(0, t, 0.3);
      try { s.s1.stop(t + 1.5); s.s2.stop(t + 1.5); } catch (e) { /* */ }
      const nodes = s.nodes; s.nodes = [];
      setTimeout(() => { for (const n of nodes) { try { n.disconnect(); } catch (e) { /* */ } } }, 1800);
    }
  }
  // 距離造成的空氣吸收（燈火、溪水）
  function airTick() {
    for (const L of lanterns.values()) {
      const d = dist3(L.pos, LS.pos);
      setT(L.lp.frequency, clamp((L.bright || 5000) * Math.exp(-Math.max(0, d - 4) / 35), 700, 12000), 0.2);
    }
    if (ST.on && want.stream) {
      const d = dist3(want.stream, LS.pos);
      setT(ST.lp.frequency, clamp(14000 * Math.exp(-Math.max(0, d - 6) / 30), 900, 14000), 0.2);
    }
  }

  // ── 回聲、落雪、圍巾、婆婆坐下、UI ─────────────────────────────────────────
  function echoBuffer(notes, dur) {
    const sr = ctx.sampleRate, N = Math.floor(dur * sr), b = ctx.createBuffer(2, N, sr);
    const tmp = new Float32Array(N), TAU = Math.PI * 2;
    for (const m of notes) {
      const f = mtof(m) * (1 + rnd(-0.002, 0.002)), a = rnd(0.5, 1) / notes.length;
      const k = Math.exp(-1 / (rnd(0.45, 1.0) * sr)), vr = rnd(3.5, 5.5), vd = rnd(0.002, 0.005);
      let ph = R() * TAU, ph2 = R() * TAU, env = a;
      for (let i = 0; i < N && env > 1e-5; i++) {
        const vib = 1 + vd * Math.sin((TAU * vr * i) / sr);
        ph += (TAU * f * vib) / sr; ph2 += (TAU * f * 2.003 * vib) / sr;
        tmp[i] += env * (Math.sin(ph) + 0.25 * Math.sin(ph2));
        env *= k;
      }
    }
    { // 一點點氣息
      let lp = 0, env = 0.18; const k = Math.exp(-1 / (0.9 * sr));
      for (let i = 0; i < N; i++) { lp += 0.06 * ((R() * 2 - 1) - lp); tmp[i] += lp * env; env *= k; }
    }
    const A = Math.floor(0.004 * sr); for (let i = 0; i < A; i++) tmp[i] *= i / A;
    // 倒放；右聲道稍微延遲，拉寬空間
    const dL = b.getChannelData(0), dR = b.getChannelData(1), dly = Math.floor(rnd(0.006, 0.012) * sr);
    for (let i = 0; i < N; i++) { const x = tmp[N - 1 - i]; dL[i] = x; if (i + dly < N) dR[i + dly] = x * 0.92; }
    const F = Math.floor(0.09 * sr); // 結尾柔收，不要「啪」一下斷掉
    for (let i = 0; i < F; i++) { const g = 0.25 + 0.75 * Math.cos(((i / F) * Math.PI) / 2); dL[N - F + i] *= g; dR[N - F + i] *= g; }
    normalize(dL, 0.8); normalize(dR, 0.75);
    return b;
  }
  function echo(id) {
    if (!ctx) return;
    const n = clamp(parseInt(String(id).replace(/\D/g, ''), 10) || 1, 1, 7);
    const notes = ECHO_CH[n].slice();
    if (R() < 0.6) notes.push(pick(ECHO_CH[n]) + 12);
    const ps = Math.pow(2, Math.round(rnd(-1, 1)) * 2 / 12); // 偶爾整體移一個全音，仍在調內感覺
    const dur = rnd(2.6, 3.4), buf = echoBuffer(notes.map((m) => m + 12 * Math.log2(ps)), dur);
    const v = voice(dur + 4, 2, 0); if (!v) return;
    const t = v.t;
    const src = v.add(ctx.createBufferSource()); src.buffer = buf; src.start(t); src.stop(t + dur + 0.05);
    const lp = mkFilt(v, 'lowpass', rnd(2200, 3200), 0.5), hp = mkFilt(v, 'highpass', 200), g = mkGain(v, 0.38 * dbv());
    chain(src, lp, hp, g, sfxBus);
    const ls = mkGain(v, 0.8); g.connect(ls); ls.connect(longIn);
    const rs = mkGain(v, 0.3); g.connect(rs); rs.connect(revIn);
    // 吸入到頂點之後，一顆遙遠、玻璃般的高音緩緩散開
    const top = Math.max(...notes) + 12 * Math.log2(ps) + pick([0, 5, 7, 12]);
    const tg = t + dur - 0.06, T = rnd(2.5, 3.5);
    const o = mkOsc(v, 'sine', mtof(top), tg, tg + T), o2 = mkOsc(v, 'sine', mtof(top) * 2.76, tg, tg + T * 0.4), og = mkGain(v, 0), og2 = mkGain(v, 0);
    chain(o, og, g); chain(o2, og2, g);
    og.gain.setValueAtTime(0, tg); og.gain.linearRampToValueAtTime(0.12, tg + 0.03); og.gain.setTargetAtTime(0, tg + 0.03, T / 5);
    perc(og2.gain, tg, 0.025, 0.01, T * 0.35);
  }
  function eaves(pos) {
    if (!ctx) return;
    const p = pick(EAVES_V), ps = semi(), v = voice(1.6, 1); if (!v) return;
    const out = route(v, copyPos(pos), { ref: 3, rev: 0.14, gain: 0.75 * dbv() }), t = v.t, sl = p.slide * rnd(0.8, 1.25);
    const s = mkSeg(v, B.pink, t, sl + 0.1), bp = mkFilt(v, 'bandpass', p.f * ps, 0.8), sg = mkGain(v, 0);
    bp.frequency.setValueAtTime(p.f * ps, t); bp.frequency.linearRampToValueAtTime(p.f * 0.55 * ps, t + sl);
    chain(s, bp, sg, out);
    sg.gain.setValueAtTime(0, t); sg.gain.linearRampToValueAtTime(0.35, t + sl * 0.7); sg.gain.linearRampToValueAtTime(0, t + sl);
    const tl = t + sl + rnd(0.08, 0.16); // 落地
    const th = mkSeg(v, B.brown, tl, 0.2), lp = mkFilt(v, 'lowpass', rnd(180, 260), 0.7), tg = mkGain(v, 0);
    chain(th, lp, tg, out); perc(tg.gain, tl, 1, 0.006, 0.12);
    const c = mkSeg(v, B.crunch, tl, 0.25, rnd(0.6, 0.9)), cbp = mkFilt(v, 'bandpass', rnd(1000, 1400) * ps, 0.7), cg = mkGain(v, 0);
    chain(c, cbp, cg, out); perc(cg.gain, tl + 0.005, 0.7, 0.008, 0.18);
    patter(v, out, tl + 0.05, rnd(0.3, 0.5), p.patter + ((R() * 3) | 0), rnd(2500, 4500), 0.3);
  }
  function whoosh(pos) {
    if (!ctx) return;
    const p = pick(WHOOSH_V), ps = semi(), len = p.len * rnd(0.85, 1.2), v = voice(len + 0.4, 1); if (!v) return;
    const P = copyPos(pos), t = v.t;
    const out = route(v, null, { rev: 0.12, gain: 0.55 * dbv() });
    let sink = out;
    if (P) { // 往下風方向飛走
      const pn = mkPanner(v, P, 2.5); pn.connect(out); sink = pn;
      const D = want.windDir || { x: rnd(-1, 1), z: rnd(-1, 1) }, l = Math.hypot(D.x, D.z) || 1, k = rnd(3, 5);
      if (pn.positionX) {
        pn.positionX.setValueAtTime(P.x, t); pn.positionX.linearRampToValueAtTime(P.x + (D.x / l) * k, t + len);
        pn.positionZ.setValueAtTime(P.z, t); pn.positionZ.linearRampToValueAtTime(P.z + (D.z / l) * k, t + len);
        pn.positionY.setValueAtTime(P.y, t); pn.positionY.linearRampToValueAtTime(P.y + rnd(0.5, 1.5), t + len * 0.5);
      }
    }
    // 布料拍動：噪聲 × 快速 AM
    const f = mkSeg(v, B.pink, t, len + 0.1), bp = mkFilt(v, 'bandpass', p.f * ps, 1), fg = mkGain(v, 0), am = mkGain(v, 0.5);
    const lfo = mkOsc(v, 'triangle', p.flut * rnd(0.85, 1.2), t, t + len + 0.1), lg = mkGain(v, 0.5);
    lfo.frequency.linearRampToValueAtTime(p.flut * rnd(0.6, 0.8), t + len);
    chain(lfo, lg, am.gain);
    chain(f, bp, am, fg, sink);
    fg.gain.setValueAtTime(0, t); fg.gain.linearRampToValueAtTime(0.9, t + len * 0.25); fg.gain.linearRampToValueAtTime(0, t + len);
    // 風的「咻」
    const a = mkSeg(v, B.brown, t, len + 0.1), abp = mkFilt(v, 'bandpass', 300 * ps, 0.9), ag = mkGain(v, 0);
    abp.frequency.setValueAtTime(300 * ps, t); abp.frequency.exponentialRampToValueAtTime(900 * ps, t + len * 0.35); abp.frequency.exponentialRampToValueAtTime(320 * ps, t + len);
    chain(a, abp, ag, sink);
    ag.gain.setValueAtTime(0, t); ag.gain.linearRampToValueAtTime(0.8, t + len * 0.35); ag.gain.linearRampToValueAtTime(0, t + len);
  }
  function keeperSit(pos) {
    if (!ctx) return;
    const v = voice(1.8, 1); if (!v) return;
    const ps = semi(), out = route(v, copyPos(pos), { ref: 2.5, rev: 0.1, gain: 0.6 * dbv() }), t = v.t;
    // 斗篷的布料摩擦（兩次起伏）
    const c = mkSeg(v, B.crunch, t, 0.6, rnd(0.4, 0.6)), bp = mkFilt(v, 'bandpass', rnd(2000, 3000) * ps, 0.7), cg = mkGain(v, 0);
    chain(c, bp, cg, out);
    const sw = rnd(0.12, 0.2);
    cg.gain.setValueAtTime(0, t); cg.gain.linearRampToValueAtTime(0.3, t + sw); cg.gain.linearRampToValueAtTime(0.08, t + sw * 2);
    cg.gain.linearRampToValueAtTime(0.22, t + sw * 3); cg.gain.linearRampToValueAtTime(0, t + 0.55);
    // 坐下：輕輕一沉＋長椅吱嘎
    const tl = t + rnd(0.25, 0.38);
    const th = mkSeg(v, B.brown, tl, 0.15), lp = mkFilt(v, 'lowpass', 160, 0.7), tg = mkGain(v, 0);
    chain(th, lp, tg, out); perc(tg.gain, tl, 0.8, 0.01, 0.1);
    creak(v, out, tl + 0.02, rnd(0.3, 0.5), rnd(50, 80), rnd(600, 900) * ps, 0.16);
    // 長長吐一口氣
    const te = tl + rnd(0.35, 0.6);
    const e = mkSeg(v, B.pink, te, 0.8), ebp = mkFilt(v, 'bandpass', rnd(600, 900) * ps, 0.9), eg = mkGain(v, 0);
    chain(e, ebp, eg, out);
    eg.gain.setValueAtTime(0, te); eg.gain.linearRampToValueAtTime(0.14, te + 0.12); eg.gain.linearRampToValueAtTime(0, te + 0.75);
  }
  function ui() {
    if (!ctx) return;
    const p = pick(UI_V), v = voice(0.25, 2, 0); if (!v) return;
    const out = route(v, null, { rev: 0.06, gain: 0.14 * dbv() }), f = p.f * semi(1), t = v.t;
    const o = mkOsc(v, p.type, f, t, t + p.d + 0.05), g = mkGain(v, 0);
    chain(o, g, out); perc(g.gain, t, 1, 0.002, p.d);
    const o2 = mkOsc(v, 'sine', f / 2, t, t + p.d + 0.05), g2 = mkGain(v, 0);
    chain(o2, g2, out); perc(g2.gain, t, 0.3, 0.002, p.d * 0.7);
  }

  // ── 音樂 ──────────────────────────────────────────────────────────────────
  const M = { on: false, mode: 'loop', stage: -1, beat: 0.94, next: 0, idx: 0, prog: null, chord: null, last: 76, phrase: 0, rest: 0, layers: null, padT: 0 };
  function ensureMusicNodes() {
    if (M.layers) return;
    M.layers = {};
    for (const k of ['pluck', 'pad', 'bass', 'box', 'arp', 'spark']) { const g = mkGain(null, 0); g.connect(musicBus); M.layers[k] = g; }
    M.padLP = mkFilt(null, 'lowpass', 1100, 0.3); M.padLP.connect(M.layers.pad);
    const sl = mkGain(null, 0.5); M.layers.spark.connect(sl); sl.connect(longIn);
  }
  function applyStage(st, tc = 2) {
    const p = STAGE[st], L = M.layers;
    setT(L.pluck.gain, st >= 1 ? 1 : 0, tc); setT(L.pad.gain, p.pad, tc * 1.5); setT(L.bass.gain, p.bass, tc * 1.5);
    setT(L.box.gain, p.box > 0 ? 1 : 0, tc); setT(L.arp.gain, p.arp > 0 ? 0.8 : 0, tc); setT(L.spark.gain, 1, tc);
  }
  function startMusic() {
    ensureMusicNodes();
    M.on = true; M.mode = 'loop'; M.idx = 0; M.prog = null; M.rest = 0; M.phrase = 0;
    M.beat = 60 / rnd(62, 68);
    M.next = ctx.currentTime + 0.3;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t); musicBus.gain.setValueAtTime(musicBus.gain.value, t); musicBus.gain.setTargetAtTime(MUSIC_LEVEL, t, 1.5);
  }
  function stopMusic() {
    M.on = false; M.stage = -1;
    if (!ctx) return;
    const t = ctx.currentTime;
    musicBus.gain.cancelScheduledValues(t); musicBus.gain.setValueAtTime(musicBus.gain.value, t); musicBus.gain.setTargetAtTime(0, t, 0.8);
  }
  function setMusic(stage) {
    if (stage == null || stage < 0) { want.music = null; if (ctx && M.mode !== 'ending') stopMusic(); return; }
    const st = clamp(Math.round(stage), 0, 7);
    want.music = st;
    if (!ctx || M.mode === 'ending') return;
    if (M.on && st === M.stage) return;
    if (!M.on) startMusic();
    M.stage = st;
    applyStage(st, 2.5);
  }
  function nextMel(pool) {
    let tot = 0;
    const w = pool.map((n) => { const d = Math.abs(n - M.last); const x = d === 0 ? 0.25 : d > 7 ? 0.05 : Math.exp(-d / 3); tot += x; return x; });
    let r = R() * tot;
    for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) { M.last = pool[i]; return pool[i]; } }
    M.last = pool[pool.length - 1]; return M.last;
  }
  // 撥奏（鋼琴／八音盒之間的音色）
  function pluck(t, midi, vel, dest, bright = 1) {
    const f = mtof(midi), dec = clamp(2.6 - (midi - 60) * 0.05, 0.9, 2.6) * rnd(0.85, 1.15);
    const v = voiceAt(t, dec + 0.2, 1); if (!v) return;
    const o = mkOsc(v, W.pluck, f, t, t + dec + 0.1); o.detune.value = rnd(-4, 4);
    const lp = mkFilt(v, 'lowpass', f * 9 * bright, 0.6);
    lp.frequency.setValueAtTime(Math.min(16000, f * 9 * bright), t); lp.frequency.setTargetAtTime(f * 2.2, t + 0.005, 0.25);
    const g = mkGain(v, 0);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.5, t + 0.005);
    g.gain.setTargetAtTime(vel * 0.18, t + 0.006, 0.12); g.gain.setTargetAtTime(0, t + 0.15, dec / 4);
    chain(o, lp, g, dest);
    const o2 = mkOsc(v, 'sine', f * 2 * (1 + rnd(-0.002, 0.002)), t, t + dec * 0.6 + 0.1), g2 = mkGain(v, 0);
    chain(o2, g2, dest); perc(g2.gain, t, vel * 0.09, 0.003, dec * 0.5);
  }
  function box(t, midi, vel, dest) {
    const f = mtof(midi), dec = rnd(1.2, 2.2), v = voiceAt(t, dec + 0.2, 0); if (!v) return;
    const o = mkOsc(v, 'sine', f, t, t + dec + 0.05), g = mkGain(v, 0);
    chain(o, g, dest); perc(g.gain, t, vel * 0.35, 0.002, dec);
    const o2 = mkOsc(v, 'sine', f * 3.01, t, t + dec * 0.3 + 0.05), g2 = mkGain(v, 0);
    chain(o2, g2, dest); perc(g2.gain, t, vel * 0.06, 0.001, dec * 0.25);
  }
  function sparkle(t, midi) {
    const f = mtof(midi), T = rnd(2.5, 4), v = voiceAt(t, T + 0.2, 0); if (!v) return;
    const o = mkOsc(v, 'sine', f, t, t + T), g = mkGain(v, 0);
    chain(o, g, M.layers.spark); perc(g.gain, t, rnd(0.05, 0.09), 0.004, T);
    const o2 = mkOsc(v, 'sine', f * 2.76, t, t + T * 0.3), g2 = mkGain(v, 0);
    chain(o2, g2, M.layers.spark); perc(g2.gain, t, 0.015, 0.003, T * 0.25);
  }
  function padChord(t, notes, dur, rel = rnd(2.5, 3.5)) {
    const att = rnd(2.2, 3.2), v = voiceAt(t, dur + rel + 0.2, 1); if (!v) return;
    const g = mkGain(v, 0); g.connect(M.padLP);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + att);
    g.gain.setValueAtTime(0.16, t + Math.max(att, dur)); g.gain.linearRampToValueAtTime(0, t + Math.max(att, dur) + rel);
    notes.forEach((m, i) => {
      const n = i >= notes.length - 2 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const o = mkOsc(v, W.string, mtof(m), t, t + dur + rel + 0.1);
        o.detune.value = (n === 2 ? (k ? 6 : -6) : 0) + rnd(-3, 3);
        const og = mkGain(v, n === 2 ? 0.17 : 0.25); chain(o, og, g);
      }
    });
  }
  function bassNote(t, midi, dur, vel) {
    const f = mtof(midi), v = voiceAt(t, dur + 0.5, 1); if (!v) return;
    const o = mkOsc(v, 'sine', f, t, t + dur + 0.3), o2 = mkOsc(v, 'triangle', f * 2, t, t + dur + 0.3), g2 = mkGain(v, 0.15);
    const lp = mkFilt(v, 'lowpass', 500, 0.5), g = mkGain(v, 0);
    o.connect(lp); chain(o2, g2, lp); chain(lp, g, M.layers.bass);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel * 0.5, t + 0.08); g.gain.setTargetAtTime(0, t + 0.1, dur / 3.5);
  }
  const hum = () => rnd(-0.012, 0.012);
  function scheduleBeat(i, t) {
    if (M.mode === 'ending') return endingBeat(i, t);
    const b = i % 8, p = STAGE[Math.max(0, M.stage)];
    if (b === 0) {
      const ci = Math.floor(i / 8) % 4;
      if (ci === 0 || !M.prog) M.prog = pick(PROGS);
      M.chord = CH[M.prog[ci]];
      if (p.pad > 0) padChord(t, M.chord.pad, M.beat * 8);
      if (p.bass > 0) bassNote(t, M.chord.bass, M.beat * 8, rnd(0.45, 0.6));
    }
    const ch = M.chord || CH.I;
    let prob = p.mel * (b === 0 || b === 4 ? 1.5 : b === 7 ? 0.5 : 1);
    if (M.rest > 0) { M.rest--; prob = 0; }
    if (R() < prob) {
      pluck(t + hum(), nextMel(ch.mel), rnd(0.4, 0.7), M.layers.pluck);
      if (++M.phrase > 3 + R() * 4) { M.phrase = 0; M.rest = 1 + ((R() * 3) | 0); }
    }
    if (R() < p.off) pluck(t + M.beat * 0.5 + hum(), nextMel(ch.mel), rnd(0.28, 0.45), M.layers.pluck);
    if (p.box && b % 2 === 1 && R() < p.box) box(t + hum(), pick(ch.mel) + 12, rnd(0.3, 0.55), M.layers.box);
    if (p.arp && R() < p.arp) {
      const n = 2 + ((R() * 3) | 0), tones = ch.pad.map((m) => m + 12), up = R() < 0.6;
      for (let k = 0; k < n; k++) pluck(t + k * M.beat * 0.5 + hum(), tones[up ? k % tones.length : (tones.length - 1 - (k % tones.length))], rnd(0.18, 0.3), M.layers.arp, 0.6);
    }
    if (R() < p.spark * (b === 0 ? 1.6 : 1)) sparkle(t + M.beat * rnd(0, 0.5), pick([86, 88, 90, 93, 95, 98]));
  }
  function ending() {
    if (!ctx) return;
    ensureMusicNodes();
    const wasOn = M.on;
    startMusic();
    M.mode = 'ending'; M.stage = 7; M.beat = 60 / 64; M.last = 76;
    M.next = ctx.currentTime + (wasOn ? 1.2 : 0.4);
    applyStage(7, 1.5);
    sparkle(ctx.currentTime + 0.3, 93);
  }
  function endingBeat(i, t) {
    const ci = Math.floor(i / 8), b = i % 8;
    if (ci >= END_PROG.length) { M.on = false; return; }
    const ch = CH[END_PROG[ci]], final = ci === END_PROG.length - 1;
    if (b === 0) {
      M.chord = ch;
      const dur = final ? 11 : M.beat * 8;
      padChord(t, ch.pad, dur, final ? 5 : 3);
      bassNote(t, ch.bass, final ? 9 : dur, final ? 0.65 : 0.55);
      if (final) {
        // 最後一個和弦：放慢、拉長，高音鈴點綴後整體淡出（全長約 59 s）
        for (const [off, m, vel] of END_MEL[ci]) { pluck(t + off * M.beat * 1.35 + hum(), m, vel, M.layers.pluck, 1.1); if (R() < 0.5) box(t + off * M.beat * 1.35 + 0.02, m + 12, vel * 0.5, M.layers.box); }
        pluck(t + 0.03, 62, 0.4, M.layers.pluck, 0.7); pluck(t + 0.09, 66, 0.35, M.layers.pluck, 0.7);
        for (let k = 0; k < 3; k++) sparkle(t + rnd(2, 8), pick([86, 90, 93, 98]));
        const fs = t + 5, fe = t + 14;
        musicBus.gain.cancelScheduledValues(fs); musicBus.gain.setValueAtTime(MUSIC_LEVEL, fs); musicBus.gain.linearRampToValueAtTime(0.0001, fe);
        M.on = false;
        const myEnd = (M.endToken = (M.endToken || 0) + 1);
        setTimeout(() => {
          if (M.endToken !== myEnd || M.mode !== 'ending') return;
          M.mode = 'loop'; M.stage = -1; want.music = null;
        }, (fe - ctx.currentTime + 0.5) * 1000);
        return;
      }
    }
    for (const [off, m, vel] of END_MEL[ci]) {
      if (off < b || off >= b + 1) continue;
      let mm = m;
      if (R() < 0.18) { const alt = ch.mel.filter((x) => x !== m && Math.abs(x - m) <= 3); if (alt.length) mm = pick(alt); }
      const tt = t + (off - b) * M.beat + hum();
      pluck(tt, mm, vel * rnd(0.9, 1.05), M.layers.pluck, 1.1);
      if (R() < 0.12) pluck(tt - 0.07, mm + pick([2, -1, -2]), vel * 0.35, M.layers.pluck); // 偶爾的倚音
      if (R() < 0.3) box(tt + 0.01, mm + 12, vel * 0.45, M.layers.box);
    }
    if (b % 2 === 1 && R() < 0.4) pluck(t + hum(), pick(ch.pad) + 12, rnd(0.18, 0.28), M.layers.arp, 0.6);
    if (R() < 0.1) sparkle(t + M.beat * rnd(0, 0.5), pick([86, 88, 90, 93, 95, 98]));
  }
  function musicTick() {
    if (!M.on) return;
    const now = ctx.currentTime;
    if (M.next < now - 0.05) M.next = now + 0.05; // 卡頓後不要補一大串
    while (M.on && M.next < now + 0.3) { scheduleBeat(M.idx, M.next); M.idx++; M.next += M.beat; }
    if (now > M.padT && M.padLP) { M.padT = now + rnd(1.5, 3); setT(M.padLP.frequency, rnd(850, 1500), 1.2); }
  }

  // ── 主迴圈 ────────────────────────────────────────────────────────────────
  function tick() {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dt = lastTick ? clamp((nowMs - lastTick) / 1000, 0, 0.25) : 0.016;
    lastTick = nowMs;
    if (!ctx || ctx.state !== 'running') return;
    windTick(dt); dragTick(dt); musicTick();
    if (nowMs - lastAir > 150) { lastAir = nowMs; airTick(); }
  }
  function update() { tick(); }

  function dispose() {
    disposed = true;
    clearInterval(tickTimer); tickTimer = null; clearTimeout(muteTimer);
    if (hasWin && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVis);
      for (const e of ['pointerdown', 'touchend', 'keydown']) window.removeEventListener(e, onGesture);
    }
    if (ctx) ctx.close().catch(() => {});
    ctx = null;
  }

  return {
    start, setMuted, setVolume, setListener, update,
    footstep, yip, sniff, dig, dragStart, dragMove, dragStop, pickup, drop, bellRope,
    matchStrike, ignite, lanternLoop,
    chime, bell, gust, setWind, setStream,
    echo, eaves, whoosh, keeperSit,
    setMusic, ending, ui, dispose,
    get muted() { return muted; },
  };
}
