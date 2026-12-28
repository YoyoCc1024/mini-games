// 關卡：用文字地圖描述，負責碰撞、地面高度和場景模型
import * as THREE from 'three';
import { G, paint, place, merge, mat, PAL } from './gfx.js';
import { rng } from './util.js';
import { buildDeco, waterMaterial } from './deco.js';

export const T = 2;        // 一格 2 公尺
export const HS = 1.5;     // 一層高度
export const STEP = 0.45;  // 能直接走上去的高度差
const FLOORS = { '.': 0, '-': 1, '=': 2, '+': 3, ',': 0, ';': 1, ':': 2 };
const RAMPS = { '>': [1, 0], '<': [-1, 0], '^': [0, -1], 'v': [0, 1] };

export class Level {
  constructor(def) {
    this.def = def;
    this.H = def.map.length;
    this.W = Math.max(...def.map.map((r) => r.length));
    this.tiles = new Array(this.W * this.H);
    this.spawns = [];
    this.platforms = [];
    this.dyn = new Map();
    this.parse();
  }
  idx(c, r) { return r * this.W + c; }
  tileAt(c, r) { return c < 0 || r < 0 || c >= this.W || r >= this.H ? null : this.tiles[this.idx(c, r)]; }
  toWorld(c, r) { return [c * T + T / 2, r * T + T / 2]; }
  toTile(x, z) { return [Math.floor(x / T), Math.floor(z / T)]; }

