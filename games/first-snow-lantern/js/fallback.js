// fallback.js — 備援（寫程式代理）
// world.js / actors.js / audio.js 任何一個載入或建立失敗時，用這裡的極簡版本頂上，
// 讓遊戲還是能從頭玩到尾，而不是黑屏。只照 design.md §7 契約做最小實作，畫面很陽春。
// makePolylinePath 也給 tools/smoke.mjs 用。

export function makePolylinePath(THREE, pts) {
  const points = pts.map(p => new THREE.Vector3(p.x, p.y, p.z));
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  const length = cum[cum.length - 1] || 1;
  function seg(u) {
    const d = Math.min(Math.max(u, 0), 1) * length;
    let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
    const l = cum[i] - cum[i - 1] || 1;
    return { i, k: (d - cum[i - 1]) / l };
  }
  return {
    points, length,
    sample(u) { const { i, k } = seg(u); return new THREE.Vector3().lerpVectors(points[i - 1], points[i], k); },
    tangent(u) { const { i } = seg(u); return new THREE.Vector3().subVectors(points[i], points[i - 1]).setY(0).normalize(); },
    project(pos) {
      let best = 0, bd = Infinity;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        const abx = b.x - a.x, abz = b.z - a.z, l2 = abx * abx + abz * abz || 1;
        const t = Math.min(1, Math.max(0, ((pos.x - a.x) * abx + (pos.z - a.z) * abz) / l2));
        const d = Math.hypot(pos.x - (a.x + abx * t), pos.z - (a.z + abz * t));
        if (d < bd) { bd = d; best = (cum[i - 1] + t * (cum[i] - cum[i - 1])) / length; }
      }
      return best;
    },
  };
}

// 圓形與線段障礙的推出
function pushCircle(p, cx, cz, R) {
  const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
  if (d >= R) return false;
  if (d < 1e-5) { p.x = cx + R; return true; }
  p.x = cx + dx / d * R; p.z = cz + dz / d * R; return true;
}
function pushSeg(p, ax, az, bx, bz, R) {
  const abx = bx - ax, abz = bz - az, l2 = abx * abx + abz * abz || 1;
  const t = Math.min(1, Math.max(0, ((p.x - ax) * abx + (p.z - az) * abz) / l2));
  return pushCircle(p, ax + abx * t, az + abz * t, R);
}
function segDist(x, z, ax, az, bx, bz) {
  const abx = bx - ax, abz = bz - az, l2 = abx * abx + abz * abz || 1;
  const t = Math.min(1, Math.max(0, ((x - ax) * abx + (z - az) * abz) / l2));
  return Math.hypot(x - (ax + abx * t), z - (az + abz * t));
}

