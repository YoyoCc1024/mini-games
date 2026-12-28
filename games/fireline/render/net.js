// Multiplayer (DESIGN 6.2) over the artifact room capability: lobby with a 4-letter code,
// host-authoritative sim, ~10 Hz full snapshots (sim/pack.js, ~1–3.5 KB JSON) on topic `st`,
// guests send inputs on `in` (resent every 150 ms until acked), guests step the shared sim
// locally between snapshots for smooth motion, standby after 4 s offline, host handoff from
// the last snapshot.
import { createWorld, snapshot, restore, step, setStandby, DT } from '../sim/index.js';
import { SCARF } from './view.js';

const EXTRA = 0.3; // guest extrapolation cap (s past the last snapshot)
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const NAMES = ['松風', '溪石', '山鷹', '提燈', '樵夫', '竹影', '夜雨', '赤松'];
const $ = id => document.getElementById(id);
let G = null;
const NET = {
  active: false, nr: null, code: '', me: null, j: 0, ready: false, offs: [], isHost: false, ro: null, seed: 0,
  name: NAMES[(Math.random() * NAMES.length) | 0], inbox: {}, lastSend: 0, evLog: [], evSeq: 0, lastSq: 0, pending: [], lastResend: 0, stCount: 0, stTimes: [], lastSeen: {}, gone: {}, lastSnap: null,
};
let roomP = null;
function getRoom() {
  if (!roomP) { try { roomP = (window.claude && typeof window.claude.use === 'function') ? Promise.resolve(window.claude.use('room')).catch(() => null) : Promise.resolve(null); } catch (e) { roomP = Promise.resolve(null); } }
  return roomP;
}
// presence.away = tab hidden; presence.gave = the seed of a game this peer stopped hosting
const awayP = p => !!(p.presence && (p.presence.away || (NET.seed && p.presence.gave === NET.seed)));
const peersSorted = () => { if (!NET.nr) return []; let ps = []; try { ps = [...NET.nr.peers()]; } catch (e) {} return ps.filter(p => p && p.presence && typeof p.presence.j === 'number').sort((a, b) => a.presence.j - b.presence.j || (a.peer < b.peer ? -1 : 1)); };
// during a game the host is the earliest-joined peer of the roster that is still here
function hostPeer() {
  const ps = peersSorted();
  if (NET.ro && G.mode === 'play') { const r = ps.find(p => !awayP(p) && NET.ro.some(x => x[0] === p.peer)); return r ? r.peer : null; }
  return ps.length ? ps[0].peer : NET.me;
}

