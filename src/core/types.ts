import type { AdventureState, PeakState, WarState } from "./modes/v11-state";
export type { AdventureState, PeakState, WarState };
export type Faction = "tian" | "fan" | "xuan" | "you" | "yao";
export type Role = "guard" | "striker" | "support" | "controller";
export type Rarity = "R" | "SR" | "SSR";
export type Arch = "swarm" | "brute" | "caster" | "boss";
export type Slot = "weapon" | "charm" | "armor" | "ring";
export type StatKey =
  | "atk_pct" | "def_pct" | "hp_pct" | "spd_pct" | "crit" | "crit_dmg"
  | "dmg_pct" | "heal_pct" | "lifesteal" | "reflect";

export type DomainId =
  | "pureland" | "olympus" | "asgard" | "zhuxian"
  | "eastsea" | "takamagahara" | "underworld" | "chaos";

/** enemy_back = the weakest enemy standing in the back row, ignoring taunt (assassin) */
export type Target = "enemy_one" | "enemy_back" | "enemy_line" | "enemy_row" | "enemy_all" | "ally_all" | "ally_lowhp" | "self";
export type Effect =
  /** vsExposed: extra multiplier against a 破綻 target; execute: extra multiplier below an HP fraction; hits: multi-hit count; shatter: destroys target shields first; resetOnKill: refreshes caster skill CD if a target falls */
  | { type: "damage"; target: Target; coef: number; vsExposed?: number; execute?: { below: number; mult: number }; hits?: number; shatter?: boolean; resetOnKill?: boolean }
  /** scaleMissing: heals up to (1 + scaleMissing) times more on a badly wounded target */
  | { type: "heal"; target: Target; coef: number; scaleMissing?: number }
  | { type: "shield"; target: Target; coef: number; dur: number }
  | { type: "dot"; target: Target; coef: number; dur: number }
  | { type: "stun"; target: Target; dur: number }
  | { type: "taunt"; target: Target; dur: number }
  | { type: "buff"; target: Target; stat: StatKey; value: number; dur: number }
  | { type: "debuff"; target: Target; stat: StatKey; value: number; dur: number }
  /** pops every burn on the target at once for (remaining damage x coef) */
  | { type: "detonate"; target: Target; coef: number }
  /** removes stun, burns and negative buffs */
  | { type: "cleanse"; target: Target }
  /** shortens the target's active-skill cooldown by `value` seconds */
  | { type: "cdcut"; target: Target; value: number }
  /** seals enemy active skill cooldown (+dur seconds) and prevents casting */
  | { type: "silence"; target: Target; dur: number }
  /** grants lotus/divine revive protection (survive first fatal blow with `hpPct` HP) */
  | { type: "revive"; target: Target; hpPct: number; dur: number }
  /** unleashes a battlefield-transforming Divine Domain (神域展開) changing 3D sky/weather + granting team aura */
  | { type: "domain"; target: "self"; domain: DomainId; name: string; dur: number; stat: StatKey; value: number };

export interface HeroDef {
  id: string; name: string; title: string; faction: Faction; role: Role; rarity: Rarity;
  /** Cultural pantheon tag (e.g. 天庭神道 / 佛門西天 / 希臘神系 / 北歐神系 / 埃及神系 / 高天原) */
  pantheon?: string;
  /** Signature battle cry shown on skill/ultimate cut-in */
  quote?: string;
  basic: string; active: string;
  /** Personal Divine Ultimate (個人神威奧義) — fires when personal spirit reaches 100 */
  ultimate?: string;
  passive: string; lore: string; art: string;
}
export interface SkillDef {
  id: string; hero: string; kind: "active" | "passive" | "ultimate"; name: string; desc: string;
  cd?: number; effects?: Effect[]; mods?: { stat: StatKey; value: number; scope: "self" | "team" }[]; icon: string;
}
export interface EnemyDef { id: string; name: string; faction: Faction; arch: Arch; art: string }
/** a chapter: enemies are the ordinary monsters (A, B, C and an optional fourth D in the puzzle notation of encounters.ts);
 *  boss guards stages 10/20/30 of each lap, finalBoss (optional) replaces it on the chapter's 30th stage. */
