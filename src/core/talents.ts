// 神格天賦、雙心法流派、質變覺醒與法器套裝機制 (pure core module, zero DOM).
// Every one of the 36 deities has:
//   1) A primary Build Archetype (五大流派) so players immediately see team synergies.
//   2) Two selectable Tactical Stances (雙心法流派) that trigger real deterministic mechanics in Battle.
//   3) Two Awakening Milestones (一覺神格初開 / 二覺真神覺醒) that evolve skills beyond raw stat numbers.
import { heroById } from "./data";
import type { GameState, HeroState, Role, StatKey } from "./types";

export type ArchetypeId = "burn" | "stun" | "crit" | "fortress" | "haste";

export interface ArchetypeDef {
  id: ArchetypeId;
  name: string;
  color: string;
  short: string;
  desc: string;
}

export const ARCHETYPES: Record<ArchetypeId, ArchetypeDef> = {
  burn: {
    id: "burn",
    name: "灼燒引爆",
    color: "#f97316",
    short: "業火・引爆",
    desc: "持續灼燒無視防禦與反彈，搭配引爆手與破綻增傷專剋荊棘與鐵皮怪。",
  },
  stun: {
    id: "stun",
    name: "雷霆斷招",
    color: "#38bdf8",
    short: "斷招・破綻",
    desc: "打斷敵方蓄力大招並製造破綻窗口，讓全隊輸出放大。",
  },
  crit: {
    id: "crit",
    name: "連斬暴擊",
    color: "#facc15",
    short: "暴擊・收割",
    desc: "高暴擊、斬殺與擊殺再動，快速清場或單點擊破魔王。",
  },
  fortress: {
    id: "fortress",
    name: "金身反傷",
    color: "#34d399",
    short: "護盾・反傷",
    desc: "厚盾、挑釁、不死庇護與反彈傷害，穩扛高壓狂怒波次。",
  },
  haste: {
    id: "haste",
    name: "極速奧義",
    color: "#c084fc",
    short: "減CD・神域",
    desc: "加速技能冷卻、補充個人怒氣並頻繁展開神域光環。",
  },
};

export type StanceEffect =
  | "tri_strike"      // Every 3rd basic attack fires a guaranteed crit follow-up (0.65x, +30% vs Exposed)
  | "kill_frenzy"     // On kill: heal 15% max HP and reduce active skill CD by 2.5s
  | "burn_splash"     // On active/detonate against a burning target: splash burn (0.30x ATK, 4s) to another enemy
  | "exposed_surge"   // Direct hits vs Exposed enemies deal +18% damage and grant +6 spirit
  | "shield_bash"     // Wave start: shield self (or frontmost ally) 14% max HP; while shielded, +15% reflect
  | "spirit_battery"  // On active cast: grant +12 personal spirit to the 2 lowest-spirit allies
  | "interrupt_punish"// On stun/silence: apply -20% DEF for 5s and grant +5 team 神通 gauge
  | "boss_slayer"     // Direct hits vs Boss or targets >= 60% HP deal +18% damage
  | "low_hp_fury"     // While below 55% HP: +20% ATK and +10% lifesteal
  | "heal_haste"      // When healing an ally: grant +15% SPD for 4s
  | "crit_echo"       // On crit (1s ICD): -0.6s active skill CD and +4 personal spirit
  | "taunt_ward";     // While taunting: -18% incoming damage; when casting taunt also heals self 10% max HP

export interface StanceDef {
  name: string;
  tag: string;
  effect: StanceEffect;
  desc: string;
}

export interface HeroBuildMeta {
  archetype: ArchetypeId;
  stances: [StanceDef, StanceDef];
}

const S = (name: string, tag: string, effect: StanceEffect, desc: string): StanceDef => ({ name, tag, effect, desc });

