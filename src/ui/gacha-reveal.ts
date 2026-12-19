// 天命祈願・儀式感揭曉元件 (Gacha Reveal Ceremony)
// Adds suspenseful rarity light-pillar header, interactive flip-to-reveal talisman cards (with "一鍵全開"),
// hero archetype tags & quotes, while preserving instant usability for tests & fast players.
import { heroById } from "../core/data";
import { fmtNum } from "../core/fmt";
import type { PullResult } from "../core/game";
import { heroArchetype } from "../core/talents";
import { art } from "./art";
import { shortName } from "./names";

const FCOL: Record<string, string> = { tian: "#f2c75c", fan: "#e8a04a", xuan: "#5fb8e8", you: "#a46be0", yao: "#9aa0a6" };
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function buildGachaModalHtml(list: PullResult[], summary: string[], promptHtml: string): string {
  const best = list.some((p) => p.rarity === "SSR") ? "SSR" : list.some((p) => p.rarity === "SR") ? "SR" : "R";
  const single = list.length === 1;
  const beamLabel = best === "SSR" ? "✦ 金光衝霄・絕世真神降臨！ ✦" : best === "SR" ? "✦ 紫氣東來・靈神應召！ ✦" : "✦ 青雲聚靈・天命祈願 ✦";
  const newCount = list.filter((p) => p.isNew).length;

  const cards = list.map((p, i) => {
    const d = heroById.get(p.heroId)!;
    const fc = FCOL[d.faction] ?? "#f2c75c";
    const arch = heroArchetype(d.id);
    // Single pull reveals immediately; 10-pull starts as gilded talisman seals that flip on tap (or "全部翻開")!
    const startFlipped = single;
    return `<div class="pull ${p.rarity} ${startFlipped ? "flipped" : "sealed"}" data-pull-idx="${i}" style="--fc:${fc};--ac:${arch.color};animation-delay:${i * 55}ms">
      <div class="pull-back">
        <span class="pb-aura">${p.rarity === "SSR" ? "✦" : p.rarity === "SR" ? "◈" : "◇"}</span>
        <small>${p.rarity === "SSR" ? "金光符印" : p.rarity === "SR" ? "紫氣符印" : "點此揭曉"}</small>
      </div>
      <div class="pull-front">
        <span class="pr-rar">${p.rarity}</span>
        ${p.isNew ? `<span class="pr-new">NEW</span>` : ""}
        <div class="pr-art"><img src="${art("heroes", d.id)}" alt="${esc(d.name)}"></div>
        <b>${esc(shortName(d.name, 6))}</b>
        <span class="pr-arch">${esc(arch.name)}</span>
        <small>${p.isNew ? "✦ 新神明" : p.dew ? `滿星・仙露 +${fmtNum(p.dew)}` : `碎片 +${p.shards}`}</small>
      </div>
    </div>`;
  }).join("");

  const featured = list.find((p) => p.rarity === "SSR" && p.isNew) ?? list.find((p) => p.rarity === "SSR") ?? list.find((p) => p.isNew);
  const featHero = featured ? heroById.get(featured.heroId) : null;
  const quoteBar = featHero?.quote
    ? `<div class="gacha-quote">「${esc(featHero.quote)}」 — <b>${esc(featHero.name)}</b>（${esc(heroArchetype(featHero.id).name)}）</div>`
    : "";

  return `<div class="gacha-ceremony tier-${best}">
    <div class="gacha-beam">${beamLabel}</div>
    ${newCount > 0 ? `<div class="gacha-sub">本次共召得 <b>${newCount}</b> 位新神明${best === "SSR" ? "・含絕世 SSR！" : "！"}</div>` : ""}
    ${summary.length ? `<div class="kv" style="margin:6px 0">${summary.map((l) => `<span>${esc(l)}</span>`).join("")}</div>` : ""}
    <div class="pulls ${single ? "single" : ""}">${cards}</div>
    ${!single ? `<div class="gacha-controls"><button class="primary small" data-gacha-reveal="all">✨ 全部翻開</button><span class="meta">點單張符牌逐一揭曉，金光／紫光符印藏有高階神明！</span></div>` : ""}
    <div class="gacha-after ${single ? "" : "hidden"}">
      ${quoteBar}
      ${promptHtml}
    </div>
  </div>`;
}

/** Attach click-to-flip & flip-all handlers inside the rendered modal element */
export function wireGachaModal(modalRoot: HTMLElement): void {
  const revealAllBtn = modalRoot.querySelector<HTMLButtonElement>("[data-gacha-reveal='all']");
  const afterBox = modalRoot.querySelector<HTMLElement>(".gacha-after");
  const cards = Array.from(modalRoot.querySelectorAll<HTMLElement>(".pull.sealed"));
  const syncBtn = () => {
    const left = modalRoot.querySelectorAll(".pull.sealed").length;
    if (revealAllBtn) revealAllBtn.style.display = left > 0 ? "" : "none";
    if (afterBox && left === 0) afterBox.classList.remove("hidden");
  };
  cards.forEach((el) => {
    el.addEventListener("click", () => {
      el.classList.remove("sealed");
      el.classList.add("flipped");
      syncBtn();
    });
  });
  revealAllBtn?.addEventListener("click", () => {
    const sealed = Array.from(modalRoot.querySelectorAll<HTMLElement>(".pull.sealed"));
    sealed.forEach((el, idx) => {
      window.setTimeout(() => {
        el.classList.remove("sealed");
        el.classList.add("flipped");
        if (idx === sealed.length - 1) afterBox?.classList.remove("hidden");
      }, idx * 45);
    });
    if (sealed.length === 0) afterBox?.classList.remove("hidden");
    revealAllBtn.style.display = "none";
  });
}
