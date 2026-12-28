// 各章節的配色
import { PAL } from '../gfx.js';
export const THEMES = {
  workshop: { floor: 0x7a5a44, floorAlt: 0x8e6a48, altStyle: 'planks', cliff: 0x2e2234, grout: 0x3a2a2a, wall: 0x5a4660, wallColors: [0x6a5070, 0x5e4a6a, 0x705a78],
    wallH: 3.4, wallVar: 0.2, roof: null, cap: 0x3a2a3a, trim: PAL.brass, parapet: 0x5a4a5a, edge: 0xb08a5a, water: 0x2a4a8a, timber: 0x3a2418, lit: 0.8,
    fog: 0x15183a, fogNear: 24, fogFar: 60, hemiSky: 0xa08aff, hemiGround: 0x5a3a30, hemiI: 1.1, moonI: 0.9, embers: [0xffd890, 0xfff0c0] },
  market: { floor: 0x8e8088, floorAlt: 0x8a5e40, altStyle: 'planks', cobble: true, cliff: 0x2a2444, grout: 0x2e2a44,
    wall: 0xb89a8a, wallColors: [0xc98f7a, 0xd8b98a, 0x8fa8b8, 0xb88aa8, 0xa0a0c8, 0xc8a0a0], wallH: 4.2, wallVar: 2.2, roof: 0x7a2a3e, timber: 0x3a2418,
    trim: PAL.brass, parapet: 0x8a7a8a, edge: 0xc9b48a, stoneBand: 0x4a4466, water: 0x2a4a8a, lit: 0.65,
    lanterns: true, lanternColors: [0xff5f6a, 0xffb347, 0xff7ab0, 0xffd86a], awnings: [0xb03a4a, 0x2a6a7a, 0xd09a3a, 0x6a3a8a],
    fog: 0x1c1d4a, fogNear: 26, fogFar: 66, skyLow: 0x7a2a5a, hemiSky: 0x9a90ff, hemiGround: 0x7a4a40, hemiI: 1.1, moonI: 1.1, embers: [0xff4fa3, 0xffc94a, 0xff7a4a, 0xfff0c0] },
  canal: { floor: 0x6a7c8c, floorAlt: 0x7a5e44, altStyle: 'planks', cobble: true, cliff: 0x1e2a44, grout: 0x1e2a3e,
    wall: 0x7a9aa8, wallColors: [0x7a9aa8, 0x8ab0a0, 0x9aa0b8, 0xa8b8c0, 0x6a8a9a], wallH: 4, wallVar: 1.6, roof: 0x2a4a5a, timber: 0x2a2a30,
    trim: PAL.copper, parapet: 0x6a7a8a, edge: 0xb0b8c0, stoneBand: 0x3a4a5a, water: 0x1e5a8a, waterGlow: 0x0a3060, lit: 0.5,
    lanterns: true, lanternPhase: 1, lanternColors: [0x8fe8ff, 0xffd86a, 0xb0f0d0],
    fog: 0x13243e, fogNear: 26, fogFar: 66, hemiSky: 0x7ab0ff, hemiGround: 0x3a4a4a, skyMid: 0x18325a, skyLow: 0x2a4a6a, moonI: 1.2, embers: [0x7fe6ee, 0xb0f0d0, 0xffffff] },
  tower: { floor: 0x8a6e50, floorAlt: 0x6a5a6a, cliff: 0x2e2238, grout: 0x3a2a2a, wall: 0x6a5468, wallColors: [0x6a5468, 0x7a5e5a, 0x5e5070],
    wallH: 4.4, wallVar: 0.6, roof: null, cap: 0x3a2a3a, trim: PAL.brass, parapet: 0x6a5468, edge: 0xd9a441, timber: 0x3a2418, lit: 0.35,
    fog: 0x1c1430, fogNear: 26, fogFar: 70, hemiSky: 0xffb08a, hemiGround: 0x3a2040, skyMid: 0x3a1c4a, skyLow: 0x7a3a4a, moonC: 0xffd2b0, moonI: 1.25, embers: [0xffc94a, 0xff9a5a, 0xfff0c0] },
  heart: { floor: 0x4a4680, floorAlt: 0x6a5aa0, cliff: 0x1a1838, grout: 0x1a1838, wall: 0x2e2a5a, wallColors: [0x2e2a5a, 0x3a3470],
    wallH: 4.5, wallVar: 1, roof: null, cap: 0x1a1838, trim: 0x9fe8ff, parapet: 0x3a3470, edge: 0x9fe8ff, timber: 0x1a1838, lit: 0.1,
    fog: 0x0e0f2a, fogNear: 28, fogFar: 76, hemiSky: 0x8ff0ff, hemiGround: 0x2a1a50, skyTop: 0x04050f, skyMid: 0x101440, skyLow: 0x2a1a5a, moonC: 0xbff6ff, embers: [0x9ff0ff, 0xffffff, 0xb07aff] },
};
