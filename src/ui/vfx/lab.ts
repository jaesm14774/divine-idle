// 3D & 2.5D FX Lab: open /?fxlab to showcase the new 2.5D chibi divine art + Three.js 3D WebGL VFX live!
import { Vfx, type Pt } from "./engine";
import { RECIPES, type FxCtx } from "./recipes";
import { ALL_RECIPES } from "./recipes-x";
import { Vfx3D } from "./vfx3d";
import { RECIPES_3D, basicBolt3D, basicSlash3D, castCircle3D, deathFx3D, healFx3D, hitFx3D, shieldFx3D, ultFx3D, type Fx3DCtx } from "./recipes3d";
import { LiveSpriteStage, type PoseState } from "./live-sprite";
import type { Faction } from "../../core/types";
import { art } from "../art";

const W = 960, H = 540;
const ALLY_POS: Pt[] = [
  { x: 325, y: 405 },
  { x: 225, y: 360 },
  { x: 235, y: 465 },
  { x: 118, y: 385 },
  { x: 128, y: 472 },
];
const FOE_POS: Pt[] = [
  { x: 635, y: 405 },
  { x: 735, y: 360 },
  { x: 725, y: 465 },
  { x: 842, y: 385 },
  { x: 832, y: 472 },
];
const HEROES = ["h_yujian", "h_yaochi", "h_yunjie", "h_puti", "h_yecha"];
const FOES = ["e_shanxiao", "e_huyao", "e_shanxiao", "e_huyao", "e_shanxiao"];

const SPECTACLE_LABELS: Record<string, { label: string; who: "foes" | "foe0" | "mates"; caster: number; fac: Faction; domain?: string }> = {
  s_wukong_a: { label: "🐒 孫悟空・巨化金箍棒", who: "foes", caster: 0, fac: "fan" },
  s_guanyu_a: { label: "🐉 關羽・青龍偃月", who: "foe0", caster: 0, fac: "tian" },
  s_nezha_a: { label: "🔥 哪吒・混天綾乾坤圈", who: "foes", caster: 4, fac: "tian" },
  s_guanyin_a: { label: "✋ 觀音・萬丈佛光巨掌", who: "foes", caster: 1, fac: "fan", domain: "pureland" },
  s_mazu_a: { label: "🌊 媽祖・3D 碧海驚濤", who: "foes", caster: 2, fac: "tian", domain: "eastsea" },
  s_yanluo_a: { label: "🕳 閻羅王・幽冥黑洞", who: "foes", caster: 4, fac: "you", domain: "underworld" },
  s_tongtian_a: { label: "⚔ 通天教主・誅仙四劍牢", who: "foes", caster: 0, fac: "xuan", domain: "zhuxian" },
  s_zeus_a: { label: "⚡ 宙斯・奧林匹斯雷矛", who: "foes", caster: 0, fac: "tian", domain: "olympus" },
  s_thor_a: { label: "🔨 索爾・雷神之鎚迴旋", who: "foes", caster: 2, fac: "yao" },
  s_odin_a: { label: "🌳 奧丁・世界樹昆古尼爾", who: "foes", caster: 0, fac: "xuan", domain: "asgard" },
  s_amaterasu_a: { label: "☀ 天照大神・高天原烈日", who: "foes", caster: 1, fac: "tian", domain: "takamagahara" },
  s_susanoo_a: { label: "🌪 須佐之男・八岐嵐斬", who: "foe0", caster: 4, fac: "xuan" },
  s_anubis_a: { label: "⚖ 阿努比斯・黃金審判天秤", who: "foe0", caster: 4, fac: "you" },
  s_wuchang_a: { label: "⛓ 黑白無常・鎖魂鐵鏈", who: "foe0", caster: 4, fac: "you" },
  s_athena_a: { label: "🛡 雅典娜・埃癸斯聖盾槍", who: "foes", caster: 1, fac: "fan" },
  s_laojun_a: { label: "☯ 太上老君・立體陰陽太極", who: "foes", caster: 2, fac: "xuan" },
  s_daji_a: { label: "🦊 妲己・九尾幻焰", who: "foes", caster: 1, fac: "yao" },
  s_niumowang_a: { label: "🐂 牛魔王・蠻牛裂地", who: "foes", caster: 3, fac: "yao" },
};