export async function createFallbackWorld({ THREE, renderer, scene, camera, rng = Math.random, onProgress }) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  // §4 的地點
  const key = [V(8, 0, 62), V(-4, 2, 46), V(-12, 4, 32), V(-8, 7, 18), V(0, 7, 10), V(6, 9, 2), V(14, 12, -14), V(8, 14, -28), V(-6, 17, -44), V(0, 20, -60)];
  const pathPts = [V(6, 0, 60), ...key.slice(1)];
  const stream = [V(-50, 16, -24), V(-20, 10, -2), V(0, 7, 10), V(50, 1, 44)];
  const tmpPath = makePolylinePath(THREE, pathPts);
  function baseH(z) {
    const ks = key.slice().sort((a, b) => b.z - a.z);
    if (z >= ks[0].z) return ks[0].y;
    for (let i = 1; i < ks.length; i++) if (z >= ks[i].z) { const k = (z - ks[i].z) / (ks[i - 1].z - ks[i].z); return ks[i].y + (ks[i - 1].y - ks[i].y) * k; }
    return ks[ks.length - 1].y + (ks[ks.length - 1].z - z) * 0.3;
  }
  function pathX(z) { const u = tmpPath.project(V(0, 0, z)); return tmpPath.sample(u).x; }
  const heightAt = (x, z) => baseH(z) + Math.max(0, Math.abs(x - pathX(z)) - 5) * 0.22;
  const normalAt = (x, z) => { const e = 0.3; return V(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize(); };
  const path = makePolylinePath(THREE, pathPts.map(p => V(p.x, heightAt(p.x, p.z), p.z)));
  const bridgeA = V(-2, 0, 11.5), bridgeB = V(2, 0, 8.5);
  function onBridge(x, z) { return segDist(x, z, bridgeA.x, bridgeA.z, bridgeB.x, bridgeB.z) < 1.2; }
  function inWater(x, z) {
    for (let i = 1; i < stream.length; i++) if (segDist(x, z, stream[i - 1].x, stream[i - 1].z, stream[i].x, stream[i].z) < 2.0) return !onBridge(x, z);
    return false;
  }
  const isWalkable = (x, z) => x > -40 && x < 40 && z > -75 && z < 72 && !inWater(x, z) && normalAt(x, z).y > Math.cos(35 * Math.PI / 180);
  const surfaceAt = (x, z) => (onBridge(x, z) ? 'wood' : (segDist(x, z, -12, 32, -8, 18) < 1.2 ? 'stone' : 'snow'));

  const group = new THREE.Group(); scene.add(group);
  scene.background = new THREE.Color(0x9fb3cf);
  scene.fog = new THREE.Fog(0x9fb3cf, 20, 120);
  const hemi = new THREE.HemisphereLight(0xc8d6f0, 0x3a4660, 1.1); group.add(hemi);
  const sun = new THREE.DirectionalLight(0xb8c8ea, 0.8); sun.position.set(-30, 50, -20); group.add(sun);
  // 地形
  const geo = new THREE.PlaneGeometry(90, 160, 90, 160); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i); pos.setY(i, inWater(x, z) ? heightAt(x, z) - 0.5 : heightAt(x, z)); }
  geo.computeVertexNormals();
  group.add(new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: 0xe8eef8 })));
  onProgress && onProgress(0.4);
  // 溪（深色帶）與橋
  const water = new THREE.MeshLambertMaterial({ color: 0x223448 });
  for (let i = 1; i < stream.length; i++) {
    const a = stream[i - 1], b = stream[i], l = Math.hypot(b.x - a.x, b.z - a.z);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, l), water); m.rotation.x = -Math.PI / 2; m.rotation.z = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI;
    m.position.set((a.x + b.x) / 2, Math.min(heightAt(a.x, a.z), heightAt(b.x, b.z)) - 0.35, (a.z + b.z) / 2); group.add(m);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.15, 5.2), new THREE.MeshLambertMaterial({ color: 0x6a5240 }));
  bridge.position.set(0, heightAt(0, 10) - 0.05, 10); bridge.rotation.y = Math.atan2(bridgeB.x - bridgeA.x, bridgeB.z - bridgeA.z); group.add(bridge);

  // 燈籠
  const stoneMat = new THREE.MeshLambertMaterial({ color: 0x8a8f99 });
  const lanternIdx = [1, 2, 3, 5, 6, 8, 9];
  const lanterns = lanternIdx.map((ki, i) => {
    const u = path.project(key[ki]);
    const t = path.tangent(u), n = V(-t.z, 0, t.x);
    const side = i % 2 ? 1 : -1, big = i === 6;
    const bx = key[ki].x + n.x * 1.5 * side, bz = key[ki].z + n.z * 1.5 * side;
    const base = V(bx, heightAt(bx, bz), bz);
    const g = new THREE.Group(); g.position.copy(base); group.add(g);
    const body = new THREE.Mesh(new THREE.BoxGeometry(big ? 0.7 : 0.45, big ? 1.6 : 1.1, big ? 0.7 : 0.45), stoneMat); body.position.y = big ? 0.8 : 0.55; g.add(body);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0x332a20 });
    const flame = new THREE.Mesh(new THREE.SphereGeometry(big ? 0.18 : 0.12, 12, 8), flameMat); flame.position.y = big ? 1.75 : 1.2; g.add(flame);
    const light = new THREE.PointLight(0xffb060, 0, 9, 2); light.position.y = flame.position.y; g.add(light);
    const L = {
      id: 'L' + (i + 1), base, position: V(bx, base.y + flame.position.y, bz), u: path.project(base), buried: i === 4,
      setLit(k) { k = Math.max(0, Math.min(1, k)); flameMat.color.setRGB(0.2 + 0.8 * k, 0.16 + 0.5 * k, 0.12 + 0.15 * k); light.intensity = k * 6; light.visible = k > 0.01 && litCount() < 4; L.k = k; },
      k: 0,
    };
    if (i === 4) g.visible = false;
    L.group = g;
    return L;
  });
  const litCount = () => lanterns.filter(l => l.k > 0.01).length;
  onProgress && onProgress(0.7);

  // 雪堆（8 選 4，一個罩住 L5）
  const L5 = lanterns[4];
  const cands = [];
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; const x = L5.base.x + Math.cos(a) * 5, z = L5.base.z + Math.sin(a) * 5; if (isWalkable(x, z)) cands.push(V(x, heightAt(x, z), z)); }
  const chosen = cands.sort(() => rng() - 0.5).slice(0, 3);
  const moundMat = new THREE.MeshLambertMaterial({ color: 0xf2f5fb });
  const mounds = [L5.base.clone(), ...chosen].map((p, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.8, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), moundMat); m.position.copy(p); m.scale.y = 0.7; group.add(m);
    const o = { position: p, hasLantern: i === 0, done: false, dig(k) { m.scale.setScalar(Math.max(0.05, 1 - k)); m.scale.y = 0.7 * Math.max(0.05, 1 - k); if (k >= 1) { o.done = true; m.visible = false; if (o.hasLantern) L5.group.visible = true; } } };
    return o;
  });
  // 圍巾候選：L1–L2 之間路的兩側
  const scarfSpots = [];
  for (let i = 0; i < 10 && scarfSpots.length < 5; i++) {
    const u = path.project(key[1]) + (path.project(key[2]) - path.project(key[1])) * (0.3 + i * 0.06);
    const p = path.sample(u), t = path.tangent(u), n = V(-t.z, 0, t.x), s = i % 2 ? 1 : -1;
    const x = p.x + n.x * 4 * s, z = p.z + n.z * 4 * s;
    if (isWalkable(x, z)) scarfSpots.push(V(x, heightAt(x, z) + 0.4, z));
  }
  // 斷枝
  const bu = (path.project(key[2]) + path.project(key[3])) / 2;
  const bc = path.sample(bu), bt = path.tangent(bu), bn = V(-bt.z, 0, bt.x);
  const branchObj = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 3.0, 8), new THREE.MeshLambertMaterial({ color: 0x4b3a2c }));
  branchObj.rotation.z = Math.PI / 2; branchObj.rotation.y = Math.atan2(bn.x, bn.z) - Math.PI / 2;
  branchObj.position.set(bc.x, heightAt(bc.x, bc.z) + 0.18, bc.z); group.add(branchObj);
  const bHalf = 1.5;
  const branchEnds = () => [branchObj.position.x - bn.x * bHalf, branchObj.position.z - bn.z * bHalf, branchObj.position.x + bn.x * bHalf, branchObj.position.z + bn.z * bHalf];
  const branch = {
    object: branchObj, blockU: bu,
    setDrag(off) {
      const nx = branchObj.position.x + off.x, nz = branchObj.position.z + off.z;
      if (!isWalkable(nx, nz)) return 0;
      branchObj.position.set(nx, heightAt(nx, nz) + 0.18, nz);
      return Math.hypot(off.x, off.z);
    },
    cleared() { const e = branchEnds(); for (let k = 0; k <= 4; k++) { const x = e[0] + (e[2] - e[0]) * k / 4, z = e[1] + (e[3] - e[1]) * k / 4; const u = path.project(V(x, 0, z)); if (path.sample(u).setY(0).distanceTo(V(x, 0, z)) < 0.9) return false; } return true; },
  };
  // 亭子、長椅、老樹
  const pv = V(key[7].x + 3, heightAt(key[7].x + 3, key[7].z), key[7].z);
  const pillar = V(pv.x - 1.2, pv.y, pv.z + 1.2);
  const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.6, 8), new THREE.MeshLambertMaterial({ color: 0x5c4434 })); pm.position.set(pillar.x, pillar.y + 1.3, pillar.z); group.add(pm);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.0, 4), new THREE.MeshLambertMaterial({ color: 0x555b66 })); roof.position.set(pv.x, pv.y + 3.0, pv.z); roof.rotation.y = Math.PI / 4; group.add(roof);
  const benchP = key[8].clone(); const bu2 = path.project(benchP); const bt2 = path.tangent(bu2); const bn2 = V(-bt2.z, 0, bt2.x);
  const benchPos = V(benchP.x - bn2.x * 1.6, 0, benchP.z - bn2.z * 1.6); benchPos.y = heightAt(benchPos.x, benchPos.z);
  const bench = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.45, 0.5), new THREE.MeshLambertMaterial({ color: 0x5c4434 }));
  bench.position.set(benchPos.x, benchPos.y + 0.22, benchPos.z); bench.rotation.y = Math.atan2(bn2.x, bn2.z) + Math.PI / 2; group.add(bench);
  const benchSeat = V(benchPos.x, benchPos.y + 0.45, benchPos.z); benchSeat.userData = { yaw: Math.atan2(-bn2.x, -bn2.z) };
  const tree = V(key[9].x - 1.5, heightAt(key[9].x - 1.5, key[9].z - 2.5), key[9].z - 2.5);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 6, 10), new THREE.MeshLambertMaterial({ color: 0x3e3128 })); trunk.position.set(tree.x, tree.y + 3, tree.z); group.add(trunk);
  const rope = V(tree.x + 1.0, tree.y, tree.z + 0.6);
  const shed = V(12, heightAt(12, 66), 66);
  const shedM = new THREE.Mesh(new THREE.BoxGeometry(4, 3, 4), new THREE.MeshLambertMaterial({ color: 0x4a3a30 })); shedM.position.set(shed.x, shed.y + 1.5, shed.z); group.add(shedM);

  const circles = [...lanterns.map(l => [l.base.x, l.base.z, 0.4]), [pillar.x, pillar.z, 0.15], [tree.x, tree.z, 0.6], [shed.x, shed.z, 2.3]];
  function collide(p, r) {
    let hit = false;
    for (const c of circles) hit = pushCircle(p, c[0], c[1], c[2] + r) || hit;
    const e = branchEnds(); hit = pushSeg(p, e[0], e[1], e[2], e[3], 0.18 + r) || hit;
    const bb = bench.position, bh = 0.8; hit = pushSeg(p, bb.x - bn2.z * bh, bb.z + bn2.x * bh, bb.x + bn2.z * bh, bb.z - bn2.x * bh, 0.25 + r) || hit;
    p.x = Math.max(-40, Math.min(40, p.x)); p.z = Math.max(-75, Math.min(72, p.z));
    return hit;
  }
  onProgress && onProgress(1);
  const sky0 = new THREE.Color(0x9fb3cf), sky1 = new THREE.Color(0x1b2740), skyC = new THREE.Color();
  let wind = [1, 1, 0.3];
  return {
    heightAt, normalAt, surfaceAt, isWalkable, collide,
    raycastBlock(from, to) {
      const d = from.distanceTo(to);
      for (let k = 1; k <= 10; k++) { const t = k / 10; const x = from.x + (to.x - from.x) * t, y = from.y + (to.y - from.y) * t, z = from.z + (to.z - from.z) * t; if (y < heightAt(x, z) + 0.2) return d * (k - 1) / 10; }
      return null;
    },
    path,
    sites: { foxStart: V(10, heightAt(10, 60), 60), keeperStart: V(6.5, heightAt(6.5, 59), 59), shed, bridgeStart: V(bridgeA.x, heightAt(bridgeA.x, bridgeA.z), bridgeA.z), bridgeEnd: V(bridgeB.x, heightAt(bridgeB.x, bridgeB.z), bridgeB.z), pavilion: pv, pavilionPillar: pillar, bench: benchPos, benchSeat, bellTree: tree, bellRope: rope, overlook: V(24, heightAt(24, -20), -20), valleyView: V(20, 0, 80) },
    lanterns, branch, mounds, scarfSpots,
    pavilion: { bump() { }, chimes() { } },
    bell: { pull() { }, ring() { } },
    setWind(x, z, s) { wind = [x, z, s]; },
    setTime(k) { skyC.lerpColors(sky0, sky1, k); scene.background.copy(skyC); scene.fog.color.copy(skyC); hemi.intensity = 1.1 - 0.7 * k; sun.intensity = 0.8 - 0.6 * k; },
    setEnding() { }, setBeacon() { }, setQuality() { },
    addFootprint() { },
    update() { },
    render() { renderer.render(scene, camera); },
    resize() { },
  };
}

