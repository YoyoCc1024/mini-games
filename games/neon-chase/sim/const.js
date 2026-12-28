// Every tunable number lives here (Task 8 tunes only this file).
export const DT = 1 / 60;
export const CFG = {
  secLen: [5000, 5600, 5200, 5600, 5600, 6000],
  secName: ['霓虹市區大道', '高架橋', '跨江隧道', '貨櫃碼頭', '機場聯絡道', '跨海大橋'],
  v0: 31, vMax: 46, accel: 0.9, vRecover: 1.4,
  steerSpeed: 12, steerResp: 0.12, curveDrift: 0.3, scrapeSlow: 14, scrapeDmg: 3,
  halfW: 8.5, carW: 2.0, carLen: 4.6, edgePad: 0.9,
  // collisions / skid
  skidTime: 1.6, skidTimeStack: 2.4, crashDmg: 4, crashSlow: 0.7,
  skidSteerK: 0.35, skidWobble: 0.6, skidFreq: 9,
  nearMin: 1.0, nearMax: 2.2, nearEnergy: 0.34,
  // traffic
  trafficAhead: 200, trafficMin: 4, trafficMax: 9, trafficVmin: 16, trafficVmax: 30,
  blinkTime: 0.8, carrierEvery: 600,
  // peds
  crossGapMin: 380, crossGapMax: 520, pedSpeed: 1.4, pedFlee: 4, hornRange: 45, pedTumble: 1.2,
  // air
  g: 22, rampVyK: 0.38, rampMinSpeed: 30, airSteerK: 0.5, upperH: 4.5, deckClear: 1.4, hardLandYaw: 0.35,
  // police
  teleMin: 0.6, maxGround: 5, wantedDecay: 15, policeCatch: 9, loseDist: 130, loseBonus: 5, policeRespawn: 3, chainWindow: 3,
  dmg: { bullet: 2, strafe: 2, missile: 13, shock: 7, ram: 7, block: 12 }, policeCoolMul: 1.25, pick: { gapMin: 400, gapMax: 600, repair: 25, risky: 0.3, r: 2.2, magnetR: 20 }, finaleMinWanted: 3, inv: { small: 1.0, big: 1.5 },
  spikeSkid: 2.0,
  // cards
  comboWindow: 3, weatherDrift: { clear: 1, drizzle: 1.08, storm: 1.12, fog: 1, snow: 1.15 },
  handMax: 3, burnBoost: 15, burnTime: 2.5, drawEnergy: 1,
  startDeck: ['nitro', 'nitro', 'mg', 'jet', 'net', 'holo', 'shotgun', 'missile'],
  // run
  slowScale: 0.28, slowTime: 1.5, slowLead: 1.2, reactLead: 0.9, danger: { lead: 0.9, scale: 0.35, easeIn: 0.15, easeOut: 0.25, maxReal: 2.5, gap: 6, bullet: 3 }, nearPerReact: 3,
  feverNear: 5, feverWindow: 10, feverTime: 6, draftHeal: 30,
};
