// 妖物招式 — every ordinary monster has one move of its own (原創), so a fight is about *who* you kill first, not just how hard you hit.
// Swarms act at once (short, small). Brutes and casters charge first ("⚠ 蓄力"): any stun during the charge cancels the move.
// Each move has a plain counter, shown in the 戰況 card and the 妖物圖鑑, so the player can answer it with a team or tactic choice.
import type { Effect } from "./types";

export interface EnemyMove {
  id: string; name: string;
  /** seconds between casts */
  cd: number;
  /** seconds of telegraph before it lands (0 = no charge) */
  windup: number;
  effects: Effect[];
  desc: string; counter: string;
}

const W_BRUTE = 1.2;
const W_CASTER = 1.5;

const m = (id: string, name: string, cd: number, windup: number, effects: Effect[], desc: string, counter: string): EnemyMove =>
  ({ id: `em_${id}`, name, cd, windup, effects, desc, counter });

export const ENEMY_MOVES: Record<string, EnemyMove> = {
  // ---- 群怪 (swarm): quick, no charge ----
  e_xiaogui: m("guihuo", "鬼火亂竄", 9, 0, [{ type: "damage", target: "enemy_one", coef: 0.35, hits: 2 }],
    "連噴兩團鬼火。", "數量多才痛：用範圍技能一起清掉。"),
  e_goushou: m("gouhun", "勾魂索", 11, 0, [{ type: "damage", target: "enemy_back", coef: 0.6 }, { type: "debuff", target: "enemy_back", stat: "spd_pct", value: -0.2, dur: 4 }],
    "鎖鏈勾住後排，傷害並讓他變慢 4 秒。", "後排放坦克保護不到的地方要小心，先殺鬼卒。"),
  e_yexing: m("shidu", "屍毒爪", 10, 0, [{ type: "damage", target: "enemy_one", coef: 0.5 }, { type: "dot", target: "enemy_one", coef: 0.18, dur: 5 }],
    "抓傷並留下 5 秒屍毒。", "帶淨化，或用護盾吃掉這一下。"),
  e_yunwu: m("zhetian", "遮天霧", 12, 0, [{ type: "shield", target: "ally_all", coef: 0.12, dur: 5 }],
    "替所有妖物罩上一層霧盾 5 秒。", "用破盾技能，或等霧散了再放大招。"),
  e_hundun: m("tunying", "吞影", 10, 0, [{ type: "damage", target: "enemy_one", coef: 0.7, execute: { below: 0.35, mult: 2.2 } }],
    "專咬血少的神明，低於 35% 血時傷害翻倍。", "別讓神明掛著殘血：補血或護盾要跟上。"),
  e_zhizhu: m("fusi", "縛絲", 13, 0, [{ type: "damage", target: "enemy_back", coef: 0.3 }, { type: "silence", target: "enemy_back", dur: 3 }],
    "吐絲纏住後排，沉默 3 秒（不能放技能）。", "用淨化解開，或先殺蜘蛛精保護補師。"),
  e_cerberus: m("sanshou", "三首撕咬", 9, 0, [{ type: "damage", target: "enemy_one", coef: 0.3, hits: 3 }],
    "三顆頭輪流咬，連擊三下。", "多段攻擊會被護盾整段吃掉。"),
  e_valkyrie_shadow: m("duoyi", "墮翼斬", 11, 0, [{ type: "damage", target: "enemy_back", coef: 0.7, shatter: true }],
    "俯衝後排，先打碎護盾再砍。", "護盾擋不住它：靠坦克嘲諷或先擊落。"),

  // ---- 硬怪 (brute): heavy, charged ----
  e_shanxiao: m("hanshan", "撼山擊", 11, W_BRUTE, [{ type: "damage", target: "enemy_one", coef: 1.6, shatter: true }],
    "蓄力一記重錘，破盾後造成大量傷害。", "眩暈打斷它，或讓坦克硬吃。"),
  e_kulou: m("gu_qiang", "骨牆", 12, W_BRUTE, [{ type: "shield", target: "self", coef: 0.25, dur: 6 }, { type: "taunt", target: "self", dur: 4 }],
    "築起骨盾並嘲諷 4 秒：神明只能打它，而它會反傷。", "嘲諷期間少用單體爆發；用範圍技能或打斷它。"),
  e_wugong: m("baizu", "百足毒噬", 11, W_BRUTE, [{ type: "damage", target: "enemy_one", coef: 0.3, hits: 4 }, { type: "dot", target: "enemy_one", coef: 0.2, dur: 4 }],
    "四連咬並下毒。", "打斷它，或帶淨化清毒。"),
  e_shimo: m("shifu", "石膚護法", 12, W_BRUTE, [{ type: "shield", target: "ally_lowhp", coef: 0.35, dur: 6 }],
    "替血最少的妖物加一層厚石盾。", "先殺石魔衛，或用破盾技能。"),
  e_shihun: m("shihun", "噬魂", 11, W_BRUTE, [{ type: "damage", target: "enemy_one", coef: 1.1 }, { type: "heal", target: "self", coef: 1.0 }],
    "咬一口並吸回自己的血。", "打斷它；用重傷效果或爆發壓過回血。"),
  e_honghaier: m("sanmei", "三昧真火", 13, W_BRUTE, [{ type: "dot", target: "enemy_all", coef: 0.22, dur: 5 }],
    "全場燒 5 秒。", "帶淨化，或在燒完前保持滿血。"),
  e_frostgiant: m("bingchuan", "冰川踐踏", 13, W_BRUTE, [{ type: "damage", target: "enemy_all", coef: 0.45 }, { type: "debuff", target: "enemy_all", stat: "spd_pct", value: -0.25, dur: 4 }],
    "震地傷害全隊，並讓全隊變慢 4 秒。", "眩暈打斷，或用淨化解除緩速。"),
  e_sphinx: m("miti", "斯芬克斯之謎", 14, W_BRUTE, [{ type: "damage", target: "enemy_one", coef: 0.6 }, { type: "cdcut", target: "enemy_all", value: -3 }],
    "全隊技能冷卻 +3 秒。", "打斷它；冷卻縮短的神明能抵消。"),
  e_shuten: m("jiuyan", "鬼王酒宴", 13, W_BRUTE, [{ type: "buff", target: "ally_all", stat: "atk_pct", value: 0.3, dur: 6 }, { type: "heal", target: "self", coef: 0.8 }],
    "舉杯：所有妖物攻擊 +30%（6 秒）並回血。", "務必打斷，或先擊殺酒吞童子。"),

  // ---- 術士 (caster): charged spells from the back row ----
  e_huyao: m("huhuo", "狐火燎原", 11, W_CASTER, [{ type: "dot", target: "enemy_all", coef: 0.18, dur: 4 }, { type: "heal", target: "ally_lowhp", coef: 0.8 }],
    "全隊燒傷，並替血最少的妖物回血。", "打斷或先殺狐妖：它活著，前排就殺不死。"),
  e_shuigui: m("nihun", "溺魂水咒", 12, W_CASTER, [{ type: "damage", target: "enemy_back", coef: 0.5 }, { type: "debuff", target: "enemy_all", stat: "heal_pct", value: -0.5, dur: 6 }],
    "重傷：全隊受到的治療 −50%，持續 6 秒。", "淨化可解；重傷期間改靠護盾。"),
  e_feitou: m("feitou", "飛頭噬", 10, W_CASTER, [{ type: "damage", target: "enemy_back", coef: 1.0 }, { type: "heal", target: "self", coef: 0.4 }],
    "頭顱飛去咬後排最弱的神明。", "後排優先戰術，或替後排上盾。"),
  e_duoyu: m("tianfa", "墮羽天罰", 11, W_CASTER, [{ type: "damage", target: "enemy_all", coef: 0.45, shatter: true }],
    "羽刃雨：先打碎全隊護盾。", "打斷它，別在它蓄力時才開盾。"),
  e_baigu: m("huisheng", "白骨回生", 14, W_CASTER, [{ type: "revive", target: "ally_lowhp", hpPct: 0.4, dur: 10 }, { type: "heal", target: "ally_lowhp", coef: 0.6 }],
    "替血最少的妖物加上「不死庇護」：倒下時以 40% 血復活一次。", "先殺白骨夫人，否則妖物會一直爬起來。"),
  e_xiangliu: m("jiushou", "九首毒涎", 12, W_CASTER, [{ type: "damage", target: "enemy_all", coef: 0.35 }, { type: "dot", target: "enemy_all", coef: 0.12, dur: 4 }],
    "九顆頭一起吐毒，全隊受傷並中毒。", "打斷它；淨化清毒。"),
};

/** the 凝視 trait is the move of these two (named per monster) */
export const GAZE_NAME: Record<string, string> = { e_motong: "魔瞳凝視", e_medusa: "石化凝視" };

export const moveOf = (defId: string): EnemyMove | null => ENEMY_MOVES[defId] ?? null;
