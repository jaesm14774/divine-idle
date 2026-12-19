import { B } from "./balance";
import { CHAPTERS, ENEMIES, STAGES_PER_CHAPTER, chapterIndexOf, chapterOf, endlessToughOf, enemyById, heroById, isBossStage, isEndless, skillById } from "./data";
import { attackInterval, calcDamage, enemyStats, faction, type UnitStats } from "./formulas";
import { Rng } from "./rng";
import type { Arch, DomainId, Effect, Faction, FocusPolicy, GameState, PetDef, SkillDef, StatKey, Target } from "./types";
import { petById } from "./data";
import { affixOf, teamFx, type Affix, type Fx } from "./strategy";
import { heroStats } from "./formulas";
import { BOSS_PHASES, kitOf } from "./boss";
import { applyMods, formationOf, seatMods } from "./formation";
import { LANES } from "./lanes";
import { waveOf } from "./encounters";
import { PROTO, PROTO_TUNE, protoStage, ruleOf } from "./proto";
import { TN, TRAIT_OF, type TraitId } from "./traits";
import type { Tactic } from "./types";
import { ULT, ultOf, type UltDef } from "./divine";
import { GAZE_NAME, moveOf } from "./enemy-moves";
import { adventureBuff } from "./modes/adventure";
import type { Mods } from "./formation";
import { activeStanceOf, awakeningTier, heroBuildOf, heroFourSet, type GearSetTrait, type StanceEffect } from "./talents";

/** stun and silence both break a monster's charge */
export const breaksCharge = (e: { type: string }) => e.type === "stun" || e.type === "silence";

export interface Unit {
  uid: number; side: "ally" | "enemy"; defId: string; name: string; faction: Faction;
  slot: number;
  /** where the unit stands: depth 0 front / 1 middle / 2 back, lane 0..2 top to bottom (presentation; targeting still uses isBack) */
  depth: number; lane: number;
  stats: UnitStats; hp: number; maxHp: number;
  /** ward: the 慈光 ward a support's overhealing makes (one per unit, refreshed rather than stacked) */
  shields: { amt: number; until: number; ward?: true }[];
  buffs: { stat: StatKey; value: number; until: number; tag?: string }[];
  dots: { coef: number; atk: number; start: number; total: number; done: number; src: number; tag?: string }[];
  stunUntil: number; tauntUntil: number;
  opened?: true; // a support has made its first cast (輔佑開場)
  /** silence prevents casting active/ultimate skills until this battle time */
  silenceUntil?: number;
  /** lotus/divine revive protection: first lethal blow triggers instant rebirth */
  revive?: { hpPct: number; until: number; used?: boolean };
  /** this god was already saved by 不死庇護 this fight (it saves a god once) */
  saved?: true;
  /** 抗控: a boss's stun diminishing returns (how many stuns in a row, until when the count holds) */
  ccDr?: { n: number; until: number };
  /** the last group heal this unit got: when, and from whom (群療疊加 heals less) */
  groupHeal?: { t: number; src: number };
  /** personal spirit (0..100): when full, next skill cast upgrades into the hero's personal Divine Ultimate! */
  spirit?: number;
  ultimate?: { def: Pick<SkillDef, "name" | "effects" | "cd"> & { id?: string }; mult: number } | null;
  /** monsters charge their skill first: the time it fires (0 = not charging). A stun cancels it. */
  windup?: number;
  /** 世界王: an interrupted charge leaves the boss wide open until this time (setup.breakWindow) */
  brokenUntil?: number;
  nextAct: number;
  skill: { def: Pick<SkillDef, "name" | "effects" | "cd"> & { id?: string }; cdUntil: number; mult: number } | null;
  alive: boolean; arch: Arch | "hero";
  /** hero role or enemy archetype, used by the view to pick melee / ranged motion */
  role: string;
  /** set by a player tap: cast the active skill at the next step if it is ready */
  forceCast?: boolean;
  /** boss kit: an escort summoned mid-fight (pays nothing) / a custom charge length / what to do once the charged skill fired */
  summoned?: boolean; windupLen?: number; afterCast?: () => void;
  /** monster trait (src/core/traits.ts) and its small state: next periodic use, stacks, one-shot flags, decoy window */
  trait?: TraitId;
  ts?: { next: number; stacks: number; revived?: boolean; enraged?: boolean; decoyUntil: number };
  /** asset folder for the sprite when it is not heroes/enemies (e.g. a hero fighting on the enemy side) */
  heroImg?: string;
  /** 雙心法流派 / 神格覺醒 / 4件套裝機制 */
  stance?: StanceEffect;
  awaken?: 0 | 1 | 2;
  fourSet?: GearSetTrait["fourKey"] | null;
  basicCount?: number;
  critEchoAt?: number;
}

/** charge / interrupt / mark / domain carry presentation & field information */
export type BKind = "hit" | "crit" | "heal" | "dot" | "shield" | "cast" | "stun" | "death" | "wave" | "pet" | "charge" | "interrupt" | "mark" | "phase" | "ult" | "domain";
/** ult: a team ultimate (神通) fired; src = the unit it is drawn from, text = its name, amt = timing quality, icon = faction, dst = side (0 ally / 1 enemy) */
/** phase: the boss changed form (text = phase name, amt = phase index 0..2) */
export interface BEvent { t: number; kind: BKind; src?: number; dst?: number; amt?: number; text?: string; icon?: string }
export type BResult = "ongoing" | "win" | "lose";

/** one enemy-side unit of a challenge battle (tower floor, dungeon, arena opponent) */
/** when a monster's signature move first comes up after its wave spawns: 1 s for the first monster, then every 0.6 s down the
 *  line, never later than the old 60% of its cooldown. It used to be cd × 0.6 (5–8 s) and late waves die in 3–4 s, so moves,
 *  charge telegraphs and interrupts almost never happened after mid-game (playtest round 4: 0 per fight at stages 243–307). */
export const firstMoveAt = (cd: number, slot: number, arch?: string): number =>
  arch === "boss" ? cd * 0.6 : Math.min(cd * 0.6, 1 + 0.6 * Math.max(0, slot));
// a boss keeps the old 60% of its cooldown: it is the whole fight (world boss, chapter boss), and a 1 s charge into a 2 s wind-up
// put a team-wide hit at 3 s, before any healer or stun was up (playtest round 5: world boss tiers 0–2 → 0 for every late save)

export interface FoeSpec {
  defId: string; name: string; faction: Faction; arch: Arch | "hero"; role: string; stats: UnitStats;
  /** asset folder of the sprite: enemies for monsters, heroes for rival heroes */
  img: "enemies" | "heroes";
  skill?: { def: Pick<SkillDef, "name" | "effects" | "cd"> & { id?: string }; mult: number } | null;
}
export interface BattleSetup {
  waves: FoeSpec[][];
  /** 世界王: interrupting the boss's charge opens a window where every hit on it deals `mult` (in place of the usual 破綻 bonus) */
  breakWindow?: { dur: number; mult: number };
  limit: number;
  bgId: string;
  label: string;
  /** boss floors of the challenge modes: arm the last wave's boss with the campaign boss kit (signature skill + three HP phases) */
  bossPhases?: boolean;
  /** 秘境: HP each hero starts with, as a fraction of max HP (0 or missing from the map = the hero is down and stays out) */
  allyHp?: Record<string, number>;
  /** 秘境: stat bonuses for every hero of the player's side */
  allyMods?: Mods;
  /** 秘境: battle rules the run's blessings add */
  bonus?: RunBonus;
  /** 秘境: the line-up locked at the start of the run (instead of the current team) */
  team?: (string | null)[];
  /** 論道: a level field — the player's side uses these stats (not the save's heroes), with no formation bonus and no pet */
  fair?: { stats: Record<string, UnitStats>; skillMult: number };
  /** 論道: the rival side's resonance / pair effects (heal, shield, burn, stun, cooldown), so both sides play by the same rules */
  foeFx?: Fx;
  /** 論道 論題: rules that bind BOTH sides */
  rules?: DuelRules;
  /** the battle rolls from its own seed (a reload replays the same fight instead of rerolling it) */
  seed?: number;
  /** optional focus policy for this battle only (神算殘局), so the saved tactic is never touched */
  focus?: FocusPolicy;
  /** optional stance overrides (神算殘局 puzzles: 0 = 本源, 1 = 心法甲, 2 = 心法乙) */
  stances?: Record<string, 0 | 1 | 2>;
  /** optional awakening tier override (神算殘局 / 論道) */
  awakenOverride?: 0 | 1 | 2;
}
/** symmetric rules of a 論道 topic */
export interface DuelRules {
  /** extra burn damage (1 = doubled) */
  dotMult?: number;
  /** healing multiplier (0.4 = 60% weaker) */
  healMult?: number;
  spd?: number; cdr?: number;
  /** extra damage taken by back-row units */
  backTaken?: number;
  /** both 神通 gauges start here */
  ultStart?: number;
  /** how much stronger the faction cycle bites (1 = unchanged, 2 = twice the edge) */
  adv?: number;
}
/** battle rules a 秘境 blessing can add (all optional, all for the player's side) */
export interface RunBonus {
  /** shield of this fraction of max HP on every hero when a wave starts */
  waveShield?: number;
  /** ult gauge gain multiplier / gauge at the start of the fight */
  ultGain?: number; ultStart?: number;
  /** extra damage multiplier against enemies under 30% HP */
  execute?: number;
  /** every kill heals the whole team by this fraction of max HP */
  killHeal?: number;
  /** extra damage multiplier while the attacker is under 50% HP */
  lowHpDmg?: number;
  /** active skills that hit also leave a burn of this coefficient for 4 s */
  skillBurn?: number;
  /** extra ult strength */
  ultPower?: number;
}
/** a side's 神通 gauge (the enemy side only has one in hero-vs-hero fights: the arena rival) */
export interface UltState { def: UltDef; gauge: number; fullAt: number; queued: number | null; casts: number }

/** the active skill monsters of this archetype use (casters and bosses only) */
export function monsterSkill(arch: Arch | "hero", defId?: string): FoeSpec["skill"] {
  const mv = defId ? moveOf(defId) : null;
  if (mv) return { mult: B.enemyMovePower, def: { id: mv.id, name: mv.name, cd: mv.cd, effects: mv.effects } };
  if (arch !== "caster" && arch !== "boss") return null;
  const boss = arch === "boss";
  const c = boss ? B.enemyBossSkill : B.enemyCasterSkill;
  const effects: Effect[] = [{ type: "damage", target: "enemy_all", coef: c.coef }];
  // 邪咒 also leaves a burn on the weakest back-row hero: a reason to bring a cleanse, or to kill the caster first
  if (!boss) effects.push({ type: "dot", target: "enemy_back", coef: B.curseBurn.coef, dur: B.curseBurn.dur });
  return { mult: 1, def: { id: boss ? "es_mowei" : "es_xiezhou", name: boss ? "魔威" : "邪咒", cd: c.cd, effects } };
}

