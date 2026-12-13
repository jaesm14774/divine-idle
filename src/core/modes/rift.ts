// 秘境探索 (roguelike run): a branching map of fights, elites, events, shops, and springs, ending in a boss.
// HP carries over between fights (a fallen hero stays down), and every win offers 1 of 3 blessings that modify battle
// rules (burns on skills, shields each wave, ult charge, execute...). Run state persists in the save file.
import { B } from "../balance";
import type { RunBonus } from "../battle";
import type { Mods } from "../formation";
import { Rng } from "../rng";
import type { GameState, RiftKind, RiftNode, RiftRun, StatKey } from "../types";
import { mfail, mok, themedWaves, type Challenge, type MResult } from "./common";
import { TOWER_THEMES } from "./tower";
import { addPassXp } from "../premium";
import { extraBought, perks } from "../vip";
import { heroById } from "../data";
import { incomeMult } from "../formulas";
import { fmtNum } from "../fmt";

const dayOf = (now: number) => Math.floor(now / 86_400_000);

export const RIFT = {
  daily: 2,
  rows: 7,          // ordinary rows; the boss row comes after them
  fightLimit: 50, eliteLimit: 70, bossLimit: 90,
  eliteStrength: 1.3, bossStrength: 1.15,
  stagePerRow: 1.6,
  coinsFight: 12, coinsElite: 25,
  shopPrice: { common: 20, rare: 35, epic: 55 }, healPrice: 25,
} as const;

// ---------------------------------------------------------------- blessings
export type Rarity = "common" | "rare" | "epic" | "curse";
export interface Blessing { id: string; name: string; rarity: Rarity; desc: string; mods?: Mods; bonus?: RunBonus }
export const BLESSINGS: Blessing[] = [
  { id: "b_atk", name: "鋒芒", rarity: "common", desc: "攻擊 +15%", mods: { atk_pct: 0.15 } },
  { id: "b_hp", name: "金剛身", rarity: "common", desc: "生命 +20%（立即生效，含目前血量比例）", mods: { hp_pct: 0.2 } },
  { id: "b_def", name: "鐵壁", rarity: "common", desc: "防禦 +25%", mods: { def_pct: 0.25 } },
  { id: "b_spd", name: "疾風", rarity: "common", desc: "速度 +12%", mods: { spd_pct: 0.12 } },
  { id: "b_crit", name: "洞見", rarity: "common", desc: "暴擊 +10%", mods: { crit: 0.1 } },
  { id: "b_heal", name: "甘霖", rarity: "common", desc: "治療量 +30%", mods: { heal_pct: 0.3 } },
  { id: "b_ls", name: "飲血", rarity: "common", desc: "吸血 +6%", mods: { lifesteal: 0.06 } },
  { id: "b_shield", name: "護體金光", rarity: "common", desc: "每一波開場，全隊獲得 12% 生命的護盾", bonus: { waveShield: 0.12 } },
  { id: "b_cdmg", name: "破軍", rarity: "rare", desc: "暴擊傷害 +40%", mods: { crit_dmg: 0.4 } },
  { id: "b_dmg", name: "天威", rarity: "rare", desc: "傷害 +18%", mods: { dmg_pct: 0.18 } },
  { id: "b_exec", name: "斬妖", rarity: "rare", desc: "對生命低於 30% 的敵人傷害 +40%", bonus: { execute: 0.4 } },
  { id: "b_kill", name: "回春", rarity: "rare", desc: "每擊殺一個敵人，全隊回復 4% 生命", bonus: { killHeal: 0.04 } },
  { id: "b_burn", name: "業火", rarity: "rare", desc: "主動技能命中的敵人灼燒 4 秒（每秒 0.35 倍攻擊）", bonus: { skillBurn: 0.35 } },
  { id: "b_ultg", name: "神速", rarity: "rare", desc: "神通充能速度 ×1.4", bonus: { ultGain: 0.4 } },
  { id: "b_ref", name: "荊棘", rarity: "rare", desc: "反彈 15% 受到的傷害", mods: { reflect: 0.15 } },
  { id: "b_ultp", name: "神通精通", rarity: "epic", desc: "神通威力 +50%，開場神通值 40", bonus: { ultPower: 0.5, ultStart: 40 } },
  { id: "b_back", name: "背水", rarity: "epic", desc: "自身生命低於 50% 時傷害 +45%", bonus: { lowHpDmg: 0.45 } },
  { id: "b_first", name: "先機", rarity: "epic", desc: "每場開場神通全滿", bonus: { ultStart: 100 } },
  { id: "b_titan", name: "不滅金身", rarity: "epic", desc: "生命 +40%、防禦 +30%", mods: { hp_pct: 0.4, def_pct: 0.3 } },
  { id: "b_thunder", name: "雷遁", rarity: "epic", desc: "速度 +25%、暴擊 +12%", mods: { spd_pct: 0.25, crit: 0.12 } },
  { id: "c_blood", name: "血祭（詛咒）", rarity: "curse", desc: "攻擊 +35%，但生命 −20%", mods: { atk_pct: 0.35, hp_pct: -0.2 } },
  { id: "c_glass", name: "玻璃神兵（詛咒）", rarity: "curse", desc: "傷害 +40%，但防禦 −40%", mods: { dmg_pct: 0.4, def_pct: -0.4 } },
];
export const blessingById = new Map(BLESSINGS.map((b) => [b.id, b]));
export const RARITY_NAME: Record<Rarity, string> = { common: "普通", rare: "稀有", epic: "史詩", curse: "詛咒" };

