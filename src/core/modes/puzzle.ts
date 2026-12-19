// 神算殘局 (Tactical Puzzle Trials) — curated fair-stat strategy puzzles (unlocks at stage 8).
// Zero stat-grinding: every puzzle provides a preset hero pool at equalized Lv50 / 2★ / Rank 2.
// Players pick heroes, formation, focus policy, and Hero Stances (心法) to solve each tactical scenario!
import { B } from "../balance";
import type { DuelRules, FoeSpec, RunBonus } from "../battle";
import { heroById, skillById } from "../data";
import { baseStat, type UnitStats } from "../formulas";
import { formationById, seatMods, applyMods } from "../formation";
import { teamFx, STAT_FX } from "../strategy";
import type { FocusPolicy, GameState, PuzzleState, StatKey } from "../types";
import { mfail, mok, monsterFoe, type Challenge, type MResult } from "./common";

export const PUZZLE_UNLOCK = 8;

export interface PuzzleDef {
  id: string;
  name: string;
  tag: string;
  desc: string;
  hint: string;
  /** hero ids available to choose from (equalized fair stats) */
  pool: string[];
  maxTeam: number;
  /** default pre-selected team so player can test & iterate immediately */
  defaultTeam: string[];
  /** recommended solution metadata (also verified in automated tests!) */
  solution: { team: string[]; formation: string; focus: FocusPolicy; stances?: Record<string, 0 | 1 | 2> };
  stageEq: number;
  strength: number;
  waves: string[][];
  limit: number;
  bgId: string;
  bossPhases?: boolean;
  rules?: DuelRules;
  bonus?: RunBonus;
  reward: { ticket: number; jade: number; tokens: number };
}

