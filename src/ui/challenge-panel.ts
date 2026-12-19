// 挑戰 hub: tower / dungeons / arena / daily. Pure HTML builders plus one action handler.
import { PUSH_MAX, dungeonPushOpen, pushDungeons, pushTower, towerPushOpen } from "../core/modes/push";
import { B, BEATS } from "../core/balance";
import { heroById, skillById } from "../core/data";
import { teamPower } from "../core/formulas";
import type { Session } from "../core/session";
import type { GameState } from "../core/types";
import { themeTraitIds, type Challenge, type MResult, type Theme } from "../core/modes/common";
import { TRAITS, TRAIT_OF } from "../core/traits";
import { arenaFoes, claimArenaChest, expectedWin, prepareArena, refreshFoes, ticketsLeft, ticketsMax, tierOf } from "../core/modes/arena";
import { claimMilestone, claimSignin, claimTask, nextSignDay, points, scaledReward, signedToday } from "../core/modes/daily";
import { dungeonReward, dungeonStageEq, dungeonTheme, entriesLeft, firstClearReward, isNewFloor, prepareDungeon, sweepDungeon, unlockedLevel } from "../core/modes/dungeon";
import { shortName } from "./names";
import { isTowerBoss, prepareTower, towerReward, towerTheme } from "../core/modes/tower";
import { towerStageEq } from "../core/modes/common";
import { claimDailyAll, sweepAll } from "../core/bulk";
import { claimWbAll, claimWbTier, prepareWorldBoss, wbAttemptsLeft, wbAttemptsMax, wbBossId, wbReady, wbTarget, wbTierReward, wbQuickOpen, wbUnit, wbUnlocked, quickWorldBoss } from "../core/modes/worldboss";
import { enemyById } from "../core/data";
import { WEEKLY_RULES, claimWeeklyAll, claimWeeklyTier, prepareWeekly, weekEndsIn, weekKey, weeklyReady, weeklyRule, weeklyTierReward, weeklyUnlocked } from "../core/modes/weekly";
import {
  BLESSINGS, RARITY_NAME, RIFT, abandonRun, blessingById, chooseEvent, enter, eventById, leave, moves, pickBlessing, prepareFight,
  runReward, runsLeft, shopBuy, spring, startRun, riftStageEq,
} from "../core/modes/rift";
import { EXTRA, buyExtra } from "../core/premium";
import { extraBought } from "../core/vip";
import { ULTS, ultOf } from "../core/divine";
import { art } from "./art";
import { hasDailyClaim } from "./panel-badges";
import { subUnlocked } from "../core/unlocks";
import {
  HORDE, HORDE_PERKS, cashOutHorde, ensureHorde, hordeEntriesLeft, hordePerkById, hordeRewardFor,
  hordeUnlocked, pickHordePerk, prepareHordeSegment, startHorde,
} from "../core/modes/horde";
import { PUZZLES, PUZZLE_UNLOCK, ensurePuzzles, preparePuzzle, puzzleById, puzzleUnlocked } from "../core/modes/puzzle";
import { FORMATIONS } from "../core/formation";
import { heroBuildOf } from "../core/talents";
import type { FocusPolicy } from "../core/types";

export type Sub = "rift" | "horde" | "puzzle" | "tower" | "dungeon" | "arena" | "boss" | "weekly" | "daily";
const SUBS: [Sub, string][] = [["rift", "秘境"], ["horde", "魔潮"], ["puzzle", "殘局"], ["tower", "試煉之塔"], ["dungeon", "副本"], ["arena", "競技場"], ["boss", "世界王"], ["weekly", "周天"], ["daily", "每日"]];
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => (n >= 1e12 ? (n / 1e12).toFixed(2) + "T" : n >= 1e9 ? (n / 1e9).toFixed(2) + "B" : n >= 1e6 ? (n / 1e6).toFixed(2) + "M" : n >= 1e4 ? (n / 1e3).toFixed(1) + "K" : String(Math.floor(n)));
const rewardText = (r: { gold?: number; dew?: number; ticket?: number; gear?: number }) =>
  [r.gold ? `靈石 ${fmt(r.gold)}` : "", r.dew ? `仙露 ${fmt(r.dew)}` : "", r.ticket ? `天命符 ${r.ticket}` : "", r.gear ? `法器 ×${r.gear}` : ""].filter(Boolean).join("　");

/** a theme's name, tip and the traits it brings at this strength (the fight spawns exactly this) */
function themeBox(t: Theme, stageEq: number): string {
  const traits = themeTraitIds(stageEq, t).map((id) => TRAIT_OF[id]).filter(Boolean).map((tid) => TRAITS[tid as keyof typeof TRAITS]);
  return `<div class="puzzle"><div class="tip">主題・<b>${esc(t.name)}</b>：${esc(t.tip)}</div>
    <div class="trl">${traits.map((x) => `<div><b>${esc(x.name)}</b>　${esc(x.desc)}<i>破解：${esc(x.counter)}</i></div>`).join("")}</div></div>`;
}

export interface PanelState {
  sub: Sub; dgSel: Record<string, number>; towerSel: number;
  pzId?: string; pzTeam?: string[]; pzForm?: string; pzFocus?: FocusPolicy; pzStances?: Record<string, 0 | 1 | 2>;
}

export function renderChallenge(se: Session, now: number, ps: PanelState): string {
  const live = se.challenge ? `<div class="card inch"><h3>挑戰進行中</h3><div class="meta">${esc(se.challenge.title)}　正在左側戰場進行；你可以繼續操作其他分頁，結束後會有結算視窗，可直接「再戰／下一層」。</div><div class="bar"><button class="danger small" data-act="giveup">放棄挑戰</button></div></div>` : "";
  // modes show up as the player reaches them; a page that is not open yet falls back to the first one that is
  const open = (k: Sub) => k === "rift" ? subUnlocked(se.state, "rift") : k === "horde" ? hordeUnlocked(se.state) : k === "puzzle" ? puzzleUnlocked(se.state) : k === "boss" ? wbUnlocked(se.state) : k === "weekly" ? weeklyUnlocked(se.state) : true;
  if (!open(ps.sub)) ps.sub = SUBS.find(([k]) => open(k))![0];
  const pills = `<div class="pills">${SUBS.filter(([k]) => open(k)).map(([k, n]) => `<button class="pill ${ps.sub === k ? "on" : ""}" data-act="chsub" data-id="${k}">${n}${(k === "daily" && hasDailyClaim(se)) || (k === "boss" && wbReady(se.state, now).length) || (k === "weekly" && weeklyReady(se.state, now).length) ? " <i class=\"dot\"></i>" : ""}</button>`).join("")}</div>`;
  const body = ps.sub === "rift" ? rift(se, now) : ps.sub === "horde" ? horde(se, now) : ps.sub === "puzzle" ? puzzle(se, ps) : ps.sub === "tower" ? tower(se, ps) : ps.sub === "dungeon" ? dungeons(se, ps) : ps.sub === "arena" ? arena(se) : ps.sub === "boss" ? worldBoss(se, now) : ps.sub === "weekly" ? weekly(se, now) : daily(se, now);
  return live + pills + body;
}

