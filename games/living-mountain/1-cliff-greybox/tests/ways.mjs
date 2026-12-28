// 整面牆幾種爬法比時間和滑幾次：node tests/ways.mjs 版本資料夾 HOLD 6,8,12 1,2,3,4 hold,ignore,drop,smart（全程抓緊、照樣一直爬、只在往下掉時抓緊、重和掉時抓緊）
const root = process.argv[2], name = process.argv[3], hzs = process.argv[4].split(',').map(Number), seeds = process.argv[5].split(',').map(Number), modes = (process.argv[6] || 'hold,ignore,read').split(',');
const R = await import(root + '/js/routes.js'), { Sim } = await import(root + '/js/sim.js'), { Bot } = await import(root + '/js/bot.js'), { buildWall } = await import(root + '/js/wall.js');
const wall = buildWall();
for (const mode of modes) {
  const T = [], F = [], SL = [], LOW = [], HT = [], HG = [], HS = []; let ok = 0, n = 0; const spot = {};
  for (const hz of hzs) for (const seed of seeds) {
    let path = R[name]; if (mode === 'read') path = path.map(q => q.x !== undefined && q.y !== undefined && !q.walk && !q.hop && !q.leap && !q.float ? { ...q, ride: 1 } : q);
    const s = new Sim(wall, seed), b = new Bot(s, path, { live: true }), every = Math.round(120 / hz); let I = { ...b.inp }, k = seed, gs = true, gt = -9, falls = 0, slides = 0, low = 100, ht = 0, hy = null, hg = 0, hs = 0, st0 = 0, was = false; n++; if (mode === 'none') s.mt.schedule = () => {};
    while (s.t < 600 && !s.done) {
      const hv = s.mt.ev && s.mt.ev.type === 'heave'; if (mode === 'ignore') b.o.still = hv ? false : undefined; if (mode === 'drop' || mode === 'smart') { const M = s.mt, want = !hv ? true : mode === 'drop' ? !(M.phase === 'drop' || M.phase === 'catch' || (M.phase === 'top' && M.back > .5)) : !(M.phase === 'drop' || M.phase === 'catch' || (M.phase === 'top' && M.back > .5) || (M.phase === 'lift' && M.w > .5)); if (want !== gs) { gs = want; gt = s.t; } const go = s.t - gt > .2 ? want : !want; b.o.still = hv ? (go ? false : undefined) : undefined; }
      if (hv && !was) { hy = s.me.y; } if (!hv && was && hy !== null) { hg += s.me.y - hy; hy = null; } was = hv; if (hv) ht += 1 / 120;
      if (k++ % every === 0) { const q = b.tick(); I = { ...q, mx: Math.abs(q.mx) > .35 ? Math.sign(q.mx) : 0, my: Math.abs(q.my) > .35 ? Math.sign(q.my) : 0 }; }
      const y = s.me.y; s.step(I); if (s.me.mode === 'climb') low = Math.min(low, s.me.stam);
      for (const e of s.events) { if (e.type === 'slip' || e.type === 'swept') { falls++; const id = `${e.cause || 'swept'} x${s.me.x.toFixed(0)} y${y.toFixed(0)} ${s.mt.ev ? s.mt.ev.type : '-'}`; spot[id] = (spot[id] || 0) + 1; } if (e.type === 'slide') slides++; }
      s.events.length = 0; }
    if (s.done) { ok++; T.push(s.t); } F.push(falls); SL.push(slides); LOW.push(low); HT.push(ht); HG.push(hg);
  }
  const av = a => a.length ? (a.reduce((p, q) => p + q, 0) / a.length) : NaN;
  console.log(root.split('/').pop().padEnd(12), name.padEnd(6), { hold: '抓緊等　　', ignore: '照樣一直爬', read: '看手爬　　', none: '沒有任何山動', drop: '只在往下掉時抓緊', smart: '重和掉時抓緊' }[mode], `到頂 ${ok}/${n}`, `平均 ${av(T).toFixed(0)} 秒 (${Math.min(...T).toFixed(0)}–${Math.max(...T).toFixed(0)})`, `沒抓住 ${av(F).toFixed(2)}`, `滑 ${av(SL).toFixed(2)}`, `最低體力 ${av(LOW).toFixed(0)}`, `大震動共 ${av(HT).toFixed(0)} 秒、爬升 ${av(HG).toFixed(1)} 公尺`, JSON.stringify(Object.entries(spot).sort((a, b) => b[1] - a[1]).slice(0, 5)));
}
