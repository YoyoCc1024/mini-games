// 序章：鐘匠工坊
import { THEMES } from './themes.js';
import { keyFor, B, N } from '../story.js';
export default {
  id: 'workshop', chapter: '序章', title: '鐘匠工坊', theme: THEMES.workshop, seed: 11, music: 'workshop',
  titleCam: { x: 16, z: 34 },
  map: [
    '######################',
    '#######,,,,,,,########',
    '#######,,,,E,,########',
    '#######,,,,,,,########',
    '#######,,m,,,,########',
    '##########G###########',
    '####..T..........#####',
    '####..k......o...#####',
    '####......a......#####',
    '####.o.......a...#####',
    '####.....!!!.....#####',
    '#########.############',
    '#######......a.#######',
    '#######..r.....#######',
    '#########.############',
    '###...............####',
    '###.d..Y..........####',
    '###............w..####',
    '###.....S.....c...####',
    '###.h.........x...####',
    '###...........q...####',
    '######################',
  ],
  legend: {
    S: { p: 'spawn', id: 'start', face: Math.PI },
    E: { p: 'trigger', id: 'exit', type: 'exit', to: 'market', at: 'start', floor: ',' },
    G: { p: 'gate', id: 'g1' },
    k: { p: 'switch', targets: ['g1'] },
    m: { p: 'memory', id: 'm1', floor: ',' },
    a: { e: 'crawler', group: 'store' },
    '!': { p: 'trigger', id: 'store', type: 'event', ev: 'store' },
    r: { p: 'trigger', id: 'hall', type: 'event', ev: 'hall' },
    Y: { p: 'citizen', id: 'ada', ada: true, face: 0.5 },
    d: { p: 'deco', kind: 'desk' },
    w: { p: 'deco', kind: 'shelf', face: Math.PI },
    c: { p: 'deco', kind: 'cage' },
    h: { p: 'deco', kind: 'rack' },
    q: { p: 'deco', kind: 'crates' },
    T: { p: 'deco', kind: 'crates' },
    x: { p: 'bench', id: 'b0' },
  },
  onLoad(g) {
    if (!g.save.flags.intro) g.cut(async () => {
      const p = g.player;
      p.state = 'dead'; p.body.rotation.z = 1.4;
      await g.hud.fade(true, 10);
      await g.wait(0.3);
      g.hud.fade(false, 1800);
      await g.say([N('……滴答。'), N('……滴答，滴答。')]);
      p.state = 'idle';
      g.save.flags.bird = true; g.bird.snap();
      g.audio.sfx('chirp');
      await g.wait(0.4);
      await g.say([B('醒了醒了！滴答，你終於醒了！'), B('……不對，應該說你終於「動」了。'), B('你聽，外面一點聲音都沒有。整座城都停住了，只剩你跟我還會動。'), B(`先走走看吧。（${keyFor(g, 'move')} 移動）`)]);
      g.save.flags.intro = true;
    });
  },
  events: {
    async ada(g) {
      await g.cut(async () => {
        await g.say([B('婆婆停在點煙火的那一刻。你看，火柴就差一點點碰到引信。'),
          B('她裝好你最後一顆齒輪，說「今晚一起去看煙火」，然後就……'),
          B('……不行，我們得讓時間重新走起來。城中央的大鐘一定出事了。'),
          B('門在北邊。走吧，滴答。')]);
      });
      g.save.flags.adaTalk = true;
    },
    async hall(g) {
      await g.say([B('小心！那是「時鏽」，時間停太久就會長出這種東西。'), B(`用你的鑰匙敲它！（${keyFor(g, 'attack')}）`), B('連按可以打出三段連擊，最後一下最重。')]);
    },
    async store(g) {
      g.wakeGroup('store');
      await g.say([B('這裡好多隻！'), B(`牠們撲過來之前會發出橘光。看到橘光就閃開！（${keyFor(g, 'dodge')}）`), B('閃避的那一瞬間，什麼都打不到你。')]);
    },
  },
  onClear(g, grp) {
    if (grp === 'store') g.say([B('好耶！牆邊那個開關，敲一下說不定能打開柵門。')]);
  },
  onSignal(g, id) {
    if (id === 'g1' && !g.save.flags.ws_gate) { g.save.flags.ws_gate = true; g.say([B('門開了！外面就是市集。')]); }
  },
};
