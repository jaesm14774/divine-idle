// 關卡編排 — every campaign stage is a hand-built "puzzle": a fixed set of monsters per wave, chosen so that a specific
// way of playing (who to hit first, which skill, who stands in front) clears it far more easily than raw stats.
// 原創: all compositions, names and tips are this game's own. The result is deterministic (no RNG), so the preview in 戰況
// shows exactly what the fight will spawn.
//
// Notation: A / B / C are the chapter's three ordinary monsters in data order (see CHAPTERS[i].enemies; a chapter may add a fourth, D);
// each wave is a string like "AAB" (waves hold 3, 4, 5 monsters; stages 1-12 are trimmed by trimCrowd, see 新手坡道 below). A chapter has 9 puzzles:
//   0-2 teach ONE trait each, 3-5 pair two traits, 6-8 use all three. Stages 1-9 walk through them in that order.
import { CHAPTERS, LAST_CHAPTER, STAGES_PER_CHAPTER, bossOf, chapterIndexOf, chapterOf, endlessToughOf, enemyById, isBossStage, isEndless } from "./data";
import { B } from "./balance";
import { TRAIT_OF, TRAITS, type TraitDef } from "./traits";
import { moveOf, type EnemyMove } from "./enemy-moves";
import type { Faction } from "./types";

export interface Puzzle { id: string; name: string; tip: string; waves: [string, string, string] }

const P = (name: string, tip: string, a: string, b: string, c: string): Puzzle => ({ id: name, name, tip, waves: [a, b, c] });

