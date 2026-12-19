import { Battle, type BEvent } from "./battle";
import { battleReport, type BattleReport } from "./report";
import { enemyById } from "./data";
import {
  afterBattle, applyOffline, createState, onKill, onStageWin, pathPass, recordPath, syncUnlocks,
  type ClearReward, type IdleReward,
} from "./game";
import { rollDays } from "./modes/daily";
import { settleInterrupted } from "./modes/rift";
import { advance as advanceDomain } from "./modes/domain";
import { advanceWar } from "./modes/war";
import { maybeTriggerAdventure } from "./modes/adventure";
import { ensureEvents } from "./modes/events";
import { ensureHorde } from "./modes/horde";
import { ensurePuzzles } from "./modes/puzzle";
import { OMEN, applyOmen, nextOmenGap, omenUnlocked, rollOmens, type OmenKind } from "./modes/omen";
import type { Challenge, ChallengeResult } from "./modes/common";
import { Rng } from "./rng";
import { deserialize, serialize, type SaveStore } from "./save";
import type { GameState, GearItem } from "./types";

export interface SessionEvents {
  onBattleEvents?: (ev: BEvent[], battle: Battle) => void;
  onKillReward?: (gold: number, gear: GearItem | null, uid: number) => void;
  onKillCoin?: (uid: number, gold: number) => void;
  onChallengeEnd?: (r: ChallengeResult) => void;
  onStageEnd?: (won: boolean, stage: number, reward: ClearReward | null) => void;
  /** 天降祥瑞 appeared or left (an empty list = gone) */
  onOmen?: (omens: ActiveOmen[]) => void;
}

export interface ActiveOmen { kind: OmenKind; until: number }

const STEP = 0.1;

/** Owns the live game: state + RNG + current battle. No DOM, injectable clock. */
export class Session {
  state!: GameState;
  rng!: Rng;
  battle!: Battle;
  private acc = 0;
  private seenEvents = 0;
  offlineReward: IdleReward | null = null;
  loadNotice: string | null = null;
  /** player setting (not saved): heroes cast their active skill by themselves */
  autoCast = true;
  /** player setting (not saved): a full 神通 gauge fires at once (true, bots/tests) or waits ULT.autoDelay for a timed tap (the UI sets false) */
  autoUlt = true;
  /** a tower / dungeon / arena fight that currently replaces the campaign battle */
  challenge: Challenge | null = null;
  private dayCheckAt = 0;
  lastClear: ClearReward | null = null;
  /** 戰報 of the last finished campaign stage fight (not saved) */
  lastReport: (BattleReport & { stage: number }) | null = null;
  /** the last loss on the frontier stage (not saved): shown as 卡關 while you farm below it */
  lastWall: (BattleReport & { stage: number }) | null = null;
  /** 挑戰模式戰報 (世界王 / 試煉之塔 / 副本 / 競技場 / 魔潮 / 殘局): shown inside the challenge result modal */
  lastChallengeReport: BattleReport | null = null;
  ev: SessionEvents = {};
  /** 天降祥瑞 currently flying over the campaign battle (not saved) */
  omens: ActiveOmen[] = [];
  private omenIn: number = OMEN.firstAfter;
  private omenN = 0;

  constructor(private store: SaveStore, private clock: () => number, seed = 20261114) {
    const raw = store.read();
    const now = clock();
    // Booting from a save can fail after it parsed (a bad field only shows up when the first battle is built).
    // Every candidate is therefore started for real; a failure keeps the raw data aside and tries the next one.
    const boot = (state: GameState, offline: boolean): void => {
      const rng = new Rng(state.rngState);
      const reward = offline ? applyOffline(state, now, rng) : null;
      syncUnlocks(state);
      rollDays(state, now);
      advanceDomain(state, now); // 洞天 kept working (and being raided) while the game was closed
      advanceWar(state, now); // 三界爭鋒 kept running while closed
      ensureEvents(state, now);
      ensureHorde(state, now);
      ensurePuzzles(state);
      const lost = settleInterrupted(state);
      if (lost) this.loadNotice = `${lost.title}：${lost.lines.join("、")}`;
      const battle = new Battle(state, state.stage, rng);
      battle.autoCast = this.autoCast; battle.autoUlt = this.autoUlt;
      this.state = state; this.rng = rng; this.battle = battle; this.offlineReward = reward;
    };
    const attempt = (text: string | null): boolean => {
      try { const st = deserialize(text, now); if (!st) return false; boot(st, true); return true; } catch (e) { console.warn("[save] boot failed, trying the next candidate", e); return false; }
    };
    if (attempt(raw)) return;
    if (raw) {
      // a save that exists but cannot be used is kept aside, never silently overwritten
      store.backup?.(raw);
      if (attempt(store.readBackup?.() ?? null)) { this.loadNotice = "存檔損毀，已還原上一份備份"; return; }
      this.loadNotice = "存檔無法讀取或版本不符，已另存備份並開始新遊戲";
    }
    boot(createState(seed, now), false);
  }