export interface PetRuntime { def: PetDef; level: number; extraStar: number; cdUntil: number }

export class Battle {
  t = 0;
  allies: Unit[] = [];
  enemies: Unit[] = [];
  events: BEvent[] = [];
  result: BResult = "ongoing";
  wave = 0;
  readonly waves: number;
  /** 鋒矢陣: the arrowhead every melee monster goes for while it stands */
  private drawer: Unit | null = null;
  /** how the hit in progress lands, when it is not a plain swing: a monster skill's name, or 穿透 */
  private hitCause: string | null = null;
  private nextUid = 1;
  readonly limit: number;
  kills = 0;
  /** every enemy death since the last drain; survives wave replacement */
  pendingKills: { uid: number; boss: boolean; defId: string }[] = [];
  /** total damage the player's side dealt (before shields); the 世界王 score */
  dmgDealt = 0;
  /** charges broken by a stun or silence this fight (the 世界王 result names it) */
  interrupts = 0;
  bossKilled = false;
  pet: PetRuntime | null = null;
  /** false = heroes hold their active skill until the player taps it (castNow) */
  autoCast = true;
  /** faction resonance + pair bonuses of the player team (read by skills, cooldowns, stuns) */
  readonly fx: Fx;
  /** the stage affix (campaign only) */
  readonly affix: Affix | null;
  /** the enemy the player marked for focus fire (basic attacks and single-target skills go there first) */
  focus: number | null = null;
  /** optional presentation hints for non-campaign battles */
  bgId?: string;
  label?: string;
  /** boss kit (campaign boss stages): title shown on the boss bar, the HP marks where the fight changes, and the enrage flag */
  bossTitle?: string;
  bossPhases?: { at: number; name: string }[];
  bossEnraged = false;
  /** 戰術 (target policy, hold-stun) copied from the save at the start of the fight */
  tactic: Tactic;
  /** 神通: the player's team ultimate, and the rival team's (arena) */
  ult: UltState | null = null;
  foeUlt: UltState | null = null;
  /** 神域展開: active battlefield divine domain altering 3D weather & granting team-wide stat aura */
  activeDomain: { id: DomainId; name: string; side: "ally" | "enemy"; until: number; stat: StatKey; value: number } | null = null;
  /** true = a full gauge fires at once at auto quality (bots, tests); false = it waits ULT.autoDelay for the player's timed tap */
  autoUlt = true;
  readonly bonus: RunBonus;
  readonly rules: DuelRules;
  private readonly foeFx: Fx;
  /** 論道: both sides get the same opening timings, the same 神通 delay, and take turns acting first on a shared tick */
  private readonly even: boolean;
  /** 對策章原型: this stage's one decisive rule (src/core/proto.ts), or null */
  readonly rule: TraitId | null;

  constructor(state: GameState, public readonly stage: number, private rng: Rng, private setup?: BattleSetup) {
    if (setup?.seed != null) this.rng = new Rng(setup.seed >>> 0);
    this.rules = setup?.rules ?? {};
    this.foeFx = setup?.foeFx ?? {};
    const fair = setup?.fair;
    this.even = !!fair;
    this.waves = setup ? setup.waves.length : 3;
    this.limit = setup ? setup.limit : isBossStage(stage) ? B.bossTime : protoStage(stage) ? B.stageTime * 1.5 : B.stageTime;
    this.rule = setup ? null : ruleOf(stage);
    if (setup) { this.bgId = setup.bgId; this.label = setup.label; }
    this.tactic = { focus: setup?.focus ?? state.tactic?.focus ?? "front", holdStun: state.tactic?.holdStun === true };
    const form = formationOf(fair ? "free" : state.formation);
    const team = setup?.team ?? state.team;
    const base = teamFx(team) as Record<string, number>;
    for (const [k, v] of Object.entries(form.team)) base[k] = (base[k] ?? 0) + (v as number);
    this.fx = base as Fx;
    this.affix = setup ? null : affixOf(stage);
    this.bonus = setup?.bonus ?? {};
    const ultStart = Math.max(this.bonus.ultStart ?? 0, this.rules.ultStart ?? 0);
    const hpMap = setup?.allyHp;
    let slot = 0;
    for (let seat = 0; seat < team.length; seat++) {
      const id = team[seat];
      if (!id) continue;
      if (hpMap && !((hpMap[id] ?? 0) > 0)) continue; // 秘境: a fallen hero stays out
      const def = heroById.get(id)!;
      // a formation seat adds its position bonuses (陣法 / row / 陣眼 / role fit); 自由陣 adds none
      const fs = fair?.stats[id];
      if (fair && !fs) continue; // 論道: only the drafted heroes fight
      let stats = fs ? { ...fs } : form.pos ? applyMods(heroStats(state, id), seatMods(form, seat, def.role).mods) : heroStats(state, id);
      if (setup?.allyMods) stats = applyMods(stats, setup.allyMods);
      // 奇遇抉擇 short campaign buff (campaign only, never fair duels or challenges)
      if (!setup) {
        const ab = adventureBuff(state);
        if (ab && (ab.atk > 0 || ab.hp > 0)) stats = applyMods(stats, { atk_pct: ab.atk, hp_pct: ab.hp });
      }
      const sk = skillById.get(def.active);
      const usk = def.ultimate ? skillById.get(def.ultimate) : undefined;
      const smult = fair ? fair.skillMult : 1 + B.starSkillMult * (state.heroes[id]?.star ?? 0);
      const stanceIdx = setup?.stances?.[id];
      // 論道 (fair) is symmetric and the rival side has no stances, so only an explicit setup (神算殘局) may grant them there
      const stanceEff = stanceIdx !== undefined
        ? (stanceIdx === 0 ? undefined : heroBuildOf(id).stances[stanceIdx - 1]?.effect)
        : fair ? undefined : activeStanceOf(state, id)?.effect;
      const awk = setup?.awakenOverride ?? (fair ? 1 : awakeningTier(state.heroes[id]));
      const fourSet = fair ? null : heroFourSet(state, id);
      this.allies.push({
        uid: this.nextUid++, side: "ally", defId: id, name: def.name, faction: def.faction, slot: slot++, depth: 0, lane: 1,
        stats, hp: stats.hp, maxHp: stats.hp, shields: [], buffs: [], dots: [], stunUntil: 0, tauntUntil: 0, spirit: 0,
        nextAct: attackInterval(stats.spd) * (0.3 + 0.12 * slot),
        skill: sk ? { def: sk, cdUntil: def.role === "support" ? B.supportOpen : (sk.cd ?? 9) * 0.5, mult: smult } : null,
        ultimate: usk ? { def: usk, mult: smult } : null,
        alive: true, arch: "hero", role: def.role,
        stance: stanceEff, awaken: awk, fourSet, basicCount: 0, critEchoAt: -10,
      });
      const nu = this.allies[this.allies.length - 1] as Unit;
      if (hpMap) nu.hp = Math.max(1, Math.min(nu.maxHp, Math.round(nu.maxHp * (hpMap[id] as number))));
      if (form.pos) { const p = form.pos[seat]!; nu.depth = p.depth; nu.lane = p.lane; }
      if (form.draw && seat === form.eye) this.drawer = nu;
    }
    if (this.allies.length && ULT.power > 0) this.ult = { def: ultOf(this.allies.map((a) => a.faction)), gauge: Math.min(ULT.max, ultStart), fullAt: ultStart >= ULT.max ? 0 : -1, queued: null, casts: 0 };
    if (!fair && state.activePet && state.pets[state.activePet]) {
      const def = petById.get(state.activePet)!;
      const lv = state.pets[state.activePet]!.level;
      this.pet = { def, level: lv, extraStar: Math.floor(lv / B.petStarEvery), cdUntil: def.skill.cd * 0.6 };
    }
    if (!form.pos) this.place(this.allies);
    this.spawnWave();
  }

  /** assign depth / lane for drawing: the tail of a side is its back row, a boss stands alone in front-centre */
  private place(list: Unit[]): void {
    const n = list.length;
    // a 守護 石魔 always stands in the back row (two at most), even when the side is small
    const nb = Math.min(n - 1, Math.max(Math.min(2, Math.floor(n / 2)), Math.min(2, list.filter((u) => u.trait === "guard").length)));
    const lanes = (k: number, i: number) => (k <= 1 ? 1 : (i * 2) / (k - 1));
    const front = list.slice(0, n - nb), back = list.slice(n - nb);
    const boss = front.find((u) => u.arch === "boss");
    const rest = front.filter((u) => u !== boss);
    if (boss) { boss.depth = 0; boss.lane = 1; }
    rest.forEach((u, i) => { u.depth = boss ? 1 : 0; u.lane = boss ? (rest.length <= 1 ? 0.2 : i === 0 ? 0 : 2) : lanes(rest.length, i); });
    back.forEach((u, i) => { u.depth = 2; u.lane = nb === 1 ? 1 : 0.5 + i; });
  }

  private spawnFromSetup(): void {
    const specs = (this.setup as BattleSetup).waves[this.wave] as FoeSpec[];
    this.enemies = specs.map((f, slot) => ({
      uid: this.nextUid++, side: "enemy" as const, defId: f.defId, name: f.name, faction: f.faction, slot, depth: 0, lane: 1,
      stats: { ...f.stats }, hp: f.stats.hp, maxHp: f.stats.hp, shields: [], buffs: [], dots: [], stunUntil: 0, tauntUntil: 0,
      nextAct: this.t + attackInterval(f.stats.spd) * (this.even ? 0.3 + 0.12 * (slot + 1) : 0.5 + 0.15 * (slot + 1)),
      skill: f.skill ? { def: f.skill.def, cdUntil: this.t + (this.even ? (f.skill.def.cd ?? 9) * 0.5 : firstMoveAt(f.skill.def.cd ?? 9, slot, f.arch)), mult: f.skill.mult } : null,
      alive: true, arch: f.arch, role: f.role, heroImg: f.img,
    }));
    for (const e of this.enemies) this.armTrait(e);
    // monster waves of the challenge modes get the same formation (tough in front, casters behind); rival heroes keep their order
    if (this.enemies.every((e) => e.arch !== "hero")) {
      this.enemies.sort((a, b) => this.rankOf(a) - this.rankOf(b) || a.slot - b.slot);
      this.enemies.forEach((e, i) => { e.slot = i; });
    }
    this.place(this.enemies);
    const sb = this.setup?.bossPhases ? this.enemies.find((e) => e.arch === "boss") : undefined;
    if (sb) this.armBoss(sb);
    if (!this.foeUlt && this.enemies.length && this.enemies.every((e) => e.arch === "hero")) this.foeUlt = { def: ultOf(this.enemies.map((e) => e.faction)), gauge: Math.min(ULT.max, this.rules.ultStart ?? 0), fullAt: (this.rules.ultStart ?? 0) >= ULT.max ? this.t : -1, queued: null, casts: 0 };
    this.focus = null;
    this.waveStartPerks();
    this.events.push({ t: this.t, kind: "wave", amt: this.wave + 1 });
  }