/** chapter index -> its nine puzzles */
export const PUZZLES: Puzzle[][] = [
  // 靈山腳下: A 遊魂小鬼(抱團) B 山魈(鐵皮) C 九尾狐妖(回春)
  [
    P("群鬼夜行", "小鬼抱團減傷：集火一隻把團拆開，或用範圍技能。", "AAA", "AAAA", "AAAAA"),
    P("鐵皮山魈", "山魈怕技能不怕平 A：技能轉好就放。", "BBB", "BBBA", "BBBBA"),
    P("狐妖療陣", "狐妖會幫同伴回血：先殺她（她站後排）。", "ABC", "ABBC", "ABBCC"),
    P("鬼影鐵衛", "鬼多鐵皮硬：用技能打擊，先集火拆團。", "AAB", "AABB", "AAABB"),
    P("療鬼陣", "狐妖加上抱團小鬼：先殺狐妖，其餘才好拆。", "AAC", "AAAC", "AAACC"),
    P("鐵壁醫館", "鐵皮加回春：後排優先，再用技能拆鐵皮。", "BBC", "ABBC", "BBBCC"),
    P("三才陣", "三種特性混合：先殺狐妖，再集火小鬼，最後用技能。", "ABC", "AABC", "AABBC"),
    P("後排奇襲", "雙狐妖在後排：「後排優先」戰術或點她們集火。", "ACC", "AACC", "AABCC"),
    P("山林圍剿", "鐵皮為主：別平 A，技能與神獸才是主力。", "BBA", "BBBC", "ABBBC"),
  ],
  // 九幽古道: A 勾魂小吏(替身) B 枯骨兵(荊棘) C 水鬼(水咒)
  [
    P("替身群吏", "小吏每 7 秒挑釁：挑釁時用範圍技能打其他怪。", "AAA", "AAAA", "AAAAA"),
    P("荊棘枯骨", "枯骨會反彈：用灼燒與神獸，別拿大招去轟它。", "BBB", "BBBA", "BBBBA"),
    P("水鬼拖咒", "水鬼拖慢技能冷卻：優先殺水鬼。", "ABC", "ABBC", "ABCCC"),
    P("引魂陣", "替身擋刀、荊棘反彈：範圍技能與灼燒最好用。", "AAB", "AABB", "AAABB"),
    P("鬼吏水咒", "替身加水咒：挑釁期間集火水鬼。", "AAC", "AACC", "AAACC"),
    P("枯骨水潭", "荊棘加水咒：灼燒為主，水鬼先死。", "BBC", "ABBC", "BBBCC"),
    P("黃泉三煞", "三種特性混合：後排優先殺水鬼，範圍技能清替身。", "ABC", "AABC", "ABBCC"),
    P("後排水鬼", "多水鬼壓你的技能：後排優先或威脅優先都會先殺水鬼。", "ACC", "AACC", "ABCCC"),
    P("白骨連環", "荊棘為主：灼燒、神獸與護盾前排。", "BBA", "BBBC", "ABBBC"),
  ],
  // 血池地獄: A 蜈蚣精(劇毒) B 飛頭蠻(飄忽) C 夜行殭屍(屍變)
  [
    P("毒蟲窟", "劇毒每次命中都中毒：帶淨化的輔助，或先用護盾。", "AAA", "AAAA", "AAAAA"),
    P("飛頭亂舞", "飛頭蠻閃單體：用範圍技能與灼燒。", "BBB", "BBBA", "BBBBA"),
    P("起屍陣", "殭屍倒下會起身：用灼燒補最後一擊。", "ACC", "ACCC", "ACCCC"),
    P("毒頭陣", "劇毒加飄忽：範圍技能 + 淨化。", "AAB", "AABB", "AAABB"),
    P("毒屍陣", "劇毒加屍變：灼燒收屍，淨化解毒。", "AAC", "AACC", "AAACC"),
    P("閃屍陣", "飄忽加屍變：範圍技能與灼燒是正解。", "BBC", "ABBC", "BBBCC"),
    P("血池三絕", "三種特性混合：範圍技能、灼燒、淨化缺一不可。", "ABC", "AABC", "ABBCC"),
    P("夜行百鬼", "殭屍成群：灼燒收尾，別在殭屍身上浪費單體大招。", "ACC", "BCCC", "ABCCC"),
    P("毒霧飛頭", "毒加閃：先上護盾與淨化，再清場。", "ABB", "AABB", "AABBB"),
  ],
  // 九霄天闕: A 墮羽使(咒羽) B 石魔(守護) C 雲霧(分裂)
  [
    P("墮羽咒侍", "咒羽削你最強的輸出：帶淨化，或先殺墮羽使。", "AAA", "AAAA", "AAAAA"),
    P("石魔守陣", "石魔站後排讓其他怪變硬，但它太耐打：威脅優先先清其他怪，最後再收石魔。", "BBC", "BBBC", "BBBCC"),
    P("分裂雲霧", "雲霧死了會分裂：範圍技能，或最後再殺。", "CCC", "CCCC", "CCCCC"),
    P("守羽陣", "石魔加咒羽：別追石魔，威脅優先先殺墮羽使。", "ABB", "AABB", "AABBB"),
    P("羽雲陣", "咒羽加分裂：範圍技能清雲霧，淨化解咒。", "ACC", "AACC", "AACCC"),
    P("石雲陣", "守護加分裂：先殺石魔，再用範圍技能。", "BCC", "BBCC", "BBCCC"),
    P("天闕三衛", "三種特性混合：威脅優先先清會作怪的，範圍技能清場，石魔留到最後。", "ABC", "AABC", "ABBCC"),
    P("後排雙衛", "石魔與墮羽使都在後排：威脅優先先殺墮羽使，石魔留到最後。", "ABB", "ABBC", "AABBC"),
    P("雲海圍城", "雲霧為主：範圍技能最划算。", "CCA", "CCCA", "CCCAB"),
  ],
  // 混沌魔淵: A 混沌影(吞噬) B 獅魂獸(狂怒) C 魔瞳(凝視)
  [
    P("混沌群影", "混沌影越吃越強：先殺它，別讓它吃到。", "AAA", "AAAA", "AAAAA"),
    P("獅魂狂怒", "獅魂獸半血狂怒：眩暈壓制，或一口氣爆發打穿。", "BBB", "BBBA", "BBBBA"),
    P("魔瞳凝視", "魔瞳蓄力會眩暈：用眩暈或沉默打斷，或後排優先殺魔瞳。", "ACC", "ACCC", "ACCCC"),
    P("影獅陣", "吞噬加狂怒：先殺混沌影，再集中壓獅魂。", "AAB", "AABB", "AAABB"),
    P("影瞳陣", "吞噬加凝視：打斷魔瞳，優先殺混沌影。", "AAC", "AACC", "AAACC"),
    P("獅瞳陣", "狂怒加凝視：眩暈要留給蓄力中的魔瞳。", "BBC", "ABBC", "BBBCC"),
    P("魔淵三災", "三種特性混合：眩暈留給魔瞳，開盾撐獅魂狂怒。", "ABC", "AABC", "ABBCC"),
    P("後排魔瞳", "多隻魔瞳輪流眩暈：後排優先戰術。", "ACC", "AACC", "ABCCC"),
    P("獅群奔襲", "獅魂為主：眩暈與護盾撐過狂怒期。", "BBA", "BBBC", "ABBBC"),
  ],
  // 西遊妖域・火焰山: A 白骨夫人(屍變) B 盤絲蜘蛛精(劇毒) C 聖嬰・紅孩兒(狂怒)
  [
    P("白骨起屍", "白骨夫人倒下會起身：用灼燒補最後一擊。", "AAA", "AAAA", "AAAAA"),
    P("盤絲毒網", "蜘蛛精每次命中都中毒：帶淨化或先開厚盾。", "BBB", "BBBA", "BBBBA"),
    P("三昧火嬰", "紅孩兒殘血狂怒暴走：眩暈控場或爆發直接帶走。", "ABC", "ABBC", "ABBCC"),
    P("骨絲交織", "屍變配劇毒：灼燒收尾，淨化解毒。", "AAB", "AABB", "AAABB"),
    P("白骨火陣", "白骨夫人配紅孩兒：灼燒收白骨，盾護擋狂怒。", "AAC", "AACC", "AAACC"),
    P("毒絲烈焰", "劇毒加狂怒：淨化回血，爆發先點掉紅孩兒。", "BBC", "ABBC", "BBBCC"),
    P("火焰山三煞", "三種特性混合：灼燒收屍、淨化解毒、護盾擋狂怒。", "ABC", "AABC", "ABBCC"),
    P("雙嬰焚山", "多隻紅孩兒同時狂怒：集火逐一擊破別同時打殘。", "ACC", "AACC", "ABCCC"),
    P("盤絲洞府", "蜘蛛精為主：淨化輔助配範圍清場。", "BBA", "BBBC", "ABBBC"),
  ],
  // 奧林匹斯・北歐裂界: A 蛇髮美杜莎(凝視) B 三頭地獄犬(抱團) C 約頓寒霜巨人(鐵皮) D 墮落女武神(飄忽)
  [
    P("石化凝視", "美杜莎蓄力會眩暈：帶眩暈或沉默技的神會自動打斷，或後排優先集火。", "AAA", "AAAA", "AAAAA"),
    P("冥犬群噬", "三頭犬抱團減傷：先集火拆團或範圍轟炸。", "BBB", "BBBA", "BBBBA"),
    P("約頓冰壁", "寒霜巨人怕技能不怕平 A：靠主動技與神威奧義打穿。", "ABC", "ABBC", "ABBCC"),
    P("蛇犬冥門", "凝視配抱團：先打斷美杜莎，再用範圍拆狗群。", "AAB", "AABB", "AAABB"),
    P("石化冰牆", "美杜莎躲在冰巨人後：威脅優先或後排刺客切入。", "AAC", "AACC", "AAACC"),
    P("冥犬冰衛", "抱團加鐵皮：技能與灼燒同時招呼最省力。", "BBC", "ABBC", "BBBCC"),
    P("裂界三災", "三種特性混合：眩暈留給美杜莎，範圍技破鐵皮與抱團。", "ABC", "AABC", "ABBCC"),
    P("女武神墮影", "墮落女武神閃避單體、巨人抗平 A：範圍技能與灼燒一起上。", "DCC", "DDCC", "ADDCC"),
    P("地獄犬潮", "冥犬與女武神都怕範圍：範圍技能一次拆散減傷、打中閃避。", "BBD", "BBBD", "ABBBD"),
  ],
  // 高天原・尼羅終戰: A 金字塔斯芬克斯(守護) B 大江山・酒吞童子(荊棘) C 相柳九頭妖蛇(分裂)；第 30 關（之後每 30 關）由太古魔祖・羅睺坐鎮
  [
    P("法老守陣", "斯芬克斯站後排替全隊減傷：後排優先先拔掉它。", "AAA", "AAAA", "AAAAA"),
    P("酒吞鬼棘", "酒吞童子會反傷：用灼燒與護盾硬吃，別盲目高爆發單點。", "BBB", "BBBA", "BBBBA"),
    P("九頭妖蛇", "相柳倒下會分裂：用範圍技能一次清乾淨。", "ABC", "ABBC", "ABBCC"),
    P("獅鬼雙壁", "守護加荊棘：先拆後排斯芬克斯，再用灼燒磨酒吞。", "AAB", "AABB", "AAABB"),
    P("守護妖蛇", "斯芬克斯護著相柳：先殺守護，再範圍收割分裂體。", "AAC", "AACC", "AAACC"),
    P("毒酒九頭", "荊棘配分裂：灼燒與範圍技能最佳解。", "BBC", "ABBC", "BBBCC"),
    P("終戰三極", "三種特性混合：後排優先拔守護，灼燒＋範圍收全場。", "ABC", "AABC", "ABBCC"),
    P("蛇海狂潮", "相柳成群：範圍神威奧義與領域一次掃蕩。", "ACC", "AACC", "ABCCC"),
    P("百鬼夜行", "酒吞為主：護盾與治療輔助護航，灼燒穩定擊殺。", "BBA", "BBBC", "ABBBC"),
  ],
];