export interface ChapterDef { id: string; name: string; stages: number; enemies: string[]; boss: string; finalBoss?: string; bg: string }
export interface PetDef {
  id: string; name: string; unlock: { stage: number }; aura: StatKey; base: number;
  skill: { name: string; type: "damage" | "damage_all" | "dot" | "shield" | "heal" | "buff_spd"; coef: number; cd: number };
  art: string;
}
export interface MountDef { id: string; name: string; unlock: { stage: number }; art: string }
export interface TalentDef { id: string; name: string; desc: string; max: number; stat: string; per: number }

export interface HeroState {
  level: number; star: number; rank: number; shards: number;
  /** 雙心法流派: 0 (正宗本源), 1 (心法甲), 2 (心法乙) */
  stance?: 0 | 1 | 2;
  /** exact gold / dew actually spent on this hero's current level & rank (for exploit-proof 返本歸元 reset) */
  investedGold?: number;
  investedDew?: number;
}
export interface GearItem { uid: number; set: string; slot: Slot; tier: number; level: number }

/** 戰術: how the team picks its targets and spends stuns on its own (auto-battle follows it; a manual tap still wins). Added in save v4. */
export type FocusPolicy = "front" | "back" | "weak" | "threat";
export interface Tactic { focus: FocusPolicy; holdStun: boolean }
export const FOCUS_POLICIES: FocusPolicy[] = ["front", "back", "weak", "threat"];