export function init(g) {
  G = g; G.net = NET;
  buildLobby();
}
// ---------------------------------------------------------------- host side
export function hostInputs() {
  const out = [];
  for (const pid in NET.inbox) { const q = NET.inbox[pid]; while (q.length) out.push(q.shift()); }
  return out;
}
export function afterStep(w, ev) { for (const e of ev) if (e.type !== 'spark' || Math.random() < 0.5) NET.evLog.push([++NET.evSeq, w.t, e]); }
export function hostTick(w) {
  const now = performance.now();
  // standby for guests offline > 4 s; back when they return (6.2)
  const live = new Set(peersSorted().filter(p => !p.presence.away).map(p => p.peer));
  for (const k of w.keepers) {
    if (k.pid === NET.me) continue;
    if (live.has(k.pid)) { delete NET.gone[k.pid]; if (k.standby && w.phase === 'play' && NET.wasGone && NET.wasGone[k.pid]) { setStandby(w, k.pid, false); delete NET.wasGone[k.pid]; } continue; }
    NET.gone[k.pid] = NET.gone[k.pid] || now;
    if (now - NET.gone[k.pid] > 4000 && !k.standby && w.phase === 'play') { setStandby(w, k.pid, true); (NET.wasGone = NET.wasGone || {})[k.pid] = 1; }
    else if (now - NET.gone[k.pid] > 4000 && w.phase !== 'play') k.standby = true;
  }
  if (now - NET.lastSend < 100) return;
  NET.lastSend = now;
  NET.evLog = NET.evLog.filter(x => w.t - x[1] < 1.5);
  const ev = NET.evLog.slice(-80).map(x => [x[0], slim(x[2])]);
  const msg = { v: 1, s: NET.seed, ph: w.phase, t: w.t, ro: NET.ro, sn: snapshot(w), ack: w.ack, ev };
  NET.nr && NET.nr.emit('st', msg).catch(() => {});
}
// events carried to guests: drop the bulky fields they do not need
function slim(e) { if (e.type === 'end') return { type: 'end' }; return e; }
function onIn(msg) {
  if (!NET.isHost || !msg || msg.sameTab) return;
  const d = msg.data; if (!d || typeof d !== 'object' || d.s !== NET.seed || !Array.isArray(d.q)) return;
  const pid = msg.peer; if (!NET.ro || !NET.ro.some(r => r[0] === pid)) return;
  const box = NET.inbox[pid] || (NET.inbox[pid] = []);
  for (const o of d.q.slice(0, 8)) { if (!o || typeof o !== 'object') continue; box.push({ ...o, pid }); } // the sim validates + dedupes by id
  if (box.length > 32) box.splice(0, box.length - 32);
}
// ---------------------------------------------------------------- guest side
export function sendInput(inp) { NET.pending.push(inp); flush(true); }
function flush(force) {
  const now = performance.now();
  if (!force && now - NET.lastResend < 150) return;
  NET.lastResend = now;
  const acked = (G.world && G.world.ack && G.world.ack[NET.me]) ?? -1;
  NET.pending = NET.pending.filter(p => p.id > acked);
  if (!NET.pending.length || !NET.nr) return;
  NET.nr.emit('in', { s: NET.seed, q: NET.pending.slice(-6).map(({ pid, ...o }) => o) }).catch(() => {});
}
export function guestTick(dt) {
  flush(false);
  // step the shared sim locally between snapshots (deterministic; replaced on every snapshot)
  const w = G.world; if (!w || w.phase === 'end') return;
  // run ahead of the last snapshot by at most EXTRA s, then wait for the next one (no rewind)
  NET.acc = Math.min((NET.acc || 0) + dt, DT * 4);
  let n = 0; while (NET.acc >= DT && n++ < 4 && w.t < (NET.snapT ?? -1) + EXTRA - 1e-6) { NET.acc -= DT; step(w, []); }
  if (w.t >= (NET.snapT ?? -1) + EXTRA - 1e-6) NET.acc = 0;
  // host vanished? (no snapshot for 3 s and the roster says it is me)
  if (performance.now() - (NET.lastSt || 0) > 2500) checkHost();
  for (const e of NET.evQ || []) G.dispatch([e]); NET.evQ = [];
}
function onSt(msg) {
  if (!msg || msg.sameTab) return;
  const d = msg.data; if (!d || typeof d !== 'object' || !Array.isArray(d.ro) || !d.sn) return;
  if (NET.isHost && G.mode === 'play') return;
  if (msg.peer !== hostPeer()) return;
  const meIdx = d.ro.findIndex(r => Array.isArray(r) && r[0] === NET.me);
  if (meIdx < 0) { if (UI.screen === 'lobby' && d.ph !== 'end') UI.msg('房裡有一局正在進行，等這局結束再一起玩。'); return; }
  let w; try { w = restore(d.sn); } catch (e) { return; }
  if (!w || !w.g) return;
  NET.stCount++; NET.stTimes.push(performance.now()); if (NET.stTimes.length > 60) NET.stTimes.shift(); NET.lastSt = performance.now();
  if (d.s === NET.seed && G.mode === 'play' && typeof d.t === 'number' && d.t < (NET.snapT ?? -1) - 1e-6) return; // stale / out of order
  if (d.s !== NET.seed || G.mode !== 'play') {
    if (d.ph === 'end') return;
    // a guest still reading the results is not pulled into the host's new game (should-fix 1)
    if (G.mode === 'play' && G.world && G.world.phase === 'end' && !NET.acceptNew) { if (!NET.offer) { NET.offer = true; G.hud.resOffer && G.hud.resOffer(); } return; }
    NET.acceptNew = false; NET.offer = false;
    NET.snapT = -1; NET.gave = 0;
    NET.seed = d.s; NET.ro = d.ro.slice(0, 4).map(r => [String(r[0]), String(r[1] || '守火人').slice(0, 10), String(r[2] || SCARF[0])]); NET.isHost = false; NET.active = true; NET.lastSq = 0; NET.pending = [];
    UI.hide(); G.newGame(w, NET.me, Object.fromEntries(NET.ro.map(r => [r[0], r[1]])));
  } else {
    // the host is authoritative; if the local world already ran ahead (≤ EXTRA), bring the
    // snapshot forward to the same time so the guest never sees time go back
    const cur = G.world; let k = 0;
    if (cur && cur.phase !== 'end') while (w.t < cur.t - 1e-6 && w.phase !== 'end' && k++ < 8) step(w, []);
    G.world = w;
  }
  NET.lastSnap = d.sn; NET.snapT = typeof d.t === 'number' ? d.t : w.t;
  const evs = [];
  if (Array.isArray(d.ev)) for (const x of d.ev) { if (!Array.isArray(x)) continue; const [sq, e] = x; if (sq > NET.lastSq && e && typeof e.type === 'string' && okEv(e)) { NET.lastSq = sq; evs.push(e); } }
  NET.evQ = (NET.evQ || []).concat(evs);
}
// suggestion 13: cheap shape checks on events from the host (arrays where the view expects arrays, numbers for cells)
function okEv(e) {
  for (const k of ['chain', 'cells', 'ids']) if (k in e && !Array.isArray(e[k])) return false;
  for (const k of ['c', 'at', 'from']) if (k in e && e[k] != null && !Number.isFinite(e[k])) return false;
  return true;
}
function checkHost() {
  if (NET.isHost || !NET.active || G.mode !== 'play') return;
  if (hostPeer() === NET.me && G.world && G.world.phase !== 'end') {
    // take over from the last snapshot (6.2): everybody runs the same sim code
    // keep the local world (at most EXTRA past the last snapshot) so nobody sees time go back
    if (!G.world && NET.lastSnap) { try { G.world = restore(NET.lastSnap); } catch (e) {} }
    NET.isHost = true; NET.lastSend = 0; NET.evLog = []; NET.evSeq = NET.lastSq + 1000; NET.inbox = {}; NET.gone = {};
    for (const p of NET.pending) (NET.inbox[NET.me] = NET.inbox[NET.me] || []).push(p);
    NET.pending = [];
    G.acc = 0;
  }
}
// ---------------------------------------------------------------- room
async function joinRoom(code) {
  const room = await getRoom(); if (!room) throw new Error('no room');
  if (NET.nr) { try { await NET.nr.leave(); } catch (e) {} }
  const nr = await room.join('fl-' + code.toUpperCase());
  NET.nr = nr; NET.code = code; NET.j = Date.now(); NET.ready = false;
  NET.offs.forEach(f => { try { f(); } catch (e) {} }); NET.offs = [];
  const o1 = nr.onPeers(ch => { const ps = ch && ch.peers ? ch.peers : []; for (const p of ps) if (p.isMe) NET.me = p.peer; if (UI.screen === 'lobby') UI.render(); if (NET.active && !NET.isHost) checkHost(); }, () => {});
  const o2 = nr.on('st', onSt, () => {}), o3 = nr.on('in', onIn, () => {});
  [o1, o2, o3].forEach(f => { if (typeof f === 'function') NET.offs.push(f); });
  try { for (const p of nr.peers()) if (p.isMe) NET.me = p.peer; } catch (e) {}
  await presence('lobby');
}
function presence(ph) { if (ph) NET.ph = ph; if (!NET.nr) return Promise.resolve(); return NET.nr.presence({ name: NET.name, n: NET.name, j: NET.j, ready: NET.ready, col: SCARF[0], ph: NET.ph, away: !!NET.away, gave: NET.gave || 0 }).catch(() => {}); }
// tab hidden / shown (must-fix 1). A hidden host sends a last snapshot, marks itself away and
// stops hosting; the earliest-joined guest that is not away takes over at once. Back in front,
// the old host stays a guest for the rest of this game (presence.gave = this seed).
export function away(on) {
  if (!NET.active) { NET.away = !!on; presence(); return; }
  NET.away = !!on;
  if (on && NET.isHost && G.world && G.mode === 'play') {
    NET.lastSend = 0; hostTick(G.world);
    NET.isHost = false; NET.gave = NET.seed; NET.snapT = G.world.t; NET.lastSt = performance.now(); NET.pending = [];
  }
  presence();
}
export async function leave() {
  NET.active = false; NET.isHost = false; NET.seed = 0;
  if (NET.nr) { try { await NET.nr.leave(); } catch (e) {} NET.nr = null; }
  NET.offs = []; UI.hide();
}
export function again() { // multiplayer results -> join the host's new game if it has one, else back to the lobby
  if (NET.offer && !NET.isHost) { NET.acceptNew = true; NET.offer = false; G.hud.resOffer && G.hud.resOffer(false, true); return; }
  NET.active = false; NET.isHost = false; NET.seed = 0; NET.ready = false;
  G.mode = 'lobby'; G.hud.hud(false); presence('lobby'); openLobby();
}
// ---------------------------------------------------------------- lobby UI
const UI = { screen: 'none' };
function buildLobby() {
  const d = document.createElement('div'); d.className = 'ov'; d.id = 'lobby';
  d.innerHTML = `<h2 style="font-size:28px;letter-spacing:.15em">多人合作</h2>
    <div id="lJoin" style="display:flex;flex-direction:column;gap:10px;align-items:center"><button class="go wood btn" id="lNew">建立房間</button><div style="font-size:13px;opacity:.7">或輸入朋友的房間代碼</div><div class="row"><input id="lCode" maxlength="4" placeholder="代碼" autocomplete="off"><button class="go wood btn" id="lGo">加入</button></div></div>
    <div id="lRoom" style="display:none;flex-direction:column;gap:12px;align-items:center"><div style="font-size:13px;opacity:.7">房間代碼（點一下複製）</div><div class="code" id="lCodeShow"></div><ul id="lPlayers"></ul>
    <div class="row"><button class="go wood btn" id="lReady">準備</button><button class="go wood btn" id="lStart" style="display:none">開始</button></div></div>
    <div class="msg" id="lMsg"></div><button class="go btn" id="lBack" style="font-size:15px;opacity:.85">離開</button>`;
  document.body.appendChild(d);
  $('lNew').onclick = () => { G.audio.play('click'); join(Array.from({ length: 4 }, () => LETTERS[(Math.random() * LETTERS.length) | 0]).join('')); };
  $('lGo').onclick = () => { G.audio.play('click'); const c = $('lCode').value.toUpperCase().replace(/[^A-Z]/g, ''); if (c.length !== 4) return UI.msg('代碼是 4 個英文字母'); join(c); };
  $('lReady').onclick = () => { G.audio.play('click'); NET.ready = !NET.ready; presence('lobby'); UI.render(); };
  $('lStart').onclick = () => { G.audio.play('click'); hostStart(); };
  $('lBack').onclick = () => { G.audio.play('click'); leave().then(() => G.toTitle()); };
  $('lCodeShow').onclick = () => { try { navigator.clipboard.writeText(NET.code); UI.msg('已複製'); } catch (e) {} };
  UI.msg = t => { $('lMsg').textContent = t; };
  UI.hide = () => { UI.screen = 'none'; d.classList.remove('on'); };
  UI.render = () => {
    if (!NET.nr) return;
    const ul = $('lPlayers'); ul.textContent = '';
    const ps = peersSorted(); const hp = ps.length ? ps[0].peer : NET.me, amHost = hp === NET.me; let allReady = true;
    ps.forEach((p, i) => {
      const li = document.createElement('li'), dot = document.createElement('span'), nm = document.createElement('span'), st = document.createElement('span');
      dot.className = 'dot'; dot.style.background = SCARF[i % 4]; nm.className = 'nm'; nm.textContent = String(p.presence.name || p.presence.n || '守火人').slice(0, 10) + (p.peer === NET.me ? '（你）' : '');
      const host = p.peer === hp, rd = !!p.presence.ready; if (!host && !rd && i < 4) allReady = false;
      st.className = 'st'; st.textContent = host ? '房主' : i >= 4 ? '觀戰（滿 4 人）' : p.presence.ph === 'play' ? '遊戲中' : rd ? '已準備' : '準備中…';
      li.append(dot, nm, st); ul.append(li);
    });
    $('lReady').style.display = amHost ? 'none' : ''; $('lReady').textContent = NET.ready ? '取消準備' : '準備';
    const s = $('lStart'); s.style.display = amHost ? '' : 'none'; s.style.opacity = allReady ? 1 : 0.55; s.textContent = allReady ? '開始' : '強制開始';
  };
}
async function join(code) {
  UI.msg('連線中…');
  try { await joinRoom(code); } catch (e) { UI.msg('無法連線'); return; }
  UI.msg(''); $('lJoin').style.display = 'none'; $('lRoom').style.display = 'flex'; $('lCodeShow').textContent = code; UI.render();
}
export async function openLobby() {
  G.hud.show(null); G.hud.hud(false); G.mode = 'lobby';
  $('lobby').classList.add('on'); UI.screen = 'lobby';
  const room = await getRoom();
  if (!room) { $('lJoin').style.display = 'none'; $('lRoom').style.display = 'none'; UI.msg('無法連線'); return; }
  if (NET.nr) { $('lJoin').style.display = 'none'; $('lRoom').style.display = 'flex'; UI.render(); }
  else { $('lJoin').style.display = 'flex'; $('lRoom').style.display = 'none'; UI.msg(''); }
}
function hostStart() {
  const ps = peersSorted().slice(0, 4);
  NET.ro = ps.map((p, i) => [p.peer, String(p.presence.name || p.presence.n || '守火人').slice(0, 10), SCARF[i % 4]]);
  if (!NET.ro.length) NET.ro = [[NET.me, NET.name, SCARF[0]]];
  NET.seed = (Math.random() * 4294967295) >>> 0; NET.isHost = true; NET.gave = 0; NET.offer = false; NET.active = true; NET.inbox = {}; NET.evLog = []; NET.evSeq = 0; NET.gone = {}; NET.wasGone = {};
  UI.hide();
  const w = createWorld(NET.seed, { pids: NET.ro.map(r => r[0]) });
  G.newGame(w, NET.me, Object.fromEntries(NET.ro.map(r => [r[0], r[1]])));
  presence('play'); NET.lastSend = 0; hostTick(w);
}