  save(): void {
    // never move savedAt backwards: a rewound system clock must not mint offline time
    this.state.savedAt = Math.max(this.state.savedAt, this.clock());
    this.state.rngState = this.rng.state;
    this.store.write(serialize(this.state));
  }

  /** advance by real seconds * speed; deterministic fixed-step inside */
  update(realDt: number, speed = 1): void {
    // a short real-time hold (a boss's first fall): the next fight waits so its seal reads over a still field, not a fresh brawl
    if (this.holdS > 0) { this.holdS -= Math.min(realDt, 1); return; }
    this.acc += Math.min(realDt, 1) * speed;
    const now = this.clock();
    if (now - this.dayCheckAt > 1000) { this.dayCheckAt = now; rollDays(this.state, now); ensureEvents(this.state, now); ensureHorde(this.state, now); advanceDomain(this.state, now); advanceWar(this.state, now); maybeTriggerAdventure(this.state, now, new Rng((this.state.maxCleared * 2654435761 ^ this.state.adventure.made * 97 ^ 0x517cc1b7) >>> 0)); }
    let guard = 0;
    while (this.acc >= STEP && guard++ < 200) {
      this.acc -= STEP;
      this.stepOnce();
    }
  }

  private holdS = 0;
  /** pause the battle clock for a few real seconds (presentation only; offline and saves are unaffected) */
  hold(seconds: number): void { this.holdS = Math.max(this.holdS, Math.min(5, seconds)); }

  /** replace the campaign battle with a prepared challenge; the entry cost was already charged by the mode */
  startChallenge(ch: Challenge): void {
    this.challenge = ch;
    this.dropOmens();
    this.battle = new Battle(this.state, 1, this.rng, ch.setup);
    this.battle.autoCast = this.autoCast; this.battle.autoUlt = this.autoUlt;
    this.seenEvents = 0;
    this.save(); // the entry is spent now: reloading mid-fight must not refund it
  }

  /** give up the current challenge (counts as a loss; the entry stays spent) */
  abandonChallenge(): void {
    if (this.challenge) this.finishChallenge(false);
  }

  private finishChallenge(won: boolean): void {
    const ch = this.challenge;
    if (!ch) return;
    this.challenge = null;
    this.lastChallengeReport = battleReport(this.battle);
    const res = ch.onEnd(won, this.battle);
    this.restartBattle();
    this.save();
    this.ev.onChallengeEnd?.(res);
  }

