// 解析度自動調整：跑不動就降，順了一陣子就試著升回來；升了又卡，就等久一點再試，才不會忽清忽糊。
export class Sharp {
  constructor() { this.k = 1; this.slow = 0; this.good = 0; this.wait = 60; this.hold = 0; this.tried = 9e9; }
  // 每 90 格看一次：m 是這 90 格裡中間那一格花幾秒，T 是這 90 格一共幾秒。回傳 true 代表要換解析度
  see(m, T) {
    this.hold = Math.max(0, this.hold - T); this.tried += T;
    if (m > .021) { this.good = 0; if (this.k <= .55 || ++this.slow < 2) return false; this.slow = 0; if (this.tried < 20) { this.hold = this.wait; this.wait = Math.min(480, this.wait * 2); } this.k = Math.max(.52, this.k * .85); return true; } // 剛升完 20 秒內又卡：這台電腦撐不住，下次隔更久
    this.slow = 0; if (this.k >= 1 || m > .0178 || this.hold > 0) { this.good = 0; return false; }
    if ((this.good += T) < 10) return false; this.good = 0; this.tried = 0; this.k = Math.min(1, this.k / .85); if (this.k > .97) this.k = 1; return true;
  }
}
