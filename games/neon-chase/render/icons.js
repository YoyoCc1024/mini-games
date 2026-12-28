// Card icons (SVG, 64×64 viewBox). Drawn shapes, no text on the face.
const S = (body) => `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const car = (x = 32, y = 40, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-14 4h28v-6l-5-7h-18l-5 7z" fill="currentColor" fill-opacity=".25"/><circle cx="-8" cy="5" r="3" fill="currentColor"/><circle cx="8" cy="5" r="3" fill="currentColor"/></g>`;
export const ICON = {
  mg: S(`${car(32, 46)}<path d="M24 34v-8h16v8"/><path d="M40 28h16M40 31h14M40 25h14" stroke-width="2.6"/><path d="M58 22l4-3M58 28h5M58 33l4 3" stroke-width="2"/>`),
  missile: S(`<path d="M10 54L44 20" stroke-width="5"/><path d="M44 20l10-10 0 12z" fill="currentColor"/><path d="M14 44l-6 2 4 4M20 50l-2 6 4-4"/><path d="M8 58l6-6" stroke-dasharray="2 4"/><circle cx="52" cy="12" r="3" fill="currentColor"/>`),
  shotgun: S(`${car(32, 36, 0.9)}<path d="M14 34l-10-8M14 36H2M14 38l-10 8M50 34l10-8M50 36h12M50 38l10 8" stroke-width="2.6"/><circle cx="4" cy="24" r="2" fill="currentColor"/><circle cx="60" cy="24" r="2" fill="currentColor"/>`),
  net: S(`<circle cx="32" cy="32" r="22"/><path d="M14 22h36M10 32h44M14 42h36M22 14v36M32 10v44M42 14v36" stroke-width="2"/><path d="M32 4l3 4h-6z" fill="currentColor"/>`),
  mines: S(`<ellipse cx="32" cy="38" rx="18" ry="8" fill="currentColor" fill-opacity=".25"/><path d="M14 38v-4c0-4 8-8 18-8s18 4 18 8v4"/><circle cx="32" cy="26" r="3" fill="currentColor"/><path d="M32 18v-6M24 20l-3-5M40 20l3-5"/>`),
  firebomb: S(`<path d="M26 26h12v24a6 6 0 0 1-12 0z" fill="currentColor" fill-opacity=".25"/><path d="M28 26v-6h8v6"/><path d="M32 18c-4-5 2-8 0-14 6 4 7 9 3 13" fill="currentColor"/><path d="M14 56c4-6 8-4 10-8M50 56c-4-6-8-4-10-8"/>`),
  flare: S(`<circle cx="32" cy="32" r="6" fill="currentColor"/><path d="M32 6v12M32 46v12M6 32h12M46 32h12M14 14l8 8M42 42l8 8M50 14l-8 8M22 42l-8 8"/>`),
  railgun: S(`<path d="M6 36h20" stroke-width="6"/><path d="M26 30h32v12H26z" fill="currentColor" fill-opacity=".25"/><path d="M30 36l6-6 6 12 6-12 6 6" stroke-width="2.4"/><circle cx="10" cy="36" r="5" fill="currentColor"/>`),
  jet: S(`${car(32, 26)}<path d="M24 36c-2 8 2 12 0 20M32 36c-2 10 2 14 0 22M40 36c-2 8 2 12 0 20" stroke-width="2.6"/><path d="M32 4l-6 8h12z" fill="currentColor"/>`),
  ramp: S(`<path d="M6 50h52L58 26z" fill="currentColor" fill-opacity=".25"/><path d="M6 50L58 26v24"/><path d="M18 18c10-12 24-12 34-2" stroke-dasharray="3 4"/><path d="M52 16l-1-7 7 4z" fill="currentColor"/>`),
  skyhook: S(`<path d="M32 4v26"/><path d="M32 30c-8 0-8 10 0 10s8-6 6-8"/>${car(32, 54, 0.9)}<path d="M18 6h28" stroke-width="5"/>`),
  grapple: S(`${car(18, 46, 0.8)}<path d="M28 38L50 16" stroke-dasharray="3 3"/><path d="M50 16l6-2-2 6M50 16l-2-6 6 2M50 16l2 6" stroke-width="2.6"/>`),
  carjack: S(`${car(18, 24, 0.75)}${car(46, 50, 0.75)}<path d="M30 20c12 0 16 8 16 16" /><path d="M42 32l4 6 4-6" /><path d="M34 52c-12 0-16-8-16-16"/><path d="M22 40l-4-6-4 6"/>`),
  nitro: S(`<rect x="22" y="14" width="20" height="40" rx="8" fill="currentColor" fill-opacity=".25"/><path d="M28 14v-6h8v6"/><path d="M34 22l-8 14h10l-6 12" stroke-width="3.6"/>`),
  holo: S(`${car(24, 40)}<g opacity=".55" stroke-dasharray="3 3">${car(44, 30)}</g><path d="M38 52l12-4" stroke-dasharray="2 4"/>`),
  emp: S(`<circle cx="32" cy="32" r="24" stroke-dasharray="4 4"/><circle cx="32" cy="32" r="14"/><path d="M36 18l-10 16h10l-6 12" stroke-width="3.6"/>`),
  rewind: S(`<path d="M14 32a18 18 0 1 0 6-13"/><path d="M8 12l12 7-10 8" fill="currentColor"/><path d="M32 22v11l8 5"/>`),
  fakecall: S(`<rect x="20" y="22" width="24" height="34" rx="4" fill="currentColor" fill-opacity=".25"/><path d="M38 22V6"/><path d="M26 30h12M26 36h12"/><path d="M48 12c4 4 4 10 0 14M54 8c7 7 7 18 0 24" stroke-width="2.6"/><path d="M14 44l4 4 8-8" stroke="#ff4060"/>`),
  fullthrottle: S(`<path d="M10 46a22 22 0 1 1 44 0"/><path d="M32 46L50 26" stroke-width="5"/><circle cx="32" cy="46" r="4" fill="currentColor"/><path d="M14 46h6M44 46h6M32 24v6M18 32l4 4M46 32l-4 4"/>`),
};
export const CARD_TEXT = {
  mg: '車頂機槍，自動掃射最近的警車 3 秒', missile: '追蹤飛彈，一發打爆一台警車或直升機', shotgun: '往兩側噴散彈，旁邊的警車打滑',
  net: '往後射電網，網住的警車熄火擋路', mines: '往後撒一排地雷', firebomb: '往後丟燃燒彈，路面一片火海',
  flare: '熱焰干擾，飛彈和無人機全部偏掉', railgun: '蓄力 1 秒，往前貫穿一路的車', jet: '車底噴射，直接往上噴',
  ramp: '在拖到的位置升起坡道；高架段飛上上層，地面警車就打不到你', skyhook: '直升機把車吊起來飛過一段', grapple: '勾住警車甩去撞護欄；沒目標就彈射前衝',
  carjack: '跳到旁邊的車上搶過來開', nitro: '大加速 4 秒、撞開小車；警車追不上，甩遠就放棄追你。彎道會更難抓', holo: '放出假車，警察去追假的',
  emp: '周圍全部熄火，飛彈失靈', rewind: '時間倒回 3 秒（每段一次）', fakecall: '假警報，一半警察掉頭',
  fullthrottle: '回血＋全速衝刺',
};
// one-glance purpose shown on every card in hand: what threat it answers
export const PURPOSE = {
  mg: '打身邊警車', missile: '打直升機・裝甲', shotgun: '打兩側貼車', net: '打後方追兵', mines: '打後方追兵', firebomb: '打後方追兵',
  flare: '擋飛彈・電擊', railgun: '清空前方', jet: '跳過彈道', ramp: '飛上高架', skyhook: '飛越一大段', grapple: '甩飛警車',
  carjack: '硬闖車陣', nitro: '甩掉追兵', holo: '騙走子彈', emp: '全場熄火', rewind: '救命', fakecall: '追兵減半', fullthrottle: '回血衝刺',
};
export const NO_TARGET = '沒有警察時：加速並撞開前車';
// active skills (v5)
export const SKILL_ICON = {
  repair: S(`<path d="M40 8a12 12 0 0 0-11 16L10 43a5 5 0 0 0 7 7l19-19a12 12 0 0 0 16-11l-7 4-6-2-2-6z" fill="currentColor" fill-opacity=".25"/><path d="M48 44v12M42 50h12" stroke-width="3.6"/>`),
  dash: S(`${car(36, 38)}<path d="M4 30h14M8 38h10M4 46h14" stroke-width="2.6"/><path d="M52 20l8 8-8 8" />`),
  shield: S(`<path d="M32 6l20 8v14c0 14-9 24-20 30C21 52 12 42 12 28V14z" fill="currentColor" fill-opacity=".25"/><path d="M24 32l6 6 12-12" stroke-width="3.6"/>`),
  bullet: S(`<circle cx="32" cy="34" r="22"/><path d="M32 34V18M32 34l10 6" stroke-width="3.6"/><path d="M24 4h16M32 4v8"/>`),
  magnet: S(`<path d="M16 10v20a16 16 0 0 0 32 0V10" stroke-width="8" stroke-linecap="butt"/><path d="M12 10h8M44 10h8" stroke="#fff" stroke-width="8" stroke-linecap="butt"/><path d="M26 56l6-6 6 6" stroke-width="2.6"/>`),
  shock: S(`<circle cx="32" cy="32" r="8" fill="currentColor"/><circle cx="32" cy="32" r="17" stroke-dasharray="5 4"/><circle cx="32" cy="32" r="27" stroke-dasharray="3 6" opacity=".6"/>`),
};
export const SKILL_TEXT = {
  repair: '1.5 秒修回 30 車體', dash: '往轉向方向瞬移 4 m，0.5 秒無敵', shield: '擋下接下來 2 次傷害（8 秒）',
  bullet: '單人：世界變慢 3 秒；多人：瞄你的攻擊凍結 3 秒', magnet: '吸走 20 m 內的補給，前方掉一個卡牌箱', shock: '震開身邊的車，地面警車打滑',
};