/** sum every picked blessing into one stat bundle and one rule bundle (stacking is additive) */
export function runBuild(run: RiftRun): { mods: Mods; bonus: RunBonus } {
  const mods: Mods = {}; const bonus: RunBonus = {};
  for (const id of run.blessings) {
    const b = blessingById.get(id); if (!b) continue;
    for (const [k, v] of Object.entries(b.mods ?? {})) (mods as Record<string, number>)[k] = ((mods as Record<string, number>)[k] ?? 0) + (v as number);
    for (const [k, v] of Object.entries(b.bonus ?? {})) {
      const key = k as keyof RunBonus;
      // ultGain is a multiplier: the bonuses add up on top of ×1
      bonus[key] = key === "ultStart" ? Math.min(100, (bonus[key] ?? 0) + (v as number)) : (bonus[key] ?? 0) + (v as number);
    }
  }
  if (bonus.ultGain) bonus.ultGain = 1 + bonus.ultGain;
  return { mods, bonus };
}

// ---------------------------------------------------------------- events
export interface RiftEventOption { label: string; desc: string }
export interface RiftEventDef { id: string; title: string; text: string; options: RiftEventOption[] }
export const EVENTS: RiftEventDef[] = [
  { id: "e_shrine", title: "古廟香爐", text: "荒廟裡的香爐還冒著青煙，供桌上留著一張籤筒。", options: [
    { label: "獻上 20 碎晶求籤", desc: "從 3 個稀有以上祝福中選 1" }, { label: "誠心祈福", desc: "全隊回復 25% 生命" }, { label: "離開", desc: "什麼也不做" }] },
  { id: "e_altar", title: "血祭壇", text: "石壇上刻著古老的契約：以血換力。", options: [
    { label: "立約", desc: "全隊失去 20% 生命（最少留 5%），從 3 個史詩祝福中選 1" }, { label: "離開", desc: "什麼也不做" }] },
  { id: "e_dice", title: "命運骰子", text: "一位醉醺醺的散仙把骰子推到你面前。", options: [
    { label: "擲骰", desc: "一半機率獲得 2 個隨機祝福；另一半機率失去 1 個隨機祝福" }, { label: "婉拒", desc: "獲得 10 碎晶" }] },
  { id: "e_fallen", title: "落難神將", text: "路旁倒著一位受傷的神將，身上仙光微弱。", options: [
    { label: "渡他仙氣", desc: "有陣亡的神明：復活一位（40% 生命）；否則全隊回復 15%" }, { label: "取他遺落的碎晶", desc: "獲得 30 碎晶" }] },
  { id: "e_merchant", title: "遊方妖商", text: "長著狐狸耳朵的商人搓著手：「客官，買賣嗎？」", options: [
    { label: "花 30 碎晶買仙丹", desc: "全隊回滿，陣亡者以 30% 生命復活" }, { label: "賣掉最後拿到的祝福", desc: "換 15 碎晶" }, { label: "離開", desc: "什麼也不做" }] },
  { id: "e_fog", title: "迷霧岔路", text: "霧中傳來低吼。直闖會遇上守路的大妖，但牠守著寶物。", options: [
    { label: "直闖", desc: "立刻打一場精英戰，勝利必得史詩祝福三選一" }, { label: "繞路", desc: "安全通過" }] },
  { id: "e_whisper", title: "邪神低語", text: "腦海裡響起溫柔的聲音：「接受我的力量吧……」", options: [
    { label: "接受", desc: "獲得一個詛咒祝福（強力但有代價）與 40 碎晶" }, { label: "拒絕", desc: "全隊回復 10% 生命" }] },
  { id: "e_scroll", title: "天書殘頁", text: "一頁金色殘卷在空中翻飛，字跡忽明忽滅。", options: [
    { label: "參悟神通篇", desc: "獲得「神通精通」" }, { label: "參悟武經篇", desc: "獲得「鋒芒」與「洞見」" }] },
];
export const eventById = new Map(EVENTS.map((e) => [e.id, e]));

