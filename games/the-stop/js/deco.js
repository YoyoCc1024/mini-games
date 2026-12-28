// 場景裝飾：建築立面、屋頂、燈籠串、浮島岩石、水面
import * as THREE from 'three';
import { G, paint, place, merge, mat, PAL } from './gfx.js';
import { T } from './level.js';

// 會發光的窗戶和燈籠用的材質
export const glowMat = () => mat({ vc: true, emissive: 0xffffff, ei: 1, rimK: 0, flat: true });

// 水面：在 Lambert 上加波紋
export function waterMaterial(color, glow) {
  const m = new THREE.MeshLambertMaterial({ color, emissive: glow, transparent: true, opacity: 0.86 });
  const u = { value: 0 };
  m.userData.time = u;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = u;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uT;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float w1 = sin(vW.x*1.3 + uT*1.1 + sin(vW.z*0.7+uT*0.6)*1.5);
        float w2 = sin(vW.z*1.7 - uT*0.9 + sin(vW.x*0.5)*2.0);
        float rip = smoothstep(0.82, 1.0, w1*0.5+w2*0.5);
        totalEmissiveRadiance += vec3(0.35,0.6,0.85) * rip * 0.6;
        totalEmissiveRadiance += vec3(0.25,0.15,0.35) * (0.5+0.5*sin(vW.x*0.2+vW.z*0.15+uT*0.4)) * 0.25;`)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.rgb = clamp(gl_FragColor.rgb,0.0,1.0);');
  };
  return m;
}

// 窗戶顏色
const WIN_ON = [0xffc46a, 0xffb050, 0xffd890, 0xff9a5a];
const WIN_OFF = 0x1c2048;

export function buildDeco(level, th, R) {
  const solid = [], glow = [], lights = [];
  const W = level.W, H = level.H;
  const tile = (c, r) => level.tileAt(c, r);
  const isOpen = (t) => t && (t.k === 'floor' || t.k === 'ramp' || t.k === 'obst' || t.k === 'water');

  // ---- 建築：每一列連續的高牆切成一棟一棟 ----
  const bld = new Map();
  for (let r = 0; r < H; r++) {
    let run = 0, id = null;
    for (let c = 0; c < W; c++) {
      const t = tile(c, r);
      if (t && t.k === 'wall' && !t.front) {
        if (id === null || run >= 2 + ((R() * 3) | 0)) {
          id = { h: th.wallH + R() * th.wallVar, color: (th.wallColors || [th.wall])[(R() * (th.wallColors || [th.wall]).length) | 0], c0: c, c1: c, r, base: level.neighborFloor(c, r), roof: R() < 0.75 };
          run = 0;
        }
        id.c1 = c; run++;
        bld.set(level.idx(c, r), id);
      } else { id = null; run = 0; }
    }
  }
  const done = new Set();
  for (const b of bld.values()) {
    if (done.has(b)) continue; done.add(b);
    const x0 = b.c0 * T, x1 = (b.c1 + 1) * T, z = b.r * T + T / 2, w = x1 - x1 + (x1 - x0);
    const cx = (x0 + x1) / 2, top = b.base + b.h;
    // 牆身
    solid.push(paint(place(G.box(w, b.h + 8, T), cx, top - (b.h + 8) / 2, z), b.color, 0.06, R));
    // 屋簷/屋頂
    if (th.roof && b.roof) {
      const rg = place(G.prism(w + 0.4, 1.1 + R() * 0.4, T + 0.5), cx, top, z);
      solid.push(paint(rg, th.roof, 0.12, R));
      solid.push(paint(place(G.box(w + 0.5, 0.12, 0.12), cx, top + 0.02, z + T / 2 + 0.24), 0x2a1a24));
      if (R() < 0.35) solid.push(paint(place(G.box(0.45, 1.1, 0.45), cx + (R() - 0.5) * w * 0.6, top + 0.9, z - 0.3), 0x4a3a44));
    } else {
      solid.push(paint(place(G.box(w + 0.2, 0.25, T + 0.2), cx, top + 0.12, z), th.cap ?? 0x3a2f48));
      if (th.trim) solid.push(paint(place(G.box(w + 0.24, 0.1, 0.1), cx, top + 0.28, z + T / 2 + 0.05), th.trim));
    }
    // 南面立面（面向鏡頭）
    for (let c = b.c0; c <= b.c1; c++) {
      const s = tile(c, b.r + 1);
      if (!isOpen(s)) continue;
      const fx = c * T + T / 2, fz = (b.r + 1) * T + 0.02;
      const floors = Math.max(1, Math.floor((b.h - 0.6) / 1.7));
      // 底部石帶
      solid.push(paint(place(G.box(T, 0.6, 0.12), fx, b.base + 0.3, fz), th.stoneBand ?? 0x3e3a5a));
      for (let f = 0; f < floors; f++) {
        const wy = b.base + 1.3 + f * 1.7;
        if (wy + 0.6 > top) break;
        if (f === 0 && R() < 0.25) {
          // 門
          solid.push(paint(place(G.box(0.9, 1.5, 0.1), fx, b.base + 0.75, fz + 0.02), 0x3a2418));
          glow.push(paint(place(G.box(0.3, 0.3, 0.05), fx + 0.6, b.base + 1.7, fz + 0.08), WIN_ON[0]));
          continue;
        }
        const on = R() < (th.lit ?? 0.55);
        const wc = on ? WIN_ON[(R() * WIN_ON.length) | 0] : WIN_OFF;
        const win = paint(place(G.box(0.7, 0.85, 0.05), fx, wy, fz + 0.03), wc);
        (on ? glow : solid).push(win);
        solid.push(paint(place(G.box(0.86, 0.1, 0.14), fx, wy - 0.48, fz + 0.04), th.timber ?? 0x3a2418));
        solid.push(paint(place(G.box(0.08, 0.95, 0.1), fx, wy, fz + 0.06), th.timber ?? 0x3a2418));
      }
      // 樓層橫樑
      solid.push(paint(place(G.box(T, 0.12, 0.1), fx, b.base + 2.15, fz + 0.03), th.timber ?? 0x3a2418));
      // 遮雨棚（市集）
      if (th.awnings && R() < 0.35) {
        const col = th.awnings[(R() * th.awnings.length) | 0];
        const aw = place(G.box(T * 0.95, 0.06, 0.9), fx, b.base + 2.25, fz + 0.45, 0, 1, 1, 1, 0.35);
        solid.push(paint(aw, col));
      }
    }
  }

  // ---- 前方矮牆：石欄杆 ----
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const t = tile(c, r);
    if (!t || t.k !== 'wall' || !t.front) continue;
    const x = c * T + T / 2, z = r * T + T / 2, base = level.neighborFloor(c, r);
    solid.push(paint(place(G.box(T, 0.95 + 8, T), x, base + 0.95 - (0.95 + 8) / 2, z), th.parapet ?? th.wall, 0.06, R));
    solid.push(paint(place(G.box(T + 0.02, 0.12, T * 0.85), x, base + 1.0, z), th.trim ?? PAL.brass));
  }

  // ---- 地板邊緣：鑲邊和浮島下的岩石 ----
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const t = tile(c, r);
    if (!t || (t.k !== 'floor')) continue;
    const x = c * T + T / 2, z = r * T + T / 2;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const n = tile(c + dc, r + dr);
      const lower = !n || n.k === 'void' || n.k === 'water' || (n.k === 'floor' && n.h < t.h - 0.1);
      if (!lower) continue;
      const ex = x + dc * (T / 2 - 0.08), ez = z + dr * (T / 2 - 0.08);
      solid.push(paint(place(G.box(dc ? 0.16 : T, 0.1, dr ? 0.16 : T), ex, t.h + 0.03, ez), th.edge ?? 0x8a7a9a));
      if (!n || n.k === 'void') {
        // 浮島底部的垂石
        if (R() < 0.7) {
          const rk = G.cone(0.5 + R() * 0.6, 2 + R() * 4, 5);
          rk.rotateX(Math.PI);
          solid.push(paint(place(rk, x + dc * 0.3 + (R() - 0.5), -8 - R() * 1.5, z + dr * 0.3 + (R() - 0.5)), th.cliff, 0.2, R));
        }
      }
    }
  }

  // ---- 燈籠串（節慶）：橫跨街道 ----
  if (th.lanterns) {
    for (let r = 1; r < H - 1; r++) {
      if ((r + (th.lanternPhase || 0)) % 4 || R() < 0.25) continue;
      let c = 0;
      while (c < W) {
        const t = tile(c, r);
        if (t && t.k === 'wall' && tile(c + 1, r) && isOpen(tile(c + 1, r))) {
          let e = c + 1;
          while (e < W && isOpen(tile(e, r))) e++;
          const te = tile(e, r);
          const span = e - c - 1;
          if (te && te.k === 'wall' && span >= 2 && span <= 26) {
            const h0 = level.neighborFloor(c + 1, r) + 3.4;
            stringLights(solid, glow, lights, (c + 1) * T, e * T, r * T + T / 2, h0, span, th, R);
          }
          c = e;
        } else c++;
      }
    }
  }
  return { solid, glow, lights };
}

function stringLights(solid, glow, lights, xa, xb, z, y, span, th, R) {
  const n = Math.max(2, Math.round(span * 1.2));
  const sag = 0.25 + span * 0.08;
  // 繩子
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const u = i / 12;
    pts.push(new THREE.Vector3(xa + (xb - xa) * u, y - Math.sin(u * Math.PI) * sag, z));
  }
  for (let i = 0; i < 12; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = a.distanceTo(b);
    const seg = G.box(len, 0.03, 0.03);
    seg.rotateZ(Math.atan2(b.y - a.y, b.x - a.x));
    solid.push(paint(place(seg, (a.x + b.x) / 2, (a.y + b.y) / 2, z), 0x2a2030));
  }
  const cols = th.lanternColors || [0xff5f6a, 0xffb347, 0xff7ab0];
  for (let i = 1; i < n; i++) {
    const u = i / n;
    const x = xa + (xb - xa) * u, yy = y - Math.sin(u * Math.PI) * sag - 0.28;
    const col = cols[(R() * cols.length) | 0];
    const l = G.sph(0.2, 6, 5);
    glow.push(paint(place(l, x, yy, z, 0, 1, 1.25, 1), col));
    solid.push(paint(place(G.cyl(0.1, 0.1, 0.06, 6), x, yy + 0.27, z), 0x2a2030));
  }
  lights.push({ x: (xa + xb) / 2, y: y - sag, z, color: cols[0], i: 1.6, d: Math.max(6, (xb - xa) * 0.75) });
}
