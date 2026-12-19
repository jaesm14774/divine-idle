// Small, always-loaded pieces of the side panels: the red dots on the tabs, the 謀略 tab's change signature and
// in-place countdown refresh, and the jade icon in the header. The panels themselves (challenge / strategy / mall /
// war) are loaded on first open through ./panels, so their HTML builders are not part of the first download.
import { weeklyReady } from "../core/modes/weekly";
import { eventBadgeCount } from "../core/modes/events";
import { B } from "../core/balance";
import { points } from "../core/modes/daily";
import { wbReady } from "../core/modes/worldboss";
import { domainUnlocked, isShocked, reportHasNews } from "../core/modes/domain";
import { ensureWar, warUnlocked } from "../core/modes/war";
import { VIP_AT, cardsReady, freeReady, fundReady, liveOffers, passReady, spendReady, vipLevel } from "../core/premium";
import type { Session } from "../core/session";

export const mmss = (ms: number) => { if (!Number.isFinite(ms)) return "—"; const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 3600 ? `${Math.floor(s / 3600)} 時 ${Math.floor((s % 3600) / 60)} 分` : s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`; };

export const JADE_ICON = `<svg class="jade" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 20 8.5 16.8 20H7.2L4 8.5z" fill="#5ff0c8" stroke="#d9fff3" stroke-width="1.2"/><path d="M4 8.5h16M12 2 9 8.5l3 11.5 3-11.5z" fill="none" stroke="#1c8f74" stroke-width="1"/></svg>`;

/** red dot on the 商城 button: something free to claim, or a live offer */
export function mallDot(se: Session, now: number): boolean {
  const s = se.state;
  return s.premium.firstGift === 1 || cardsReady(s, now) || passReady(s) || liveOffers(s, now).length > 0 || fundReady(s) || spendReady(s) || freeReady(s, now)
    || VIP_AT.some((_, lv) => lv >= 1 && lv <= vipLevel(s) && !s.premium.vipClaimed.includes(lv));
}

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

export function eventDot(se: Session, now: number): number {
  return eventBadgeCount(se.state, now);
}

export function hasClaimable(se: Session, now = Date.now()): boolean {
  const s = se.state;
  return hasDailyClaim(se) || wbReady(s, now).length > 0 || weeklyReady(s, now).length > 0;
}
export function hasDailyClaim(se: Session): boolean {
  const s = se.state;
  return B.daily.tasks.some((t) => (s.daily.progress[t.id] ?? 0) >= t.need && !s.daily.done.includes(t.id))
    || B.daily.milestones.some((m) => points(s) >= m.pts && !s.daily.milestones.includes(m.pts));
}
