// story.js — 故事線（故事線代理）
// 結構依 design.md §7：title, subtitle, beats, idle, echoes, ending, credits。
// beats：每個流程節點是一串依序播放的台詞；variants 是同一句的替換版本，
//        重玩時可從 [text, ...variants] 隨機挑一句（沒有 variants 的句子固定不換）。
// lanterns：每盞燈在哪個節點之後點亮（給玩法 B / 寫程式代理參考，可依地圖調整順序）。
// echoes：key 對應 world.lanterns[i].id（'L1'…'L7'）。scene 是給美術的畫面描述，
//         人影最多 3 個，全部做成半透明剪影；L7 另有一隻狐狸剪影，可直接用 Fox.glb 套回聲材質。
// 故事裡的雪、火、風、燈油都照現實走；只有回聲是刻意的超現實。

export const STORY = {
  title: '初雪燈',
  subtitle: '今年，也一起上山吧',

  lanterns: {
    L1: 'wind_ok',
    L2: 'scarf_back',
    L3: 'branch_clear',
    L4: 'bridge',
    L5: 'dug',
    L6: 'rest',
    L7: 'summit', // 山頂大燈：summit 台詞後點亮、回聲播完，再進 bell
  },

  beats: {
    intro: [
      { who: 'narration', text: '山腰的村子，今年也下了第一場雪。' },
      { who: 'narration', text: '窗子大多暗著。只有一間，還亮著燈。' },
    ],

    meet: [
      { who: 'keeper', text: '哎呀，是你。今年也來啦？',
        variants: ['又是你呀。鼻子都沾白了。', '來得正好，今年風大呢。'] },
      { who: 'keeper', text: '要上山點燈了。陪婆婆走一段？',
        variants: ['燈要一路點到山頂，一盞都不能少。'] },
    ],

    wind_fail: [
      { who: 'keeper', text: '唉，又熄了。',
        variants: ['風這麼大，火柴撐不住。', '再一根……又熄了。'] },
      { who: 'keeper', text: '手提燈的罩子可不敢開，一開就全滅。' },
    ],

    wind_ok: [
      { who: 'keeper', text: '好孩子，你知道要站風來的那邊。',
        variants: ['你擋著風呢。誰教你的？', '對，就這樣，別動喔。'] },
    ],

    scarf_lost: [
      { who: 'keeper', text: '啊，圍巾！',
        variants: ['哎，我的圍巾——', '風把它捲走了……'] },
    ],

    scarf_back: [
      { who: 'keeper', text: '謝謝你。這條可丟不得。',
        variants: ['叼回來啦。真乖。'] },
      { who: 'keeper', text: '當年織太長了，現在剛好圍兩圈。' },
    ],

    branch_block: [
      { who: 'keeper', text: '樹枝壓斷了。婆婆搬不動呢。',
        variants: ['雪一重，枝子就撐不住。', '這下可過不去了。'] },
    ],

    branch_clear: [
      { who: 'keeper', text: '力氣真大。以前這要三個人搬。',
        variants: ['好了，路通了。'] },
    ],

    bridge: [
      { who: 'keeper', text: '橋上結冰了，慢慢走。',
        variants: ['這橋，修過好幾回了。', '她小時候，最怕這座橋。'] },
      { who: 'keeper', text: '……沒事。走吧。' },
    ],

    buried: [
      { who: 'keeper', text: '咦，這盞呢？……被雪埋了。',
        variants: ['應該就在這附近才對。', '雪把它整個蓋住了。'] },
    ],

    dug: [
      { who: 'keeper', text: '找到了！你的鼻子真靈。',
        variants: ['在這裡。好孩子。'] },
      { who: 'keeper', text: '燈芯濕了，換一根就好。' },
    ],

    chimes: [
      { who: 'keeper', text: '那串風鈴，是村裡孩子掛的。',
        variants: ['好久沒聽它響了。', '風一吹，像有人在說話。'] },
    ],

    rest: [
      { who: 'keeper', text: '讓婆婆坐一下，腿不聽話了。',
        variants: ['歇一會兒。燈不會跑的。'] },
      { who: 'keeper', text: '以前這張椅子，坐兩個人剛好。' },
    ],

    summit: [
      { who: 'keeper', text: '到了。最後一盞。',
        variants: ['呼……總算到頂了。'] },
      { who: 'keeper', text: '山下那麼暗，大家都睡了吧。' },
      { who: 'keeper', text: '鐘，就讓你來敲吧。' },
    ],

    bell: [
      { who: 'keeper', text: '……聽，傳得好遠。',
        variants: ['好響。山下一定聽得到。'] },
    ],

    ending: [
      { who: 'narration', text: '鐘聲落進山谷裡。' },
      { who: 'narration', text: '過了好一會兒，遠遠的山下亮起一點燈。' },
      { who: 'narration', text: '然後一點，又一點。' },
      { who: 'keeper', text: '……看到了啊。',
        variants: ['……都還醒著呢。'] },
      { who: 'keeper', text: '大家都還記得往上看。' },
      { who: 'narration', text: '雪停了。' },
      { who: 'keeper', text: '明年，也要來喔。' }, // 刻意與 L7 回聲同一句，不要加 variants
      { who: 'narration', text: '一人一狐，在燈旁坐了很久。' },
    ],
  },

  idle: {
    // 狐狸離她太遠
    foxFar: [
      '別跑太遠，天要黑了。',
      '喂——跑哪兒去啦？',
      '看得見燈就好，別走丟。',
      '跑那麼快，婆婆追不上喔。',
    ],
    // 狐狸對她叫（呼喚鍵）
    foxCall: [
      '好好，聽到了。',
      '叫什麼呢？我在這兒。',
      '知道啦，這就來。',
      '你也冷了吧。',
    ],
    // 她停下來等狐狸，或等狐狸去做某件事
    waiting: [
      '不急，慢慢來。',
      '婆婆在這兒等你。',
      '看到什麼了？',
      '去吧，看完再回來。',
    ],
    // 雪下得很大的時候
    heavySnow: [
      '雪大了。耳朵縮起來吧。',
      '這雪，下得跟那年一樣。',
      '眼睛都快睜不開了。',
      '再走一段就好。',
    ],
    // 一盞燈點亮之後（沒有專屬台詞時可用）
    lit: [
      '亮了。',
      '好，下一盞。',
      '這盞也亮了。',
    ],
  },

  echoes: {
    L1: {
      caption: '站到風來的那一邊。',
      scene: '燈籠前，一個高大的男人單膝跪著，雙手攏住一根剛劃亮的火柴。一個約六歲的小女孩穿著大一號的連帽斗篷，站在他上風處，把斗篷兩邊張開替他擋風。（2 個人影）',
    },
    L2: {
      caption: '織太長了啦。',
      scene: '年輕女子踮著腳，把一條很長的圍巾往年輕男子脖子上繞，已經繞了兩圈，尾端還垂到膝蓋。男子低頭笑，一手提著手提燈。圍巾的形狀要清楚（之後 L6 會再出現）。（2 個人影）',
    },
    L3: {
      caption: '一、二——起！',
      scene: '三個村人合力扛起一根粗樹幹：前面一個彎腰抬起樹頭，後面兩個並肩抬著，身子往後仰。旁邊雪地插著一支竹掃帚。熱鬧、有力的姿勢。（3 個人影）',
    },
    L4: {
      caption: '抓緊，別往下看。',
      scene: '木橋上，一個男人背著一個小女孩過橋，小女孩雙手摟著他脖子，臉埋在他背上。一個年輕婦人走在前面，側身回頭，把手提燈舉高照路。（3 個人影）',
    },
    L5: {
      caption: '到了山下，記得往上看。',
      scene: '一個中年婦人蹲在雪裡，用雙手撥開燈籠頂上的雪。一個年輕女子站在她旁邊，背著鼓鼓的大行囊，提燈替她照著，臉朝山下的方向。（2 個人影）',
    },
    L6: {
      caption: '',
      scene: '半山的長椅上，兩個老人並肩坐著，左邊那個把頭輕輕靠在右邊那個的肩上。兩人中間的椅面放著一盞手提燈。右邊的老人圍著 L2 那條長圍巾（繞兩圈）。雪落在他們肩上，兩人都不動。（2 個人影）',
    },
    L7: {
      caption: '明年也要來喔。',
      scene: '山頂老樹下，L1 那個穿大斗篷的小女孩蹲著，向前伸出一隻手；她面前一隻小狐狸端坐著，沒有逃開（狐狸剪影可直接用 Fox.glb，大小與玩家的狐狸相同）。L1 那個男人站在後面，一手拉著鐘繩，回頭看著小女孩和狐狸。（2 個人影 + 1 隻狐狸）',
    },
  },

  // 山下燈火亮完、beats.ending 播完之後，淡入的收尾字卡
  ending: [
    '今年的燈，點完了。',
  ],

  // 片尾製作名單最前面的幾行；素材授權清單由 assets/credits.json 提供
  credits: [
    '故事、程式、美術、音效：AI 協作製作',
    '素材來源與授權，見下方清單',
    '謝謝你陪她走這一段。',
  ],
};