// ---------------------------------------------------------------- map
const NODE_W: [RiftKind, number][] = [["fight", 42], ["elite", 14], ["event", 22], ["shop", 10], ["spring", 12]];
export function makeMap(rng: Rng): RiftNode[][] {
  const rows: RiftNode[][] = [];
  for (let r = 0; r < RIFT.rows; r++) {
    const row: RiftNode[] = [];
    for (let c = 0; c < 3; c++) {
      let kind: RiftKind;
      if (r === 0) kind = "fight";
      else if (r === RIFT.rows - 1) kind = c === 1 ? "spring" : rng.weighted(["fight", "shop", "event"] as RiftKind[], [2, 1, 1]); // rest before the boss
      else kind = rng.weighted(NODE_W.map((x) => x[0]), NODE_W.map((x) => x[1]));
      row.push({ kind });
    }
    // every ordinary row keeps at least one fight, so a safe-ish path always exists, and row 3 holds an elite
    if (r === 3 && !row.some((n) => n.kind === "elite")) row[rng.int(0, 2)] = { kind: "elite" };
    if (r > 0 && r < RIFT.rows - 1 && !row.some((n) => n.kind === "fight")) { const c = row.findIndex((n) => n.kind !== "elite"); row[c] = { kind: "fight" }; }
    rows.push(row);
  }
  rows.push([{ kind: "boss" }]);
  return rows;
}

/** columns the team may step to next */
export function moves(run: RiftRun): number[] {
  const next = run.row + 1;
  if (next >= run.rows.length) return [];
  if (next === run.rows.length - 1) return [0]; // the boss row has one node
  if (run.row < 0) return [0, 1, 2];
  return [run.col - 1, run.col, run.col + 1].filter((c) => c >= 0 && c <= 2);
}

// ---------------------------------------------------------------- entries
export const runsLeft = (s: GameState, now: number) =>
  Math.max(0, RIFT.daily + perks(s).rift + extraBought(s, "rift", now) - (s.rift.day === dayOf(now) ? s.rift.used : 0));
export const riftStageEq = (s: GameState) => Math.max(8, Math.round(Math.max(1, s.maxCleared) * 0.85));

export function rollRift(s: GameState, now: number): void {
  const today = dayOf(now);
  if (today > s.rift.day) { s.rift.day = today; s.rift.used = 0; }
}

export function startRun(s: GameState, now: number, rng: Rng): MResult<RiftRun> {
  rollRift(s, now);
  if (s.rift.run) return mfail("已有進行中的秘境");
  if (runsLeft(s, now) <= 0) return mfail("今日秘境次數已用完");
  const team = s.team.filter((x): x is string => !!x);
  if (!team.length) return mfail("隊伍沒有神明");
  s.rift.used++;
  const seed = Math.floor(rng.next() * 2 ** 31);
  const mr = new Rng(seed);
  const hp: Record<string, number> = {};
  for (const id of team) hp[id] = 1;
  const run: RiftRun = { seed, team: [...s.team], stageEq: riftStageEq(s), rows: makeMap(mr), row: -1, col: 1, hp, blessings: [], coins: 0, pending: null, cleared: 0 };
  s.rift.run = run;
  return mok(run);
}

