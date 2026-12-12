// 謀略 tab: 洞天福地 (manage veins, defend, raid, befriend) and 論道 (ban / pick duel). Pure HTML builders plus one action handler.
// Timers and progress bars carry data-* attributes and are refreshed in place by `stratTick`, so the panel is only rebuilt when its
// structure changes (a rebuild would eat the tap the player is in the middle of).
import { heroById, skillById } from "../core/data";
import {
  AFFINITY, DOMAIN, GRADE_NAME, KIND_GIVES, KIND_NAME, NEIGHBORS, ackReport, autoStation, domainPass, domainUnlocked, evacuate, expNeed,
  gift, giftCost, groupSpeed, isShocked, kidCount, moodLabel, previewPay, progressOf, raid, raidsPerDay, recall, recallAll, reportHasNews,
  station, sumPower, totalPower, unitsOf, veinName, veinValue, ward, wardsPerDay, whereIs, type DUnit,
} from "../core/modes/domain";
import {
  DUEL, PERSONA, STEPS, TAG_NAME, abandonDuel, available, draftAct, draftDone, duelTier, duelUnlocked, heroTags, hints, prepareDuel,
  rankedLeft, sideAt, startDuel, stepKind, swapSeats, topicById,
} from "../core/modes/duel";
import type { Session } from "../core/session";
import { synergies } from "../core/strategy";
import type { DomainState, Faction, Role, Vein, VeinKind } from "../core/types";
import { ensureWar, warUnlocked } from "../core/modes/war";
import { defaultWarUi, renderPeak, renderWar, warAct, type WarUiState } from "./war-panel";

export type StratSub = "domain" | "nbrs" | "duel" | "war" | "peak" | "log";
const SUBS: [StratSub, string][] = [["domain", "洞天"], ["nbrs", "鄰居"], ["duel", "論道"], ["war", "爭鋒"], ["peak", "巔峰"], ["log", "記事"]];
export interface StratState { sub: StratSub; pick: string[]; seat: number | null; war?: WarUiState }

const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const art = (cat: string, id: string) => `./assets/${cat}/${id}.png`;
const FACTION_NAME: Record<Faction, string> = { tian: "天界", fan: "梵境", xuan: "玄門", you: "幽冥", yao: "妖魔" };
const ROLE_NAME: Record<Role, string> = { guard: "守護", striker: "斬伐", support: "輔佑", controller: "封鎮" };
const KIND_ICON: Record<VeinKind, string> = {
  ore: `<path d="M4 15 8 7l5 3 3-5 4 10-3 4H7z"/><path d="M8 7l2 8M13 10l-3 5 7 0"/>`,
  herb: `<path d="M12 21V10"/><path d="M12 14c-5 0-7-3-7-7 5 0 7 3 7 7zM12 11c0-4 2-7 7-7 0 4-2 7-7 7z"/>`,
  talisman: `<path d="M7 3h10v15l-5 3-5-3z"/><path d="M10 7h4M9.500 10.500h5M12 7v9"/>`,
  crystal: `<path d="M12 2 19 9 12 22 5 9z"/><path d="M5 9h14M12 2 9 9l3 13 3-13z"/>`,
};
const mmss = (ms: number) => { if (!Number.isFinite(ms)) return "—"; const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)} 時 ${Math.floor((s % 3600) / 60)} 分` : s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`; };
const ago = (ms: number) => { const m = Math.floor(ms / 60000); return m < 1 ? "剛剛" : m < 60 ? `${m} 分鐘前` : m < 1440 ? `${Math.floor(m / 60)} 小時前` : `${Math.floor(m / 1440)} 天前`; };

