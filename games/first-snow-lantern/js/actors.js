// actors.js — 角色與特效美術（《初雪燈》）
// 依 design.md §7 的 actors.js 契約實作：守燈婆婆、圍巾、擋風扇形、回聲、粒子特效。
//
// ── 契約增補（介面不變，以下是額外提供或補充說明的部分）──────────────────────
// createActors({ THREE, scene, world, foxGLTF, rng, foxScale? })
//   foxScale：回聲狐狸的縮放。省略時：若 foxGLTF.scene 已被縮放就沿用，否則把高度正規化成約 0.42 m。
// actors.setWind(dirX, dirZ, strength)  與 world.setWind 同一組值（game 兩邊都呼叫），
//   讓呼吸白霧、雪塵、圍巾、火苗、提燈擺動跟世界同一個風。strength ≤ 2 視為 0..1 強度（×5 m/s），> 2 視為 m/s。
// actors.setTime(k)  與 world.setTime 同值；只用來調整粒子（Points 不受光）的亮度，夜裡不會太亮。
// actors.drawCalls()  回傳目前可見的角色/特效 mesh 數（除錯用）。
// actors.update(dt, t)：更新粒子、回聲、扇形。若這一幀 game 沒呼叫 keeper.update / scarf.update，會代為呼叫（不會重複模擬）。
// keeper.setPose(name, k)：k 為該姿勢的幅度/進度 0..1（預設 1）。'walk' 的步伐由 update(dt, speed) 的 speed 驅動；
//   任何姿勢只要 speed > 0 腿都會走（sit 除外），所以不會滑步。'look' 的 k 可為負值（往右回頭）；若有 lookAt 目標則轉向目標。
// keeper.lookAt(worldPos | null)  'look' 姿勢時頭與上身轉向該點（限制在可轉角度內）。
// keeper.sitAt(seatPos, yaw)  把婆婆放到椅面上：臀部（斗篷底）剛好貼 seatPos.y、雙腳落在 world.heightAt 的地面。
//   seatPos 可以是 Vector3 或 Object3D（如 world.sites.benchSeat，yaw 省略時讀 userData.yaw）。之後 setPose('sit')。
//   若不呼叫 sitAt：'sit' 時椅面高度假設為原點上方 keeper.sitHeight（預設 0.45 m），臀部在原點正上方。
// keeper.onStep = (side /* -1 左 | 1 右 */, footWorldPos) => {}  腳落地時呼叫（給腳印與腳步聲）。
// keeper.matchWorldPos() 火柴頭位置；keeper.neckWorldPos() 圍巾位置（scarf 'flying' 的 from 可用它）。
// keeper.object 保持直立（game 只轉 yaw，不要依坡度傾斜她）；坡上雙腳各自貼地（程式 IK）。
// scarf.setState('flying', { from, to, duration?, bushRadius?, onLand? })  到達後自動轉 'resting'（掛在 to 那叢灌木上）。
//   'resting' { at /* 或 to */, bushRadius? }；'carried' { mouth }；'worn' 或 'hidden' 隱藏。scarf.state、scarf.landed 可讀。
//   灌木以球體近似：中心 = to − (0, bushRadius, 0)，預設 bushRadius 0.4。to 應是灌木頂部的點。
// windFan.show(center, dirX, dirZ)：center 是婆婆腳邊，(dirX, dirZ) 指向上風（扇形中心方向）。
// showEcho(id, k)：k = 可見度 0..1。k 上升時從腳往頭淡入；k 下降時也從下往上消散；0 = 隱藏。
// puff(pos, kind, dir?)：dir 的意義——breath：吐氣方向；snow：雪塊拋出的主方向；dust：拖動方向；
//   eaves：沿屋簷的向量（長度 = 落雪寬度，預設 2.4 m）；spark：額外初速度。另有內部用的 'smoke'（火柴被吹熄）。
// ───────────────────────────────────────────────────────────────────────────

import * as THREE from 'three';
import { clone as skeletonClone } from 'three/addons/utils/SkeletonUtils.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const col = (hex) => new THREE.Color(hex); // sRGB 字串 → linear（ColorManagement）

// ═════════════════════ 程式紋理 ═════════════════════
function hash2(x, y, s = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function makeTex(w, h, fn, srgb) {
  const d = new Uint8Array(w * h * 4); const c = [0, 0, 0, 255];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    c[3] = 255; fn(x, y, c); const i = (y * w + x) * 4;
    d[i] = clamp(c[0], 0, 255); d[i + 1] = clamp(c[1], 0, 255); d[i + 2] = clamp(c[2], 0, 255); d[i + 3] = clamp(c[3], 0, 255);
  }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}
// 針織：每格一個 V 形針目
function knit(x, y, cw, ch) {
  const lx = x % cw, ly = y % ch;
  const u = Math.abs(lx + 0.5 - cw / 2) / (cw / 2);
  const s = (u * 0.9 + (ly + 0.5) / ch) % 1;
  return Math.sin(s * Math.PI) * smooth(0.0, 0.22, u);
}
function scarfTexture() {
  // x 沿長度（512）、y 沿寬度（64）
  const base = [148, 46, 40], cream = [226, 212, 182], dark = [96, 26, 24];
  return makeTex(512, 64, (x, y, c) => {
    const k = knit(y, x, 8, 8); // 針目沿長度方向排列
    const v = x / 512;
    const stripe = (v > 0.045 && v < 0.07) || (v > 0.93 && v < 0.955) || (v > 0.085 && v < 0.095) || (v > 0.905 && v < 0.915);
    const b = stripe ? cream : base;
    const n = 0.9 + 0.1 * hash2(x >> 2, y >> 2, 7);
    const m = (0.72 + 0.28 * k) * n;
    const edge = (y < 3 || y > 60) ? 0.8 : 1;
    c[0] = lerp(dark[0], b[0], m) * edge; c[1] = lerp(dark[1], b[1], m) * edge; c[2] = lerp(dark[2], b[2], m) * edge;
  }, true);
}
function woolBumpTexture() {
  return makeTex(128, 128, (x, y, c) => {
    const k = knit(x, y, 8, 8) * 0.55 + 0.45 * (hash2(x >> 1, y >> 1, 3) * 0.6 + hash2(x >> 3, y >> 3, 5) * 0.4);
    const v = k * 255; c[0] = c[1] = c[2] = v;
  }, false);
}
function haloTexture() {
  const t = makeTex(64, 64, (x, y, c) => {
    const dx = (x + 0.5) / 32 - 1, dy = (y + 0.5) / 32 - 1; const r = Math.sqrt(dx * dx + dy * dy);
    const a = Math.exp(-r * r * 5.5) * (1 - smooth(0.85, 1.0, r));
    c[0] = c[1] = c[2] = 255; c[3] = a * 255;
  }, false);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

// ═════════════════════ 幾何工具 ═════════════════════
// items: { geo, matrix?, color?: THREE.Color, fig?, baseH?: [y, h] }
function mergeGeos(items) {
  let nv = 0, ni = 0, hasUv = false, hasCol = false, hasFig = false;
  for (const it of items) {
    const g = it.geo; const n = g.attributes.position.count; nv += n; ni += g.index ? g.index.count : n;
    if (g.attributes.uv) hasUv = true;
    if (it.color || g.attributes.color) hasCol = true;
    if (it.fig !== undefined) hasFig = true;
  }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3);
  const uv = hasUv ? new Float32Array(nv * 2) : null, cl = hasCol ? new Float32Array(nv * 3) : null;
  const fig = hasFig ? new Float32Array(nv) : null, bh = hasFig ? new Float32Array(nv * 2) : null;
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let vo = 0, io = 0;
  for (const it of items) {
    const g = it.geo, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, C = g.attributes.color, m = it.matrix;
    if (m) nm.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      const o = (vo + i);
      v.fromBufferAttribute(P, i); if (m) v.applyMatrix4(m); pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
      if (N) { v.fromBufferAttribute(N, i); if (m) v.applyMatrix3(nm).normalize(); nor[o * 3] = v.x; nor[o * 3 + 1] = v.y; nor[o * 3 + 2] = v.z; }
      if (uv && U) { uv[o * 2] = U.getX(i); uv[o * 2 + 1] = U.getY(i); }
      if (cl) {
        if (it.color) { cl[o * 3] = it.color.r; cl[o * 3 + 1] = it.color.g; cl[o * 3 + 2] = it.color.b; }
        else if (C) { cl[o * 3] = C.getX(i); cl[o * 3 + 1] = C.getY(i); cl[o * 3 + 2] = C.getZ(i); }
        else { cl[o * 3] = cl[o * 3 + 1] = cl[o * 3 + 2] = 1; }
      }
      if (fig) { fig[o] = it.fig || 0; bh[o * 2] = it.baseH ? it.baseH[0] : 0; bh[o * 2 + 1] = it.baseH ? it.baseH[1] : 1; }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo;
    else for (let i = 0; i < P.count; i++) idx[io++] = i + vo;
    vo += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (cl) out.setAttribute('color', new THREE.BufferAttribute(cl, 3));
  if (fig) { out.setAttribute('aFig', new THREE.BufferAttribute(fig, 1)); out.setAttribute('aBaseH', new THREE.BufferAttribute(bh, 2)); }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

// 有褶皺的旋轉體。profile: [[r, y], ...]（照 y 由低到高的外表面順序，內襯則先往下）
function foldLathe(profile, seg, opt = {}) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const P = g.attributes.position; const folds = opt.folds || []; const sx = opt.sx || 1, sz = opt.sz || 1;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const phi = Math.atan2(x, z); const a = opt.amp ? opt.amp(y) : 0;
    let f = 1; for (const fo of folds) f += a * fo[1] * Math.sin(fo[0] * phi + fo[2]);
    P.setXYZ(i, x * f * sx, y, z * f * sz);
  }
  g.computeVertexNormals();
  // 接縫法線平均
  const np = profile.length, N = g.attributes.normal;
  for (let j = 0; j < np; j++) {
    const a = j, b = seg * np + j;
    const nx = N.getX(a) + N.getX(b), ny = N.getY(a) + N.getY(b), nz = N.getZ(a) + N.getZ(b);
    const l = Math.hypot(nx, ny, nz) || 1; N.setXYZ(a, nx / l, ny / l, nz / l); N.setXYZ(b, nx / l, ny / l, nz / l);
  }
  return g;
}
function capsule(r, len, from = 0) { const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len), 3, 8); g.translate(0, from - len / 2, 0); return g; }
function ellipsoid(rx, ry, rz, ws = 12, hs = 8) { const g = new THREE.SphereGeometry(1, ws, hs); g.scale(rx, ry, rz); return g; }
const _up = new THREE.Vector3(0, 1, 0);
function matBetween(a, b, out = new THREE.Matrix4()) {
  const d = new THREE.Vector3().subVectors(b, a); const len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(_up, d.clone().normalize());
  return out.compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, len, 1));
}
function ensureOutward(geo, center = new THREE.Vector3()) {
  const P = geo.attributes.position, N = geo.attributes.normal; let s = 0; const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).sub(center); n.fromBufferAttribute(N, i); s += v.dot(n); }
  if (s < 0) { const I = geo.index; for (let i = 0; i < I.count; i += 3) { const t = I.getX(i + 1); I.setX(i + 1, I.getX(i + 2)); I.setX(i + 2, t); } geo.computeVertexNormals(); }
  return geo;
}

// 連帽：正面開口（額頭上方封住成帽簷），底部開口繞頸
function hoodGeometry(rx, ry, rzF, rzB, thMax, wMax) {
  const rows = 16, cols = 28; const pos = [], uv = [], ind = [], edgeL = [], edgeR = [];
  const wOf = (th) => wMax * smooth(0.27 * Math.PI, 0.5 * Math.PI, th);
  for (let i = 0; i <= rows; i++) {
    const th = (i / rows) * thMax; const w = wOf(th);
    const p0 = 1.5 * Math.PI + w / 2, pl = TAU - w;
    for (let j = 0; j <= cols; j++) {
      const ph = p0 + (j / cols) * pl; const sp = Math.sin(ph);
      const x = -Math.cos(ph) * Math.sin(th) * rx, y = Math.cos(th) * ry, z = sp * Math.sin(th) * (sp < 0 ? rzF : rzB);
      pos.push(x, y, z); uv.push(j / cols, 1 - i / rows);
      if (j === 0) edgeL.push(new THREE.Vector3(x, y, z)); if (j === cols) edgeR.push(new THREE.Vector3(x, y, z));
    }
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const a = i * (cols + 1) + j, b = a + cols + 1;
    ind.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ind); g.computeVertexNormals(); ensureOutward(g);
  // 帽簷：開口邊緣的捲邊
  const start = edgeL.findIndex((p, i) => wOf((i / rows) * thMax) > 0.05);
  const pts = [];
  for (let i = edgeL.length - 1; i >= start; i--) pts.push(edgeL[i]);
  const top = edgeL[Math.max(0, start - 1)]; pts.push(top.clone());
  for (let i = start; i < edgeR.length; i++) pts.push(edgeR[i]);
  const brim = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p => p.multiplyScalar(1.01))), 48, 0.016, 6, false);
  return mergeGeos([{ geo: g }, { geo: brim }]);
}

