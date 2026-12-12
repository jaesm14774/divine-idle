// FX lab: open /?fxlab to watch every skill effect on its own, /?fxlab&fx=s_yujian_a&t=0.9 to freeze one frame,
// /?fxlab&sheet=1 for a contact sheet of every effect at four moments. Deterministic: the same (id, t) is the same image.
import { Vfx, type Pt } from "./engine";
import { RECIPES, basicBolt, basicSlash, deathFx, dotFx, healFx, hitFx, shieldFx, stunFx, type FxCtx } from "./recipes";
import type { Faction } from "../../core/types";

const W = 400, H = 380;
const SLOT = [[30, 128], [15, 58], [15, 204], [2, 92], [2, 182]] as const;
const ally = SLOT.map(([x, y]): Pt => ({ x: (x * W) / 100 + 38, y: y + 32 }));
const foe = SLOT.map(([x, y]): Pt => ({ x: ((100 - x - 19) * W) / 100 + 38, y: y + 32 }));
const HEROES = ["h_chiyan", "h_yaochi", "h_leiding", "h_yunjie", "h_duee"];
const FOES = ["e_huyao", "e_goushou", "e_kulou", "e_motong", "e_feitou"];

type Who = "foes" | "foe0" | "mates" | "mate1" | "mate2" | "self";
const META: Record<string, { who: Who; caster?: number; fac: Faction }> = {
  s_chiyan_a: { who: "foes", fac: "tian" }, s_yaochi_a: { who: "mates", fac: "tian" }, s_leiding_a: { who: "foe0", fac: "tian" }, s_yunjie_a: { who: "mates", fac: "tian" },
  s_duee_a: { who: "mate1", fac: "fan" }, s_fumo_a: { who: "self", fac: "fan" }, s_banruo_a: { who: "foe0", fac: "fan" }, s_puti_a: { who: "foe0", fac: "fan" },
  s_yujian_a: { who: "foes", fac: "xuan" }, s_fulu_a: { who: "foes", fac: "xuan" }, s_danlu_a: { who: "mates", fac: "xuan" }, s_lingui_a: { who: "self", fac: "xuan" },
  s_fenyu_a: { who: "foes", fac: "you" }, s_panguan_a: { who: "foe0", fac: "you" }, s_yinhun_a: { who: "mate2", fac: "you" }, s_yecha_a: { who: "foe0", fac: "you" },
};
export const LAB_IDS = Object.keys(RECIPES);
/** the moment each effect is at its most telling, for the one-frame-per-skill contact sheet (?sheet=1&peak=1) */
const PEAK: Record<string, number> = { s_chiyan_a: 0.85, s_yaochi_a: 1.0, s_leiding_a: 0.85, s_yunjie_a: 0.9, s_duee_a: 1.1, s_fumo_a: 0.7, s_banruo_a: 0.7, s_puti_a: 0.85,
  s_yujian_a: 1.05, s_fulu_a: 1.05, s_danlu_a: 1.0, s_lingui_a: 0.8, s_fenyu_a: 1.0, s_panguan_a: 0.85, s_yinhun_a: 1.15, s_yecha_a: 0.8 };

const load = (src: string) => new Promise<HTMLImageElement>((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(i); i.src = src; });

interface Scene { bg: HTMLImageElement; heroes: HTMLImageElement[]; foes: HTMLImageElement[] }
async function loadScene(bgId: string): Promise<Scene> {
  const [bg, ...rest] = await Promise.all([load(`./assets/bg/${bgId}.png`), ...HEROES.map((h) => load(`./assets/heroes/${h}.png`)), ...FOES.map((f) => load(`./assets/enemies/${f}.png`))]);
  return { bg, heroes: rest.slice(0, 5), foes: rest.slice(5) };
}
const mk = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

function build(id: string): { v: Vfx; ctx: FxCtx; dur: number } {
  const v = new Vfx();
  v.seed(7);
  const m = META[id] ?? { who: "foe0" as Who, fac: "tian" as Faction };
  const casterIdx = m.who === "self" ? 0 : 0;
  const from = ally[casterIdx] as Pt;
  const tgts = m.who === "foes" ? foe : m.who === "foe0" ? [foe[0] as Pt] : m.who === "mates" ? ally : m.who === "mate1" ? [ally[1] as Pt] : m.who === "mate2" ? [ally[2] as Pt] : [from];
  const ctx: FxCtx = { v, from, tgts, foes: foe, mates: ally, faction: m.fac, dir: 1, W, H, land: () => {}, dash: () => {} };
  const dur = (RECIPES[id] as (c: FxCtx) => number)(ctx);
  return { v, ctx, dur };
}

