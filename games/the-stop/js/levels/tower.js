// 第三章：齒輪鐘樓
import { THEMES } from './themes.js';
import { keyFor, B, N } from '../story.js';
import { frozenFirework } from '../world.js';
export default {
  id: 'tower', chapter: '第三章', title: '齒輪鐘樓', theme: THEMES.tower, seed: 41, music: 'tower',
  map: [
    '                EEE                 ',
    '                DDD                 ',
    '                DDD                 ',
    '      ++++++++++++++++++++++++      ',
    '      ++L++++++++++++++++++L++      ',
    '      +++++++++++B++++++++++++      ',
    '      +++++++++++R++++++++++++      ',
    '      ++++++++++++++++++++++++      ',
    '      ++++++++++++++++++++++++      ',
    '      ++++++++++++++++++++++++      ',
    '      ++++++++++++++++++++++++      ',
    '      ++++++++????????++++++++      ',
    '      ++++++++++++++++++++++++      ',
    '  ###############JJJ##############  ',
    '  ####+++++#+++++++++++++++++++###  ',
    '  ####+++++#++++++++T+++++k++++###  ',
    '  ####++w++#+++++++++++++++++++###  ',
    '  ####+V+V+++++++++++++++++++++###  ',
    '  ####++++++++++++++++++++++a++###  ',
    '  ####+++++#++++a++++++++++++++###  ',
    '  ####+++++#++++++++++++y++++++###  ',
    '  ####+++++#+++++++++++++++++++###  ',
    '  ######                       ###  ',
    '  ######                       ###  ',
    '  ######                       ###  ',
    '  ######                P      ###  ',
    '  ######=======================###  ',
    '  ######============!!!========###  ',
    '  ######==n=======c============###  ',
    '  ######====     ==============###  ',
    '  ######====     =====A========###  ',
    '  ######====  G  ==============###  ',
    '  ######=L==     ============L=###  ',
    '  ######====     ========c=====###  ',
    '  ######============c==========###  ',
    '  ######==X==X=================###  ',
    '  #########################====###  ',
    '  #########################^^^####  ',
    '  ##                       ---  ##  ',
    '  ##                       -U-  ##  ',
    '  ##                       ---  ##  ',
    '  ##                       -u-  ##  ',
    '  ##                       ---  ##  ',
    '  ##                       ---  ##  ',
    '  ## ------     -----     ----- ##  ',
    '  ## ------     -----     --b-- ##  ',
    '  ## ------  Z  --m--  Y  ----- ##  ',
    '  ## ------     -----     ----- ##  ',
    '  ## ------     -----     ---b- ##  ',
    '  ## ------     -----     ----- ##  ',
    '  #####---########################  ',
    '  ####.^^^................Lt..####  ',
    '  ####........................####  ',
    '  ####......s.........s.......####  ',
    '  ####........................####  ',
    '  ####..r..................r..####  ',
    '  ####...................x....####  ',
    '  ####,,,,,,,,,,,,,,,,,,,,,,,,####  ',
    '  ####,,,,,,,,,,,S,,,,,,,,,,,,####  ',
    '  ####,,,,,,,,,,,,,,,,,,,,,,,,####  ',
    '  ################################  ',
    '  ################################  ',
  ],
  legend: {
    S: { p: 'spawn', id: 'start', face: Math.PI, floor: ',' },
    x: { p: 'bench', id: 'b5' }, y: { p: 'bench', id: 'b6', floor: '+' },
    s: { e: 'soldier' }, t: { e: 'turret' }, T: { e: 'turret', floor: '+' }, a: { e: 'crawler', floor: '+' },
    L: { p: 'deco', kind: 'lamp' }, r: { p: 'deco', kind: 'rack' },
    K: { p: 'deco', kind: 'bigclock', solid: false },
    Z: { p: 'spinner', len: 5, speed: 0.55, floor: '-' }, Y: { p: 'spinner', len: 5, speed: -0.7, ang: 1.2, floor: '-' },
    m: { p: 'memory', id: 'm8', floor: '-' }, n: { p: 'memory', id: 'm9', floor: '=' }, w: { p: 'memory', id: 'm10', floor: '+' },
    b: { e: 'bat', floor: '-' },
    u: { p: 'pendulum', axis: 0, period: 2.2, floor: '-' }, U: { p: 'pendulum', axis: 0, period: 2.2, phase: 1.1, floor: '-' },
    G: { p: 'deco', kind: 'biggear', size: 3.6, speed: 0.15, floor: '=' },
    X: { p: 'vent', period: 2.6, floor: '=' }, V: { p: 'vent', period: 1.1, floor: '+' },
    A: { e: 'armored', group: 'gears', floor: '=' }, c: { e: 'bat', group: 'gears', floor: '=' },
    '!': { p: 'trigger', id: 'gears', type: 'arena', group: 'gears', floor: '=' },
    P: { p: 'plat', to: [0, -3], period: 6, floor: '=' },
    k: { p: 'switch', targets: ['g_top'], floor: '+' },
    J: { p: 'gate', id: 'g_top', floor: '+' },
    B: { boss: 'knight', face: Math.PI, floor: '+' },
    R: { p: 'relic', id: 'rewind', hidden: true, label: '取下鐘心齒輪', floor: '+' },
    '?': { p: 'trigger', id: 'boss', type: 'event', ev: 'boss', floor: '+' },
    D: { p: 'bridge', id: 'top', floor: '+' },
    E: { p: 'trigger', id: 'exit', type: 'exit', to: 'heart', at: 'start', floor: '+' },
  },
  decorate(g) {
    g.addWorld(frozenFirework(36, 32, 30, 0xffc94a, 10, 21, { shells: 2 }));
    g.addWorld(frozenFirework(4, 30, 70, 0xff4fa3, 8, 22));
    g.addWorld(frozenFirework(66, 34, 80, 0x7fe6ee, 9, 23));
    g.addWorld(frozenFirework(30, 36, -14, 0xffffff, 12, 24, { shells: 2, color2: 0xffd27a }));
  },
  onLoad(g) {
    if (!g.save.flags.tower_in) {
      g.save.flags.tower_in = true;
      g.cut(async () => {
        await g.wait(1.2);
        await g.say([B('這是大鐘樓……城裡最高的地方。'), B('第三顆鐘心齒輪在塔頂。往上爬吧。'), B('上面的機關轉得很快，用停擺讓它們停在對的時候。')]);
      });
    }
    if (g.save.flags.boss_knight) { const r = g.props.find((p) => p.s.id === 'rewind'); if (r && !r.taken) r.show(); }
  },
  events: {
    async boss(g) {
      const b = g.bossObj;
      if (!b || !b.alive || b.started) return;
      g.signal('g_top', false, false);
      await g.cut(async () => {
        g.focus(b.x, b.z);
        await g.wait(0.6);
        g.audio.sfx('tock');
        await g.say([N('（塔頂中央站著一個鐘面頭的騎士。它的擺錘長槍一左一右，正好合著鐘擺的節奏。）'), B('擺鐘騎士……婆婆最驕傲的守衛。'), B('它的節奏很準，硬打效果不好。趁它要出招的時候用停擺打亂它！')]);
        g.focus(null);
      });
      b.start();
    },
  },
  onSignal(g, id) {
    if (id === 'g_top' && !g.save.flags.t_gate) { g.save.flags.t_gate = true; g.say([B('通往塔頂的門開了。先在工作台休息一下吧。')]); }
  },
  update(g) {
    const f = g.save.flags, p = g.player;
    const [c, r] = g.level.toTile(p.x, p.z);
    if (!f.t_spin && r <= 49 && r >= 44 && c <= 10) { f.t_spin = true; g.say([B('轉樑一直在轉……等它對齊的時候用停擺讓它停下來！'), B(`停擺會用掉能量（${keyFor(g, 'stop')}）。能量不夠就去打敵人補。`)]); }
    if (!f.t_vent && r <= 18 && r >= 15 && c >= 10 && c <= 12) { f.t_vent = true; g.say([B('那兩個蒸氣孔噴得好快……後面好像藏著東西。')]); }
  },
  onBossDead(g) {
    g.save.flags.boss_knight = true;
    g.signal('g_top', true);
    const r = g.props.find((p) => p.s.id === 'rewind');
    g.cut(async () => { await g.wait(1); r.show(); g.focus(r.x, r.z); await g.say([B('第三顆……最後一顆了。')]); g.focus(null); });
  },
  onRelic(g) {
    g.save.abilities.rewind = true;
    g.save.flags.hearts = (g.save.flags.hearts || 0) + 1;
    g.player.en = g.player.enMax;
    g.writeSave();
    g.cut(async () => {
      g.audio.sfx('relic');
      await g.say([N('（最後一個畫面：艾妲坐在這座塔頂，看著還沒炸開的煙火。）'),
        N('「再一下就好。讓我再看一次大家抬頭的樣子。」'),
        B('……原來是婆婆自己讓時間停下來的。'),
        B('她不是壞人。她只是……捨不得。'),
        B('……可是這樣下去，煙火永遠不會炸開，大家也永遠等不到明天。'),
        N(`獲得能力：逆轉（${keyFor(g, 'rewind')}）`),
        B('逆轉能讓東西回到剛才的樣子：斷掉的橋、倒下的柱子，還有朝你飛來的子彈，都能倒回去。'),
        B('北邊的橋斷了。對著它用逆轉，我們去大鐘的心臟。')]);
      g.hud.toast('獲得能力', '逆轉');
    });
  },
};
