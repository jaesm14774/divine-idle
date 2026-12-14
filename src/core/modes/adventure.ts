// 奇遇抉擇 — early-game & ongoing narrative dilemma cards (save v11, unlocks at stage 3).
// Every card presents a real trade-off (now vs later, safe vs gamble, help vs take with follow-up flags).
// No one-click button resolves these: choices are strictly player decisions (see docs/GAME_DESIGN.md).
import { fmtNum } from "../fmt";
import { idleRatePerHour } from "../formulas";
import type { Rng } from "../rng";
import type { GameState } from "../types";
import { mfail, mok, type MResult } from "./common";

export const ADV = {
  unlock: 3,
  everyStages: 4,
  fallbackMs: 8 * 60_000,
} as const;

export interface AdvChoice {
  id: string;
  label: string;
  sub: string;
  /** what the choice costs right now, shown on the button; a choice the player cannot pay for is greyed out, never quietly swapped */
  price?: (s: GameState) => { gold: number };
  run: (s: GameState, rng: Rng) => { lines: string[]; flag?: string };
}

/** why a choice can't be taken now (not enough 靈石), or null */
export function choiceBlocked(s: GameState, c: AdvChoice): string | null {
  const p = c.price?.(s);
  return p && s.gold < p.gold ? `靈石不夠（需 ${p.gold}）` : null;
}
export interface AdvEvent {
  id: string;
  title: string;
  body: string;
  /** only eligible if this flag is present (follow-up event) */
  needFlag?: string;
  /** cannot repeat once seen */
  once?: boolean;
  choices: AdvChoice[];
}

const goldMin = (s: GameState, m: number) => Math.max(25, Math.floor((idleRatePerHour(s, Math.max(1, s.cleared)).gold / 60) * m));
const dewMin = (s: GameState, m: number) => Math.max(3, Math.round((idleRatePerHour(s, Math.max(1, s.cleared)).dew / 60) * m));

