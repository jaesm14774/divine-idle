// 奇遇抉擇 — early-game & ongoing narrative dilemma cards (save v11, unlocks at stage 3).
// Every card presents a real trade-off (now vs later, safe vs gamble, help vs take with follow-up flags).
// No one-click button resolves these: choices are strictly player decisions (see docs/GAME_DESIGN.md).
import { fmtNum } from "../fmt";
import { idleRatePerHour } from "../formulas";
import { addGear, rollGear } from "../game";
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
  /** optional hero cameo: this golden bonus option is only visible/selectable when the player owns this deity */
  needHero?: string;
  /** what the choice costs right now, shown on the button; a choice the player cannot pay for is greyed out, never quietly swapped */
  price?: (s: GameState) => { gold: number };
  run: (s: GameState, rng: Rng) => { lines: string[]; flag?: string };
}

/** why a choice can't be taken now (not enough 靈石 or missing cameo hero), or null */
export function choiceBlocked(s: GameState, c: AdvChoice): string | null {
  if (c.needHero && !s.heroes[c.needHero]) return "尚未擁有對應神明";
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
  // ---- 奇遇抉擇 2.0：擴充連鎖劇情、神明彩蛋與寶庫連動 ----
  {
    id: "sword_tomb_1",
    title: "荒山古劍塚",
    body: "殘陽如血，百柄斷劍插滿山岡。中央一柄無名古劍微微嗡鳴，似在擇主。",
    once: true,
    choices: [
      {
        id: "bow", label: "焚香祭拜劍靈", sub: "結下劍塚善緣，獲少量靈石與未來傳承",
        run: (s) => { const g = goldMin(s, 10); s.gold += g; return { lines: [`劍氣沖霄而散，似記住了你的氣息（靈石 +${fmtNum(g)}）`], flag: "blessed_sword_tomb" }; },
      },
      {
        id: "pull", label: "強行拔出古劍", sub: "立刻取得 1 件高階法器＋仙露",
        run: (s, rng) => {
          const item = rollGear(s, Math.max(20, s.maxCleared + 12), rng);
          addGear(s, item);
          const w = dewMin(s, 18); s.dew += w;
          return { lines: [`硬拔出古劍化為隨身法器！另得仙露 +${fmtNum(w)}`], flag: "pulled_sword_tomb" };
        },
      },
    ],
  },
  {
    id: "sword_tomb_2",
    title: "古劍靈現身授藝",
    body: "昔日你祭拜的劍塚竟化作一道青衣劍靈追來：「難得有禮之輩，這份千年劍意便贈與你！」",
    needFlag: "blessed_sword_tomb",
    once: true,
    choices: [
      {
        id: "inherit", label: "承接劍靈法器", sub: "高階法器 ×2＋天命符 ×2",
        run: (s, rng) => {
          addGear(s, rollGear(s, Math.max(30, s.maxCleared + 18), rng));
          addGear(s, rollGear(s, Math.max(30, s.maxCleared + 18), rng));
          s.ticket += 2;
          return { lines: ["劍靈化寶：獲得高階法器 ×2、天命符 +2！"] };
        },
      },
      {
        id: "aura", label: "化為破關劍意", sub: "接下來 10 關全隊攻擊 +25%、靈石 +40%",
        run: (s) => {
          s.adventure.buff = { atk: 0.25, hp: 0, gold: 0.4, until: s.cleared + 10, name: "千年劍靈護持" };
          return { lines: ["獲得「千年劍靈護持」：接下來 10 關攻擊 +25%、靈石 +40%！"] };
        },
      },
    ],
  },
  {
    id: "star_watcher_1",
    title: "觀星臺夜話",
    body: "白髮星官指著天穹星軌：「七日內必有星隕降寶，若肯借些許盤纏點燈，我替你算準落點。」",
    once: true,
    choices: [
      {
        id: "fund", label: "資助點燈占星", sub: "花 12 分鐘靈石結下星緣（後續收穫豐厚）",
        price: (s) => ({ gold: goldMin(s, 12) }),
        run: (s) => {
          const cost = goldMin(s, 12); s.gold -= cost;
          return { lines: [`付出靈石 ${fmtNum(cost)}，星官含笑記下你的星命（因緣：觀星之約）`], flag: "star_pact" };
        },
      },
      {
        id: "listen", label: "旁聽星象心得", sub: "免費獲得仙露與寶庫靈鑰 ×1",
        run: (s) => {
          const w = dewMin(s, 15); s.dew += w;
          if (s.events) s.events.keys += 1;
          return { lines: [`旁聽收穫：仙露 +${fmtNum(w)}、寶庫靈鑰 +1`] };
        },
      },
    ],
  },
  {
    id: "star_watcher_2",
    title: "天星應驗・隕玉降世",
    body: "昔日星官所言不虛！夜空劃過一道流金星火，正好落在你營帳前化作秘寶匣。",
    needFlag: "star_pact",
    once: true,
    choices: [
      {
        id: "open", label: "開啟星隕秘匣", sub: "天命符 ×3、寶庫靈鑰 ×3、仙玉 +50",
        run: (s) => {
          s.ticket += 3; s.premium.jade += 50;
          if (s.events) s.events.keys += 3;
          return { lines: ["星象應驗！獲得天命符 +3、寶庫靈鑰 +3、仙玉 +50！"] };
        },
      },
    ],
  },
  {
    id: "peach_banquet",
    title: "瑤池蟠桃遺果",
    body: "雲端掉下一顆金光燦燦的半熟蟠桃，四周妖風隱動，顯然引來了垂涎之輩。",
    choices: [
      {
        id: "eat", label: "全隊分食蟠桃", sub: "接下來 6 關全隊攻血 +15%",
        run: (s) => {
          s.adventure.buff = { atk: 0.15, hp: 0.15, gold: 0, until: s.cleared + 6, name: "蟠桃仙氣" };
          return { lines: ["獲得「蟠桃仙氣」：接下來 6 關全隊攻血 +15%！"] };
        },
      },
      {
        id: "distill", label: "煉成仙露與靈鑰", sub: "獲得 25 分鐘仙露＋寶庫靈鑰 ×1",
        run: (s) => {
          const w = dewMin(s, 25); s.dew += w;
          if (s.events) s.events.keys += 1;
          return { lines: [`煉果成露：仙露 +${fmtNum(w)}、寶庫靈鑰 +1`] };
        },
      },
      {
        id: "wukong_cameo", label: "✦ 齊天大聖：俺老孫熟門熟路！", sub: "孫悟空專屬彩蛋：順手再摘一籃！天命符 +2、仙玉 +30、靈石大禮",
        needHero: "h_wukong",
        run: (s) => {
          const g = goldMin(s, 30); s.gold += g; s.ticket += 2; s.premium.jade += 30;
          return { lines: [`悟空大笑翻跟斗摘來整籃熟桃！靈石 +${fmtNum(g)}、天命符 +2、仙玉 +30！`] };
        },
      },
    ],
  },
  {
    id: "lotus_pond",
    title: "南海靜蓮禪音",
    body: "荒野忽現一池清蓮，蓮心凝結著晶瑩甘露，陣陣禪音撫平全隊疲憊。",
    choices: [
      {
        id: "gather", label: "採集蓮心甘露", sub: "獲得 30 分鐘仙露",
        run: (s) => { const w = dewMin(s, 30); s.dew += w; return { lines: [`蓮心甘露：仙露 +${fmtNum(w)}`] }; },
      },
      {
        id: "meditate", label: "池畔靜坐領悟", sub: "盛典靈幣 +40、仙玉 +15",
        run: (s) => {
          if (s.events) s.events.tokens += 40;
          s.premium.jade += 15;
          return { lines: ["禪心明徹：盛典靈幣 +40、仙玉 +15"] };
        },
      },
      {
        id: "guanyin_cameo", label: "✦ 觀世音：淨瓶點化千蓮", sub: "觀世音專屬彩蛋：仙露翻倍＋天命符 +2＋6 關攻血 +15%",
        needHero: "h_guanyin",
        run: (s) => {
          const w = dewMin(s, 50); s.dew += w; s.ticket += 2;
          s.adventure.buff = { atk: 0.15, hp: 0.15, gold: 0.25, until: s.cleared + 6, name: "千蓮慈光" };
          return { lines: [`千蓮綻放！仙露 +${fmtNum(w)}、天命符 +2，獲得 6 關「千蓮慈光」！`] };
        },
      },
    ],
  },
  {
    id: "thunder_anvil",
    title: "九霄雷鍛神砧",
    body: "天雷劈落古鐵砧，雷火未滅，正好用來回火鍛造一件法器或淬鍊神兵。",
    choices: [
      {
        id: "forge", label: "趁熱鍛造法器", sub: "立刻獲得 1 件進度法器＋靈石",
        run: (s, rng) => {
          addGear(s, rollGear(s, Math.max(15, s.maxCleared + 10), rng));
          const g = goldMin(s, 15); s.gold += g;
          return { lines: [`雷火成器：法器 ×1、靈石 +${fmtNum(g)}`] };
        },
      },
      {
        id: "charge", label: "引雷入陣", sub: "接下來 5 關全隊攻擊 +22%",
        run: (s) => {
          s.adventure.buff = { atk: 0.22, hp: 0, gold: 0, until: s.cleared + 5, name: "九霄雷威" };
          return { lines: ["獲得「九霄雷威」：接下來 5 關攻擊 +22%"] };
        },
      },
      {
        id: "zeus_cameo", label: "✦ 宙斯：以奧林匹斯神雷鍛造", sub: "宙斯專屬彩蛋：高階法器 ×2＋寶庫靈鑰 ×2＋仙玉 +25",
        needHero: "h_zeus",
        run: (s, rng) => {
          addGear(s, rollGear(s, Math.max(25, s.maxCleared + 15), rng));
          addGear(s, rollGear(s, Math.max(25, s.maxCleared + 15), rng));
          if (s.events) s.events.keys += 2;
          s.premium.jade += 25;
          return { lines: ["神雷貫砧！獲得高階法器 ×2、寶庫靈鑰 +2、仙玉 +25！"] };
        },
      },
    ],
  },
  {
    id: "spirit_market",
    title: "鬼市神秘攤販",
    body: "提著紅燈籠的無面小販壓低嗓音：「客官，這隻無名盲盒只賣一把靈石，裡頭可能是天命符，也可能是寶庫靈鑰哦……」",
    choices: [
      {
        id: "mystery", label: "買下鬼市盲盒", sub: "花 18 分鐘靈石隨機開出大獎（必賺不虧）",
        price: (s) => ({ gold: goldMin(s, 18) }),
        run: (s, rng) => {
          const cost = goldMin(s, 18); s.gold -= cost;
          const roll = rng.next();
          if (roll < 0.35) { s.ticket += 2; return { lines: [`拆開盲盒竟是天命符 +2！（花費靈石 ${fmtNum(cost)}）`] }; }
          if (roll < 0.7) { if (s.events) s.events.keys += 3; s.premium.jade += 20; return { lines: [`拆開盲盒：寶庫靈鑰 +3、仙玉 +20！（花費靈石 ${fmtNum(cost)}）`] }; }
          const w = dewMin(s, 45); s.dew += w; s.ticket += 1;
          return { lines: [`拆開盲盒：仙露 +${fmtNum(w)}、天命符 +1！（花費靈石 ${fmtNum(cost)}）`] };
        },
      },
      {
        id: "trade", label: "討個見面彩頭就走", sub: "免費獲得盛典靈幣 +30、靈石 10 分鐘",
        run: (s) => {
          const g = goldMin(s, 10); s.gold += g;
          if (s.events) s.events.tokens += 30;
          return { lines: [`收下彩頭：靈石 +${fmtNum(g)}、盛典靈幣 +30`] };
        },
      },
    ],
  },
  {
    id: "fox_illusion",
    title: "青丘迷霧幻境",
    body: "山霧化作九道金光岔路，傳來銀鈴般的輕笑：「敢不敢賭一把，走進真門拿雙倍寶藏？」",
    choices: [
      {
        id: "safe_path", label: "循古道穩步前行", sub: "必得寶庫靈鑰 ×1＋18 分鐘靈石",
        run: (s) => {
          const g = goldMin(s, 18); s.gold += g;
          if (s.events) s.events.keys += 1;
          return { lines: [`安然出霧：靈石 +${fmtNum(g)}、寶庫靈鑰 +1`] };
        },
      },
      {
        id: "gamble_gate", label: "直闖流金幻門（55% 大吉）", sub: "勝：寶庫靈鑰 ×3＋天命符 ×1；敗：盛典靈幣 +15",
        run: (s, rng) => {
          if (rng.next() < 0.55) {
            s.ticket += 1;
            if (s.events) s.events.keys += 3;
            return { lines: ["慧眼識真門！寶庫靈鑰 +3、天命符 +1！"] };
          }
          if (s.events) s.events.tokens += 15;
          return { lines: ["誤入迷陣繞了一圈，只撿到盛典靈幣 +15"] };
        },
      },
      {
        id: "daji_cameo", label: "✦ 妲己：區區幻術也敢班門弄斧？", sub: "妲己專屬彩蛋：一眼看破真門！寶庫靈鑰 ×3、天命符 +1、盛典靈幣 +50",
        needHero: "h_daji",
        run: (s) => {
          s.ticket += 1;
          if (s.events) { s.events.keys += 3; s.events.tokens += 50; }
          return { lines: ["妲己掩唇一笑破開迷霧！獲得寶庫靈鑰 +3、天命符 +1、盛典靈幣 +50！"] };
        },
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