/** red dot on the 謀略 tab: someone is on the way, something came in while away, or war alert */
export function stratDot(se: Session): boolean {
  const s = se.state;
  const dom = domainUnlocked(s) && (s.domain.inc.length > 0 || reportHasNews(s.domain) || s.domain.plots.some((p) => p.foe));
  const wb = warUnlocked(s) && s.war.body ? (s.war.body as { marches?: unknown[]; lastSeason?: { claimed?: boolean } }) : null;
  const warAlert = !!wb && ((wb.marches?.length ?? 0) > 0 || (!!wb.lastSeason && !wb.lastSeason.claimed));
  return dom || warAlert;
}
/** changes whenever the panel's structure does (a vein finished, someone arrived, a draft step happened) */
export function stratSig(se: Session, now: number): string {
  const d = se.state.domain, r = se.state.duel.run;
  const wb = warUnlocked(se.state) ? ensureWar(se.state, now) : null;
  const ws = wb ? `${wb.marches.length}.${wb.decls}.${wb.scouts}.${wb.log.length}` : "";
  return [d.lv, d.log[0]?.at ?? 0, d.log.length, d.inc.map((x) => x.id).join("."), d.plots.map((p) => `${p.vein ? p.vein.grade + p.vein.kind[0]! : "-"}${p.foe ? "f" : ""}${p.units.length}`).join(""),
    d.nbrs.map((n) => n.veins.map((v) => `${v.left > 0 ? v.grade : 0}${v.units.length}`).join("")).join("|"), Object.keys(d.shock).filter((k) => isShocked(d, k, now)).length, d.ward > now ? 1 : 0,
    d.raids, d.gifts, r ? r.step : -1, se.challenge ? 1 : 0, reportHasNews(d) ? 1 : 0, ws, se.state.peak?.run ? 1 : 0].join("/");
}
/** refresh countdowns and progress bars in place */
export function stratTick(root: ParentNode, now: number): void {
  root.querySelectorAll<HTMLElement>("[data-until]").forEach((e) => { e.textContent = mmss(Number(e.dataset.until) - now); });
  root.querySelectorAll<HTMLElement>("[data-prog]").forEach((e) => {
    const [left, total, speed, at] = (e.dataset.prog ?? "").split(",").map(Number) as [number, number, number, number];
    const l = Math.max(0, left - speed * ((now - at) / 1000));
    e.style.width = `${Math.min(100, (1 - l / total) * 100).toFixed(1)}%`;
  });
}

export function renderStrategy(se: Session, now: number, st: StratState): string {
  const s = se.state;
  if (!st.war) st.war = defaultWarUi();
  const wb = warUnlocked(s) && s.war.body ? (s.war.body as { marches?: unknown[]; lastSeason?: { claimed?: boolean } }) : null;
  const dots: Record<StratSub, boolean> = {
    domain: domainUnlocked(s) && (s.domain.inc.some((x) => x.plot != null) || reportHasNews(s.domain) || s.domain.plots.some((p) => p.foe)),
    nbrs: s.domain.inc.some((x) => x.nv != null),
    duel: false,
    war: !!wb && ((wb.marches?.length ?? 0) > 0 || (!!wb.lastSeason && !wb.lastSeason.claimed)),
    peak: !!s.peak?.run,
    log: false,
  };
  const pills = `<div class="pills">${SUBS.map(([k, n]) => `<button class="pill ${st.sub === k ? "on" : ""}" data-act="stsub" data-id="${k}">${n}${dots[k] ? ' <i class="dot"></i>' : ""}</button>`).join("")}</div>`;
  const body = st.sub === "duel" ? duel(se, st)
    : st.sub === "war" ? renderWar(se, now, st.war)
    : st.sub === "peak" ? renderPeak(se, st.war)
    : !domainUnlocked(s) ? locked(`通關第 ${DOMAIN.unlock} 關後開放洞天福地`, `目前最高第 ${s.maxCleared} 關。洞天不打仗：把沒上場的神明派去採靈脈，鄰居會來搶，你也能搶回去。`)
    : st.sub === "domain" ? domain(se, now, st) : st.sub === "nbrs" ? nbrs(se, now, st) : logPage(s.domain, now);
  return pills + body;
}
const locked = (title: string, body: string) => `<div class="card"><h3>${esc(title)}</h3><div class="meta">${esc(body)}</div></div>`;