export const ADV_EVENTS: AdvEvent[] = [
  {
    id: "wayfarer_fork",
    title: "雲中行者指路",
    body: "山道霧起，一名負笈散仙停步問道：「施主是要眼前的盤纏，還是讓我指一條捷徑？」",
    choices: [
      {
        id: "gold", label: "收下盤纏", sub: "立刻獲得 20 分鐘放置靈石",
        run: (s) => { const g = goldMin(s, 20); s.gold += g; return { lines: [`收下靈石 +${fmtNum(g)}`] }; },
      },
      {
        id: "buff", label: "請他指路", sub: "接下來 4 關全隊攻擊 +20%",
        run: (s) => {
          s.adventure.buff = { atk: 0.20, hp: 0, gold: 0, until: s.cleared + 4, name: "散仙指路" };
          return { lines: ["獲得增益「散仙指路」：接下來 4 關攻擊 +20%"] };
        },
      },
    ],
  },
  {
    id: "wounded_fox",
    title: "林間傷狐",
    body: "一隻帶著靈氣的小狐中了捕妖箭，懷裡緊抱著一顆溫熱的妖丹。",
    once: true,
    choices: [
      {
        id: "save", label: "替牠拔箭包紮", sub: "失去眼前妖丹，但結下一段善緣",
        run: () => ({ lines: ["小狐點頭致謝後遁入霧中（結下因緣：曾救靈狐）"], flag: "saved_fox" }),
      },
      {
        id: "take", label: "收走妖丹", sub: "立刻獲得仙露與天命符 ×1",
        run: (s) => {
          const w = dewMin(s, 25); s.dew += w; s.ticket += 1;
          return { lines: [`取走妖丹：仙露 +${fmtNum(w)}、天命符 +1`], flag: "took_fox" };
        },
      },
    ],
  },
  {
    id: "fox_repay",
    title: "靈狐銜寶歸來",
    body: "先前你救下的小狐領著族老現身道旁，銜來一匣古玉與秘藏靈符，報答昔日救命之恩。",
    needFlag: "saved_fox",
    once: true,
    choices: [
      {
        id: "accept", label: "收下謝禮", sub: "仙玉 +40、天命符 +2",
        run: (s) => { s.premium.jade += 40; s.ticket += 2; return { lines: ["靈狐報恩：仙玉 +40、天命符 +2！"] }; },
      },
      {
        id: "bless", label: "請狐族護道", sub: "接下來 8 關全隊攻血 +15%、靈石 +50%",
        run: (s) => {
          s.adventure.buff = { atk: 0.15, hp: 0.15, gold: 0.5, until: s.cleared + 8, name: "狐族護道" };
          return { lines: ["獲得增益「狐族護道」：接下來 8 關攻血 +15%、靈石 +50%！"] };
        },
      },
    ],
  },
  {
    id: "gambler_dice",
    title: "雲遊賭仙的骨骰",
    body: "路旁老道搖著白玉骰盅：「押一把嗎？贏了靈石翻倍、天命符奉上；輸了就當結個緣。」",
    choices: [
      {
        id: "safe", label: "穩穩拿走小禮", sub: "必得 15 分鐘靈石與少量仙露",
        run: (s) => { const g = goldMin(s, 15), w = dewMin(s, 10); s.gold += g; s.dew += w; return { lines: [`穩收靈石 +${fmtNum(g)}、仙露 +${fmtNum(w)}`] }; },
      },
      {
        id: "bet", label: "擲骰一搏（50% 勝）", sub: "贏：45 分鐘靈石＋天命符 ×2；輸：一無所獲",
        run: (s, rng) => {
          if (rng.next() < 0.5) {
            const g = goldMin(s, 45); s.gold += g; s.ticket += 2;
            return { lines: [`大吉！靈石 +${fmtNum(g)}、天命符 +2！`] };
          }
          return { lines: ["骰子落空，老道大笑而去（什麼也沒拿到）"] };
        },
      },
    ],
  },
  {
    id: "ancient_furnace",
    title: "無主丹爐",
    body: "荒廟裡有一口餘溫未散的丹爐，爐中靈氣正盛，但火候將盡。",
    choices: [
      {
        id: "dew", label: "立刻開爐取露", sub: "獲得 25 分鐘仙露",
        run: (s) => { const w = dewMin(s, 25); s.dew += w; return { lines: [`開爐取得仙露 +${fmtNum(w)}`] }; },
      },
      {
        id: "temper", label: "借爐火淬體", sub: "接下來 5 關全隊生命 +25%",
        run: (s) => {
          s.adventure.buff = { atk: 0, hp: 0.25, gold: 0, until: s.cleared + 5, name: "丹火淬體" };
          return { lines: ["獲得增益「丹火淬體」：接下來 5 關生命 +25%"] };
        },
      },
    ],
  },
  {
    id: "merchant_crate",
    title: "行商的封箱",
    body: "一名行商推車折軸，願把一隻封好的靈匣便宜讓給你，或者請你幫忙修車換取酬金。",
    choices: [
      {
        id: "help", label: "順手修車換酬金", sub: "免費拿 12 分鐘靈石＋仙玉 +10",
        run: (s) => { const g = goldMin(s, 12); s.gold += g; s.premium.jade += 10; return { lines: [`修車酬謝：靈石 +${fmtNum(g)}、仙玉 +10`] }; },
      },
      {
        id: "buy", label: "花靈石買下封箱", sub: "花 15 分鐘靈石換天命符 ×1＋仙露",
        price: (s) => ({ gold: goldMin(s, 15) }),
        run: (s) => {
          const cost = goldMin(s, 15);
          s.gold -= cost; const w = dewMin(s, 20); s.dew += w; s.ticket += 1;
          return { lines: [`花靈石 ${cost} 買下封箱：天命符 +1、仙露 +${fmtNum(w)}`] };
        },
      },
    ],
  },
  {
    id: "sword_stele",
    title: "古道殘碑",
    body: "斷崖旁立著一塊刻有劍意的石碑。靜心參悟可助後途，或可拓印賣給山下修士。",
    choices: [
      {
        id: "study", label: "靜心參悟劍意", sub: "接下來 4 關全隊攻擊 +18%、靈石掉落 +40%",
        run: (s) => {
          s.adventure.buff = { atk: 0.18, hp: 0, gold: 0.40, until: s.cleared + 4, name: "殘碑劍意" };
          return { lines: ["參悟成功：接下來 4 關攻擊 +18%、靈石 +40%"] };
        },
      },
      {
        id: "rub", label: "拓印碑文換仙玉", sub: "立刻獲得仙玉 +15",
        run: (s) => { s.premium.jade += 15; return { lines: ["拓印售出：仙玉 +15"] }; },
      },
    ],
  },
];

