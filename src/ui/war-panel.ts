// 三界爭鋒 (war map + 3-squad siege + AI diplomacy) & 巔峰論劍 (3v3 田忌賽馬) UI panels.
// Pure HTML builders + action dispatcher, plugged into strategy-panel.ts.
import { enemyById, heroById } from "../core/data";
import { WAR_BANNERS } from "../core/premium";
import {
  PEAK, PEAK_PERSONA, abandonPeak, getPeakRun, peakLeft, peakOpponents, peakScoutsLeft, peakTier,
  peakUnlocked, preparePeakRound, refreshPeakOpponents, scoutPeakRun, startPeakMatch, swapPeakOrder,
} from "../core/modes/peak";
import {
  KIND_LABEL, SECTS, SECT_NAME, WAR, WAR_NODES, adjacentTo, allySect, autoFillSquads,
  claimWarSeasonReward, declareWar, ensureWar, garrisonNode, giftSect, nodePowerEst,
  prepareWarAttack, scoutNode, scoutsPerDay, setSquad, sowDiscord, squadAvgHp, squadHeroes,
  squadPower, standings, warGiftCost, warPassActive, warSeasonNo, warSeasonOf, warUnlocked,
  type AiSectId, type SectId,
} from "../core/modes/war";
import type { Session } from "../core/session";
import { art } from "./art";

export interface WarUiState {
  /** selected map node id (0..12) */
  node: number;
  /** war sub-view: map | squads | dipl */
  view: "map" | "squads" | "dipl";
  /** which squad (0..2) is currently being edited in the squads view */
  editSq: number;
  /** selected slot in 巔峰論劍 order swap (0..2) */
  peakSel: number | null;
}
export const defaultWarUi = (): WarUiState => ({ node: 8, view: "map", editSq: 0, peakSel: null });

const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : String(Math.floor(n)));

function myBannerColor(se: Session): string {
  const id = se.state.premium?.warBanner ?? "gold";
  return WAR_BANNERS.find((b) => b.id === id)?.color ?? "#f6c95f";
}
function ownerColor(se: Session, owner: SectId | "yao"): string {
  if (owner === "me") return myBannerColor(se);
  if (owner === "yao") return "#7e86a8";
  return SECTS.find((x) => x.id === owner)?.color ?? "#888";
}