// ---------------------------------------------------------------- 洞天
function unitChip(se: Session, now: number, u: DUnit, st: StratState): string {
  const d = se.state.domain, at = whereIs(d, u.id), tired = isShocked(d, u.id, now);
  const def = heroById.get(u.id);
  const where = tired ? `休息 <i data-until="${d.shock[u.id]}"></i>` : !at ? "閒置" : "plot" in at ? `${at.plot + 1} 號地` : `${(NEIGHBORS[at.nbr]!).name.slice(0, 2)}處`;
  const face = def ? `<img src="${art("heroes", u.id)}" alt="">` : `<span class="kid">童</span>`;
  return `<button class="uchip ${st.pick.includes(u.id) ? "sel" : ""} ${tired ? "tired" : at ? "busy" : "idle"}" data-act="upick" data-id="${u.id}" ${tired ? "disabled" : ""} title="${esc(u.name)}｜威懾 ${u.power}${def ? `｜${ROLE_NAME[def.role]}：採${KIND_NAME[AFFINITY[def.role]]}快 ${DOMAIN.affinity} 倍` : ""}">
    ${face}<b>${u.power}</b><span>${esc(u.name)}</span><small>${where}</small></button>`;
}
function tray(se: Session, now: number, st: StratState): string {
  const s = se.state, us = unitsOf(s, now);
  const sel = st.pick.filter((id) => us.some((u) => u.id === id));
  const selPow = sumPower(s, sel);
  return `<div class="card utray"><h3>人手　<small class="meta">總威懾 ${totalPower(s, now)}・靈童 ${kidCount(s, now)}・板凳神明 ${us.length - kidCount(s, now)}</small></h3>
    <div class="meta">先點人（可多選），再點靈脈上的按鈕。上場的 5 位不能派駐；數字＝威懾。</div>
    <div class="uchips">${us.map((u) => unitChip(se, now, u, st)).join("")}</div>
    <div class="bar"><span class="selinfo">${sel.length ? `已選 ${sel.length} 人・威懾 <b>${selPow}</b>` : "尚未選人"}</span>
      <button class="small" data-act="drecall" ${sel.length ? "" : "disabled"}>召回選中的</button><button class="small ghost" data-act="uclear" ${sel.length ? "" : "disabled"}>取消選取</button></div></div>`;
}
function veinBox(v: Vein, cls = ""): string {
  return `<span class="vein g${v.grade} ${cls}"><svg viewBox="0 0 24 24">${KIND_ICON[v.kind]}</svg><b>${GRADE_NAME[v.grade - 1]}${KIND_NAME[v.kind]}</b></span>`;
}
const faces = (ids: string[]) => ids.map((id) => (heroById.has(id) ? `<img src="${art("heroes", id)}" alt="">` : `<span class="kid">童</span>`)).join("");

