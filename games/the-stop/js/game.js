// 遊戲本體：狀態、關卡切換、戰鬥判定、存檔
import * as THREE from 'three';
import { Gfx, PAL, quality, LightPool } from './gfx.js';
import { Input } from './input.js';
import { Hud, esc } from './hud.js';
import { Fx } from './fx.js';
import { Audio } from './audio.js';
import { Player } from './player.js';
import { Abilities, Lob, Bolt } from './abilities.js';
import { Level, T } from './level.js';
import { ENEMY_TYPES } from './enemies.js';
import { BOSS_TYPES } from './bosses.js';
import { PROP_TYPES, Pickup, Trigger, Bridge } from './props.js';
import { buildSky, frozenFirework, cloudSea, embers } from './world.js';
import { inArc, angDiff, clamp, R } from './util.js';
import { LEVELS } from './levels/index.js';
import { Bird } from './bird.js';
import { MEMORY_TEXT } from './story.js';

const SAVE_KEY = 'stopped.save.v1';
export const UPGRADES = [
  { id: 'hp1', name: '加固外殼', desc: '生命上限 +1 顆齒輪', cost: 40, apply: (g) => { g.save.hpMax += 2; } },
  { id: 'hp2', name: '雙層外殼', desc: '生命上限 +1 顆齒輪', cost: 90, apply: (g) => { g.save.hpMax += 2; }, need: 'hp1' },
  { id: 'dmg', name: '磨利鑰匙', desc: '揮擊傷害 +50%', cost: 70, apply: () => {} },
  { id: 'en', name: '大發條', desc: '打中敵人回的能量變多', cost: 50, apply: () => {} },
  { id: 'gearRange', name: '長距齒輪', desc: '齒輪回旋飛得更遠', cost: 45, apply: () => {}, needAb: 'gear' },
  { id: 'gearDmg', name: '鋸齒齒輪', desc: '齒輪回旋傷害加倍', cost: 60, apply: () => {}, needAb: 'gear' },
  { id: 'stopR', name: '廣域停擺', desc: '停擺範圍變大', cost: 60, apply: () => {}, needAb: 'stop' },
  { id: 'stopT', name: '長停擺', desc: '停擺多 1 秒', cost: 70, apply: () => {}, needAb: 'stop' },
];

export function newSave() {
  return { v: 1, level: 'workshop', spawn: 'start', hpMax: 8, sand: 0, upg: {}, abilities: { gear: false, stop: false, rewind: false },
    memories: [], flags: {}, easy: false, time: 0, deaths: 0, volume: 0.8, musicVol: 0.7 };
}

export class Game {
  constructor() {
    this.gfx = new Gfx(document.getElementById('app'));
    this.input = new Input(this.gfx.renderer.domElement);
    this.hud = new Hud(this);
    this.fx = new Fx(this.gfx.scene);
    this.lightPool = new LightPool(this.gfx.scene, quality.level === 'low' ? 2 : 4);
    this.audio = new Audio();
    this.save = this.loadSave() || newSave();
    this.player = new Player(this);
    this.gfx.scene.add(this.player.mesh);
    this.abilities = new Abilities(this);
    this.bird = new Bird(this);
    this.waits = [];
    this.sky = buildSky(this.gfx.scene);
    this.enemies = []; this.props = []; this.pickups = []; this.shots = []; this.triggers = []; this.world = [];
    this.state = 'boot';
    this.hitstop = 0; this.stopT = 0; this.time = 0;
    this.awakeGroups = new Set();
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.v3 = new THREE.Vector3();
    this.last = performance.now();
    this.fpsAcc = 0; this.fpsN = 0; this.fps = 60;
    window.__game = this;
  }
  get easy() { return this.save.easy; }
  dmgTaken() { return this.save.easy ? 0.5 : 1; }