/** a red dot on 挑戰: a finished daily task or chest, or a world boss damage tier that can be taken */
// ---------------------------------------------------------------- 秘境 (roguelike run)
const NODE: Record<string, [string, string]> = { fight: ["戰", "妖群"], elite: ["精", "精英"], event: ["奇", "奇遇"], shop: ["市", "妖市"], spring: ["泉", "靈泉"], boss: ["王", "秘境之主"] };
const FCOL: Record<string, string> = { tian: "#f2c75c", fan: "#e8a04a", xuan: "#5fb8e8", you: "#a46be0", yao: "#9aa0a6" };
const blessChip = (id: string) => { const b = blessingById.get(id); return b ? `<span class="bl r-${b.rarity}" title="${esc(b.desc)}">${esc(b.name)}</span>` : ""; };
const blessCard = (id: string, act: string, extra = "") => {
  const b = blessingById.get(id)!;
  return `<button class="blcard r-${b.rarity}" data-act="${act}" data-id="${extra || id}"><small>${RARITY_NAME[b.rarity]}</small><b>${esc(b.name)}</b><span>${esc(b.desc)}</span></button>`;
};

function rift(se: Session, now: number): string {
  const s = se.state, run = s.rift.run;
  if (!run) {
    const left = runsLeft(s, now);
    const team = s.team.filter((x): x is string => !!x);
    const ult = team.length ? ultOf(team.map((id) => heroById.get(id)!.faction)) : null;
    const r = runReward(s, RIFT.rows + 1, true);
    return `<div class="card riftintro" style="padding:0;overflow:hidden">
      <div class="mode-hero" style="background-image:url('${art("bg", "c5")}')"><span>肉鴿秘境・步步驚心</span><h3>秘境探索</h3></div>
      <div style="padding:10px 12px 12px">
      <div class="meta">攜手隊伍闖蕩分岔魔淵：<b>妖群／精英／奇遇／妖市／靈泉</b>，血量延續、三選一神明祝福改寫戰局。</div>
      <div class="meta" style="margin-top:4px">怪物強度 ≈ 第 <b>${riftStageEq(s)}</b> 關・全破可得仙露 ${r.dew}、天命符 ${r.ticket}、仙玉 ${r.jade}・紀錄 ${s.rift.best} 節點 / ${s.rift.wins} 勝</div>
      ${ult ? `<div class="meta" style="margin-top:4px">本隊神通：<b style="color:${FCOL[ult.faction]}">${esc(ult.name)}</b>　${esc(ult.desc)}</div>` : ""}
      <div class="bar"><button class="primary grow" data-act="riftstart" ${left > 0 && !se.challenge ? "" : "disabled"}>進入秘境（今日剩 ${left} 次）</button>
      <button class="small" data-act="riftextra">仙玉加次（${EXTRA.rift.cost}，${extraBought(s, "rift", now)}/${EXTRA.rift.max}）</button></div></div></div>
      <div class="card"><h3>祝福一覽（${BLESSINGS.length}）</h3><details><summary class="meta">展開全部祝福與效果（詛咒祝福只會從奇遇取得）</summary><div class="blinfo">${BLESSINGS.map((b) => `<div class="blrow r-${b.rarity}"><b>${esc(b.name)}</b><span>${esc(b.desc)}</span></div>`).join("")}</div></details></div>
      <div class="card"><h3>四大神通</h3>${(["tian", "fan", "xuan", "you"] as const).map((f) => `<div class="row2"><b style="color:${FCOL[f]}">${esc(ULTS[f].name)}</b><span class="meta">${esc(ULTS[f].desc)}</span></div>`).join("")}<div class="meta">隊伍中人數最多的陣營決定神通。戰鬥中蓄滿後點擊神通，在金圈重合時再點一次：完美 ×1.5。</div></div>`;
  }
  const hp = run.team.filter((x): x is string => !!x).map((id) => {
    const v = run.hp[id] ?? 0; const d = heroById.get(id)!;
    return `<div class="rh ${v <= 0 ? "dead" : ""}"><img src="${art("heroes", id)}" alt=""><i><u style="width:${Math.round(v * 100)}%"></u></i><small>${v <= 0 ? "陣亡" : Math.round(v * 100) + "%"}</small><span title="${esc(d.name)}">${esc(shortName(d.name))}</span></div>`;
  }).join("");
  const can = moves(run);
  const pend = run.pending;
  // map, boss on top, with SVG connecting lines showing adjacent reachable paths
  const totalRows = run.rows.length;
  const colX = (len: number, ci: number) => (len === 1 ? 50 : ci === 0 ? 22 : ci === 1 ? 50 : 78);
  const rowY = (ri: number) => ((totalRows - 1 - ri) + 0.5) * (100 / totalRows);
  const rEdges: string[] = [];
  for (let ri = 0; ri < totalRows - 1; ri++) {
    const curLen = run.rows[ri]!.length, nxtLen = run.rows[ri + 1]!.length;
    for (let ci = 0; ci < curLen; ci++) {
      const nextCols = nxtLen === 1 ? [0] : [ci - 1, ci, ci + 1].filter((c) => c >= 0 && c < nxtLen);
      for (const nc of nextCols) {
        const active = ri === run.row && ci === run.col && can.includes(nc);
        rEdges.push(`<line x1="${colX(curLen, ci)}" y1="${rowY(ri)}" x2="${colX(nxtLen, nc)}" y2="${rowY(ri + 1)}" class="${active ? "on" : ""}"/>`);
      }
    }
  }
  const map = `<div class="rmap-wrap"><svg class="rmap-svg" viewBox="0 0 100 100" preserveAspectRatio="none">${rEdges.join("")}</svg>` + run.rows.map((row, ri) => {
    const cells = row.map((n, ci) => {
      const here = ri === run.row && ci === run.col;
      const past = ri < run.row || (ri === run.row && !here);
      const open = !pend && ri === run.row + 1 && can.includes(ci);
      const [g, name] = NODE[n.kind]!;
      return `<button class="rn k-${n.kind} ${here ? "here" : ""} ${open ? "open" : ""} ${past ? "past" : ""}" ${open ? `data-act="riftgo" data-id="${ci}"` : "disabled"} title="${name}"><b>${g}</b><small>${name}</small></button>`;
    }).join("");
    return `<div class="rrow ${ri === RIFT.rows ? "boss" : ""}"><span class="rl">${ri === RIFT.rows ? "終" : ri + 1}</span>${cells}</div>`;
  }).reverse().join("") + `</div>`;
  let box = "";
  if (pend?.kind === "fight") {
    const label = pend.node === "boss" ? "秘境之主（三階段 Boss）" : pend.node === "elite" ? "精英妖群（3 波、強度 ×1.3）" : "妖群（2 波）";
    box = `<div class="card rpend"><h3>⚔ ${label}</h3><div class="meta">血量從目前狀態開始；勝利後血量保留到下一場。戰鬥中重新整理或放棄＝落敗。${pend.reward === "epic" ? "勝利必得史詩祝福三選一。" : ""}</div>
      <div class="bar"><button class="primary grow" data-act="riftfight" ${se.challenge ? "disabled" : ""}>${se.challenge ? "戰鬥進行中…" : "迎戰"}</button></div></div>`;
  } else if (pend?.kind === "bless") {
    box = `<div class="card rpend"><h3>✦ 選擇一個祝福</h3><div class="blcards">${pend.options.map((id) => blessCard(id, "riftbless")).join("")}</div>
      <div class="bar"><button class="small" data-act="riftbless" data-id="skip">略過（碎晶 +10）</button></div></div>`;
  } else if (pend?.kind === "event") {
    const ev = eventById.get(pend.id)!;
    box = `<div class="card rpend revent"><h3>❖ ${esc(ev.title)}</h3><p class="etext">${esc(ev.text)}</p>${ev.options.map((o, i) => `<button class="eopt" data-act="riftevent" data-id="${i}"><b>${esc(o.label)}</b><span>${esc(o.desc)}</span></button>`).join("")}</div>`;
  } else if (pend?.kind === "shop") {
    box = `<div class="card rpend"><h3>☖ 妖市（碎晶 ${run.coins}）</h3><div class="blcards">${pend.items.map((it, i) => it.sold ? `<div class="blcard sold"><b>已售出</b></div>` : `<div class="shopit">${blessCard(it.id, "riftshop", String(i))}<em>${it.price} 碎晶</em></div>`).join("")}</div>
      <div class="bar"><button class="small" data-act="riftshop" data-id="heal" ${pend.healSold ? "disabled" : ""}>仙丹：全隊回復 35%、復活陣亡（${RIFT.healPrice} 碎晶）</button><button class="small primary" data-act="riftleave">離開</button></div></div>`;
  } else if (pend?.kind === "spring") {
    box = `<div class="card rpend"><h3>♨ 靈泉</h3><div class="meta">在泉邊歇息，或在泉中冥想。</div><div class="bar"><button class="primary grow" data-act="riftspring" data-id="heal">療傷：全隊回復 40%，陣亡者復活</button><button class="gold grow" data-act="riftspring" data-id="bless">冥想：祝福三選一</button></div></div>`;
  } else {
    box = `<div class="card rpend"><div class="meta">選擇下一個要前往的節點（發光的格子）。越往精英走，祝福越好，但血量也越危險。</div></div>`;
  }
  return `<div class="card rifthead"><div class="rstat"><span>秘境碎晶 <b>${run.coins}</b></span><span>已破 <b>${run.cleared}</b> 戰</span><span>怪物強度 第 ${run.stageEq + Math.max(0, run.row) * RIFT.stagePerRow | 0} 關</span>
    <button class="small danger" data-act="riftquit" ${se.challenge ? "disabled" : ""}>結束探索</button></div>
    <div class="rteam">${hp}</div><div class="bls">${run.blessings.length ? run.blessings.map(blessChip).join("") : '<span class="meta">尚無祝福</span>'}</div>${staleRun(s, run, run.stageEq + Math.max(0, run.row) * RIFT.stagePerRow | 0)}</div>`
    + box + `<div class="card rmap">${map}</div>`;
}


