// Battle presentation: DOM units + the Vfx canvas engine (src/ui/vfx). It only READS the Battle (units + events)
// so the simulation stays deterministic. Each skill cast plays a bespoke recipe; the recipe says when each target is
// struck, and only then do that target's damage number, HP drop and hit reaction appear (pending-HP bookkeeping).
import { shortName } from "./names";
import { moveOf } from "../core/enemy-moves";
import { TRAITS } from "../core/traits";
import { kitOf } from "../core/boss";
import { breaksCharge, type Battle, type BEvent, type Unit } from "../core/battle";
import { chapterOf, heroById } from "../core/data";
import type { Faction } from "../core/types";
import { Vfx, burst, flare, floorRing, ramp, shockRing, type Pt } from "./vfx/engine";
import { ULT } from "../core/divine";
import { OMEN, OMENS, type OmenKind } from "../core/modes/omen";
import { ALL_RECIPES } from "./vfx/recipes-x";
import { hitTier } from "./vfx/feel";
import { FPAL, basicBolt, basicSlash, castCircleFx, deathFx, dotFx, healFx, hitFx, petFx, shieldFx, stunFx, ultFx, type FxCtx } from "./vfx/recipes";
import type { Vfx3D } from "./vfx/vfx3d";
import type { Fx3DCtx } from "./vfx/recipes3d";
import type { LiveSpriteStage, RigSpec } from "./vfx/live-sprite";
import { art } from "./art";

type Layer3D = typeof import("./vfx/layer3d");
let layer3d: Promise<Layer3D> | null = null;
/** three.js and the WebGL layers arrive in their own chunk; start fetching it as soon as a battle view exists */
const loadLayer3D = (): Promise<Layer3D> => (layer3d ??= import("./vfx/layer3d"));

/** Stand-in for the WebGL effects layer until its chunk has loaded: never ready, so every 3D path is skipped. */
class Off3D {
  readonly ready = false;
  quality = 1;
  ambient: string | null = null;
  attach(): void {}
  clear(): void {}
  update(): void {}
  render(): void {}
  setAmbientColor(c: string): void { this.ambient = c; }
}
/** Stand-in for the 2.5D sprite layer: remembers the units it was asked for, so they appear once the real one loads. */
class OffLive {
  readonly ready = false;
  readonly units = new Map<number, RigSpec>();
  attach(): void {}
  clear(): void { this.units.clear(); }
  ensureUnit(o: RigSpec): boolean { this.units.set(o.uid, o); return false; }
  removeUnit(uid: number): void { this.units.delete(uid); }
  trigger(): void {}
  dash(): void {}
  syncUnitRect(): void {}
  update(): void {}
  render(): void {}
}

export const FACTION_COLOR: Record<Faction, string> = { tian: "#f5c852", fan: "#f29d42", xuan: "#44ccf8", you: "#b86eff", yao: "#ff5c48" };
const RANGED = new Set(["support", "controller", "caster"]);
const esc = (x: string) => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

interface Timed { at: number; fn: () => void }
interface Group { dst: number; evs: BEvent[] }
interface Batch { open: number; after: Array<() => void> }

export interface ViewOptions { onCast: (uid: number) => void; onFocus?: (uid: number) => void; /** 神通 fired with a timing quality */ onUlt?: (q: number) => boolean }