export function createFallbackActors({ THREE, scene }) {
  const keeperObj = new THREE.Group();
  const cloak = new THREE.Mesh(new THREE.ConeGeometry(0.38, 1.35, 12), new THREE.MeshLambertMaterial({ color: 0x3b4252 })); cloak.position.y = 0.68; keeperObj.add(cloak);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), new THREE.MeshLambertMaterial({ color: 0x2a2f3a })); head.position.y = 1.42; keeperObj.add(head);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffc070 });
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 6), lampMat); lamp.position.set(0.3, 0.75, -0.2); keeperObj.add(lamp);
  const lampLight = new THREE.PointLight(0xffb060, 3, 7, 2); lamp.add(lampLight);
  scene.add(keeperObj);
  const scarfObj = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.14), new THREE.MeshLambertMaterial({ color: 0xa8443a })); scarfObj.visible = false; scene.add(scarfObj);
  let sState = 'hidden', sOpts = {}, sT = 0;
  const fan = new THREE.Mesh(new THREE.RingGeometry(0.6, 2.0, 24, 1, -Math.PI / 6, Math.PI / 3), new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
  fan.rotation.x = -Math.PI / 2; fan.visible = false; scene.add(fan);
  const v = new THREE.Vector3();
  return {
    keeper: {
      object: keeperObj,
      setPose(name) { keeperObj.scale.y = name === 'sit' ? 0.75 : 1; },
      update() { }, setLantern(k) { lampLight.intensity = 3 * k; },
      lanternWorldPos() { return lamp.getWorldPosition(new THREE.Vector3()); },
      handWorldPos() { return lamp.getWorldPosition(new THREE.Vector3()); },
      setScarf() { }, match() { },
    },
    scarf: {
      object: scarfObj,
      setState(name, opts = {}) { sState = name; sOpts = opts; sT = 0; scarfObj.visible = name !== 'hidden'; if (name === 'resting' && opts.at) scarfObj.position.copy(opts.at); },
      update(dt) {
        sT += dt;
        if (sState === 'flying' && sOpts.from && sOpts.to) { const k = Math.min(1, sT / (sOpts.duration || 2)); scarfObj.position.lerpVectors(sOpts.from, sOpts.to, k); scarfObj.position.y += Math.sin(k * Math.PI) * 1.5; }
        if (sState === 'carried' && sOpts.mouth) sOpts.mouth.getWorldPosition(scarfObj.position);
      },
    },
    windFan: { show(c, dx, dz) { fan.visible = true; fan.position.set(c.x, c.y + 0.05, c.z); fan.rotation.z = Math.atan2(dz, dx); }, hide() { fan.visible = false; }, setActive(k) { fan.material.opacity = 0.2 + 0.5 * k; } },
    showEcho() { }, puff() { }, update() { v.set(0, 0, 0); },
  };
}

export function createFallbackAudio() {
  const noop = () => { };
  return new Proxy({}, { get: () => noop });
}