/** which puzzle each of the 29 ordinary stages of a chapter uses (stage 1-9: the lessons in order; later laps reshuffle) */
const ORDER_1 = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const ORDER_2 = [6, 3, 0, 7, 4, 1, 8, 5, 2];
const ORDER_3 = [8, 6, 7, 4, 5, 3, 6, 8, 7];

function puzzleIndex(inCh: number): number {
  const lap = Math.floor((inCh - 1) / 10); // 0, 1, 2
  const i = (inCh - 1) % 10;               // 9 is the boss slot
  const order = lap === 0 ? ORDER_1 : lap === 1 ? ORDER_2 : ORDER_3;
  return order[Math.min(8, i)] as number;
}

/** 萬界回潮: in a guest lap (not the last chapter's own) the third wave's last monster is one of the last chapter's, rotating by stage */
function endlessMix(stage: number): string | null {
  if (!isEndless(stage) || isBossStage(stage) || chapterIndexOf(stage) === CHAPTERS.length - 1) return null;
  return LAST_CHAPTER.enemies[stage % 3] as string;
}

export function puzzleOf(stage: number): Puzzle {
  const set = PUZZLES[chapterIndexOf(stage)] as Puzzle[];
  const inCh = (stage - 1) % STAGES_PER_CHAPTER + 1;
  const pz = set[puzzleIndex(inCh)] as Puzzle;
  const mix = endlessMix(stage);
  if (!mix) return pz;
  const up = Math.round((endlessToughOf(stage, B) - 1) * 100);
  const t = TRAIT_OF[mix];
  const who = enemyById.get(mix)?.name ?? "";
  return { ...pz, tip: `${pz.tip}第三波還混進一隻${who}${t ? `（${TRAITS[t].name}）` : ""}。回潮妖物攻血 +${up}%。` };
}

