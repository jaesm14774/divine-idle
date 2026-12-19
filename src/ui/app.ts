import { shortName } from "./names";
import { B } from "../core/balance";
import { BLESS_BONUS, blessedFaction, blessedOn } from "../core/blessing";
import { SHOP, buy, buyAll, extraPrice, itemDew, itemPrice, leftToday, shopUnlocked } from "../core/modes/shop";
import { CODEX_BONUS_PER, GOALS, claimAllGoals, claimGoal, codexBonus, goalProgress, hasReadyGoal, isClaimed, readyGoals, rewardLine, type Goal } from "../core/codex";
import type { Battle, BEvent } from "../core/battle";
import { ArenaView } from "./arena-view";
import type { PanelState } from "./challenge-panel";
import type { EventPanelState } from "./event-panel";
import type { MallState } from "./mall-panel";
import type { StratState } from "./strategy-panel";
import { JADE_ICON, eventDot, hasClaimable, mallDot, stratDot, stratSig, stratTick } from "./panel-badges";
import { AWAKEN_DESC, BASE_STANCE, GEAR_SET_TRAITS, activeStanceIndex, awakeningTier, heroArchetype, heroBuildOf, teamArchetypes } from "../core/talents";
import { buildGachaModalHtml, wireGachaModal } from "./gacha-reveal";
import { NEIGHBORS } from "../core/modes/domain";
import { OFFERS, checkOffers, perks } from "../core/premium";
import {
  CHAPTERS, CURRENCIES, GEAR, HEROES, MOUNTS, PETS, TALENTS, bossOf, chapterOf, enemyById, heroById,
  mountById, petById, setById, skillById, STAGES_PER_CHAPTER,
} from "../core/data";
import {
  autoEquip, buyTalent, canPrestige, incenseUnlocked, offerIncense, challengeNext, claimQuick, equipGear, levelCap, levelUpHero,
  levelUpMount, levelUpPet, mergeGear, pendingDao, daoNextStage, prestige, rebirthBoost, rebirthWorth, wallRetryLeft, pullChances, quickClaimsLeft, quickUnlocked, rankUpHero,
  quickMax, quickHours, refineCost, refineShards, reforgeGearCost, reforgeGearSet, resetHero, resetHeroPreview, setActivePet, setHeroStance, setTactic, setTeamSlot, swapTeamSlots, setFormation, smeltGear, starUpHero, summon, unequipSlot, upgradeGear, smeltGold,
  type IdleReward, type PullResult,
  teamGear, incenseDue,
} from "../core/game";
import { gearMainValue, heroStats, idleRatePerHour, offlineCapHours, petAura, teamPower, mountBonus, daoPower } from "../core/formulas";
import type { Session } from "../core/session";
import { FOCUS_POLICIES, type Faction, type FocusPolicy, type GearItem, type Slot } from "../core/types";
import { synergies } from "../core/strategy";
import { BOSS_PHASES, kitOf } from "../core/boss";
import { puzzleOf, stageTraits, stageMoves } from "../core/encounters";
import { RULES, answerers, benchAnswerers, ruleMonsters, ruleOf } from "../core/proto";
import { TOOL_NAME, growthAdvice, stageCounters, stageFactionLines } from "../core/advisor";
import { arrangeBest, autoPlanDue, planIsPlayers, runAutoPlan, applyBestGods, benchPlan, catchUpFields, catchUpSeat, fightsBetter, applyBestTeam, applyPlan, bestPlan, planChanges, previewBestTeam } from "../core/autoteam";
import type { PlanAdvice } from "../core/autoteam";
import { dailyAgenda } from "../core/agenda";
import { weeklyReady } from "../core/modes/weekly";
import { TAB_UNLOCK, lockReason, nextUnlock, subUnlocked, tabUnlocked } from "../core/unlocks";
import { domainUnlocked } from "../core/modes/domain";
import { warUnlocked } from "../core/modes/war";
import { FORMATIONS, describeMods, formationOf, isUnlocked, roleFit, seatLanes, seatMods } from "../core/formation";
import {
  GROW_POLICY_NAME, buyTalents, dewReserve, trainBench, offerIncenseAll, refineTeam, catchUpHero, catchUpReach, growHero, growHeroes, growMounts, growPets, mergeAll, oneClickDaily, oneClickGrow, quickAll,
  smeltBulk, smeltPreview, summonAll, upgradeGearMax, upgradeWornGear, type BulkReport, type GrowPolicy,
} from "../core/bulk";
import { advById, adventureBuff, choiceBlocked, resolveAdventure } from "../core/modes/adventure";
import { art } from "./art";

type Panels = typeof import("./panels");
let panelsMod: Panels | null = null;
let panelsReq: Promise<Panels> | null = null;
/** the 副本 / 謀略 / 仙玉閣 panels arrive in their own chunk: fetched when the game is idle after start, or on first open */
const loadPanels = (): Promise<Panels> => (panelsReq ??= import("./panels").then((m) => (panelsMod = m)));
const PANEL_WAIT = `<div class="card"><div class="meta">載入中…</div></div>`;

const FACTION_NAME: Record<Faction, string> = { tian: "天界", fan: "梵境", xuan: "玄門", you: "幽冥", yao: "妖魔" };
const FACTION_COLOR: Record<Faction, string> = { tian: "#f2c75c", fan: "#e8a04a", xuan: "#5fb8e8", you: "#a46be0", yao: "#9aa0a6" };
const ROLE_NAME = { guard: "守護", striker: "斬伐", support: "輔佑", controller: "封鎮" } as const;
/** round 11: what every 輔佑 god does beyond its own skills (B.supportOpen, B.overhealWard*) */
const SUPPORT_NOTE = `<br><small class="meta">輔佑：開戰後隊友一受傷、中毒、被減益或暈眩就立刻施放；治療溢出的部分化為慈光護盾（最多生命 ${Math.round(B.overhealWardCap * 100)}%，${B.overhealWardDur} 秒）。</small>`;
const STAT_NAME: Record<string, string> = {
  atk_pct: "攻擊", def_pct: "防禦", hp_pct: "生命", spd_pct: "速度", crit: "暴擊", crit_dmg: "暴傷",
  dmg_pct: "增傷", heal_pct: "治療", lifesteal: "吸血", reflect: "反彈",
};
/** a press of 一鍵養成 that adds this much 戰力 glows and lights the 征戰 tab */
const GROW_HINT = 0.15;

const TABS = [
  ["battle", "征戰"],
  ["roster", "仙班"],
  ["trial", "歷練"],
  ["summon", "祈願"],
  ["archive", "典藏"],
] as const;
type NavTab = (typeof TABS)[number][0];
type Tab = NavTab | "form" | "heroes" | "mode" | "strat" | "gear" | "pets" | "codex" | "prestige" | "mall" | "event";
type RosterSub = "heroes" | "form" | "gear" | "pets";
type TrialSub = "mode" | "strat";
type SummonSub = "gacha" | "shop" | "mall";
type ArchiveSub = "codex" | "prestige";

/** Refined Oriental-myth vector icons (24x24, stroke = currentColor) */
const ICON: Record<NavTab, string> = {
  battle: `<path d="M5 19 19 5M14 5h5v5M5 5l14 14M5 14v5h5"/>`,
  roster: `<circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-4 3.6-6 7-6s6.2 2 7 6"/><path d="M8.5 4.2 12 2l3.5 2.2"/>`,
  trial: `<path d="M6 21V9l6-6 6 6v12M3 21h18M9 21v-6h6v6M12 9v2"/>`,
  summon: `<path d="M12 2.5 14.3 9l6.7.5-5.2 4.2 1.7 6.5L12 16.6 6.5 20.2l1.7-6.5L3 9.5 9.7 9z"/>`,
  archive: `<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/><path d="M10 8h5M10 11h3"/>`,
};

const fmt = (n: number): string => {
  if (n >= 1e12) return (n / 1e12).toFixed(2) + "T";
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e4) return (n / 1e3).toFixed(1) + "K";
  return String(Math.floor(n));
};
const fmtTime = (s: number) => (s >= 3600 ? `${(s / 3600).toFixed(1)} 小時` : `${Math.round(s / 60)} 分鐘`);