/** a run opened many stages ago keeps that run's monsters, rewards and line-up (playtest A: a stage-60 player was still in a
 *  stage-23 run with an old team and did not know why rewards were small) */
function staleRun(s: GameState, run: { stageEq: number; team: (string | null)[] }, shown: number): string {
  const now = riftStageEq(s);
  if (now - shown < 10) return "";
  const oldTeam = run.team.some((id) => id !== null && !s.team.includes(id));
  return `<div class="meta rstale">這趟秘境是你較早開的：怪物與獎勵大約照第 ${shown} 關算${oldTeam ? "，出戰的也是當時的隊伍" : ""}。結束探索時已破的節點照樣領獎；再開一趟會照現在的進度（約第 ${now} 關）算，獎勵多得多。</div>`;
}

function tower(se: Session, ps: PanelState): string {
  const s = se.state;
  const next = s.tower.best + 1;
  const sel = Math.min(Math.max(1, ps.towerSel || next), next);
  const r = towerReward(sel, s);
  const first = sel > s.tower.best;
  const rows: string[] = [];
  for (let f = next; f >= Math.max(1, next - 4); f--) {
    rows.push(`<div class="row2"><span>第 ${f} 層${isTowerBoss(f) ? " 〈鎮塔妖王〉" : ""}</span><span class="meta">${f > s.tower.best ? "未通關" : "已通關"}</span><button class="small ${f === sel ? "primary" : ""}" data-act="towersel" data-id="${f}">選擇</button></div>`);
  }
  return `<div class="card"><h3>試煉之塔　已通關 ${s.tower.best} 層</h3>
    <div class="meta">逐層挑戰，每層限時 ${B.tower.limit} 秒（Boss 層 ${B.tower.bossLimit} 秒），可無限重試；每 ${B.tower.bossEvery} 層有鎮塔妖王，首次通關有仙露、靈石與法器。你的戰力 ${fmt(teamPower(s))}。</div>
    <div class="towerhero">${isTowerBoss(sel) ? "👹" : "🗼"} 第 ${sel} 層${isTowerBoss(sel) ? "（Boss）" : ""}</div>
    ${themeBox(towerTheme(sel), towerStageEq(sel))}
    <div class="meta">${first ? `首次通關獎勵：${rewardText({ dew: r.dew, gold: r.gold, ticket: r.ticket, gear: r.gear ? 1 : 0 })}` : "已通關過的樓層沒有獎勵"}</div>
    <div class="bar"><button class="primary grow" data-act="towergo" data-id="${sel}" ${se.challenge ? "disabled" : ""}>${se.challenge ? "戰鬥進行中…" : `挑戰第 ${sel} 層`}</button>${towerPushOpen(s) ? `<button class="gold" data-act="towerpush" ${se.challenge ? "disabled" : ""} title="用目前的陣容、陣法和戰術瞬間連打新樓層，輸了就停，最多 ${PUSH_MAX} 層">⏩ 連闖到輸</button>` : ""}</div>
    ${towerPushOpen(s) ? "" : `<div class="meta">親自打過第 1 層後，可以「連闖到輸」一次推很多層。</div>`}</div>
    <div class="card"><h3>近期樓層</h3>${rows.join("")}</div>`;
}