  /** where a monster stands: boss alone in front, tough ones next, casters behind; a 守護 石魔 always ends up in the back row */
  private rankOf(u: Unit): number {
    if (u.arch === "boss") return 0;
    if (u.trait === "guard") return 4;
    return ({ brute: 1, swarm: 2, caster: 3 } as Record<string, number>)[u.arch] ?? 2;
  }

  /** give an ordinary monster its trait (by definition id) and the one-off setup that trait needs */
  private armTrait(u: Unit): void {
    if (u.side !== "enemy" || u.arch === "hero" || u.arch === "boss") return;
    const mv = moveOf(u.defId);
    if (mv) u.windupLen = mv.windup; // 0 = a swarm move that lands at once
    const id = TRAIT_OF[u.defId];
    if (!id) return;
    u.trait = id; u.ts = { next: this.t + 3, stacks: 0, decoyUntil: 0 };
    if (id === "thorns") u.stats = { ...u.stats, reflect: u.stats.reflect + (this.rule === "thorns" ? PROTO.thornsReflect : TN.thornsReflect) };
    if (id === "silence" && this.rule === "silence") { // the rule: one charged spell that silences the whole team, instead of the small periodic curse
      u.ts.next = 1e9;
      u.skill = { def: { id: "em_nihun_all", name: "溺魂水咒", cd: PROTO.silenceCd, effects: [{ type: "damage", target: "enemy_all", coef: PROTO.drownCoef }, { type: "silence", target: "enemy_all", dur: PROTO.silenceAll }] } as any, cdUntil: this.t + 3, mult: 1 };
      u.windupLen = PROTO.silenceWindup;
    }
    if (id === "gaze") {
      u.skill = { def: { id: "es_xiezhou", name: GAZE_NAME[u.defId] ?? "凝視", cd: TN.gaze.cd, effects: [{ type: "stun", target: "enemy_one", dur: TN.gaze.stun }] }, cdUntil: this.t + TN.gaze.cd * 0.5, mult: 1 };
      u.windupLen = TN.gaze.windup;
    }
  }

  private spawnWave(): void {
    if (this.setup) { this.spawnFromSetup(); return; } // spawnFromSetup already runs waveStartPerks once
    this.enemies = [];
    let slot = 0;
    const make = (id: string): Unit => {
      const def = enemyById.get(id)!;
      const stats = enemyStats(def.arch, this.stage);
      const tough = B.campaignTough(this.stage) * endlessToughOf(this.stage, B);
      stats.hp = Math.floor(stats.hp * B.campaignHp * tough * (isBossStage(this.stage) ? 1 : B.earlyHp(this.stage)));
      stats.atk = Math.floor(stats.atk * B.campaignAtk(this.stage) * tough * (isBossStage(this.stage) ? 1 : B.earlyHp(this.stage)));
      if (protoStage(this.stage)) { stats.hp = Math.floor(stats.hp * PROTO.hp * PROTO_TUNE.enemyMul); stats.atk = Math.floor(stats.atk * PROTO.atk * PROTO_TUNE.enemyMul); }
      const eskill = monsterSkill(def.arch, id);
      return {
        uid: this.nextUid++, side: "enemy", defId: id, name: def.name, faction: def.faction, slot: slot++, depth: 0, lane: 1,
        stats, hp: stats.hp, maxHp: stats.hp, shields: [], buffs: [], dots: [], stunUntil: 0, tauntUntil: 0,
        nextAct: this.t + attackInterval(stats.spd) * (0.5 + 0.15 * slot),
        skill: eskill ? { def: eskill.def, cdUntil: this.t + firstMoveAt(eskill.def.cd ?? 9, slot - 1, def.arch), mult: eskill.mult } : null,
        alive: true, arch: def.arch, role: def.arch,
      };
    };
    // fixed per-stage composition (src/core/encounters.ts): the same stage always spawns the same wave
    for (const id of waveOf(this.stage, this.wave)) {
      const u = make(id);
      this.enemies.push(u);
      if (u.arch === "boss") this.armBoss(u); else this.armTrait(u);
    }
    // formation: the tough ones stand in front, casters behind them (so who you hit first is a real choice)
    this.enemies.sort((a, b) => this.rankOf(a) - this.rankOf(b) || a.slot - b.slot);
    this.enemies.forEach((e, i) => { e.slot = i; });
    this.place(this.enemies);
    const bs = this.affix?.fx.enemyShield;
    if (bs) for (const e of this.enemies) e.shields.push({ amt: Math.floor(e.maxHp * bs), until: this.t + 45 });
    this.focus = null;
    this.waveStartPerks();
    this.events.push({ t: this.t, kind: "wave", amt: this.wave + 1 });
  }

  // ---- campaign boss kit: signature skill + three HP phases (summon at 75%, enrage at 50%, last stand at 25%) ----
  private bossUnit?: Unit;
  private phaseIdx = 0;
  private armBoss(bu: Unit): void {
    const kit = kitOf(bu.defId);
    bu.skill = { def: { id: kit.skill.id, name: kit.skill.name, cd: kit.skill.cd, effects: kit.skill.effects }, cdUntil: this.t + kit.skill.cd * 0.6, mult: 1 };
    this.bossUnit = bu; this.phaseIdx = 0; this.bossEnraged = false;
    this.bossTitle = kit.title;
    this.bossPhases = BOSS_PHASES.map((p) => ({ at: p.at, name: p.name }));
  }

  private bossPhaseStep(): void {
    const bu = this.bossUnit;
    if (!bu || !bu.alive) return;
    while (this.phaseIdx < BOSS_PHASES.length && bu.hp / bu.maxHp <= (BOSS_PHASES[this.phaseIdx] as (typeof BOSS_PHASES)[number]).at) {
      const ph = BOSS_PHASES[this.phaseIdx] as (typeof BOSS_PHASES)[number];
      this.events.push({ t: this.t, kind: "phase", dst: bu.uid, text: ph.name, amt: this.phaseIdx });
      this.phaseIdx++;
      if (ph.kind === "summon") this.summonAdds(bu);
      else if (ph.kind === "enrage") this.enrage(bu);
      else this.lastStand(bu);
    }
  }

  private summonAdds(bu: Unit): void {
    const ch = chapterOf(this.stage);
    const lanes = [0.1, 1.9, 1];
    // challenge modes: the escorts are copies of an escort already standing next to the boss (their stats already carry the mode's strength)
    const tmpl = this.setup ? this.enemies.find((e) => e !== bu && !e.summoned && e.arch !== "boss") : undefined;
    for (let i = 0; i < B.bossAdds.count; i++) {
      if (this.enemies.filter((e) => e.alive).length >= 5) break;
      const id = tmpl ? tmpl.defId : (ch.enemies[0] as string);
      const def = enemyById.get(id)!;
      const base = tmpl ? tmpl.stats : this.setup ? { ...bu.stats, hp: Math.floor(bu.stats.hp * 0.4), atk: Math.floor(bu.stats.atk * 0.5) } : enemyStats(def.arch, this.stage);
      const stats = { ...base, hp: Math.max(1, Math.floor(base.hp * B.bossAdds.hp)), atk: Math.max(1, Math.floor(base.atk * B.bossAdds.atk)) };
      const add: Unit = {
        uid: this.nextUid++, side: "enemy", defId: id, name: def.name, faction: def.faction, slot: this.enemies.length, depth: 1, lane: lanes[i] as number,
        stats, hp: stats.hp, maxHp: stats.hp, shields: [], buffs: [], dots: [], stunUntil: 0, tauntUntil: 0,
        nextAct: this.t + attackInterval(stats.spd) * (0.8 + 0.2 * i), skill: null, alive: true, arch: def.arch, role: def.arch, summoned: true,
      };
      this.armTrait(add);
      if (add.trait === "gaze") add.skill = null; // escorts never charge a stun
      this.enemies.push(add);
    }
    void bu;
  }

  private enrage(bu: Unit): void {
    this.bossEnraged = true;
    bu.buffs.push({ stat: "atk_pct", value: B.bossEnrage.atk, until: 1e9 }, { stat: "spd_pct", value: B.bossEnrage.spd, until: 1e9 });
    // shake off every negative state (burns, armour breaks) and any stun; a charge already in progress keeps its telegraph
    bu.dots = []; bu.buffs = bu.buffs.filter((b) => b.value >= 0);
    bu.stunUntil = 0; if (!bu.windup) bu.nextAct = Math.min(bu.nextAct, this.t);
    if (bu.skill) { bu.skill.def = { ...bu.skill.def, cd: (bu.skill.def.cd ?? 8) * B.bossEnrage.cd }; bu.skill.cdUntil = Math.min(bu.skill.cdUntil, this.t + 1.2); }
  }

  private lastStand(bu: Unit): void {
    const base = bu.skill;
    bu.skill = { def: { id: "es_mowei", name: "天崩", cd: B.bossLastStand.retry, effects: [{ type: "damage", target: "enemy_all", coef: B.bossLastStand.coef }] }, cdUntil: this.t, mult: 1 };
    bu.windupLen = B.bossLastStand.windup; bu.windup = 0; bu.nextAct = Math.min(bu.nextAct, this.t + 0.3);
    bu.afterCast = () => { bu.windupLen = undefined; bu.afterCast = undefined; bu.skill = base; if (base) base.cdUntil = this.t + (base.def.cd ?? 8); };
  }