function domain(se: Session, now: number, st: StratState): string {
  const s = se.state, d = s.domain;
  const wardOn = d.ward > now, wLeft = wardsPerDay(s, now) - d.wards;
  const head = `<div class="card dhead"><h3>洞天福地　<small class="meta">Lv ${d.lv}${d.lv >= DOMAIN.maxLv ? "（滿）" : ""}</small>${domainPass(s, now) ? `<span class="vipb">洞天令</span>` : ""}</h3>
    <div class="pbar"><i style="width:${d.lv >= DOMAIN.maxLv ? 100 : (d.exp / expNeed(d.lv)) * 100}%"></i><span>${d.lv >= DOMAIN.maxLv ? "洞天已滿級" : `經驗 ${Math.floor(d.exp)}/${expNeed(d.lv)}`}</span></div>
    <div class="meta">不打仗的玩法：靈脈比的是<b>威懾總和</b>。一處人越多越守得住，但每人採得越慢（2 人各 85%、3 人各 72%…）。鄰居是本機模擬，不是真人。</div>
    <div class="bar"><button class="gold grow" data-act="dauto">⚡ 一鍵派駐閒人</button><button class="grow" data-act="drecallall">全部召回</button>
      <button class="grow ${wardOn ? "on" : ""}" data-act="dward" ${wLeft > 0 ? "" : "disabled"} title="30 分鐘內沒有人能搶你的靈脈，可疊加；適合離線前開">${wardOn ? `護山陣 <i data-until="${d.ward}"></i>` : "開護山陣"}（剩 ${Math.max(0, wLeft)}）</button></div></div>`;
  const rp = d.report;
  const news = reportHasNews(d) ? `<div class="card dreport"><h3>這段時間的洞天　<small class="meta">${ago(now - rp.since)}起</small></h3>
    <div class="kv">${rp.gold ? `<span>靈石 +${fmtN(rp.gold)}</span>` : ""}${rp.dew ? `<span>仙露 +${fmtN(rp.dew)}</span>` : ""}${rp.ticket ? `<span>天命符 +${rp.ticket}</span>` : ""}${rp.jade ? `<span>仙玉 +${rp.jade}</span>` : ""}
      ${rp.held ? `<span class="good">守住 ${rp.held} 次</span>` : ""}${rp.lost ? `<span class="bad">被佔 ${rp.lost} 次</span>` : ""}</div>
    <div class="bar"><button class="primary grow" data-act="dack">知道了</button><button class="grow" data-act="stsub" data-id="log">看記事</button></div></div>` : "";
  const alerts = d.inc.filter((x) => x.plot != null).map((x) => {
    const p = d.plots[x.plot!]!, mine = sumPower(s, p.units), nb = NEIGHBORS[x.by]!;
    const safe = mine >= x.est[1], lost = mine < x.est[0];
    return `<div class="card alert"><h3>⚠ ${esc(nb.name)}（${nb.tag}）來犯 ${x.plot! + 1} 號地　<small><i data-until="${x.at}"></i> 後到</small></h3>
      <div class="meta">對方威懾約 <b>${x.est[0]}–${x.est[1]}</b>；你在那裡的威懾 <b class="${safe ? "good" : lost ? "bad" : "warn"}">${mine}</b>（${safe ? "守得住" : lost ? "守不住" : "不一定"}）。到時你的威懾 ≥ 對方就守住；守不住會失去這條靈脈，只保住已採的一半。</div>
      <div class="bar"><button class="primary grow" data-act="dstation" data-id="${x.plot}" ${st.pick.length ? "" : "disabled"}>增援（派選中的人）</button>
        <button class="grow" data-act="dgift" data-id="${x.by}" ${d.gifts < DOMAIN.giftsPerDay ? "" : "disabled"}>送禮勸退（${fmtN(giftCost(s))} 靈石）</button>
        <button class="grow" data-act="devac" data-id="${x.plot}" ${p.vein ? "" : "disabled"}>撤走（帶回已採的全部）</button></div></div>`;
  }).join("");
  const plots = d.plots.map((p, i) => {
    const inc = d.inc.find((x) => x.plot === i);
    const mine = sumPower(s, p.units);
    let body: string;
    if (!p.vein) body = `<div class="pempty">靈脈再生中　<i data-until="${p.respawnAt}"></i></div>${p.units.length ? `<div class="pu">${faces(p.units)}<small>等新靈脈・威懾 ${mine}</small></div>` : ""}`;
    else if (p.foe) {
      const nb = NEIGHBORS[p.foe.by]!;
      body = `${veinBox(p.vein, "taken")}<div class="pbar red"><i data-prog="${p.vein.left},${p.vein.total},${Math.max(1, p.foe.power)},${now}" style="width:${progressOf(p.vein) * 100}%"></i><span>${esc(nb.name)} 佔領中</span></div>
        <div class="meta">對方留了威懾 <b>${p.foe.power}</b>，<i data-until="${now + (p.vein.left / Math.max(1, p.foe.power)) * 1000}"></i> 後採完。派威懾<b>更高</b>的人可以奪回；不夠就會被趕回來休息。</div>`;
    } else {
      const sp = groupSpeed(s, p.units, p.vein.kind), v = p.vein;
      body = `${veinBox(v)}<div class="pbar"><i data-prog="${v.left},${v.total},${sp},${now}" style="width:${progressOf(v) * 100}%"></i><span>${p.units.length ? `<i data-until="${now + (v.left / Math.max(1e-9, sp)) * 1000}"></i>` : "沒人採"}</span></div>
        <div class="pu">${faces(p.units) || `<small class="warn">沒人顧</small>`}<small>${p.units.length ? `威懾 ${mine}` : ""}</small><small class="gives">${previewPay(s, v.kind, veinValue(v))}</small></div>`;
    }
    const btn = p.foe ? `<button class="small danger grow" data-act="dstation" data-id="${i}" ${st.pick.length ? "" : "disabled"}>奪回</button>`
      : `<button class="small primary grow" data-act="dstation" data-id="${i}" ${st.pick.length ? "" : "disabled"}>派駐</button>${p.vein && p.units.length ? `<button class="small ghost" data-act="devac" data-id="${i}" title="放棄這條靈脈，帶回已採的全部">撤走</button>` : ""}`;
    return `<div class="plot ${inc ? "threat" : ""} ${p.foe ? "lost" : ""}"><div class="pt"><b>${i + 1} 號地</b>${inc ? `<em>來犯 <i data-until="${inc.at}"></i></em>` : p.vein && !p.foe ? `<small>${KIND_GIVES[p.vein.kind]}・${roleFor(p.vein.kind)}快</small>` : ""}</div>${body}<div class="bar">${btn}</div></div>`;
  }).join("");
  return head + news + alerts + tray(se, now, st) + `<div class="plots">${plots}</div>`;
}
const roleFor = (k: VeinKind) => ROLE_NAME[(Object.keys(AFFINITY) as Role[]).find((r) => AFFINITY[r] === k)!];
const fmtN = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : String(Math.floor(n)));