// ---------------------------------------------------------------- 三界爭鋒
export function renderWar(se: Session, now: number, w: WarUiState): string {
  const s = se.state;
  if (!warUnlocked(s)) {
    return `<div class="card"><h3>通關第 ${WAR.unlock} 關後開放三界爭鋒</h3>
      <div class="meta">目前最高第 ${s.maxCleared} 關。13 格三界地圖、三支戰隊車輪攻城、守軍血量保留、斥候情報與三大 AI 宗門結盟／離間。</div></div>`;
  }
  const b = ensureWar(s, now);
  const season = warSeasonOf(now);
  const rankList = standings(b);
  const myRank = rankList.findIndex((x) => x.id === "me") + 1;
  const subBar = `<div class="pills slim">
    <button class="pill ${w.view === "map" ? "on" : ""}" data-act="wview" data-id="map">地圖攻伐</button>
    <button class="pill ${w.view === "squads" ? "on" : ""}" data-act="wview" data-id="squads">三隊編成</button>
    <button class="pill ${w.view === "dipl" ? "on" : ""}" data-act="wview" data-id="dipl">外交情報${b.marches.length ? ' <i class="dot"></i>' : ""}</button>
  </div>`;

  const seasonBanner = b.lastSeason && !b.lastSeason.claimed
    ? `<div class="card alert"><h3>🏆 第 ${warSeasonNo(b, b.lastSeason.season)} 季結算：第 ${b.lastSeason.rank} 名「${esc(b.lastSeason.title)}」</h3>
        <div class="meta">積分 ${b.lastSeason.score}，獎勵：仙玉 ${b.lastSeason.jade}、天命符 ${b.lastSeason.ticket}</div>
        <div class="bar"><button class="gold grow" data-act="wclaim">領取賽季獎勵</button></div></div>` : "";

  const head = `<div class="card"><h3>三界爭鋒　<small class="meta">第 ${warSeasonNo(b, season)} 季（3 日一季）・目前第 ${myRank} 名</small>${warPassActive(s, now) ? '<span class="vipb">爭鋒戰令</span>' : ""}</h3>
    <div class="kv"><span>宣戰令 <b>${Math.max(0, WAR.declsPerDay - b.decls)}/${WAR.declsPerDay}</b></span>
      <span>斥候令 <b>${Math.max(0, scoutsPerDay(s, now) - b.scouts)}/${scoutsPerDay(s, now)}</b></span>
      <span>外交禮 <b>${Math.max(0, WAR.giftsPerDay - b.gifts)}/${WAR.giftsPerDay}</b></span></div>
    <div class="wstand">${rankList.map((r, i) => `<span class="ws-chip ${r.id === "me" ? "me" : ""}" style="border-color:${ownerColor(se, r.id)}">#${i + 1} ${SECT_NAME[r.id]} <b>${Math.floor(r.score)}</b></span>`).join("")}</div>
    <div class="meta">三大宗門為本機模擬，會主動擴張、結盟或趁虛而入。</div></div>`;

  if (w.view === "squads") return subBar + head + renderSquads(se, b, w);
  if (w.view === "dipl") return subBar + head + renderDipl(se, b, now);

  // Map view: SVG edges + interactive nodes over ./assets/bg/war.png
  const edges: string[] = [];
  const seen = new Set<string>();
  for (const n of WAR_NODES) {
    for (const nb of n.adj) {
      const key = n.id < nb ? `${n.id}-${nb}` : `${nb}-${n.id}`;
      if (seen.has(key)) continue; seen.add(key);
      const t = WAR_NODES[nb]!;
      edges.push(`<line x1="${n.x}" y1="${n.y}" x2="${t.x}" y2="${t.y}" />`);
    }
  }
  const adjMe = new Set(adjacentTo(b, "me"));
  const nodesHtml = WAR_NODES.map((def, i) => {
    const st = b.nodes[i]!;
    const col = ownerColor(se, st.owner);
    const sel = w.node === i;
    const locked = st.declBy && st.declUntil > now;
    const underAttack = b.marches.some((m) => m.node === i);
    const gar = b.squadMeta.findIndex((m) => m.garrison === i);
    const badge = underAttack ? "⚔" : locked ? "🔒" : gar >= 0 ? `守${gar + 1}` : def.kind === "gate" ? "★5" : def.kind === "altar" ? "×3" : "";
    return `<button class="wnode ${def.kind} ${sel ? "sel" : ""} ${adjMe.has(i) ? "adj" : ""}" style="left:${def.x}%;top:${def.y}%;--nc:${col}" data-act="wnode" data-id="${i}" title="${esc(def.name)}（${SECT_NAME[st.owner]}）">
      <span class="wn-dot">${badge}</span><em>${esc(def.name)}</em></button>`;
  }).join("");

  const mapCard = `<div class="card wmap-card"><div class="wmap" style="background-image:url('${art("bg", "war")}')">
    <svg class="wedges" viewBox="0 0 100 100" preserveAspectRatio="none">${edges.join("")}</svg>
    ${nodesHtml}</div>
    <div class="meta" style="margin-top:6px">點地圖據點查看詳情。金框閃爍＝相鄰可攻打；🔒＝宣戰鎖定 20 分鐘；⚔＝敵軍進軍中。</div></div>`;

  return subBar + seasonBanner + head + mapCard + renderNodeDetail(se, b, now, w.node);
}

function renderNodeDetail(se: Session, b: ReturnType<typeof ensureWar>, now: number, nodeId: number): string {
  const s = se.state;
  const def = WAR_NODES[nodeId]!, st = b.nodes[nodeId]!;
  const isMe = st.owner === "me";
  const isAdj = adjacentTo(b, "me").includes(nodeId);
  const myDecl = st.declBy === "me" && st.declUntil > now;
  const est = nodePowerEst(s, st);
  const garIdx = b.squadMeta.findIndex((m) => m.garrison === nodeId);

  let body = `<div class="meta">類型：<b>${KIND_LABEL[def.kind]}</b>・積分 <b>${def.ptsPerHour}/時</b>${def.defHpBonus ? `・守軍生命 +${Math.round(def.defHpBonus * 100)}%` : ""}・歸屬：<b style="color:${ownerColor(se, st.owner)}">${SECT_NAME[st.owner]}</b></div>`;

  if (def.kind === "capital") {
    body += `<div class="meta">宗門主殿不可攻佔。</div>`;
  } else if (isMe) {
    body += `<div class="meta">駐守狀態：${garIdx >= 0 ? `<b>第 ${garIdx + 1} 戰隊駐守中</b>（戰力 ${fmt(squadPower(s, garIdx))}，出擊時須先撤回）` : "僅有弟子守軍（極易被敵宗攻陷）"}</div>
      <div class="bar">${[0, 1, 2].map((i) => `<button class="small ${garIdx === i ? "on" : ""}" data-act="wgarrison" data-id="${nodeId}:${i}">派第${i + 1}隊守</button>`).join("")}
      ${garIdx >= 0 ? `<button class="small ghost" data-act="wgarrison" data-id="${nodeId}:-1">撤回</button>` : ""}</div>`;
  } else {
    // Show enemy defenders (exact if scouted, else band + 1 preview)
    const defList = st.defs.map((dt, idx) => {
      const pct = Math.round(dt.hp * 100);
      if (st.scouted) {
        const names = dt.ids.map((id) => (dt.kind === "hero" ? heroById.get(id)?.name : enemyById.get(id)?.name) ?? id).join("、");
        return `<div class="wdef"><span>守軍 ${idx + 1}：${esc(names)}</span><b>血量 ${pct}%</b></div>`;
      }
      const first = (dt.kind === "hero" ? heroById.get(dt.ids[0]!)?.name : enemyById.get(dt.ids[0]!)?.name) ?? "未知";
      return `<div class="wdef"><span>守軍 ${idx + 1}：${esc(first)} 等 ${dt.ids.length} 位（未偵查）</span><b>血量 ${pct}%</b></div>`;
    }).join("");
    body += `<div class="meta">殘存守軍：<b>${est.alive}/${est.teams} 隊</b>・預估戰力 <b>${st.scouted ? fmt(est.power) : `${fmt(est.band[0])}–${fmt(est.band[1])}`}</b></div>${defList}`;

    if (myDecl) {
      body += `<div class="meta good">已宣戰鎖定（剩 <i data-until="${st.declUntil}"></i>）：其他宗門無法插手！守軍損傷會保留，同隊連勝有連斬疲勞。</div>
        <div class="bar">${[0, 1, 2].map((i) => {
          const m = b.squadMeta[i]!, ids = squadHeroes(s, i);
          const fat = Math.min(40, (st.siegeWins[i] ?? 0) * 10);
          const dis = !ids.length || m.garrison !== null || m.stamina < 1 || !!se.challenge;
          return `<button class="primary grow" data-act="wattack" data-id="${nodeId}:${i}" ${dis ? "disabled" : ""}>第${i + 1}隊攻（體${m.stamina}・血${Math.round(squadAvgHp(s, b, i) * 100)}%${fat ? `・疲−${fat}%` : ""}）</button>`;
        }).join("")}</div>`;
    } else {
      body += `<div class="bar">
        <button class="gold grow" data-act="wdeclare" data-id="${nodeId}" ${isAdj ? "" : "disabled"}>${isAdj ? "宣戰鎖定 20 分鐘" : "未與我方據點相鄰"}</button>
        <button class="small" data-act="wscout" data-id="${nodeId}" ${st.scouted ? "disabled" : ""}>${st.scouted ? "已偵查" : "派斥候偵查"}</button>
      </div>`;
    }
  }
  return `<div class="card"><h3>${esc(def.name)}</h3>${body}</div>`;
}

function renderSquads(se: Session, b: ReturnType<typeof ensureWar>, w: WarUiState): string {
  const s = se.state;
  const sqCards = [0, 1, 2].map((i) => {
    const ids = squadHeroes(s, i), m = b.squadMeta[i]!;
    const faces = ids.map((id) => `<span class="wmini"><img src="${art("heroes", id)}" alt=""><em>${esc(heroById.get(id)!.name)}</em></span>`).join("") || `<span class="meta">尚未編入神明</span>`;
    return `<div class="card ${w.editSq === i ? "sel" : ""}"><h3>第 ${i + 1} 戰隊　<small class="meta">戰力 ${fmt(squadPower(s, i))}・體力 ${m.stamina}/${WAR.maxStamina}・血 ${Math.round(squadAvgHp(s, b, i) * 100)}%</small></h3>
      <div class="meta">${m.garrison !== null ? `駐守中：${WAR_NODES[m.garrison]!.name}` : "待命出擊（與巔峰論劍共用編成）"}</div>
      <div class="wminis">${faces}</div>
      <div class="bar"><button class="small ${w.editSq === i ? "on" : ""}" data-act="weditsq" data-id="${i}">${w.editSq === i ? "編輯此隊中" : "編輯此隊"}</button></div></div>`;
  }).join("");

  const owned = Object.keys(s.heroes);
  const curIds = squadHeroes(s, w.editSq);
  const picker = `<div class="card"><h3>指派神明到第 ${w.editSq + 1} 戰隊（最多 5 位，每位僅限一隊）</h3>
    <div class="bar"><button class="small gold" data-act="wautofill">自動分配三隊</button></div>
    <div class="uchips">${owned.map((id) => {
      const def = heroById.get(id)!;
      const inCur = curIds.includes(id);
      const otherSq = [0, 1, 2].find((k) => k !== w.editSq && squadHeroes(s, k).includes(id));
      return `<button class="uchip ${inCur ? "sel" : otherSq !== undefined ? "busy" : "idle"}" data-act="wtoggle" data-id="${w.editSq}:${id}">
        <img src="${art("heroes", id)}" alt=""><span>${esc(def.name)}</span><small>${inCur ? `第${w.editSq + 1}隊` : otherSq !== undefined ? `第${otherSq + 1}隊` : "未編入"}</small></button>`;
    }).join("")}</div></div>`;
  return sqCards + picker;
}

function renderDipl(se: Session, b: ReturnType<typeof ensureWar>, now: number): string {
  const s = se.state;
  const marchHtml = b.marches.map((m) => `<div class="card alert"><h3>⚔ ${SECT_NAME[m.by]} 進軍 ${WAR_NODES[m.node]!.name}　<small><i data-until="${m.at}"></i> 後到</small></h3>
    <div class="meta">可到地圖派主力戰隊駐守，或立刻送禮／結盟化解。</div></div>`).join("");

  const sectCards = SECTS.map((sec) => {
    const mood = Math.round(b.mood[sec.id]);
    const allied = b.allied[sec.id];
    const intel = b.intel[sec.id];
    return `<div class="card"><h3><span style="color:${sec.color}">●</span> ${esc(sec.name)}（${sec.tag}）　<small class="meta">${allied ? "🤝 同盟中" : `好感 ${mood}`}</small></h3>
      <div class="meta">${esc(sec.blurb)}</div>
      ${intel !== undefined ? `<div class="meta">斥候情報：最近動向指向 <b>${WAR_NODES[intel]!.name}</b></div>` : ""}
      <div class="bar">
        <button class="small grow" data-act="wgift" data-id="${sec.id}">送禮 +${WAR.giftMood}（靈石 ${fmt(warGiftCost(s))}）</button>
        <button class="small gold grow" data-act="wally" data-id="${sec.id}" ${allied || mood < WAR.allyAt ? "disabled" : ""}>${allied ? "已結盟" : `結盟（需好感 ${WAR.allyAt}）`}</button>
      </div></div>`;
  }).join("");

  const discordCard = `<div class="card"><h3>離間計（耗 1 張斥候令）</h3>
    <div class="meta">挑撥兩個 AI 宗門交惡，讓他們優先互攻（遠交近攻）。</div>
    <div class="bar">
      <button class="small grow" data-act="wdiscord" data-id="s1:s2">離間 玄霄↔血河</button>
      <button class="small grow" data-act="wdiscord" data-id="s1:s3">離間 玄霄↔萬象</button>
      <button class="small grow" data-act="wdiscord" data-id="s2:s3">離間 血河↔萬象</button>
    </div></div>`;

  const logHtml = `<div class="card"><h3>爭鋒戰報</h3>${b.log.slice(0, 12).map((l) => `<div class="dlog ${l.kind}"><span>${esc(l.text)}</span></div>`).join("") || '<div class="meta">尚無戰報。</div>'}</div>`;
  return marchHtml + sectCards + discordCard + logHtml;
}

// ---------------------------------------------------------------- 巔峰論劍 (3v3 田忌賽馬)
export function renderPeak(se: Session, w: WarUiState): string {
  const s = se.state;
  if (!peakUnlocked(s)) {
    return `<div class="card"><h3>通關第 ${PEAK.unlock} 關後開放巔峰論劍</h3>
      <div class="meta">目前最高第 ${s.maxCleared} 關。三隊對三隊（三戰兩勝），用田忌賽馬以弱勝強，還要識破對手的「詭道」換序。</div></div>`;
  }
  const tier = peakTier(s.peak.rating);
  const run = getPeakRun(s);
  const head = `<div class="card"><h3>巔峰論劍　<small class="meta">${tier.name}・積分 ${s.peak.rating}（最高 ${s.peak.best}）・${s.peak.wins}勝${s.peak.losses}負</small></h3>
    <div class="meta">三戰兩勝・沿用「三界爭鋒」的三支戰隊。今日剩餘 <b>${peakLeft(s)}/${PEAK.perDay}</b> 場・斥候 <b>${peakScoutsLeft(s)}/${PEAK.scoutsPerDay}</b> 次。</div></div>`;

  if (!run) {
    const opps = peakOpponents(s);
    const list = opps.map((o) => {
      const per = PEAK_PERSONA[o.persona];
      const tRows = o.teams.map((tm, k) => {
        const names = k < 2 ? tm.heroes.map((id) => heroById.get(id)!.name).join("、") : "（暗隊：開戰後或斥候揭露）";
        return `<div class="wdef"><span>第 ${k + 1} 隊（戰力 ${fmt(tm.power)}）</span><small>${esc(names)}</small></div>`;
      }).join("");
      return `<div class="card"><h3>${esc(o.name)}　<span class="tag">${per.name}</span>　<small class="meta">總戰力 ${fmt(o.totalPower)}</small></h3>
        <div class="meta">${esc(per.desc)}</div>${tRows}
        <div class="bar"><button class="gold grow" data-act="pstart" data-id="${o.idx}" ${peakLeft(s) > 0 && !se.challenge ? "" : "disabled"}>佈陣挑戰</button></div></div>`;
    }).join("");
    const refBtn = `<div class="bar"><button class="small grow" data-act="prefresh" ${s.peak.refresh >= 5 ? "disabled" : ""}>免費刷新對手（剩 ${Math.max(0, 5 - s.peak.refresh)}/5）</button></div>`;
    return head + refBtn + list;
  }

  const per = PEAK_PERSONA[run.foe.persona];
  const rows = [0, 1, 2].map((r) => {
    const mySq = run.myOrder[r]!;
    const foeIdx = run.foe.scouted || r < run.round ? run.foeOrder[r]! : r;
    const foeTm = run.foe.teams[foeIdx]!;
    const showFoe = run.foe.scouted || r < run.round || foeIdx < 2;
    const res = run.results[r];
    const badge = res === true ? '<b class="good">勝</b>' : res === false ? '<b class="bad">負</b>' : r === run.round ? '<b class="warn">下一局</b>' : '<span class="meta">待戰</span>';
    return `<div class="prow ${w.peakSel === r ? "sel" : ""}">
      <button class="pslot" data-act="pswap" data-id="${r}" ${run.round > 0 ? "disabled" : ""}>
        <b>第 ${r + 1} 局：我方第 ${mySq + 1} 戰隊</b>
        <small>戰力 ${fmt(squadPower(s, mySq))}・${squadHeroes(s, mySq).map((id) => heroById.get(id)!.name).join("、") || "空隊"}</small>
      </button>
      <div class="pvs">${badge}</div>
      <div class="pfoe"><b>對手第 ${foeIdx + 1} 隊（${fmt(foeTm.power)}）</b>
        <small>${showFoe ? foeTm.heroes.map((id) => heroById.get(id)!.name).join("、") : "（暗隊・未偵查）"}</small></div>
    </div>`;
  }).join("");

  return head + `<div class="card"><h3>對決 ${esc(run.foe.name)}（${per.name}）　<small class="meta">比分 ${run.myWins} : ${run.foeWins}</small></h3>
    <div class="meta">${run.round === 0 ? "點擊我方兩列可互換出場順序（田忌賽馬），排好後點「開戰第 1 局」。" : "對決進行中，順序已鎖定。"}</div>
    ${rows}
    <div class="bar">
      <button class="gold grow" data-act="pgo" ${se.challenge ? "disabled" : ""}>開戰第 ${run.round + 1} 局</button>
      <button class="small" data-act="pscout" ${run.foe.scouted || peakScoutsLeft(s) <= 0 ? "disabled" : ""}>${run.foe.scouted ? "已偵查" : `派斥候（剩${peakScoutsLeft(s)}）`}</button>
      <button class="small ghost" data-act="pquit">放棄</button>
    </div></div>`;
}

// ---------------------------------------------------------------- actions
export interface WarCtx {
  se: Session; now: number; w: WarUiState;
  toast: (m: string) => void; result: (title: string, lines: string[]) => void;
  rerender: () => void; confirm: (m: string) => boolean;
}
export function warAct(act: string, id: string, c: WarCtx): boolean {
  const s = c.se.state, w = c.w;
  const finish = (r: { ok: true; value: unknown } | { ok: false; msg: string }, okMsg?: (v: unknown) => string) => {
    if (!r.ok) c.toast(r.msg); else if (okMsg) c.toast(okMsg(r.value));
    c.se.save(); c.rerender();
  };
  switch (act) {
    case "wview": w.view = id as WarUiState["view"]; c.rerender(); return true;
    case "wnode": w.node = Number(id); c.rerender(); return true;
    case "weditsq": w.editSq = Number(id); c.rerender(); return true;
    case "wautofill": autoFillSquads(s); c.se.save(); c.toast("已將神明分配至三支戰隊"); c.rerender(); return true;
    case "wtoggle": {
      const [sqS, hid] = id.split(":") as [string, string];
      const sq = Number(sqS);
      const cur = squadHeroes(s, sq);
      const next = cur.includes(hid) ? cur.filter((x) => x !== hid) : [...cur, hid];
      finish(setSquad(s, sq, next));
      return true;
    }
    case "wdeclare": {
      const nid = Number(id);
      const b = ensureWar(s, c.now);
      const n = b.nodes[nid];
      const ally = n && n.owner !== "yao" && n.owner !== "me" && b.allied[n.owner];
      if (ally && !c.confirm(`攻打盟友 ${SECT_NAME[n.owner]} 將視為背盟（好感 −80、賽季積分 −10%），確定？`)) return true;
      finish(declareWar(s, c.now, nid, !!ally), (v) => String(v));
      return true;
    }
    case "wattack": {
      if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; }
      const [nid, sq] = id.split(":").map(Number) as [number, number];
      const r = prepareWarAttack(s, c.now, nid, sq, c.se.rng);
      if (!r.ok) { c.toast(r.msg); return true; }
      c.se.startChallenge(r.value); c.rerender(); return true;
    }
    case "wgarrison": {
      const [nid, sq] = id.split(":").map(Number) as [number, number];
      finish(garrisonNode(s, c.now, nid, sq < 0 ? null : sq), (v) => String(v));
      return true;
    }
    case "wscout": finish(scoutNode(s, c.now, Number(id)), (v) => String(v)); return true;
    case "wgift": finish(giftSect(s, c.now, id as AiSectId), (v) => String(v)); return true;
    case "wally": finish(allySect(s, c.now, id as AiSectId), (v) => String(v)); return true;
    case "wdiscord": {
      const [a, b] = id.split(":") as [AiSectId, AiSectId];
      finish(sowDiscord(s, c.now, a, b), (v) => String(v));
      return true;
    }
    case "wclaim": {
      const r = claimWarSeasonReward(s, c.now);
      if (!r.ok) c.toast(r.msg); else c.result("三界爭鋒・賽季獎勵", r.value);
      c.se.save(); c.rerender(); return true;
    }
    // 巔峰論劍
    case "pstart": {
      const r = startPeakMatch(s, Number(id), c.se.rng);
      w.peakSel = null;
      finish(r, () => "已進入巔峰佈陣，請調整三隊順序後開戰");
      return true;
    }
    case "prefresh": finish(refreshPeakOpponents(s), () => "已刷新對手"); return true;
    case "pswap": {
      const i = Number(id);
      if (w.peakSel === null || w.peakSel === i) { w.peakSel = w.peakSel === i ? null : i; c.rerender(); return true; }
      finish(swapPeakOrder(s, w.peakSel, i), () => "已互換出場順序");
      w.peakSel = null;
      return true;
    }
    case "pscout": finish(scoutPeakRun(s), (v) => String(v)); return true;
    case "pgo": {
      if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; }
      const r = preparePeakRound(s);
      if (!r.ok) { c.toast(r.msg); c.se.save(); c.rerender(); return true; }
      c.se.startChallenge(r.value); c.rerender(); return true;
    }
    case "pquit": {
      if (!c.confirm("放棄本次巔峰論劍會算作一敗，確定？")) return true;
      finish(abandonPeak(s), (v) => String(v));
      return true;
    }
    default: return false;
  }
}