function dungeons(se: Session, ps: PanelState): string {
  const s = se.state;
  const anySweep = B.dungeons.some((d) => entriesLeft(s, d.id) > 0 && (s.dungeon.cleared[d.id] ?? 0) >= 1);
  const canPush = dungeonPushOpen(s);
  const head = `<div class="card"><div class="bar"><button class="gold grow" data-act="sweepall" ${anySweep ? "" : "disabled"}>⚡ 一鍵掃蕩全部副本</button><button class="primary" data-act="dgpush" ${canPush && !se.challenge ? "" : "disabled"}>⏩ 新層連闖到輸</button></div><div class="meta">掃蕩：把每個已通關副本的剩餘次數用完。連闖：每個打過第 1 層的副本瞬間連打新層，輸了就停，新層不扣次數。</div></div>`;
  return head + B.dungeons.map((d) => {
    const un = unlockedLevel(s, d.id);
    const sel = Math.min(Math.max(1, ps.dgSel[d.id] ?? un), un);
    const left = entriesLeft(s, d.id);
    const cleared = s.dungeon.cleared[d.id] ?? 0;
    const r = dungeonReward(d.id, sel, s);
    const fresh = isNewFloor(s, d.id, sel);
    return `<div class="card"><h3>${esc(d.name)} <span class="meta">${esc(d.sub)}</span></h3>
      <div class="meta">今日次數 ${left}/${B.dungeonEntriesPerDay}　最高通關 ${cleared}/${B.dungeonLevels} 層</div>
      <div class="row2"><button class="small" data-act="dgstep" data-id="${d.id}:-1">◀</button><b>第 ${sel} 層${sel % 5 === 0 ? "（Boss）" : ""}</b><button class="small" data-act="dgstep" data-id="${d.id}:1">▶</button></div>
      <div class="meta">${fresh ? `首通獎勵：${rewardText(firstClearReward(d.id, sel, s))}（之後每次 ${rewardText(r)}）` : `獎勵：${rewardText(r)}`}</div>
      <details><summary>本層怪物與破解法</summary>${themeBox(dungeonTheme(d.id), dungeonStageEq(sel))}</details>
      <div class="bar"><button class="primary grow" data-act="dggo" data-id="${d.id}:${sel}" ${se.challenge || (!fresh && left <= 0) ? "disabled" : ""}>${fresh ? "挑戰新層（不扣次數）" : "挑戰（扣 1 次）"}</button>
        <button class="gold" data-act="dgsweep" data-id="${d.id}" ${left <= 0 || cleared < 1 ? "disabled" : ""}>${cleared >= 1 ? `掃蕩第 ${cleared} 層` : "通關後可掃蕩"}</button></div></div>`;
  }).join("") + `<div class="card meta">挑戰沒打過的新層不扣次數，輸了也能馬上再試，首通給三分之一的獎勵。每天 3 次是給已通關的層刷獎勵用的：重打或「掃蕩」各扣 1 次，UTC 00:00（台北 08:00）重置。</div>`;
}

function arena(se: Session): string {
  const s = se.state;
  const t = tierOf(s.arena.rating);
  const foes = arenaFoes(s);
  const cards = foes.map((f) => `<div class="card"><div class="hero-row">
      <div class="minis">${f.heroes.map((h) => `<img src="${art("heroes", h)}" alt="${esc(heroById.get(h)?.name ?? h)}" title="${esc(heroById.get(h)?.name ?? h)}">`).join("")}</div>
      <div style="flex:1"><b>${esc(f.name)}</b><div class="meta">戰力 ${fmt(f.power)}　勝率約 ${Math.round(expectedWin(f.factor) * 100)}%</div>
      <div class="meta">陣容：${f.heroes.map((h) => esc(heroById.get(h)?.name ?? h)).join("、")}</div>
      <button class="primary small" data-act="arenago" data-id="${f.id}" ${se.challenge || ticketsLeft(s) <= 0 ? "disabled" : ""}>挑戰</button></div></div></div>`).join("");
  return `<div class="card" style="padding:0;overflow:hidden">
    <div class="mode-hero" style="background-image:url('${art("bg", "arena")}')"><span>演武論劍・${esc(t.name)}</span><h3>競技場　${s.arena.rating} 分</h3></div>
    <div style="padding:10px 12px 12px">
    <div class="meta">今日挑戰 ${ticketsLeft(s)}/${ticketsMax(s)}${s.arena.carry ? `（含之前留下的 ${s.arena.carry} 次）` : ""}　勝 ${s.arena.wins} 敗 ${s.arena.losses}　最高 ${s.arena.best}（本機模擬對手）</div>
    <div class="bar">${s.arena.rewardDay >= s.arena.day ? `<button class="small" disabled>今日段位獎勵已領取</button>` : `<button class="gold small" data-act="arenachest" ${s.arena.wins + s.arena.losses === 0 ? "disabled" : ""}>${s.arena.wins + s.arena.losses === 0 ? "出戰一次後可領段位獎勵" : "領取段位每日獎勵"}</button>`}<button class="small" data-act="arenarefresh" ${s.arena.refresh >= 5 ? "disabled" : ""}>免費刷新（剩 ${Math.max(0, 5 - s.arena.refresh)}/5）</button></div></div></div>${cards}`;
}

function daily(se: Session, now: number): string {
  const s = se.state;
  const pts = points(s);
  const top = (B.daily.milestones[B.daily.milestones.length - 1] as { pts: number }).pts;
  const tasks = B.daily.tasks.map((t) => {
    const p = s.daily.progress[t.id] ?? 0;
    const done = s.daily.done.includes(t.id);
    const can = p >= t.need && !done;
    return `<div class="row2"><div style="flex:1"><b>${t.name}</b> <span class="meta">+${t.pts} 活躍</span><div class="pity"><i style="width:${(p / t.need) * 100}%"></i></div></div>
      <span class="meta">${p}/${t.need}</span><button class="small ${can ? "gold" : ""}" data-act="taskclaim" data-id="${t.id}" ${can ? "" : "disabled"}>${done ? "已領" : "領取"}</button></div>`;
  }).join("");
  const miles = B.daily.milestones.map((m) => {
    const got = s.daily.milestones.includes(m.pts);
    const can = pts >= m.pts && !got;
    return `<button class="chest ${got ? "got" : can ? "can" : ""}" data-act="mile" data-id="${m.pts}" ${can ? "" : "disabled"}><b>${m.pts}</b><span>${rewardText(scaledReward(s, m))}</span></button>`;
  }).join("");
  const day = nextSignDay(s, now);
  const signed = signedToday(s, now);
  const days = B.daily.signin.map((r, i) => `<div class="sday ${i + 1 < day || (signed && i + 1 === day) ? "got" : i + 1 === day ? "today" : ""}"><b>第${i + 1}天</b><span>${rewardText(scaledReward(s, r))}</span></div>`).join("");
  return `<div class="card"><h3>每日任務　活躍度 ${pts}/${top}</h3><div class="bar"><button class="gold grow" data-act="dailyall" ${hasDailyClaim(se) || !signedToday(s, now) ? "" : "disabled"}>⚡ 一鍵領取（簽到＋任務＋寶箱）</button></div><div class="pity"><i style="width:${Math.min(100, (pts / top) * 100)}%"></i></div>
    <div class="chests">${miles}</div></div>
    <div class="card"><h3>今日任務</h3>${tasks}</div>
    <div class="card"><h3>七日簽到</h3><div class="sdays">${days}</div>
      <div class="bar"><button class="gold grow" data-act="signin" ${signed ? "disabled" : ""}>${signed ? "今日已簽到" : `簽到（第 ${day} 天）`}</button></div></div>`;
}

