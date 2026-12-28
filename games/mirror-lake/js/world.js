// world.js — 倒影湖 (Reflection Lake) — art / scene module
// Moonlit misty mountain lake. Everything is procedural except:
//   assets/lantern.glb            (Khronos glTF sample "Lantern", CC0, textures downsized)
//   assets/moonless_golf_1k.hdr   (Poly Haven, CC0) — night sky photo + stars
//   assets/spruit_sunrise_1k.hdr  (Poly Haven, CC0) — dawn sky photo
// Contract: see BRIEF.md. Extra fields are documented at the bottom (return value).
//
// Light & shadow pipeline (the "光影" pass):
//   * one shadow-casting DirectionalLight (moon, later sun): PCFSoft, 1024 (high) / 512 (low) map,
//     a ±15 m orthographic box that follows world.boat (texel-snapped so edges don't shimmer).
//   * dynamic lights are capped at 4: moon/sun directional, hemisphere, boat bow lamp, carry light.
//     Every other "light" (free lanterns, pier lamp, lighthouse) is faked: billboard glow + warm
//     specular glints computed inside the water shader (12 lamps on high, 6 on low).
//   * post: RenderPass (HDR half-float, 4× MSAA on high) -> UnrealBloom (high threshold, half/quarter
//     res) -> OutputPass patched with per-phase grading, vignette, film grain, dither. Scene shaders
//     render linear into the composer target; ACES + exposure + sRGB happen once, in OutputPass.
//     Use world.render() instead of renderer.render() to get all of that.

import { Water } from 'three/addons/objects/Water.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const ASSET = (f) => new URL('../assets/' + f, import.meta.url).href;
// phones and tablets (iPadOS reports itself as a Mac with touch): no MSAA on float buffers there
const MOBILE = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent || '')
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
// The page host serves only web file types, so binary assets ship as base64 JSON (<name>.b64.json).
// They are decoded here and put in THREE.Cache under the original URL, so the stock loaders find them without a network fetch.
async function preloadBinary(THREE, f) {
  const key = ASSET(f);
  const j = await (await fetch(ASSET(f + '.b64.json'))).json();
  const bin = atob(j.b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  THREE.Cache.enabled = true;
  THREE.Cache.add(key, u8.buffer);
  return key;
}

// ---------------------------------------------------------------- noise utils
function hash2(x, y) {
  let n = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * (vnoise(x * f, y * f) * 2 - 1); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
function ridged(x, y, oct = 5) {
  let s = 0, a = 0.5, f = 1, n = 0, w = 1;
  for (let i = 0; i < oct; i++) {
    let v = 1 - Math.abs(vnoise(x * f, y * f) * 2 - 1);
    v *= v; v *= w; w = Math.min(1, v * 1.6);
    s += a * v; n += a; a *= 0.5; f *= 2.1;
  }
  return s / n;
}
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

// ---------------------------------------------------------------- layout constants
const LAKE_R = 76;                                   // mean shoreline radius
const GAP = Math.atan2(-0.96, -0.25);                // valley azimuth (moon + sunrise)
const ISLET = { x: -16, z: -27 };
const PIER_X = 4;
const BOUNDS_R = 63;
const LANTERN_SCALE = 0.6 / 5.06;                    // glTF lantern head is 5.06 units tall -> 0.6 m
const WATER_LAMPS = 12;                              // warm lamps the water shader can glint (6 used on 'low')

const SHORE_N = 720;
const shoreTab = new Float32Array(SHORE_N + 1);
for (let i = 0; i <= SHORE_N; i++) {
  const th = i / SHORE_N * Math.PI * 2 - Math.PI;
  const c = Math.cos(th), s = Math.sin(th);
  shoreTab[i] = LAKE_R + 7 * fbm(c * 1.3 + 7.3, s * 1.3 + 2.1, 3) + 2.5 * fbm(c * 5 + 1.7, s * 5 - 4.2, 2);
}
function shoreR(th) {
  const f = (th + Math.PI) / (Math.PI * 2) * SHORE_N;
  let i = Math.floor(f); const t = f - i;
  i = ((i % SHORE_N) + SHORE_N) % SHORE_N;
  return lerp(shoreTab[i], shoreTab[i + 1], t);
}
function terrainH(x, z) {
  const r = Math.hypot(x, z), th = Math.atan2(z, x);
  const d = r - shoreR(th);
  if (d < 0) return Math.max(-6, d * 0.3);
  const g = 1 - 0.8 * Math.exp(-Math.pow(angDiff(th, GAP) / 0.33, 2));
  const beach = 0.17 * Math.min(d, 9);
  const hills = (0.6 + 0.5 * fbm(x * 0.012 + 3.1, z * 0.012 - 1.7, 4)) * 30 * smooth(4, 75, d);
  const rg = ridged(x * 0.0042 + 11.3, z * 0.0042 - 5.9, 5);
  const peaks = Math.pow(rg, 1.5) * 260 * smooth(45, 320, d);
  return beach + hills * lerp(1, g, 0.75) + peaks * g + fbm(x * 0.08, z * 0.08, 2) * 0.6 * smooth(0, 6, d);
}

// ---------------------------------------------------------------- phase looks (linear RGB)
const LOOKS = {
  night: {
    top: [0.0050, 0.0092, 0.022], hor: [0.040, 0.054, 0.082], fogD: 0.0055, exp: 1.25,
    lightCol: [0.72, 0.82, 1.0], lightI: 1.7, hemiS: [0.30, 0.40, 0.62], hemiG: [0.018, 0.022, 0.028], hemiI: 0.55,
    wCol: [0.002, 0.005, 0.007], wBase: [0.003, 0.0045, 0.007], wRefl: [0.85, 0.92, 1.0], wSpec: [0.7, 0.8, 0.95],
    nightGain: 0.09, dawnMix: 0, moonAmt: 1, moonCol: [0.85, 0.9, 1.0], sunAmt: 0,
    stars: 1, flies: 1, mist: 0.20, mistCol: 1.5, mirror: 0,
    gGain: [0.95, 1.0, 1.08], gLift: [0.0012, 0.0018, 0.0036], gSat: 0.88, vig: 0.42,
    bloomT: 1.0, bloomS: 0.8, shaft: 1.0,
  },
  mirror: {
    top: [0.020, 0.008, 0.045], hor: [0.05, 0.13, 0.135], fogD: 0.0065, exp: 1.1,
    lightCol: [1.0, 0.86, 0.6], lightI: 1.6, hemiS: [0.35, 0.30, 0.60], hemiG: [0.10, 0.08, 0.03], hemiI: 0.7,
    wCol: [0.06, 0.045, 0.015], wBase: [0.05, 0.04, 0.016], wRefl: [1.3, 1.08, 0.62], wSpec: [1.6, 1.3, 0.7],
    nightGain: 0.06, dawnMix: 0, moonAmt: 1.2, moonCol: [1.0, 0.92, 0.7], sunAmt: 0,
    stars: 1.3, flies: 0.8, mist: 0.24, mistCol: 1.4, mirror: 1,
    gGain: [1.04, 0.98, 0.94], gLift: [0.0016, 0.0022, 0.0008], gSat: 1.12, vig: 0.5,
    bloomT: 1.0, bloomS: 0.95, shaft: 0.8,
  },
  dawn: {
    top: [0.09, 0.15, 0.30], hor: [0.62, 0.46, 0.38], fogD: 0.0042, exp: 0.62,
    lightCol: [1.0, 0.68, 0.42], lightI: 2.6, hemiS: [0.55, 0.62, 0.80], hemiG: [0.16, 0.12, 0.09], hemiI: 0.9,
    wCol: [0.02, 0.03, 0.035], wBase: [0.02, 0.022, 0.026], wRefl: [1, 1, 1], wSpec: [3.0, 2.0, 1.2],
    nightGain: 0, dawnMix: 1, moonAmt: 0.12, moonCol: [0.9, 0.9, 1.0], sunAmt: 1,
    stars: 0, flies: 0, mist: 0.28, mistCol: 1.15, mirror: 0,
    gGain: [1.05, 1.0, 0.95], gLift: [0.002, 0.0012, 0.0006], gSat: 1.05, vig: 0.3,
    bloomT: 2.2, bloomS: 0.6, shaft: 0.6,
  },
};
function blendLook(a, b, t) {
  const o = {};
  for (const k in a) o[k] = Array.isArray(a[k]) ? mix3(a[k], b[k], t) : lerp(a[k], b[k], t);
  return o;
}

// ---------------------------------------------------------------- shared GLSL
const GLSL_NOISE = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1.0,0.0)),u.x), mix(h21(i+vec2(0.0,1.0)),h21(i+vec2(1.0,1.0)),u.x), u.y); }
float fbm2(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*vn2(p); p*=2.03; a*=0.5; } return s; }
`;

// Height-aware fog: ordinary FogExp2 on distance + a low mist layer hugging the water.
function installFogChunks(THREE) {
  const SC = THREE.ShaderChunk;
  SC.fog_pars_vertex = `#ifdef USE_FOG
  varying float vFogDepth;
  varying float vFogHeight;
#endif`;
  SC.fog_vertex = `#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogHeight = cameraPosition.y + ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).y;
#endif`;
  SC.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying float vFogHeight;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  // Every scene material: clamp before colour-space conversion. Clamps NaN to 0 on Apple GPUs,
  // Inf from half-float overflow to a finite value, and negatives that pow() turns into NaN.
  if (!SC.colorspace_fragment.includes('SANITIZED')) {
    SC.colorspace_fragment = `/* SANITIZED */ gl_FragColor.rgb = clamp( gl_FragColor.rgb, 0.0, 64.0 );
` + SC.colorspace_fragment;
  }
  SC.fog_fragment = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogDD = fogDensity * 0.6 * vFogDepth;
    float fogFactor = 1.0 - exp( - fogDD * fogDD );
    float fogMist = ( 1.0 - exp( - fogDensity * 2.5 * vFogDepth ) ) * exp( - max( vFogHeight, 0.0 ) * 0.11 ) * 0.85;
    fogFactor = 1.0 - ( 1.0 - fogFactor ) * ( 1.0 - clamp( fogMist, 0.0, 1.0 ) );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
}