  // ---- effective stats with buffs ----
  private mod(u: Unit, stat: StatKey): number {
    let v = 0;
    for (const b of u.buffs) if (b.stat === stat && b.until > this.t) v += b.value;
    return v;
  }
  private atk(u: Unit) {
    const fury = u.stance === "low_hp_fury" && u.hp / u.maxHp < 0.55 ? 0.2 : 0;
    return u.stats.atk * (1 + this.mod(u, "atk_pct") + fury + (u.side === "enemy" ? this.affix?.fx.enemyAtk ?? 0 : 0));
  }
  private def(u: Unit) { return u.stats.def * (1 + this.mod(u, "def_pct")); }
  private spd(u: Unit) { return u.stats.spd * (1 + this.mod(u, "spd_pct") + (this.affix?.fx.spd ?? 0) + (this.rules.spd ?? 0)); }
  private foes(u: Unit) { return (u.side === "ally" ? this.enemies : this.allies).filter((x) => x.alive); }
  private friends(u: Unit) { return (u.side === "ally" ? this.allies : this.enemies).filter((x) => x.alive); }

  // ---- rows: the back row is the rear two units of a side (one unit when a side has only three) ----
  private isBack(u: Unit): boolean { return u.depth === 2; }
  /** the front-most pool of a side: the units no deeper than the shallowest non-back one (first in line order wins) */
  private frontOf(foes: Unit[]): Unit | undefined {
    let best: Unit | undefined;
    for (const f of foes) if (!this.isBack(f) && (!best || f.depth < best.depth)) best = f;
    return best ?? foes[0];
  }
  private weakest(list: Unit[]): Unit | undefined {
    let best: Unit | undefined;
    for (const f of list) if (!best || f.hp / f.maxHp < best.hp / best.maxHp) best = f;
    return best;
  }
  /** who a single-target attack of `u` goes to */
  private pickFoe(u: Unit, foes: Unit[]): Unit | undefined {
    if (foes.length === 0) return undefined;
    if (u.side === "ally") {
      const bait = foes.find((x) => x.tauntUntil > this.t); // an enemy hero that taunted (arena) pulls attacks, focus or not
      if (bait) return bait;
      const f = this.focus != null ? foes.find((x) => x.uid === this.focus) : undefined;
      return f ?? this.byTactic(foes);
    }
    const taunter = foes.find((f) => f.tauntUntil > this.t);
    if (taunter) return taunter;
    if (u.arch === "caster") { const back = foes.filter((f) => this.isBack(f)); if (back.length) return this.weakest(back); }
    if (this.drawer?.alive && foes.includes(this.drawer)) return this.drawer;
    return LANES.on ? this.laneFront(u, foes) : this.frontOf(foes);
  }

  /** 站位: a god is covered while a living ally stands in front of it in its lane */
  private covered(f: Unit, side: Unit[]): boolean {
    return side.some((o) => o !== f && o.alive && o.depth < f.depth && Math.abs(o.lane - f.lane) <= LANES.reach);
  }
  /** a melee monster hits the reachable god nearest to its own lane (then the front-most, then line order) */
  private laneFront(u: Unit, foes: Unit[]): Unit | undefined {
    const open = foes.filter((f) => !this.covered(f, foes));
    // a swarm monster goes for the most wounded god it can reach; others for the nearest one in their lane
    if (u.arch === "swarm") return this.weakest(open.length ? open : foes);
    let best: Unit | undefined; let bd = Infinity;
    for (const f of open.length ? open : foes) {
      const d = Math.abs(f.lane - u.lane) * 10 + f.depth;
      if (d < bd) { bd = d; best = f; }
    }
    return best;
  }
  /** the god standing right behind `f` in its lane (for attacks that pierce a line) */
  private behind(f: Unit, side: Unit[]): Unit | undefined {
    let best: Unit | undefined;
    for (const o of side) if (o !== f && o.alive && o.depth > f.depth && Math.abs(o.lane - f.lane) <= LANES.reach && (!best || o.depth < best.depth)) best = o;
    return best;
  }

  /** 戰術: how the team picks its own target when the player has not tapped one */
  private byTactic(foes: Unit[]): Unit | undefined {
    switch (this.tactic.focus) {
      case "back": { const back = foes.filter((f) => this.isBack(f)); return back.length ? this.weakest(back) : this.frontOf(foes); }
      case "weak": return this.weakest(foes);
      case "threat": {
        let best: Unit | undefined; let bs = 0;
        for (const f of foes) {
          const s = this.threat(f);
          if (s > bs || (s === bs && s > 0 && best && f.hp / f.maxHp < best.hp / best.maxHp)) { best = f; bs = s; }
        }
        return best ?? this.frontOf(foes);
      }
      default: return this.frontOf(foes);
    }
  }
  /** how much it pays to kill this enemy first: a charging skill, then the support traits, then casters */
  private threat(f: Unit): number {
    if (f.windup) return 100;
    const byTrait: Partial<Record<TraitId, number>> = { mend: 90, gaze: 85, silence: 75, curse: 70, devour: 65, guard: 30 };
    if (f.trait && (byTrait[f.trait] ?? 0) > 0) return byTrait[f.trait] as number;
    return f.arch === "caster" ? 40 : 0;
  }

  private pickTargets(u: Unit, target: Target): Unit[] {
    const foes = this.foes(u);
    const fr = this.friends(u);
    switch (target) {
      case "enemy_all": return foes;
      case "enemy_one": {
        // 自動斷招: a single-target stun always goes to a charging enemy first
        if (u.side === "ally" && u.skill?.def.effects?.some(breaksCharge)) { const ch = foes.find((f) => f.windup); if (ch) return [ch]; }
        const f = this.pickFoe(u, foes); return f ? [f] : [];
      }
      case "enemy_line": {
        // 貫穿: the usual target and whoever stands right behind it in the same lane
        const f = this.pickFoe(u, foes); if (!f) return [];
        const b = this.behind(f, foes); return b ? [f, b] : [f];
      }
      case "enemy_row": {
        // 橫掃: every unit of the front-most row
        const d = Math.min(...foes.map((f) => f.depth)); return foes.filter((f) => f.depth === d);
      }
      case "enemy_back": {
        const back = foes.filter((f) => this.isBack(f));
        const w = this.weakest(back.length ? back : foes);
        return w ? [w] : [];
      }
      case "ally_all": return fr;
      case "ally_lowhp": { const w = this.weakest(fr); return w ? [w] : []; }
      case "self": return [u];
      default: return []; // unknown target in future data: do nothing rather than throw inside the sim loop
    }
  }

  /** an interrupt's floating text; in 世界王 it also opens the break window (the reason to save a stun or the 神通 for the charge) */
  private openBreak(t: Unit): string {
    this.interrupts++;
    const w = this.setup?.breakWindow;
    if (!w) return "打斷！";
    t.brokenUntil = this.t + w.dur;
    return `打斷！破綻 ×${w.mult}`;
  }

  /** 破綻: stunned, armour-broken or burning. Anything hitting it deals more. */
  isExposed(u: Unit): boolean {
    return (u.brokenUntil ?? 0) > this.t || u.stunUntil > this.t || u.dots.length > 0 || u.buffs.some((b) => b.stat === "def_pct" && b.value < 0 && b.until > this.t);
  }

  private dealDamage(src: Unit, dst: Unit, coef: number, isDot = false, opt: { vsExposed?: number; execute?: { below: number; mult: number }; basic?: boolean; single?: boolean; ultScale?: number; forceCrit?: boolean; followUp?: boolean } = {}): void {
    if (!dst.alive) return;
    // 飄忽: single-target hits can miss; area skills and burns always land
    if (!isDot && opt.single && dst.trait === "dodge" && this.rng.next() < TN.dodgeChance) { this.mark(dst, "閃避"); return; }
    const crit = !isDot && (opt.forceCrit || this.rng.next() < src.stats.crit + this.mod(src, "crit"));
    const defMod = this.mod(dst, "def_pct");
    let extra = 1; let label = "";
    const exposed = this.isExposed(dst);
    if (!isDot) {
      if ((dst.brokenUntil ?? 0) > this.t) { extra *= this.setup?.breakWindow?.mult ?? B.exposedMult; label = "破綻 "; }
      else if (exposed) { extra *= B.exposedMult; label = "破綻 "; }
      if (opt.vsExposed && exposed) { extra *= 1 + opt.vsExposed; label = "借勢 "; }
      if (opt.execute && dst.hp / dst.maxHp < opt.execute.below) { extra *= opt.execute.mult; label = "斬殺 "; }
      // 雙心法 & 九幽四件套裝戰鬥乘區
      if (src.stance === "exposed_surge" && exposed) {
        extra *= 1.18;
        if (!opt.followUp && src.ultimate) src.spirit = Math.min(100, (src.spirit ?? 0) + 6);
      }
      if (src.stance === "boss_slayer" && (dst.arch === "boss" || dst.hp / dst.maxHp >= 0.6)) extra *= 1.18;
      if (src.fourSet === "exposed_dmg" && exposed) extra *= 1.1;
      if (dst.stance === "taunt_ward" && dst.tauntUntil > this.t) extra *= 0.82;
      extra *= this.traitTaken(dst, !!opt.basic);
      if (this.rules.backTaken && this.isBack(dst)) extra *= 1 + this.rules.backTaken;
      if (opt.single && dst.side === "enemy" && dst.arch !== "hero" && dst.trait !== "guard" && this.isBack(dst) && this.enemies.some((e) => e.alive && !this.isBack(e))) extra *= 1 - TN.coverCut;
      if (src.side === "ally") {
        if (this.bonus.execute && dst.hp / dst.maxHp < 0.3) extra *= 1 + this.bonus.execute;
        if (this.bonus.lowHpDmg && src.hp / src.maxHp < 0.5) extra *= 1 + this.bonus.lowHpDmg;
      }
    }
    const dmg = calcDamage({
      atk: this.atk(src), coef, def: isDot ? 0 : dst.stats.def, defMod: isDot ? 0 : defMod,
      dmgPct: src.stats.dmgPct + this.mod(src, "dmg_pct"),
      advMult: (isDot ? 1 : this.adv(src.faction, dst.faction)) * extra, crit, critDmg: src.stats.critDmg + this.mod(src, "crit_dmg"),
    });
    this.applyHit(src, dst, dmg, crit, isDot, src.side === "ally" ? label : "", isDot, opt.ultScale ?? 1);
    if (crit && !isDot && src.side === "ally" && src.alive) {
      if (src.fourSet === "crit_spirit" && src.ultimate) src.spirit = Math.min(100, (src.spirit ?? 0) + 4);
      if (src.stance === "crit_echo" && this.t >= (src.critEchoAt ?? -10) + 1.0) {
        src.critEchoAt = this.t;
        if (src.skill) src.skill.cdUntil = Math.max(this.t, src.skill.cdUntil - 0.6);
        if (src.ultimate) src.spirit = Math.min(100, (src.spirit ?? 0) + 4);
      }
    }
    const shieldRefl = dst.stance === "shield_bash" && dst.shields.some((s) => s.until > this.t && s.amt > 0) ? 0.15 : 0;
    const refl = dst.stats.reflect + this.mod(dst, "reflect") + shieldRefl;
    if (!isDot && refl > 0 && dst.alive && src.alive) {
      const back = Math.max(1, Math.floor(dmg * refl));
      this.applyHit(dst, src, back, false, true, "", false); // goes through shields and the kill path; a reflected kill is not a burn kill (屍變 still triggers)
    }
    const furyLs = src.stance === "low_hp_fury" && src.hp / src.maxHp < 0.55 ? 0.1 : 0;
    const ls = src.stats.lifesteal + this.mod(src, "lifesteal") + furyLs;
    if (ls > 0 && src.alive) this.heal(src, Math.floor(dmg * ls), src);
    // 劇毒: every hit leaves (or refreshes) a short poison, which also counts as 破綻 while it lasts
    if (!isDot && src.trait === "poison" && dst.alive) {
      const old = dst.dots.find((d) => d.tag === "poison" && d.src === src.uid);
      if (old) { old.start = this.t; old.done = 0; }
      else dst.dots.push({ coef: TN.poison.coef, atk: this.atk(src), start: this.t, total: TN.poison.dur, done: 0, src: src.uid, tag: "poison" });
    }
  }