export const PUZZLES: PuzzleDef[] = [
  {
    id: "pz_1",
    name: "殘局一・斬斷回春",
    tag: "集火策略",
    desc: "兩隻山魈鐵皮擋路，後排雙九尾狐妖不停回春。用起始三神找對集火方向，限時內破陣！",
    hint: "把集火改成「後排優先」或「威脅優先」，先斬九尾狐妖，再收山魈。",
    pool: ["h_yunjie", "h_puti", "h_yecha", "h_banruo"],
    maxTeam: 3,
    defaultTeam: ["h_yunjie", "h_puti", "h_yecha"],
    solution: { team: ["h_yunjie", "h_yecha", "h_banruo"], formation: "free", focus: "back", stances: { h_yecha: 1 } },
    stageEq: 32,
    strength: 0.72,
    waves: [["e_shanxiao", "e_shanxiao", "e_huyao", "e_huyao"]],
    limit: 55,
    bgId: "c1",
    reward: { ticket: 2, jade: 30, tokens: 50 },
  },
  {
    id: "pz_2",
    name: "殘局二・業火破荊",
    tag: "灼燒引爆",
    desc: "骷髏兵身披荊棘反傷，純直傷打得越痛自己倒得越快。組出灼燒＋引爆隊伍無傷燒穿！",
    hint: "派出焚獄魔皇、妲己、血月夜叉搭配渡厄慈尊，開啟「灼燒擴散」心法。",
    pool: ["h_fenyu", "h_daji", "h_yecha", "h_duee", "h_puti", "h_guanyu"],
    maxTeam: 4,
    defaultTeam: ["h_puti", "h_guanyu", "h_duee", "h_yecha"],
    solution: { team: ["h_duee", "h_fenyu", "h_daji", "h_yecha"], formation: "free", focus: "front", stances: { h_fenyu: 1, h_daji: 1, h_yecha: 2 } },
    stageEq: 42,
    strength: 0.76,
    waves: [["e_kulou", "e_kulou", "e_kulou", "e_huyao"]],
    limit: 60,
    bgId: "c2",
    rules: { dotMult: 0.6 },
    reward: { ticket: 2, jade: 30, tokens: 60 },
  },
  {
    id: "pz_3",
    name: "殘局三・當頭棒喝",
    tag: "蓄力斷招",
    desc: "溺水鬼與美杜莎輪番蓄力沉默與石化凝視！必須編入足夠的控制與淨化手搶斷蓄力。",
    hint: "帶上太虛符籙、般若醒世僧、瑤羽鳳儀仙與霆鼓雷童子，選「威脅優先」專打蓄力怪。",
    pool: ["h_fulu", "h_banruo", "h_leiding", "h_yaochi", "h_chiyan", "h_puti"],
    maxTeam: 4,
    defaultTeam: ["h_chiyan", "h_puti", "h_leiding", "h_yaochi"],
    solution: { team: ["h_chiyan", "h_fulu", "h_banruo", "h_yaochi"], formation: "free", focus: "threat", stances: { h_fulu: 1, h_banruo: 1 } },
    stageEq: 48,
    strength: 0.78,
    waves: [["e_shuigui", "e_medusa", "e_shuigui", "e_medusa"]],
    limit: 60,
    bgId: "c7",
    reward: { ticket: 2, jade: 35, tokens: 60 },
  },
  {
    id: "pz_4",
    name: "殘局四・金身抗狂",
    tag: "護盾反傷",
    desc: "狂怒紅孩兒與噬魂獸半血後爆發恐怖，脆皮全輸出隊會被瞬間秒殺！組出反傷金身陣穩紮穩打。",
    hint: "雅典娜＋地藏王＋觀世音築起護盾與不死防線，配孫悟空或哪吒收割。",
    pool: ["h_athena", "h_dizang", "h_guanyin", "h_wukong", "h_nezha", "h_yecha"],
    maxTeam: 4,
    defaultTeam: ["h_wukong", "h_nezha", "h_yecha", "h_athena"],
    solution: { team: ["h_athena", "h_dizang", "h_wukong", "h_guanyin"], formation: "xuanwu", focus: "threat", stances: { h_athena: 1, h_dizang: 1, h_wukong: 1 } },
    stageEq: 54,
    strength: 0.80,
    waves: [["e_honghaier", "e_shihun", "e_honghaier", "e_shihun"]],
    limit: 65,
    bgId: "c6",
    reward: { ticket: 2, jade: 35, tokens: 70 },
  },
  {
    id: "pz_5",
    name: "殘局五・斬蛇破守",
    tag: "貫穿切後",
    desc: "後排斯芬克斯與石魔衛同時減傷 30% 並拉長冷卻！善用貫穿直線與全體神域破防。",
    hint: "奧丁＋宙斯＋通天教主觸發玄天高爆發貫穿與沉默，配「後排優先」優先瓦解守護怪。",
    pool: ["h_odin", "h_zeus", "h_tongtian", "h_mazu", "h_niumowang", "h_fumo"],
    maxTeam: 4,
    defaultTeam: ["h_fumo", "h_niumowang", "h_mazu", "h_zeus"],
    solution: { team: ["h_niumowang", "h_zeus", "h_odin", "h_tongtian"], formation: "fengshi", focus: "back", stances: { h_odin: 1, h_tongtian: 1 } },
    stageEq: 58,
    strength: 0.78,
    waves: [["e_shimo", "e_sphinx", "e_shimo", "e_duoyu"]],
    limit: 65,
    bgId: "c4",
    reward: { ticket: 2, jade: 40, tokens: 75 },
  },
  {
    id: "pz_6",
    name: "殘局六・焚屍滅跡",
    tag: "灼燒止屍",
    desc: "白骨夫人與夜行殭屍倒下後會不斷屍變起身，唯有用持續灼燒完成最後一擊才能徹底淨化！",
    hint: "哪吒＋天照大神＋焚獄魔皇＋閻羅王，全場鋪滿灼燒與引爆，讓殭屍再也站不起來。",
    pool: ["h_nezha", "h_amaterasu", "h_fenyu", "h_yanluo", "h_guanyu", "h_susanoo"],
    maxTeam: 4,
    defaultTeam: ["h_guanyu", "h_susanoo", "h_nezha", "h_amaterasu"],
    solution: { team: ["h_nezha", "h_fenyu", "h_yanluo", "h_amaterasu"], formation: "yanxing", focus: "front", stances: { h_nezha: 1, h_fenyu: 1, h_yanluo: 1 } },
    stageEq: 62,
    strength: 0.78,
    waves: [["e_yexing", "e_yexing", "e_baigu", "e_baigu"]],
    limit: 65,
    bgId: "c3",
    reward: { ticket: 2, jade: 40, tokens: 80 },
  },
  {
    id: "pz_7",
    name: "殘局七・四象歸位",
    tag: "跨陣共鳴",
    desc: "兩波高壓混編妖潮襲來！組成天・梵・玄・幽四陣營混合隊，同時兼顧爆發、控制與續航。",
    hint: "宙斯（天）＋孫悟空（梵）＋奧丁（玄）＋閻羅王（幽）＋媽祖，兼得四象歸位與多重神域。",
    pool: ["h_zeus", "h_wukong", "h_odin", "h_yanluo", "h_mazu", "h_athena", "h_tongtian"],
    maxTeam: 5,
    defaultTeam: ["h_athena", "h_wukong", "h_mazu", "h_zeus", "h_tongtian"],
    solution: { team: ["h_athena", "h_wukong", "h_zeus", "h_odin", "h_yanluo"], formation: "bagua", focus: "threat", stances: { h_wukong: 1, h_odin: 1 } },
    stageEq: 66,
    strength: 0.78,
    waves: [
      ["e_cerberus", "e_valkyrie_shadow", "e_huyao", "e_medusa"],
      ["e_frostgiant", "e_shuten", "e_xiangliu", "e_sphinx"],
    ],
    limit: 75,
    bgId: "c8",
    reward: { ticket: 3, jade: 50, tokens: 90 },
  },
  {
    id: "pz_8",
    name: "殘局八・降伏羅睺",
    tag: "終極神算",
    desc: "太古魔祖・羅睺率領護衛現身！三階段狂暴與天崩蓄力全開，唯有最頂尖的神域連攜與打斷配合方能斬魔！",
    hint: "雅典娜守前排、太上老君＋奧丁雙斷招、孫悟空切換「鬥戰勝佛（斬王專精）」、觀世音保底不死！",
    pool: ["h_athena", "h_wukong", "h_laojun", "h_odin", "h_guanyin", "h_guanyu", "h_xingtian", "h_amaterasu"],
    maxTeam: 5,
    defaultTeam: ["h_athena", "h_guanyu", "h_xingtian", "h_amaterasu", "h_guanyin"],
    solution: { team: ["h_athena", "h_wukong", "h_laojun", "h_odin", "h_guanyin"], formation: "bagua", focus: "threat", stances: { h_wukong: 2, h_laojun: 1, h_odin: 1 } },
    stageEq: 70,
    strength: 0.80,
    waves: [["b_luohou", "e_shimo", "e_duoyu"]],
    limit: 90,
    bgId: "c8",
    bossPhases: true,
    reward: { ticket: 4, jade: 80, tokens: 120 },
  },
];