function drawScene(out: HTMLCanvasElement, sc: Scene, back: HTMLCanvasElement, front: HTMLCanvasElement): void {
  const g = out.getContext("2d") as CanvasRenderingContext2D;
  g.clearRect(0, 0, out.width, out.height);
  const k = out.width / W; g.save(); g.scale(k, k);
  g.drawImage(sc.bg, 0, 0, W, H);
  g.drawImage(back, 0, 0, W, H);
  const sprite = (img: HTMLImageElement, p: Pt, flip: boolean) => { g.save(); g.translate(p.x, p.y + 6); if (flip) g.scale(-1, 1); g.fillStyle = "rgba(0,0,0,.35)"; g.beginPath(); g.ellipse(0, 30, 26, 6, 0, 0, 6.3); g.fill(); g.drawImage(img, -38, -38, 76, 76); g.restore(); };
  sc.heroes.forEach((im, i) => sprite(im, ally[i] as Pt, false));
  sc.foes.forEach((im, i) => sprite(im, foe[i] as Pt, true));
  g.drawImage(front, 0, 0, W, H);
  g.restore();
}

function renderAt(out: HTMLCanvasElement, sc: Scene, id: string, t: number): void {
  const { v } = build(id);
  const back = mk(W, H), front = mk(W, H);
  v.attach(back.getContext("2d") as CanvasRenderingContext2D, front.getContext("2d") as CanvasRenderingContext2D, W, H, 1);
  for (let s = 0; s < t - 1e-9; s += 1 / 60) v.update(1 / 60);
  v.draw();
  drawScene(out, sc, back, front);
}

/** worst case for the light budget: auto-cast fires four skills at once while every unit is also being hit */
function renderCombo(out: HTMLCanvasElement, sc: Scene, t: number): void {
  const v = new Vfx(); v.seed(7);
  const back = mk(W, H), front = mk(W, H);
  v.attach(back.getContext("2d") as CanvasRenderingContext2D, front.getContext("2d") as CanvasRenderingContext2D, W, H, 1);
  const cast = (id: string, from: Pt, tgts: Pt[]) => (RECIPES[id] as (c: FxCtx) => number)({ v, from, tgts, foes: foe, mates: ally, faction: META[id]?.fac ?? "tian", dir: 1, W, H, land: () => {}, dash: () => {} });
  cast("s_yunjie_a", ally[3] as Pt, ally); cast("s_chiyan_a", ally[0] as Pt, foe); cast("s_duee_a", ally[4] as Pt, [ally[1] as Pt]); cast("s_yujian_a", ally[2] as Pt, foe);
  foe.forEach((p, i) => v.at(0.4 + i * 0.08, () => { hitFx(v, p, "tian", i % 2 === 0, 1); hitFx(v, ally[i] as Pt, "you", false, -1); }));
  for (let s = 0; s < t - 1e-9; s += 1 / 60) v.update(1 / 60);
  v.draw();
  drawScene(out, sc, back, front);
}