const alive = (run: RiftRun) => Object.values(run.hp).some((v) => v > 0);
function heal(run: RiftRun, frac: number, revive = 0): void {
  for (const id of Object.keys(run.hp)) {
    const v = run.hp[id] as number;
    run.hp[id] = v > 0 ? Math.min(1, v + frac) : revive > 0 ? revive : 0;
  }
}
/** a seeded RNG per decision, so a reload replays the same rolls */
const rngAt = (run: RiftRun, salt: number) => new Rng((run.seed ^ Math.imul(run.row + 2, 7919) ^ Math.imul(salt, 104729) ^ run.blessings.length * 31) >>> 0);

function offer(run: RiftRun, pool: Rarity[], salt: number, n = 3): string[] {
  const r = rngAt(run, salt);
  const cands = BLESSINGS.filter((b) => pool.includes(b.rarity));
  const out: string[] = [];
  while (out.length < n && out.length < cands.length) { const b = r.pick(cands); if (!out.includes(b.id)) out.push(b.id); }
  return out;
}
const fightPool = (node: "fight" | "elite" | "boss", r: Rng): Rarity[] =>
  node === "elite" ? (r.next() < 0.35 ? ["epic"] : ["rare", "epic"]) : r.next() < 0.25 ? ["rare"] : ["common", "rare"];

/** step onto a node: fights become a pending fight, everything else opens its choice */
export function enter(s: GameState, col: number): MResult<RiftKind> {
  const run = s.rift.run;
  if (!run) return mfail("沒有進行中的秘境");
  if (run.pending) return mfail("先處理眼前的事");
  if (!moves(run).includes(col)) return mfail("走不到那裡");
  run.row++; run.col = col;
  const node = run.rows[run.row]![col]!;
  switch (node.kind) {
    case "fight": case "elite": case "boss": run.pending = { kind: "fight", node: node.kind }; break;
    case "event": { const r = rngAt(run, 11); run.pending = { kind: "event", id: r.pick(EVENTS).id }; break; }
    case "shop": {
      const r = rngAt(run, 13);
      const items = [offer(run, ["common"], 21, 1)[0], offer(run, ["rare"], 22, 1)[0], offer(run, [r.next() < 0.5 ? "epic" : "rare"], 23, 1)[0]]
        .filter((x): x is string => !!x).map((id) => ({ id, price: RIFT.shopPrice[blessingById.get(id)!.rarity as "common" | "rare" | "epic"], sold: false }));
      run.pending = { kind: "shop", items, healSold: false };
      break;
    }
    case "spring": run.pending = { kind: "spring" }; break;
  }
  return mok(node.kind);
}

/** build the battle for the pending fight. It marks the fight as started: a reload during it counts as a loss (see settleInterrupted) */
export function prepareFight(s: GameState): MResult<Challenge> {
  const run = s.rift.run;
  if (!run || run.pending?.kind !== "fight") return mfail("沒有待戰的敵人");
  const pend = run.pending;
  if (pend.started) return mfail("這場戰鬥已經開始");
  pend.started = true;
  const node = pend.node;
  const eq = run.stageEq + run.row * RIFT.stagePerRow;
  const r = rngAt(run, 31);
  const theme = r.pick(TOWER_THEMES);
  const strength = node === "elite" ? RIFT.eliteStrength : node === "boss" ? RIFT.bossStrength : 1;
  let waves = themedWaves(eq, strength, node === "boss", theme);
  if (node === "fight") waves = waves.slice(0, 2);
  const build = runBuild(run);
  const label = node === "boss" ? "秘境之主" : node === "elite" ? `秘境・精英（${theme.name}）` : `秘境・第 ${run.row + 1} 層（${theme.name}）`;
  const setup = {
    waves, limit: node === "boss" ? RIFT.bossLimit : node === "elite" ? RIFT.eliteLimit : RIFT.fightLimit,
    bgId: "tower", label, bossPhases: node === "boss",
    team: run.team, allyHp: { ...run.hp }, allyMods: build.mods, bonus: build.bonus,
  };
  return mok({
    setup, title: label,
    onEnd: (won, battle) => {
      // HP carries over: read every hero that fought back from the battle
      if (battle) for (const a of battle.allies) run.hp[a.defId] = won ? (a.alive ? Math.max(0.01, a.hp / a.maxHp) : 0) : 0;
      if (!won || !alive(run)) return finish(s, false, `${label} 失敗`);
      run.cleared++;
      addPassXp(s, 15);
      if (node === "boss") return finish(s, true, "擊敗秘境之主！");
      const coins = node === "elite" ? RIFT.coinsElite : RIFT.coinsFight;
      run.coins += coins;
      const pool = pend.reward === "epic" ? (["epic"] as Rarity[]) : fightPool(node, rngAt(run, 41));
      run.pending = { kind: "bless", options: offer(run, pool, 43), from: node === "elite" ? "elite" : "fight" };
      return { won, title: `${label} 勝利`, lines: [`秘境碎晶 +${coins}`, "選擇一個祝福繼續前進"] };
    },
  });
}