export interface GameState {
  version: number;
  savedAt: number;
  rngState: number;
  stage: number;       // stage currently being fought
  cleared: number;     // highest cleared stage this run
  maxCleared: number;  // highest ever (all runs)
  autoPush: boolean;
  /** set when a wall fight is lost and the team falls back to farming: farm wins since, and 戰力 at the loss. The wall is tried
   *  again by itself after enough wins or a 戰力 rise (wallRetryDue). Cleared when the player turns 自動推關 on or off by hand. */
  wallRetry?: { wins: number; power: number } | null;
  /** farm wins in a row below the cleared stage: after B.farmClimbWins the farm steps back up one stage */
  farmWins?: number;
  /** 自動找打法 is off (the player turned it off); on when absent */
  autoPlanOff?: boolean;
  /** the wall and team 戰力 of the last 自動找打法 search: it runs again only on a new wall or 戰力 up 3% */
  autoPlanAt?: { stage: number; power: number };
  /** play time (playMs) when this life last cleared a new stage: how long the player has been stuck, for the 輪迴 hint */
  recordAt?: number;
  /** campaign battle time in ms, counted only while the game is open (tenth playtest: wall-clock time counted hours away as "stuck",
   *  so the rebirth hint fired at the first minute of every check-in and the climb back read as 16 h when it took 37 minutes of play) */
  playMs?: number;
  gold: number; dew: number; ticket: number; dao: number;
  heroes: Record<string, HeroState>;
  team: (string | null)[];
  /** formation id (src/core/formation.ts): team[i] stands at the formation's position i. Added in save v3. */
  formation: string;
  /** target / stun policy used by auto-battle. Added in save v4. */
  tactic: Tactic;
  /** 圖鑑與成就: ids of the goals already claimed (progress itself is derived from the rest of the save). Added in save v5. */
  codex: { claimed: string[] };
  /** 妖物圖鑑: campaign kills per monster id (counted from save v6 on; offline, patrol, tower/dungeon kills carry no monster id and are not counted). */
  bestiary: Record<string, number>;
  gear: GearItem[];
  equipped: Record<string, Partial<Record<Slot, number>>>;
  nextGearUid: number;
  pets: Record<string, { level: number }>;
  activePet: string | null;
  mounts: Record<string, { level: number }>;
  gacha: { sinceSSR: number; sinceSR: number; total: number };
  /** best: the highest stage cleared at the moment of any rebirth (the record a new rebirth must beat to pay 道果) */
  prestige: { count: number; talents: Record<string, number>; daoSpent: number; best: number; /** 香火 level (uncapped gold sink, kept through 輪迴). Added after save v11; missing means 0. */ incense?: number; /** 香火功德: 靈石-worth paid toward the next 香火 level from leftovers (shards, 仙露, 靈石 at rebirth); missing means 0 */ merit?: number;
    /** the last rebirth: when (playMs), the stage that life reached, and how long the climb back took (ms of play, once done) */ climb?: { at: number; to: number; ms?: number };
    /** 前世之路: the lowest team 戰力 that ever pushed past each stage (key = stage). A later life that loses there with at least that 戰力
     *  passes anyway (pathPass) */ path?: Record<string, number> };
  quick: { day: number; used: number; lastAt: number };
  stats: { kills: number; bossKills: number };
  tower: { best: number };
  /** 世界王 (added in save v7): today's attempts, best score and claimed reward tiers; `top` is the all-time best score */
  /** 商店 (save v8): what was bought today, per item id */
  shop: { day: number; bought: Record<string, number> };
  /** carry: attempts saved from earlier days (capped by B.worldBoss.carryMax) */
  worldBoss: { day: number; used: number; best: number; claimed: number[]; top: number; eq: number; carry: number };
  dungeon: { day: number; used: Record<string, number>; cleared: Record<string, number> };
  /** 周天試煉 (added after v11; normalize fills it in): this week's best score, frozen strength, claimed tiers, all-time top and past weeks */
  weekly: { week: number; eq: number; best: number; tries: number; claimed: number[]; top: number; history: { week: number; rule: string; best: number }[] };
  /** carry: tickets saved from earlier days (capped by B.arena.carryMax) */
  arena: { rating: number; best: number; day: number; used: number; refresh: number; wins: number; losses: number; rewardDay: number; carry: number };
  daily: { day: number; progress: Record<string, number>; done: string[]; milestones: number[]; signin: { streak: number; lastDay: number } };
  /** 秘境 (save v9): today's runs, the run in progress (kept in the save, so a reload never loses it) */
  rift: { day: number; used: number; extra: number; best: number; wins: number; run: RiftRun | null };
  /** 儲值・仙玉・天命令・限定祈願 (save v9). Everything is a LOCAL SIMULATION: no payment ever happens. */
  premium: PremiumState;
  /** 洞天福地 (save v10): veins worked by benched heroes, simulated neighbours who raid and get raided. No battle is fought here. */
  domain: DomainState;
  /** 論道 (save v10): ban / pick duel on a level field; the draft in progress is kept in the save */
  duel: DuelState;
  /** 三界爭鋒 (save v11): the war map against three simulated sects, and the three 戰隊 shared with 巔峰論劍 */
  war: WarState;
  /** 巔峰論劍 (save v11): three teams against three, best of three */
  peak: PeakState;
  /** 奇遇抉擇 (save v11): event cards with choices during the campaign */
  adventure: AdventureState;
  /** 諸天盛典 (added after v11; normalize fills defaults): newcomer festival, rotating live-ops events & event shop */
  events?: EventsState;
  /** 魔潮無盡 (added after v11; normalize fills defaults): segmented push-your-luck endless wave survival */
  horde?: HordeState;
  /** 神算殘局 (added after v11; normalize fills defaults): curated fair tactical puzzle trials */
  puzzles?: PuzzleState;
}

