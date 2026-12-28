// 天空、凍結的煙火、遠方的雲海
import * as THREE from 'three';
import { PAL } from './gfx.js';
import { rng } from './util.js';

export function buildSky(scene, theme = {}) {
  const group = new THREE.Group();
  // 漸層天空
  const skyGeo = new THREE.SphereGeometry(150, 24, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(theme.skyTop ?? 0x070a22) }, mid: { value: new THREE.Color(theme.skyMid ?? 0x1c2058) }, low: { value: new THREE.Color(theme.skyLow ?? 0x4a2a5a) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 low; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, smoothstep(0.0, 0.6, h)) : mix(mid, low, smoothstep(0.0, -0.5, h));
      gl_FragColor = vec4(clamp(c,0.0,1.0), 1.0); }`,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -10;
  group.add(sky);
  // 星星
  const R = rng(42);
  const n = 700, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = R() * 2 - 1, a = R() * Math.PI * 2, y = Math.abs(u) * 0.9 + 0.1;
    const rr = Math.sqrt(1 - y * y);
    pos.set([Math.cos(a) * rr * 140, y * 140, Math.sin(a) * rr * 140], i * 3);
    const b = 0.5 + R() * 0.5; col.set([b, b, b * (0.9 + R() * 0.2)], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.4, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, opacity: 0.9, depthWrite: false }));
  group.add(stars);
  scene.add(group);
  return { group, sky, stars, update(cam) { group.position.copy(cam.position); } };
}

// 凍在半空的煙火：一團一團發光的點
const fwTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
export function frozenFirework(x, y, z, color, radius, seed = 1, o = {}) {
  const R = rng(seed);
  const shells = o.shells ?? 1, n = o.n ?? 140;
  const pos = [], col = [], c = new THREE.Color(color), c2 = new THREE.Color(o.color2 ?? 0xffffff);
  for (let s = 0; s < shells; s++) {
    const rad = radius * (1 - s * 0.35);
    for (let i = 0; i < n; i++) {
      // 每顆火花畫成一串點（拖尾）
      const u = R() * 2 - 1, a = R() * Math.PI * 2, rr = Math.sqrt(1 - u * u);
      const dx = Math.cos(a) * rr, dy = u, dz = Math.sin(a) * rr;
      for (let k = 0; k < 4; k++) {
        const f = 1 - k * 0.09;
        pos.push(x + dx * rad * f, y + dy * rad * f - k * k * 0.04 * rad * 0.1, z + dz * rad * f);
        const m = (1 - k * 0.22) * (0.75 + R() * 0.25);
        const cc = k === 0 ? c2.clone().lerp(c, 0.35) : c;
        col.push(cc.r * m, cc.g * m, cc.b * m);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: o.size ?? 0.9, map: fwTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const pts = new THREE.Points(g, m);
  // 中心光暈
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: fwTex, color, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  glow.position.set(x, y, z); glow.scale.setScalar(radius * 2.2);
  const grp = new THREE.Group(); grp.add(pts, glow);
  grp.userData = { x, y, z, color, radius };
  return grp;
}

// 腳下遠方的雲海
export function cloudSea(scene, cx, cz, w, d) {
  const g = new THREE.PlaneGeometry(w + 260, d + 260, 1, 1);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.MeshBasicMaterial({ color: 0x232a62, transparent: true, opacity: 0.9, fog: true });
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(cx, -26, cz);
  scene.add(mesh);
  return mesh;
}

// 凍在空中的火花：散在關卡上空，微微閃爍
export function embers(level, colors, seed = 9) {
  const R = rng(seed);
  const pos = [], col = [], ph = [];
  const c = new THREE.Color();
  for (let r = 0; r < level.H; r++) for (let cc = 0; cc < level.W; cc++) {
    const t = level.tileAt(cc, r);
    if (!t || (t.k !== 'floor' && t.k !== 'water' && t.k !== 'void')) continue;
    const n = t.k === 'void' ? (R() < 0.15 ? 1 : 0) : (R() < 0.55 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      pos.push(cc * 2 + R() * 2, (t.k === 'floor' ? t.h : 0) + 2.5 + R() * 6, r * 2 + R() * 2);
      c.set(colors[(R() * colors.length) | 0]); col.push(c.r, c.g, c.b); ph.push(R() * 6.28);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('ph', new THREE.Float32BufferAttribute(ph, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uS: { value: 90 * Math.min(2, devicePixelRatio || 1) }, map: { value: fwTex } },
    vertexShader: `attribute float ph; varying vec3 vC; varying float vA; uniform float uT; uniform float uS;
      void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
        float tw = 0.55 + 0.45*sin(uT*1.7 + ph*3.0); vA = tw; gl_PointSize = uS * (0.6 + 0.4*tw) / -mv.z; }`,
    fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA;
      void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(min(vC * t.rgb * vA, vec3(1.0)), t.a * vA); }`,
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(g, m);
  pts.frustumCulled = false;
  return pts;
}
