// 第二章：水車運河
import { THEMES } from './themes.js';
import { keyFor, B, N } from '../story.js';
import { frozenFirework } from '../world.js';
const cit = (lines, o = {}) => ({ p: 'citizen', lines: lines.map((t) => ({ who: '', text: t })), ...o });
const tgt = (id) => ({ p: 'target', targets: [id], mode: 'timed', time: 14 });
export default {
  id: 'canal', chapter: '第二章', title: '水車運河', theme: THEMES.canal, seed: 31, music: 'canal',
  map: [
    '               EE                   ',
    '              #,,#                  ',
    '              #X,#                  ',
    '              #,X#                  ',
    '      ~~~~~~~~#X,#~~~~~~~~~~~~      ',
    '      ~~~~................~~~~      ',
    '      ~~~~................~~~~      ',
    '      ..~~.......B........~~..      ',
    '  ####.v~~.......R........~~u.####  ',
    '  ####..~~................~~..####  ',
    '  ####~~~~................~~~~####  ',
    '  ####~~~~................~~~~####  ',
    '  ####~~~~....??????......~~~~####  ',
    '  ####~~~~~~~~~..~~~~~~~~~~~~~####  ',
    '  #############JJ#################  ',
    '  ###~~~~~~~~......~~~~~~~~~~~~###  ',
    '  ###~~~~~~~~......~~~~~~~~~~~~###  ',
    '  ###~~~~~~~~......~~3~~~~~~~~~###  ',
    '  ###~~~~~~~~~~~~~~~~~~~~~~~~~~###  ',
    '  ###~~~~~~~~~~~~~...~~~~~~~~~~###  ',
    '  ###~~~~~~~~~~~~~w..~~~~~~~~~~###  ',
    '  ###~~~~~~2~~~~~~...~~~~~~~~~~###  ',
    '  ###~~~~~~~~~~~~~~~~~~~~~~~~~~###  ',
    '  ###~~~~~~~~~~~~~~~~~~~~~~~~~~###  ',
    '  ###~~~~~1~~~~P~~~~~~~~~~~~~~~###  ',
    '  ###~~~~~~~.......~~~~~~~~~~~~###  ',
    '  ###~~~~~~~.y.....~~~~~~~~~~~~###  ',
    '  ###~~~~~~~.......~~~~~~~~~~~~###  ',
    '  #############GG#################  ',
    '  ####......................#...##  ',
    '  ####......................#.W.##  ',
    '  ####..........K...............##  ',
    '  ####......b.......b.......#...##  ',
    '  ####~~~................~~~#...##  ',
    '  ####~~~.......b........~~~#...##  ',
    '  ####~~~.......F........~~~#...##  ',
    '  ####~~~................~~~#.m.##  ',
    '  ####....b...........b.....#...##  ',
    '  ####.L..................L.######  ',
    '  ####.......!!!!!!.........######  ',
    '  ####......................######  ',
    '  #############..#################  ',
    '  #############HH#################  ',
    '  ###...L..................L...###  ',
    '  ###....a............a........###  ',
    '  ###..........................###  ',
    '  ###.........Z................###  ',
    '  ##~~~~~~~~~~~DD~~~~~~~...~~~~~##  ',
    '  ##~~n~~~~~~~~DD~~~~~~~.t.~~~~~##  ',
    '  ##~~~~~~~~~~~DD~~~~~~~...~~~~~##  ',
    '  ###..........................###  ',
    '  ###..........a...............###  ',
    '  ###.....L..........a.....L...###  ',
    '  ###...W...........C..........###  ',
    '  ###...................x......###  ',
    '  ###.......c..................###  ',
    '  ###,,,,,,,,,,,,,,,,,,,,,,,,,,###  ',
    '  ###,,,,,,,,,,,,S,,,,,,,,oo,,,###  ',
    '  ###,,,,,,,,,,,,,,,,,,,,,,,,,,###  ',
    '  ###~~~~~~~~~~~~~~~~~~~~~~~~~~###  ',
    '  ################################  ',
  ],
  legend: {
    S: { p: 'spawn', id: 'start', face: Math.PI, floor: ',' },
    x: { p: 'bench', id: 'b3' }, y: { p: 'bench', id: 'b4' },
    W: { p: 'deco', kind: 'wheel', face: 0 }, L: { p: 'deco', kind: 'lamp' }, F: { p: 'deco', kind: 'fountain' },
    c: cit(['（船夫撐著篙，水花停在篙子旁邊，像一串玻璃珠。）'], { hat: true }),
    C: cit(['（賣魚的大叔正把一條魚拋給隔壁攤，魚停在半空。）', '啾：「……這畫面好好笑，可是我笑不出來。」']),
    a: { e: 'crawler' }, t: { e: 'turret' },
    n: { p: 'memory', id: 'm5' }, m: { p: 'memory', id: 'm6' }, w: { p: 'memory', id: 'm7' },
    Z: { p: 'target', targets: ['db1'] },
    D: { p: 'bridge', id: 'db1' },
    H: { p: 'gate', id: 'g_in', open: true }, G: { p: 'gate', id: 'g_out' },
    '!': { p: 'trigger', id: 'arena', type: 'arena', group: 'yard', lock: ['g_in'], open: ['g_out'] },
    b: { e: 'bat', group: 'yard' }, K: { e: 'armored', group: 'yard' },
    P: { p: 'plat', to: [0, -6], period: 8, floor: '~' },
    1: tgt('t1'), 2: tgt('t2'), 3: tgt('t3'),
    J: { p: 'gate', id: 'g_lock' },
    v: { p: 'target', targets: ['valveL'], mode: 'timed', time: 6 }, u: { p: 'target', targets: ['valveR'], mode: 'timed', time: 6 },
    B: { boss: 'crab', face: Math.PI },
    R: { p: 'relic', id: 'stop', hidden: true, label: '取下鐘心齒輪' },
    '?': { p: 'trigger', id: 'boss', type: 'event', ev: 'boss' },
    X: { p: 'vent', period: 1.4, floor: ',' },
    E: { p: 'trigger', id: 'exit', type: 'exit', to: 'tower', at: 'start', floor: ',' },
  },
  decorate(g) {
    g.addWorld(frozenFirework(36, 28, 20, 0x7fe6ee, 9, 11, { shells: 2 }));
    g.addWorld(frozenFirework(10, 26, 70, 0xffc94a, 7, 12));
    g.addWorld(frozenFirework(60, 30, 90, 0xff4fa3, 9, 13));
    g.addWorld(frozenFirework(20, 32, -10, 0xb07aff, 10, 14, { shells: 2 }));
  },
  onLoad(g) {
    if (!g.save.flags.canal_in) {
      g.save.flags.canal_in = true;
      g.cut(async () => {
        await g.wait(1.2);
        await g.say([B('水車都停了……平常這裡吵得要命呢。'), B('第二顆鐘心齒輪在運河上游，閘室那邊。'), B(`記得用齒輪回旋（${keyFor(g, 'gear')}），對岸的靶打得到。`)]);
      });
    }
    if (g.save.flags.boss_crab) { const r = g.props.find((p) => p.s.id === 'stop'); if (r && !r.taken) r.show(); }
    if (g.save.flags.c_lock) g.signal('g_lock', true);
  },
  events: {
    async boss(g) {
      const b = g.bossObj;
      if (!b || !b.alive || b.started) return;
      await g.cut(async () => {
        g.focus(b.x, b.z);
        await g.wait(0.6);
        g.audio.sfx('splashBig'); g.fx.splash(b.x, b.y, b.z); g.gfx.addShake(0.5);
        await g.say([N('（閘室中央的水面隆起，一隻背著鐵殼的巨蟹爬了上來。）'), B('河閘守衛！它負責看管水閘……現在連它都被鏽吃掉了。')]);
        g.focus(null);
      });
      b.start();
    },
    async crabHint(g) {
      g.say([B('打不動！它的殼太硬了。'), B('看兩邊的閥門！用齒輪把兩個都打開，讓水沖翻它！')]);
    },
  },
  onSignal(g, id, on) {
    const f = g.save.flags;
    if (id === 'db1' && !f.c_db) { f.c_db = true; g.save.flags['bridge_canal_db1'] = true; g.say([B('吊橋放下來了！')]); }
    if (id === 't1' || id === 't2' || id === 't3') {
      g.cState = g.cState || {};
      g.cState[id] = on;
      const n = ['t1', 't2', 't3'].filter((k) => g.cState[k]).length;
      if (n === 3 && !f.c_lock) { f.c_lock = true; g.signal('g_lock', true); g.say([B('三個靶都亮了！北邊的閘門開了！')]); }
      else if (on && n === 1 && !f.c_thint) { f.c_thint = true; g.say([B('靶的燈在閃……要在它熄掉之前，把三個靶都打亮！'), B('一個在南岸附近，一個要坐平台過去的路上打，最後一個在北岸。')]); }
    }
    if (id === 'valveL' || id === 'valveR') {
      g.cState = g.cState || {};
      g.cState[id] = on;
      if (g.cState.valveL && g.cState.valveR && g.bossObj?.alive) {
        g.bossObj.flip();
        for (const p of g.props) if (p.s.targets && (p.s.targets[0] === 'valveL' || p.s.targets[0] === 'valveR') && p.timer > 0) p.timer = 0.01;
        if (!f.c_flip) { f.c_flip = true; g.say([B('翻過去了！打它的肚子！')]); }
      }
    }
  },
  onClear(g, grp) {
    if (grp === 'yard') g.say([B('呼……那個盔甲大個子，真的要先用齒輪敲掉殼才打得動。')]);
  },
  update(g) {
    const f = g.save.flags;
    if (!f.c_armor && g.arena && g.enemies.some((e) => e.armor && e.aggro)) { f.c_armor = true; g.say([B('那個鏽甲衛穿著盔甲，鑰匙敲不動！'), B(`先用齒輪回旋（${keyFor(g, 'gear')}）把盔甲打掉！`)]); }
  },
  onBossDead(g) {
    g.save.flags.boss_crab = true;
    const r = g.props.find((p) => p.s.id === 'stop');
    g.cut(async () => { await g.wait(1); r.show(); g.focus(r.x, r.z); await g.say([B('第二顆！')]); g.focus(null); });
  },
  onRelic(g) {
    g.save.abilities.stop = true;
    g.save.flags.hearts = (g.save.flags.hearts || 0) + 1;
    g.player.en = g.player.enMax;
    g.writeSave();
    g.cut(async () => {
      g.audio.sfx('relic');
      await g.say([N('（齒輪裡又閃過一個畫面：那個駝背的身影把一顆齒輪交給河閘守衛。）'),
        N('「幫我看好它。」'),
        B('那是婆婆的聲音……？'),
        B('不可能。婆婆怎麼會自己把齒輪拔掉……'),
        B('……先別想了。這顆齒輪給了你新的力量！'),
        N(`獲得能力：停擺（${keyFor(g, 'stop')}）`),
        B('它會讓你身邊的東西停下來幾秒：敵人、子彈、機關都可以。會用掉發條能量，打敵人就能補回來。'),
        B('北邊的蒸氣孔噴得太快了，讓它們停下來再過去吧。')]);
      g.hud.toast('獲得能力', '停擺');
    });
  },
};