export const puzzleById = new Map(PUZZLES.map((p) => [p.id, p]));

export function defaultPuzzles(): PuzzleState {
  return { cleared: [] };
}

export function normalizePuzzles(raw: unknown): PuzzleState {
  if (!raw || typeof raw !== "object") return defaultPuzzles();
  const r = raw as Record<string, unknown>;
  const cleared = Array.isArray(r.cleared)
    ? [...new Set(r.cleared.filter((x): x is string => typeof x === "string" && puzzleById.has(x)))]
    : [];
  return { cleared };
}

export function ensurePuzzles(s: GameState): PuzzleState {
  if (!s.puzzles) s.puzzles = defaultPuzzles();
  return s.puzzles;
}

export const puzzleUnlocked = (s: GameState) => s.maxCleared >= PUZZLE_UNLOCK;

/** Build equalized fair stats for a puzzle's chosen team (Lv50 / 2★ / Rank 2 + team passives + resonance + formation) */
function puzzleFairStats(team: string[], formId: string): Record<string, UnitStats> {
  const form = formationById.get(formId);
  const tf = teamFx(team) as Record<string, number>;
  const out: Record<string, UnitStats> = {};
  team.forEach((id, seat) => {
    const def = heroById.get(id)!;
    const base = baseStat(def.role, def.rarity, 50, 2);
    const b: Partial<Record<StatKey, number>> = {};
    const add = (k: StatKey, v: number) => { b[k] = (b[k] ?? 0) + v; };
    for (const mid of team) {
      const m = heroById.get(mid);
      const sk = m ? skillById.get(m.passive) : undefined;
      for (const mod of sk?.mods ?? []) if (mod.scope === "team" || mid === id) add(mod.stat, mod.value);
    }
    for (const k of STAT_FX) if (tf[k]) add(k, tf[k] as number);
    let st: UnitStats = {
      hp: Math.floor(base.hp * (1 + (b.hp_pct ?? 0))),
      atk: Math.floor(base.atk * (1 + (b.atk_pct ?? 0))),
      def: Math.floor(base.def * (1 + (b.def_pct ?? 0))),
      spd: Math.floor(base.spd * (1 + (b.spd_pct ?? 0))),
      crit: Math.min(1, B.baseCrit + (b.crit ?? 0)),
      critDmg: B.baseCritDmg + (b.crit_dmg ?? 0),
      dmgPct: b.dmg_pct ?? 0,
      healPct: b.heal_pct ?? 0,
      lifesteal: b.lifesteal ?? 0,
      reflect: b.reflect ?? 0,
    };
    if (form?.pos) st = applyMods(st, seatMods(form, seat, def.role).mods);
    out[id] = st;
  });
  return out;
}

