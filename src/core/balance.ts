/** All tunable balance constants live here (see docs/GAME_DESIGN.md). */
// 萬界回潮 toughness by chapter, measured so three late saves win about as often in each lap as on the last chapter's own puzzles there (laps 241-300 and 301-330 checked)
// (chapter 2's lap was 1.32: a fresh 7-day bot sat at 272-300 for days, 0 wins from 287 on, so it is 1.24 like its neighbours; seventh playtest)
const ENDLESS_TOUGH: number[] = [1.12, 1.24, 1.26, 1.24, 1.27, 1.32, 1.33, 1];
export const B = {
  // ---- hero stats (linear per-level scaling: stat = base * (1 + perLevel * (L - 1))) ----
  roleBase: {
    guard: { hp: 1400, atk: 70, def: 80, spd: 90 },
    striker: { hp: 900, atk: 120, def: 45, spd: 105 },
    support: { hp: 1000, atk: 80, def: 50, spd: 100 },
    controller: { hp: 1000, atk: 90, def: 55, spd: 100 },
  },
  rarityMult: { R: 1.0, SR: 1.25, SSR: 1.6 },
  perLevel: 0.08,            // +8% of base per level (linear)
  starMult: 0.15,            // stat x (1 + 0.15 * star)
  starSkillMult: 0.10,       // skill coef x (1 + 0.10 * star)
  rankLevelCap: (rank: number) => 20 + 20 * rank, // ranks 0..9 -> 20..200
  maxRank: 9,
  maxStar: 5,
  /** 香火: an uncapped late sink for 靈石. Opens after the story (stage 240); each level multiplies every god's attack and HP
   *  by incenseStep, and costs incenseGrowth times the last. Kept through 輪迴, so spending the gold before a rebirth pays. */
  incenseUnlock: 240, incenseBase: 1e8, incenseGrowth: 1.07, incenseStep: 1.01,
  incenseCost(level: number): number { return Math.round(this.incenseBase * Math.pow(this.incenseGrowth, level)); },
  /** 香火功德 (ninth playtest: late saves wasted ~97% of pulled shards, sat on millions of 仙露 and lost up to 8.7B 靈石 at each rebirth):
   *  a shard past a god's 5★ becomes this many minutes of idle 仙露; once every god owned is at 5★, 仙露 beyond `meritDewKeepHours` of
   *  idle income is offered to 香火 at `meritDewRate` of its 靈石 worth (idle 靈石 per 仙露); a rebirth offers `rebirthGoldMerit` of the 靈石 left */
  /** no 限時禮包 before this stage (ninth playtest: offers at minutes 1 and 3) */
  offerMinStage: 20,
  overflowDewMinutes: 1, meritDewRate: 0.5, meritDewKeepHours: 2, rebirthGoldMerit: 0.5,
  starShards: [10, 20, 40, 80, 160], // shards required for star n -> n+1
  dupShards: { R: 8, SR: 12, SSR: 20 },
  baseCrit: 0.05,
  baseCritDmg: 1.5,
  // ---- damage ----
  defK: 1.5,                 // reduction = def / (def + defK * atkRef)
  defCap: 0.75,
  advantage: 1.2, disadvantage: 0.85, // faction cycle
  minDamage: 1,
  // ---- enemies ----
  enemyArch: {
    swarm: { hp: 0.7, atk: 0.8, def: 0.8, spd: 1.15 },
    brute: { hp: 1.6, atk: 0.9, def: 1.3, spd: 0.85 },
    caster: { hp: 0.8, atk: 1.3, def: 0.7, spd: 1.0 },
    boss: { hp: 6.0, atk: 1.4, def: 1.4, spd: 1.0 },
  },
  enemyBase: { hp: 400, atk: 50, def: 30, spd: 100 },
  /** campaign-only: fixed hand-built waves (src/core/encounters.ts) scale HP here separately from enemyBase. */
  campaignHp: 1.4,
  /** campaign-only: monster attack. Without it a winning team ended fights at 99% HP and nobody ever fell, so guards, healers and cleanse did not matter. */
  campaignAtkMax: 3,
  /** late-story toughness (HP and attack) on top of stageScale: rewards do not follow it, so later chapters take days, not hours */
  lateTough: 1.0,
  campaignTough(n: number): number { return 1 + this.lateTough * Math.max(0, n - 30) / 100; },
  /** ramps from x1 (first chapter, where players learn) to campaignAtkMax by stage 45 */
  campaignAtk(n: number): number { return 1 + (this.campaignAtkMax - 1) * Math.min(1, Math.max(0, (n - 10) / 35)); },
  /** 新手坡道: stages 1-12 (excluding Boss stage) are softer (HP x0.5 -> x1) and send fewer monsters (2 -> full) */
  earlyHp: (n: number) => Math.min(1, 0.5 + 0.5 * ((n - 1) / 12)),
  /** 萬界回潮: an earlier chapter's monsters are simpler than the last chapter's, so in an endless lap they are this much tougher
   *  (hp and atk, by chapter index) to keep the wall where the last chapter's own puzzles would put it */
  endlessTough: (chapter: number) => ENDLESS_TOUGH[chapter] ?? 1,
  /** the first few stages of each lap ease from the last lap's toughness to the new one, so a lap change is no cliff */
  endlessRamp: 6,
  endlessToughAt(stage: number, chapter: number, prevChapter: number | null): number {
    const cur = ENDLESS_TOUGH[chapter] ?? 1, pos = (Math.max(1, stage) - 1) % 30;
    if (pos >= this.endlessRamp) return cur;
    const prev = prevChapter === null ? 1 : (ENDLESS_TOUGH[prevChapter] ?? 1);
    return prev + (cur - prev) * (pos + 1) / this.endlessRamp;
  },
  earlyCrowd: (n: number) => 2 + Math.floor((n - 1) / 3),
  stageScale: (n: number) => 1 + 0.12 * (n - 1) * (1 + n / 60),
  stageTime: 60, bossTime: 90,
  // ---- economy ----
  goldPerKill: (n: number) => Math.floor(6 * Math.pow(1 + 0.12 * (n - 1) * (1 + n / 60), 1.3)),
  levelCost: (lv: number) => Math.floor(40 * Math.pow(1.065, lv - 1)),
  rankCostDew: (rank: number) => Math.floor(12 * Math.pow(rank + 1, 1.7)),
  dewPerWin: (n: number) => 1 + Math.floor(n / 12),
  ticketPerStage: 0.2,       // expected tickets per first-time stage clear (every 5 stages = 1)
  // ---- idle (per-hour income = rate * count; up to 3 quick patrols per day) ----
  killsPerSec: 0.55,
  offlineBaseHours: 8,
  offlineEfficiency: 0.5,
  offlineDewPerHour: (n: number) => 60 * (1 + n / 12),
  offlineTicketPerHour: 0.5,
  offlineGearPerHour: 40,
  quickMinStage: 20, // quick patrol unlocks after stage 20: two hours of income per tap skipped the first chapter's pacing (seventh playtest)
  quickClaimHours: 2, quickClaimMax: 3, quickClaimCooldownMs: 10_000,
  /** below this stage a patrol pays this many hours instead (ninth playtest: three patrols at stage 21, minute 3, paid 6.3 hours of
   *  income, 35× everything earned so far, and the run went from stage 21 to 60 in four minutes) */
  quickEarlyStage: 60, quickEarlyHours: 0.5,
  // ---- gacha (soft pity from 45, hard pity at 60, SR every 10) ----
  gacha: { SSR: 0.03, SR: 0.25, softStart: 45, softStep: 0.06, hardPity: 60, srGuaranteeEvery: 10 },
  // ---- gear ----
  gearDropChance: 0.05,
  gearCap: 80,
  tierMult: [1, 1.8, 3.2, 5.8, 10],
  tierNames: ["凡", "靈", "寶", "仙", "神"],
  gearSlotMain: { weapon: "atk_pct", charm: "def_pct", armor: "hp_pct", ring: "dmg_pct" } as const,
  gearBase: 0.04,
  gearLevelCap: (tier: number) => 10 + 10 * tier,
  gearLevelBonus: 0.10,
  gearLevelCost: (tier: number, lv: number) => Math.floor(30 * (tier + 1) * Math.pow(1.18, lv)),
  gearSmeltGold: (tier: number) => 40 * Math.pow(3, tier),
  gearMergeCount: 3,
  setBonus2: { dmg_pct: 0.05 }, setBonus4: { atk_pct: 0.10, hp_pct: 0.10 },
  // ---- pets (100 levels, extra star 0..5 at 20/40/60/80/100) ----
  petMaxLevel: 100, petStarEvery: 20,
  petLevelCostDew: (lv: number) => Math.floor(3 + lv * 1.5),
  petLevelGain: 0.03, petStarGain: 0.5,
  // ---- mounts (lvl 1 = 4%, +0.2% per level to team hp/atk/def) ----
  mountBase: 0.04, mountPerLevel: 0.002, mountMaxLevel: 100,
  mountLevelCostDew: (lv: number) => Math.floor(5 + lv * 2),
  // ---- prestige 輪迴 ----
  prestigeMinStage: 30,
  /** suggest a rebirth (tab dot, stuck card) when it multiplies attack and HP by at least this much */
  rebirthHint: 1.25,
  /** a smaller rebirth step is still suggested once the team has not cleared a new stage for this long (seventh playtest:
   *  past about hour 9 the ×1.25 step never comes, and a save sat at its wall for days without a word) */
  rebirthHintStalled: 1.1, rebirthStallMs: 20 * 60_000,
  // stuck longer: a smaller step is worth it (eighth playtest: late steps of ×1.04–1.09 got no hint while the climb back took 2 h and
  // ended past the wall; rebirthing at ×1.03 after an hour reached 419 by day 5 against 361 for the hint rule)
  rebirthHintLong: 1.03, rebirthLongStallMs: 60 * 60_000,
  /** the ×1.03 step is offered only when the last climb back took at most this long (ninth playtest: small steps took 5–24 hours to climb back) */
  rebirthLongClimbMs: 45 * 60_000,
  // ---- supports (round 11): late fights are decided in the first seconds (first death at 2-5% of the time limit), so a healer's
  // first cast at half cooldown (about 5 s) came after the burst. Supports now open the fight, and a support's overhealing
  // becomes a 慈光 ward (one per god, refreshed, capped), so an opening heal on a full-health team still blunts the burst.
  supportOpen: 0.3, supportOpenHurt: 0.9,
  overhealWard: 0.3, overhealWardCap: 0.15, overhealWardDur: 5,
  // ---- heal stacking (playtester B, round 12): one team of four heal-all supports (觀音、媽祖、天照、老君 + 通天) was best on 19 of 20
  // stages and needed 2.6× less stats than a median team. A second group heal on the same god within this window heals this much,
  // so one healer is full value and a fourth one adds little; a god can be saved by 不死庇護 only once a fight.
  groupHealWindow: 4, groupHealStack: 0.45,
  // tenth playtest: all four stall/climb times are play time (playMs), not hours away. A casual player is in the game about an hour a
  // day; late climbs back took 35–70 minutes of play, and a ×1.11 step whose climb took 69 minutes bought nothing in four days
  /** even a big step waits until the wall has held this long (ninth playtest: the hint showed at minute 13 on a wall that fell on the next try) */
  rebirthBigStallMs: 10 * 60_000,
  /** after a wall loss: farm wins before trying the wall again (doubles with each loss in a row, up to ×8), or a 戰力 rise of this much */
  wallRetryWins: 15, wallRetryPower: 1.03, farmClimbWins: 3,
  /** 仙露煉魂: late-game dew sink. Owned gods buy their own 魂魄碎片 with 仙露 once the account has cleared this stage */
  refineOpenStage: 120, refineDewPerShard: { R: 80, SR: 200, SSR: 400 } as Record<string, number>, refineBatch: 10, refineStarStep: 0.5, // price x (1 + 0.5 x current star): the last stars cost three times the first
  /** all the 道果 a rebirth record is worth: a rebirth pays daoTotal(cleared) - daoTotal(best stage of any earlier rebirth),
   *  so only a new record grows 道果, and farming the same stage over and over pays nothing (see game.ts pendingDao) */
  daoTotal: (cleared: number) => Math.floor(Math.pow(Math.max(0, cleared) / 15, 2.2)),
  enemyBossSkill: { cd: 8, coef: 1.0 },   // 魔威: boss AoE
  enemyCasterSkill: { cd: 10, coef: 0.7 }, // 邪咒: caster AoE
  enemyMovePower: 2.0, // 妖物招式 (src/core/enemy-moves.ts): one cast replaces a basic attack, so it must hit harder than one
  // strategy layer
  exposedMult: 1.2,        // 破綻: a stunned / armour-broken / burning target takes this much more damage
  windupCaster: 1.5, windupBoss: 2.0, // seconds a monster skill is charged (and can be interrupted by a stun)
  bossStunMult: 0.5,
  bossCcDr: [1, 0.5, 0.25] as number[], // 抗控: a boss's 1st, 2nd, 3rd stun in a row; the next ones miss until the count resets
  bossCcReset: 8,          // seconds after the last stun ends before a boss can be fully stunned again
       // bosses shake off stuns twice as fast
  // campaign boss phases
  bossAdds: { count: 2, hp: 0.4, atk: 0.6 },                 // 號令群妖: escorts summoned at 75% HP (weaker than normal escorts)
  bossEnrage: { atk: 0.3, spd: 0.2, cd: 0.75 },              // 狂暴 at 50% HP
  bossLastStand: { coef: 1.8, windup: 3.0, retry: 7 },       // 垂死・天崩 at 25% HP: a 3 s telegraphed AoE, a stun interrupts it
  curseBurn: { coef: 0.2, dur: 3 }, // 邪咒 also leaves a burn on the weakest hero (cleanse answers it)
  daoPowerPer: 0.01, // +1% atk/hp/gold per dao ever earned
  talentCost: (lv: number) => 1 + lv,
  // ---- challenge modes ----
  /** 世界王: daily rotating boss with effectively endless HP; score is total damage dealt in `limit` seconds.
   *  `tiers[i].x` is a multiple of an ordinary stage boss's HP at the player's strength; each tier can be claimed once per day. */
  worldBoss: {
    attempts: 3, limit: 60, strength: 1.6, minStage: 8,
    /** interrupting the boss's 2 s charge (stun, silence, a 神通 that stuns) leaves it open this long at this damage multiplier:
     *  without it the 60 s was watch-only (playtest); now saving a stun or the 神通 for the charge is the skill of the mode */
    breakWindow: { dur: 4, mult: 2 },
    /** the boss and its tiers are set at this share of the record stage */
    stageScale: 0.85,
    /** unused attempts carry over to the next day, up to this many (one day's base): a missed day is not lost */
    carryMax: 3,
    tiers: [
      { x: 1.5, dew: 5, ticket: 0, goldK: 40 }, { x: 3, dew: 10, ticket: 0, goldK: 80 }, { x: 4.5, dew: 18, ticket: 1, goldK: 160 },
      { x: 6.5, dew: 28, ticket: 1, goldK: 300 }, { x: 9, dew: 45, ticket: 2, goldK: 600 },
      // a well-built team out-damages the old top tier 2–3x (playtest: 485K vs a 197K cap), so the last 30 s had nothing to chase:
      // three stretch tiers pay dew (rising) and one ticket, no gold: gold below tier 5's read as a reward drop on screen (live check)
      { x: 13, dew: 48, ticket: 0, goldK: 0 }, { x: 18, dew: 52, ticket: 1, goldK: 0 }, { x: 25, dew: 56, ticket: 0, goldK: 0 },
    ],
  },
  /** 商店: gold sink with daily limits; prices scale in minutes of idle gold income so they stay relevant at every stage. */
  shop: [
    { id: "s_dew", name: "仙露包", desc: "仙露 +12", minutes: 10, limit: 5, dew: 12 },
    // extra: once today's limit is used up, more can be bought at this price multiplier, doubling with each extra (late gold has a use, early gold is too dear for it)
    { id: "s_ticket", name: "天命符", desc: "天命符 +1", minutes: 25, limit: 3, ticket: 1, extra: 2 },
    { id: "s_gear", name: "法器箱", desc: "隨機法器 ×1（依你的進度）", minutes: 8, limit: 3, gear: 1 },
  ],
  /** 周天試煉: one rule a week (see modes/weekly.ts), five waves at rising strength, free retries, score tiers paid once a week */
  weekly: {
    minStage: 60, waves: 5, limit: 120, historyMax: 8, // was 12: the first run at minute 12 paid 4.5 hours of income and maxed the week (ninth playtest)
    strength: [0.75, 0.85, 0.95, 1.05, 1.15],
    tiers: [
      { score: 1000, dew: 30, ticket: 0, goldK: 240 }, { score: 2500, dew: 60, ticket: 1, goldK: 480 }, { score: 4000, dew: 100, ticket: 2, goldK: 900 },
      { score: 5000, dew: 150, ticket: 3, goldK: 1500 }, { score: 5600, dew: 220, ticket: 5, goldK: 2400 },
    ],
  },
  tower: { baseStage: 6, stagePerFloor: 2.2, strength: 1.1, limit: 45, bossLimit: 60, bossEvery: 10 },
  dungeons: [
    { id: "d_gold", name: "金蟾洞府", sub: "靈石秘境", art: "a hidden cave full of golden coins and a smiling golden toad statue" },
    { id: "d_dew", name: "瑤露仙池", sub: "仙露洞天", art: "a misty fairy pond with glowing pink dew drops and lotus" },
    { id: "d_gear", name: "九曜熔爐", sub: "煉器熔爐", art: "a huge divine forge with blazing furnace and floating weapons" },
    { id: "d_ticket", name: "祈願玄壇", sub: "天命祭壇", art: "a dark jade altar with red talisman lanterns and floating scrolls" },
  ],
  dungeonLevels: 80, dungeonEntriesPerDay: 3, dungeonBaseStage: 8, dungeonStagePerLevel: 3.2, dungeonLimit: 50,
  /** a dungeon run pays this many minutes of idle income at the floor's stage: one run of the main resource is worth a coffee break of idling, the side gold a few minutes */
  dungeonMainMinutes: 30, dungeonSideMinutes: 5,
  /** a free first clear of a new floor pays this share of a run (at least 1 of each item), so pushing is a bonus and the daily tries stay the income */
  dungeonFirstClearShare: 1 / 3,
  /** once a dungeon's last floor is cleared, that floor is priced at this share of the player's best stage so it keeps up with progress */
  dungeonTopPriceShare: 0.85,
  arena: {
    ticketsPerDay: 3, startRating: 1000, k: 28, limit: 60,
    /** unused tickets carry over to the next day, up to this many */
    carryMax: 3,
    foeStrength: [0.9, 1.15, 1.4, 1.7, 2.05], // calibrated with tests/arena_cal.ts: 50% win vs the 3rd foe for the 8h bot
    /** foes grow with the rating: x ladderMult every ladderStep points above ladderAt (and shrink below it, not under ladderMin),
     *  so the rating settles where the player's team wins about half its fights instead of climbing forever */
    ladderAt: 1200, ladderStep: 400, ladderMult: 1.5, ladderMin: 0.6,
    tiers: [
      { at: 0, name: "凡胎", dew: 6, ticket: 1 }, { at: 1000, name: "靈徒", dew: 10, ticket: 2 },
      { at: 1150, name: "地仙", dew: 16, ticket: 2 }, { at: 1300, name: "天仙", dew: 24, ticket: 3 },
      { at: 1500, name: "金仙", dew: 36, ticket: 4 }, { at: 1750, name: "太乙", dew: 52, ticket: 5 },
    ],
  },
  daily: {
    tasks: [
      { id: "kill", name: "擊敗 150 名妖魔", need: 150, pts: 30 },
      { id: "stage", name: "通關 5 次關卡", need: 5, pts: 30 },
      { id: "summon", name: "祈願 1 次", need: 1, pts: 30 },
      { id: "levelup", name: "養成 10 次（升級、升星、法器等都算）", need: 10, pts: 30 },
      { id: "tower", name: "挑戰試煉之塔 3 次", need: 3, pts: 40 },
      { id: "dungeon", name: "進入副本 2 次", need: 2, pts: 40 },
      { id: "arena", name: "競技場出戰 2 次", need: 2, pts: 40 },
      { id: "patrol", name: "快速巡遊 1 次", need: 1, pts: 40 },
    ],
    milestones: [
      { pts: 50, dew: 20, gold: 0, ticket: 0 }, { pts: 100, dew: 0, gold: 3000, ticket: 1 },
      { pts: 150, dew: 40, gold: 0, ticket: 2 }, { pts: 200, dew: 0, gold: 8000, ticket: 3 },
      { pts: 280, dew: 80, gold: 0, ticket: 5 },
    ],
    signin: [
      { gold: 1000, dew: 0, ticket: 0 }, { gold: 0, dew: 20, ticket: 0 }, { gold: 2000, dew: 0, ticket: 1 },
      { gold: 0, dew: 40, ticket: 0 }, { gold: 4000, dew: 0, ticket: 2 }, { gold: 0, dew: 60, ticket: 2 },
      { gold: 8000, dew: 100, ticket: 5 },
    ],
  },
};

/** faction advantage cycle: tian > you > xuan > fan > tian; yao is neutral */
export const BEATS: Record<string, string> = { tian: "you", you: "xuan", xuan: "fan", fan: "tian" };
