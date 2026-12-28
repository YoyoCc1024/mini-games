// world.js —《初雪燈》環境美術：地形、小徑與石階、溪與木橋、村子、石燈籠、樹、亭子、長椅、山頂老樹與鐘、
// 天空、飄雪、高度霧、腳印、引導光柱與後製。介面依 design.md §7（未改既有欄位）。
//
// 對契約的增補（只有多，沒有改）：
//  - createWorld 會把 camera.far 提高到 ≥ 2400（遠景山影在 ~560–760 m，天空球 1500 m）。
//  - setWind(dirX, dirZ, strength)：strength 以 0..1 為準（1 = 強陣風），方向是「風吹往」的方向。
//  - isWalkable(x,z) 對「站在實體裡」（房屋、燈座、岩石、樹幹…）也回傳 false。
//  - addFootprint：x,z 當作身體中心，world 依 side 往左右偏一點；橋面有積雪所以也會留印。
//  - lanterns[i] 另有：lit（目前亮度）、scale、yaw、radius（燈座碰撞半徑）。
//  - branch 另有：reset()、segment() → [Vector3, Vector3]、grabPoint() → Vector3（粗端，狐狸咬的地方）、
//    pullDir（Vector3，建議的拖曳方向）、side（-1|1，倒向）。setDrag 回傳實際移動量 Vector3。
//  - mounds[i] 另有：setHint(k)（對的那堆露出的燈油味微光）、find（'pinecone'|'bell'|null，刨開後露出的小東西）、
//    radius、k（目前刨開程度）。
//  - pavilion 另有：eavesPoints（Vector3[]，屋簷落雪落點）、chimePos、iced（bump 前風鈴被冰卡住）、
//    onChime(i, strength) 回呼（可由 game 指定給音效用）。
//  - bell 另有：position（鐘的位置）、ropeEnd（目前繩端位置，隨 pull 改變）、onStrike(strength) 回呼。
//  - sites 另有：summit（路的終點）、hutWindow（婆婆家亮著的窗）。
//  - world.quality（實際使用的畫質；裝置不支援半浮點渲染目標時 high/low 自動降為 compat）、
//    world.pointLightsUsed = 3（world 只用 3 盞即時點光源，留 1 盞給 actors 的手提燈，合計 ≤ 4）、world.info（統計）。
//  - 載入時若紋理讀不到（例如在 node 測試），自動用純色代替，不會丟例外。
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadTexture } from './assets.js';