  // 圖例字母沒寫地板時，用周圍最多的地板高度，避免在高台上挖出一格凹洞
  guessFloor(c, r) {
    const { map, legend = {} } = this.def;
    const cnt = {};
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      let ch = map[r + dr]?.[c + dc];
      if (ch == null) continue;
      if (legend[ch]) ch = legend[ch].floor;
      if (ch in FLOORS) cnt[ch] = (cnt[ch] || 0) + (dr && dc ? 1 : 2);
    }
    let best = '.', n = 0;
    for (const k in cnt) if (cnt[k] > n) { n = cnt[k]; best = k; }
    return best;
  }
  parse() {
    const { map, legend = {} } = this.def;
    for (let r = 0; r < this.H; r++) for (let c = 0; c < this.W; c++) {
      let ch = map[r][c] ?? ' ';
      let t;
      const lg = legend[ch];
      if (lg) {
        const [x, z] = this.toWorld(c, r);
        const fch = lg.floor ?? this.guessFloor(c, r);
        this.spawns.push({ ...lg, ch, c, r, x, z, h: (FLOORS[fch] ?? 0) * HS });
        ch = fch;
      }
      if (ch in FLOORS) t = { k: 'floor', h: FLOORS[ch] * HS, alt: ch === ',' || ch === ';' || ch === ':' };
      else if (ch === '#') t = { k: 'wall', h: 99 };
      else if (ch === 'o' || ch === '|') t = { k: 'obst', h: 99, fence: ch === '|' };
      else if (ch === '~') t = { k: 'water', h: -1.2 };
      else if (ch in RAMPS) t = { k: 'ramp', dir: RAMPS[ch], h: 0 };
      else t = { k: 'void', h: -99 };
      this.tiles[this.idx(c, r)] = t;
    }
    // 斜坡高度：從後面那格的高度升到前面那格
    for (let r = 0; r < this.H; r++) for (let c = 0; c < this.W; c++) {
      const t = this.tiles[this.idx(c, r)];
      if (t.k !== 'ramp') continue;
      const [dx, dz] = t.dir;
      const back = this.tileAt(c - dx, r - dz), front = this.tileAt(c + dx, r + dz);
      t.lo = back && back.k === 'floor' ? back.h : 0;
      t.hi = front && front.k === 'floor' ? front.h : t.lo + HS;
      t.h = (t.lo + t.hi) / 2;
    }
    // 鏡頭前方的牆做矮，才不會擋住北邊的地面
    const open = (t) => t && t.k !== 'wall' && t.k !== 'void';
    for (let r = 0; r < this.H; r++) for (let c = 0; c < this.W; c++) {
      const t = this.tiles[this.idx(c, r)];
      if (t.k === 'wall') t.front = open(this.tileAt(c, r - 1)) || open(this.tileAt(c, r - 2));
    }
  }

  // 動態格子：門、可修復的橋、可推的箱子
  setDyn(c, r, d) { this.dyn.set(this.idx(c, r), d); }
  clearDyn(c, r) { this.dyn.delete(this.idx(c, r)); }

  // 這一點的地面：{ k, h }
  ground(x, z, y = 99) {
    for (const p of this.platforms) {
      if (!p.active) continue;
      const inside = p.contains ? p.contains(x, z) : Math.abs(x - p.x) <= p.hw && Math.abs(z - p.z) <= p.hd;
      if (inside && y >= p.y - 1.2) return { k: 'plat', h: p.y, p };
    }
    const c = Math.floor(x / T), r = Math.floor(z / T);
    const t = this.tileAt(c, r);
    if (!t) return { k: 'void', h: -99 };
    const d = this.dyn.get(this.idx(c, r));
    if (d) {
      if (d.solid) return { k: 'wall', h: 99, d };
      if (d.floor != null) return { k: 'floor', h: d.floor, d };
      if (d.void) return { k: 'void', h: -99, d };
    }
    if (t.k === 'ramp') {
      const fx = x / T - c, fz = z / T - r;
      const u = t.dir[0] ? (t.dir[0] > 0 ? fx : 1 - fx) : (t.dir[1] > 0 ? fz : 1 - fz);
      return { k: 'floor', h: t.lo + (t.hi - t.lo) * u };
    }
    return t;
  }
  // 角色能不能站在這裡（cliff: 不准往下掉，給敵人用）
  canStand(x, z, y, rad, cliff = false) {
    const pts = [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad],
      [rad * 0.7, rad * 0.7], [-rad * 0.7, rad * 0.7], [rad * 0.7, -rad * 0.7], [-rad * 0.7, -rad * 0.7]];
    for (const [ox, oz] of pts) {
      const g = this.ground(x + ox, z + oz, y);
      if (g.k === 'wall' || g.k === 'obst') return false;
      if (g.h > y + STEP) return false;
      if (cliff && (g.k === 'void' || g.k === 'water' || g.h < y - STEP)) return false;
    }
    return true;
  }
  // 飛行物（齒輪、子彈）會不會被擋：牆和門擋，矮障礙物和水不擋
  blocksShot(x, z, y) {
    const g = this.ground(x, z, y);
    if (g.k === 'wall') return true;
    if (g.k === 'obst') return false;
    return g.h > y + 0.2;
  }
  lineClear(ax, az, bx, bz, y) {
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.4);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (this.blocksShot(ax + (bx - ax) * t, az + (bz - az) * t, y)) return false;
    }
    return true;
  }

  // ---------- 場景模型 ----------
  build(theme) {
    const R = rng(this.def.seed || 7);
    const floors = [], tops = [], water = [];
    const th = theme;
    for (let r = 0; r < this.H; r++) for (let c = 0; c < this.W; c++) {
      const t = this.tiles[this.idx(c, r)];
      const [x, z] = this.toWorld(c, r);
      if (t.k === 'floor' || t.k === 'obst' || t.k === 'ramp') {
        const top = t.k === 'obst' ? this.neighborFloor(c, r) : t.k === 'ramp' ? t.hi : t.h;
        let bottom = top;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = this.tileAt(c + dc, r + dr);
          if (!n || n.k === 'void') bottom = Math.min(bottom, -8);
          else if (n.k === 'water') bottom = Math.min(bottom, -1.6);
          else if (n.k === 'floor') bottom = Math.min(bottom, n.h);
          else if (n.k === 'ramp') bottom = Math.min(bottom, n.lo);
        }
        if (t.k === 'ramp') bottom = Math.min(bottom, t.lo - 0.4);
        bottom = Math.min(bottom, top - 0.4);
        // 底座（崖壁＋縫隙的顏色）
        const body = top - 0.1 - bottom;
        let g = paint(place(G.box(T, body, T), x, bottom + body / 2, z), th.grout ?? th.cliff);
        this.darkenSides(g, top, th.cliff);
        floors.push(g);
        // 地磚（四周留縫）
        const base = t.alt ? th.floorAlt : th.floor;
        const col = new THREE.Color(base).multiplyScalar(((c * 7 + r * 13) % 5) * 0.025 + 0.92 + R() * 0.06);
        if (t.k === 'ramp') {
          let rg = paint(place(G.box(T, 0.4, T), x, t.hi - 0.2, z), col);
          this.slope(rg, t, x, z);
          tops.push(rg);
        } else if (t.alt && th.altStyle === 'planks') {
          for (let i = 0; i < 4; i++) tops.push(paint(place(G.box(T - 0.06, 0.16, T / 4 - 0.05), x, top - 0.08, z - T / 2 + T / 8 + i * T / 4), col.clone().multiplyScalar(0.9 + R() * 0.2)));
        } else if (th.cobble && !t.alt) {
          for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++)
            tops.push(paint(place(G.box(T / 2 - 0.07, 0.16, T / 2 - 0.07), x - T / 4 + i * T / 2, top - 0.08, z - T / 4 + j * T / 2), col.clone().multiplyScalar(0.92 + R() * 0.14)));
        } else {
          tops.push(paint(place(G.box(T - 0.08, 0.16, T - 0.08), x, top - 0.08, z), col));
        }
        if (t.k === 'obst') this.obstacle(t, x, top, z, R, th, tops);
      } else if (t.k === 'water') {
        water.push(place(G.box(T, 0.1, T), x, -0.75, z));
        floors.push(paint(place(G.box(T, 1, T), x, -2.2, z), 0x10183a));
      }
    }
    const group = new THREE.Group();
    const mk = (geos, m, cast = true, recv = true) => {
      if (!geos.length) return null;
      const mesh = new THREE.Mesh(merge(geos), m);
      mesh.receiveShadow = recv; mesh.castShadow = cast;
      group.add(mesh);
      return mesh;
    };
    mk(floors, mat({ vc: true, rimK: 0.1 }), false, true);
    this.floorMesh = mk(tops, mat({ vc: true, rimK: 0.12 }), false, true);
    const deco = buildDeco(this, th, R);
    mk(deco.solid, mat({ vc: true, rimK: 0.22 }), true, true);
    if (deco.glow.length) mk(deco.glow, new THREE.MeshBasicMaterial({ vertexColors: true }), false, false);
    this.lights = deco.lights;
    if (water.length) {
      const wm = new THREE.Mesh(merge(water), waterMaterial(th.water, th.waterGlow ?? 0x0a2a55));
      wm.receiveShadow = true;
      group.add(wm);
      this.waterMesh = wm;
    }
    this.group = group;
    return group;
  }
  neighborFloor(c, r) {
    let h = null;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const n = this.tileAt(c + dc, r + dr);
      if (n && n.k === 'floor') h = h == null ? n.h : Math.min(h, n.h);
    }
    return h ?? 0;
  }
  slope(g, t, x, z) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      if (y < t.hi - 0.01) continue;
      const lx = (p.getX(i) - x) / T + 0.5, lz = (p.getZ(i) - z) / T + 0.5;
      const u = t.dir[0] ? (t.dir[0] > 0 ? lx : 1 - lx) : (t.dir[1] > 0 ? lz : 1 - lz);
      p.setY(i, t.lo + (t.hi - t.lo) * u);
    }
    g.computeVertexNormals();
  }
  darkenSides(g, top, cliff) {
    const p = g.attributes.position, col = g.attributes.color, n = g.attributes.normal;
    const cc = new THREE.Color(cliff);
    for (let i = 0; i < p.count; i++) {
      if (n.getY(i) > 0.5) continue;
      const depth = Math.min(1, Math.max(0, (top - p.getY(i)) / 6));
      const k = 1 - depth * 0.75;
      col.setXYZ(i, cc.r * k, cc.g * k, cc.b * k);
    }
  }
  obstacle(t, x, y, z, R, th, out) {
    if (t.fence) {
      out.push(paint(place(G.box(T * 0.95, 0.15, 0.15), x, y + 0.75, z), th.trim ?? PAL.brass));
      for (const o of [-0.8, 0, 0.8]) out.push(paint(place(G.box(0.14, 0.8, 0.14), x + o, y + 0.4, z), th.trim ?? PAL.brass));
      return;
    }
    const kind = R();
    if (kind < 0.5) {
      out.push(paint(place(G.box(1.5, 1.1, 1.5), x, y + 0.55, z, R() * 0.5), PAL.wood, 0.2, R));
      out.push(paint(place(G.box(1.6, 0.12, 1.6), x, y + 1.12, z, R() * 0.5), PAL.brassDark, 0.1, R));
    } else {
      out.push(paint(place(G.cyl(0.65, 0.75, 1.2, 8), x, y + 0.6, z), PAL.wood, 0.25, R));
      out.push(paint(place(G.tor(0.7, 0.06, 4, 12), x, y + 0.9, z, 0, 1, 1, 1, Math.PI / 2), PAL.brassDark));
    }
  }
}