// ---------------------------------------------------------------- 鄰居
function nbrs(se: Session, now: number, st: StratState): string {
  const s = se.state, d = s.domain;
  const head = `<div class="card"><h3>鄰居　<small class="meta">今日搶奪 ${d.raids}/${raidsPerDay(s, now)}・送禮 ${d.gifts}/${DOMAIN.giftsPerDay}</small></h3>
    <div class="meta">搶：你派去的威懾要<b>高於</b>對方守備（只看得到範圍，搶輸的人要休息 ${DOMAIN.shockMs / 1000} 秒）。搶一次好感 ${DOMAIN.raidMood}；好感 ${DOMAIN.allyAt} 以上結盟（不再來搶、每天回禮），${DOMAIN.feudAt} 以下結仇（更常來搶）。越好搶的鄰居，靈脈越貧。</div></div>`;
  const cards = d.nbrs.map((nb, ni) => {
    const def = NEIGHBORS[ni]!, mood = Math.round(nb.mood), ally = nb.mood >= DOMAIN.allyAt;
    const coming = d.inc.filter((x) => x.by === ni && x.nv != null);
    const veins = nb.veins.map((v, vi) => {
      if (v.left <= 0) return `<div class="nv gone"><span class="meta">靈脈再生中　<i data-until="${v.respawnAt}"></i></span></div>`;
      const mineHere = v.units.length > 0;
      const c = coming.find((x) => x.nv === vi);
      const mid = mineHere
        ? `<div class="pbar"><i data-prog="${v.left},${v.total},${groupSpeed(s, v.units, v.kind)},${now}" style="width:${progressOf(v) * 100}%"></i><span><i data-until="${now + (v.left / Math.max(1e-9, groupSpeed(s, v.units, v.kind))) * 1000}"></i></span></div><div class="pu">${faces(v.units)}<small>你的威懾 ${sumPower(s, v.units)}</small>${c ? `<small class="bad">他要奪回：威懾約 ${c.est[0]}–${c.est[1]}，<i data-until="${c.at}"></i> 後到</small>` : ""}</div>`
        : `<div class="meta">守備威懾 <b>${v.est[0] === v.est[1] ? v.est[0] : `${v.est[0]}–${v.est[1]}`}</b>・進度 ${Math.round(progressOf(v) * 100)}%・可得約 ${previewPay(s, v.kind, veinValue(v) * (1 - 0))}</div>`;
      const btn = mineHere ? `<button class="small grow" data-act="draid" data-id="${ni}:${vi}" ${st.pick.length ? "" : "disabled"}>增援</button>`
        : `<button class="small ${ally ? "" : "danger"} grow" data-act="draid" data-id="${ni}:${vi}" ${st.pick.length ? "" : "disabled"}>${ally ? "背盟搶奪" : "搶"}</button>`;
      return `<div class="nv ${mineHere ? "mine" : ""}">${veinBox(v)}${mid}<div class="bar">${btn}</div></div>`;
    }).join("");
    return `<div class="card nbr ${ally ? "ally" : nb.mood <= DOMAIN.feudAt ? "feud" : ""}"><h3>${esc(def.name)}　<span class="ptag">${def.tag}</span><small class="mood m${mood >= 20 ? "p" : mood <= -20 ? "n" : "z"}">${moodLabel(nb.mood)} ${mood > 0 ? "+" : ""}${mood}</small></h3>
      <div class="meta">${esc(def.blurb)}</div>
      <div class="moodbar"><i style="left:${(mood + 100) / 2}%"></i><u style="left:${(DOMAIN.allyAt + 100) / 2}%"></u><u style="left:${(DOMAIN.feudAt + 100) / 2}%"></u></div>
      <div class="nvs">${veins}</div>
      <div class="bar"><button class="small gold" data-act="dgift" data-id="${ni}" ${d.gifts < DOMAIN.giftsPerDay && nb.mood < 100 ? "" : "disabled"}>送禮 +${DOMAIN.giftMood} 好感（${fmtN(giftCost(s))} 靈石）</button></div></div>`;
  }).join("");
  return head + tray(se, now, st) + cards;
}