  private stepOnce(): void {
    const b = this.battle;
    b.step(STEP);
    this.state.playMs = (this.state.playMs ?? 0) + STEP * 1000;
    if (this.challenge) {
      b.pendingKills.length = 0; // challenge kills pay through the mode, not the campaign
      if (b.events.length > this.seenEvents) {
        const fresh = b.events.slice(this.seenEvents);
        this.seenEvents = b.events.length;
        this.trackEventStats(fresh);
        this.ev.onBattleEvents?.(fresh, b);
      }
      if (b.result !== "ongoing") this.finishChallenge(b.result === "win");
      return;
    }
    this.tickOmens();
    for (const k of b.pendingKills.splice(0)) {
      if (enemyById.has(k.defId)) this.state.bestiary[k.defId] = (this.state.bestiary[k.defId] ?? 0) + 1;
      const r = onKill(this.state, b.stage, k.boss, this.rng);
      this.ev.onKillReward?.(r.gold, r.gear, k.uid);
      this.ev.onKillCoin?.(k.uid, r.gold);
    }
    if (b.events.length > this.seenEvents) {
      const fresh = b.events.slice(this.seenEvents);
      this.seenEvents = b.events.length;
      this.trackEventStats(fresh);
      this.ev.onBattleEvents?.(fresh, b);
    }
    if (b.result !== "ongoing") {
      // 前世之路: a stage an earlier life pushed past falls once the team has that life's 戰力 there
      const path = b.result === "lose" && pathPass(this.state, b.stage);
      const won = b.result === "win" || path;
      let reward: ClearReward | null = null;
      if (won) {
        const before = this.state.cleared;
        if (b.stage > before) recordPath(this.state, b.stage);
        reward = onStageWin(this.state, b.stage, this.rng);
        if (path) reward.path = true;
        const play = this.state.playMs ?? 0;
        if (this.state.cleared > before || this.state.recordAt === undefined) this.state.recordAt = play;
        const cl = this.state.prestige.climb;
        if (cl && cl.ms === undefined && this.state.cleared >= cl.to) cl.ms = Math.max(0, play - cl.at);
        maybeTriggerAdventure(this.state, this.clock(), new Rng((this.state.maxCleared * 2654435761 ^ this.state.adventure.made * 97 ^ 0x517cc1b7) >>> 0));
      }
      this.lastClear = reward;
      this.lastReport = { ...battleReport(b), stage: b.stage };
      if (path) this.lastReport = { ...this.lastReport, result: "win", notes: ["前世之路：戰力已達前世通過這關時的水準，直接過關"] };
      // the wall stays on screen while you farm the stage before it (auto-push off), until it falls
      if (!won && b.stage > this.state.cleared) this.lastWall = this.lastReport;
      afterBattle(this.state, won);
      // 手動施法 lasts one fight: left on, idle pushing stalled on "tap to cast" (playtest round 14)
      this.autoCast = true;
      this.ev.onStageEnd?.(won, b.stage, reward);
      this.restartBattle();
      this.save();
    }
  }

  /** Track fun tactical stats (神通施放 / 成功打斷蓄力) for 諸天盛典 & 天命星宿 bingo */
  private trackEventStats(ev: BEvent[]): void {
    const st = this.state.events?.stats;
    if (!st) return;
    for (const e of ev) {
      if (e.kind === "ult" && e.dst === 0) st.ultsCast++;
      else if (e.kind === "interrupt") st.interrupts++;
    }
  }

  /** 天降祥瑞: count campaign battle time and let a spirit appear now and then */
  private tickOmens(): void {
    if (this.omens.length) {
      if (this.clock() > (this.omens[0] as ActiveOmen).until) this.dropOmens();
      return;
    }
    if (!omenUnlocked(this.state) || this.battle.result !== "ongoing") return;
    this.omenIn -= STEP;
    if (this.omenIn > 0) return;
    this.omenN++;
    this.omenIn = nextOmenGap(this.state, this.omenN);
    const until = this.clock() + OMEN.life * 1000;
    this.omens = rollOmens(this.state, this.omenN).map((kind) => ({ kind, until }));
    this.ev.onOmen?.(this.omens);
  }

  private dropOmens(): void {
    if (!this.omens.length) return;
    this.omens = [];
    this.ev.onOmen?.(this.omens);
  }

  /** the player tapped spirit i: grant its boon; any other spirit flies away */
  claimOmen(i: number): { kind: OmenKind; title: string; lines: string[] } | null {
    const o = this.omens[i];
    if (!o || this.challenge || this.clock() > o.until) return null;
    this.omens = [];
    const r = applyOmen(this.state, this.battle, o.kind);
    this.ev.onOmen?.(this.omens);
    return { kind: o.kind, ...r };
  }

  /** called when the tab returns from the background: pay the idle period once */
  catchUp(): IdleReward | null {
    if (this.challenge) return null; // the reward is paid on the next return, never lost
    const r = applyOffline(this.state, this.clock(), this.rng);
    if (r) { this.restartBattle(); this.save(); }
    return r;
  }

  restartBattle(): void {
    if (this.challenge) return; // a running challenge keeps its own battle
    this.battle = new Battle(this.state, this.state.stage, this.rng);
    this.battle.autoCast = this.autoCast; this.battle.autoUlt = this.autoUlt;
    this.seenEvents = 0;
  }
}
