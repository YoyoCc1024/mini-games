// Entities: keeps one mesh per sim object (players, traffic, police, peds, decoys, ramps, traps, missiles, telegraph zones).
import * as THREE from 'three';
import { roadAt } from '../sim/road.js';
import { zonePos } from '../sim/bullets.js';
import { PTYPE } from '../sim/police.js';
import { pickupPos } from '../sim/pickups.js';
import { TYPES as TTYPES } from '../sim/traffic.js';
import { makePlayerCar, makeTrafficCar, makePolice, makePed, makeHolo, glow } from './assets.js';

const heading = (d) => { const a = roadAt(d + 6), b = roadAt(d - 6); return Math.atan2(a.cx - b.cx, 12); };
const teleMat = { ring: new THREE.MeshBasicMaterial({ fog: false, color: 0xff3040, transparent: true, opacity: 1, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8 }),
  fill: new THREE.MeshBasicMaterial({ fog: false, color: 0xff2030, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -9 }) };
// telegraph readability (v4): thick bright ring + white core + soft red glow on the ground
const teleGlowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,.9)'); r.addColorStop(0.55, 'rgba(255,255,255,.35)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t; })();
const teleGlow = new THREE.MeshBasicMaterial({ fog: false, map: teleGlowTex, color: 0xff2030, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -6 });
const teleCore = new THREE.MeshBasicMaterial({ fog: false, color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -9 });
const coreRingG = new THREE.RingGeometry(0.9, 0.95, 40).rotateX(-Math.PI / 2), glowG = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const ringG = new THREE.RingGeometry(0.76, 1, 40).rotateX(-Math.PI / 2), discG = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), quadG = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const edgeG = (() => { const s = new THREE.Shape(); s.moveTo(-1, -1); s.lineTo(1, -1); s.lineTo(1, 1); s.lineTo(-1, 1); s.lineTo(-1, -1); const h = new THREE.Path(); h.moveTo(-0.8, -0.95); h.lineTo(-0.8, 0.95); h.lineTo(0.8, 0.95); h.lineTo(0.8, -0.95); h.lineTo(-0.8, -0.95); s.holes.push(h); return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); })();