function logPage(d: DomainState, now: number): string {
  const rows = d.log.map((l) => `<div class="lrow k-${l.kind}"><small>${ago(now - l.at)}</small><span>${esc(l.text)}</span></div>`).join("");
  return `<div class="card"><h3>洞天記事</h3>${rows || `<div class="meta">還沒有事情發生。到「洞天」派人去採靈脈。</div>`}</div>`;
}

// ---------------------------------------------------------------- 論道
function heroRow(id: string, extra: string, act = "", cls = ""): string {
  const d = heroById.get(id)!, sk = skillById.get(d.active);
  const tags = heroTags(id).map((t) => `<i>${TAG_NAME[t]}</i>`).join("");
  return `<${act ? `button data-act="${act}" data-id="${id}"` : "div"} class="drow f-${d.faction}-b ${cls}"><img src="${art("heroes", id)}" alt="">
    <span class="dn"><b>${esc(d.name)}</b><small><em class="fdot f-${d.faction}"></em>${FACTION_NAME[d.faction]}・${ROLE_NAME[d.role]}</small></span>
    <span class="ds"><b>${esc(sk?.name ?? "")}</b><small title="${esc(sk?.desc ?? "")}">${esc(sk?.desc ?? "")}</small><span class="dtags">${tags}</span></span>
    <span class="dh">${extra}</span></${act ? "button" : "div"}>`;
}
const mini = (id: string | null, label = "") => (id ? `<span class="mini f-${heroById.get(id)!.faction}-b" title="${esc(heroById.get(id)!.name)}"><img src="${art("heroes", id)}" alt=""><small>${esc(label || heroById.get(id)!.name)}</small></span>` : `<span class="mini empty"><small>${label || "？"}</small></span>`);
const synLine = (team: string[]) => synergies(team).filter((x) => x.active).map((x) => `<span class="chip2 k-${x.kind}"><b>${esc(x.name)}</b>${esc(x.desc)}</span>`).join("") || `<span class="meta">沒有共鳴或搭檔</span>`;