export interface PuzzlePlan {
  team: string[];
  formation?: string;
  focus?: FocusPolicy;
  stances?: Record<string, 0 | 1 | 2>;
}

export function preparePuzzle(s: GameState, puzzleId: string, plan: PuzzlePlan): MResult<Challenge> {
  if (!puzzleUnlocked(s)) return mfail(`通關第 ${PUZZLE_UNLOCK} 關後開放神算殘局`);
  const pz = puzzleById.get(puzzleId);
  if (!pz) return mfail("找不到這個殘局");
  const validTeam = [...new Set(plan.team.filter((id) => pz.pool.includes(id)))].slice(0, pz.maxTeam);
  if (!validTeam.length) return mfail("請至少選擇 1 位神明出戰");
  const formId = plan.formation && formationById.has(plan.formation) ? plan.formation : "free";
  const focus: FocusPolicy = plan.focus ?? s.tactic.focus;
  // Temporarily apply focus & formation on a copy? No — Battle reads state.tactic.focus at construction,
  // so caller sets tactic or we pass fair stats with formation mods baked in; set focus temporarily via plan!
  const prevFocus = s.tactic.focus;
  s.tactic.focus = focus;
  const waves: FoeSpec[][] = pz.waves.map((w) => w.map((id) => monsterFoe(id, pz.stageEq, pz.strength)));
  const fairStats = puzzleFairStats(validTeam, formId);
  const ps = ensurePuzzles(s);
  const firstTime = !ps.cleared.includes(pz.id);
  return mok({
    setup: {
      waves,
      limit: pz.limit,
      bgId: pz.bgId,
      label: pz.name,
      bossPhases: pz.bossPhases,
      team: [...validTeam, null, null, null, null, null].slice(0, 5),
      fair: { stats: fairStats, skillMult: 1 + B.starSkillMult * 2 },
      rules: pz.rules,
      bonus: pz.bonus,
      stances: plan.stances,
      awakenOverride: 1,
      seed: 9001 + PUZZLES.indexOf(pz) * 77,
    },
    title: pz.name,
    onEnd: (won) => {
      s.tactic.focus = prevFocus;
      if (!won) {
        return {
          won: false,
          title: `${pz.name}・未破陣`,
          lines: [`錦囊提示：${pz.hint}`, "可調整出戰神明、集火目標、陣法或切換心法後無限重試！"],
        };
      }
      const lines = [`恭喜破解「${pz.name}」！`];
      if (firstTime && !ps.cleared.includes(pz.id)) {
        ps.cleared.push(pz.id);
        s.ticket += pz.reward.ticket;
        s.premium.jade += pz.reward.jade;
        if (s.events) {
          s.events.tokens += pz.reward.tokens;
          s.events.stats.puzzlesCleared = ps.cleared.length;
        }
        lines.push(`首破獎勵：天命符 +${pz.reward.ticket}、仙玉 +${pz.reward.jade}、盛典靈幣 +${pz.reward.tokens}`);
      } else {
        lines.push("（此殘局已首破，可自由鑽研更快通關解法）");
      }
      return { won: true, title: `${pz.name}・破陣成功！`, lines };
    },
  });
}
