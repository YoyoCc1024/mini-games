// Shared constants and tunables for the 守火線 sim. All balance numbers live in CFG
// so tuning rounds touch one place. See NOTES.md for the meaning of each field.

export const W = 11, H = 17, N = W * H;
export const DT = 0.05;            // sim step (s), 20Hz agents
export const FIRE_EVERY = 2;       // fire ticks every 2 steps (10Hz)
export const FDT = DT * FIRE_EVERY;

// cell types
export const T = {
  GRASS: 0, BRUSH: 1, PINE: 2, BROAD: 3, ROCK: 4, WATER: 5, RIVER: 6, DIRT: 7,
  BLACK: 8, HOUSE: 9, BRIDGE: 10, LOGB: 11, ROAD: 12, SAND: 13, WELL: 14, SHED: 15,
};
export const TNAME = Object.keys(T);

// fire state
export const FS = { NONE: 0, BURN: 1, EMBER: 2 };

// ignition cause codes (ign.cause)
export const CAUSE = { NONE: 0, SPREAD: 1, SPOT: 2, LIGHTNING: 3, BACKFIRE: 4, GAS: 5, EDGE: 6 };
export const CAUSE_NAME = ['none', 'spread', 'spot', 'lightning', 'backfire', 'gas', 'edge'];

// loss labels (objective tags shown in game, DESIGN 3.1 / 5.7)
export const LABEL = {
  gap: '缺口', spot: '飛火', wind: '風向', backfire: '逆火', lightning: '雷擊',
  smoke: '嗆煙', timeout: '超時', down: '倒下', gas: '爆炸', noline: '無防線',
};

// 4-neighbour directions: N E S W (wind.dir uses the same index = direction it blows TOWARD)
export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
export const DX8 = [0, 1, 1, 1, 0, -1, -1, -1], DY8 = [-1, -1, 0, 1, 1, 1, 0, -1];

export const BURNABLE = new Uint8Array(16);
for (const t of [T.GRASS, T.BRUSH, T.PINE, T.BROAD, T.HOUSE, T.BRIDGE, T.LOGB, T.SHED]) BURNABLE[t] = 1;
export const VEG = new Uint8Array(16);
for (const t of [T.GRASS, T.BRUSH, T.PINE, T.BROAD]) VEG[t] = 1;

export const TOOLS = ['water', 'torch', 'saw', 'flare'];