  /** faction cycle multiplier; a 論道 topic can sharpen it on both sides */
  private adv(a: Faction, b: Faction): number {
    const f = faction(a, b);
    return this.rules.adv ? 1 + (f - 1) * this.rules.adv : f;
  }

  /** the damage multiplier a monster's own trait gives against one incoming (non-burn) hit */
  private traitTaken(dst: Unit, basic: boolean): number {
    let m = 1;
    if (dst.side !== "enemy") return m;
    if (dst.trait === "pack") m *= 1 - Math.min(TN.packMax, TN.packPer * this.friends(dst).filter((x) => x !== dst && x.trait === "pack").length);
    if (dst.trait === "ironhide" && basic) m *= TN.ironhideBasic;
    if (dst.trait === "thorns" && this.rule === "thorns") m *= PROTO.thornsDirect; // the rule: the bark shrugs off blades, not fire
    if (dst.trait === "decoy" && (dst.ts?.decoyUntil ?? 0) > this.t) m *= this.rule === "decoy" ? PROTO.decoyTaken : TN.decoyTaken;
    if (dst.trait !== "guard" && this.friends(dst).some((x) => x.trait === "guard")) m *= 1 - TN.guardCut;
    return m;
  }

  private applyHit(src: Unit, dst: Unit, dmg: number, crit: boolean, isDot: boolean, label = "", burn = isDot, ultScale = 1): void {
    if (dst.side === "enemy" && this.affix?.fx.enemyTaken) dmg = Math.floor(dmg * (1 + this.affix.fx.enemyTaken));
    if (src.side === "ally" && dst.side === "enemy") this.dmgDealt += Math.max(0, dmg);
    let left = dmg;
    dst.shields = dst.shields.filter((s) => s.until > this.t && s.amt > 0);
    for (const s of dst.shields) {
      const take = Math.min(s.amt, left);
      s.amt -= take; left -= take;
      if (left <= 0) break;
    }
    dst.hp -= left;
    if (!isDot && dmg > 0 && src !== dst) this.charge(src.side, ULT.perHit * ultScale * (crit ? 1.5 : 1));
    if (left > 0) this.charge(dst.side, (ULT.perHurtPct * 100 * Math.min(left, dst.maxHp)) / dst.maxHp);
    const ev: BEvent = { t: this.t, kind: isDot ? "dot" : crit ? "crit" : "hit", src: src.uid, dst: dst.uid, amt: dmg };
    if (label) ev.text = label;
    this.events.push(ev);
    if (dst.hp <= 0) this.kill(dst, burn, src);
  }

  private heal(dst: Unit, amt: number, src: Unit): void {
    if (!dst.alive || amt <= 0) return;
    // 重傷: negative heal_pct on the target cuts the healing it receives (never below 20%)
    let cut = 0;
    for (const b of dst.buffs) if (b.stat === "heal_pct" && b.value < 0 && b.until > this.t) cut += b.value;
    if (cut < 0) amt = Math.floor(amt * Math.max(0.2, 1 + cut));
    if (amt <= 0) return;
    const real = Math.min(dst.maxHp - dst.hp, amt);
    dst.hp += real;
    this.events.push({ t: this.t, kind: "heal", src: src.uid, dst: dst.uid, amt: Math.max(real, 0) });
    // 心法・甘露迅捷: healing an ally grants +15% SPD for 4s (refreshed, never stacked)
    if (src.side === "ally" && dst.side === "ally" && src.stance === "heal_haste" && amt > 0) {
      const old = dst.buffs.find((b) => b.tag === "heal_haste" && b.until > this.t);
      if (old) old.until = this.t + 4;
      else dst.buffs.push({ stat: "spd_pct", value: 0.15, until: this.t + 4, tag: "heal_haste" });
    }
    // 慈光: a support god's overhealing on an ally becomes a ward (one per god: topped up to a cap and refreshed, never stacked)
    if (src.side === "ally" && dst.side === "ally" && src.role === "support" && amt > real) {
      const cap = Math.floor(dst.maxHp * B.overhealWardCap);
      let w = dst.shields.find((s) => s.ward && s.until > this.t);
      if (!w) { w = { amt: 0, until: 0, ward: true }; dst.shields.push(w); }
      const add = Math.min(cap - w.amt, Math.floor((amt - real) * B.overhealWard));
      w.until = this.t + B.overhealWardDur;
      if (add > 0) { w.amt += add; this.events.push({ t: this.t, kind: "shield", src: src.uid, dst: dst.uid, amt: add }); }
    }
  }

  private kill(u: Unit, byBurn = false, by?: Unit): void {
    if (!u.alive) return;
    // 屍變: the first death is undone (stunned for a moment, so it is also 破綻), unless a burn finished it
    if (u.trait === "revive" && u.ts && !u.ts.revived && !byBurn) {
      u.ts.revived = true; u.hp = Math.max(1, Math.floor(u.maxHp * TN.reviveHp)); u.dots = []; u.buffs = [];
      u.windup = 0; u.stunUntil = this.t + TN.reviveDelay; u.nextAct = u.stunUntil; this.mark(u, "屍變・起身");
      return;
    }
    // 蓮花化身 / 神恩不死: heroic revive protection prevents lethal blow once
    if (u.revive && !u.revive.used && u.revive.until > this.t) {
      u.revive.used = true; u.saved = true;
      u.hp = Math.max(1, Math.floor(u.maxHp * u.revive.hpPct));
      u.dots = []; u.stunUntil = 0; u.silenceUntil = 0;
      u.spirit = Math.min(100, (u.spirit ?? 0) + 50);
      this.mark(u, "浴火重生！");
      this.events.push({ t: this.t, kind: "heal", src: u.uid, dst: u.uid, amt: u.hp });
      return;
    }
    u.alive = false; u.hp = 0; u.windup = 0;
    if (this.focus === u.uid) this.focus = null;
    const dev: BEvent = { t: this.t, kind: "death", dst: u.uid };
    // a fallen god says who felled it and how (15th playtest: "nothing on screen explains why the top lane died first")
    if (u.side === "ally" && by && by.side === "enemy") { dev.src = by.uid; dev.text = byBurn ? "灼燒" : this.hitCause ?? (by.arch === "caster" ? "法術" : by.arch === "boss" ? "首領" : by.arch === "hero" ? "鬥法" : "近戰"); }
    this.events.push(dev);
    this.charge(u.side === "enemy" ? "ally" : "enemy", ULT.perKill);
    if (u.side === "enemy" && this.bonus.killHeal) for (const a of this.allies) if (a.alive) this.heal(a, Math.floor(a.maxHp * this.bonus.killHeal), a);
    if (u.side === "enemy" && by && by.alive && by.side === "ally" && by.stance === "kill_frenzy") {
      this.heal(by, Math.floor(by.maxHp * 0.15), by);
      if (by.skill) by.skill.cdUntil = Math.max(this.t, by.skill.cdUntil - 2.5);
      this.mark(by, "心法・斬殺再動");
    }
    if (u.side === "enemy") {
      if (!u.summoned) { this.kills++; this.pendingKills.push({ uid: u.uid, boss: u.arch === "boss", defId: u.defId }); }
      if (u.arch === "boss") this.bossKilled = true;
      this.onEnemyDeath(u);
      // the campaign boss falls: its escorts (and summons) vanish with it
      if (u === this.bossUnit) for (const e of this.enemies) if (e.alive && e !== u) { e.alive = false; e.hp = 0; e.windup = 0; this.events.push({ t: this.t, kind: "death", dst: e.uid }); }
    }
  }

  /** 吞噬 feeds on every death; 分裂 leaves two small clouds behind */
  private onEnemyDeath(u: Unit): void {
    for (const e of this.enemies) {
      if (!e.alive || e.trait !== "devour" || !e.ts || e.ts.stacks >= TN.devourMax) continue;
      e.ts.stacks++; e.buffs.push({ stat: "atk_pct", value: TN.devourPer, until: 1e9 }); this.mark(e, `吞噬 ×${e.ts.stacks}`);
    }
    if (u.trait === "split" && this.enemies.filter((e) => e.alive).length + TN.splitCount <= 6) {
      for (let i = 0; i < TN.splitCount; i++) {
        const stats = { ...u.stats, hp: Math.max(1, Math.floor(u.maxHp * TN.splitHp)), atk: Math.max(1, Math.floor(u.stats.atk * TN.splitAtk)) };
        this.enemies.push({
          uid: this.nextUid++, side: "enemy", defId: u.defId, name: u.name, faction: u.faction, slot: this.enemies.length, depth: u.depth, lane: Math.min(2, Math.max(0, u.lane + (i === 0 ? -0.45 : 0.45))),
          stats, hp: stats.hp, maxHp: stats.hp, shields: [], buffs: [], dots: [], stunUntil: 0, tauntUntil: 0,
          nextAct: this.t + attackInterval(stats.spd) * (0.8 + 0.2 * i), skill: null, alive: true, arch: u.arch, role: u.role, heroImg: u.heroImg, summoned: true,
        });
      }
      this.mark(u, "分裂！");
    }
  }

