# 小遊戲集

YoyoCc 和 Claude 一起做的瀏覽器小遊戲。

## 3D 遊戲

| 遊戲 | 內容 |
|---|---|
| [停擺](games/the-stop/) | 俯視角 3D 動作冒險，從序章打到第五關，有四個頭目。 |
| [水底的樓層](games/underwater-floors/) | 走不完的室內泳池，第一人稱慢慢逛。 |
| [倒影湖](games/mirror-lake/) | 夜裡划著小船在湖上前進，沿路的燈一盞盞亮起。 |
| [初雪燈](games/first-snow-lantern/) | 初雪的夜裡，一隻紅狐狸陪著守燈的奶奶走上雪坡，一盞一盞點亮七盞燈，最後敲響山頂的鐘。 |
| [飆車牌局](games/neon-chase/) | 拖動轉向、甩出卡牌，在警車和直升機的追擊下把一個黑箱送到港口。 |
| [森林生態圈](games/forest-ecosystem/) | 一座會自己運轉的森林：草、兔子、鹿、狐狸、狼和鷹互相影響，數量會起起落落。 |
| [活著的山](games/living-mountain/) | 會動的山，五個玩法試作。 |

## 2D 遊戲

| 遊戲 | 內容 |
|---|---|
| [守火線](games/fireline/) | 山火往村子燒過來，劃線指揮守火人砍出防火線。 |
| [飛符](games/flying-talisman/) | 把符拖到水墨戰場上丟出去，兩種元素碰在一起就起反應。 |
| [燼冠傳說](games/ember-crown/) | 帶三位英雄進多層地城的卡牌戰棋，收集三片燼冠碎片，對抗怪物和兩支電腦隊伍。 |
| [時光郵局](games/time-post-office/) | 每一回合把一封信寄到未來，越久越有力的心理戰。 |
| [叢林槍戰](games/jungle-gunfight/) | 俯視角射擊，一波一波撐下去，每五波出現一個 BOSS，中間可以進商店買裝備。 |
| [回聲深淵](games/echo-abyss/) | 漆黑的海溝底，發出聲納才看得見四周，但每一聲都會吵醒深海裡的東西。 |
| [漲潮之前](games/before-high-tide/) | 潮水要淹掉小島了，把漂來的東西一樣一樣疊上去，撐到救援船來。 |
| [王牌左輪：命運彈匣](games/ace-revolver/) | 六發彈巢，實彈和空包隨機，先出戰術牌再開一槍。 |
| [骰子廚房](games/dice-kitchen/) | 擲五顆食材骰，趕在客人耐心用完前湊出他們點的菜。 |

## 怎麼玩

1. 按這一頁上方綠色的 **Code**，選 **Download ZIP**，下載後解壓縮。
2. 在解壓縮的資料夾裡打開終端機，執行 `python3 -m http.server 8000`。
3. 用瀏覽器打開 http://localhost:8000/portfolio/ ，從作品頁挑遊戲；其他遊戲在 http://localhost:8000/games/ 。

不能直接點兩下 `index.html` 開，因為瀏覽器會擋住部分遊戲的檔案。有幾款支援線上連線，但連線只有在 claude.ai 上才能用。

## 素材與授權

用到的 three.js 是 MIT 授權。其他外來的模型、錄音和 HDRI 都寫在各遊戲的說明裡，部分文字使用 Google Fonts 字型。
