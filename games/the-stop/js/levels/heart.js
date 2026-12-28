// 終章：大鐘心
import * as THREE from 'three';
import { THEMES } from './themes.js';
import { keyFor, B, N } from '../story.js';
import { frozenFirework } from '../world.js';
import { Citizen } from '../props.js';
const A = (t) => ({ who: '艾妲', text: t });
export default {
  id: 'heart', chapter: '終章', title: '大鐘心', theme: THEMES.heart, seed: 51, music: 'heart',
  center: { x: 15 * 2 + 1, z: 6 * 2 + 1 },
  map: [
    '                                ',
    '    ...........O............    ',
    '    ..L,,,,,,,,,,,,,,,,,,L..    ',
    '    ..,p,,,,,,,,,,,,,,,,p,..    ',
    '    ..,,,,,,,,,H,,,,,,,,,,..    ',
    '    ..,,,,,,,,,,,,,,,,,,,,..    ',
    '    ..,,,,,,,,,B,,,,,,,,,,..    ',
    '    ..,,,,,,,,,,,,,,,,,,,,..    ',
    '    ..,,,,,,,,,,,,,,,,,,,,..    ',
    '    ..,p,,,,,,,,,,,,,,,,p,..    ',
    '    ..,,,,,,,??????,,,,,,,..    ',
    '    ........................    ',
    '      #########GG###########    ',
    '     #.L..................L.#   ',
    '     #....,,,,,,,,,,,,,,....#   ',
    '     #....,,K,,,,,,,,N,,....#   ',
    ' ... |..b.,,,,,,,,,,,,,,....#   ',
    ' .n. |....,,,,,,A,,,,,,,....#   ',
    ' ... |...b,,,,,,,,,,,,,,b...#   ',
    ' ... |....,,,,,,y,,,,,,,....#   ',
    '     #....,,,,,,,,,,,,,,....#   ',
    '     #...................!!!#   ',
    '                         ...    ',
    '                         ...    ',
    '                         ...    ',
    '                         ...    ',
    '                         ...    ',
    '                         ...    ',
    '                        .....   ',
    '           ..........EEE.....   ',
    '           .a........EEE..sm.   ',
    '           .......t..EEE.....   ',
    '           ..a.......   .....   ',
    '           ..........           ',
    '               DD               ',
    '               DD               ',
    '               DD               ',
    '          ............          ',
    '          ............          ',
    '          .........x..          ',
    '          ............          ',
    '          .....S......          ',
    '          ............          ',
    '                                ',
  ],
  legend: {
    S: { p: 'spawn', id: 'start', face: Math.PI },
    x: { p: 'bench', id: 'b7' }, y: { p: 'bench', id: 'b8', floor: ',' },
    D: { p: 'bridge', id: 'h1' }, E: { p: 'bridge', id: 'h2' },
    t: { e: 'turret' }, a: { e: 'crawler' }, s: { e: 'soldier' },
    m: { p: 'memory', id: 'm11' }, n: { p: 'memory', id: 'm12' },
    K: { e: 'armored', group: 'trial', floor: ',' }, N: { e: 'soldier', group: 'trial', floor: ',' }, A: { e: 'crawler', group: 'trial', floor: ',' },
    b: { e: 'bat', group: 'trial' },
    '!': { p: 'trigger', id: 'trial', type: 'arena', group: 'trial', open: ['g_heart'] },
    G: { p: 'gate', id: 'g_heart' },
    L: { p: 'deco', kind: 'lamp' }, p: { p: 'deco', kind: 'pipe', floor: ',' },
    O: { p: 'deco', kind: 'bigclock', solid: false },
    B: { boss: 'shadow', face: Math.PI, floor: ',' },
    H: { p: 'trigger', id: 'clock', type: 'event', ev: 'clockHint', floor: ',' },
    '?': { p: 'trigger', id: 'boss', type: 'event', ev: 'boss', floor: ',' },
  },
  decorate(g) {
    this.fws = [
      frozenFirework(31, 22, -8, 0xff4fa3, 10, 31, { shells: 2 }),
      frozenFirework(10, 26, 20, 0xffc94a, 8, 32),
      frozenFirework(54, 24, 30, 0x7fe6ee, 9, 33, { shells: 2 }),
      frozenFirework(20, 30, 60, 0xb07aff, 9, 34),
      frozenFirework(48, 28, 70, 0xff7a4a, 8, 35),
    ];
    for (const f of this.fws) g.addWorld(f);
  },
  onLoad(g) {
    if (!g.save.flags.heart_in) {
      g.save.flags.heart_in = true;
      g.cut(async () => {
        await g.wait(1.2);
        await g.say([B('這裡就是大鐘的心臟……'), B('三顆鐘心齒輪都拿回來了。可是……'), B('我總覺得還少了什麼。'), B('斷掉的橋，用逆轉修好吧。')]);
      });
    }
  },
  update(g) {
    const f = g.save.flags;
    if (!f.h_lob && g.shots.some((s) => s.rewindable && Math.hypot(s.x - g.player.x, s.z - g.player.z) < 7)) {
      f.h_lob = true;
      g.say([B(`那顆彈簧球！對它用逆轉（${keyFor(g, 'rewind')}），讓它飛回去！`)]);
    }
  },
  onClear(g, grp) { if (grp === 'trial') g.say([B('大鐘就在前面了。')]); },
  events: {
    async clockHint(g) {},
    async boss(g) {
      const b = g.bossObj;
      if (!b || !b.alive || b.started) return;
      await g.cut(async () => {
        g.focus(b.x, b.z);
        await g.wait(0.8);
        await g.say([N('（大鐘前站著一個影子。它的身形，和艾妲婆婆一模一樣。）'),
          N('影子：「不要再往前了。」'),
          N('影子：「再一下就好。今晚還沒結束，大家都還在。」'),
          B('那是……婆婆的心願，變成了影子。'),
          B('滴答，我們得讓她放手。')]);
        g.focus(null);
      });
      b.start();
    },
  },
  onShadowPhase(g, n) {
    if (n === 2) g.say([N('影子：「為什麼要讓它結束？」'), B(`它躲進護盾裡了！把它射出來的指針逆轉回去（${keyFor(g, 'rewind')}），打碎護盾！`)]);
    if (n === 3) g.say([N('影子：「我只是……還沒準備好說再見。」'), B(`它要把時間整個停住！在它蓄力的時候用停擺（${keyFor(g, 'stop')}）打斷它！`)]);
  },
  onPulse(g) {},
  onBossDead(g) { g.save.flags.boss_shadow = true; g.writeSave(); this.ending(g); },
  async ending(g) {
    const L = this;
    const lv = g.level;
    const [hx, hz] = lv.toWorld(15, 4);
    g.state = 'cut';
    await g.cut(async () => {
      for (const e of g.enemies) if (e.alive) { e.alive = false; e.remove(); }
      g.enemies = [];
      g.shots.forEach((s) => s.remove()); g.shots = [];
      await g.wait(1.5);
      await g.say([N('（影子散成一片細細的光，飄回大鐘裡。）'), B('結束了……嗎？'), N('（大鐘的指針還是不動。）')]);
      g.focus(hx, hz);
      await g.walkTo(hx, hz + 2.2);
      g.player.face = Math.PI;
      await g.wait(0.5);
      await g.say([B('三顆齒輪都裝回去了，為什麼還是不走？'), B('鐘心……一共有四個位置。少了一顆。'),
        N('（滴答的胸口發出微微的光。）'),
        B('……滴答。'),
        B('婆婆說過，她把「最後一顆」放進了你的胸口。'),
        B('你的心，就是第四顆鐘心齒輪。')]);
      await g.wait(0.6);
      await g.say([B('……等等，如果把它放進去，你會——'), N('（滴答回頭看了啾一眼，點點頭。）'), B('……笨蛋。')]);
      // 放進齒輪
      g.player.cast(2);
      g.fx.poof(hx, 1.6, hz + 1, 0xffd27a);
      g.audio.sfx('relic');
      await g.wait(1.2);
      g.audio.sfx('bell');
      g.gfx.addShake(0.8);
      g.fx.ring(hx, 0.1, hz, 0xffd27a, 14, 1.6, 1);
      await g.say([N('（齒輪咬合了。大鐘發出一聲很深、很深的「噹」。）')]);
      // 時間恢復：煙火炸開
      g.focus(hx, hz - 6);
      g.audio.music('ending');
      g.audio.sfx('fireworks');
      for (const f of L.fws || []) f.userData.burst = 0.001;
      g.cutUpdate = (dt) => {
        for (const f of L.fws || []) if (f.userData.burst) {
          const u = (f.userData.burst += dt * 0.35);
          f.scale.setScalar(1 + u * 0.8);
          f.children.forEach((c) => { if (c.material) c.material.opacity = Math.max(0, 1 - u); });
          f.position.y = -u * 3;
        }
        if (Math.random() < dt * 3) {
          const x = g.player.x + (Math.random() - 0.5) * 50, z = g.player.z - 10 - Math.random() * 30, y = 12 + Math.random() * 12;
          const cols = [0xff4fa3, 0xffc94a, 0x7fe6ee, 0xb07aff, 0xff7a4a, 0xffffff];
          g.fx.burst(x, y, z, 40, { color: [cols[(Math.random() * cols.length) | 0], 0xffffff], speed: 9, lift: 0, life: 1.6, size: 2.2, g: 2.5, drag: 1.4 });
          g.audio.sfx('boom');
        }
      };
      await g.wait(2.5);
      await g.say([N('（煙火炸開了。整座城的人，同時抬起了頭。）')]);
      g.focus(g.player.x, g.player.z);
      // 滴答倒下
      g.player.state = 'dead';
      g.player.eyeMat.color.set(0x223040);
      await g.wait(1.2);
      await g.say([B('滴答？'), B('滴答！醒醒啊！')]);
      await g.hud.fade(true, 1500);
      await g.wait(1.0);
      await g.say([N('……'), N('（有腳步聲，很慢，一階一階走上來。）')]);
      // 艾妲上場
      const ada = new Citizen(g, { x: hx - 6, z: hz + 10, h: 0, ada: true, face: Math.PI });
      ada.group.traverse((o) => { if (o.material && o.material.transparent) { o.material = o.material.clone(); o.material.opacity = 1; o.material.transparent = false; o.material.emissive?.set(0x000000); } });
      g.props.push(ada);
      g.hud.fade(false, 1500);
      for (let i = 0; i < 160; i++) {
        const tx = g.player.x - 1.1, tz = g.player.z + 1.0;
        const dx = tx - ada.x, dz = tz - ada.z, d = Math.hypot(dx, dz);
        if (d < 0.1) break;
        ada.x += dx / d * Math.min(d, 1.6 / 60); ada.z += dz / d * Math.min(d, 1.6 / 60);
        ada.group.position.set(ada.x, 0, ada.z); ada.group.rotation.y = Math.atan2(dx, dz);
        await g.wait(1 / 60);
      }
      ada.group.rotation.y = Math.atan2(g.player.x - ada.x, g.player.z - ada.z);
      await g.say([A('……傻孩子。'), A('我做你，是想讓你替我看以後的煙火。'), A('不是讓你替我停下來。'),
        B('婆婆！滴答他……'), A('我知道。我都知道。'),
        N('（艾妲打開胸前的懷錶，把裡面那顆小小的齒輪取了出來。）'),
        N('（懷錶的指針，停了。）'),
        A('這顆陪了我一輩子。剩下的，就交給你了。')]);
      g.audio.sfx('wind');
      g.fx.poof(g.player.x, 1.2, g.player.z, 0xffd27a);
      await g.wait(1.4);
      g.player.state = 'idle'; g.player.body.rotation.z = 0;
      g.player.eyeMat.color.set(0x7fe6ee);
      g.audio.sfx('chirp');
      await g.say([A('這次，換我等你醒來。'), N('（滴答睜開了眼睛。）'),
        B('滴答！'), A('你看，煙火。'),
        N('（三個人一起抬起頭。）'),
        B('……婆婆，明年也要一起看喔。'),
        N('（艾妲笑了，沒有回答。）'),
        N('（她只是把滴答的手握得更緊了一點。）')]);
      await g.wait(2);
      await g.hud.fade(true, 2500);
    });
    g.showCredits();
  },
};