// 淚滴火焰（底部偏亮白，頂端橘）
function flameGeometry(h, r) {
  const pts = []; const n = 10;
  for (let i = 0; i <= n; i++) { const t = i / n; const rr = r * Math.sin(Math.PI * Math.pow(t, 0.75)) * (1 - 0.35 * t); pts.push(new THREE.Vector2(Math.max(rr, 0.0005), t * h)); }
  const g = new THREE.LatheGeometry(pts, 10); g.translate(0, -h * 0.35, 0);
  const P = g.attributes.position; const c = new Float32Array(P.count * 3);
  const core = col('#fff3d6'), tip = col('#ff7a1e');
  for (let i = 0; i < P.count; i++) { const t = clamp((P.getY(i) + h * 0.35) / h, 0, 1); const k = smooth(0.1, 0.9, t); c[i * 3] = lerp(core.r, tip.r, k); c[i * 3 + 1] = lerp(core.g, tip.g, k); c[i * 3 + 2] = lerp(core.b, tip.b, k); }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// ═════════════════════ 骨架（Group 階層） ═════════════════════
const JK = ['py', 'pz', 'prx', 'pry', 'prz', 'tx', 'ty', 'tz', 'hx', 'hy', 'hz', 'lax', 'lay', 'laz', 'lex', 'lfy', 'rax', 'ray', 'raz', 'rex', 'rfy', 'lhx', 'lhz', 'lkx', 'rhx', 'rhz', 'rkx'];
const JI = Object.fromEntries(JK.map((k, i) => [k, i]));
const NJ = JK.length;
function jarr(o, base) { const a = new Float32Array(NJ); if (base) a.set(base); if (o) for (const k in o) if (k in JI) a[JI[k]] = o[k]; return a; }

function makeRig(d) {
  const g = (n) => { const o = new THREE.Group(); o.name = n; return o; };
  const root = g('root'), pelvis = g('pelvis'), torso = g('torso'), neck = g('neck'), head = g('head');
  root.add(pelvis); pelvis.position.y = d.hip;
  pelvis.add(torso); torso.position.y = 0.03; torso.rotation.order = 'YXZ';
  torso.add(neck); neck.position.y = d.torso; neck.rotation.order = 'YXZ';
  neck.add(head); head.position.y = d.neck; head.rotation.order = 'YXZ';
  const arm = (s) => {
    const sh = g(s + 'Sh'); sh.position.set(s === 'l' ? -d.shW : d.shW, d.torso - 0.045 * d.H / 1.6, 0); torso.add(sh);
    const up = g(s + 'Up'); sh.add(up); const fo = g(s + 'Fo'); fo.position.y = -d.upper; up.add(fo);
    const ha = g(s + 'Ha'); ha.position.y = -d.fore; fo.add(ha); return { sh, up, fo, ha };
  };
  const leg = (s) => {
    const th = g(s + 'Th'); th.position.set(s === 'l' ? -d.hipW : d.hipW, 0, 0); pelvis.add(th);
    const sn = g(s + 'Sn'); sn.position.y = -d.thigh; th.add(sn); const ft = g(s + 'Ft'); ft.position.y = -d.shin; sn.add(ft);
    return { th, sn, ft };
  };
  return { d, root, pelvis, torso, neck, head, l: arm('l'), r: arm('r'), ll: leg('l'), rl: leg('r') };
}
function applyJ(rig, a) {
  const d = rig.d;
  rig.pelvis.position.set(0, d.hip + a[0], a[1]); rig.pelvis.rotation.set(a[2], a[3], a[4]);
  rig.torso.rotation.set(a[5], a[6], a[7]);
  rig.neck.rotation.set(a[8] * 0.35, a[9] * 0.3, a[10] * 0.3); rig.head.rotation.set(a[8] * 0.65, a[9] * 0.7, a[10] * 0.7);
  rig.l.up.rotation.set(a[11], a[12], a[13]); rig.l.fo.rotation.set(a[14], a[15], 0);
  rig.r.up.rotation.set(a[16], a[17], a[18]); rig.r.fo.rotation.set(a[19], a[20], 0);
  rig.ll.th.rotation.set(a[21], 0, a[22]); rig.ll.sn.rotation.x = a[23];
  rig.rl.th.rotation.set(a[24], 0, a[25]); rig.rl.sn.rotation.x = a[26];
  // 腳掌保持水平（給簡化人影的腳）
  rig.ll.ft.rotation.x = -(a[2] + a[21] + a[23]); rig.rl.ft.rotation.x = -(a[2] + a[24] + a[26]);
}
// 坐姿腿部 IK：髖高 Hh（髖關節離腳下地面），回傳 [髖屈, 膝屈]
function sitLegs(Hh, T, S) {
  let beta = 0.12, th;
  const c = (Hh - S * Math.cos(beta)) / T;
  if (c > 1) { th = 0; beta = Math.acos(clamp((Hh - T) / S, -1, 1)); }
  else if (c < 0.05) { th = Math.acos(0.05); beta = Math.acos(clamp((Hh - T * 0.05) / S, -1, 1)); }
  else th = Math.acos(c);
  return [th, beta - th];
}

// ═════════════════════ 主工廠 ═════════════════════
export function createActors({ THREE: _T, scene, world, foxGLTF, rng, foxScale } = {}) {
  const R = typeof rng === 'function' ? rng : Math.random;
  const rr = (a, b) => a + (b - a) * R();
  const ri = (a, b) => Math.floor(rr(a, b + 1));
  const H = (x, z) => { try { const y = world && world.heightAt ? world.heightAt(x, z) : 0; return Number.isFinite(y) ? y : 0; } catch (e) { return 0; } };

  // 共用風
  const wind = { x: -0.7071, z: -0.7071, s: 0.5, speed: 2.5 };
  const windVel = new THREE.Vector3();
  let clock = 0;
  function gust(t) { return 0.72 + 0.2 * Math.sin(t * 0.83 + 1.3) * Math.sin(t * 0.31 + 0.4) + 0.08 * Math.sin(t * 2.7 + Math.sin(t * 0.9)); }
  function updateWindVel(t) { const g = wind.speed * gust(t); windVel.set(wind.x * g, 0, wind.z * g); }

  let lightLevel = 0.62;

  // ── 共用紋理與材質（只建一次）
  const scarfTex = scarfTexture();
  const woolBump = woolBumpTexture(); woolBump.repeat.set(5, 3);
  const haloTex = haloTexture();

  function backfaceDarken(mat, k = 0.42) {
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (sh, r) => {
      if (prev) prev(sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= gl_FrontFacing ? 1.0 : ' + k.toFixed(3) + ';');
    };
    return mat;
  }
  const woolMat = backfaceDarken(new THREE.MeshStandardMaterial({ color: col('#4f4a5d'), roughness: 0.93, metalness: 0, bumpMap: woolBump, bumpScale: 0.8, side: THREE.DoubleSide }));
  const skirtU = { uSway: { value: new THREE.Vector3() }, uSit: { value: 0 }, uKnee: { value: new THREE.Vector2() } };
  const skirtMat = backfaceDarken(new THREE.MeshStandardMaterial({ color: col('#4f4a5d'), roughness: 0.93, metalness: 0, bumpMap: woolBump, bumpScale: 0.8, side: THREE.DoubleSide }));
  {
    const prev = skirtMat.onBeforeCompile;
    skirtMat.onBeforeCompile = (sh, r) => {
      prev(sh, r);
      Object.assign(sh.uniforms, skirtU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uSway; uniform float uSit; uniform vec2 uKnee;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          float d = clamp(-position.y + 0.2, 0.0, 0.9);           // 腰下距離
          float w = clamp(d / 0.89, 0.0, 1.0); float w2 = w * w;
          vec2 dir = normalize(position.xz + vec2(1e-5));
          float front = max(0.0, -dir.y), back = max(0.0, dir.y);
          float side = dir.x;
          transformed.xz += uSway.xz * w2;
          transformed.y += uSway.y * w2;
          // 走路時前腳把下擺頂出去
          transformed.z -= (max(0.0, uKnee.x) * max(0.0, -side) + max(0.0, uKnee.y) * max(0.0, side)) * front * w * 0.9;
          // 坐下：前片沿大腿往前平鋪後從膝蓋垂下；側片與後片攤在椅面上（不穿過椅面或地面）
          if (uSit > 0.001) {
            float dt = min(max(d - 0.18, 0.0), 0.40);
            vec3 pT = transformed; pT.z -= dt * 1.05; pT.y += dt * 0.92;
            vec3 pS = transformed; float ex = max(0.0, -0.068 - pS.y);
            pS.y += ex; pS.xz += dir * ex * mix(0.5, 0.32, back);
            vec3 pSit = mix(pS, pT, smoothstep(0.3, 0.8, front));
            pSit.xz *= 1.0 + 0.1 * w;
            transformed = mix(transformed, pSit, uSit);
          }
        }`);
    };
    skirtMat.customProgramCacheKey = () => 'keeperSkirt';
  }
  const gloveMat = new THREE.MeshStandardMaterial({ color: col('#b0843f'), roughness: 0.95, bumpMap: woolBump, bumpScale: 0.6 });
  const legMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  const headMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const scarfMat = new THREE.MeshStandardMaterial({ map: scarfTex, roughness: 0.96, side: THREE.DoubleSide });
  const lanternMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: col('#fff2dc'), roughness: 0.08, metalness: 0, transparent: true, opacity: 0.3, emissive: col('#ffa04a'), emissiveIntensity: 0.8, depthWrite: false, side: THREE.DoubleSide });
  const flameMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: true });
  const matchFlameMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.0, 2.0, 2.0), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const haloMat = new THREE.SpriteMaterial({ map: haloTex, color: col('#ffb060'), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.35, 0.08), transparent: true, opacity: 1 });

  // ═════════════════════ 守燈婆婆 ═════════════════════
  const KD = { H: 1.58, hip: 0.80, thigh: 0.37, shin: 0.37, ankle: 0.06, torso: 0.46, neck: 0.055, headR: 0.095, shW: 0.17, hipW: 0.085, upper: 0.26, fore: 0.23 };
  const rig = makeRig(KD);
  const keeperObj = new THREE.Group(); keeperObj.name = 'keeper';
  keeperObj.add(rig.root);
  const meshes = []; // 給 drawCalls 統計
  const addMesh = (parent, geo, mat, name) => { const m = new THREE.Mesh(geo, mat); m.name = name; m.castShadow = true; m.receiveShadow = false; parent.add(m); meshes.push(m); return m; };

  // 上身：外套身體＋披肩（連續旋轉體）
  {
    const prof = [
      [0.128, 0.15], [0.133, -0.02], [0.142, -0.1], // 內側（藏在裙裡）往下
      [0.15, -0.095], [0.152, 0.05], [0.156, 0.18], [0.16, 0.26],     // 身體外側往上
      [0.225, 0.262], [0.252, 0.272], [0.256, 0.3], [0.248, 0.36], [0.232, 0.405], [0.19, 0.452], [0.13, 0.488], [0.085, 0.52], [0.072, 0.535],
    ];
    const g = foldLathe(prof, 40, { sz: 0.8, folds: [[9, 1, 0.3], [13, 0.55, 1.7], [5, 0.4, 2.2]], amp: (y) => (y > 0.24 ? smooth(0.42, 0.27, y) * 0.07 : 0.015) });
    addMesh(rig.torso, g, woolMat, 'mantle');
  }
  // 裙擺（骨盆下）：內襯往下 → 捲邊 → 外側往上
  {
    const prof = [
      [0.15, 0.16], [0.17, 0.0], [0.205, -0.25], [0.265, -0.52], [0.302, -0.655],
      [0.318, -0.688], [0.334, -0.684],
      [0.331, -0.64], [0.3, -0.5], [0.255, -0.3], [0.215, -0.12], [0.19, 0.0], [0.178, 0.1], [0.172, 0.2],
    ];
    const g = foldLathe(prof, 48, { sz: 0.86, folds: [[7, 1, 0.3], [11, 0.6, 1.7], [17, 0.3, 0.9], [3, 0.35, 2.0]], amp: (y) => smooth(0.15, -0.65, y) * 0.085 });
    addMesh(rig.pelvis, g, skirtMat, 'skirt');
  }
  // 頭（不寫實臉：帽簷陰影遮住上半張臉，只露下巴與白髮）
  const headC = new THREE.Vector3(0, 0.085, -0.005);
  {
    const hs = new THREE.SphereGeometry(KD.headR, 20, 14); hs.scale(0.92, 1.0, 0.98);
    const P = hs.attributes.position, N = hs.attributes.normal; const c = new Float32Array(P.count * 3);
    const skin = col('#d9b39a'), shadow = col('#141018'), mid = col('#5a4540');
    for (let i = 0; i < P.count; i++) {
      const ny = N.getY(i), front = -N.getZ(i);
      const chin = smooth(-0.2, -0.62, ny) * smooth(-0.25, 0.4, front);
      const k = clamp(chin, 0, 1);
      const base = mid.clone().lerp(skin, k); const dark = shadow.clone().lerp(base, k);
      const out = front > 0 ? dark : mid.clone().multiplyScalar(0.6);
      c[i * 3] = out.r; c[i * 3 + 1] = out.g; c[i * 3 + 2] = out.b;
    }
    hs.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const hair = col('#ebe9ee'), hairS = col('#8d8a92');
    const items = [{ geo: hs, matrix: new THREE.Matrix4().makeTranslation(headC.x, headC.y, headC.z) }];
    const tufts = [[-0.072, 0.095, -0.045, 0.03, 1], [0.072, 0.095, -0.045, 0.03, 1], [-0.08, 0.065, -0.02, 0.028, 0.9], [0.08, 0.065, -0.02, 0.028, 0.9], [-0.035, 0.145, -0.07, 0.03, 0.35], [0.04, 0.145, -0.07, 0.028, 0.35], [0, 0.15, -0.075, 0.027, 0.3]];
    for (const [x, y, z, r, lit] of tufts) {
      const t = ellipsoid(r * 0.7, r * 1.15, r * 0.8, 8, 6);
      items.push({ geo: t, matrix: new THREE.Matrix4().makeTranslation(x, y, z), color: hairS.clone().lerp(hair, lit) });
    }
    addMesh(rig.head, mergeGeos(items), headMat, 'head');
    const hood = hoodGeometry(0.128, 0.142, 0.178, 0.136, 0.8 * Math.PI, 1.35);
    hood.translate(headC.x, headC.y + 0.012, headC.z + 0.012);
    addMesh(rig.head, hood, woolMat, 'hood');
  }
  // 自己的圍巾（兩圈＋前面垂下的尾端）
  const keeperScarf = (() => {
    const pts = []; const y0 = KD.torso - 0.035, y1 = KD.torso + 0.035;
    for (let i = 0; i <= 40; i++) { const t = i / 40; const a = t * TAU * 2 + 0.6; const r = 0.094 - 0.008 * t + 0.004 * Math.sin(a * 3); pts.push(new THREE.Vector3(Math.sin(a) * r, lerp(y0, y1, t) + 0.006 * Math.sin(a * 2), -Math.cos(a) * r * 0.92)); }
    const wrap = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.027, 8, false);
    const tailPts = [new THREE.Vector3(-0.045, y0 + 0.01, -0.095), new THREE.Vector3(-0.06, y0 - 0.08, -0.175), new THREE.Vector3(-0.065, y0 - 0.2, -0.19), new THREE.Vector3(-0.06, y0 - 0.3, -0.18)];
    const tail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tailPts), 16, 0.028, 8, false);
    // 壓扁尾端成布條
    const P = tail.attributes.position; const c = new THREE.Vector3(-0.06, 0, -0.17);
    for (let i = 0; i < P.count; i++) P.setXYZ(i, c.x + (P.getX(i) - c.x) * 2.2, P.getY(i), c.z + (P.getZ(i) - c.z) * 0.35);
    tail.computeVertexNormals();
    return addMesh(rig.torso, mergeGeos([{ geo: wrap }, { geo: tail }]), scarfMat, 'keeperScarf');
  })();
  // 袖子與手套
  for (const s of ['l', 'r']) {
    const A = rig[s];
    addMesh(A.up, capsuleSleeve(0.058, 0.054, KD.upper), woolMat, s + 'Sleeve');
    const fprof = [[0.05, -KD.fore + 0.02], [0.055, -KD.fore + 0.012], [0.072, -KD.fore + 0.004], [0.08, -KD.fore + 0.012], [0.072, -KD.fore * 0.6], [0.06, -KD.fore * 0.25], [0.054, 0.02]];
    addMesh(A.fo, foldLathe(fprof, 14, { folds: [[5, 1, 0.5]], amp: (y) => smooth(0, -KD.fore, y) * 0.06 }), woolMat, s + 'Cuff');
    const m1 = ellipsoid(0.036, 0.05, 0.026, 10, 8); m1.translate(0, -0.045, 0);
    const th = ellipsoid(0.014, 0.024, 0.014, 6, 5); th.rotateZ(s === 'l' ? 0.6 : -0.6); th.translate(s === 'l' ? 0.03 : -0.03, -0.03, -0.012);
    const cuff = new THREE.CylinderGeometry(0.04, 0.042, 0.03, 10); cuff.translate(0, -0.008, 0);
    addMesh(A.ha, mergeGeos([{ geo: m1 }, { geo: th }, { geo: cuff }]), gloveMat, s + 'Glove');
  }
  function capsuleSleeve(r0, r1, len) {
    const g = new THREE.CylinderGeometry(r1, r0, len, 12, 3, true); g.translate(0, -len / 2, 0);
    const cap = new THREE.SphereGeometry(r0, 12, 6, 0, TAU, 0, Math.PI / 2);
    return mergeGeos([{ geo: g }, { geo: cap }]);
  }
  // 小腿＋小靴（靴底在腳踝下 ankle）
  for (const s of ['ll', 'rl']) {
    const L = rig[s]; const S = KD.shin;
    const st = new THREE.CylinderGeometry(0.041, 0.036, S - 0.06, 10); st.translate(0, -(S - 0.06) / 2, 0);
    const boot = new THREE.CylinderGeometry(0.047, 0.05, 0.13, 12); boot.translate(0, -S + 0.02, 0);
    const foot = ellipsoid(0.048, 0.04, 0.1, 12, 8); foot.translate(0, -S - 0.025, -0.045);
    const FP = foot.attributes.position; for (let i = 0; i < FP.count; i++) if (FP.getY(i) < -S - KD.ankle) FP.setY(i, -S - KD.ankle);
    foot.computeVertexNormals();
    const sole = new THREE.CylinderGeometry(0.05, 0.05, 0.012, 12); sole.scale(1, 1, 2.0); sole.translate(0, -S - KD.ankle + 0.006, -0.045);
    addMesh(L.sn, mergeGeos([{ geo: st, color: col('#3a3436') }, { geo: boot, color: col('#4b3123') }, { geo: foot, color: col('#4b3123') }, { geo: sole, color: col('#241812') }]), legMat, s + 'Boot');
  }
  // 手提燈（掛在左手；pivot 在握把，擺動有慣性）
  const lanternPivot = new THREE.Group(); lanternPivot.name = 'lanternPivot'; lanternPivot.position.set(0, -0.06, -0.005); rig.l.ha.add(lanternPivot);
  const FLAME_Y = -0.208;
  {
    const wood = col('#6b4226'), iron = col('#1f1d1d'), brass = col('#a2793a');
    const items = [];
    const grip = new THREE.CylinderGeometry(0.012, 0.012, 0.1, 8); grip.rotateZ(Math.PI / 2); items.push({ geo: grip, color: wood });
    for (const sx of [-1, 1]) { const w = new THREE.CylinderGeometry(0.003, 0.003, 1, 4); items.push({ geo: w, matrix: matBetween(new THREE.Vector3(sx * 0.048, 0, 0), new THREE.Vector3(sx * 0.05, -0.1, 0)), color: iron }); }
    const knob = new THREE.SphereGeometry(0.012, 8, 6); knob.translate(0, -0.075, 0); items.push({ geo: knob, color: brass });
    const cap = new THREE.ConeGeometry(0.068, 0.05, 14, 1, true); cap.translate(0, -0.105, 0); items.push({ geo: cap, color: iron });
    const ring = new THREE.CylinderGeometry(0.062, 0.062, 0.012, 14); ring.translate(0, -0.132, 0); items.push({ geo: ring, color: iron });
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; const p = new THREE.CylinderGeometry(0.0045, 0.0045, 0.13, 4); p.translate(Math.sin(a) * 0.057, -0.203, Math.cos(a) * 0.057); items.push({ geo: p, color: iron }); }
    const base = new THREE.CylinderGeometry(0.064, 0.058, 0.024, 14); base.translate(0, -0.28, 0); items.push({ geo: base, color: iron });
    const burner = new THREE.CylinderGeometry(0.017, 0.02, 0.025, 10); burner.translate(0, -0.255, 0); items.push({ geo: burner, color: brass });
    addMesh(lanternPivot, mergeGeos(items), lanternMat, 'lanternFrame');
  }
  const glassGeo = new THREE.CylinderGeometry(0.053, 0.053, 0.13, 16, 1, true); glassGeo.translate(0, -0.203, 0);
  const glass = addMesh(lanternPivot, glassGeo, glassMat, 'lanternGlass'); glass.castShadow = false; glass.renderOrder = 2;
  const flameGeo = flameGeometry(0.05, 0.014);
  const flame = addMesh(lanternPivot, flameGeo, flameMat, 'lanternFlame'); flame.position.y = FLAME_Y; flame.castShadow = false; flame.renderOrder = 3;
  const halo = new THREE.Sprite(haloMat); halo.position.y = FLAME_Y; halo.scale.setScalar(0.55); halo.renderOrder = 4; lanternPivot.add(halo); meshes.push(halo);

  // 火柴（右手）
  const matchGroup = new THREE.Group(); matchGroup.position.set(0, -0.07, -0.025); matchGroup.rotation.x = -0.9; rig.r.ha.add(matchGroup);
  {
    const stick = new THREE.BoxGeometry(0.004, 0.055, 0.004); stick.translate(0, 0.0275, 0);
    const headG = ellipsoid(0.0045, 0.007, 0.0045, 6, 4); headG.translate(0, 0.057, 0);
    addMesh(matchGroup, mergeGeos([{ geo: stick, color: col('#d9c08a') }, { geo: headG, color: col('#5c1712') }]), legMat, 'matchStick').castShadow = false;
  }
  const matchFlame = addMesh(matchGroup, flameGeo, matchFlameMat, 'matchFlame'); matchFlame.position.y = 0.068; matchFlame.scale.setScalar(0.7); matchFlame.castShadow = false;
  const ember = addMesh(matchGroup, new THREE.SphereGeometry(0.0055, 6, 4), emberMat, 'matchEmber'); ember.position.y = 0.057; ember.castShadow = false;
  matchGroup.visible = false; matchFlame.visible = false; ember.visible = false;

  // ── 婆婆狀態
  const K = {
    pose: 'idle', k: { idle: 1 }, w: { idle: 1 }, tPose: 0, lookTarget: null, lookSide: 1,
    phase: 0, stride: 1, speed: 0, mv: 0,
    sitH: 0.45, sitPlaced: false,
    lantern: 1, scarfOn: true, matchState: 'off', matchT: 0, emberT: 0,
    breathT: rr(1.0, 2.5), breathPhase: 0,
    hem: new THREE.Vector3(), hemV: new THREE.Vector3(),
    prevPos: new THREE.Vector3(), prevVel: new THREE.Vector3(), firstFrame: true,
    lp: { ux: 0, uz: 0, vx: 0, vz: 0 }, lPrev: new THREE.Vector3(), lPrevV: new THREE.Vector3(),
    dL: 0, dR: 0, updatedFlag: false, lastSpeed: 0,
  };
  const POSES = ['idle', 'walk', 'strike', 'light', 'sit', 'look', 'raise', 'receive', 'pray'];
  for (const p of POSES) { if (!(p in K.w)) K.w[p] = 0; if (!(p in K.k)) K.k[p] = 1; }

  const BASE = jarr({ tx: -0.17, hx: 0.08, lax: 0.2, laz: -0.1, lex: 0.5, rax: 0.06, raz: 0.1, rex: 0.28, lhx: 0.02, rhx: 0.02, lkx: -0.04, rkx: -0.04, lhz: -0.02, rhz: 0.02 });
  const tmpA = new Float32Array(NJ), acc = new Float32Array(NJ);
  function poseArray(name, k, tau, out) {
    out.set(BASE);
    const S = (key, v) => { out[JI[key]] = v; };
    const A = (key, v) => { out[JI[key]] += v; };
    const br = Math.sin(K.breathPhase);
    A('tx', 0.012 * br); A('lax', 0.008 * br); A('rax', 0.008 * br); A('hx', -0.008 * br);
    switch (name) {
      case 'idle': case 'walk': break;
      case 'strike': {
        const sw = smooth(0.0, 0.22, tau) * (1 - smooth(0.32, 0.6, tau));
        S('tx', -0.3 * k - 0.05); S('hx', -0.2 * k);
        S('lax', lerp(0.2, 0.95, k)); S('laz', lerp(-0.1, 0.32, k)); S('lex', lerp(0.5, 1.4, k));
        S('rax', lerp(0.06, 0.85, k) - 0.25 * sw); S('raz', lerp(0.1, -0.28, k) + 0.55 * sw); S('rex', lerp(0.28, 1.5, k) - 0.55 * sw);
        S('lkx', -0.08); S('rkx', -0.08); S('lhx', 0.06); S('rhx', 0.06);
        break;
      }
      case 'light': {
        const push = 0.1 * smooth(0.5, 1.6, tau);
        S('tx', -0.17 - 0.48 * k); S('pz', 0.06 * k); S('hx', 0.08 + 0.36 * k);
        S('lhx', 0.32 * k); S('rhx', 0.32 * k); S('lkx', -0.34 * k); S('rkx', -0.34 * k);
        S('rax', lerp(0.06, 1.62 + push, k)); S('raz', lerp(0.1, -0.1, k)); S('rex', lerp(0.28, 0.22, k));
        S('lax', lerp(0.2, 1.4 + push, k)); S('laz', lerp(-0.1, 0.38, k)); S('lex', lerp(0.5, 0.8, k));
        break;
      }
      case 'sit': {
        const Hh = K.sitH + 0.075;
        const [th, kn] = sitLegs(Hh, KD.thigh, KD.shin + KD.ankle);
        S('lhx', th); S('rhx', th); S('lkx', kn); S('rkx', kn); S('lhz', -0.06); S('rhz', 0.06);
        S('tx', -0.1); S('hx', -0.02 + 0.03 * Math.sin(clock * 0.21));
        S('lax', 0.82); S('laz', 0.12); S('lex', 1.38);
        S('rax', 0.62); S('raz', -0.12); S('rex', 0.95);
        break;
      }
      case 'look': {
        let yaw = K.lookSide * 1.7;
        if (K.lookTarget) {
          keeperObj.getWorldQuaternion(_q1); _v1.set(0, 0, -1).applyQuaternion(_q1);
          keeperObj.getWorldPosition(_v2); _v3.copy(K.lookTarget).sub(_v2);
          const a0 = Math.atan2(-_v1.x, -_v1.z), a1 = Math.atan2(-_v3.x, -_v3.z);
          let d = a1 - a0; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; yaw = clamp(d, -2.1, 2.1);
        }
        const kk = Math.abs(k);
        S('ty', 0.36 * yaw * kk); S('hy', 0.64 * yaw * kk); A('hx', 0.05 * kk); S('pry', 0.08 * yaw * kk);
        A('lax', 0.12 * kk);
        break;
      }
      case 'raise': {
        S('tx', lerp(-0.17, -0.06, k)); S('hx', 0.08 + 0.22 * k);
        S('lax', lerp(0.2, 2.35, k)); S('laz', lerp(-0.1, -0.2, k)); S('lex', lerp(0.5, 0.22, k));
        break;
      }
      case 'receive': {
        const wob = 0.03 * Math.sin(tau * 2.2);
        S('tx', -0.17 - 0.38 * k); S('hx', 0.08 + 0.12 * k); S('pz', 0.04 * k);
        S('lhx', 0.25 * k); S('rhx', 0.25 * k); S('lkx', -0.3 * k); S('rkx', -0.3 * k);
        S('rax', lerp(0.06, 1.0, k) + wob); S('raz', lerp(0.1, -0.15, k)); S('rex', lerp(0.28, 0.35, k));
        S('lax', lerp(0.2, 0.85, k)); S('laz', lerp(-0.1, 0.18, k)); S('lex', lerp(0.5, 0.55, k));
        break;
      }
      case 'pray': {
        S('tx', -0.17 - 0.08 * k); S('hx', 0.08 - 0.42 * k);
        S('lax', lerp(0.2, 0.52, k)); S('laz', lerp(-0.1, 0.5, k)); S('lay', -0.35 * k); S('lex', lerp(0.5, 1.75, k)); S('lfy', 0.3 * k);
        S('rax', lerp(0.06, 0.52, k)); S('raz', lerp(0.1, -0.5, k)); S('ray', 0.35 * k); S('rex', lerp(0.28, 1.75, k)); S('rfy', -0.3 * k);
        break;
      }
    }
    return out;
  }

  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
  const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _e1 = new THREE.Euler();
  const _m1 = new THREE.Matrix4();

  function legDrop(a, hxI, hzI, kxI) {
    const h = a[2] + a[hxI];
    return Math.cos(a[hzI]) * (KD.thigh * Math.cos(h) + (KD.shin + KD.ankle) * Math.cos(h + a[kxI]));
  }

  function keeperUpdate(dt, speed = 0) {
    K.updatedFlag = true;
    dt = clamp(dt || 0, 0, 0.1);
    speed = Math.max(0, speed || 0); K.lastSpeed = speed;
    K.tPose += dt;
    K.breathPhase += dt * TAU / 3.4;
    // 姿勢權重平滑過渡
    let sum = 0;
    for (const p of POSES) { const target = p === K.pose ? 1 : 0; K.w[p] += (target - K.w[p]) * damp(p === 'sit' ? 3.2 : 5.0, dt); if (K.w[p] < 1e-4) K.w[p] = 0; sum += K.w[p]; }
    acc.fill(0);
    for (const p of POSES) {
      const w = K.w[p]; if (!w) continue;
      poseArray(p, K.k[p], p === K.pose ? K.tPose : 10, tmpA);
      for (let i = 0; i < NJ; i++) acc[i] += tmpA[i] * w / sum;
    }
    const sitW = K.w.sit;
    // 移動層（任何姿勢都會走，坐著除外）
    const targetMv = clamp(speed / 0.6, 0, 1.25) * (1 - sitW);
    K.mv += (targetMv - K.mv) * damp(6, dt);
    const mv = K.mv;
    const stride = clamp(0.22 + 0.32 * speed, 0.22, 0.55) * K.stride;
    const A = Math.asin(clamp(stride / (2 * 0.8), 0, 0.6));
    const prevPhase = K.phase;
    if (speed > 0.01) K.phase += dt * TAU * speed / (2 * stride);
    const ph = K.phase;
    const sL = Math.sin(ph), cL = Math.cos(ph);
    const lh = A * sL, rh = -A * sL;
    const lk = -(0.06 + 0.62 * Math.pow(Math.max(0, cL), 1.5) * (A / 0.3));
    const rk = -(0.06 + 0.62 * Math.pow(Math.max(0, -cL), 1.5) * (A / 0.3));
    acc[JI.lhx] += lh * mv; acc[JI.rhx] += rh * mv; acc[JI.lkx] += lk * mv; acc[JI.rkx] += rk * mv;
    acc[JI.pry] += 0.07 * sL * mv; acc[JI.prz] += 0.025 * cL * mv; acc[JI.tx] -= 0.05 * mv; acc[JI.ty] -= 0.06 * sL * mv;
    acc[JI.rax] += 0.22 * sL * mv; acc[JI.rex] += 0.08 * mv; acc[JI.lax] -= 0.05 * sL * mv;
    // 腳落地事件（左 φ≡π/2，右 φ≡3π/2）
    if (speed > 0.01) {
      const crossed = (target) => { const a = Math.floor((prevPhase - target) / TAU), b = Math.floor((ph - target) / TAU); return b > a; };
      if (crossed(Math.PI / 2)) step(-1);
      if (crossed(Math.PI * 1.5)) step(1);
    }
    // 坡地：雙腳各自貼地
    keeperObj.updateMatrixWorld(true);
    const oy = keeperObj.getWorldPosition(_v1).y;
    rig.ll.ft.getWorldPosition(_v2); const gL = H(_v2.x, _v2.z) - oy;
    rig.rl.ft.getWorldPosition(_v3); const gR = H(_v3.x, _v3.z) - oy;
    const okL = Number.isFinite(gL) && Math.abs(gL) < 0.6, okR = Number.isFinite(gR) && Math.abs(gR) < 0.6;
    K.dL += ((okL ? gL : 0) - K.dL) * damp(14, dt); K.dR += ((okR ? gR : 0) - K.dR) * damp(14, dt);
    const gMin = Math.min(K.dL, K.dR);
    const LL = KD.thigh + KD.shin + KD.ankle;
    for (const [d, hI, kI] of [[K.dL - gMin, JI.lhx, JI.lkx], [K.dR - gMin, JI.rhx, JI.rkx]]) {
      if (d > 0.002) { const kap = 2 * Math.acos(clamp(1 - d / LL, 0.3, 1)) * (1 - sitW); acc[hI] += kap / 2; acc[kI] -= kap; }
    }
    const dropL = legDrop(acc, JI.lhx, JI.lhz, JI.lkx), dropR = legDrop(acc, JI.rhx, JI.rhz, JI.rkx);
    const pyStand = Math.max(dropL, dropR) - KD.hip + gMin * (1 - sitW) + acc[JI.py] * 0;
    const pySit = K.sitH + 0.075 - KD.hip;
    acc[JI.py] = lerp(pyStand, pySit, smooth(0, 1, sitW));
    applyJ(rig, acc);

    // 斗篷下擺：彈簧（慣性＋風＋步伐）
    keeperObj.getWorldPosition(_v1);
    if (K.firstFrame) { K.prevPos.copy(_v1); K.firstFrame = false; }
    const inv = dt > 0 ? 1 / dt : 0;
    _v2.subVectors(_v1, K.prevPos).multiplyScalar(inv); K.prevPos.copy(_v1);
    if (_v2.lengthSq() > 100) _v2.set(0, 0, 0); // 瞬移
    rig.pelvis.getWorldQuaternion(_q1); _q2.copy(_q1).invert();
    _v3.copy(_v2).multiplyScalar(-0.07).add(_v4.copy(windVel).multiplyScalar(0.012));
    _v3.applyQuaternion(_q2); _v3.y = 0;
    _v3.x += 0.012 * Math.sin(ph) * mv; _v3.z += 0.01 * Math.sin(clock * 1.3) * 0.3;
    const hem = K.hem, hv = K.hemV;
    hv.x += ((_v3.x - hem.x) * 38 - hv.x * 5.5) * dt; hv.z += ((_v3.z - hem.z) * 38 - hv.z * 5.5) * dt;
    hem.x += hv.x * dt; hem.z += hv.z * dt; hem.x = clamp(hem.x, -0.12, 0.12); hem.z = clamp(hem.z, -0.12, 0.12);
    skirtU.uSway.value.set(hem.x, -Math.abs(hem.x) * 0.15, hem.z);
    skirtU.uSit.value = smooth(0.05, 1, sitW);
    skirtU.uKnee.value.set(Math.max(0, Math.sin(acc[JI.lhx])) * 0.25 * (1 - sitW), Math.max(0, Math.sin(acc[JI.rhx])) * 0.25 * (1 - sitW));

    keeperObj.updateMatrixWorld(true);
    // 手提燈：擺錘（握把加速度造成慣性，風輕推）
    lanternPivot.getWorldPosition(_v1);
    if (K.lPrev.lengthSq() === 0) K.lPrev.copy(_v1);
    _v2.subVectors(_v1, K.lPrev).multiplyScalar(inv); K.lPrev.copy(_v1);
    if (_v2.lengthSq() > 100) _v2.set(0, 0, 0);
    _v3.subVectors(_v2, K.lPrevV).multiplyScalar(inv); K.lPrevV.copy(_v2);
    if (_v3.lengthSq() > 400) _v3.setLength(20);
    const Lp = 0.2, g = 9.8, lp = K.lp; const n = 4, h = dt / n;
    for (let i = 0; i < n; i++) {
      lp.vx += (-(g / Lp) * lp.ux - 2.2 * lp.vx - _v3.x / Lp + windVel.x * 0.18) * h;
      lp.vz += (-(g / Lp) * lp.uz - 2.2 * lp.vz - _v3.z / Lp + windVel.z * 0.18) * h;
      lp.ux = clamp(lp.ux + lp.vx * h, -0.7, 0.7); lp.uz = clamp(lp.uz + lp.vz * h, -0.7, 0.7);
    }
    keeperObj.getWorldQuaternion(_q1); _e1.setFromQuaternion(_q1, 'YXZ');
    const bodyYaw = _e1.y;
    const swing = _q2.setFromEuler(_e1.set(Math.asin(-lp.uz), 0, Math.asin(lp.ux), 'XYZ'));
    const qy = _q3.setFromAxisAngle(_up, bodyYaw);
    lanternPivot.parent.getWorldQuaternion(_q1);
    lanternPivot.quaternion.copy(_q1.invert()).multiply(swing).multiply(qy);
    lanternPivot.updateMatrixWorld(true);
    // 火苗
    const L = K.lantern;
    const fl = 0.85 + 0.1 * Math.sin(clock * 17.3) * Math.sin(clock * 5.1) + 0.06 * Math.sin(clock * 31 + Math.sin(clock * 3));
    flame.visible = L > 0.01; halo.visible = L > 0.01;
    flame.scale.set(0.9 + 0.12 * L, (0.6 + 0.5 * L) * fl, 0.9 + 0.12 * L);
    flame.rotation.set(-lp.uz * 0.8 + windVel.z * 0.02, 0, lp.ux * 0.8 - windVel.x * 0.02);
    flameMat.color.setScalar(clamp(2.4 * L * fl, 0, 3));
    glassMat.emissiveIntensity = clamp(1.6 * L * fl, 0, 3);
    haloMat.opacity = 0.42 * L * fl; halo.scale.setScalar(0.38 + 0.22 * L);
    // 火柴
    updateMatch(dt);
    // 呼吸白霧（3–4 秒一次，每次略不同）
    K.breathT -= dt;
    if (K.breathT <= 0) {
      K.breathT = rr(3.0, 4.0) * (speed > 0.3 ? 0.85 : 1);
      rig.head.updateWorldMatrix(true, false);
      _v1.set(0, 0.035, -0.115).applyMatrix4(rig.head.matrixWorld);
      _v2.set(0, -0.3, -1).transformDirection(rig.head.matrixWorld);
      puff(_v1, 'breath', _v2);
    }
  }
  function step(side) {
    K.stride = 1 + (R() - 0.5) * 0.16;
    if (typeof keeper.onStep === 'function') {
      const f = side < 0 ? rig.ll.ft : rig.rl.ft; f.getWorldPosition(_v4); _v4.y = H(_v4.x, _v4.z);
      try { keeper.onStep(side, _v4.clone()); } catch (e) { /* game 的回呼錯誤不影響動畫 */ }
    }
  }
  function updateMatch(dt) {
    K.matchT += dt;
    const st = K.matchState;
    matchGroup.visible = st !== 'off' || K.w.strike > 0.3 || K.w.light > 0.3;
    matchFlame.visible = st === 'lit';
    if (st === 'lit') {
      const f = 0.8 + 0.2 * Math.sin(K.matchT * 23) * Math.sin(K.matchT * 7.7) + 0.15 * smooth(0, 0.15, K.matchT) * (1 - smooth(0.15, 0.4, K.matchT));
      matchFlame.scale.set(0.6, 0.75 * f, 0.6);
      matchFlameMat.color.setScalar(clamp(2.2 * f, 0, 3));
      // 火苗朝上、被風吹斜
      matchGroup.updateWorldMatrix(true, false); matchGroup.getWorldQuaternion(_q1);
      _q2.setFromEuler(_e1.set(windVel.z * 0.06, 0, -windVel.x * 0.06));
      matchFlame.quaternion.copy(_q1.invert()).multiply(_q2);
    }
    K.emberT = Math.max(0, K.emberT - dt);
    ember.visible = st === 'blown' && K.emberT > 0;
    emberMat.opacity = smooth(0, 1.5, K.emberT);
  }

  const keeper = {
    object: keeperObj,
    onStep: null,
    get sitHeight() { return K.sitH; },
    set sitHeight(v) { K.sitH = clamp(+v || 0.45, 0.2, 0.8); },
    setPose(name, k = 1) {
      if (!POSES.includes(name)) return;
      if (name !== K.pose) { K.pose = name; K.tPose = 0; }
      K.k[name] = Number.isFinite(k) ? k : 1;
      if (name === 'look') K.lookSide = (k < 0 ? -1 : 1);
    },
    update: keeperUpdate,
    setLantern(k) { K.lantern = clamp(+k || 0, 0, 1); },
    lanternWorldPos(out = new THREE.Vector3()) { lanternPivot.updateWorldMatrix(true, false); return out.set(0, FLAME_Y, 0).applyMatrix4(lanternPivot.matrixWorld); },
    handWorldPos(out = new THREE.Vector3()) { rig.r.ha.updateWorldMatrix(true, false); return out.set(0, -0.05, -0.01).applyMatrix4(rig.r.ha.matrixWorld); },
    matchWorldPos(out = new THREE.Vector3()) { matchGroup.updateWorldMatrix(true, false); return out.set(0, 0.068, 0).applyMatrix4(matchGroup.matrixWorld); },
    neckWorldPos(out = new THREE.Vector3()) { rig.torso.updateWorldMatrix(true, false); return out.set(0, KD.torso, -0.06).applyMatrix4(rig.torso.matrixWorld); },
    setScarf(on) { K.scarfOn = !!on; keeperScarf.visible = K.scarfOn; },
    match(state) {
      if (!['off', 'lit', 'blown'].includes(state) || state === K.matchState) return;
      const prev = K.matchState; K.matchState = state; K.matchT = 0;
      const p = keeper.matchWorldPos(new THREE.Vector3());
      if (state === 'lit') puff(p, 'spark', _v1.set(0, 0.3, 0));
      if (state === 'blown' && prev === 'lit') { K.emberT = 1.5; puff(p, 'smoke'); }
    },
    lookAt(p) { K.lookTarget = p ? (K.lookTarget || new THREE.Vector3()).copy(p) : null; },
    sitAt(seat, yaw) {
      const pos = seat && seat.isObject3D ? seat.getWorldPosition(new THREE.Vector3()) : seat;
      if (!pos) return;
      if (yaw === undefined) yaw = (seat.userData && Number.isFinite(seat.userData.yaw)) ? seat.userData.yaw : keeperObj.rotation.y;
      keeperObj.rotation.set(0, yaw, 0);
      // 腳大約在臀部前方 0.4 m
      const fx = pos.x - Math.sin(yaw) * 0.4, fz = pos.z - Math.cos(yaw) * 0.4;
      const gy = H(fx, fz);
      keeperObj.position.set(pos.x, gy, pos.z);
      K.sitH = clamp(pos.y - gy, 0.2, 0.8); K.sitPlaced = true;
      keeperObj.updateMatrixWorld(true);
    },
  };
  keeperObj.userData.actor = keeper;

  // ═════════════════════ 粒子池 ═════════════════════
  const ptsVS = `
    attribute vec4 aColor; attribute float aSize;
    uniform float uScale;
    varying vec4 vColor;
    #include <fog_pars_vertex>
    void main() {
      vColor = aColor;
      vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = clamp(aSize * uScale / max(0.05, -mvPosition.z), 0.0, 160.0);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const ptsFS = `
    varying vec4 vColor;
    #include <fog_pars_fragment>
    void main() {
      vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
      if (r2 > 1.0) discard;
      float a = vColor.a * mix(exp(-r2 * 3.2), 1.0 - r2 * r2, 0.35);
      if (a < 0.003) discard;
      #ifdef ADDITIVE
        float ff = 0.0;
        #ifdef USE_FOG
          #ifdef FOG_EXP2
            ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
          #else
            ff = smoothstep(fogNear, fogFar, vFogDepth);
          #endif
        #endif
        gl_FragColor = vec4(vColor.rgb, a * (1.0 - ff));
      #else
        gl_FragColor = vec4(vColor.rgb, a);
        #include <fog_fragment>
      #endif
    }`;
  const _bufSize = new THREE.Vector2();
  class PointPool {
    constructor(N, additive) {
      this.N = N; this.cur = 0;
      this.pos = new Float32Array(N * 3); this.colA = new Float32Array(N * 4); this.size = new Float32Array(N);
      this.vel = new Float32Array(N * 3); this.age = new Float32Array(N); this.life = new Float32Array(N).fill(0); this.delay = new Float32Array(N);
      this.drag = new Float32Array(N); this.grav = new Float32Array(N); this.windK = new Float32Array(N);
      this.s0 = new Float32Array(N); this.s1 = new Float32Array(N); this.a0 = new Float32Array(N); this.rgb = new Float32Array(N * 3);
      this.land = new Float32Array(N); this.landLife = new Float32Array(N); this.lit = new Uint8Array(N);
      const g = new THREE.BufferGeometry();
      this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
      this.aCol = new THREE.BufferAttribute(this.colA, 4).setUsage(THREE.DynamicDrawUsage);
      this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', this.aPos); g.setAttribute('aColor', this.aCol); g.setAttribute('aSize', this.aSize);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
      this.mat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 500 } }]),
        vertexShader: ptsVS, fragmentShader: ptsFS, transparent: true, depthWrite: false, fog: true,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, defines: additive ? { ADDITIVE: '' } : {},
      });
      this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
      this.points.name = additive ? 'fxSparks' : 'fxPuffs';
      const mat = this.mat;
      this.points.onBeforeRender = (renderer, sc, camera) => {
        renderer.getDrawingBufferSize(_bufSize);
        mat.uniforms.uScale.value = _bufSize.y * 0.5 * (camera.projectionMatrix.elements[5] || 1);
      };
      this.active = 0;
    }
    spawn(p) {
      // 找空位（環狀），滿了就覆蓋最舊的
      let i = this.cur, tries = 0;
      while (this.life[i] > 0 && tries < this.N) { i = (i + 1) % this.N; tries++; }
      this.cur = (i + 1) % this.N;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.vel[i * 3] = p.vx; this.vel[i * 3 + 1] = p.vy; this.vel[i * 3 + 2] = p.vz;
      this.age[i] = 0; this.life[i] = p.life; this.delay[i] = p.delay || 0;
      this.drag[i] = p.drag; this.grav[i] = p.grav; this.windK[i] = p.windK || 0;
      this.s0[i] = p.s0; this.s1[i] = p.s1 !== undefined ? p.s1 : p.s0; this.a0[i] = p.a0;
      this.rgb[i * 3] = p.r; this.rgb[i * 3 + 1] = p.g; this.rgb[i * 3 + 2] = p.b;
      this.land[i] = 0; this.landLife[i] = p.landLife !== undefined ? p.landLife : 0.4; this.lit[i] = p.lit ? 1 : 0;
      this.active++;
    }
    update(dt) {
      let n = 0; const N = this.N;
      for (let i = 0; i < N; i++) {
        if (this.life[i] <= 0) { this.size[i] = 0; this.colA[i * 4 + 3] = 0; continue; }
        n++;
        if (this.delay[i] > 0) { this.delay[i] -= dt; this.size[i] = 0; this.colA[i * 4 + 3] = 0; continue; }
        this.age[i] += dt; this.life[i] -= dt;
        const i3 = i * 3;
        if (!this.land[i]) {
          const dr = this.drag[i], wk = this.windK[i];
          this.vel[i3] += (windVel.x * wk - this.vel[i3]) * dr * dt;
          this.vel[i3 + 2] += (windVel.z * wk - this.vel[i3 + 2]) * dr * dt;
          this.vel[i3 + 1] += this.grav[i] * dt - this.vel[i3 + 1] * dr * dt;
          this.pos[i3] += this.vel[i3] * dt; this.pos[i3 + 1] += this.vel[i3 + 1] * dt; this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
          const gy = H(this.pos[i3], this.pos[i3 + 2]);
          const sz = this.s0[i] * 0.35;
          if (this.pos[i3 + 1] < gy + sz) {
            this.pos[i3 + 1] = gy + sz;
            if (this.vel[i3 + 1] < 0) { // 落地停住
              this.land[i] = 1; this.vel[i3] = this.vel[i3 + 1] = this.vel[i3 + 2] = 0;
              this.life[i] = Math.min(this.life[i], this.landLife[i]); this.age[i] = Math.max(this.age[i], 0);
            }
          }
        }
        const T = this.age[i] + this.life[i];
        const u = clamp(this.age[i] / Math.max(1e-3, T), 0, 1);
        const fade = smooth(0, 0.08, this.age[i]) * smooth(0, Math.min(0.5, T * 0.4), this.life[i]);
        this.size[i] = lerp(this.s0[i], this.s1[i], 1 - (1 - u) * (1 - u));
        const br = this.lit[i] ? 1 : lightLevel;
        this.colA[i * 4] = this.rgb[i3] * br; this.colA[i * 4 + 1] = this.rgb[i3 + 1] * br; this.colA[i * 4 + 2] = this.rgb[i3 + 2] * br;
        this.colA[i * 4 + 3] = this.a0[i] * fade;
        if (this.life[i] <= 0) { this.life[i] = 0; this.size[i] = 0; this.colA[i * 4 + 3] = 0; }
      }
      this.active = n;
      this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
      this.points.visible = n > 0;
    }
  }
  const puffs = new PointPool(700, false);
  const sparks = new PointPool(160, true);
  scene.add(puffs.points); scene.add(sparks.points);

  // 雪塊（InstancedMesh）
  const CH = 72;
  const chunkGeo = new THREE.IcosahedronGeometry(1, 0);
  const chunkMat = new THREE.MeshStandardMaterial({ color: col('#eef3fb'), roughness: 0.88, metalness: 0, flatShading: true });
  const chunks = new THREE.InstancedMesh(chunkGeo, chunkMat, CH); chunks.name = 'fxChunks';
  chunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage); chunks.frustumCulled = false; chunks.castShadow = false; chunks.receiveShadow = true;
  const ch = Array.from({ length: CH }, () => ({ life: 0, age: 0, delay: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(), land: false }));
  let chCur = 0;
  const zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < CH; i++) chunks.setMatrixAt(i, zeroM);
  scene.add(chunks);
  function spawnChunk(p, v, s, life, delay = 0) {
    let i = chCur, t = 0; while (ch[i].life > 0 && t < CH) { i = (i + 1) % CH; t++; } chCur = (i + 1) % CH;
    const c = ch[i]; c.p.copy(p); c.v.copy(v); c.s.copy(s); c.life = life; c.age = 0; c.delay = delay; c.land = false;
    c.q.setFromEuler(_e1.set(rr(0, TAU), rr(0, TAU), rr(0, TAU))); c.w.set(rr(-8, 8), rr(-8, 8), rr(-8, 8));
  }
  const _sc = new THREE.Vector3(), _dq = new THREE.Quaternion();
  function updateChunks(dt) {
    let any = false;
    for (let i = 0; i < CH; i++) {
      const c = ch[i];
      if (c.life <= 0) continue;
      if (c.delay > 0) { c.delay -= dt; chunks.setMatrixAt(i, zeroM); any = true; continue; }
      any = true; c.age += dt; c.life -= dt;
      if (!c.land) {
        c.v.y -= 9.8 * dt; c.v.multiplyScalar(1 - 0.25 * dt);
        c.p.addScaledVector(c.v, dt);
        _dq.setFromEuler(_e1.set(c.w.x * dt, c.w.y * dt, c.w.z * dt)); c.q.multiply(_dq);
        const gy = H(c.p.x, c.p.z); const r = c.s.y * 0.8;
        if (c.p.y < gy + r) {
          c.p.y = gy + r;
          if (c.v.y < -1.2 && c.age < 1.0) { c.v.y *= -0.18; c.v.x *= 0.4; c.v.z *= 0.4; c.w.multiplyScalar(0.3); }
          else { c.land = true; c.v.set(0, 0, 0); c.p.y = gy + r * 0.55; }
        }
      }
      const shrink = smooth(0, 0.6, c.life);
      if (c.life <= 0) { chunks.setMatrixAt(i, zeroM); continue; }
      _sc.copy(c.s).multiplyScalar(shrink);
      _m1.compose(c.p, c.q, _sc); chunks.setMatrixAt(i, _m1);
    }
    chunks.instanceMatrix.needsUpdate = true;
    chunks.visible = any;
  }

  const snowC = [0.93, 0.95, 1.0];
  function puff(pos, kind = 'breath', dir) {
    if (!pos) return;
    const px = pos.x, py = pos.y, pz = pos.z;
    const D = new THREE.Vector3();
    const jit = () => (R() - 0.5) * 2;
    switch (kind) {
      case 'breath': {
        D.copy(dir && dir.lengthSq() > 1e-6 ? dir : _v4.set(0, -0.2, -1)).normalize();
        const n = ri(9, 15); const sp = rr(0.28, 0.5); const spread = rr(0.06, 0.12);
        for (let i = 0; i < n; i++) puffs.spawn({
          x: px + jit() * 0.015, y: py + jit() * 0.012, z: pz + jit() * 0.015,
          vx: D.x * sp * rr(0.7, 1.2) + jit() * spread, vy: D.y * sp + rr(0.0, 0.06), vz: D.z * sp * rr(0.7, 1.2) + jit() * spread,
          life: rr(1.3, 2.2), delay: i * rr(0.01, 0.03), drag: 1.7, grav: 0.06, windK: 0.55,
          s0: rr(0.025, 0.045), s1: rr(0.16, 0.3), a0: rr(0.13, 0.22), r: 0.92, g: 0.94, b: 0.98, landLife: 0.3,
        });
        break;
      }
      case 'smoke': {
        const n = ri(6, 10);
        for (let i = 0; i < n; i++) puffs.spawn({ x: px, y: py, z: pz, vx: jit() * 0.05, vy: rr(0.15, 0.35), vz: jit() * 0.05, life: rr(1.0, 1.8), delay: i * 0.05, drag: 1.4, grav: 0.12, windK: 0.6, s0: 0.012, s1: rr(0.08, 0.14), a0: rr(0.1, 0.18), r: 0.6, g: 0.6, b: 0.63 });
        break;
      }
      case 'snow': {
        D.set(dir ? dir.x : 0, 0, dir ? dir.z : 1); if (D.lengthSq() < 1e-6) D.set(0, 0, 1); D.normalize();
        const n = Math.round(34 * rr(0.7, 1.3)); const power = rr(0.85, 1.2);
        for (let i = 0; i < n; i++) {
          const a = jit() * 0.55; const c = Math.cos(a), s = Math.sin(a);
          const dx = D.x * c - D.z * s, dz = D.x * s + D.z * c; const h = rr(0.6, 2.1) * power;
          puffs.spawn({
            x: px + jit() * 0.08, y: py + rr(0, 0.05), z: pz + jit() * 0.08,
            vx: dx * h, vy: rr(1.4, 3.0) * power, vz: dz * h,
            life: rr(1.6, 2.6), delay: R() * 0.06, drag: rr(0.6, 1.4), grav: -7.5, windK: 0.4,
            s0: rr(0.02, 0.065), s1: rr(0.03, 0.09), a0: rr(0.6, 0.95), r: snowC[0], g: snowC[1], b: snowC[2], landLife: rr(0.8, 1.8),
          });
        }
        // 粉雪雲
        for (let i = 0; i < Math.round(8 * rr(0.7, 1.3)); i++) puffs.spawn({ x: px + jit() * 0.15, y: py + rr(0.05, 0.2), z: pz + jit() * 0.15, vx: D.x * rr(0.2, 0.6) + jit() * 0.2, vy: rr(0.3, 0.8), vz: D.z * rr(0.2, 0.6) + jit() * 0.2, life: rr(0.8, 1.4), drag: 2.2, grav: -0.6, windK: 0.8, s0: rr(0.08, 0.15), s1: rr(0.25, 0.4), a0: rr(0.12, 0.22), r: snowC[0], g: snowC[1], b: snowC[2], landLife: 0.2 });
        const m = Math.round(rr(4, 8) * rr(0.7, 1.3));
        for (let i = 0; i < m; i++) {
          const a = jit() * 0.5; const c = Math.cos(a), s = Math.sin(a); const h = rr(0.8, 2.0) * power; const sz = rr(0.022, 0.055);
          spawnChunk(_v1.set(px + jit() * 0.06, py + 0.04, pz + jit() * 0.06), _v2.set((D.x * c - D.z * s) * h, rr(1.6, 3.2), (D.x * s + D.z * c) * h), _v3.set(sz * rr(0.8, 1.3), sz * rr(0.6, 1.0), sz * rr(0.8, 1.3)), rr(2.5, 4.5));
        }
        break;
      }
      case 'dust': {
        D.set(dir ? dir.x : 0, 0, dir ? dir.z : 1); if (D.lengthSq() < 1e-6) D.set(0, 0, 1); D.normalize();
        const n = Math.round(13 * rr(0.7, 1.3));
        for (let i = 0; i < n; i++) {
          const side = jit();
          puffs.spawn({
            x: px + jit() * 0.25, y: py + rr(0.0, 0.06), z: pz + jit() * 0.25,
            vx: -D.x * rr(0.1, 0.5) + D.z * side * rr(0.2, 0.6), vy: rr(0.25, 0.7), vz: -D.z * rr(0.1, 0.5) - D.x * side * rr(0.2, 0.6),
            life: rr(0.8, 1.6), drag: rr(1.6, 2.6), grav: -1.4, windK: 0.75,
            s0: rr(0.05, 0.1), s1: rr(0.14, 0.28), a0: rr(0.18, 0.34), r: snowC[0], g: snowC[1], b: snowC[2], landLife: 0.35,
          });
        }
        break;
      }
      case 'spark': {
        const n = ri(10, 20); const ex = dir || _v4.set(0, 0, 0);
        for (let i = 0; i < n; i++) {
          const hot = R();
          sparks.spawn({
            x: px + jit() * 0.01, y: py + jit() * 0.01, z: pz + jit() * 0.01,
            vx: jit() * 0.6 + ex.x, vy: rr(0.4, 1.5) + ex.y, vz: jit() * 0.6 + ex.z,
            life: rr(0.3, 0.9), drag: rr(0.8, 1.6), grav: -1.6, windK: 0.5,
            s0: rr(0.012, 0.028), s1: 0.006, a0: 1, r: 1.0 * 2.2, g: lerp(0.45, 0.8, hot) * 2.2, b: lerp(0.12, 0.3, hot) * 2.2, landLife: 0.15, lit: true,
          });
        }
        break;
      }
      case 'eaves': {
        D.copy(dir && dir.lengthSq() > 1e-6 ? dir : _v4.set(2.4, 0, 0)); D.y = 0; const len = Math.max(0.3, D.length()); D.normalize();
        const n = Math.round(len * 30 * rr(0.7, 1.3));
        for (let i = 0; i < n; i++) {
          const s = R() - 0.5; const out = rr(-0.05, 0.12);
          puffs.spawn({
            x: px + D.x * s * len - D.z * out, y: py + jit() * 0.04, z: pz + D.z * s * len + D.x * out,
            vx: jit() * 0.15, vy: -rr(0.2, 1.1), vz: jit() * 0.15,
            life: rr(2.2, 3.4), delay: rr(0, 0.18) + Math.abs(s) * rr(0, 0.25), drag: rr(0.3, 0.9), grav: -6.5, windK: 0.35,
            s0: rr(0.025, 0.08), s1: rr(0.04, 0.1), a0: rr(0.6, 0.95), r: snowC[0], g: snowC[1], b: snowC[2], landLife: rr(1.5, 3.0),
          });
        }
        // 落地時揚起的粉雪
        for (let i = 0; i < Math.round(len * 5); i++) {
          const s = R() - 0.5; const gx = px + D.x * s * len, gz = pz + D.z * s * len;
          puffs.spawn({ x: gx, y: H(gx, gz) + 0.05, z: gz, vx: jit() * 0.4, vy: rr(0.2, 0.5), vz: jit() * 0.4, life: rr(0.8, 1.4), delay: rr(0.35, 0.6), drag: 2.2, grav: -0.5, windK: 0.8, s0: 0.1, s1: rr(0.3, 0.5), a0: rr(0.12, 0.2), r: snowC[0], g: snowC[1], b: snowC[2], landLife: 0.3 });
        }
        const m = Math.round(len * 3 * rr(0.7, 1.3));
        for (let i = 0; i < m; i++) {
          const s = R() - 0.5;
          spawnChunk(_v1.set(px + D.x * s * len, py, pz + D.z * s * len), _v2.set(jit() * 0.2, -rr(0.1, 0.6), jit() * 0.2), _v3.set(rr(0.07, 0.17), rr(0.022, 0.045), rr(0.05, 0.13)), rr(3.0, 5.0), rr(0, 0.25));
        }
        break;
      }
      default: break;
    }
  }

  // ═════════════════════ 圍巾（布料模擬） ═════════════════════
  const scarf = (() => {
    const N = 22, LEN = 1.75, WID = 0.17, THK = 0.014, SEG = LEN / (N - 1);
    const P = new Float32Array(N * 2 * 3), Q = new Float32Array(N * 2 * 3); // 位置、上一步位置
    const pinW = new Float32Array(N * 2); const pinP = new Float32Array(N * 2 * 3);
    const cons = [];
    const id = (i, r) => i * 2 + r;
    for (let i = 0; i < N; i++) {
      cons.push([id(i, 0), id(i, 1), WID, 1]);
      if (i < N - 1) {
        cons.push([id(i, 0), id(i + 1, 0), SEG, 1], [id(i, 1), id(i + 1, 1), SEG, 1]);
        const dg = Math.hypot(SEG, WID); cons.push([id(i, 0), id(i + 1, 1), dg, 0.6], [id(i, 1), id(i + 1, 0), dg, 0.6]);
      }
      if (i < N - 2) cons.push([id(i, 0), id(i + 2, 0), SEG * 2, 0.12], [id(i, 1), id(i + 2, 1), SEG * 2, 0.12]);
    }
    // 網格：每節 4 個頂點（上下兩面 × 兩邊）
    const VN = N * 4; const vpos = new Float32Array(VN * 3); const vuv = new Float32Array(VN * 2); const ind = [];
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      vuv.set([u, 0, u, 1, u, 0, u, 1], i * 8);
    }
    const A = (i) => i * 4, B = (i) => i * 4 + 1, C = (i) => i * 4 + 2, Dd = (i) => i * 4 + 3;
    for (let i = 0; i < N - 1; i++) {
      const j = i + 1;
      ind.push(A(i), A(j), B(i), B(i), A(j), B(j));           // 上面
      ind.push(C(i), Dd(i), C(j), Dd(i), Dd(j), C(j));        // 下面
      ind.push(A(i), C(i), A(j), C(i), C(j), A(j));           // 邊 0
      ind.push(B(i), B(j), Dd(i), Dd(i), B(j), Dd(j));        // 邊 1
    }
    ind.push(A(0), B(0), C(0), B(0), Dd(0), C(0));
    const e = N - 1; ind.push(A(e), C(e), B(e), B(e), C(e), Dd(e));
    const geo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(vpos, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', posAttr); geo.setAttribute('uv', new THREE.BufferAttribute(vuv, 2)); geo.setIndex(ind);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, scarfMat); mesh.name = 'scarf'; mesh.frustumCulled = false; mesh.castShadow = true; mesh.visible = false;
    scene.add(mesh);

    const S = { state: 'hidden', t: 0, T: 2, from: new THREE.Vector3(), to: new THREE.Vector3(), apex: 1.5, wob: 0.5, side: new THREE.Vector3(), flyDir: new THREE.Vector3(),
      bushC: new THREE.Vector3(), bushR: 0.4, bushOn: false, mouth: null, onLand: null, landed: false, acc: 0, tumble: rr(2, 3.5), tumbleA: rr(0, TAU), updatedFlag: false, initd: false };

    function layout(center, dir, sag = 0) {
      const d = _v1.copy(dir); d.y = 0; if (d.lengthSq() < 1e-6) d.set(1, 0, 0); d.normalize();
      const side = _v2.set(-d.z, 0, d.x);
      for (let i = 0; i < N; i++) for (let r = 0; r < 2; r++) {
        const s = (i / (N - 1) - 0.5) * LEN * 0.8; const w = (r - 0.5) * WID;
        const k = id(i, r) * 3;
        P[k] = center.x + d.x * s + side.x * w; P[k + 1] = center.y - sag * (1 - Math.pow(2 * i / (N - 1) - 1, 2)) + (R() - 0.5) * 0.02; P[k + 2] = center.z + d.z * s + side.z * w;
        Q[k] = P[k]; Q[k + 1] = P[k + 1]; Q[k + 2] = P[k + 2];
      }
      S.initd = true;
    }
    function setVel(vx, vy, vz, dt = 1 / 60) { for (let i = 0; i < N * 2; i++) { Q[i * 3] = P[i * 3] - vx * dt; Q[i * 3 + 1] = P[i * 3 + 1] - vy * dt; Q[i * 3 + 2] = P[i * 3 + 2] - vz * dt; } }
    function clearPins() { pinW.fill(0); }
    function pin(i, r, x, y, z, w) { const n = id(i, r); pinW[n] = w; pinP[n * 3] = x; pinP[n * 3 + 1] = y; pinP[n * 3 + 2] = z; }

    const _n = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _rel = new THREE.Vector3(), _f = new THREE.Vector3(), _c = new THREE.Vector3();
    const accel = new Float32Array(N * 2 * 3);
    function simStep(h) {
      accel.fill(0);
      for (let n = 0; n < N * 2; n++) accel[n * 3 + 1] = -9.8;
      // 空氣動力（每個四邊形）
      const flutter = S.state === 'carried' ? 0.4 : 1;
      for (let i = 0; i < N - 1; i++) {
        const a0 = id(i, 0) * 3, a1 = id(i, 1) * 3, b0 = id(i + 1, 0) * 3, b1 = id(i + 1, 1) * 3;
        _a.set(P[b0] - P[a0], P[b0 + 1] - P[a0 + 1], P[b0 + 2] - P[a0 + 2]);
        _b.set(P[a1] - P[a0], P[a1 + 1] - P[a0 + 1], P[a1 + 2] - P[a0 + 2]);
        _n.crossVectors(_a, _b); const ln = _n.length(); if (ln < 1e-8) continue; _n.multiplyScalar(1 / ln);
        let vx = 0, vy = 0, vz = 0;
        for (const k of [a0, a1, b0, b1]) { vx += P[k] - Q[k]; vy += P[k + 1] - Q[k + 1]; vz += P[k + 2] - Q[k + 2]; }
        const fl = Math.sin(clock * 9.0 + i * 0.7) * 0.35 + Math.sin(clock * 3.3 + i * 0.31) * 0.25;
        _rel.set(windVel.x * (1 + fl * 0.4 * flutter) - vx / (4 * h), windVel.y + fl * 0.6 * flutter - vy / (4 * h), windVel.z * (1 + fl * 0.4 * flutter) - vz / (4 * h));
        const dn = _rel.dot(_n);
        _f.copy(_n).multiplyScalar(dn * 3.2).addScaledVector(_rel, 0.35);
        for (const k of [a0, a1, b0, b1]) { accel[k] += _f.x * 0.25 * 4; accel[k + 1] += _f.y; accel[k + 2] += _f.z * 0.25 * 4; }
      }
      // 飛行：沿弧線的軟彈簧＋翻滾
      if (S.state === 'flying') {
        const s = clamp(S.t / S.T, 0, 1); const e = s < 0.5 ? 2 * s * s : 1 - Math.pow(-2 * s + 2, 2) / 2;
        _c.lerpVectors(S.from, S.to, e); _c.y += S.apex * 4 * e * (1 - e); _c.addScaledVector(S.side, S.wob * Math.sin(Math.PI * e) * Math.sin(S.t * 2.1));
        const gy = H(_c.x, _c.z) + 0.35 * (1 - smooth(0.85, 1, s)); if (_c.y < gy) _c.y = gy;
        _c.y += 0.12 * smooth(0.85, 1, s);
        const ks = 26, kd = 4;
        for (let i = 7; i <= 14; i++) for (let r = 0; r < 2; r++) {
          const k = id(i, r) * 3;
          accel[k] += (_c.x - P[k]) * ks - (P[k] - Q[k]) / h * kd; accel[k + 1] += (_c.y - P[k + 1]) * ks - (P[k + 1] - Q[k + 1]) / h * kd; accel[k + 2] += (_c.z - P[k + 2]) * ks - (P[k + 2] - Q[k + 2]) / h * kd;
        }
        const ang = S.tumbleA + S.t * S.tumble; const tx = Math.cos(ang), ty = Math.sin(ang);
        const amp = 14 * (1 - smooth(0.75, 1, s));
        for (let r = 0; r < 2; r++) for (const [i, sg] of [[0, 1], [1, 1], [N - 1, -1], [N - 2, -1]]) {
          const k = id(i, r) * 3;
          accel[k] += S.flyDir.x * tx * amp * sg; accel[k + 1] += ty * amp * sg; accel[k + 2] += S.flyDir.z * tx * amp * sg;
        }
      }
      // Verlet
      const dampK = S.state === 'carried' ? 0.985 : 0.992;
      for (let n = 0; n < N * 2; n++) {
        const k = n * 3;
        for (let c = 0; c < 3; c++) { const x = P[k + c]; P[k + c] = x + (x - Q[k + c]) * dampK + accel[k + c] * h * h; Q[k + c] = x; }
      }
      // 約束
      for (let it = 0; it < 7; it++) {
        for (const [a, b, rest, st] of cons) {
          const ka = a * 3, kb = b * 3;
          const dx = P[kb] - P[ka], dy = P[kb + 1] - P[ka + 1], dz = P[kb + 2] - P[ka + 2];
          const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6; const diff = (l - rest) / l * 0.5 * st;
          const wa = pinW[a] >= 1 ? 0 : 1, wb = pinW[b] >= 1 ? 0 : 1; const ws = wa + wb; if (!ws) continue;
          const fa = diff * 2 * wa / ws, fb = diff * 2 * wb / ws;
          P[ka] += dx * fa; P[ka + 1] += dy * fa; P[ka + 2] += dz * fa;
          P[kb] -= dx * fb; P[kb + 1] -= dy * fb; P[kb + 2] -= dz * fb;
        }
        for (let n = 0; n < N * 2; n++) if (pinW[n] > 0) {
          const k = n * 3, w = Math.min(1, pinW[n]);
          P[k] += (pinP[k] - P[k]) * w; P[k + 1] += (pinP[k + 1] - P[k + 1]) * w; P[k + 2] += (pinP[k + 2] - P[k + 2]) * w;
        }
        collide();
      }
    }
    function collide() {
      for (let n = 0; n < N * 2; n++) {
        const k = n * 3;
        if (S.bushOn) {
          const dx = P[k] - S.bushC.x, dy = P[k + 1] - S.bushC.y, dz = P[k + 2] - S.bushC.z; const l = Math.sqrt(dx * dx + dy * dy + dz * dz); const rr2 = S.bushR + THK;
          if (l < rr2 && l > 1e-6) { const f = rr2 / l; P[k] = S.bushC.x + dx * f; P[k + 1] = S.bushC.y + dy * f; P[k + 2] = S.bushC.z + dz * f; Q[k] += (P[k] - Q[k]) * 0.5; Q[k + 2] += (P[k + 2] - Q[k + 2]) * 0.5; }
        }
        const gy = H(P[k], P[k + 2]) + THK + 0.006;
        if (P[k + 1] < gy) { P[k + 1] = gy; Q[k] += (P[k] - Q[k]) * 0.7; Q[k + 2] += (P[k + 2] - Q[k + 2]) * 0.7; Q[k + 1] = gy; }
      }
    }
    function rebuild() {
      for (let i = 0; i < N; i++) {
        const i0 = id(i, 0) * 3, i1 = id(i, 1) * 3; const ia = Math.min(i, N - 2), ib = ia + 1;
        _a.set(P[id(ib, 0) * 3] - P[id(ia, 0) * 3], P[id(ib, 0) * 3 + 1] - P[id(ia, 0) * 3 + 1], P[id(ib, 0) * 3 + 2] - P[id(ia, 0) * 3 + 2]);
        _b.set(P[i1] - P[i0], P[i1 + 1] - P[i0 + 1], P[i1 + 2] - P[i0 + 2]);
        _n.crossVectors(_a, _b).normalize().multiplyScalar(THK / 2);
        const o = i * 12;
        vpos[o] = P[i0] + _n.x; vpos[o + 1] = P[i0 + 1] + _n.y; vpos[o + 2] = P[i0 + 2] + _n.z;
        vpos[o + 3] = P[i1] + _n.x; vpos[o + 4] = P[i1 + 1] + _n.y; vpos[o + 5] = P[i1 + 2] + _n.z;
        vpos[o + 6] = P[i0] - _n.x; vpos[o + 7] = P[i0 + 1] - _n.y; vpos[o + 8] = P[i0 + 2] - _n.z;
        vpos[o + 9] = P[i1] - _n.x; vpos[o + 10] = P[i1 + 1] - _n.y; vpos[o + 11] = P[i1 + 2] - _n.z;
      }
      posAttr.needsUpdate = true; geo.computeVertexNormals();
    }
    function restPins() {
      clearPins();
      const mid = Math.floor(N / 2);
      const a = _v1.set(-wind.z, 0, wind.x).multiplyScalar(WID / 2);
      for (const i of [mid - 1, mid]) { pin(i, 0, S.to.x + a.x + (i - mid + 0.5) * 0.02, S.to.y + 0.012, S.to.z + a.z, 0.35); pin(i, 1, S.to.x - a.x, S.to.y + 0.012, S.to.z - a.z, 0.35); }
    }
    function update(dt) {
      S.updatedFlag = true;
      if (S.state === 'hidden' || S.state === 'worn') { mesh.visible = false; return; }
      mesh.visible = true;
      dt = clamp(dt || 0, 0, 0.1);
      if (S.state === 'flying') {
        S.t += dt;
        if (S.t >= S.T) {
          S.state = 'resting'; S.landed = true; restPins();
          if (typeof S.onLand === 'function') { try { S.onLand(); } catch (e) { /* ignore */ } }
        }
      }
      if (S.state === 'carried' && S.mouth) {
        S.mouth.updateWorldMatrix(true, false);
        S.mouth.getWorldPosition(_c);
        _a.set(1, 0, 0).transformDirection(S.mouth.matrixWorld); _a.y = 0; if (_a.lengthSq() < 1e-6) _a.set(1, 0, 0); _a.normalize().multiplyScalar(WID / 2);
        clearPins(); const k = Math.round(N * 0.42);
        pin(k, 0, _c.x + _a.x, _c.y, _c.z + _a.z, 1); pin(k, 1, _c.x - _a.x, _c.y, _c.z - _a.z, 1);
      }
      S.acc += dt; const h = 1 / 90; let steps = 0;
      while (S.acc >= h && steps < 6) { simStep(h); S.acc -= h; steps++; }
      if (steps === 6) S.acc = 0;
      rebuild();
    }
    const api = {
      object: mesh,
      get state() { return S.state; },
      get landed() { return S.landed; },
      setState(name, opts = {}) {
        const prev = S.state;
        if (name === 'worn' || name === 'hidden') { S.state = name; mesh.visible = false; S.bushOn = false; return; }
        if (name === 'flying') {
          S.from.copy(opts.from || keeper.neckWorldPos(new THREE.Vector3()));
          S.to.copy(opts.to || opts.at || S.from);
          S.bushR = opts.bushRadius || 0.4; S.bushC.copy(S.to).y -= S.bushR; S.bushOn = true;
          const dist = S.from.distanceTo(S.to);
          S.T = opts.duration || clamp(dist / 3.2, 1.3, 3.8); S.t = 0; S.landed = false; S.onLand = opts.onLand || null;
          S.apex = rr(0.9, 1.9) + dist * 0.06; S.wob = rr(0.2, 0.7) * (R() < 0.5 ? -1 : 1);
          S.flyDir.subVectors(S.to, S.from); S.flyDir.y = 0; if (S.flyDir.lengthSq() < 1e-6) S.flyDir.set(wind.x, 0, wind.z); S.flyDir.normalize();
          S.side.set(-S.flyDir.z, 0, S.flyDir.x); S.tumble = rr(2.0, 3.6) * (R() < 0.5 ? -1 : 1); S.tumbleA = rr(0, TAU);
          clearPins(); layout(S.from, S.flyDir, 0.05); setVel(S.flyDir.x * 2.5, 1.8, S.flyDir.z * 2.5);
          S.state = 'flying'; mesh.visible = true; S.acc = 0;
          return;
        }
        if (name === 'resting') {
          S.to.copy(opts.at || opts.to || S.to); S.bushR = opts.bushRadius || S.bushR || 0.4; S.bushC.copy(S.to).y -= S.bushR; S.bushOn = true;
          if (prev === 'hidden' || prev === 'worn' || !S.initd) { layout(_v3.copy(S.to).add(_v4.set(0, 0.05, 0)), _v2.set(-wind.z, 0, wind.x)); }
          restPins(); S.state = 'resting'; S.landed = true; mesh.visible = true;
          return;
        }
        if (name === 'carried') {
          S.mouth = opts.mouth || S.mouth; S.bushOn = false; S.state = 'carried'; mesh.visible = true;
          if ((prev === 'hidden' || prev === 'worn' || !S.initd) && S.mouth) { S.mouth.getWorldPosition(_v3); layout(_v3, _v2.set(1, 0, 0)); }
          return;
        }
      },
      update,
    };
    return api;
  })();

  // ═════════════════════ 擋風扇形 ═════════════════════
  const windFan = (() => {
    const RS = 8, AS = 24; const n = (RS + 1) * (AS + 1);
    const pos = new Float32Array(n * 3), uv = new Float32Array(n * 2), ind = [];
    for (let i = 0; i <= RS; i++) for (let j = 0; j <= AS; j++) { const k = i * (AS + 1) + j; uv[k * 2] = j / AS; uv[k * 2 + 1] = i / RS; }
    for (let i = 0; i < RS; i++) for (let j = 0; j < AS; j++) { const a = i * (AS + 1) + j, b = a + AS + 1; ind.push(a, a + 1, b, b, a + 1, b + 1); }
    const geo = new THREE.BufferGeometry(); const pa = new THREE.BufferAttribute(pos, 3);
    geo.setAttribute('position', pa); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(ind);
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uActive: { value: 0 }, uOpacity: { value: 0 } }]),
      vertexShader: `varying vec2 vUv;
        #include <fog_pars_vertex>
        void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
        }`,
      fragmentShader: `uniform float uTime, uActive, uOpacity; varying vec2 vUv;
        #include <fog_pars_fragment>
        void main(){
          float ea = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
          float er = smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
          float wob = sin(vUv.x * 9.42 + uTime * 0.7) * 0.6 + sin(vUv.x * 17.0 - uTime * 0.45) * 0.25;
          float st = 0.5 + 0.5 * sin((vUv.y * 5.0 + uTime * (0.35 + 0.35 * uActive)) * 6.2832 + wob);
          st = pow(st, 3.0);
          float a = ea * er * (0.3 + 0.7 * st) * (0.22 + 0.78 * uActive) * uOpacity;
          vec3 c = mix(vec3(1.0, 0.76, 0.46), vec3(1.0, 0.88, 0.66), uActive) * (0.75 + 0.85 * uActive);
          float ff = 0.0;
          #ifdef USE_FOG
            #ifdef FOG_EXP2
              ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
            #else
              ff = smoothstep(fogNear, fogFar, vFogDepth);
            #endif
          #endif
          gl_FragColor = vec4(c, a * 0.55 * (1.0 - ff));
        }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geo, mat); mesh.name = 'windFan'; mesh.frustumCulled = false; mesh.renderOrder = 1; mesh.visible = false;
    scene.add(mesh);
    const F = { shown: false, op: 0, active: 0, target: 0 };
    return {
      object: mesh,
      show(center, dirX = 0, dirZ = -1) {
        let l = Math.hypot(dirX, dirZ); if (l < 1e-6) { dirX = 0; dirZ = -1; l = 1; }
        const a0 = Math.atan2(dirX / l, dirZ / l), half = Math.PI / 6;
        for (let i = 0; i <= RS; i++) for (let j = 0; j <= AS; j++) {
          const r = lerp(0.6, 2.0, i / RS), a = a0 - half + (2 * half) * (j / AS);
          const x = center.x + Math.sin(a) * r, z = center.z + Math.cos(a) * r;
          pa.setXYZ(i * (AS + 1) + j, x, H(x, z) + 0.035, z);
        }
        pa.needsUpdate = true; geo.computeBoundingSphere();
        F.shown = true; mesh.visible = true;
      },
      hide() { F.shown = false; },
      setActive(k) { F.target = clamp(+k || 0, 0, 1); },
      update(dt, t) {
        F.op += ((F.shown ? 1 : 0) - F.op) * damp(F.shown ? 3 : 4, dt);
        F.active += (F.target - F.active) * damp(6, dt);
        mat.uniforms.uTime.value = t; mat.uniforms.uActive.value = F.active; mat.uniforms.uOpacity.value = F.op;
        mesh.visible = F.op > 0.01;
      },
    };
  })();

  // ═════════════════════ 回聲 ═════════════════════
  const echoVS = `
    #include <common>
    #include <skinning_pars_vertex>
    #include <fog_pars_vertex>
    uniform float uTime; uniform float uSeed;
    #ifdef MERGED
      attribute float aFig; attribute vec2 aBaseH;
    #else
      uniform vec2 uBaseH;
    #endif
    varying vec3 vN; varying vec3 vV; varying float vHN; varying float vFig;
    void main() {
      #include <beginnormal_vertex>
      #include <skinbase_vertex>
      #include <skinnormal_vertex>
      #include <begin_vertex>
      #include <skinning_vertex>
      #ifdef MERGED
        float fig = aFig; vec2 bh = aBaseH;
      #else
        float fig = 0.0; vec2 bh = uBaseH;
      #endif
      float s = uSeed + fig * 1.913;
      vec4 wp = modelMatrix * vec4(transformed, 1.0);
      vHN = (wp.y - bh.x) / max(0.2, bh.y);
      wp.xyz += vec3(sin(uTime * 0.53 + s) * 0.025, sin(uTime * 0.71 + s * 2.1) * 0.015 + vHN * 0.01 * sin(uTime * 0.9 + s), cos(uTime * 0.47 + s * 1.3) * 0.025);
      vFig = fig;
      vec4 mvPosition = viewMatrix * wp;
      vN = normalize(normalMatrix * objectNormal);
      vV = normalize(-mvPosition.xyz);
      gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`;
  const echoFS = `
    uniform float uK, uMode, uTime, uSeed; uniform vec3 uColor, uRim;
    varying vec3 vN; varying vec3 vV; varying float vHN; varying float vFig;
    #include <fog_pars_fragment>
    void main() {
      float fres = 1.0 - abs(dot(normalize(vN), normalize(vV)));
      fres = fres * fres;
      const float soft = 0.12;
      float fr, a, edge;
      if (uMode < 0.5) { fr = uK * (1.0 + 2.0 * soft) - soft; a = 1.0 - smoothstep(fr - soft, fr + soft, vHN); }
      else { fr = (1.0 - uK) * (1.0 + 2.0 * soft) - soft; a = smoothstep(fr - soft, fr + soft, vHN); }
      float ed = (vHN - fr) / 0.035; edge = (uK < 0.985) ? exp(-ed * ed) : 0.0;
      float s = uSeed + vFig * 1.913;
      float flick = 0.8 + 0.2 * sin(uTime * 6.3 + s * 5.0) * sin(uTime * 1.7 + s);
      float scan = 0.88 + 0.12 * sin(vHN * 80.0 - uTime * 2.0 + s);
      float alpha = (0.06 + 0.8 * fres) * a * flick * scan * smoothstep(0.0, 0.12, uK);
      vec3 col = mix(uColor, uRim, fres) * alpha + uRim * edge * 0.45 * smoothstep(0.0, 0.1, uK);
      float ff = 0.0;
      #ifdef USE_FOG
        #ifdef FOG_EXP2
          ff = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        #else
          ff = smoothstep(fogNear, fogFar, vFogDepth);
        #endif
      #endif
      gl_FragColor = vec4(col * (1.0 - ff), 1.0);
    }`;
  function echoMaterial(merged, seed) {
    return new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uK: { value: 0 }, uMode: { value: 0 }, uTime: { value: 0 }, uSeed: { value: seed },
        uColor: { value: new THREE.Color(0.5, 0.62, 0.86) }, uRim: { value: new THREE.Color(1.25, 0.95, 0.66) }, uBaseH: { value: new THREE.Vector2(0, 1) },
      }]),
      vertexShader: echoVS, fragmentShader: echoFS, defines: merged ? { MERGED: '' } : {},
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true, side: THREE.FrontSide,
    });
  }

  // 簡化人影
  function dimsFor(Hh, w = 1, child = false) {
    return { H: Hh, w, child, hip: 0.52 * Hh, thigh: 0.245 * Hh, shin: 0.245 * Hh, ankle: 0.03 * Hh, torso: 0.3 * Hh, neck: 0.035 * Hh, headR: (child ? 0.083 : 0.064) * Hh, shW: 0.11 * Hh * w, hipW: 0.055 * Hh * w, upper: 0.175 * Hh, fore: 0.155 * Hh };
  }
  // spec: { H, w, child, lower: 'skirt'|'coat'|'dome'|'cloak', head: 'hood'|'cap'|'bun'|'hair'|'scarfhead', x, z, yaw, J, lift, sitY, pelvisAt, look, props(rig, ctx) }
  function buildFigure(spec, ctx, figIndex) {
    const d = dimsFor(spec.H, spec.w || 1, spec.child);
    const rg = makeRig(d);
    const s = spec.H / 1.7, sw = s * (spec.w || 1);
    let J = jarr(spec.J || {});
    rg.root.position.set(spec.x, ctx.groundY(spec.x, spec.z), spec.z);
    rg.root.rotation.set(0, spec.yaw || 0, 0);
    if (spec.sitY !== undefined) {
      const fx = spec.x - Math.sin(spec.yaw || 0) * 0.42 * s, fz = spec.z - Math.cos(spec.yaw || 0) * 0.42 * s;
      const gy = ctx.groundY(fx, fz); rg.root.position.y = gy;
      const Hh = spec.sitY - gy + 0.06 * s;
      const [th, kn] = sitLegs(Hh, d.thigh, d.shin + d.ankle);
      J[JI.lhx] = th; J[JI.rhx] = th; J[JI.lkx] = kn; J[JI.rkx] = kn; J[JI.py] = Hh - d.hip;
    }
    const lookAtPt = (pt) => {
      rg.root.updateMatrixWorld(true);
      const fy = rg.root.rotation.y; const a0 = fy; const dx = pt.x - spec.x, dz = pt.z - spec.z; const a1 = Math.atan2(-dx, -dz);
      let dd = a1 - a0; while (dd > Math.PI) dd -= TAU; while (dd < -Math.PI) dd += TAU; dd = clamp(dd, -2.0, 2.0);
      J[JI.ty] += dd * 0.35; J[JI.hy] += dd * 0.65;
    };
    if (spec.look) lookAtPt(spec.look);
    applyJ(rg, J);
    rg.root.updateMatrixWorld(true);
    if (spec.pelvisAt) {
      rg.pelvis.getWorldPosition(_v1); rg.root.position.add(_v2.subVectors(spec.pelvisAt, _v1)); rg.root.updateMatrixWorld(true);
    } else if (spec.sitY === undefined) {
      // 自動貼地：最低的接觸點（腳底、膝蓋、腳尖）碰地
      let minD = Infinity;
      for (const L of [rg.ll, rg.rl]) {
        L.ft.getWorldPosition(_v1); _v1.y -= d.ankle; minD = Math.min(minD, _v1.y - ctx.groundY(_v1.x, _v1.z));
        L.sn.getWorldPosition(_v1); _v1.y -= 0.05 * s; minD = Math.min(minD, _v1.y - ctx.groundY(_v1.x, _v1.z));
      }
      rg.root.position.y -= minD - (spec.lift || 0); rg.root.updateMatrixWorld(true);
    }
    const parts = [];
    const add = (geo, obj, local) => { const m = obj ? obj.matrixWorld.clone() : new THREE.Matrix4(); if (local) m.multiply(local); parts.push({ geo, matrix: m }); };
    const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
    // 軀幹
    const lowCoat = spec.lower === 'coat';
    add(foldLathe([[0.1 * sw, -0.06 * s], [0.135 * sw, 0.06 * s], [0.145 * sw, 0.25 * s], [0.155 * sw, 0.4 * s], [0.14 * sw, 0.47 * s], [0.09 * sw, d.torso + 0.005], [0.05 * sw, d.torso + 0.03 * s]].map(([r, y]) => [r, Math.min(y, d.torso + 0.03 * s)]), 14, { sz: 0.72 }), rg.torso);
    // 下半身
    if (spec.lower === 'skirt' || spec.lower === 'cloak') {
      const rb = (spec.lower === 'cloak' ? 0.34 : 0.27) * sw, rt = 0.15 * sw; const bot = -(rg.pelvis.position.y - 0.02 * s);
      add(foldLathe([[rb, bot], [rb * 0.96, bot * 0.75], [rt * 1.45, bot * 0.35], [rt * 1.12, -0.05 * s], [rt, 0.12 * s]], 16, { sz: 0.82, folds: [[7, 1, 0.3], [11, 0.5, 1.4]], amp: (y) => clamp(-y / Math.max(0.1, -bot), 0, 1) * 0.08 }), rg.pelvis);
      for (const L of [rg.ll, rg.rl]) add(ellipsoid(0.045 * s, 0.035 * s, 0.09 * s, 8, 6), L.ft, T(0, -d.ankle + 0.035 * s, -0.045 * s));
    } else if (spec.lower === 'dome') {
      rg.neck.getWorldPosition(_v1); rg.pelvis.getWorldPosition(_v2);
      const kn = new THREE.Vector3(); rg.ll.sn.getWorldPosition(kn); rg.rl.sn.getWorldPosition(_v3); kn.add(_v3).multiplyScalar(0.5);
      const cx = lerp(_v2.x, kn.x, 0.45), cz = lerp(_v2.z, kn.z, 0.45); const gy = ctx.groundY(cx, cz); const top = _v1.y - gy;
      const rb = (spec.child ? 0.4 : 0.36) * sw;
      add(foldLathe([[rb, 0.01], [rb * 0.97, top * 0.3], [rb * 0.78, top * 0.65], [0.15 * sw, top * 0.92], [0.06 * sw, top * 1.02]], 16, { folds: [[6, 1, 0.2], [9, 0.6, 1.1]], amp: (y) => clamp(1 - y / Math.max(0.1, top), 0, 1) * 0.08 }), null, new THREE.Matrix4().makeRotationY(rg.root.rotation.y).premultiply(T(cx, gy, cz)));
    }
    if (lowCoat) {
      add(foldLathe([[0.19 * sw, -d.thigh * 0.62], [0.17 * sw, -d.thigh * 0.3], [0.15 * sw, 0], [0.14 * sw, 0.1 * s]], 14, { sz: 0.8, folds: [[5, 1, 0]], amp: (y) => clamp(-y, 0, 1) * 0.1 }), rg.pelvis);
      for (const L of [rg.ll, rg.rl]) {
        add(capsule(0.06 * sw, d.thigh, 0), L.th); add(capsule(0.048 * sw, d.shin, 0), L.sn);
        add(ellipsoid(0.045 * s, 0.035 * s, 0.1 * s, 8, 6), L.ft, T(0, -d.ankle + 0.035 * s, -0.05 * s));
      }
    }
    // 手臂
    for (const A of [rg.l, rg.r]) {
      add(capsule(0.045 * sw, d.upper, 0), A.up); add(capsule(0.04 * sw, d.fore, 0), A.fo);
      add(ellipsoid(0.034 * s, 0.045 * s, 0.026 * s, 8, 6), A.ha, T(0, -0.035 * s, 0));
    }
    // 頭
    const hr = d.headR; const hc = T(0, hr * 0.95, 0);
    add(ellipsoid(hr * 0.9, hr, hr * 0.95, 14, 10), rg.head, hc);
    if (spec.head === 'hood') add(ellipsoid(hr * 1.22, hr * 1.25, hr * 1.25, 14, 10), rg.head, T(0, hr * 1.0, hr * 0.22));
    if (spec.head === 'cap') { const c = new THREE.SphereGeometry(hr * 1.06, 14, 8, 0, TAU, 0, Math.PI * 0.55); add(c, rg.head, T(0, hr * 1.05, 0.005)); }
    if (spec.head === 'bun') add(ellipsoid(hr * 0.42, hr * 0.38, hr * 0.42, 10, 8), rg.head, T(0, hr * 1.55, hr * 0.55));
    if (spec.head === 'scarfhead') add(ellipsoid(hr * 1.1, hr * 1.12, hr * 1.12, 14, 10), rg.head, T(0, hr * 1.05, hr * 0.12));
    if (spec.props) for (const p of spec.props(rg, ctx, d)) parts.push(p);
    // 基準高度給淡入
    const baseY = ctx.groundY(spec.x, spec.z);
    for (const p of parts) { p.fig = figIndex; p.baseH = [baseY, spec.H * 1.05]; }
    return { rig: rg, parts, d };
  }

  // 道具
  const P = {
    lantern(hand, s = 1) {
      const items = [];
      const cap = new THREE.ConeGeometry(0.065 * s, 0.05 * s, 10); cap.translate(0, -0.1 * s, 0); items.push({ geo: cap });
      const gl = new THREE.CylinderGeometry(0.052 * s, 0.052 * s, 0.13 * s, 10); gl.translate(0, -0.19 * s, 0); items.push({ geo: gl });
      const bs = new THREE.CylinderGeometry(0.062 * s, 0.058 * s, 0.025 * s, 10); bs.translate(0, -0.27 * s, 0); items.push({ geo: bs });
      const bail = new THREE.TorusGeometry(0.05 * s, 0.004 * s, 4, 12, Math.PI); bail.translate(0, -0.075 * s, 0); items.push({ geo: bail });
      const fl = ellipsoid(0.016 * s, 0.03 * s, 0.016 * s, 8, 6); fl.translate(0, -0.2 * s, 0); items.push({ geo: fl });
      const m = new THREE.Matrix4().makeTranslation(hand.x, hand.y, hand.z);
      return { geo: mergeGeos(items), matrix: m };
    },
    scarf(rg, d, tailEnd /* 場景座標 */) {
      const s = d.H / 1.7; const y0 = d.torso - 0.02 * s, y1 = d.torso + 0.04 * s;
      const pts = [];
      for (let i = 0; i <= 32; i++) { const t = i / 32; const a = t * TAU * 2 + 0.5; const r = (0.085 - 0.008 * t) * s; pts.push(new THREE.Vector3(Math.sin(a) * r, lerp(y0, y1, t), -Math.cos(a) * r * 0.9)); }
      const wrap = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 70, 0.03 * s, 6, false);
      const inv = rg.torso.matrixWorld.clone().invert();
      const end = tailEnd.clone().applyMatrix4(inv);
      const st = new THREE.Vector3(-0.04 * s, y0, -0.09 * s);
      const mid = st.clone().lerp(end, 0.5); mid.z -= 0.05 * s;
      const tail = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([st, st.clone().lerp(mid, 0.5).add(new THREE.Vector3(0, 0, -0.04 * s)), mid, end]), 20, 0.028 * s, 6, false);
      return [{ geo: wrap, matrix: rg.torso.matrixWorld.clone() }, { geo: tail, matrix: rg.torso.matrixWorld.clone() }];
    },
    cyl(a, b, r0, r1 = r0, seg = 8) { const g = new THREE.CylinderGeometry(r1, r0, 1, seg); return { geo: g, matrix: matBetween(a, b) }; },
    box(x, y, z, sx, sy, sz, yaw = 0) { const g = new THREE.BoxGeometry(sx, sy, sz); const m = new THREE.Matrix4().makeRotationY(yaw).premultiply(new THREE.Matrix4().makeTranslation(x, y, z)); return { geo: g, matrix: m }; },
    blob(x, y, z, rx, ry, rz) { return { geo: ellipsoid(rx, ry, rz, 10, 6), matrix: new THREE.Matrix4().makeTranslation(x, y, z) }; },
    sheet(p0, p1, p2, p3, th) { // 四點撐開的布片（枕形）
      const g = new THREE.SphereGeometry(1, 12, 10); const Pp = g.attributes.position; const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3();
      n.crossVectors(a.subVectors(p1, p0), b.subVectors(p3, p0)).normalize();
      for (let i = 0; i < Pp.count; i++) {
        const u = (Pp.getX(i) + 1) / 2, w = (Pp.getY(i) + 1) / 2, z = Pp.getZ(i);
        v.set(0, 0, 0).addScaledVector(p0, (1 - u) * (1 - w)).addScaledVector(p1, u * (1 - w)).addScaledVector(p2, u * w).addScaledVector(p3, (1 - u) * w).addScaledVector(n, z * th);
        Pp.setXYZ(i, v.x, v.y, v.z);
      }
      g.computeVertexNormals(); return { geo: g };
    },
  };
  const handPos = (A, out = new THREE.Vector3()) => out.set(0, -0.05 * 1, 0).applyMatrix4(A.ha.matrixWorld);

  // 各盞燈的回聲畫面（場景座標：燈籠在原點，+Z 朝向路/觀眾，+X 為觀眾右手邊；y 為世界絕對高度）
  const DEG = Math.PI / 180;
  const faceYaw = (fx, fz, tx, tz) => Math.atan2(-(tx - fx), -(tz - fz));
  const SCENES = {
    L1(ctx) {
      const man = { H: 1.78, kind: 'man', lower: 'coat', head: 'cap', x: -0.82, z: 0.22, yaw: -90 * DEG,
        J: { tx: -0.35, hx: -0.25, lhx: 1.5, lkx: -1.5, rhx: -0.1, rkx: -1.55, lax: 1.12, laz: 0.32, lex: 0.95, rax: 1.1, raz: -0.3, rex: 0.95 },
        props: (rg) => { const h = handPos(rg.r); const tip = h.clone().add(new THREE.Vector3(0.0, 0.05, 0)); return [P.cyl(h, tip, 0.003), P.blob(tip.x, tip.y + 0.015, tip.z, 0.012, 0.022, 0.012)]; } };
      const girl = { H: 1.12, child: true, lower: 'cloak', head: 'hood', w: 1.15, x: -0.95, z: -0.45, yaw: 180 * DEG, look: new THREE.Vector3(-0.5, 0, 0.3),
        J: { tx: -0.05, lax: 0.4, laz: -1.15, lex: 0.25, rax: 0.4, raz: 1.15, rex: 0.25 },
        props: (rg, c, d) => {
          const out = [];
          for (const [A, sg] of [[rg.l, -1], [rg.r, 1]]) {
            const sh = new THREE.Vector3(); A.up.getWorldPosition(sh); const hd = handPos(A);
            const hemOut = hd.clone(); hemOut.y = c.groundY(hd.x, hd.z) + 0.15;
            const hemIn = sh.clone(); rg.pelvis.getWorldPosition(_v1); hemIn.x = lerp(sh.x, _v1.x, 0.4); hemIn.z = lerp(sh.z, _v1.z, 0.4); hemIn.y = c.groundY(hemIn.x, hemIn.z) + 0.05;
            out.push(sg < 0 ? P.sheet(hemIn, hemOut, hd, sh, 0.025) : P.sheet(hemOut, hemIn, sh, hd, 0.025));
          }
          return out;
        } };
      return { figs: [man, girl] };
    },
    L2(ctx) {
      const man = { H: 1.8, lower: 'coat', head: 'hair', x: 0.95, z: 0.35, yaw: -90 * DEG,
        J: { tx: -0.12, hx: -0.4, rax: 0.15, raz: 0.14, rex: 0.35, lax: 0.55, laz: 0.2, lex: 0.85 } };
      man.props = (rg, c, d) => {
        const kn = new THREE.Vector3(); rg.ll.sn.getWorldPosition(kn); rg.rl.sn.getWorldPosition(_v1); kn.add(_v1).multiplyScalar(0.5);
        _v2.set(0, 0, -0.14).applyQuaternion(rg.torso.getWorldQuaternion(new THREE.Quaternion())); kn.add(_v2); kn.y += 0.02;
        return [...P.scarf(rg, d, kn), P.lantern(handPos(rg.r))];
      };
      const woman = { H: 1.62, lower: 'skirt', head: 'bun', x: 1.48, z: 0.35, yaw: 90 * DEG, lift: 0.06,
        J: { tx: 0.05, hx: 0.2, lax: 2.05, laz: 0.32, lex: 0.75, rax: 2.05, raz: -0.32, rex: 0.75 } };
      return { figs: [man, woman] };
    },
    L3(ctx) {
      const front = { H: 1.75, lower: 'coat', head: 'cap', x: -2.75, z: 0.55, yaw: -90 * DEG,
        J: { tx: -0.95, hx: 0.55, lhx: 0.55, lkx: -0.7, rhx: 0.25, rkx: -0.45, lax: 0.85, laz: 0.15, lex: 0.25, rax: 0.85, raz: -0.15, rex: 0.25 } };
      const rearA = { H: 1.72, lower: 'coat', head: 'cap', x: -0.72, z: 0.22, yaw: 90 * DEG, w: 1.1,
        J: { tx: 0.22, hx: 0.05, lhx: 0.35, lkx: -0.55, rhx: 0.15, rkx: -0.4, lax: 0.4, laz: -0.3, lex: 0.45, rax: 0.65, raz: -0.45, rex: 0.6 } };
      const rearB = { H: 1.66, lower: 'coat', head: 'hair', x: -0.75, z: 0.88, yaw: 90 * DEG,
        J: { tx: 0.25, hx: 0.1, rhx: 0.35, rkx: -0.55, lhx: 0.15, lkx: -0.4, rax: 0.4, raz: 0.3, rex: 0.45, lax: 0.65, laz: 0.45, lex: 0.6 } };
      const props = (c) => {
        const a = new THREE.Vector3(-2.35, c.groundY(-2.35, 0.55) + 0.72, 0.55), b = new THREE.Vector3(-0.35, c.groundY(-0.35, 0.55) + 0.9, 0.55);
        const out = [P.cyl(a, b, 0.13, 0.11, 10)];
        const m1 = a.clone().lerp(b, 0.35), m2 = a.clone().lerp(b, 0.7);
        out.push(P.cyl(m1, m1.clone().add(new THREE.Vector3(0.12, 0.25, -0.1)), 0.03, 0.015, 6), P.cyl(m2, m2.clone().add(new THREE.Vector3(-0.08, 0.05, 0.28)), 0.028, 0.012, 6));
        const g0 = new THREE.Vector3(0.95, c.groundY(0.95, -0.35) - 0.05, -0.35), g1 = new THREE.Vector3(1.05, g0.y + 1.25, -0.4);
        out.push(P.cyl(g0, g1, 0.016, 0.016, 6));
        const cone = new THREE.ConeGeometry(0.13, 0.42, 9); cone.rotateX(Math.PI);
        out.push({ geo: cone, matrix: matBetween(g1, g1.clone().add(new THREE.Vector3(0.03, 0.42, -0.01))).multiply(new THREE.Matrix4().makeScale(1, 1 / 0.42, 1)) });
        return out;
      };
      return { figs: [front, rearA, rearB], props };
    },
    L4(ctx) {
      const man = { H: 1.8, lower: 'coat', head: 'cap', x: -1.85, z: 0.5, yaw: -90 * DEG,
        J: { tx: -0.38, hx: 0.3, lhx: 0.35, lkx: -0.22, rhx: -0.25, rkx: -0.38, lax: -0.35, laz: -0.3, lex: 1.0, rax: -0.35, raz: 0.3, rex: 1.0 } };
      const girl = { H: 1.1, child: true, lower: 'coat', head: 'hood', x: -1.85, z: 0.5, yaw: -90 * DEG,
        J: { prx: -0.55, tx: -0.1, hx: -0.3, hy: 0.5, lhx: 1.35, lhz: -0.5, lkx: -1.25, rhx: 1.35, rhz: 0.5, rkx: -1.25, lax: 1.95, laz: 0.45, lex: 1.0, rax: 1.95, raz: -0.45, rex: 1.0 } };
      const woman = { H: 1.6, lower: 'skirt', head: 'hood', x: -0.6, z: 0.95, yaw: -90 * DEG,
        J: { ty: -0.75, hy: -0.95, hx: 0.05, rax: 2.5, raz: 0.35, rex: 0.3, lax: 0.25, laz: -0.15, lex: 0.4, lhx: 0.2, rhx: -0.15, rkx: -0.2 },
        props: (rg) => { const h = handPos(rg.r); return [P.lantern(h)]; } };
      const props = (c) => {
        const out = [];
        for (let x = -2.9; x <= -0.95; x += 0.2) { const y = c.groundY(x, 0.6) + 0.015; out.push(P.box(x, y, 0.6, 0.17, 0.04, 1.15)); }
        for (let x = -2.8; x <= -0.9; x += 0.95) { const y = c.groundY(x, 0.0); out.push(P.cyl(new THREE.Vector3(x, y, 0.02), new THREE.Vector3(x, y + 0.9, 0.02), 0.035)); }
        out.push(P.cyl(new THREE.Vector3(-2.85, c.groundY(-2.85, 0) + 0.88, 0.02), new THREE.Vector3(-0.9, c.groundY(-0.9, 0) + 0.88, 0.02), 0.025));
        return out;
      };
      return { figs: [man, girl, woman], props, carry: [0, 1] };
    },
    L5(ctx) {
      const crouch = { H: 1.6, lower: 'dome', head: 'scarfhead', x: -0.62, z: 0.32, yaw: -90 * DEG,
        J: { tx: -0.45, hx: 0.35, lhx: 1.95, lkx: -2.45, rhx: 1.75, rkx: -2.35, lax: 1.45, laz: 0.22, lex: 0.35, rax: 1.38, raz: -0.22, rex: 0.4 } };
      const young = { H: 1.66, lower: 'skirt', head: 'hood', x: -1.28, z: -0.32, yaw: faceYaw(-1.28, -0.32, -0.6, 0.32),
        J: { tx: -0.05, rax: 1.15, raz: -0.1, rex: 0.25, lax: 0.1, laz: -0.12, lex: 0.3 }, look: ctx.downhill(-1.28, -0.32) };
      young.props = (rg, c, d) => {
        const s = d.H / 1.7;
        const pack = { geo: ellipsoid(0.18 * s, 0.26 * s, 0.13 * s, 12, 8), matrix: rg.torso.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.27 * s, 0.17 * s)) };
        const roll = new THREE.CylinderGeometry(0.07 * s, 0.07 * s, 0.42 * s, 10); roll.rotateZ(Math.PI / 2);
        const rollP = { geo: roll, matrix: rg.torso.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.53 * s, 0.17 * s)) };
        return [pack, rollP, P.lantern(handPos(rg.r))];
      };
      return { figs: [crouch, young] };
    },
    L6(ctx) {
      // 長椅：若有 benchSeat，場景會以長椅為框架（見 buildEcho）
      const seatY = ctx.seatY;
      const flip = ctx.realBench ? 1 : -1, sy = ctx.realBench ? 0 : Math.PI;
      const husband = { H: 1.7, lower: 'coat', head: 'cap', x: -0.28 * flip, z: 0, yaw: sy, sitY: seatY,
        J: { tx: -0.12, hx: -0.18, lax: 0.42, laz: 0.05, lex: 0.95, rax: 0.42, raz: -0.05, rex: 0.95 } };
      husband.props = (rg, c, d) => {
        const lap = new THREE.Vector3(); rg.ll.sn.getWorldPosition(lap); rg.pelvis.getWorldPosition(_v1); lap.lerp(_v1, 0.45); lap.y += 0.1;
        const s = d.H / 1.7; const out = [...P.scarf(rg, d, lap)];
        for (const sx of [-1, 1]) out.push({ geo: ellipsoid(0.065 * s, 0.016 * s, 0.05 * s, 8, 5), matrix: rg.torso.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(sx * d.shW * 0.85, d.torso - 0.01 * s, 0)) });
        return out;
      };
      const wife = { H: 1.58, lower: 'coat', head: 'hood', x: 0.28 * flip, z: 0, yaw: sy, sitY: seatY,
        J: { tz: 0.3, hz: 0.42, hx: -0.12, tx: -0.08, lax: 0.4, laz: 0.1, lex: 0.95, rax: 0.45, raz: -0.12, rex: 0.95 } };
      wife.props = (rg, c, d) => { const s = d.H / 1.7; const out = []; for (const sx of [-1, 1]) out.push({ geo: ellipsoid(0.06 * s, 0.015 * s, 0.05 * s, 8, 5), matrix: rg.torso.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(sx * d.shW * 0.85, d.torso + 0.03 * s, 0)) }); return out; };
      const props = (c) => {
        const out = [P.lantern(new THREE.Vector3(0, seatY + 0.3, 0.02))];
        if (!c.realBench) {
          out.push(P.box(0, seatY - 0.03, 0.02, 1.35, 0.05, 0.4));
          for (const sx of [-0.6, 0.6]) for (const sz of [-0.15, 0.17]) { const gy = c.groundY(sx, sz); out.push(P.box(sx, (seatY + gy) / 2 - 0.03, sz + 0.02, 0.06, seatY - gy - 0.05, 0.06)); }
        }
        return out;
      };
      return { figs: [husband, wife], props };
    },
    L7(ctx) {
      const girl = { H: 1.12, child: true, lower: 'dome', head: 'hood', x: -0.55, z: 0.95, yaw: -90 * DEG,
        J: { tx: -0.35, hx: 0.2, lhx: 1.9, lkx: -2.4, rhx: 1.8, rkx: -2.35, rax: 1.3, raz: -0.05, rex: 0.1, lax: 0.6, laz: 0.2, lex: 0.9 } };
      let mx = -1.45, mz = -0.55; let ropeTop = null;
      if (ctx.rope && Math.hypot(ctx.rope.x, ctx.rope.z) < 6) { const toG = new THREE.Vector2(girl.x - ctx.rope.x, girl.z - ctx.rope.z).normalize(); mx = ctx.rope.x + toG.x * 0.32; mz = ctx.rope.z + toG.y * 0.32; ropeTop = ctx.rope; }
      const yawMan = ropeTop ? faceYaw(mx, mz, ropeTop.x, ropeTop.z) : faceYaw(mx, mz, -2.2, -1.4);
      const man = { H: 1.8, lower: 'coat', head: 'cap', x: mx, z: mz, yaw: yawMan, look: new THREE.Vector3(girl.x, 0, girl.z),
        J: { rax: 2.75, raz: 0.12, rex: 0.15, lax: 0.15, laz: -0.12, lex: 0.3, rhx: -0.1, lhx: 0.1 } };
      if (!ropeTop) man.props = (rg) => { const h = handPos(rg.r); return [P.cyl(h.clone().add(new THREE.Vector3(0, -0.5, 0)), h.clone().add(new THREE.Vector3(0, 1.6, 0)), 0.012)]; };
      return { figs: [girl, man], fox: { x: 0.18, z: 0.95, faceX: girl.x, faceZ: girl.z } };
    },
  };

  const echoes = new Map();
  let echoSeed = 0;
  function findLantern(id) { const ls = world && world.lanterns; if (!ls) return null; for (const l of ls) if (l && l.id === id) return l; return null; }
  function toV3(p) { return p ? (p.isObject3D ? p.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3(p.x, p.y, p.z)) : null; }
  function buildEcho(id) {
    const lan = findLantern(id); const make = SCENES[id];
    if (!make) return null;
    const base = toV3(lan && (lan.base || lan.position)) || new THREE.Vector3();
    const fire = toV3(lan && lan.position) || base.clone().add(new THREE.Vector3(0, 1, 0));
    // 場景框架：+Z 指向路
    let yaw = 0;
    const path = world && world.path;
    try {
      if (path && path.project && path.sample) {
        const u = Number.isFinite(lan && lan.u) ? lan.u : path.project(base); const pp = path.sample(u);
        const dx = pp.x - base.x, dz = pp.z - base.z;
        if (Math.hypot(dx, dz) > 0.3) yaw = Math.atan2(dx, dz);
        else if (path.tangent) { const t = path.tangent(u); yaw = Math.atan2(t.z, -t.x); }
      }
    } catch (e) { yaw = 0; }
    let origin = new THREE.Vector3(base.x, 0, base.z);
    const ctx = { realBench: false, seatY: H(base.x, base.z) + 0.45, rope: null };
    const sites = (world && world.sites) || {};
    if (id === 'L6' && sites.benchSeat) {
      const sp = toV3(sites.benchSeat);
      if (sp) { origin = new THREE.Vector3(sp.x, 0, sp.z); const by = sites.benchSeat.userData && Number.isFinite(sites.benchSeat.userData.yaw) ? sites.benchSeat.userData.yaw : yaw + Math.PI; yaw = by; ctx.realBench = true; ctx.seatY = sp.y; }
    }
    const grp = new THREE.Group(); grp.name = 'echo_' + id; grp.position.copy(origin); grp.rotation.y = yaw; grp.updateMatrixWorld(true);
    const inv = grp.matrixWorld.clone().invert();
    const toWorld = (lx, lz) => _v4.set(lx, 0, lz).applyMatrix4(grp.matrixWorld);
    ctx.groundY = (lx, lz) => { const w = toWorld(lx, lz); return H(w.x, w.z); };
    ctx.downhill = (lx, lz) => { const w = toWorld(lx, lz).clone(); const g0 = H(w.x, w.z); let best = null, bd = Infinity; for (let i = 0; i < 8; i++) { const a = i * TAU / 8; const h2 = H(w.x + Math.sin(a) * 3, w.z + Math.cos(a) * 3) - g0; if (h2 < bd) { bd = h2; best = a; } } return new THREE.Vector3(w.x + Math.sin(best) * 3, 0, w.z + Math.cos(best) * 3).applyMatrix4(inv); };
    ctx.fireY = fire.y;
    if (sites.bellRope) { const rp = toV3(sites.bellRope); if (rp) ctx.rope = rp.clone().applyMatrix4(inv); }
    const sc = make(ctx);
    const parts = [];
    sc.figs.forEach((f, i) => {
      // 被背著的人：骨盆接到背的人的腰後
      if (sc.carry && sc.carry[1] === i) {
        const carrier = sc._built[sc.carry[0]];
        const back = new THREE.Vector3(0, 0.17 * carrier.d.H, 0.17 * carrier.d.H / 1.7).applyMatrix4(carrier.rig.torso.matrixWorld);
        f.pelvisAt = back;
      }
      const b = buildFigure(f, ctx, i); (sc._built = sc._built || [])[i] = b; parts.push(...b.parts);
    });
    if (sc.props) for (const p of sc.props(ctx)) { p.fig = 3; p.baseH = [ctx.groundY(0, 0), 1.8]; parts.push(p); }
    const geo = mergeGeos(parts);
    const mat = echoMaterial(true, echoSeed += 1.37);
    const mesh = new THREE.Mesh(geo, mat); mesh.name = 'echoFigures_' + id; mesh.frustumCulled = false; mesh.renderOrder = 6;
    grp.add(mesh);
    const E = { id, group: grp, mats: [mat], k: 0, mode: 0, mixer: null };
    // L7：狐狸
    if (sc.fox && foxGLTF && foxGLTF.scene) {
      try {
        const fox = skeletonClone(foxGLTF.scene);
        const fmat = echoMaterial(false, echoSeed += 0.71);
        fox.traverse(o => { if (o.isMesh) { o.material = fmat; o.frustumCulled = false; o.castShadow = false; o.renderOrder = 6; } });
        const wrap = new THREE.Group(); wrap.add(fox);
        let s = foxScale;
        if (!s) {
          const os = foxGLTF.scene.scale.x;
          if (Math.abs(os - 1) > 1e-3) s = 1; else { const bb = new THREE.Box3().setFromObject(foxGLTF.scene); const h = bb.isEmpty() ? 0 : bb.max.y - bb.min.y; s = h > 1e-3 ? 0.42 / h : 0.0055; }
        }
        wrap.scale.setScalar(s);
        const fy = ctx.groundY(sc.fox.x, sc.fox.z);
        wrap.position.set(sc.fox.x, fy, sc.fox.z);
        wrap.rotation.y = Math.atan2(sc.fox.faceX - sc.fox.x, sc.fox.faceZ - sc.fox.z);
        grp.add(wrap);
        fmat.uniforms.uBaseH.value.set(fy, 0.5);
        E.mats.push(fmat);
        const clips = foxGLTF.animations || [];
        const clip = clips.find(c => /survey/i.test(c.name)) || clips[0];
        if (clip) { E.mixer = new THREE.AnimationMixer(fox); const act = E.mixer.clipAction(clip); act.timeScale = rr(0.85, 1.0); act.play(); E.mixer.update(rr(0, clip.duration)); }
      } catch (e) { /* 狐狸載入失敗就只顯示人影 */ }
    }
    grp.visible = false;
    scene.add(grp);
    return E;
  }
  function showEcho(id, k) {
    k = clamp(+k || 0, 0, 1);
    let E = echoes.get(id);
    if (!E) { if (k <= 0) return; E = buildEcho(id); if (!E) return; echoes.set(id, E); }
    if (k > E.k + 1e-4) E.mode = 0; else if (k < E.k - 1e-4) E.mode = 1;
    if (E.k <= 0 && k > 0) E.mode = 0;
    E.k = k;
    for (const m of E.mats) { m.uniforms.uK.value = k; m.uniforms.uMode.value = E.mode; }
    E.group.visible = k > 0.001;
  }

  // ═════════════════════ 總更新 ═════════════════════
  function update(dt, t) {
    dt = clamp(dt || 0, 0, 0.1);
    clock = Number.isFinite(t) ? t : clock + dt;
    updateWindVel(clock);
    if (!K.updatedFlag) keeperUpdate(dt, K.lastSpeed);
    K.updatedFlag = false;
    if (!scarf_updated()) scarfUpdate(dt);
    puffs.update(dt); sparks.update(dt); updateChunks(dt);
    windFan.update(dt, clock);
    for (const E of echoes.values()) {
      if (!E.group.visible) continue;
      for (const m of E.mats) m.uniforms.uTime.value = clock;
      if (E.mixer) E.mixer.update(dt);
    }
  }
  // scarf.update 是否已在這一幀由 game 呼叫
  let scarfFlag = false;
  const scarfUpdate = scarf.update;
  scarf.update = (dt) => { scarfFlag = true; scarfUpdate(dt); };
  function scarf_updated() { const f = scarfFlag; scarfFlag = false; return f; }

  scene.add(keeperObj);
  keeperUpdate(0, 0);

  return {
    keeper,
    scarf,
    windFan: { show: windFan.show, hide: windFan.hide, setActive: windFan.setActive, object: windFan.object },
    showEcho,
    puff,
    update,
    setWind(dx, dz, s) {
      const l = Math.hypot(dx, dz); if (l > 1e-6) { wind.x = dx / l; wind.z = dz / l; }
      wind.s = Math.max(0, +s || 0); wind.speed = wind.s <= 2 ? wind.s * 5 : wind.s; updateWindVel(clock);
    },
    setTime(k) { lightLevel = lerp(0.78, 0.36, clamp(+k || 0, 0, 1)); },
    drawCalls() {
      let n = 0; keeperObj.traverseVisible(o => { if (o.isMesh || o.isSprite) n++; });
      if (scarf.object.visible) n++; if (windFan.object.visible) n++;
      if (puffs.points.visible) n++; if (sparks.points.visible) n++; if (chunks.visible) n++;
      for (const E of echoes.values()) if (E.group.visible) E.group.traverseVisible(o => { if (o.isMesh) n++; });
      return n;
    },
  };
}