// ---------------------------------------------------------------- geometry helpers
function keepAttrs(geo, names) {
  for (const k of Object.keys(geo.attributes)) if (!names.includes(k)) geo.deleteAttribute(k);
  geo.morphAttributes = {};
  if (!geo.index) {
    const n = geo.attributes.position.count, idx = new Array(n);
    for (let i = 0; i < n; i++) idx[i] = i;
    geo.setIndex(idx);
  }
  return geo;
}
function remapUV(geo, u0, v0, su, sv) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * su, v0 + uv.getY(i) * sv);
  return geo;
}
function colorize(THREE, geo, fn) {
  const p = geo.attributes.position, n = p.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const col = fn(p.getX(i), p.getY(i), p.getZ(i), i); c[i * 3] = col[0]; c[i * 3 + 1] = col[1]; c[i * 3 + 2] = col[2]; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
function place(THREE, geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...s));
  geo.applyMatrix4(m);
  return geo;
}
function mirrorX(geo) {
  const g = geo.clone();
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { p.setX(i, -p.getX(i)); if (n) n.setX(i, -n.getX(i)); }
  const idx = g.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  g.index.needsUpdate = true;
  return g;
}
// lathe with metric UVs (u around, v = arc length) and optional vertex colours
function lathe(THREE, prof, segs, uRep, vScale, colorFn) {
  const pos = [], uv = [], col = [], idx = [];
  const acc = [0];
  for (let j = 1; j < prof.length; j++) acc[j] = acc[j - 1] + Math.hypot(prof[j][0] - prof[j - 1][0], prof[j][1] - prof[j - 1][1]);
  for (let j = 0; j < prof.length; j++) {
    const [r, y] = prof[j];
    for (let i = 0; i <= segs; i++) {
      const a = i / segs * Math.PI * 2;
      pos.push(r * Math.sin(a), y, r * Math.cos(a));
      uv.push(i / segs * uRep, acc[j] / vScale);
      if (colorFn) col.push(...colorFn(y, a));
    }
  }
  for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < segs; i++) {
    const a = j * (segs + 1) + i, b = a + segs + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (colorFn) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------- canvas textures
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function makeWaterNormals(THREE) {
  const N = 256, c = canvas(N, N), ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  const R = rng(7), waves = [];
  for (let i = 0; i < 48; i++) {
    let kx, ky;
    do { kx = Math.round((R() * 2 - 1) * 22); ky = Math.round((R() * 2 - 1) * 22); } while (kx * kx + ky * ky < 5);
    waves.push([kx, ky, 1 / Math.pow(Math.hypot(kx, ky), 1.35), R() * Math.PI * 2]);
  }
  const dx = new Float32Array(N * N), dy = new Float32Array(N * N);
  let ss = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let sx = 0, sy = 0;
    for (const [kx, ky, a, ph] of waves) {
      const c0 = Math.cos(2 * Math.PI * (kx * x + ky * y) / N + ph) * a;
      sx += c0 * kx; sy += c0 * ky;
    }
    dx[y * N + x] = sx; dy[y * N + x] = sy; ss += sx * sx + sy * sy;
  }
  const k = 0.38 / Math.sqrt(ss / (N * N));
  for (let i = 0; i < N * N; i++) {
    let nx = -dx[i] * k, ny = -dy[i] * k, nz = 1;
    const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    img.data[i * 4] = (nx * 0.5 + 0.5) * 255; img.data[i * 4 + 1] = (ny * 0.5 + 0.5) * 255;
    img.data[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Wood atlas: top half (v 0.5..1) painted hull planks, bottom half (v 0..0.5) raw weathered wood.
function makeWoodTexture(THREE) {
  const W = 512, H = 512, c = canvas(W, H), ctx = c.getContext('2d'), R = rng(21);
  const planks = (y0, h, n, base, vary) => {
    const ph = h / n;
    for (let i = 0; i < n; i++) {
      const y = y0 + i * ph;
      const v = 1 + (R() - 0.5) * vary;
      ctx.fillStyle = `rgb(${base[0] * v | 0},${base[1] * v | 0},${base[2] * v | 0})`;
      ctx.fillRect(0, y, W, ph);
      // grain
      for (let k = 0; k < 34; k++) {
        const gy = y + R() * ph, amp = 0.6 + R() * 2.2, fr = 0.004 + R() * 0.02, p0 = R() * 6;
        ctx.strokeStyle = `rgba(${R() < 0.5 ? '20,12,6' : '255,235,200'},${0.05 + R() * 0.1})`;
        ctx.lineWidth = 0.6 + R() * 1.1;
        ctx.beginPath();
        for (let x = 0; x <= W; x += 8) { const yy = gy + Math.sin(x * fr + p0) * amp; if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy); }
        ctx.stroke();
      }
      // knots
      for (let k = 0; k < 2; k++) if (R() < 0.6) {
        const kx = R() * W, ky = y + ph * (0.3 + R() * 0.4);
        const g = ctx.createRadialGradient(kx, ky, 0, kx, ky, 7);
        g.addColorStop(0, 'rgba(30,18,8,0.75)'); g.addColorStop(1, 'rgba(30,18,8,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(kx, ky, 9, 4, 0, 0, Math.PI * 2); ctx.fill();
      }
      // seam
      ctx.fillStyle = 'rgba(8,5,3,0.85)'; ctx.fillRect(0, y, W, 2);
      ctx.fillStyle = 'rgba(255,240,210,0.07)'; ctx.fillRect(0, y + 2, W, 1);
      // butt joints
      for (let k = 0; k < 2; k++) { const bx = R() * W; ctx.fillStyle = 'rgba(8,5,3,0.7)'; ctx.fillRect(bx, y, 2, ph); }
    }
  };
  // raw wood (canvas y 256..512 -> v 0..0.5)
  planks(256, 256, 5, [112, 84, 56], 0.25);
  // painted hull (canvas y 0..256 -> v 1..0.5) ; canvas y 0 = keel, y 256 = gunwale
  planks(0, 256, 6, [46, 74, 76], 0.18);
  // antifouling red near keel
  ctx.fillStyle = 'rgba(92,38,28,0.88)'; ctx.fillRect(0, 0, W, 70);
  ctx.fillStyle = 'rgba(92,38,28,0.5)'; ctx.fillRect(0, 70, W, 4);
  // cream sheer stripe near gunwale
  ctx.fillStyle = 'rgba(214,204,178,0.85)'; ctx.fillRect(0, 238, W, 9);
  // chipped paint: reveal raw wood through the painted area
  const img = ctx.getImageData(0, 0, W, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < W; x++) {
    const n = fbm(x * 0.035, y * 0.09, 4) + fbm(x * 0.2, y * 0.2, 2) * 0.25;
    const i = (y * W + x) * 4;
    if (n > 0.36) { img.data[i] = 96 + n * 30; img.data[i + 1] = 72 + n * 20; img.data[i + 2] = 48; }
    const dirt = 0.85 + 0.15 * vnoise(x * 0.05, y * 0.05);
    img.data[i] *= dirt; img.data[i + 1] *= dirt; img.data[i + 2] *= dirt;
  }
  ctx.putImageData(img, 0, 0);
  // weathering on raw wood
  const img2 = ctx.getImageData(0, 256, W, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, n = 0.78 + 0.3 * vnoise(x * 0.03, y * 0.12);
    img2.data[i] *= n; img2.data[i + 1] *= n; img2.data[i + 2] *= n * 0.97;
  }
  ctx.putImageData(img2, 0, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  return t;
}

function makeStoneTexture(THREE) {
  const W = 512, H = 512, c = canvas(W, H), ctx = c.getContext('2d'), R = rng(5);
  ctx.fillStyle = '#6f6c66'; ctx.fillRect(0, 0, W, H);
  const rows = 10, rh = H / rows;
  for (let r = 0; r < rows; r++) {
    let x = -R() * 80;
    while (x < W) {
      const bw = 60 + R() * 70, v = 0.82 + R() * 0.22;
      const base = [200 * v, 194 * v, 180 * v];
      const draw = (xx) => {
        ctx.fillStyle = `rgb(${base[0] | 0},${base[1] | 0},${base[2] | 0})`;
        ctx.fillRect(xx + 2, r * rh + 2, bw - 4, rh - 4);
        const g = ctx.createLinearGradient(0, r * rh, 0, r * rh + rh);
        g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.8, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
        ctx.fillStyle = g; ctx.fillRect(xx + 2, r * rh + 2, bw - 4, rh - 4);
      };
      draw(x); if (x + bw > W) draw(x - W);
      x += bw;
    }
  }
  const img = ctx.getImageData(0, 0, W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const n = 0.8 + 0.35 * fbm(x * 0.04, y * 0.04, 4) + 0.12 * (vnoise(x * 0.6, y * 0.6) - 0.5);
    const streak = 1 - 0.28 * Math.pow(vnoise(x * 0.09, y * 0.004), 3) * 2.5;
    const k = n * streak;
    img.data[i] *= k; img.data[i + 1] *= k; img.data[i + 2] *= k * 0.98;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function makeGlowTexture(THREE) {
  const S = 128, c = canvas(S, S), ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0.0, 'rgba(255,248,225,1)');
  g.addColorStop(0.06, 'rgba(255,226,170,0.9)');
  g.addColorStop(0.2, 'rgba(255,170,90,0.38)');
  g.addColorStop(0.45, 'rgba(255,130,50,0.1)');
  g.addColorStop(1.0, 'rgba(255,110,40,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeMistTexture(THREE) {
  const W = 256, H = 128, c = canvas(W, H), ctx = c.getContext('2d'), img = ctx.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / (W - 1), v = 1 - y / (H - 1);              // v: 0 bottom, 1 top
    const ex = Math.pow(Math.sin(Math.PI * u), 0.8);
    const ev = smooth(0.0, 0.22, v) * (1 - smooth(0.35, 1.0, v));
    const n = 0.55 + 0.6 * fbm(x * 0.022 + 3, y * 0.05 + 7, 5);
    const a = clamp01(ex * ev * n);
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = a * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

function makeMoonTexture(THREE) {
  const S = 128, c = canvas(S, S), ctx = c.getContext('2d'), img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (x - S / 2) / (S / 6), dy = (y - S / 2) / (S / 6);
    const r = Math.hypot(dx, dy);
    const disc = 1 - smooth(0.92, 1.0, r);
    const limb = Math.sqrt(Math.max(0, 1 - r * r));
    const maria = 1 - 0.35 * smooth(0.5, 0.75, (fbm(dx * 1.5 + 4, dy * 1.5 + 1, 4) + 1) * 0.5);
    const halo = Math.exp(-Math.max(0, r - 1) * 2.2) * 0.35 * (1 - disc);
    const v = disc * (0.55 + 0.45 * limb) * maria + halo;
    const i = (y * S + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = clamp01(v) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------- sky dome
function makeSkyMaterial(THREE, nightTex, dawnTex) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false, dithering: true,
    uniforms: {
      uNightTex: { value: nightTex }, uDawnTex: { value: dawnTex },
      uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
      uNightGain: { value: 0.09 }, uDawnMix: { value: 0 }, uDawnGain: { value: 1.0 },
      uDawnRot: { value: 0 }, uDawnLift: { value: 0.08 }, uNightRot: { value: 1.3 },
      uMoonDir: { value: new THREE.Vector3(0, 0.4, -1).normalize() }, uMoonCol: { value: new THREE.Color(0.85, 0.9, 1) }, uMoonAmt: { value: 1 },
      uSunDir: { value: new THREE.Vector3(0, 0.2, -1).normalize() }, uSunCol: { value: new THREE.Color(1, 0.6, 0.3) }, uSunAmt: { value: 0 },
      uMirror: { value: 0 }, uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main(){
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */`
      #include <common>
      #include <dithering_pars_fragment>
      uniform sampler2D uNightTex, uDawnTex;
      uniform vec3 uTop, uHorizon, uMoonDir, uMoonCol, uSunDir, uSunCol;
      uniform float uNightGain, uDawnMix, uDawnGain, uDawnRot, uDawnLift, uNightRot, uMoonAmt, uSunAmt, uMirror, uTime;
      varying vec3 vDir;
      ${GLSL_NOISE}
      vec2 eqUv(vec3 d, float rot, float lift){
        float phi = atan(d.z, d.x) + rot;
        float el = asin(clamp(d.y, -1.0, 1.0)) - lift;
        return vec2(fract(phi * RECIPROCAL_PI2 + 0.5), clamp(el * RECIPROCAL_PI + 0.5, 0.002, 0.998));
      }
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        float hy = clamp(y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(hy, 0.5));
        col += uHorizon * 0.35 * exp(-hy * 14.0);
        if (y < 0.0) col = mix(uHorizon, uHorizon * 0.55, smoothstep(0.0, -0.3, y));
        // night photo sky (stars, faint milky texture); horizon light pollution masked out
        if (uNightGain > 0.0) {
          vec3 n = texture2D(uNightTex, eqUv(d, uNightRot, 0.0)).rgb;
          col += min(n, vec3(20.0)) * uNightGain * smoothstep(0.14, 0.5, y);
        }
        // mirror world: slow uncanny curtains
        if (uMirror > 0.0) {
          float a = smoothstep(0.08, 0.4, y) * (1.0 - smoothstep(0.55, 0.95, y));
          float band = pow(0.5 + 0.5 * sin((d.x * 3.0 + d.z * 2.0) * 3.0 + fbm2(d.xz * 2.5 + uTime * 0.015) * 7.0), 6.0);
          col += uMirror * a * band * vec3(0.05, 0.16, 0.13);
        }
        // moon
        float c = dot(d, uMoonDir);
        float ang = acos(clamp(c, -1.0, 1.0));
        const float R = 0.032;
        float disc = 1.0 - smoothstep(R * 0.93, R, ang);
        vec3 tx = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
        vec3 ty = cross(tx, uMoonDir);
        vec2 mp = vec2(dot(d, tx), dot(d, ty)) / R;
        float limb = sqrt(max(0.0, 1.0 - dot(mp, mp)));
        float maria = fbm2(mp * 2.2 + 3.1);
        vec3 moon = uMoonCol * (0.55 + 0.45 * limb) * (1.0 - 0.4 * smoothstep(0.42, 0.68, maria)) * 7.0;
        float halo = exp(-ang * 55.0) * 0.9 + exp(-ang * 9.0) * 0.22 + exp(-ang * 2.5) * 0.05;
        col += (moon * disc + uMoonCol * halo * (1.0 - disc)) * uMoonAmt;
        // dawn photo sky
        if (uDawnMix > 0.0) {
          vec3 s = min(texture2D(uDawnTex, eqUv(d, uDawnRot, uDawnLift)).rgb, vec3(400.0)) * uDawnGain;
          vec3 dawn = mix(uHorizon, s, smoothstep(-0.02, 0.07, y));
          float sa = acos(clamp(dot(d, uSunDir), -1.0, 1.0));
          dawn += uSunCol * (exp(-sa * 7.0) * 0.5 + exp(-sa * 2.0) * 0.12) * uSunAmt;
          col = mix(col, dawn, uDawnMix);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <dithering_fragment>
      }`,
  });
}

function makeStars(THREE, uTime) {
  const N = 1800, R = rng(99);
  const pos = new Float32Array(N * 3), size = new Float32Array(N), ph = new Float32Array(N), col = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    let x, y, z, l;
    do { x = R() * 2 - 1; y = R(); z = R() * 2 - 1; l = Math.hypot(x, y, z); } while (l > 1 || l < 0.1 || y / l < 0.04);
    pos[i * 3] = x / l * 450; pos[i * 3 + 1] = y / l * 450; pos[i * 3 + 2] = z / l * 450;
    const m = Math.pow(R(), 3);
    size[i] = 0.8 + m * 2.2; ph[i] = R();
    const t = R();
    const c = t < 0.2 ? [1.0, 0.85, 0.7] : t < 0.5 ? [0.75, 0.85, 1.0] : [0.95, 0.95, 1.0];
    const b = 0.35 + m * 1.6;
    col[i * 3] = c[0] * b; col[i * 3 + 1] = c[1] * b; col[i * 3 + 2] = c[2] * b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime, uAmt: { value: 1 }, uPR: { value: 1 } },
    vertexShader: /* glsl */`
      attribute float aSize; attribute float aPhase; attribute vec3 aCol;
      uniform float uTime, uAmt, uPR;
      varying vec3 vCol;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        float tw = 0.65 + 0.35 * sin(uTime * (1.3 + aPhase * 3.0) + aPhase * 40.0);
        float hz = smoothstep(0.03, 0.3, normalize(position).y);
        vCol = aCol * tw * uAmt * hz;
        gl_PointSize = aSize * uPR;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vCol;
      void main(){
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.0, r);
        gl_FragColor = vec4(vCol, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  p.renderOrder = -900;
  return p;
}

// ---------------------------------------------------------------- terrain + vegetation
function buildTerrain(THREE) {
  const RINGS = 96, SEG = 240, R0 = 58, R1 = 760;
  const pos = new Float32Array(RINGS * SEG * 3), idx = [];
  for (let j = 0; j < RINGS; j++) {
    const r = R0 + (R1 - R0) * Math.pow(j / (RINGS - 1), 1.9);
    for (let i = 0; i < SEG; i++) {
      const th = i / SEG * Math.PI * 2, x = Math.cos(th) * r, z = Math.sin(th) * r;
      const k = (j * SEG + i) * 3;
      pos[k] = x; pos[k + 1] = terrainH(x, z); pos[k + 2] = z;
    }
  }
  for (let j = 0; j < RINGS - 1; j++) for (let i = 0; i < SEG; i++) {
    const i1 = (i + 1) % SEG;
    const a = j * SEG + i, b = j * SEG + i1, c = (j + 1) * SEG + i, d = (j + 1) * SEG + i1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  colorize(THREE, g, (x, y, z, i) => {
    const ny = nrm.getY(i);
    const v = 0.85 + 0.3 * vnoise(x * 0.15, z * 0.15);
    let c;
    if (y < 0.25) c = [0.020, 0.019, 0.017];
    else if (y < 2.2) c = mix3([0.055, 0.052, 0.046], [0.026, 0.032, 0.024], smooth(1.0, 2.2, y));
    else c = [0.022, 0.030, 0.022];
    const rock = Math.max(smooth(0.82, 0.62, ny), smooth(85, 140, y) * 0.85);
    c = mix3(c, [0.07, 0.072, 0.078], rock);
    const snow = smooth(120, 175, y + fbm(x * 0.03, z * 0.03, 3) * 30) * smooth(0.5, 0.75, ny);
    c = mix3(c, [0.5, 0.55, 0.62], snow);
    return [c[0] * v, c[1] * v, c[2] * v];
  });
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

function pineGeometry(THREE) {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.025, 0.04, 0.22, 5);
  trunk.translate(0, 0.11, 0);
  colorize(THREE, trunk, () => [0.03, 0.022, 0.016]);
  parts.push(trunk);
  const tiers = [[0.40, 0.08, 0.40], [0.32, 0.28, 0.36], [0.24, 0.47, 0.32], [0.15, 0.66, 0.34]];
  for (const [r, y0, h] of tiers) {
    const c = new THREE.ConeGeometry(r, h, 7, 1, true);
    c.translate(0, y0 + h / 2, 0);
    const p = c.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getY(i) - y0) < 1e-4) p.setY(i, y0 - Math.hypot(p.getX(i), p.getZ(i)) * 0.2);
    }
    colorize(THREE, c, (x, y) => mix3([0.010, 0.019, 0.014], [0.032, 0.052, 0.034], clamp01((y - y0) / h)));
    parts.push(c);
  }
  const g = mergeGeometries(parts.map((q) => keepAttrs(q, ['position', 'color'])));
  g.computeVertexNormals();
  return g;
}

function buildForest(THREE) {
  const R = rng(1234), MAX = 1800;
  const geo = pineGeometry(THREE);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.InstancedMesh(geo, mat, MAX);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
  let n = 0;
  for (let tries = 0; tries < 14000 && n < MAX; tries++) {
    const th = R() * Math.PI * 2 - Math.PI, sR = shoreR(th);
    const r = sR + 3 + Math.pow(R(), 1.6) * 430;
    const x = Math.cos(th) * r, z = Math.sin(th) * r, h = terrainH(x, z);
    if (h < 1.0) continue;
    const gx = (terrainH(x + 1.5, z) - terrainH(x - 1.5, z)) / 3, gz = (terrainH(x, z + 1.5) - terrainH(x, z - 1.5)) / 3;
    if (Math.hypot(gx, gz) > 1.1) continue;
    if (h > 95 + fbm(x * 0.01, z * 0.01, 3) * 40) continue;
    if (R() > 0.55 + 0.6 * fbm(x * 0.02 + 5, z * 0.02 + 9, 3)) continue;
    const sc = (7 + R() * 8) * (r > sR + 150 ? 1.5 : 1);
    e.set((R() - 0.5) * 0.08, R() * Math.PI * 2, (R() - 0.5) * 0.08);
    q.setFromEuler(e);
    const wv = 0.42 * (0.85 + R() * 0.3);
    s.set(sc * wv, sc, sc * wv);
    p.set(x, h - 0.4, z);
    m.compose(p, q, s);
    mesh.setMatrixAt(n, m);
    const v = 0.75 + R() * 0.5;
    mesh.setColorAt(n, col.setRGB(v, v * (0.95 + R() * 0.1), v));
    n++;
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

function reedGeometry(THREE) {
  const R = rng(77), pos = [], col = [], hh = [], idx = [];
  const addStrip = (bx, bz, H, w0, lean, dir, cBase, cTip, segs) => {
    const start = pos.length / 3;
    const px = Math.cos(dir + Math.PI / 2), pz = Math.sin(dir + Math.PI / 2);
    for (let k = 0; k <= segs; k++) {
      const t = k / segs, w = w0 * (1 - t * 0.92);
      const off = lean * t * t;
      const cx = bx + Math.cos(dir) * off, cz = bz + Math.sin(dir) * off, cy = H * t;
      pos.push(cx - px * w, cy, cz - pz * w, cx + px * w, cy, cz + pz * w);
      const c = mix3(cBase, cTip, t);
      col.push(...c, ...c);
      hh.push(t * H, t * H);
    }
    for (let k = 0; k < segs; k++) {
      const a = start + k * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };
  for (let b = 0; b < 7; b++) {
    const a = R() * Math.PI * 2, rr = R() * 0.25;
    addStrip(Math.cos(a) * rr, Math.sin(a) * rr, 1.1 + R() * 1.0, 0.028, 0.12 + R() * 0.3, R() * Math.PI * 2,
      [0.020, 0.026, 0.012], [0.11, 0.115, 0.06], 5);
  }
  for (let b = 0; b < 2; b++) {           // cattails: thin stem + crossed brown heads
    const a = R() * Math.PI * 2, rr = R() * 0.2, H = 1.5 + R() * 0.6;
    const bx = Math.cos(a) * rr, bz = Math.sin(a) * rr;
    addStrip(bx, bz, H, 0.008, 0.02, a, [0.03, 0.035, 0.015], [0.07, 0.07, 0.035], 4);
    for (let k = 0; k < 2; k++) {
      const start = pos.length / 3, d = a + k * Math.PI / 2;
      const px = Math.cos(d) * 0.028, pz = Math.sin(d) * 0.028, y0 = H * 0.86, y1 = H * 0.98;
      const cx = bx + Math.cos(a) * 0.02, cz = bz + Math.sin(a) * 0.02;
      pos.push(cx - px, y0, cz - pz, cx + px, y0, cz + pz, cx - px, y1, cz - pz, cx + px, y1, cz + pz);
      for (let q = 0; q < 4; q++) { col.push(0.075, 0.042, 0.022); }
      hh.push(y0, y0, y1, y1);
      idx.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildReeds(THREE, uTime) {
  const R = rng(4242), geo = reedGeometry(THREE);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const wind = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'attribute float aH;\nuniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 rIp = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 rIp = vec3(0.0);
      #endif
      float rPh = rIp.x * 0.21 + rIp.z * 0.17;
      float rW = sin(uTime * 1.3 + rPh) * 0.6 + sin(uTime * 2.7 + rPh * 1.7) * 0.25 + sin(uTime * 0.37 + rPh * 0.3) * 0.4;
      float rH2 = aH * aH;
      transformed.x += rW * 0.07 * rH2;
      transformed.z += cos(uTime * 1.1 + rPh * 1.3) * 0.035 * rH2;`);
  };
  mat.onBeforeCompile = wind;
  // shadow caster with the same sway (only enabled on 'high' while the boat is near the shore)
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depthMat.onBeforeCompile = wind;
  const MAX = 860;
  const mesh = new THREE.InstancedMesh(geo, mat, MAX);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let n = 0;
  for (let tries = 0; tries < 6000 && n < 760; tries++) {
    const th = R() * Math.PI * 2 - Math.PI;
    if (Math.abs(angDiff(th, Math.atan2(70, PIER_X))) < 0.035) continue;   // keep pier mouth clear
    if (fbm(Math.cos(th) * 4, Math.sin(th) * 4, 3) < -0.25) continue;        // natural gaps
    const r = shoreR(th) + (R() - 0.65) * 6;
    const x = Math.cos(th) * r, z = Math.sin(th) * r, h = terrainH(x, z);
    if (h < -0.8 || h > 0.7) continue;
    q.setFromAxisAngle(up, R() * Math.PI * 2);
    const sc = 0.8 + R() * 0.5;
    s.set(sc, sc * (0.8 + R() * 0.45), sc);
    p.set(x, Math.min(h, 0) - 0.05, z);
    mesh.setMatrixAt(n++, m.compose(p, q, s));
  }
  for (let k = 0; k < 90 && n < MAX; k++) {           // around the islet
    const a = R() * Math.PI * 2, r = 8.2 + (R() - 0.5) * 2.0;
    if (Math.sin(a * 3 + 1) < -0.4) continue;
    q.setFromAxisAngle(up, R() * Math.PI * 2);
    const sc = 0.7 + R() * 0.4;
    s.set(sc, sc, sc);
    p.set(ISLET.x + Math.cos(a) * r * 1.05, -0.05, ISLET.z + Math.sin(a) * r * 0.9);
    mesh.setMatrixAt(n++, m.compose(p, q, s));
  }
  mesh.count = n;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.customDepthMaterial = depthMat;
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------- islet, lighthouse, ghost tree
function rockColor(x, y, z, ny) {
  let c = [0.045, 0.045, 0.05];
  c = mix3(c, [0.085, 0.085, 0.09], smooth(0.3, 0.9, fbm(x * 0.9, z * 0.9 + y, 3) + 0.5));
  c = mix3(c, [0.055, 0.065, 0.04], smooth(0.25, 0.5, fbm(x * 2.3 + 9, z * 2.3 - y, 3)) * 0.6);
  c = mix3(c, [0.028, 0.042, 0.022], smooth(0.75, 0.92, ny) * smooth(1.0, 1.6, y));
  c = mix3(c, [0.016, 0.017, 0.019], smooth(0.5, -0.1, y));
  return c;
}

function buildIslet(THREE) {
  const R = rng(31), geos = [];
  const main = mergeVertices(keepAttrs(new THREE.IcosahedronGeometry(1, 4), ['position']));
  const p = main.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const rr = 1 + 0.28 * fbm(x * 1.6 + 3, z * 1.6 + y * 1.3, 4) + 0.09 * fbm(x * 4.1 + y * 2, z * 4.1 - 1, 3);
    let Y = y * rr * 3.2 - 0.5;
    if (Y > 1.6) Y = 1.6 + (Y - 1.6) * 0.45;
    p.setXYZ(i, x * rr * 7.6, Y, z * rr * 6.6);
  }
  // top height near the centre (tower base)
  let top = 0, cnt = 0;
  for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i), p.getZ(i)) < 2.6 && p.getY(i) > 0.5) { top += p.getY(i); cnt++; }
  top = cnt ? top / cnt : 2.0;
  geos.push(main);
  for (let k = 0; k < 9; k++) {
    const b = mergeVertices(keepAttrs(new THREE.IcosahedronGeometry(1, 1), ['position']));
    const bp = b.attributes.position, seed = R() * 50;
    for (let i = 0; i < bp.count; i++) {
      const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), f = 1 + 0.25 * fbm(x * 2 + seed, z * 2 + y, 2);
      bp.setXYZ(i, x * f, y * f, z * f);
    }
    const a = R() * Math.PI * 2, rr = 6.0 + R() * 3.2, s = 0.7 + R() * 1.4;
    place(THREE, b, [Math.cos(a) * rr * 1.05, -0.35 + R() * 0.3, Math.sin(a) * rr * 0.92], [R(), R() * 3, R()], [s * 1.25, s * 0.75, s]);
    geos.push(b);
  }
  const g = mergeGeometries(geos);
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  colorize(THREE, g, (x, y, z, i) => rockColor(x, y, z, nrm.getY(i)));
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
  mesh.position.set(ISLET.x, 0, ISLET.z);
  return { mesh, top };
}

function buildShoreRocks(THREE, zShore) {
  const R = rng(57), geos = [];
  const spots = [[PIER_X + 3.5, zShore - 0.5], [PIER_X - 3.0, zShore + 0.5], [PIER_X + 6, zShore + 1], [-30, null], [40, null], [-55, null]];
  for (const [sx, sz] of spots) {
    let x = sx, z = sz;
    if (z === null) { const th = sx * 0.1; const r = shoreR(th) - 1; x = Math.cos(th) * r; z = Math.sin(th) * r; }
    for (let k = 0; k < 3; k++) {
      const b = mergeVertices(keepAttrs(new THREE.IcosahedronGeometry(1, 1), ['position']));
      const bp = b.attributes.position, seed = R() * 50;
      for (let i = 0; i < bp.count; i++) {
        const X = bp.getX(i), Y = bp.getY(i), Z = bp.getZ(i), f = 1 + 0.3 * fbm(X * 2 + seed, Z * 2 + Y, 2);
        bp.setXYZ(i, X * f, Y * f, Z * f);
      }
      const s = 0.4 + R() * 0.9;
      place(THREE, b, [x + (R() - 0.5) * 3, terrainH(x, z) - 0.2, z + (R() - 0.5) * 3], [R(), R() * 3, R()], [s * 1.3, s * 0.7, s]);
      geos.push(b);
    }
  }
  const g = mergeGeometries(geos);
  g.computeVertexNormals();
  const nrm = g.attributes.normal;
  colorize(THREE, g, (x, y, z, i) => rockColor(x, y, z, nrm.getY(i)));
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }));
}