export function pickBlessing(s: GameState, id: string | null): MResult<string> {
  const run = s.rift.run;
  if (!run || run.pending?.kind !== "bless") return mfail("沒有可選的祝福");
  if (id == null) { run.coins += 10; run.pending = null; return mok("略過，碎晶 +10"); }
  if (!run.pending.options.includes(id)) return mfail("不在選項中");
  run.blessings.push(id);
  run.pending = null;
  return mok(`獲得祝福「${blessingById.get(id)!.name}」`);
}

export function chooseEvent(s: GameState, option: number): MResult<string> {
  const run = s.rift.run;
  if (!run || run.pending?.kind !== "event") return mfail("沒有事件");
  const ev = eventById.get(run.pending.id)!;
  if (!Number.isInteger(option) || option < 0 || option >= ev.options.length) return mfail("沒有這個選項");
  const r = rngAt(run, 51);
  const done = (msg: string) => { if (run.pending?.kind === "event") run.pending = null; return mok(msg); };
  switch (ev.id) {
    case "e_shrine":
      if (option === 0) { if (run.coins < 20) return mfail("碎晶不足"); run.coins -= 20; run.pending = { kind: "bless", options: offer(run, ["rare", "epic"], 52), from: "event" }; return mok("籤筒搖出三道金光"); }
      if (option === 1) { heal(run, 0.25); return done("全隊回復 25% 生命"); }
      return done("你離開了古廟");
    case "e_altar":
      if (option === 0) { for (const k of Object.keys(run.hp)) if ((run.hp[k] as number) > 0) run.hp[k] = Math.max(0.05, (run.hp[k] as number) - 0.2); run.pending = { kind: "bless", options: offer(run, ["epic"], 53), from: "event" }; return mok("血契已成"); }
      return done("你沒有碰那座祭壇");
    case "e_dice":
      if (option === 0) {
        if (r.next() < 0.5) { const a = offer(run, ["common", "rare", "epic"], 54, 2); run.blessings.push(...a); return done(`骰出大吉！獲得 ${a.map((x) => blessingById.get(x)!.name).join("、")}`); }
        if (!run.blessings.length) return done("骰出凶，但你身上沒有祝福可失去");
        const lost = run.blessings.splice(r.int(0, run.blessings.length - 1), 1)[0]!;
        return done(`骰出凶……失去「${blessingById.get(lost)!.name}」`);
      }
      run.coins += 10; return done("碎晶 +10");
    case "e_fallen":
      if (option === 0) {
        const dead = Object.keys(run.hp).filter((k) => run.hp[k] === 0);
        if (dead.length) { const id = dead[0]!; run.hp[id] = 0.4; return done(`${heroById.get(id)?.name ?? id} 重返戰場`); }
        heal(run, 0.15); return done("全隊回復 15% 生命");
      }
      run.coins += 30; return done("碎晶 +30");
    case "e_merchant":
      if (option === 0) { if (run.coins < 30) return mfail("碎晶不足"); run.coins -= 30; heal(run, 1, 0.3); return done("全隊回滿"); }
      if (option === 1) { if (!run.blessings.length) return mfail("沒有祝福可賣"); const b = run.blessings.pop()!; run.coins += 15; return done(`賣掉「${blessingById.get(b)!.name}」，碎晶 +15`); }
      return done("妖商聳聳肩");
    case "e_fog":
      if (option === 0) { run.pending = { kind: "fight", node: "elite", reward: "epic" }; return mok("大妖從霧中現身！"); }
      return done("你繞過了迷霧");
    case "e_whisper":
      if (option === 0) { const c = r.pick(BLESSINGS.filter((b) => b.rarity === "curse")); run.blessings.push(c.id); run.coins += 40; return done(`獲得「${c.name}」，碎晶 +40`); }
      heal(run, 0.1); return done("你守住心神，全隊回復 10%");
    case "e_scroll":
      if (option === 0) { run.blessings.push("b_ultp"); return done("獲得「神通精通」"); }
      run.blessings.push("b_atk", "b_crit"); return done("獲得「鋒芒」「洞見」");
  }
  return done("");
}

