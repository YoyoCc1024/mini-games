// Multiplayer over the artifact room: lobby, host-authoritative sim with full snapshots (~10 Hz), guests send input.
// Guests own their car's lateral position (instant steering feel); the host owns everything else.
import { createWorld, snapshot, restore } from '../sim/index.js';
import { roadAt, bounds } from '../sim/road.js';
import { CARDS } from '../sim/cards.js';
import { SKILLS } from '../sim/skills.js';
import { G as GG, newRun } from './main.js';

const CSS = `
#lobby{gap:12px}
#lobby .code{font-size:42px;font-weight:900;letter-spacing:.25em;color:#7ee8ff;text-shadow:0 0 14px #00c8ff;font-variant-numeric:tabular-nums}
#lobby input{font:inherit;font-size:22px;font-weight:900;letter-spacing:.3em;text-align:center;width:180px;padding:10px;border-radius:12px;border:1px solid rgba(255,255,255,.3);background:rgba(0,0,0,.4);color:#fff;text-transform:uppercase;pointer-events:auto;user-select:text;-webkit-user-select:text}
#lobby ul{list-style:none;min-width:260px;display:flex;flex-direction:column;gap:6px}
#lobby li{display:flex;align-items:center;gap:10px;background:rgba(255,255,255,.06);border-radius:10px;padding:8px 12px;font-size:15px}
#lobby li .dot{width:12px;height:12px;border-radius:50%}#lobby li .nm{flex:1;text-align:left}#lobby li .st{font-size:12px;opacity:.7}#lobby li .st.ok{color:#5affb0;opacity:1}
#lobby .msg{font-size:13px;opacity:.8;max-width:300px;min-height:18px}
#lobby .row{display:flex;gap:10px}
#lobby .go{width:auto;padding:13px 24px;font-size:17px}
`;
const COLS = ['#ff2bd6', '#00e5ff', '#ffd23f', '#5affb0'];
const NAMES = ['夜行者', '雨刃', '霓虹狐', '幽靈', '閃電', '黑貓'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let roomP = null;
function getRoom() { if (!roomP) { try { roomP = (window.claude && typeof window.claude.use === 'function') ? Promise.resolve(window.claude.use('room')).catch(() => null) : Promise.resolve(null); } catch (e) { roomP = Promise.resolve(null); } } return roomP; }

const NET = {
  nr: null, code: '', me: null, j: 0, ready: false, offs: [], name: NAMES[(Math.random() * NAMES.length) | 0] + ((Math.random() * 90 + 10) | 0),
  isHost: false, ro: null, seed: 0, inputs: {}, seenAct: {}, lastSend: 0, evLog: [], evSeq: 0, lastSq: 0, evQ: [], myAct: null, actId: 0, pendingOne: [], lastIn: 0,
  peers() { if (!this.nr) return []; return [...this.nr.peers()].filter(p => p && p.presence && typeof p.presence.j === 'number').sort((a, b) => a.presence.j - b.presence.j || (a.peer < b.peer ? -1 : 1)); },
  hostPeer() { const ps = this.peers(); if (this.ro && GG.mode === 'run' && GG.world && GG.world.phase !== 'end') { const r = ps.find(p => !p.presence.away && this.ro.some(x => x[0] === p.peer)) || ps.find(p => this.ro.some(x => x[0] === p.peer)); return r ? r.peer : null; } return ps.length ? ps[0].peer : this.me; },
  // ---- host side ----
  actionOf(pid) { // called by main for remote players
    if (!this.isHost) { const p = GG.world.players.find(q => q.pid === pid); return { pid, steer: p && p.lastAction ? p.lastAction.steer || 0 : 0 }; }
    const inp = this.inputs[pid]; if (!inp) return { pid, steer: 0 };
    const a = { pid, steer: performance.now() - (inp.t || 0) > 500 ? 0 : inp.steer }; const one = inp.one.shift(); if (one) Object.assign(a, one);
    const p = GG.world.players.find(q => q.pid === pid); if (p && Number.isFinite(inp.x) && !p.air) { const [lo, hi] = bounds(p.d, p.branch); p.x += (clamp(inp.x, lo, hi) - p.x) * 0.35; }
    return a;
  },
  afterStep(w) { for (const e of w.events) { this.evLog.push([++this.evSeq, w.t, e]); } },
  tick(w) { // host broadcast ~10 Hz, full state + last 1.5 s of events
    const now = performance.now(); if (now - this.lastSend < 100) return; this.lastSend = now;
    this.evLog = this.evLog.filter(x => w.t - x[1] < 1.5);
    // drop players whose peer left
    const live = new Set(this.peers().map(p => p.peer));
    const gone = this.gone || (this.gone = {});
    for (const p of w.players) { if (p.pid === this.me) continue;
      if (live.has(p.pid)) { delete gone[p.pid]; if (p.left) { p.left = false; p.busted = false; } continue; }
      if (p.busted || p.finished) continue; gone[p.pid] = gone[p.pid] || now; if (now - gone[p.pid] > 4000) { p.busted = true; p.left = true; } }
    this.nr.emit('st', { v: 1, s: this.seed, ph: w.phase === 'end' ? 'end' : 'play', ro: this.ro, sn: snapshot(w), ev: this.evLog.slice(-60).map(x => [x[0], x[2]]) }).catch(() => {});
  },
  // ---- guest side ----
  sendInput(a) {
    if (a.play || a.burn != null || a.horn || a.pick != null || a.skill || a.setSkill) { const o = { id: ++this.actId }; if (a.play) o.play = a.play; if (a.burn != null) o.burn = a.burn; if (a.horn) o.horn = true; if (a.pick != null) o.pick = a.pick; if (a.skill) o.skill = true; if (a.setSkill) o.setSkill = a.setSkill; this.pendingOne.push({ o, n: 4 }); }
    const now = performance.now(); if (now - this.lastIn < 60 && !this.pendingOne.some(x => x.n === 4)) return; this.lastIn = now;
    const me = GG.world.players.find(p => p.pid === this.me);
    this.nr.emit('in', { s: this.seed, steer: clamp(+a.steer || 0, -1, 1), x: me ? +me.x.toFixed(2) : null, one: this.pendingOne.map(x => x.o) }).catch(() => {});
    this.pendingOne.forEach(x => x.n--); this.pendingOne = this.pendingOne.filter(x => x.n > 0);
  },
  takeEvents() { const q = this.evQ; this.evQ = []; return q; },
};
function onIn(msg) {
  if (!NET.isHost || !msg || msg.sameTab) return; const d = msg.data; if (!d || typeof d !== 'object' || d.s !== NET.seed) return;
  const pid = msg.peer; if (!NET.ro || !NET.ro.some(r => r[0] === pid)) return;
  const inp = NET.inputs[pid] || (NET.inputs[pid] = { steer: 0, one: [], x: NaN }); inp.steer = clamp(+d.steer || 0, -1, 1); inp.t = performance.now(); inp.x = Number.isFinite(+d.x) ? +d.x : NaN;
  const seen = NET.seenAct[pid] || (NET.seenAct[pid] = 0);
  if (Array.isArray(d.one)) for (const o of d.one.slice(0, 6)) { if (!o || !(+o.id > seen)) continue; NET.seenAct[pid] = Math.max(NET.seenAct[pid], +o.id);
    const a = {}; if (o.play && Number.isInteger(o.play.slot)) a.play = { slot: clamp(o.play.slot, 0, 2), tx: Number.isFinite(+o.play.tx) ? +o.play.tx : null }; if (Number.isInteger(o.burn)) a.burn = clamp(o.burn, 0, 2); if (o.horn) a.horn = true; if (Number.isInteger(o.pick)) a.pick = clamp(o.pick, 0, 2); if (o.skill === true) a.skill = true; if (typeof o.setSkill === 'string' && SKILLS[o.setSkill]) a.setSkill = o.setSkill; inp.one.push(a); }
}
function onSt(msg) {
  if (!msg || msg.sameTab) return; const d = msg.data; if (!d || typeof d !== 'object' || !Array.isArray(d.ro) || !d.sn) return;
  if (msg.peer !== NET.hostPeer()) return;
  const meIdx = d.ro.findIndex(r => Array.isArray(r) && r[0] === NET.me);
  if (meIdx < 0) { if (UI.screen === 'lobby' && d.ph === 'play') UI.msg('房裡有一局正在進行，等這局結束再一起玩。'); return; }
  if (d.s !== NET.seed || GG.mode !== 'run') { if (d.ph !== 'play' || !(UI.screen === 'lobby' || UI.screen === 'res')) return; NET.seed = d.s; NET.ro = d.ro.slice(0, 4).map(r => [String(r[0]), String(r[1] || '車手').slice(0, 10)]); NET.isHost = false; startLocal(); NET.lastSq = 0; }
  // replace world, keep my own lateral position (guest-owned)
  let w; try { w = restore(d.sn); } catch (e) { return; }
  if (!w || !Array.isArray(w.players)) return;
  const ok = (id) => typeof id === 'string' && Object.prototype.hasOwnProperty.call(CARDS, id);
  for (const p of w.players) for (const k of ['hand', 'deck', 'discard']) p[k] = Array.isArray(p[k]) ? p[k].filter(ok).slice(0, k === 'hand' ? 3 : 40) : [];
  if (w.draft && typeof w.draft === 'object') for (const k of Object.keys(w.draft)) w.draft[k] = Array.isArray(w.draft[k]) ? w.draft[k].filter(ok).slice(0, 3) : [];
  const old = GG.world && GG.world.players.find(p => p.pid === NET.me), nw = w.players.find(p => p.pid === NET.me);
  if (old && nw && !nw.air && !old.air && Math.abs(old.d - nw.d) < 20) { nw.x = old.x; nw.steerV = old.steerV; }
  GG.world = w;
  if (Array.isArray(d.ev)) for (const [sq, e] of d.ev) if (sq > NET.lastSq) { NET.lastSq = sq; if (e && typeof e.type === 'string') NET.evQ.push(e); }
}
function startLocal() { // both host and guests: build the run with the agreed roster
  newRun(NET.seed, NET.ro.map(r => r[0]), NET.me); GG.world.names = Object.fromEntries(NET.ro.map(r => [r[0], r[1]])); GG.hud.enterRun(); UI.hide(); GG.skillQ = GG.hud.savedSkill(); // sent as setSkill with the first input
  NET.nr.presence({ n: NET.name, j: NET.j, r: false, ph: 'play' }).catch(() => {});
}
function hostLost() { // host left mid-run: next peer in roster takes over from the last snapshot
  const hp = NET.hostPeer(); if (hp === NET.me && GG.world && GG.world.phase !== 'end') { NET.isHost = true; NET.evLog = []; NET.evSeq = NET.lastSq; GG.hud.pop('你成為房主', '#7ee8ff'); }
}
async function joinRoom(code) {
  const room = await getRoom(); if (!room) throw new Error('none');
  if (NET.nr) { try { await NET.nr.leave(); } catch (e) {} }
  const nr = await room.join('nc-' + code.toLowerCase()); NET.nr = nr; NET.code = code; NET.j = Date.now(); NET.ready = false; NET.offs.forEach(f => { try { f(); } catch (e) {} }); NET.offs = [];
  const o1 = nr.onPeers((ch) => { const ps = ch && ch.peers ? ch.peers : []; for (const p of ps) if (p.isMe && p.sameTab) NET.me = p.peer; if (UI.screen === 'lobby') UI.render(); if (GG.mode === 'run' && GG.net && !NET.isHost) { if (NET.hostPeer() === null || NET.hostPeer() === NET.me) hostLost(); } }, () => {});
  const o2 = nr.on('st', onSt, () => {}), o3 = nr.on('in', onIn, () => {}); [o1, o2, o3].forEach(f => { if (typeof f === 'function') NET.offs.push(f); });
  await nr.presence({ n: NET.name, j: NET.j, r: false, ph: 'lobby' });
  GG.net = NET;
}
const UI = {
  screen: 'none',
  build() {
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const d = document.createElement('div'); d.className = 'ov'; d.id = 'lobby';
    d.innerHTML = `<h1 style="font-size:32px">多人競速<span>每人用自己的手機</span></h1>
      <div id="lJoin" style="display:flex;flex-direction:column;gap:10px;align-items:center"><button class="go" id="lNew">建立房間</button><div style="font-size:13px;opacity:.7">或輸入朋友的房間代碼</div><div class="row"><input id="lCode" maxlength="4" placeholder="代碼" inputmode="latin" autocomplete="off"><button class="go alt" id="lGo">加入</button></div></div>
      <div id="lRoom" style="display:none;flex-direction:column;gap:12px;align-items:center"><div style="font-size:13px;opacity:.7">房間代碼</div><div class="code" id="lCodeShow"></div><ul id="lPlayers"></ul>
      <div style="font-size:12px;opacity:.7">主動技</div><div class="skrow" id="lSkill"></div>
      <div class="row"><button class="go" id="lReady">準備</button><button class="go" id="lStart" style="display:none">開始比賽</button></div></div>
      <div class="msg" id="lMsg"></div><div class="msg" style="opacity:.55">先上船的贏・攻擊牌也能打對手・警察優先追領先的人<br>朋友要先拿到這個遊戲的分享連結（能互動的權限）</div>
      <button class="go alt" id="lBack">返回</button>`;
    document.body.appendChild(d); const $ = (i) => document.getElementById(i); this.$ = $;
    $('lNew').onclick = () => this.join(Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[(Math.random() * 32) | 0]).join(''));
    $('lGo').onclick = () => { const c = $('lCode').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length < 4) return this.msg('代碼是 4 個字'); this.join(c); };
    $('lReady').onclick = () => { NET.ready = !NET.ready; NET.nr && NET.nr.presence({ n: NET.name, j: NET.j, r: NET.ready, ph: 'lobby' }).catch(() => {}); this.render(); };
    $('lStart').onclick = () => this.hostStart();
    if (GG.hud && GG.hud.skillRow) GG.hud.skillRow($('lSkill'));
    $('lBack').onclick = () => this.leave();
  },
  async join(code) {
    this.msg('連線中…');
    try { await joinRoom(code); } catch (e) { this.msg('連不上房間。要在 Claude 裡打開這個遊戲才能多人。'); return; }
    this.msg(''); this.$('lJoin').style.display = 'none'; this.$('lRoom').style.display = 'flex'; this.$('lCodeShow').textContent = code; this.render();
  },
  render() {
    if (!NET.nr) return; const ul = this.$('lPlayers'); ul.textContent = ''; const ps = NET.peers(); const hp = ps.length ? ps[0].peer : NET.me, amHost = hp === NET.me; let allReady = ps.length >= 1;
    ps.forEach((p, i) => { const li = document.createElement('li'), dot = document.createElement('span'), nm = document.createElement('span'), st = document.createElement('span'); dot.className = 'dot'; dot.style.background = COLS[i] || '#888';
      nm.className = 'nm'; nm.textContent = String(p.presence.n || '車手').slice(0, 10) + (p.peer === NET.me ? '（你）' : '');
      const host = p.peer === hp, rd = !!p.presence.r, play = p.presence.ph === 'play'; if (!host && !rd && i < 4) allReady = false;
      st.className = 'st' + (host || rd ? ' ok' : ''); st.textContent = host ? '房主' : play ? '還在遊戲中' : i >= 4 ? '觀戰（滿 4 人）' : rd ? '已準備' : '準備中…'; li.append(dot, nm, st); ul.append(li); });
    this.$('lReady').style.display = amHost ? 'none' : ''; this.$('lReady').textContent = NET.ready ? '取消準備' : '準備';
    const st = this.$('lStart'); st.style.display = amHost ? '' : 'none'; st.disabled = !allReady; st.style.opacity = allReady ? 1 : 0.4; st.textContent = ps.length <= 1 ? '開始（等朋友或自己先跑）' : '開始比賽';
  },
  hostStart() {
    const ps = NET.peers().slice(0, 4); NET.ro = ps.map(p => [p.peer, String(p.presence.n || '車手').slice(0, 10)]); if (!NET.ro.length) NET.ro = [[NET.me, NET.name]];
    NET.seed = (Math.random() * 4294967295) >>> 0; NET.isHost = true; NET.inputs = {}; NET.seenAct = {}; NET.evLog = []; NET.evSeq = 0; startLocal(); NET.lastSend = 0; NET.tick(GG.world);
  },
  open() { this.screen = 'lobby'; GG.hud.$('title').classList.remove('on'); this.$('lobby').classList.add('on'); if (NET.nr) { this.$('lJoin').style.display = 'none'; this.$('lRoom').style.display = 'flex'; this.render(); } else { this.$('lJoin').style.display = 'flex'; this.$('lRoom').style.display = 'none'; } },
  hide() { this.screen = 'none'; this.$('lobby').classList.remove('on'); },
  msg(t) { this.$('lMsg').textContent = t; },
  again() { // back to the lobby for another race
    GG.hud.$('res').classList.remove('on'); GG.hud.$('hud').style.display = 'none'; GG.mode = 'title'; NET.isHost = false; NET.seed = 0; NET.ready = false;
    GG.world = createWorld(1, ['p1']); GG.world.attract = true; GG.me = 'p1';
    NET.nr && NET.nr.presence({ n: NET.name, j: NET.j, r: false, ph: 'lobby' }).catch(() => {}); this.open();
  },
  async leave() { if (NET.nr) { try { await NET.nr.leave(); } catch (e) {} NET.nr = null; } NET.offs = []; GG.net = null; NET.isHost = false; NET.seed = 0; this.hide(); GG.hud.toTitle(); },
};
function presenceNow(extra) { if (!NET.nr) return; const ph = GG.mode === 'run' ? 'play' : 'lobby'; NET.nr.presence(Object.assign({ n: NET.name, j: NET.j, r: NET.ready, ph }, extra)).catch(() => {}); }
document.addEventListener('visibilitychange', () => {
  if (!NET.nr) return;
  if (document.hidden) { presenceNow({ away: true }); return; }
  if (GG.mode === 'run' && GG.world && GG.world.phase !== 'end') { // back mid-race: queue behind whoever took over
    NET.j = Date.now(); NET.isHost = false;
    NET.nr.presence({ n: NET.name, j: NET.j, r: NET.ready, ph: 'play' }).then(() => { if (NET.hostPeer() === NET.me) hostLost(); }).catch(() => {});
    return;
  }
  presenceNow({});
});
export default {
  init(G) { UI.build(); G.netUI = UI; },
  frame(G) { if (G.net && G.net.isHost && G.mode === 'run' && G.world) NET.tick(G.world); if (UI.screen === 'res' && G.mode !== 'run') UI.screen = 'none'; if (G.mode === 'run' && G.world && G.world.phase === 'end' && G.net) UI.screen = 'res'; },
};
export { NET };
