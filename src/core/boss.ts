// Campaign boss kit: one signature skill per chapter boss plus three shared HP phases
// (75% summon escorts, 50% enrage, 25% telegraphed AoE). Tunable values live in balance.ts.
import { B } from "./balance";
import type { Effect } from "./types";

export interface BossPhase { at: number; kind: "summon" | "enrage" | "last"; name: string; desc: string }
export interface BossKit {
  /** subtitle on the boss bar */
  title: string;
  skill: { id: string; name: string; desc: string; cd: number; effects: Effect[] };
}

/** HP fractions where the fight changes (each fires once, in this order) */
export const BOSS_PHASES: BossPhase[] = [
  { at: 0.75, kind: "summon", name: "號令群妖", desc: "召來兩名小妖助陣。先殺 Boss：Boss 倒下時，場上的小妖會一起消散。" },
  { at: 0.5, kind: "enrage", name: "狂暴", desc: "攻擊與速度大增、技能更快，並甩掉身上的負面狀態。" },
  { at: 0.25, kind: "last", name: "垂死・天崩", desc: "蓄力 3 秒後全體重擊，眩暈可以打斷；被打斷後會再嘗試。" },
];

const C = B.enemyBossSkill;
const kit = (title: string, id: string, name: string, desc: string, effects: Effect[], cd = C.cd): BossKit => ({ title, skill: { id, name, desc, cd, effects } });

export const BOSS_KITS: Record<string, BossKit> = {
  b_heishan: kit("黑山之主", "es_mowei", "山崩地裂", "全體受傷，並被震碎護甲 6 秒（防禦 −25%，變成破綻，被打更痛）。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 0.9 }, { type: "debuff", target: "enemy_all", stat: "def_pct", value: -0.25, dur: 6 }]),
  b_duotian: kit("奪天之影", "es_mowei", "奪天印", "全體受傷，並被奪走力量 8 秒（攻擊 −25%）。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 0.8 }, { type: "debuff", target: "enemy_all", stat: "atk_pct", value: -0.25, dur: 8 }]),
  b_jiuyou: kit("九幽之主", "es_mowei", "九幽業火", "全體受傷，並點燃業火（持續灼燒 4 秒，需要淨化或硬撐）。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 0.7 }, { type: "dot", target: "enemy_all", coef: B.curseBurn.coef * 0.8, dur: 4 }]),
  b_tianmo: kit("天魔之主", "es_mowei", "天魔亂音", "全體受傷，並讓後排最虛弱的神明昏眩 2 秒。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 0.8 }, { type: "stun", target: "enemy_back", dur: 2 }]),
  b_wangu: kit("萬古之劫", "es_mowei", "萬古劫", "全體重傷，並為自己披上護盾 12 秒。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 1.15 }, { type: "shield", target: "self", coef: 0.08, dur: 12 }]),
  b_liuer: kit("混世四猴・假大聖", "es_mowei", "隨心鐵桿連轟", "3 段連擊橫掃全場，並直接擊碎目標護盾！", [
    { type: "damage", target: "enemy_all", coef: C.coef * 1.1, hits: 3, shatter: true }]),
  b_fenrir: kit("北歐諸神黃昏・噬天魔狼", "es_mowei", "噬日冰牙", "撕咬全場並沉默我方全體 2.5 秒。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 1.15 }, { type: "silence", target: "enemy_all", dur: 2.5 }]),
  b_yamata: kit("高天原災厄・八岐大蛇", "es_mowei", "八頭災禍毒焰", "全場重傷並點燃劇烈業火 5 秒，削弱防禦 25%。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 1.05, hits: 2 }, { type: "dot", target: "enemy_all", coef: B.curseBurn.coef, dur: 5 }, { type: "debuff", target: "enemy_all", stat: "def_pct", value: -0.25, dur: 6 }]),
  b_luohou: kit("太古魔祖・羅睺", "es_mowei", "誅天滅世黑洞", "展開混沌魔淵吞噬全場，重創並眩暈後排 2 秒。", [
    { type: "damage", target: "enemy_all", coef: C.coef * 1.25 }, { type: "stun", target: "enemy_back", dur: 2 }]),
};

export const DEFAULT_KIT: BossKit = kit("域外妖王", "es_mowei", "魔威", "全體受傷。", [{ type: "damage", target: "enemy_all", coef: C.coef }]);
export const kitOf = (bossId: string): BossKit => BOSS_KITS[bossId] ?? DEFAULT_KIT;