/** <img> with a coloured placeholder when the generated file is missing */
function pic(cat: string, id: string, label: string, color = "#888", cls = ""): string {
  const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<img class="${esc(cls)}" src="${esc(art(cat, id))}" alt="${esc(label)}" loading="lazy" data-ph="${esc(label.slice(0, 1))}" data-c="${esc(color)}">`;
}

const el = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class App {
  private tab: NavTab = "battle";
  private rosterSub: RosterSub = "heroes";
  private trialSub: TrialSub = "mode";
  private summonSub: SummonSub = "gacha";
  private archiveSub: ArchiveSub = "codex";
  private growPolicy: GrowPolicy = "team";
  /** 戰力 a press of 一鍵養成 would add right now (fraction), re-measured on a copy every few seconds */
  private growGain = 0;
  private growGainAt = -1e9;
  private growGainTag(): string { return this.growGain >= 0.01 ? ` <small class="gg">+${Math.round(this.growGain * 100)}%</small>` : ""; }
  private speed = 1;
  private selGear: number | null = null;
  private gearFilter: Slot | "all" = "all";
  private expandedHero: string | null = null;
  private log: string[] = [];
  private root: HTMLElement;
  private view!: ArenaView;
  private wasHidden = false;
  private ps: PanelState = { sub: "rift", dgSel: {}, towerSel: 0 };
  private evPs: EventPanelState = { sub: "newcomer" };
  private eventOpen = false;
  private manualCastUsed = false;
  private ms: MallState = { sub: "top" };
  private st: StratState = { sub: "domain", pick: [], seat: null };
  private stratSigV = "";
  private seenInc = 0;
  private lastHud = 0;
  private lastSave = 0;

  constructor(private se: Session, mount: HTMLElement, private clock: () => number) {
    this.root = mount;
    this.buildShell();
    this.se.ev.onBattleEvents = (ev, b) => this.onEvents(ev, b);
    this.se.ev.onChallengeEnd = (r) => { this.challengeResult(r); this.afterAct(); };
    this.se.ev.onOmen = (o) => { try { this.view.showOmens(o.map((x) => x.kind), (i) => this.catchOmen(i)); } catch (e) { console.error(e); } };
    this.se.ev.onKillCoin = (uid, gold) => { try { this.view.coin(uid, gold); } catch (e) { console.error(e); } }; // presentation must never stop the sim
    this.se.ev.onStageEnd = (won, stage, reward) => {
      if (won && reward) {
        const bits = [reward.path ? `第 ${stage} 關憑前世之路通過` : `第 ${stage} 關通關`];
        if (reward.dew) bits.push(`仙露 +${reward.dew}`);
        if (reward.ticket) bits.push(`天命符 +${reward.ticket}`);
        for (const u of reward.unlocked) bits.push(`解鎖「${u}」`);
        // warn only before a boss the team has never beaten, and only every 30 stages or so in the log otherwise (seventh playtest: a toast every 10 stages was noise)
        if ((stage + 1) % 10 === 0 && this.se.state.autoPush && stage + 1 > this.se.state.maxCleared) {
          if ((stage + 1) % 30 === 0) this.toast(`⚠ 下一關是第 ${stage + 1} 關 Boss：先看「征戰」頁裡的 Boss 情報`);
          else bits.push(`下一關是 Boss`);
        }
        this.pushLog(bits.join("　"));
        if (reward.first && stage % 10 === 0) {
          const ch = chapterOf(stage), boss = enemyById.get(bossOf(stage))?.name ?? "魔王", end = stage % STAGES_PER_CHAPTER === 0;
          try { this.view.triumph(end ? `${ch.name}・平定` : `擊敗 ${boss}`, end ? `第 ${stage} 關 ${boss} 伏誅，下一章開啟` : `第 ${stage} 關 首次通過`, end); } catch (e) { console.error(e); }
          this.se.hold(end ? 3 : 2.4); // the next fight waits under the seal (round 17: it played over enemies walking in)
        }
        if (reward.unlocked.some((u) => u.startsWith("陣法・"))) this.toast(`解鎖：${reward.unlocked.join("、")}。到「仙班」的佈陣換陣法，或在卡關時按「模擬找打法」試試看`, 4200);
        else if (reward.unlocked.length) this.toast(`解鎖：${reward.unlocked.join("、")}`);
      } else if (!won) {
        if (this.undo && this.undo.stage === stage) this.undo.lost++;
        // 自動找打法: half a second of fights, after this frame. It logs what it did: the log said 「退回刷上一關」 and then the game
        // retried the wall at once with the new plan (live playtest, round 21)
        if (stage === this.se.state.cleared + 1 && autoPlanDue(this.se.state)) { this.pushLog(`第 ${stage} 關失敗，自動找打法中…`); setTimeout(() => this.autoPlan(stage), 30); }
        else {
          this.pushLog(`第 ${stage} 關失敗，退回刷上一關。強化隊伍後可再「挑戰」`);
          const manualNote = this.manualCastUsed ? "（手動施法已切回自動以免掛機卡住）" : "";
          this.toast(`第 ${stage} 關挑戰失利，已退回刷靈石；展開戰報可看敗因與對策${manualNote}`, 3400);
        }
      }
      if (won && this.manualCastUsed) this.toast("本場手動施法已結束，自動切回自動施法方便推關", 2200);
      this.manualCastUsed = false;
      // never rebuild the panel the player is working in (it would eat clicks and reset scroll): only the live 戰況 view refreshes
      if (this.tab === "battle" && !this.eventOpen) this.renderPanel();
      this.hudBattleBar(); // 手動施法 switched back to auto at the end of the fight
    };
    this.se.ev.onKillReward = (_g, gear) => {
      if (gear && this.se.state.gear.some((g) => g.uid === gear.uid)) this.pushLog(`獲得法器：${this.gearName(gear)}`);
      else if (gear) this.pushLog("法器背包已滿，已自動分解較弱的法器");
    };
    document.addEventListener("click", (e) => this.onClick(e));
    this.bindDrag();
    document.addEventListener("error", (e) => this.onImgError(e), true);
    document.addEventListener("visibilitychange", () => this.onVisibility());
    if (this.se.loadNotice) this.toast(this.se.loadNotice);
    if (this.se.offlineReward) this.showOffline(this.se.offlineReward, "離線歸來");
    this.renderPanel(); this.hud();
    // fetch the panels once the battle is running, so opening a tab later rarely waits
    setTimeout(() => { loadPanels().catch(() => { panelsReq = null; }); }, 1500);
  }

  // ---------------------------------------------------------------- shell
  /** the stage (battlefield) is always on screen; only the dock beside / below it changes with the tab, and only the player changes the tab */
  private buildShell(): void {
    this.root.innerHTML = `
      <header class="top"><div class="brand"><i></i>諸天小神放置錄</div><div class="power" id="power"></div><div class="cur" id="cur"></div><button class="festbtn" id="festbtn" data-act="tab" data-id="event" title="諸天盛典：封神之路自選SSR、天宮寶庫翻牌、天命星宿連線、盛典兌換">🎉 盛典</button><button class="mallbtn" id="mallbtn" data-act="tab" data-id="mall" title="商城：儲值（本機模擬）、月卡、天命令、限定祈願">${JADE_ICON}<span>仙玉</span><b id="jadev">0</b><span>・商城</span></button><button class="focusbtn" id="focusbtn" data-act="focus" title="隱藏右側面板，戰場放到最大">⛶ 沉浸</button></header>
      <section class="stage" id="stage"><div class="arena" id="arena"></div></section>
      <aside class="dock"><nav class="tabs">${TABS.map(([k, n]) => `<button data-act="tab" data-id="${k}"><svg viewBox="0 0 24 24">${ICON[k]}</svg>${n}</button>`).join("")}</nav>
        <div class="dock-body" id="main"><div id="panel"></div></div></aside>`;
    this.view = new ArenaView(el("#arena"), { onCast: (uid) => { this.se.battle.castNow(uid); }, onFocus: (uid) => { this.se.battle.setFocus(uid); }, onUlt: (q) => this.se.battle.castUlt(q) });
    // a full 神通 gauge waits for the player's timed tap (it still fires by itself after a few seconds)
    this.se.autoUlt = false; this.se.battle.autoUlt = false;
    this.setTab("battle");
    let on = false; try { on = localStorage.getItem("divine_idle_focus") === "1"; } catch { /* storage may be blocked */ }
    this.setFocus(on);
  }

  /** 沉浸模式: hide the dock so the battlefield fills the window (a per-viewer preference, kept in localStorage only) */
  private setFocus(on: boolean): void {
    this.root.dataset.focus = on ? "1" : "0";
    this.ctlHtml = ""; try { this.hudBattleBar(); } catch { /* first call happens before the HUD exists */ }
    const b = this.root.querySelector("#focusbtn"); if (b) b.textContent = on ? "☰ 面板" : "⛶ 沉浸";
    try { localStorage.setItem("divine_idle_focus", on ? "1" : "0"); } catch { /* ignore */ }
  }

  private setTab(t: Tab): void {
    if (t === "event") {
      this.eventOpen = true;
      this.fmSel = null;
      this.root.dataset.tab = "event";
      this.root.querySelectorAll(".tabs button").forEach((b) => b.classList.remove("on"));
      this.root.querySelector("#mallbtn")?.classList.remove("on");
      this.root.querySelector("#festbtn")?.classList.add("on");
      el("#main").scrollTop = 0;
      this.renderPanel();
      return;
    }
    this.eventOpen = false;
    this.root.querySelector("#festbtn")?.classList.remove("on");
    // 漸進解鎖: a closed pillar says when it opens instead of switching
    const pillar: NavTab = t === "heroes" || t === "form" || t === "gear" || t === "pets" ? "roster"
      : t === "mode" || t === "strat" ? "trial" : t === "mall" ? "summon" : t === "codex" || t === "prestige" ? "archive" : t as NavTab;
    if (!tabUnlocked(this.se.state, pillar)) { this.toast(`🔒 ${lockReason(pillar)}`, 2600); return; }
    this.root.querySelector(`.tabs button[data-id="${pillar}"]`)?.classList.remove("fresh");
    // Route legacy/direct tab ids into the clean 5-pillar navigation cleanly
    if (t === "heroes" || t === "form" || t === "gear" || t === "pets") { this.rosterSub = t; this.tab = "roster"; }
    else if (t === "mode" || t === "strat") { this.trialSub = t; this.tab = "trial"; }
    else if (t === "mall") { this.summonSub = "mall"; this.tab = "summon"; }
    else if (t === "codex" || t === "prestige") { this.archiveSub = t; this.tab = "archive"; }
    else { this.tab = t as NavTab; }
    this.fmSel = null;
    this.root.dataset.tab = this.tab;
    this.root.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", (b as HTMLElement).dataset.id === this.tab));
    this.root.querySelector("#mallbtn")?.classList.toggle("on", this.tab === "summon" && this.summonSub === "mall");
    el("#main").scrollTop = 0;
    this.renderPanel();
  }

  private onImgError(e: Event): void {
    const t = e.target as HTMLElement;
    if (t && t.tagName === "IMG" && (t as HTMLImageElement).dataset.ph !== undefined) {
      const d = document.createElement("div");
      d.className = "ph " + t.className;
      d.textContent = (t as HTMLImageElement).dataset.ph ?? "?";
      d.style.setProperty("--c", (t as HTMLImageElement).dataset.c ?? "#888");
      t.replaceWith(d);
    }
  }

  private onEvents(ev: BEvent[], b: Battle): void {
    // presentation must never break the simulation: on any error drop the visual state and carry on
    try { this.view.handle(ev, b); } catch (e) { console.error(e); this.view.reset(); }
  }

  private pushLog(s: string): void {
    this.log.unshift(s); this.log.length = Math.min(this.log.length, 3);
    const l = document.getElementById("log");
    if (l) l.innerHTML = this.log.map((x) => `<div>${x}</div>`).join("");
  }

  // ---------------------------------------------------------------- frame loop
  /** simulation clock: runs on a timer, not on rAF, so a throttled render loop never freezes the battle */
  tick(dt: number): void {
    const wall = this.clock();
    // a long gap only means "the player was away" if the page really was hidden in between
    if (this.lastTickAt && wall - this.lastTickAt > 60_000 && this.wasHidden) {
      const r = this.se.catchUp();
      if (r) this.showOffline(r, "離線歸來");
    }
    this.lastTickAt = wall; this.wasHidden = false;
    this.view.speed = this.speed;
    if (performance.now() >= this.view.freezeUntil) this.se.update(dt * this.view.timeScale(), this.speed);
    const now = this.clock();
    if (now - this.lastHud > 400) { this.lastHud = now; this.hud(); this.hudBattleBar(); }
    if (now - this.lastSave > 5000) { this.lastSave = now; this.se.save(); }
  }

  /** render clock (requestAnimationFrame) */
  render(): void {
    this.view.sync(this.se.battle);
    this.view.frame();
  }
  private lastTickAt = 0;

  /** 戰力 in the header: every change rolls the number to its new value and pops a +N / −N, so an upgrade is felt at once */
  private powerShown = -1;
  private powerTarget = -1;
  private powerAnim = 0;
  private powerSettle = 0;
  private powerFx(p: number): void {
    const pw = document.getElementById("power");
    if (!pw) return;
    if (this.powerTarget < 0 || this.powerShown < 0) { this.powerShown = this.powerTarget = p; pw.innerHTML = `戰力 <b>${fmt(p)}</b>`; return; }
    if (p === this.powerTarget) return;
    const delta = p - this.powerTarget;
    this.powerTarget = p;
    const pop = document.createElement("span");
    pop.className = `pp ${delta > 0 ? "up" : "down"}`;
    pop.textContent = `${delta > 0 ? "+" : "−"}${fmt(Math.abs(delta))}`;
    pw.appendChild(pop);
    pop.addEventListener("animationend", () => pop.remove());
    setTimeout(() => pop.remove(), 1600); // also when animations are off
    pw.classList.remove("flash-up", "flash-down"); void pw.offsetWidth;
    pw.classList.add(delta > 0 ? "flash-up" : "flash-down");
    const from = this.powerShown, t0 = performance.now(), dur = 650;
    cancelAnimationFrame(this.powerAnim);
    const step = (now: number): void => {
      const k = Math.min(1, Math.max(0, (now - t0) / dur)), e = 1 - Math.pow(1 - k, 3); // a frame time can be earlier than t0
      this.powerShown = Math.round(from + (this.powerTarget - from) * e);
      const b = pw.querySelector("b"); if (b) b.textContent = fmt(this.powerShown);
      if (k < 1) this.powerAnim = requestAnimationFrame(step);
    };
    this.powerAnim = requestAnimationFrame(step);
    // frames can stop (a background tab, a busy page): the header then kept the old 戰力 for half a minute (live playtest, round 21)
    window.clearTimeout(this.powerSettle);
    this.powerSettle = window.setTimeout(() => { cancelAnimationFrame(this.powerAnim); this.powerShown = this.powerTarget; const b = pw.querySelector("b"); if (b) b.textContent = fmt(this.powerTarget); }, dur + 300);
  }

  private hud(): void {
    const s = this.se.state;
    const ch = chapterOf(s.stage);
    // stage track: ten nodes of the current decade, the tenth is the boss
    const base = Math.floor((s.stage - 1) / 10) * 10;
    const nodes = Array.from({ length: 10 }, (_, i) => {
      const n = base + i + 1;
      return `<span class="tn ${i === 9 ? "boss " : ""}${n <= s.cleared ? "done" : n === s.stage ? "cur" : ""}" title="第 ${n} 關${i === 9 ? " Boss" : ""}">${n}</span>`;
    }).join("");
    const track = this.se.challenge ? "" : `<div class="track"><span class="tl"><b>${ch.name}</b>　第 ${s.stage} 關${s.autoPush ? "" : "（刷關）"}</span>${nodes}</div>`;
    const tl = document.getElementById("hudtl");
    if (tl && tl.dataset.h !== track) { tl.dataset.h = track; tl.innerHTML = track; }
    this.powerFx(teamPower(s));
    const cur = el("#cur");
    const html = CURRENCIES.map((c) => {
      const v = (s as unknown as Record<string, number>)[c.id] ?? 0;
      return `<span title="${c.name}"><img src="${art("currency", c.id)}" alt=""><small class="cname">${c.name}</small>${fmt(v)}</span>`;
    }).join("");
    if (cur.dataset.h !== html) { cur.dataset.h = html; cur.innerHTML = html; }
    const jv = document.getElementById("jadev"); if (jv) jv.textContent = fmt(s.premium.jade);
    const mb = document.getElementById("mallbtn");
    const nowMs = this.clock();
    const fresh = checkOffers(s, nowMs);
    if (fresh.length) this.se.save(); // a trigger is a one-time event: keep it even if the page closes right away
    for (const o of fresh) { this.toast(`🎁 限時禮包出現：${o.name}（1 小時內有效，到「仙玉閣→限時禮包」查看）`); if (this.tab === "summon" && this.summonSub === "mall") this.renderPanel(); }
    const md = mallDot(this.se, nowMs);
    const setDot = (btn: Element | null, on: boolean) => { if (!btn) return; if (!!btn.querySelector(".dotr") !== on) { if (on) btn.insertAdjacentHTML("beforeend", `<i class="dotr"></i>`); else btn.querySelector(".dotr")?.remove(); } };
    setDot(mb, md);
    setDot(document.getElementById("festbtn"), eventDot(this.se, nowMs) > 0);
    const modeDot = hasClaimable(this.se, nowMs);
    const sdot = stratDot(this.se);
    const cdot = hasReadyGoal(s);
    const nReady = readyGoals(s).length;
    if (this.tab === "archive" && this.archiveSub === "codex" && nReady !== this.codexReady) this.renderPanel();
    // 靈石坊: idle gold keeps coming in, so a 「買不起」 button turns buyable without any click; redraw when that changes
    if (this.tab === "summon" && this.summonSub === "shop" && shopUnlocked(s)) {
      const sig = SHOP.map((it) => { const left = leftToday(s, nowMs, it); const ex = left ? null : extraPrice(s, nowMs, it); return s.gold >= (ex ?? itemPrice(s, it)) ? 1 : 0; }).join("");
      if (sig !== this.shopSig) { const first = this.shopSig === ""; this.shopSig = sig; if (!first) this.renderPanel(); }
    } else this.shopSig = "";
    this.codexReady = nReady;
    this.syncLocks();
    // resources pile up unseen while idling (14th playtest: one press took 戰力 8.8K→21K and the "wall" was gone):
    // say on the button how much a press adds, and light the 征戰 tab once it is worth a look
    if (nowMs - this.growGainAt > 3000 && !this.se.challenge) {
      this.growGainAt = nowMs;
      const p0 = teamPower(s), c = structuredClone(s);
      oneClickGrow(c, this.growPolicy);
      const g = p0 > 0 ? teamPower(c) / p0 - 1 : 0;
      if (Math.round(g * 100) !== Math.round(this.growGain * 100)) {
        this.growGain = g;
        const b = document.getElementById("ocgrow");
        if (b) { b.innerHTML = `⚡ 一鍵養成${this.growGainTag()}`; b.classList.toggle("ripe", g >= GROW_HINT); }
      }
    }
    setDot(this.root.querySelector('.tabs button[data-id="battle"]'), !!s.adventure?.pending || (this.tab !== "battle" && this.growGain >= GROW_HINT));
    setDot(this.root.querySelector('.tabs button[data-id="trial"]'), modeDot || sdot);
    setDot(this.root.querySelector('.tabs button[data-id="summon"]'), md || s.ticket >= 10);
    setDot(this.root.querySelector('.tabs button[data-id="archive"]'), cdot || this.rebirthNow());
    if (this.tab === "trial" && this.trialSub === "strat") { if (stratSig(this.se, nowMs) !== this.stratSigV) this.renderPanel(); else stratTick(el("#panel"), nowMs); }
    // someone is on the way to one of my veins: say so wherever the player is (once per incursion)
    for (const x of s.domain.inc) {
      if (x.id <= this.seenInc || x.plot == null) continue;
      this.seenInc = x.id;
      if (x.at - nowMs > 5000) this.toast(`⚠ ${NEIGHBORS[x.by]?.name ?? "鄰居"} 來犯 ${x.plot + 1} 號地，威懾約 ${x.est[0]}–${x.est[1]}，${Math.round((x.at - nowMs) / 1000)} 秒後到（到「謀略」處理）`, 4200);
    }
    this.seenInc = Math.max(this.seenInc, ...s.domain.inc.map((x) => x.id), 0);
  }

  /** 戰況 tab: progress, boss preview, team strip, resonance. */
  private adventureCard(): string {
    const s = this.se.state;
    const ev = s.adventure?.pending ? advById.get(s.adventure.pending) : null;
    const ab = adventureBuff(s);
    const buffLine = ab ? `<div class="card abuff"><b>✦ 奇遇增益・${esc(ab.name)}</b>　<span class="meta">${ab.atk ? `攻擊 +${Math.round(ab.atk * 100)}% ` : ""}${ab.hp ? `生命 +${Math.round(ab.hp * 100)}% ` : ""}${ab.gold ? `靈石 +${Math.round(ab.gold * 100)}% ` : ""}（剩 ${ab.left} 關）</span></div>` : "";
    if (!ev) return buffLine;
    return buffLine + `<div class="card advcard">
      <div class="advhero" style="background-image:url('${art("bg", "adventure")}')"><span>奇遇抉擇</span><h3>${esc(ev.title)}</h3></div>
      <div class="meta" style="margin:6px 0">${esc(ev.body)}</div>
      <div class="advopts">${ev.choices.filter((c) => !c.needHero || !!s.heroes[c.needHero]).map((c) => { const no = choiceBlocked(s, c), p = c.price?.(s); return `<button class="eopt ${c.needHero ? "cameo" : ""}" data-act="advchoice" data-id="${c.id}" ${no ? "disabled" : ""}><b>${esc(c.label)}</b><span>${esc(c.sub)}${p ? `（需 ${fmt(p.gold)} 靈石${no ? "，還不夠" : ""}）` : ""}</span></button>`; }).join("")}</div>
    </div>`;
  }

  private pBattle(): string {
    const s = this.se.state;
    const ch = chapterOf(s.stage);
    const inCh = (s.stage - 1) % STAGES_PER_CHAPTER + 1;
    const f = blessedFaction(s);
    const inTeamBlessed = s.team.filter((id) => id && heroById.get(id)?.faction === f).length;
    const blessTip = `今日祝福：${FACTION_NAME[f]}神明攻血 +${Math.round(BLESS_BONUS * 100)}%（上場 ${inTeamBlessed} 位）｜明天 ${FACTION_NAME[blessedOn(s, 1)]}・後天 ${FACTION_NAME[blessedOn(s, 2)]}`;
    const nextBoss = Math.ceil(s.stage / 10) * 10;
    const showBoss = nextBoss - s.stage <= 3;
    const bossDef = enemyById.get(bossOf(nextBoss));
    const kit = kitOf(bossOf(nextBoss));
    const bossHtml = showBoss ? `<div class="card boss"><h3>魔王預警・第 ${nextBoss} 關</h3><div class="bossprev"><img src="${art("enemies", bossDef?.id ?? "")}" alt=""><div><b>${bossDef?.name ?? ""}</b>　<span class="meta">${kit.title}</span>
        <div class="meta"><b style="color:#ff9a7a">${kit.skill.name}</b>（蓄力 2s／每 ${kit.skill.cd}s）${kit.skill.desc}</div></div></div>
        <details class="compact-det"><summary>三階段機制</summary><div class="phases">${BOSS_PHASES.map((p) => `<div><b>${Math.round(p.at * 100)}%</b><span><u>${p.name}</u>　${p.desc}</span></div>`).join("")}</div></details></div>` : "";
    const polBtns = (["team", "even", ...(warUnlocked(s) ? ["squads"] : [])] as GrowPolicy[]).map((p) => `<button class="mini-pill ${this.growPolicy === p ? "on" : ""}" data-act="growpol" data-id="${p}">${GROW_POLICY_NAME[p]}</button>`).join("");
    return `${this.adventureCard()}
      <div class="card hero-hub">
        <div class="hub-head">
          <div>
            <h3>${ch.name} <span class="stage-num">${inCh}/${STAGES_PER_CHAPTER}</span></h3>
            <div class="hub-pills">
              <span class="hpill">最高 <b>${s.cleared}</b> 關</span>
              <span class="hpill">神獸 <b>${s.activePet ? petById.get(s.activePet)!.name.slice(0, 4) : "無"}</b></span>
              <span class="hpill bless-pill" style="--bc:${FACTION_COLOR[f]}" title="${esc(blessTip)}">✦ ${FACTION_NAME[f]} +${Math.round(BLESS_BONUS * 100)}%</span>
            </div>
          </div>
          <div class="pol-row" title="一鍵養成資源分配方針">${polBtns}</div>
        </div>
        <div class="pity"><i style="width:${(inCh / STAGES_PER_CHAPTER) * 100}%"></i></div>
        <div class="bar big1">
          <button class="primary grow${this.growGain >= GROW_HINT ? " ripe" : ""}" id="ocgrow" data-act="oneclickgrow">⚡ 一鍵養成${this.growGainTag()}</button>
          <button class="gold grow" data-act="oneclickdaily">☀ 一鍵日常</button>
        </div>
      </div>
      ${this.agendaCard()}
      ${this.battleTacticsCard()}
      ${this.reportCard()}
      ${bossHtml}
      <div class="card squad-card">
        <div class="sq-head"><h3>出戰陣容</h3><button class="small gold" data-act="bestteam" title="用模擬戰鬥挑出最適合下一關的五位神明、陣法與戰術">⚡ 最佳陣容</button><button class="small ghost" data-act="tab" data-id="form">佈陣 ▸</button></div>
        <div class="slots" id="slots"></div>
        <div class="syn" id="syn"></div>
      </div>
      <div class="log" id="log"></div>`;
  }

  /** 漸進解鎖: grey out closed pillars, and greet a pillar that opens while playing (not on load) */
  private lockSeen: Set<NavTab> | null = null;
  private syncLocks(): void {
    const s = this.se.state;
    const open = new Set(TABS.map(([k]) => k).filter((k) => tabUnlocked(s, k)));
    for (const [k] of TABS) {
      const b = this.root.querySelector(`.tabs button[data-id="${k}"]`) as HTMLElement | null;
      if (!b) continue;
      const locked = !open.has(k);
      if (b.classList.contains("locked") !== locked) {
        b.classList.toggle("locked", locked);
        b.title = locked ? lockReason(k) : "";
        b.querySelector(".lk")?.remove();
        if (locked) b.insertAdjacentHTML("beforeend", `<small class="lk">第 ${TAB_UNLOCK[k].stage} 關</small>`);
      }
    }
    if (this.lockSeen) for (const k of open) if (!this.lockSeen.has(k)) {
      this.root.querySelector(`.tabs button[data-id="${k}"]`)?.classList.add("fresh");
      this.toast(`✨ 新分頁開放：${TAB_UNLOCK[k].name}・${TAB_UNLOCK[k].why}`, 3200);
    }
    this.lockSeen = open;
  }

  /** 今日行程: one line of what is still worth doing today, each item one tap away */
  private agendaCard(): string {
    const a = dailyAgenda(this.se.state, this.clock());
    const pct = Math.min(100, Math.round((a.points / a.maxPoints) * 100));
    const chips = a.items.map((it) => `<button class="ag-chip" data-act="agenda" data-id="${it.panel ?? it.key}"><b>${it.label}</b>${it.left}</button>`).join("");
    const collect = a.collect ? `<button class="ag-chip hot" data-act="oneclickdaily"><b>☀ 可領</b>一鍵日常</button>` : "";
    const body = chips || collect ? `${collect}${chips}` : `<span class="meta">今天的日常都做完了，放著刷關就好。</span>`;
    const nx = nextUnlock(this.se.state);
    const next = nx ? `<div class="ag-next">🔒 下一個開放：第 ${nx.stage} 關「${nx.name}」・${nx.why}</div>` : "";
    return `<div class="card agenda"><div class="ag-head"><b>今日行程</b><span class="ag-pts">活躍 ${a.points}/${a.maxPoints}</span><span class="ag-bar"><i style="width:${pct}%"></i></span></div><div class="ag-row">${body}</div>${next}</div>`;
  }

  /** 戰報: who dealt / took / healed what in the last finished stage fight; opens by itself after a loss */
  private reportCard(): string {
    if (this.se.challenge) return "";
    const w = this.se.lastWall;
    const wall = w && w.stage > this.se.state.cleared ? w : null;
    const r = this.se.lastReport;
    // farming below the wall: keep the wall's report, not the easy win's, so the advice does not vanish
    if (wall && (!r || r.stage < wall.stage)) {
      return `<details class="card report lost" ${this.planFor(wall.stage) ? "open" : ""}><summary><span class="rp-k">卡關</span><span class="rp-h">卡在第 ${wall.stage} 關・上次撐了 ${wall.time}s，停在第 ${wall.wave}/${wall.waves} 波</span><i class="chev">▾</i></summary>
        ${this.se.state.autoPush ? "" : `<div class="bar"><button class="gold small" data-act="auto">開自動推關，再挑戰第 ${wall.stage} 關</button>${this.retryNote()}</div>`}
        ${this.stuckAdvice(wall.stage)}</details>`;
    }
    if (!r) return "";
    const lost = r.result === "lose";
    const top = Math.max(1, ...r.heroes.map((h) => Math.max(h.dealt, h.taken, h.heal + h.shield)));
    const bar = (v: number, cls: string) => `<i class="${cls}" style="width:${Math.max(v > 0 ? 2 : 0, (v / top) * 100).toFixed(1)}%"></i>`;
    const rows = r.heroes.map((h) => `<div class="rp-row ${h.alive ? "" : "down"}">
        <span class="rp-nm">${esc(shortName(h.name, 6))}${h.alive ? "" : "<small>倒下</small>"}</span>
        <span class="rp-bars">${bar(h.dealt, "d")}${bar(h.taken, "t")}${bar(h.heal + h.shield, "h")}</span>
        <span class="rp-v"><b>${fmt(h.dealt)}</b><small>${Math.round(h.share * 100)}%</small></span></div>`).join("");
    const head = lost
      ? `第 ${r.stage} 關失敗・撐了 ${r.time}s，停在第 ${r.wave}/${r.waves} 波`
      : `第 ${r.stage} 關勝利・${r.time}s${r.mvp ? `・MVP ${esc(r.mvp)}` : ""}`;
    const notes = r.notes.length ? `<ul class="rp-notes">${r.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : "";
    return `<details class="card report ${lost ? "lost" : ""}" ${lost ? "open" : ""}><summary><span class="rp-k">戰報</span><span class="rp-h">${head}</span><i class="chev">▾</i></summary>
      ${notes}${lost ? this.stuckAdvice(r.stage) : ""}
      <div class="rp-legend"><span><i class="d"></i>輸出</span><span><i class="t"></i>承傷</span><span><i class="h"></i>治療＋護盾</span></div>
      <div class="rp-list">${rows}</div></details>`;
  }

  /** how the wall comes back by itself while farming after a loss */
  private retryNote(): string {
    const n = wallRetryLeft(this.se.state);
    return n == null ? "" : `<small>不按也會自動再挑戰：再刷 ${n} 場，或戰力比輸的時候高 ${Math.round((B.wallRetryPower - 1) * 100)}%</small>`;
  }

  /** 卡關診斷: the growth taps that add the most 戰力 now, and whether the team answers this stage's monster traits */
  private stuckAdvice(stage: number): string {
    const s = this.se.state;
    const tips = growthAdvice(s);
    const cost = (g: number, d: number) => [g ? `${fmt(g)} 靈石` : "", d ? `${fmt(d)} 仙露` : ""].filter(Boolean).join("＋") || "免費";
    const grow = tips.length
      ? tips.map((t) => `<button class="adv-btn" data-act="${t.act}" data-id="${esc(t.id)}"><b>${esc(t.label)}</b><span class="up">戰力 +${fmt(t.gain)}</span><small>花 ${cost(t.gold, t.dew)}</small></button>`).join("")
      : s.team.every((id) => !id || ((s.heroes[id]?.rank ?? 0) >= B.maxRank && (s.heroes[id]?.level ?? 0) >= B.rankLevelCap(B.maxRank)))
        ? `<div class="meta">等級和境界都滿了，現有的仙露和靈石不夠再煉魂或上香火。可以祈願抽碎片升星、攢靈石上香火（第 ${B.incenseUnlock} 關後），或到「典藏」輪迴拿道果。</div>`
        : `<div class="meta">目前資源不夠任何養成${this.nextLevelNote()}：先刷上一關存靈石，或去「歷練」打副本拿仙露。</div>`;
    // what the stuck lines can point at: the plan card above shows a button, a result, or nothing (another stage) (round 16 playtest: "按上面的" with no button there)
    const planH = this.planHtml(stage, this.stuckNeed(stage, tips.length));
    const planRef = planH.includes('data-act="simplan"') ? "按上面的「模擬找打法」" : planH ? "照上面模擬出的打法" : "推到這關時用「模擬找打法」";
    const sRule = ruleOf(stage), sRd = sRule ? RULES[sRule] : null, sRuleName = sRule ? stageTraits(stage).find((t) => t.id === sRule)?.name : undefined;
    const ctrs = stageCounters(s, stage).filter((c) => c.trait !== sRuleName);
    let ruleLine = "";
    if (sRule && sRd) {
      const have = answerers(s.team, sRule), bench = benchAnswerers(s, sRule).slice(0, 3);
      const names = (ids: string[]) => ids.map((id) => esc(heroById.get(id)?.name ?? id)).join("、");
      ruleLine = have.length ? `<div class="ok"><b>本關規則・${esc(sRd.name)}</b>　隊上 ${names(have)} 能破；還是輸的話，差的是戰力或站位。</div>`
        : `<div class="miss"><b>本關規則・${esc(sRd.name)}</b>　缺${esc(sRd.needName)}：${bench.length ? `仙班裡 ${names(bench)} 可以，${planH.includes('data-act="simplan"') ? "按上面的「模擬找打法」會算出培養誰、花多少" : planH ? "上面模擬出的打法已算好培養誰、花多少" : "推到這關時用「模擬找打法」算培養誰、花多少"}，通常比硬練主力便宜得多` : "仙班裡還沒有，可以祈願，或先練主力硬打"}</div>`;
    }
    // a god the stage's main factions beat takes +20% and deals −15%: name it next to the trait answers (round 20)
    const fac = stageFactionLines(s, stage).filter((f) => f.hurt.length).map((f) =>
      `<div class="miss"><b>${FACTION_NAME[f.faction]}</b>　剋${FACTION_NAME[f.beats]}，隊上 ${esc(f.hurt.join("、"))} 吃虧：${f.bench.length ? `仙班裡 ${esc(f.bench.join("、"))} 屬${FACTION_NAME[f.beatenBy!]}，剋它，可換上場` : "可換成其他陣營的神明"}</div>`).join("");
    const lines = ruleLine + fac + ctrs.map((c) => {
      const need = c.tools.map((t) => TOOL_NAME[t]).join("或");
      if (c.have.length) return `<div class="ok"><b>${esc(c.trait)}</b>　要${need}：隊上 ${esc(c.have.join("、"))} 有</div>`;
      if (c.byTactic) return `<div class="ok"><b>${esc(c.trait)}</b>　戰術「${s.tactic.focus === "threat" ? "威脅優先" : "後排優先"}」會先打它</div>`;
      const fix = c.tools.includes("back") ? `　<button class="small" data-act="tacfocus" data-id="back">戰術改後排</button>` : "";
      const alt = c.bench.length ? `仙班裡 ${esc(c.bench.join("、"))} 有，可換上場` : "仙班裡還沒有人有，先靠戰術與養成";
      return `<div class="miss"><b>${esc(c.trait)}</b>　缺${need}：${alt}${fix}</div>`;
    }).join("");
    const rb = stage === s.cleared + 1 ? rebirthBoost(s) : null;
    // a growth tap worth more than 5% comes first: rebirthing with that left undone threw it away (eighth playtest: ×1.13 rebirth with 79k 仙露 idle)
    const growFirst = !!tips[0] && tips[0].gain > teamPower(s) * 0.05;
    const reb = rb && !growFirst && rebirthWorth(s, s.playMs ?? 0) ? `<div class="plan"><div><b>可以考慮輪迴</b>：可得 ${pendingDao(s)} 道果，攻擊和生命各 ×${((1 + rb.after) / (1 + rb.before)).toFixed(2)}，以前的關卡會推得很快。${this.rebirthNote()}</div><button class="small" data-act="tab" data-id="prestige">看輪迴</button></div>` : "";
    // nothing left to grow: the rebirth is the next step, so it goes first and the plan line stops pointing at growth (ninth playtest: a day at stage 212)
    const first = reb && !tips.length;
    const auto = stage === s.cleared + 1 ? `<div class="plan autoplan"><small>自動找打法：${s.autoPlanOff ? "關" : planIsPlayers(stage) ? "開，但這關怎麼破由你決定：輸了只列出建議，不會自動換陣" : "開，輸了這關會自己模擬並換上明顯更好的打法"}</small><button class="small" data-act="autoplan">${s.autoPlanOff ? "開啟" : "關閉"}</button></div>` : "";
    return `<div class="stuck">${first ? reb : ""}${planH}${auto}${first ? "" : reb}<div class="stuck-h">最划算的養成</div><div class="adv-grid">${grow}</div>
      ${lines ? `<div class="stuck-h">這關怪物的對策</div><div class="ctr">${lines}${!fac && ctrs.every((c) => c.have.length || c.byTactic) && (!sRule || answerers(s.team, sRule).length) ? `<div class="note">對策都有了還是輸：差的是戰力，或陣法戰術不對，可以${planRef}。</div>` : ""}</div>` : ""}</div>`;
  }

  /** the cheapest next level in the line-up, so 「資源不夠」 says how far off it is (eighth playtest: it showed with 91.9M 靈石 in hand) */
  private nextLevelNote(): string {
    const s = this.se.state;
    let low = Infinity;
    for (const id of s.team) { const h = id ? s.heroes[id] : undefined; if (h && h.level < B.rankLevelCap(h.rank)) low = Math.min(low, B.levelCost(h.level)); }
    return Number.isFinite(low) && low > s.gold ? `（下一級最便宜要 ${fmt(low)} 靈石，現有 ${fmt(s.gold)}）` : "";
  }

  /** 模擬找打法: the last result, while the stage, line-up, formation, focus and power it was found for still hold */
  private plan: (PlanAdvice & { key: string; auto?: boolean; done?: string }) | null = null;
  /** the set-up before the last plan was put on (automatically or by 套用), for 改回原本的陣容, and the wall fights lost since.
   *  Live round 20: a plan simulated at 贏 1 → 10 of 12 then lost the wall twice and the card kept saying 「多半就過」 */
  private undo: { stage: number; team: (string | null)[]; formation: string; focus: FocusPolicy; lost: number; after?: string } | null = null;
  private setupKey(): string { const s = this.se.state; return [s.team.join(","), s.formation, s.tactic.focus].join("|"); }
  private keepUndo(stage: number): void {
    const s = this.se.state;
    this.undo = { stage, team: [...s.team], formation: s.formation, focus: s.tactic.focus, lost: 0 };
  }
  /** the undo line while that wall stands and the set-up is still the plan's */
  private undoHtml(stage: number): string {
    const u = this.undo, s = this.se.state;
    if (!u || u.stage !== stage || s.cleared + 1 !== stage) return "";
    // only while the plan's set-up is still on: after the player rearranged things by hand, 改回 would undo their work too
    if (u.after !== this.setupKey()) return "";
    const lost = u.lost ? `換上之後實戰輸了 ${u.lost} 場。` : "";
    return `<div class="plan undo"><small>${lost}覺得不如原本的話：</small><button class="small" data-act="undoplan">改回原本的陣容</button></div>`;
  }
  /** 自動找打法 after a lost wall fight (runAutoPlan): applied plans say what changed in a toast; the stuck card shows the result */
  private autoPlan(stage: number): void {
    const s = this.se.state;
    if (this.se.challenge || s.cleared + 1 !== stage || !autoPlanDue(s)) return;
    const was = { stage, team: [...s.team], formation: s.formation, focus: s.tactic.focus, lost: 0 };
    const r = runAutoPlan(s);
    if (r.applied) {
      this.undo = { ...was, after: this.setupKey() };
      // keep what changed: the card said "沒有明顯更好的打法，維持現在的陣容" right after the lineup was changed (playtest A, round 17)
      this.plan = { now: r.advice.best, best: r.advice.best, key: this.planKey(stage), auto: true, done: r.msg };
      this.toast(`🔍 自動找打法：${r.msg}${r.retry ? "，再挑戰第 " + stage + " 關" : ""}`, 3600);
      this.pushLog(r.retry ? `自動找打法：${r.msg}，馬上再挑戰第 ${stage} 關` : `自動找打法：${r.msg}；先退回刷上一關`);
      this.se.restartBattle(); this.afterAct();
    } else {
      this.plan = { ...r.advice, key: this.planKey(stage), auto: true };
      this.se.save();
      this.pushLog(`沒找到更好的打法，退回刷上一關。強化隊伍後可再「挑戰」`);
      if (this.tab === "battle") this.renderPanel();
    }
  }
  private planKey(stage: number): string {
    const s = this.se.state;
    return [stage, s.cleared, s.team.join(","), s.formation, s.tactic.focus, Math.floor(teamPower(s))].join("|");
  }
  /** 輪迴 pays only for progress past the rebirth record, so the line says how much now, and how much ten stages later: the timing is the choice */
  /** a rebirth is worth suggesting: it is a big step (rebirthBoost) and the team just lost at this life's wall */
  private rebirthNow(): boolean {
    const s = this.se.state, w = this.se.lastWall;
    return !!w && w.stage === s.cleared + 1 && rebirthWorth(s, s.playMs ?? 0);
  }

  private daoLine(s: Session["state"]): string {
    const rec = s.prestige.best, now = pendingDao(s);
    const at = (c: number) => Math.max(0, B.daoTotal(c) - B.daoTotal(rec));
    const head = rec > 0 ? `只有超過輪迴紀錄（第 ${rec} 關）的進度才結出道果。` : `通關越遠，輪迴結出的道果越多。`;
    if (!canPrestige(s)) return head;
    if (now <= 0) return `${head}這一世通關到第 ${s.cleared} 關，還沒超過紀錄；通關第 ${daoNextStage(s)} 關起輪迴才有道果。`;
    const r = rebirthBoost(s), pct = (x: number) => Math.round(x * 100);
    const step = `輪迴後全隊攻擊、生命、靈石 <b style="color:var(--gold)">+${pct(r.before)}% → +${pct(r.after)}%</b>（攻擊和生命各 ×${((1 + r.after) / (1 + r.before)).toFixed(2)}），以前的關卡會推得很快。`;
    return `${head}現在輪迴可得 <b style="color:var(--gold)">${now}</b> 道果；再推 10 關（第 ${s.cleared + 10} 關）可得 ${at(s.cleared + 10)}。${step}${rebirthWorth(s, s.playMs ?? 0) ? "卡關時輪迴通常最划算。" : "這次加成不大，可以再推一段。"}${this.rebirthNote()}`;
  }

  /** what a rebirth keeps (the first time) or how long the last climb back took: the two things players weigh before pressing */
  private rebirthNote(): string {
    const p = this.se.state.prestige;
    if (!p.count) return "第一次輪迴：關卡、神明等級與境界、靈石重來；神明、星級、法器、神獸坐騎、仙露和香火都保留。";
    const path = "前世之路：前世打過的關卡，戰力一到當時的水準，輸了也直接過關。";
    return (p.climb?.ms !== undefined ? `上次輪迴後玩了 ${fmtTime(p.climb.ms / 1000)}就推回第 ${p.climb.to} 關。` : "") + path;
  }

  private planFor(stage: number): PlanAdvice | null {
    return this.plan && this.plan.key === this.planKey(stage) ? this.plan : null;
  }
  private stuckNeed(stage: number, tips: number): string {
    const s = this.se.state;
    const rb = stage === s.cleared + 1 ? rebirthBoost(s) : null;
    const reb = !!rb && rebirthWorth(s, s.playMs ?? 0);
    return tips ? "差的是戰力，先做下面的養成。" : reb ? "差的是戰力，現在沒有養成可做，輪迴最快。" : "差的是戰力，先刷上一關存資源。";
  }
  private planHtml(stage: number, need = "差的是戰力，先做下面的養成。"): string {
    const s = this.se.state;
    if (stage !== s.cleared + 1) return "";
    const u = this.undoHtml(stage);
    return u + this.planBody(stage, need);
  }
  private planBody(stage: number, need: string): string {
    const s = this.se.state;
    const p = this.planFor(stage);
    if (!p) return `<div class="plan"><button class="small" data-act="simplan">🔍 模擬找打法</button><small>用真的戰鬥試遍陣容、陣法和戰術，找最可能贏的組合</small></div>`;
    const ch = planChanges(s, p.best);
    const n = p.now.tries, a = p.now.wins, b = p.best.wins;
    const apply = `<button class="gold small" data-act="applyplan">套用</button>`;
    const tr = p.train ? this.trainHtml(p) : "";
    if (tr) return ch.length ? `${this.planLine(p, ch)}${tr}` : tr;
    // an automatic search skips 培養後備 (another second of fights): offer the full search while today's gods still lose half or more
    const more = this.plan?.auto && a < n / 2 ? `<button class="small" data-act="simplan">🔍 連後備一起模擬</button>` : "";
    if (!ch.length && this.plan?.done) return `<div class="plan"><b>自動找打法已換上：${esc(this.plan.done)}</b>。這是模擬的勝率，實戰還要看神通時機和運氣；再輸的話會再找一次。${more}</div>`;
    if (!ch.length) return `<div class="plan"><b>${this.plan?.auto ? "自動找打法：" : ""}沒有明顯更好的打法，維持現在的陣容</b>（模擬 ${n} 場贏 ${a} 場）。${a < n / 2 ? need : a >= (n * 3) / 4 && !(this.undo?.stage === stage && this.undo.lost >= 2) ? "再挑戰一次多半就過；神通滿了點一下，金圈重合時再點，威力最多 ×1.5。" : ""}${more}</div>`;
    const what = esc(ch.join("，"));
    if (b > a) return `<div class="plan"><b>${what}</b><span class="up">模擬 ${n} 場：贏 ${a} 場 → ${b} 場</span>${apply}</div>`;
    if (b === 0) return `<div class="plan"><b>${what}</b><span>模擬 ${n} 場都還贏不了，但能打得更遠。${need}</span>${apply}</div>`;
    return `<div class="plan"><b>${what}</b><span>模擬 ${n} 場一樣贏 ${b} 場，但剩血更多、打得更快</span>${apply}</div>`;
  }

  /** the plan line alone (used above the 培養後備 line) */
  private planLine(p: PlanAdvice, ch: string[]): string {
    const n = p.now.tries, a = p.now.wins, b = p.best.wins;
    return `<div class="plan"><b>${esc(ch.join("，"))}</b><span class="up">模擬 ${n} 場：贏 ${a} 場 → ${b} 場</span><button class="gold small" data-act="applyplan">套用</button></div>`;
  }
  /** 培養後備: raise a bench god with 傳功＋煉魂, then field it (benchPlan found it wins clearly more) */
  private trainHtml(p: PlanAdvice): string {
    const tr = p.train!, s = this.se.state;
    const nm = esc(heroById.get(tr.id)?.name ?? tr.id);
    const steps = [tr.level[1] > tr.level[0] ? `傳功 Lv${tr.level[0]} → Lv${tr.level[1]}` : "", tr.star[1] > tr.star[0] ? `煉魂 ★${tr.star[0]} → ★${tr.star[1]}` : ""].filter(Boolean).join("、");
    const cost = [tr.gold ? `${fmt(tr.gold)} 靈石` : "", tr.dew ? `${fmt(tr.dew)} 仙露` : ""].filter(Boolean).join("＋");
    const ch = planChanges(s, tr.plan);
    return `<div class="plan"><b>先培養後備的${nm}</b>：${steps}（花 ${cost}），再${esc(ch.join("，"))}<span class="up">模擬 ${p.now.tries} 場：贏 ${Math.max(p.now.wins, p.best.wins)} 場 → ${tr.plan.wins} 場</span><button class="gold small" data-act="trainplan">培養並套用</button></div>`;
  }

  /** Combined, clean, scannable stage intel + tactical focus card (no wall of prose!) */
  private battleTacticsCard(): string {
    const s = this.se.state;
    const NAMES: Record<FocusPolicy, [string, string]> = {
      front: ["前排", "優先攻擊最前排敵人"],
      back: ["後排", "直取後排血量最少的敵人"],
      weak: ["殘血", "集火血量比例最低者"],
      threat: ["威脅", "優先斬殺蓄力、治療、水咒、詛咒的妖物，石魔留到最後"],
    };
    let intelHtml = "";
    if (this.se.challenge) {
      intelHtml = `<div class="intel-line"><b>挑戰中</b><span>${esc(this.se.challenge.title)}</span></div>`;
    } else {
      const pz = puzzleOf(s.stage);
      const rule0 = ruleOf(s.stage);
      // on a rule stage the rule card speaks for that trait: its old (milder) numbers below would contradict it
      const tr = stageTraits(s.stage).filter((t) => t.id !== rule0);
      const ruleWho = new Set(rule0 ? ruleMonsters(s.stage, rule0) : []);
      // which of my gods answer each trait, before the fight, not only in the 戰報 after a loss (15th playtest)
      const ctr = new Map(stageCounters(s, s.stage).map((c) => [c.trait, c]));
      const ok = (name: string) => { const c = ctr.get(name); return !c ? null : c.have.length > 0 || c.byTactic; };
      // the faction cycle (round 20): +20% / −15% decides more fights than any trait, and the card never named an enemy faction
      const fl = stageFactionLines(s, s.stage);
      const up = Math.round((B.advantage - 1) * 100), down = Math.round((1 - B.disadvantage) * 100);
      // mixed (someone outmatched, someone countering) gets no mark: the details line says both (live check: ✘幽冥 with two 天界 gods on the team read wrong)
      const fMark = (f: { hurt: string[]; edge: string[] }) => f.hurt.length && !f.edge.length ? "no" : f.edge.length && !f.hurt.length ? "ok" : "";
      const fTags = fl.map((f) => `<span class="tr-tag${fMark(f) ? ` ${fMark(f)}` : ""}">${fMark(f) === "no" ? "✘" : fMark(f) === "ok" ? "✔" : ""}${FACTION_NAME[f.faction]}</span>`).join("");
      const fLines = fl.map((f) => {
        const by = f.beatenBy ? `；${FACTION_NAME[f.beatenBy]}剋${FACTION_NAME[f.faction]}，打它多 ${up}%` : "";
        const hurt = f.hurt.length ? `<small class="ctr-no">✘ 隊上 ${esc(f.hurt.join("、"))} 屬${FACTION_NAME[f.beats]}${f.bench.length ? `：仙班裡 ${esc(f.bench.join("、"))} 屬${FACTION_NAME[f.beatenBy!]}` : ""}</small>` : "";
        const edge = f.edge.length ? `<small class="ctr-ok">✔ 隊上 ${esc(f.edge.join("、"))} 屬${FACTION_NAME[f.beatenBy!]}</small>` : "";
        return `<div><b>敵方陣營・${FACTION_NAME[f.faction]} ×${f.n}</b>　${FACTION_NAME[f.faction]}剋${FACTION_NAME[f.beats]}：${FACTION_NAME[f.beats]}神明被它打多 ${up}%、打它少 ${down}%${by}。${hurt}${edge}</div>`;
      }).join("");
      const trTags = fTags + tr.map((t) => { const o = ok(t.name); return `<span class="tr-tag${o === null ? "" : o ? " ok" : " no"}">${o === null ? "" : o ? "✔" : "✘"}${esc(t.name)}</span>`; }).join("");
      const ctrLine = (name: string): string => {
        const c = ctr.get(name); if (!c) return "";
        const need = c.tools.map((x) => TOOL_NAME[x]).join("或");
        if (c.have.length) return `<small class="ctr-ok">✔ 隊上 ${esc(c.have.join("、"))} 有${need}</small>`;
        if (c.byTactic) return `<small class="ctr-ok">✔ 目前戰術會先打它</small>`;
        return `<small class="ctr-no">✘ 隊上沒有${need}${c.bench.length ? `：仙班裡 ${esc(c.bench.join("、"))} 有` : ""}${c.tools.includes("back") ? "，或戰術改「後排」" : ""}</small>`;
      };
      const rule = ruleOf(s.stage), rd = rule ? RULES[rule] : null;
      const ans = rule ? answerers(s.team, rule) : [];
      const ruleHtml = rd ? `<div class="intel-rule ${ans.length ? "ok" : "no"}"><b>本關規則・${esc(rd.name)}</b>　${esc(rd.what)}<i>對策：${esc(rd.counter)}</i><small>${ans.length ? `✔ 隊上有：${ans.map((id) => esc(heroById.get(id)?.name ?? id)).join("、")}` : `✘ 隊上沒有${esc(rd.needName)}`}</small></div>` : "";
      intelHtml = ruleHtml + `<details class="intel-det"><summary><span class="intel-k">第 ${s.stage} 關・${esc(pz.name)}</span><span class="intel-tags">${trTags}</span><i class="chev">▾</i></summary>
        <div class="tip">${esc(pz.tip)}</div>
        <div class="trl">${fLines}${tr.map((t) => `<div><b>${esc(t.name)}</b>　${esc(t.desc)}<i>破解：${esc(t.counter)}</i>${ctrLine(t.name)}</div>`).join("")}${stageMoves(s.stage).filter((m) => !ruleWho.has(m.who)).map((m) => `<div class="mv"><b>妖招・${esc(m.move.name)}</b><small>${esc(m.who)}${m.move.windup ? "・會蓄力" : ""}</small>　${esc(m.move.desc)}<i>破解：${esc(m.move.counter)}</i></div>`).join("")}</div></details>`;
    }
    return `<div class="card tactic-hub">
      ${intelHtml}
      <div class="tac-bar">
        <div class="seg">${FOCUS_POLICIES.map((f) => `<button class="small ${s.tactic.focus === f ? "on" : ""}" data-act="tacfocus" data-id="${f}" title="${NAMES[f][1]}">${NAMES[f][0]}</button>`).join("")}</div>
      </div>
    </div>`;
  }

  private ctlHtml = "";
  private hudBattleBar(): void {
    const s = this.se.state;
    const left = quickClaimsLeft(s, this.clock());
    this.hudSynergy();
    const cb = document.getElementById("chbar");
    if (cb) {
      const ch = this.se.challenge;
      const wbf = !!ch && ch.title.startsWith("世界王");
      const h = ch ? `<b>${esc(ch.title)}</b>${wbf ? `<span id="wbscore" class="wbscore"></span>` : ""}<button data-act="giveup" class="small danger">放棄</button>` : "";
      if (cb.dataset.h !== h) { cb.dataset.h = h; cb.innerHTML = h; cb.style.display = ch ? "flex" : "none"; }
      // world boss: a live damage counter (its own span, so the 放棄 button is never re-created under the player's finger)
      const sc = document.getElementById("wbscore");
      if (sc && wbf) { const b = this.se.battle; sc.textContent = `傷害 ${fmt(b.dmgDealt)}　${Math.max(0, Math.ceil(b.limit - b.t))}s`; }
    }
    const ctl = document.getElementById("ctl");
    if (ctl) {
      const h = this.se.challenge
        ? `<button data-act="speed" title="切換戰鬥倍速">×${this.speed}</button><button data-act="autocast" class="${this.se.autoCast ? "on" : ""}">${this.se.autoCast ? "自動施法" : "手動施法"}</button>`
        : `<button data-act="speed" title="切換戰鬥倍速">×${this.speed}</button>
           <button data-act="auto" class="${s.autoPush ? "on" : ""}" title="自動往下一關推進">${s.autoPush ? "推關" : "刷關"}</button>
           <button data-act="autocast" class="${this.se.autoCast ? "on" : ""}" title="自動施法：技能和神通由神明自己放。手動施法：這一場全部等你點，打完自動切回">${this.se.autoCast ? "自動施法" : "手動施法"}</button>
           <button data-act="fx" class="icon-ctl ${this.view.effects ? "on" : ""}" title="切換華麗特效演出">${this.view.effects ? "✦" : "✧"}</button>
           ${!s.autoPush ? `<button data-act="challenge" class="primary">挑戰 ${s.cleared + 1}</button>` : ""}
           <button data-act="quick" class="gold" ${quickUnlocked(s) ? "" : "disabled"} title="${quickUnlocked(s) ? `領取 ${quickHours(s) < 1 ? `${quickHours(s) * 60} 分鐘` : `${quickHours(s)} 小時`} 100% 放置收益` : `通關第 ${B.quickMinStage} 關開放巡遊`}">${quickUnlocked(s) ? `巡遊 ${left}/${quickMax(s, this.clock())}` : `巡遊 🔒${B.quickMinStage}`}</button>
           ${left > 1 && quickUnlocked(s) ? `<button data-act="quickall" class="gold" title="一次領完所有巡遊">全領</button>` : ""}
           ${this.root.dataset.focus === "1" ? `<button data-act="oneclickgrow" class="primary">⚡ 養成</button><button data-act="oneclickdaily" class="gold">☀ 日常</button>` : ""}`;
      if (this.ctlHtml !== h) { this.ctlHtml = h; ctl.innerHTML = h; }
    }
    const slots = document.getElementById("slots");
    if (slots) {
      const h = s.team.map((id, i) => {
        if (!id) return `<div class="slot empty" data-act="slotpick" data-id="${i}"><div class="ph" style="--c:#444">＋</div><span>空位</span></div>`;
        const d = heroById.get(id)!; const hh = s.heroes[id]!;
        return `<div class="slot rar-${d.rarity}" style="--fc:${FACTION_COLOR[d.faction]}" data-act="slotpick" data-id="${i}"><span class="slv">Lv${hh.level}</span><div class="spic">${pic("heroes", id, d.name, FACTION_COLOR[d.faction])}</div><span class="snm">${shortName(d.name, 6)}</span></div>`;
      }).join("");
      if (slots.dataset.h !== h) { slots.dataset.h = h; slots.innerHTML = h; }
    }
    const lg = document.getElementById("log");
    if (lg) lg.innerHTML = this.log.length ? this.log.map((x) => `<div>${x}</div>`).join("") : `擊敗敵人獲得靈石與法器；Boss 關每 10 關。`;
  }

  private synHtml = "";
  /** resonance / pair chips under the team slots, plus this stage's affix */
  private hudSynergy(): void {
    const box = document.getElementById("syn"); if (!box) return;
    const s = this.se.state, b = this.se.battle;
    const all = synergies(s.team), on = all.filter((x) => x.active);
    const archs = teamArchetypes(s.team);
    const archHtml = archs.length ? `<div class="arch-bar">${archs.map((a) => `<span class="arch-chip" style="--ac:${a.def.color}" title="${esc(a.def.desc)}">${esc(a.def.name)} ×${a.count}</span>`).join("")}</div>` : "";
    const aff = b.affix;
    const html = `${aff ? `<div class="affix"><b>本關詞條・${aff.name}</b>　${aff.desc}<small>${aff.hint}</small></div>` : ""}${archHtml}
      <div class="chips">${on.length ? on.map((x) => `<span class="chip2 k-${x.kind}"><b>${x.name}</b>${x.desc}</span>`).join("") : `<span class="meta">還沒有羈絆：同陣營 2 人以上，或湊特定搭檔就會啟動。</span>`}</div>
      <details><summary>全部羈絆　已啟動 ${on.length}/${all.length}</summary>${all.map((x) => `<div class="syn-row ${x.active ? "on" : ""}"><b>${x.active ? "✔ " : ""}${x.name}</b><span>${x.need}</span><small>${x.desc}</small></div>`).join("")}
      <div class="meta">戰鬥中：點敵人＝集火；🔻破綻＝被定住、破甲或灼燒的單位，被打多 20%（敵我皆然，我方被灼燒時也一樣，所以要準備淨化）；⚠蓄力中的術士與魔王，用眩暈或沉默可以打斷。</div></details>`;
    if (box.dataset.h === html) return;
    const open = box.querySelector("details")?.open ?? false;
    box.dataset.h = html; box.innerHTML = html; this.synHtml = html;
    if (open) (box.querySelector("details") as HTMLDetailsElement).open = true;
  }

  // ---------------------------------------------------------------- panels
  renderPanel(): void {
    const p = el("#panel");
    const main = el("#main"); const y = main.scrollTop;
    const now = this.clock();
    const s = this.se.state;
    // a sub-page shows once it has something in it (or something points straight at it), so the first minutes are not ten pills at once
    const subBar = (act: string, cur: string, items: Array<[string, string, boolean?, boolean?]>) =>
      `<div class="subtabs">${items.filter(([k, , , hide]) => !hide || k === cur).map(([k, n, dot]) => `<button class="subtab ${cur === k ? "on" : ""}" data-act="${act}" data-id="${k}">${n}${dot ? `<i class="dot"></i>` : ""}</button>`).join("")}</div>`;

    let html = "";
    if (this.eventOpen) {
      html = panelsMod ? panelsMod.renderEventPanel(this.se, now, this.evPs) : this.waitPanels();
    } else if (this.tab === "battle") {
      html = this.pBattle();
    } else if (this.tab === "roster") {
      html = subBar("rostersub", this.rosterSub, [["heroes", "神明"], ["form", "佈陣"], ["gear", "法器", false, !s.gear.length && !subUnlocked(s, "gear")], ["pets", "神獸坐騎", false, !Object.keys(s.pets).length && !Object.keys(s.mounts).length]])
        + ({ heroes: () => this.pHeroes(), form: () => this.pFormation(), gear: () => this.pGear(), pets: () => this.pPets() }[this.rosterSub])();
    } else if (this.tab === "trial") {
      const mDot = hasClaimable(this.se, now), sDot = stratDot(this.se);
      html = subBar("trialsub", this.trialSub, [["mode", "副本挑戰", mDot], ["strat", "洞天謀略", sDot, !domainUnlocked(s)]])
        + (!panelsMod ? this.waitPanels() : this.trialSub === "mode" ? panelsMod.renderChallenge(this.se, now, this.ps) : panelsMod.renderStrategy(this.se, now, this.st));
    } else if (this.tab === "summon") {
      const mDot = mallDot(this.se, now);
      html = subBar("summonsub", this.summonSub, [["gacha", "天命祈願", s.ticket >= 10], ["shop", "靈石坊", false, !shopUnlocked(s)], ["mall", "仙玉閣", mDot]])
        + (this.summonSub === "gacha" ? this.pSummon() : this.summonSub === "shop" ? this.shopCard() : panelsMod ? panelsMod.renderMall(this.se, now, this.ms) : this.waitPanels());
    } else {
      html = subBar("archivesub", this.archiveSub, [["codex", "圖鑑成就", hasReadyGoal(s)], ["prestige", "輪迴天命", this.rebirthNow(), s.maxCleared < B.prestigeMinStage && !s.prestige.count]])
        + (this.archiveSub === "codex" ? this.pCodex() : this.pPrestige());
    }
    // a farm win re-renders the panel every few seconds: keep each <details> the player opened (or closed) as they left it,
    // or the 卡關 advice snaps shut before it can be read (live check, round 20)
    const detKey = (d: Element) => `${d.className}|${d.querySelector("summary > .rp-k")?.textContent ?? ""}`;
    const kept = new Map<string, boolean>();
    p.querySelectorAll("details").forEach((d) => { if ((d as HTMLElement).dataset.touched) kept.set(detKey(d), (d as HTMLDetailsElement).open); });
    p.innerHTML = html;
    p.querySelectorAll("details").forEach((d) => {
      const k = detKey(d);
      if (kept.has(k)) { (d as HTMLDetailsElement).open = kept.get(k)!; (d as HTMLElement).dataset.touched = "1"; }
      d.querySelector("summary")?.addEventListener("click", () => { (d as HTMLElement).dataset.touched = "1"; });
    });
    if (this.tab === "trial" && this.trialSub === "strat" && panelsMod) { this.stratSigV = stratSig(this.se, now); stratTick(p, now); }
    main.scrollTop = y;
    if (this.tab === "battle") this.hudBattleBar();
  }

  private gearName(g: GearItem): string {
    return `${B.tierNames[g.tier]}・${setById.get(g.set)!.items[g.slot]}`;
  }

  private pHeroes(): string {
    const s = this.se.state;
    const sorted = [...HEROES].sort((a, b) => Number(!!s.heroes[b.id]) - Number(!!s.heroes[a.id]) || ["SSR", "SR", "R"].indexOf(a.rarity) - ["SSR", "SR", "R"].indexOf(b.rarity));
    const top = `<div class="card"><div class="bar" style="padding-top:0"><button class="gold" data-act="bestteam" title="用模擬戰鬥挑出最適合下一關的五位神明、陣法與戰術，並排好站位">⚡ 最佳陣容</button><button class="primary grow" data-act="growteam">⚡ 出戰隊伍升級</button><button class="small" data-act="growall">全部升級</button></div></div>`;
    return top + sorted.map((d) => {
      const h = s.heroes[d.id];
      const color = FACTION_COLOR[d.faction];
      const panBadge = d.pantheon ? `<span class="badge b-pan">${esc(d.pantheon)}</span>` : "";
      const arch = heroArchetype(d.id);
      const archBadge = `<span class="arch-chip" style="--ac:${arch.color}" title="${esc(arch.desc)}">${esc(arch.name)}</span>`;
      const badges = `<span class="badge b-${d.rarity}">${d.rarity}</span><span class="badge f-${d.faction}">${FACTION_NAME[d.faction]}</span>${panBadge}<span class="badge b-role">${ROLE_NAME[d.role]}</span>${archBadge}`;
      const open = this.expandedHero === d.id;
      const act = skillById.get(d.active)!; const pas = skillById.get(d.passive)!;
      const ult = d.ultimate ? skillById.get(d.ultimate) : undefined;
      if (!h) {
        const preview = open ? `
          <div class="hero-showcase" style="--fc:${color}">
            <div class="hs-art">${pic("heroes", d.id, d.name, color)}</div>
            <div class="hs-info">
              ${d.quote ? `<div class="hs-quote">「${esc(d.quote)}」</div>` : ""}
              <div class="hs-lore">${esc(d.lore)}</div>
              <div class="meta">尚未獲得・於「祈願」召請後可編隊養成</div>
            </div>
          </div>
          <div class="skill">${pic("skills", act.id, act.name, color)}<div><b>${act.name}</b> <small class="meta">主動絕技・${act.cd}s${d.role === "support" ? "・搶先出手" : ""}</small><br>${act.desc}${d.role === "support" ? SUPPORT_NOTE : ""}</div></div>
          ${ult ? `<div class="skill ult-sk">${pic("skills", ult.id, ult.name, color)}<div><b>✦ ${ult.name}</b> <small class="meta">個人神威奧義・滿怒爆發</small><br>${ult.desc}</div></div>` : ""}
          <div class="skill">${pic("skills", pas.id, pas.name, color)}<div><b>${pas.name}</b> <small class="meta">神格被動</small><br>${pas.desc}</div></div>
          <div class="skill">${pic("skills", `basic_${d.id}`, d.basic, color)}<div><b>${d.basic}</b> <small class="meta">特色普攻</small></div></div>` : "";
        return `<div class="card hero-card rar-${d.rarity} ${open ? "open" : ""}"><div class="hero-row locked" style="--fc:${color}" data-act="expand" data-id="${d.id}"><div class="hava">${pic("heroes", d.id, d.name, color)}</div><div><b>${d.name}</b><div class="meta">${badges}</div><div class="meta">未獲得・點擊預覽四技與奧義</div></div></div>${preview}</div>`;
      }
      const st = heroStats(s, d.id);
      const stars = "★".repeat(Math.min(5, h.star));
      let detail = "";
      if (open) {
        const need = h.star < B.maxStar ? (B.starShards[h.star] as number) : 0;
        detail = `
          <div class="hero-showcase" style="--fc:${color}">
            <div class="hs-art">${pic("heroes", d.id, d.name, color)}</div>
            <div class="hs-info">
              ${d.quote ? `<div class="hs-quote">「${esc(d.quote)}」</div>` : ""}
              <div class="hs-lore">${esc(d.lore)}</div>
              <div class="kv"><span>生命 <b>${fmt(st.hp)}</b></span><span>攻擊 <b>${fmt(st.atk)}</b></span><span>防禦 <b>${fmt(st.def)}</b></span><span>速度 <b>${st.spd}</b></span>
                <span>暴擊 <b>${(st.crit * 100).toFixed(0)}%</b></span><span>暴傷 <b>${(st.critDmg * 100).toFixed(0)}%</b></span></div>
            </div>
          </div>
          <div class="skill">${pic("skills", act.id, act.name, color)}<div><b>${act.name}</b> <small class="meta">主動絕技・${act.cd}s${d.role === "support" ? "・搶先出手" : ""}</small><br>${act.desc}${d.role === "support" ? SUPPORT_NOTE : ""}</div></div>
          ${ult ? `<div class="skill ult-sk">${pic("skills", ult.id, ult.name, color)}<div><b>✦ ${ult.name}</b> <small class="meta">個人神威奧義・滿怒爆發</small><br>${ult.desc}</div></div>` : ""}
          <div class="skill">${pic("skills", pas.id, pas.name, color)}<div><b>${pas.name}</b> <small class="meta">神格被動</small><br>${pas.desc}</div></div>
          <div class="skill">${pic("skills", `basic_${d.id}`, d.basic, color)}<div><b>${d.basic}</b> <small class="meta">特色普攻</small></div></div>
          ${(() => {
            const build = heroBuildOf(d.id);
            const curSt = activeStanceIndex(s, d.id);
            const stDesc = curSt === 0 ? BASE_STANCE.desc : build.stances[curSt - 1]!.desc;
            const awk = awakeningTier(h);
            return `<div class="stance-box">
              <div class="stance-head"><b>⚔ 心法流派切換</b><small class="meta">免費隨時切換，改變實戰打法</small></div>
              <div class="stance-btns">
                <button class="small ${curSt === 0 ? "primary" : ""}" data-act="setstance" data-id="${d.id}:0">本源・均衡</button>
                <button class="small ${curSt === 1 ? "primary" : ""}" data-act="setstance" data-id="${d.id}:1">甲・${esc(build.stances[0].name)}</button>
                <button class="small ${curSt === 2 ? "primary" : ""}" data-act="setstance" data-id="${d.id}:2">乙・${esc(build.stances[1].name)}</button>
              </div>
              <div class="stance-desc">${esc(stDesc)}</div>
              <div class="awaken-list">
                <div class="awk-row ${awk >= 1 ? "on" : ""}"><b>${awk >= 1 ? "✦ 一覺已開" : "🔒 一覺（1★ 解鎖）"}</b><span>${esc(AWAKEN_DESC[1][d.role])}</span></div>
                <div class="awk-row ${awk >= 2 ? "on" : ""}"><b>${awk >= 2 ? "✦ 二覺已開" : "🔒 二覺（3★ 解鎖）"}</b><span>${esc(AWAKEN_DESC[2][d.role])}</span></div>
              </div>
            </div>`;
          })()}
          <div class="pickrow">
            <button data-act="lvup" data-id="${d.id}" class="small">升級 (${fmt(B.levelCost(h.level))})</button>
            <button data-act="lvup10" data-id="${d.id}" class="small">×10</button>
            <button data-act="growhero" data-id="${d.id}" class="small primary">⚡ 滿育</button>
            ${(() => { const c = catchUpReach(this.se.state, d.id); return c ? `<button data-act="catchup" data-id="${d.id}" class="small gold" title="用四分之一的靈石（境界不花仙露）升到隊伍第五強的等級（Lv${c.target}），資源不夠就升到付得起的等級">⇪ 傳功到 Lv${c.level}（${fmt(c.gold)}${c.dew ? `・${fmt(c.dew)}露` : ""}）</button>` : ""; })()}
            <button data-act="rank" data-id="${d.id}" class="small">進階 (${h.rank >= B.maxRank ? "滿" : fmt(B.rankCostDew(h.rank)) + "露"})</button>
            <button data-act="star" data-id="${d.id}" class="small">升星 (${h.shards}/${need || "滿"})</button>
            ${(() => { const c = refineCost(this.se.state, d.id); return c ? `<button data-act="refine" data-id="${d.id}" class="small" ${this.se.state.dew < c.dew ? "disabled" : ""} title="仙露煉魂：用仙露換這位神的魂魄碎片">煉魂 +${c.shards} 碎片（${fmt(c.dew)}露）</button>` : ""; })()}
            ${(() => { const p = resetHeroPreview(this.se.state, d.id); return p ? `<button data-act="resethero" data-id="${d.id}" class="small" title="返本歸元：重設為 1 級 0 階並返還實際投入的靈石與仙露（保留星級與碎片）">↺ 返本歸元</button>` : ""; })()}
          </div>`;
      }
      return `<div class="card hero-card rar-${d.rarity} ${open ? "open" : ""}"><div class="hero-row" style="--fc:${color}" data-act="expand" data-id="${d.id}"><div class="hava">${pic("heroes", d.id, d.name, color)}</div>
        <div style="flex:1;min-width:0"><div class="hname-line"><b>${d.name}</b>${s.team.includes(d.id) ? `<span class="inteam">出戰</span>` : ""}</div>
        <div class="meta">${badges} <span class="hstars">${stars}</span></div>
        <div class="meta">Lv ${h.level}/${levelCap(h)} ・ 境界 ${h.rank} ・ 戰力 ${fmt(Math.round(st.hp * 0.2 + st.atk * 2.4 + st.def * 1.5))}</div></div></div>${detail}</div>`;
    }).join("");
  }

  private pSummon(): string {
    const s = this.se.state;
    const c = pullChances(s);
    const g = B.gacha;
    const pool = (r: string) => HEROES.filter((h) => h.rarity === r).map((h) => h.name).join("、");
    const featuredIds = ["h_chiyan", "h_yujian", "h_yaochi", "h_fenyu"];
    const feat = featuredIds.map((id) => heroById.get(id)!).filter(Boolean);
    const pityPct = Math.min(100, (s.gacha.sinceSSR / g.hardPity) * 100);
    const inSoftPity = s.gacha.sinceSSR + 1 >= g.softStart;
    return `<div class="card gacha-banner">
        <div class="gb-art">${feat.map((h) => `<div class="gb-hero" style="--fc:${FACTION_COLOR[h.faction]}"><img src="${art("heroes", h.id)}" alt="${esc(h.name)}" title="${esc(h.name)}"></div>`).join("")}</div>
        <div class="gb-overlay">
          <div class="gb-tag">跨界萬神・佛道神魔・希臘北歐埃及高天原</div>
          <h3>諸天萬神祈願神壇（${HEROES.length} 位神明）</h3>
          <div class="gb-stats">
            <div class="gb-stat"><small>持有天命符</small><b>${s.ticket}</b></div>
            <div class="gb-stat"><small>SSR 保底</small><b>${s.gacha.sinceSSR}/${g.hardPity}</b></div>
            <div class="gb-stat"><small>當前 SSR 率</small><b>${(c.ssr * 100).toFixed(1)}%</b></div>
          </div>
        </div>
      </div>
      <div class="card gacha-act">
        <div class="pity-head"><span>SSR 保底進度${inSoftPity ? ` <em class="pity-soft">軟保底機率提升中</em>` : ""}</span><b>${s.gacha.sinceSSR} / ${g.hardPity}</b></div>
        <div class="pity"><i style="width:${pityPct}%"></i></div>
        <div class="bar big1"><button class="primary grow" data-act="pull1" ${s.ticket < 1 ? "disabled" : ""}>單抽（1 符）</button><button class="gold grow" data-act="pull10" ${s.ticket < 10 ? "disabled" : ""}>✨ 十連祈願</button></div>
        <div class="bar"><button class="small grow" data-act="pullall" ${s.ticket < 1 ? "disabled" : ""}>⚡ 一次用光（${Math.min(100, s.ticket)} 抽）</button></div>
        <details class="compact-det" style="margin-top:8px"><summary>機率與神明卡池（累計 ${s.gacha.total} 抽）</summary>
          <div class="meta" style="margin-top:6px">第 ${g.hardPity} 抽必得 SSR（第 ${g.softStart} 抽起每抽 +${Math.round(g.softStep * 100)}%）；每 ${g.srGuaranteeEvery} 抽必得 SR；重複自動轉碎片（R ${B.dupShards.R}／SR ${B.dupShards.SR}／SSR ${B.dupShards.SSR}）。</div>
          <div class="pool-list">
            <div class="pool-row"><span class="badge b-SSR">SSR</span><span>${pool("SSR")}</span></div>
            <div class="pool-row"><span class="badge b-SR">SR</span><span>${pool("SR")}</span></div>
            <div class="pool-row"><span class="badge b-R">R</span><span>${pool("R")}</span></div>
          </div>
        </details>
      </div>`;
  }

  /** 商店: the gold sink — gold buys dew / tickets / gear, a few per day */
  private shopSig = "";
  private shopCard(): string {
    const s = this.se.state; const now = this.clock();
    if (!shopUnlocked(s)) return `<div class="card"><h3>商店</h3><div class="meta">通關第 5 關後開放：把閒置靈石換成仙露、天命符和法器，每日限購。</div></div>`;
    const rows = SHOP.map((it) => {
      const left = leftToday(s, now, it); const price = itemPrice(s, it);
      const ex = left ? null : extraPrice(s, now, it);
      if (ex !== null) {
        return `<div class="shoprow"><div><b>${it.name}</b><div class="meta">${it.dew ? `仙露 +${fmt(itemDew(s, it))}` : it.desc}　今日限購已買完，可以加購，每多買一次價格翻倍</div></div>
        <button class="small" data-act="shopbuy" data-id="${it.id}" ${s.gold >= ex ? "" : "disabled"}>加購 ${fmt(ex)} 靈石</button></div>`;
      }
      return `<div class="shoprow"><div><b>${it.name}</b><div class="meta">${it.dew ? `仙露 +${fmt(itemDew(s, it))}` : it.desc}　今日剩 ${left}/${it.limit}</div></div>
        <button class="small ${s.gold >= price && left ? "gold" : ""}" data-act="shopbuy" data-id="${it.id}" ${left && s.gold >= price ? "" : "disabled"}>${left ? `${fmt(price)} 靈石` : "售完"}</button></div>`;
    }).join("");
    const any = SHOP.some((it) => leftToday(s, now, it) > 0 && s.gold >= itemPrice(s, it));
    return `<div class="card"><h3>商店</h3><div class="meta">價格依你的放置收益浮動，每天 UTC 0 點（台灣 08:00）重置限購。</div>${rows}
      <div class="bar big1"><button class="gold grow" data-act="shopall" ${any ? "" : "disabled"}>⚡ 一鍵購買</button></div></div>`;
  }

  private pGear(): string {
    const s = this.se.state;
    const eqUids = new Set(Object.values(s.equipped).flatMap((m) => Object.values(m)));
    const items = s.gear.filter((g) => this.gearFilter === "all" || g.slot === this.gearFilter)
      .sort((a, b) => b.tier - a.tier || b.level - a.level);
    const sel = s.gear.find((g) => g.uid === this.selGear) ?? null;
    const team = s.team.filter(Boolean) as string[];
    const eqRow = team.map((id) => {
      const d = heroById.get(id)!;
      return `<div class="meta">${d.name}：${GEAR.slots.map((sl) => {
        const uid = s.equipped[id]?.[sl]; const g = uid != null ? s.gear.find((x) => x.uid === uid) : null;
        return g ? `<span class="badge" style="background:var(--${["r", "r", "sr", "sr", "ssr"][g.tier]})">${GEAR.slotNames[sl]}${B.tierNames[g.tier]}+${g.level}</span>` : `<span class="badge" style="background:#444;color:#aaa">${GEAR.slotNames[sl]}空</span>`;
      }).join("")}</div>`;
    }).join("");
    let detail = "";
    if (sel) {
      const cost = B.gearLevelCost(sel.tier, sel.level);
      const maxed = sel.level >= B.gearLevelCap(sel.tier);
      const tr = GEAR_SET_TRAITS[sel.set];
      const rfCost = reforgeGearCost(sel);
      const rfBtns = sel.tier >= 1
        ? `<div class="pickrow"><span class="meta">重鑄套裝（${fmt(rfCost)} 靈石）：</span>${GEAR.sets.filter((x) => x.id !== sel.set).map((x) => `<button class="small" data-act="greforge" data-id="${x.id}" ${s.gold < rfCost ? "disabled" : ""}>轉「${x.name}」</button>`).join("")}</div>`
        : "";
      detail = `<div class="card"><h3>${this.gearName(sel)} +${sel.level}</h3>
        <div class="meta">${setById.get(sel.set)!.name}套裝・${GEAR.slotNames[sel.slot]}　主屬性 ${STAT_NAME[B.gearSlotMain[sel.slot]]} +${(gearMainValue(sel) * 100).toFixed(1)}%　等級上限 ${B.gearLevelCap(sel.tier)}</div>
        ${tr ? `<div class="meta" style="margin-top:3px">2件：${esc(tr.twoDesc)}｜4件：${esc(tr.fourDesc)}</div>` : ""}
        <div class="pickrow"><button class="small" data-act="gup" ${maxed ? "disabled" : ""}>強化（${fmt(cost)} 靈石）</button>
        <button class="small primary" data-act="gupmax" ${maxed ? "disabled" : ""}>強化到上限</button>
        <button class="small" data-act="gsmelt" ${eqUids.has(sel.uid) ? "disabled" : ""}>分解（+${fmt(smeltGold(sel))}）</button></div>
        ${rfBtns}
        <div class="pickrow">${team.map((id) => `<button class="small" data-act="gequip" data-id="${id}">裝備給 ${shortName(heroById.get(id)!.name)}</button>`).join("")}</div></div>`;
    }
    const merges = GEAR.slots.map((sl) => {
      const row = [0, 1, 2, 3].map((t) => {
        const n = s.gear.filter((g) => g.slot === sl && g.tier === t && !eqUids.has(g.uid)).length;
        return `<button class="small" data-act="gmerge" data-id="${sl}:${t}" ${n < B.gearMergeCount ? "disabled" : ""}>${B.tierNames[t]}→${B.tierNames[t + 1]} ${n}/${B.gearMergeCount}</button>`;
      }).join("");
      return `<div class="meta">${GEAR.slotNames[sl]}合成</div><div class="pickrow">${row}</div>`;
    }).join("");
    return `<div class="card"><h3>法器　${s.gear.length}/${B.gearCap}</h3>${eqRow}
      <div class="bar"><button class="gold small" data-act="gauto">一鍵最佳裝備</button><button class="primary small" data-act="gwornup">穿戴全強化</button><button class="small" data-act="gmergeall">一鍵合成</button></div>
      <div class="bar"><span class="meta">批量分解（不含穿戴中）：</span>${[0, 1, 2].map((t) => `<button class="small" data-act="gsmeltbulk" data-id="${t}">${B.tierNames[t]}以下</button>`).join("")}</div>
      <div class="bar">
      ${(["all", ...GEAR.slots] as const).map((f) => `<button class="small ${this.gearFilter === f ? "primary" : ""}" data-act="gfilter" data-id="${f}">${f === "all" ? "全部" : GEAR.slotNames[f]}</button>`).join("")}</div></div>
      ${detail}
      <div class="grid">${items.map((g) => `<div class="item t${g.tier} ${g.uid === this.selGear ? "sel" : ""}" data-act="gsel" data-id="${g.uid}">
        ${pic("gear", `${g.set}_${g.slot}`, GEAR.slotNames[g.slot])}<span class="lv">+${g.level}</span>${setById.get(g.set)!.name}${eqUids.has(g.uid) ? " ✔" : ""}</div>`).join("") || `<div class="meta" style="grid-column:1/-1">還沒有法器。擊敗敵人有機率掉落，離線也會累積。</div>`}</div>
      <div class="card"><h3>合成與三大套裝效果</h3>${merges}<div class="meta">3 件同部位同階（未裝備）合成 1 件高一階隨機套裝（靈階以上可重鑄套裝）。</div>
        ${Object.values(GEAR_SET_TRAITS).map((tr) => `<div class="meta"><b>${esc(tr.name)}</b>：2件 ${esc(tr.twoDesc)}；4件 ${esc(tr.fourDesc)}</div>`).join("")}</div>`;
  }

  private pPets(): string {
    const s = this.se.state;
    const pa = petAura(s);
    const pets = PETS.map((p) => {
      const st = s.pets[p.id];
      if (!st) return `<div class="card"><div class="hero-row locked">${pic("pets", p.id, p.name, "#c9a")}<div><b>${p.name}</b><div class="meta">通關第 ${p.unlock.stage} 關解鎖</div></div></div></div>`;
      const extra = Math.floor(st.level / B.petStarEvery);
      const v = p.base * (1 + B.petLevelGain * (st.level - 1)) * (1 + B.petStarGain * extra);
      return `<div class="card"><div class="hero-row">${pic("pets", p.id, p.name, "#c9a")}<div style="flex:1"><b>${p.name}</b> ${s.activePet === p.id ? "【出戰】" : ""}
        <div class="meta">熟練度 Lv ${st.level}/${B.petMaxLevel}　額外星 ${extra}/5（每 ${B.petStarEvery} 級）</div>
        <div class="meta">光環：${STAT_NAME[p.aura]} +${(v * 100).toFixed(1)}%</div>
        <div class="skill">${pic("skills", `pet_${p.id}`, p.skill.name, "#c9a")}<div><b>${p.skill.name}</b>（每 ${p.skill.cd}s）</div></div></div></div>
        <div class="pickrow"><button class="small" data-act="petup" data-id="${p.id}">培養（${B.petLevelCostDew(st.level)} 仙露）</button>
        <button class="small" data-act="petuse" data-id="${p.id}" ${s.activePet === p.id ? "disabled" : ""}>出戰</button></div></div>`;
    }).join("");
    const mounts = MOUNTS.map((m) => {
      const st = s.mounts[m.id];
      if (!st) return `<div class="card"><div class="hero-row locked">${pic("mounts", m.id, m.name, "#9cd")}<div><b>${m.name}</b><div class="meta">通關第 ${m.unlock.stage} 關解鎖</div></div></div></div>`;
      const v = B.mountBase + B.mountPerLevel * (st.level - 1);
      return `<div class="card"><div class="hero-row">${pic("mounts", m.id, m.name, "#9cd")}<div style="flex:1"><b>${m.name}</b>
        <div class="meta">Lv ${st.level}/${B.mountMaxLevel}　全隊攻擊／防禦／生命 +${(v * 100).toFixed(1)}%</div></div></div>
        <div class="pickrow"><button class="small" data-act="mountup" data-id="${m.id}">升級（${B.mountLevelCostDew(st.level)} 仙露）</button></div></div>`;
    }).join("");
    return `<div class="card"><h3>神獸</h3><div class="meta">${pa ? `目前光環：${STAT_NAME[pa.stat]} +${(pa.value * 100).toFixed(1)}%` : "通關第 10 關解鎖第一隻神獸"}。仙露來自通關與離線。</div>
      <div class="bar"><button class="primary grow" data-act="growpets">⚡ 神獸一鍵升級</button><button class="primary grow" data-act="growmounts">⚡ 坐騎一鍵升級</button></div></div>${pets}
      <div class="card"><h3>坐騎（全部坐騎加成疊加：${(mountBonus(s) * 100).toFixed(1)}%）</h3></div>${mounts}`;
  }

  /** 圖鑑・成就: progress bars read straight from the save; one button claims everything that is finished */
  private pCodex(): string {
    const s = this.se.state;
    const ready = readyGoals(s).length;
    const claimedCx = GOALS.filter((g) => g.group === "codex" && isClaimed(s, g.id)).length, totalCx = GOALS.filter((g) => g.group === "codex").length;
    const row = (g: Goal) => {
      const cur = goalProgress(s, g), done = isClaimed(s, g.id), can = !done && cur >= g.need;
      return `<div class="goal ${done ? "done" : can ? "ready" : ""}"><div class="gtxt"><b>${esc(g.name)}</b><div class="meta">${esc(g.desc)}　<span class="rw">${esc(rewardLine(g.reward).join("　"))}${g.group === "codex" ? `　攻血 +${(CODEX_BONUS_PER * 100).toFixed(2)}%` : ""}</span></div>
        <div class="gbar"><i style="width:${Math.min(100, (cur / g.need) * 100)}%"></i></div></div>
        <div class="gside"><span class="meta">${fmt(Math.min(cur, g.need))}/${fmt(g.need)}</span>${done ? `<span class="tick">✔ 已領</span>` : `<button class="small ${can ? "gold" : ""}" data-act="goalclaim" data-id="${g.id}" ${can ? "" : "disabled"}>領取</button>`}</div></div>`;
    };
    const sections = (group: Goal["group"]) => {
      const secs: string[] = []; for (const g of GOALS) if (g.group === group && !secs.includes(g.section)) secs.push(g.section);
      return secs.map((sec) => `<div class="card"><h3>${esc(sec)}</h3>${GOALS.filter((g) => g.group === group && g.section === sec).map(row).join("")}</div>`).join("");
    };
    return `<div class="card"><h3>圖鑑・成就</h3>
      <div class="meta">神明圖鑑：集齊同門神明領獎勵，每領一項全隊永久攻擊／生命 +${(CODEX_BONUS_PER * 100).toFixed(2)}%（目前 +${(codexBonus(s) * 100).toFixed(2)}%，已領 ${claimedCx}/${totalCx}；輪迴不會歸零）。妖物圖鑑與成就只給資源；成就看歷史紀錄（舊存檔也算），妖物擊殺數從 v6 起累計。</div>
      <div class="bar big1"><button class="gold grow" data-act="goalall" ${ready ? "" : "disabled"}>⚡ 一鍵領取（${ready} 項）</button></div></div>
      <div class="sechead">神明圖鑑</div>${sections("codex")}<div class="sechead">妖物圖鑑</div>${sections("bestiary")}<div class="sechead">成就</div>${sections("achieve")}`;
  }

  /** 香火: the uncapped 靈石 sink after the story */
  private incenseCard(): string {
    const s = this.se.state;
    if (!incenseUnlocked(s)) return "";
    const lv = s.prestige.incense ?? 0, cost = incenseDue(s), merit = s.prestige.merit ?? 0, full = B.incenseCost(lv);
    const now = ((Math.pow(B.incenseStep, lv) - 1) * 100).toFixed(1);
    const meritLine = merit > 0 ? `<div class="meta">香火功德 ${fmt(merit)} / ${fmt(full)}（${Math.floor((merit / full) * 100)}%），下一級只要再 ${fmt(cost)} 靈石。</div>` : "";
    return `<div class="card"><h3>香火（Lv${lv}）</h3>
      <div class="meta">用靈石供香火，沒有上限：每級全體神明攻擊、生命再 ×${B.incenseStep}（目前 +${now}%），下一級 ${fmt(cost)} 靈石，每級貴 ${Math.round((B.incenseGrowth - 1) * 100)}%。輪迴不會歸零。輪迴時剩下的靈石有一半會化為香火功德，所有神明都滿星後，「一鍵養成」也會把多出的仙露供奉成功德。</div>${meritLine}
      <div class="bar"><button class="small" data-act="incense" ${s.gold < cost ? "disabled" : ""}>上香一次（${fmt(cost)}）</button><button class="gold grow" data-act="incenseall" ${s.gold < cost ? "disabled" : ""}>⚡ 用光靈石上香</button></div></div>`;
  }

  private pPrestige(): string {
    const s = this.se.state;
    const talents = TALENTS.map((t) => {
      const lv = s.prestige.talents[t.id] ?? 0;
      return `<div class="talent"><div><b>${t.name}</b> Lv${lv}/${t.max}<div class="meta">${t.desc}</div></div>
        <button class="small" data-act="talent" data-id="${t.id}" ${lv >= t.max ? "disabled" : ""}>${lv >= t.max ? "滿" : `${B.talentCost(lv)} 道果`}</button></div>`;
    }).join("");
    const rate = idleRatePerHour(s, Math.max(1, s.cleared));
    return `<div class="card" style="padding:0;overflow:hidden">
      <div class="mode-hero" style="background-image:url('${art("ui", "logo")}')"><span>破境飛昇・永久道果</span><h3>輪迴・渡劫重修</h3></div>
      <div style="padding:10px 12px 12px">
      <div class="meta">通關第 ${B.prestigeMinStage} 關後可輪迴：保留神明、星級、法器、神獸與坐騎，獲得道果強化永久「天命」。<br>
      道果之力：全隊攻血靈石 +${(daoPower(s) * 100).toFixed(0)}% ・ 已輪迴 ${s.prestige.count} 次。</div>
      <div class="meta">${this.daoLine(s)}</div>
      <div class="bar"><button class="primary grow" data-act="prestige" ${canPrestige(s) && pendingDao(s) > 0 ? "" : "disabled"}>輪迴重修${pendingDao(s) > 0 ? `（+${pendingDao(s)} 道果）` : ""}</button></div></div></div>
      <div class="card"><h3>天命（持有道果 ${s.dao}）</h3>${TALENTS.every((t) => (s.prestige.talents[t.id] ?? 0) >= t.max) ? `<div class="meta">天命都點滿了；沒花的道果一樣算進道果之力，輪迴照樣變強。</div>` : ""}<div class="bar"><button class="primary grow" data-act="talentall" ${s.dao < 1 ? "disabled" : ""}>⚡ 一鍵購買天命（輪流升級）</button></div>${talents}</div>
      ${this.incenseCard()}
      <div class="card"><h3>離線收益</h3><div class="meta">離線上限 ${offlineCapHours(s)} 小時，效率 ${B.offlineEfficiency * 100}%。每小時約：靈石 ${fmt(rate.gold)}、仙露 ${rate.dew}、天命符 ${rate.ticket.toFixed(1)}、法器 ${rate.gear} 件。快速巡遊一次 = ${B.quickClaimHours} 小時（以 100% 效率結算，不受離線效率影響；每日 ${quickMax(s, this.clock())} 次）。</div></div>`;
  }

  // ---------------------------------------------------------------- 佈陣 (formation)
  private fmSel: number | null = null;
  private dragAt = -1e9;

  /** where seat i is drawn on the board, in % of the board (front row on the right, facing the enemy) */
  private seatXY(i: number): { x: number; y: number; depth: number | null } {
    const f = formationOf(this.se.state.formation);
    if (!f.pos) return { x: 84 - i * 17, y: 50, depth: null };
    const p = f.pos[i] as { depth: number; lane: number };
    return { x: [76, 47, 18][p.depth] as number, y: 15 + p.lane * 31, depth: p.depth }; // half lanes (0.5, 1.5) one card apart, not overlapping
  }

  private pFormation(): string {
    const s = this.se.state; const f = formationOf(s.formation);
    const cards = FORMATIONS.map((fm) => {
      const open = isUnlocked(s, fm);
      return `<button class="fm-card ${fm.id === f.id ? "on" : ""} ${open ? "" : "lock"}" data-act="fmset" data-id="${fm.id}"><b>${fm.name}</b><small>${open ? esc(fm.tip) : `🔒 通關第 ${fm.unlock} 關`}</small></button>`;
    }).join("");
    const nodes = [0, 1, 2, 3, 4].map((i) => {
      const id = s.team[i] ?? null; const d = id ? heroById.get(id) : null; const { x, y, depth } = this.seatXY(i);
      const fit = d && f.pos && roleFit(d.role, depth as number);
      return `<div class="node ${d ? "has" : ""} ${f.pos && i === f.eye ? "eye" : ""} ${this.fmSel === i ? "sel" : ""}" data-act="fmnode" data-id="${i}" style="left:${x}%;top:${y}%">
        ${f.pos && i === f.eye ? `<span class="eyeb">陣眼</span>` : ""}${d ? pic("heroes", d.id, d.name, FACTION_COLOR[d.faction]) : "＋"}
        <span class="tag">${d ? esc(shortName(d.name)) : "空位"}${fit ? " ✓" : ""}</span></div>`;
    }).join("");
    const cols = f.pos ? [["前排", 76], ["中排", 47], ["後排", 18]].map(([n, x]) => `<span class="col-l" style="left:${x}%">${n}</span>`).join("")
      + ["上路", "中路", "下路"].map((n, l) => `<span class="lane-band" style="top:${15 + l * 31}%"><i>${n}</i></span>`).join("") : `<span class="col-l" style="left:50%">依序站位：前方為前排，末 1～2 位為後排</span>`;
    const lanes = seatLanes(f, [0, 1, 2, 3, 4].map((i) => !!s.team[i]));
    const nm = (i?: number) => { const h = i != null ? heroById.get(s.team[i] as string) : undefined; return h ? shortName(h.name) : ""; };
    const laneNote = (i: number): string => {
      if (!f.pos) return "";
      const { front, behind } = lanes[i] ?? {}; const depth = (f.pos[i] as { depth: number }).depth;
      if (f.draw && i === f.eye) return `箭頭：近戰妖物都衝著你打${behind != null ? `，重擊會穿透到身後的${nm(behind)}` : ""}`;
      if (front != null) return `${nm(front)}在前面替你擋近戰；重擊妖物打${nm(front)}時會穿透到你`;
      if (depth > 0) return f.draw ? "這一路前面沒人：箭頭倒下後近戰妖物會直接打你" : "這一路前面沒人擋：近戰妖物會直接打你";
      return behind != null ? `你在前面幫身後的${nm(behind)}擋近戰` : "";
    };
    const report = s.team.map((id, i) => {
      if (!id) return "";
      const d = heroById.get(id)!; const m = seatMods(f, i, d.role); const ln = laneNote(i);
      return `<div class="meta"><b>${esc(d.name)}</b>（${ROLE_NAME[d.role]}）${f.pos ? `：${esc(describeMods(m.mods) || "沒有加成")}${m.notes.length ? `<br><small>${m.notes.map(esc).join("・")}</small>` : ""}${ln ? `<br><small class="lane-n">⚔ ${esc(ln)}</small>` : ""}` : ""}</div>`;
    }).join("");
    const inTeam = new Set(s.team);
    const bench = Object.keys(s.heroes).map((id) => {
      const d = heroById.get(id)!;
      return `<div class="item ${inTeam.has(id) ? "used" : ""}" data-act="fmbench" data-id="${id}">${pic("heroes", id, d.name, FACTION_COLOR[d.faction])}${esc(shortName(d.name))}<br>${ROLE_NAME[d.role]}</div>`;
    }).join("");
    const selHero = this.fmSel != null && s.team[this.fmSel];
    return `<div class="fmwrap"><div class="fmhead"><h3>佈陣：${f.name}</h3><div class="pickrow"><button class="small gold" data-act="bestteam" title="用模擬戰鬥挑出最適合下一關的五位神明、陣法與戰術，並排好站位">⚡ 最佳陣容</button><button class="small primary" data-act="fmarr">一鍵最佳站位</button>${selHero ? `<button class="small" data-act="fmoff">移出</button>` : ""}</div></div>
      <div class="board ${f.pos ? "" : "flat"}">${cols}<span class="enemy-hint">敵 方</span>${nodes}</div>
      <div class="meta fmhint">點一個座位再點另一個（或拖曳）互換；點下方神明放進選中的座位。✓＝站得適合自己的職責。</div>
      <div class="meta">${esc(f.desc)}</div>
      <div class="fm-list">${cards}</div>
      <div class="sub">站位效果</div>${report}
      <div class="sub">神明（灰色＝已在隊伍）</div><div class="bench">${bench}</div></div>`;
  }

  private fmApply(change: () => { ok: boolean; msg?: string }, okMsg?: string, sameMsg?: string): void {
    const key = () => { const s = this.se.state; return [s.team.join("|"), s.formation, s.tactic.focus].join("#"); };
    const before = key();
    const r = change();
    if (!r.ok) { this.toast((r as { msg: string }).msg); return; }
    this.fmSel = null;
    if (key() === before) { if (sameMsg) this.toast(sameMsg); this.renderPanel(); return; }
    if (okMsg) this.toast(okMsg);
    if (this.se.challenge) this.toast("挑戰進行中：新站位從下一場開始生效");
    this.se.restartBattle(); this.afterAct();
  }

  /** drag a hero from one seat onto another seat of the board */
  private bindDrag(): void {
    document.addEventListener("pointerdown", (e) => {
      const n = (e.target as HTMLElement).closest(".node.has") as HTMLElement | null;
      if (!n || e.button > 0) return;
      const from = Number(n.dataset.id); const sx = e.clientX, sy = e.clientY; const pid = e.pointerId;
      let ghost: HTMLElement | null = null;
      const move = (m: PointerEvent) => {
        if (m.pointerId !== pid) return;
        if (!ghost && Math.hypot(m.clientX - sx, m.clientY - sy) > 8) {
          ghost = n.cloneNode(true) as HTMLElement; ghost.classList.add("ghost"); ghost.removeAttribute("data-act");
          ghost.style.left = ""; ghost.style.top = ""; document.body.appendChild(ghost);
        }
        if (!ghost) return;
        ghost.style.left = `${m.clientX - 32}px`; ghost.style.top = `${m.clientY - 38}px`;
        document.querySelectorAll(".node.drop").forEach((x) => x.classList.remove("drop"));
        (document.elementFromPoint(m.clientX, m.clientY)?.closest(".node") as HTMLElement | null)?.classList.add("drop");
      };
      const up = (u: PointerEvent) => {
        if (u.pointerId !== pid) return;
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
        document.querySelectorAll(".node.drop").forEach((x) => x.classList.remove("drop"));
        if (!ghost) return;
        ghost.remove(); this.dragAt = performance.now();
        if (u.type === "pointercancel") return; // a cancelled gesture never swaps
        const to = document.elementFromPoint(u.clientX, u.clientY)?.closest(".node") as HTMLElement | null;
        if (to && Number(to.dataset.id) !== from) this.fmApply(() => swapTeamSlots(this.se.state, from, Number(to.dataset.id)));
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    });
  }

  // ---------------------------------------------------------------- actions
  private onClick(e: MouseEvent): void {
    if (performance.now() - this.dragAt < 350) return; // the click that ends a drag
    const t = (e.target as HTMLElement).closest("[data-act]") as HTMLElement | null;
    if (!t) { if ((e.target as HTMLElement).classList.contains("modal")) this.closeModal(); return; }
    const act = t.dataset.act!; const id = t.dataset.id ?? "";
    const s = this.se.state;
    const res = (r: { ok: boolean; msg?: string }, okMsg?: string) => { if (!r.ok) this.toast((r as { msg: string }).msg); else if (okMsg) this.toast(okMsg); this.afterAct(); };
    switch (act) {
      case "tab": this.setTab(id as Tab); break;
      case "rostersub": this.rosterSub = id as RosterSub; this.renderPanel(); break;
      case "trialsub": this.trialSub = id as TrialSub; this.renderPanel(); break;
      case "summonsub": this.summonSub = id as SummonSub; this.root.querySelector("#mallbtn")?.classList.toggle("on", this.summonSub === "mall"); this.renderPanel(); break;
      case "archivesub": this.archiveSub = id as ArchiveSub; this.renderPanel(); break;
      case "focus": if (t.closest("#modal")) this.closeModal(); this.setFocus(this.root.dataset.focus !== "1"); break;
      case "speed": this.speed = this.speed >= (perks(s).speed4 ? 4 : 3) ? 1 : this.speed + 1; this.hudBattleBar(); break;
      case "riftopen": if (t.closest("#modal")) this.closeModal(); if (this.root.dataset.focus === "1") this.setFocus(false); this.ps.sub = "rift"; this.setTab("mode"); break;
      case "hordeopen": if (t.closest("#modal")) this.closeModal(); if (this.root.dataset.focus === "1") this.setFocus(false); this.ps.sub = "horde"; this.setTab("mode"); break;
      case "puzzleopen": if (t.closest("#modal")) this.closeModal(); if (this.root.dataset.focus === "1") this.setFocus(false); this.ps.sub = "puzzle"; this.setTab("mode"); break;
      case "autocast": this.se.autoCast = !this.se.autoCast; this.se.battle.autoCast = this.se.autoCast; if (!this.se.autoCast) this.manualCastUsed = true; this.hudBattleBar(); break;
      case "fx": this.view.effects = !this.view.effects; this.hudBattleBar(); break;
      case "auto": s.autoPush = !s.autoPush; s.wallRetry = null; if (s.autoPush && s.stage <= s.cleared) { challengeNext(s); this.se.restartBattle(); } this.afterAct(); break;
      case "agenda": {
        if (id === "summon") { this.setTab("summon"); break; }
        this.ps.sub = id as PanelState["sub"]; this.setTab("mode"); break;
      }
      case "challenge": challengeNext(s); this.se.restartBattle(); this.afterAct(); break; // afterAct redraws the puzzle card for the new stage
      case "quick": {
        const r = claimQuick(s, this.clock(), this.se.rng);
        if (r.ok) this.showOffline(r.value, "快速巡遊"); else this.toast(r.msg);
        this.afterAct(); break;
      }
      case "fmset": {
        // a new formation re-seats the team too: its 陣眼 and lanes sit elsewhere, and the old seats left it 19–39% weaker in
        // playtester B's sims (round 17), so it looked worse than it was
        const was = s.formation; const r = setFormation(s, id);
        if (r.ok && was !== id) { arrangeBest(s); this.fmSel = null; this.toast(`陣法：${formationOf(id).name}，已重排站位`); this.se.restartBattle(); this.afterAct(); } else if (!r.ok) this.toast(r.msg);
        break;
      }
      case "fmnode": {
        const i = Number(id);
        if (this.fmSel === null || this.fmSel === i) { this.fmSel = this.fmSel === i ? null : i; this.renderPanel(); }
        else { const a = this.fmSel; this.fmApply(() => swapTeamSlots(s, a, i)); };
        break;
      }
      case "fmbench": {
        const at = this.fmSel ?? s.team.findIndex((x) => !x);
        if (at < 0) { this.toast("隊伍滿了：先點一個座位，再點要換上的神明"); break; }
        this.fmApply(() => setTeamSlot(s, at, id)); break;
      }
      case "fmoff": if (this.fmSel != null) { const a = this.fmSel; this.fmApply(() => setTeamSlot(s, a, null)); }; break;
      // round 20: pressed twice with no change and no word, it read as a dead button
      case "fmarr": this.fmApply(() => arrangeBest(s), "已用模擬戰鬥排出最佳站位", "現在的站位已經是模擬裡最好的，不用再換"); break;
      case "bestteam": { this.closeModal(); let m = ""; this.fmApply(() => { const r = applyBestTeam(s); m = r.msg; return r; }); if (m) this.toast(m); break; }
      case "slotpick": this.pickHero(Number(id)); break;
      case "slotset": { const [slot, hid] = id.split(":"); const r = setTeamSlot(s, Number(slot), hid === "-" ? null : (hid as string)); if (!r.ok) { this.toast(r.msg); break; } this.closeModal(); this.se.restartBattle(); this.afterAct(); break; }
      case "expand": this.expandedHero = this.expandedHero === id ? null : id; this.renderPanel(); break;
      case "lvup": res(levelUpHero(s, id)); break;
      case "lvup10": res(levelUpHero(s, id, 10)); break;
      case "rank": res(rankUpHero(s, id), "境界突破！"); break;
      case "star": res(starUpHero(s, id), "升星成功！"); break;
      case "refine": { const r = refineShards(s, id); if (r.ok) { this.toast(`煉魂成功：碎片 +${r.value}`); this.afterAct(); } else this.toast(r.msg); break; }
      case "setstance": {
        const [hid, stRaw] = id.split(":");
        const st = Number(stRaw) as 0 | 1 | 2;
        const r = setHeroStance(s, hid as string, st);
        if (r.ok) {
          const b = heroBuildOf(hid as string);
          const nm = st === 0 ? "正宗本源" : b.stances[st - 1]!.name;
          this.toast(`心法切換：${heroById.get(hid as string)?.name ?? hid} →「${nm}」`);
          this.se.restartBattle();
          this.afterAct();
        } else this.toast(r.msg);
        break;
      }
      case "resethero": {
        const pv = resetHeroPreview(s, id);
        if (!pv) { this.toast("此神明已是 1 級 0 階"); break; }
        const nm = heroById.get(id)?.name ?? id;
        if (confirm(`確定將「${nm}」返本歸元（重設為 1 級 0 階）？\n將返還：靈石 +${fmt(pv.gold)}${pv.dew ? `、仙露 +${fmt(pv.dew)}` : ""}（星級、碎片、法器與心法保留）。`)) {
          const r = resetHero(s, id);
          if (r.ok) { this.toast(`返本歸元完成：靈石 +${fmt(r.value.gold)}${r.value.dew ? `、仙露 +${fmt(r.value.dew)}` : ""}`); this.se.restartBattle(); this.afterAct(); }
          else this.toast(r.msg);
        }
        break;
      }
      case "greforge": {
        if (this.selGear != null) {
          const r = reforgeGearSet(s, this.selGear, id);
          if (r.ok) { this.toast(`法器重鑄完成：已轉為「${r.value}套裝」`); this.afterAct(); }
          else this.toast(r.msg);
        }
        break;
      }
      case "pull1": this.doSummon(1); break;
      case "pull10": this.doSummon(10); break;
      case "gsel": this.selGear = Number(id); this.renderPanel(); break;
      case "gfilter": this.gearFilter = id as Slot | "all"; this.renderPanel(); break;
      case "gup": if (this.selGear != null) res(upgradeGear(s, this.selGear)); break;
      case "gsmelt": if (this.selGear != null) { res(smeltGear(s, this.selGear)); this.selGear = null; this.renderPanel(); } break;
      case "gequip": if (this.selGear != null) res(equipGear(s, id, this.selGear), "已裝備"); break;
      case "gauto": { const n = autoEquip(s); this.toast(n ? `為隊伍換上更好的法器 ${n} 件` : "身上已經是最好的法器"); this.afterAct(); break; }
      case "gmerge": { const [sl, tier] = id.split(":"); const r = mergeGear(s, sl as Slot, Number(tier), this.se.rng); if (r.ok) this.selGear = r.value.uid; res(r, "合成成功！"); break; }
      case "petup": res(levelUpPet(s, id)); break;
      case "petuse": res(setActivePet(s, id), "神獸出戰"); this.se.restartBattle(); break;
      case "mountup": res(levelUpMount(s, id)); break;
      case "talent": res(buyTalent(s, id)); break;
      case "incense": res(offerIncense(s)); break;
      case "tacfocus": { const r = setTactic(s, { focus: id as FocusPolicy }); if (r.ok) { this.se.battle.tactic = { ...s.tactic }; this.afterAct(); } else this.toast(r.msg); break; }
      case "goalclaim": { const r = claimGoal(s, id); if (r.ok) this.toast(`<b>領取成功</b>${r.lines.map((l) => `<span>${esc(l)}</span>`).join("")}`, 2600, true); else this.toast(r.msg); this.afterAct(); break; }
      case "goalall": { const r = claimAllGoals(s); this.bulk("一鍵領取", r.ok ? { ok: true, lines: r.lines } as BulkReport : { ok: false, lines: [r.msg] } as BulkReport); break; }
      case "shopbuy": { const r = buy(s, this.clock(), id, this.se.rng); if (r.ok) this.toast(`<b>購買成功</b>${r.lines.map((l) => `<span>${esc(l)}</span>`).join("")}`, 2400, true); else this.toast(r.msg); this.afterAct(); break; }
      case "shopall": { const r = buyAll(s, this.clock(), this.se.rng); this.bulk("一鍵購買", r.ok ? { ok: true, lines: r.lines } as BulkReport : { ok: false, lines: [r.msg] } as BulkReport); break; }
      case "growpol": this.growPolicy = id as GrowPolicy; this.growGainAt = -1e9; this.hud(); this.renderPanel(); break;
      case "advchoice": {
        const r = resolveAdventure(s, id, this.clock(), this.se.rng);
        if (!r.ok) this.toast(r.msg); else { this.toast(`<b>奇遇抉擇</b>${r.value.map((x) => `<span>${esc(x)}</span>`).join("")}`, 3600, true); this.se.save(); this.se.restartBattle(); this.renderPanel(); }
        break;
      }
      case "oneclickgrow": this.bulk(`一鍵養成（${GROW_POLICY_NAME[this.growPolicy]}）`, oneClickGrow(s, this.growPolicy)); break;
      case "oneclickdaily": this.bulk("一鍵日常", oneClickDaily(s, this.clock(), this.se.rng)); break;
      case "growteam": this.bulk("全隊一鍵升級", growHeroes(s, "team")); break;
      case "growall": this.bulk("全部神明一鍵升級", growHeroes(s, "all")); break;
      case "growhero": {
        const r = growHero(s, id);
        this.bulk("一鍵養成", r);
        if (r.ok) {
          const grownLv = s.heroes[id]?.level ?? 1;
          const lowFront = s.team.slice(0, 2).find((fid) => fid && fid !== id && (s.heroes[fid]?.level ?? 1) <= grownLv - 15);
          if (lowFront) this.toast(`⚠ 提醒：前排「${heroById.get(lowFront)?.name ?? lowFront}」等級落後較多，建議改用「出戰隊伍升級」均衡培養，或點「返本歸元」重配資源`, 4200);
        }
        break;
      }
      case "catchup": this.bulk("傳功", catchUpHero(s, id)); break;
      case "bestgods": { this.closeModal(); let m = ""; this.fmApply(() => { const r = applyBestGods(s); m = r.msg; return r; }); if (m) this.toast(m); break; }
      case "autoplan": if (s.autoPlanOff) delete s.autoPlanOff; else s.autoPlanOff = true; this.afterAct(); break;
      case "simplan": {
        if (t instanceof HTMLButtonElement) { t.disabled = true; t.textContent = "模擬中…"; }
        const stage = s.cleared + 1;
        // about half a second of fights: let the button repaint first
        // then the bench: a god worth 傳功＋煉魂 first (another second of fights, only while today's gods still lose some)
        setTimeout(() => { const p = bestPlan(this.se.state); const train = benchPlan(this.se.state, p) ?? undefined; this.plan = { ...p, train, key: this.planKey(stage) }; this.renderPanel(); }, 30);
        break;
      }
      case "trainplan": {
        const p = this.planFor(s.cleared + 1);
        if (!p?.train) { this.renderPanel(); break; }
        const tr = p.train;
        let m = ""; this.fmApply(() => { const g = trainBench(s, tr.id); const r = applyPlan(s, tr.plan); m = [g.ok ? g.lines.join("，") : "", r.msg].filter(Boolean).join("；"); return r; }); if (m) this.toast(m);
        break;
      }
      case "applyplan": {
        const p = this.planFor(s.cleared + 1);
        if (!p) { this.renderPanel(); break; }
        this.keepUndo(s.cleared + 1);
        let m = ""; this.fmApply(() => { const r = applyPlan(s, p.best); m = r.msg; if (this.undo) this.undo.after = this.setupKey(); return r; }); if (m) this.toast(m);
        break;
      }
      case "undoplan": {
        const u = this.undo;
        if (!u) { this.renderPanel(); break; }
        this.undo = null;
        this.fmApply(() => {
          s.team = [...u.team]; s.equipped = teamGear(s, u.team); s.formation = u.formation; s.tactic = { ...s.tactic, focus: u.focus };
          return { ok: true };
        }, "已改回原本的陣容、陣法和戰術");
        break;
      }
      case "catchupfield": { const seat = catchUpSeat(s, id); const r = catchUpHero(s, id); this.closeModal(); if (r.ok) { const out = seat ? s.team.find((x) => x && !seat.includes(x)) : undefined; if (seat) { s.team = seat; s.equipped = teamGear(s, seat); } const b = { msg: seat ? `${heroById.get(id)?.name ?? id}上場${out ? `，換下${heroById.get(out)?.name ?? out}` : ""}` : "還不夠強，先不換上場" }; this.toast(`${r.lines[0]}；${b.msg}`); this.se.save(); this.afterAct(); } else this.toast(r.lines[0] ?? "資源不足"); break; }
      case "pullall": {
        const { report, results } = summonAll(s, this.se.rng);
        if (!report.ok) { this.toast(report.lines[0] ?? "天命符不足"); break; }
        this.showPulls(results, report.lines); this.afterAct(); break;
      }
      case "gwornup": this.bulk("穿戴法器強化", upgradeWornGear(s)); break;
      case "gupmax": if (this.selGear != null) this.bulk("強化到上限", upgradeGearMax(s, this.selGear)); break;
      case "gmergeall": this.bulk("一鍵合成", mergeAll(s, this.se.rng)); break;
      case "gsmeltbulk": {
        const t = Number(id); const pv = smeltPreview(s, t);
        if (!pv.count) { this.toast("沒有可分解的法器"); break; }
        if (confirm(`分解 ${pv.count} 件「${B.tierNames[t]}以下」未穿戴法器，得 ${fmt(pv.gold)} 靈石。分解後無法復原，確定？`)) { this.selGear = null; this.bulk("批量分解", smeltBulk(s, t)); }
        break;
      }
      case "growpets": this.bulk("神獸一鍵升級", growPets(s)); break;
      case "growmounts": this.bulk("坐騎一鍵升級", growMounts(s)); break;
      case "talentall": this.bulk("一鍵購買天命", buyTalents(s)); break;
      case "incenseall": this.bulk("香火", offerIncenseAll(s)); break;
      case "refineteam": { const ids = s.team.filter((x): x is string => !!x && !!s.heroes[x]); this.bulk("仙露煉魂", refineTeam(s, ids, dewReserve(s, ids))); break; }
      case "quickall": this.bulk("一鍵巡遊", quickAll(s, this.clock(), this.se.rng)); break;
      case "prestige":
        // 靈石 is lost on rebirth but 香火 is kept: say so while the gold can still buy a level
        if (confirm(`輪迴後關卡、神明等級與境界、靈石會重置（神明、星級、法器、神獸坐騎、仙露、香火保留），可得 ${pendingDao(s)} 道果。${incenseUnlocked(s) && s.gold >= incenseDue(s) ? `\n\n你還有 ${fmt(s.gold)} 靈石，輪迴時只有一半會化為香火功德。先到「香火」上香可以全部換成永久加成。` : ""}確定？`)) {
          const r = prestige(s, s.playMs ?? 0); res(r, r.ok ? `輪迴完成，獲得 ${r.value} 道果` : undefined); this.se.restartBattle();
        }
        break;
      case "giveup": if (confirm(this.lastCh?.act === "towergo" ? "放棄這一層？爬塔不限次數，隨時可以重打。" : "放棄挑戰？今日次數不會退還。")) { this.se.abandonChallenge(); } break;
      case "close": if (performance.now() - this.modalAt > 400) this.closeModal(); break;
      default: {
        // a button inside a result box closes the box first, then does its job (e.g. 「下一層」 starts the next fight)
        if (t.closest("#modal")) this.closeModal();
        this.panelAct(act, id);
        break;
      }
    }
  }

  /** placeholder while the panels chunk is on its way; renders the panel again once it is here */
  private waitPanels(): string {
    void loadPanels().then(() => this.renderPanel(), (e) => { console.error(e); panelsReq = null; });
    return PANEL_WAIT;
  }

  /** a button inside one of the lazily loaded panels (or a result box that came from one) */
  private panelAct(act: string, id: string): void {
    const P = panelsMod;
    if (!P) { void loadPanels().then(() => this.panelAct(act, id), (e) => { console.error(e); panelsReq = null; }); return; }
    const had = this.se.challenge;
    if (P.eventAct(this.se, this.clock(), this.evPs, act, id, {
      toast: (m) => this.toast(m, 2800),
      result: (title, lines) => { this.modal(`<h2>${esc(title)}</h2><div class="kv" style="font-size:15px;margin:10px 0;grid-template-columns:1fr">${lines.map((l) => `<span>${esc(l)}</span>`).join("")}</div>`); this.afterAct(); },
      afterAct: () => this.afterAct(),
    })) return;
    if (P.strategyAct(act, id, {
      se: this.se, now: this.clock(), st: this.st, toast: (m) => this.toast(m, 2600), confirm: (m) => confirm(m),
      result: (title, lines) => { this.modal(`<h2>${esc(title)}</h2><div class="kv" style="font-size:15px;margin:10px 0;grid-template-columns:1fr">${lines.map((l) => `<span>${esc(l)}</span>`).join("")}</div>`); this.afterAct(); },
      rerender: () => this.afterAct(),
    })) { if (!had && this.se.challenge) this.lastCh = act === "duelgo" ? { act, id } : null; return; }
    if (P.mallAct(act, id, {
      se: this.se, now: this.clock(), ms: this.ms, toast: (m) => this.toast(m),
      result: (title, lines) => { this.modal(`<h2>${esc(title)}</h2><div class="kv" style="font-size:15px;margin:10px 0">${lines.map((l) => `<span>${esc(l)}</span>`).join("")}</div>`); this.afterAct(); },
      rerender: () => this.afterAct(),
    })) return;
    P.challengeAct(act, id, {
      se: this.se, now: this.clock(), ps: this.ps, toast: (m) => this.toast(m),
      result: (title, lines) => { this.modal(`<h2>${esc(title)}</h2><div class="kv" style="font-size:15px;margin:10px 0">${lines.map((l) => `<span>${esc(l)}</span>`).join("")}</div>`); this.afterAct(); },
      watch: () => { /* the stage is always visible: nothing to switch */ }, rerender: () => this.afterAct(),
    });
    // whatever starts a challenge replaces the last one: a 世界魔王 result used to offer the arena's 「再戰這位」 (playtest round 4)
    if (!had && this.se.challenge) { this.lastCh = act === "towergo" || act === "dggo" || act === "arenago" || act === "wkgo" || act === "riftfight" || act === "hordefight" || act === "pzgo" ? { act, id } : null; this.afterAct(); }
  }

  /** what the player last started, so the result box can offer 「再戰」 and 「下一層」 without a trip back through the menus */
  private lastCh: { act: string; id: string } | null = null;
  private challengeResult(r: { won: boolean; title: string; lines: string[]; neutral?: boolean }): void {
    const s = this.se.state, lc = this.lastCh;
    const acts: string[] = [];
    if (lc) {
      const again = (label: string, a: string, i: string) => acts.push(`<button class="${r.won ? "" : "primary"} grow" data-act="${a}" data-id="${i}">${label}</button>`);
      if (lc.act === "towergo") {
        const f = Number(lc.id);
        if (r.won && f === s.tower.best) acts.push(`<button class="primary grow" data-act="towergo" data-id="${f + 1}">下一層（第 ${f + 1} 層）</button>`);
        again(r.won ? "重打本層" : "再試一次", "towergo", lc.id);
      } else if (lc.act === "dggo") {
        const [d, lvs] = lc.id.split(":"); const lv = Number(lvs);
        if (r.won && lv === (s.dungeon.cleared[d as string] ?? 0) && lv < B.dungeonLevels) acts.push(`<button class="primary grow" data-act="dggo" data-id="${d}:${lv + 1}">下一層（第 ${lv + 1} 層）</button>`);
        again("再戰", "dggo", lc.id);
      } else if (lc.act === "arenago") again("再戰這位", "arenago", lc.id);
      else if (lc.act === "wkgo") { again("再挑戰一次", "wkgo", ""); if (weeklyReady(s, this.clock()).length) acts.push(`<button class="gold grow" data-act="wkclaimall">⚡ 領取分數獎勵</button>`); }
      else if (lc.act === "duelgo") acts.push(`<button class="primary grow" data-act="duelstart">再來一場論道</button>`);
    }
    // 秘境: after a fight the run goes on (pick a blessing, choose the next node) — one tap back to the map
    // only after a 秘境 fight itself: a tower or dungeon result should not offer the 秘境 map
    if (lc?.act === "riftfight") acts.unshift(`<button class="primary grow" data-act="riftopen">${s.rift.run ? "回到秘境地圖" : "查看秘境"}</button>`);
    if (lc?.act === "hordefight") acts.unshift(`<button class="primary grow" data-act="hordeopen">${s.horde?.run ? "回到魔潮（選印記／撤退）" : "查看魔潮無盡"}</button>`);
    if (lc?.act === "pzgo") {
      if (!r.won) acts.unshift(`<button class="primary grow" data-act="pzgo" data-id="${lc.id}">再試本殘局</button>`);
      acts.push(`<button class="grow" data-act="puzzleopen">回到神算殘局</button>`);
    }
    if (this.root.dataset.focus === "1") acts.push(`<button class="grow" data-act="focus">☰ 開啟面板</button>`); // the dock is hidden in 沉浸模式: give a way back to the claim / retry buttons
    // 挑戰模式戰報（世界王 / 塔 / 副本 / 競技場 / 魔潮 / 殘局）
    const rep = this.se.lastChallengeReport;
    let repHtml = "";
    if (rep && rep.heroes.length) {
      const top = Math.max(1, ...rep.heroes.map((u) => u.dealt));
      repHtml = `<details class="ch-rep" ${r.title.startsWith("世界王") ? "open" : ""}><summary>📊 本場戰鬥數據（${rep.time.toFixed(1)}s）</summary>
        <div class="ch-rep-list">${rep.heroes.map((u) => `<div class="ch-rep-row">
          <span class="cr-nm">${esc(shortName(u.name, 5))}${u.name === rep.mvp ? `<em class="mvp">MVP</em>` : ""}</span>
          <span class="cr-bar"><i style="width:${Math.round((u.dealt / top) * 100)}%"></i></span>
          <small>傷 ${fmt(u.dealt)} (${Math.round(u.share * 100)}%)${u.heal + u.shield > 0 ? `・護療 ${fmt(u.heal + u.shield)}` : ""}</small>
        </div>`).join("")}</div></details>`;
    }
    this.modal(`<div class="${r.neutral || r.won ? "res-win" : "res-lose"}">${r.neutral ? "挑 戰 結 束" : r.won ? "勝 利" : "敗 北"}</div><h2 style="text-align:center">${esc(r.title)}</h2>
      <div class="kv" style="font-size:15px;margin:10px 0;grid-template-columns:1fr">${r.lines.map((l) => `<span>${esc(l)}</span>`).join("")}</div>${repHtml}`, acts.join(""));
  }

  private afterAct(): void { this.growGainAt = -1e9; this.hud(); this.hudBattleBar(); this.renderPanel(); this.se.save(); }

  /** one tap, one save: show what the bulk action did (or why it did nothing) */
  private bulk(title: string, r: BulkReport): void {
    if (!r.ok) { this.toast(r.lines[0] ?? "沒有可做的事"); return; }
    // 一鍵 results are a non-blocking card (it never steals the next tap); only pulls and confirms use a modal
    this.toast(`<b>${esc(title)}</b>${r.lines.map((l) => `<span>${esc(l)}</span>`).join("")}`, 3600, true);
    this.afterAct();
  }

  private doSummon(n: 1 | 10): void {
    const r = summon(this.se.state, n, this.se.rng);
    if (!r.ok) { this.toast(r.msg); return; }
    this.showPulls(r.value);
    this.afterAct();
  }

  /** after a summon: if the best line-up would field a god just drawn, offer to put them in */
  private pullPrompt(list: PullResult[]): string {
    const fresh = [...new Set(list.filter((p) => p.isNew).map((p) => p.heroId))];
    if (!fresh.length) return "";
    const c = previewBestTeam(this.se.state);
    if (!c.added.some((id) => fresh.includes(id))) {
      // a fresh SSR behind the team: offer to raise it at a quarter price and field it if it then earns a seat
      // the level the 靈石 and 仙露 in hand actually reach, not the full target the player cannot pay for
      const ssr = fresh.find((id) => heroById.get(id)?.rarity === "SSR" && catchUpReach(this.se.state, id));
      if (!ssr) return "";
      const k = catchUpReach(this.se.state, ssr)!;
      // try it on a copy first: paying 傳功 for a god who then still sits on the bench cost players a night of 靈石 (eighth playtest)
      if (!catchUpFields(this.se.state, ssr)) return `<div class="pull-hint">✦ ${esc(heroById.get(ssr)!.name)}傳功到 Lv${k.level} 也還贏不過現在的隊伍，先留著資源養主力</div>`;
      const short = k.level < k.target ? `（跟上隊伍要 Lv${k.target}，資源還不夠）` : "";
      return `<div class="pull-hint">✦ ${esc(heroById.get(ssr)!.name)}還是 Lv${this.se.state.heroes[ssr]!.level}：傳功到 Lv${k.level}${short}，花靈石 ${fmt(k.gold)}${k.dew ? `、仙露 ${fmt(k.dew)}` : ""}；實戰模擬傳功後會更強，會換上場<button class="gold small" data-act="catchupfield" data-id="${ssr}">傳功</button></div>`;
    }
    // name every god the button swaps, not only the new one
    const nm = (ids: string[]) => ids.map((id) => heroById.get(id)?.name ?? id).join("、");
    // the power score can be wrong: offer the swap only when it also fights better at the next stage
    if (!fightsBetter(this.se.state, c.team, true)) return "";
    return `<div class="pull-hint">✦ 最佳陣容會換上 ${esc(nm(c.added))}${c.removed.length ? `，換下 ${esc(nm(c.removed))}` : ""}<button class="gold small" data-act="bestgods">換上</button></div>`;
  }

  // ---------------------------------------------------------------- modals
  private modal(html: string, actions = ""): void {
    this.closeModal();
    const m = document.createElement("div");
    m.className = "modal"; m.id = "modal"; this.modalAt = performance.now();
    m.innerHTML = `<div class="box">${html}<div class="bar">${actions}<button class="${actions ? "ghost" : "primary"} grow" data-act="close">${actions ? "返回" : "確定"}</button></div></div>`;
    this.root.appendChild(m);
  }
  private closeModal(): void { document.getElementById("modal")?.remove(); }

  private showPulls(list: PullResult[], summary: string[] = []): void {
    this.modal(buildGachaModalHtml(list, summary, this.pullPrompt(list)));
    const m = document.getElementById("modal");
    if (m) wireGachaModal(m);
  }

  private showOffline(r: IdleReward, title: string): void {
    // a short time away (a reload, a quick switch of tabs) is a toast, not a window over the fight (playtester A, round 12)
    if (title === "離線歸來" && (r.away ?? r.seconds) < 10 * 60 && !r.capped) {
      this.toast(`離開 ${fmtTime(r.away ?? r.seconds)}：靈石 +${fmt(r.gold)}、仙露 +${fmt(r.dew)}${r.gear ? `、法器 ×${r.gear}` : ""}`);
      this.afterAct();
      return;
    }
    // say how the number was made: time away, the cap, the efficiency, what was not counted, and how to raise the cap
    const how = r.away !== undefined && r.capHours !== undefined
      ? `<div class="offhow">離開 ${fmtTime(r.away)}，計入 ${fmtTime(r.seconds)}（上限 ${r.capHours} 小時）・離線效率 ${Math.round((r.efficiency ?? 1) * 100)}%${r.capped ? `<br><span class="warn">超出上限的 ${fmtTime(r.away - r.seconds)} 沒有收益。</span>提高上限：典藏 › 輪迴天命裡的「久坐參禪」（每級 +1 小時），或 VIP／終身卡。快速巡遊是 100% 效率。` : ""}</div>`
      : "";
    this.modal(`<h2>${title}</h2><div class="meta">${fmtTime(r.seconds)}的收益${r.capped ? "（已達離線上限）" : ""}</div>${how}
      <div class="kv" style="font-size:15px;margin:10px 0"><span>靈石 +${fmt(r.gold)}</span><span>仙露 +${fmt(r.dew)}</span><span>天命符 +${r.ticket}</span><span>法器 ×${r.gear}</span></div>
      ${r.smelted ? `<div class="meta">背包已滿，多餘法器分解得 ${fmt(r.smelted)} 靈石。</div>` : ""}`);
    this.afterAct();
  }

  private pickHero(slot: number): void {
    const s = this.se.state;
    const owned = Object.keys(s.heroes);
    const members = s.team.filter(Boolean).length + (s.team[slot] ? 0 : 1);
    const idx = s.team.slice(0, slot).filter(Boolean).length;
    const fm = formationOf(s.formation);
    const isBackRow = fm.pos ? (fm.pos[slot] as { depth: number }).depth === 2 : idx >= members - Math.min(2, Math.floor(members / 2));
    const nowOn = new Set(synergies(s.team).filter((x) => x.active).map((x) => x.id));
    const gain = (id: string): string => {
      const t = [...s.team]; const at = t.indexOf(id); if (at >= 0) t[at] = t[slot] ?? null; t[slot] = id;
      const names = synergies(t).filter((x) => x.active && !nowOn.has(x.id)).map((x) => x.name.replace(/（.*）/, ""));
      return names.length ? `<br><small style="color:var(--gold)">＋${names.join("、")}</small>` : "";
    };
    this.modal(`<h2>安排第 ${slot + 1} 位（${!isBackRow ? "前排：敵人的近戰攻擊打這裡，可放守護" : "後排：敵方術士會盯上這裡，放輔助與輸出"}）</h2>
      <div class="meta">${fm.pos ? `目前陣法「${esc(fm.name)}」：座位固定，前後排看座位。` : "自由陣：隊伍不滿 5 人時，最後面的 1~2 位算後排。"}下方金字是放進去會啟動的羈絆。</div>
      <div class="pickrow"><button class="small" data-act="slotset" data-id="${slot}:-">空位</button></div>
      <div class="grid" style="padding:8px 0">${owned.map((id) => {
        const d = heroById.get(id)!;
        return `<div class="item" data-act="slotset" data-id="${slot}:${id}">${pic("heroes", id, d.name, FACTION_COLOR[d.faction])}${shortName(d.name, 6)}<br>${ROLE_NAME[d.role]}${gain(id)}</div>`;
      }).join("")}</div>`);
  }

  private modalAt = 0;
  /** 天降祥瑞 tapped */
  private catchOmen(i: number): boolean {
    const r = this.se.claimOmen(i);
    if (!r) return false;
    this.toast(`✦ ${r.title}：${r.lines.join("、")}`, 1500);
    this.hud();
    return true;
  }

  private toastT = 0;
  private codexReady = 0;
  private cardT = 0;
  toast(msg: string, ms = 1800, html = false): void {
    // a result card and a plain message live side by side, so a stage-clear message cannot wipe a one-click summary
    const id = html ? "toastcard" : "toast";
    document.getElementById(id)?.remove();
    const t = document.createElement("div");
    t.className = html ? "toast card" : "toast"; t.id = id;
    if (html) t.innerHTML = msg; else t.textContent = msg;
    this.root.appendChild(t);
    if (html) { window.clearTimeout(this.cardT); this.cardT = window.setTimeout(() => t.remove(), ms); }
    else { window.clearTimeout(this.toastT); this.toastT = window.setTimeout(() => t.remove(), ms); }
  }

  private onVisibility(): void {
    if (document.visibilityState === "visible") {
      const r = this.se.catchUp();
      if (r) this.showOffline(r, "離線歸來");
    } else {
      this.wasHidden = true;
      this.se.save();
    }
  }
}

export { CHAPTERS, STAGES_PER_CHAPTER, enemyById, mountById, petById };