// free per-object GPU resources: skinned skeletons (bone textures) and anything tagged userData.own
function release(o) {
  if (o.mixer) { o.mixer.stopAllAction(); o.mixer.uncacheRoot(o.mixer.getRoot()); }
  (o.obj || o).traverse(x => { if (x.isSkinnedMesh && x.skeleton) x.skeleton.dispose(); if (x.userData.own && x.material) x.material.dispose(); });
}
const own = (m) => { m.userData.own = true; return m; };
const SH = {
  missileG: new THREE.CylinderGeometry(0.12, 0.12, 1.4, 8).rotateX(Math.PI / 2),
  missileP: new THREE.MeshStandardMaterial({ color: 0x444850, metalness: 0.8, roughness: 0.3 }), missileM: new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.8, roughness: 0.3 }),
  rampG: new THREE.BoxGeometry(2.6, 0.15, 4), rampM: new THREE.MeshStandardMaterial({ color: 0x404650, metalness: 0.8, roughness: 0.35, emissive: 0x00e5ff, emissiveIntensity: 0.15 }),
  chevG: new THREE.BoxGeometry(1.8, 0.04, 0.15), chevM: new THREE.MeshBasicMaterial({ color: 0x00e5ff, toneMapped: false }),
  mineG: new THREE.CylinderGeometry(0.45, 0.5, 0.18, 12), mineM: new THREE.MeshStandardMaterial({ color: 0x30343c, metalness: 0.8, roughness: 0.4 }),
  netG: new THREE.SphereGeometry(1.8, 10, 6), netM: new THREE.MeshBasicMaterial({ color: 0x40e8ff, wireframe: true, transparent: true, opacity: 0.6, toneMapped: false }),
  stripG: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
  // v5: shield bubble, pickups, tactic telegraphs (orange = police tactic, green = your way out)
  shieldG: new THREE.SphereGeometry(1, 20, 12), shieldM: new THREE.MeshBasicMaterial({ color: 0x5ad8ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  pickG: new THREE.BoxGeometry(0.9, 0.9, 0.9), pickRep: new THREE.MeshStandardMaterial({ color: 0x0f7a40, emissive: 0x30ff90, emissiveIntensity: 0.7, roughness: 0.4, metalness: 0.3 }),
  pickCard: new THREE.MeshStandardMaterial({ color: 0x103c80, emissive: 0x40a0ff, emissiveIntensity: 0.8, roughness: 0.4, metalness: 0.3 }), white: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
  cardG: new THREE.PlaneGeometry(0.62, 0.9), pillarG: new THREE.CylinderGeometry(0.45, 0.45, 12, 16, 1, true).translate(0, 6, 0),
  pillarRep: new THREE.MeshBasicMaterial({ color: 0x30ff90, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  pillarCard: new THREE.MeshBasicMaterial({ color: 0x40a0ff, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  arcG: new THREE.RingGeometry(2.4, 3.6, 24, 1, -Math.PI / 2, Math.PI / 2).rotateX(-Math.PI / 2),
  orange: new THREE.MeshBasicMaterial({ fog: false, color: 0xe06a00, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide }), // drawn over cars: it must read as orange, not bloom white
  bracketG: new THREE.BoxGeometry(1, 1, 1),
  green: new THREE.MeshBasicMaterial({ fog: false, color: 0x3dff8a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }),
  beamG: new THREE.CylinderGeometry(0.5, 1.4, 16, 16, 1, true).translate(0, 8, 0),
  spotM: new THREE.MeshBasicMaterial({ fog: false, map: teleGlowTex, color: 0xf4f8ff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -7 }),
};
// owned-material clones so each marker fades on its own (cloned once per marker, freed by release())
const mat = (m) => m.clone();
export default {
  init(G) {
    this.G = G; this.root = new THREE.Group(); G.scene.scene.add(this.root);
    this.maps = { car: new Map(), pol: new Map(), ped: new Map(), misc: new Map(), zone: new Map(), ply: new Map(), pick: new Map(), tac: new Map() };
    this.pedN = 0;
    // headlights for the focused player: two spot lights (high) — cheap pool decal on low
    this.spots = []; if (G.scene.quality === 'high') for (const s of [-1, 1]) { const l = new THREE.SpotLight(0xfff1d6, 120, 70, 0.42, 0.55, 1.4); l.position.set(s * 0.7, 0.8, -2); l.target.position.set(s * 1.5, 0, -30); this.spots.push(l); G.scene.scene.add(l); } // in the scene from the start: the light count never changes
    this.sirenLights = [0, 1].map(i => { const l = new THREE.PointLight(i ? 0x2050ff : 0xff1020, 0, 22, 1.5); G.scene.scene.add(l); return l; });
  },
  homeSpots() { const sc = this.G.scene.scene; for (const s of this.spots) { sc.attach(s); sc.attach(s.target); } }, // keep the light count constant
  reset() { this.homeSpots(); for (const m of Object.values(this.maps)) { for (const o of m.values()) { this.root.remove(o.obj || o); release(o); } m.clear(); } },
  sync(map, list, make, upd) {
    const seen = new Set();
    for (const e of list) { if (e.dead && !upd.keepDead) continue; seen.add(e.id); let o = map.get(e.id); if (!o) { o = make(e); if (!o) continue; map.set(e.id, o); this.root.add(o.obj || o); } upd(e, o); }
    for (const [id, o] of map) if (!seen.has(id)) { if (map === this.maps.ply) this.homeSpots(); this.root.remove(o.obj || o); map.delete(id); release(o); }
  },
  place(o, e, extraYaw = 0) {
    const h = heading(e.d); o.position.set(e.x, e.y, -e.d); o.rotation.set(0, -h - (e.yaw || 0) + extraYaw, 0);
    if (e.air && e.vy !== undefined) o.rotation.x = Math.max(-0.35, Math.min(0.35, e.vy * 0.025));
  },
  frame(G, dt) {
    const w = G.world; if (!w) return; const t = G.time, blinkOn = (t % 0.6) < 0.3;
    // players
    this.sync(this.maps.ply, w.players, (p) => { const g = makePlayerCar([0xc4001a, 0x0a7fd0, 0xd8a000, 0x10a050][w.players.indexOf(p) % 4]); if (p.pid === G.me) this.spots.forEach(s => { g.add(s); g.add(s.target); }); return g; }, (p, o) => {
      this.place(o, p); o.visible = !p.busted || (t % 0.3 < 0.15);
      if (p.inv > 0 && !p.busted) o.visible = (t % 0.16) < 0.11;
      o.scale.setScalar(p.truckT > 0 ? 1.15 : 1);
      if (p.hover > 0 && p.hoverY) o.rotation.z = Math.sin(t * 3) * 0.08;
      if (p.shield > 0) { if (!o.userData.shield) { const s = new THREE.Mesh(SH.shieldG, SH.shieldM); s.scale.set(1.6, 1.1, 2.9); s.position.y = 0.7; o.add(s); o.userData.shield = s; } o.userData.shield.visible = true; o.userData.shield.scale.y = 1.1 + Math.sin(t * 5) * 0.05; } else if (o.userData.shield) o.userData.shield.visible = false;
    });
    // traffic
    this.sync(this.maps.car, w.traffic, (c) => makeTrafficCar(c.carrier ? 'carrier' : c.type, c.len, c.wid), (c, o) => {
      this.place(o, c); const L = o.getObjectByName('lamps');
      if (L && c.blink > 0) { const side = c.nextLane > c.lane ? 'blinkR' : 'blinkL'; const b = L.getObjectByName(side); if (b) b.visible = blinkOn; } else if (L) { L.getObjectByName('blinkL').visible = false; L.getObjectByName('blinkR').visible = false; }
      if (c.stall > 0 && L) L.visible = (t % 0.2) < 0.1; else if (L) L.visible = true;
      if (c.air) o.rotation.z = Math.sin(t * 9 + c.id) * 0.4;
    });
    // police
    let sir = [];
    this.sync(this.maps.pol, w.police, (u) => makePolice(u.type, u.len, u.wid), (u, o) => {
      this.place(o, u);
      if (u.flying || u.boss) { const h = heading(u.d); o.rotation.set(-0.12 - (u.speed > 0 ? 0.1 : 0), -h, Math.sin(t * 1.3 + u.id) * 0.08); const r = o.getObjectByName('rotor'); if (r) r.rotation.y += dt * 40; const tr = o.getObjectByName('trotor'); if (tr) tr.rotation.x += dt * 50;
        const cone = o.getObjectByName('search'); if (cone) { const p = w.players.find(q => q.pid === u.target); if (p) { const dx = p.x - u.x, dy = p.y - u.y, dz = -(p.d - u.d); cone.lookAt(o.localToWorld(new THREE.Vector3()).add(new THREE.Vector3(dx, dy, dz))); cone.rotateX(-Math.PI / 2); cone.visible = !roadAt(u.d).tunnel && (!u.boss || u.phase === 3); } }
        const wk = o.getObjectByName('weak'); if (wk) { wk.visible = u.weakT > 0; wk.scale.setScalar(5 + Math.sin(t * 14) * 1.2); } }
      const off = u.stall > 0 || u.state === 'wreck' || u.state === 'leave';
      const ph = (t * 6 + u.id) % 2 < 1;
      for (const [n, on] of [['red', ph], ['blue', !ph], ['gr', ph], ['gb', !ph]]) { const m = o.getObjectByName(n); if (m) m.visible = on && !off; }
      if (u.state === 'wreck') { o.rotation.z = Math.min(Math.PI, (1.6 - u.wreckT) * 4); o.position.y += Math.sin(Math.min(1, (1.6 - u.wreckT)) * Math.PI) * 2.2; }
      if (!off && !u.flying) sir.push(u);
      if (u.netT > 0) { if (!o.userData.net) { const n = new THREE.Mesh(SH.netG, SH.netM); n.scale.set(1, 0.6, 1.6); n.position.y = 0.9; o.add(n); o.userData.net = n; } o.userData.net.visible = true; } else if (o.userData.net) o.userData.net.visible = false;
    });
    // siren point lights on the two nearest police to the focus
    const f = w.players.find(p => p.pid === G.me) || w.players[0];
    if (f) { sir.sort((a, b) => Math.abs(a.d - f.d) - Math.abs(b.d - f.d)); this.sirenLights.forEach((l, i) => { const u = sir[0]; if (u && Math.abs(u.d - f.d) < 60) { l.position.set(u.x + (i ? 0.6 : -0.6), u.y + 2.2, -u.d); const ph = (t * 6 + u.id) % 2 < 1; l.intensity = (i ? !ph : ph) ? 60 : 0; } else l.intensity = 0; }); }
    // pedestrians
    this.sync(this.maps.ped, w.peds, (q) => { const p = makePed(this.pedN++); p.play('walk'); return p; }, (q, p) => {
      const r = roadAt(q.d); const o = p.obj; o.position.set(q.x, r.y + (q.state === 'tumble' ? Math.max(0, Math.sin(Math.min(1, (q.t || 0) / 1.2) * Math.PI) * 3) : 0), -q.d);
      o.rotation.set(0, q.vx > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      if (q.state === 'tumble') { o.rotation.x = (q.t || 0) * 9; p.play('fall'); } else if (q.state === 'flee' || q.state === 'run') { p.play('sprint'); if (q.vy !== undefined) o.rotation.y = Math.atan2(q.vx, -(q.vd || 0)); } else p.play('walk');
      if (p.mixer) p.mixer.update(dt * (this.G.world.timeScale || 1));
    });
    // decoys (holo), card ramps, traps, missiles
    const misc = [...w.decoys.map(o => ({ ...o, id: 'h' + o.id, k: 'holo' })), ...w.ramps.map(o => ({ ...o, id: 'r' + o.id, k: 'ramp' })), ...w.traps.map(o => ({ ...o, id: 't' + o.id, k: o.kind })), ...w.bullets.filter(b => b.kind === 'missile' && !b.dead).map(b => ({ ...b, id: 'b' + b.id, k: 'missile' }))];
    this.sync(this.maps.misc, misc, (e) => this.makeMisc(e), (e, o) => {
      const r = roadAt(e.d);
      if (e.k === 'missile') { o.position.set(e.x, e.y, -e.d); const v = new THREE.Vector3(e.vx || 0, 0, -(e.vd || 1)); o.lookAt(o.position.clone().add(v)); }
      else if (e.k === 'holo') { o.position.set(e.x, r.y, -e.d); o.rotation.y = -heading(e.d); o.children.forEach(c => c.visible = Math.random() > 0.08); }
      else if (e.k === 'fire') { o.position.set(e.x, r.y + 0.05, -e.d); o.children[0].material.opacity = 0.55 + Math.sin(t * 20) * 0.15; }
      else { o.position.set(e.x, r.y, -e.d); o.rotation.y = -heading(e.d); if (e.k === 'mine') o.children[1].visible = blinkOn; }
    });
    // pickups (v5): spinning box on a light pillar; gone for you once you took it
    this.sync(this.maps.pick, (w.pickups || []).filter(k => !k.taken[G.me]), (k) => this.makePick(k.kind), (k, o) => {
      const q = pickupPos(k); o.position.set(q.x, q.y - 1 + 0.3 * Math.sin(t * 2.4 + k.d), -q.d); o.userData.box.rotation.y = t * 2;
    });
    this.sync(this.maps.tac, this.tacMarkers(w, t), (m) => this.makeTac(m.k), (m, o) => this.updTac(m, o, t));
    // telegraph zones: red ring/strip that fills up until it fires; active zones flash
    this.sync(this.maps.zone, w.zones, (z) => this.makeZone(z), (z, o) => {
      const pos = zonePos(w, z), r = roadAt(pos.d); const p = z.target && w.players.find(q => q.pid === z.target);
      const y = (p && p.level === 1 && r.y2 != null ? r.y2 : r.y) + 0.06; o.position.set(pos.x, y, -pos.d); o.rotation.y = -heading(pos.d);
      o.userData.t0 = o.userData.t0 || z.tele || 0.6; const k = z.tele > 0 ? 1 - z.tele / o.userData.t0 : 1;
      const fill = o.children[1]; if (z.shape === 'circle') fill.scale.setScalar(Math.max(0.01, k) * z.r); else { fill.scale.set(z.hx, 1, Math.max(0.01, k) * z.hd); fill.position.z = z.hd * (1 - k); }
      o.children[0].material = teleMat.ring; fill.material.opacity = z.tele > 0 ? 0.25 + k * 0.3 : (t % 0.1 < 0.05 ? 0.8 : 0.4);
      o.visible = !z.dead;
    });
  },
  makePick(kind) {
    const g = new THREE.Group(), box = new THREE.Group(); box.position.y = 1; g.add(box); g.userData.box = box;
    if (kind === 'repair') { box.add(new THREE.Mesh(SH.pickG, SH.pickRep)); for (const [sx, sz] of [[0.6, 0.18], [0.18, 0.6]]) { const c = new THREE.Mesh(SH.bracketG, SH.white); c.scale.set(sx, 0.06, sz); c.position.y = 0.47; box.add(c); } }
    else { for (const r of [-0.25, 0, 0.25]) { const c = new THREE.Mesh(SH.cardG, SH.pickCard); c.rotation.set(0, r, r * 0.6); c.position.z = r * 0.3; box.add(c); } const f = new THREE.Mesh(SH.cardG, SH.white); f.scale.setScalar(0.4); f.position.z = 0.09; box.add(f); }
    const gl = glow(kind === 'repair' ? 0x30ff90 : 0x40a0ff, 3.2); gl.position.y = 1; g.add(gl);
    g.add(new THREE.Mesh(SH.pillarG, kind === 'repair' ? SH.pillarRep : SH.pillarCard));
    return g;
  },
  // one marker per live tactic piece: PIT arc behind you, pincer brackets on both cars, the gap beam, your spotlight disc
  tacMarkers(w, t) {
    const out = [];
    for (const p of w.players) for (const tac of [p.tac, p.tac2]) {
      if (!tac || p.busted || p.finished) continue; const D = tac.data || {};
      if (tac.id === 'pit' && tac.phase === 'aim') out.push({ id: 'pit' + p.pid, k: 'arc', p, side: D.side || 1, a: Math.min(1, tac.t / 1.6) });
      if (tac.id === 'pincer' && (tac.phase === 'warn' || tac.phase === 'squeeze')) for (const id of tac.units) { const u = w.police.find(q => q.id === id && !q.dead && q.state !== 'wreck'); if (u) out.push({ id: 'pin' + id, k: 'bracket', u, side: D.sides && D.sides[id] || 1, a: tac.phase === 'squeeze' ? 1 : Math.min(1, tac.t / 1.2) }); }
      if (tac.id === 'gapblock' && D.gapX != null) out.push({ id: 'gap' + p.pid, k: 'gap', x: D.gapX, d: D.d, mine: p.pid === this.G.me });
      if (tac.id === 'spotlight' && D.on) out.push({ id: 'spot' + p.pid + tac.slot, k: 'spot', p });
    }
    // boss volley: the one safe circle gets the same green "your way out" beam as the roadblock gap
    const b = w.bossId != null && w.police.find(u => u.id === w.bossId && !u.dead && u.state !== 'wreck');
    if (b && b.volley && b.safeX != null) { const z = w.zones.find(z => b.volley.includes(z.id) && !z.dead && z.tele > 0); if (z) out.push({ id: 'safe' + b.volley[0], k: 'gap', x: b.safeX, d: z.d }); }
    return out;
  },
  makeTac(k) {
    const g = new THREE.Group();
    if (k === 'arc') { const m = own(new THREE.Mesh(SH.arcG, mat(SH.orange))); m.renderOrder = 5; g.add(m); }
    else if (k === 'bracket') { const m = own(new THREE.Mesh(SH.bracketG, mat(SH.orange))); m.renderOrder = 5; m.scale.set(0.25, 0.25, 3.6); g.add(m); for (const z of [-1.7, 1.7]) { const e = new THREE.Mesh(SH.bracketG, m.material); e.scale.set(0.9, 0.25, 0.25); e.position.set(-0.35, 0, z); e.renderOrder = 5; g.add(e); } }
    else if (k === 'gap') { g.add(new THREE.Mesh(SH.beamG, SH.green)); const s = new THREE.Mesh(SH.stripG, SH.green); s.scale.set(1.3, 1, 6); s.position.set(0, 0.07, 6); g.add(s); }
    else if (k === 'spot') { const m = new THREE.Mesh(glowG, SH.spotM); m.scale.setScalar(3.4); g.add(m); }
    return g;
  },
  updTac(m, o, t) {
    if (m.k === 'arc') { const p = m.p; o.position.set(p.x, p.y + 0.08, -p.d); o.rotation.set(0, -heading(p.d), 0); o.scale.set(m.side, 1, 1); o.children[0].material.opacity = 0.25 + 0.75 * m.a * (m.a > 0.75 && t % 0.16 < 0.08 ? 0.4 : 1); }
    else if (m.k === 'bracket') { const u = m.u; o.position.set(u.x, u.y + 1.9 + Math.sin(t * 10) * 0.05, -u.d); o.rotation.set(0, -heading(u.d), 0); o.scale.set(m.side, 1, 1); /* tabs point at you */ o.children[0].material.opacity = 0.35 + 0.65 * m.a; }
    else if (m.k === 'gap') { const r = roadAt(m.d); o.position.x = o.userData.init ? o.position.x + (m.x - o.position.x) * 0.25 : m.x; o.userData.init = true; o.position.y = r.y; o.position.z = -m.d; o.rotation.y = -heading(m.d); } // slides with each hop
    else if (m.k === 'spot') { const p = m.p; o.position.set(p.x, p.y + 0.05, -p.d); o.children[0].scale.setScalar(3.4 + Math.sin(t * 6) * 0.25); }
  },
  makeMisc(e) {
    if (e.k === 'missile') { const g = new THREE.Group(); g.add(new THREE.Mesh(SH.missileG, e.owner === 'police' ? SH.missileP : SH.missileM)); const f = glow(e.owner === 'police' ? 0xff5020 : 0x60c0ff, 1.6); f.position.z = 0.9; g.add(f); return g; }
    if (e.k === 'holo') return makeHolo();
    if (e.k === 'ramp') { const g = new THREE.Group(); const m = new THREE.Mesh(SH.rampG, SH.rampM); m.rotation.x = 0.32; m.position.y = 0.6; g.add(m); for (let i = 0; i < 3; i++) { const c = new THREE.Mesh(SH.chevG, SH.chevM); c.rotation.x = 0.32; c.position.set(0, 0.3 + i * 0.4, 1.3 - i * 1.1); g.add(c); } return g; }
    if (e.k === 'mine') { const g = new THREE.Group(); g.add(new THREE.Mesh(SH.mineG, SH.mineM)); const l = glow(0xff2030, 0.9); l.position.y = 0.2; g.add(l); return g; }
    if (e.k === 'fire') { const g = new THREE.Group(); const m = own(new THREE.Mesh(quadG, new THREE.MeshBasicMaterial({ color: 0xff6010, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }))); m.scale.set(e.hx, 1, e.hd); g.add(m); return g; }
    return null;
  },
  // one of every model/effect, for shader pre-compilation (main.js warm())
  warmGroup() {
    const g = new THREE.Group(), add = (o) => { if (o) g.add(o.obj || o); };
    for (const c of [0xc4001a, 0x0a7fd0, 0xd8a000, 0x10a050]) add(makePlayerCar(c));
    for (const t of Object.keys(PTYPE)) add(makePolice(t, PTYPE[t].len, PTYPE[t].wid));
    for (const t of [...TTYPES, 'carrier']) add(makeTrafficCar(t, t === 'carrier' ? 16 : 4.6, 2));
    for (let i = 0; i < 8; i++) add(makePed(i));
    for (const k of ['missile', 'holo', 'ramp', 'mine', 'fire']) for (const owner of ['police', 'p1']) add(this.makeMisc({ k, owner, hx: 4, hd: 4 }));
    add(this.makeZone({ shape: 'circle', r: 4 })); add(this.makeZone({ shape: 'strip', hx: 2, hd: 10 }));
    for (const k of ['repair', 'card']) add(this.makePick(k)); for (const k of ['arc', 'bracket', 'gap', 'spot']) add(this.makeTac(k));
    add(new THREE.Mesh(SH.shieldG, SH.shieldM));
    return g;
  },
  makeZone(z) {
    const g = new THREE.Group();
    if (z.shape === 'circle') { const r = new THREE.Mesh(ringG, teleMat.ring); r.scale.setScalar(z.r); g.add(r, own(new THREE.Mesh(discG, teleMat.fill.clone())));
      const c = new THREE.Mesh(coreRingG, teleCore); c.scale.setScalar(z.r); const gl = new THREE.Mesh(glowG, teleGlow); gl.scale.setScalar(z.r * 1.7); g.add(c, gl); }
    else { const e = new THREE.Mesh(edgeG, teleMat.ring); e.scale.set(z.hx, 1, z.hd); g.add(e, own(new THREE.Mesh(SH.stripG, teleMat.fill.clone())));
      const c = new THREE.Mesh(glowG, teleCore); c.scale.set(0.12, 1, z.hd); const gl = new THREE.Mesh(glowG, teleGlow); gl.scale.set(z.hx * 1.8, 1, z.hd * 1.15); g.add(c, gl); }
    return g;
  },
};
