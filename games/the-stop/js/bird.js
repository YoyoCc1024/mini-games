// 啾：會說話的黃銅麻雀，跟著主角飛
import * as THREE from 'three';
import { G, paint, place, merge, mat, outline, PAL } from './gfx.js';
import { damp, R } from './util.js';

export class Bird {
  constructor(game) {
    this.game = game;
    const m = mat({ vc: true, rim: 0xffe0a0, rimK: 0.5 });
    const g = new THREE.Group();
    const body = new THREE.Mesh(merge([
      paint(place(G.sph(0.2, 8, 6), 0, 0, 0, 0, 1, 0.85, 1.25), PAL.brass),
      paint(place(G.sph(0.14, 8, 6), 0, 0.12, 0.2), PAL.brass),
      paint(place(G.cone(0.05, 0.14, 4), 0, 0.1, 0.36, 0, 1, 1, 1, Math.PI / 2), 0xff9a4a),
      paint(place(G.box(0.18, 0.04, 0.3), 0, 0.02, -0.3, 0, 1, 1, 1, 0.3), PAL.copper),
      paint(place(G.sph(0.03, 4, 3), 0.08, 0.16, 0.31), 0x101020),
      paint(place(G.sph(0.03, 4, 3), -0.08, 0.16, 0.31), 0x101020),
    ]), m);
    outline(body, 0.08);
    g.add(body);
    this.wings = [];
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(paint(place(G.box(0.32, 0.03, 0.2), s * 0.16, 0, 0), PAL.copper), m);
      const p = new THREE.Group(); p.position.set(s * 0.14, 0.05, 0); p.add(w);
      g.add(p); this.wings.push(p);
    }
    this.mesh = g;
    game.gfx.scene.add(g);
    this.x = 0; this.z = 0; this.y = 2; this.t = R() * 10; this.face = 0;
    this.side = 1;
  }
  snap() { const p = this.game.player; this.x = p.x + 1; this.z = p.z; this.y = p.y + 2.2; }
  update(dt) {
    const p = this.game.player;
    this.t += dt;
    if (this.t % 6 < dt) this.side = R() < 0.5 ? -1 : 1;
    const tx = p.x + this.side * 1.1 + Math.sin(this.t * 0.9) * 0.3;
    const tz = p.z - 0.6 + Math.cos(this.t * 0.7) * 0.3;
    const ty = p.y + 2.1 + Math.sin(this.t * 2.2) * 0.15 + (this.talk ? 0.3 : 0);
    const k = this.game.state === 'cut' ? 3 : 4;
    const dx = tx - this.x, dz = tz - this.z;
    this.x = damp(this.x, tx, k, dt); this.z = damp(this.z, tz, k, dt); this.y = damp(this.y, ty, 5, dt);
    const sp = Math.hypot(dx, dz);
    const want = sp > 0.3 ? Math.atan2(dx, dz) : Math.atan2(p.x - this.x, p.z - this.z);
    this.face = damp(this.face, want, 6, dt);
    const flap = Math.sin(this.t * (sp > 0.5 ? 30 : 18)) * 0.8;
    this.wings[0].rotation.z = flap; this.wings[1].rotation.z = -flap;
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.y = this.face;
    this.mesh.visible = !!this.game.save.flags.bird;
  }
}