function duel(se: Session, st: StratState): string {
  const s = se.state, du = s.duel, run = du.run;
  if (!duelUnlocked(s)) return locked(`通關第 ${DUEL.unlock} 關後開放論道`, `目前最高第 ${s.maxCleared} 關。論道是禁選對決：雙方神明同等級、同星數、沒有法器神獸，贏的是選人。`);
  const tier = duelTier(du.rating);
  if (!run) {
    const left = rankedLeft(s);
    return `<div class="card duelhead"><h3>論道　<small class="meta">${tier.name}・積分 ${du.rating}（最高 ${du.best}）・${du.wins} 勝 ${du.losses} 負${du.streak > 1 ? `・${du.streak} 連勝` : ""}</small></h3>
      <div class="meta"><b>戰力在這裡不算數。</b>16 位神明每場有 2 位閉關，你和對手輪流<b>禁 1 位、選 5 位</b>（不看你有沒有這位神明）。上場後所有人同等級、同星數、同稀有度倍率，沒有法器、神獸、陣法加成。每場有一條<b>論題</b>改變雙方規則，所以同一位神明這場是首選、下一場可能是陷阱。</div>
      <div class="meta">對手是本機程式，有三種性格：${Object.values(PERSONA).map((p) => `<b>${p.name}</b>（${p.desc}）`).join("")}</div>
      <div class="bar big1"><button class="gold grow" data-act="duelstart">${left > 0 ? `開始論道（今日排位 ${DUEL.perDay - left + 1}/${DUEL.perDay}）` : "切磋一場（不計分、沒有獎勵）"}</button></div>
      <div class="meta">排位每天 ${DUEL.perDay} 場：勝 仙玉 ${DUEL.winJade}＋天命符 ${DUEL.winTicket}，每 ${DUEL.streakEvery} 連勝再 +${DUEL.streakTicket} 天命符；負 仙玉 ${DUEL.loseJade}。用完後可以無限切磋練選人。</div></div>
      <div class="card"><h3>段位</h3>${DUEL.tiers.map((t) => `<div class="row2 ${du.rating >= t.at ? "got" : ""}"><span><b>${t.name}</b></span><span class="meta">積分 ${t.at}+</span></div>`).join("")}</div>`;
  }
  const topic = topicById.get(run.topic)!, per = PERSONA[run.foe.persona];
  const head = `<div class="card topic"><h3>論題・${esc(topic.name)}　<small class="meta">${run.ranked ? "排位" : "切磋"}</small></h3><div class="tdesc">${esc(topic.desc)}</div><div class="meta">${esc(topic.hint)}</div>
    <div class="meta">對手 <b>${esc(run.foe.name)}</b>（${per.name}：${per.desc}）　閉關：${run.out.map((id) => heroById.get(id)!.name.slice(0, 4)).join("、")}</div></div>`;
  const steps = Array.from({ length: STEPS }, (_, i) => `<i class="${sideAt(run, i)} ${stepKind(i)} ${i < run.step ? "done" : i === run.step ? "cur" : ""}">${stepKind(i) === "ban" ? "禁" : "選"}</i>`).join("");
  const board = `<div class="card dboard"><div class="dsteps">${steps}</div>
    <div class="dside me"><b>你</b><span class="dban">禁 ${mini(run.banMe, run.banMe ? "" : "—")}</span><div class="dpicks">${[0, 1, 2, 3, 4].map((i) => mini(run.mine[i] ?? null)).join("")}</div></div>
    <div class="dside foe"><b>${esc(run.foe.name)}</b><span class="dban">禁 ${mini(run.banFoe, run.banFoe ? "" : "—")}</span><div class="dpicks">${[0, 1, 2, 3, 4].map((i) => mini(run.theirs[i] ?? null)).join("")}</div></div></div>`;
  if (!draftDone(run)) {
    const ban = stepKind(run.step) === "ban";
    const pool = available(run).map((id) => heroRow(id, ban ? "" : hints(run, id).map((h) => `<i class="${h.good ? "good" : "bad"}">${esc(h.text)}</i>`).join(""), "duelpick", ban ? "ban" : "")).join("");
    return head + board + `<div class="card dpool"><h3>${ban ? "輪到你：禁用一位（雙方都不能用）" : `輪到你：選第 ${run.mine.length + 1} 位`}</h3>
      <div class="meta">${ban ? "禁掉你最不想面對的，或最合這場論題的那位。" : "右邊的標籤是事實（搭檔、同陣營人數、相剋、是否合論題、對方是否也想要），怎麼取捨由你決定。"}</div>${pool}
      <div class="bar"><button class="small ghost" data-act="duelquit">放棄這場${run.ranked ? "（算一敗）" : ""}</button></div></div>`;
  }
  const seats = run.mine.map((id, i) => `<button class="seat ${st.seat === i ? "sel" : ""} f-${heroById.get(id)!.faction}-b" data-act="duelseat" data-id="${i}"><em>${i >= 3 ? "後排" : "前排"}</em><img src="${art("heroes", id)}" alt=""><b>${esc(heroById.get(id)!.name.slice(0, 4))}</b><small>${ROLE_NAME[heroById.get(id)!.role]}</small></button>`).join("");
  return head + board + `<div class="card"><h3>站位　<small class="meta">點兩個位置互換；最後兩位站後排</small></h3><div class="seats">${seats}</div>
    <div class="syn"><div class="meta">你的共鳴與搭檔</div><div class="chips">${synLine(run.mine)}</div><div class="meta" style="margin-top:6px">對手的共鳴與搭檔</div><div class="chips">${synLine(run.theirs)}</div></div>
    <div class="bar big1"><button class="gold grow" data-act="duelgo" ${se.challenge ? "disabled" : ""}>開戰</button></div>
    <div class="meta">開戰後神通時機環照常由你操作。中途重新整理會重播同一場（同樣的亂數），不會重擲。</div>
    <div class="bar"><button class="small ghost" data-act="duelquit">放棄這場${run.ranked ? "（算一敗）" : ""}</button></div></div>`;
}