export function shopBuy(s: GameState, idx: number | "heal"): MResult<string> {
  const run = s.rift.run;
  if (!run || run.pending?.kind !== "shop") return mfail("不在商店");
  const p = run.pending;
  if (idx === "heal") {
    if (p.healSold) return mfail("已售完");
    if (run.coins < RIFT.healPrice) return mfail("碎晶不足");
    run.coins -= RIFT.healPrice; p.healSold = true; heal(run, 0.35, 0.25);
    return mok("全隊回復 35%，陣亡者以 25% 生命復活");
  }
  const it = p.items[idx];
  if (!it || it.sold) return mfail("已售完");
  if (run.coins < it.price) return mfail("碎晶不足");
  run.coins -= it.price; it.sold = true; run.blessings.push(it.id);
  return mok(`獲得祝福「${blessingById.get(it.id)!.name}」`);
}
export function leave(s: GameState): MResult<null> {
  const run = s.rift.run;
  if (!run || (run.pending?.kind !== "shop" && run.pending?.kind !== "spring")) return mfail("這裡不能直接離開");
  run.pending = null;
  return mok(null);
}

/** 靈泉: heal (and revive), or meditate for a free blessing choice */
export function spring(s: GameState, choice: "heal" | "bless"): MResult<string> {
  const run = s.rift.run;
  if (!run || run.pending?.kind !== "spring") return mfail("不在靈泉");
  if (choice === "heal") { heal(run, 0.4, 0.3); run.pending = null; return mok("全隊回復 40%，陣亡者以 30% 生命復活"); }
  run.pending = { kind: "bless", options: offer(run, ["common", "rare"], 61), from: "event" };
  return mok("泉水映出三道光");
}

// ---------------------------------------------------------------- end of run
export function runReward(s: GameState, cleared: number, won: boolean): { dew: number; gold: number; ticket: number; jade: number } {
  const eq = s.rift.run?.stageEq ?? riftStageEq(s);
  const m = incomeMult(s);
  return {
    dew: Math.floor((8 + eq * 0.6) * cleared * (won ? 1.5 : 1) * m.dew),
    gold: Math.floor(B.goldPerKill(eq) * 20 * cleared * m.gold),
    ticket: Math.floor(cleared / 3) + (won ? 3 : 0),
    jade: cleared * 5 + (won ? 60 : 0),
  };
}

function finish(s: GameState, won: boolean, title: string) {
  const run = s.rift.run!;
  const r = runReward(s, run.cleared, won);
  s.dew += r.dew; s.gold += r.gold; s.ticket += r.ticket; s.premium.jade += r.jade;
  s.rift.best = Math.max(s.rift.best, run.cleared + (won ? 1 : 0));
  if (won) s.rift.wins++;
  s.rift.run = null;
  const lines = [`通過 ${run.cleared} 個戰鬥節點，祝福 ${run.blessings.length} 個`, `仙露 +${fmtNum(r.dew)}`, `靈石 +${fmtNum(r.gold)}`];
  if (r.ticket) lines.push(`天命符 +${r.ticket}`);
  if (r.jade) lines.push(`仙玉 +${r.jade}`);
  return { won, title, lines };
}

/** a fight that had started when the page closed (the battle itself is not saved) is settled as a loss, so a reload is never a free retry */
export function settleInterrupted(s: GameState): { title: string; lines: string[] } | null {
  const run = s.rift.run;
  if (!run || run.pending?.kind !== "fight" || !run.pending.started) return null;
  return finish(s, false, "秘境戰鬥中斷，視為落敗");
}