export const advById = new Map(ADV_EVENTS.map((e) => [e.id, e]));

/** check whether a new adventure card should pop (on stage clear or after 8m online) */
export function maybeTriggerAdventure(s: GameState, now: number, rng: Rng): AdvEvent | null {
  const a = s.adventure;
  if (s.maxCleared < ADV.unlock) return null;
  if (a.buff && s.cleared >= a.buff.until) a.buff = null;
  if (a.pending && advById.has(a.pending)) return advById.get(a.pending)!;
  const stageDue = s.maxCleared >= a.nextStage;
  const timeDue = a.nextAt > 0 && now >= a.nextAt;
  if (!stageDue && !timeDue) {
    if (a.nextAt === 0) a.nextAt = now + ADV.fallbackMs;
    return null;
  }
  const pool = ADV_EVENTS.filter((e) => {
    if (e.once && a.seen.includes(e.id)) return false;
    if (e.needFlag && !a.flags.includes(e.needFlag)) return false;
    return true;
  });
  if (!pool.length) return null;
  // a follow-up the player has not met yet comes first, so choices feel remembered; otherwise skip the last 3
  // events met (the sixth playtest met the same gambler 8 times in 2 hours, because follow-ups always won)
  const follow = pool.filter((e) => e.needFlag && !a.seen.includes(e.id));
  const recent = new Set(a.seen.slice(-3));
  const fresh = pool.filter((e) => !recent.has(e.id));
  const picked = rng.pick(follow.length ? follow : fresh.length ? fresh : pool);
  a.pending = picked.id;
  return picked;
}

export function resolveAdventure(s: GameState, choiceId: string, now: number, rng: Rng): MResult<string[]> {
  const a = s.adventure;
  if (!a.pending) return mfail("目前沒有待抉擇的奇遇");
  const ev = advById.get(a.pending);
  if (!ev) { a.pending = null; return mfail("奇遇資料已失效"); }
  const ch = ev.choices.find((c) => c.id === choiceId);
  if (!ch) return mfail("無效的選項");
  const no = choiceBlocked(s, ch);
  if (no) return mfail(no);
  const out = ch.run(s, rng);
  if (out.flag && !a.flags.includes(out.flag)) a.flags.push(out.flag);
  // most recent last, so the next pick can skip what just happened
  a.seen = [...a.seen.filter((x) => x !== ev.id), ev.id];
  a.pending = null;
  a.made++;
  a.nextStage = s.maxCleared + ADV.everyStages;
  a.nextAt = now + ADV.fallbackMs;
  return mok(out.lines);
}

/** active campaign buff from 奇遇抉擇 (only applies to campaign battles, not fair duels) */
export function adventureBuff(s: GameState): { atk: number; hp: number; gold: number; name: string; left: number } | null {
  const b = s.adventure?.buff;
  if (!b || s.cleared >= b.until) return null;
  return { atk: b.atk, hp: b.hp, gold: b.gold, name: b.name, left: b.until - s.cleared };
}