  private mark(dst: Unit, text: string): void { this.events.push({ t: this.t, kind: "mark", dst: dst.uid, text }); }

  /** team-side multipliers from resonance, pairs and the stage affix (allies only unless the affix says otherwise) */
  private fxOf(caster: Unit): { heal: number; shield: number; dot: number; stun: number; cdr: number } {
    const ally = caster.side === "ally";
    const a = this.affix?.fx;
    const side = ally ? this.fx : this.foeFx; // the rival side only has effects in a 論道 (setup.foeFx); elsewhere it is empty
    const r = this.rules;
    return {
      heal: (1 + (side.healMult ?? 0) + (ally ? a?.allyHeal ?? 0 : 0)) * (r.healMult ?? 1),
      shield: 1 + (side.shieldMult ?? 0),
      dot: 1 + (side.dotMult ?? 0) + (a?.dotMult ?? 0) + (r.dotMult ?? 0),
      stun: side.stunPlus ?? 0,
      cdr: Math.min(0.5, (side.cdr ?? 0) + (r.cdr ?? 0)),
    };
  }

  private applyEffect(caster: Unit, e: Effect, mult: number, cache: Map<Target, Unit[]>): void {
    // every effect of one cast shares its targets: the stun lands on the unit that was hit, the heal and its shield on the same ally
    let targets = cache.get(e.target);
    if (!targets) { targets = this.pickTargets(caster, e.target); cache.set(e.target, targets); }
    const f = this.fxOf(caster);
    for (const t of targets) {
      if (!t.alive) continue;
      switch (e.type) {
        case "damage": {
          const hits = Math.max(1, e.hits ?? 1);
          const perCoef = (e.coef * mult) / hits;
          if (e.shatter && t.shields.some((s) => s.until > this.t && s.amt > 0)) {
            t.shields = [];
            this.mark(t, "碎盾！");
          }
          const wasAlive = t.alive;
          for (let h = 0; h < hits; h++) {
            if (!t.alive) break;
            this.dealDamage(caster, t, perCoef * (e.shatter ? 1.15 : 1), false, { ...e, single: e.target === "enemy_one" || e.target === "enemy_back", ultScale: 1 / hits });
          }
          if (e.resetOnKill && wasAlive && !t.alive && caster.skill) {
            caster.skill.cdUntil = this.t;
            caster.spirit = Math.min(100, (caster.spirit ?? 0) + 20);
            this.mark(caster, "斬殺再動！");
          }
          break;
        }
        case "heal": {
          const miss = e.scaleMissing ? 1 + e.scaleMissing * (1 - t.hp / t.maxHp) : 1;
          // 群療疊加: a second group heal on the same god soon after another healer's group heal heals less
          let stack = 1;
          if (e.target === "ally_all") {
            const g = t.groupHeal;
            if (g && g.src !== caster.uid && this.t - g.t < B.groupHealWindow) stack = B.groupHealStack;
            t.groupHeal = { t: this.t, src: caster.uid };
          }
          this.heal(t, Math.floor(this.atk(caster) * e.coef * mult * (1 + caster.stats.healPct) * miss * stack * Math.max(0, f.heal)), caster);
          break;
        }
        case "shield": {
          const amt = Math.floor(caster.maxHp * e.coef * mult * f.shield);
          t.shields.push({ amt, until: this.t + e.dur });
          this.events.push({ t: this.t, kind: "shield", src: caster.uid, dst: t.uid, amt });
          break;
        }
        case "dot": t.dots.push({ coef: e.coef * mult * f.dot, atk: this.atk(caster), start: this.t, total: Math.max(1, Math.floor(e.dur)), done: 0, src: caster.uid }); break;
        case "stun": {
          let dur = (e.dur + f.stun) * (t.arch === "boss" ? B.bossStunMult : 1);
          if (t.arch === "boss") {
            // 抗控: each stun in a row is shorter, then the boss shrugs them off until the count resets,
            // so its phases and its charged skill still happen (playtest round 14: the world boss spent the whole fight stunned)
            const dr = t.ccDr && this.t < t.ccDr.until ? t.ccDr : { n: 0, until: 0 };
            const k = B.bossCcDr[dr.n] ?? 0;
            if (k <= 0) {
              // 世界王: the boss shrugs the stun off, but a stun during its charge still breaks the charge. Without this the
              // AoE stuns of the first seconds used up the count, the hint "stun it to interrupt" never worked, and the 60 s were watch-only
              if (this.setup?.breakWindow && t.windup) {
                t.windup = 0; t.nextAct = Math.min(t.nextAct, this.t + 0.5);
                if (t.skill) t.skill.cdUntil = this.t + (t.skill.def.cd ?? 9) * 0.5;
                this.events.push({ t: this.t, kind: "interrupt", dst: t.uid, text: this.openBreak(t) });
              } else if (dr.n === B.bossCcDr.length) { this.mark(t, "抗控"); dr.n++; }
              t.ccDr = dr; break;
            }
            dur *= k; t.ccDr = { n: dr.n + 1, until: this.t + dur + B.bossCcReset };
          }
          t.stunUntil = Math.max(t.stunUntil, this.t + dur);
          t.nextAct = Math.max(t.nextAct, t.stunUntil);
          this.events.push({ t: this.t, kind: "stun", dst: t.uid });
          if (t.windup) { // a charged monster skill is cancelled by the stun
            t.windup = 0;
            if (t.skill) t.skill.cdUntil = this.t + (t.skill.def.cd ?? 9) * 0.5;
            this.events.push({ t: this.t, kind: "interrupt", dst: t.uid, text: this.openBreak(t) });
          }
          if (caster.stance === "interrupt_punish") {
            t.buffs.push({ stat: "def_pct", value: -0.2, until: this.t + 5 });
            this.charge(caster.side, 5);
          }
          break;
        }
        case "taunt":
          t.tauntUntil = this.t + e.dur;
          if (caster.stance === "taunt_ward" && caster === t) this.heal(caster, Math.floor(caster.maxHp * 0.1), caster);
          break;
        case "buff": t.buffs.push({ stat: e.stat, value: e.value, until: this.t + e.dur }); break;
        case "debuff": t.buffs.push({ stat: e.stat, value: e.value, until: this.t + e.dur }); break;
        case "detonate": {
          let left = 0;
          for (const d of t.dots) left += (d.total - d.done) * Math.max(1, Math.floor(d.atk * d.coef));
          if (left > 0) {
            t.dots = [];
            const dmg = Math.max(1, Math.floor(left * e.coef));
            this.applyHit(caster, t, dmg, false, false, "引爆 ");
          }
          break;
        }
        case "cleanse": {
          const stunned = t.stunUntil > this.t;
          const had = stunned || t.dots.length > 0 || t.buffs.some((b) => b.value < 0 && b.until > this.t);
          t.stunUntil = 0; t.dots = []; t.buffs = t.buffs.filter((b) => b.value >= 0);
          if (stunned) t.nextAct = Math.min(t.nextAct, this.t); // act again now, not when the stun would have ended
          if (had) this.mark(t, "淨化");
          break;
        }
        case "cdcut":
          if (e.value < 0 && t.skill) { t.skill.cdUntil = Math.max(t.skill.cdUntil, this.t) - e.value; this.mark(t, `冷卻 +${-e.value}秒`); }
          else if (t.skill && t.skill.cdUntil > this.t) { t.skill.cdUntil = Math.max(this.t, t.skill.cdUntil - e.value); this.mark(t, `冷卻 −${e.value}秒`); }
          break;
        case "silence":
          t.silenceUntil = Math.max(t.silenceUntil ?? 0, this.t + e.dur);
          if (t.windup) { // silence breaks a charge like a stun does (the 沉默 gods were useless against telegraphs)
            t.windup = 0; t.nextAct = Math.min(t.nextAct, this.t + 0.5);
            this.events.push({ t: this.t, kind: "interrupt", dst: t.uid, text: this.openBreak(t) });
          }
          if (t.skill) t.skill.cdUntil = Math.max(t.skill.cdUntil, this.t) + e.dur * 0.7;
          if (caster.stance === "interrupt_punish") {
            t.buffs.push({ stat: "def_pct", value: -0.2, until: this.t + 5 });
            this.charge(caster.side, 5);
          }
          this.mark(t, `沉默 ${e.dur}秒`);
          break;
        case "revive": {
          // 不死庇護 saves a god once a fight: it goes to the weakest god not yet saved
          const who = t.saved ? this.weakest(this.friends(caster).filter((a) => a.alive && !a.saved)) : t;
          if (!who) break;
          who.revive = { hpPct: e.hpPct, until: this.t + e.dur, used: false };
          this.mark(who, "不死庇護");
          break;
        }
        case "domain": {
          this.activeDomain = { id: e.domain, name: e.name, side: caster.side, until: this.t + e.dur, stat: e.stat, value: e.value };
          for (const ally of this.friends(caster)) {
            if (ally.alive) ally.buffs.push({ stat: e.stat, value: e.value, until: this.t + e.dur });
          }
          this.events.push({ t: this.t, kind: "domain", src: caster.uid, text: e.name, icon: e.domain, amt: e.dur });
          break;
        }
      }
    }
  }

  /** periodic monster traits, checked whenever the monster gets to act */
  private traitAct(u: Unit): void {
    const ts = u.ts;
    if (!u.trait || !ts || this.t < ts.next) return;
    const heroes = this.foes(u), mates = this.friends(u);
    switch (u.trait) {
      case "mend": {
        const hurt = this.weakest(mates.filter((x) => x.hp < x.maxHp));
        if (!hurt) { ts.next = this.t + 1; return; }
        this.heal(hurt, Math.floor(hurt.maxHp * TN.mendPct), u); this.mark(u, "回春"); ts.next = this.t + TN.mendEvery; break;
      }
      case "decoy": { const dur = this.rule === "decoy" ? PROTO.decoyDur : TN.decoyDur; u.tauntUntil = this.t + dur; ts.decoyUntil = this.t + dur; } this.mark(u, "替身！"); ts.next = this.t + TN.decoyEvery; break;
      case "silence": {
        const withSkill = heroes.filter((a) => a.skill);
        const t = withSkill.sort((a, b) => (a.skill as NonNullable<Unit["skill"]>).cdUntil - (b.skill as NonNullable<Unit["skill"]>).cdUntil)[0];
        if (!t || !t.skill) { ts.next = this.t + 1; return; }
        t.skill.cdUntil = Math.max(t.skill.cdUntil, this.t) + TN.silenceCd; this.mark(t, `水咒 冷卻 +${TN.silenceCd}秒`); ts.next = this.t + TN.silenceEvery; break;
      }
      case "curse": {
        const t = [...heroes].sort((a, b) => this.atk(b) - this.atk(a))[0];
        if (!t) { ts.next = this.t + 1; return; }
        t.buffs.push({ stat: "atk_pct", value: TN.curseAtk, until: this.t + TN.curseDur }); this.mark(t, "咒羽 攻擊 −20%"); ts.next = this.t + TN.curseEvery; break;
      }
      default: ts.next = 1e9;
    }
  }