/** monster ids of one wave (0-based). On a boss stage the last wave is the boss (bossOf) with two escorts of the chapter's first monster. */
export function waveOf(stage: number, wave: number): string[] {
  const ch = chapterOf(stage);
  const pz = puzzleOf(stage);
  if (isBossStage(stage) && wave === 2) return [bossOf(stage), ch.enemies[0] as string, ch.enemies[0] as string];
  const letters = pz.waves[Math.min(2, wave)] as string;
  const full = [...letters].map((l) => ch.enemies[l.charCodeAt(0) - 65] as string);
  const mix = wave === 2 ? endlessMix(stage) : null;
  if (mix) full[full.length - 1] = mix;
  return isBossStage(stage) ? full : trimCrowd(full, B.earlyCrowd(stage));
}

/** 新手坡道 (原創): the first stages send fewer monsters. Duplicates leave first (from the back), so every monster type of the puzzle stays. */
export function trimCrowd(list: string[], cap: number): string[] {
  const out = [...list];
  const floor = new Set(list).size;
  while (out.length > Math.max(cap, floor)) {
    let cut = -1;
    for (let i = out.length - 1; i >= 0; i--) if (out.indexOf(out[i] as string) !== i) { cut = i; break; }
    if (cut < 0) break;
    out.splice(cut, 1);
  }
  return out;
}

/** monster moves met in a stage (all waves), with who uses them — the 戰況 card lists them under the traits */
export function stageMoves(stage: number): { who: string; move: EnemyMove }[] {
  const out: { who: string; move: EnemyMove }[] = [];
  for (let w = 0; w < 3; w++) for (const id of waveOf(stage, w)) {
    const mv = moveOf(id);
    if (mv && !out.some((x) => x.move.id === mv.id)) out.push({ who: enemyById.get(id)?.name ?? "", move: mv });
  }
  return out;
}

/** traits present in a stage (all waves), in order of first appearance — what the 戰況 card lists */
export function stageTraits(stage: number): TraitDef[] {
  const seen: TraitDef[] = [];
  for (let w = 0; w < 3; w++) for (const id of waveOf(stage, w)) {
    const t = TRAIT_OF[id];
    if (t && !seen.some((x) => x.id === t)) seen.push(TRAITS[t]);
  }
  return seen;
}

/** enemy factions of a stage (all waves), most common first. 妖魔 sits outside the cycle (balance.ts BEATS), so it is left out.
 *  Round 20 sims: the cycle decides more fights than any monster trait (a 天界 guard won 0/24 at stage 100, where 梵境 hits it +20%,
 *  and 24/24 as 妖魔 with the same kit), yet the stage card never named an enemy faction. */
export function stageFactions(stage: number): { faction: Faction; n: number }[] {
  const c = new Map<Faction, number>();
  for (let w = 0; w < 3; w++) for (const id of waveOf(stage, w)) {
    const f = enemyById.get(id)?.faction;
    if (f && f !== "yao") c.set(f, (c.get(f) ?? 0) + 1);
  }
  return [...c].map(([faction, n]) => ({ faction, n })).sort((a, z) => z.n - a.n);
}