// ---------------------------------------------------------------- 諸天盛典 / 魔潮無盡 / 神算殘局
export interface VaultTile { opened: boolean; reward: string }
export interface EventsState {
  /** newcomer 封神之路 claimed milestone ids */
  newcomerClaimed: string[];
  /** newcomer SSR selector box claimed */
  newcomerSsrClaimed: boolean;
  /** tracked live-ops fun stats (cumulative) */
  stats: { stanceSwaps: number; ultsCast: number; interrupts: number; puzzlesCleared: number; hordeWaves: number };
  /** rotating festival cycle number (changes every 7 days) */
  cycle: number;
  /** event currency (盛典靈幣) kept within the current cycle */
  tokens: number;
  /** 寶庫靈鑰 for 天宮寶庫 flip board */
  keys: number;
  /** daily free key claim day */
  keyDay: number;
  /** 天宮寶庫 current floor (1+) and 16-tile board state */
  vaultFloor: number;
  vaultSeed: number;
  vaultOpened: number[];
  vaultDouble: boolean;
  vaultFoundPortal: boolean;
  /** 天命星宿 4x4 bingo claimed cells & claimed lines */
  bingoClaimed: number[];
  bingoLines: number[];
  bingoGrand: boolean;
  /** lifetime totals of the 16 bingo metrics when this festival week began (absent in the first week: lifetime totals count) */
  bingoBase?: number[];
  /** 盛典兌換坊 purchase counts per item id in this cycle */
  shopBought: Record<string, number>;
}

export interface HordeRun {
  seed: number;
  team: (string | null)[];
  stageEq: number;
  /** waves cleared so far in this run (each segment = 3 waves) */
  wavesCleared: number;
  segment: number;
  hp: Record<string, number>;
  perks: string[];
  pendingPerks: string[] | null;
  started?: boolean;
}

export interface HordeState {
  day: number;
  used: number;
  bestWaves: number;
  totalRuns: number;
  run: HordeRun | null;
}

export interface PuzzleState {
  cleared: string[];
}

// ---------------------------------------------------------------- 洞天福地
export type VeinKind = "ore" | "herb" | "talisman" | "crystal";
/** work is in unit-seconds: one unit of speed 1 removes 1 per second */
export interface Vein { kind: VeinKind; grade: number; total: number; left: number }
export interface Plot {
  vein: Vein | null;
  /** when the next vein appears (ms), while `vein` is null */
  respawnAt: number;
  /** my units stationed here (they stay through respawns) */
  units: string[];
  /** a neighbour took the vein: who, and with how much 威懾 */
  foe: { by: number; power: number } | null;
  /** no new incursion may target this plot before this time (ms) */
  safeUntil: number;
}
export interface NbrVein extends Vein {
  /** the neighbour's real 威懾 on it (0 once I hold it); the UI only shows `est` */
  guard: number; est: [number, number];
  /** my raiders working it */
  units: string[];
  respawnAt: number;
}
export type Persona = "greedy" | "cautious" | "vengeful" | "lazy" | "kind";
export interface Neighbor { mood: number; nextAct: number; veins: NbrVein[]; giftDay: number }
/** a telegraphed attack: on one of my plots, or on a neighbour vein I am raiding (`nv`) */
export interface Incursion { id: number; by: number; plot?: number; nv?: number; power: number; est: [number, number]; at: number }
export interface DomainLog { at: number; kind: "gain" | "lost" | "held" | "raid" | "fail" | "gift" | "info"; text: string }
export interface DomainState {
  lv: number; exp: number;
  /** its own RNG stream, so the campaign's rolls never move because of it */
  rng: number;
  /** simulated up to this time (ms) */
  at: number;
  plots: Plot[];
  nbrs: Neighbor[];
  inc: Incursion[];
  nextInc: number;
  /** unit id → resting until (ms) after a failed raid */
  shock: Record<string, number>;
  /** 護山陣 active until (ms) */
  ward: number;
  day: number; raids: number; gifts: number; wards: number;
  /** fractions of 天命符 / 仙玉 not yet paid out */
  frag: { ticket: number; jade: number };
  /** what came in since the player last looked (shown as a summary card) */
  report: { gold: number; dew: number; ticket: number; jade: number; lost: number; held: number; since: number };
  log: DomainLog[];
}