  /** 狂怒 triggers the moment the HP line is crossed */
  private traitStep(): void {
    for (const e of this.enemies) {
      if (!e.alive || e.trait !== "frenzy" || !e.ts || e.ts.enraged || e.hp / e.maxHp >= TN.frenzyBelow) continue;
      e.ts.enraged = true;
      e.buffs.push({ stat: "atk_pct", value: TN.frenzyAtk, until: 1e9 }, { stat: "spd_pct", value: TN.frenzySpd, until: 1e9 });
      this.mark(e, "狂怒！");
    }
  }

  private allyNeedsHelp(): boolean {
    return this.allies.some((a) => a.alive && (a.hp < a.maxHp * B.supportOpenHurt || a.dots.length > 0 || a.stunUntil > this.t || a.buffs.some((x) => x.value < 0 && x.until > this.t)));
  }

  private act(u: Unit): void {
    this.traitAct(u);
    const sk = u.skill;
    const silenced = (u.silenceUntil ?? 0) > this.t;
    let ready = !!(sk && !silenced && this.t >= sk.cdUntil && sk.def.effects && (u.side === "enemy" || this.autoCast || u.forceCast));
    // 輔佑開場: a support is ready at once, but its first cast waits for something to answer (a hurt, burning, weakened
    // or stunned ally) until its usual time. A fixed cast at 0.3s healed a full-health team and cost the bot 4 stages
    // of chapter 1 in the pacing check.
    if (ready && sk && u.side === "ally" && u.role === "support" && !u.opened && !u.forceCast && this.t < (sk.def.cd ?? 9) * 0.5 && !this.allyNeedsHelp()) ready = false;
    // 溺魂水咒 rule: a god whose skill can break a charge saves it for the water ghost's charge (up to PROTO.holdMax seconds late)
    if (ready && sk && u.side === "ally" && this.rule === "silence" && !u.forceCast && sk.def.effects?.some(breaksCharge) && this.t < sk.cdUntil + PROTO.holdMax
      && this.enemies.some((e) => e.alive && e.skill?.def.id === "em_nihun_all") && !this.enemies.some((e) => e.alive && e.windup)) ready = false;
    // 世界王: the same for the boss's charge, since breaking it opens the 破綻 window (a stun spent early is the window lost)
    if (ready && sk && u.side === "ally" && this.setup?.breakWindow && !u.forceCast && sk.def.effects?.some(breaksCharge) && this.t < sk.cdUntil + PROTO.holdMax
      && !this.enemies.some((e) => e.alive && e.windup)) ready = false;
    if (ready && sk) {
      // monster skills are telegraphed: they charge first, and a stun during the charge cancels them
      const charges = u.windupLen != null ? u.windupLen > 0 : u.arch === "caster" || u.arch === "boss";
      if (charges && !u.windup) {
        const w = u.windupLen ?? (u.arch === "boss" ? B.windupBoss : B.windupCaster);
        u.windup = this.t + w; u.nextAct = u.windup;
        this.events.push({ t: this.t, kind: "charge", src: u.uid, text: sk.def.name, amt: w });
        // 自動斷招: allies with a ready stun react at once instead of waiting for their turn. Holding stuns back for a
        // charge (the old 「留暈斷招」 tactic) lost about half the fights it should have won in the sims, so nobody holds.
        if (u.side === "enemy") for (const a of this.allies) if (a.alive && a.skill && a.skill.def.effects?.some(breaksCharge) && this.t >= a.skill.cdUntil && a.stunUntil <= this.t) a.nextAct = Math.min(a.nextAct, this.t + 0.1);
        return;
      }
      u.windup = 0; u.forceCast = false; u.opened = true;
      // If personal spirit reached 100 and the hero has a Personal Divine Ultimate, unleash it!
      const useUlt = !!(u.ultimate && (u.spirit ?? 0) >= 100);
      const castDef = useUlt ? u.ultimate!.def : sk.def;
      const castMult = useUlt ? u.ultimate!.mult : sk.mult;
      if (useUlt) u.spirit = 0;
      else if (u.ultimate) u.spirit = Math.min(100, (u.spirit ?? 0) + 45);

      sk.cdUntil = this.t + (sk.def.cd ?? 9) * (1 - this.fxOf(u).cdr);
      this.events.push({ t: this.t, kind: "cast", src: u.uid, text: castDef.name, icon: castDef.id, amt: useUlt ? 2 : 1 });
      const cache = new Map<Target, Unit[]>();
      const preBurnUids = u.side === "ally" && u.stance === "burn_splash" ? new Set(this.enemies.filter((e) => e.alive && e.dots.length > 0).map((e) => e.uid)) : null;
      this.hitCause = u.side === "enemy" ? castDef.name : null;
      for (const e of castDef.effects ?? []) this.applyEffect(u, e, castMult, cache);
      this.hitCause = null;
      if (u.side === "ally") {
        const enemyHits = [...new Set([...cache.entries()].filter(([k]) => k.startsWith("enemy")).flatMap(([, v]) => v))];
        if (this.bonus.skillBurn && castDef.effects?.some((e) => e.type === "damage")) {
          for (const t of enemyHits) if (t.alive) t.dots.push({ coef: this.bonus.skillBurn, atk: this.atk(u), start: this.t, total: 4, done: 0, src: u.uid });
        }
        // 雙心法: 聚氣傳功
        if (u.stance === "spirit_battery") {
          const mates = this.allies.filter((a) => a.alive && a.ultimate).sort((a, b) => (a.spirit ?? 0) - (b.spirit ?? 0)).slice(0, 2);
          for (const m of mates) m.spirit = Math.min(100, (m.spirit ?? 0) + 12);
          if (mates.length) this.mark(u, "心法・聚氣傳功");
        }
        // 雙心法: 業火蔓延
        if (u.stance === "burn_splash" && preBurnUids && enemyHits.some((t) => preBurnUids.has(t.uid) || t.dots.length > 0)) {
          const hitSet = new Set(enemyHits.map((t) => t.uid));
          const spreadTo = this.enemies.filter((e) => e.alive && !hitSet.has(e.uid)).sort((a, b) => b.hp - a.hp)[0]
            ?? this.enemies.filter((e) => e.alive).sort((a, b) => b.hp - a.hp)[0];
          if (spreadTo) {
            spreadTo.dots.push({ coef: 0.3 * this.fxOf(u).dot, atk: this.atk(u), start: this.t, total: 4, done: 0, src: u.uid });
            this.mark(spreadTo, "心法・業火蔓延");
          }
        }
        // 一覺・神格初開 (1★+ 且啟用心法甲／乙時生效)
        const awkActive = !!u.stance;
        if (awkActive && (u.awaken ?? 0) >= 1) {
          if (u.role === "striker") {
            const expTgt = enemyHits.find((t) => t.alive && this.isExposed(t));
            if (expTgt) {
              this.dealDamage(u, expTgt, 0.3, false, { single: true, followUp: true });
              this.mark(u, "神格追擊");
            }
          } else if (u.role === "guard") {
            const backAlly = this.weakest(this.allies.filter((a) => a.alive && a !== u && this.isBack(a))) ?? this.weakest(this.allies.filter((a) => a.alive && a !== u));
            if (backAlly) {
              const amt = Math.floor(u.maxHp * 0.08 * this.fxOf(u).shield);
              backAlly.shields.push({ amt, until: this.t + 5 });
              this.events.push({ t: this.t, kind: "shield", src: u.uid, dst: backAlly.uid, amt });
            }
          } else if (u.role === "support") {
            for (const a of this.allies) if (a.alive && a !== u && a.skill && a.skill.cdUntil > this.t) a.skill.cdUntil = Math.max(this.t, a.skill.cdUntil - 0.8);
          } else if (u.role === "controller") {
            for (const t of enemyHits) if (t.alive) t.buffs.push({ stat: "def_pct", value: -0.1, until: this.t + 4 });
          }
        }
        // 二覺・真神覺醒 (3★+ 且啟用心法甲／乙時生效，團隊增傷不疊加)
        if (awkActive && useUlt && (u.awaken ?? 0) >= 2) {
          u.spirit = Math.min(100, (u.spirit ?? 0) + 15);
          for (const a of this.allies) {
            if (!a.alive) continue;
            const prev = a.buffs.find((b) => b.tag === "awaken_aura" && b.until > this.t);
            if (prev) prev.until = this.t + 4;
            else a.buffs.push({ stat: "dmg_pct", value: 0.08, until: this.t + 4, tag: "awaken_aura" });
          }
          if (this.activeDomain && this.activeDomain.side === "ally" && castDef.effects?.some((e) => e.type === "domain")) {
            this.activeDomain.until += 2;
          }
          this.mark(u, "真神覺醒・餘韻");
        }
      }
      if (u.afterCast) u.afterCast();
    } else {
      const tgt = this.pickTargets(u, "enemy_one")[0];
      if (tgt) {
        if (u.ultimate) u.spirit = Math.min(100, (u.spirit ?? 0) + 2);
        this.events.push({ t: this.t, kind: "cast", src: u.uid, text: "" });
        this.dealDamage(u, tgt, 1.0, false, { basic: true, single: true });
        if (u.side === "ally" && u.stance === "tri_strike" && u.alive) {
          u.basicCount = (u.basicCount ?? 0) + 1;
          if (u.basicCount % 3 === 0 && tgt.alive) {
            this.dealDamage(u, tgt, 0.65, false, { vsExposed: 0.3, single: true, forceCrit: true, followUp: true });
            this.mark(u, "心法・三連追擊");
          }
        }
        // 站位: a brute's heavy swing carries through to whoever stands right behind its target in the same lane
        if (LANES.on && LANES.pierce > 0 && u.side === "enemy" && u.arch === "brute") {
          const b = this.behind(tgt, this.foes(u));
          if (b) { this.hitCause = "穿透"; this.dealDamage(u, b, LANES.pierce, false, { basic: true, single: true }); this.hitCause = null; }
        }
      }
    }
    u.nextAct = this.t + attackInterval(this.spd(u));
  }