const LABELS: Record<string, { label: string; who: "foes" | "foe0" | "mates" | "mate1" | "self"; caster: number; fac: Faction }> = {
  s_yujian_a: { label: "⚔ 萬劍歸宗", who: "foes", caster: 0, fac: "xuan" },
  s_yaochi_a: { label: "🔥 百鳥朝鳳", who: "mates", caster: 1, fac: "tian" },
  s_yunjie_a: { label: "🏮 引路燈明", who: "mates", caster: 2, fac: "tian" },
  s_puti_a: { label: "🍃 果擲連珠", who: "foe0", caster: 3, fac: "fan" },
  s_yecha_a: { label: "🌙 月影連爪", who: "foe0", caster: 4, fac: "you" },
  s_chiyan_a: { label: "🔨 焚天怒鎚", who: "foes", caster: 0, fac: "tian" },
  s_leiding_a: { label: "⚡ 九霄鼓雷", who: "foe0", caster: 2, fac: "tian" },
  s_fenyu_a: { label: "🔮 焚獄紫焰", who: "foes", caster: 4, fac: "you" },
  s_duee_a: { label: "🪷 甘露淨瓶", who: "mate1", caster: 1, fac: "fan" },
  s_fumo_a: { label: "🔔 金剛不壞", who: "self", caster: 2, fac: "fan" },
  s_banruo_a: { label: "🥢 當頭棒喝", who: "foe0", caster: 3, fac: "fan" },
  s_fulu_a: { label: "📜 定身符陣", who: "foes", caster: 0, fac: "xuan" },
  s_danlu_a: { label: "⚗ 九轉金丹", who: "mates", caster: 3, fac: "xuan" },
  s_lingui_a: { label: "⛰ 背山", who: "self", caster: 2, fac: "xuan" },
  s_panguan_a: { label: "🖌 硃筆勾魂", who: "foe0", caster: 4, fac: "you" },
  s_yinhun_a: { label: "👻 引魂燈火", who: "mate1", caster: 1, fac: "you" },
};

export const LAB_IDS = Object.keys(RECIPES);