const FACTION_NAME: Record<string, string> = { tian: "天界", fan: "梵境", xuan: "玄門", you: "幽冥", yao: "妖魔" };
/** the faction cycle for today's boss, with how many of the fielded gods counter it: the one team choice the world boss rewards */
function wbFactionTip(s: Session["state"], f: string | undefined): string {
  if (!f) return "";
  const counter = Object.keys(BEATS).find((k) => BEATS[k] === f), weak = BEATS[f];
  const fac = (id: string | null) => (id ? heroById.get(id)?.faction : undefined);
  const nCounter = counter ? s.team.filter((id) => fac(id) === counter).length : 0, nWeak = weak ? s.team.filter((id) => fac(id) === weak).length : 0;
  const pct = (x: number) => Math.round(Math.abs(x - 1) * 100);
  if (!counter) return `<div class="tip"><b>屬性</b>：今天的 Boss 屬${FACTION_NAME[f]}，沒有克制關係，派最能打的隊伍就好。</div>`;
  return `<div class="tip"><b>屬性</b>：今天的 Boss 屬${FACTION_NAME[f]}。${FACTION_NAME[counter]}神明打它傷害 +${pct(B.advantage)}%（上場 ${nCounter} 位）${weak ? `；${FACTION_NAME[weak]}神明打它 −${pct(B.disadvantage)}%（上場 ${nWeak} 位）` : ""}。換陣容在「征戰」頁的出戰陣容。</div>`;
}

/** 世界王: today's boss, attempts, the best score and the damage tiers (each paid once a day) */
function worldBoss(se: Session, now: number): string {
  const s = se.state, wb = s.worldBoss;
  if (!wbUnlocked(s)) return `<div class="card"><h3>世界王</h3><div class="meta">通關第 ${B.worldBoss.minStage} 關後開放。每天輪替一隻章節 Boss，沒有血量上限，60 秒內打出越多傷害，領的獎勵越多。</div></div>`;
  const id = wbBossId(now), def = enemyById.get(id), left = wbAttemptsLeft(s, now), unit = wbUnit(s), ready = wbReady(s, now);
  const BW = B.worldBoss.breakWindow, breaks = (e: { type: string }) => e.type === "stun" || e.type === "silence";
  const team = s.team.filter((x): x is string => !!x);
  const breakers = team.filter((x) => { const h = heroById.get(x); return !!h && !!skillById.get(h.active)?.effects?.some(breaks); }).length;
  const ultBreaks = team.length > 0 && ultOf(team.map((x) => heroById.get(x)!.faction)).effects.some(breaks);
  const rows = B.worldBoss.tiers.map((_, i) => {
    const tgt = wbTarget(s, i), done = wb.claimed.includes(i), can = ready.includes(i), r = wbTierReward(s, i);
    return `<div class="goal ${done ? "done" : can ? "ready" : ""}"><div class="gtxt"><b>第 ${i + 1} 階　${fmt(tgt)} 傷害</b><div class="meta">${B.worldBoss.tiers[i]!.x} 倍同級 Boss 血量　<span class="rw">${esc(rewardText({ gold: r.gold, dew: r.dew, ticket: r.ticket }))}</span></div>
      <div class="gbar"><i style="width:${Math.min(100, (wb.best / tgt) * 100)}%"></i></div></div>
      <div class="gside">${done ? `<span class="tick">✔ 已領</span>` : `<button class="small ${can ? "gold" : ""}" data-act="wbclaim" data-id="${i}" ${can ? "" : "disabled"}>領取</button>`}</div></div>`;
  }).join("");
  return `<div class="card"><h3>世界王　今日：${esc(def?.name ?? id)}</h3>
    <div class="wbhero"><img src="${art("enemies", id)}" alt=""><div><div class="meta">血量沒有上限，限時 ${B.worldBoss.limit} 秒；結果是你打出的總傷害。每天換一隻章節 Boss，次日 0 點（UTC）重置獎勵；沒用完的次數會留到隔天（最多多存 ${B.worldBoss.carryMax} 次）。</div>
    <div class="meta">今日最佳 <b>${fmt(wb.best)}</b>（${(wb.best / unit).toFixed(1)} 隻同級 Boss）　歷史最佳 ${fmt(wb.top)}　剩餘 ${left}/${wbAttemptsMax(se.state, now)} 次${wb.carry ? `（含之前留下的 ${wb.carry} 次）` : ""}</div></div></div>
    <div class="puzzle">${wbFactionTip(s, def?.faction)}<div class="tip">打法提示：Boss 蓄力「魔威」時用眩暈或沉默打斷它，會露出 ${BW.dur} 秒破綻，這段時間傷害 ×${BW.mult}。有眩暈或沉默技能的神明會把技能留到它蓄力時才放，你的隊伍有 ${breakers} 位${breakers ? "" : "，換幾位進來分數會高很多"}。${ultBreaks ? "你的神通也能打斷，留到它蓄力時再點。" : ""}</div></div>
    <div class="bar"><button class="primary grow" data-act="wbgo" ${left > 0 && !se.challenge ? "" : "disabled"}>挑戰世界王（${left}/${wbAttemptsMax(se.state, now)}）</button>${wbQuickOpen(s) ? `<button class="grow" data-act="wbquick" ${left > 0 && !se.challenge ? "" : "disabled"}>⏩ 快速挑戰全部</button>` : ""}<button class="gold grow" data-act="wbclaimall" ${ready.length ? "" : "disabled"}>⚡ 一鍵領取（${ready.length} 階）</button></div></div>
    <div class="card"><h3>傷害獎勵（每階每天領一次）</h3>${rows}</div>`;
}