  /** player input: mark an enemy for focus fire (tap it again to clear) */
  setFocus(uid: number | null): void {
    const e = uid == null ? undefined : this.enemies.find((x) => x.uid === uid && x.alive);
    this.focus = e && this.focus !== uid ? uid : null;
  }

  /** player input: fire this hero's active skill on the next step (only if it is off cooldown) */
  castNow(uid: number): boolean {
    const u = this.allies.find((a) => a.uid === uid);
    if (!u || !u.alive || !u.skill || this.result !== "ongoing" || this.t < u.skill.cdUntil || u.stunUntil > this.t) return false;
    u.forceCast = true; u.nextAct = Math.min(u.nextAct, this.t);
    return true;
  }

  /** outside help (天降祥瑞): add 神通 gauge to the player's side */
  boostUlt(n: number): void { this.charge("ally", n); }

  /** 神通: add gauge to one side (only sides that have an ult) */
  private charge(side: "ally" | "enemy", n: number): void {
    const st = side === "ally" ? this.ult : this.foeUlt;
    if (!st || this.result !== "ongoing" || n <= 0) return;
    const before = st.gauge;
    st.gauge = Math.min(ULT.max, st.gauge + n * (side === "ally" ? this.bonus.ultGain ?? 1 : 1));
    if (before < ULT.max && st.gauge >= ULT.max) st.fullAt = this.t;
  }

  /** player input: fire the team ultimate with the timing quality the UI measured (only when the gauge is full) */
  castUlt(quality: number): boolean {
    const st = this.ult;
    if (!st || st.gauge < ULT.max || this.result !== "ongoing" || !this.allies.some((a) => a.alive)) return false;
    st.queued = Math.max(ULT.quality.miss, Math.min(ULT.quality.perfect, quality));
    return true;
  }

  /** an enemy is charging a move that a stun or silence can break right now */
  chargeOpen(): boolean { return this.enemies.some((e) => e.alive && !!e.windup); }

  /** 世界王: a full 神通 that breaks charges is being held for the boss's charge (it would otherwise have fired by itself) */
  ultHeldForCharge(): boolean {
    const st = this.ult;
    return !!st && st.gauge >= ULT.max && !!this.setup?.breakWindow && this.autoCast && !this.autoUlt
      && st.def.effects.some(breaksCharge) && !this.chargeOpen() && this.t - st.fullAt < ULT.autoDelay + PROTO.holdMax;
  }

  /** seconds until a full gauge fires by itself (null = not full) */
  ultAutoIn(): number | null {
    const st = this.ult;
    if (!st || st.gauge < ULT.max) return null;
    if (this.autoUlt) return 0;
    if (!this.autoCast) return Infinity; // 手動技: the player chose to fire everything themselves, so a full gauge waits for the tap
    return Math.max(0, st.fullAt + ULT.autoDelay - this.t);
  }

  private ultStep(): void {
    for (const side of (this.flip() ? ["enemy", "ally"] : ["ally", "enemy"]) as ("ally" | "enemy")[]) {
      const st = side === "ally" ? this.ult : this.foeUlt;
      if (!st || st.gauge < ULT.max) continue;
      const live = (side === "ally" ? this.allies : this.enemies).filter((u) => u.alive);
      if (!live.length) continue;
      let q = st.queued;
      // the arena rival fires 1 s after its gauge fills; the player's side waits for a tap unless autoUlt is on
      // in 手動技 the player's 神通 never fires by itself
      const wait = side === "enemy" ? (this.even ? 0 : 1) : this.autoUlt ? 0 : this.autoCast ? ULT.autoDelay : Infinity;
      // 世界王: a 神通 that breaks charges waits (up to PROTO.holdMax s) for the boss's charge when it fires by itself,
      // so the auto team gets the 破綻 window too (live: it fired a second before 魔威 and the charge landed)
      const hold = side === "ally" && !!this.setup?.breakWindow && st.def.effects.some(breaksCharge)
        && this.t - st.fullAt < wait + PROTO.holdMax && !this.enemies.some((e) => e.alive && e.windup);
      if (q == null && !hold && this.t - st.fullAt >= wait) q = ULT.quality.auto;
      if (q == null) continue;
      st.gauge = 0; st.queued = null; st.fullAt = -1; st.casts++;
      // the ult is drawn from the strongest living member, so crit / damage stats still matter
      const caster = live.reduce((a, b) => (this.atk(b) > this.atk(a) ? b : a));
      this.events.push({ t: this.t, kind: "ult", src: caster.uid, text: st.def.name, amt: q, icon: st.def.faction, dst: side === "ally" ? 0 : 1 });
      const mult = q * ULT.power * (side === "ally" ? 1 + (this.bonus.ultPower ?? 0) : 1);
      const cache = new Map<Target, Unit[]>();
      for (const e of st.def.effects) this.applyEffect(caster, e, mult, cache);
    }
  }

  /** 論道 only: on odd ticks the rival side resolves first, so neither side owns the tie-break */
  private flip(): boolean { return this.even && Math.round(this.t * 10) % 2 === 1; }

  /** Wave-start shields from Rift blessings, 心法・開盾反傷, and 菩提 4pc set */
  private waveStartPerks(): void {
    if (this.bonus.waveShield) this.waveShield();
    for (const a of this.allies) {
      if (!a.alive) continue;
      if (a.stance === "shield_bash") {
        const dst = this.isBack(a) ? (this.frontOf(this.allies.filter((x) => x.alive)) ?? a) : a;
        const amt = Math.floor(a.maxHp * 0.14 * this.fxOf(a).shield);
        dst.shields.push({ amt, until: this.t + 6 });
        this.events.push({ t: this.t, kind: "shield", src: a.uid, dst: dst.uid, amt });
      }
      if (a.fourSet === "wave_shield") {
        const amt = Math.floor(a.maxHp * 0.08 * this.fxOf(a).shield);
        a.shields.push({ amt, until: this.t + 8 });
        this.events.push({ t: this.t, kind: "shield", src: a.uid, dst: a.uid, amt });
      }
    }
  }

  private waveShield(): void {
    for (const a of this.allies) if (a.alive) {
      const amt = Math.floor(a.maxHp * (this.bonus.waveShield ?? 0));
      a.shields.push({ amt, until: this.t + 8 });
      this.events.push({ t: this.t, kind: "shield", src: a.uid, dst: a.uid, amt });
    }
  }

  private petAct(): void {
    const p = this.pet;
    if (!p || this.t < p.cdUntil) return;
    p.cdUntil = this.t + p.def.skill.cd;
    const live = this.allies.filter((a) => a.alive);
    if (live.length === 0) return;
    const avgAtk = live.reduce((s, a) => s + a.stats.atk, 0) / live.length;
    const mult = (1 + B.petLevelGain * (p.level - 1)) * (1 + B.petStarGain * p.extraStar);
    const sk = p.def.skill;
    const fake = live[0] as Unit;
    this.events.push({ t: this.t, kind: "pet", text: sk.name, icon: `pet_${p.def.id}` });
    const foes = this.enemies.filter((e) => e.alive);
    const hit = (e: Unit, coef: number) => {
      const dmg = Math.max(1, Math.floor(avgAtk * coef * mult * (1 - 0)));
      this.applyHit(fake, e, dmg, false, false);
    };
    switch (sk.type) {
      case "damage": if (foes[0]) hit(foes[0], sk.coef); break;
      case "damage_all": for (const e of foes) hit(e, sk.coef); break;
      case "dot": for (const e of foes.slice(0, 1)) e.dots.push({ coef: sk.coef * mult, atk: avgAtk, start: this.t, total: 5, done: 0, src: fake.uid }); break;
      case "shield": for (const a of live) { const amt = Math.floor(a.maxHp * sk.coef * mult); a.shields.push({ amt, until: this.t + 6 }); this.events.push({ t: this.t, kind: "shield", dst: a.uid, amt }); } break;
      case "heal": for (const a of live) this.heal(a, Math.floor(avgAtk * sk.coef * mult), a); break;
      case "buff_spd": for (const a of live) a.buffs.push({ stat: "spd_pct", value: sk.coef * mult, until: this.t + 5 }); break;
    }
  }

  step(dt: number): void {
    if (this.result !== "ongoing") return;
    this.t += dt;
    // damage over time (ticks each second, ignores defence)
    for (const u of [...this.allies, ...this.enemies]) {
      if (!u.alive) continue;
      for (const d of u.dots) {
        // integer tick count: no floating-point drift can drop the last tick
        const due = Math.min(d.total, Math.floor(this.t - d.start + 1e-9));
        while (d.done < due && u.alive) {
          const amp = this.rule === "thorns" && u.trait === "thorns" ? PROTO.thornsDotAmp : 1; // the rule: thorns burn and rot from inside
          const dmg = Math.max(1, Math.floor(d.atk * d.coef * amp));
          const src = [...this.allies, ...this.enemies].find((x) => x.uid === d.src) ?? u;
          this.applyHit(src, u, dmg, false, true);
          d.done++;
        }
      }
      u.dots = u.dots.filter((d) => d.done < d.total);
    }
    this.petAct();
    this.ultStep();
    if (this.result !== "ongoing") return;
    const order = (this.flip() ? [...this.enemies, ...this.allies] : [...this.allies, ...this.enemies]).filter((u) => u.alive).sort((a, b) => a.nextAct - b.nextAct);
    for (const u of order) {
      if (!u.alive) continue;
      if (u.stunUntil > this.t) continue;
      if (this.t >= u.nextAct) this.act(u);
    }
    this.traitStep();
    this.bossPhaseStep();
    if (this.allies.every((a) => !a.alive)) { this.result = "lose"; return; }
    if (this.enemies.every((e) => !e.alive)) {
      this.wave++;
      if (this.wave >= this.waves) { this.result = "win"; return; }
      this.spawnWave();
      return;
    }
    if (this.t >= this.limit) this.result = "lose";
  }

  /** run to completion without rendering (used by tests, balance sim and offline-style previews) */
  runToEnd(dt = 0.1): BResult {
    let guard = 0;
    while (this.result === "ongoing" && guard++ < 2000) this.step(dt);
    return this.result;
  }
}

export { CHAPTERS, ENEMIES, STAGES_PER_CHAPTER };