  // ---------- 存檔 ----------
  loadSave() {
    try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); if (s && s.v === 1) return { ...newSave(), ...s }; } catch (e) {}
    try { const h = window.claude?.hot?.data; if (h && h.save) return h.save; } catch (e) {}
    return null;
  }
  writeSave() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(this.save)); } catch (e) {}
  }
  hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch (e) { return false; } }

  // ---------- 關卡 ----------
  clearLevel() {
    const sc = this.gfx.scene;
    for (const e of this.enemies) e.remove();
    for (const p of this.props) p.remove?.();
    for (const p of this.pickups) sc.remove(p.mesh);
    for (const s of this.shots) s.remove();
    for (const o of this.world) sc.remove(o);
    if (this.level?.group) sc.remove(this.level.group);
    this.enemies = []; this.props = []; this.pickups = []; this.shots = []; this.triggers = []; this.world = [];
    this.abilities.reset();
    this.fx.clear();
    this.awakeGroups.clear();
    this.boss = null; this.bossObj = null; this.hud.boss(null);
    this.arena = null; this.bossEv = false;
    this.lightPool.clear();
  }
  addWorld(o) { this.gfx.scene.add(o); this.world.push(o); return o; }

  loadLevel(id, spawnKey = 'start', backdrop = false) {
    this.clearLevel();
    const L = LEVELS[id];
    this.levelId = id; this.L = L;
    const lv = this.level = new Level(L);
    const th = L.theme;
    this.gfx.scene.add(lv.build(th));
    for (const l of lv.lights) this.lightPool.add(l);
    this.gfx.scene.fog.color.set(th.fog ?? PAL.fog);
    this.gfx.scene.fog.near = th.fogNear ?? 22; this.gfx.scene.fog.far = th.fogFar ?? 58;
    this.gfx.scene.background.set(th.fog ?? PAL.fog);
    this.gfx.hemi.color.set(th.hemiSky ?? 0x8b93ff); this.gfx.hemi.groundColor.set(th.hemiGround ?? 0x3a2340);
    this.gfx.hemi.intensity = th.hemiI ?? 1.15;
    this.gfx.moon.intensity = th.moonI ?? 1.5;
    this.gfx.moon.color.set(th.moonC ?? 0xc7d4ff);
    this.sky.sky.material.uniforms.top.value.set(th.skyTop ?? 0x070a22);
    this.sky.sky.material.uniforms.mid.value.set(th.skyMid ?? 0x1c2058);
    this.sky.sky.material.uniforms.low.value.set(th.skyLow ?? 0x4a2a5a);
    const W = lv.W * T, D = lv.H * T;
    this.addWorld(cloudSea(this.gfx.scene, W / 2, D / 2, W, D));
    this.embers = th.embers ? this.addWorld(embers(lv, th.embers, L.seed || 3)) : null;
    // 生成
    const groupsCells = {};
    let spawn = null;
    for (const s of lv.spawns) {
      if (s.boss) {
        if (this.save.flags['boss_' + s.boss]) continue;
        const b = new BOSS_TYPES[s.boss](this, s);
        b.face = s.face ?? 0;
        this.enemies.push(b);
        this.bossObj = b;
      } else if (s.e) {
        const Cls = ENEMY_TYPES[s.e];
        if (s.flag && this.save.flags[s.flag]) continue;
        if (s.group && this.save.flags['clear_' + id + '_' + s.group]) continue;
        const e = new Cls(this, s);
        this.enemies.push(e);
      } else if (s.p === 'trigger') {
        (groupsCells[s.id] ||= { s, cells: new Set() }).cells.add(lv.idx(s.c, s.r));
      } else if (s.p === 'spawn') {
        if (s.id === spawnKey) spawn = s;
        if (!spawn && s.id === 'start') spawn = s;
      } else if (s.p === 'memory') {
        if (!this.save.memories.includes(s.id)) this.pickups.push(new Pickup(this, 'memory', s.x, s.h, s.z, { id: s.id }));
      } else if (s.p && PROP_TYPES[s.p]) {
        const pr = PROP_TYPES[s.p](this, s);
        this.props.push(pr);
        if (s.p === 'bench' && s.id === spawnKey) spawn = { ...s, z: s.z + 2, x: s.x };
      }
    }
    for (const k in groupsCells) this.triggers.push(new Trigger(this, groupsCells[k].s, groupsCells[k].cells));
    // 已經修好/打開的東西照存檔恢復
    for (const pr of this.props) {
      if (pr instanceof Bridge && this.save.flags['bridge_' + id + '_' + pr.id]) { pr.fixed = true; pr.k = 1; pr.apply(); }
      if (pr.signal && pr.s.p === 'gate' && this.save.flags['gate_' + id + '_' + pr.id]) { pr.open = true; pr.k = 1; pr.apply(); }
    }
    if (!spawn) spawn = lv.spawns[0] || { x: 4, z: 4, h: 0 };
    this.player.spawnAt(spawn.x, spawn.z, spawn.h ?? 0, spawn.face ?? Math.PI);
    this.player.hpMax = this.save.hpMax;
    // 天上的煙火與裝飾
    L.decorate?.(this, lv);
    if (!backdrop) L.onLoad?.(this);
    this.gfx.follow(this.player.x, this.player.y, this.player.z, 0, 0, 0.016, true);
    this.bird.snap();
    this.audio.music(L.music);
  }

  async goLevel(id, spawnKey) {
    this.locked = true;
    await this.hud.fade(true, 500);
    this.save.level = id; this.save.spawn = spawnKey;
    this.loadLevel(id, spawnKey);
    this.writeSave();
    this.locked = false;
    await this.hud.fade(false, 700);
    if (this.L.title && !this.save.flags['title_' + id]) {
      this.save.flags['title_' + id] = true;
      this.hud.toast(this.L.chapter, this.L.title);
    }
  }

  // ---------- 主迴圈 ----------
  frame(now) {
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!(dt > 0)) dt = 0.016;
    this.fpsAcc += dt; this.fpsN++;
    dt = Math.min(dt, 1 / 30);
    if (this.fpsAcc > 1) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    this.step(dt);
    this.gfx.render();
  }
  // 測試用：不畫圖，直接推進模擬
  sim(sec, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) this.step(dt); }
  async simA(sec, dt = 1 / 60) { const n = Math.round(sec / dt); for (let i = 0; i < n; i++) { this.step(dt); await null; } }
  step(dt) {
    const inp = this.input;
    inp.update();
    if (this.state !== 'pause') {
      this.time += dt;
      for (let i = this.waits.length - 1; i >= 0; i--) if (this.time >= this.waits[i].t) { const w = this.waits[i]; this.waits.splice(i, 1); w.r(); }
    }
    this.hud.padMenu(inp);
    if (this.state === 'play') {
      if (inp.pressed.pause) { this.togglePause(); return; }
      if (this.hud.updateDialog(dt, inp)) {
        this.fx.update(dt); this.player.pose(dt, 0); this.bird.update(dt); this.cameraFollow(dt);
        return;
      }
      this.save.time += dt;
      if (this.hitstop > 0) { this.hitstop -= dt; this.fx.update(dt * 0.3); this.cameraFollow(dt); return; }
      this.update(dt);
    } else if (this.state === 'pause') {
      if (inp.pressed.pause) this.togglePause();
    } else if (this.state === 'title' || this.state === 'cut') {
      this.fx.update(dt);
      this.L?.idle?.(this, dt);
      if (this.state === 'cut') { this.hud.updateDialog(dt, inp); this.updateWorldAnim(dt); this.cameraFollow(dt); }
      else this.titleCam(dt);
    } else if (this.state === 'dead') {
      this.fx.update(dt); this.player.update(dt); this.cameraFollow(dt);
    }
    this.sky.update(this.gfx.camera);
  }
  updateWorldAnim(dt) {
    for (const p of this.props) p.update(dt);
    if (this.cutUpdate) this.cutUpdate(dt);
    this.player.pose(dt, Math.hypot(this.player.vx, this.player.vz)); this.player.place();
    this.bird.update(dt);
    if (this.level?.waterMesh) this.level.waterMesh.material.userData.time.value = this.time;
  }
  // ---------- 過場工具 ----------
  wait(s) { return new Promise((r) => this.waits.push({ t: this.time + s, r })); }
  async cut(fn) {
    const prev = this.state === 'cut' ? 'cut' : 'play';
    this.state = 'cut';
    this.hud.show(false);
    this.player.vx = this.player.vz = 0;
    this.player.state = 'idle';
    this.hud.prompt(null);
    try { await fn(); } catch (e) { console.error(e); }
    this.camFocus = null;
    this.cutUpdate = null;
    if (this.state === 'cut') { this.state = prev; this.hud.show(true); }
  }
  focus(x, z, y) { this.camFocus = x == null ? null : { x, z, y }; }
  // 讓主角在過場中走到某點
  async walkTo(x, z, speed = 3.5) {
    const p = this.player;
    for (let i = 0; i < 600; i++) {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.15) break;
      const st = Math.min(d, speed / 60);
      p.vx = dx / d * speed; p.vz = dz / d * speed;
      p.x += dx / d * st; p.z += dz / d * st; p.face = Math.atan2(dx, dz); p.state = 'move';
      await this.wait(1 / 60);
    }
    p.vx = p.vz = 0; p.state = 'idle';
  }
  update(dt) {
    const p = this.player;
    p.update(dt);
    this.abilities.update(dt);
    for (const e of this.enemies) e.update(dt);
    this.enemies = this.enemies.filter((e) => e.alive);
    for (const s of this.shots) s.update(dt);
    this.shots = this.shots.filter((s) => s.alive);
    for (const pr of this.props) pr.update(dt);
    for (const pk of this.pickups) pk.update(dt);
    this.pickups = this.pickups.filter((pk) => pk.alive);
    for (const t of this.triggers) t.update();
    // 頭目保險：玩家走近就開戰，不只靠地上的觸發格
    const bo = this.bossObj;
    if (bo && bo.alive && !bo.started && !this.bossEv && this.state === 'play' && Math.hypot(bo.x - p.x, bo.z - p.z) < 9 && Math.abs(p.y - bo.y) < 2.5) {
      this.bossEv = true;
      if (this.L.events?.boss) this.L.events.boss(this); else bo.start();
    }
    this.boss?.updateBar?.();
    this.bird.update(dt);
    this.L.update?.(this, dt);
    this.fx.update(dt);
    if (this.stopT > 0) { this.stopT -= dt; if (this.stopT <= 0) { this.hud.stopFx(false); this.audio.setStopped(false); } }
    // 互動提示
    const it = this.nearestInteract();
    this.hud.prompt(it ? it.prompt : null);
    this.hud.update(p, this.save, this.abilities);
    this.cameraFollow(dt);
    this.audio.update(this);
    if (this.level.waterMesh) this.level.waterMesh.material.userData.time.value = this.time;
    if (this.embers) this.embers.material.uniforms.uT.value = this.time;
  }
  cameraFollow(dt) {
    const p = this.player;
    this.lightPool.update(this.gfx.camTarget.x, this.gfx.camTarget.z, dt);
    let lx = 0, lz = 0;
    if (this.camFocus) { const f = this.camFocus; this.gfx.follow(f.x, f.y ?? p.y, f.z, 0, 0, dt); return; }
    lx = p.vx * 0.12; lz = p.vz * 0.12;
    if (this.boss?.alive) { lx = (this.boss.x - p.x) * 0.3; lz = (this.boss.z - p.z) * 0.3; }
    this.gfx.follow(p.x, p.y, p.z, lx, lz, dt);
  }
  titleCam(dt) {
    const t = this.time * 0.05;
    const c = this.L?.titleCam || { x: this.player.x, z: this.player.z };
    this.gfx.camTarget.set(c.x + Math.sin(t) * 3, 0, c.z + Math.cos(t) * 2);
    this.gfx.camera.position.set(this.gfx.camTarget.x + Math.sin(t) * 8, 9, this.gfx.camTarget.z + 14);
    this.gfx.camera.lookAt(this.gfx.camTarget.x, 3, this.gfx.camTarget.z - 4);
    this.updateWorldAnim(dt);
  }

  // ---------- 戰鬥 ----------
  playerSwing(p, c, i) {
    let hit = false;
    const dmg = c.dmg * (this.save.upg.dmg ? 1.5 : 1);
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (Math.abs((e.y + (e.hover || 0) * 0.5) - p.y) > 1.6) continue;
      if (inArc(p.x, p.z, p.face, c.range, c.arc, e.x, e.z, e.r)) {
        const ok = e.hurt(dmg, p.x, p.z, c.kb, 'melee');
        if (ok) {
          hit = true;
          this.onHitLanded(e, this.save.upg.en ? 9 : 6);
          const mx = (p.x + e.x) / 2, mz = (p.z + e.z) / 2;
          this.fx.spark(mx, p.y + 1, mz, 0xffd27a, i === 2 ? 16 : 10);
        }
      }
    }
    for (const pr of this.props) {
      if (pr.meleeHit && inArc(p.x, p.z, p.face, c.range, c.arc, pr.x, pr.z, 0.5)) pr.meleeHit();
    }
    if (hit) {
      this.hitstop = i === 2 ? 0.09 : 0.05;
      this.gfx.addShake(i === 2 ? 0.3 : 0.14);
      this.audio.sfx('hit', { k: i === 2 ? 1.3 : 1 });
    }
  }
  onHitLanded(e, en) { this.player.en = Math.min(this.player.enMax, this.player.en + en); }
  onBlocked() { this.hitstop = 0.04; this.gfx.addShake(0.1); }
  onPlayerHurt(d) { this.hud.hurtFx(); this.gfx.addShake(0.4); this.hitstop = 0.06; this.audio.sfx('hurt'); this.fx.spark(this.player.x, this.player.y + 1, this.player.z, 0xff5f7a, 10); }
  onPlayerDead() {
    this.state = 'dead';
    this.save.deaths++;
    this.audio.sfx('die');
    setTimeout(() => this.deathMenu(), 1300);
  }
  deathMenu() {
    this.hud.menu(`<div class="card"><h2>發條停了</h2><p>回到最近的工作台，重新上緊發條。</p>
      <div class="btnlist"><button class="mbtn" id="m-retry">再來一次</button>
      ${this.save.easy ? '' : '<button class="mbtn" id="m-easy">改成輕鬆模式再來<small>敵人傷害減半、出招變慢</small></button>'}</div></div>`);
    const go = async (easy) => {
      if (easy) this.save.easy = true;
      this.hud.closeMenu();
      this.player.hp = this.save.hpMax;
      this.state = 'play';
      await this.goLevel(this.save.level, this.save.spawn);
      this.player.hp = this.save.hpMax;
    };
    document.getElementById('m-retry').onclick = () => go(false);
    const ez = document.getElementById('m-easy'); if (ez) ez.onclick = () => go(true);
  }
  solidAt(x, z, r) {
    for (const pr of this.props) {
      if (pr.solidAt) { if (pr.solidAt(x, z, r)) return true; continue; }
      if (pr.solidR && Math.hypot(x - pr.x, z - pr.z) < pr.solidR + r) return true;
    }
    if (this.boss?.alive && this.boss.solid && Math.hypot(x - this.boss.x, z - this.boss.z) < this.boss.r + r) return true;
    return false;
  }
  screenToGround(sx, sy, y) {
    const cam = this.gfx.camera;
    this.ray.setFromCamera({ x: (sx / innerWidth) * 2 - 1, y: -(sy / innerHeight) * 2 + 1 }, cam);
    this.plane.constant = -y;
    return this.ray.ray.intersectPlane(this.plane, this.v3) ? this.v3 : null;
  }
  aimAssistGear(p, dir) {
    const cands = [];
    for (const e of this.enemies) if (e.alive) cands.push(e);
    for (const pr of this.props) if (pr.gearHit && !(pr.on && pr.mode === 'once')) cands.push(pr);
    let best = null, bs = 1e9;
    const range = this.save.upg.gearRange ? 11 : 9;
    for (const c of cands) {
      const dx = c.x - p.x, dz = c.z - p.z, d = Math.hypot(dx, dz);
      if (d > range) continue;
      const a = Math.atan2(dx, dz);
      const off = Math.abs(angDiff(dir, a));
      if (off > (this.input.mode === 'touch' ? 0.6 : 0.3)) continue;
      if (!this.level.lineClear(p.x, p.z, c.x, c.z, p.y + 0.9)) continue;
      const s = off * 6 + d * 0.2;
      if (s < bs) { bs = s; best = a; }
    }
    return best ?? dir;
  }
  spawnLob(src, tx, tz) { this.shots.push(new Lob(this, src, tx, tz)); this.audio.sfx('lob'); }
  spawnBolt(x, y, z, dir, o) { const b = new Bolt(this, x, y, z, dir, o); this.shots.push(b); return b; }
  stopFlash(d) { this.stopT = d; this.hud.stopFx(true); this.audio.setStopped(true); }

  // ---------- 群組與觸發 ----------
  groupAwake(g) { return this.awakeGroups.has(g); }
  wakeGroup(g) { this.awakeGroups.add(g); }
  onEnemyDead(e) {
    if (e.group) {
      const left = this.enemies.filter((o) => o.alive && o.group === e.group).length;
      if (left === 0) this.groupCleared(e.group);
    }
    this.L.onKill?.(this, e);
  }
  groupCleared(g) {
    this.save.flags['clear_' + this.levelId + '_' + g] = true;
    if (this.arena && this.arena.group === g) {
      for (const id of this.arena.lock || []) this.signal(id, true);
      for (const id of this.arena.open || []) this.signal(id, true);
      this.arena = null;
      this.audio.sfx('clear');
      this.audio.combat(false);
    }
    this.signal('clear:' + g, true);
    this.L.onClear?.(this, g);
  }
  signal(id, on, persist = true) {
    for (const pr of this.props) if (pr.id === id && pr.signal) {
      pr.signal(on);
      if (pr.s.p === 'gate' && persist) this.save.flags['gate_' + this.levelId + '_' + id] = pr.open;
    }
    this.L.onSignal?.(this, id, on);
  }
  trigger(s) {
    if (s.type === 'arena') {
      const alive = this.enemies.some((e) => e.alive && e.group === s.group);
      if (!alive) { for (const id of s.open || []) this.signal(id, true); return; }
      this.arena = s;
      for (const id of s.lock || []) this.signal(id, false, false);
      this.wakeGroup(s.group);
      this.audio.combat(true);
    } else if (s.type === 'exit') {
      this.goLevel(s.to, s.at);
    } else if (s.type === 'event') {
      if (s.ev === 'boss') { if (this.bossEv) return; this.bossEv = true; }
      this.L.events?.[s.ev]?.(this, s);
    } else if (s.type === 'toast') this.hud.toast(s.small, s.text);
  }
  nearestInteract() {
    const p = this.player;
    let best = null, bd = 1e9;
    for (const pr of this.props) {
      if (!pr.prompt || !pr.interact || pr.interactable === false) continue;
      const d = Math.hypot(pr.x - p.x, pr.z - p.z);
      if (d < (pr.interactR ?? 2.2) && d < bd && Math.abs(pr.y - p.y) < 1.5) { bd = d; best = pr; }
    }
    return best;
  }
  tryInteract() {
    const it = this.nearestInteract();
    if (!it) return false;
    it.interact();
    return true;
  }
  say(lines, opts) { return this.hud.say(lines, opts); }

  // ---------- 撿拾 ----------
  dropSand(x, y, z, n) { for (let i = 0; i < n; i++) this.pickups.push(new Pickup(this, 'sand', x, y + 0.8, z)); }
  dropHeart(x, y, z) { this.pickups.push(new Pickup(this, 'heart', x, y + 0.8, z)); }
  onPickup(pk) {
    if (pk.kind === 'sand') { this.save.sand += 1; this.audio.sfx('sand'); }
    else if (pk.kind === 'heart') { this.player.heal(2); this.audio.sfx('heal'); this.fx.poof(this.player.x, this.player.y + 1, this.player.z, 0xff5f7a); }
    else if (pk.kind === 'memory') this.collectMemory(pk.id);
  }
  async collectMemory(id) {
    if (this.save.memories.includes(id)) return;
    this.save.memories.push(id);
    this.writeSave();
    this.audio.sfx('memory');
    const mem = MEMORY_TEXT[id];
    if (mem) await this.say(mem.lines.map((t) => ({ who: `記憶齒輪 ${this.save.memories.length}/12・${mem.title}`, text: t })), { memory: true });
  }

  // ---------- 工作台 ----------
  freezePlayer(t) {
    const p = this.player;
    p.cast(t);
    p.frozenT = t;
    this.fx.poof(p.x, p.y + 1, p.z, PAL.frozen);
  }
  useBench(b) {
    if (!this.save.flags.benchTip) {
      this.save.flags.benchTip = true;
      this.say([{ who: '啾', text: '這是婆婆的工作台。在這裡可以存檔、補滿生命，也能用打倒時鏽掉下的「時之砂」改裝你自己。' }]).then(() => this.useBench(b));
      return;
    }
    this.player.hp = this.player.hpMax = this.save.hpMax;
    this.player.en = this.player.enMax;
    this.save.level = this.levelId; this.save.spawn = b.id;
    this.writeSave();
    this.audio.sfx('bench');
    this.fx.poof(b.x, b.y + 1.2, b.z, 0xffd27a);
    this.benchMenu();
  }
  benchMenu() {
    this.state = 'pause';
    const s = this.save;
    const rows = UPGRADES.filter((u) => (!u.needAb || s.abilities[u.needAb]) && (!u.need || s.upg[u.need])).map((u) => {
      const own = s.upg[u.id];
      return `<div class="upg"><b>${esc(u.name)}</b><span>${esc(u.desc)}</span>
        <button data-u="${u.id}" ${own || s.sand < u.cost ? 'disabled' : ''}>${own ? '已裝上' : `${u.cost} 砂`}</button></div>`;
    }).join('');
    this.hud.menu(`<div class="card"><h2>工作台</h2><p>已存檔，生命和能量補滿。你有 <b style="color:#ffd98a">${s.sand}</b> 時之砂。</p>
      ${rows}<div class="btnlist" style="margin-top:12px"><button class="mbtn" id="m-close">繼續</button>
      ${this.visited().length > 1 ? '<button class="mbtn" id="m-travel">前往其他章節<small>回去找漏掉的記憶齒輪</small></button>' : ''}</div></div>`);
    const tv = document.getElementById('m-travel'); if (tv) tv.onclick = () => this.travelMenu();
    for (const b of document.querySelectorAll('[data-u]')) b.onclick = () => {
      const u = UPGRADES.find((x) => x.id === b.dataset.u);
      if (s.sand < u.cost || s.upg[u.id]) return;
      s.sand -= u.cost; s.upg[u.id] = true; u.apply(this);
      this.player.hpMax = s.hpMax; this.player.hp = s.hpMax;
      this.writeSave(); this.audio.sfx('upgrade');
      this.benchMenu();
    };
    document.getElementById('m-close').onclick = () => { this.hud.closeMenu(); this.state = 'play'; };
    this.hud.onBack = () => { this.hud.closeMenu(); this.state = 'play'; this.hud.onBack = null; };
  }
  onRelic(s) { this.L.onRelic?.(this, s); }
  visited() { return ['workshop', 'market', 'canal', 'tower', 'heart'].filter((id) => id === this.levelId || this.save.flags['title_' + id] || this.save.flags[id + '_in']); }
  travelMenu() {
    const ids = this.visited();
    this.hud.menu(`<div class="card"><h2>前往其他章節</h2><p>會從那一章的起點出發。打倒過的頭目不會再出現。</p><div class="btnlist">
      ${ids.map((id) => `<button class="mbtn" data-go="${id}" ${id === this.levelId ? 'disabled' : ''}>${esc(LEVELS[id].chapter)}・${esc(LEVELS[id].title)}<small>記憶齒輪 ${this.memCount(id)}</small></button>`).join('')}
      <button class="mbtn" id="m-back">返回</button></div></div>`);
    for (const b of document.querySelectorAll('[data-go]')) b.onclick = async () => { this.hud.closeMenu(); this.state = 'play'; await this.goLevel(b.dataset.go, 'start'); };
    document.getElementById('m-back').onclick = () => this.benchMenu();
    this.hud.onBack = () => this.benchMenu();
  }
  memCount(id) {
    const all = (LEVELS[id].legendMem ||= Object.values(LEVELS[id].legend).filter((l) => l.p === 'memory').map((l) => l.id));
    return `${all.filter((m) => this.save.memories.includes(m)).length}/${all.length}`;
  }

  // ---------- 標題與名單 ----------
  titleScreen() {
    this.state = 'title';
    this.hud.show(false);
    this.player.mesh.visible = false; this.player.blob.visible = false;
    this.audio.music('title');
    const has = this.hasSave() && this.save.flags.intro;
    const logo = document.createElement('div');
    logo.className = 'titleLogo'; logo.innerHTML = '<h1>停擺</h1><p>煙火停在半空的那一夜</p>';
    document.body.appendChild(logo); this.logo = logo;
    this.hud.menu(`<div class="card titleCard"><div class="btnlist">
      ${has ? `<button class="mbtn" id="t-cont">繼續<small>${esc(LEVELS[this.save.level]?.title || '')}・記憶 ${this.save.memories.length}/12</small></button>` : ''}
      <button class="mbtn" id="t-new">${has ? '重新開始' : '開始'}</button>
      <button class="mbtn" id="t-opt">設定與操作</button></div></div>`, 'title');
    const start = async (fresh) => {
      this.audio.unlock();
      if (fresh && has) {
        this.hud.menu(`<div class="card"><h2>重新開始？</h2><p>目前的存檔會被覆蓋。</p><div class="btnlist"><button class="mbtn" id="t-yes">重新開始</button><button class="mbtn" id="t-no">返回</button></div></div>`);
        document.getElementById('t-no').onclick = () => { this.logo.remove(); this.titleScreen(); };
        document.getElementById('t-yes').onclick = () => go(true);
        return;
      }
      go(fresh);
    };
    const go = async (fresh) => {
      this.hud.closeMenu(); this.logo.remove();
      if (fresh) { const v = this.save.volume, m = this.save.musicVol, e = this.save.easy; this.save = newSave(); this.save.volume = v; this.save.musicVol = m; this.save.easy = e; }
      this.player.mesh.visible = true; this.player.blob.visible = true;
      this.state = 'play';
      this.hud.show(true);
      await this.goLevel(this.save.level, this.save.spawn);
      this.player.hp = this.save.hpMax;
    };
    const c = document.getElementById('t-cont'); if (c) c.onclick = () => start(false);
    document.getElementById('t-new').onclick = () => start(true);
    document.getElementById('t-opt').onclick = () => { this.audio.unlock(); this.logo.remove(); this.optionsFromTitle(); };
    this.hud.onBack = null;
  }
  optionsFromTitle() {
    this.state = 'pause';
    this.pauseMenu(true);
  }
  showCredits() {
    const s = this.save;
    const min = Math.round(s.time / 60);
    this.state = 'title';
    this.hud.show(false);
    this.hud.menu(`<div class="card credits"><h3>停擺</h3>
      <p>煙火停在半空的那一夜</p>
      <p>遊玩時間 ${min} 分鐘・記憶齒輪 ${s.memories.length}/12・倒下 ${s.deaths} 次</p>
      <p style="margin-top:18px">企劃・程式・美術・音樂・故事<br><b>Claude</b></p>
      <p>全權委託<br><b>YoyoCc</b></p>
      <p style="font-size:14px;color:#b9b2d6">所有模型、音樂和音效都是用程式即時生成的。<br>字型：Noto Serif TC、Noto Sans TC（SIL 開放字型授權）。<br>3D 引擎：three.js（MIT 授權）。</p>
      <p style="margin-top:14px">謝謝你陪滴答走完這一夜。</p>
      ${s.memories.length < 12 ? '<p style="font-size:14px;color:#b9b2d6">還有記憶齒輪沒找到。從標題選「繼續」可以回到終章，再去其他章節找找看。</p>' : ''}
      <div class="btnlist" style="margin-top:12px"><button class="mbtn" id="c-title">回到標題</button></div></div>`);
    this.hud.fade(false, 1500);
    document.getElementById('c-title').onclick = () => { this.writeSave(); location.reload(); };
  }

  // ---------- 暫停 ----------
  togglePause() {
    if (this.fromTitle) return;
    if (this.state === 'play') { this.state = 'pause'; this.pauseMenu(); this.audio.duck?.(true); }
    else if (this.state === 'pause') { this.hud.closeMenu(); this.state = 'play'; this.audio.duck?.(false); }
  }
  pauseMenu(fromTitle = false) {
    this.fromTitle = fromTitle || this.fromTitle;
    const q = quality.level, s = this.save;
    const seg = (name, val, opts) => `<div class="seg" data-seg="${name}">${opts.map(([v, t]) => `<button data-v="${v}" class="${String(val) === String(v) ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    this.hud.menu(`<div class="card"><h2>暫停</h2>
      <div class="row"><span>畫質</span>${seg('q', q, [['high', '精緻'], ['med', '省電'], ['low', '相容']])}</div>
      <div class="row"><span>難度</span>${seg('easy', s.easy, [[false, '標準'], [true, '輕鬆']])}</div>
      <div class="row"><span>音量</span>${seg('vol', s.volume, [[0, '關'], [0.4, '小'], [0.8, '中'], [1, '大']])}</div>
      <div class="row"><span>音樂</span>${seg('mus', s.musicVol, [[0, '關'], [0.4, '小'], [0.7, '中'], [1, '大']])}</div>
      <div class="btnlist" style="margin-top:14px">
        <button class="mbtn" id="m-resume">${this.fromTitle ? '返回' : '繼續'}</button>
        ${this.fromTitle ? '' : `<button class="mbtn" id="m-mem">記憶齒輪 ${s.memories.length}/12</button>`}
        <button class="mbtn" id="m-keys">操作說明</button>
        ${this.fromTitle ? '' : '<button class="mbtn" id="m-title">回到標題</button>'}
      </div></div>`);
    for (const sg of document.querySelectorAll('[data-seg]')) for (const b of sg.querySelectorAll('button')) b.onclick = () => {
      const v = b.dataset.v, k = sg.dataset.seg;
      if (k === 'q') { quality.set(v); this.gfx.applyQuality(); }
      if (k === 'easy') s.easy = v === 'true';
      if (k === 'vol') s.volume = +v;
      if (k === 'mus') s.musicVol = +v;
      this.audio.setVolume?.(s.volume, s.musicVol);
      this.writeSave();
      this.pauseMenu();
    };
    const back = () => { if (this.fromTitle) { this.fromTitle = false; this.hud.closeMenu(); this.titleScreen(); } else this.togglePause(); };
    document.getElementById('m-resume').onclick = back;
    const mm = document.getElementById('m-mem'); if (mm) mm.onclick = () => this.memoryMenu();
    document.getElementById('m-keys').onclick = () => this.keysMenu();
    const mt = document.getElementById('m-title'); if (mt) mt.onclick = () => { this.writeSave(); location.reload(); };
    this.hud.onBack = back;
  }
  keysMenu() {
    this.hud.menu(`<div class="card"><h2>操作</h2><div class="keys">
      <p><b>電腦</b>：<kbd>WASD</kbd> 移動、<kbd>J</kbd> 或滑鼠左鍵 攻擊、<kbd>空白</kbd> 或 <kbd>K</kbd> 閃避、<kbd>L</kbd> 或右鍵 齒輪回旋（朝滑鼠方向）、<kbd>Q</kbd> 停擺、<kbd>E</kbd> 逆轉與互動、<kbd>Esc</kbd> 暫停。</p>
      <p><b>手機</b>：左半邊拖動移動，右邊按鈕攻擊和使用能力。建議橫拿。</p>
      <p><b>手把</b>：左搖桿移動、X 攻擊、A 閃避、B 齒輪、Y 停擺、LB 逆轉與互動、右搖桿瞄準。</p>
      <p>閃避的瞬間不會受傷。敵人發出橘光就是要出招了。</p></div>
      <div class="btnlist"><button class="mbtn" id="m-back">返回</button></div></div>`);
    document.getElementById('m-back').onclick = () => this.pauseMenu();
    this.hud.onBack = () => this.pauseMenu();
  }
  memoryMenu() {
    const got = this.save.memories;
    const ids = Object.keys(MEMORY_TEXT);
    this.hud.menu(`<div class="card"><h2>記憶齒輪</h2><p>艾妲留在城裡的回憶。點一下重看。</p>
      <div class="mems">${ids.map((id, i) => `<button class="mem ${got.includes(id) ? 'got' : ''}" data-m="${id}" ${got.includes(id) ? '' : 'disabled'}>${got.includes(id) ? i + 1 : '?'}</button>`).join('')}</div>
      <div class="btnlist"><button class="mbtn" id="m-back">返回</button></div></div>`);
    for (const b of document.querySelectorAll('.mem.got')) b.onclick = async () => {
      const m = MEMORY_TEXT[b.dataset.m];
      this.hud.closeMenu();
      await this.say(m.lines.map((t) => ({ who: m.title, text: t })), { memory: true });
      this.memoryMenu();
    };
    document.getElementById('m-back').onclick = () => this.pauseMenu();
    this.hud.onBack = () => this.pauseMenu();
  }
}