// ---------------------------------------------------------------- 論道
export type DuelPersona = "tyrant" | "schemer" | "kin";
export interface DuelRun {
  seed: number; topic: string;
  foe: { name: string; persona: DuelPersona; rating: number };
  /** true = I act first */
  first: boolean;
  /** the two heroes sitting this duel out */
  out: string[];
  banMe: string | null; banFoe: string | null;
  mine: string[]; theirs: string[];
  /** index into the 12-step ban/pick order */
  step: number;
  /** true = counts for rating and rewards (one of today's three); false = 切磋 */
  ranked: boolean;
}
export interface DuelState { day: number; used: number; rating: number; best: number; wins: number; losses: number; streak: number; run: DuelRun | null }

export type RiftKind = "fight" | "elite" | "event" | "shop" | "spring" | "boss";
export interface RiftNode { kind: RiftKind }
export type RiftPending =
  | { kind: "fight"; node: "fight" | "elite" | "boss"; reward?: "epic"; /** the battle began: a reload now counts as a loss */ started?: boolean }
  | { kind: "bless"; options: string[]; from: "fight" | "elite" | "event" | "shop" }
  | { kind: "event"; id: string }
  | { kind: "shop"; items: { id: string; price: number; sold: boolean }[]; healSold: boolean }
  | { kind: "spring" };
export interface RiftRun {
  seed: number; team: (string | null)[]; stageEq: number;
  /** rows[0..] of three nodes each; the last row is the boss (one node, column 1) */
  rows: RiftNode[][];
  /** the node the team stands on (row -1 = the entrance) */
  row: number; col: number;
  /** HP per hero as a fraction of max HP (0 = fallen) */
  hp: Record<string, number>;
  blessings: string[];
  /** 秘境碎晶: the run's own currency (shops, events) */
  coins: number;
  pending: RiftPending | null;
  cleared: number;
}

export interface PremiumState {
  /** 仙玉: the premium currency (also earned slowly in play) */
  jade: number;
  /** simulated amount "paid" (NT$), drives VIP */
  paid: number;
  /** pack ids whose first-purchase double bonus is used */
  firstDouble: string[];
  /** 首儲禮: 0 none yet, 1 ready to claim, 2 claimed */
  firstGift: number;
  /** 月卡: active until this day number (inclusive); last day its daily jade was claimed */
  monthUntil: number; monthClaimDay: number;
  /** 終身卡 */
  lifetime: boolean; lifeClaimDay: number;
  /** VIP level gifts already claimed */
  vipClaimed: number[];
  /** the last simulated receipts (newest first, at most 20) */
  receipts: { id: number; pack: string; nt: number; at: number }[];
  nextReceipt: number;
  /** 限時禮包: triggered one-hour offers */
  offers: { id: string; until: number; bought: boolean }[];
  /** offer ids ever triggered (one-time triggers) */
  offerSeen: string[];
  /** consecutive campaign losses (an offer trigger) */
  loseStreak: number;
  /** 天命令 (battle pass) of the current season */
  pass: { season: number; xp: number; paid: boolean; free: number[]; prem: number[] };
  /** 限定祈願: chosen focus hero (定軌) and pity counter toward a guaranteed focus SSR */
  banner: { focus: string | null; pity: number; total: number };
  /** 仙玉 spent on extra daily entries today */
  buys: { day: number; rift: number; wb: number; quick: number };
  /** 成長基金 (save v10): bought once, tiers claimed as the campaign advances */
  fund: { bought: boolean; claimed: number[] };
  /** 每日特惠 (save v10): deal ids bought today and whether today's free gift was taken */
  deals: { day: number; bought: string[]; free: boolean };
  /** 累積儲值獎勵 (save v10): thresholds (NT$) already claimed */
  spendClaimed: number[];
  /** 洞天令 (save v10): active until this day number (inclusive) */
  domainUntil: number;
  /** 爭鋒戰令 (save v11): active for this war season number (+50% season rewards, +1 daily scout) */
  warPassSeason?: number;
  /** 宗門旗號 (save v11): cosmetic war-map banner id and owned banner ids */
  warBanner?: string;
  warBanners?: string[];
}