function buildLighthouse(THREE, stoneTex, baseY, glowShared, uTime) {
  const group = new THREE.Group();
  group.position.set(ISLET.x, baseY, ISLET.z);
  // --- stone tower (one mesh)
  const prof = [
    [2.45, -1.2], [2.45, 0.55], [2.45, 0.55], [2.1, 0.75], [2.1, 0.75], [2.0, 0.8],
    [1.8, 3.8], [1.6, 7.0], [1.35, 11.0], [1.35, 11.0], [1.6, 11.45], [1.85, 11.7], [1.85, 11.7],
    [1.9, 11.75], [1.9, 11.95], [1.9, 11.95], [1.12, 11.95], [1.12, 11.95], [1.12, 12.25], [1.12, 12.25], [0.0, 12.25],
  ];
  const stoneGeo = lathe(THREE, prof, 32, 3, 4.0, (y) => {
    let v = 0.55 + 0.45 * smooth(-0.5, 2.0, y);
    v *= 1 - 0.18 * smooth(9.5, 11.0, y);
    const rust = smooth(10.5, 11.9, y) * 0.25;
    return [v, v * (1 - rust * 0.4), v * (1 - rust)];
  });
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex, vertexColors: true, roughness: 0.92, metalness: 0 });
  const stone = new THREE.Mesh(stoneGeo, stoneMat);
  stone.castShadow = stone.receiveShadow = true;
  group.add(stone);
  // --- iron work (roof, railing, mullions, door, windows)
  const iron = [];
  const rOf = (y) => y < 3.8 ? lerp(2.0, 1.8, (y - 0.8) / 3) : y < 7 ? lerp(1.8, 1.6, (y - 3.8) / 3.2) : lerp(1.6, 1.35, (y - 7) / 4);
  iron.push(lathe(THREE, [[1.0, 13.4], [1.32, 13.4], [1.32, 13.4], [1.32, 13.55], [1.32, 13.55], [0.9, 13.9], [0.35, 14.35], [0.12, 14.6], [0.12, 14.6], [0.0, 14.62]], 16, 1, 1));
  iron.push(place(THREE, new THREE.SphereGeometry(0.13, 10, 6), [0, 14.75, 0]));
  iron.push(place(THREE, new THREE.CylinderGeometry(0.02, 0.02, 0.8, 4), [0, 15.1, 0]));
  iron.push(place(THREE, new THREE.BoxGeometry(0.5, 0.02, 0.08), [0.12, 15.3, 0]));
  for (const y of [12.25, 13.4]) iron.push(place(THREE, new THREE.TorusGeometry(1.07, 0.04, 4, 24), [0, y, 0], [Math.PI / 2, 0, 0]));
  for (const y of [12.45, 12.85]) iron.push(place(THREE, new THREE.TorusGeometry(1.85, 0.022, 4, 40), [0, y, 0], [Math.PI / 2, 0, 0]));
  for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; iron.push(place(THREE, new THREE.CylinderGeometry(0.018, 0.018, 0.9, 4), [Math.sin(a) * 1.85, 12.4, Math.cos(a) * 1.85])); }
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; iron.push(place(THREE, new THREE.BoxGeometry(0.06, 1.15, 0.06), [Math.sin(a) * 1.07, 12.825, Math.cos(a) * 1.07], [0, a, 0])); }
  const doorA = Math.atan2(PIER_X - ISLET.x, 60 - ISLET.z);
  iron.push(place(THREE, new THREE.BoxGeometry(0.85, 1.75, 0.3), [Math.sin(doorA) * 1.97, 1.7, Math.cos(doorA) * 1.97], [0, doorA, 0]));
  for (const [y, a] of [[4.6, doorA + 0.6], [7.6, doorA - 1.9], [10.0, doorA + 2.6]]) {
    const r = rOf(y) - 0.03;
    iron.push(place(THREE, new THREE.BoxGeometry(0.42, 0.7, 0.2), [Math.sin(a) * r, y, Math.cos(a) * r], [0, a, 0]));
  }
  const ironGeo = mergeGeometries(iron.map((g) => keepAttrs(g, ['position', 'normal'])));
  const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.02, 0.022, 0.025), roughness: 0.55, metalness: 0.6 });
  const ironMesh = new THREE.Mesh(ironGeo, ironMat);
  ironMesh.castShadow = true;
  group.add(ironMesh);
  // --- lantern room glass + lamp
  const glassMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setRGB(0.04, 0.06, 0.07), roughness: 0.08, metalness: 0.1,
    transparent: true, opacity: 0.5, emissive: new THREE.Color().setRGB(1.0, 0.62, 0.3), emissiveIntensity: 0, depthWrite: false,
  });
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 1.15, 8, 1, true), glassMat);
  glass.position.y = 12.825;
  glass.renderOrder = 2;
  group.add(glass);
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.05, 0.035, 0.02) });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), lampMat);
  lamp.position.y = 12.8;
  group.add(lamp);
  const lampLocal = new THREE.Vector3(0, 12.8, 0);
  // glow billboard (hot core + big misty halo)
  const glow = makeGlow(THREE, glowShared, { color: new THREE.Color().setRGB(2.2, 1.5, 0.9), core: 1.2, halo: 2.2, fadeY: -1 });
  glow.scale.setScalar(15);
  glow.material.uniforms.uI.value = 0;
  glow.position.copy(lampLocal);
  glow.visible = false;
  group.add(glow);
  // rotating beams
  const beamGeoA = new THREE.CylinderGeometry(0.3, 6.5, 60, 20, 1, true);
  beamGeoA.translate(0, -30, 0);
  beamGeoA.rotateZ(Math.PI / 2);
  beamGeoA.rotateZ(-0.05);
  const beamGeo = mergeGeometries([keepAttrs(beamGeoA, ['position', 'normal']), keepAttrs(beamGeoA.clone().rotateY(Math.PI), ['position', 'normal'])]);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uLit: { value: 0 }, uColor: { value: new THREE.Color().setRGB(1.0, 0.78, 0.5) }, uTime },
    vertexShader: /* glsl */`
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying float vDepth; varying vec3 vWP;
      void main(){
        vAlong = length(position) / 60.0;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = -mv.xyz; vDepth = -mv.z;
        vWP = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uLit, uTime; uniform vec3 uColor;
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying float vDepth; varying vec3 vWP;
      ${GLSL_NOISE}
      void main(){
        // soft volumetric cone: thicker (brighter) through the middle, drifting mist noise inside
        float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
        float mist = vn2(vWP.xz * 0.16 + vec2(uTime * 0.21, -uTime * 0.13) + vWP.y * 0.11) * 0.7
                   + vn2(vWP.xz * 0.045 - vec2(uTime * 0.05, uTime * 0.02)) * 0.75;
        float haze = 0.45 + 0.9 * exp(-max(vWP.y, 0.0) * 0.06);
        float a = pow(1.0 - clamp(vAlong, 0.0, 1.0), 1.4) * edge * uLit * 0.42 * mist * haze * smoothstep(2.0, 12.0, vDepth);
        gl_FragColor = vec4(uColor * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.copy(lampLocal);
  beam.visible = false;
  beam.frustumCulled = false;
  group.add(beam);
  // (no PointLight: the dynamic-light budget is 4. The lit lamp shows through its glow, the beam,
  //  and its warm glint + sweeping beam on the water shader.)

  let lit = 0;
  function setLit(k) {
    lit = clamp01(k);
    lampMat.color.setRGB(0.05 + 6.0 * lit, 0.035 + 4.0 * lit, 0.02 + 2.0 * lit);
    glassMat.emissiveIntensity = 1.6 * lit;
    glow.material.uniforms.uI.value = lit;
    glow.visible = lit > 0.001;
    beamMat.uniforms.uLit.value = lit;
    beam.visible = lit > 0.001;
  }
  const lampWorld = new THREE.Vector3(ISLET.x, baseY + 12.8, ISLET.z);
  return {
    group, setLit, lampWorld, getLit: () => lit,
    beamAngle: () => beam.rotation.y,
    update(t) { beam.rotation.y = t * 0.55; },
  };
}

function buildGhostTree(THREE, baseY) {
  const R = rng(666), parts = [];
  const up = new THREE.Vector3(0, 1, 0);
  const grow = (start, dir, len, rad, depth) => {
    let cur = start.clone(), d = dir.clone();
    for (let s = 0; s < 2; s++) {
      const l = len / 2;
      const end = cur.clone().addScaledVector(d, l);
      const g = new THREE.CylinderGeometry(rad * 0.78, rad, l, 5, 1);
      const q = new THREE.Quaternion().setFromUnitVectors(up, d);
      g.applyQuaternion(q);
      const mid = cur.clone().add(end).multiplyScalar(0.5);
      g.translate(mid.x, mid.y, mid.z);
      parts.push(keepAttrs(g, ['position', 'normal']));
      cur = end; rad *= 0.78;
      d.add(new THREE.Vector3((R() - 0.5) * 0.5, (R() - 0.35) * 0.3, (R() - 0.5) * 0.5)).normalize();
    }
    if (depth <= 0) return;
    const kids = depth > 2 ? 2 : 2 + (R() < 0.5 ? 1 : 0);
    for (let k = 0; k < kids; k++) {
      const nd = d.clone().add(new THREE.Vector3((R() - 0.5) * 1.6, (R() - 0.2) * 0.7, (R() - 0.5) * 1.6)).normalize();
      grow(cur, nd, len * (0.62 + R() * 0.15), rad, depth - 1);
    }
  };
  grow(new THREE.Vector3(0, -1.0, 0), new THREE.Vector3(0.15, 1, 0.05).normalize(), 3.4, 0.22, 4);
  const g = mergeGeometries(parts);
  const mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(0.008, 0.009, 0.012) }));
  mesh.position.set(ISLET.x + 3.3, baseY - 0.7, ISLET.z + 2.0);
  mesh.scale.setScalar(1.15);
  return mesh;
}

// ---------------------------------------------------------------- pier
function buildPier(THREE, woodMat) {
  const R = rng(88);
  const thPier = Math.atan2(70, PIER_X);
  const zShore = Math.sqrt(Math.max(0, shoreR(thPier) ** 2 - PIER_X * PIER_X));
  const zEnd = zShore - 18, zLand = zShore + 5, DECK = 0.85;
  const parts = [];
  const raw = (g, su = 1) => remapUV(g, 0, 0.02, su, 0.44);
  for (let z = zEnd; z < zLand; z += 0.27) {
    if (R() < 0.03 && z > zEnd + 2) continue;
    const b = raw(new THREE.BoxGeometry(2.2 + (R() - 0.5) * 0.12, 0.05, 0.22), 1);
    remapUV(b, R() * 0.5, 0.05 + Math.floor(R() * 4) * 0.1, 1, 0.2);
    parts.push(place(THREE, b, [PIER_X + (R() - 0.5) * 0.06, DECK + (R() - 0.5) * 0.015, z], [(R() - 0.5) * 0.02, (R() - 0.5) * 0.03, (R() - 0.5) * 0.02]));
  }
  const len = zLand - zEnd;
  for (const sx of [-0.8, 0.8]) parts.push(place(THREE, raw(new THREE.BoxGeometry(0.1, 0.18, len), 4), [PIER_X + sx, DECK - 0.12, (zEnd + zLand) / 2]));
  for (let z = zEnd + 0.15; z < zLand; z += 2.2) {
    parts.push(place(THREE, raw(new THREE.BoxGeometry(2.3, 0.12, 0.12)), [PIER_X, DECK - 0.24, z]));
    const isEnd = z < zEnd + 0.5;
    for (const sx of [-1.05, 1.05]) {
      const top = DECK + (isEnd ? 0.45 : 0.06), bottom = Math.min(-2.2, terrainH(PIER_X + sx, z) - 0.5);
      const h = top - bottom;
      parts.push(place(THREE, raw(new THREE.CylinderGeometry(0.11, 0.13, h, 7), 1), [PIER_X + sx, bottom + h / 2, z], [(R() - 0.5) * 0.05, R() * 3, (R() - 0.5) * 0.05]));
    }
  }
  // mooring bollard
  parts.push(place(THREE, raw(new THREE.CylinderGeometry(0.09, 0.1, 0.35, 8)), [PIER_X + 0.75, DECK + 0.2, zEnd + 1.6]));
  const g = mergeGeometries(parts.map((q) => keepAttrs(q, ['position', 'normal', 'uv'])));
  const mesh = new THREE.Mesh(g, woodMat);
  const colliders = [];
  for (let z = zEnd; z < zShore + 1; z += 2) colliders.push({ x: PIER_X, z, r: 1.4 });
  return { mesh, zEnd, zShore, deckY: DECK, colliders };
}

// ---------------------------------------------------------------- boat
function buildBoat(THREE, woodMat) {
  const L = 3.4, NS = 30, NP = 12, M = 2 * NP + 1;
  const W = (t) => 0.6 * (t < 0.42 ? lerp(0.70, 1, Math.sin(t / 0.42 * Math.PI / 2)) : Math.pow(Math.max(0, Math.cos((t - 0.42) / 0.58 * Math.PI / 2)), 0.75));
  const TOP = (t) => 0.30 + 0.17 * Math.pow(t, 2.6) + 0.045 * (1 - t) * (1 - t);
  const KEEL = (t) => -0.20 + 0.27 * smooth(0.55, 1.0, t) + 0.035 * smooth(0.18, 0.0, t);
  const NEXP = (t) => lerp(2.7, 1.7, smooth(0.55, 1.0, t));
  const Z = (t) => L / 2 - t * L;
  const sect = (t, phi, inset) => {
    const w = Math.max(0, W(t) - inset), top = TOP(t), keel = KEEL(t) + inset, n = NEXP(t), a = phi * Math.PI / 2;
    return [w * Math.pow(Math.max(0, Math.cos(a)), 2 / n), top - (top - keel) * Math.pow(Math.sin(a), 2 / n)];
  };
  const surface = (inset, inner) => {
    const pos = [], uv = [], idx = [];
    for (let s = 0; s <= NS; s++) {
      const t = s / NS;
      for (let k = 0; k < M; k++) {
        const phi = 1 - Math.abs(k - NP) / NP, side = k < NP ? -1 : 1;
        const [x, y] = sect(t, phi, inset);
        pos.push(side * x, y, Z(t));
        uv.push(0.01 + t * 0.98, inner ? 0.02 + 0.44 * phi : 0.51 + 0.48 * phi);
      }
    }
    for (let s = 0; s < NS; s++) for (let k = 0; k < M - 1; k++) {
      const A = s * M + k, B = (s + 1) * M + k, C = A + 1, D = B + 1;
      if (inner) idx.push(A, C, B, B, C, D); else idx.push(A, B, C, B, D, C);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  const INSET = 0.035;
  const parts = [surface(0, false), surface(INSET, true)];
  // gunwale cap
  {
    const pos = [], uv = [], idx = [];
    for (const side of [-1, 1]) {
      const base = pos.length / 3;
      for (let s = 0; s <= NS; s++) {
        const t = s / NS, [xo, yo] = sect(t, 0, 0), [xi] = sect(t, 0, INSET);
        pos.push(side * xo, yo + 0.012, Z(t), side * xi, yo + 0.012, Z(t));
        uv.push(t, 0.46, t, 0.48);
      }
      for (let s = 0; s < NS; s++) {
        const O = base + s * 2, I = O + 1, O1 = O + 2, I1 = O + 3;
        if (side < 0) idx.push(O, I, O1, O1, I, I1); else idx.push(O, O1, I, O1, I1, I);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    parts.push(g);
  }
  // transom (outer face + inner face)
  for (const inner of [false, true]) {
    const pos = [], uv = [], idx = [];
    const t = 0, top = TOP(t), keel = KEEL(t), z = Z(t) - (inner ? 0.025 : 0);
    pos.push(0, (top + keel) / 2, z); uv.push(0.5, inner ? 0.24 : 0.72);
    for (let k = 0; k < M; k++) {
      const phi = 1 - Math.abs(k - NP) / NP, side = k < NP ? -1 : 1;
      const [x, y] = sect(t, phi, inner ? INSET : 0);
      pos.push(side * x, y, z);
      const vv = (y - keel) / (top - keel);
      uv.push(0.5 + side * x * 0.5, inner ? 0.04 + vv * 0.4 : 0.52 + (1 - vv) * 0.45);
    }
    for (let k = 1; k < M; k++) { if (inner) idx.push(0, k + 1, k); else idx.push(0, k, k + 1); }
    if (inner) idx.push(0, 1, M); else idx.push(0, M, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals();
    parts.push(g);
  }
  const raw = (g, su = 1) => remapUV(g, 0, 0.03, su, 0.42);
  // thwarts
  for (const t of [0.12, 0.40, 0.75]) {
    const w = 2 * (W(t) - INSET - 0.01);
    parts.push(place(THREE, raw(new THREE.BoxGeometry(w, 0.04, 0.24)), [0, TOP(t) - 0.13, Z(t)]));
  }
  // floorboards + keelson
  parts.push(place(THREE, raw(new THREE.BoxGeometry(0.56, 0.02, 1.5), 2), [0, -0.08, 0.25]));
  // oarlocks
  const tO = 0.48;
  for (const side of [-1, 1]) {
    parts.push(place(THREE, raw(new THREE.CylinderGeometry(0.03, 0.035, 0.1, 6)), [side * (W(tO) - 0.015), TOP(tO) + 0.05, Z(tO)]));
  }
  // bow lamp post + arm
  const tL = 0.9, zL = Z(tL);
  parts.push(place(THREE, raw(new THREE.CylinderGeometry(0.022, 0.028, 1.05, 6)), [0, 0.25 + 1.05 / 2, zL]));
  parts.push(place(THREE, raw(new THREE.BoxGeometry(0.03, 0.03, 0.42)), [0, 1.28, zL - 0.19]));
  const hullGeo = mergeGeometries(parts.map((q) => keepAttrs(q, ['position', 'normal', 'uv'])));
  const boat = new THREE.Group();
  boat.name = 'boat';
  const hull = new THREE.Mesh(hullGeo, woodMat);
  hull.name = 'hull';
  boat.add(hull);

  // oars
  const oarParts = [];
  const shaft = new THREE.CylinderGeometry(0.022, 0.026, 2.3, 6); shaft.rotateZ(Math.PI / 2); shaft.translate(-0.6, 0, 0);
  oarParts.push(raw(shaft, 2));
  const grip = new THREE.CylinderGeometry(0.03, 0.03, 0.25, 6); grip.rotateZ(Math.PI / 2); grip.translate(0.45, 0, 0);
  oarParts.push(raw(grip));
  const sleeve = new THREE.CylinderGeometry(0.031, 0.031, 0.2, 6); sleeve.rotateZ(Math.PI / 2);
  oarParts.push(remapUV(sleeve, 0, 0.02, 0.1, 0.02));
  const blade = new THREE.BoxGeometry(0.64, 0.014, 0.16, 4, 1, 1);
  {
    const bp = blade.attributes.position;
    for (let i = 0; i < bp.count; i++) { const x = bp.getX(i); bp.setZ(i, bp.getZ(i) * lerp(0.45, 1, Math.sqrt(clamp01((0.32 - x) / 0.64)))); }
    blade.translate(-1.53, 0, 0);
    remapUV(blade, 0.1, 0.6, 0.6, 0.3);
  }
  oarParts.push(blade);
  const oarGeoL = mergeGeometries(oarParts.map((q) => keepAttrs(q, ['position', 'normal', 'uv'])));
  oarGeoL.computeVertexNormals();
  const oarGeoR = mirrorX(oarGeoL);
  const pivotY = TOP(tO) + 0.07, pivotX = W(tO) - 0.015, pivotZ = Z(tO);
  const left = new THREE.Group(), right = new THREE.Group();
  left.name = 'oarPivotL'; right.name = 'oarPivotR';
  left.position.set(-pivotX, pivotY, pivotZ); right.position.set(pivotX, pivotY, pivotZ);
  left.add(new THREE.Mesh(oarGeoL, woodMat)); right.add(new THREE.Mesh(oarGeoR, woodMat));
  boat.add(left, right);
  boat.userData.oars = { left, right };
  // sweep: -1 = blade toward bow (catch), +1 = blade toward stern (finish); dip: 0 = blade in air, 1 = blade buried
  boat.userData.setOarPose = (side, sweep, dip) => {
    const s = THREE.MathUtils.clamp(sweep, -1.2, 1.2) * 0.6, d = 0.12 + clamp01(dip) * 0.22;
    if (side === 'left' || side === 'both') left.rotation.set(0, s, d);
    if (side === 'right' || side === 'both') right.rotation.set(0, -s, -d);
  };
  boat.userData.setOarPose('both', 0.3, 0.2);
  boat.userData.lampLocal = [0, 1.07, zL - 0.36];
  return boat;
}

// ---------------------------------------------------------------- mist & fireflies
function buildMist(THREE, tex, uTime) {
  const N = 34, R = rng(303);
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.attributes.position);
  g.setAttribute('uv', plane.attributes.uv);
  const off = new Float32Array(N * 3), sc = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = R() * Math.PI * 2, r = Math.sqrt(R()) * 88;
    off[i * 3] = Math.cos(a) * r; off[i * 3 + 1] = -0.4 - R() * 0.3; off[i * 3 + 2] = Math.sin(a) * r;
    sc[i * 3] = 18 + R() * 18; sc[i * 3 + 1] = 4 + R() * 4; sc[i * 3 + 2] = R();
  }
  g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
  g.setAttribute('aSc', new THREE.InstancedBufferAttribute(sc, 3));
  g.instanceCount = N;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uTime, uTex: { value: tex }, uColor: { value: new THREE.Color(0.05, 0.06, 0.08) }, uOpacity: { value: 0.2 } },
    vertexShader: /* glsl */`
      attribute vec3 aOff; attribute vec3 aSc;
      uniform float uTime;
      varying vec2 vUv; varying float vFade; varying float vSeed;
      void main(){
        vec3 c = aOff;
        c.x = mod(c.x + uTime * 0.35 * (0.6 + aSc.z) + 95.0, 190.0) - 95.0;
        c.z += sin(uTime * 0.05 + aSc.z * 10.0) * 4.0;
        vec3 right = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]);
        right = length(right) > 1e-4 ? normalize(right) : vec3(1.0, 0.0, 0.0);
        vec3 wp = c + right * position.x * aSc.x + vec3(0.0, position.y * aSc.y, 0.0);
        vec4 mv = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mv;
        vUv = uv; vSeed = aSc.z;
        float d = length(wp - cameraPosition);
        vFade = smoothstep(5.0, 16.0, d) * (1.0 - smoothstep(110.0, 160.0, d)) * (1.0 - smoothstep(82.0, 95.0, length(c.xz)));
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D uTex; uniform vec3 uColor; uniform float uOpacity;
      varying vec2 vUv; varying float vFade; varying float vSeed;
      void main(){
        float t = texture2D(uTex, vec2(fract(vUv.x * 0.6 + vSeed), vUv.y)).r;
        float edge = sin(3.14159 * vUv.x);
        float a = t * edge * vFade * uOpacity;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

function buildFireflies(THREE, uTime) {
  const N = 170, R = rng(515);
  const pos = new Float32Array(N * 3), ph = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let x, z;
    if (i < 125) {
      const th = R() * Math.PI * 2 - Math.PI, r = shoreR(th) + (R() - 0.4) * 8;
      x = Math.cos(th) * r; z = Math.sin(th) * r;
    } else {
      const a = R() * Math.PI * 2, r = 6 + R() * 5;
      x = ISLET.x + Math.cos(a) * r; z = ISLET.z + Math.sin(a) * r;
    }
    pos[i * 3] = x; pos[i * 3 + 1] = Math.max(0, terrainH(x, z)) + 0.4 + R() * 2.4; pos[i * 3 + 2] = z;
    ph[i] = R();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime, uPR: { value: 1 }, uAmt: { value: 1 }, uColor: { value: new THREE.Color().setRGB(1.8, 2.3, 0.7) } },
    vertexShader: /* glsl */`
      attribute float aPhase;
      uniform float uTime, uPR, uAmt;
      varying float vA;
      void main(){
        vec3 p = position;
        float t = uTime;
        p.x += sin(t * 0.31 + aPhase * 6.0) * 1.3 + sin(t * 0.83 + aPhase * 2.0) * 0.4;
        p.y += sin(t * 0.47 + aPhase * 4.0) * 0.5;
        p.z += cos(t * 0.27 + aPhase * 5.0) * 1.3;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float blink = pow(max(0.0, sin(t * (0.7 + fract(aPhase * 7.3) * 0.9) + aPhase * 20.0)), 4.0);
        float d = -mv.z;
        vA = blink * uAmt * (1.0 - smoothstep(45.0, 85.0, d));
        gl_PointSize = clamp(uPR * 9.0 * (12.0 / max(d, 1.0)), 1.0, 28.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; varying float vA;
      void main(){
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c) * 4.0;
        float a = (exp(-r2 * 6.0) + exp(-r2 * 30.0)) * 0.6 * vA;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

// ---------------------------------------------------------------- glow billboards
// One quad = hot core (blooms) + soft misty halo (doesn't). Thicker halo / dimmer core with distance in fog,
// and a soft fade toward the water plane so the halo never shows a hard cut where it meets the lake.
const GLOW_PLANE = { geo: null };
function makeGlow(THREE, shared, { color, core = 1, halo = 1, fadeY = 0.3 }) {
  if (!GLOW_PLANE.geo) GLOW_PLANE.geo = new THREE.PlaneGeometry(1, 1);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: {
      uTime: shared.uTime, uHaloAmt: shared.uHaloAmt, uFogD: shared.uFogD,
      uColor: { value: color.clone() }, uI: { value: 1 }, uCore: { value: core }, uHalo: { value: halo },
      uFadeY: { value: fadeY }, uSeed: { value: Math.random() * 50 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying float vWY; varying float vD;
      void main(){
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 sc = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
        mv.xy += position.xy * sc;
        vUv = uv;
        vD = -mv.z;
        vWY = cameraPosition.y + (vec4(mv.xyz, 0.0) * viewMatrix).y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uI, uCore, uHalo, uHaloAmt, uFogD, uFadeY, uTime, uSeed;
      varying vec2 vUv; varying float vWY; varying float vD;
      ${GLSL_NOISE}
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float r2 = dot(p, p);
        if (r2 > 1.0) discard;
        float fd = uFogD * 0.6 * vD;
        float clear = exp(-fd * fd);                                   // 1 near, ->0 deep in fog
        float core = (0.45 * exp(-r2 * 400.0) + 0.55 * exp(-r2 * 40.0)) * uCore * mix(0.4, 1.0, clear);
        float wisp = 0.55 + 0.9 * vn2(p * 2.3 + vec2(uSeed + uTime * 0.13, uTime * 0.05 - uSeed));
        float halo = exp(-r2 * 5.5) * 0.08 * uHalo * uHaloAmt * wisp * (1.0 + 1.4 * (1.0 - clear));
        float a = (core + halo) * uI * (1.0 - smoothstep(0.55, 1.0, r2));
        if (uFadeY > 0.0) a *= smoothstep(0.0, uFadeY, vWY);
        gl_FragColor = vec4(uColor * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(GLOW_PLANE.geo, m);
  mesh.name = 'glow';
  mesh.renderOrder = 6;
  return mesh;
}

// ---------------------------------------------------------------- moon (or dawn sun) shafts through the mist
function buildShafts(THREE, uTime) {
  const N = 8, R = rng(808);
  const plane = new THREE.PlaneGeometry(1, 1);
  plane.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.attributes.position);
  g.setAttribute('uv', plane.attributes.uv);
  const off = new Float32Array(N * 3), sc = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const a = (i / N + R() * 0.1) * Math.PI * 2, r = 10 + R() * 50;
    off[i * 3] = Math.cos(a) * r; off[i * 3 + 1] = Math.sin(a) * r; off[i * 3 + 2] = R() * 40;
    sc[i * 3] = 4 + R() * 8; sc[i * 3 + 1] = 90 + R() * 40; sc[i * 3 + 2] = 0.6 + R() * 0.8;
  }
  g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
  g.setAttribute('aSc', new THREE.InstancedBufferAttribute(sc, 3));
  g.instanceCount = N;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime, uDir: { value: new THREE.Vector3(0, 1, 0) }, uColor: { value: new THREE.Color() } },
    vertexShader: /* glsl */`
      attribute vec3 aOff; attribute vec3 aSc;
      uniform float uTime; uniform vec3 uDir;
      varying vec2 vUv; varying float vSeed; varying float vFade; varying float vWY;
      void main(){
        vec3 base = vec3(aOff.x + sin(uTime * 0.013 + aOff.z) * 6.0, -1.5, aOff.y + cos(uTime * 0.011 + aOff.z) * 6.0);
        vec3 axis = normalize(uDir);
        vec3 toCam = cameraPosition - base;
        vec3 side = cross(axis, toCam);
        side = length(side) > 1e-3 ? normalize(side) : vec3(1.0, 0.0, 0.0);
        vec3 wp = base + axis * position.y * aSc.y + side * position.x * aSc.x;
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        vUv = uv; vSeed = aOff.z; vWY = wp.y;
        float d = length(wp - cameraPosition);
        vFade = smoothstep(6.0, 24.0, d) * (1.0 - smoothstep(130.0, 190.0, d)) * aSc.z
              * (1.0 - 0.7 * abs(dot(axis, normalize(toCam))));
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uTime;
      varying vec2 vUv; varying float vSeed; varying float vFade; varying float vWY;
      ${GLSL_NOISE}
      void main(){
        float across = sin(3.14159 * vUv.x); across *= across;
        float along = smoothstep(0.0, 0.06, vUv.y) * pow(1.0 - vUv.y, 1.6);
        float n = vn2(vec2(vUv.x * 2.5 + vSeed, vUv.y * 5.0 - uTime * 0.04)) * 0.6
                + vn2(vec2(vUv.x * 7.0 - vSeed, vUv.y * 14.0 + uTime * 0.02)) * 0.5;
        float haze = exp(-max(vWY, 0.0) * 0.045);
        float a = across * along * n * haze * vFade;
        if (a < 0.002) discard;
        gl_FragColor = vec4(uColor * a, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.name = 'lightShafts';
  mesh.userData.maxCount = N;
  return mesh;
}

// ---------------------------------------------------------------- main
export async function createWorld({ THREE, renderer, scene, camera, onProgress }) {
  const progress = (k) => { try { onProgress && onProgress(k); } catch (e) { /* ignore */ } };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  progress(0.02);
  installFogChunks(THREE);

  renderer.toneMapping = THREE.ACESFilmicToneMapping;       // applied once: by OutputPass (composer) or on-screen render
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = true;
  if (camera && camera.far < 2000) { camera.far = 2000; camera.updateProjectionMatrix(); }
  const pr = Math.min(renderer.getPixelRatio ? renderer.getPixelRatio() : 1, 1.75);

  // ---- loads (parallel)
  let loaded = 0;
  const bump = () => { loaded++; progress(0.05 + loaded * 0.15); };
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  const hdr = (f) => preloadBinary(THREE, f).then((key) => new RGBELoader().loadAsync(key)).then((t) => {
    t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = false;
    t.needsUpdate = true; bump(); return t;
  }).catch((e) => { console.warn('[world] HDR failed', f, e); bump(); return null; });
  const gltfLoader = new GLTFLoader();
  // embedded textures: decode through <img> (blob: images are allowed by the page host; fetch of blob: may not be)
  gltfLoader.register((parser) => { parser.textureLoader = new THREE.TextureLoader(parser.options.manager); return { name: 'img_textures' }; });
  const glbP = preloadBinary(THREE, 'lantern.glb').then((key) => gltfLoader.loadAsync(key)).then((g) => { bump(); return g; })
    .catch((e) => { console.warn('[world] lantern.glb failed', e); bump(); return null; });
  const [nightTex, dawnTex, gltf] = await Promise.all([hdr('moonless_golf_1k.hdr'), hdr('spruit_sunrise_1k.hdr'), glbP]);
  progress(0.5);

  // ---- textures
  const waterNormals = makeWaterNormals(THREE);
  const woodTex = makeWoodTexture(THREE);
  await tick();
  const stoneTex = makeStoneTexture(THREE);
  const glowTex = makeGlowTexture(THREE);
  const mistTex = makeMistTexture(THREE);
  const moonTex = makeMoonTexture(THREE);
  progress(0.6);
  await tick();

  const uTime = { value: 0 };
  const glowShared = { uTime, uHaloAmt: { value: 1 }, uFogD: { value: 0.0055 } };
  const moonDir = new THREE.Vector3(0.12, 0.38, -0.92).normalize();
  const sunDir = new THREE.Vector3(-0.25, 0.2, -0.96).normalize();
  const ghostMoonDir = new THREE.Vector3(0.55, 0.30, -0.78).normalize();

  // ---- sky
  const skyMat = makeSkyMaterial(THREE, nightTex || black, dawnTex || black);
  if (!nightTex) skyMat.uniforms.uNightGain.value = 0;
  {
    // rotate dawn photo so its sun (u≈0.599, el≈8°) sits in the valley at sunDir's azimuth
    const hdrSunPhi = (0.599 - 0.5) * Math.PI * 2;
    skyMat.uniforms.uDawnRot.value = hdrSunPhi - Math.atan2(sunDir.z, sunDir.x);
    skyMat.uniforms.uMoonDir.value.copy(moonDir);
    skyMat.uniforms.uSunDir.value.copy(sunDir);
  }
  const domeGeo = new THREE.SphereGeometry(500, 48, 24);
  const dome = new THREE.Mesh(domeGeo, skyMat);
  dome.frustumCulled = false; dome.renderOrder = -1000; dome.name = 'skyDome';
  scene.add(dome);
  const stars = makeStars(THREE, uTime);
  stars.material.uniforms.uPR.value = pr;
  scene.add(stars);

  // ---- fog + lights
  scene.fog = new THREE.FogExp2(0x000000, 0.0055);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0.5);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.copy(moonDir).multiplyScalar(200);
  sun.castShadow = true;
  {
    const S = sun.shadow, cam = S.camera, H = 15;            // ±15 m box around the boat
    S.mapSize.set(1024, 1024);
    cam.left = -H; cam.right = H; cam.top = H; cam.bottom = -H; cam.near = 1; cam.far = 180;
    cam.updateProjectionMatrix();
    S.bias = -0.0004; S.normalBias = 0.035; S.radius = 2;
  }
  scene.add(sun);
  scene.add(sun.target);

  // ---- terrain & vegetation
  const terrain = buildTerrain(THREE);
  terrain.receiveShadow = true;
  scene.add(terrain);
  progress(0.68);
  await tick();
  scene.add(buildForest(THREE));
  progress(0.74);
  await tick();
  const reeds = buildReeds(THREE, uTime);
  scene.add(reeds);

  // ---- water
  const water = new Water(new THREE.PlaneGeometry(2400, 2400), {
    textureWidth: 512, textureHeight: 512, waterNormals, sunDirection: moonDir.clone(),
    sunColor: 0xffffff, waterColor: 0x000000, distortionScale: 0.9, fog: true, alpha: 1.0,
  });
  water.rotation.x = -Math.PI / 2;
  water.name = 'water';
  water.receiveShadow = true;
  {
    const U = water.material.uniforms;
    U.size.value = 3.5;
    U.uBase = { value: new THREE.Color() };
    U.uReflTint = { value: new THREE.Color(1, 1, 1) };
    U.uLamps = { value: Array.from({ length: WATER_LAMPS }, () => new THREE.Vector4()) };
    U.uLampCount = { value: 0 };
    U.uLampCol = { value: new THREE.Color().setRGB(1.0, 0.55, 0.22) };
    U.uBeam = { value: new THREE.Vector4(ISLET.x, ISLET.z, 0, 0) };
    U.uBeamCol = { value: new THREE.Color().setRGB(0.16, 0.12, 0.075) };
    U.uShadowC = { value: new THREE.Vector3(0, 0, 13.5) };
    U.uShadowFloor = { value: 0.55 };
    const fs0 = water.material.fragmentShader;
    water.material.fragmentShader = fs0
      .replace('uniform vec3 waterColor;', `uniform vec3 waterColor;
        uniform vec3 uBase; uniform vec3 uReflTint;
        #define WATER_LAMPS ${WATER_LAMPS}
        uniform vec4 uLamps[WATER_LAMPS]; uniform int uLampCount; uniform vec3 uLampCol;
        uniform vec4 uBeam; uniform vec3 uBeamCol; uniform vec3 uShadowC; uniform float uShadowFloor;`)
      .replace(/vec3 albedo = mix\([^;]*\);/, `
        // moon shadow (faded out before the edge of the boat-following shadow box)
        float shM = getShadowMask();
        shM = mix(1.0, shM, 1.0 - smoothstep(uShadowC.z * 0.75, uShadowC.z, length(worldPosition.xz - uShadowC.xy)));
        // warm lamps: rippled glints -> long streaks toward the viewer, plus a soft pool under each lamp
        vec3 lampSpec = vec3(0.0); float lampPool = 0.0;
        for (int i = 0; i < WATER_LAMPS; i++) {
          if (i >= uLampCount) break;
          vec3 Lv = uLamps[i].xyz - worldPosition.xyz;
          float d2 = max(dot(Lv, Lv), 2.0);
          vec3 hv = normalize(Lv * inversesqrt(d2) + eyeDirection);
          float nh = max(dot(surfaceNormal, hv), 0.0);
          float w = uLamps[i].w;
          lampSpec += w * (pow(nh, 260.0) * 3.0 + pow(nh, 34.0) * 0.1) / (1.0 + d2 * 0.05);
          lampPool += w / (1.0 + d2 * 1.4);
        }
        lampSpec = min(lampSpec, vec3(2.5));
        // lighthouse beam sweeping the misty surface
        vec3 beamL = vec3(0.0);
        if (uBeam.w > 0.001) {
          vec2 bv = worldPosition.xz - uBeam.xy;
          vec2 bd = vec2(cos(uBeam.z), sin(uBeam.z));
          float along = abs(dot(bv, bd));
          float perp = abs(bv.x * bd.y - bv.y * bd.x);
          float bw = 0.8 + along * 0.1;
          float bk = exp(-perp * perp / (bw * bw)) * smoothstep(4.0, 16.0, along) * exp(-along * 0.018);
          beamL = uBeamCol * bk * uBeam.w * (0.6 + 0.4 * clamp(noise.y + 0.5, 0.0, 1.0));
        }
        vec3 albedo = mix( scatter * shM + uLampCol * lampPool * 0.06,
                           ( uBase + clamp(reflectionSample, 0.0, 6.0) * uReflTint ) * mix( uShadowFloor, 1.0, shM ) + specularLight * shM,
                           reflectance ) + uLampCol * lampSpec + beamL;
        albedo = clamp(albedo, 0.0, 32.0);`);
    if (water.material.fragmentShader === fs0) console.warn('[world] water shader patch did not apply');
    water.material.needsUpdate = true;
    // HDR reflection target: keeps the moon's reflection bright and avoids banding in the dark
    const rt = U.mirrorSampler.value;
    if (rt) rt.type = THREE.HalfFloatType;
  }
  scene.add(water);
  progress(0.8);

  // ---- islet + lighthouse + rocks
  const islet = buildIslet(THREE);
  islet.mesh.castShadow = islet.mesh.receiveShadow = true;
  scene.add(islet.mesh);
  const baseY = islet.top - 0.15;
  const lh = buildLighthouse(THREE, stoneTex, baseY, glowShared, uTime);
  scene.add(lh.group);

  // ---- wood material (boat, pier, oars, lantern floats)
  const woodMat = new THREE.MeshStandardMaterial({ map: woodTex, bumpMap: woodTex, bumpScale: 1.5, roughness: 0.8, metalness: 0 });

  // ---- pier
  const pier = buildPier(THREE, woodMat);
  pier.mesh.castShadow = pier.mesh.receiveShadow = true;
  scene.add(pier.mesh);
  const shoreRocks = buildShoreRocks(THREE, pier.zShore);
  shoreRocks.castShadow = shoreRocks.receiveShadow = true;
  scene.add(shoreRocks);

  // ---- lantern template (glTF head + wooden float + additive glow)
  let lanternGeo = null, lanternBaseMat = null, poleParts = null;
  if (gltf) {
    const head = gltf.scene.getObjectByName('LanternPole_Lantern');
    const body = gltf.scene.getObjectByName('LanternPole_Body');
    const chain = gltf.scene.getObjectByName('LanternPole_Chain');
    if (head && head.isMesh) {
      lanternGeo = head.geometry;
      lanternBaseMat = head.material;
      lanternBaseMat.emissive.setRGB(1.0, 0.55, 0.22);
      if (body && chain) poleParts = { body, chain, head };
    }
  }
  if (!lanternGeo) {           // procedural fallback
    lanternGeo = mergeGeometries([
      keepAttrs(new THREE.CylinderGeometry(1.0, 1.0, 3.0, 8), ['position', 'normal', 'uv']),
      keepAttrs(place(THREE, new THREE.ConeGeometry(1.3, 1.2, 8), [0, 2.1, 0]), ['position', 'normal', 'uv']),
    ]);
    lanternBaseMat = new THREE.MeshStandardMaterial({ color: 0x2a2118, roughness: 0.6, emissive: new THREE.Color(1.0, 0.55, 0.22) });
  }
  const floatGeo = keepAttrs(remapUV(new THREE.CylinderGeometry(0.3, 0.34, 0.09, 12), 0, 0.03, 1, 0.42), ['position', 'normal', 'uv']);
  const lanterns = new Set();
  const glowColor = new THREE.Color().setRGB(1.9, 1.15, 0.55);

  class LanternObject extends THREE.Group {
    clone() {
      const l = makeLantern();
      l.position.copy(this.position); l.quaternion.copy(this.quaternion); l.scale.copy(this.scale);
      l.name = this.name; l.visible = this.visible;
      l.userData.setGlow(this.userData.glow);
      return l;
    }
  }
  function makeLantern() {
    const g = new LanternObject();
    g.name = 'lantern';
    const mat = lanternBaseMat.clone();
    const body = new THREE.Mesh(lanternGeo, mat);
    body.scale.setScalar(LANTERN_SCALE);
    body.position.y = 0.045 + 0.30;
    const flt = new THREE.Mesh(floatGeo, woodMat);
    flt.position.y = 0.0;
    body.castShadow = flt.castShadow = true;
    const glow = makeGlow(THREE, glowShared, { color: glowColor, core: 1, halo: 1.3, fadeY: 0.3 });
    glow.position.y = 0.33;
    g.add(flt, body, glow);
    const rec = { g, mat, bill: glow, glowU: glow.material.uniforms, glow: 0.6, ph: Math.random() * 100 };
    g.userData.glow = 0.6;
    g.userData.setGlow = (k) => { rec.glow = clamp01(k); g.userData.glow = rec.glow; applyLantern(rec, 1); };
    g.userData.setFloatVisible = (v) => { flt.visible = !!v; };
    applyLantern(rec, 1);
    lanterns.add(rec);
    return g;
  }
  function applyLantern(rec, flick) {
    const k = rec.glow;
    rec.mat.emissiveIntensity = (0.25 + 3.2 * k) * flick;
    rec.glowU.uI.value = (0.12 + 0.88 * k) * flick;
    const s = 2.4 + 3.0 * k;                    // quad holds core + halo (core ≈ 0.13 m, halo ≈ 2 m)
    rec.bill.scale.set(s, s, 1);
  }
  const lanternTemplate = makeLantern();

  // ---- pier lamp (full glTF lamp post) + boat
  const pierLampGlows = [];
  if (poleParts) {
    const S = LANTERN_SCALE;
    const grp = new THREE.Group();
    const lampMat = lanternBaseMat.clone();
    lampMat.emissiveIntensity = 2.6;
    for (const m of [poleParts.body, poleParts.chain, poleParts.head]) {
      const mesh = new THREE.Mesh(m.geometry, m === poleParts.head ? lampMat : lanternBaseMat);
      mesh.position.copy(m.position);
      grp.add(mesh);
    }
    // locate the post's foot from the body geometry
    const bp = poleParts.body.geometry.attributes.position;
    let minY = Infinity;
    for (let i = 0; i < bp.count; i++) minY = Math.min(minY, bp.getY(i));
    let fx = 0, fz = 0, fn = 0;
    for (let i = 0; i < bp.count; i++) if (bp.getY(i) < minY + 1.0) { fx += bp.getX(i); fz += bp.getZ(i); fn++; }
    fx = fx / Math.max(1, fn) + poleParts.body.position.x; fz = fz / Math.max(1, fn) + poleParts.body.position.z;
    const footY = minY + poleParts.body.position.y;
    grp.scale.setScalar(S);
    grp.position.set(PIER_X - 1.0 - fx * S, pier.deckY - footY * S, pier.zEnd + 0.5 - fz * S);
    grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    scene.add(grp);
    const glow = makeGlow(THREE, glowShared, { color: glowColor, core: 1, halo: 1.5, fadeY: 0.6 });
    glow.material.uniforms.uI.value = 0.9;
    glow.scale.set(4.8, 4.8, 1);
    glow.position.copy(poleParts.head.position).multiplyScalar(S).add(grp.position);
    scene.add(glow);
    pierLampGlows.push(glow);
  }

  const boat = buildBoat(THREE, woodMat);
  boat.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  const start = { position: new THREE.Vector3(0.4, 0, pier.zEnd + 1.5), yaw: 0 };
  boat.position.copy(start.position);
  scene.add(boat);
  // bow lamp: small clone of the lantern head + glow + the boat's warm point light
  const boatLampRec = (() => {
    const mat = lanternBaseMat.clone();
    mat.emissiveIntensity = 2.4;
    const head = new THREE.Mesh(lanternGeo, mat);
    head.scale.setScalar(LANTERN_SCALE * 0.55);
    head.position.set(...boat.userData.lampLocal);
    head.castShadow = true;
    boat.add(head);
    const glow = makeGlow(THREE, glowShared, { color: glowColor, core: 0.8, halo: 1.2, fadeY: 0.4 });
    glow.material.uniforms.uI.value = 0.55;
    glow.scale.set(2.6, 2.6, 1);
    glow.position.copy(head.position).add(new THREE.Vector3(0, -0.02, 0));
    boat.add(glow);
    const light = new THREE.PointLight(new THREE.Color().setRGB(1.0, 0.62, 0.3), 3.0, 14, 2);
    light.position.copy(head.position).add(new THREE.Vector3(0, -0.05, 0));
    boat.add(light);
    return { mat, glow, light, local: head.position.clone() };
  })();
  // carry light: the warm trail of gathered lanterns (driven by setCarryLight; always in the scene so
  // shaders never recompile — intensity 0 = off). Dynamic light #4 (moon, hemi, bow lamp, carry).
  const carry = new THREE.PointLight(new THREE.Color().setRGB(1.0, 0.6, 0.28), 0, 18, 2);
  carry.name = 'carryLight';
  carry.position.set(start.position.x, 1.2, start.position.z + 3);
  scene.add(carry);
  let carryK = 0;
  progress(0.88);
  await tick();

  // ---- mist, fireflies
  const mist = buildMist(THREE, mistTex, uTime);
  scene.add(mist);
  const flies = buildFireflies(THREE, uTime);
  flies.material.uniforms.uPR.value = pr;
  scene.add(flies);
  const shafts = buildShafts(THREE, uTime);
  scene.add(shafts);

  // ---- ghost group (reflection-only)
  const ghostGroup = new THREE.Group();
  ghostGroup.name = 'ghostGroup';
  ghostGroup.visible = false;
  const ghostTree = buildGhostTree(THREE, baseY);
  ghostGroup.add(ghostTree);
  const ghostMoon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, color: new THREE.Color().setRGB(0.9, 1.25, 1.15), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  ghostMoon.scale.set(80, 80, 1);
  ghostGroup.add(ghostMoon);
  const ghostBeacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color().setRGB(1.6, 1.1, 0.7), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  ghostBeacon.scale.set(5, 5, 1);
  ghostBeacon.position.copy(lh.lampWorld);
  ghostGroup.add(ghostBeacon);
  scene.add(ghostGroup);

  let ghostInMain = false;
  // mirror pass: ghostGroup shows only in the reflection. The wrapper also captures Water's private
  // reflection render target once (so setQuality can resize it 512 <-> 256).
  const mirrorTex = water.material.uniforms.mirrorSampler.value;
  let waterRT = null, waterRTSize = 512;
  {
    const orig = water.onBeforeRender;
    water.onBeforeRender = function (r, s, c, g, m, gr) {
      if (waterRT && waterRT.width !== waterRTSize) waterRT.setSize(waterRTSize, waterRTSize);
      ghostGroup.visible = !ghostInMain;
      let srt = null;
      if (!waterRT) {
        srt = r.setRenderTarget;
        r.setRenderTarget = function (rt, ...a) {
          if (rt && rt.texture === mirrorTex) waterRT = rt;
          return srt.call(this, rt, ...a);
        };
      }
      try { orig.call(this, r, s, c, g, m, gr); } finally {
        ghostGroup.visible = ghostInMain;
        if (srt) r.setRenderTarget = srt;
      }
    };
  }

  // ---- environment (PMREM of our own sky so materials match the phase)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(domeGeo, skyMat));
  let envRT = null, envKey = '';
  function regenEnv(key) {
    if (key === envKey) return;
    envKey = key;
    const old = envRT;
    envRT = pmrem.fromScene(envScene, 0.02, 0.1, 1000);
    scene.environment = envRT.texture;
    if (old) old.dispose();
  }

  // ---- spawn points
  const spawnPoints = [];
  {
    const R = rng(2024);
    const ok = (x, z, minSep) => {
      if (Math.hypot(x - ISLET.x, z - ISLET.z) < 15) return false;
      if (z > pier.zEnd - 7 && Math.abs(x - PIER_X) < 9) return false;
      if (Math.hypot(x - start.position.x, z - start.position.z) < 14) return false;
      for (const p of spawnPoints) if (Math.hypot(p.x - x, p.z - z) < minSep) return false;
      return true;
    };
    for (let pass = 0; pass < 3 && spawnPoints.length < 12; pass++) {
      const sep = [13, 10, 7][pass];
      for (let i = 0; i < 4000 && spawnPoints.length < 12; i++) {
        const a = R() * Math.PI * 2, r = 12 + Math.sqrt(R()) * 42;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (ok(x, z, sep)) spawnPoints.push(new THREE.Vector3(x, 0, z));
      }
    }
  }
  const ghostSpot = new THREE.Vector3(14, 0, -18);

  // ---- post-processing (lazy: built on the first world.render())
  const gradeU = {
    uGain: { value: new THREE.Color(1, 1, 1) }, uLift: { value: new THREE.Color(0, 0, 0) }, uSat: { value: 1 },
    uVig: { value: 0.4 }, uGrain: { value: 0.035 }, uGTime: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) },
  };
  const post = {
    ok: true, composer: null, renderPass: null, bloom: null, out: null,
    quality: 'high', bloomScale: 1, bloomT: 1, bloomS: 0.8, grain: 0.035,
    w: 0, h: 0, rw: -1, rh: -1, reqW: 0, reqH: 0, reqStamp: '', prReq: 0, prUsed: 0, lampMax: WATER_LAMPS,
  };
  const sizeTmp = new THREE.Vector2();
  function postSupported() {
    try {
      const e = renderer.extensions;
      return !!(e && (e.has('EXT_color_buffer_float') || e.has('EXT_color_buffer_half_float')));
    } catch (e) { return false; }
  }
  function patchOutputPass(pass) {
    Object.assign(pass.uniforms, gradeU);                     // same uniform objects -> applyLook drives them
    const fs = pass.material.fragmentShader;
    let f = fs.replace('varying vec2 vUv;', `varying vec2 vUv;
      uniform vec3 uGain; uniform vec3 uLift; uniform float uSat, uVig, uGrain, uGTime; uniform vec2 uRes;
      float gHash(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }`);
    f = f.replace('gl_FragColor = texture2D( tDiffuse, vUv );', `gl_FragColor = texture2D( tDiffuse, vUv );
      // per-phase grade in linear HDR (before ACES): tint gain, coloured lift in the blacks, saturation
      gl_FragColor.rgb = clamp( gl_FragColor.rgb, 0.0, 64.0 );
      vec3 gc = gl_FragColor.rgb * uGain + uLift;
      float gl0 = dot(gc, vec3(0.2126, 0.7152, 0.0722));
      gl_FragColor.rgb = max(mix(vec3(gl0), gc, uSat), 0.0);`);
    f = f.replace(/(gl_FragColor = sRGBTransferOETF\( gl_FragColor \);\s*#endif)/, `$1
      // display space: vignette, film grain (less in highlights), 1/255 dither against banding
      vec2 q = vUv - 0.5;
      gl_FragColor.rgb *= 1.0 - uVig * smoothstep(0.06, 0.5, dot(q, q) * 1.15);
      vec2 px = vUv * uRes;
      float gn = gHash(px + fract(uGTime * 7.31) * 517.0) - 0.5;
      float gLum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
      gl_FragColor.rgb += gn * uGrain * (1.0 - 0.7 * gLum) + (gHash(px * 1.37 + 11.0) - 0.5) / 255.0;`);
    if (f === fs || !f.includes('uVig') || !f.includes('uGain')) console.warn('[world] OutputPass grade patch incomplete');
    pass.material.fragmentShader = f;
    pass.material.needsUpdate = true;
  }
  function buildComposer() {
    const hi = post.quality === 'high';
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: hi && !MOBILE ? 4 : 0 });
    rt.texture.name = 'world.post.rt';
    const composer = new EffectComposer(renderer, rt);
    const renderPass = new RenderPass(scene, camera);
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), post.bloomS, 0.55, post.bloomT);
    bloom.highPassUniforms.smoothWidth.value = 0.35;
    {                                                        // one bad pixel must not smear across the screen
      const hp = bloom.materialHighPassFilter, f0 = hp.fragmentShader;
      hp.fragmentShader = f0.replace('vec4 texel = texture2D( tDiffuse, vUv );',
        'vec4 texel = texture2D( tDiffuse, vUv ); texel.rgb = clamp( texel.rgb, 0.0, 64.0 );');
      if (hp.fragmentShader === f0) console.warn('[world] bloom sanitize patch did not apply');
      hp.needsUpdate = true;
    }
    const bloomSetSize = bloom.setSize.bind(bloom);
    // UnrealBloom halves the size it gets; scaling here gives half-res (high) / quarter-res (low) bloom
    bloom.setSize = (w, h) => bloomSetSize(Math.max(4, Math.round(w * post.bloomScale)), Math.max(4, Math.round(h * post.bloomScale)));
    const out = new OutputPass();
    patchOutputPass(out);
    out.needsSwap = false;                                   // scene always lives in one buffer: only it is allocated
    composer.addPass(renderPass);
    composer.addPass(bloom);
    composer.addPass(out);
    Object.assign(post, { composer, renderPass, bloom, out });
    post.w = 0;                                              // force applySize
  }
  // Size: an explicit setSize(w, h, pr) wins; otherwise (or once the renderer itself is resized
  // again) the composer follows renderer.getSize() / getPixelRatio(). Pixel ratio is capped at
  // 1.75 on 'high' and 1.25 on 'low' (the final pass upsamples to the canvas).
  function prCap(pr) { return Math.max(0.5, Math.min(pr || 1, post.quality === 'high' ? 1.75 : 1.25)); }
  function applySize() {
    renderer.getSize(sizeTmp);
    if (sizeTmp.x !== post.rw || sizeTmp.y !== post.rh) {   // renderer resized since we last looked
      post.rw = sizeTmp.x; post.rh = sizeTmp.y;
      if (post.reqStamp !== post.rw + 'x' + post.rh) post.reqW = post.reqH = 0;
    }
    const w = Math.max(1, post.reqW || sizeTmp.x), h = Math.max(1, post.reqH || sizeTmp.y);
    const pr = prCap(post.prReq || (renderer.getPixelRatio ? renderer.getPixelRatio() : 1));
    post.w = w; post.h = h; post.prUsed = pr;
    stars.material.uniforms.uPR.value = pr;
    flies.material.uniforms.uPR.value = pr;
    gradeU.uRes.value.set(Math.round(w * pr), Math.round(h * pr));
    if (post.composer) {                                   // whole-pixel buffer sizes (pr folded in, composer pr = 1)
      post.composer._pixelRatio = 1;
      post.composer.setSize(Math.max(1, Math.round(w * pr)), Math.max(1, Math.round(h * pr)));
    }
  }
  function sizeDirty() {
    renderer.getSize(sizeTmp);
    if (!post.w || sizeTmp.x !== post.rw || sizeTmp.y !== post.rh) return true;
    return prCap(post.prReq || renderer.getPixelRatio()) !== post.prUsed;
  }
  function setSize(width, height, pixelRatio) {
    renderer.getSize(sizeTmp);
    post.rw = sizeTmp.x; post.rh = sizeTmp.y;
    if (width > 0 && height > 0) { post.reqW = width; post.reqH = height; post.reqStamp = post.rw + 'x' + post.rh; }
    if (pixelRatio > 0) post.prReq = pixelRatio;
    applySize();
  }
  function setQuality(q) {
    post.basic = q === 'basic';
    post.ok = !post.basic;                                   // basic = plain render, no composer
    post.quality = q === 'high' ? 'high' : 'low';
    const hi = post.quality === 'high';
    const ms = hi ? 1024 : 512;
    if (sun.shadow.mapSize.x !== ms) {
      sun.shadow.mapSize.set(ms, ms);
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    }
    post.bloomScale = hi ? 1 : 0.5;
    post.grain = hi ? 0.035 : 0;
    gradeU.uGrain.value = post.grain;
    waterRTSize = hi ? 512 : 256;
    post.lampMax = hi ? WATER_LAMPS : 6;
    shafts.geometry.instanceCount = hi ? shafts.userData.maxCount : 3;
    if (post.composer) {
      const n = hi ? 4 : 0;
      for (const t of [post.composer.renderTarget1, post.composer.renderTarget2]) {
        if (t.samples !== n && !(n && MOBILE)) { t.samples = n; t.dispose(); }
      }
    }
    post.w = 0;                                              // re-apply sizes (pixel-ratio cap, bloom scale)
    applySize();
  }
  function render(r, s, c) {
    r = r || renderer; s = s || scene; c = c || camera;
    if (post.ok && r === renderer && c) {
      try {
        if (!post.composer) {
          if (!postSupported()) throw new Error('no float colour buffers');
          buildComposer();
        }
        if (sizeDirty()) applySize();
        post.renderPass.scene = s; post.renderPass.camera = c;
        post.bloom.threshold = post.bloomT; post.bloom.strength = post.bloomS;
        post.composer.render();
        return;
      } catch (e) {
        console.warn('[world] post-processing off, plain render from now on:', e);
        post.ok = false;
      }
    }
    r.setRenderTarget(null);
    r.render(s, c);
  }
  function setCarryLight(position, intensity) {
    if (position) carry.position.copy(position);
    carryK = clamp01(intensity || 0);
  }

  // ---- shadow box follows the boat (texel-snapped so its edges don't crawl)
  const lightDir = moonDir.clone();
  const SH_HALF = 15, SH_DIST = 80, UPV = new THREE.Vector3(0, 1, 0);
  const shX = new THREE.Vector3(), shY = new THREE.Vector3(), shC = new THREE.Vector3(), boatW = new THREE.Vector3();
  function placeShadow() {
    boat.getWorldPosition(boatW);
    shX.crossVectors(UPV, lightDir).normalize();
    shY.crossVectors(lightDir, shX);
    const tex = (2 * SH_HALF) / sun.shadow.mapSize.x;
    const px = Math.round(boatW.dot(shX) / tex) * tex, py = Math.round(boatW.dot(shY) / tex) * tex;
    shC.copy(shX).multiplyScalar(px).addScaledVector(shY, py).addScaledVector(lightDir, boatW.dot(lightDir));
    sun.target.position.copy(shC);
    sun.position.copy(shC).addScaledVector(lightDir, SH_DIST);
    water.material.uniforms.uShadowC.value.set(boatW.x, boatW.z, SH_HALF - 1.5);
  }

  // ---- look / phases
  let phaseName = 'night', phaseK = 0, bright = 0;
  const tmpDir = new THREE.Vector3();
  function applyLook() {
    const L = phaseName === 'night' || phaseK <= 0 ? LOOKS.night : blendLook(LOOKS.night, LOOKS[phaseName], phaseK);
    const dW = phaseName === 'dawn' ? phaseK : 0, mW = phaseName === 'mirror' ? phaseK : 0;
    const b = bright;
    const hor = L.hor.map((v) => v * (1 + 0.45 * b));
    const U = skyMat.uniforms;
    U.uTop.value.setRGB(...L.top);
    U.uHorizon.value.setRGB(...hor);
    U.uNightGain.value = nightTex ? L.nightGain : 0;
    U.uDawnMix.value = dawnTex ? L.dawnMix : 0;
    U.uMoonAmt.value = L.moonAmt; U.uMoonCol.value.setRGB(...L.moonCol);
    U.uSunAmt.value = L.sunAmt; U.uMirror.value = L.mirror;
    scene.fog.color.setRGB(...hor);
    scene.fog.density = L.fogD * (1 - 0.15 * b);
    renderer.toneMappingExposure = L.exp * (1 + 0.22 * b);
    tmpDir.copy(moonDir).lerp(sunDir, dW).normalize();
    lightDir.copy(tmpDir);
    placeShadow();
    sun.color.setRGB(...L.lightCol); sun.intensity = L.lightI * (1 + 0.35 * b);
    hemi.color.setRGB(...L.hemiS); hemi.groundColor.setRGB(...L.hemiG); hemi.intensity = L.hemiI * (1 + 1.0 * b);
    const W = water.material.uniforms;
    W.sunDirection.value.copy(tmpDir);
    W.sunColor.value.setRGB(...L.wSpec);
    W.waterColor.value.setRGB(...L.wCol);
    W.uBase.value.setRGB(...L.wBase.map((v) => v * (1 + 1.5 * b)));
    W.uReflTint.value.setRGB(...L.wRefl);
    stars.material.uniforms.uAmt.value = L.stars;
    flies.material.uniforms.uAmt.value = L.flies;
    mist.material.uniforms.uOpacity.value = L.mist;
    mist.material.uniforms.uColor.value.setRGB(hor[0] * L.mistCol, hor[1] * L.mistCol, hor[2] * L.mistCol);
    ghostInMain = mW > 0.5;
    ghostGroup.visible = ghostInMain;
    ghostMoon.material.opacity = 0.55 * (1 - dW);
    // light & post look
    glowShared.uHaloAmt.value = L.mist * 5;
    glowShared.uFogD.value = scene.fog.density;
    shafts.material.uniforms.uDir.value.copy(tmpDir);
    shafts.material.uniforms.uColor.value.setRGB(...L.lightCol).multiplyScalar(0.03 * L.shaft * (1 + 0.3 * b));
    gradeU.uGain.value.setRGB(...L.gGain);
    gradeU.uLift.value.setRGB(...L.gLift);
    gradeU.uSat.value = L.gSat;
    gradeU.uVig.value = L.vig;
    post.bloomT = L.bloomT / Math.max(0.2, renderer.toneMappingExposure);
    post.bloomS = L.bloomS * (1 + 0.2 * b);
    regenEnv(`${phaseName}:${Math.round(phaseK * 2)}`);
  }
  function setPhase(name, k = 1) {
    if (!LOOKS[name]) return;
    phaseName = name; phaseK = clamp01(k);
    applyLook();
  }
  function setBrightness(k) { bright = clamp01(k); applyLook(); }
  applyLook();
  lh.setLit(0);
  progress(1);

  // ---- per-frame
  const camTmp = new THREE.Vector3();
  function update(dt, t, cameraPos) {
    const cp = cameraPos || (camera ? camera.getWorldPosition(camTmp) : camTmp.set(0, 5, 0));
    uTime.value = t;
    skyMat.uniforms.uTime.value = t;
    water.material.uniforms.time.value = t * 0.35;
    dome.position.copy(cp);
    stars.position.copy(cp);
    ghostMoon.position.copy(cp).addScaledVector(ghostMoonDir, 420);
    lh.update(t);
    ghostBeacon.material.opacity = (0.35 + 0.15 * Math.sin(t * 0.7)) * (1 - lh.getLit());
    for (const rec of lanterns) {
      if (!rec.g.parent) continue;
      const f = 1 + 0.06 * Math.sin(t * 13.0 + rec.ph) + 0.04 * Math.sin(t * 23.7 + rec.ph * 1.7) + 0.03 * Math.sin(t * 3.1 + rec.ph);
      applyLantern(rec, f);
    }
    const bf = 1 + 0.05 * Math.sin(t * 11.0) + 0.04 * Math.sin(t * 17.3) + 0.03 * Math.sin(t * 2.3);
    boatLampRec.light.intensity = 3.0 * bf;
    boatLampRec.mat.emissiveIntensity = 2.4 * bf;
    boatLampRec.glow.material.uniforms.uI.value = 0.6 * bf;
    for (const g of pierLampGlows) g.material.uniforms.uI.value = 0.85 + 0.05 * Math.sin(t * 9.0 + 1.0) + 0.03 * Math.sin(t * 23.0);
    const cf = 1 + 0.07 * Math.sin(t * 9.7) + 0.05 * Math.sin(t * 15.1 + 2.0) + 0.04 * Math.sin(t * 2.9);
    carry.intensity = 8.0 * carryK * cf;
    gradeU.uGTime.value = t;

    // shadows: follow the boat; reeds only cast when the boat is near a shore (and only on 'high')
    placeShadow();
    reeds.castShadow = post.quality === 'high' && Math.hypot(boatW.x, boatW.z) > 44;

    // warm lamps for the water shader (nearest first)
    let nc = 0;
    const push = (p, w) => {
      if (w <= 0.003 || nc >= lampPool.length) return;
      const e = lampPool[nc++]; e.p.copy(p); e.w = w; e.d = e.p.distanceToSquared(cp);
    };
    boat.localToWorld(lampTmp.copy(boatLampRec.local));
    push(lampTmp, 0.7 * bf);
    for (const g of pierLampGlows) push(g.getWorldPosition(lampTmp), 0.9);
    push(lh.lampWorld, 3.5 * lh.getLit());
    push(carry.position, 0.6 * carryK * cf);
    for (const rec of lanterns) {
      if (!rec.g.parent || !shownInMain(rec.g)) continue;
      push(rec.bill.getWorldPosition(lampTmp), (0.25 + 0.9 * rec.glow) * rec.glowU.uI.value / Math.max(0.12 + 0.88 * rec.glow, 1e-3));
    }
    for (let i = 1; i < nc; i++) {                         // insertion sort by distance (nc is small)
      const e = lampPool[i]; let j = i - 1;
      while (j >= 0 && lampPool[j].d > e.d) { lampPool[j + 1] = lampPool[j]; j--; }
      lampPool[j + 1] = e;
    }
    const WU = water.material.uniforms, n = Math.min(nc, post.lampMax);
    for (let i = 0; i < n; i++) { const e = lampPool[i]; WU.uLamps.value[i].set(e.p.x, e.p.y, e.p.z, e.w); }
    WU.uLampCount.value = n;
    WU.uBeam.value.set(lh.lampWorld.x, lh.lampWorld.z, -lh.beamAngle(), lh.getLit());
  }
  const lampPool = Array.from({ length: 24 }, () => ({ p: new THREE.Vector3(), w: 0, d: 0 }));
  const lampTmp = new THREE.Vector3();
  function shownInMain(o) {
    while (o) {
      if (o === ghostGroup) { if (!ghostInMain) return false; }
      else if (!o.visible) return false;
      if (o === scene) return true;
      o = o.parent;
    }
    return false;
  }

  const lighthouse = {
    position: new THREE.Vector3(ISLET.x, 0, ISLET.z),
    lampPosition: lh.lampWorld.clone(),
    object: lh.group,
    setLit: lh.setLit,
  };

  return {
    water, boat, lanternTemplate, lighthouse, ghostGroup, spawnPoints,
    bounds: { radius: BOUNDS_R },
    setPhase, setBrightness, update,
    // ---- light / post (feature-detect these)
    render,          // render(renderer?, scene?, camera?): composer (HDR + MSAA on high, bloom, grade/vignette/grain,
                     //   ACES + exposure + sRGB once in OutputPass) when the GPU has float colour buffers and
                     //   `renderer` is the one given to createWorld; otherwise renderer.render(scene, camera).
                     //   Call AFTER update() each frame, instead of renderer.render.
    setSize,         // setSize(cssWidth, cssHeight, pixelRatio): resize composer + passes (call after renderer.setSize).
                     //   Without it render() follows renderer.getSize()/getPixelRatio() itself. PR capped 1.75 / 1.25 (low).
    setQuality,      // setQuality('high'|'low'). high (default): shadow 1024, half-res bloom, grain, 4× MSAA,
                     //   reflection 512, 12 water lamps, 8 light shafts, reeds cast near shore.
                     //   low: shadow 512, quarter-res bloom, no grain, no MSAA, reflection 256, 6 lamps, 3 shafts.
    setCarryLight,   // setCarryLight(Vector3 worldPos, 0..1): warm PointLight (no shadow) for the trail of gathered
                     //   lanterns; also adds a warm pool/streak on the water. 0 = off (light stays in scene).
    getQuality: () => (post.basic ? 'basic' : post.quality),   // 'basic' = plain render, no post-processing
    // extras
    makeLantern,                                           // same as lanternTemplate.clone()
    start,                                                 // boat start pose (yaw 0 = facing -Z)
    colliders: [{ x: ISLET.x, z: ISLET.z, r: 9.5 }, ...pier.colliders],
    ghostSpot,                                             // suggested spot for the reflection-only 7th lantern
    islet: new THREE.Vector3(ISLET.x, 0, ISLET.z),
    moonDirection: moonDir.clone(),
    waterHeightAt: () => 0,                                // lake is still (ripples are normal-map only)
    getPhase: () => ({ name: phaseName, k: phaseK }),
  };
}