export async function runLab(): Promise<void> {
  const q = new URLSearchParams(location.search);
  document.title = "諸天小神放置錄・特效展示室";
  document.body.style.cssText = "margin:0;background:#0b0a14;color:#f5f0e6;font:13px 'Noto Sans TC',system-ui,sans-serif;overflow:auto";
  const root = document.getElementById("app") as HTMLElement;
  root.style.cssText = "max-width:1040px;margin:0 auto;padding:14px;height:auto;display:block;overflow:visible";

  const bgId = q.get("bg") ?? "c1";
  root.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap">
      <div>
        <strong style="font-size:17px;color:#ffd97d;letter-spacing:1px">諸天小神放置錄 — 2.5D Q版畫風 × Three.js 3D 特效實機展示</strong>
        <span style="margin-left:10px;color:#b8b0a4;font-size:12px">點選下方按鈕立即施放 3D 招牌技能與全屏神通大招</span>
      </div>
      <a href="./" style="color:#ffd97d;text-decoration:none;border:1px solid #ffd97d66;padding:4px 12px;border-radius:14px;font-size:12px">← 返回正式遊戲</a>
    </div>
    <div id="stage3d" style="position:relative;width:100%;aspect-ratio:16/9;border-radius:14px;overflow:hidden;border:1px solid rgba(255,217,125,0.35);box-shadow:0 14px 40px rgba(0,0,0,0.65);background:#12101e">
      <img src="${art("bg", bgId)}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">
      <div id="labdom" class="domain-veil" style="z-index:1"></div>
      <canvas id="lablive" style="position:absolute;inset:0;width:100%;height:100%;z-index:2;pointer-events:none"></canvas>
      <div id="labunits" style="position:absolute;inset:0;z-index:3"></div>
      <canvas id="lab2d" style="position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none"></canvas>
      <canvas id="lab3d" style="position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;mix-blend-mode:screen"></canvas>
      <div id="labflash" style="position:absolute;inset:0;z-index:5;pointer-events:none;opacity:0"></div>
      <div id="labbanner" style="position:absolute;left:16px;top:14px;z-index:6;background:rgba(10,10,20,0.72);backdrop-filter:blur(6px);border:1px solid rgba(255,217,125,0.4);padding:5px 14px;border-radius:18px;font-weight:700;color:#ffe6a0"></div>
    </div>
    <div style="margin-top:12px;font-size:12px;color:#b8b0a4;margin-bottom:6px">🎭 角色即時活體姿勢與痛臉測試（雲階執燈使・菩提小沙彌具 4 姿勢＋痛臉貼圖，全體具 2.5D Live2D 骨骼動態）：</div>
    <div id="barpose" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px"></div>
    <div style="font-size:12px;color:#ffd97d;margin-bottom:6px;font-weight:700">🌟 全新 18 大跨文化諸神 3D 物理奇觀（零陣紋換色！點擊即時欣賞）：</div>
    <div id="barspec" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px"></div>
    <div style="font-size:12px;color:#b8b0a4;margin-bottom:6px">既有 16 英雄 3D 專屬技能：</div>
    <div id="bar3d" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px"></div>
    <div style="font-size:12px;color:#b8b0a4;margin-bottom:6px">4 陣營全屏 3D 神通大招 & 3D 基礎特效：</div>
    <div id="barult" style="display:flex;flex-wrap:wrap;gap:6px"></div>
  `;

  const stage = root.querySelector("#stage3d") as HTMLElement;
  const unitsEl = root.querySelector("#labunits") as HTMLElement;
  const cv2d = root.querySelector("#lab2d") as HTMLCanvasElement;
  const cv3d = root.querySelector("#lab3d") as HTMLCanvasElement;
  const cvlive = root.querySelector("#lablive") as HTMLCanvasElement;
  const flashEl = root.querySelector("#labflash") as HTMLElement;
  const bannerEl = root.querySelector("#labbanner") as HTMLElement;
  const barpose = root.querySelector("#barpose") as HTMLElement;
  const barspec = root.querySelector("#barspec") as HTMLElement;
  const bar3d = root.querySelector("#bar3d") as HTMLElement;
  const barult = root.querySelector("#barult") as HTMLElement;
  const labdom = root.querySelector("#labdom") as HTMLElement;

  const live = new LiveSpriteStage();
  const unitDom: Array<{ uid: number; img: HTMLImageElement }> = [];
  const placeUnit = (uid: number, cat: string, id: string, pt: Pt, flip: boolean, name: string) => {
    const d = document.createElement("div");
    d.style.cssText = `position:absolute;left:${(pt.x / W) * 100}%;top:${(pt.y / H) * 100}%;width:14.5%;transform:translate(-50%,-72%);z-index:${Math.round(pt.y)};text-align:center`;
    d.innerHTML = `
      <div style="position:relative">
        <div style="position:absolute;left:18%;right:18%;bottom:-4px;height:18px;border-radius:50%;background:radial-gradient(ellipse,rgba(12,10,24,0.62),transparent 72%);mix-blend-mode:multiply"></div>
        <img src="${art(cat, id)}" alt="${name}" style="width:100%;aspect-ratio:1/1;object-fit:contain;${flip ? "transform:scaleX(-1);" : ""}position:relative;z-index:2">
      </div>
      <span style="display:inline-block;margin-top:2px;font-size:11px;font-weight:700;color:#fff7e6;text-shadow:0 1px 4px #000,0 0 8px #000">${name}</span>
    `;
    unitsEl.appendChild(d);
    const img = d.querySelector("img") as HTMLImageElement;
    unitDom.push({ uid, img });
    return { uid, cat, id, flip };
  };
  const HNAMES = ["九霄御劍真人", "瑤羽鳳儀仙", "雲階執燈使", "菩提小沙彌", "血月夜叉"];
  const FNAMES = ["山魈", "九尾狐妖", "山魈", "九尾狐妖", "山魈"];
  const regs: Array<{ uid: number; cat: string; id: string; flip: boolean }> = [];
  HEROES.forEach((id, i) => regs.push(placeUnit(i + 1, "heroes", id, ALLY_POS[i]!, false, HNAMES[i]!)));
  FOES.forEach((id, i) => regs.push(placeUnit(100 + i, "enemies", id, FOE_POS[i]!, true, FNAMES[i]!)));

  const v3 = new Vfx3D();
  const v2 = new Vfx();
  v2.seed(7);

  const syncSize = () => {
    const r = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(8, Math.round(r.width * dpr));
    const ph = Math.max(8, Math.round(r.height * dpr));
    cv2d.width = pw; cv2d.height = ph;
    v2.attach(cv2d.getContext("2d")!, cv2d.getContext("2d")!, W, H, pw / W);
    v3.attach(cv3d, W, H, pw, ph, dpr);
    live.attach(cvlive, Math.max(8, r.width), Math.max(8, r.height), dpr);
    if (live.ready) {
      for (const rg of regs) {
        live.ensureUnit({ uid: rg.uid, defId: rg.id, cat: rg.cat, flipX: rg.flip, auraHex: "#ffd97d", isSSR: rg.uid <= 2, isBoss: false });
      }
      for (const u of unitDom) u.img.style.opacity = "0";
    }
  };
  syncSize();
  window.addEventListener("resize", syncSize);

  const poses: Array<[string, PoseState, number, boolean]> = [
    ["😊 待機呼吸", "idle", 2.0, false],
    ["⚔ 攻擊吶喊姿勢", "attack", 1.1, false],
    ["✨ 施法絕招姿勢", "cast", 1.4, false],
    ["😖 挨打痛臉 (>_<)", "hurt", 1.5, true],
    ["💫 眩暈搖頭", "stun", 2.0, false],
    ["🎉 勝利歡呼跳躍", "victory", 2.0, false],
  ];
  for (const [label, st, dur, strong] of poses) {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:6px 12px;border-radius:10px;border:1px solid rgba(255,130,160,0.55);background:linear-gradient(180deg,#3d2038,#221224);color:#ffe4ee;cursor:pointer;font-weight:700";
    b.onclick = () => {
      autoLoop = false;
      bannerEl.textContent = `全場姿勢切換：${label}`;
      for (const rg of regs) live.trigger(rg.uid, st, dur, strong);
      if (st === "hurt") {
        shake(7, 220);
        ALLY_POS.forEach((p) => hitFx3D(v3, p, "you", true));
      }
    };
    barpose.appendChild(b);
  }

  const shake = (px: number, ms: number) => {
    const kf: Keyframe[] = [];
    for (let i = 0; i < 7; i++) kf.push({ transform: `translate(${(Math.random() - 0.5) * px * 1.8}px,${(Math.random() - 0.5) * px * 1.8}px)` });
    kf.push({ transform: "translate(0,0)" });
    stage.animate(kf, { duration: ms });
  };
  const flash = (a: number, color = "#ffffff") => {
    flashEl.style.background = color;
    flashEl.animate([{ opacity: a }, { opacity: 0 }], { duration: 220 });
  };

  let autoLoop = q.get("loop") !== "0";
  /** ?fx2d=1 plays the 2D recipe even where WebGL works: what a device without WebGL shows */
  const force2d = q.get("fx2d") === "1";
  let curSkill = q.get("fx") ?? "s_wukong_a";
  let nextAt = 0;

  const fireSkill = (id: string) => {
    curSkill = id;
    const smeta = SPECTACLE_LABELS[id];
    const meta = smeta ?? LABELS[id] ?? { label: id, who: "foes" as const, caster: 0, fac: "tian" as Faction };
    bannerEl.textContent = meta.label;
    if (smeta?.domain) {
      v3.setDomain(smeta.domain, 8);
      labdom.className = `domain-veil on dom-${smeta.domain}`;
    } else {
      v3.setDomain(null, 0);
      labdom.className = "domain-veil";
    }
    const from = ALLY_POS[meta.caster]!;
    const tgts = meta.who === "foes" ? FOE_POS : meta.who === "foe0" ? [FOE_POS[0]!] : meta.who === "mates" ? ALLY_POS : meta.who === "mate1" ? [ALLY_POS[1]!] : [from];
    const r3 = RECIPES_3D[id];
    if (r3 && v3.ready && !force2d) {
      live.trigger(meta.caster + 1, "cast", 1.25);
      castCircle3D(v3, from, meta.fac);
      const ctx: Fx3DCtx = {
        v3, from, tgts, foes: FOE_POS, mates: ALLY_POS, faction: meta.fac, dir: 1, W, H,
        land: (i) => {
          if (meta.who === "foes" || meta.who === "foe0") live.trigger(100 + i, "hurt", 0.65, true);
        },
        shake, flash, freeze: () => {},
      };
      const dur = r3(ctx);
      nextAt = performance.now() + (dur + 0.9) * 1000;
    } else if (ALL_RECIPES[id]) {
      const ctx: FxCtx = { v: v2, from, tgts, foes: FOE_POS, mates: ALLY_POS, faction: meta.fac, dir: 1, W, H, land: () => {} };
      const dur = ALL_RECIPES[id]!(ctx);
      nextAt = performance.now() + (dur + 0.9) * 1000;
    }
  };

  for (const [id, meta] of Object.entries(SPECTACLE_LABELS)) {
    const b = document.createElement("button");
    b.textContent = meta.label;
    b.style.cssText = "padding:6px 12px;border-radius:10px;border:1px solid rgba(255,212,96,0.68);background:linear-gradient(180deg,#4a2c16,#26160c);color:#fff0be;cursor:pointer;font-weight:800";
    b.onclick = () => { autoLoop = false; fireSkill(id); };
    barspec.appendChild(b);
  }

  for (const [id, meta] of Object.entries(LABELS)) {
    const b = document.createElement("button");
    b.textContent = meta.label;
    b.style.cssText = "padding:6px 12px;border-radius:10px;border:1px solid rgba(255,217,125,0.45);background:linear-gradient(180deg,#2c2544,#1b172c);color:#fff2d0;cursor:pointer;font-weight:700";
    b.onclick = () => { autoLoop = false; fireSkill(id); };
    bar3d.appendChild(b);
  }

  const ults: Array<[string, Faction]> = [
    ["⚡ 神通・九霄雷罰 (天)", "tian"],
    ["🪷 神通・萬佛朝宗 (佛)", "fan"],
    ["⚔ 神通・星河劍陣 (道)", "xuan"],
    ["🔮 神通・九幽業火 (幽)", "you"],
  ];
  for (const [label, fac] of ults) {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:6px 12px;border-radius:10px;border:1px solid rgba(255,190,90,0.65);background:linear-gradient(180deg,#5a3a18,#311e0a);color:#ffe8a8;cursor:pointer;font-weight:700";
    b.onclick = () => {
      autoLoop = false;
      bannerEl.textContent = label;
      flash(0.38, "#ffeab0");
      shake(12, 480);
      ultFx3D(v3, fac, FOE_POS, ALLY_POS, W, H);
    };
    barult.appendChild(b);
  }

  const extras: Array<[string, () => void]> = [
    ["💥 3D 暴擊斬擊", () => { basicSlash3D(v3, FOE_POS[0]!, "xuan", 1, true); hitFx3D(v3, FOE_POS[0]!, "tian", true); shake(8, 220); }],
    ["✨ 3D 靈彈射擊", () => basicBolt3D(v3, ALLY_POS[1]!, FOE_POS[1]!, "tian", 0.35, () => hitFx3D(v3, FOE_POS[1]!, "tian", false))],
    ["🛡 3D 蜂巢護盾", () => ALLY_POS.forEach((p) => shieldFx3D(v3, p))],
    ["💚 3D 仙蓮治癒", () => ALLY_POS.forEach((p) => healFx3D(v3, p))],
    ["💀 Boss 3D 爆散", () => { deathFx3D(v3, FOE_POS[0]!, "you", true); shake(11, 380); }],
    // the first-win seal the arena shows over a boss beaten for the first time (src/ui/arena-view.ts triumph)
    ["🏆 首勝・章節平定", () => {
      const big = !stage.querySelector(".triumph.big");
      stage.querySelectorAll(".triumph").forEach((x) => x.remove());
      const c = document.createElement("div");
      c.className = `triumph${big ? " big" : ""}`;
      c.innerHTML = `<div class="rays"></div><small>${big ? "章節平定" : "首勝"}</small><b>${big ? "幽冥古道・平定" : "擊敗 黑山煞王"}</b><span>${big ? "第 60 關 九幽冥蛟 伏誅，下一章開啟" : "第 10 關 首次通過"}</span>`;
      stage.appendChild(c); void c.offsetWidth; c.classList.add("go");
    }],
  ];
  for (const [label, fn] of extras) {
    const b = document.createElement("button");
    b.textContent = label;
    b.style.cssText = "padding:6px 11px;border-radius:10px;border:1px solid rgba(150,210,255,0.4);background:#1b2236;color:#d8f0ff;cursor:pointer";
    b.onclick = () => { autoLoop = false; bannerEl.textContent = label; fn(); };
    barult.appendChild(b);
  }

  // Trigger initial showcase skill immediately
  fireSkill(curSkill);
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (autoLoop && now >= nextAt) fireSkill(curSkill);
    if (live.ready) {
      const sr = stage.getBoundingClientRect();
      for (const u of unitDom) {
        const r = u.img.getBoundingClientRect();
        live.syncUnitRect(u.uid, r.left - sr.left + r.width * 0.5, r.bottom - sr.top, r.width, r.height, { alive: true, stunned: false });
      }
      live.update(dt);
      live.render();
    }
    v2.update(dt); v2.draw();
    v3.update(dt); v3.render();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