export const CFG = {
  // ---- fire (DESIGN 3.4) ----
  fireK: 0.33,                                 // global spread speed multiplier (tuning knob)
  ign: { 0: 0.6, 1: 1.2, 2: 2.0, 3: 3.0, 9: 2.5, 10: 2.0, 11: 1.5, 15: 2.5 },   // base ignition time (s)
  burnBase: { 0: 3, 1: 5, 2: 8, 3: 9, 9: 12, 10: 6, 11: 5, 15: 8 },           // spec burn duration (s)
  burnK: 2.3,                                  // burn duration multiplier (keeps ign/burn ratio when fireK < 1)
  burn: null,
  ember: 4,
  upMul: 2, downMul: 0.5, rushMul: 4,          // slope; uphill+downwind at least rushMul
  windFwd: 0.6, windBack: 0.3,                 // downwind ×(1+0.6w), upwind ×0.3
  heatDecay: 0.05,                             // /s when no burning neighbour
  crownAge: 3.6, spotEvery: 2.3, spotHeat: 1.0,
  dryBase: 20, dryPerWind: 4,                  // wet dries in (20 - 4w) s
  fireDry: 0.1,                                // extra drying /s next to fire
  creekWet: 0.6, broadWet: 0.4, flowWet: 0.5,
  bfRange: 5, bfToward: 3, bfAway: 0.3,
    gasFuse: 1.2,
  // ---- agents ----
  keeperSpeed: 1.3,                            // cells / s on open ground
  villMul: 0.18,                               // villager speed = villMul × keeper (DESIGN 10.2: 0.18, never < 0.16)
  villRoadMul: 1.3,                            // villagers on dirt lines / black ground ×1.3 (DESIGN 10.1 R1)
  walkMul: { 0: 1, 1: 0.75, 2: 0.6, 3: 0.6, 5: 0.5, 9: 1, 10: 1, 11: 0.8, 14: 1, 15: 1 }, // terrain speed (others 1)
  cut: { 0: 0.08, 1: 0.18, 2: 0.35, 3: 0.30 },
  streakStep: 0.08, streakMin: 0.5, streakReset: 1.0,
  smokeCutMul: 0.6,
  sawSpeed: 1.5,
  keeperDown: 5, wetStatus: 8,
  smokeMax: 6, villDownT: 8, panicR: 3,
  offTrail: [6, 8, 10, 9],                    // villager route cost off trail/dirt: grass, brush, forest, water
  panicT: 6,
  villStopHeat: 0.3,
  knockR: 1, reviveR: 1,
  familyGap: 0.6,
  // ---- tools ----
  toolMax: { water: 12, torch: 8, saw: 14, flare: 1 },
  flareLen: 7, flareDelay: 3,
  // ---- segments (DESIGN 3.8) ----
  segLimit: [210, 225, 210],
  campT: 20,
  segIntro: 2.2,                               // 1.2 s camera slide + 1 s title card (DESIGN 2, 5.6)
  bellT: 40,
  segWind: [1, 2, 2],
  stormT: 100, stormWarn: 15,                 // v1.2 11.4: seg 3 act 2 (firestorm) at 1:40, warned from 1:25
  winPct: 0.55,
  exitSaveR: 2,
  ferryCap: 4, ferryTrip: 30, ferryWait: 1.5, ferryStart: 120, dawnMin: 180,   // v1.2: first ferry 2:00; dawn jump never before 2:40   // ferry shuttles during the climax (last 80 s)
  houses: [2, 4, 3], famSizes: [[2, 3], [2, 2, 3, 2], [2, 2, 2]],   // v1.1 knob 3: segment 2 has 4 houses (20 villagers)
  // fire entry (top edge, seg2/3 also a side), times in seconds of segment time
  entry: [
    { top: [6, 20, 30], side: [] },                     // v1.1 knob 2: +1 source, 4 s earlier
    { top: [19, 30], side: [40] },
    { top: [], side: [8, 22], storm: true },     // v1.2 11.4: act 1 = one side, lower half; act 2 = whole top edge at stormT
  ],
  windChanges: [[50], [50, 130], []],
  bolts: [[58, 140], [60, 120], []],              // seg 1 lightning at ~0:58 so a first game sees it (segments are shorter with v1.1 villagers)
  boltEveryStorm: 12, emberEvery: 4, emberMp: [1, 1, 1.25, 1.5], emberWarn: 1.2, emberReach: 16,   // v1.2: storm bolts every 12 s; ember rain 1-2 every 4 s, warned 1.2 s
  act1Fire: 0.65, act1Along: 0, stormBurnMul: 2, stormSmokeReach: 6,                                        // v1.2: seg 3 act 1 fire speed factor (until the storm)
  upperFuel: 0.6, upperBurnMax: 0.15,                   // v1.2: seg 3 rows 0-7 >=60% pine/brush; <=15% burnt by stormT (map check)
  boltWarn: 1.2, windWarn: 8,
  entryWarn: 15,                               // fire entries glow on the map edge this long before they enter (incl. side)
  wetPassCost: 2.5,                            // keeper path cost to step through one burning grass cell while soaked
  hikerT: 70,
  hikerMul: 1, hiker3T: 85, hiker3Waves: 2, hiker3Last: 150, hiker3Safe: 25, hiker3Far: 1e9, hiker3Eta: [25, 50],   // seg 3 hikers: earliest segT, min fire ETA at their cell, cap on 'farthest'
  minFireToHouse: 25,
  trailMin: [34, 34, 30], trailMax: 40,                        // DESIGN 3.7 trail length (cells)
  houseTrailMin: [14, 14, 12],
  hiHouseFar: 1.0,                                     // first (highest) house sits at the far end of the trail                          // houses sit >= this many trail cells from the exit
  // multiplayer scaling (per extra keeper)
  mpFire: [1, 1.08, 1.45, 1.7], mpEntryGap: 6, mpHouseMax: 3,   // fire speed by player count; +1 source and +1 house per extra keeper
  // score
  scoreSaved: 100, scoreHiker: 150, scoreRem: 2, scoreSeal: 20,
};
export function applyCfg() { CFG.burn = {}; for (const k in CFG.burnBase) CFG.burn[k] = CFG.burnBase[k] * CFG.burnK; }
applyCfg();