export const HERO_BUILDS: Record<string, HeroBuildMeta> = {
  // ---- Starter & R/SR/SSR 天庭神道 ----
  h_yunjie: {
    archetype: "haste",
    stances: [
      S("引路明燈", "回怒", "spirit_battery", "施放主動技時，為怒氣最低的 2 名隊友各補充 12 個人怒氣。"),
      S("星河護壁", "開盾反傷", "shield_bash", "每波開場為前排賦予 14% 護盾；持盾期間反彈傷害 +15%。"),
    ],
  },
  h_chiyan: {
    archetype: "fortress",
    stances: [
      S("赤炎鎮關", "扛傷回血", "taunt_ward", "嘲諷期間受到傷害 −18%，發動嘲諷時自身回復 10% 生命。"),
      S("焚鎧反震", "開盾反傷", "shield_bash", "每波開場獲得 14% 護盾；持盾期間反彈傷害額外 +15%。"),
    ],
  },
  h_yaochi: {
    archetype: "haste",
    stances: [
      S("鳳羽疾風", "療癒加速", "heal_haste", "治療隊友時，附加 4 秒「迅捷」（速度 +15%）。"),
      S("百鳥聚靈", "全隊回怒", "spirit_battery", "施放主動技時，為怒氣最低的 2 名隊友各補充 12 個人怒氣。"),
    ],
  },
  h_leiding: {
    archetype: "stun",
    stances: [
      S("雷鼓碎甲", "控場破防", "interrupt_punish", "造成眩暈或沉默時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("連雷追擊", "三擊必暴", "tri_strike", "每第 3 次普攻追加一次必暴追擊（0.65×，對破綻 +30%）。"),
    ],
  },
  h_nezha: {
    archetype: "burn",
    stances: [
      S("火尖蔓延", "灼燒擴散", "burn_splash", "技能命中灼燒目標時，向另一名高血敵人蔓延 4 秒真火灼燒。"),
      S("三頭追斬", "斬殺再動", "kill_frenzy", "擊殺敵人立刻回復 15% 生命並縮短主動技冷卻 2.5 秒。"),
    ],
  },
  h_guanyu: {
    archetype: "crit",
    stances: [
      S("單刀赴會", "斬王專精", "boss_slayer", "對魔王或生命 ≥ 60% 的敵人，直接傷害 +18%。"),
      S("過五關斬", "斬殺再動", "kill_frenzy", "擊殺敵人立刻回復 15% 生命並縮短主動技冷卻 2.5 秒。"),
    ],
  },
  h_mazu: {
    archetype: "haste",
    stances: [
      S("碧濤順風", "療癒加速", "heal_haste", "治療隊友時，附加 4 秒「順風」（速度 +15%）。"),
      S("海神庇佑", "開盾護航", "shield_bash", "每波開場為前排賦予 14% 護盾；持盾期間反彈傷害 +15%。"),
    ],
  },
  h_zeus: {
    archetype: "stun",
    stances: [
      S("天雷懲戒", "控場破防", "interrupt_punish", "造成眩暈或沉默時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("神王暴雷", "暴擊減CD", "crit_echo", "暴擊時縮短自身主動技冷卻 0.6 秒並 +4 怒氣（冷卻 1 秒）。"),
    ],
  },
  h_amaterasu: {
    archetype: "burn",
    stances: [
      S("烈陽普照", "灼燒擴散", "burn_splash", "技能命中灼燒目標時，向另一名高血敵人蔓延 4 秒日光灼燒。"),
      S("日輪聖歌", "全隊回怒", "spirit_battery", "施放主動技時，為怒氣最低的 2 名隊友各補充 12 個人怒氣。"),
    ],
  },

  // ---- 佛門西天 / 梵境 ----
  h_puti: {
    archetype: "crit",
    stances: [
      S("連珠禪果", "三擊必暴", "tri_strike", "每第 3 次普攻追加必暴佛果追擊（0.65×，對破綻 +30%）。"),
      S("金剛破魔", "斬王專精", "boss_slayer", "對魔王或生命 ≥ 60% 的敵人，直接傷害 +18%。"),
    ],
  },
  h_duee: {
    archetype: "haste",
    stances: [
      S("淨瓶甘露", "療癒加速", "heal_haste", "治療隊友時，附加 4 秒速度 +15%。"),
      S("蓮臺傳心", "全隊回怒", "spirit_battery", "施放主動技時，為怒氣最低的 2 名隊友各補充 12 個人怒氣。"),
    ],
  },
  h_fumo: {
    archetype: "fortress",
    stances: [
      S("不動明王", "扛傷回血", "taunt_ward", "嘲諷期間受到傷害 −18%，發動嘲諷時回復自身 10% 生命。"),
      S("金鐘反震", "開盾反傷", "shield_bash", "每波開場獲得 14% 護盾；持盾期間反彈傷害 +15%。"),
    ],
  },
  h_banruo: {
    archetype: "stun",
    stances: [
      S("大夢初醒", "控場破防", "interrupt_punish", "造成眩暈或沉默時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("乘虛而入", "破綻回怒", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
    ],
  },
  h_wukong: {
    archetype: "crit",
    stances: [
      S("大聖破陣", "斬殺再動", "kill_frenzy", "擊殺敵人回復 15% 生命並縮短主動技冷卻 2.5 秒。"),
      S("鬥戰勝佛", "斬王專精", "boss_slayer", "對魔王或生命 ≥ 60% 的敵人，直接傷害 +18%。"),
    ],
  },
  h_guanyin: {
    archetype: "fortress",
    stances: [
      S("慈航普渡", "療癒加速", "heal_haste", "治療隊友時，附加 4 秒速度 +15%。"),
      S("金蓮護法", "開盾護航", "shield_bash", "每波開場為前排賦予 14% 護盾；持盾期間反彈傷害 +15%。"),
    ],
  },
  h_dizang: {
    archetype: "fortress",
    stances: [
      S("大願鎮獄", "扛傷回血", "taunt_ward", "嘲諷期間受到傷害 −18%，發動嘲諷時回復自身 10% 生命。"),
      S("地獄不空", "浴血反打", "low_hp_fury", "生命低於 55% 時，攻擊 +20%、吸血 +10%。"),
    ],
  },
  h_athena: {
    archetype: "fortress",
    stances: [
      S("神盾壁壘", "開盾反傷", "shield_bash", "每波開場獲得 14% 護盾；持盾期間反彈傷害 +15%。"),
      S("勝利號角", "控場破防", "interrupt_punish", "造成沉默或眩暈時，目標防禦 −20%（5 秒）且神通氣 +5。"),
    ],
  },

  // ---- 道門三清 / 玄門 ----
  h_yujian: {
    archetype: "crit",
    stances: [
      S("萬劍連鳴", "暴擊減CD", "crit_echo", "暴擊時縮短自身主動技冷卻 0.6 秒並 +4 怒氣（冷卻 1 秒）。"),
      S("斬星一劍", "斬王專精", "boss_slayer", "對魔王或生命 ≥ 60% 的敵人，直接傷害 +18%。"),
    ],
  },
  h_fulu: {
    archetype: "stun",
    stances: [
      S("天罡鎮魂", "控場破防", "interrupt_punish", "造成眩暈或沉默時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("太虛借勢", "破綻回怒", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
    ],
  },
  h_danlu: {
    archetype: "haste",
    stances: [
      S("九轉還丹", "療癒加速", "heal_haste", "治療隊友時，附加 4 秒速度 +15%。"),
      S("爐火傳功", "全隊回怒", "spirit_battery", "施放主動技時，為怒氣最低的 2 名隊友各補充 12 個人怒氣。"),
    ],
  },
  h_lingui: {
    archetype: "fortress",
    stances: [
      S("玄甲鎮嶽", "扛傷回血", "taunt_ward", "嘲諷期間受到傷害 −18%，發動嘲諷時回復自身 10% 生命。"),
      S("龜甲護壁", "開盾反傷", "shield_bash", "每波開場獲得 14% 護盾；持盾期間反彈傷害 +15%。"),
    ],
  },
  h_laojun: {
    archetype: "stun",
    stances: [
      S("八卦煉魂", "控場破防", "interrupt_punish", "造成眩暈或沉默時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("太清歸一", "全隊回怒", "spirit_battery", "施放主動技時，為怒氣最低的 2 名隊友各補充 12 個人怒氣。"),
    ],
  },
  h_tongtian: {
    archetype: "crit",
    stances: [
      S("誅仙劍意", "破綻增傷", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
      S("絕仙連斬", "暴擊減CD", "crit_echo", "暴擊時縮短自身主動技冷卻 0.6 秒並 +4 怒氣（冷卻 1 秒）。"),
    ],
  },
  h_odin: {
    archetype: "haste",
    stances: [
      S("永恆符文", "控場破防", "interrupt_punish", "造成沉默或眩暈時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("神父洞察", "破綻回怒", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
    ],
  },
  h_susanoo: {
    archetype: "crit",
    stances: [
      S("八岐嵐斬", "三擊必暴", "tri_strike", "每第 3 次普攻追加必暴嵐斬（0.65×，對破綻 +30%）。"),
      S("斷海絕殺", "斬殺再動", "kill_frenzy", "擊殺敵人回復 15% 生命並縮短主動技冷卻 2.5 秒。"),
    ],
  },

  // ---- 幽冥地府 / 埃及 ----
  h_yecha: {
    archetype: "burn",
    stances: [
      S("血月收割", "斬殺再動", "kill_frenzy", "擊殺敵人回復 15% 生命並縮短主動技冷卻 2.5 秒。"),
      S("幽毒蔓延", "灼燒擴散", "burn_splash", "技能命中灼燒/中毒目標時，向另一名敵人蔓延 4 秒幽毒灼燒。"),
    ],
  },
  h_fenyu: {
    archetype: "burn",
    stances: [
      S("紫焰蔓延", "灼燒擴散", "burn_splash", "技能或引爆命中灼燒目標時，向另一名高血敵人蔓延 4 秒業火。"),
      S("焚獄狂燃", "破綻回怒", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
    ],
  },
  h_panguan: {
    archetype: "stun",
    stances: [
      S("生死勾決", "破綻回怒", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
      S("判官問斬", "斬王專精", "boss_slayer", "對魔王或生命 ≥ 60% 的敵人，直接傷害 +18%。"),
    ],
  },
  h_yinhun: {
    archetype: "haste",
    stances: [
      S("幽泉渡速", "全隊回怒", "spirit_battery", "施放主動技時，為怒氣最低的 2 名隊友各補充 12 個人怒氣。"),
      S("白燈引魂", "療癒加速", "heal_haste", "治療隊友時，附加 4 秒速度 +15%。"),
    ],
  },
  h_yanluo: {
    archetype: "burn",
    stances: [
      S("業火輪迴", "灼燒擴散", "burn_splash", "引爆或技能命中灼燒目標時，向另一名高血敵人蔓延 4 秒冥火。"),
      S("十殿審判", "控場破防", "interrupt_punish", "造成沉默或眩暈時，目標防禦 −20%（5 秒）且神通氣 +5。"),
    ],
  },
  h_wuchang: {
    archetype: "burn",
    stances: [
      S("陰陽鎖鏈", "控場破防", "interrupt_punish", "造成眩暈或沉默時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("雙使追魂", "斬殺再動", "kill_frenzy", "擊殺敵人回復 15% 生命並縮短主動技冷卻 2.5 秒。"),
    ],
  },
  h_anubis: {
    archetype: "crit",
    stances: [
      S("真理處刑", "斬殺再動", "kill_frenzy", "擊殺敵人回復 15% 生命並縮短主動技冷卻 2.5 秒。"),
      S("沙暴狂襲", "浴血狂戰", "low_hp_fury", "生命低於 55% 時，攻擊 +20%、吸血 +10%。"),
    ],
  },

  // ---- 上古妖魔 / 北歐狂戰 ----
  h_thor: {
    archetype: "stun",
    stances: [
      S("雷鎚鎮嶽", "控場破防", "interrupt_punish", "造成眩暈時，目標防禦 −20%（5 秒）且神通氣 +5。"),
      S("狂雷護體", "扛傷回血", "taunt_ward", "嘲諷期間受到傷害 −18%，發動嘲諷時回復自身 10% 生命。"),
    ],
  },
  h_niumowang: {
    archetype: "fortress",
    stances: [
      S("平天鐵壁", "扛傷回血", "taunt_ward", "嘲諷期間受到傷害 −18%，發動嘲諷時回復自身 10% 生命。"),
      S("蠻牛狂血", "浴血狂戰", "low_hp_fury", "生命低於 55% 時，攻擊 +20%、吸血 +10%。"),
    ],
  },
  h_xingtian: {
    archetype: "crit",
    stances: [
      S("不屈戰魂", "浴血狂戰", "low_hp_fury", "生命低於 55% 時，攻擊 +20%、吸血 +10%。"),
      S("干戚三斬", "三擊必暴", "tri_strike", "每第 3 次普攻追加必暴順劈（0.65×，對破綻 +30%）。"),
    ],
  },
  h_daji: {
    archetype: "burn",
    stances: [
      S("九尾焚心", "灼燒擴散", "burn_splash", "技能命中灼燒目標時，向另一名高血敵人蔓延 4 秒幻焰灼燒。"),
      S("青丘迷夢", "破綻回怒", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
    ],
  },
};

const FALLBACK_BUILD: HeroBuildMeta = {
  archetype: "crit",
  stances: [
    S("銳氣進擊", "破綻增傷", "exposed_surge", "攻擊破綻目標傷害 +18% 並回復自身 6 點怒氣。"),
    S("斬王專精", "首領增傷", "boss_slayer", "對魔王或生命 ≥ 60% 的敵人，直接傷害 +18%。"),
  ],
};

export function heroBuildOf(heroId: string): HeroBuildMeta {
  return HERO_BUILDS[heroId] ?? FALLBACK_BUILD;
}

export function heroArchetype(heroId: string): ArchetypeDef {
  return ARCHETYPES[heroBuildOf(heroId).archetype];
}

export const BASE_STANCE: StanceDef = {
  name: "正宗本源",
  tag: "均衡",
  effect: "exposed_surge", // unused when stance === 0
  desc: "維持神明原本技能與平衡數值；可隨時免費切換兩套專精心法改變打法。",
};

export function activeStanceIndex(s: GameState, heroId: string): 0 | 1 | 2 {
  const v = s.heroes[heroId]?.stance;
  return v === 1 ? 1 : v === 2 ? 2 : 0;
}

export function activeStanceOf(s: GameState, heroId: string): StanceDef | null {
  const idx = activeStanceIndex(s, heroId);
  if (idx === 0) return null;
  return heroBuildOf(heroId).stances[idx - 1] ?? null;
}

/** Awakening tiers (神格質變節點 — tied to Star upgrades so duplicates & 煉魂 deliver real kit evolution!):
 *  0 = 未覺醒 (0★)
 *  1 = 一覺・神格初開 (1★+): role-specific active-skill kit evolution
 *  2 = 二覺・真神覺醒 (3★+): personal ultimate grants +25 spirit refund, 5s team +10% dmg aura, +3s domain */
export function awakeningTier(h: HeroState | undefined): 0 | 1 | 2 {
  if (!h) return 0;
  if (h.star >= 3) return 2;
  if (h.star >= 1) return 1;
  return 0;
}

export const AWAKEN_DESC: Record<1 | 2, Record<Role, string>> = {
  1: {
    striker: "神格追擊（啟用心法甲／乙時生效）：主動技命中破綻目標時，額外觸發一次 0.30× 斬擊。",
    guard: "護後神光（啟用心法甲／乙時生效）：施放主動技時，為生命最低的後排隊友加 8% 護盾（5 秒）。",
    support: "靈韻共鳴（啟用心法甲／乙時生效）：施放主動技時，額外縮短全隊主動技冷卻 0.8 秒。",
    controller: "封鎮碎甲（啟用心法甲／乙時生效）：施放主動技時，對目標附加 4 秒破甲（防禦 −10%）。",
  },
  2: {
    striker: "真神覺醒（啟用心法甲／乙時生效）：施放個人奧義後返還 15 怒氣，全隊獲得 4 秒傷害 +8%（不疊加，神域 +2 秒）。",
    guard: "真神覺醒（啟用心法甲／乙時生效）：施放個人奧義後返還 15 怒氣，全隊獲得 4 秒傷害 +8%（不疊加，神域 +2 秒）。",
    support: "真神覺醒（啟用心法甲／乙時生效）：施放個人奧義後返還 15 怒氣，全隊獲得 4 秒傷害 +8%（不疊加，神域 +2 秒）。",
    controller: "真神覺醒（啟用心法甲／乙時生效）：施放個人奧義後返還 15 怒氣，全隊獲得 4 秒傷害 +8%（不疊加，神域 +2 秒）。",
  },
};

/** Summarize build archetypes present on a team (sorted by count descending) */
export function teamArchetypes(team: (string | null)[]): { def: ArchetypeDef; count: number; heroes: string[] }[] {
  const map = new Map<ArchetypeId, string[]>();
  for (const id of team) {
    if (!id || !heroById.has(id)) continue;
    const arch = heroBuildOf(id).archetype;
    const list = map.get(arch) ?? [];
    list.push(id);
    map.set(arch, list);
  }
  return [...map.entries()]
    .map(([id, heroes]) => ({ def: ARCHETYPES[id], count: heroes.length, heroes }))
    .sort((a, b) => b.count - a.count);
}

// ---------------------------------------------------------------- 法器套裝特色化 (Gear Set Identity)
export interface GearSetTrait {
  id: string;
  name: string;
  twoStat: Partial<Record<StatKey, number>>;
  twoDesc: string;
  fourStat: Partial<Record<StatKey, number>>;
  fourDesc: string;
  fourKey: "crit_spirit" | "wave_shield" | "exposed_dmg";
}

export const GEAR_SET_TRAITS: Record<string, GearSetTrait> = {
  tiangang: {
    id: "tiangang",
    name: "天罡套",
    twoStat: { dmg_pct: 0.03, crit: 0.04 },
    twoDesc: "增傷 +3%、暴擊率 +4%",
    fourStat: { atk_pct: 0.1, hp_pct: 0.1 },
    fourDesc: "攻血 +10%；每次暴擊額外回復 +4 個人怒氣",
    fourKey: "crit_spirit",
  },
  puti: {
    id: "puti",
    name: "菩提套",
    twoStat: { dmg_pct: 0.03, heal_pct: 0.1 },
    twoDesc: "增傷 +3%、治療與護盾 +10%",
    fourStat: { atk_pct: 0.1, hp_pct: 0.1 },
    fourDesc: "攻血 +10%；每波開場獲得 8% 最大生命護盾",
    fourKey: "wave_shield",
  },
  jiuyou: {
    id: "jiuyou",
    name: "九幽套",
    twoStat: { dmg_pct: 0.03, lifesteal: 0.03 },
    twoDesc: "增傷 +3%、吸血 +3%",
    fourStat: { atk_pct: 0.1, hp_pct: 0.1 },
    fourDesc: "攻血 +10%；攻擊「破綻」敵人傷害額外 +10%",
    fourKey: "exposed_dmg",
  },
};

export function heroFourSet(state: GameState, heroId: string): GearSetTrait["fourKey"] | null {
  const eq = state.equipped[heroId];
  if (!eq) return null;
  const counts: Record<string, number> = {};
  for (const uid of Object.values(eq)) {
    const item = state.gear.find((g) => g.uid === uid);
    if (item) counts[item.set] = (counts[item.set] ?? 0) + 1;
  }
  for (const [setId, n] of Object.entries(counts)) {
    if (n >= 4 && GEAR_SET_TRAITS[setId]) return GEAR_SET_TRAITS[setId]!.fourKey;
  }
  return null;
}