/** 周天試煉: this week's rule, the best score, five score tiers (each paid once a week) and the record of past weeks */
function weekly(se: Session, now: number): string {
  const s = se.state, W = B.weekly;
  if (!weeklyUnlocked(s)) return `<div class="card"><h3>周天試煉</h3><div class="meta">通關第 ${W.minStage} 關後開放。每週一換一條特殊規則，打 ${W.waves} 波怪、可以無限重試，依最高分領獎，每週一次。</div></div>`;
  const ready = weeklyReady(s, now), wk = s.weekly, rule = weeklyRule(wk.week);
  const left = weekEndsIn(now), days = Math.floor(left / 86_400_000), hours = Math.floor((left % 86_400_000) / 3_600_000);
  const rows = W.tiers.map((t, i) => {
    const done = wk.claimed.includes(i), can = ready.includes(i), r = weeklyTierReward(s, i);
    return `<div class="goal ${done ? "done" : can ? "ready" : ""}"><div class="gtxt"><b>第 ${i + 1} 階　${t.score} 分</b><div class="meta">${t.score >= W.waves * 1000 ? `全部通關且剩 ${(t.score - W.waves * 1000) / 10} 秒以上` : `打到第 ${Math.floor(t.score / 1000) + 1} 波`}　<span class="rw">${esc(rewardText({ gold: r.gold, dew: r.dew, ticket: r.ticket }))}</span></div>
      <div class="gbar"><i style="width:${Math.min(100, (wk.best / t.score) * 100)}%"></i></div></div>
      <div class="gside">${done ? `<span class="tick">✔ 已領</span>` : `<button class="small ${can ? "gold" : ""}" data-act="wkclaim" data-id="${i}" ${can ? "" : "disabled"}>領取</button>`}</div></div>`;
  }).join("");
  const nextRule = weeklyRule(weekKey(now) + 1);
  const hist = wk.history.length ? wk.history.map((h) => `<div class="row2"><span style="flex:1">${esc(WEEKLY_RULES.find((x) => x.id === h.rule)?.name ?? "舊規則")}</span><b>${h.best} 分</b></div>`).join("") : `<div class="meta">還沒有紀錄：打完本週，下週一會留在這裡。</div>`;
  return `<div class="card"><h3>周天試煉　本週：${esc(rule.name)}</h3>
    <div class="puzzle"><div class="tip"><b>本週規則</b>：${esc(rule.desc)}</div><div class="tip">打法提示：${esc(rule.tip)}</div></div>
    <div class="meta">${W.waves} 波、限時 ${W.limit} 秒，最後一波有章節 Boss。每清一波 1000 分，倒下的那一波依打掉的血量計分；全部通關再加剩餘秒數 ×10。可以無限重試，只記最高分。</div>
    <div class="meta">本週最佳 <b>${wk.best}</b> 分　歷史最佳 ${wk.top} 分　已挑戰 ${wk.tries} 次　還剩 ${days} 天 ${hours} 小時換規則（下週：${esc(nextRule.name)}）</div>
    <div class="bar"><button class="primary grow" data-act="wkgo" ${se.challenge ? "disabled" : ""}>挑戰周天試煉</button><button class="gold grow" data-act="wkclaimall" ${ready.length ? "" : "disabled"}>⚡ 一鍵領取（${ready.length} 階）</button></div></div>
    <div class="card"><h3>分數獎勵（每階每週領一次）</h3>${rows}</div>
    <div class="card"><h3>過去幾週</h3>${hist}</div>`;
}

// ---------------------------------------------------------------- 魔潮無盡 (Push-your-luck endless wave survival)
function horde(se: Session, now: number): string {
  const s = se.state;
  const hs = ensureHorde(s, now);
  const run = hs.run;
  if (!run) {
    const left = hordeEntriesLeft(s, now);
    const sample = hordeRewardFor(s, 6, Math.max(HORDE.unlock, Math.round(s.maxCleared * 0.85)), false);
    return `<div class="card riftintro" style="padding:0;overflow:hidden">
      <div class="mode-hero" style="background-image:url('${art("bg", "c5")}')"><span>無盡生存・見好就收還是搏翻倍？</span><h3>🔥 魔潮無盡</h3></div>
      <div style="padding:10px 12px 12px">
        <div class="meta">每 3 波為 1 節（第 3 波為章節魔王），血量跨節延續！每突破一節可 <b>三選一魔潮戰術印記</b>，並自由抉擇：<b>見好就收</b> 帶走 100% 戰利品，或 <b>深入下一節</b> 搏取遞增倍率獎勵（戰敗仍保底帶回 60%）！</div>
        <div class="meta" style="margin-top:4px">歷史最高突破：<b>${hs.bestWaves}</b> 波・突破 6 波參考獎勵：靈石 ${fmt(sample.gold)}、仙露 ${fmt(sample.dew)}、盛典靈幣 ${sample.tokens}、寶庫靈鑰 ${sample.keys}</div>
        <div class="bar"><button class="primary grow" data-act="hordestart" ${left > 0 && !se.challenge ? "" : "disabled"}>開啟魔潮戰役（今日剩 ${left}/${HORDE.daily} 次）</button></div>
      </div></div>
      <div class="card"><h3>魔潮戰術印記一覽（${HORDE_PERKS.length}）</h3><details><summary class="meta">展開全部可選印記</summary><div class="blinfo">${HORDE_PERKS.map((p) => `<div class="blrow r-${p.rarity}"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></div>`).join("")}</div></details></div>`;
  }
  const hp = run.team.filter((x): x is string => !!x).map((id) => {
    const v = run.hp[id] ?? 0; const d = heroById.get(id)!;
    return `<div class="rh ${v <= 0 ? "dead" : ""}"><img src="${art("heroes", id)}" alt=""><i><u style="width:${Math.round(v * 100)}%"></u></i><small>${v <= 0 ? "陣亡" : Math.round(v * 100) + "%"}</small><span title="${esc(d.name)}">${esc(shortName(d.name))}</span></div>`;
  }).join("");
  const curRw = hordeRewardFor(s, run.wavesCleared, run.stageEq, false);
  const perksHtml = run.perks.length
    ? run.perks.map((id) => { const p = hordePerkById.get(id); return p ? `<span class="bl r-${p.rarity}" title="${esc(p.desc)}">${esc(p.name)}</span>` : ""; }).join("")
    : `<span class="meta">尚未選擇印記（突破第 1 節後三選一）</span>`;
  let actionBox = "";
  if (run.pendingPerks) {
    actionBox = `<div class="card rpend"><h3>⚡ 突破成功！選擇 1 項魔潮戰術印記</h3>
      <div class="blgrid">${run.pendingPerks.map((id) => {
        const p = hordePerkById.get(id)!;
        return `<button class="blcard r-${p.rarity}" data-act="hordeperk" data-id="${p.id}"><small>${p.rarity === "epic" ? "史詩" : p.rarity === "rare" ? "稀有" : "普通"}</small><b>${esc(p.name)}</b><span>${esc(p.desc)}</span></button>`;
      }).join("")}</div></div>`;
  } else {
    actionBox = `<div class="card rpend">
      <h3>⚔ 第 ${run.segment} 節（第 ${(run.segment - 1) * 3 + 1}–${run.segment * 3} 波・難度 ×${(HORDE.baseScale + (run.segment - 1) * HORDE.segStep).toFixed(2)}）</h3>
      <div class="meta">目前累計戰利品：${run.wavesCleared > 0 ? `靈石 ${fmt(curRw.gold)}、仙露 ${fmt(curRw.dew)}${curRw.ticket ? `、天命符 ${curRw.ticket}` : ""}、🏮靈幣 ${curRw.tokens}、🗝靈鑰 ${curRw.keys}` : "尚未突破波次"}</div>
      <div class="bar">
        <button class="primary grow" data-act="hordefight" ${se.challenge ? "disabled" : ""}>${se.challenge ? "戰鬥進行中…" : `迎戰第 ${run.segment} 節`}</button>
        ${run.wavesCleared > 0 ? `<button class="gold" data-act="hordecash" ${se.challenge ? "disabled" : ""}>💰 見好就收（領 100%）</button>` : `<button class="small danger" data-act="hordecash" ${se.challenge ? "disabled" : ""}>撤退</button>`}
      </div>
    </div>`;
  }
  return `<div class="card"><h3>🔥 魔潮無盡・已突破 ${run.wavesCleared} 波</h3>
    <div class="rteam">${hp}</div>
    <div class="blbar">${perksHtml}</div></div>` + actionBox;
}