export class ArenaView {
  private host: HTMLElement;
  private inner!: HTMLElement;
  private units!: HTMLElement;
  private cback!: HTMLCanvasElement;
  private cfront!: HTMLCanvasElement;
  private c3d!: HTMLCanvasElement;
  private clive!: HTMLCanvasElement;
  private skillbar!: HTMLElement;
  private els = new Map<number, HTMLElement>();
  private btns = new Map<number, HTMLElement>();
  private lastBattle: Battle | null = null;
  /** last known Unit per uid, so effects still find a unit the sim has already replaced (wave change) */
  private lastUnits = new Map<number, Unit>();
  private gone = new Map<number, number>();
  private switchAt = 0;
  private fxBusyUntil = 0;
  private timers: Timed[] = [];
  private icons = new Map<string, HTMLImageElement>();
  private vfx = new Vfx();
  private vfx3d: Vfx3D | Off3D = new Off3D();
  /** the Three.js module once loaded (only touched behind vfx3d.ready, which the stand-in never is) */
  private m3: Layer3D | null = null;
  private live: LiveSpriteStage | OffLive = new OffLive();
  /** damage / healing the sim has already applied but the presentation has not shown yet, per unit */
  private held = new Map<number, { hp: number; max: number; n: number }>();
  private lastCutin = -1e9;
  private lastFrame = 0;
  private cw = 0; private ch = 0; private dpr = 1;
  /** wall-clock ms until which the simulation should stay paused (hit-stop on big impacts and cut-ins) */
  freezeUntil = 0;
  /** short slow motion (finishing blow): the battle and the effects run at slowK of normal speed until slowUntil */
  private slowUntil = 0;
  private slowK = 1;
  private cineT = 0;
  /** multiplier for the simulation and effect clocks this frame (1 = normal) */
  timeScale(): number { return this.now() < this.slowUntil ? this.slowK : 1; }
  effects = true;
  speed = 1;
  private reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(host: HTMLElement, private opt: ViewOptions) {
    this.host = host;
    host.innerHTML = `
      <div class="arena-inner" id="ainner">
        <div class="world" id="aworld">
        <div class="bgdrift" id="abg"></div><div class="cloud-layer"></div><div class="domain-veil" id="domveil"></div><div class="godrays"></div><div class="floor"></div><div class="shade"></div>
        <canvas class="fxcanvas back" id="afxb"></canvas>
        <div class="dim" id="adim"></div>
        <canvas class="livecanvas" id="alive"></canvas>
        <div class="units" id="aunits"></div>
        <canvas class="fxcanvas" id="afx"></canvas>
        <canvas class="fxcanvas3d" id="afx3d"></canvas>
        <div class="vignette" id="avig"></div>
        </div>
        <div class="hud hud-tl" id="hudtl"></div>
        <div class="hud hud-tr" id="hudtr"><div class="banner" id="banner"></div><div class="ebanner" id="ebanner" aria-live="polite"></div><div class="wavebar" id="wavebar"></div><div class="affixtag" id="affixtag"></div><div class="domainbar" id="domainbar"></div></div>
        <div class="chbar" id="chbar" style="display:none"></div>
        <div class="bossbar" id="bossbar"><div class="bn"><b id="bbname"></b><span id="bbsub"></span></div><div class="bb"><u id="bbghost"></u><i id="bbfill"></i><span id="bbmarks"></span></div><div class="bs" id="bbstate"></div></div>
        <div class="bigtitle" id="bigtitle"></div><div class="cine" id="acine"><i class="cb t"></i><i class="cb b"></i></div>
        <div class="ctl" id="ctl"></div>
        <div class="skillbar" id="skillbar"></div>
        <div class="timebar"><i id="tbar"></i></div>
        <div class="cutin" id="cutin"></div>
        <div class="triumph" id="triumph" aria-live="polite"></div>
        <div class="ultring" id="ultring"><div class="ur-dim"></div><div class="ur-core"><div class="ur-runes"></div><div class="ur-target"></div><div class="ur-shrink"></div></div><div class="ur-text" id="urtext"></div></div>
      </div>
      <div class="flash" id="aflash"></div>`;
    this.inner = host.querySelector("#ainner") as HTMLElement;
    this.world = host.querySelector("#aworld") as HTMLElement;
    this.units = host.querySelector("#aunits") as HTMLElement;
    this.cback = host.querySelector("#afxb") as HTMLCanvasElement;
    this.cfront = host.querySelector("#afx") as HTMLCanvasElement;
    this.c3d = host.querySelector("#afx3d") as HTMLCanvasElement;
    this.clive = host.querySelector("#alive") as HTMLCanvasElement;
    this.skillbar = host.querySelector("#skillbar") as HTMLElement;
    this.skillbar.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("[data-uid]") as HTMLElement | null;
      if (b && !this.holding()) this.opt.onCast(Number(b.dataset.uid));
    });
    // 神通: tap the gauge when it is full -> a timing ring (the sim is paused while it shrinks) -> tap again on the gold circle
    this.skillbar.addEventListener("pointerdown", (e) => {
      if ((e.target as HTMLElement).closest("#ultbtn")) { e.preventDefault(); this.openRing(); }
    });
    const ring = host.querySelector("#ultring") as HTMLElement;
    ring.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); this.resolveRing(this.now()); });
    document.addEventListener("keydown", (e) => {
      if (e.code !== "Space" || (e.target as HTMLElement)?.closest?.("input,textarea")) return;
      if (this.ringOn) { e.preventDefault(); this.resolveRing(this.now()); }
      else if (this.ultReady) { e.preventDefault(); this.openRing(); }
    });
    // tap an enemy to focus fire on it (tap again to clear)
    this.units.addEventListener("click", (e) => {
      const n = (e.target as HTMLElement).closest(".unit.enemy[data-uid]") as HTMLElement | null;
      if (n && !n.classList.contains("dead") && !this.holding()) this.opt.onFocus?.(Number(n.dataset.uid));
    });
    void loadLayer3D().then((m) => this.upgrade3D(m), (e) => console.warn("3D layer unavailable", e));
    this.vfx.seed(Math.floor(Math.random() * 1e9));
    this.vfx.hooks = {
      shake: (px, ms) => this.shake(px, ms),
      flash: (a, c) => this.screenFlash(a, c),
      freeze: (ms) => { if (this.speed <= 1 && !this.reduced && this.effects)this.freezeUntil = Math.max(this.freezeUntil, this.now() + ms); },
    };
  }

  /** swap the stand-ins for the real WebGL layers once three.js has arrived */
  private upgrade3D(m: Layer3D): void {
    const off3 = this.vfx3d as Off3D, offLive = this.live as OffLive;
    const v3 = new m.Vfx3D(); v3.quality = off3.quality;
    if (off3.ambient) v3.setAmbientColor(off3.ambient);
    const live = new m.LiveSpriteStage();
    this.m3 = m; this.vfx3d = v3; this.live = live;
    this.rw = -1; // attach both to the canvases on the next resize
    if (this.inner.isConnected) this.resize();
    for (const [uid, spec] of offLive.units) if (this.els.has(uid)) live.ensureUnit(spec);
    // the 神器降臨 models (about 0.85 MB) load in the background a little after the battle is up
    window.setTimeout(() => m.preloadArtifacts(), 2500);
  }

  /** true while the finished battle is still being shown (its last hit is landing) and the next one is already live */
  private holding(): boolean { return this.switchAt > 0 && this.now() < this.switchAt; }

  /** drop every pending visual and held HP (used after an error or when the battle is replaced) */
  reset(): void { this.timers = []; this.held.clear(); this.vfx.clear(); this.vfx3d.clear(); this.stopOverlays(); }

  /** the big title, cut-in and screen dims of a moment already past. While the arena is hidden a CSS animation does not run, so a
   *  "第 2 波" or 神通 slam left on would replay when the arena shows again, over a new fight (playtest A, round 17) */
  private stopOverlays(): void {
    const t = this.host.querySelector("#bigtitle") as HTMLElement | null;
    if (t) { t.className = "bigtitle"; t.innerHTML = ""; }
    this.host.querySelector("#cutin")?.classList.remove("go");
    this.host.querySelector("#avig")?.classList.remove("on", "red");
    this.host.querySelector("#adim")?.classList.remove("on");
  }

  private now() { return performance.now(); }
  private dur(ms: number) { return ms / Math.max(1, this.speed); }
  private color(u: Unit | undefined): string { return u ? FACTION_COLOR[u.faction] : "#fff"; }
  private unit(b: Battle, uid: number | undefined): Unit | undefined {
    if (uid == null) return undefined;
    return b.allies.find((u) => u.uid === uid) ?? b.enemies.find((u) => u.uid === uid) ?? this.lastUnits.get(uid);
  }

  // ------------------------------------------------------------------ layout
  /** centre of a unit as left% / top% of the stage: depth picks the column, lane the row (mirrored for the enemy side) */
  private unitPos(side: "ally" | "enemy", depth: number, lane: number, boss: boolean, rank = 0, zig = true): { x: number; y: number } {
    const COL = [40, 25, 9] as const;
    const x = COL[Math.min(2, Math.max(0, Math.round(depth)))] as number;
    const rh = this.rh || 600, k = this.uk || 1;
    // the lowest unit (name included) must end cleanly above the hero-card bar, so the grid is fitted to the free height
    const sbH = (this.skillbar?.offsetHeight || (86 * Math.min(1.5, Math.max(0.8, k)) + 24)) + 34;
    const limit = rh - sbH - 8 * k;
    const unitH = (boss ? 196 : 136) * k;
    // spread the lanes first and only then pick where the grid starts: starting low (0.36) and squeezing the lanes to fit
    // left a 3-lane team ~60 px apart with 150 px sprites, so the back row's names and bars piled on each other
    const L = Math.max(2, this.laneMax), minTop = 0.19 * rh;
    const step = Math.min(0.18 * rh, Math.max(0.08 * rh, (limit - 130 * k - minTop) / L));
    const top0 = Math.max(minTop, Math.min(0.36 * rh, limit - 130 * k - L * step));
    let ypx = top0 + lane * step - (boss ? 0.08 * rh : 0);
    ypx = Math.max(0.07 * rh, Math.min(ypx, limit - unitH));
    // neighbouring lanes zig-zag sideways so one unit never covers the next one's name and health bar
    const rw = this.rw || 800;
    const dx = boss || !zig ? 0 : (rank % 2 ? 1 : -1) * ((0.4 * 94 * k) / rw) * 100;
    const halfW = ((boss ? 84 : 48) * k / rw) * 100; // keep the whole sprite on screen
    const xs = Math.min(45, Math.max(halfW + 1.2, x + dx));
    return { x: side === "ally" ? xs : 100 - xs, y: (ypx / rh) * 100 };
  }

  /** re-seat every unit (the stage or the card bar changed size) */
  private relayout(): void {
    // neighbouring units of one column take turns left / right (by their order along the lane axis; lanes can be fractional)
    const cols = new Map<string, HTMLElement[]>();
    for (const n of this.els.values()) {
      const key = `${n.dataset.side}${Math.round(Number(n.dataset.depth))}`;
      let a = cols.get(key); if (!a) { a = []; cols.set(key, a); }
      a.push(n);
    }
    for (const a of cols.values()) {
      a.sort((p, q) => Number(p.dataset.lane) - Number(q.dataset.lane));
      // zig-zag only a column whose units stand closer than a sprite's height; a spread column stays straight, so the
      // columns (front / middle / back) never slide into each other
      const side = (n: HTMLElement) => (n.dataset.side === "ally" ? "ally" : "enemy");
      const ys = a.map((n) => this.unitPos(side(n), Number(n.dataset.depth), Number(n.dataset.lane), n.classList.contains("boss"), 0, false).y);
      const rh = this.rh || 600, unitPct = ((136 * (this.uk || 1)) / rh) * 100; // a whole sprite: the next lane's head must not cover this one's name plate
      const crowded = ys.some((y, i) => i > 0 && y - (ys[i - 1] as number) < unitPct);
      a.forEach((n, rank) => {
        const pos = this.unitPos(side(n), Number(n.dataset.depth), Number(n.dataset.lane), n.classList.contains("boss"), rank, crowded);
        n.style.left = `${pos.x}%`; n.style.top = `${pos.y}%`;
        n.style.setProperty("--zi", String(2 + Math.round(pos.y / 2)));
      });
    }
  }

  /** a unit centre in LOGICAL px (real px / stage scale k), which is the space the effects are drawn in */
  private center(uid: number): Pt | null {
    const n = this.els.get(uid);
    if (!n) return null;
    const a = this.inner.getBoundingClientRect(); const r = n.getBoundingClientRect();
    return { x: (r.left - a.left + r.width / 2) / this.k, y: (r.top - a.top + r.height * 0.42) / this.k };
  }

  /** stage scale: real px per logical px. Units, text and effects all follow it, so a big screen shows a bigger fight. */
  k = 1;
  /** unit scale (<= k) */
  uk = 1;
  private resize(): void {
    const w = this.inner.clientWidth, h = this.inner.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.rw && h === this.rh && dpr === this.dpr) return;
    this.rw = w; this.rh = h; this.dpr = dpr;
    const k = Math.min(2.6, Math.max(0.62, Math.min(h / 380, w / 520)));
    this.k = k;
    this.fitScale();
    this.cw = w / k; this.ch = h / k;
    this.host.style.setProperty("--k", k.toFixed(3));
    this.host.style.setProperty("--ku", Math.min(1.5, Math.max(0.8, k)).toFixed(3));
    for (const c of [this.cback, this.cfront]) {
      c.width = Math.max(1, Math.round(w * dpr)); c.height = Math.max(1, Math.round(h * dpr));
      c.style.width = `${w}px`; c.style.height = `${h}px`;
    }
    this.c3d.style.width = `${w}px`; this.c3d.style.height = `${h}px`;
    this.clive.style.width = `${w}px`; this.clive.style.height = `${h}px`;
    this.vfx.attach(this.cback.getContext("2d") as CanvasRenderingContext2D, this.cfront.getContext("2d") as CanvasRenderingContext2D, this.cw, this.ch, dpr * k);
    this.vfx3d.attach(this.c3d, this.cw, this.ch, Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)), dpr);
    this.live.attach(this.clive, w, h, dpr);
    this.units.classList.toggle("live-on", this.live.ready);
    this.relayout();
  }
  private rw = 0; private rh = 0;
  /** deepest lane index on stage (the grid is fitted to it, so a small team gets big spread-out units) */
  private laneMax = 2; private pendingFit = false;
  /** unit scale: the lanes plus the hero-card bar must fit the free height and the columns the free width */
  private fitScale(force = false): void {
    const h = this.rh, w = this.rw;
    if (!h || !w) return;
    const sbH = (this.skillbar?.offsetHeight || 78 * Math.min(1.5, Math.max(0.8, this.k)) + 24) + 34;
    // the lanes must sit at least ~0.62 of a sprite apart (with the zig-zag that clears every name plate), between the HUD
    // (top 19%) and the card bar; the old 85 px-per-lane budget let 210 px sprites stand 100 px apart and pile up
    const L = Math.max(2, this.laneMax);
    const byH = (h - sbH - 8 - 0.19 * h) / (0.62 * 136 * L + 136);
    // a tall, narrow stage (phone in 沉浸 mode, ~375x700) has the width for bigger sprites than k = w/520 allows: let them grow up to 1.35x
    const tall = w < 520 && h / w > 1.5;
    const byW = w * (tall ? 0.0026 : 0.00155);
    const uk = Math.min(this.k * (tall ? 1.35 : 1), Math.max(0.5, Math.min(byH, byW)));
    if (!force && Math.abs(uk - this.uk) < 0.005 && this.host.style.getPropertyValue("--uk")) return;
    this.uk = uk;
    this.host.style.setProperty("--uk", uk.toFixed(3));
    this.relayout();
  }

  // ------------------------------------------------------------------ sync (state -> DOM)
  sync(b: Battle): void {
    // the stage just ended while the last hit / death is still playing: keep showing the old battle for a moment so the
    // killing blow lands on screen, then switch (the old Battle object is no longer stepped, so it stays as it was)
    if (this.lastBattle && this.lastBattle !== b && this.lastBattle.result !== "ongoing" && (this.held.size > 0 || this.timers.length > 0)) {
      if (!this.switchAt) this.switchAt = this.now() + 2500;
      if (this.now() < this.switchAt) b = this.lastBattle;
    }
    if (this.lastBattle !== b) {
      this.switchAt = 0; this.lastUnits.clear(); this.gone.clear();
      this.laneMax = 2; this.pendingFit = true;
      this.units.innerHTML = ""; this.els.clear(); this.btns.clear();
      this.timers = []; this.held.clear(); this.vfx.clear(); this.vfx3d.clear(); this.live.clear(); this.lastBattle = b;
      const dv = this.host.querySelector("#domveil") as HTMLElement | null;
      if (dv) dv.className = "domain-veil";
      // the last fight's enemy-move plate must not open the next one (live: 溺魂水咒 sat over the start of a 世界王 fight)
      window.clearTimeout(this.eBannerTimer); this.host.querySelector("#ebanner")?.classList.remove("show"); this.lastEBanner = "";
      const db = this.host.querySelector("#domainbar") as HTMLElement | null;
      if (db) db.textContent = "";
      // nor the last fight's skill pill and floating words (playtest A: a rift fight opened under 奧林匹斯雷穹 from the
      // campaign, and a tower floor opened on the old 擊破 stamp)
      const bn = this.host.querySelector("#banner") as HTMLElement | null;
      if (bn) bn.innerHTML = "";
      this.inner.querySelectorAll(":scope > .fx").forEach((n) => n.remove());
      this.liveTexts = []; this.textStack.clear(); this.emoteAt.clear(); this.quietUntil = 0; this.stopOverlays();
      const bg = b.bgId ?? chapterOf(b.stage).id;
      (this.host.querySelector("#abg") as HTMLElement).style.backgroundImage = `url(${art("bg", bg)})`;
      this.ambientFor(bg);
      this.buildSkillbar(b);
    }
    const paint = (u: Unit, n: HTMLElement): void => {
      const shown = this.held.get(u.uid)?.hp ?? u.hp;
      const pct = `${Math.max(0, (shown / u.maxHp) * 100)}%`;
      (n.querySelector(".hp i") as HTMLElement).style.width = pct;
      (n.querySelector(".hp b") as HTMLElement).style.width = pct;
      n.classList.toggle("dead", !u.alive && !this.held.has(u.uid));
      n.classList.toggle("stunned", u.stunUntil > b.t);
      n.classList.toggle("shielded", u.shields.some((s) => s.until > b.t && s.amt > 0));
      const charging = (u.windup ?? 0) > b.t, exposed = u.alive && b.isExposed(u);
      n.classList.toggle("charging", charging);
      n.classList.toggle("exposed", exposed);
      n.classList.toggle("focus", b.focus === u.uid);
      (n.querySelector(".st") as HTMLElement).textContent = (charging ? "⚠️" : "") + (u.stunUntil > b.t ? "💫" : "") + (u.tauntUntil > b.t ? "🎯" : "") + (u.dots.length ? "🔥" : "") + (exposed && !(u.stunUntil > b.t) ? "🔻" : "");
    };
    for (const u of [...b.allies, ...b.enemies]) {
      let n = this.els.get(u.uid);
      if (!n) { n = this.makeUnit(u, b); this.units.appendChild(n); this.els.set(u.uid, n); }
      this.lastUnits.set(u.uid, u); this.gone.delete(u.uid);
      paint(u, n);
    }
    if (this.pendingFit) { this.pendingFit = false; this.fitScale(true); }
    // a unit that left the battle (the wave was replaced) stays on screen until its last hit and death effect have played
    const live = new Set([...b.allies, ...b.enemies].map((u) => u.uid));
    const now = this.now();
    for (const [uid, n] of this.els) {
      if (live.has(uid)) continue;
      const u = this.lastUnits.get(uid);
      let from = this.gone.get(uid);
      if (from == null) { from = now; this.gone.set(uid, from); }
      // stay for the death effect, and longer while a queued hit on this unit has not landed yet (capped)
      if (u && (now < from + 1600 || (this.held.has(uid) && now < from + 3500))) { paint(u, n); continue; }
      n.remove(); this.els.delete(uid); this.held.delete(uid); this.lastUnits.delete(uid); this.gone.delete(uid);
      this.live.removeUnit(uid);
    }
    if (b.result === "win") {
      for (const u of b.allies) if (u.alive) this.live.trigger(u.uid, "victory", 2.0);
    }
    // a mode fight (tower, rift, trials) is lost when time runs out: say how long is left (round 16 playtest: "no tower timer")
    const left = Math.max(0, Math.ceil(b.limit - b.t));
    const wb = this.host.querySelector("#wavebar") as HTMLElement;
    const wt = b.label ? `${b.label}・剩 ${left} 秒` : `第 ${Math.min(b.wave + 1, b.waves)}/${b.waves} 波`;
    if (wb.textContent !== wt) wb.textContent = wt;
    wb.classList.toggle("hurry", !!b.label && left <= 10 && !b.result);
    const at = this.host.querySelector("#affixtag") as HTMLElement;
    const aff = b.affix ? `詞條・${b.affix.name}` : "";
    if (at.textContent !== aff) { at.textContent = aff; at.title = b.affix ? `${b.affix.desc}。${b.affix.hint}` : ""; }
    const db = this.host.querySelector("#domainbar") as HTMLElement | null;
    const dv = this.host.querySelector("#domveil") as HTMLElement | null;
    if (b.activeDomain && b.activeDomain.until > b.t) {
      const rem = Math.ceil(b.activeDomain.until - b.t);
      if (db) db.textContent = `🌌 ${b.activeDomain.name} ${rem}s`;
      if (dv && !dv.classList.contains(`dom-${b.activeDomain.id}`)) dv.className = `domain-veil on dom-${b.activeDomain.id}`;
    } else {
      if (db && db.textContent) db.textContent = "";
      if (dv && dv.classList.contains("on")) dv.className = "domain-veil";
    }
    const tb = this.host.querySelector("#tbar") as HTMLElement;
    tb.style.width = `${Math.max(0, (1 - b.t / b.limit) * 100)}%`;
    tb.classList.toggle("hurry", b.limit - b.t <= 10 && !b.result);
    this.syncSkillbar(b);
    this.syncUlt(b);
    this.syncBossBar(b);
  }

  /** drifting lights per scene: petals in the dawn meadow, embers in the lower realms, motes elsewhere */
  private ambientFor(bg: string): void {
    const m: Record<string, [string[], number, number]> = {
      c1: [["#5a4a2a", "#ffd27a", "#fff3c9"], 5, -1], c2: [["#3a2a55", "#b99cff", "#efe6ff"], 6, -1], c3: [["#4a1a14", "#ff8a4a", "#ffe0a0"], 8, -1],
      c4: [["#3a1a4a", "#ff7ad0", "#ffe0f4"], 6, 1], c5: [["#2a1a14", "#ffd24a", "#fff6cf"], 7, -1], tower: [["#1a2a4a", "#7ad2ff", "#e6f6ff"], 6, -1], arena: [["#4a1a14", "#ffb04a", "#fff0c0"], 7, -1],
    };
    const c = m[bg] ?? [["#2a2a4a", "#9ab4ff", "#ffffff"], 5, -1] as [string[], number, number];
    this.vfx.setAmbient(this.reduced || !this.effects ? null : ramp(...c[0]), c[1], c[2]);
    this.vfx3d.setAmbientColor(c[0][1] ?? "#ffd97d");
  }

  private bbLast = "";
  /** the big boss health bar at the top of the stage (and enrage styling on the boss unit) */
  private syncBossBar(b: Battle): void {
    // a dead boss drops the bar at once: it stayed lit over the next stage while the win seal played (live playtest, round 21)
    const boss = b.enemies.find((e) => e.arch === "boss" && e.alive);
    const bar = this.host.querySelector("#bossbar") as HTMLElement;
    if (!boss) { if (bar.classList.contains("on")) { bar.classList.remove("on"); bar.setAttribute("aria-hidden", "true"); (this.host.querySelector("#bbstate") as HTMLElement).textContent = ""; } this.bbLast = ""; return; }
    if (this.bbLast !== boss.defId + b.stage) {
      this.bbLast = boss.defId + b.stage;
      (this.host.querySelector("#bbname") as HTMLElement).textContent = boss.name;
      (this.host.querySelector("#bbsub") as HTMLElement).textContent = b.bossTitle ?? (b.label ?? `第 ${b.stage} 關 Boss`);
      (this.host.querySelector("#bbmarks") as HTMLElement).innerHTML = (b.bossPhases ?? []).map((p) => `<s style="left:${p.at * 100}%" data-at="${p.at}"></s>`).join("");
    }
    const shown = this.held.get(boss.uid)?.hp ?? boss.hp;
    const pct = `${Math.max(0, (shown / boss.maxHp) * 100)}%`;
    (this.host.querySelector("#bbfill") as HTMLElement).style.width = pct;
    (this.host.querySelector("#bbghost") as HTMLElement).style.width = pct;
    this.host.querySelectorAll<HTMLElement>("#bbmarks s").forEach((s) => s.classList.toggle("past", shown / boss.maxHp <= Number(s.dataset.at)));
    const charging = (boss.windup ?? 0) > b.t;
    const st = this.host.querySelector("#bbstate") as HTMLElement;
    const txt = boss.stunUntil > b.t ? "💫 眩暈中：全力輸出" : charging ? `⚠ 蓄力「${boss.skill?.def.name ?? ""}」　眩暈可打斷` : b.bossEnraged ? "🔥 狂暴" : "";
    if (st.textContent !== txt) st.textContent = txt;
    bar.classList.toggle("rage", !!b.bossEnraged);
    this.els.get(boss.uid)?.classList.toggle("enraged", !!b.bossEnraged);
    bar.classList.add("on"); bar.removeAttribute("aria-hidden");
  }

  private makeUnit(u: Unit, b: Battle): HTMLElement {
    const n = document.createElement("div");
    const boss = u.arch === "boss";
    const hDef = u.side === "ally" ? heroById.get(u.defId) : undefined;
    const rarCls = hDef ? ` rar-${hDef.rarity}` : "";
    n.className = `unit ${u.side}${boss ? " boss" : ""}${rarCls}${b.t > 0.5 && u.side === "enemy" ? " enter" : ""}`;
    const pos = this.unitPos(u.side, u.depth, u.lane, boss);
    n.style.left = `${pos.x}%`; n.style.top = `${pos.y}%`;
    n.style.setProperty("--zi", String(2 + Math.round(pos.y / 2)));
    n.style.setProperty("--bob", `${(u.uid % 7) * -0.23}s`);
    n.style.setProperty("--fc", this.color(u));
    n.dataset.uid = String(u.uid);
    this.pendingFit = true; if (u.lane > this.laneMax) this.laneMax = Math.ceil(u.lane);
    n.dataset.side = u.side; n.dataset.depth = String(u.depth); n.dataset.lane = String(u.lane);
    const cat = u.heroImg ?? (u.side === "ally" ? "heroes" : "enemies");
    this.live.ensureUnit({
      uid: u.uid, defId: u.defId, cat, flipX: u.side === "enemy",
      auraHex: this.color(u), isSSR: hDef?.rarity === "SSR", isBoss: boss,
    });
    n.innerHTML = `<div class="spr"><div class="shadow"></div><div class="aura"></div><img src="${art(cat, u.defId)}" alt="${esc(u.name)}" data-ph="${esc(u.name.slice(0, 1))}" data-c="${this.color(u)}"></div>
      <div class="hp"><b></b><i></i></div><div class="nm"><span title="${esc(u.name)}">${esc(u.side === "ally" ? shortName(u.name, 6) : u.name)}</span>${u.trait ? `<em class="tr">${esc(TRAITS[u.trait].name)}</em>` : ""}</div><div class="st"></div>`;
    return n;
  }

  /** same team, same 神通 as the last fight: keep the buttons (and their loaded portraits) and only point them at the new units.
   *  Rebuilding every fight (one every ~10 s while farming) blanked the portraits and swallowed taps that landed mid-rebuild. */
  private barSig = "";
  private buildSkillbar(b: Battle): void {
    const sig = b.allies.filter((u) => u.skill).map((u) => `${u.defId}:${u.depth}:${u.skill!.def.id}`).join("|") + `#${b.ult?.def.name ?? ""}`;
    const kept = Array.from(this.skillbar.querySelectorAll<HTMLElement>("button[data-uid]"));
    if (sig === this.barSig && kept.length === b.allies.filter((u) => u.skill).length) {
      let i = 0;
      for (const u of b.allies) {
        if (!u.skill) continue;
        const btn = kept[i++]!;
        btn.dataset.uid = String(u.uid);
        this.btns.set(u.uid, btn);
      }
      this.ultBtn = this.skillbar.querySelector("#ultbtn");
      return;
    }
    this.barSig = sig;
    this.skillbar.innerHTML = "";
    this.ultBtn = null;
    for (const u of b.allies) {
      if (!u.skill) continue;
      const d = heroById.get(u.defId);
      const btn = document.createElement("button");
      btn.dataset.uid = String(u.uid);
      btn.className = `sk row${u.depth}${d ? ` rar-${d.rarity}` : ""}`;
      btn.style.setProperty("--fc", this.color(u));
      btn.innerHTML = `<span class="pt"><img src="${art("heroes", u.defId)}" alt="${esc(u.name)}"></span><span class="ring"></span><span class="hpb"><i></i></span><span class="spb"><i></i></span><em>${esc(shortName(u.skill.def.name ?? ""))}</em>`;
      btn.title = `${d?.name ?? u.name}：${u.skill.def.name}`;
      this.skillbar.appendChild(btn); this.btns.set(u.uid, btn);
    }
    if (b.ult) {
      const ub = document.createElement("button");
      ub.id = "ultbtn"; ub.className = "ultbtn";
      ub.style.setProperty("--fc", FACTION_COLOR[b.ult.def.faction]);
      ub.innerHTML = `<span class="ug"></span><span class="ufill" id="ultfill"></span><span class="uc"><small>神通</small><b>${esc(b.ult.def.name)}</b><i id="ultsub"></i></span>`;
      ub.title = `${b.ult.def.name}：${b.ult.def.desc}\n蓄滿後點擊（或按空白鍵），在金圈重合時再點一次：完美 ×1.5、良好 ×1.2。`;
      this.skillbar.appendChild(ub); this.ultBtn = ub;
    }
  }

  // ------------------------------------------------------------------ 神通 (team ultimate)
  private ultBtn: HTMLElement | null = null;
  private ultReady = false;
  private ringOn = false;
  private ringAt = 0;
  private ringTimer = 0;
  private curBattle: Battle | null = null;
  /** the shrinking circle meets the gold target at RING_HIT ms (scale 2.4 -> 0.4 over RING_MS, target at scale 1) */
  private static readonly RING_MS = 1300;
  private static readonly RING_HIT = 1300 * 0.7;

  private syncUlt(b: Battle): void {
    this.curBattle = b;
    const ub = this.ultBtn, st = b.ult;
    if (!ub || !st) { this.ultReady = false; return; }
    const full = st.gauge >= ULT.max && b.result === "ongoing";
    this.ultReady = full && !this.holding();
    ub.style.setProperty("--p", `${(st.gauge / ULT.max) * 360}deg`);
    ub.style.setProperty("--pct", `${Math.min(100, (st.gauge / ULT.max) * 100).toFixed(1)}%`);
    ub.classList.toggle("ready", full);
    const sub = ub.querySelector("#ultsub") as HTMLElement | null;
    const auto = b.ultAutoIn();
    // an enemy charge the 神通 can break: say so, so the tap is the player's interrupt (playtest round 16: nobody saw the chance)
    const breaker = full && b.chargeOpen() && st.def.effects.some(breaksCharge);
    ub.classList.toggle("breaker", breaker);
    const txt = !full ? `${Math.floor(st.gauge)}%` : breaker ? "打斷！" : b.ultHeldForCharge() ? "等蓄力" : auto === Infinity ? "點擊發動" : auto != null && auto >= 0.1 ? `點擊！${auto.toFixed(1)}s` : "發動";
    if (sub && sub.textContent !== txt) sub.textContent = txt;
  }

  private openRing(): void {
    if (!this.ultReady || this.ringOn) return;
    this.ringOn = true; this.ringAt = this.now();
    this.freezeUntil = Math.max(this.freezeUntil, this.ringAt + ArenaView.RING_MS + 400); // the battle stands still while the ring shrinks
    const r = this.host.querySelector("#ultring") as HTMLElement;
    r.style.setProperty("--fc", this.ultBtn?.style.getPropertyValue("--fc") || "#ffd36a");
    r.style.setProperty("--ms", `${ArenaView.RING_MS}ms`);
    (r.querySelector("#urtext") as HTMLElement).textContent = "金圈重合時點擊：完美 ×1.5";
    r.classList.remove("on", "done"); void r.offsetWidth; r.classList.add("on");
    window.clearTimeout(this.ringTimer);
    this.ringTimer = window.setTimeout(() => this.resolveRing(null), ArenaView.RING_MS + 120);
  }

  /** null = the player let it run out (fires at auto quality) */
  private resolveRing(tapAt: number | null): void {
    if (!this.ringOn) return;
    this.ringOn = false; window.clearTimeout(this.ringTimer);
    let q: number = ULT.quality.auto; let label = "神通發動";
    if (tapAt != null) {
      const d = Math.abs(tapAt - this.ringAt - ArenaView.RING_HIT);
      if (d <= 90) { q = ULT.quality.perfect; label = "完美！×1.5"; }
      else if (d <= 210) { q = ULT.quality.good; label = "良好 ×1.2"; }
      else { q = ULT.quality.miss; label = "失準 ×0.85"; }
    }
    const r = this.host.querySelector("#ultring") as HTMLElement;
    (r.querySelector("#urtext") as HTMLElement).textContent = label;
    r.classList.add("done");
    window.setTimeout(() => r.classList.remove("on", "done"), 420);
    this.opt.onUlt?.(q);
    this.freezeUntil = this.now() + 60;
  }

  /** the ult itself: faction flash, slam title, camera punch, a blast on every target */
  private ultAt(e: BEvent, b: Battle): void {
    const fac = (e.icon ?? "tian") as Faction;
    const col = FACTION_COLOR[fac] ?? "#ffd36a";
    const ally = e.dst !== 1;
    const t = this.host.querySelector("#bigtitle") as HTMLElement;
    const q = e.amt ?? 1;
    const tag = !ally ? "敵方神通" : q >= ULT.quality.perfect ? "神通・完美" : q >= ULT.quality.good ? "神通・良好" : q < 1 ? "神通・失準" : "神通";
    t.className = `bigtitle ult${ally ? "" : " foe"}`; t.style.setProperty("--fc", col);
    t.innerHTML = `<small>${tag}</small>${esc(e.text ?? "")}`;
    void t.offsetWidth; t.classList.add("show");
    this.quietUntil = this.now() + 1300; // let the title and the damage read: no pain bubbles or stun labels under it (playtest round 17)
    this.screenFlash(ally ? 0.45 : 0.3, col);
    this.shake(ally ? 12 : 8, 620);
    if (ally) this.cinematic(undefined, col, 1100); else this.camera(1.06, 700);
    const v = this.host.querySelector("#avig") as HTMLElement;
    v.classList.remove("red"); v.classList.remove("on"); void v.offsetWidth; v.classList.add("on");
    if (!this.effects) return;
    this.vfx.hooks.freeze(180);
    const dm = this.host.querySelector("#adim") as HTMLElement;
    dm.classList.add("on"); window.setTimeout(() => dm.classList.remove("on"), 920);
    const targets = (ally ? b.enemies : b.allies).filter((u) => u.alive);
    const healers = fac === "fan" ? (ally ? b.allies : b.enemies).filter((u) => u.alive) : [];
    const tPts = targets.map((u) => this.center(u.uid)).filter((p): p is Pt => !!p);
    const hPts = healers.map((u) => this.center(u.uid)).filter((p): p is Pt => !!p);
    if (this.vfx3d.ready) {
      this.m3!.ultFx3D(this.vfx3d as Vfx3D, fac, tPts, hPts, this.cw || 800, this.ch || 480);
      if (ally) this.m3!.artifactDescent(this.vfx3d as Vfx3D, fac, tPts, this.cw || 800, this.ch || 480);
    } else {
      ultFx(this.vfx, fac, tPts, hPts, this.cw || 800, this.ch || 480);
      const rampOf = FPAL[fac] ?? FPAL.tian;
      for (const p of tPts) {
        flare(this.vfx, p.x, p.y, 75, rampOf, 0.45);
      }
    }
  }

  private syncSkillbar(b: Battle): void {
    const charging = b.result === "ongoing" && b.chargeOpen();
    for (const [uid, btn] of this.btns) {
      const u = b.allies.find((a) => a.uid === uid);
      if (!u || !u.skill) continue;
      const cd = u.skill.def.cd ?? 9;
      const left = Math.max(0, u.skill.cdUntil - b.t);
      const ready = u.alive && left <= 0;
      btn.classList.toggle("ready", ready);
      btn.classList.toggle("dead", !u.alive);
      // a ready stun or silence while an enemy charges: the card says it can break the charge now
      btn.classList.toggle("breaker", ready && charging && !!u.skill.def.effects?.some(breaksCharge));
      btn.style.setProperty("--p", `${ready ? 360 : (1 - left / cd) * 360}deg`);
      const hb = btn.querySelector(".hpb i") as HTMLElement | null;
      if (hb) hb.style.width = `${Math.max(0, ((this.held.get(uid)?.hp ?? u.hp) / u.maxHp) * 100)}%`;
      const sb = btn.querySelector(".spb i") as HTMLElement | null;
      if (sb) sb.style.width = `${Math.min(100, Math.max(0, u.spirit ?? 0))}%`;
      btn.classList.toggle("ult-primed", (u.spirit ?? 0) >= 100 && u.alive);
    }
  }

  // ------------------------------------------------------------------ events (sim -> motion)
  handle(ev: BEvent[], b: Battle): void {
    if (this.speed > 4) return;
    if (this.lastBattle && b !== this.lastBattle) return; // events of a battle that is not on screen yet (the finished one is still playing out)
    // arena hidden (another tab open, or the browser tab in the background): the sim keeps running but nothing can be seen,
    // so do not queue visuals that would all play at once on return
    if (document.hidden || this.inner.clientWidth === 0) { if (this.timers.length || this.held.size) this.reset(); else this.stopOverlays(); return; }
    const n = ev.length;
    const used = new Array<boolean>(n).fill(false);
    const batch: Batch = { open: 0, after: [] };
    this.vfx.quality = this.speed > 1 ? 0.5 : this.reduced ? 0.6 : 1;
    this.vfx3d.quality = this.vfx.quality;
    const casts: Array<{ e: BEvent; groups: Group[] }> = [];
    const sums = new Map<number, number>();
    for (let i = 0; i < n; i++) {
      const e = ev[i] as BEvent;
      if (e.kind !== "cast" || e.src == null) continue;
      const groups: Group[] = [];
      for (let j = i + 1; j < n; j++) {
        const f = ev[j] as BEvent;
        if (f.kind === "cast" || f.kind === "pet" || f.kind === "wave" || f.kind === "ult") break;
        if (f.src !== e.src || f.dst == null) continue;
        if (!(f.kind === "hit" || f.kind === "crit" || f.kind === "heal" || f.kind === "shield" || f.kind === "stun")) continue;
        used[j] = true;
        sums.set(f.dst, (sums.get(f.dst) ?? 0) + this.pendDelta(f));
        let g = groups.find((x) => x.dst === f.dst);
        if (!g) { g = { dst: f.dst, evs: [] }; groups.push(g); }
        g.evs.push(f);
      }
      casts.push({ e, groups });
    }
    // hold each struck unit's displayed HP at its pre-hit value until that hit actually lands on screen
    for (const [dst, sum] of sums) {
      const u = this.unit(b, dst); if (!u) continue;
      const h = this.held.get(dst) ?? { hp: Math.min(u.maxHp, Math.max(0, u.hp + sum)), max: u.maxHp, n: 0 };
      this.held.set(dst, h);
    }
    for (const c of casts) for (const g of c.groups) for (const f of g.evs) { const h = this.held.get(f.dst as number); if (h) h.n++; }
    for (const c of casts) this.castFx(c.e, c.groups, b, batch);
    for (let i = 0; i < n; i++) {
      const e = ev[i] as BEvent;
      if (used[i] || e.kind === "cast") continue;
      switch (e.kind) {
        case "hit": case "crit": case "dot": this.apply(e, b, true, e.kind === "dot"); break;
        case "heal": this.apply(e, b, true); break;
        case "shield": case "stun": this.apply(e, b, true); break;
        case "death": {
          const dead = e.dst != null ? this.unit(b, e.dst) : undefined;
          const last = !!dead && dead.side === "enemy" && (dead.arch === "boss" || b.enemies.every((x) => !x.alive || x.uid === dead.uid));
          const run = () => this.later(this.dur(60), () => { this.deathAt(e, b); if (last && dead) this.finisher(dead); });
          if (batch.open > 0) batch.after.push(run); else run();
          break;
        }
        case "pet": this.petAt(e, b); break;
        case "ult": this.ultAt(e, b); break;
        case "wave": this.waveFx(e, b); break;
        case "charge": this.chargeAt(e, b); break;
        case "interrupt": this.interruptAt(e); break;
        case "phase": this.phaseAt(e, b); break;
        case "domain": this.domainAt(e); break;
        case "mark": if (e.dst != null && e.text) { if (/^冷卻 [−+]/.test(e.text)) this.cdMark(e.dst, e.text); else this.text(e.dst, e.text, "mark"); } break;
        default: break;
      }
    }
  }

  private pendDelta(e: BEvent): number {
    const a = e.amt ?? 0;
    if (e.kind === "hit" || e.kind === "crit") return a;
    if (e.kind === "heal") return -a;
    return 0;
  }
  private release(e: BEvent): void {
    if (e.dst == null) return;
    const h = this.held.get(e.dst); if (!h) return;
    h.hp = Math.min(h.max, Math.max(0, h.hp - this.pendDelta(e)));
    if (--h.n <= 0) this.held.delete(e.dst);
  }

  private later(ms: number, fn: () => void): void {
    if (ms <= 0) fn(); else this.timers.push({ at: this.now() + ms, fn });
  }

  /** one cast: build the visual, and call `land(i)` when target i is struck */
  private castFx(e: BEvent, groups: Group[], b: Battle, batch: Batch): void {
    const src = this.unit(b, e.src);
    if (!src) { for (const g of groups) for (const ev of g.evs) this.release(ev); return; } // caster already gone (wave swapped): nothing to wait for
    const skill = !!e.text;
    const dir: 1 | -1 = src.side === "ally" ? 1 : -1;
    const own = src.side === "ally" ? b.allies : b.enemies, opp = src.side === "ally" ? b.enemies : b.allies;
    const landed = new Set<number>();
    batch.open++;
    const finish = () => { batch.open--; if (batch.open <= 0) { const q = batch.after.splice(0); for (const f of q) f(); } };
    const land = (i: number): void => {
      if (landed.has(i) || landed.has(-1)) return;
      landed.add(i);
      const g = groups[i];
      if (g) for (const ev of g.evs) { this.release(ev); this.apply(ev, b, !hasCustomRecipe, false, src); }
      if (landed.size >= Math.max(1, groups.length)) { landed.add(-1); finish(); }
    };
    const landAll = () => { for (let i = 0; i < groups.length; i++) land(i); if (!groups.length && !landed.has(-1)) { landed.add(-1); finish(); } };
    const skillId = e.icon || src.skill?.def.id || "";
    const isPersonalUlt = e.amt === 2;
    const recipe3d = skill && this.effects && this.vfx3d.ready ? this.m3?.RECIPES_3D[skillId] : undefined;
    const recipe = !recipe3d && skill && this.effects ? ALL_RECIPES[skillId] : undefined;
    const hasCustomRecipe = !!(recipe3d || recipe);
    // a queued skill (another big one is still playing) shows its pose / banner / cut-in together with its effect
    const queued = hasCustomRecipe ? Math.max(0, Math.min(900, this.fxBusyUntil - this.now())) : 0;
    if (skill) {
      this.later(queued, () => {
        this.pose(src.uid, isPersonalUlt ? 1.24 : 1.18, this.dur(420), src.faction);
        if (e.text && src.side === "enemy") { this.text(src.uid, `妖招・${e.text}`, "eskill"); this.enemyMove(src, e.text); }
        else if (e.text) { this.text(src.uid, isPersonalUlt ? `✦ ${e.text}` : e.text, "skill"); this.setBanner(e.text, e.icon); }
        this.cutin(src, e.text ?? "", b, isPersonalUlt);
        if (isPersonalUlt && src.side === "ally") this.ascend(src);
      });
    }
    if (!this.effects) { landAll(); return; }

    const from = this.center(src.uid);
    const cache = new Map<number, Pt>();
    const pt = (u: Unit): Pt | null => { let p = cache.get(u.uid); if (!p) { const q = this.center(u.uid); if (q) { p = q; cache.set(u.uid, p); } } return p ?? null; };
    const tpts: Pt[] = groups.map((g) => { const u = this.unit(b, g.dst); return (u && pt(u)) as Pt; }).filter(Boolean);
    if (!from || !tpts.length) { landAll(); return; }
    const foes = opp.filter((u) => u.alive || groups.some((g) => g.dst === u.uid)).map(pt).filter((p): p is Pt => !!p);
    const mates = own.filter((u) => u.alive).map(pt).filter((p): p is Pt => !!p);
    const strike = hasHit(groups);
    const tgts = tpts.length ? tpts : [from];
    const v = this.vfx;

    if (recipe3d) {
      const wait = queued;
      const run = (): void => {
        const ctx3: Fx3DCtx = {
          v3: this.vfx3d as Vfx3D, from, tgts, foes: foes.length ? foes : tgts, mates: mates.length ? mates : [from],
          faction: src.faction, dir, W: this.cw, H: this.ch,
          land: (i) => land(i), dash: (to, ms) => this.dash(src.uid, from, to, ms),
          shake: (px, ms) => this.shake(px, ms), flash: (a, col) => this.screenFlash(a, col),
          freeze: (ms) => this.vfx.hooks.freeze(ms),
        };
        const total = recipe3d(ctx3);
        this.later(this.dur((total + 0.6) * 1000), landAll);
      };
      this.fxBusyUntil = this.now() + wait + this.dur(620);
      this.later(wait, run);
      this.later(wait + this.dur(4500), landAll);
      return;
    }
    if (recipe) {
      // several big skills at the same moment pile up into a white screen: queue them so each one gets its own beat
      // (the damage is already held back per unit, so a short delay only moves when the numbers appear)
      const wait = queued;
      const run = (): void => {
        const ctx: FxCtx = {
          v, from, tgts, foes: foes.length ? foes : tgts, mates: mates.length ? mates : [from], faction: src.faction, dir, W: this.cw, H: this.ch,
          land: (i) => land(i), dash: (to, ms) => this.dash(src.uid, from, to, ms),
        };
        const total = recipe(ctx);
        this.later(this.dur((total + 0.6) * 1000), landAll);
      };
      this.fxBusyUntil = this.now() + wait + this.dur(620); // reserve the next slot now, so a third cast queues behind the second
      this.later(wait, run);
      this.later(wait + this.dur(4500), landAll); // safety net if run() never fires
      return;
    }
    // basic attacks and monster skills
    const ranged = RANGED.has(src.role) || skill;
    const first = tgts[0] as Pt;
    if (ranged || !strike) {
      const lead = skill ? 0.3 : 0.2;
      const flight = lead / Math.max(1, this.speed);
      if (!skill) this.live.trigger(src.uid, "attack", Math.max(0.42, this.dur(460) / 1000));
      if (this.vfx3d.ready) {
        this.m3!.basicBolt3D(this.vfx3d as Vfx3D, from, first, src.faction, flight, () => {
          for (const t of tgts.slice(1)) this.m3!.hitFx3D(this.vfx3d as Vfx3D, t, src.faction, false);
          landAll();
        });
        if (skill) for (const t of tgts.slice(1)) this.m3!.basicBolt3D(this.vfx3d as Vfx3D, from, t, src.faction, lead, () => {});
      } else {
        basicBolt(v, from, first, src.faction, flight, () => { for (const t of tgts.slice(1)) hitFx(v, t, src.faction, false, dir); landAll(); });
        if (skill) for (const t of tgts.slice(1)) basicBolt(v, from, t, src.faction, lead, () => {});
      }
      // if the effects get cleared mid-flight (演出 toggled off) the bolt callback never runs: land anyway
      this.later(this.dur((lead + 0.8) * 1000), landAll);
    } else {
      this.dash(src.uid, from, first, 300);
      this.later(this.dur(110), () => {
        const crit = groups.some((g) => g.evs.some((x) => x.kind === "crit"));
        if (this.vfx3d.ready) this.m3!.basicSlash3D(this.vfx3d as Vfx3D, first, src.faction, dir, crit);
        else basicSlash(v, first, src.faction, dir, crit);
        landAll();
      });
    }
  }

  /** show one event's numbers / reaction / (optional) generic impact flash */
  private apply(e: BEvent, b: Battle, withFx: boolean, dot = false, src?: Unit): void {
    if (e.dst == null) return;
    const dst = this.unit(b, e.dst);
    const s = src ?? this.unit(b, e.src);
    const p = this.center(e.dst);
    const dir: 1 | -1 = s && s.side === "ally" ? 1 : -1;
    switch (e.kind) {
      case "hit": case "crit": case "dot": {
        const crit = e.kind === "crit";
        const txt = dot ? fmtN(e.amt ?? 0) : crit ? fmtN(e.amt ?? 0) : e.text ? `${e.text}${e.amt}` : fmtN(e.amt ?? 0);
        // hit tiers (small / medium / heavy, after opengame's game-feel table): a blow that takes a big bite out of an
        // enemy's life gets a bigger number, a harder shake and a longer hit-stop than a chip hit
        const tier = !dot && s?.side === "ally" && dst?.side === "enemy" ? hitTier(e.amt ?? 0, dst.maxHp) : 0;
        const big = tier >= 2 ? " heavy" : tier === 1 ? " big" : "";
        this.text(e.dst, txt, (dot ? "dot" : crit ? "crit cn" : dst?.side === "ally" ? "taken" : "") + big);
        if (!p) return;
        if (dot) {
          if (withFx && this.effects && s) {
            if (this.vfx3d.ready) this.m3!.dotFx3D(this.vfx3d as Vfx3D, p, s.faction);
            else dotFx(this.vfx, p, s.faction);
          }
          return;
        }
        if (withFx && this.effects && s) {
          if (this.vfx3d.ready) this.m3!.hitFx3D(this.vfx3d as Vfx3D, p, s.faction, crit);
          else hitFx(this.vfx, p, s.faction, crit, dir);
        }
        this.hitReact(e.dst, s, crit);
        if (tier >= 2) { this.shake(crit ? 11 : 8, 300); this.screenFlash(crit ? 0.26 : 0.2); if (withFx) this.vfx.hooks.freeze(crit ? 110 : 85); }
        else if (crit) { this.shake(7, 240); this.screenFlash(0.18); if (withFx) this.vfx.hooks.freeze(55); }
        else if (tier === 1) this.shake(3, 140);
        else if (s && s.arch === "boss" && dst?.side === "ally") this.shake(4, 180);
        break;
      }
      case "heal": {
        if ((e.amt ?? 0) <= 0) return;
        this.text(e.dst, "+" + fmtN(e.amt ?? 0), "heal");
        if (p && withFx && this.effects) {
          if (this.vfx3d.ready) this.m3!.healFx3D(this.vfx3d as Vfx3D, p);
          else healFx(this.vfx, p);
        }
        break;
      }
      case "shield": {
        // a god already inside a bubble only gets it topped up: no second label or dome (playtest round 16: five shield
        // casts in a row whited out the whole team)
        const already = e.dst != null && !!this.els.get(e.dst)?.classList.contains("shielded");
        if (already) break;
        this.text(e.dst, "護盾", "shield");
        if (p && withFx && this.effects) {
          if (this.vfx3d.ready) this.m3!.shieldFx3D(this.vfx3d as Vfx3D, p);
          else shieldFx(this.vfx, p);
        }
        break;
      }
      case "stun": {
        if (this.now() >= this.quietUntil) this.text(e.dst, "眩暈", "skill"); // the 💫 and the stun ring still show
        if (p && this.effects) {
          if (this.vfx3d.ready) this.m3!.stunFx3D(this.vfx3d as Vfx3D, p);
          else stunFx(this.vfx, p);
        }
        break;
      }
      default: break;
    }
  }

  private dash(uid: number, from: Pt, to: Pt, ms = 300): void {
    const n = this.els.get(uid); if (!n || this.reduced || !this.effects) return;
    const dx = (to.x - from.x) * 0.72 * this.k, dy = (to.y - from.y) * 0.5 * this.k;
    const dur = this.dur(ms);
    if (this.live.ready) {
      this.live.dash(uid, dx, dy, dur / 1000);
      return;
    }
    const tilt = dx >= 0 ? 7 : -7;
    n.animate([
      { transform: "translate(0,0) scale(1,1) rotate(0deg)" },
      { transform: `translate(${dx * -0.08}px, 2px) scale(0.95,1.06) rotate(${-tilt * 0.5}deg)`, offset: 0.14 },
      { transform: `translate(${dx}px,${dy}px) scale(1.14,0.94) rotate(${tilt}deg)`, offset: 0.48 },
      { transform: "translate(0,0) scale(1,1) rotate(0deg)" },
    ], { duration: dur, easing: "cubic-bezier(.2,.85,.3,1)" });
    // Afterimage ghost trail for juicy melee momentum
    const srcImg = n.querySelector(".spr img") as HTMLImageElement | null;
    if (srcImg && this.speed <= 2) {
      for (const frac of [0.32, 0.62]) {
        const g = document.createElement("img");
        g.src = srcImg.src;
        g.className = "afterimg";
        g.style.left = n.style.left;
        g.style.top = n.style.top;
        g.style.setProperty("--fc", n.style.getPropertyValue("--fc") || "#ffd479");
        const gx = dx * frac, gy = dy * frac;
        const flip = n.classList.contains("enemy") ? " scaleX(-1)" : "";
        this.units.appendChild(g);
        g.animate([
          { opacity: 0.52, transform: `translate(${gx}px,${gy}px)${flip} scale(1.04)` },
          { opacity: 0, transform: `translate(${gx * 0.85}px,${gy * 0.85}px)${flip} scale(0.96)` },
        ], { duration: this.dur(260), delay: this.dur(frac * 95), easing: "ease-out", fill: "forwards" }).onfinish = () => g.remove();
        window.setTimeout(() => g.remove(), 600);
      }
    }
  }

  private pose(uid: number, scale: number, ms: number, faction?: Faction): void {
    const n = this.els.get(uid); if (!n || this.reduced || !this.effects) return;
    this.live.trigger(uid, "cast", Math.max(0.85, ms / 1000 * 2.1));
    if (!this.live.ready) {
      const s = n.querySelector(".spr") as HTMLElement;
      s.animate([
        { transform: "scale(1,1)", filter: "brightness(1)" },
        { transform: `scale(${scale},${scale * 1.03}) translateY(-8px)`, filter: "brightness(1.55) drop-shadow(0 0 16px var(--fc,#ffd479))", offset: 0.38 },
        { transform: "scale(1,1)", filter: "brightness(1)" },
      ], { duration: ms, easing: "cubic-bezier(.2,.8,.3,1)" });
    }
    if (faction) {
      const p = this.center(uid);
      if (p) {
        if (this.vfx3d.ready) this.m3!.castCircle3D(this.vfx3d as Vfx3D, p, faction);
        else castCircleFx(this.vfx, p, faction);
      }
    }
  }

  private hitReact(uid: number, src: Unit | undefined, strong: boolean): void {
    const n = this.els.get(uid); if (!n || !this.effects) return;
    this.live.trigger(uid, "hurt", strong ? 0.72 : 0.48, strong);
    // Expressive comic pain reaction bubble on crits or periodic hits
    const now = this.now();
    const lastEm = this.emoteAt.get(uid) ?? 0;
    if (now < this.quietUntil) { /* the ultimate title is up */ }
    else if ((strong && now - lastEm > 550) || (!strong && now - lastEm > 1900 && Math.random() < 0.42)) {
      this.emoteAt.set(uid, now);
      const p = this.center(uid);
      if (p) {
        const line = strong ? (Math.random() < 0.5 ? "💢好痛!" : "💦痛死了!") : (Math.random() < 0.5 ? "💦唔!" : "💢哎呀!");
        this.textAt(p.x + (n.classList.contains("enemy") ? 28 : -28), p.y - 44, line, "emote");
      }
    }
    if (this.live.ready) return;
    const dir = src && src.side === "ally" ? 1 : -1;
    const s = n.querySelector(".spr") as HTMLElement;
    const img = n.querySelector("img") as HTMLElement | null;
    if (!this.reduced) {
      const push = dir * (strong ? 16 : 9) * this.k;
      const tilt = dir * (strong ? 8 : 4);
      s.animate([
        { transform: "translateX(0) rotate(0deg) scale(1,1)" },
        { transform: `translateX(${push}px) rotate(${tilt}deg) scale(0.92,1.08)`, offset: 0.26 },
        { transform: `translateX(${push * -0.2}px) rotate(${-tilt * 0.3}deg) scale(1.03,0.97)`, offset: 0.65 },
        { transform: "translateX(0) rotate(0deg) scale(1,1)" },
      ], { duration: this.dur(260), easing: "ease-out" });
    }
    img?.animate([
      { filter: strong ? "brightness(2.3) saturate(0.2) contrast(1.2)" : "brightness(1.85) saturate(0.4)" },
      { filter: "brightness(1) saturate(1)" },
    ], { duration: this.dur(190) });
  }

  /** a monster starts charging a skill: red warning ring that fills up until it fires (a stun cancels it) */
  private chargeAt(e: BEvent, b: Battle): void {
    if (e.src == null) return;
    this.text(e.src, `⚠ 蓄力・${e.text ?? ""}`, "warn");
    // the red plate (what the move does, how to answer it) goes up while it charges, not after it lands: that is when it helps
    const src = this.unit(b, e.src);
    if (src && src.side === "enemy" && e.text) this.enemyMove(src, e.text);
    const p = this.center(e.src);
    if (!p || !this.effects) return;
    const dur = (e.amt ?? 1.5) / Math.max(1, this.speed);
    if (this.vfx3d.ready) {
      this.m3!.chargeFx3D(this.vfx3d as Vfx3D, p, dur);
    } else {
      floorRing(this.vfx, p.x, p.y + 30, 70, 14, warnRamp, dur, 4);
      floorRing(this.vfx, p.x, p.y + 30, 40, 8, warnRamp, dur * 0.8, 3, 0.8, dur * 0.2);
    }
  }
  /** the boss changes form: slam title, red vignette, camera punch, rings and a hit-stop */
  private phaseAt(e: BEvent, b: Battle): void {
    if (e.dst == null) return;
    const idx = e.amt ?? 0;
    const t = this.host.querySelector("#bigtitle") as HTMLElement;
    t.className = "bigtitle boss"; t.innerHTML = `<small>${["BOSS・號令", "BOSS・狂暴", "BOSS・垂死"][idx] ?? "BOSS"}</small>${esc(e.text ?? "")}`;
    void t.offsetWidth; t.classList.add("show");
    const v = this.host.querySelector("#avig") as HTMLElement;
    v.classList.add("red"); v.classList.remove("on"); void v.offsetWidth; v.classList.add("on");
    this.shake(idx === 1 ? 13 : 9, 560); this.screenFlash(idx === 1 ? 0.4 : 0.28, idx === 1 ? "#ff3a1a" : "#ffe9a0");
    this.camera(1.08, 620, e.dst);
    this.text(e.dst, `⚠ ${e.text ?? ""}`, "phase");
    const p = this.center(e.dst);
    if (p && this.effects) {
      this.vfx.hooks.freeze(140);
      if (this.vfx3d.ready) this.m3!.phaseFx3D(this.vfx3d as Vfx3D, p, idx === 1);
      else { floorRing(this.vfx, p.x, p.y + 30, 10, 120, warnRamp, 0.7, 6); floorRing(this.vfx, p.x, p.y + 30, 10, 80, coinRamp, 0.5, 4, 0.8, 0.15); }
    }
    void b;
  }

  /** brief camera punch toward a unit (or the stage centre) */
  private camera(scale: number, ms: number, uid?: number): void {
    if (this.reduced || !this.effects) return;
    const p = uid != null ? this.center(uid) : null;
    // only the battlefield zooms: the HUD, buttons and skill bar stay put (zooming them clipped the stage label off the left edge)
    this.world.style.transformOrigin = p ? `${p.x * this.k}px ${p.y * this.k}px` : "50% 50%";
    this.world.animate([{ transform: "scale(1)" }, { transform: `scale(${scale})`, offset: 0.22 }, { transform: `scale(${1 + (scale - 1) * 0.5})`, offset: 0.6 }, { transform: "scale(1)" }], { duration: this.dur(ms), easing: "ease-out" });
  }

  private interruptAt(e: BEvent): void {
    if (e.dst == null) return;
    this.text(e.dst, e.text ?? "打斷！", "crit");
    this.shake(5, 200); this.screenFlash(0.16, "#ffe9a0");
    const p = this.center(e.dst);
    if (p && this.effects) {
      this.vfx.hooks.freeze(60);
      if (this.vfx3d.ready) this.m3!.interruptFx3D(this.vfx3d as Vfx3D, p);
      else floorRing(this.vfx, p.x, p.y + 30, 6, 66, coinRamp, 0.4, 5);
    }
  }

  private deathAt(e: BEvent, b: Battle): void {
    if (e.dst == null) return;
    const u = this.unit(b, e.dst); const p = this.center(e.dst);
    if (!p || !u) return;
    if (this.effects) {
      if (this.vfx3d.ready) this.m3!.deathFx3D(this.vfx3d as Vfx3D, p, u.faction, u.arch === "boss");
      else deathFx(this.vfx, p, u.faction, u.arch === "boss");
    }
    if (u.arch === "boss") { this.shake(10, 420); this.screenFlash(0.4); }
    if (u.side === "ally" && e.src != null) {
      const by = this.unit(b, e.src);
      if (by) this.textAt(p.x, p.y - 40, `被${by.name}擊倒・${e.text ?? ""}`, "mark ko");
    }
  }

  /** gold drops fly from the dead enemy */
  coin(uid: number, gold: number): void {
    const p = this.center(uid); if (!p || !this.effects || this.speed > 4) return;
    if (this.vfx3d.ready) this.m3!.coinFx3D(this.vfx3d as Vfx3D, p);
    else for (let i = 0; i < 5; i++) this.vfx.emit({ kind: "spark", x: p.x, y: p.y, vx: (Math.random() - 0.3) * 80, vy: -90 - Math.random() * 60, ay: 330, drag: 0.5, life: 0.9, size: 3.2, col: coinRamp });
    this.textAt(p.x, p.y - 26, `+${fmtN(gold)}`, "coin");
  }

  private petAt(e: BEvent, b: Battle): void {
    this.setBanner(`神獸・${e.text ?? ""}`, e.icon);
    const target = b.enemies.find((x) => x.alive);
    const to = target ? this.center(target.uid) : null;
    if (to && this.effects) {
      if (this.vfx3d.ready) this.m3!.petFx3D(this.vfx3d as Vfx3D, { x: 20, y: 60 }, to, () => this.shake(4, 180));
      else petFx(this.vfx, { x: -20, y: 60 }, to, () => this.shake(3, 160));
    }
  }

  private waveFx(e: BEvent, b: Battle): void {
    const w = e.amt ?? 1;
    if (w < 2 && b.t < 0.2) return;
    const boss = b.enemies[0]?.arch === "boss";
    if (boss && w >= b.waves) {
      const t = this.host.querySelector("#bigtitle") as HTMLElement;
      t.className = "bigtitle boss"; t.innerHTML = `<small>⚠ WARNING ⚠</small>${esc(b.enemies[0]?.name ?? "")}`;
      void t.offsetWidth; t.classList.add("show");
      const v = this.host.querySelector("#avig") as HTMLElement;
      v.classList.remove("red"); v.classList.remove("on"); void v.offsetWidth; v.classList.add("on");
      this.shake(8, 500);
      const dm = this.host.querySelector("#adim") as HTMLElement;
      dm.classList.add("on"); window.setTimeout(() => dm.classList.remove("on"), 1300);
      this.camera(1.06, 900, b.enemies[0]?.uid);
    } else if (w >= 2) {
      const t = this.host.querySelector("#bigtitle") as HTMLElement;
      t.className = "bigtitle"; t.textContent = `第 ${w} 波`;
      void t.offsetWidth; t.classList.add("show");
    }
  }

  private domainAt(e: BEvent): void {
    const domId = e.icon ?? "pureland";
    const dur = e.amt ?? 10;
    if (this.vfx3d.ready) (this.vfx3d as Vfx3D).setDomain(domId, dur);
    const dv = this.host.querySelector("#domveil") as HTMLElement | null;
    if (dv) dv.className = `domain-veil on dom-${domId}`;
    const t = this.host.querySelector("#bigtitle") as HTMLElement;
    t.className = "bigtitle ult"; t.style.setProperty("--fc", "#ffd866");
    t.innerHTML = `<small>✦ 神域展開 ✦</small>${esc(e.text ?? "")}`;
    void t.offsetWidth; t.classList.add("show");
    this.screenFlash(0.32, "#fff0c4");
    this.shake(8, 360);
  }

  // ------------------------------------------------------------------ 天降祥瑞
  private omenEls: HTMLElement[] = [];

  /** show the spirits now flying over the field (an empty list sends any left over away) */
  showOmens(kinds: OmenKind[], pick: (i: number) => boolean): void {
    for (const el of this.omenEls) { el.classList.add("leave"); window.setTimeout(() => el.remove(), 600); }
    this.omenEls = [];
    if (!kinds.length) return;
    const pair = kinds.length > 1;
    kinds.forEach((kind, i) => {
      const d = OMENS[kind];
      const el = document.createElement("button");
      el.type = "button";
      el.className = `omen k-${kind}${i % 2 ? " rtl" : ""}`;
      el.style.setProperty("--life", `${OMEN.life}s`);
      el.style.top = `${pair ? (i ? 30 : 12) : 16 + Math.random() * 14}%`;
      el.setAttribute("aria-label", `${d.name}：${d.desc}`);
      el.innerHTML = `<i class="trail"></i><b>${d.glyph}</b><span>${d.name}</span><em>${d.desc}</em>`;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        if (!this.omenEls.includes(el)) return;
        const r = el.getBoundingClientRect(), base = this.inner.getBoundingClientRect();
        const x = (r.left + r.width / 2 - base.left) / this.k, y = (r.top + r.height / 2 - base.top) / this.k;
        this.omenEls = this.omenEls.filter((x) => x !== el);
        if (!pick(i)) { el.remove(); return; }
        el.classList.add("caught"); window.setTimeout(() => el.remove(), 700);
        this.omenCaught(kind, { x, y });
      });
      this.inner.appendChild(el);
      this.omenEls.push(el);
    });
    if (pair) {
      const h = document.createElement("div");
      h.className = "omen-hint"; h.textContent = "雙祥並現・只能留住一隻";
      this.inner.appendChild(h); this.omenEls.push(h);
    }
  }

  private omenCaught(kind: OmenKind, p: Pt): void {
    this.textAt(p.x, p.y - 8, `✦ ${OMENS[kind].name}`, "skill");
    this.screenFlash(0.18, "#fff4c8");
    if (!this.effects) return;
    if (this.vfx3d.ready) this.m3!.omenFx3D(this.vfx3d as Vfx3D, p, kind);
    else burst(this.vfx, p.x, p.y, 18, { speed: 160, life: 0.7, size: 3, col: coinRamp });
  }

  /** letterbox bars, a greyed-out background and a slow push-in: the screen says "something big is happening" */
  private cinematic(uid: number | undefined, color: string, ms: number): void {
    if (!this.effects || this.reduced || this.speed > 1) return;
    const c = this.host.querySelector("#acine") as HTMLElement;
    c.style.setProperty("--fc", color);
    c.classList.remove("on"); void c.offsetWidth; c.classList.add("on");
    this.inner.classList.add("cine-on");
    window.clearTimeout(this.cineT);
    this.cineT = window.setTimeout(() => { c.classList.remove("on"); this.inner.classList.remove("cine-on"); }, ms);
    this.camera(1.1, ms + 200, uid);
  }

  /** brief slow motion; only at normal speed, so fast-forward stays fast */
  private slowmo(k: number, ms: number): void {
    if (!this.effects || this.reduced || this.speed > 1) return;
    this.slowK = k;
    this.slowUntil = Math.max(this.slowUntil, this.now() + ms);
  }

  /** a personal ultimate: the caster rises in a column of light before the skill plays */
  private ascend(src: Unit): void {
    if (!this.effects || this.speed > 2) return;
    this.cinematic(src.uid, this.color(src), 900);
    const p = this.center(src.uid);
    if (p && this.vfx3d.ready) this.m3!.ascension(this.vfx3d as Vfx3D, p, src.faction);
  }

  /** the blow that clears a wave (or fells a boss): slow motion, a stamp and a burst where the enemy fell */
  private finisher(u: Unit): void {
    if (!this.effects) return;
    const boss = u.arch === "boss";
    const p = this.center(u.uid);
    if (p) this.textAt(p.x, p.y - 30, boss ? "討伐" : "擊破", boss ? "stamp boss" : "stamp");
    if (this.speed > 1 || this.reduced) return;
    this.slowmo(0.3, boss ? 900 : 560);
    this.camera(boss ? 1.14 : 1.09, boss ? 1100 : 760, u.uid);
    this.screenFlash(boss ? 0.42 : 0.22, "#fff4d8");
    if (p && this.vfx3d.ready) this.m3!.finisherFx(this.vfx3d as Vfx3D, p, u.faction, boss);
  }

  private cutin(src: Unit, skillName: string, b: Battle, isPersonalUlt = false): void {
    if (!this.effects || this.reduced || this.speed > 1 || src.side !== "ally") return;
    const d = heroById.get(src.defId);
    // only a god's own 神威奧義 gets the portrait cut-in; every SSR skill doing it covered half the field every few seconds
    if (!d || !isPersonalUlt) return;
    // never over an enemy's charge: the banner covered the boss's 「蓄力」 warning right when it mattered (playtest round 16)
    if (b.chargeOpen()) return;
    const now = this.now();
    if (now - this.lastCutin < (isPersonalUlt ? 2600 : 4200)) return;
    this.lastCutin = now;
    const c = this.host.querySelector("#cutin") as HTMLElement;
    c.style.setProperty("--fc", this.color(src));
    const pan = d.pantheon ? `<em class="cpantheon">${esc(d.pantheon)}</em>` : "";
    const quote = d.quote ? `<q class="cquote">「${esc(d.quote)}」</q>` : "";
    c.innerHTML = `<div class="stripe"></div><div class="speedlines"></div><img src="${art("heroes", src.defId)}" alt=""><div class="cname"><small>${pan}${isPersonalUlt ? "✦ 神威奧義 ・ " : ""}${esc(d.title)}</small><b>${esc(skillName)}</b><span>${esc(d.name)}</span>${quote}</div>`;
    c.classList.remove("go"); void c.offsetWidth; c.classList.add("go");
    const dm = this.host.querySelector("#adim") as HTMLElement;
    dm.classList.add("on"); window.setTimeout(() => dm.classList.remove("on"), 680);
    this.freezeUntil = Math.max(this.freezeUntil, now + 520);
  }

  /** a boss beaten for the first time: a gold seal over the arena (round 16 playtest: the first win over a boss passed with one log line) */
  triumph(title: string, sub: string, big: boolean): void {
    const c = this.host.querySelector("#triumph") as HTMLElement | null;
    if (!c) return;
    this.host.querySelectorAll(".fx.stamp").forEach((n) => n.remove()); // the 討伐 stamp landed on the seal (live, stage 80)
    c.innerHTML = `<div class="rays"></div><small>${big ? "章節平定" : "首勝"}</small><b>${esc(title)}</b><span>${esc(sub)}</span>`;
    c.classList.toggle("big", big);
    c.classList.remove("go"); void c.offsetWidth; c.classList.add("go");
    window.clearTimeout(this.triumphTimer);
    this.triumphTimer = window.setTimeout(() => { c.classList.remove("go"); window.setTimeout(() => { if (!c.classList.contains("go")) c.innerHTML = ""; }, 800); }, big ? 4600 : 3800);
  }
  private triumphTimer = 0;

  /** a monster's own move: a red name plate under the banner (with what it does), never the heroes' skill icon */
  private lastEBanner = ""; private lastEBannerAt = 0;
  private enemyMove(src: Unit, name: string): void {
    const bn = this.host.querySelector("#ebanner") as HTMLElement | null;
    if (!bn) return;
    const mv = moveOf(src.defId);
    // only moves worth reacting to get the plate: a wind-up (you can stun it) or a boss's own cast. Swarm moves that land at once
    // flashed ~140 plates in 15 minutes and buried the ones that mattered. Each plate also says how to answer it, once per few seconds.
    if (mv && mv.windup <= 0) return;
    const key = `${src.defId}|${name}`, now = performance.now();
    if (key === this.lastEBanner && now - this.lastEBannerAt < 6000) return;
    this.lastEBanner = key; this.lastEBannerAt = now;
    bn.innerHTML = `<b></b><span></span><i></i>`;
    (bn.children[0] as HTMLElement).textContent = `${src.name}・${name}`;
    // a boss's own cast had a bare name plate (live, 世界王 萬骨魔主・魔威 with nothing under it): say what it does and how to answer it
    const boss = !mv && src.arch === "boss" ? kitOf(src.defId).skill : null;
    const desc = mv ? mv.desc : boss ? (boss.name === name ? boss.desc : "打中我方全隊。") : "";
    const counter = mv?.counter ?? (boss ? "眩暈或沉默打斷它的蓄力" : "");
    (bn.children[1] as HTMLElement).textContent = desc;
    (bn.children[2] as HTMLElement).textContent = counter ? `破解：${counter}` : "";
    bn.classList.remove("show"); void bn.offsetWidth; bn.classList.add("show");
    // also take it down by timer: a paused animation (hidden tab, reduced motion) used to leave a stale plate into the next fight
    window.clearTimeout(this.eBannerTimer);
    this.eBannerTimer = window.setTimeout(() => bn.classList.remove("show"), 2700);
  }
  private eBannerTimer = 0;

  private setBanner(text: string, icon?: string): void {
    const bn = this.host.querySelector("#banner") as HTMLElement;
    bn.innerHTML = (icon ? `<img class="bicon" src="${art("skills", icon)}" alt="">` : "") + `<span></span>`;
    (bn.lastElementChild as HTMLElement).textContent = text;
  }

  // ------------------------------------------------------------------ primitives
  private shake(px: number, ms: number): void {
    if (this.reduced || !this.effects) return;
    px = Math.min(px, 8);
    const k: Keyframe[] = [];
    for (let i = 0; i < 7; i++) k.push({ transform: `translate(${(Math.random() - 0.5) * px * 2}px,${(Math.random() - 0.5) * px * 2}px)` });
    k.push({ transform: "translate(0,0)" });
    this.world.animate(k, { duration: this.dur(ms), composite: "add" });
  }

  private screenFlash(alpha: number, color = "#fff"): void {
    if (this.reduced || !this.effects) return;
    // one budget for every flash: a big skill, its crit, the wave finisher and the ult used to stack into a white screen
    const now = performance.now();
    alpha = Math.min(alpha, 0.2) * (now - this.lastFlash < 450 ? 0.3 : 1);
    if (alpha < 0.04) return;
    this.lastFlash = now;
    const f = this.host.querySelector("#aflash") as HTMLElement;
    f.style.background = color;
    f.animate([{ opacity: alpha }, { opacity: 0 }], { duration: 200 });
  }

  private text(uid: number | undefined, s: string, cls: string): void {
    if (uid == null) return;
    const p = this.center(uid); if (!p) return;
    const now = performance.now();
    // the same number again on the same unit, or on a neighbour (an AoE on a packed wave, a multi-hit), within a moment:
    // count it on the label already rising (「708 ×3」) instead of printing three on top of each other (playtest round 16)
    this.liveTexts = this.liveTexts.filter((r) => now - r.t < 650 && r.el.isConnected);
    const same = this.liveTexts.find((r) => r.s === s && r.cls === cls && (r.uid === uid || (Math.abs(r.px - p.x) < 90 && Math.abs(r.py - p.y) < 90)));
    if (same) {
      same.k++; same.t = now;
      same.el.textContent = `${s} ×${same.k}`;
      same.el.classList.remove("bump"); void same.el.offsetWidth; same.el.classList.add("bump");
      return;
    }
    // too many numbers already in the air: plain hits and dots give way, crits, heals and names still show
    if (this.liveTexts.length >= 14 && (cls === "" || cls === "dot" || cls === "taken" || cls === " big")) return;
    // numbers landing on the same unit within a moment (multi-hit, DoT + hit) stack upwards instead of printing on top of each other
    const prev = this.textStack.get(uid);
    const n = prev && now - prev.t < 450 ? Math.min(prev.n + 1, 4) : 0;
    this.textStack.set(uid, { t: now, n });
    // numbers on neighbouring units (an AoE on a packed wave) also step aside: bump up past any number still rising nearby
    const ku = Math.min(1.5, Math.max(0.8, this.k)), hgt = ((/crit|heavy/.test(cls) ? 30 : 21) * ku) / this.k;
    const minY = 0.2 * this.ch; // keep clear of the top HUD row, even for a unit standing high (live: a crit sat on the 巡遊 buttons)
    const x = p.x + (Math.random() - 0.5) * 24, y0 = Math.max(minY, p.y - 18 - n * 17);
    this.recentTexts = this.recentTexts.filter((r) => now - r.t < 520);
    const free = (y: number) => !this.recentTexts.some((r) => Math.abs(r.x - x) < 52 && Math.abs(r.y - y) < (r.h + hgt) / 2);
    // try straight up first, then below; never into the HUD strip at the top (wave pill, buttons)
    const tries = [0, -1, 1, -2, 2, -3, 3].map((i) => y0 + i * hgt).filter((y) => y >= minY);
    const y = tries.find(free) ?? y0;
    this.recentTexts.push({ x, y, h: hgt, t: now });
    const el = this.textAt(x, y, s, cls);
    this.liveTexts.push({ uid, s, cls, el, px: p.x, py: p.y, t: now, k: 1 });
  }
  /** a team-wide cooldown cut marks every god at once: one small 「全隊 冷卻 −4秒」 instead of five labels over the heroes
   * (playtest round 17: ultimate moments read as clutter) */
  private cdMark(uid: number, s: string): void {
    const now = performance.now(), c = this.cdNote;
    if (c && c.s === s && now - c.t < 400 && c.el.isConnected) { c.n++; c.t = now; c.el.textContent = c.n >= 3 ? `全隊 ${s}` : `${s} ×${c.n}`; return; }
    const p = this.center(uid); if (!p) return;
    this.cdNote = { t: now, s, n: 1, el: this.textAt(p.x, Math.max(0.2 * this.ch, p.y - 46), s, "mark minor") };
  }
  private cdNote: { t: number; s: string; n: number; el: HTMLElement } | null = null;
  private recentTexts: { x: number; y: number; h: number; t: number }[] = [];
  private liveTexts: { uid: number; s: string; cls: string; el: HTMLElement; px: number; py: number; t: number; k: number }[] = [];
  private lastFlash = 0;
  private world!: HTMLElement;
  private textStack = new Map<number, { t: number; n: number }>();
  private emoteAt = new Map<number, number>();
  private quietUntil = 0;

  /** (x, y) in logical px */
  private textAt(x: number, y: number, s: string, cls: string): HTMLElement {
    const f = document.createElement("div");
    f.className = `fx ${cls}`; f.textContent = s;
    if (/crit|big|heavy/.test(cls)) f.style.setProperty("--dx", `${(Math.random() < 0.5 ? -1 : 1) * Math.round(10 + Math.random() * 18)}px`);
    const w = this.inner.clientWidth || 400;
    f.style.left = `${Math.min(w - 44, Math.max(44, x * this.k))}px`; f.style.top = `${Math.max(14, y * this.k)}px`;
    f.addEventListener("animationend", () => f.remove());
    window.setTimeout(() => f.remove(), 2200); // CSS animations do not run while the tab is hidden, so never rely on animationend alone
    this.inner.appendChild(f);
    // keep long labels (a death cause, a bubble) wholly on screen: they are centred on x and pop to 1.28x
    const cx = x * this.k;
    if (cx < 170 || cx > w - 170) {
      const hw = Math.ceil(f.offsetWidth * 0.64) + 6;
      if (hw * 2 < w) f.style.left = `${Math.min(w - hw, Math.max(hw, cx))}px`;
    }
    return f;
  }

  // ------------------------------------------------------------------ per-frame
  frame(): void {
    this.resize();
    const now = this.now();
    const dt = this.lastFrame ? Math.min(0.05, (now - this.lastFrame) / 1000) : 1 / 60;
    this.lastFrame = now;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const t = this.timers[i] as Timed;
      if (t.at <= now) {
        this.timers.splice(i, 1);
        try { t.fn(); } catch (e) { console.error(e); this.reset(); break; }
      }
    }
    const stepDt = dt * Math.min(Math.max(1, this.speed), 3) * this.timeScale();
    if (this.live.ready) {
      const stageRect = this.inner.getBoundingClientRect();
      for (const [uid, n] of this.els) {
        const img = n.querySelector(".spr img") as HTMLElement | null;
        if (!img) continue;
        const r = img.getBoundingClientRect();
        const cx = r.left - stageRect.left + r.width * 0.5;
        const bottomY = r.bottom - stageRect.top;
        this.live.syncUnitRect(uid, cx, bottomY, r.width, r.height, {
          alive: !n.classList.contains("dead"),
          stunned: n.classList.contains("stunned"),
          charging: n.classList.contains("charging"),
          enraged: n.classList.contains("enraged"),
        });
      }
      this.live.update(stepDt);
      this.live.render();
    }
    if (!this.effects) { this.vfx.clear(); this.vfx3d.clear(); return; }
    this.vfx.update(stepDt);
    this.vfx.draw();
    this.vfx3d.update(stepDt);
    this.vfx3d.render();
  }
}

const warnRamp = ramp("#3a0000", "#b02417", "#ff6a3a", "#ffc08a", "#ffffff");
const coinRamp = ramp("#6b4100", "#d9902a", "#ffd24a", "#fff0b0", "#ffffff");

function hasHit(groups: Group[]): boolean { return groups.some((g) => g.evs.some((x) => x.kind === "hit" || x.kind === "crit")); }

function fmtN(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (n >= 1e4) return (n / 1e3).toFixed(1) + "K";
  return String(Math.floor(n));
}