/** give up the run: rewards for what was cleared */
export function abandonRun(s: GameState): MResult<{ title: string; lines: string[] }> {
  if (!s.rift.run) return mfail("沒有進行中的秘境");
  const r = finish(s, false, "結束秘境");
  return mok({ title: r.title, lines: r.lines });
}

// ---------------------------------------------------------------- save hygiene
export function normalizeRift(raw: unknown, now: number, heroes: GameState["heroes"]): GameState["rift"] {
  const today = dayOf(now);
  const d = { day: today, used: 0, extra: 0, best: 0, wins: 0, run: null };
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const n = (x: unknown, lo: number, hi: number, def: number) => { const v = typeof x === "number" && Number.isFinite(x) ? Math.floor(x) : def; return Math.min(hi, Math.max(lo, v)); };
  const out: GameState["rift"] = { day: n(r.day, 0, today, today), used: n(r.used, 0, 20, 0), extra: 0, best: n(r.best, 0, 100, 0), wins: n(r.wins, 0, 1e6, 0), run: null };
  const run = r.run as RiftRun | null;
  // a run that does not look exactly right is dropped (the entry stays spent); it cannot be turned into extra rewards
  try {
    if (run && typeof run === "object" && Array.isArray(run.rows) && run.rows.length === RIFT.rows + 1 && Array.isArray(run.team) && run.hp && typeof run.hp === "object") {
      const kinds = new Set(["fight", "elite", "event", "shop", "spring", "boss"]);
      const rowsOk = run.rows.every((row, i) => Array.isArray(row) && row.length === (i === RIFT.rows ? 1 : 3) && row.every((x) => x && kinds.has((x as RiftNode).kind)));
      const seen = new Set<string>();
      const team = run.team.slice(0, 5).map((x) => (typeof x === "string" && heroes[x] && !seen.has(x) ? (seen.add(x), x) : null));
      // the boss may only stand in the last row, and the last row holds nothing else
      const placeOk = run.rows.every((row, i) => row.every((x) => ((x as RiftNode).kind === "boss") === (i === RIFT.rows)));
      const hp: Record<string, number> = {};
      for (const id of team) if (id) hp[id] = Math.min(1, Math.max(0, Number((run.hp as Record<string, unknown>)[id]) || 0));
      if (rowsOk && placeOk && team.some(Boolean)) {
        out.run = {
          seed: n(run.seed, 0, 2 ** 31, 1), team, stageEq: n(run.stageEq, 1, 1e6, 8), rows: run.rows,
          row: n(run.row, -1, RIFT.rows, -1), col: n(run.col, 0, 2, 1), hp,
          blessings: Array.isArray(run.blessings) ? run.blessings.filter((x) => typeof x === "string" && blessingById.has(x)).slice(0, 40) : [],
          coins: n(run.coins, 0, 1e5, 0), pending: validPending(run.pending), cleared: n(run.cleared, 0, RIFT.rows + 1, 0),
        };
      }
    }
  } catch { out.run = null; }
  return out;
}
function validPending(p: unknown): RiftRun["pending"] {
  if (!p || typeof p !== "object") return null;
  const x = p as Record<string, unknown>;
  switch (x.kind) {
    case "fight": return ["fight", "elite", "boss"].includes(x.node as string) ? { kind: "fight", node: x.node as "fight", ...(x.reward === "epic" ? { reward: "epic" as const } : {}), ...(x.started === true ? { started: true } : {}) } : null;
    case "bless": { const o = Array.isArray(x.options) ? x.options.filter((i) => typeof i === "string" && blessingById.has(i)).slice(0, 3) : []; return o.length ? { kind: "bless", options: o as string[], from: "event" } : null; }
    case "event": return typeof x.id === "string" && eventById.has(x.id) ? { kind: "event", id: x.id } : null;
    case "shop": {
      const items = Array.isArray(x.items) ? (x.items as Record<string, unknown>[]).filter((i) => i && typeof i.id === "string" && blessingById.has(i.id)).slice(0, 3)
        .map((i) => ({ id: i.id as string, price: RIFT.shopPrice[(blessingById.get(i.id as string)!.rarity === "curse" ? "rare" : blessingById.get(i.id as string)!.rarity) as "common"], sold: i.sold === true })) : [];
      return { kind: "shop", items, healSold: x.healSold === true };
    }
    case "spring": return { kind: "spring" };
  }
  return null;
}
export type { StatKey };
