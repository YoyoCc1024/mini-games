// 第一章：煙火市集
import { THEMES } from './themes.js';
import { keyFor, B, N } from '../story.js';
import { frozenFirework } from '../world.js';
const cit = (lines, o = {}) => ({ p: 'citizen', lines: lines.map((t) => ({ who: '', text: t })), ...o });
export default {
  id: 'market', chapter: '第一章', title: '煙火市集', theme: THEMES.market, seed: 21, music: 'market',
  titleCam: { x: 33, z: 58 },
  map: [
    '                                  ',
    '            ,,,EEE,,,             ',
    '            ,Z,,,,,,,             ',
    '            ,,,,,,,,,     ...     ',
    '                          .w.     ',
    '                          ...     ',
    '                                  ',
    '                Q                 ',
    '       .L................L.       ',
    '   ####....,,,,,,,,,,,,....####   ',
    '   ####....,,,,,,,,,,,,....####   ',
    '   ####....,,,,,B,,,,,,....####   ',
    '   ####....,,,,,R,,,,,,....####   ',
    '   ####....,,,,,,,,,,,,....####   ',
    '   ####.......??????.......####   ',
    '   ####....................####   ',
    '   ############JJJJ############   ',
    '   ##.p..###..........#----q-##   ',
    '   ##....###.c........#------##   ',
    '   ##....###........C.#---t--##   ',
    '   ##.u..###..........#-a----##   ',
    '   ##....###..........>------##   ',
    '   ##.U..###..........>------##   ',
    '   ##...........y.....#------##   ',
    '   ##....###..........#--a---##   ',
    '   ############GGGG############   ',
    '   ###..L................L..###   ',
    '   ###..........N...........###   ',
    '   ###....A...........A.....   ...',
    '   ###......................   ...',
    '   ###..........F...........P  .n.',
    '   ###...A..................   ...',
    '   ###..................A...   ...',
    '   ###........!!!!!!........###   ',
    '   ###......................###   ',
    '   ############HHHH############   ',
    '   #########..........#########   ',
    '   #########.......c..#-----###   ',
    '   ##......#....s.....#-----###   ',
    '   ##.m..o.#..........#-----###   ',
    '   ##...o..#..........#--t--###   ',
    '   ##..o..............#-----###   ',
    '   ##......#..........>-----###   ',
    '   #########..........>-----###   ',
    '   #########..L.......#-----###   ',
    '   #########..........#########   ',
    '   ##......L..........L......##   ',
    '   ##...T................T...##   ',
    '   ##.........a....a.........##   ',
    '   ##.,,,,..............h....##   ',
    '   ##.,,,,..c.............oo.##   ',
    '   ##.,,,,..........C........##   ',
    '   ##.....k............x.....##   ',
    '   ##..T........S.........T..##   ',
    '   ##........j...............##   ',
    '   ############################   ',
    '   ############################   ',
  ],
  legend: {
    S: { p: 'spawn', id: 'start', face: Math.PI },
    x: { p: 'bench', id: 'b1' }, y: { p: 'bench', id: 'b2' },
    a: { e: 'crawler' }, s: { e: 'soldier' }, t: { e: 'turret', floor: '-' },
    A: { e: 'crawler', group: 'plaza' }, N: { e: 'soldier', group: 'plaza' },
    T: { p: 'deco', kind: 'stall' }, L: { p: 'deco', kind: 'lamp' }, F: { p: 'deco', kind: 'fountain' },
    c: cit(['（糖葫蘆小販張著嘴在吆喝，聲音停在半空。）'], { holds: 'firework', hat: true }),
    C: cit(['（小女孩舉著紙風車，風車只轉到一半。）', '啾：「她每年都第一個衝到舞台前面。」'], { kid: true, armUp: true }),
    h: cit(['（老爺爺抬頭看著天空，臉上的笑紋停在最深的時候。）'], { hat: true }),
    k: cit(['（兩個人牽著手，其中一個正要開口說什麼。）'], { holds: 'lantern' }),
    j: cit(['（賣面具的阿姨把一個狐狸面具遞到半路。）']),
    m: { p: 'memory', id: 'm2' }, n: { p: 'memory', id: 'm3' }, w: { p: 'memory', id: 'm4' },
    P: { p: 'plat', to: [2, 0], period: 5, floor: ' ' },
    Q: { p: 'plat', id: 'pexit', to: [0, -3], period: 4.5, running: false, floor: ' ' },
    Z: { p: 'target', targets: ['pexit'], floor: ',' },
    E: { p: 'trigger', id: 'exit', type: 'exit', to: 'canal', at: 'start', floor: ',' },
    H: { p: 'gate', id: 'g_in', open: true },
    G: { p: 'gate', id: 'g_out' },
    '!': { p: 'trigger', id: 'arena', type: 'arena', group: 'plaza', lock: ['g_in'], open: ['g_out'] },
    J: { p: 'gate', id: 'g_stage' },
    p: { p: 'switch', targets: ['swA'] }, q: { p: 'switch', targets: ['swB'], floor: '-' },
    u: { p: 'pendulum', axis: 0, period: 2.6 }, U: { p: 'pendulum', axis: 0, period: 2.6, phase: 1.3 },
    B: { boss: 'lion', floor: ',', face: Math.PI },
    R: { p: 'relic', id: 'gear', hidden: true, label: '取下鐘心齒輪', floor: ',' },
    '?': { p: 'trigger', id: 'boss', type: 'event', ev: 'boss' },
  },
  decorate(g) {
    g.addWorld(frozenFirework(34, 26, 10, 0xff4fa3, 9, 1, { shells: 2 }));
    g.addWorld(frozenFirework(14, 30, 40, 0xffc94a, 8, 2));
    g.addWorld(frozenFirework(56, 24, 60, 0x7fe6ee, 7, 3));
    g.addWorld(frozenFirework(10, 28, 90, 0xff7a4a, 8, 4, { shells: 2 }));
    g.addWorld(frozenFirework(60, 30, 100, 0xb07aff, 9, 5));
  },
  onLoad(g) {
    if (!g.save.flags.market_in) {
      g.save.flags.market_in = true;
      g.cut(async () => {
        await g.wait(1.2);
        await g.say([B('哇……整條街的人都停在最熱鬧的那一秒。'), B('大鐘的鐘心齒輪被拔走了，我感覺得到其中一顆就在這裡，舞台那個方向。'), B('一路往北走吧。')]);
      });
    }
    if (g.save.flags.boss_lion) { const r = g.props.find((p) => p.s.id === 'gear'); if (r && !r.taken) r.show(); }
  },
  events: {
    async boss(g) {
      const b = g.bossObj;
      if (!b || !b.alive || b.started) return;
      g.signal('g_stage', false, false);
      await g.cut(async () => {
        g.focus(b.x, b.z);
        await g.wait(0.8);
        g.audio.sfx('roar'); g.gfx.addShake(0.5);
        await g.say([N('（舞台中央的舞獅慢慢抬起頭，眼睛裡亮起橘色的鏽光。）'), B('那是婆婆年輕時做的守衛舞獅！它被時鏽附身了！'), B('小心它衝過來。讓它撞牆，撞暈了就是機會！')]);
        g.focus(null);
      });
      b.start();
    },
  },
  onSignal(g, id) {
    const f = g.save.flags;
    if (id === 'swA') f.mk_swA = true;
    if (id === 'swB') f.mk_swB = true;
    if ((id === 'swA' || id === 'swB')) {
      if (f.mk_swA && f.mk_swB) { g.signal('g_stage', true); g.say([B('兩個都開了！舞台的門打開了。'), B('我聞到齒輪的味道……還有很重的鏽味。先到工作台準備一下吧。')]); }
      else g.say([B('打開一個了！另一邊還有一個開關。')]);
    }
    if (id === 'pexit' && !f.mk_plat) { f.mk_plat = true; g.say([B('平台動起來了！從那裡可以到對面。')]); }
  },
  onClear(g, grp) {
    if (grp === 'plaza') g.say([B('全打倒了！北邊的柵門開了。')]);
  },
  update(g) {
    const f = g.save.flags;
    if (!f.mk_court && g.player.z < 25 * 2 && g.player.z > 16 * 2) {
      f.mk_court = true;
      g.say([B('舞台的大門要兩個開關一起開。'), B('一個在西邊的擺錘走廊，一個在東邊的高台上。擺錘很重，看準了再過去。')]);
    }
    if (!f.mk_arena_hint && g.arena) { f.mk_arena_hint = true; g.say([B('它們把廣場圍起來了！擺錘兵正面有盾，繞到它背後打！')]); }
  },
  onBossDead(g, b) {
    g.save.flags.boss_lion = true;
    g.signal('g_stage', true);
    const r = g.props.find((p) => p.s.id === 'gear');
    g.cut(async () => {
      await g.wait(1.0);
      r.show();
      g.focus(r.x, r.z);
      await g.say([B('它把鐘心齒輪吐出來了！快拿！')]);
      g.focus(null);
    });
  },
  onRelic(g, s) {
    g.save.abilities.gear = true;
    g.save.flags.hearts = (g.save.flags.hearts || 0) + 1;
    g.writeSave();
    g.cut(async () => {
      g.audio.sfx('relic');
      await g.say([N('（鐘心齒輪在手裡發燙。一個畫面閃過：深夜的鐘樓，一個駝背的身影慢慢往上爬。）'),
        B('……那是誰？'),
        B('鐘心齒輪把一點力量分給你了！'),
        N(`獲得能力：齒輪回旋（${keyFor(g, 'gear')}）`),
        B('丟出去的齒輪會自己飛回來。它可以打遠處的機關，也能幫你把撿不到的東西勾回來。'),
        B('對面島上有個靶，用齒輪打打看！')]);
      g.hud.toast('獲得能力', '齒輪回旋');
    });
  },
};
