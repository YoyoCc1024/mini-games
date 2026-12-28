// HUD, hand, title, draft, results. DOM over the canvas.
import * as THREE from 'three';
import { CARDS } from '../sim/cards.js';
import { comboFor, COMBOS } from '../sim/combos.js';
import { WEATHER_NAME } from '../sim/weather.js';
import { CFG } from '../sim/const.js';
import { SEC_START, TOTAL, roadAt } from '../sim/road.js';
import { ICON, CARD_TEXT, PURPOSE, SKILL_ICON, SKILL_TEXT } from './icons.js';
import { SKILLS } from '../sim/skills.js';
import { TAC_NAME } from '../sim/tactics.js';
import { bossOf, BOSS } from '../sim/boss.js';
import { CREDITS } from '../assets/credits.js';
import { newRun } from './main.js';

const KCOL = { gun: '#ff5a3c', move: '#00e5ff', trick: '#b06cff' };
const COUNTER = { pit: ['jet', 'nitro', 'shotgun'], pincer: ['nitro', 'holo', 'shotgun'], block: ['jet', 'ramp', 'carjack'], sweep: ['jet', 'holo'], volley: ['flare', 'jet'], scrape: [], pistol: ['holo', 'emp', 'jet'], rifle: ['holo', 'emp', 'jet'], spray: ['jet', 'holo', 'emp'], strafe: ['missile', 'emp', 'skyhook'], missile: ['flare', 'emp', 'jet'], shock: ['flare', 'emp'], ram: ['shotgun', 'jet', 'net'], spikes: ['jet', 'ramp', 'skyhook'], crash: ['nitro', 'jet', 'carjack'], rivalMissile: ['flare', 'jet', 'emp'], mg: ['holo', 'jet'] };
const SRC_NAME = { pit: '警車 PIT 撞尾', pincer: '兩台警車夾擊', block: '撞上路障', sweep: '鐵鷹橫掃機槍', volley: '鐵鷹飛彈齊射', scrape: '擦撞護欄（彎道太快）', pistol: '巡邏車開槍', rifle: '路障狙擊', spray: '攔截車掃射', strafe: '直升機掃射', missile: '裝甲車飛彈', shock: '無人機電擊', ram: '警車側撞', spikes: '釘刺帶', crash: '撞車', rivalMissile: '對手的飛彈', mg: '對手的機槍' };
const CSS = `
#hud{position:fixed;inset:0;pointer-events:none;z-index:5;font-weight:800}
#hud .top{position:absolute;left:0;right:0;top:0;padding:calc(env(safe-area-inset-top) + 8px) 12px 0;display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.pill{background:rgba(5,8,20,.55);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);border-radius:12px;padding:6px 10px}
#spd{font-size:30px;line-height:1;font-variant-numeric:tabular-nums;font-style:italic}#spd small{font-size:11px;opacity:.7;margin-left:3px;font-style:normal}
#hpbar{width:120px;height:9px;border-radius:5px;background:rgba(255,255,255,.12);margin-top:7px;overflow:hidden;position:relative}#hpbar i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#ff2d55,#ff8a3c);box-shadow:0 0 10px #ff2d55;transition:width .2s}
#hpbar b{position:absolute;left:0;top:0;bottom:0;background:#fff;opacity:.6;transition:width .6s .25s}
#react{display:flex;gap:4px;margin-top:6px}#react i{width:14px;height:5px;border-radius:2px;background:#5affb0;box-shadow:0 0 6px #5affb0}#react i.off{background:#333;box-shadow:none}
#stars{color:#ffd23f;font-size:17px;letter-spacing:1px;text-shadow:0 0 8px #ffb000;text-align:right}#stars .off{color:#3a3a44;text-shadow:none}
#secbar{display:flex;gap:3px;margin-top:6px;justify-content:flex-end}#secbar i{width:16px;height:5px;border-radius:2px;background:#2a2a36;position:relative;overflow:hidden}#secbar i b{position:absolute;left:0;top:0;bottom:0;background:#00e5ff}
#secname{font-size:12px;opacity:.75;text-align:right;margin-top:4px}
#hudbtns{display:flex;gap:6px;justify-content:flex-end;margin-top:6px;pointer-events:auto}
.ib{width:40px;height:40px;border-radius:12px;background:rgba(5,8,20,.55);border:1px solid rgba(255,255,255,.15);color:#fff;font-size:18px;display:flex;align-items:center;justify-content:center}
#pop{position:fixed;left:50%;top:30%;transform:translate(-50%,-50%);z-index:6;pointer-events:none;text-align:center}
#pop div{font-size:30px;font-weight:900;font-style:italic;letter-spacing:.06em;text-shadow:0 0 16px currentColor,0 2px 0 #000;animation:pop .9s ease-out forwards;white-space:nowrap}
@keyframes pop{0%{transform:scale(1.8);opacity:0}12%{transform:scale(1);opacity:1}70%{opacity:1}100%{transform:translateY(-34px);opacity:0}}
#danger{position:fixed;left:0;right:0;top:36%;z-index:6;pointer-events:none;text-align:center;opacity:0;transition:opacity .12s}
#danger .bar{height:46px;display:flex;align-items:center;justify-content:center;gap:10px;background:repeating-linear-gradient(-45deg,rgba(255,40,70,.92) 0 18px,rgba(10,0,4,.92) 18px 36px);background-size:51px 46px;animation:dzs .5s linear infinite;border-top:2px solid #ff3050;border-bottom:2px solid #ff3050;box-shadow:0 0 24px rgba(255,40,70,.6)}
#danger.on .bar{animation:dzs .5s linear infinite,dzin .22s cubic-bezier(.2,1.4,.4,1)}
#danger b{font-size:24px;font-weight:900;font-style:italic;letter-spacing:.12em;color:#fff;background:#000;padding:2px 14px;border-radius:6px;text-shadow:0 0 10px #ff3050}
#danger span{display:inline-block;margin-top:8px;font-size:15px;font-weight:800;color:#fff;background:rgba(0,0,0,.6);padding:3px 12px;border-radius:8px}
@keyframes dzs{to{background-position:51px 0}}@keyframes dzin{from{transform:scaleX(0)}to{transform:none}}
#darrow{position:fixed;z-index:6;width:0;height:0;border-left:16px solid transparent;border-right:16px solid transparent;border-bottom:30px solid #ff3050;filter:drop-shadow(0 0 8px #ff3050);pointer-events:none;display:none;animation:blink .3s steps(2) infinite}
@keyframes blink{50%{opacity:.35}}
#radio{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 118px);transform:translateX(-50%);z-index:6;pointer-events:none;font-size:15px;font-weight:900;color:#1a0a00;background:linear-gradient(90deg,#ff9a1a,#ffc24a);padding:5px 14px;border-radius:8px;box-shadow:0 0 16px rgba(255,154,26,.6);opacity:0;transition:opacity .2s;white-space:nowrap}
#radio:before{content:'📻 ';}
#bossbar{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 74px);transform:translateX(-50%);width:min(300px,72vw);z-index:6;pointer-events:none;text-align:center}
#bossbar .nm{font-size:13px;font-weight:900;letter-spacing:.3em;color:#ffd0d8;text-shadow:0 0 8px #ff2d55}#bossbar .nm em{font-style:normal;color:#ffd23f;margin-left:8px;letter-spacing:.1em}
#bossbar .hp{height:10px;border-radius:5px;background:rgba(255,255,255,.12);overflow:hidden;margin-top:3px;position:relative}#bossbar .hp i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#ff2d55,#ffd23f);box-shadow:0 0 12px #ff2d55;transition:width .2s}
#bossbar .hp s{position:absolute;top:0;bottom:0;width:2px;background:#000}#bossbar.weak .hp i{background:#fff;box-shadow:0 0 18px #fff}
#lockon{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 152px);transform:translateX(-50%);z-index:6;pointer-events:none;font-size:13px;font-weight:900;color:#fff;background:rgba(255,255,255,.14);border:1px solid #fff;padding:4px 12px;border-radius:14px;white-space:nowrap;opacity:0;transition:opacity .2s;text-shadow:0 0 8px #fff}
#hpbar.inv{box-shadow:0 0 12px #fff;outline:1px solid rgba(255,255,255,.8)}
#shieldp{display:flex;gap:4px;margin-top:5px}#shieldp i{width:16px;height:6px;border-radius:3px;background:#7ee8ff;box-shadow:0 0 8px #00e5ff}
.lcol{display:flex;flex-direction:column;align-items:center;gap:10px}
@media (max-width:420px){#hand .card{width:72px}#hand{gap:6px}} /* skill + burn column, 3 cards and the horn fit a 390 px phone */
#skillbtn{width:56px;height:56px;border-radius:50%;position:relative;border:0;padding:0;background:conic-gradient(#00e5ff var(--a,360deg),rgba(255,255,255,.12) 0);pointer-events:auto;touch-action:none}
#skillbtn .in{position:absolute;inset:4px;border-radius:50%;background:rgba(5,8,20,.85);display:flex;align-items:center;justify-content:center;color:#7ee8ff}#skillbtn svg{width:30px;height:30px}
#skillbtn.cd .in{color:#556}#skillbtn .t{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:900;color:#fff;text-shadow:0 1px 4px #000}
#skillbtn.ready{animation:skr 1.2s ease-in-out infinite}@keyframes skr{50%{box-shadow:0 0 18px #00e5ff}}
#skillbtn:active{transform:scale(.92)}
.sks{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;max-width:360px}
.sk{border-radius:12px;background:rgba(10,14,30,.8);border:1px solid rgba(126,232,255,.25);color:#7ee8ff;padding:8px 6px;display:flex;flex-direction:column;align-items:center;gap:2px;font-family:inherit;pointer-events:auto;cursor:pointer}
.sk svg{width:36px;height:36px}.sk b{font-size:13px;color:#fff}.sk small{font-size:10px;opacity:.75;color:#cfd3e8;line-height:1.3}.sk .cd{font-size:10px;color:#ffd23f}
.sk.sel{border-color:#00e5ff;box-shadow:0 0 16px rgba(0,229,255,.6);background:rgba(0,60,80,.6)}
.skrow{display:flex;gap:6px;justify-content:center;flex-wrap:wrap}.skrow .sk{padding:5px;width:52px}.skrow .sk svg{width:26px;height:26px}.skrow .sk small,.skrow .sk .cd{display:none}.skrow .sk b{font-size:10px}
#bottom{position:absolute;left:0;right:0;bottom:0;padding:0 10px calc(env(safe-area-inset-bottom) + 12px);display:flex;align-items:flex-end;justify-content:space-between;gap:6px}
#burn{width:56px;height:56px;border-radius:50%;border:2px dashed rgba(255,140,60,.6);display:flex;align-items:center;justify-content:center;font-size:24px;background:rgba(40,10,0,.4);transition:transform .1s,background .1s;pointer-events:auto}
#burn.hot{transform:scale(1.25);background:rgba(255,100,20,.55);border-style:solid}
#hand{display:flex;gap:8px;align-items:flex-end;pointer-events:auto;touch-action:none}
.card{width:84px;height:112px;border-radius:12px;position:relative;background:linear-gradient(160deg,#1c1f33,#0c0d18);border:2px solid var(--k);box-shadow:0 0 14px color-mix(in srgb,var(--k) 55%,transparent),inset 0 0 18px rgba(0,0,0,.6);color:var(--k);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;transition:transform .15s;touch-action:none}
.card svg{width:50px;height:50px;filter:drop-shadow(0 0 6px currentColor)}
.card .nm{font-size:12px;color:#fff;font-weight:800;letter-spacing:.02em}.card.cb{animation:cbg .6s ease-in-out infinite alternate}@keyframes cbg{to{box-shadow:0 0 26px #ffd23f,0 0 50px #ff2bd6}}.card .cbt{position:absolute;top:-9px;left:50%;transform:translateX(-50%);font-size:10px;font-weight:900;color:#000;background:linear-gradient(90deg,#ffd23f,#ff2bd6);border-radius:6px;padding:1px 6px;letter-spacing:.08em;white-space:nowrap}
#pop div.big{font-size:40px;background:linear-gradient(90deg,#ffd23f,#ff2bd6,#00e5ff);-webkit-background-clip:text;background-clip:text;color:transparent!important;text-shadow:none;filter:drop-shadow(0 0 12px #ff2bd6)}
.card .tg{font-size:9.5px;color:var(--k);opacity:.9;font-weight:700}
.card.r3{border-image:linear-gradient(140deg,#ffd23f,#ff2bd6,#00e5ff) 1;border-radius:0}
.card.empty{border:2px dashed rgba(255,255,255,.15);box-shadow:none;background:rgba(0,0,0,.25)}
.card.empty .ring{width:44px;height:44px}
.card.drag{transition:none;z-index:20;position:relative}
.card.armed{box-shadow:0 0 30px var(--k),0 0 60px var(--k)}
.card.new{animation:deal .35s cubic-bezier(.2,1.6,.4,1)}@keyframes deal{0%{transform:translateY(80px) rotate(-12deg);opacity:0}100%{transform:none;opacity:1}}
#horn{width:56px;height:56px;border-radius:50%;background:rgba(5,8,20,.6);border:1px solid rgba(255,255,255,.25);color:#fff;font-size:24px;pointer-events:auto;display:flex;align-items:center;justify-content:center}
#look{position:absolute;right:10px;bottom:calc(env(safe-area-inset-bottom) + 140px);width:56px;height:56px;border-radius:50%;background:rgba(5,8,20,.6);border:1px solid rgba(255,255,255,.25);color:#fff;font-size:22px;pointer-events:auto;display:flex;align-items:center;justify-content:center;touch-action:none}#look.on{background:rgba(0,229,255,.35);border-color:#00e5ff}
#horn:active{transform:scale(.9);background:rgba(255,210,63,.4)}
#radar{position:absolute;inset:auto;top:auto;right:auto;left:50%;bottom:calc(env(safe-area-inset-bottom) + 132px);transform:translateX(-50%);width:170px;height:84px;pointer-events:none}
#radarT{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 218px);transform:translateX(-50%);font-size:12px;color:#ff5a6e;text-shadow:0 0 6px #ff2d55,0 1px 3px #000;white-space:nowrap;opacity:0;transition:opacity .2s}
#rule{position:fixed;left:50%;top:21%;transform:translate(-50%,-50%);z-index:6;pointer-events:none;text-align:center;opacity:0;transition:opacity .4s;max-width:320px}
#rule b{display:block;font-size:24px;font-style:italic;color:#7ee8ff;text-shadow:0 0 14px #00c8ff}#rule span{display:block;font-size:14px;margin-top:6px;line-height:1.5;text-shadow:0 1px 4px #000}
#playhint{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 250px);transform:translateX(-50%);font-size:13px;opacity:0;transition:opacity .3s;white-space:nowrap;text-shadow:0 1px 4px #000}
.ov{position:fixed;inset:0;z-index:10;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;text-align:center;padding:calc(env(safe-area-inset-top) + 20px) 20px calc(env(safe-area-inset-bottom) + 20px);background:linear-gradient(180deg,rgba(4,4,14,.25),rgba(4,4,14,.88) 62%)}
.ov.on{display:flex}
.ov h1{font-size:48px;line-height:1.02;font-weight:900;font-style:italic;letter-spacing:.02em;text-shadow:0 0 24px #ff2bd6,0 0 2px #fff}
.ov h1 span{display:block;font-size:14px;font-style:normal;letter-spacing:.35em;color:#7ee8ff;text-shadow:0 0 10px #00c8ff;margin-top:10px}
.ov p{max-width:330px;font-size:15px;line-height:1.6;opacity:.92}
.go{font-size:20px;padding:15px 0;width:220px;border:0;border-radius:16px;color:#fff;font-weight:900;font-family:inherit;background:linear-gradient(90deg,#ff2bd6,#ff5a3c);box-shadow:0 0 28px rgba(255,43,214,.55);pointer-events:auto}
.go.alt{background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.25);box-shadow:none}
.go:active{transform:scale(.96)}
.credit{font-size:10px;opacity:.45;max-width:340px;line-height:1.5}
.best{font-size:13px;color:#ffd23f}
#draft .cards{display:flex;gap:10px;justify-content:center}
#draft .card{width:104px;height:150px;cursor:pointer}#draft .card svg{width:64px;height:64px}#draft .card .ds{font-size:11px;color:#cfd3e8;font-weight:600;padding:0 6px;line-height:1.35}
#draft .card:active{transform:scale(.95)}
#draft .t{font-size:13px;opacity:.7}
#res .grade{font-size:84px;font-weight:900;font-style:italic;line-height:1;text-shadow:0 0 30px currentColor}
#res .stats{display:grid;grid-template-columns:auto auto;gap:4px 18px;font-size:15px;text-align:left}#res .stats b{text-align:right;font-variant-numeric:tabular-nums}
#res .reveal{max-width:320px;font-size:15px;line-height:1.6;color:#ffb0c8;border:1px solid rgba(255,80,120,.35);border-radius:12px;padding:10px 12px;background:rgba(60,0,20,.35)}
#res .regret{max-width:330px;font-size:13px;line-height:1.5;opacity:.9;border-left:3px solid #ff5a3c;padding-left:10px;text-align:left}
.mini{display:inline-flex;width:22px;height:22px;vertical-align:middle;color:#ffd23f}.mini svg{width:22px;height:22px}
`;
const html = `
<div id="hud" style="display:none">
 <div class="top">
  <div><div class="pill" id="spd">0<small>km/h</small></div><div id="hpbar"><b></b><i></i></div><div id="shieldp"></div><div id="react"></div></div>
  <div><div id="stars"></div><div id="secbar"></div><div id="secname"></div><div id="hudbtns"><button class="ib" id="mute">🔊</button></div></div>
 </div>
 <canvas id="radar" width="340" height="168"></canvas><div id="radarT"></div>
 <div id="playhint">往上拖出卡牌發動・拖到 🔥 燒掉換加速甩開警車</div>
 <div id="bottom"><div class="lcol"><button id="skillbtn"><div class="in"></div><div class="t"></div></button><div id="burn">🔥</div></div><div id="hand"></div><button id="horn">📯</button></div>
 <div id="lockon">🔦 被鎖定・躲進隧道／橋下／大車後，或甩開它</div>
 <div id="bossbar" style="display:none"><div class="nm">鐵鷹<em></em></div><div class="hp"><i></i><s style="left:${BOSS.p2 / BOSS.hp * 100}%"></s><s style="left:${BOSS.p1 / BOSS.hp * 100}%"></s></div></div>
 <button id="look">👀</button>
</div>
<div id="pop"></div><div id="rule"><b></b><span></span></div><div id="danger"><div class="bar"><b></b></div><span></span></div><div id="darrow"></div><div id="radio"></div>
<div class="ov" id="skillpick"><h1 style="font-size:28px">選一個主動技<span>每隔一段時間可用一次・過關選牌時可以換</span></h1><div class="sks" id="skgrid"></div><div class="t" style="font-size:12px;opacity:.6">鍵盤：按 6 發動</div></div>
<div class="ov" id="title"><h1>飆車牌局<span>NIGHT RUNNER</span></h1>
 <p>拖動轉向，拖出卡牌，在警察的槍林彈雨中把黑箱送到港口。</p>
 <button class="go" id="solo">單人</button><button class="go alt" id="multi">多人</button>
 <div class="best" id="best"></div><div class="credit" id="credit"></div></div>
<div class="ov" id="draft"><h1 style="font-size:30px">選一張牌<span id="draftsub">第 1 段完成</span></h1><div class="cards" id="draftcards"></div><div class="t" id="draftt"></div><div class="t">選牌時修好車體 +${CFG.draftHeal}</div><div class="t">換主動技（可不換）</div><div class="skrow" id="draftskill"></div></div>
<div class="ov" id="res"><h1 id="restitle">抵達港口</h1><div class="grade" id="resgrade">S</div><div class="reveal" id="reveal"></div><div class="stats" id="resstats"></div><div class="regret" id="regret"></div>
 <button class="go" id="again">再玩一次</button><button class="go alt" id="home">回到標題</button></div>
`;
const SEC_RULE = [
  '彎道很多：越快越會被甩到外側。斑馬線有行人，按 📯 嚇開他們。',
  '開上高架上層，地面的警車就打不到你。卡車坡道可以飛上去。',
  '隧道裡直升機看不到你，通緝度會一直下降。',
  '前方岔路：左邊窄巷比較短，但路很窄。',
  '最快、彎最大的一段：加速能甩掉警察，但小心被甩出去。',
  '最後一段：通緝至少 4 星，直升機和裝甲車都來了，撐到港口！',
];
const DZ_NAME = { block: '路障', spikes: '釘刺帶', strafe: '掃射', wall: '車牆', react: '前車', pit: '撞尾', pincer: '夾擊', boss: '鐵鷹' };
const RADIO = { pit: '撞尾', spotlight: '探照燈', pincer: '夾擊', gapblock: '路障', spikewall: '釘刺封鎖' };
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function cardEl(id, extra = '') {
  const c = CARDS[id]; const d = document.createElement('div'); d.className = 'card' + (c.rarity === 3 ? ' r3' : '') + extra; d.style.setProperty('--k', id === 'fullthrottle' ? '#ffd23f' : KCOL[c.kind]);
  d.innerHTML = ICON[id] + `<div class="nm">${c.name}</div><div class="tg">${PURPOSE[id] || ''}</div>`; d.dataset.id = id; return d;
}
export default {
  init(G) {
    this.G = G; G.hud = this;
    const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    const wrap = document.createElement('div'); wrap.innerHTML = html; document.body.append(...wrap.children);
    const $ = (id) => document.getElementById(id); this.$ = $;
    $('credit').textContent = CREDITS; this.showBest();
    $('title').classList.add('on');
    $('solo').onclick = () => { G.audio && G.audio.unlock(); this.pickSkill(); };
    { const B = $('skillbtn'); B.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); if (G.mode === 'run') G.skillCast = true; }); }
    $('skgrid').innerHTML = Object.keys(SKILLS).map(id => this.skEl(id, true)).join('');
    $('skgrid').addEventListener('click', (e) => { const b = e.target.closest('.sk'); if (!b) return; this.saveSkill(b.dataset.id); G.audio && G.audio.ui(); $('skillpick').classList.remove('on'); this.start(); });
    this.skillRow($('draftskill'));
    $('multi').onclick = () => { G.audio && G.audio.unlock(); if (G.netUI) G.netUI.open(); else this.pop('多人準備中', '#7ee8ff'); };
    $('again').onclick = () => { if (G.net) G.netUI.again(); else this.start(); };
    $('home').onclick = () => { if (G.net) G.netUI.leave(); this.toTitle(); };
    $('mute').onclick = () => { if (G.audio) $('mute').textContent = G.audio.toggle() ? '🔇' : '🔊'; };
    if (G.audio && G.audio.muted) $('mute').textContent = '🔇';
    { const L = $('look'), on = (v) => (e) => { e.preventDefault(); e.stopPropagation(); G.scene.lookBack = v; L.classList.toggle('on', v); };
      L.addEventListener('pointerdown', (e) => { try { L.setPointerCapture(e.pointerId); } catch (_) {} on(true)(e); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) L.addEventListener(ev, on(false)); }
    if (!matchMedia('(pointer: coarse)').matches) $('playhint').textContent = '← → 轉向・3/4/5 出牌・2 燒牌加速・6 主動技・R 喇叭・按住 1 看後方';
    $('horn').addEventListener('pointerdown', (e) => { e.stopPropagation(); G.hornQ = true; G.audio && G.audio.horn(); });
    this.handKey = ''; this.lastHp = 100; this.lastHit = null;
    $('react').innerHTML = '<i></i><i></i>';
    $('secbar').innerHTML = CFG.secLen.map(() => '<i><b></b></i>').join('');
  },
  start(seed) { const G = this.G; newRun(seed ?? ((Math.random() * 1e9) | 0)); G.skillQ = this.savedSkill(); this.enterRun(); },
  // ---- active skill (v5) ----
  savedSkill() { let s = null; try { s = localStorage.getItem('nc_skill'); } catch (e) {} return SKILLS[s] ? s : 'dash'; },
  saveSkill(id) { if (!SKILLS[id]) return; try { localStorage.setItem('nc_skill', id); } catch (e) {} },
  skEl(id, full) { return `<button class="sk${id === this.savedSkill() ? ' sel' : ''}" data-id="${id}">${SKILL_ICON[id]}<b>${SKILLS[id].name}</b><span class="cd">冷卻 ${SKILLS[id].cd} 秒</span><small>${full ? SKILL_TEXT[id] : ''}</small></button>`; },
  pickSkill() { const $ = this.$; $('title').classList.remove('on'); [...$('skgrid').children].forEach(b => b.classList.toggle('sel', b.dataset.id === this.savedSkill())); $('skillpick').classList.add('on'); },
  // a compact row of the 6 skills (draft screen, lobby): tap = choose (sent as setSkill)
  skillRow(el) {
    el.innerHTML = Object.keys(SKILLS).map(id => this.skEl(id, false)).join('');
    el.addEventListener('click', (e) => { const b = e.target.closest('.sk'); if (!b) return; this.saveSkill(b.dataset.id); this.G.skillQ = b.dataset.id; [...el.children].forEach(c => c.classList.toggle('sel', c === b)); this.G.audio && this.G.audio.ui(); });
  },
  clearAlerts() { const $ = this.$; this.dzBan = null; this.radioT = 0; $('danger').style.opacity = 0; $('danger').classList.remove('on'); $('darrow').style.display = 'none'; $('radio').style.opacity = 0; $('bossbar').style.display = 'none'; $('lockon').style.opacity = 0; this.litOn = false; },
  radio(txt) { const R = this.$('radio'); R.textContent = txt; R.style.opacity = 1; this.radioT = 2.4; },
  enterRun() { const $ = this.$; this.clearAlerts(); this.pickedSec = null; $('skillpick').classList.remove('on'); this.G.scene.lookBack = false; this.runCombos = 0; ['title', 'res', 'draft'].forEach(i => $(i).classList.remove('on')); $('hud').style.display = 'block'; this.handKey = ''; this.hintT = 6; this.resShown = false; this.lastHit = null; this.$('playhint').style.opacity = 1; setTimeout(() => { if (this.G.mode === 'run' && (this.G.world.secShown ?? 0) === 0) this.rule(0); }, 600); },
  toTitle() { const G = this.G, $ = this.$; this.clearAlerts(); $('skillpick').classList.remove('on'); G.mode = 'title'; G.scene.lookBack = false; $('look').classList.remove('on'); ['res', 'draft'].forEach(i => $(i).classList.remove('on')); $('title').classList.add('on'); $('hud').style.display = 'none'; this.showBest(); import('../sim/index.js').then(S => { G.world = S.createWorld(1, ['p1']); G.world.attract = true; G.me = 'p1'; }); },
  showBest() { let b = null; try { b = JSON.parse(localStorage.getItem('nc_best') || 'null'); } catch (e) {} this.$('best').textContent = b ? `最佳：${b.grade} ・ ${fmt(b.time)}` : ''; },
  found() { try { const a = JSON.parse(localStorage.getItem('nc_combos') || '[]'); return Array.isArray(a) ? a.filter(x => COMBOS.some(c => c.id === x)) : []; } catch (e) { return []; } },
  bigPop(txt) { const d = document.createElement('div'); d.className = 'big'; d.textContent = txt; const p = this.$('pop'); if (p.children.length > 2) p.firstChild.remove(); p.appendChild(d); setTimeout(() => d.remove(), 1300); },
  pop(txt, color) { const d = document.createElement('div'); d.textContent = txt; d.style.color = color || '#fff'; const p = this.$('pop'); if (p.children.length > 2) p.firstChild.remove(); p.appendChild(d); setTimeout(() => d.remove(), 900); },
  me() { return this.G.world && this.G.world.players.find(p => p.pid === this.G.me); },
  onEvents(G, evs) {
    for (const e of evs) {
      if (e.type === 'bossRetarget') { const nm = (G.world && G.world.names && G.world.names[e.pid]) || (e.pid === G.me ? '你' : '對手'); this.radio('鐵鷹轉向 ' + (e.pid === G.me ? '你' : nm) + '！'); continue; }
      if (e.type === 'bossIn') { this.radio('鐵鷹出現！'); this.bigPop('BOSS・鐵鷹'); continue; } // everyone sees the entrance, not only its first target
      if (e.pid && e.pid !== G.me) continue;
      if (e.type === 'hitPlayer' || (e.type === 'crash' && e.pid)) {
        const src = e.type === 'crash' ? 'crash' : e.src; const p = this.me(); this.lastHit = { src, hand: p ? [...p.hand] : [] };
        const can = (COUNTER[src] || []).find(c => p && p.hand.includes(c)); if (can && (e.dmg || 4) >= 3) setTimeout(() => this.pop('可擋：' + CARDS[can].name, '#ffd23f'), 350);
      }
      if (e.type === 'danger') { this.dzBan = { kind: e.kind, x: e.x, d: e.d, slow: e.slow, t: e.slow ? 4 : 1.6 }; const D = this.$('danger'); D.querySelector('b').textContent = '⚠ ' + (DZ_NAME[e.kind] || 'DANGER'); D.lastChild.textContent = e.hint || ''; D.lastChild.style.display = e.hint ? '' : 'none'; D.classList.remove('on'); void D.offsetWidth; D.classList.add('on'); D.style.opacity = 1; }
      if (e.type === 'tactic' && ['approach', 'lit', 'close', 'set'].includes(e.phase)) this.radio('各單位注意：' + (RADIO[e.id] || TAC_NAME[e.id]) + '！');
      if (e.type === 'tacticBeat') this.pop('破解 ' + (TAC_NAME[e.id] || ''), '#5affb0');
      if (e.type === 'bossPhase') this.pop('鐵鷹 第 ' + e.phase + ' 階段', '#ff5a6e');
      if (e.type === 'bossWeak') this.pop('WEAK！現在打它 ×3', '#ffffff');
      if (e.type === 'bossDown') this.bigPop(e.by === G.me ? '你擊落了鐵鷹！' : '鐵鷹墜落！');
      if (e.type === 'skill') this.pop(SKILLS[e.id] ? SKILLS[e.id].name : '', '#7ee8ff');
      if (e.type === 'shieldBlock') this.pop('護盾擋下', '#7ee8ff');
      if (e.type === 'pickup') this.pop(e.gain === 'hp' ? '+' + CFG.pick.repair + ' 車體' : e.gain === 'card' ? '+1 卡牌' : '+1 能量', e.kind === 'repair' ? '#5affb0' : '#7ee8ff');
      if (e.type === 'draw') this.handKey = '';
      if (e.type === 'sectionStart') this.rule(e.sec);
      if (e.type === 'lost') this.pop('甩掉一台！', '#5affb0');
      if (e.type === 'combo' && typeof e.id === 'string' && COMBOS.some(c => c.id === e.id)) { const found = this.found(); const fresh = !found.includes(e.id); if (fresh) { found.push(e.id); try { localStorage.setItem('nc_combos', JSON.stringify(found)); } catch (er) {} }
        this.runCombos = (this.runCombos || 0) + 1; this.bigPop((fresh ? '新 COMBO！' : 'COMBO ') + (COMBOS.find(c => c.id === e.id).name)); }
      if (e.type === 'policeSpawn') this.radarFlash = 1.2;
      if ((e.type === 'nitro' || e.type === 'burn') && this.G.world && this.G.world.police.some(u => u.target === G.me && !u.dead && u.state !== 'wreck' && !u.flying && u.d < (this.me() || { d: 0 }).d)) this.pop('甩開追兵！', '#00e5ff');
    }
  },
  frame(G, dt) {
    const w = G.world, $ = this.$; if (!w || G.mode !== 'run') return;
    const p = this.me(); if (!p) return;
    $('spd').firstChild.nodeValue = Math.round(p.speed * 3.6 * (p.boostT > 0 ? 1.0 : 1)) + '';
    const hp = Math.max(0, p.hp); $('hpbar').lastChild.style.width = hp + '%'; $('hpbar').firstChild.style.width = hp + '%';
    const rk = Math.floor(p.react || 0) + ',' + (p.react % 1).toFixed(1);
    if (rk !== this.rk) { this.rk = rk; [...$('react').children].forEach((i, k) => i.className = p.react >= k + 1 ? '' : 'off'); }
    const sk = p.wanted; if (sk !== this.sk) { this.sk = sk; $('stars').innerHTML = [1, 2, 3, 4, 5].map(i => `<span class="${i <= sk ? '' : 'off'}">★</span>`).join(''); if (this.sk0 && sk > this.sk0) this.pop('WANTED ★' + sk, '#ffd23f'); this.sk0 = sk; }
    const sec = w.secShown ?? 0; [...$('secbar').children].forEach((i, k) => { i.firstChild.style.width = (k < sec ? 100 : k > sec ? 0 : Math.min(100, (p.d - SEC_START[k]) / CFG.secLen[k] * 100)) + '%'; });
    if (this.secN !== sec) { this.secN = sec; const wk = w.weather && w.weather[sec]; $('secname').textContent = `${sec + 1}/6 ${CFG.secName[sec]}` + (WEATHER_NAME[wk] ? `・${WEATHER_NAME[wk]}` : ''); }
    // hand
    const cbs = p.hand.map(id => comboFor(w, p, id) ? 1 : 0); const key = p.hand.join(',') + '|' + (p.hand.length < CFG.handMax ? Math.floor((p.energy % 1) * 12) : '') + '|' + cbs.join('');
    if (key !== this.handKey && !this.dragging) {
      const prev = this.handKey.split('|')[0].split(','); this.handKey = key; const h = $('hand'); h.innerHTML = '';
      p.hand.forEach((id, i) => { const c = cardEl(id, (prev[i] !== id ? ' new' : '') + (cbs[i] ? ' cb' : '')); if (cbs[i]) c.insertAdjacentHTML('beforeend', `<div class="cbt">COMBO・${comboFor(w, p, id).name}</div>`); c.dataset.slot = i; h.appendChild(c); });
      for (let i = p.hand.length; i < CFG.handMax; i++) { const e = document.createElement('div'); e.className = 'card empty'; const k = i === p.hand.length ? (p.energy % 1) : 0; e.innerHTML = `<svg class="ring" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" stroke="#333" stroke-width="4" fill="none"/><circle cx="22" cy="22" r="18" stroke="#5affb0" stroke-width="4" fill="none" stroke-dasharray="${(k * 113).toFixed(1)} 113" transform="rotate(-90 22 22)"/></svg>`; h.appendChild(e); }
    }
    this.radar(w, p, dt);
    this.alerts(G, w, p, dt);
    if (this.hintT > 0) { this.hintT -= dt; if (this.hintT <= 0) $('playhint').style.opacity = 0; }
    // phases
    if (w.phase === 'draft' && w.draft && w.draft[G.me] && !p.picked && this.pickedSec !== w.secShown) this.showDraft(w, p); else $('draft').classList.remove('on');
    if (!this.resShown && (w.phase === 'end' || (G.net && (p.busted || p.finished)))) { this.resShown = true; setTimeout(() => this.showResults(this.G.world, this.me() || p), 1200); }
  },
  alerts(G, w, p, dt) {
    const $ = this.$;
    $('hpbar').classList.toggle('inv', p.inv > 0);
    const sh = p.shield > 0 ? p.shield : 0; if (sh !== this.shN) { this.shN = sh; $('shieldp').innerHTML = '<i></i>'.repeat(sh); }
    // skill button: icon + conic cooldown ring
    const B = $('skillbtn'), sk = SKILLS[p.skill] ? p.skill : 'dash'; if (this.skId !== sk) { this.skId = sk; B.firstChild.innerHTML = SKILL_ICON[sk]; }
    const cd = Math.max(0, p.skillCd || 0), f = cd > 0 ? 1 - cd / SKILLS[sk].cd : 1; B.style.setProperty('--a', (f * 360).toFixed(0) + 'deg'); B.classList.toggle('cd', cd > 0); B.classList.toggle('ready', cd <= 0); B.lastChild.textContent = cd > 0 ? Math.ceil(cd) : '';
    // DANGER banner: a slow-mo banner stays while the slow-mo lasts; the others flash
    const lit = [p.tac, p.tac2].some(t => t && t.id === 'spotlight' && t.data && t.data.on); if (lit !== this.litOn) { this.litOn = lit; $('lockon').style.opacity = lit ? 1 : 0; }
    const D = $('danger'), A = $('darrow'); let showArrow = false;
    if (this.dzBan) {
      const b = this.dzBan; b.t -= dt; const live = b.slow ? (w.dz && w.dz.pid === G.me && !w.dz.out) : b.t > 0;
      if (!live && (!b.slow || b.t < 3.7)) { this.dzBan = null; D.style.opacity = 0; D.classList.remove('on'); }
      else if (G.scene.camera && Number.isFinite(b.x) && Number.isFinite(b.d) && p && b.d > p.d) { // off-screen threat ahead -> edge arrow
        const r = roadAt(b.d), v = (this._v = this._v || new THREE.Vector3()).set(b.x, (p.level === 1 && r.y2 != null ? r.y2 : r.y) + 1, -b.d).project(G.scene.camera); const behind = v.z > 1;
        if (behind || Math.abs(v.x) > 0.95 || Math.abs(v.y) > 0.95) { showArrow = true; let x = behind ? -v.x : v.x, y = behind ? -1 : v.y; const m = Math.max(Math.abs(x), Math.abs(y)) || 1; x /= m; y /= m;
          const px = (x * 0.5 + 0.5) * innerWidth, py = (-y * 0.5 + 0.5) * innerHeight; A.style.left = Math.max(24, Math.min(innerWidth - 24, px)) - 16 + 'px'; A.style.top = Math.max(60, Math.min(innerHeight - 200, py)) - 15 + 'px'; A.style.transform = `rotate(${Math.atan2(x, y)}rad)`; }
      }
    }
    A.style.display = showArrow ? 'block' : 'none';
    if (this.radioT > 0) { this.radioT -= dt; if (this.radioT <= 0) $('radio').style.opacity = 0; }
    // boss bar
    const u = bossOf(w), bb = $('bossbar');
    if (u && u.state !== 'wreck') { bb.style.display = ''; bb.querySelector('i').style.width = Math.max(0, u.hp / BOSS.hp * 100) + '%'; bb.classList.toggle('weak', u.weakT > 0);
      bb.querySelector('em').textContent = u.weakT > 0 ? 'WEAK ×3' : ['', 'Ⅰ', 'Ⅱ', 'Ⅲ'][u.phase] || ''; } else bb.style.display = 'none';
  },
  rule(sec) { const R = this.$('rule'); const wk = this.G.world && this.G.world.weather && this.G.world.weather[sec]; R.firstChild.textContent = (CFG.secName[sec] || '') + (wk && WEATHER_NAME[wk] ? '・' + WEATHER_NAME[wk] : ''); R.lastChild.textContent = SEC_RULE[sec] || ''; R.style.opacity = 1; clearTimeout(this.ruleT); this.ruleT = setTimeout(() => R.style.opacity = 0, 3800); },
  // rear radar: police behind you (and the ones closing in from ahead), so the chase is readable
  radar(w, p, dt) {
    const cv = this.$('radar'), g = cv.getContext('2d'), W = cv.width, H = cv.height; g.clearRect(0, 0, W, H);
    const mine = w.police.filter(u => u.target === p.pid && !u.dead && u.state !== 'wreck' && u.state !== 'leave');
    const behind = mine.filter(u => u.d < p.d + 6);
    this.radarFlash = Math.max(0, (this.radarFlash || 0) - dt);
    const show = behind.length > 0 || this.radarFlash > 0; cv.style.opacity = show ? 1 : 0.25;
    // cone
    g.save(); g.translate(W / 2, 14); const R = H - 18;
    const grd = g.createLinearGradient(0, 0, 0, R); grd.addColorStop(0, 'rgba(255,45,85,.28)'); grd.addColorStop(1, 'rgba(255,45,85,0)');
    g.fillStyle = grd; g.beginPath(); g.moveTo(-18, 0); g.lineTo(18, 0); g.lineTo(W / 2 - 4, R); g.lineTo(-W / 2 + 4, R); g.closePath(); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2; for (const k of [0.33, 0.66]) { g.beginPath(); g.moveTo(-18 - (W / 2 - 22) * k, R * k); g.lineTo(18 + (W / 2 - 22) * k, R * k); g.stroke(); }
    // me
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -10); g.lineTo(9, 8); g.lineTo(-9, 8); g.closePath(); g.fill();
    const tele = new Set(w.zones.filter(z => z.target === p.pid && z.tele > 0).map(z => z.owner)); for (const u of mine) if (u.missileT > 0 || u.ramT > 0 || u.tac) tele.add(u.id);
    let nearest = 1e9, firing = false;
    for (const u of behind) {
      const back = Math.max(0, p.d - u.d), k = Math.min(1, back / 120);
      const x = Math.max(-1, Math.min(1, (u.x - p.x) / 14)) * (18 + (W / 2 - 22) * k), y = 4 + R * k;
      const hot = tele.has(u.id), blink = (performance.now() / 120 | 0) % 2;
      g.fillStyle = hot ? (blink ? '#fff' : '#ff2d55') : u.flying ? '#ffd23f' : ((performance.now() / 250 | 0) % 2 ? '#ff2d55' : '#2d7bff');
      g.shadowColor = g.fillStyle; g.shadowBlur = 12; g.beginPath(); g.arc(x, y, hot ? 9 : u.flying ? 6 : 7, 0, 7); g.fill(); g.shadowBlur = 0;
      if (back < nearest) nearest = back; if (hot) firing = true;
    }
    g.restore();
    const T = this.$('radarT');
    if (behind.length) { T.textContent = firing ? "⚠ 後方開火！" : nearest < 6 ? `警車貼在旁邊！（共 ${behind.length} 台）` : `後方警車 ${behind.length} 台・最近 ${Math.round(nearest)} m`; T.style.opacity = 1; } else T.style.opacity = 0;
  },
  showDraft(w, p) {
    const $ = this.$; $('draftt').textContent = `${Math.ceil(w.draftT)} 秒後自動選第一張`;
    if ($('draft').classList.contains('on')) return;
    $('draft').classList.add('on'); $('draftsub').textContent = `第 ${w.secShown} 段完成`; [...$('draftskill').children].forEach(c => c.classList.toggle('sel', c.dataset.id === p.skill)); const box = $('draftcards'); box.innerHTML = '';
    w.draft[this.G.me].forEach((id, i) => { const c = cardEl(id); c.insertAdjacentHTML('beforeend', `<div class="ds">${CARD_TEXT[id]}</div>`); c.onclick = () => { this.G.pickQ = i; this.pickedSec = w.secShown; $('draft').classList.remove('on'); this.G.audio && this.G.audio.ui(); }; box.appendChild(c); });
  },
  v5rows(w, p) {
    const out = [], th = (p && p.stats && p.stats.tacHits) || {}; let best = null; for (const k in th) if (TAC_NAME[k] && (!best || th[k] > th[best])) best = k;
    if (best && th[best] > 0) out.push(['最常抓到你的戰術', `${TAC_NAME[best]} ${Math.round(th[best])} 次`]);
    if (w && w.bossSpawned) out.push(['擊落鐵鷹', p && p.stats && p.stats.boss ? '✓' : '✗']);
    return out;
  },
  showResults(w, p) {
    this.G.scene.lookBack = false; this.$('look').classList.remove('on');
    const $ = this.$, G = this.G; const N = (v) => Math.max(0, Math.round(Number(v) || 0));
    const r0 = w.result ? (w.result.ranking ? w.result.ranking.find(x => x.pid === G.me) || w.result : w.result) : { win: !!p.finished, time: p.finishT ?? w.t, nearMiss: p.stats.near, policeDown: p.stats.policeDown, maxWanted: p.stats.maxWanted, pedHits: p.stats.pedHits, hp: p.hp, sec: w.secShown, grade: 'B' };
    const r = { win: !!r0.win, grade: ['S', 'A', 'B', 'C'].includes(r0.grade) ? r0.grade : 'C', time: N(r0.time), nearMiss: N(r0.nearMiss), policeDown: N(r0.policeDown), maxWanted: Math.min(5, Math.max(1, N(r0.maxWanted))), pedHits: N(r0.pedHits), hp: N(r0.hp), sec: Math.min(5, N(r0.sec)) };
    const solo = w.players.length === 1; const place = w.result && w.result.ranking ? w.result.ranking.findIndex(x => x.pid === G.me) + 1 : (w.players.filter(q => q.finished && (q.finishT ?? 1e9) < (p.finishT ?? 1e9)).length + 1);
    $('restitle').textContent = r.win ? (solo ? '抵達港口' : `第 ${place} 名上船`) : '被捕';
    $('resgrade').textContent = r.win ? r.grade : 'BUSTED'; $('resgrade').style.color = r.win ? '#ffd23f' : '#ff3050'; $('resgrade').style.fontSize = r.win ? '84px' : '44px';
    $('reveal').style.display = r.win ? 'block' : 'none';
    $('reveal').textContent = '黑箱打開了：裡面是一顆還在跳的心臟。船上的手術室，已經等了一整夜。';
    $('resstats').innerHTML = [['時間', fmt(r.time)], ['抵達段數', `${(r.sec ?? 0) + 1} / 6`], ['讓警車翻車', r.policeDown], ['擦身', r.nearMiss], ['最高通緝', '★'.repeat(r.maxWanted || 1)], ['撞到行人', r.pedHits], ['車體', (r.hp ?? 0) + '%'], ['本局 combo', N(this.runCombos)], ['發現的 combo', `${this.found().length} / ${COMBOS.length}`], ...this.v5rows(w, p)].map(([a, b]) => `<span>${a}</span><b>${b}</b>`).join('');
    const lh = this.lastHit && SRC_NAME[this.lastHit.src] ? this.lastHit : null; let rg = '';
    if (!r.win && lh) { const cs = COUNTER[lh.src] || []; const had = cs.find(c => lh.hand.includes(c)); rg = `最後一擊：${SRC_NAME[lh.src] || lh.src}<br>可擋：${cs.map(c => `<span class="mini">${ICON[c]}</span>${CARDS[c].name}`).join('、')}` + (had ? `<br>當時手上有：${CARDS[had].name}` : ''); }
    $('regret').innerHTML = rg; $('regret').style.display = rg ? 'block' : 'none';
    $('res').classList.add('on'); $('hud').style.display = 'none';
    if (r.win) { try { const b = JSON.parse(localStorage.getItem('nc_best') || 'null'); const rank = (g) => 'CBAS'.indexOf(g); if (!b || rank(r.grade) > rank(b.grade) || (r.grade === b.grade && r.time < b.time)) localStorage.setItem('nc_best', JSON.stringify({ grade: r.grade, time: r.time })); } catch (e) {} }
    G.audio && G.audio.result(r.win);
  },
};
