# 活著的山

會動的山，第一人稱 3D。這裡是五個玩法試作（灰盒），還不是完成的遊戲。

| 資料夾 | 名稱 | 內容 |
|---|---|---|
| [1-cliff-greybox](1-cliff-greybox/) | 灰盒第一輪 | 第一人稱爬一面 74 公尺高的岩壁，山偶爾會動。 |
| [2-small-hill](2-small-hill/) | 試爬小山 | 約 23 公尺的小山，每一面岩石都能抓，外傾的和洞頂的也可以。 |
| [3-lift-the-heart](3-lift-the-heart/) | 舉心 | 舉起心石，石頭會朝它伸出來，再抓著石頭往上爬。 |
| [4-call-the-mountain-v1](4-call-the-mountain-v1/) | 喚山 第 1 版 | 叫山隆起把自己拋上去，對付讓山生病的病魔。 |
| [5-call-the-mountain-v2](5-call-the-mountain-v2/) | 喚山 第 2 版（整區版） | 把喚山拉長成一整區的路，也是目前最新的版本。 |

## 怎麼玩

每一版的按鍵都寫在開始畫面上。每個資料夾裡的 `開發筆記.md` 有做法和測試方式。

## 怎麼打開

在專案最上層執行 `python3 -m http.server 8000`，再用瀏覽器打開 http://localhost:8000/games/living-mountain/5-call-the-mountain-v2/ 。 要玩別版就換掉最後的資料夾名稱。

## 素材與授權

- three.js 0.187.0（MIT，授權全文在各版的 `vendor/three-LICENSE.txt`）
- 磨石錄音：Freesound 的 [stone_sliding](https://freesound.org/people/Rooms_Boxes/sounds/424169/)，作者 Rooms_Boxes（CC0），用在試爬小山之後的各版
- 喚山第 2 版的石頭、泥水、撞擊和風聲：rubberduck、Kenney Impact Sounds、Ben Burnes（都是 CC0）