export async function runLab(): Promise<void> {
  const q = new URLSearchParams(location.search);
  document.title = "FX Lab";
  document.body.style.cssText = "margin:0;background:#120d10;color:#eee;font:13px system-ui,sans-serif";
  const root = document.getElementById("app") as HTMLElement;
  root.style.cssText = "max-width:none;padding:8px;height:auto;display:block;overflow:auto";
  const sc = await loadScene(q.get("bg") ?? "tower");
  if (q.get("combo")) {
    const times = (q.get("times") ?? "0.5,0.8,1.1,1.5").split(",").map(Number);
    root.innerHTML = `<div id="grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px"></div>`;
    const grid = root.querySelector("#grid") as HTMLElement;
    for (const t of times) { const c = mk(W, H); c.style.cssText = "width:100%;display:block;border-radius:6px"; renderCombo(c, sc, t); grid.append(c); }
    return;
  }
  const sheet = q.get("sheet");
  if (sheet) {
    const times = (q.get("times") ?? "0.3,0.6,0.9,1.3").split(",").map(Number);
    const ids = sheet === "1" || sheet === "all" ? LAB_IDS : sheet.split(",");
    root.innerHTML = `<div id="grid" style="display:grid;grid-template-columns:repeat(${q.get("cols") ?? times.length},minmax(0,1fr));gap:4px"></div>`;
    const grid = root.querySelector("#grid") as HTMLElement;
    for (const id of ids) for (const t of (q.get("peak") ? [PEAK[id] ?? 0.9] : times)) {
      const cell = document.createElement("div"); cell.style.cssText = "position:relative";
      const c = mk(W, H); c.style.cssText = "width:100%;display:block;border-radius:6px";
      renderAt(c, sc, id, t);
      const lab = document.createElement("div"); lab.textContent = `${id} · ${t.toFixed(2)}s`; lab.style.cssText = "position:absolute;left:6px;top:4px;font-size:11px;background:#000a;padding:1px 5px;border-radius:4px";
      cell.append(c, lab); grid.append(cell);
    }
    return;
  }
  const id0 = q.get("fx") ?? (LAB_IDS[0] as string);
  const frozen = q.get("t");
  root.innerHTML = `<div id="bar" style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px"></div><canvas id="cv" width="${W * 2}" height="${H * 2}" style="width:${W}px;height:${H}px;border-radius:8px"></canvas>
    <div id="gen" style="margin-top:8px;display:flex;flex-wrap:wrap;gap:4px"></div>`;
  const bar = root.querySelector("#bar") as HTMLElement, cv = root.querySelector("#cv") as HTMLCanvasElement, gen = root.querySelector("#gen") as HTMLElement;
  let cur = id0, start = performance.now();
  for (const id of LAB_IDS) { const b = document.createElement("button"); b.textContent = id.replace(/^s_|_a$/g, ""); b.onclick = () => { cur = id; start = performance.now(); location.hash = id; }; bar.append(b); }
  for (const f of ["tian", "fan", "xuan", "you", "yao"] as Faction[]) for (const kind of ["slash", "bolt", "hit", "crit", "heal", "shield", "stun", "dot", "death"]) {
    const b = document.createElement("button"); b.textContent = `${f}:${kind}`; b.onclick = () => genPlay(f, kind); gen.append(b);
  }
  const genV = new Vfx(); const gb = mk(W, H), gf = mk(W, H); genV.attach(gb.getContext("2d") as CanvasRenderingContext2D, gf.getContext("2d") as CanvasRenderingContext2D, W, H, 1); genV.seed(3);
  function genPlay(f: Faction, kind: string): void {
    const a = ally[0] as Pt, b = foe[0] as Pt;
    if (kind === "slash") basicSlash(genV, b, f, 1, false); else if (kind === "bolt") basicBolt(genV, a, b, f, 0.35, () => hitFx(genV, b, f, false, 1));
    else if (kind === "hit") hitFx(genV, b, f, false, 1); else if (kind === "crit") hitFx(genV, b, f, true, 1); else if (kind === "heal") healFx(genV, a);
    else if (kind === "shield") shieldFx(genV, a); else if (kind === "stun") stunFx(genV, b); else if (kind === "dot") dotFx(genV, b, f); else deathFx(genV, b, f, false);
  }
  let run = build(cur), lastId = cur, last = performance.now();
  const g = cv.getContext("2d") as CanvasRenderingContext2D;
  const bk = mk(W, H), fr = mk(W, H);
  const frame = (): void => {
    const now = performance.now();
    if (frozen != null && !q.get("gen")) { renderAt(mk(W, H), sc, cur, 0); }
    if (cur !== lastId || (now - start) / 1000 > run.dur + 0.8) { run = build(cur); lastId = cur; start = now; }
    run.v.attach(bk.getContext("2d") as CanvasRenderingContext2D, fr.getContext("2d") as CanvasRenderingContext2D, W, H, 1);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    run.v.update(dt); genV.update(dt); run.v.draw();
    drawScene(cv, sc, bk, fr);
    const gg = cv.getContext("2d") as CanvasRenderingContext2D; gg.globalCompositeOperation = "source-over";
    genV.attach(gb.getContext("2d") as CanvasRenderingContext2D, gf.getContext("2d") as CanvasRenderingContext2D, W, H, 1); genV.draw();
    gg.save(); gg.scale(cv.width / W, cv.height / H); gg.drawImage(gb, 0, 0); gg.drawImage(gf, 0, 0); gg.restore();
    requestAnimationFrame(frame);
  };
  if (frozen != null) { renderAt(cv, sc, cur, Number(frozen)); void g; return; }
  requestAnimationFrame(frame);
}