// ---------------------------------------------------------------- 神算殘局 (Curated Fair Tactical Puzzles)
const FOCUS_NAME: Record<FocusPolicy, string> = { front: "前排優先", back: "後排優先", weak: "殘血優先", threat: "威脅優先" };
function puzzle(se: Session, ps: PanelState): string {
  const s = se.state;
  const pzState = ensurePuzzles(s);
  const cur = puzzleById.get(ps.pzId ?? "") ?? PUZZLES[0]!;
  if (ps.pzId !== cur.id) {
    ps.pzId = cur.id;
    ps.pzTeam = [...cur.defaultTeam];
    ps.pzForm = "free";
    ps.pzFocus = "front";
    ps.pzStances = {};
  }
  const selTeam = ps.pzTeam ?? [...cur.defaultTeam];
  const selForm = ps.pzForm ?? "free";
  const selFocus = ps.pzFocus ?? "front";
  const selStances = ps.pzStances ?? {};

  const nav = `<div class="pz-nav">${PUZZLES.map((p, idx) => {
    const ok = pzState.cleared.includes(p.id);
    return `<button class="small ${p.id === cur.id ? "primary" : ""} ${ok ? "done" : ""}" data-act="pzsel" data-id="${p.id}">${ok ? "✔ " : ""}${idx + 1}. ${esc(p.tag)}</button>`;
  }).join("")}</div>`;

  const poolHtml = cur.pool.map((id) => {
    const d = heroById.get(id)!;
    const on = selTeam.includes(id);
    const stIdx = selStances[id] ?? 0;
    const build = heroBuildOf(id);
    const stName = stIdx === 0 ? "本源" : build.stances[stIdx - 1]!.name;
    return `<div class="pz-hero ${on ? "on" : ""}">
      <button class="pz-pick" data-act="pztoggle" data-id="${id}">
        <img src="${art("heroes", id)}" alt="${esc(d.name)}">
        <b>${esc(shortName(d.name, 5))}</b>
        <small>${on ? "✔ 上陣" : "點擊上陣"}</small>
      </button>
      ${on ? `<button class="pz-stance" data-act="pzstance" data-id="${id}" title="點擊切換心法流派">心法：${esc(stName)}</button>` : ""}
    </div>`;
  }).join("");

  const forms = FORMATIONS.map((f) => `<button class="small ${selForm === f.id ? "primary" : ""}" data-act="pzform" data-id="${f.id}">${esc(f.name)}</button>`).join("");
  const foci = (["front", "back", "weak", "threat"] as FocusPolicy[]).map((f) => `<button class="small ${selFocus === f ? "primary" : ""}" data-act="pzfocus" data-id="${f}">${FOCUS_NAME[f]}</button>`).join("");
  const cleared = pzState.cleared.includes(cur.id);

  return `<div class="card">
    <h3>♟ 神算殘局（已破 ${pzState.cleared.length}/${PUZZLES.length} 局）</h3>
    <div class="meta">公平數值純策略挑戰（統一 Lv50 / 2★ / 一覺）！自由挑選指定神明、陣法、集火與心法，無限重試不花體力！</div>
    ${nav}
  </div>
  <div class="card">
    <div class="fest-top"><h3>${esc(cur.name)}</h3><span class="meta">${cleared ? "✔ 已首破" : `首破：天命符 +${cur.reward.ticket}・仙玉 +${cur.reward.jade}・🏮${cur.reward.tokens}`}</span></div>
    <div class="meta" style="margin:4px 0 8px">${esc(cur.desc)}</div>
    <div class="meta"><b>1. 挑選上陣神明（${selTeam.length}/${cur.maxTeam} 位，點下方可切換心法）：</b></div>
    <div class="pz-grid">${poolHtml}</div>
    <div class="meta" style="margin-top:8px"><b>2. 選擇陣法：</b></div>
    <div class="bar" style="flex-wrap:wrap">${forms}</div>
    <div class="meta" style="margin-top:8px"><b>3. 選擇集火目標：</b></div>
    <div class="bar" style="flex-wrap:wrap">${foci}</div>
    <details style="margin-top:8px"><summary class="meta">💡 展開策士錦囊（破陣提示）</summary><div class="puzzle" style="margin-top:4px"><div class="tip">${esc(cur.hint)}</div></div></details>
    <div class="bar" style="margin-top:10px"><button class="primary grow" data-act="pzgo" data-id="${cur.id}" ${se.challenge || selTeam.length === 0 ? "disabled" : ""}>${se.challenge ? "戰鬥進行中…" : "⚔ 開始破陣"}</button></div>
  </div>`;
}

export interface ActCtx {
  se: Session; now: number; ps: PanelState;
  toast: (m: string) => void;
  /** show a result box (title, lines) */
  result: (title: string, lines: string[]) => void;
  /** a challenge just started (the stage is always visible, so nothing is switched) */
  watch: () => void;
  rerender: () => void;
}

