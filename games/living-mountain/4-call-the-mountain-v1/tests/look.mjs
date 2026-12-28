// 沿中線看高度，並畫一張從上往下的高度圖
import { base, BOX } from '../js/land.js'; for (let z = 62; z >= -80; z -= 3) console.log(z, [-24, -12, 0, 12, 24].map(x => base(x, z).toFixed(1)).join('  '));