// ============================================================ 小工具
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function hashI(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul((seed | 0) + 1, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz; fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hashI(ix, iz, seed), b = hashI(ix + 1, iz, seed), c = hashI(ix, iz + 1, seed), d = hashI(ix + 1, iz + 1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fz);
}
function fbm(x, z, oct = 4, seed = 0) {
  let s = 0, a = 0.5, n = 0, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f + i * 17.3, z * f - i * 9.1, seed + i * 31); n += a; a *= 0.5; f *= 2.02; }
  return s / n;
}
function pchip(xs, ys) {
  const n = xs.length, h = [], d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; d[i] = (ys[i + 1] - ys[i]) / h[i]; }
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else { const w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]); }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}
// 均勻 Catmull-Rom 取樣後以弧長重取樣（間距 ds）
function splineResample(ctrl, ds) {
  const P = ctrl.map(p => [p[0], p[1]]);
  const n = P.length; const dense = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = i > 0 ? P[i - 1] : [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]];
    const p1 = P[i], p2 = P[i + 1];
    const p3 = i + 2 < n ? P[i + 2] : [2 * P[n - 1][0] - P[n - 2][0], 2 * P[n - 1][1] - P[n - 2][1]];
    for (let k = 0; k < 24; k++) {
      const t = k / 24, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      dense.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  dense.push(P[n - 1]);
  const L = [0];
  for (let i = 1; i < dense.length; i++) L.push(L[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const total = L[L.length - 1], cnt = Math.max(2, Math.round(total / ds) + 1);
  const X = new Float64Array(cnt), Z = new Float64Array(cnt); let j = 0;
  for (let k = 0; k < cnt; k++) {
    const s = total * k / (cnt - 1);
    while (j < L.length - 2 && L[j + 1] < s) j++;
    const t = (s - L[j]) / Math.max(1e-9, L[j + 1] - L[j]);
    X[k] = lerp(dense[j][0], dense[j + 1][0], t); Z[k] = lerp(dense[j][1], dense[j + 1][1], t);
  }
  return { X, Z, length: total };
}

// 折線（等弧長取樣）＋桶格，快速最近點查詢
class Poly {
  constructor(X, Z, length, pad = 6) {
    this.X = X; this.Z = Z; this.n = X.length; this.len = length; this.ds = length / (this.n - 1);
    this.cell = 4; this.pad = pad; this.b = new Map();
    for (let i = 0; i < this.n - 1; i++) {
      const x0 = Math.min(X[i], X[i + 1]) - pad, x1 = Math.max(X[i], X[i + 1]) + pad;
      const z0 = Math.min(Z[i], Z[i + 1]) - pad, z1 = Math.max(Z[i], Z[i + 1]) + pad;
      for (let cx = Math.floor(x0 / 4); cx <= Math.floor(x1 / 4); cx++)
        for (let cz = Math.floor(z0 / 4); cz <= Math.floor(z1 / 4); cz++) {
          const k = cx * 100003 + cz; let a = this.b.get(k); if (!a) this.b.set(k, a = []); a.push(i);
        }
    }
    this._r = { d: 0, s: 0, lat: 0, i: 0, tx: 0, tz: 0 };
  }
  _seg(i, x, z, best) {
    const ax = this.X[i], az = this.Z[i], bx = this.X[i + 1], bz = this.Z[i + 1];
    const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
    let t = l2 > 0 ? ((x - ax) * vx + (z - az) * vz) / l2 : 0; t = clamp(t, 0, 1);
    const qx = ax + vx * t, qz = az + vz * t, dx = x - qx, dz = z - qz, d = Math.hypot(dx, dz);
    if (d < best.d) {
      const l = Math.sqrt(l2) || 1, tx = vx / l, tz = vz / l;
      best.d = d; best.s = (i + t) * this.ds; best.i = i; best.tx = tx; best.tz = tz;
      best.lat = dx * (-tz) + dz * tx; // 右手方向 (−tz, tx) 為正
    }
  }
  nearest(x, z, R = 6) {
    const best = this._r; best.d = Infinity;
    if (R <= this.pad) {
      const a = this.b.get(Math.floor(x / 4) * 100003 + Math.floor(z / 4));
      if (a) for (let k = 0; k < a.length; k++) this._seg(a[k], x, z, best);
      if (best.d <= R) return best;
      return null;
    }
    for (let i = 0; i < this.n - 1; i++) this._seg(i, x, z, best);
    return best.d <= R ? best : null;
  }
  nearestAll(x, z) { const best = this._r; best.d = Infinity; for (let i = 0; i < this.n - 1; i++) this._seg(i, x, z, best); return best; }
  posAt(s) {
    s = clamp(s, 0, this.len); const f = s / this.ds; const i = Math.min(this.n - 2, Math.floor(f)); const t = f - i;
    return [lerp(this.X[i], this.X[i + 1], t), lerp(this.Z[i], this.Z[i + 1], t)];
  }
  tanAt(s) {
    s = clamp(s, 0, this.len); const i = Math.min(this.n - 2, Math.floor(s / this.ds));
    const vx = this.X[i + 1] - this.X[i], vz = this.Z[i + 1] - this.Z[i], l = Math.hypot(vx, vz) || 1;
    return [vx / l, vz / l];
  }
}

// 簡單 ACES 逆曲線：讓設計稿的「顯示色」大致對上色調映射後的結果
function invAces(y) {
  y = clamp(y, 0, 0.98); let lo = 0, hi = 20;
  for (let i = 0; i < 40; i++) { const x = (lo + hi) / 2; const f = x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14); if (f < y) lo = x; else hi = x; }
  return (lo + hi) / 2;
}

// ============================================================ 版面（依 §4）
const BOUNDS = { x0: -40, x1: 40, z0: -75, z1: 75 };
const PATH_CTRL = [[8.6, 61.6], [6.4, 56.5], [2.0, 51.4], [-1.6, 46.6], [-6.2, 40.6], [-9.4, 34.4], [-10.4, 28.0], [-9.2, 22.0],
  [-7.6, 18.2], [-5.6, 15.0], [-2.6, 12.4], [2.6, 7.8], [5.6, 5.2], [8.8, 1.0], [11.2, -5.0], [12.0, -12.0], [10.8, -19.6],
  [5.4, -26.4], [0.6, -34.6], [-2.6, -42.6], [-2.8, -49.6], [-1.2, -55.0], [0.3, -58.4]];
const FLIGHTS = [[6, 8], [16, 17]];             // 石階段（PATH_CTRL 索引區間）
const STREAM_CTRL = [[-104, -52], [-80, -40], [-50, -24], [-25, -8], [0, 10], [22, 24], [50, 44], [76, 57], [104, 64]];
const STREAM_LV = [30, 24, 16, 11, 6.2, 3.4, 0.5, -3, -8];
const LANTERN_DEF = [
  { id: 'L1', x: -4, z: 46, scale: 1.0 }, { id: 'L2', x: -12, z: 32, scale: 1.0 }, { id: 'L3', x: -8.6, z: 17.2, scale: 1.0 },
  { id: 'L4', x: 6, z: 2, scale: 1.0 }, { id: 'L5', x: 14, z: -14, scale: 0.92 }, { id: 'L6', fixed: true, scale: 1.0 },
  { id: 'L7', fixed: true, x: 3.3, z: -60.2, scale: 1.55 },
];
const HOUSES = [
  { x: 8, z: 66, w: 6.2, d: 5.0, yaw: 0.08, H: 2.7, keeper: true },
  { x: -6, z: 69, w: 5.6, d: 4.6, yaw: -0.22, H: 2.6 },
  { x: 23, z: 66, w: 5.2, d: 4.4, yaw: 0.35, H: 2.5 },
  { x: -19, z: 59, w: 6.0, d: 5.0, yaw: -0.42, H: 2.8 },
  { x: 26, z: 53, w: 5.0, d: 4.2, yaw: 0.62, H: 2.5 },
  { x: -22, z: 45, w: 5.2, d: 4.4, yaw: -0.72, H: 2.6 },
  { x: 18, z: 44, w: 4.6, d: 4.0, yaw: 0.4, H: 2.4 },
];
const SHED = { x: 14.6, z: 63.6, w: 2.8, d: 2.2, yaw: 0.12 };
const PAVILION = { x: 8, z: -28 };
const BENCH = { x: -7.0, z: -44.0, fx: 0.28, fz: 0.96 };
const TREE = { x: 0, z: -63.2 };
const ROPE = { x: -1.9, z: -60.7 };
const OVERLOOK = { x: 24, z: -20 };
const FOX_START = [12.6, 60.4];
const WARM = [1.0, 0.56, 0.24];

// ============================================================ 著色器片段（所有環境材質共用：雪只積朝上的面、假暖光、高度霧）
const VERT_PARS = /* glsl */`
varying vec3 vWPos; varying vec3 vWNrm;
uniform float uT; uniform vec4 uWind;
#ifdef TERRAIN
attribute vec2 aMask; varying vec2 vMask;
#endif
#ifdef EMITATTR
attribute vec3 aEmit; varying vec3 vEmit;
#endif
`;
const VERT_MAIN = /* glsl */`
{
  vec4 _wp = vec4(transformed, 1.0);
  vec3 _wn = objectNormal;
  #ifdef USE_INSTANCING
    _wp = instanceMatrix * _wp;
    { mat3 _im = mat3(instanceMatrix); _wn /= vec3(dot(_im[0], _im[0]), dot(_im[1], _im[1]), dot(_im[2], _im[2])); _wn = _im * _wn; }
  #endif
  _wp = modelMatrix * _wp;
  { mat3 _mm = mat3(modelMatrix); _wn /= vec3(dot(_mm[0], _mm[0]), dot(_mm[1], _mm[1]), dot(_mm[2], _mm[2])); vWNrm = normalize(_mm * _wn); }
  #ifdef SWAY
  {
    #ifdef USE_INSTANCING
      vec3 _base = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
    #else
      vec3 _base = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    #endif
    float _hh = max(_wp.y - _base.y, 0.0);
    float _ph = dot(_base.xz, vec2(0.37, 0.53));
    float _s = uWind.z;
    float _bend = _hh * _hh * 0.0035;
    vec2 _off = uWind.xy * _bend * (0.35 * _s + 0.25 * _s * sin(uT * 1.6 + _ph))
              + vec2(sin(uT * 0.8 + _ph), cos(uT * 0.67 + _ph * 1.3)) * _bend * (0.05 + 0.12 * _s);
    _wp.xz += _off;
    mvPosition = viewMatrix * _wp;
    gl_Position = projectionMatrix * mvPosition;
  }
  #endif
  vWPos = _wp.xyz;
  #ifdef TERRAIN
    vMask = aMask;
  #endif
  #ifdef EMITATTR
    vEmit = aEmit;
  #endif
}
`;
const FRAG_PARS = /* glsl */`
varying vec3 vWPos; varying vec3 vWNrm;
uniform float uT; uniform vec4 uWind;
uniform sampler2D uSnowTex; uniform sampler2D uRockTex;
uniform float uSnowAmt; uniform vec2 uSnowLH; uniform vec3 uSnowTint;
uniform vec4 uFL[8]; uniform float uFLR[8]; uniform vec3 uFLCol;
uniform vec3 uFogCol; uniform float uFogD; uniform vec2 uFogH;
uniform vec3 uSpark;
#ifdef TERRAIN
varying vec2 vMask;
#endif
#ifdef EMITATTR
varying vec3 vEmit;
#endif
float csHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
`;
const FRAG_SNOW = /* glsl */`
float snowK = 0.0;
#ifdef TERRAIN
{
  float _var = texture2D(uSnowTex, vWPos.xz * 0.043).r;
  float rockK = smoothstep(0.80, 0.64, vWNrm.y + (_var - 0.86) * 0.6);
  float wetK = vMask.y;
  vec3 _bw = pow(abs(vWNrm), vec3(4.0)); _bw /= (_bw.x + _bw.y + _bw.z + 1e-4);
  vec3 _rc = texture2D(uRockTex, vWPos.zy * 0.22).rgb * _bw.x + texture2D(uRockTex, vWPos.xz * 0.22).rgb * _bw.y
           + texture2D(uRockTex, vWPos.xy * 0.22).rgb * _bw.z;
  float _r = max(rockK, wetK * 0.9);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.90, 0.92, 0.97), vMask.x * 0.8);
  diffuseColor.rgb = mix(diffuseColor.rgb, _rc * mix(0.85, 0.42, wetK), _r);
  snowK = 1.0 - _r;
}
#elif defined(SNOWY)
{
  float _n = texture2D(uSnowTex, vWPos.xz * 0.21 + vWPos.y * 0.13).g;
  snowK = smoothstep(uSnowLH.x, uSnowLH.y, vWNrm.y + (_n - 0.86) * 0.9) * uSnowAmt;
  vec3 _sc = texture2D(uSnowTex, vWPos.xz * 0.5).rgb * uSnowTint;
  diffuseColor.rgb = mix(diffuseColor.rgb, _sc, snowK);
}
#endif
`;
const FRAG_NRM = /* glsl */`
#if defined(SNOWY) && !defined(TERRAIN)
  normal = normalize(mix(normal, nonPerturbedNormal, snowK * 0.8));
#endif
`;
const FRAG_LIGHT = /* glsl */`
{
  vec3 _acc = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec4 L = uFL[i];
    if (L.w > 0.001) {
      vec3 dv = L.xyz - vWPos; float d2 = dot(dv, dv); float d = sqrt(d2);
      float att = clamp(1.0 - pow(d / uFLR[i], 4.0), 0.0, 1.0); att = att * att / max(d2, 0.3);
      float ndl = max(dot(vWNrm, dv / max(d, 1e-3)), 0.0);
      _acc += L.w * att * ndl;
    }
  }
  reflectedLight.directDiffuse += _acc * uFLCol * BRDF_Lambert(material.diffuseColor);
  #ifdef TERRAIN
  {
    vec3 _V = normalize(cameraPosition - vWPos);
    float _h = csHash(floor(vWPos * 36.0));
    float _h2 = fract(_h * 91.7 + dot(_V, vec3(4.1, 6.3, 5.2)) * 1.5);
    float _g = step(0.982, _h) * smoothstep(0.9, 1.0, _h2) * snowK;
    _g *= 1.0 - smoothstep(5.0, 16.0, length(cameraPosition - vWPos));
    reflectedLight.directSpecular += _g * (uSpark + _acc * uFLCol * 0.25);
  }
  #endif
}
`;
const FRAG_FOG = /* glsl */`
{
  float _fd = length(vWPos - cameraPosition);
  float _hf = exp(-max(vWPos.y - uFogH.x, 0.0) * uFogH.y);
  float _de = uFogD * (0.65 + 0.7 * _hf);
  float _ff = 1.0 - exp(-_de * _de * _fd * _fd);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogCol, clamp(_ff, 0.0, 1.0));
}
`;
// 自訂 ShaderMaterial 共用的霧（頂點算）
const FOG_VERT = /* glsl */`
uniform vec3 uFogCol; uniform float uFogD; uniform vec2 uFogH;
float csFog(vec3 wp) {
  float fd = length(wp - cameraPosition);
  float hf = exp(-max(wp.y - uFogH.x, 0.0) * uFogH.y);
  float de = uFogD * (0.65 + 0.7 * hf);
  return clamp(1.0 - exp(-de * de * fd * fd), 0.0, 1.0);
}
`;

const ClampShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
  void main(){
    vec3 r = texture2D(tDiffuse, vUv).rgb;
    if (any(isnan(r)) || any(isinf(r)) || !(r.x <= 65000.0 && r.y <= 65000.0 && r.z <= 65000.0)) r = vec3(0.0);
    r = clamp(r, 0.0, 16.0);
    gl_FragColor = vec4(r, 1.0);
  }`,
};

// ============================================================ createWorld
export async function createWorld({ THREE, renderer, scene, camera, quality = 'high', rng = Math.random, onProgress }) {
  const V3 = THREE.Vector3;
  const prog = (k) => { try { onProgress && onProgress(k); } catch (e) { /* ignore */ } };
  const R = () => rng();
  const RR = (a, b) => a + (b - a) * rng();
  prog(0.02);

  // ---------------------------------------------------------- 1. 地形函數
  const zProf = pchip([-112, -96, -84, -74, -67, -62, -56, -44, -28, -14, 2, 10, 18, 32, 46, 64, 74, 80, 88, 96, 112],
    [30, 8, 11, 17, 20.4, 20.6, 19.4, 17.0, 14.2, 12.0, 9.2, 8.2, 7.0, 4.2, 2.2, 0.2, -0.4, -2.5, -10, -20, -27]);
  function farH(x, z) {
    const r = Math.hypot(x, z) + 1e-6; const south = sstep(0.1, 0.7, z / r);
    const high = 14 + 30 * fbm(x * 0.006 + 5, z * 0.006, 4, 7) + 0.10 * Math.max(0, r - 110);
    const val = -27 + 12 * (fbm(x * 0.01, z * 0.01, 4, 9) - 0.5) + 70 * sstep(250, 520, r) + 24 * fbm(x * 0.004, z * 0.004, 3, 11) * sstep(180, 450, r);
    return lerp(high, val, south);
  }
  function designH(x, z) {
    const ax = Math.abs(x);
    const rise = ax > 36 ? Math.min(45, 0.028 * (ax - 36) * (ax - 36) + 0.3 * (ax - 36)) : 0;
    const vil = z > 50 ? 0.5 : 1;
    return zProf(z) + rise + (fbm(x * 0.03, z * 0.03, 4, 1) - 0.5) * 3.0 * vil + (fbm(x * 0.11, z * 0.11, 3, 2) - 0.5) * 0.8;
  }
  function baseH(x, z) {
    const e = sstep(70, 97, Math.max(Math.abs(x), Math.abs(z)));
    return e <= 0 ? designH(x, z) : lerp(designH(x, z), farH(x, z), e);
  }

  // ---------------------------------------------------------- 2. 小徑（弧長 0.5 m 取樣）＋高度剖面
  const ps = splineResample(PATH_CTRL, 0.5);
  const path0 = new Poly(ps.X, ps.Z, ps.length, 6);
  const PN = path0.n;
  const pB = new Float64Array(PN);
  for (let i = 0; i < PN; i++) pB[i] = baseH(ps.X[i], ps.Z[i]);
  const pH = new Float64Array(PN);
  for (let i = 0; i < PN; i++) { // ±5 m 平均
    let s = 0, n = 0; for (let k = -10; k <= 10; k++) { const j = clamp(i + k, 0, PN - 1); s += pB[j]; n++; } pH[i] = s / n;
  }
  const ctrlS = PATH_CTRL.map(p => path0.nearestAll(p[0], p[1]).s);
  const flights = FLIGHTS.map(([a, b]) => {
    const s0 = ctrlS[a] - 1.0, s1 = ctrlS[b] + 0.6;
    const i0 = Math.round(s0 / path0.ds), i1 = Math.round(s1 / path0.ds);
    const h0 = pH[i0], h1 = pH[i1];
    for (let i = i0; i <= i1; i++) pH[i] = lerp(h0, h1, (i - i0) / (i1 - i0)); // 石階段內剖面改成直線
    const n = Math.max(3, Math.round((s1 - s0) / 0.72));
    return { s0, s1, n, tread: (s1 - s0) / n, riser: (h1 - h0) / n, h0, h1, halfW: 1.15, box: null };
  });
  // 石階段前後再平滑一次接縫
  const pathProf = (s) => { const f = clamp(s / path0.ds, 0, PN - 1); const i = Math.min(PN - 2, Math.floor(f)); return lerp(pH[i], pH[i + 1], f - i); };
  for (const F of flights) {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let s = F.s0; s <= F.s1; s += 0.5) { const [x, z] = path0.posAt(s); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    F.box = [x0 - 1.6, x1 + 1.6, z0 - 1.6, z1 + 1.6];
  }
  const stepTop = (F, s) => { const i = clamp(Math.floor((s - F.s0) / F.tread), 0, F.n - 1); return F.h0 + (i + 0.5) * F.riser; };

  // ---------------------------------------------------------- 3. 溪（弧長 1 m 取樣）＋水位
  const ss = splineResample(STREAM_CTRL, 1.0);
  const stream = new Poly(ss.X, ss.Z, ss.length, 6);
  const SN = stream.n;
  const sCtrlS = STREAM_CTRL.map(p => stream.nearestAll(p[0], p[1]).s);
  const sHalfW = new Float64Array(SN), sLevel = new Float64Array(SN), sSpeed = new Float64Array(SN);
  // 橋：路與溪的交點
  let bridgeS = 0, bridgeD = Infinity;
  for (let i = 0; i < PN; i++) { const q = stream.nearestAll(ps.X[i], ps.Z[i]); if (q.d < bridgeD) { bridgeD = q.d; bridgeS = i * path0.ds; } }
  const [bcx, bcz] = path0.posAt(bridgeS);
  const [btx, btz] = path0.tanAt(bridgeS);
  const BR = { cx: bcx, cz: bcz, ax: btx, az: btz, bx: -btz, bz: btx, halfL: 4.6, halfW: 1.0, s: bridgeS };
  BR.y0 = pathProf(bridgeS - BR.halfL); BR.y1 = pathProf(bridgeS + BR.halfL);
  const bridgeStreamS = stream.nearestAll(bcx, bcz).s;
  for (let i = 0; i < SN; i++) {
    const s = i * stream.ds;
    let k = 0; while (k < sCtrlS.length - 2 && s > sCtrlS[k + 1]) k++;
    const t = clamp((s - sCtrlS[k]) / (sCtrlS[k + 1] - sCtrlS[k]), 0, 1);
    let lv = lerp(STREAM_LV[k], STREAM_LV[k + 1], t);
    lv = Math.min(lv, baseH(ss.X[i], ss.Z[i]) - 0.9);
    if (Math.abs(s - bridgeStreamS) < 6) lv = Math.min(lv, Math.min(BR.y0, BR.y1) - 1.35);
    sLevel[i] = lv;
    sHalfW[i] = 1.35 + 0.4 * vnoise(s * 0.05, 3.3, 5);
  }
  for (let i = 1; i < SN; i++) sLevel[i] = Math.min(sLevel[i], sLevel[i - 1] - 0.004); // 一定往低處流
  for (let i = 0; i < SN; i++) { const a = Math.max(0, i - 3), b = Math.min(SN - 1, i + 3); sSpeed[i] = clamp((sLevel[a] - sLevel[b]) / ((b - a) * stream.ds) * 9 + 0.35, 0.35, 2.4); }
  const levelAt = (s) => { const f = clamp(s / stream.ds, 0, SN - 1); const i = Math.min(SN - 2, Math.floor(f)); return lerp(sLevel[i], sLevel[i + 1], f - i); };
  const halfWAt = (s) => { const f = clamp(s / stream.ds, 0, SN - 1); const i = Math.min(SN - 2, Math.floor(f)); return lerp(sHalfW[i], sHalfW[i + 1], f - i); };
  BR.water = levelAt(bridgeStreamS);
  const deckTop = (a) => { const t = clamp((a + BR.halfL) / (2 * BR.halfL), 0, 1); return lerp(BR.y0, BR.y1, t) + 0.2 * Math.sin(Math.PI * t) + 0.06; };
  const toBridge = (x, z) => { const dx = x - BR.cx, dz = z - BR.cz; return [dx * BR.ax + dz * BR.az, dx * BR.bx + dz * BR.bz]; };

  // ---------------------------------------------------------- 4. 版面：燈籠、雪堆、長椅、亭子、山頂（決定 pad 用）
  const pathPointBeside = (x, z, off, sideHint) => {
    const q = path0.nearestAll(x, z); const s = q.s; const [px, pz] = path0.posAt(s); const [tx, tz] = path0.tanAt(s);
    let side = Math.abs(q.lat) > 0.3 ? Math.sign(q.lat) : (sideHint || -1);
    return { x: px + (-tz) * side * off, z: pz + tx * side * off, s, side };
  };
  // 長椅與 L6
  const bfl = Math.hypot(BENCH.fx, BENCH.fz); const bfx = BENCH.fx / bfl, bfz = BENCH.fz / bfl;
  const benchYaw = Math.atan2(-bfx, -bfz);
  const bax = Math.cos(benchYaw), baz = -Math.sin(benchYaw); // 長椅長軸（local +x）
  const L6pos = { x: BENCH.x - bax * 1.8 - bfx * 0.2, z: BENCH.z - baz * 1.8 - bfz * 0.2 };
  // 亭子朝向
  const pavQ = { ...path0.nearestAll(PAVILION.x, PAVILION.z) };
  const pavS = pavQ.s; const [ptx, ptz] = path0.tanAt(pavS);
  const pavYaw = Math.atan2(-ptx, -ptz);
  const pavSideToPath = -Math.sign(pavQ.lat); // 從亭子看路在哪一側（local 座標用）
  // 雪堆 8 候選（L5 附近，沿路兩側）
  const s5 = path0.nearestAll(14, -14).s;
  const MOUND_CAND = [[-8, 2.4], [-6, -3.3], [-3, 4.1], [-1, -2.3], [1.5, 2.5], [3.5, -3.9], [6, 2.2], [8.5, -2.6]];

  // ---------------------------------------------------------- 5. 高度場（核心 ±100 m，1 m 間距）
  const G0 = -100, GN = 201;
  const HT = new Float32Array(GN * GN), MASK = new Float32Array(GN * GN * 2);
  const pads = [];
  const addPad = (x, z, r0, r1, y) => pads.push({ x, z, r0, r1, y });
  const padPathY = (x, z) => pathProf(path0.nearestAll(x, z).s);
  addPad(PAVILION.x, PAVILION.z, 2.7, 4.8, padPathY(PAVILION.x, PAVILION.z));
  addPad(BENCH.x, BENCH.z, 1.8, 3.4, padPathY(BENCH.x, BENCH.z));
  addPad(L6pos.x, L6pos.z, 0.9, 2.2, padPathY(L6pos.x, L6pos.z));
  const sumY = pathProf(path0.len);
  addPad(0.8, -60.8, 5.0, 9.0, sumY);
  addPad(OVERLOOK.x, OVERLOOK.z, 2.8, 5.5, baseH(OVERLOOK.x, OVERLOOK.z));
  for (const h of [...HOUSES, SHED]) { const r0 = Math.max(h.w, h.d) / 2 + 1.4; addPad(h.x, h.z, r0, r0 + 3, baseH(h.x, h.z)); }
  for (let j = 0; j < GN; j++) {
    const z = G0 + j;
    for (let i = 0; i < GN; i++) {
      const x = G0 + i; let h = baseH(x, z);
      // 路：橫向抹平
      const qp = path0.nearest(x, z, 6);
      let dP = Infinity, sP = 0;
      if (qp) { dP = qp.d; sP = qp.s; }
      const qs = stream.nearestAll(x, z); const dS = qs.d, sS = qs.s;
      const hw = halfWAt(sS);
      if (qp) {
        const w = 1 - sstep(2.6, 6.0, dP);
        const keep = sstep(hw + 0.8, hw + 2.0, dS);
        h = lerp(h, pathProf(sP), w * keep);
      }
      for (const p of pads) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r1) h = lerp(h, p.y, 1 - sstep(p.r0, p.r1, d)); }
      // 溪：河床＋河岸
      if (dS < 40) {
        const wl = levelAt(sS);
        const bw = Math.min(30, 2.0 + 1.1 * Math.max(0, h - wl));
        if (dS < hw) h = wl - 0.05 - 0.45 * (1 - (dS / hw) * (dS / hw));
        else if (dS < hw + bw) { const t = (dS - hw) / bw; h = lerp(wl + 0.12, Math.max(h, wl + 0.12), sstep(0, 1, t)); }
      }
      // 橋頭填土
      const [a, b] = toBridge(x, z);
      if (Math.abs(b) < 3.6 && Math.abs(a) >= BR.halfL - 0.8 && Math.abs(a) <= BR.halfL + 4) {
        const tgt = qp ? pathProf(sP) : (a < 0 ? BR.y0 : BR.y1);
        const w = 1 - sstep(1.4, 3.6, Math.abs(b));
        h = Math.max(h, lerp(h, tgt, w));
      }
      // 石階下方挖低（階面一定高於地形）
      if (qp && dP < 1.45) for (const F of flights) if (sP >= F.s0 && sP <= F.s1) h = Math.min(h, pathProf(sP) - 0.6 * Math.abs(F.riser) - 0.06);
      HT[j * GN + i] = h;
      MASK[(j * GN + i) * 2] = qp ? 1 - sstep(0.7, 1.7, dP) : 0;
      MASK[(j * GN + i) * 2 + 1] = 1 - sstep(hw - 0.1, hw + 0.9, dS);
    }
  }
  prog(0.2);
  function terrainH(x, z) {
    let fx = clamp(x - G0, 0, GN - 1.0001), fz = clamp(z - G0, 0, GN - 1.0001);
    const i = Math.floor(fx), j = Math.floor(fz); fx -= i; fz -= j;
    const a = HT[j * GN + i], b = HT[j * GN + i + 1], c = HT[(j + 1) * GN + i], d = HT[(j + 1) * GN + i + 1];
    if (fx + fz < 1) return a + (b - a) * fx + (c - a) * fz;
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  // ---------------------------------------------------------- 6. 碰撞體
  const colliders = [];       // 靜態
  const dyn = [];             // 動態（斷枝、雪堆）
  const CG = new Map();
  const ckey = (cx, cz) => cx * 100003 + cz;
  function addCol(c) {
    let x0, x1, z0, z1;
    if (c.t === 0) { x0 = c.x - c.r; x1 = c.x + c.r; z0 = c.z - c.r; z1 = c.z + c.r; }
    else if (c.t === 1) { const e = Math.hypot(c.hx, c.hz); x0 = c.x - e; x1 = c.x + e; z0 = c.z - e; z1 = c.z + e; }
    else { x0 = Math.min(c.ax, c.bx) - c.r; x1 = Math.max(c.ax, c.bx) + c.r; z0 = Math.min(c.az, c.bz) - c.r; z1 = Math.max(c.az, c.bz) + c.r; }
    c.aabb = [x0, x1, z0, z1];
    if (c.dyn) { dyn.push(c); return c; }
    colliders.push(c);
    for (let cx = Math.floor((x0 - 1.2) / 4); cx <= Math.floor((x1 + 1.2) / 4); cx++)
      for (let cz = Math.floor((z0 - 1.2) / 4); cz <= Math.floor((z1 + 1.2) / 4); cz++) {
        const k = ckey(cx, cz); let a = CG.get(k); if (!a) CG.set(k, a = []); a.push(c);
      }
    return c;
  }
  const colCircle = (x, z, r, y0, y1, tag) => addCol({ t: 0, x, z, r, y0, y1, tag, on: true });
  const colOBB = (x, z, hx, hz, yaw, y0, y1, tag) => addCol({ t: 1, x, z, hx, hz, c: Math.cos(yaw), s: Math.sin(yaw), y0, y1, tag, on: true });
  const colCap = (ax, az, bx, bz, r, y0, y1, tag, isDyn) => addCol({ t: 2, ax, az, bx, bz, r, y0, y1, tag, on: true, dyn: !!isDyn });
  function pushOne(p, c, rad) {
    if (!c.on) return false;
    if (c.t === 0) {
      const rr = c.r + rad, dx = p.x - c.x, dz = p.z - c.z, d2 = dx * dx + dz * dz;
      if (d2 >= rr * rr) return false; const d = Math.sqrt(d2);
      if (d < 1e-6) { p.x = c.x + rr; return true; } p.x = c.x + dx / d * rr; p.z = c.z + dz / d * rr; return true;
    }
    if (c.t === 1) {
      const dx = p.x - c.x, dz = p.z - c.z;
      let lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
      const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz);
      if (Math.abs(lx) < c.hx && Math.abs(lz) < c.hz) {
        if (c.hx - Math.abs(lx) < c.hz - Math.abs(lz)) lx = (lx < 0 ? -1 : 1) * (c.hx + rad); else lz = (lz < 0 ? -1 : 1) * (c.hz + rad);
      } else {
        const ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez); if (d >= rad) return false;
        lx = qx + ex / d * rad; lz = qz + ez / d * rad;
      }
      p.x = c.x + lx * c.c + lz * c.s; p.z = c.z - lx * c.s + lz * c.c; return true;
    }
    const vx = c.bx - c.ax, vz = c.bz - c.az, l2 = vx * vx + vz * vz;
    const t = l2 > 0 ? clamp(((p.x - c.ax) * vx + (p.z - c.az) * vz) / l2, 0, 1) : 0;
    const qx = c.ax + vx * t, qz = c.az + vz * t, dx = p.x - qx, dz = p.z - qz, d2 = dx * dx + dz * dz, rr = c.r + rad;
    if (d2 >= rr * rr) return false; const d = Math.sqrt(d2);
    if (d < 1e-6) { p.x = qx - vz / Math.sqrt(l2) * rr; p.z = qz + vx / Math.sqrt(l2) * rr; return true; }
    p.x = qx + dx / d * rr; p.z = qz + dz / d * rr; return true;
  }
  function insideCol(c, x, z, rad, y) {
    if (!c.on) return false;
    if (y !== undefined && (y < c.y0 || y > c.y1)) return false;
    if (c.t === 0) return (x - c.x) ** 2 + (z - c.z) ** 2 < (c.r + rad) ** 2;
    if (c.t === 1) { const dx = x - c.x, dz = z - c.z; const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c; const ex = Math.max(0, Math.abs(lx) - c.hx), ez = Math.max(0, Math.abs(lz) - c.hz); return ex * ex + ez * ez < rad * rad || (ex === 0 && ez === 0); }
    const vx = c.bx - c.ax, vz = c.bz - c.az, l2 = vx * vx + vz * vz;
    const t = l2 > 0 ? clamp(((x - c.ax) * vx + (z - c.az) * vz) / l2, 0, 1) : 0;
    return (x - c.ax - vx * t) ** 2 + (z - c.az - vz * t) ** 2 < (c.r + rad) ** 2;
  }
  const colsNear = (x, z) => CG.get(ckey(Math.floor(x / 4), Math.floor(z / 4)));
  function solidAt(x, z, rad = 0, y, skip) {
    const a = colsNear(x, z);
    if (a) for (const c of a) if (c !== skip && insideCol(c, x, z, rad, y)) return c;
    for (const c of dyn) if (c !== skip && insideCol(c, x, z, rad, y)) return c;
    return null;
  }

  // ---------------------------------------------------------- 7. 地表查詢
  const pav = { x: PAVILION.x, z: PAVILION.z, yaw: pavYaw, c: Math.cos(pavYaw), s: Math.sin(pavYaw), half: 1.8, top: 0 };
  pav.top = terrainH(pav.x, pav.z) + 0.2;
  const onBridge = (x, z) => { const [a, b] = toBridge(x, z); return Math.abs(a) <= BR.halfL + 0.05 && Math.abs(b) <= BR.halfW; };
  function flightAt(x, z) {
    for (const F of flights) {
      const b = F.box; if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue;
      const q = path0.nearest(x, z, 2); if (!q) continue;
      if (q.s >= F.s0 && q.s <= F.s1 && Math.abs(q.lat) <= F.halfW) return { F, s: q.s };
    }
    return null;
  }
  const onSlab = (x, z) => { const dx = x - pav.x, dz = z - pav.z; return Math.abs(dx * pav.c - dz * pav.s) <= pav.half && Math.abs(dx * pav.s + dz * pav.c) <= pav.half; };
  function heightAt(x, z) {
    if (onBridge(x, z)) return deckTop(toBridge(x, z)[0]);
    const f = flightAt(x, z); if (f) return stepTop(f.F, f.s);
    if (onSlab(x, z)) return pav.top;
    return terrainH(x, z);
  }
  const _n = new V3();
  function normalAt(x, z, out) {
    const o = out || new V3();
    if (onBridge(x, z) || flightAt(x, z) || onSlab(x, z)) return o.set(0, 1, 0);
    const e = 0.6;
    return o.set(terrainH(x - e, z) - terrainH(x + e, z), 2 * e, terrainH(x, z - e) - terrainH(x, z + e)).normalize();
  }
  function streamDist(x, z) { const q = stream.nearest(x, z, 6); return q ? { d: q.d, s: q.s, lat: q.lat, tx: q.tx, tz: q.tz } : null; }
  function surfaceAt(x, z) {
    if (onBridge(x, z)) return 'wood';
    if (flightAt(x, z) || onSlab(x, z)) return 'stone';
    const q = streamDist(x, z); if (q && q.d < halfWAt(q.s) + 0.9) return 'dirt';
    for (const h of houseCols) if (insideCol(h, x, z, 0.75)) return 'dirt';
    if (normalAt(x, z, _n).y < 0.72) return 'stone';
    return 'snow';
  }
  const COS35 = Math.cos(35 * Math.PI / 180);
  function isWalkable(x, z) {
    if (x < BOUNDS.x0 || x > BOUNDS.x1 || z < BOUNDS.z0 || z > BOUNDS.z1) return false;
    if (onBridge(x, z)) return !solidAt(x, z, 0);
    const q = streamDist(x, z); if (q && q.d < halfWAt(q.s) + 1.0) return false;
    if (!flightAt(x, z) && !onSlab(x, z) && normalAt(x, z, _n).y < COS35) return false;
    return !solidAt(x, z, 0);
  }
  function collide(pos, radius = 0.3) {
    let hit = false;
    for (let it = 0; it < 3; it++) {
      let moved = false;
      if (pos.x < BOUNDS.x0 + radius) { pos.x = BOUNDS.x0 + radius; moved = true; }
      if (pos.x > BOUNDS.x1 - radius) { pos.x = BOUNDS.x1 - radius; moved = true; }
      if (pos.z < BOUNDS.z0 + radius) { pos.z = BOUNDS.z0 + radius; moved = true; }
      if (pos.z > BOUNDS.z1 - radius) { pos.z = BOUNDS.z1 - radius; moved = true; }
      if (!onBridge(pos.x, pos.z)) {
        const q = streamDist(pos.x, pos.z);
        if (q) {
          const ex = halfWAt(q.s) + 1.0 + radius;
          if (q.d < ex) { const sg = q.lat >= 0 ? 1 : -1; const k = (ex - q.d) * sg; pos.x += -q.tz * k; pos.z += q.tx * k; moved = true; }
        }
      }
      const a = colsNear(pos.x, pos.z);
      if (a) for (const c of a) if (pushOne(pos, c, radius)) moved = true;
      for (const c of dyn) if (pushOne(pos, c, radius)) moved = true;
      if (!moved) break; hit = true;
    }
    if (!onBridge(pos.x, pos.z)) { // 水最後再擋一次：寧可被岩石推擠，也不能站進水裡
      const q = streamDist(pos.x, pos.z);
      if (q) { const ex = halfWAt(q.s) + 1.0 + radius; if (q.d < ex) { const sg = q.lat >= 0 ? 1 : -1; const k = (ex - q.d) * sg; pos.x += -q.tz * k; pos.z += q.tx * k; hit = true; } }
    }
    return hit;
  }
  function raycastBlock(from, to) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, L = Math.hypot(dx, dy, dz);
    if (L < 1e-4) return null;
    const blocked = (t) => {
      const x = from.x + dx * t, y = from.y + dy * t, z = from.z + dz * t;
      if (y < heightAt(x, z) + 0.08) return true;
      return !!solidAt(x, z, 0.05, y);
    };
    const n = Math.ceil(L / 0.2); let prev = 0;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (blocked(t)) { let lo = prev, hi = t; for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (blocked(m)) hi = m; else lo = m; } return lo * L; }
      prev = t;
    }
    return null;
  }

  // ---------------------------------------------------------- 8. path 物件
  const pathPts = [];
  for (let s = 0; s <= path0.len + 1e-6; s += 1) { const [x, z] = path0.posAt(s); pathPts.push(new V3(x, heightAt(x, z), z)); }
  const path = {
    points: pathPts, length: path0.len,
    sample(u, out) { const [x, z] = path0.posAt(clamp(u, 0, 1) * path0.len); return (out || new V3()).set(x, heightAt(x, z), z); },
    tangent(u, out) {
      const s = clamp(u, 0, 1) * path0.len; const a = path0.posAt(Math.max(0, s - 0.5)), b = path0.posAt(Math.min(path0.len, s + 0.5));
      return (out || new V3()).set(b[0] - a[0], heightAt(b[0], b[1]) - heightAt(a[0], a[1]), b[1] - a[1]).normalize();
    },
    project(pos) { const q = path0.nearest(pos.x, pos.z, 6) || path0.nearestAll(pos.x, pos.z); return clamp(q.s / path0.len, 0, 1); },
  };

  // ---------------------------------------------------------- 9. 房屋、亭子、橋、長椅、老樹等碰撞（建模前先放好，給驗證用）
  const houseCols = [];
  for (const h of HOUSES) { const gy = terrainH(h.x, h.z); houseCols.push(colOBB(h.x, h.z, h.w / 2 + 0.06, h.d / 2 + 0.06, h.yaw, gy - 1, gy + h.H + 0.3 + h.d * 0.4, 'house')); }
  houseCols.push(colOBB(SHED.x, SHED.z, SHED.w / 2, SHED.d / 2, SHED.yaw, -5, terrainH(SHED.x, SHED.z) + 2.6, 'shed'));
  // 亭柱
  const pillarPts = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const lx = sx * 1.35, lz = sz * 1.35;
    const x = pav.x + lx * pav.c + lz * pav.s, z = pav.z - lx * pav.s + lz * pav.c;
    pillarPts.push(new V3(x, pav.top, z)); colCircle(x, z, 0.14, pav.top - 1, pav.top + 3.6, 'pillar');
  }
  // 橋欄杆
  for (const sg of [-1, 1]) {
    const ax = BR.cx + BR.ax * -BR.halfL + BR.bx * sg * 0.98, az = BR.cz + BR.az * -BR.halfL + BR.bz * sg * 0.98;
    const bx = BR.cx + BR.ax * BR.halfL + BR.bx * sg * 0.98, bz = BR.cz + BR.az * BR.halfL + BR.bz * sg * 0.98;
    colCap(ax, az, bx, bz, 0.08, Math.min(BR.y0, BR.y1) - 3, Math.max(BR.y0, BR.y1) + 1.3, 'rail');
  }
  // 長椅
  const benchGY = terrainH(BENCH.x, BENCH.z);
  colCap(BENCH.x - bax * 0.75, BENCH.z - baz * 0.75, BENCH.x + bax * 0.75, BENCH.z + baz * 0.75, 0.28, benchGY - 1, benchGY + 1.0, 'bench');
  // 老樹
  const treeGY = terrainH(TREE.x, TREE.z);
  colCircle(TREE.x, TREE.z, 0.95, treeGY - 1, treeGY + 8, 'oldtree');
  // 眺望台欄杆
  const ovY = terrainH(OVERLOOK.x, OVERLOOK.z);
  const ovDir = (() => { const dx = OVERLOOK.x - 11, dz = OVERLOOK.z + 20; const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; })();
  const ovRail = [OVERLOOK.x + ovDir[0] * 2.4 - ovDir[1] * 2.2, OVERLOOK.z + ovDir[1] * 2.4 + ovDir[0] * 2.2, OVERLOOK.x + ovDir[0] * 2.4 + ovDir[1] * 2.2, OVERLOOK.z + ovDir[1] * 2.4 - ovDir[0] * 2.2];
  colCap(ovRail[0], ovRail[1], ovRail[2], ovRail[3], 0.08, ovY - 2, ovY + 1.2, 'overlookRail');

  // ---------------------------------------------------------- 10. 燈籠位置、雪堆
  const lanternSpecs = [];
  // 雪堆：8 選 4，其中一個罩住 L5
  const moundCands = MOUND_CAND.map(([ds, lat]) => {
    const s = clamp(s5 + ds, 0, path0.len); const [px, pz] = path0.posAt(s); const [tx, tz] = path0.tanAt(s);
    return { x: px + (-tz) * lat, z: pz + tx * lat, s, lat, ok: true };
  }).filter(c => {
    const q = streamDist(c.x, c.z); if (q && q.d < halfWAt(q.s) + 2.5) return false;
    if (c.x < BOUNDS.x0 + 2 || c.x > BOUNDS.x1 - 2) return false;
    if (normalAt(c.x, c.z, _n).y < 0.8) return false;
    return !solidAt(c.x, c.z, 1.6);
  });
  const shuffled = moundCands.slice(); for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
  let chosenM = shuffled.slice(0, 4);
  if (!chosenM.some(c => Math.abs(c.lat) <= 2.6)) { const e = shuffled.find(c => Math.abs(c.lat) <= 2.6); if (e) chosenM[0] = e; }
  const eligible = chosenM.filter(c => Math.abs(c.lat) <= 2.6);
  const l5m = eligible.length ? eligible[Math.floor(R() * eligible.length)] : { ...pathPointBeside(14, -14, 2.3), lat: 2.3 };
  if (!chosenM.includes(l5m)) chosenM[0] = l5m;
  for (const d of LANTERN_DEF) {
    let x, z;
    if (d.id === 'L5') { x = l5m.x; z = l5m.z; }
    else if (d.id === 'L6') { x = L6pos.x; z = L6pos.z; }
    else if (d.fixed) { x = d.x; z = d.z; }
    else { const p = pathPointBeside(d.x, d.z, 2.3); x = p.x; z = p.z; }
    const q = path0.nearestAll(x, z);
    const [tx, tz] = path0.tanAt(q.s); const [px, pz] = path0.posAt(q.s);
    const yaw = Math.atan2(-(px - x), -(pz - z)); // 正面朝路
    const gy = terrainH(x, z);
    lanternSpecs.push({ id: d.id, x, z, gy, scale: d.scale, yaw, u: q.s / path0.len, tx, tz });
  }
  const lanternCols = lanternSpecs.map(L => colCircle(L.x, L.z, 0.48 * L.scale, L.gy - 1, L.gy + 1.75 * L.scale, 'lantern'));

  // ---------------------------------------------------------- 11. 斷枝（石階 S1 中段，2 種倒向）
  const brU = (flights[0].s0 + flights[0].s1) / 2;
  const branchInfo = (() => {
    const [px, pz] = path0.posAt(brU); const [tx, tz] = path0.tanAt(brU);
    const rx = -tz, rz = tx; const L = 3.6;
    const test = (side) => {
      const jit = RR(-0.17, 0.17);
      const c = Math.cos(jit), s = Math.sin(jit);
      const ux = (rx * c - rz * s) * side, uz = (rx * s + rz * c) * side; // 軸：指向粗端（倒向側）
      const cx = px + ux * (L / 2 - 0.6), cz = pz + uz * (L / 2 - 0.6);
      // 模擬往粗端方向拖 2.8 m
      let free = 0;
      for (let d = 0; d <= 2.8; d += 0.2) {
        const ax = cx + ux * (d - L / 2), az = cz + uz * (d - L / 2), bx = cx + ux * (d + L / 2), bz = cz + uz * (d + L / 2);
        let bad = false;
        for (let k = 0; k <= 8; k++) {
          const x = lerp(ax, bx, k / 8), z = lerp(az, bz, k / 8);
          if (x < BOUNDS.x0 + 0.5 || x > BOUNDS.x1 - 0.5) bad = true;
          const q = streamDist(x, z); if (q && q.d < halfWAt(q.s) + 0.8) bad = true;
          if (solidAt(x, z, 0.18)) bad = true;
          if (k === 8 && normalAt(x, z, _n).y < 0.7) bad = true;
        }
        if (bad) break; free = d;
      }
      return { side, ux, uz, cx, cz, free };
    };
    const opts = [test(-1), test(1)].sort(() => R() - 0.5);
    const good = opts.filter(o => o.free >= 2.6);
    return good.length ? good[0] : opts.sort((a, b) => b.free - a.free)[0];
  })();

  // ---------------------------------------------------------- 12. 圍巾候選落點（下風側灌木；預設風 西北→吹往東南）
  const scarfSpots = [];
  const shrubSpots = [];
  {
    const sL1 = lanternSpecs[0].u * path0.len, sL2 = lanternSpecs[1].u * path0.len;
    const anchorS = lerp(sL1, sL2, 0.45); const [axp, azp] = path0.posAt(anchorS);
    const base = Math.atan2(1, 1); // 指向 (+x,+z)
    const angs = [-0.85, -0.42, 0, 0.42, 0.85];
    const dists = [7, 9, 6.5, 10, 8];
    for (let k = 0; k < 5; k++) {
      let found = null;
      for (let tr = 0; tr < 14 && !found; tr++) {
        const a = base + angs[k] + (tr ? RR(-0.25, 0.25) : 0), dd = (tr ? RR(5, 12) : dists[k]) + RR(-0.8, 0.8);
        const x = axp + Math.cos(a) * dd, z = azp + Math.sin(a) * dd;
        if (!isWalkable(x, z)) continue;
        const q = streamDist(x, z); if (q && q.d < halfWAt(q.s) + 2) continue;
        const pd = path0.nearestAll(x, z).d; if (pd > 15 || pd < 2.2) continue;
        if (solidAt(x, z, 0.9)) continue;
        if (scarfSpots.some(p => Math.hypot(p.x - x, p.z - z) < 2.5)) continue;
        found = [x, z];
      }
      if (!found) { const [tx, tz] = path0.tanAt(anchorS); found = [axp + (-tz) * 4 + (k - 2) * tx * 2.5, azp + tx * 4 + (k - 2) * tz * 2.5]; }
      const sc = RR(0.85, 1.1);
      shrubSpots.push({ x: found[0], z: found[1], sc, scarf: true });
      scarfSpots.push(new V3(found[0], terrainH(found[0], found[1]) + 0.72 * sc, found[1]));
    }
  }
  for (const s of shrubSpots) colCircle(s.x, s.z, 0.32 * s.sc, -100, 100, 'shrub').y1 = terrainH(s.x, s.z) + 0.8;

  prog(0.3);

  // ---------------------------------------------------------- 13. 紋理（並行讀取；失敗就用純色）
  const solid = (r, g, b) => { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace; return t; };
  const flatN = () => { const t = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1); t.needsUpdate = true; return t; };
  const texNames = ['snow', 'granite', 'wood', 'bark', 'roof', 'plaster', 'steps'];
  const FALL = { snow: [222, 228, 236], granite: [132, 131, 130], wood: [104, 88, 72], bark: [62, 52, 46], roof: [72, 76, 84], plaster: [196, 192, 182], steps: [128, 128, 128] };
  const TX = {};
  let loaded = 0; const totalTex = texNames.length * 2 + 1;
  const ld = (name, srgb) => loadTexture(THREE, 'tex/' + name, { srgb, anisotropy: renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4 })
    .then(t => { loaded++; prog(0.3 + 0.35 * loaded / totalTex); return t; })
    .catch(() => { loaded++; return null; });
  await Promise.all([
    ...texNames.map(async n => {
      const [c, nn] = await Promise.all([ld(n + '_c', true), ld(n + '_n', false)]);
      TX[n] = { c: c || solid(...FALL[n]), n: nn || flatN(), real: !!c };
    }),
    ld('water_n', false).then(t => { TX.water = t || flatN(); }),
  ]);
  prog(0.66);

  // ---------------------------------------------------------- 14. 共用 uniforms 與材質修補
  const flPos = Array.from({ length: 8 }, () => new THREE.Vector4(0, -999, 0, 0));
  const U = {
    uT: { value: 0 }, uWind: { value: new THREE.Vector4(0.707, 0.707, 0.2, 0) },
    uSnowTex: { value: TX.snow.c }, uRockTex: { value: TX.granite.c },
    uFL: { value: flPos }, uFLR: { value: [10, 10, 10, 10, 10, 10, 15, 9] }, uFLCol: { value: new THREE.Color(...WARM) },
    uFogCol: { value: new THREE.Color(0.2, 0.25, 0.35) }, uFogD: { value: 0.0105 }, uFogH: { value: new THREE.Vector2(-4, 0.08) },
    uSpark: { value: new THREE.Color(0.6, 0.65, 0.75) },
  };
  function patch(mat, o = {}) {
    const defs = [];
    if (o.terrain) defs.push('#define TERRAIN');
    if (o.snow) defs.push('#define SNOWY');
    if (o.sway) defs.push('#define SWAY');
    if (o.emit) defs.push('#define EMITATTR');
    const local = { uSnowAmt: { value: o.snow || 0 }, uSnowLH: { value: new THREE.Vector2(o.lo ?? 0.35, o.hi ?? 0.7) }, uSnowTint: { value: new THREE.Color(1, 1, 1) } };
    mat.userData.local = local;
    const pre = defs.join('\n') + '\n';
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U, local);
      sh.vertexShader = pre + sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + VERT_PARS)
        .replace('#include <project_vertex>', '#include <project_vertex>\n' + VERT_MAIN);
      sh.fragmentShader = pre + sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + FRAG_PARS)
        .replace('#include <map_fragment>', '#include <map_fragment>\n' + FRAG_SNOW)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.8, snowK);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + FRAG_NRM)
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n#ifdef EMITATTR\ntotalEmissiveRadiance += vEmit;\n#endif')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + FRAG_LIGHT)
        .replace('#include <tonemapping_fragment>', FRAG_FOG + '\n#include <tonemapping_fragment>')
        .replace('#include <fog_fragment>', '');
    };
    mat.customProgramCacheKey = () => 'cs1|' + defs.join('|');
    return mat;
  }
  const std = (t, o = {}) => {
    const m = new THREE.MeshStandardMaterial({
      map: t ? t.c : null, normalMap: t ? t.n : null, roughness: o.rough ?? 0.9, metalness: o.metal ?? 0,
      color: o.color !== undefined ? new THREE.Color(o.color) : new THREE.Color(1, 1, 1), vertexColors: !!o.vc,
    });
    if (t) m.normalScale.set(o.ns ?? 1, o.ns ?? 1);
    return patch(m, o);
  };
  const M = {
    terrain: std(TX.snow, { terrain: true, rough: 0.86, ns: 0.9 }),
    granite: std(TX.granite, { snow: 1, lo: 0.42, hi: 0.72, ns: 1.0 }),
    steps: std(TX.steps, { snow: 0.35, lo: 0.55, hi: 0.95, ns: 0.9 }),
    wood: std(TX.wood, { snow: 1, lo: 0.5, hi: 0.78, ns: 0.9 }),
    bark: std(TX.bark, { snow: 1, lo: 0.25, hi: 0.6, ns: 1.0 }),
    barkSway: std(TX.bark, { snow: 1, lo: 0.25, hi: 0.6, ns: 1.0, sway: true }),
    roof: std(TX.roof, { snow: 1, lo: 0.42, hi: 0.66, ns: 0.9 }),
    plaster: std(TX.plaster, { snow: 1, lo: 0.6, hi: 0.85, ns: 0.8 }),
    snow: std(TX.snow, { snow: 1, lo: -3, hi: -2, rough: 0.85, ns: 0.6 }),
    foliage: std(null, { snow: 1, lo: 0.22, hi: 0.62, sway: true, color: 0x2c4238, rough: 0.95, vc: true }),
    shrub: std(null, { snow: 1, lo: 0.1, hi: 0.55, color: 0x34443a, rough: 0.95, vc: true }),
    window: std(null, { emit: true, color: 0x0d1118, rough: 0.25 }),
    metal: std(null, { snow: 0.6, lo: 0.55, hi: 0.85, color: 0x7a5a32, rough: 0.45, metal: 0.55 }),
    rope: std(null, { snow: 0.5, lo: 0.6, hi: 0.9, color: 0x8a7558, rough: 0.95 }),
    far: std(null, { snow: 0, color: 0xffffff, rough: 1, vc: true }),
  };
  M.foliage.side = THREE.DoubleSide; // 圓錐層是開口的，從下方看也要有面
  // 純色材質沒有貼圖時，FALL 顏色已經由 solid() 提供。紋理在世界座標 UV 下的大小：
  const TILE = { granite: 1.2, steps: 1.6, wood: 2.0, bark: 1.4, roof: 3.0, plaster: 2.6, snow: 4.0 };

  // ---------------------------------------------------------- 15. 幾何工具
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new V3(), _p = new V3();
  const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, order = 'YXZ') => {
    _e.set(rx, ry, rz, order); _q.setFromEuler(_e); return new THREE.Matrix4().compose(new V3(x, y, z), _q.clone(), new V3(sx, sy, sz));
  };
  function worldUV(g, tile) { // 三平面盒狀投影（世界座標）
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      let u, v;
      if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
      uv[i * 2] = u / tile; uv[i * 2 + 1] = v / tile;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  class Bin {
    constructor(tile, extra) { this.tile = tile; this.list = []; this.extra = extra || null; }
    add(geo, matrix, extraVals, keepUV) {
      let g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (matrix) g.applyMatrix4(matrix);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!keepUV || !g.attributes.uv) worldUV(g, this.tile);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k) && !(this.extra && this.extra[k])) g.deleteAttribute(k);
      if (this.extra) for (const [k, size] of Object.entries(this.extra)) {
        const v = (extraVals && extraVals[k]) || new Array(size).fill(0); const a = new Float32Array(g.attributes.position.count * size);
        for (let i = 0; i < g.attributes.position.count; i++) for (let c = 0; c < size; c++) a[i * size + c] = v[c];
        g.setAttribute(k, new THREE.BufferAttribute(a, size));
      }
      this.list.push(g); return g;
    }
    mesh(mat, cast = true, recv = true) {
      if (!this.list.length) return null;
      const g = mergeGeometries(this.list); g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false; m.updateMatrix(); return m;
    }
  }
  const B = {
    granite: new Bin(TILE.granite), steps: new Bin(TILE.steps), wood: new Bin(TILE.wood), bark: new Bin(TILE.bark),
    roof: new Bin(TILE.roof), plaster: new Bin(TILE.plaster), snow: new Bin(TILE.snow), window: new Bin(1, { aEmit: 3 }),
    core: new Bin(1, { aLi: 1 }),
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (rt, rb, h, seg = 8, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  const root = new THREE.Group(); root.name = 'world'; scene.add(root);
  const info = { drawEstimate: 0 };

  // ---------------------------------------------------------- 16. 地形網格
  {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(GN * GN * 3), uv = new Float32Array(GN * GN * 2), mk = new Float32Array(GN * GN * 2);
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
      const k = j * GN + i; pos[k * 3] = G0 + i; pos[k * 3 + 1] = HT[k]; pos[k * 3 + 2] = G0 + j;
      uv[k * 2] = (G0 + i) / TILE.snow; uv[k * 2 + 1] = (G0 + j) / TILE.snow; mk[k * 2] = MASK[k * 2]; mk[k * 2 + 1] = MASK[k * 2 + 1];
    }
    const idx = new Uint32Array((GN - 1) * (GN - 1) * 6); let o = 0;
    for (let j = 0; j < GN - 1; j++) for (let i = 0; i < GN - 1; i++) {
      const a = j * GN + i, b = a + 1, c = a + GN, d = c + 1;
      idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d;
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aMask', new THREE.BufferAttribute(mk, 2));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, M.terrain); m.receiveShadow = true; m.name = 'terrain'; root.add(m);
  }
  // 遠景地面（±500 m，10 m 間距；核心區下壓藏在地形下）
  {
    const N = 101, S0 = -500, st = 10;
    const g = new THREE.BufferGeometry(); const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = S0 + i * st, z = S0 + j * st, k = j * N + i;
      let y = farH(x, z); if (Math.abs(x) < 99 && Math.abs(z) < 99) y -= 18;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      const forest = sstep(0.45, 0.62, fbm(x * 0.012, z * 0.012, 3, 21));
      const c = lerp(0.78, 0.16, forest);
      col[k * 3] = c * 0.92; col[k * 3 + 1] = c * 0.95; col[k * 3 + 2] = c;
    }
    const idx = []; for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + 1, c = a + N, d = c + 1; idx.push(a, c, b, b, c, d); }
    g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, M.far); m.name = 'farGround'; root.add(m);
  }

  // ---------------------------------------------------------- 17. 溪水
  const waterMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uN: { value: TX.water }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uDeep: { value: new THREE.Color(0.012, 0.02, 0.03) } },
    vertexShader: `${FOG_VERT}
      attribute float aSpeed; varying vec2 vUv; varying vec3 vW; varying float vSp; varying float vFog;
      void main(){ vUv = uv; vSp = aSpeed; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vFog = csFog(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D uN; uniform float uT; uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uDeep; uniform vec3 uFogCol;
      uniform vec4 uFL[8]; uniform float uFLR[8]; uniform vec3 uFLCol;
      varying vec2 vUv; varying vec3 vW; varying float vSp; varying float vFog;
      void main(){
        float ph = fract(uT * 0.22); float ph2 = fract(uT * 0.22 + 0.5);
        vec2 uvA = vec2(vUv.x * 0.8, vUv.y - ph * vSp * 1.6);
        vec2 uvB = vec2(vUv.x * 0.8 + 0.37, vUv.y - ph2 * vSp * 1.6 + 0.21);
        float bl = abs(ph - 0.5) * 2.0;
        vec3 nA = texture2D(uN, uvA).xyz * 2.0 - 1.0, nB = texture2D(uN, uvB).xyz * 2.0 - 1.0;
        vec3 nC = texture2D(uN, vec2(vUv.x * 1.7 + 0.5, vUv.y * 2.3 - uT * vSp * 0.9)).xyz * 2.0 - 1.0;
        vec3 tn = normalize(mix(nB, nA, bl) + nC * 0.5);
        vec3 n = normalize(vec3(tn.x * 0.35, 1.0, tn.y * 0.35));
        vec3 V = normalize(cameraPosition - vW);
        float fr = 0.03 + 0.97 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
        vec3 R = reflect(-V, n);
        vec3 sky = mix(uHor, uZen, clamp(R.y, 0.0, 1.0));
        vec3 col = mix(uDeep, sky * 0.85, clamp(fr, 0.0, 1.0));
        // 燈火倒影（簡化）
        for (int i = 0; i < 8; i++) { vec4 L = uFL[i]; if (L.w > 0.001) { vec3 ld = L.xyz - vW; float d = length(ld); float sp = pow(max(dot(R, ld / d), 0.0), 60.0); col += uFLCol * L.w * sp * 0.35 / (1.0 + d * 0.15); } }
        float edge = min(vUv.x, 1.0 - vUv.x);
        float foam = smoothstep(0.08, 0.0, edge) * (0.5 + 0.5 * tn.x) + smoothstep(1.4, 2.4, vSp) * 0.25 * smoothstep(0.3, 0.9, tn.y + 0.5);
        col = mix(col, uHor * 1.1 + vec3(0.04), clamp(foam, 0.0, 0.7));
        col = mix(col, uFogCol, vFog);
        gl_FragColor = vec4(min(col, vec3(4.0)), 0.93);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
  {
    const cols = 5, pos = [], uv = [], spd = [], idx = [];
    let rows = 0;
    for (let i = 0; i < SN; i++) {
      const x = ss.X[i], z = ss.Z[i]; if (Math.abs(x) > 99 || Math.abs(z) > 99) continue;
      const [tx, tz] = stream.tanAt(i * stream.ds); const hw = sHalfW[i] + 0.2; const y = sLevel[i];
      for (let c = 0; c < cols; c++) {
        const f = c / (cols - 1) * 2 - 1; pos.push(x + (-tz) * f * hw, y, z + tx * f * hw); uv.push(c / (cols - 1), i * stream.ds / 3.0); spd.push(sSpeed[i]);
      }
      if (rows > 0) { const r0 = (rows - 1) * cols, r1 = rows * cols; for (let c = 0; c < cols - 1; c++) idx.push(r0 + c, r1 + c, r0 + c + 1, r0 + c + 1, r1 + c, r1 + c + 1); }
      rows++;
    }
    const g = new THREE.BufferGeometry(); g.setIndex(idx);
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aSpeed', new THREE.Float32BufferAttribute(spd, 1));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, waterMat); m.name = 'stream'; m.renderOrder = 1; root.add(m);
  }
  prog(0.7);

  // ---------------------------------------------------------- 18. 石階
  for (const F of flights) {
    for (let i = 0; i < F.n; i++) {
      const sm = F.s0 + (i + 0.5) * F.tread; const [x, z] = path0.posAt(sm); const [tx, tz] = path0.tanAt(sm);
      const top = F.h0 + (i + 0.5) * F.riser; const yaw = Math.atan2(-tx, -tz) + RR(-0.02, 0.02);
      B.steps.add(box(2.3 + RR(-0.06, 0.06), 0.55, F.tread + 0.06), mat4(x, top - 0.275, z, 0, yaw, 0));
    }
  }
  // 亭子地坪
  B.steps.add(box(3.6, 0.6, 3.6), mat4(pav.x, pav.top - 0.3, pav.z, 0, pav.yaw, 0));

  // ---------------------------------------------------------- 19. 石燈籠
  const lanternParts = (sc) => {
    const P = [];
    const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0] * sc, p[1] * sc)), seg);
    P.push([new THREE.CylinderGeometry(0.5 * sc, 0.52 * sc, 0.16 * sc, 7), 0.08 * sc]);
    P.push([lathe([[0.001, 0.16], [0.36, 0.16], [0.36, 0.24], [0.3, 0.33], [0.2, 0.36], [0.001, 0.36]], 6), 0]);
    P.push([new THREE.CylinderGeometry(0.12 * sc, 0.14 * sc, 0.56 * sc, 10), 0.64 * sc]);
    P.push([lathe([[0.001, 0.9], [0.18, 0.9], [0.33, 1.0], [0.34, 1.05], [0.001, 1.05]], 6), 0]);
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + Math.PI / 6; const g = box(0.07 * sc, 0.3 * sc, 0.07 * sc); g.translate(Math.cos(a) * 0.22 * sc, 1.2 * sc, Math.sin(a) * 0.22 * sc); P.push([g, 0]); }
    P.push([lathe([[0.001, 1.34], [0.5, 1.34], [0.53, 1.4], [0.42, 1.43], [0.25, 1.53], [0.12, 1.6], [0.08, 1.62], [0.001, 1.62]], 6), 0]);
    P.push([lathe([[0.001, 1.6], [0.07, 1.64], [0.085, 1.7], [0.05, 1.77], [0.001, 1.82]], 8), 0]);
    return P;
  };
  for (const L of lanternSpecs) {
    const rot = mat4(L.x, L.gy, L.z, 0, L.yaw, 0);
    for (const [g, dy] of lanternParts(L.scale)) { const gg = g.clone(); gg.translate(0, dy, 0); B.granite.add(gg, rot); }
    const core = new THREE.CylinderGeometry(0.17 * L.scale, 0.17 * L.scale, 0.29 * L.scale, 6); core.translate(0, 1.2 * L.scale, 0);
    B.core.add(core, rot, { aLi: [lanternSpecs.indexOf(L)] });
  }
  // ---------------------------------------------------------- 20. 房屋＋小屋
  const winGlow = []; // 婆婆家亮著的窗：{pos, nrm}
  function buildHouse(h, isKeeper) {
    const gy = terrainH(h.x, h.z) - 0.05; const T = mat4(h.x, gy, h.z, 0, h.yaw, 0);
    const add = (bin, g, m, ex) => bin.add(g, new THREE.Matrix4().multiplyMatrices(T, m), ex);
    const pitch = 0.62, ov = 0.45, rh = (h.d / 2) * Math.tan(pitch), wall0 = 0.42, top = wall0 + h.H;
    add(B.granite, box(h.w + 0.24, 0.62, h.d + 0.24), mat4(0, 0.11, 0));
    add(B.plaster, box(h.w, h.H, h.d), mat4(0, wall0 + h.H / 2, 0));
    // 山牆（三角形）
    const tri = new THREE.Shape(); tri.moveTo(-h.d / 2, 0); tri.lineTo(h.d / 2, 0); tri.lineTo(0, rh); tri.lineTo(-h.d / 2, 0);
    const tg = new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false });
    add(B.plaster, tg, mat4(-h.w / 2 + 0.1, top, 0, 0, Math.PI / 2, 0).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.1)));
    add(B.plaster, tg, mat4(h.w / 2 - 0.1, top, 0, 0, Math.PI / 2, 0).multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.1)));
    // 屋頂兩片＋積雪
    const sl = (h.d / 2 + ov) / Math.cos(pitch);
    for (const sg of [-1, 1]) {
      const cz = sg * (h.d / 2 + ov) / 2, cy = top + rh - ((h.d / 2 + ov) / 2) * Math.tan(pitch);
      const m = mat4(0, cy, cz, sg * pitch, 0, 0, 1, 1, 1, 'XYZ');
      add(B.roof, box(h.w + 2 * ov, 0.16, sl), m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.08, 0)));
      add(B.snow, box(h.w + 2 * ov - 0.12, 0.14, sl - 0.1), m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.22, -sg * 0.02)));
      add(B.wood, box(h.w + 2 * ov, 0.1, 0.12), mat4(0, top - (ov) * Math.tan(pitch) - 0.02, sg * (h.d / 2 + ov - 0.05), 0, 0, 0));
    }
    add(B.roof, box(h.w + 2 * ov + 0.1, 0.16, 0.24), mat4(0, top + rh + 0.12, 0));
    add(B.snow, box(h.w + 2 * ov, 0.12, 0.32), mat4(0, top + rh + 0.26, 0));
    // 角柱、橫樑
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(B.wood, box(0.2, h.H, 0.2), mat4(sx * (h.w / 2 - 0.05), wall0 + h.H / 2, sz * (h.d / 2 - 0.05)));
    add(B.wood, box(h.w + 0.1, 0.18, 0.12), mat4(0, top - 0.06, -h.d / 2 - 0.02));
    add(B.wood, box(h.w + 0.1, 0.18, 0.12), mat4(0, top - 0.06, h.d / 2 + 0.02));
    // 門
    add(B.wood, box(0.95, 1.85, 0.08), mat4(-h.w * 0.18, wall0 + 0.93, -h.d / 2 - 0.03));
    add(B.wood, box(1.15, 0.12, 0.14), mat4(-h.w * 0.18, wall0 + 1.92, -h.d / 2 - 0.05));
    add(B.granite, box(1.3, 0.2, 0.7), mat4(-h.w * 0.18, wall0 - 0.12, -h.d / 2 - 0.4));
    // 窗
    const wins = [[h.w * 0.24, 0, -1], [-h.w / 2, h.d * 0.0, 2], [h.w / 2, 0, 3], [0, 0, 1]];
    const litSet = new Set();
    if (isKeeper) { litSet.add(0); if (R() < 0.6) litSet.add(1); if (R() < 0.5) litSet.add(2); }
    wins.forEach((wd, k) => {
      let lx, lz, ry; if (wd[2] === -1) { lx = wd[0]; lz = -h.d / 2 - 0.03; ry = 0; } else if (wd[2] === 1) { lx = 0; lz = h.d / 2 + 0.03; ry = Math.PI; }
      else if (wd[2] === 2) { lx = -h.w / 2 - 0.03; lz = 0; ry = Math.PI / 2; } else { lx = h.w / 2 + 0.03; lz = 0; ry = -Math.PI / 2; }
      const wy = wall0 + h.H * 0.55; const lit = litSet.has(k);
      const shutter = !isKeeper && R() < 0.45;
      const wm = mat4(lx, wy, lz, 0, ry, 0);
      if (shutter) { add(B.wood, box(0.95, 0.85, 0.06), wm); }
      else {
        const e = lit ? [WARM[0] * 1.5, WARM[1] * 1.5, WARM[2] * 1.5] : [0, 0, 0];
        add(B.window, new THREE.PlaneGeometry(0.8, 0.7), new THREE.Matrix4().multiplyMatrices(wm, new THREE.Matrix4().makeRotationY(Math.PI)), { aEmit: e });
        add(B.wood, box(0.06, 0.72, 0.05), wm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.02)));
        add(B.wood, box(0.82, 0.05, 0.05), wm.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.02)));
        if (lit) {
          const wp = new V3(lx, wy, lz).applyMatrix4(T); const nn = new V3(0, 0, -1).applyAxisAngle(new V3(0, 1, 0), ry + h.yaw);
          winGlow.push({ pos: wp, nrm: nn });
        }
      }
      for (const [fx, fy, fw, fh] of [[0, 0.4, 1.0, 0.08], [0, -0.4, 1.1, 0.1], [-0.45, 0, 0.08, 0.8], [0.45, 0, 0.08, 0.8]])
        add(B.wood, box(fw, fh, 0.1), wm.clone().multiply(new THREE.Matrix4().makeTranslation(fx, fy, -0.03)));
    });
    // 煙囪
    if (isKeeper || R() < 0.6) {
      add(B.granite, box(0.55, rh + 1.3, 0.55), mat4(h.w * 0.28, top + (rh + 1.3) / 2 - 0.5, h.d * 0.18));
      add(B.snow, box(0.6, 0.1, 0.6), mat4(h.w * 0.28, top + rh + 0.85, h.d * 0.18));
    }
  }
  HOUSES.forEach(h => buildHouse(h, !!h.keeper));
  {
    const h = SHED; const gy = terrainH(h.x, h.z) - 0.05; const T = mat4(h.x, gy, h.z, 0, h.yaw, 0);
    const add = (bin, g, m) => bin.add(g, new THREE.Matrix4().multiplyMatrices(T, m));
    add(B.wood, box(h.w, 2.0, 0.1), mat4(0, 1.0, h.d / 2));
    add(B.wood, box(0.1, 2.0, h.d), mat4(-h.w / 2, 1.0, 0)); add(B.wood, box(0.1, 2.0, h.d), mat4(h.w / 2, 1.0, 0));
    for (const sx of [-1, 1]) add(B.wood, box(0.14, 1.75, 0.14), mat4(sx * (h.w / 2), 0.87, -h.d / 2));
    add(B.roof, box(h.w + 0.6, 0.12, h.d + 0.7), mat4(0, 2.1, 0, -0.2, 0, 0, 1, 1, 1, 'XYZ'));
    add(B.snow, box(h.w + 0.5, 0.12, h.d + 0.55), mat4(0, 2.23, 0, -0.2, 0, 0, 1, 1, 1, 'XYZ'));
    for (let r = 0; r < 4; r++) for (let c = 0; c < 6; c++) {
      const g = cyl(0.11, 0.11, h.d - 0.5, 7); add(B.bark, g, mat4(-h.w / 2 + 0.35 + c * 0.42, 0.13 + r * 0.22, 0.1, Math.PI / 2, 0, 0, 1, 1, 1, 'XYZ'));
    }
  }
  // ---------------------------------------------------------- 21. 亭子
  const pavGroup = { chimesLocal: null };
  {
    const T = mat4(pav.x, pav.top, pav.z, 0, pav.yaw, 0);
    const add = (bin, g, m) => bin.add(g, new THREE.Matrix4().multiplyMatrices(T, m));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      add(B.wood, cyl(0.12, 0.13, 2.35, 8), mat4(sx * 1.35, 1.175, sz * 1.35));
      add(B.granite, cyl(0.2, 0.24, 0.18, 8), mat4(sx * 1.35, 0.09, sz * 1.35));
    }
    for (const sg of [-1, 1]) { add(B.wood, box(3.0, 0.2, 0.16), mat4(0, 2.3, sg * 1.35)); add(B.wood, box(0.16, 0.2, 3.0), mat4(sg * 1.35, 2.3, 0)); }
    // 低欄（兩側）
    add(B.wood, box(0.1, 0.08, 2.7), mat4(-1.35 * pavSideToPath, 0.55, 0));
    // 屋頂：外圈 ±2.3@2.45 → 中圈 ±1.4@2.95 → 頂 3.55
    const rg = new THREE.BufferGeometry(); const P = [];
    const ring = (r, y) => [[-r, y, -r], [r, y, -r], [r, y, r], [-r, y, r]];
    const o = ring(2.3, 2.45), mid = ring(1.4, 2.95), ap = [0, 3.55, 0];
    for (let k = 0; k < 4; k++) {
      const a = o[k], b = o[(k + 1) % 4], c = mid[(k + 1) % 4], d = mid[k];
      P.push(...a, ...c, ...b, ...a, ...d, ...c, ...d, ...ap, ...c);
    }
    rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.computeVertexNormals();
    // 確保法線朝外上
    const n = rg.attributes.normal; if (n.getY(0) < 0) { for (let i = 0; i < P.length; i += 9) { for (let c = 0; c < 3; c++) { const t = P[i + 3 + c]; P[i + 3 + c] = P[i + 6 + c]; P[i + 6 + c] = t; } } rg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); rg.computeVertexNormals(); }
    add(B.roof, rg, new THREE.Matrix4());
    const under = box(4.5, 0.06, 4.5); add(B.wood, under, mat4(0, 2.42, 0));
    add(B.wood, cyl(0.05, 0.09, 0.35, 6), mat4(0, 3.68, 0));
    pavGroup.T = T;
  }
  // ---------------------------------------------------------- 22. 木橋
  {
    const T = mat4(BR.cx, 0, BR.cz, 0, Math.atan2(-BR.ax, -BR.az), 0); // local −z = 橋軸 +a
    const add = (bin, g, m) => bin.add(g, new THREE.Matrix4().multiplyMatrices(T, m));
    const nP = Math.round(2 * BR.halfL / 0.3);
    for (let i = 0; i < nP; i++) {
      const a = -BR.halfL + (i + 0.5) * (2 * BR.halfL / nP); const y = deckTop(a) - 0.06 - 0.035;
      add(B.wood, box(2.0, 0.07, 0.27), mat4(RR(-0.03, 0.03), y, -a, 0, RR(-0.025, 0.025), 0));
    }
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const a0 = -BR.halfL - 0.3 + k * (2 * BR.halfL + 0.6) / segs, a1 = a0 + (2 * BR.halfL + 0.6) / segs, am = (a0 + a1) / 2;
      const y0 = deckTop(a0) - 0.25, y1 = deckTop(a1) - 0.25; const len = Math.hypot(a1 - a0, y1 - y0); const ang = Math.atan2(y1 - y0, a1 - a0);
      for (const sg of [-1, 1]) add(B.wood, box(0.18, 0.24, len + 0.02), mat4(sg * 0.72, (y0 + y1) / 2, -am, ang, 0, 0, 1, 1, 1, 'XYZ'));
      add(B.snow, box(1.9, 0.07, len + 0.03), mat4(0, (y0 + y1) / 2 + 0.25 - 0.035, -am, ang, 0, 0, 1, 1, 1, 'XYZ'));
    }
    const postA = [-BR.halfL, -BR.halfL / 3, BR.halfL / 3, BR.halfL];
    for (const sg of [-1, 1]) {
      for (const a of postA) add(B.wood, box(0.13, 1.15, 0.13), mat4(sg * 0.98, deckTop(a) + 0.5, -a));
      for (let k = 0; k < postA.length - 1; k++) {
        const a0 = postA[k], a1 = postA[k + 1];
        for (const hh of [0.95, 0.5]) {
          const y0 = deckTop(a0) + hh, y1 = deckTop(a1) + hh, len = Math.hypot(a1 - a0, y1 - y0), ang = Math.atan2(y1 - y0, a1 - a0);
          add(B.wood, box(0.09, 0.09, len + 0.1), mat4(sg * 0.98, (y0 + y1) / 2, -(a0 + a1) / 2, ang, 0, 0, 1, 1, 1, 'XYZ'));
        }
      }
    }
    // 橋台石
    for (const sg of [-1, 1]) {
      const a = sg * (BR.halfL - 0.5); const top = deckTop(a) - 0.3; const bot = BR.water - 0.8;
      add(B.granite, box(2.6, top - bot, 1.3), mat4(0, (top + bot) / 2, -a));
    }
  }
  // ---------------------------------------------------------- 23. 長椅
  {
    const T = mat4(BENCH.x, benchGY, BENCH.z, 0, benchYaw, 0);
    const add = (bin, g, m) => bin.add(g, new THREE.Matrix4().multiplyMatrices(T, m));
    for (const sx of [-0.62, 0.62]) add(B.granite, box(0.18, 0.42, 0.42), mat4(sx, 0.21, 0));
    for (let k = 0; k < 3; k++) add(B.wood, box(1.7, 0.05, 0.13), mat4(0, 0.445, -0.15 + k * 0.145));
    for (const sx of [-0.62, 0.62]) add(B.wood, box(0.07, 0.5, 0.07), mat4(sx, 0.68, 0.2, -0.12, 0, 0, 1, 1, 1, 'XYZ'));
    for (const hy of [0.7, 0.86]) add(B.wood, box(1.7, 0.11, 0.04), mat4(0, hy, 0.23 + (hy - 0.7) * 0.12, -0.12, 0, 0, 1, 1, 1, 'XYZ'));
  }
  // ---------------------------------------------------------- 24. 眺望台欄杆
  {
    const [ax, az, bx, bz] = ovRail; const n = 4;
    for (let k = 0; k < n; k++) { const t = k / (n - 1); const x = lerp(ax, bx, t), z = lerp(az, bz, t); B.wood.add(box(0.12, 1.1, 0.12), mat4(x, terrainH(x, z) + 0.45, z, 0, 0, 0)); }
    const yaw = Math.atan2(-(bx - ax), -(bz - az)); const len = Math.hypot(bx - ax, bz - az);
    for (const hh of [0.5, 0.95]) B.wood.add(box(0.08, 0.08, len), mat4((ax + bx) / 2, (terrainH(ax, az) + terrainH(bx, bz)) / 2 + hh, (az + bz) / 2, 0, yaw, 0));
  }
  // ---------------------------------------------------------- 25. 山頂老樹（＋鐘、鐘繩）
  const ropeTop = new V3(ROPE.x, treeGY + 3.55, ROPE.z);
  {
    const bin = B.bark;
    const branch = (p0, p1, r0, r1, seg = 7) => {
      const d = new V3().subVectors(p1, p0); const len = d.length();
      const g = cyl(r1, r0, len, seg); g.translate(0, len / 2, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.clone().normalize());
      bin.add(g, new THREE.Matrix4().compose(p0, q, new V3(1, 1, 1)));
    };
    const base = new V3(TREE.x, treeGY - 0.3, TREE.z);
    const trunkPts = [base, new V3(TREE.x + 0.2, treeGY + 1.4, TREE.z - 0.1), new V3(TREE.x - 0.15, treeGY + 2.9, TREE.z + 0.15), new V3(TREE.x + 0.1, treeGY + 4.4, TREE.z)];
    const tr = [0.95, 0.78, 0.6, 0.42];
    for (let k = 0; k < 3; k++) branch(trunkPts[k], trunkPts[k + 1], tr[k], tr[k + 1], 10);
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + 0.3; branch(new V3(TREE.x + Math.cos(a) * 0.4, treeGY + 0.5, TREE.z + Math.sin(a) * 0.4), new V3(TREE.x + Math.cos(a) * 1.5, treeGY - 0.25, TREE.z + Math.sin(a) * 1.5), 0.32, 0.12, 6); }
    // 掛鐘的枝：往鐘繩方向
    const bellLimbStart = new V3(TREE.x - 0.1, treeGY + 2.8, TREE.z + 0.1);
    const toR = new V3(ROPE.x - TREE.x, 0, ROPE.z - TREE.z).normalize();
    const limbMid = new V3(ROPE.x - toR.x * 0.9, treeGY + 3.5, ROPE.z - toR.z * 0.9);
    const limbEnd = new V3(ROPE.x + toR.x * 1.1, treeGY + 4.1, ROPE.z + toR.z * 1.1);
    branch(bellLimbStart, limbMid, 0.32, 0.2, 8); branch(limbMid, limbEnd, 0.2, 0.08, 7);
    ropeTop.set(ROPE.x, treeGY + 3.66, ROPE.z);
    const rngT = (a, b) => a + (b - a) * hashI(Math.floor(a * 100), Math.floor(b * 100), 77);
    const limbs = [[0.9, 4.2, 0.6, 3.6, 6.6, -1.0, 0.24], [-0.4, 4.3, -2.6, 4.3, 7.0, -0.6, 0.22], [2.2, 3.7, 1.4, 5.1, 6.0, 1.4, 0.2], [-2.0, 3.4, 1.2, 4.0, 5.6, 2.4, 0.18], [0.2, 4.4, 0, 0.6, 7.6, 0.3, 0.2]];
    for (const [ex, ey, ez, fx, fy, fz, r] of limbs) {
      const s0 = new V3(TREE.x, treeGY + ey - 0.8, TREE.z);
      const p1 = new V3(TREE.x + ex, treeGY + ey + 0.6, TREE.z + ez);
      const p2 = new V3(TREE.x + fx, treeGY + fy, TREE.z + fz);
      branch(s0, p1, r, r * 0.65, 7); branch(p1, p2, r * 0.65, 0.05, 6);
      for (let k = 0; k < 3; k++) {
        const t = 0.35 + k * 0.2; const q = new V3().lerpVectors(p1, p2, t);
        const dir = new V3(rngT(k + ex, -1) * 2 - 1, 0.6 + rngT(k, ey) * 0.5, rngT(ez, k + 3) * 2 - 1).normalize().multiplyScalar(1.2 + rngT(k, fz) * 0.8);
        branch(q, q.clone().add(dir), r * 0.3, 0.02, 5);
      }
    }
  }
  const bellObj = new THREE.Group(); bellObj.position.copy(ropeTop); root.add(bellObj);
  const bellPivot = new THREE.Group(); bellObj.add(bellPivot);
  {
    const prof = [[0.001, 0.0], [0.05, -0.02], [0.09, -0.08], [0.11, -0.2], [0.13, -0.3], [0.17, -0.36], [0.18, -0.38], [0.15, -0.37], [0.1, -0.3], [0.08, -0.12], [0.04, -0.04], [0.001, -0.03]].map(p => new THREE.Vector2(p[0], p[1]));
    const bg = new THREE.LatheGeometry(prof, 18);
    const bm = new THREE.Mesh(bg, M.metal); bm.position.y = -0.22; bm.castShadow = true; bellPivot.add(bm);
    const hang = new THREE.Mesh(cyl(0.012, 0.012, 0.24, 5), M.rope); hang.position.y = -0.1; bellPivot.add(hang);
  }
  const ropeLen0 = ropeTop.y - 0.62 - (treeGY + 0.55);
  const ropeMesh = new THREE.Mesh(cyl(0.018, 0.018, 1, 6), M.rope); ropeMesh.castShadow = true; root.add(ropeMesh);
  const ropeEnd = new V3(ROPE.x, treeGY + 0.55, ROPE.z);
  const ropeKnot = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), M.rope); root.add(ropeKnot);

  // ---------------------------------------------------------- 26. 樹（InstancedMesh）、灌木、岩石
  const coniferGeo = (() => {
    const parts = []; const colors = [];
    const tiers = 5;
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers; const r = lerp(0.42, 0.1, t) * 1.0, y0 = 0.18 + t * 0.78, hh = 0.3 - t * 0.08;
      const g = new THREE.ConeGeometry(r, hh, 9, 1, true); g.translate(0, y0 + hh / 2, 0);
      const ng = g.toNonIndexed(); parts.push(ng);
    }
    const g = mergeGeometries(parts); g.computeVertexNormals();
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const v = 0.75 + 0.5 * hashI(Math.floor(p.getX(i) * 50), Math.floor(p.getZ(i) * 50), Math.floor(p.getY(i) * 50)); c[i * 3] = v * 0.95; c[i * 3 + 1] = v; c[i * 3 + 2] = v * 0.97; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    // 底面封口（讓下方不透光）
    return g;
  })();
  const trunkGeo = (() => { const g = cyl(0.02, 0.035, 0.4, 6); g.translate(0, 0.2, 0); const n = g.toNonIndexed(); worldUV(n, 0.1); return n; })();
  const deadGeo = (() => {
    const parts = [];
    const seg = (p0, p1, r0, r1) => { const d = new V3().subVectors(p1, p0); const len = d.length(); const g = cyl(r1, r0, len, 5); g.translate(0, len / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize())); g.translate(p0.x, p0.y, p0.z); parts.push(g.toNonIndexed()); };
    seg(new V3(0, -0.05, 0), new V3(0.02, 0.55, 0), 0.05, 0.03); seg(new V3(0.02, 0.55, 0), new V3(-0.01, 1, 0.01), 0.03, 0.005);
    const br = [[0.3, 0.2, 0.0, 0.62], [0.45, -0.15, 0.2, 0.55], [0.55, 0.05, -0.22, 0.5], [0.68, -0.2, -0.1, 0.4], [0.75, 0.18, 0.15, 0.35]];
    for (const [h, dx, dz, l] of br) { const p0 = new V3(0, h, 0); seg(p0, new V3(dx * l * 2, h + l * 0.6, dz * l * 2), 0.018, 0.004); }
    const g = mergeGeometries(parts); g.computeVertexNormals(); worldUV(g, 0.12); return g;
  })();
  const shrubGeo = (() => {
    const parts = []; for (let k = 0; k < 4; k++) { const g = new THREE.IcosahedronGeometry(0.42 - k * 0.05, 1); g.scale(1, 0.75, 1); g.translate(Math.cos(k * 2.1) * 0.22 * (k > 0), 0.3 + k * 0.08, Math.sin(k * 2.1) * 0.22 * (k > 0)); parts.push(g.index ? g.toNonIndexed() : g); }
    const g = mergeGeometries(parts); g.computeVertexNormals();
    const p = g.attributes.position; const c = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const v = 0.7 + 0.5 * hashI(i, 3, 9); c[i * 3] = v; c[i * 3 + 1] = v; c[i * 3 + 2] = v; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g;
  })();
  const rockGeo = (() => {
    const g = new THREE.IcosahedronGeometry(1, 2); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 0.78 + 0.45 * fbm(x * 1.3 + 4, z * 1.3 + y * 0.7, 3, 5);
      p.setXYZ(i, x * k, Math.max(y * k * 0.62, -0.3), z * k);
    }
    const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals(); worldUV(n, 0.8); return n;
  })();
  const trees = [], deads = [], rocks = [], shrubs = shrubSpots.slice();
  const occ = new Map(); const okey = (x, z) => Math.floor(x / 2) * 100003 + Math.floor(z / 2);
  const farFrom = (x, z, d) => { for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const a = occ.get(okey(x + i * 2, z + j * 2)); if (a) for (const p of a) if ((p[0] - x) ** 2 + (p[1] - z) ** 2 < d * d) return false; } return true; };
  const mark = (x, z) => { const k = okey(x, z); let a = occ.get(k); if (!a) occ.set(k, a = []); a.push([x, z]); };
  const keepClear = (x, z, extra = 0) => {
    const qp = path0.nearest(x, z, 6); if (qp && qp.d < 4.2 + extra) return false;
    const qs = stream.nearestAll(x, z); if (qs.d < halfWAt(qs.s) + 2.4 + extra) return false;
    for (const h of [...HOUSES, SHED]) if (Math.hypot(x - h.x, z - h.z) < Math.max(h.w, h.d) / 2 + 3.2 + extra) return false;
    for (const L of lanternSpecs) if (Math.hypot(x - L.x, z - L.z) < 2.8 + extra) return false;
    for (const c of chosenM) if (Math.hypot(x - c.x, z - c.z) < 2.8 + extra) return false;
    if (Math.hypot(x - pav.x, z - pav.z) < 5 + extra) return false;
    if (Math.hypot(x - BENCH.x, z - BENCH.z) < 3.5 + extra) return false;
    if (Math.hypot(x - 0.8, z + 60.8) < 9 + extra) return false;
    if (Math.hypot(x - OVERLOOK.x, z - OVERLOOK.z) < 5 + extra) return false;
    { // 斷枝與它被拖走的範圍保持淨空
      const ax = branchInfo.cx - branchInfo.ux * 2.5, az = branchInfo.cz - branchInfo.uz * 2.5, vx = branchInfo.ux * 8.5, vz = branchInfo.uz * 8.5;
      const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1);
      if (Math.hypot(x - ax - vx * t, z - az - vz * t) < 2.4 + extra) return false;
    }
    for (const s of scarfSpots) if (Math.hypot(x - s.x, z - s.z) < 2 + extra) return false;
    if (Math.hypot(x - FOX_START[0], z - FOX_START[1]) < 3.5 + extra) return false;
    return true;
  };
  const treeTarget = quality === 'high' ? 1000 : 700;
  for (let tries = 0; tries < 26000 && trees.length < treeTarget; tries++) {
    const x = RR(-98, 98), z = RR(-98, 98);
    const ax = Math.abs(x);
    let dens = 0.24 + 0.76 * sstep(12, 32, ax);
    if (z > 48 && z < 80 && ax < 34) dens *= 0.25;   // 村子空地
    if (z > 80) dens *= sstep(30, 60, ax) * 0.8;     // 南邊山谷視野
    if (z < -70 && ax < 30) dens *= 0.4;
    dens *= 0.55 + 0.45 * fbm(x * 0.04, z * 0.04, 2, 33);
    if (R() > dens) continue;
    if (!keepClear(x, z)) continue;
    if (!farFrom(x, z, 2.3)) continue;
    const gy = terrainH(x, z); if (gy < -30) continue;
    const dead = R() < 0.09;
    const h = dead ? RR(4, 7.5) : RR(5.5, 12.5) * (ax > 45 ? 1.15 : 1);
    (dead ? deads : trees).push({ x, z, gy, h, yaw: R() * Math.PI * 2, w: RR(0.85, 1.15), lean: RR(-0.04, 0.04) });
    mark(x, z);
  }
  for (let tries = 0; tries < 4000 && shrubs.length < 60; tries++) {
    const x = RR(-45, 45), z = RR(-76, 76); if (!keepClear(x, z, -1.6) || !farFrom(x, z, 1.5)) continue;
    shrubs.push({ x, z, sc: RR(0.7, 1.3) }); mark(x, z);
  }
  for (let tries = 0; tries < 6000 && rocks.length < 80; tries++) {
    let x, z;
    if (rocks.length < 26) { // 溪邊
      const s = R() * stream.len; const [sx, sz] = stream.posAt(s); const [tx, tz] = stream.tanAt(s);
      const off = (R() < 0.5 ? -1 : 1) * (halfWAt(s) + RR(0.2, 1.6)); x = sx + (-tz) * off; z = sz + tx * off;
      if (Math.abs(x) > 95 || Math.abs(z) > 95) continue;
      if (Math.hypot(x - BR.cx, z - BR.cz) < 6) continue;
      rocks.push({ x, z, gy: terrainH(x, z), sc: RR(0.35, 0.8), yaw: R() * 6.28, bank: true }); continue;
    }
    x = RR(-60, 60); z = RR(-80, 80);
    if (!keepClear(x, z, -0.8) || !farFrom(x, z, 2.0)) continue;
    rocks.push({ x, z, gy: terrainH(x, z), sc: RR(0.4, 1.35), yaw: R() * 6.28 }); mark(x, z);
  }
  const inWalk = (x, z, m = 3) => x > BOUNDS.x0 - m && x < BOUNDS.x1 + m && z > BOUNDS.z0 - m && z < BOUNDS.z1 + m;
  for (const t of trees) if (inWalk(t.x, t.z)) colCircle(t.x, t.z, 0.2 + 0.022 * t.h * t.w, t.gy - 1, t.gy + t.h, 'tree');
  for (const t of deads) if (inWalk(t.x, t.z)) colCircle(t.x, t.z, 0.16 + 0.02 * t.h, t.gy - 1, t.gy + t.h, 'dead');
  for (const r of rocks) if (!r.bank && inWalk(r.x, r.z)) colCircle(r.x, r.z, 0.78 * r.sc, r.gy - 1, r.gy + 0.7 * r.sc, 'rock');
  for (const s of shrubs) if (!s.scarf && inWalk(s.x, s.z)) colCircle(s.x, s.z, 0.3 * s.sc, terrainH(s.x, s.z) - 1, terrainH(s.x, s.z) + 0.8, 'shrub');
  const mkInst = (geo, mat, list, fn, cast = true) => {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length)); const m = new THREE.Matrix4();
    list.forEach((t, i) => { fn(t, m); im.setMatrixAt(i, m); }); im.count = list.length; im.instanceMatrix.needsUpdate = true;
    im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere(); root.add(im); return im;
  };
  const treeM = (t, m) => m.compose(new V3(t.x, t.gy - 0.15, t.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(t.lean, t.yaw, t.lean * 0.7)), new V3(t.h * 0.42 * t.w, t.h, t.h * 0.42 * t.w));
  const trunkIM = mkInst(trunkGeo, M.barkSway, trees, (t, m) => m.compose(new V3(t.x, t.gy - 0.15, t.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(t.lean, t.yaw, t.lean * 0.7)), new V3(t.h * 0.9 * t.w, t.h, t.h * 0.9 * t.w)));
  const folIM = mkInst(coniferGeo, M.foliage, trees, treeM);
  const deadIM = mkInst(deadGeo, M.barkSway, deads, (t, m) => m.compose(new V3(t.x, t.gy - 0.1, t.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(t.lean, t.yaw, 0)), new V3(t.h * t.w, t.h, t.h * t.w)));
  const shrubIM = mkInst(shrubGeo, M.shrub, shrubs, (s, m) => m.compose(new V3(s.x, terrainH(s.x, s.z) - 0.08, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s.x * 3.1, 0)), new V3(s.sc, s.sc, s.sc)));
  const rockIM = mkInst(rockGeo, M.granite, rocks, (r, m) => m.compose(new V3(r.x, r.gy - 0.12 * r.sc, r.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, r.yaw, 0)), new V3(r.sc, r.sc, r.sc)));
  info.trees = trees.length; info.deadTrees = deads.length; info.rocks = rocks.length; info.shrubs = shrubs.length;
  prog(0.8);

  // ---------------------------------------------------------- 27. 合併靜態網格
  const granMesh = B.granite.mesh(M.granite); root.add(granMesh);
  const stepsMesh = B.steps.mesh(M.steps, false, true); root.add(stepsMesh);
  root.add(B.wood.mesh(M.wood)); root.add(B.bark.mesh(M.bark));
  root.add(B.roof.mesh(M.roof)); root.add(B.plaster.mesh(M.plaster));
  root.add(B.snow.mesh(M.snow)); root.add(B.window.mesh(M.window, false, false));
  // 燈芯（火袋內壁）：自訂材質，依燈亮度發光
  const LN = 10;
  const lvU = { value: new Array(LN).fill(0) }, phU = { value: Array.from({ length: LN }, () => R() * 100) };
  const coreMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uLv: lvU, uPh: phU },
    vertexShader: `${FOG_VERT} attribute float aLi; varying float vLi; varying float vFog; varying vec3 vN; varying vec3 vW;
      void main(){ vLi = aLi; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normal; vFog = csFog(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uLv[${LN}]; uniform float uPh[${LN}]; uniform float uT; uniform vec3 uFogCol; varying float vLi; varying float vFog; varying vec3 vN; varying vec3 vW;
      void main(){
        int i = int(vLi + 0.5); float lv = uLv[i]; float ph = uPh[i];
        float fl = 0.86 + 0.08 * sin(uT * 13.0 + ph) + 0.06 * sin(uT * 21.0 + ph * 1.7);
        vec3 soot = vec3(0.025, 0.022, 0.02);
        vec3 hot = vec3(1.0, 0.52, 0.2) * 2.2 * fl;
        vec3 c = mix(soot, hot, clamp(lv, 0.0, 1.0));
        c = mix(c, uFogCol, vFog * (1.0 - lv * 0.6));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  root.add(B.core.mesh(coreMat, false, false));

  // ---------------------------------------------------------- 28. 火焰與光暈（合併公告板：燈 0..6、提示 7、窗 8）
  const glowMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uLv: lvU, uPh: phU },
    vertexShader: `${FOG_VERT}
      attribute vec3 aC; attribute vec2 aK; attribute vec3 aI;
      uniform float uLv[${LN}]; uniform float uPh[${LN}]; uniform float uT; uniform vec4 uWind;
      varying vec2 vK; varying float vA; varying float vType; varying float vFog;
      void main(){
        int i = int(aI.x + 0.5); float lv = uLv[i]; float ph = uPh[i];
        float fl = 0.85 + 0.1 * sin(uT * 13.0 + ph) + 0.07 * sin(uT * 23.0 + ph * 1.7) + 0.05 * sin(uT * 7.3 + ph * 0.3);
        vec4 mv; vType = aI.y; vK = aK;
        if (aI.y < 0.5) {
          vec3 toC = cameraPosition - aC; toC.y = 0.0; toC = normalize(toC + vec3(1e-4, 0.0, 0.0));
          vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toC));
          float h = aI.z * 2.0 * (0.75 + 0.3 * fl) * sqrt(lv);
          float w = aI.z * (0.85 + 0.15 * fl) * sqrt(lv);
          float up = aK.y * 0.5 + 0.5;
          vec3 p = aC + right * aK.x * w + vec3(0.0, 1.0, 0.0) * (up * h - 0.25 * h);
          p.xz += uWind.xy * uWind.z * up * up * h * 0.45;
          mv = viewMatrix * vec4(p, 1.0);
        } else {
          mv = viewMatrix * vec4(aC, 1.0);
          mv.xy += aK * aI.z * (0.92 + 0.08 * fl);
          mv.z += min(0.45, aI.z * 0.4);
        }
        vA = lv * fl;
        vFog = csFog(aC);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec2 vK; varying float vA; varying float vType; varying float vFog;
      void main(){
        vec3 c;
        if (vType < 0.5) {
          float y = vK.y * 0.5 + 0.5;
          float x = vK.x / max(0.08, 1.0 - y * 0.85);
          float core = exp(-(x * x * 5.0 + (vK.y + 0.35) * (vK.y + 0.35) * 2.2));
          float shape = smoothstep(1.0, 0.55, abs(x)) * smoothstep(1.0, 0.7, vK.y) * smoothstep(-1.0, -0.6, vK.y);
          core *= shape;
          c = mix(vec3(1.0, 0.38, 0.08), vec3(1.0, 0.86, 0.6), core * core) * core * 3.0;
        } else if (vType < 1.5) {
          float r2 = dot(vK, vK);
          float g = exp(-r2 * 5.0) * 0.32 + exp(-r2 * 20.0) * 0.28;
          c = vec3(1.0, 0.58, 0.28) * g * smoothstep(1.0, 0.8, sqrt(r2));
        } else {
          float r2 = dot(vK, vK);
          c = vec3(1.0, 0.62, 0.3) * exp(-r2 * 6.0) * 0.35 * smoothstep(1.0, 0.8, sqrt(r2));
        }
        c *= vA * (1.0 - vFog);
        gl_FragColor = vec4(min(c, vec3(6.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const glowEntries = [];
  lanternSpecs.forEach((L, i) => {
    const fp = new V3(L.x, L.gy + 1.2 * L.scale, L.z);
    glowEntries.push([fp, i, 0, 0.055 * L.scale]);
    glowEntries.push([fp, i, 1, (L.id === 'L7' ? 1.9 : 1.15) * L.scale]);
  });
  glowEntries.push([new V3(l5m.x, terrainH(l5m.x, l5m.z) + 0.35, l5m.z), 7, 2, 1.3]);
  for (const w of winGlow) glowEntries.push([w.pos.clone().addScaledVector(w.nrm, 0.05), 8, 1, 0.9]);
  {
    const C = [], K = [], I = [], idx = [];
    glowEntries.forEach(([p, li, type, size], e) => {
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      for (const k of corners) { C.push(p.x, p.y, p.z); K.push(k[0], k[1]); I.push(li, type, size); }
      const b = e * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    const g = new THREE.BufferGeometry(); g.setIndex(idx);
    g.setAttribute('position', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(K, 2)); g.setAttribute('aI', new THREE.Float32BufferAttribute(I, 3));
    g.boundingSphere = new THREE.Sphere(new V3(0, 0, 0), 400);
    const m = new THREE.Mesh(g, glowMat); m.frustumCulled = false; m.renderOrder = 5; root.add(m);
  }
  lvU.value[8] = winGlow.length ? 1 : 0;

  // ---------------------------------------------------------- 29. 斷枝
  const branchObj = new THREE.Group(); root.add(branchObj);
  {
    const L = 3.6; const bin = new Bin(TILE.bark); const fol = [];
    const seg = (p0, p1, r0, r1) => { const d = new V3().subVectors(p1, p0); const len = d.length(); const g = cyl(r1, r0, len, 7); g.translate(0, len / 2, 0); bin.add(g, new THREE.Matrix4().compose(p0, new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()), new V3(1, 1, 1))); };
    // 沿 local +x：粗端在 +L/2
    seg(new V3(L / 2, 0, 0), new V3(0, 0.02, 0.05), 0.15, 0.1); seg(new V3(0, 0.02, 0.05), new V3(-L / 2, 0.04, -0.05), 0.1, 0.03);
    for (let k = 0; k < 6; k++) {
      const x = L / 2 - 0.6 - k * 0.5; const sd = k % 2 ? 1 : -1; const p0 = new V3(x, 0.02, 0); const p1 = new V3(x - 0.45, 0.12 + 0.1 * (k % 3), sd * (0.5 + 0.1 * k));
      seg(p0, p1, 0.045, 0.012);
      const fg = new THREE.ConeGeometry(0.22, 0.6, 7, 1, true); fg.rotateZ(Math.PI / 2); fg.scale(1, 0.55, 1);
      fg.applyMatrix4(new THREE.Matrix4().compose(p1.clone().lerp(p0, 0.3), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.atan2(p1.z - p0.z, -(p1.x - p0.x)), 0)), new V3(1, 1, 1)));
      fol.push(fg.toNonIndexed());
    }
    const bm = bin.mesh(M.bark); bm.matrixAutoUpdate = true; branchObj.add(bm);
    const fg = mergeGeometries(fol); fg.computeVertexNormals(); const c = new Float32Array(fg.attributes.position.count * 3).fill(0.9); fg.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const fm = new THREE.Mesh(fg, M.foliage.clone()); fm.material.onBeforeCompile = M.shrub.onBeforeCompile; fm.material.customProgramCacheKey = M.shrub.customProgramCacheKey;
    fm.castShadow = true; branchObj.add(fm);
  }
  const brState = { cx: branchInfo.cx, cz: branchInfo.cz, ux: branchInfo.ux, uz: branchInfo.uz, cx0: branchInfo.cx, cz0: branchInfo.cz };
  const brCol = colCap(0, 0, 0, 0, 0.17, -100, 100, 'branch', true);
  const brEnds = () => [brState.cx - brState.ux * 1.8, brState.cz - brState.uz * 1.8, brState.cx + brState.ux * 1.8, brState.cz + brState.uz * 1.8];
  function placeBranch() {
    const [ax, az, bx, bz] = brEnds();
    const ya = heightAt(ax, az) + 0.1, yb = heightAt(bx, bz) + 0.14, ym = heightAt(brState.cx, brState.cz) + 0.12;
    const yc = Math.max((ya + yb) / 2, ym - 0.05);
    branchObj.position.set(brState.cx, yc, brState.cz);
    const yaw = Math.atan2(-brState.uz, brState.ux); const pitch = Math.atan2(yb - ya, 3.6);
    branchObj.rotation.set(0, yaw, pitch, 'YXZ');
    brCol.ax = ax; brCol.az = az; brCol.bx = bx; brCol.bz = bz;
    brCol.y0 = Math.min(ya, yb) - 0.5; brCol.y1 = Math.max(ya, yb) + 0.4;
  }
  placeBranch();
  const branchValid = (cx, cz) => {
    const ax = cx - brState.ux * 1.8, az = cz - brState.uz * 1.8, bx = cx + brState.ux * 1.8, bz = cz + brState.uz * 1.8;
    for (let k = 0; k <= 9; k++) {
      const x = lerp(ax, bx, k / 9), z = lerp(az, bz, k / 9);
      if (x < BOUNDS.x0 + 0.3 || x > BOUNDS.x1 - 0.3 || z < BOUNDS.z0 + 0.3 || z > BOUNDS.z1 - 0.3) return false;
      const q = streamDist(x, z); if (q && q.d < halfWAt(q.s) + 0.6) return false;
      if (solidAt(x, z, 0.16, undefined, brCol)) return false;
    }
    // 不能「穿過」石階：兩端與中點的高度落差不能突變（卡在階邊）
    const hA = heightAt(ax, az), hB = heightAt(bx, bz), hM = heightAt(cx, cz);
    if (hM > Math.max(hA, hB) + 0.6) return false;
    return Math.hypot(cx - brState.cx0, cz - brState.cz0) < 7;
  };

  // ---------------------------------------------------------- 30. 雪堆
  const moundObjs = chosenM.map((c, idx) => {
    const isL = c === l5m; const s = RR(0.92, 1.08);
    const g = new THREE.SphereGeometry(1, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); const k = 1 + 0.08 * fbm(x * 2 + idx * 7, z * 2 + y, 3, 13); p.setXYZ(i, x * k, y * k, z * k); }
    g.computeVertexNormals(); worldUV(g, TILE.snow);
    const m = new THREE.Mesh(g, M.snow); const gy = terrainH(c.x, c.z);
    const rad = 1.4 * s, hh = 1.75 * s;
    m.position.set(c.x, gy - 0.05, c.z); m.scale.set(rad, hh, rad * RR(0.9, 1.1)); m.rotation.y = R() * 6.28; m.castShadow = true; m.receiveShadow = true; root.add(m);
    const col = colCircle(c.x, c.z, rad * 0.88, gy - 1, gy + hh, 'mound'); // 靜態格子內，用 on 開關
    let find = null, findObj = null;
    if (!isL && R() < 0.65) {
      find = R() < 0.5 ? 'pinecone' : 'bell';
      findObj = find === 'pinecone' ? new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 7), M.bark) : new THREE.Mesh(new THREE.LatheGeometry([[0.001, 0], [0.04, -0.01], [0.05, -0.07], [0.06, -0.1], [0.001, -0.1]].map(q => new THREE.Vector2(q[0], q[1])), 10), M.metal);
      findObj.position.set(c.x + 0.25, gy + (find === 'bell' ? 0.12 : 0.05), c.z - 0.1); findObj.rotation.set(find === 'pinecone' ? 1.3 : 0.4, R() * 6, 0); findObj.visible = false; root.add(findObj);
    }
    const obj = {
      position: new V3(c.x, gy, c.z), hasLantern: isL, done: false, find, radius: rad, k: 0,
      dig(k) {
        k = clamp(k, 0, 1); this.k = k;
        m.scale.set(rad * lerp(1, 1.28, k), hh * lerp(1, 0.1, k), rad * lerp(1, 1.28, k));
        col.on = k < 0.72;
        if (findObj) findObj.visible = k > 0.6;
        if (isL) { lanternObjs[4].buried = k < 0.85; }
        if (k >= 1) this.done = true;
      },
      setHint(k) { if (isL) lvU.value[7] = clamp(k, 0, 1) * 0.9; },
    };
    return obj;
  });

  // ---------------------------------------------------------- 31. 亭子動態：屋簷積雪（可落下）＋風鈴
  const cornice = (() => {
    const parts = [];
    for (let k = 0; k < 4; k++) { const g = box(4.5, 0.14, 0.42); g.translate(0, 0, -2.12); g.rotateY(k * Math.PI / 2); parts.push(g.toNonIndexed()); }
    const g = mergeGeometries(parts); worldUV(g, TILE.snow);
    const m = new THREE.Mesh(g, M.snow); m.position.set(pav.x, pav.top + 2.5, pav.z); m.rotation.y = pav.yaw; m.castShadow = true; root.add(m);
    return { m, state: 'up', t: 0, vy: 0 };
  })();
  const eavesPoints = [];
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; const lx = Math.cos(a) * 2.2, lz = Math.sin(a) * 2.2; const x = pav.x + lx * pav.c + lz * pav.s, z = pav.z - lx * pav.s + lz * pav.c; eavesPoints.push(new V3(x, heightAt(x, z), z)); }
  const chimeLocal = new V3(pavSideToPath * 2.0, 2.33, 0); // 掛在靠路那一側的屋簷下
  const chimeGroup = new THREE.Group(); root.add(chimeGroup);
  chimeGroup.position.copy(chimeLocal).applyMatrix4(pavGroup.T);
  const chimeTop = new THREE.Mesh(cyl(0.1, 0.1, 0.03, 12), M.wood); chimeGroup.add(chimeTop);
  const tubeGeo = cyl(0.012, 0.012, 1, 8); tubeGeo.translate(0, -0.5, 0);
  const tubes = new THREE.InstancedMesh(tubeGeo, M.metal, 5); chimeGroup.add(tubes);
  const tubeLen = [0.42, 0.36, 0.31, 0.27, 0.23].map(x => x * RR(0.95, 1.05));
  const tubeAng = new Float32Array(5), tubeVel = new Float32Array(5), tubePh = Array.from({ length: 5 }, () => R() * 6.28);
  const clapper = new THREE.Mesh(cyl(0.035, 0.035, 0.015, 10), M.wood); clapper.position.y = -0.28; chimeGroup.add(clapper);
  const sail = new THREE.Mesh(box(0.08, 0.14, 0.008), M.wood); sail.position.y = -0.46; chimeGroup.add(sail);
  const chimeStr = { cur: 0, target: 0.2, iced: true, impulse: 0, lastHit: new Float32Array(5) };
  const pavilionPillar = (() => { let best = pillarPts[0], bd = Infinity; for (const p of pillarPts) { const d = path0.nearestAll(p.x, p.z).d; if (d < bd) { bd = d; best = p; } } return best.clone(); })();

  // ---------------------------------------------------------- 32. 天空、遠山、山下燈火
  const PAL = {
    zen: [new THREE.Color('#4b5f88'), new THREE.Color('#0b1424')], hor: [new THREE.Color('#9fb3cf'), new THREE.Color('#1b2740')],
    glow: [new THREE.Color(0.55, 0.38, 0.40), new THREE.Color(0, 0, 0)],
  };
  const toScene = (c, exp) => new THREE.Color(invAces(c.r) * 0.6 / exp, invAces(c.g) * 0.6 / exp, invAces(c.b) * 0.6 / exp);
  const EXPO = [0.92, 1.0];
  const skyMat = new THREE.ShaderMaterial({
    uniforms: { uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() }, uGlowDir: { value: new V3(-0.85, 0.05, -0.5).normalize() },
      uStars: { value: 0 }, uCloud: { value: 1 }, uT: U.uT, uCloudCol: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uZen; uniform vec3 uHor; uniform vec3 uGlow; uniform vec3 uGlowDir; uniform float uStars; uniform float uCloud; uniform float uT; uniform vec3 uCloudCol; varying vec3 vD;
      float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
      float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); float a = fract(sin(dot(i, vec2(127.1,311.7)))*43758.5453), b = fract(sin(dot(i+vec2(1,0), vec2(127.1,311.7)))*43758.5453), c = fract(sin(dot(i+vec2(0,1), vec2(127.1,311.7)))*43758.5453), d = fract(sin(dot(i+vec2(1,1), vec2(127.1,311.7)))*43758.5453); return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }
      float fb(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }
      void main(){
        vec3 d = normalize(vD); float h = d.y;
        vec3 col = mix(uHor, uZen, pow(clamp(h, 0.0, 1.0), 0.55));
        if (h < 0.0) col = uHor * (1.0 + h * 0.6);
        col += uGlow * pow(max(dot(d, uGlowDir), 0.0), 5.0) * (1.0 - smoothstep(0.0, 0.4, h));
        // 星
        vec3 p = d * 220.0; vec3 cell = floor(p); float r = h3(cell);
        if (r > 0.993 && uStars > 0.001) {
          vec3 o = vec3(h3(cell + 1.3), h3(cell + 2.7), h3(cell + 4.1));
          float dd = length(fract(p) - o);
          float tw = 0.75 + 0.25 * sin(uT * (1.0 + r * 3.0) + r * 50.0);
          col += vec3(0.8, 0.86, 1.0) * smoothstep(0.16, 0.0, dd) * (r - 0.993) * 160.0 * tw * uStars * smoothstep(0.02, 0.2, h);
        }
        // 雲層（下雪時厚，結尾散開）
        vec2 cp = d.xz / (h + 0.12) * 1.3 + vec2(uT * 0.004, uT * 0.002);
        float cl = fb(cp);
        float cover = smoothstep(0.32 - uCloud * 0.5, 0.75, cl) * uCloud * smoothstep(-0.05, 0.1, h);
        col = mix(col, uCloudCol * (0.85 + 0.3 * cl), clamp(cover, 0.0, 0.95));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 32, 16), skyMat); sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);
  const mtnMat = new THREE.ShaderMaterial({
    uniforms: { uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uHaze: { value: 1 }, uLight: { value: 1 } },
    vertexShader: 'attribute vec2 aLH; varying vec2 vLH; void main(){ vLH = aLH; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 uHor; uniform vec3 uZen; uniform float uHaze; uniform float uLight; varying vec2 vLH;
      void main(){
        float layer = vLH.x; float hgt = vLH.y;
        vec3 dark = mix(uZen * 0.55, uHor * 0.55, 0.35);
        vec3 snowy = mix(uHor * 0.95, vec3(0.7, 0.75, 0.85) * uLight * 0.5, 0.25);
        vec3 c = mix(dark, snowy, smoothstep(0.55, 0.95, hgt) * 0.8);
        float haze = clamp(0.35 + layer * 0.25 + uHaze * 0.45 - hgt * 0.15, 0.0, 0.96);
        c = mix(c, uHor, haze);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide,
  });
  {
    const pos = [], lh = [], idx = []; const segs = 220; let base = 0;
    [[560, 70, 120, 0], [650, 110, 190, 1], [760, 160, 260, 2]].forEach(([rad, h0, h1, layer]) => {
      for (let i = 0; i <= segs; i++) {
        const a = i / segs * Math.PI * 2;
        const n = fbm(Math.cos(a) * 3 + layer * 10, Math.sin(a) * 3, 5, 40 + layer);
        const ridge = 1 - Math.abs(fbm(Math.cos(a) * 7 + layer, Math.sin(a) * 7, 3, 50) * 2 - 1);
        let top = lerp(h0, h1, n * 0.7 + ridge * 0.3);
        const southness = Math.max(0, Math.sin(a)); // +z 南方山谷（遠山較低）
        top *= 1 - 0.35 * southness * (layer === 0 ? 1 : 0.5);
        const x = Math.cos(a) * rad, z = Math.sin(a) * rad;
        pos.push(x, -120, z, x, top, z); lh.push(layer / 2, 0, layer / 2, 1);
        if (i > 0) { const b = base + (i - 1) * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
      base += (segs + 1) * 2;
    });
    const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aLH', new THREE.Float32BufferAttribute(lh, 2));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mtnMat); m.renderOrder = -5; root.add(m);
  }
  // 山下遠方的燈（結尾一扇扇亮起）
  const valleyMat = new THREE.ShaderMaterial({
    uniforms: { uEnd: { value: 0 }, uPix: { value: 1 }, uT: U.uT },
    vertexShader: `attribute float aT; attribute float aS; uniform float uEnd; uniform float uPix; uniform float uT; varying float vA;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); float on = smoothstep(aT, aT + 0.04, uEnd);
        vA = on * (0.85 + 0.15 * sin(uT * 1.3 + aT * 80.0)); gl_PointSize = clamp(aS * uPix * 900.0 / -mv.z, 1.5, 7.0 * uPix); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying float vA; void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); float g = exp(-r * 6.0) + 0.4 * exp(-r * 1.6);
      gl_FragColor = vec4(vec3(1.0, 0.6, 0.26) * g * vA * 1.6, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const valleyView = new V3(10, -12, 260);
  {
    const P = [], T = [], S = []; const clusters = [];
    for (let c = 0; c < 8; c++) clusters.push([RR(-220, 240), RR(150, 380), RR(8, 22), Math.floor(RR(12, 34))]);
    const all = [];
    for (const [cx, cz, rr, n] of clusters) for (let k = 0; k < n; k++) { const a = R() * 6.28, d = Math.sqrt(R()) * rr; all.push([cx + Math.cos(a) * d, cz + Math.sin(a) * d]); }
    for (let k = 0; k < 40; k++) all.push([RR(-300, 300), RR(120, 420)]);
    const summit = new V3(0, 20, -62);
    all.sort((a, b) => Math.hypot(a[0] - summit.x, a[1] - summit.z) - Math.hypot(b[0] - summit.x, b[1] - summit.z));
    all.forEach(([x, z], i) => { P.push(x, farH(x, z) + 1.5, z); T.push(0.28 + 0.62 * (i / all.length) + RR(-0.04, 0.04)); S.push(RR(0.6, 1.3)); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(T, 1)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 1));
    g.computeBoundingSphere();
    const m = new THREE.Points(g, valleyMat); m.renderOrder = 2; root.add(m);
    info.valleyLights = all.length;
  }

  // ---------------------------------------------------------- 33. 飄雪粒子
  const SNOW_MAX = 7000;
  const snowCount = { high: 6000, low: 3500, compat: 2500 };
  const snowMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uCam: { value: new V3() }, uBox: { value: new V3(44, 26, 44) }, uOff: { value: new V3() }, uSize: { value: 0.05 }, uPix: { value: 1 },
      uAlpha: { value: 1 }, uCol: { value: new THREE.Color(0.8, 0.84, 0.92) }, uBeacon: { value: new THREE.Vector4(0, -999, 0, 0) } },
    vertexShader: `${FOG_VERT}
      attribute vec3 aR; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uOff; uniform float uSize; uniform float uPix; uniform float uT;
      uniform vec4 uFL[8]; uniform float uFLR[8]; uniform vec3 uFLCol; uniform vec3 uCol; uniform vec4 uBeacon; uniform float uAlpha;
      varying vec3 vC; varying float vA;
      void main(){
        vec3 p = position * uBox + uOff * (0.75 + 0.5 * aR.y);
        p.x += sin(uT * 0.9 + aR.z * 6.28) * 0.35; p.z += cos(uT * 0.7 + aR.z * 5.0) * 0.35;
        vec3 b = uCam - uBox * 0.5; p = b + mod(p - b, uBox);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float dist = -mv.z;
        gl_PointSize = clamp(uSize * (0.55 + aR.x) * uPix * 900.0 / max(dist, 0.1), 1.0, 26.0 * uPix);
        vec3 c = uCol;
        vec3 w = vec3(0.0);
        for (int i = 0; i < 8; i++) { vec4 L = uFL[i]; if (L.w > 0.001) { vec3 dv = L.xyz - p; float d2 = dot(dv, dv); float att = clamp(1.0 - d2 / (uFLR[i] * uFLR[i] * 0.5), 0.0, 1.0); w += L.w * att * att / max(d2, 0.4); } }
        c += uFLCol * w * 0.22;
        float bd = length(p.xz - uBeacon.xz); float by = p.y - uBeacon.y;
        c += vec3(1.0, 0.68, 0.36) * uBeacon.w * smoothstep(1.4, 0.2, bd) * smoothstep(-0.5, 1.5, by) * (1.0 - smoothstep(10.0, 26.0, by)) * 1.2;
        vec3 edge = abs(p - uCam) / (uBox * 0.5);
        float fade = 1.0 - smoothstep(0.75, 1.0, max(max(edge.x, edge.y), edge.z));
        vA = fade * smoothstep(0.25, 0.9, dist) * uAlpha * (0.55 + 0.45 * aR.x);
        float fg = csFog(p); c = mix(c, uFogCol, fg * 0.85);
        vC = c;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec3 vC; varying float vA; void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; float a = smoothstep(1.0, 0.2, r) * vA; gl_FragColor = vec4(min(vC, vec3(3.0)), a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false,
  });
  const snowGeo = new THREE.BufferGeometry();
  {
    const P = new Float32Array(SNOW_MAX * 3), A = new Float32Array(SNOW_MAX * 3);
    for (let i = 0; i < SNOW_MAX * 3; i++) { P[i] = R(); A[i] = R(); }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(P, 3)); snowGeo.setAttribute('aR', new THREE.BufferAttribute(A, 3));
    snowGeo.boundingSphere = new THREE.Sphere(new V3(), 1e5);
  }
  const snowPts = new THREE.Points(snowGeo, snowMat); snowPts.frustumCulled = false; snowPts.renderOrder = 8; root.add(snowPts);

  // ---------------------------------------------------------- 34. 腳印（InstancedMesh，乘法混合）
  const FP_MAX = 700;
  const fpGeo = new THREE.PlaneGeometry(1, 1); fpGeo.rotateX(-Math.PI / 2);
  const fpData = new Float32Array(FP_MAX * 4).fill(0); for (let i = 0; i < FP_MAX; i++) fpData[i * 4] = -1e6;
  const fpAttr = new THREE.InstancedBufferAttribute(fpData, 4); fpGeo.setAttribute('aFp', fpAttr);
  const fpMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uNow: { value: 0 }, uLife: { value: 150 }, uShade: { value: new THREE.Color(0.55, 0.62, 0.78) } },
    vertexShader: `${FOG_VERT} attribute vec4 aFp; varying vec4 vFp; varying vec2 vUv; varying float vFog;
      void main(){ vFp = aFp; vUv = uv; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vFog = csFog(w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uNow; uniform float uLife; uniform vec3 uShade; varying vec4 vFp; varying vec2 vUv; varying float vFog;
      float el(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c) / r; return smoothstep(1.0, 0.55, dot(d, d)); }
      void main(){
        vec2 p = vUv * 2.0 - 1.0;   // y = +1 朝前（腳尖）
        if (vFp.w < 0.0) p.x = -p.x;
        float a;
        if (vFp.y < 0.5) { // 狐狸爪印：掌墊＋四趾
          a = el(p, vec2(0.0, -0.25), vec2(0.38, 0.32));
          a = max(a, el(p, vec2(-0.36, 0.22), vec2(0.17, 0.2))); a = max(a, el(p, vec2(0.36, 0.22), vec2(0.17, 0.2)));
          a = max(a, el(p, vec2(-0.13, 0.55), vec2(0.16, 0.2))); a = max(a, el(p, vec2(0.13, 0.55), vec2(0.16, 0.2)));
        } else {           // 婆婆的靴印：鞋底＋鞋跟
          a = el(p, vec2(0.0, 0.32), vec2(0.62, 0.55)); a = max(a, el(p, vec2(0.0, -0.58), vec2(0.5, 0.36)));
          a *= 0.85 + 0.15 * step(0.5, fract((p.y + 1.0) * 6.0));
        }
        float age = uNow - vFp.x;
        float life = clamp(1.0 - smoothstep(uLife * 0.3, uLife, age), 0.0, 1.0) * smoothstep(-0.1, 0.25, age);
        a *= vFp.z * life * (1.0 - vFog);
        gl_FragColor = vec4(mix(vec3(1.0), uShade, clamp(a, 0.0, 1.0)), 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const fpIM = new THREE.InstancedMesh(fpGeo, fpMat, FP_MAX);
  { const z = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < FP_MAX; i++) fpIM.setMatrixAt(i, z); }
  fpIM.frustumCulled = false; fpIM.renderOrder = 3; root.add(fpIM);
  let fpNext = 0;

  // ---------------------------------------------------------- 35. 引導光柱
  const beaconMat = new THREE.ShaderMaterial({
    uniforms: { uT: U.uT, uOn: { value: 0 }, uSnow: { value: 1 }, uC: { value: new V3() } },
    vertexShader: 'varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uT; uniform float uOn; uniform float uSnow; uniform vec3 uC; varying vec3 vW; varying vec3 vN;
      float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        float a = atan(vW.z - uC.z, vW.x - uC.x); float y = vW.y - uC.y;
        vec2 g = vec2(a * 4.0, (y + uT * 1.1) * 3.0); vec2 cell = floor(g); vec2 f = fract(g) - 0.5;
        float h = hh(cell); vec2 o = vec2(hh(cell + 3.1), hh(cell + 7.7)) - 0.5;
        float sp = step(0.72, h) * smoothstep(0.22, 0.0, length(f - o * 0.5));
        float vert = smoothstep(0.0, 1.5, y) * (1.0 - smoothstep(5.0, 26.0, y));
        float facing = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
        float k = (sp * 0.8 + 0.03 * facing * facing) * vert * uOn * uSnow;
        gl_FragColor = vec4(vec3(1.0, 0.7, 0.4) * k, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 30, 18, 1, true), beaconMat); beacon.visible = false; beacon.renderOrder = 6; beacon.frustumCulled = false; root.add(beacon);
  const beaconState = { id: null, on: 0, target: 0, pos: new V3() };

  // ---------------------------------------------------------- 36. 燈光
  const hemi = new THREE.HemisphereLight(0xffffff, 0x808080, 1); scene.add(hemi);
  const dir = new THREE.DirectionalLight(0xffffff, 1); dir.castShadow = false;
  dir.shadow.mapSize.set(1024, 1024); const sc = dir.shadow.camera; sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 1; sc.far = 160;
  dir.shadow.bias = -0.0006; dir.shadow.normalBias = 0.04;
  scene.add(dir); scene.add(dir.target);
  const PL_N = 3;
  const plights = Array.from({ length: PL_N }, () => { const l = new THREE.PointLight(new THREE.Color(...WARM), 0, 10, 2); l.castShadow = false; scene.add(l); return { l, idx: -1, fade: 0 }; });
  scene.fog = new THREE.FogExp2(0x445566, 0.0105);

  // ---------------------------------------------------------- 37. 燈籠物件
  const lanternObjs = lanternSpecs.map((L, i) => {
    const o = {
      id: L.id, position: new V3(L.x, L.gy + 1.2 * L.scale, L.z), base: new V3(L.x, L.gy, L.z), u: L.u, scale: L.scale, yaw: L.yaw,
      radius: 0.48 * L.scale, lit: 0, buried: L.id === 'L5', real: 0,
      setLit(k) { this.lit = clamp(k, 0, 1); lvU.value[i] = this.lit; },
    };
    return o;
  });
  lanternSpecs.forEach((L, i) => { flPos[i].set(L.x, L.gy + 1.2 * L.scale, L.z, 0); U.uFLR.value[i] = L.id === 'L7' ? 15 : 10; });
  const hutWin = winGlow[0] ? winGlow[0].pos.clone().addScaledVector(winGlow[0].nrm, 0.6) : new V3(8, 1.5, 63);
  flPos[7].set(hutWin.x, hutWin.y, hutWin.z, winGlow.length ? 0.7 + 0.25 * winGlow.length : 0); U.uFLR.value[7] = 8;
  const LANT_I = (L) => (L.id === 'L7' ? 8 : 4);

  // ---------------------------------------------------------- 38. 環境狀態
  const state = { time: 0, ending: 0, windT: new V3(0.707, 0, 0.707), windS: 0.2, wind: new V3(0.707, 0, 0.707), windCur: 0.2, snowOff: new V3(), quality: quality };
  const exposureNow = () => lerp(EXPO[0], EXPO[1], state.time);
  const tmpC = new THREE.Color(), tmpC2 = new THREE.Color();
  function applyPalette() {
    const k = state.time, e = state.ending; const ex = exposureNow();
    if (renderer) renderer.toneMappingExposure = ex;
    const zen = toScene(tmpC.copy(PAL.zen[0]).lerp(PAL.zen[1], k), ex);
    const hor = toScene(tmpC2.copy(PAL.hor[0]).lerp(PAL.hor[1], k), ex);
    hor.lerp(new THREE.Color(hor.r * 0.8, hor.g * 0.85, hor.b * 0.95), e * 0.5);
    skyMat.uniforms.uZen.value.copy(zen); skyMat.uniforms.uHor.value.copy(hor);
    skyMat.uniforms.uGlow.value.copy(PAL.glow[0]).multiplyScalar(0.18 * (1 - k) * (1 - k));
    skyMat.uniforms.uCloudCol.value.copy(hor).lerp(zen, 0.45).multiplyScalar(0.95);
    skyMat.uniforms.uCloud.value = 1 - sstep(0.05, 0.6, e);
    skyMat.uniforms.uStars.value = sstep(0.25, 0.8, e) + 0.0;
    U.uFogCol.value.copy(hor).multiplyScalar(0.97);
    U.uFogD.value = lerp(lerp(0.0105, 0.0125, k), 0.0036, sstep(0.0, 0.6, e));
    scene.fog.color.copy(U.uFogCol.value); scene.fog.density = U.uFogD.value;
    mtnMat.uniforms.uHor.value.copy(hor); mtnMat.uniforms.uZen.value.copy(zen); mtnMat.uniforms.uHaze.value = lerp(1, 0.25, sstep(0, 0.7, e)); mtnMat.uniforms.uLight.value = lerp(1, 0.35, k);
    waterMat.uniforms.uZen.value.copy(zen); waterMat.uniforms.uHor.value.copy(hor);
    // 光：黃昏的天光 → 夜裡的冷光
    hemi.color.setRGB(lerp(0.62, 0.30, k), lerp(0.70, 0.38, k), lerp(0.86, 0.62, k));
    hemi.groundColor.setRGB(lerp(0.30, 0.07, k), lerp(0.32, 0.08, k), lerp(0.38, 0.12, k));
    hemi.intensity = lerp(1.35, 0.42, k) * (1 + 0.15 * e);
    dir.color.setRGB(lerp(0.72, 0.55, k), lerp(0.78, 0.65, k), lerp(0.95, 0.95, k));
    dir.intensity = lerp(0.85, 0.22, k) * (1 + 0.4 * e);
    state.sunDir = new V3(lerp(-0.75, 0.35, k), lerp(0.32, 0.78, k), lerp(-0.35, 0.45, k)).normalize();
    snowMat.uniforms.uCol.value.setRGB(lerp(0.62, 0.16, k), lerp(0.66, 0.2, k), lerp(0.76, 0.3, k));
    snowMat.uniforms.uAlpha.value = 1 - sstep(0.0, 0.35, e);
    beaconMat.uniforms.uSnow.value = 1 - sstep(0.0, 0.3, e);
    U.uSpark.value.setRGB(lerp(0.5, 0.12, k), lerp(0.55, 0.15, k), lerp(0.65, 0.24, k));
    fpMat.uniforms.uShade.value.setRGB(lerp(0.55, 0.45, k), lerp(0.62, 0.52, k), lerp(0.78, 0.7, k));
    valleyMat.uniforms.uEnd.value = e;
  }
  applyPalette();

  // ---------------------------------------------------------- 39. 後製與畫質
  let composer = null, bloom = null, clampPass = null;
  let hdrOK = false;
  if (renderer) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    try { hdrOK = !!(renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')); } catch (e) { hdrOK = false; }
  }
  if (camera && camera.far < 2400) { camera.far = 2400; camera.updateProjectionMatrix(); }
  const size = { w: 1, h: 1 };
  function buildComposer() {
    if (composer || !renderer || !hdrOK) return;
    try {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      clampPass = new ShaderPass(ClampShader); composer.addPass(clampPass);
      bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.55, 1.05); composer.addPass(bloom);
      composer.addPass(new OutputPass());
    } catch (e) { composer = null; }
  }
  function setQuality(name) {
    if (!['high', 'low', 'compat'].includes(name)) name = 'high';
    if (name !== 'compat' && renderer && !hdrOK) name = 'compat';
    state.quality = name; world.quality = name;
    const sh = name === 'high';
    if (renderer) { renderer.shadowMap.enabled = sh; renderer.shadowMap.needsUpdate = true; }
    dir.castShadow = sh;
    snowGeo.setDrawRange(0, snowCount[name]);
    if (name !== 'compat') buildComposer();
    if (bloom) bloom.strength = name === 'high' ? 0.42 : 0.36;
    scene.traverse(o => { const m = o.material; if (!m) return; (Array.isArray(m) ? m : [m]).forEach(mm => { mm.needsUpdate = true; }); });
    resize(size.w, size.h);
  }
  function resize(w, h) {
    size.w = Math.max(1, w | 0); size.h = Math.max(1, h | 0);
    const pr = renderer ? renderer.getPixelRatio() : 1;
    snowMat.uniforms.uPix.value = pr * size.h / 900; valleyMat.uniforms.uPix.value = pr * size.h / 900;
    if (composer) {
      composer.setPixelRatio(pr); composer.setSize(size.w, size.h);
      if (bloom) { const f = state.quality === 'high' ? 1 : 0.5; bloom.setSize(Math.max(2, size.w * pr * f), Math.max(2, size.h * pr * f)); }
    }
  }

  // ---------------------------------------------------------- 40. 每幀
  const _f = new V3();
  let lastFocus = new V3(8, 0, 62);
  function update(dt, t, focusPos) {
    dt = clamp(dt || 0, 0, 0.1);
    U.uT.value = t;
    if (focusPos) lastFocus.copy(focusPos);
    // 風
    state.windCur = lerp(state.windCur, state.windS, 1 - Math.exp(-dt * 3));
    state.wind.lerp(state.windT, 1 - Math.exp(-dt * 2)).normalize();
    U.uWind.value.set(state.wind.x, state.wind.z, state.windCur, 0);
    // 雪：風＋下落
    const ws = 0.8 + 4.2 * state.windCur;
    state.snowOff.x += state.wind.x * ws * dt; state.snowOff.z += state.wind.z * ws * dt; state.snowOff.y -= 1.05 * dt;
    snowMat.uniforms.uOff.value.copy(state.snowOff);
    if (camera) { snowMat.uniforms.uCam.value.copy(camera.position); sky.position.copy(camera.position); }
    // 點光源分配：離焦點最近的亮燈
    const cand = lanternObjs.map((L, i) => ({ i, d: L.lit > 0.03 ? L.position.distanceToSquared(lastFocus) : Infinity })).filter(c => c.d < Infinity).sort((a, b) => a.d - b.d).slice(0, PL_N).map(c => c.i);
    for (const P of plights) {
      if (P.idx >= 0 && !cand.includes(P.idx)) { P.fade = Math.max(0, P.fade - dt * 2.5); if (P.fade === 0) P.idx = -1; }
    }
    for (const ci of cand) if (!plights.some(P => P.idx === ci)) { const free = plights.find(P => P.idx === -1); if (free) { free.idx = ci; free.fade = 0; } }
    for (const L of lanternObjs) L.real = 0;
    for (const P of plights) {
      if (P.idx >= 0 && cand.includes(P.idx)) P.fade = Math.min(1, P.fade + dt * 2.5);
      if (P.idx >= 0) {
        const L = lanternObjs[P.idx], ph = phU.value[P.idx];
        const fl = 0.86 + 0.08 * Math.sin(t * 13 + ph) + 0.06 * Math.sin(t * 21 + ph * 1.7);
        P.l.position.copy(L.position); P.l.position.y += 0.05;
        P.l.intensity = LANT_I(L) * L.lit * fl * P.fade * (L.buried ? 0 : 1); P.l.distance = L.id === 'L7' ? 15 : 10;
        L.real = P.fade;
      } else P.l.intensity = 0;
    }
    lanternObjs.forEach((L, i) => {
      const ph = phU.value[i]; const fl = 0.86 + 0.08 * Math.sin(t * 13 + ph) + 0.06 * Math.sin(t * 21 + ph * 1.7);
      flPos[i].w = L.buried ? 0 : LANT_I(L) * L.lit * fl * (1 - L.real);
    });
    // 方向光跟著焦點（貼齊陰影貼圖格點避免閃爍）
    const sd = state.sunDir; const texel = 48 / 1024;
    _f.set(Math.round(lastFocus.x / texel) * texel, Math.round(lastFocus.y / texel) * texel, Math.round(lastFocus.z / texel) * texel);
    dir.target.position.copy(_f); dir.position.copy(_f).addScaledVector(sd, 70); dir.target.updateMatrixWorld();
    // 風鈴
    const base = chimeStr.iced ? 0.12 : 1;
    chimeStr.cur = lerp(chimeStr.cur, chimeStr.target, 1 - Math.exp(-dt * 2));
    const drive = chimeStr.cur * base * (0.5 + 0.8 * state.windCur);
    const m4 = new THREE.Matrix4();
    for (let k = 0; k < 5; k++) {
      const a = k / 5 * Math.PI * 2; const force = drive * 0.6 * Math.sin(t * (2.2 + k * 0.3) + tubePh[k]) + chimeStr.impulse * (k % 2 ? 1 : -1) * 4;
      tubeVel[k] += (force - tubeAng[k] * 22 - tubeVel[k] * 1.6) * dt; tubeAng[k] += tubeVel[k] * dt;
      tubeAng[k] = clamp(tubeAng[k], -0.6, 0.6);
      if (Math.abs(tubeAng[k]) > 0.08 && t - chimeStr.lastHit[k] > 0.35 && !chimeStr.iced && Math.abs(tubeVel[k]) > 0.4) {
        chimeStr.lastHit[k] = t; if (pavilion.onChime) { try { pavilion.onChime(k, clamp(Math.abs(tubeVel[k]) / 3, 0, 1)); } catch (e) { /* */ } }
      }
      const ox = Math.cos(a) * 0.07, oz = Math.sin(a) * 0.07;
      m4.compose(new V3(ox, -0.01, oz), new THREE.Quaternion().setFromEuler(new THREE.Euler(tubeAng[k] * Math.cos(a), 0, tubeAng[k] * Math.sin(a))), new V3(1, tubeLen[k], 1));
      tubes.setMatrixAt(k, m4);
    }
    tubes.instanceMatrix.needsUpdate = true;
    chimeStr.impulse = Math.max(0, chimeStr.impulse - dt * 6);
    sail.rotation.set(Math.sin(t * 1.7) * 0.3 * drive + state.wind.z * state.windCur * 0.4, 0, -state.wind.x * state.windCur * 0.4);
    clapper.rotation.z = Math.sin(t * 2.3) * 0.15 * drive;
    // 屋簷積雪落下
    if (cornice.state === 'fall') {
      cornice.vy -= 9.8 * dt; cornice.m.position.y += cornice.vy * dt;
      const groundY = pav.top - 0.12;
      if (cornice.m.position.y <= groundY) { cornice.m.position.y = groundY; cornice.state = 'down'; cornice.m.scale.set(1.04, 0.55, 1.04); }
    }
    // 鐘
    bellAnim.vel += (-bellAnim.ang * 9 - bellAnim.vel * 0.55) * dt; bellAnim.ang += bellAnim.vel * dt;
    const pullTilt = bellAnim.pull * 0.22;
    bellPivot.rotation.set(bellAnim.ang * bellAnim.ax + pullTilt * bellAnim.px, 0, bellAnim.ang * bellAnim.az + pullTilt * bellAnim.pz);
    if (Math.abs(bellAnim.ang) > 0.12 && Math.sign(bellAnim.vel) !== bellAnim.lastSign) {
      bellAnim.lastSign = Math.sign(bellAnim.vel);
      if (bell.onStrike && t - bellAnim.lastStrike > 0.4) { bellAnim.lastStrike = t; try { bell.onStrike(clamp(Math.abs(bellAnim.ang) / 0.6, 0, 1)); } catch (e) { /* */ } }
    }
    const sway = Math.sin(t * 1.3) * 0.04 * state.windCur;
    const re = ropeEnd.set(ROPE.x + state.wind.x * state.windCur * 0.08 + sway, treeGY + 0.55 - bellAnim.pull * 0.35, ROPE.z + state.wind.z * state.windCur * 0.08);
    const rs = new V3(ROPE.x, ropeTop.y - 0.62, ROPE.z);
    const rd = new V3().subVectors(re, rs); const rl = rd.length();
    ropeMesh.position.copy(rs).addScaledVector(rd, 0.5); ropeMesh.scale.set(1, rl, 1);
    ropeMesh.quaternion.setFromUnitVectors(new V3(0, 1, 0), rd.normalize().negate()); ropeKnot.position.copy(re);
    // 腳印時間、光柱
    fpMat.uniforms.uNow.value = t;
    beaconState.on = lerp(beaconState.on, beaconState.target, 1 - Math.exp(-dt * 1.5));
    beacon.visible = beaconState.on > 0.01; beaconMat.uniforms.uOn.value = beaconState.on;
    snowMat.uniforms.uBeacon.value.set(beaconState.pos.x, beaconState.pos.y, beaconState.pos.z, beaconState.on * beaconMat.uniforms.uSnow.value);
  }
  const bellAnim = { ang: 0, vel: 0, pull: 0, ax: 1, az: 0, px: 0, pz: 0, lastSign: 0, lastStrike: -9 };
  { const toR = new V3(ROPE.x - TREE.x, 0, ROPE.z - TREE.z).normalize(); bellAnim.ax = toR.z; bellAnim.az = -toR.x; bellAnim.px = toR.z; bellAnim.pz = -toR.x; }

  function render() {
    if (!renderer || !camera) return;
    if (state.quality === 'compat' || !composer) { renderer.render(scene, camera); return; }
    try { composer.render(); } catch (e) { console.warn('[world] post-processing failed, fallback to compat', e); setQuality('compat'); renderer.render(scene, camera); }
  }

  // ---------------------------------------------------------- 41. 對外物件
  const tmpV = new V3();
  const pavilion = {
    iced: true, eavesPoints, chimePos: chimeGroup.position.clone(), onChime: null,
    bump() {
      chimeStr.iced = false; this.iced = false; chimeStr.impulse = 1; chimeStr.cur = Math.max(chimeStr.cur, 1);
      if (cornice.state === 'up') { cornice.state = 'fall'; cornice.vy = 0.3; }
      if (this.onChime) for (let k = 0; k < 5; k++) setTimeout(() => { try { this.onChime(k, 0.6 + 0.4 * Math.random()); } catch (e) { /* */ } }, 60 + k * 90 + Math.random() * 60);
    },
    chimes(strength) { chimeStr.target = clamp(strength, 0, 1.5); },
  };
  const bell = {
    position: ropeTop.clone().add(new V3(0, -0.4, 0)), ropeEnd, onStrike: null,
    pull(k) { bellAnim.pull = clamp(k, 0, 1); },
    ring() { bellAnim.vel += 2.6 + Math.random() * 0.6; bellAnim.lastSign = 0; },
  };
  const branch = {
    object: branchObj, blockU: brU / path0.len, side: branchInfo.side,
    pullDir: new V3(branchInfo.ux, 0, branchInfo.uz),
    setDrag(off) {
      const moved = new V3();
      const tryMove = (dx, dz) => { const nx = brState.cx + dx, nz = brState.cz + dz; if (branchValid(nx, nz)) { brState.cx = nx; brState.cz = nz; moved.x += dx; moved.z += dz; return true; } return false; };
      const dx = off.x || 0, dz = off.z || 0; const L = Math.hypot(dx, dz); if (L < 1e-6) return moved;
      const n = Math.max(1, Math.ceil(L / 0.1)); let ok = true;
      for (let i = 0; i < n && ok; i++) { ok = tryMove(dx / n, dz / n) || tryMove(dx / n, 0) || tryMove(0, dz / n); }
      placeBranch(); return moved;
    },
    cleared() {
      const [ax, az, bx, bz] = brEnds();
      for (let k = 0; k <= 12; k++) { const x = lerp(ax, bx, k / 12), z = lerp(az, bz, k / 12); const q = path0.nearest(x, z, 6); if (q && q.d < 1.3) return false; }
      return true;
    },
    reset() { brState.cx = brState.cx0; brState.cz = brState.cz0; placeBranch(); },
    segment() { const [ax, az, bx, bz] = brEnds(); return [new V3(ax, heightAt(ax, az) + 0.1, az), new V3(bx, heightAt(bx, bz) + 0.12, bz)]; },
    grabPoint() { const x = brState.cx + brState.ux * 1.7, z = brState.cz + brState.uz * 1.7; return new V3(x, heightAt(x, z) + 0.14, z); },
  };
  const bridgeStart = new V3(BR.cx - BR.ax * BR.halfL, BR.y0 + 0.06, BR.cz - BR.az * BR.halfL);
  const bridgeEnd = new V3(BR.cx + BR.ax * BR.halfL, BR.y1 + 0.06, BR.cz + BR.az * BR.halfL);
  const keeperStart = path.sample(0);
  const benchSeat = new V3(BENCH.x - bfx * 0.02, benchGY + 0.47, BENCH.z - bfz * 0.02); benchSeat.userData = { yaw: benchYaw };
  const v3 = (x, z, dy = 0) => new V3(x, heightAt(x, z) + dy, z);
  const sites = {
    foxStart: v3(FOX_START[0], FOX_START[1]), keeperStart, shed: v3(SHED.x, SHED.z), bridgeStart, bridgeEnd,
    pavilion: new V3(pav.x, pav.top, pav.z), pavilionPillar, bench: v3(BENCH.x, BENCH.z), benchSeat,
    bellTree: new V3(TREE.x, treeGY, TREE.z), bellRope: ropeEnd, overlook: v3(OVERLOOK.x, OVERLOOK.z), valleyView,
    summit: path.sample(1), hutWindow: hutWin.clone(),
  };
  const world = {
    heightAt, normalAt, surfaceAt, isWalkable, collide, raycastBlock,
    path, sites, lanterns: lanternObjs, branch, mounds: moundObjs, scarfSpots, pavilion, bell,
    setWind(dx, dz, s) { const l = Math.hypot(dx, dz); if (l > 1e-6) state.windT.set(dx / l, 0, dz / l); state.windS = clamp(s ?? 0.3, 0, 1.5); },
    setTime(k) { state.time = clamp(k, 0, 1); applyPalette(); },
    setEnding(k) { state.ending = clamp(k, 0, 1); applyPalette(); },
    setBeacon(id) {
      const L = lanternObjs.find(l => l.id === id);
      if (!L) { beaconState.target = 0; beaconState.id = null; return; }
      beaconState.id = id; beaconState.target = 1; beaconState.pos.copy(L.base);
      beacon.position.set(L.base.x, L.base.y + 15, L.base.z); beaconMat.uniforms.uC.value.copy(L.base);
    },
    setQuality,
    addFootprint(x, z, yaw, kind = 'fox', side = 1) {
      const onDeck = onBridge(x, z);
      const isKeeper = kind === 'keeper';
      const lat = (isKeeper ? 0.1 : 0.06) * (side < 0 ? -1 : 1);
      const fx = x + Math.cos(yaw) * lat, fz = z - Math.sin(yaw) * lat;
      if (!onDeck && surfaceAt(fx, fz) !== 'snow') return false;
      const n = normalAt(fx, fz, new V3());
      const jit = (R() - 0.5) * 2 * 6 * Math.PI / 180;
      const qy = new THREE.Quaternion().setFromAxisAngle(new V3(0, 1, 0), yaw + jit);
      const qt = new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), n);
      const s = isKeeper ? [0.13, 0.3] : [0.085, 0.1];
      const m = new THREE.Matrix4().compose(new V3(fx, heightAt(fx, fz) + 0.012, fz), qt.multiply(qy), new V3(s[0] * RR(0.95, 1.05), 1, s[1] * RR(0.95, 1.05)));
      const i = fpNext; fpNext = (fpNext + 1) % FP_MAX;
      fpIM.setMatrixAt(i, m); fpIM.instanceMatrix.needsUpdate = true;
      fpData[i * 4] = U.uT.value; fpData[i * 4 + 1] = isKeeper ? 1 : 0; fpData[i * 4 + 2] = RR(0.7, 1.0); fpData[i * 4 + 3] = side < 0 ? -1 : 1;
      fpAttr.needsUpdate = true;
      return true;
    },
    update, render, resize,
    quality, pointLightsUsed: PL_N, info,
    _debug: { BR, flights, pav, stream, path0, levelAt, halfWAt, terrainH, colliders, deckTop, onBridge },
  };
  info.colliders = colliders.length;
  info.lanternU = lanternObjs.map(l => +l.u.toFixed(3));
  setQuality(quality);
  if (renderer) { const s = new THREE.Vector2(); renderer.getSize(s); resize(s.x, s.y); }
  prog(1);
  return world;
}