/** returns true when the action belonged to this panel */
export function challengeAct(act: string, id: string, c: ActCtx): boolean {
  const s = c.se.state;
  const start = (r: MResult<Challenge>) => {
    if (!r.ok) { c.toast(r.msg); c.rerender(); return; }
    c.se.startChallenge(r.value); c.watch();
  };
  switch (act) {
    case "chsub": c.ps.sub = id as Sub; c.rerender(); return true;
    case "hordestart": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } const r = startHorde(s, c.now, c.se.rng); if (!r.ok) c.toast(r.msg); c.se.save(); c.rerender(); return true; }
    case "hordefight": if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } start(prepareHordeSegment(s, c.now)); c.rerender(); return true;
    case "hordeperk": { const r = pickHordePerk(s, c.now, id); c.toast(r.ok ? r.value : r.msg); c.se.save(); c.rerender(); return true; }
    case "hordecash": { if (c.se.challenge) { c.toast("戰鬥中不能撤退"); return true; } const r = cashOutHorde(s, c.now); if (!r.ok) c.toast(r.msg); else c.result("魔潮無盡・結算", r.value); c.se.save(); c.rerender(); return true; }
    case "pzsel": {
      const p = puzzleById.get(id);
      if (p) { c.ps.pzId = p.id; c.ps.pzTeam = [...p.defaultTeam]; c.ps.pzForm = "free"; c.ps.pzFocus = "front"; c.ps.pzStances = {}; }
      c.rerender(); return true;
    }
    case "pztoggle": {
      const p = puzzleById.get(c.ps.pzId ?? "") ?? PUZZLES[0]!;
      const t = [...(c.ps.pzTeam ?? p.defaultTeam)];
      const idx = t.indexOf(id);
      if (idx >= 0) t.splice(idx, 1);
      else if (t.length < p.maxTeam) t.push(id);
      else c.toast(`本關最多上陣 ${p.maxTeam} 位神明，請先點掉一位`);
      c.ps.pzTeam = t; c.rerender(); return true;
    }
    case "pzstance": {
      const st = { ...(c.ps.pzStances ?? {}) };
      st[id] = (((st[id] ?? 0) + 1) % 3) as 0 | 1 | 2;
      c.ps.pzStances = st; c.rerender(); return true;
    }
    case "pzform": c.ps.pzForm = id; c.rerender(); return true;
    case "pzfocus": c.ps.pzFocus = id as FocusPolicy; c.rerender(); return true;
    case "pzgo": {
      if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; }
      const p = puzzleById.get(id) ?? PUZZLES[0]!;
      start(preparePuzzle(s, p.id, { team: c.ps.pzTeam ?? p.defaultTeam, formation: c.ps.pzForm, focus: c.ps.pzFocus, stances: c.ps.pzStances }));
      return true;
    }
    case "riftstart": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } const r = startRun(s, c.now, c.se.rng); if (!r.ok) c.toast(r.msg); c.se.save(); c.rerender(); return true; }
    case "riftextra": { const r = buyExtra(s, "rift", c.now); c.toast(r.ok ? `已加購秘境次數（${r.value}）` : r.msg); c.se.save(); c.rerender(); return true; }
    case "riftgo": { const r = enter(s, Number(id)); if (!r.ok) c.toast(r.msg); c.se.save(); c.rerender(); return true; }
    case "riftfight": if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } start(prepareFight(s)); c.rerender(); return true;
    case "riftbless": { const r = pickBlessing(s, id === "skip" ? null : id); c.toast(r.ok ? r.value : r.msg); c.se.save(); c.rerender(); return true; }
    case "riftevent": { const r = chooseEvent(s, Number(id)); if (!r.ok) c.toast(r.msg); else if (r.value) c.result("奇遇", [r.value]); c.se.save(); c.rerender(); return true; }
    case "riftshop": { const r = shopBuy(s, id === "heal" ? "heal" : Number(id)); c.toast(r.ok ? r.value : r.msg); c.se.save(); c.rerender(); return true; }
    case "riftleave": { const r = leave(s); if (!r.ok) c.toast(r.msg); c.se.save(); c.rerender(); return true; }
    case "riftspring": { const r = spring(s, id === "bless" ? "bless" : "heal"); c.toast(r.ok ? r.value : r.msg); c.se.save(); c.rerender(); return true; }
    case "riftquit": { if (c.se.challenge) { c.toast("戰鬥中不能結束"); return true; } const r = abandonRun(s); if (!r.ok) c.toast(r.msg); else c.result(r.value.title, r.value.lines); c.se.save(); c.rerender(); return true; }
    case "towersel": c.ps.towerSel = Number(id); c.rerender(); return true;
    // fighting the newest floor follows the frontier, so the card moves on after a win (playtest A: it stayed on a floor already cleared)
    case "towergo": if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } if (Number(id) > s.tower.best) c.ps.towerSel = 0; start(prepareTower(s, Number(id), c.se.rng)); return true;
    case "dgstep": { const [d, delta] = id.split(":"); const un = unlockedLevel(s, d as string); c.ps.dgSel[d as string] = Math.min(un, Math.max(1, (c.ps.dgSel[d as string] ?? un) + Number(delta))); c.rerender(); return true; }
    case "dggo": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } const [d, lv] = id.split(":"); start(prepareDungeon(s, d as string, Number(lv), c.se.rng)); return true; }
    case "sweepall": { const r = sweepAll(s, c.se.rng); if (!r.ok) c.toast(r.lines[0] ?? "沒有可掃蕩的副本"); else c.result("一鍵掃蕩", r.lines); c.se.save(); c.rerender(); return true; }
    case "dailyall": { const r = claimDailyAll(s, c.now); if (!r.ok) c.toast(r.lines[0] ?? "今天沒有可領的獎勵"); else c.result("一鍵領取", r.lines); c.se.save(); c.rerender(); return true; }
    case "dgsweep": { const r = sweepDungeon(s, id, c.se.rng); if (!r.ok) c.toast(r.msg); else c.result("掃蕩完成", r.value); c.se.save(); c.rerender(); return true; }
    case "arenago": if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } start(prepareArena(s, Number(id), c.se.rng)); return true;
    case "arenachest": { const r = claimArenaChest(s); if (!r.ok) c.toast(r.msg); else c.result("段位獎勵", r.value); c.se.save(); c.rerender(); return true; }
    case "arenarefresh": { const r = refreshFoes(s); if (!r.ok) c.toast(r.msg); c.rerender(); return true; }
    case "wbgo": if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } start(prepareWorldBoss(s, c.now, c.se.rng)); return true;
    case "wbclaim": { const r = claimWbTier(s, c.now, Number(id)); if (!r.ok) c.toast(r.msg); else c.result("世界王獎勵", r.lines); c.se.save(); c.rerender(); return true; }
    case "towerpush": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } const r = pushTower(s, c.se.rng); if (!r.ok) c.toast(r.lines[0] ?? "沒有可連闖的樓層"); else { c.ps.towerSel = 0; c.result("試煉之塔・連闖", r.lines); } c.se.save(); c.rerender(); return true; }
    case "dgpush": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } const r = pushDungeons(s, c.se.rng); if (!r.ok) c.toast(r.lines[0] ?? "沒有可連闖的新層"); else { for (const d of B.dungeons) delete c.ps.dgSel[d.id]; c.result("副本・新層連闖", r.lines); } c.se.save(); c.rerender(); return true; }
    case "wbquick": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } const r = quickWorldBoss(s, c.now, c.se.rng); if (!r.ok) c.toast(r.msg); else c.result("世界王・快速挑戰", r.lines); c.se.save(); c.rerender(); return true; }
    case "wbclaimall": { const r = claimWbAll(s, c.now); if (!r.ok) c.toast(r.msg); else c.result("世界王獎勵", r.lines); c.se.save(); c.rerender(); return true; }
    case "wkgo": if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } start(prepareWeekly(s, c.now)); return true;
    case "wkclaim": { const r = claimWeeklyTier(s, c.now, Number(id)); if (!r.ok) c.toast(r.msg); else c.result("周天試煉獎勵", r.lines); c.se.save(); c.rerender(); return true; }
    case "wkclaimall": { const r = claimWeeklyAll(s, c.now); if (!r.ok) c.toast(r.msg); else c.result("周天試煉獎勵", r.lines); c.se.save(); c.rerender(); return true; }
    case "taskclaim": { const r = claimTask(s, id); if (!r.ok) c.toast(r.msg); c.se.save(); c.rerender(); return true; }
    case "mile": { const r = claimMilestone(s, Number(id)); if (!r.ok) c.toast(r.msg); else c.result("活躍度獎勵", r.value); c.se.save(); c.rerender(); return true; }
    case "signin": { const r = claimSignin(s, c.now); if (!r.ok) c.toast(r.msg); else c.result("簽到成功", r.value); c.se.save(); c.rerender(); return true; }
    default: return false;
  }
}