// ---------------------------------------------------------------- actions
export interface StratCtx { se: Session; now: number; st: StratState; toast: (m: string) => void; result: (title: string, lines: string[]) => void; rerender: () => void; confirm: (m: string) => boolean }
export function strategyAct(act: string, id: string, c: StratCtx): boolean {
  const s = c.se.state, st = c.st;
  const done = (r: { ok: true; value: unknown } | { ok: false; msg: string }, okMsg?: (v: unknown) => string) => {
    if (!r.ok) c.toast(r.msg); else if (okMsg) c.toast(okMsg(r.value));
    st.pick = st.pick.filter((u) => !isShocked(s.domain, u, c.now));
    c.se.save(); c.rerender();
  };
  switch (act) {
    case "stsub": st.sub = id as StratSub; st.seat = null; c.rerender(); return true;
    case "upick": st.pick = st.pick.includes(id) ? st.pick.filter((x) => x !== id) : [...st.pick, id]; c.rerender(); return true;
    case "uclear": st.pick = []; c.rerender(); return true;
    case "dstation": { const r = station(s, c.now, Number(id), st.pick); if (r.ok) st.pick = []; done(r, (v) => String(v)); return true; }
    case "drecall": { for (const u of st.pick) recall(s, c.now, u); st.pick = []; c.se.save(); c.rerender(); return true; }
    case "drecallall": done(recallAll(s, c.now), (v) => `召回 ${v} 人`); return true;
    case "dauto": done(autoStation(s, c.now), (v) => `派出 ${v} 人到自己的靈脈`); return true;
    case "dward": done(ward(s, c.now), (v) => String(v)); return true;
    case "devac": done(evacuate(s, c.now, Number(id)), (v) => `撤走：${v}`); return true;
    case "dgift": done(gift(s, c.now, Number(id)), (v) => String(v)); return true;
    case "dack": ackReport(s, c.now); c.se.save(); c.rerender(); return true;
    case "draid": {
      const [ni, vi] = id.split(":").map(Number) as [number, number];
      const nb = s.domain.nbrs[ni], v = nb?.veins[vi];
      const ally = !!nb && nb.mood >= DOMAIN.allyAt && !!v && !v.units.length;
      if (ally && !c.confirm(`${NEIGHBORS[ni]!.name} 是你的盟友。背盟搶奪會讓好感直接變成 ${DOMAIN.betrayMood}（結仇），確定？`)) return true;
      const r = raid(s, c.now, ni, vi, st.pick, ally);
      if (r.ok) st.pick = [];
      done(r, (x) => String(x)); return true;
    }
    case "duelstart": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } st.sub = "duel"; st.seat = null; const r = startDuel(s, c.se.rng); if (!r.ok) c.toast(r.msg); c.se.save(); c.rerender(); return true; }
    case "duelpick": { const r = draftAct(s, id); if (!r.ok) c.toast(r.msg); c.se.save(); c.rerender(); return true; }
    case "duelseat": {
      const i = Number(id);
      if (st.seat == null || st.seat === i) st.seat = st.seat === i ? null : i;
      else { const r = swapSeats(s, st.seat, i); if (!r.ok) c.toast(r.msg); st.seat = null; c.se.save(); }
      c.rerender(); return true;
    }
    case "duelgo": { if (c.se.challenge) { c.toast("已有挑戰進行中"); return true; } const r = prepareDuel(s); if (!r.ok) { c.toast(r.msg); return true; } c.se.startChallenge(r.value); c.rerender(); return true; }
    case "duelquit": {
      if (c.se.challenge) { c.toast("戰鬥中不能放棄，請用戰場上的「放棄」"); return true; }
      if (s.duel.run?.ranked && !c.confirm("放棄這場排位論道會算一敗，確定？")) return true;
      const r = abandonDuel(s); if (!r.ok) c.toast(r.msg); else c.result(r.value.title, r.value.lines); c.se.save(); c.rerender(); return true;
    }
    default: {
      if (!st.war) st.war = defaultWarUi();
      return warAct(act, id, { se: c.se, now: c.now, w: st.war, toast: c.toast, result: c.result, rerender: c.rerender, confirm: c.confirm });
    }
  }
}
