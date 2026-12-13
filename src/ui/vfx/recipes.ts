// One bespoke effect per hero skill (16), plus faction-styled basic attacks, hits, heals, shields, deaths.
// A recipe schedules visuals on the Vfx timeline and calls c.land(i) at the exact moment target i is struck,
// which is when the battle view shows that target's damage number / heal / HP drop. Presentation only.
import type { Faction } from "../../core/types";
import {
  band, bump, burst, clamp, easeIn, easeIO, easeOut, embers, flare, floorRing, gather, glow, jag, lerp, line, polyline, ramp, seg, shockRing, star4, taper, css, mixc, WHITE,
  type Pt, type Ramp, type Vfx,
} from "./engine";
import { bagua, bell, brush, cauldron, checkStroke, claws, dome, drum, ghost, hammer, lantern, lotus, mountain, phoenix, sword, talisman, vase } from "./shapes";

const TAU = Math.PI * 2;

export const PAL = {
  fire: ramp("#4a0a00", "#c8280a", "#ff8a1c", "#ffd25a", "#fff6d0"),
  gold: ramp("#6b4100", "#d9902a", "#ffd36a", "#fff0b0", "#ffffff"),
  phoenix: ramp("#7a1020", "#e8404e", "#ff9a5a", "#ffe08a", "#ffffff"),
  pink: ramp("#7a2a58", "#e86aa8", "#ffb0d4", "#ffe6f2", "#ffffff"),
  thunder: ramp("#4a3a00", "#e0b020", "#ffe84a", "#fffbc0", "#ffffff"),
  lantern: ramp("#103a6a", "#3a8ae0", "#9ad8ff", "#e0f4ff", "#ffffff"),
  jade: ramp("#0a4a3a", "#1fa078", "#6be0b0", "#c8ffe6", "#ffffff"),
  water: ramp("#0a4a6a", "#2a9ad0", "#7ae0ff", "#d6f6ff", "#ffffff"),
  cyan: ramp("#0a3a5a", "#1f9ad0", "#6fe6ff", "#d0fbff", "#ffffff"),
  talis: ramp("#6a3a00", "#e0a020", "#ffd24a", "#fff0a0", "#ffffff"),
  purple: ramp("#2a0a4a", "#7a2ad0", "#c070ff", "#ecd0ff", "#ffffff"),
  blood: ramp("#3a0006", "#a0101e", "#ff3a4a", "#ff9a9a", "#ffffff"),
  soul: ramp("#0a2a4a", "#2a7ac0", "#8ad0f0", "#d8f4ff", "#ffffff"),
  green: ramp("#0a3a1a", "#2aa040", "#8ae070", "#d8ffb0", "#ffffff"),
  bronze: ramp("#3a2000", "#a86a1a", "#e0a040", "#ffe0a0", "#ffffff"),
  ink: ramp("#3a0004", "#c0101a", "#ff3030", "#ffb0a0", "#ffffff"),
  grey: ramp("#2a2a30", "#6a6a78", "#b0b0c0", "#e6e6f0", "#ffffff"),
  holy: ramp("#7a6a40", "#e0cc80", "#fff0b0", "#fffbe0", "#ffffff"),
};
export const FPAL: Record<Faction, Ramp> = { tian: PAL.gold, fan: PAL.bronze, xuan: PAL.cyan, you: PAL.purple, yao: PAL.grey };

export interface FxCtx {
  v: Vfx;
  from: Pt;
  /** the units this cast lands on, in the order the battle reports them */
  tgts: Pt[];
  foes: Pt[];
  mates: Pt[];
  faction: Faction;
  dir: 1 | -1;
  W: number;
  H: number;
  land: (i: number) => void;
  dash?: (to: Pt, ms: number) => void;
}
export type Recipe = (c: FxCtx) => number;

export const foot = (p: Pt): Pt => ({ x: p.x, y: p.y + 30 });
export const head = (p: Pt): Pt => ({ x: p.x, y: p.y - 34 });
export const avg = (a: Pt[]): Pt => a.length ? { x: a.reduce((s, p) => s + p.x, 0) / a.length, y: a.reduce((s, p) => s + p.y, 0) / a.length } : { x: 0, y: 0 };
export const A = <T,>(a: T[], i: number): T => a[Math.min(i, a.length - 1)] as T;
export const every = (v: Vfx, t0: number, t1: number, step: number, fn: (t: number) => void) => { for (let t = t0; t <= t1 + 1e-6; t += step) v.at(t, () => fn(t)); };

/** point moving a -> b with a lift arc over `dur`, calling step each ~20 ms */
export function travel(v: Vfx, a: Pt, b: Pt, dur: number, arc: number, step: (x: number, y: number, k: number, ang: number) => void, done: () => void, delay = 0): void {
  const n = Math.max(2, Math.ceil(dur / 0.02));
  for (let i = 0; i <= n; i++) {
    const k = i / n, e = k;
    const x = lerp(a.x, b.x, e), y = lerp(a.y, b.y, e) - Math.sin(k * Math.PI) * arc;
    const k2 = Math.min(1, k + 0.03), x2 = lerp(a.x, b.x, k2), y2 = lerp(a.y, b.y, k2) - Math.sin(k2 * Math.PI) * arc;
    v.at(delay + i * (dur / n), () => step(x, y, k, Math.atan2(y2 - y, x2 - x)));
  }
  v.at(delay + dur, done);
}
export const orbitStars = (v: Vfx, p: Pt, dur: number, delay = 0, col: Ramp = PAL.thunder) => {
  v.add(dur, "front", (g, k, s) => {
    const a = Math.min(1, k * 8, (1 - k) * 5);
    for (let i = 0; i < 3; i++) { const an = s * 6 + (i / 3) * TAU; star4(g, p.x + Math.cos(an) * 20, p.y - 40 + Math.sin(an) * 6, 7, col.hot, a, an); glow(g, p.x + Math.cos(an) * 20, p.y - 40 + Math.sin(an) * 6, 10, col.mid, a * 0.6); }
  }, { delay });
};
export const shieldDome = (v: Vfx, p: Pt, col: Ramp, delay: number, dur = 1.1, rx = 38, ry = 50) => {
  v.add(dur, "front", (g, k, s) => dome(g, p.x, p.y + 2, rx * (0.7 + 0.3 * easeOut(seg(k, 0, 0.2))), ry * (0.7 + 0.3 * easeOut(seg(k, 0, 0.2))), col, Math.min(1, k * 7) * (1 - seg(k, 0.65, 1)), s), { delay });
  v.at(delay, () => floorRing(v, p.x, p.y + 30, 8, 52, col, 0.5, 3));
};
/** soft vertical column of light: fades at the top and to both sides, so it never shows a hard rectangle edge */
export const beam = (g: CanvasRenderingContext2D, cx: number, y0: number, y1: number, w: number, col: Ramp, a: number) => {
  if (a <= 0.01) return;
  const v = g.createLinearGradient(0, y0, 0, y1); v.addColorStop(0, css(col.mid, 0)); v.addColorStop(1, css(col.hot, a));
  // nested rects of shrinking width approximate a soft horizontal falloff
  g.save(); g.beginPath(); g.rect(cx - w, y0, w * 2, y1 - y0); g.clip();
  for (let i = 0; i < 6; i++) { const ww = w * (1 - i / 6); g.globalAlpha = 0.28; g.fillStyle = v; g.fillRect(cx - ww, y0, ww * 2, y1 - y0); }
  g.restore();
};
export const healBloom = (v: Vfx, p: Pt, col: Ramp, delay = 0, scale = 1) => {
  v.at(delay, () => {
    flare(v, p.x, p.y, 54 * scale, col, 0.5);
    floorRing(v, p.x, p.y + 30, 6, 48 * scale, col, 0.7, 4);
    for (let i = 0; i < v.n(14); i++) v.emit({ kind: "mote", x: p.x + (v.rng.next() - 0.5) * 44, y: p.y + 24 - v.rng.next() * 8, vy: -30 - v.rng.next() * 46, vx: (v.rng.next() - 0.5) * 10, drag: 0.4, life: 0.8 + v.rng.next() * 0.5, size: 4 + v.rng.next() * 3, col, delay: v.rng.next() * 0.25 });
    for (let i = 0; i < 4; i++) v.emit({ kind: "star", x: p.x + (v.rng.next() - 0.5) * 40, y: p.y - v.rng.next() * 30, vy: -14, life: 0.8, size: 7 + v.rng.next() * 4, col, delay: v.rng.next() * 0.3 });
    v.add(0.8, "front", (g, k) => { beam(g, p.x, p.y - 70, p.y + 30, 20 * (1 - k * 0.5), col, 0.5 * (1 - k)); });
  });
};

/** a jet of soft fire built from hundreds of glow particles (no hard-edged shapes) */
export const fireJet = (v: Vfx, x: number, y: number, dur: number, w: number, h: number, col: Ramp, delay = 0) => {
  every(v, delay, delay + dur, 0.022, (t) => {
    const k = (t - delay) / dur, power = easeOut(Math.min(1, k * 5)) * (1 - seg(k, 0.65, 1));
    for (let i = 0; i < v.n(4); i++) v.emit({ kind: "ember", x: x + (v.rng.next() - 0.5) * w, y: y - v.rng.next() * 8, vx: (v.rng.next() - 0.5) * 30, vy: -h * (1.3 + v.rng.next() * 1.5) * (0.35 + 0.65 * power), ay: -40, drag: 1.1, life: 0.34 + v.rng.next() * 0.3, size: w * (0.15 + v.rng.next() * 0.17) * (0.5 + 0.5 * power), col });
    if (v.rng.next() < 0.35) v.emit({ kind: "smoke", x: x + (v.rng.next() - 0.5) * w * 0.6, y: y - h * 0.5, vy: -50, life: 0.7, size: w * 0.5, col: PAL.grey });
  });
  v.add(dur + 0.3, "front", (g, k) => { const p = bump(Math.min(1, k * 1.3)); glow(g, x, y - h * 0.35, h * 0.7, col.mid, p * 0.6); glow(g, x, y - 6, w * 1.1, col.hot, p * 0.7); }, { delay });
};

// =============================================================== 16 hero skills
// 焚天怒鎚 (赤燄戍天君) — a hammer of true fire forms over the enemy line and slams down
const chiyan: Recipe = (c) => {
  const v = c.v, f = PAL.fire, me = c.from, mid = avg(c.foes);
  gather(v, me.x, me.y, 48, 24, 0.5, f, "ember"); floorRing(v, me.x, foot(me).y, 10, 62, f, 0.6, 5); flare(v, me.x, me.y, 54, f, 0.5);
  const TS = 0.2, SLAM = 0.36, HIT = 0.56, hy0 = mid.y - 180, hy1 = mid.y - 6;
  v.add(1.0, "front", (g, k, s) => {
    const form = seg(s, 0, SLAM), sl = easeIn(seg(s, SLAM, HIT)), out = 1 - seg(s, HIT + 0.05, 0.95);
    const y = lerp(hy0 - 14 * (1 - form), hy1, sl), ang = Math.PI + lerp(0.55, -0.12, sl);
    if (sl > 0 && sl < 1) for (let i = -2; i <= 2; i++) line(g, mid.x + i * 12 + 24, y - 20, mid.x + i * 12 + 24, y - 110 - sl * 70, 3, f.hot, 0.5 * sl);
    hammer(g, mid.x - 24 * (1 - sl), y, ang, lerp(0.55, 1.25, easeOut(form)), f, form * out, 1);
    void k;
  }, { delay: TS });
  v.at(TS + HIT, () => {
    v.hooks.freeze(90); v.hooks.shake(10, 340); v.hooks.flash(0.45, "#ffd890");
    flare(v, mid.x, foot(mid).y - 8, 150, f, 0.5); flare(v, mid.x, mid.y, 90, PAL.gold, 0.35);
    floorRing(v, mid.x, foot(mid).y, 14, 190, f, 0.75, 9); floorRing(v, mid.x, foot(mid).y, 6, 120, PAL.gold, 0.55, 5, 1, 0.06);
    shockRing(v, mid.x, mid.y + 10, 10, 120, f, 0.4, 6);
    burst(v, mid.x, foot(mid).y - 6, 46, { speed: 280, life: 0.8, size: 3, col: f, up: 120 });
    embers(v, mid.x, foot(mid).y, 30, 200, f, 1.3, 90);
    c.foes.forEach((p, i) => fireJet(v, p.x, foot(p).y, 0.8, 42, 120, f, i * 0.04));
    c.tgts.forEach((_, i) => v.at(0.03 * i, () => c.land(i)));
  });
  shieldDome(v, me, PAL.gold, TS + HIT + 0.15, 1.2);
  return 1.7;
};

// 百鳥朝鳳 (瑤羽鳳儀仙) — a phoenix sweeps over the team, small birds fly to each ally
const yaochi: Recipe = (c) => {
  const v = c.v, P = PAL.phoenix, me = c.from, mc = avg(c.mates);
  const minX = Math.min(...c.mates.map((p) => p.x)) + 10, maxX = Math.max(...c.mates.map((p) => p.x)) + 130, topY = Math.max(92, Math.min(...c.mates.map((p) => p.y)) - 50);
  gather(v, me.x, me.y, 44, 18, 0.45, PAL.pink, "mote"); flare(v, me.x, me.y, 50, PAL.pink, 0.5); floorRing(v, me.x, foot(me).y, 8, 56, PAL.pink, 0.6, 4);
  const T0 = 0.2, DUR = 1.9;
  const pos = (s: number): { x: number; y: number; sc: number } => {
    if (s < 0.45) { const k = easeOut(s / 0.45); return { x: lerp(me.x + 10, minX, k), y: lerp(me.y - 20, topY, k), sc: lerp(0.3, 1.5, k) }; }
    const k = seg(s, 0.45, 1.25); return { x: lerp(minX, maxX, easeIO(k)), y: topY + Math.sin(k * Math.PI) * -14 + k * 8, sc: 1.5 + bump(k) * 0.15 };
  };
  v.add(DUR, "front", (g, k, s) => {
    const p = pos(s), a = Math.min(1, s * 5) * (1 - seg(s, 1.35, 1.9));
    const x = s > 1.25 ? lerp(pos(1.25).x, c.W + 60, easeIn(seg(s, 1.25, 1.9))) : p.x, y = s > 1.25 ? lerp(pos(1.25).y, pos(1.25).y - 70, seg(s, 1.25, 1.9)) : p.y;
    phoenix(g, x, y, p.sc, s * 2.3, a, P); void k;
  }, { delay: T0 });
  every(v, T0 + 0.15, T0 + 1.5, 0.045, (t) => { const p = pos(Math.min(1.25, t - T0)); v.emit({ kind: "feather", x: p.x - 18 * p.sc, y: p.y + 8, vx: -20 + (v.rng.next() - 0.5) * 20, vy: 10 + v.rng.next() * 20, ay: 18, life: 1.1, size: 7, col: v.rng.next() < 0.5 ? PAL.pink : P, rot: v.rng.next() * TAU, vr: (v.rng.next() - 0.5) * 3, sway: 8 });
    v.emit({ kind: "ember", x: p.x - 6, y: p.y + 4, vy: 10, life: 0.6, size: 4, col: P }); });
  c.mates.forEach((m, i) => {
    const t0 = T0 + 0.5 + i * 0.07, a = pos(0.55 + i * 0.07), b = head(m), dur = 0.5;
    travel(v, { x: a.x, y: a.y }, b, dur, 36 + i * 6, (x, y, k, ang) => { v.emit({ kind: "mote", x, y, life: 0.35, size: 4, col: P }); void ang; void k; }, () => { healBloom(v, m, P, 0, 0.9); v.hooks.flash(0.08, "#ffd8e8"); }, t0);
    v.add(dur, "front", (g, k, s) => {
      const k2 = k, x = lerp(a.x, b.x, k2), y = lerp(a.y, b.y, k2) - Math.sin(k2 * Math.PI) * (36 + i * 6), fl = Math.sin(s * 34);
      glow(g, x, y, 16, P.mid, 0.8);
      g.globalAlpha = 1; g.strokeStyle = css(P.hot); g.lineWidth = 2.4; g.lineCap = "round"; g.beginPath(); g.moveTo(x - 9, y - 4 * fl - 1); g.quadraticCurveTo(x - 3, y - 7 * fl, x, y); g.quadraticCurveTo(x + 3, y - 7 * fl, x + 9, y - 4 * fl - 1); g.stroke();
    }, { delay: t0 });
    // birds visit every ally, but only the units actually healed (c.tgts) get their numbers
    const gi = c.tgts.findIndex((q) => Math.abs(q.x - m.x) < 2 && Math.abs(q.y - m.y) < 2);
    if (gi >= 0) v.at(t0 + dur, () => c.land(gi));
  });
  return T0 + DUR;
};

// 九霄鼓雷 (霆鼓雷童子) — a drum beats three times above the target, then lightning
const leiding: Recipe = (c) => {
  const v = c.v, f = PAL.thunder, me = c.from, t = A(c.tgts, 0), dp = { x: t.x, y: t.y - 130 };
  gather(v, me.x, me.y, 40, 14, 0.3, f, "mote"); flare(v, me.x, me.y, 40, f, 0.4);
  const beats = [0.28, 0.43, 0.58];
  v.add(1.0, "front", (g, k, s) => {
    const a = Math.min(1, s * 6) * (1 - seg(s, 0.85, 1)); let hit = 0;
    for (const b of beats) hit = Math.max(hit, Math.max(0, 1 - Math.abs(s - b) * 14));
    drum(g, dp.x, dp.y, 40 * (0.6 + 0.4 * easeOut(seg(s, 0, 0.2))), hit, f, a); void k;
  });
  beats.forEach((b, i) => v.at(b, () => { shockRing(v, dp.x, dp.y, 24, 110 + i * 30, f, 0.45, 5); v.hooks.shake(2 + i * 1.5, 120); burst(v, dp.x, dp.y, 8, { speed: 120, life: 0.4, size: 2.4, col: f, gy: 0 }); }));
  v.at(0.72, () => {
    v.hooks.freeze(80); v.hooks.flash(0.5, "#fff6b0"); v.hooks.shake(9, 300);
    const pts = jag(v.rng, dp.x, dp.y + 22, t.x, foot(t).y - 10, 11, 22);
    const forks = [3, 6].map((i) => { const p = pts[i] as Pt; return jag(v.rng, p.x, p.y, p.x + v.rng.range(-70, 70), p.y + v.rng.range(30, 70), 6, 12); });
    v.add(0.32, "front", (g, k) => {
      const fl = k < 0.15 || (k > 0.3 && k < 0.45) ? 1 : 0.55, a = (1 - k) * fl;
      polyline(g, pts, 14, f.mid, a * 0.5); polyline(g, pts, 6, f.hot, a); polyline(g, pts, 2.4, WHITE as never, a);
      for (const fk of forks) { polyline(g, fk, 5, f.mid, a * 0.5); polyline(g, fk, 1.8, f.hot, a); }
      glow(g, dp.x, dp.y + 20, 50, f.mid, a);
    });
    flare(v, t.x, t.y, 120, f, 0.5); floorRing(v, t.x, foot(t).y, 8, 100, f, 0.6, 6); shockRing(v, t.x, t.y, 10, 90, f, 0.35, 5);
    burst(v, t.x, t.y, 36, { speed: 300, life: 0.6, size: 2.8, col: f }); burst(v, t.x, foot(t).y, 14, { speed: 140, life: 0.8, size: 4, col: PAL.gold, a0: Math.PI, a1: TAU });
    c.land(0);
  });
  orbitStars(v, t, 1.2, 0.78, f);
  return 1.9;
};

// 引路燈明 (雲階執燈使) — a lantern's light sweeps out and hex-barriers rise around everyone
const yunjie: Recipe = (c) => {
  const v = c.v, f = PAL.lantern, me = c.from, mc = avg(c.mates);
  v.add(1.8, "front", (g, k, s) => { const a = Math.min(1, s * 5) * (1 - seg(s, 1.4, 1.8)); lantern(g, me.x + 8, me.y - 50 - bump(seg(s, 0, 0.5)) * 12, 1.1 + bump(seg(s, 0.3, 0.7)) * 0.25, f, a, Math.sin(s * 20)); void k; });
  gather(v, me.x + 8, me.y - 50, 40, 14, 0.4, f, "mote");
  v.at(0.4, () => { flare(v, me.x + 8, me.y - 50, 100, f, 0.6); v.hooks.flash(0.12, "#d8f0ff"); floorRing(v, mc.x, foot(mc).y, 14, 230, f, 1.0, 8); shockRing(v, me.x + 8, me.y - 50, 20, 200, f, 0.7, 4); });
  c.mates.forEach((m, i) => {
    const d = 0.5 + i * 0.06;
    v.add(0.7, "front", (g, k) => { beam(g, m.x, m.y - 160, foot(m).y, 26, f, bump(k) * 0.7); }, { delay: d });
    shieldDome(v, m, f, d + 0.1, 1.4); v.at(d + 0.2, () => c.land(i));
    for (let j = 0; j < v.n(6); j++) v.emit({ kind: "mote", x: m.x + (v.rng.next() - 0.5) * 50, y: foot(m).y - v.rng.next() * 10, vy: -40 - v.rng.next() * 40, drag: 0.5, life: 1.0, size: 4, col: f, delay: d + v.rng.next() * 0.3 });
  });
  return 2.0;
};

// 甘露淨瓶 (渡厄慈尊) — a jade vase pours a stream of sweet dew; a lotus blooms under the healed ally
const duee: Recipe = (c) => {
  const v = c.v, f = PAL.water, me = c.from, t = A(c.tgts, 0), vp = { x: t.x - 24, y: t.y - 108 };
  gather(v, me.x, me.y, 40, 14, 0.35, PAL.jade, "mote"); flare(v, me.x, me.y, 44, PAL.jade, 0.4);
  v.add(1.6, "front", (g, k, s) => {
    const a = Math.min(1, s * 5) * (1 - seg(s, 1.2, 1.6)), tilt = easeIO(seg(s, 0.3, 0.7)) * 1.1 - 0.1;
    vase(g, vp.x + (1 - easeOut(seg(s, 0, 0.3))) * -40, vp.y - (1 - easeOut(seg(s, 0, 0.3))) * 20, tilt, 1.8, PAL.jade, a);
    if (s > 0.55 && s < 1.25) {
      const sp = { x: vp.x + 24, y: vp.y + 8 }, fl = easeOut(seg(s, 0.55, 0.7)) * (1 - seg(s, 1.1, 1.25));
      const pts = []; for (let i = 0; i <= 12; i++) { const u = i / 12; pts.push({ x: lerp(sp.x, t.x, u * u * 0.55 + u * 0.1), y: lerp(sp.y, foot(t).y - 4, u * u) }); }
      taper(g, pts, 11 * fl, 5 * fl, css(f.mid, 0.6)); taper(g, pts, 5 * fl, 2 * fl, css(WHITE, 0.85));
    }
    void k;
  });
  every(v, 0.62, 1.2, 0.025, () => { v.emit({ kind: "drop", x: vp.x + 24 + (v.rng.next() - 0.5) * 6, y: vp.y + 10, vx: (t.x - vp.x - 24) * 0.45 + (v.rng.next() - 0.5) * 24, vy: 30, ay: 520, life: 0.45, size: 3, col: f }); });
  v.at(0.95, () => {
    const lo = { x: t.x, y: foot(t).y };
    v.add(1.4, "back", (g, k) => lotus(g, lo.x, lo.y, 72, easeOut(seg(k, 0, 0.35)), PAL.pink, (1 - seg(k, 0.6, 1)) * 0.95));
    floorRing(v, lo.x, lo.y, 8, 86, f, 0.8, 5); healBloom(v, t, f, 0, 1.15);
    for (let i = 0; i < v.n(10); i++) v.emit({ kind: "leaf", x: t.x + (v.rng.next() - 0.5) * 60, y: t.y - 60, vy: 30, ay: 20, life: 1.2, size: 6, col: PAL.jade, rot: v.rng.next() * TAU, vr: 2, sway: 10, delay: v.rng.next() * 0.4 });
    c.land(0);
  });
  shieldDome(v, t, PAL.water, 1.15, 1.2, 34, 44);
  return 1.9;
};

// 金剛不壞 (伏魔金剛羅漢) — a golden temple bell drops over the guardian and rings
const fumo: Recipe = (c) => {
  const v = c.v, f = PAL.gold, me = c.from, ft = foot(me);
  v.add(1.9, "front", (g, k, s) => {
    const drop = easeIn(seg(s, 0.1, 0.36)), a = 1 - seg(s, 1.4, 1.9), ring = Math.max(0, 1 - seg(s, 0.36, 1.0));
    const y = lerp(me.y - 260, ft.y + 4, drop);
    if (drop < 1) for (let i = -1; i <= 1; i++) line(g, me.x + i * 14, y - 60 - 80 * drop, me.x + i * 14, y - 60, 3, f.hot, 0.5);
    if (s > 0.36) glow(g, me.x, ft.y - 40, 70, f.mid, a * (0.3 + 0.2 * Math.sin(s * 28)));
    bell(g, me.x, y, 78, 92, f, a * Math.min(1, s * 8) * (drop < 1 ? 1 : 0.55), ring * Math.sin(s * 50) * 0.5);
    void k;
  });
  gather(v, me.x, me.y, 40, 16, 0.3, f, "mote");
  v.at(0.46, () => {
    v.hooks.freeze(70); v.hooks.shake(6, 300); v.hooks.flash(0.25, "#ffe9a0");
    floorRing(v, me.x, ft.y, 10, 110, f, 0.7, 7); burst(v, me.x, ft.y - 6, 22, { speed: 190, life: 0.6, size: 3, col: f, a0: Math.PI, a1: TAU });
    for (let i = 0; i < 3; i++) shockRing(v, me.x, me.y - 20, 20, 150 + i * 40, f, 0.6, 4, i * 0.2);
    // sound waves reach the enemy line and mark them
    const e = avg(c.foes);
    for (let i = 0; i < 3; i++) v.add(0.7, "front", (g, k) => { const x = lerp(me.x + 30, e.x, easeOut(k)); g.globalAlpha = (1 - k) * 0.8; g.strokeStyle = css(f.hot); g.lineWidth = 3; g.beginPath(); g.ellipse(x, me.y, 8 + k * 10, 34 + k * 30, 0, -1.2, 1.2); g.stroke(); }, { delay: 0.12 * i });
    c.land(0);
  });
  shieldDome(v, me, f, 0.62, 1.4, 40, 54);
  return 2.0;
};

// 當頭棒喝 (般若醒世僧) — a ringed staff falls; the word 「喝」 blasts out as sound rings
const banruo: Recipe = (c) => {
  const v = c.v, f = PAL.gold, me = c.from, t = A(c.tgts, 0), ft = foot(t);
  gather(v, me.x, me.y, 36, 12, 0.3, f, "mote"); flare(v, me.x, me.y, 40, f, 0.35);
  const HIT = 0.5;
  v.add(0.95, "front", (g, k, s) => {
    const form = seg(s, 0, 0.3), sl = easeIn(seg(s, 0.3, HIT)), a = 1 - seg(s, HIT + 0.1, 0.95);
    const y = lerp(t.y - 220, t.y - 22, sl);
    g.save(); g.translate(t.x, y); g.rotate(lerp(0.12, 0, sl)); g.globalAlpha = a * form;
    glow(g, 0, 30, 60, f.mid, a * 0.7);
    g.fillStyle = css(PAL.bronze.at(0.35)); g.fillRect(-5, -10, 10, 150);
    g.fillStyle = css(f.hot); for (const yy of [8, 40]) g.fillRect(-6.5, yy, 13, 5);
    g.strokeStyle = css(f.hot); g.lineWidth = 3.2; g.beginPath(); g.arc(0, -22, 15, 0, TAU); g.stroke();
    g.lineWidth = 2; for (let i = 0; i < 4; i++) { const an = Math.PI * 0.2 + i * (Math.PI * 0.2) + Math.PI * 0.15; g.beginPath(); g.arc(Math.cos(an) * 15, -22 + Math.sin(an) * 15 - 2, 3, 0, TAU); g.stroke(); }
    g.restore();
    if (sl > 0 && sl < 1) for (let i = -1; i <= 1; i++) line(g, t.x + i * 8, y - 100 - sl * 60, t.x + i * 8, y - 40, 2.4, f.hot, 0.5);
    void k;
  });
  v.at(HIT, () => {
    v.hooks.freeze(110); v.hooks.shake(9, 320); v.hooks.flash(0.4, "#fff2c0");
    flare(v, t.x, t.y, 110, f, 0.5);
    for (let i = 0; i < 4; i++) shockRing(v, t.x, t.y, 12, 90 + i * 34, f, 0.55, 5, i * 0.07);
    floorRing(v, t.x, ft.y, 8, 120, f, 0.6, 6);
    for (let i = 0; i < 6; i++) { const pts = jag(v.rng, t.x, ft.y, t.x + Math.cos(i * 1.05) * 80, ft.y + Math.sin(i * 1.05) * 26, 6, 5); v.add(0.8, "back", (g, k) => { polyline(g, pts, 3, f.mid, (1 - k) * 0.9); polyline(g, pts, 1.2, WHITE as never, (1 - k)); }); }
    burst(v, t.x, ft.y - 4, 22, { speed: 190, life: 0.7, size: 3, col: PAL.bronze, a0: Math.PI, a1: TAU });
    burst(v, t.x, t.y, 20, { speed: 240, life: 0.5, size: 2.6, col: f });
    v.add(0.9, "front", (g, k) => { const e = easeOut(seg(k, 0, 0.25)), a = (1 - seg(k, 0.35, 1)); glow(g, t.x, t.y - 40, 70 * e, f.mid, a * 0.7); g.save(); g.translate(t.x, t.y - 44); g.scale(0.6 + e * 0.7, 0.6 + e * 0.7); g.globalAlpha = a; g.globalCompositeOperation = "source-over"; g.fillStyle = css(mixc(f.hot, WHITE, 0.15)); g.strokeStyle = css(PAL.ink.at(0.45)); g.lineWidth = 6; g.lineJoin = "round"; g.font = `900 58px "Noto Serif TC","PMingLiU",serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.strokeText("喝", 0, 0); g.fillText("喝", 0, 0); g.restore(); });
    c.land(0);
  });
  orbitStars(v, t, 1.4, HIT + 0.05, f);
  return 1.6;
};

// 果擲連珠 (菩提小沙彌) — three glowing bodhi fruits in a row
const puti: Recipe = (c) => {
  const v = c.v, f = PAL.green, me = c.from, t = A(c.tgts, 0);
  gather(v, me.x, me.y, 36, 10, 0.25, f, "mote");
  let last = 0;
  for (let i = 0; i < 3; i++) {
    const d = 0.18 + i * 0.16, dur = 0.38, off = (i - 1) * 16, a = { x: me.x + 20, y: me.y - 18 }, b = { x: t.x - 8, y: t.y + off * 0.6 };
    last = d + dur;
    v.add(dur, "front", (g, k, s) => {
      const x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * (46 - i * 8);
      glow(g, x, y, 24, f.mid, 0.9);
      g.globalAlpha = 1; g.fillStyle = css(mixc(f.at(0.75), WHITE, 0.2)); g.beginPath(); g.arc(x, y, 12, 0, TAU); g.fill();
      g.fillStyle = css(WHITE, 0.7); g.beginPath(); g.arc(x - 3.5, y - 3.5, 3.6, 0, TAU); g.fill();
      g.save(); g.translate(x, y - 8); g.rotate(s * 14); g.fillStyle = css(f.at(0.5)); g.beginPath(); g.ellipse(4, 0, 5, 2, 0, 0, TAU); g.ellipse(-4, 0, 5, 2, 0, 0, TAU); g.fill(); g.restore();
    }, { delay: d });
    travel(v, a, b, dur, 46 - i * 8, (x, y) => { v.emit({ kind: "leaf", x, y, vx: -20, vy: 10, life: 0.5, size: 5, col: f, rot: v.rng.next() * TAU, vr: 5, sway: 3 }); v.emit({ kind: "mote", x, y, life: 0.3, size: 3.5, col: f }); }, () => {
      flare(v, b.x, b.y, 62 + i * 14, f, 0.4); shockRing(v, b.x, b.y, 6, 56 + i * 14, f, 0.35, 4);
      burst(v, b.x, b.y, 10 + i * 4, { speed: 160, life: 0.5, size: 2.6, col: f }); for (let j = 0; j < v.n(5); j++) v.emit({ kind: "petal", x: b.x, y: b.y, vx: (v.rng.next() - 0.5) * 140, vy: -50 - v.rng.next() * 40, ay: 120, life: 0.9, size: 6, col: PAL.pink, rot: v.rng.next() * TAU, vr: 4, sway: 6 });
      v.hooks.shake(2 + i * 2, 120); if (i === 2) { v.hooks.freeze(60); floorRing(v, t.x, foot(t).y, 8, 80, f, 0.6, 5); c.land(0); }
    }, d);
  }
  return last + 0.8;
};

// 萬劍歸宗 (九霄御劍真人) — a ring of flying swords rises, then a rain of swords converges on the enemy
const yujian: Recipe = (c) => {
  const v = c.v, f = PAL.cyan, me = c.from, mid = avg(c.foes);
  const N = 9;
  v.add(0.9, "front", (g, k, s) => {
    const up = easeIn(seg(s, 0.45, 0.9)), r = lerp(8, 44, easeOut(seg(s, 0, 0.3)));
    for (let i = 0; i < N; i++) { const an = s * 7 + (i / N) * TAU, x = me.x + Math.cos(an) * r, y = me.y - 56 - up * 300 + Math.sin(an) * r * 0.32;
      sword(g, x, y, -Math.PI / 2 + Math.cos(an) * 0.2, 52, f, 1 - up * 0.2, 8); }
    glow(g, me.x, me.y - 56 - up * 300, 60, f.mid, 0.5 * (1 - up)); void k;
  });
  gather(v, me.x, me.y - 30, 44, 18, 0.35, f, "mote"); floorRing(v, me.x, foot(me).y, 8, 64, f, 0.6, 4);
  const swords = 42, base = 0.7;
  const picks: Array<{ x: number; y: number; d: number; ang: number; tgt: number }> = [];
  for (let i = 0; i < swords; i++) { const ti = i % c.foes.length, p = c.foes[ti] as Pt; picks.push({ x: p.x + v.rng.range(-52, 52), y: foot(p).y - v.rng.range(0, 40), d: base + i * 0.02 + v.rng.range(0, 0.04), ang: v.rng.range(-0.18, 0.18), tgt: ti }); }
  picks.forEach((s0, i) => {
    const dur = 0.2, sy = s0.y - 280;
    v.add(dur + 0.55, "front", (g, k, s) => {
      if (s < dur) { const e = easeIn(s / dur); sword(g, lerp(s0.x - s0.ang * 280, s0.x, e), lerp(sy, s0.y, e), Math.PI / 2 + s0.ang, 84, f, 1, 10); }
      else { const a = 1 - seg(s, dur + 0.2, dur + 0.55); sword(g, s0.x, s0.y, Math.PI / 2 + s0.ang, 84, f, a, 10); glow(g, s0.x, s0.y, 14 * (1 - (s - dur) * 1.5), f.hot, a * 0.8); }
    }, { delay: s0.d });
    v.at(s0.d + dur, () => { burst(v, s0.x, s0.y, 5, { speed: 130, life: 0.35, size: 2.2, col: f, gy: 120 }); floorRing(v, s0.x, s0.y + 4, 3, 24, f, 0.35, 2); if (i % 5 === 0) v.hooks.shake(2, 80); });
  });
  const landT = base + 0.5;
  c.tgts.forEach((_, i) => v.at(landT + i * 0.1, () => c.land(i)));
  const FIN = base + swords * 0.02 + 0.3;
  v.at(FIN, () => {
    v.hooks.freeze(100); v.hooks.shake(11, 380); v.hooks.flash(0.5, "#d8fbff");
    v.add(0.5, "front", (g, k) => { const e = easeIn(seg(k, 0, 0.35)); const y = lerp(mid.y - 300, foot(mid).y, e); sword(g, mid.x, y, Math.PI / 2, 190, f, 1 - seg(k, 0.55, 1), 18); });
    v.at(0.17, () => { flare(v, mid.x, foot(mid).y, 170, f, 0.6); floorRing(v, mid.x, foot(mid).y, 12, 210, f, 0.8, 8); shockRing(v, mid.x, mid.y, 10, 150, f, 0.5, 6); burst(v, mid.x, foot(mid).y - 6, 40, { speed: 300, life: 0.8, size: 3, col: f, up: 100 }); });
  });
  return FIN + 1.0;
};

// 定身符陣 (太虛符籙道君) — a bagua formation locks the floor; talismans slap onto each foe
const fulu: Recipe = (c) => {
  const v = c.v, f = PAL.talis, me = c.from, mid = avg(c.foes);
  gather(v, me.x, me.y, 40, 14, 0.3, f, "mote"); flare(v, me.x, me.y, 40, f, 0.4);
  const R = Math.max(90, Math.max(...c.foes.map((p) => Math.abs(p.x - mid.x))) + 70), cy = foot(mid).y + 4;
  const T = 2.0;
  v.add(T, "back", (g, k, s) => { const a = easeOut(seg(s, 0.15, 0.5)) * (1 - seg(s, 1.5, 2.0)); bagua(g, mid.x, cy, R * (0.6 + 0.4 * easeOut(seg(s, 0.15, 0.55))), s * 0.9, f, a, "far"); });
  v.add(T, "front", (g, k, s) => { const a = easeOut(seg(s, 0.15, 0.5)) * (1 - seg(s, 1.5, 2.0)); bagua(g, mid.x, cy, R * (0.6 + 0.4 * easeOut(seg(s, 0.15, 0.55))), s * 0.9, f, a, "near"); });
  v.at(0.2, () => { v.hooks.flash(0.12, "#ffe9a0"); floorRing(v, mid.x, cy, 20, R * 1.1, f, 0.7, 6); });
  c.foes.forEach((p, i) => {
    const d = 0.45 + i * 0.07, dur = 0.34, a = { x: me.x + 16, y: me.y - 20 }, b = { x: p.x, y: p.y - 4 };
    v.add(dur + 1.1, "front", (g, k, s) => {
      if (s < dur) { const e = easeOut(s / dur); talisman(g, lerp(a.x, b.x, e), lerp(a.y, b.y, e) - Math.sin(e * Math.PI) * 36, s * 22, 1.0, 1, f.mid); }
      else { const t2 = s - dur, al = 1 - seg(t2, 0.7, 1.1); talisman(g, b.x, b.y, Math.sin(t2 * 30) * 0.05, 1.15 - Math.min(0.15, t2 * 2), al, f.mid); glow(g, b.x, b.y, 40 * (1 - Math.min(1, t2 * 2)), WHITE as never, al * 0.7); g.globalAlpha = al * 0.55; g.strokeStyle = css(f.hot); g.lineWidth = 1.6; g.strokeRect(p.x - 22, p.y - 38, 44, 76); }
    }, { delay: d });
    travel(v, a, b, dur, 36, (x, y) => v.emit({ kind: "mote", x, y, life: 0.3, size: 3.5, col: f }), () => {
      flare(v, p.x, p.y, 54, f, 0.4); shockRing(v, p.x, p.y, 8, 50, f, 0.35, 3); burst(v, p.x, p.y, 12, { speed: 170, life: 0.5, size: 2.6, col: f });
      for (let j = 0; j < v.n(4); j++) v.emit({ kind: "glyph", glyph: "定", x: p.x + (v.rng.next() - 0.5) * 30, y: p.y - 10, vy: -34, life: 0.7, size: 14, col: PAL.ink, delay: j * 0.06 });
      v.hooks.shake(3, 120); const gi = c.tgts.findIndex((q) => Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2); if (gi >= 0) c.land(gi);
      orbitStars(v, p, 1.2, 0, f);
    }, d);
  });
  v.at(0.45 + c.foes.length * 0.07 + 0.4, () => v.hooks.freeze(70));
  return T + 0.2;
};

// 九轉金丹 (丹爐煉藥童) — a cauldron brews a golden pill; nine lights fly to heal everyone
const danlu: Recipe = (c) => {
  const v = c.v, f = PAL.gold, me = c.from, ft = foot(me), top = { x: me.x + 4, y: me.y - 90 };
  v.add(1.3, "front", (g, k, s) => { const a = Math.min(1, s * 6) * (1 - seg(s, 1.0, 1.3)); cauldron(g, me.x + 6, ft.y - 6, 1.3, 0.7 + 0.3 * Math.sin(s * 22), PAL.bronze, a); void k; });
  v.add(1.2, "front", (g, k, s) => {
    const a = Math.min(1, s * 4) * (1 - seg(s, 0.8, 1.2)), rise = easeOut(seg(s, 0.1, 0.55)), y = lerp(ft.y - 20, top.y, rise);
    glow(g, me.x + 4, y, 48, f.mid, a); glow(g, me.x + 4, y, 20, WHITE as never, a); star4(g, me.x + 4, y, 32 + Math.sin(s * 18) * 5, f.hot, a * 0.9, s * 2);
    if (s > 0.5) for (let i = 0; i < 9; i++) { const an = s * 9 + (i / 9) * TAU, r = 24 + (s - 0.5) * 20; glow(g, me.x + 4 + Math.cos(an) * r, y + Math.sin(an) * r * 0.5, 13, f.hot, a * 0.9); }
  });
  embers(v, me.x + 6, ft.y - 12, 14, 24, PAL.fire, 1.0, 50);
  v.at(0.7, () => { flare(v, me.x + 4, top.y, 70, f, 0.4); v.hooks.flash(0.1, "#fff0b0"); });
  c.mates.forEach((m, i) => {
    const d = 0.72 + i * 0.07, dur = 0.5, b = head(m);
    v.add(dur, "front", (g, k, s) => { for (let j = 0; j < 4; j++) { const kk = Math.max(0, k - j * 0.05); const x = lerp(top.x, b.x, easeIO(kk)), y = lerp(top.y, b.y, easeIO(kk)) - Math.sin(kk * Math.PI) * 50 + Math.sin(kk * 18 + i) * 6; glow(g, x, y, 14 - j * 2.5, j === 0 ? f.hot : f.mid, (1 - kk * 0.2) * (1 - j * 0.2)); } }, { delay: d });
    v.at(d + dur, () => { healBloom(v, m, f, 0, 1); shieldDome(v, m, PAL.bronze, 0.05, 1.0, 34, 44); c.land(i); });
  });
  return 1.9;
};

// 背山 (崑崙靈龜老祖) — a jade mountain rises from the earth around the guardian
const lingui: Recipe = (c) => {
  const v = c.v, f = PAL.jade, me = c.from, ft = foot(me);
  floorRing(v, me.x, ft.y, 6, 90, f, 0.7, 6); gather(v, me.x, ft.y, 60, 16, 0.4, f, "mote");
  for (let i = 0; i < 7; i++) { const an = (i / 7) * TAU + 0.3, pts = jag(v.rng, me.x, ft.y, me.x + Math.cos(an) * 70, ft.y + Math.sin(an) * 22, 6, 4); v.add(1.0, "back", (g, k) => { polyline(g, pts, 3.2, f.mid, (1 - seg(k, 0.5, 1)) * 0.9); polyline(g, pts, 1.2, WHITE as never, (1 - seg(k, 0.4, 1))); }, { delay: 0.1 }); }
  v.add(2.0, "back", (g, k, s) => { const rise = easeOut(seg(s, 0.15, 0.6)), a = (1 - seg(s, 1.4, 2.0)); mountain(g, me.x, ft.y + 8, 190, 150, rise, f, a * 0.95); glow(g, me.x, ft.y - 60, 110, f.mid, a * 0.35 * rise); });
  v.at(0.35, () => { v.hooks.shake(6, 360); v.hooks.freeze(70); burst(v, me.x, ft.y - 4, 30, { speed: 200, life: 0.9, size: 3.4, col: PAL.grey, a0: Math.PI, a1: TAU, kind: "smoke", gy: 40 }); burst(v, me.x, ft.y - 6, 18, { speed: 160, life: 0.7, size: 2.4, col: f, a0: Math.PI, a1: TAU }); flare(v, me.x, ft.y, 90, f, 0.5); });
  shieldDome(v, me, f, 0.75, 1.3, 42, 58);
  v.at(0.78, () => { for (let i = 0; i < 3; i++) shockRing(v, me.x, me.y, 20, 120 + i * 30, f, 0.55, 4, i * 0.12); c.land(0); });
  return 2.1;
};

// 焚獄紫焰 (焚獄魔皇) — a purple hellfire wave rolls across the ground and erupts under every foe
const fenyu: Recipe = (c) => {
  const v = c.v, f = PAL.purple, me = c.from, mid = avg(c.foes), ft = foot(me);
  const xs = Math.min(...c.foes.map((p) => p.x)), xe = Math.max(...c.foes.map((p) => p.x));
  gather(v, me.x + 12, me.y - 10, 48, 24, 0.5, f, "ember");
  v.add(0.6, "front", (g, k, s) => { const e = easeOut(seg(s, 0, 0.5)), a = 1 - seg(s, 0.5, 0.6); glow(g, me.x + 18, me.y - 6, 14 + 26 * e, f.mid, a); glow(g, me.x + 18, me.y - 6, 9 + 8 * e, WHITE as never, a * 0.9); });
  const T0 = 0.5, SW = 0.7;
  every(v, T0, T0 + SW, 0.02, (t) => {
    const k = (t - T0) / SW, x = lerp(me.x + 24, xe + 60, easeIn(k) * 0.6 + k * 0.4), y = lerp(ft.y, foot(mid).y, k);
    for (let i = 0; i < v.n(4); i++) v.emit({ kind: "ember", x: x + (v.rng.next() - 0.5) * 16, y: y - v.rng.next() * 16, vx: 20, vy: -50 - v.rng.next() * 80, ay: -20, life: 0.6, size: 5 + v.rng.next() * 4, col: f });
    if (v.rng.next() < 0.35) v.emit({ kind: "smoke", x, y: y - 10, vy: -30, life: 0.8, size: 14, col: PAL.purple });
    flare(v, x, y - 10, 36, f, 0.25, "back", 0.8);
  });
  c.foes.forEach((p, i) => {
    const k = (p.x - (me.x + 24)) / Math.max(1, xe + 60 - (me.x + 24)), d = T0 + Math.max(0, Math.min(1, k)) * SW * 0.85;
    fireJet(v, p.x, foot(p).y, 1.0, 48, 150, f, d);
    v.at(d + 0.05, () => {
      flare(v, p.x, foot(p).y - 10, 90, f, 0.5); burst(v, p.x, foot(p).y - 10, 14, { speed: 200, life: 0.7, size: 3, col: f, up: 90 });
      for (let j = 0; j < v.n(2); j++) v.add(1.2, "front", (g, kk, s) => ghost(g, p.x + (j ? 18 : -14), foot(p).y - 30 - kk * 80, 1 - kk * 0.3, f, (1 - kk) * 0.9, s), { delay: j * 0.1 });
      v.hooks.shake(4, 160);
      const gi = c.tgts.findIndex((q) => Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2); if (gi >= 0) c.land(gi);
    });
    v.add(1.6, "back", (g, kk) => { band(g, p.x, foot(p).y + 2, 40 * easeOut(seg(kk, 0, 0.2)) + 6, 13, 6, f.at(0.3), (1 - seg(kk, 0.5, 1)) * 0.8); }, { delay: d });
  });
  v.at(T0 + SW * 0.9, () => { v.hooks.freeze(70); v.hooks.flash(0.3, "#e0b8ff"); });
  return T0 + SW + 1.4;
};

// 硃筆勾魂 (枉死城判官) — a red brush writes a check mark across the target; a soul is pulled out
const panguan: Recipe = (c) => {
  const v = c.v, f = PAL.ink, me = c.from, t = A(c.tgts, 0);
  gather(v, me.x, me.y, 36, 12, 0.3, f, "mote"); flare(v, me.x, me.y, 40, f, 0.35);
  const pts = checkStroke(t.x, t.y, 1.25), W0 = 0.35, WD = 0.42;
  v.add(1.4, "front", (g, k, s) => {
    const prog = easeIO(seg(s, W0, W0 + WD)), n = Math.max(2, Math.floor(prog * pts.length)), a = 1 - seg(s, 0.95, 1.4);
    const grad = g.createLinearGradient(pts[0]!.x, pts[0]!.y, (pts[pts.length - 1] as Pt).x, (pts[pts.length - 1] as Pt).y);
    grad.addColorStop(0, css(f.at(0.35))); grad.addColorStop(0.45, css(f.mid)); grad.addColorStop(1, css(f.hot));
    if (prog > 0) {
      const part = pts.slice(0, n);
      glow(g, part[n - 1]!.x, part[n - 1]!.y, 30, f.mid, a);
      taper(g, part, 14, 5, css(f.at(0.5), 0.35 * a), 1, 9);
      taper(g, part, 10, 3, grad, a, 5); taper(g, part, 3, 1.4, css(WHITE, 0.8 * a), 1, 2);
    }
    if (s < W0 + WD + 0.12) { const tip = prog > 0 ? pts[Math.max(0, n - 1)] as Pt : { x: t.x - 50, y: t.y - 90 }; const e = easeOut(seg(s, 0, 0.3)); brush(g, lerp(me.x + 30, tip.x, e), lerp(me.y - 30, tip.y, e), 1.2, f, 1 - seg(s, W0 + WD, W0 + WD + 0.12)); }
    void k;
  });
  every(v, W0, W0 + WD, 0.03, (tt) => { const k = easeIO((tt - W0) / WD), p = pts[Math.min(pts.length - 1, Math.floor(k * pts.length))] as Pt; v.emit({ kind: "drop", x: p.x, y: p.y, vx: (v.rng.next() - 0.5) * 120, vy: -30 - v.rng.next() * 60, ay: 380, life: 0.5, size: 3, col: f }); });
  v.at(W0 + WD + 0.02, () => {
    v.hooks.freeze(110); v.hooks.shake(8, 300); v.hooks.flash(0.4, "#ffb0a0");
    flare(v, t.x, t.y, 120, f, 0.5); shockRing(v, t.x, t.y, 10, 100, f, 0.45, 6); floorRing(v, t.x, foot(t).y, 8, 90, f, 0.6, 5);
    burst(v, t.x, t.y, 34, { speed: 280, life: 0.6, size: 2.8, col: f });
    for (let i = 0; i < v.n(8); i++) v.emit({ kind: "wisp", x: t.x + (v.rng.next() - 0.5) * 30, y: t.y + (v.rng.next() - 0.5) * 40, vx: (me.x - t.x) * 0.9 + (v.rng.next() - 0.5) * 60, vy: -60 + (v.rng.next() - 0.5) * 60, drag: 0.3, life: 0.9, size: 7, col: PAL.soul, delay: i * 0.05 });
    // defence-down: cracked shield glyph above the target
    v.add(1.2, "front", (g, k, s) => { const a = bump(k) * 0.95; glow(g, t.x, t.y - 62 - k * 10, 22, PAL.ink.mid, a * 0.6); g.save(); g.translate(t.x, t.y - 62 - k * 10); g.globalAlpha = a; g.strokeStyle = css(PAL.ink.hot); g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, -11); g.lineTo(10, -7); g.lineTo(9, 4); g.lineTo(0, 12); g.lineTo(-9, 4); g.lineTo(-10, -7); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(1, -9); g.lineTo(-3, -1); g.lineTo(3, 3); g.lineTo(-1, 10); g.stroke(); g.restore(); void s; });
    c.land(0);
  });
  return W0 + WD + 1.1;
};

// 引魂燈火 (幽泉引魂使) — a ghost lantern sends a stream of soul fire into an ally
const yinhun: Recipe = (c) => {
  const v = c.v, f = PAL.soul, me = c.from, t = A(c.tgts, 0), lp = { x: me.x + 6, y: me.y - 56 };
  v.add(1.8, "front", (g, k, s) => { const a = Math.min(1, s * 5) * (1 - seg(s, 1.4, 1.8)); lantern(g, lp.x, lp.y - bump(seg(s, 0, 0.6)) * 8, 1.4 + bump(seg(s, 0.3, 0.7)) * 0.3, f, a, Math.sin(s * 22)); void k; });
  gather(v, lp.x, lp.y, 40, 14, 0.4, f, "mote");
  every(v, 0.45, 1.05, 0.03, (tt) => {
    const k = (tt - 0.45) / 0.6; for (let j = 0; j < 2; j++) {
      const mid = { x: (lp.x + t.x) / 2 + (j ? 24 : -24), y: Math.min(lp.y, t.y) - 48 };
      v.emit({ kind: "wisp", x: lp.x, y: lp.y, vx: (mid.x - lp.x) * 1.7 + (v.rng.next() - 0.5) * 30, vy: (mid.y - lp.y) * 1.5, ax: (t.x - mid.x) * 4.2, ay: (t.y - mid.y) * 4.2 - 60, drag: 0.2, life: 0.55, size: 9 + k * 3, col: f });
    }
  });
  v.at(1.0, () => {
    flare(v, t.x, t.y, 90, f, 0.5); v.hooks.flash(0.1, "#d8f4ff");
    // soul helix rising around the ally
    for (let i = 0; i < v.n(22); i++) { const an = (i / 22) * TAU * 2, h = i / 22; v.emit({ kind: "mote", x: t.x + Math.cos(an) * 24, y: foot(t).y - h * 90, vy: -50, vx: -Math.sin(an) * 40, drag: 0.8, life: 0.9, size: 4.5, col: f, delay: h * 0.35 }); }
    floorRing(v, t.x, foot(t).y, 6, 64, f, 0.7, 4);
    // speed-up chevrons
    for (let i = 0; i < 3; i++) v.add(0.8, "front", (g, k) => { const y = t.y + 10 - k * 70 - i * 14, a = bump(k) * 0.9; g.globalAlpha = a; g.strokeStyle = css(PAL.lantern.hot); g.lineWidth = 3; g.lineCap = "round"; g.beginPath(); g.moveTo(t.x - 10, y + 6); g.lineTo(t.x, y - 4); g.lineTo(t.x + 10, y + 6); g.stroke(); }, { delay: i * 0.1 });
    for (let i = 0; i < 3; i++) v.emit({ kind: "star", x: t.x + (v.rng.next() - 0.5) * 36, y: t.y - 10 - v.rng.next() * 30, vy: -20, life: 0.8, size: 8, col: f, delay: v.rng.next() * 0.3 });
    c.land(0);
  });
  return 1.9;
};

// 月影連爪 (血月夜叉) — a blood moon rises behind the target; three slashes tear across it
const yecha: Recipe = (c) => {
  const v = c.v, f = PAL.blood, me = c.from, t = A(c.tgts, 0);
  v.add(1.5, "back", (g, k, s) => { const a = easeOut(seg(s, 0, 0.25)) * (1 - seg(s, 1.0, 1.5)); glow(g, t.x, t.y - 6, 96 + Math.sin(s * 8) * 4, f.mid, a * 0.9); g.globalCompositeOperation = "source-over"; g.globalAlpha = a * 0.92; g.fillStyle = css(f.at(0.55)); g.beginPath(); g.arc(t.x, t.y - 6, 50, 0, TAU); g.fill(); g.fillStyle = css(f.at(0.2), a * 0.5); g.beginPath(); g.arc(t.x + 14, t.y - 14, 38, 0, TAU); g.fill(); });
  c.dash?.(t, 260);
  gather(v, me.x, me.y, 36, 12, 0.25, f, "mote");
  const slashes = [{ t: 0.36, ang: -0.9, o: -10 }, { t: 0.5, ang: -0.55, o: 6 }, { t: 0.64, ang: -1.2, o: 0 }];
  slashes.forEach((s0, i) => {
    v.add(0.45, "front", (g, k) => { const a = 1 - seg(k, 0.4, 1); claws(g, t.x + s0.o, t.y, s0.ang, 96 + i * 10, easeOut(seg(k, 0, 0.35)), f, a); }, { delay: s0.t });
    v.at(s0.t + 0.06, () => { v.hooks.shake(4 + i * 2, 110); flare(v, t.x, t.y, 70, f, 0.3); burst(v, t.x, t.y, 12, { speed: 240, life: 0.5, size: 2.6, col: f }); for (let j = 0; j < v.n(5); j++) v.emit({ kind: "drop", x: t.x, y: t.y, vx: (v.rng.next() - 0.3) * 160, vy: -60 - v.rng.next() * 60, ay: 420, life: 0.7, size: 3.2, col: PAL.blood }); if (i === 2) { v.hooks.freeze(100); v.hooks.flash(0.35, "#ffb0b0"); c.land(0); } });
  });
  v.at(0.7, () => { for (let i = 0; i < v.n(10); i++) v.emit({ kind: "smoke", x: t.x + (v.rng.next() - 0.5) * 40, y: t.y + (v.rng.next() - 0.5) * 30, vy: -20, life: 1.0, size: 16, col: PAL.blood, delay: v.rng.next() * 0.2 }); });
  return 1.6;
};

export const RECIPES: Record<string, Recipe> = {
  s_chiyan_a: chiyan, s_yaochi_a: yaochi, s_leiding_a: leiding, s_yunjie_a: yunjie,
  s_duee_a: duee, s_fumo_a: fumo, s_banruo_a: banruo, s_puti_a: puti,
  s_yujian_a: yujian, s_fulu_a: fulu, s_danlu_a: danlu, s_lingui_a: lingui,
  s_fenyu_a: fenyu, s_panguan_a: panguan, s_yinhun_a: yinhun, s_yecha_a: yecha,
};

// =============================================================== generic (basic attacks, hits, statuses)
/** melee slash at the target, styled by the attacker's faction */
export function basicSlash(v: Vfx, p: Pt, faction: Faction, dir: 1 | -1, crit: boolean): void {
  const f = FPAL[faction], r = crit ? 1.35 : 1;
  const ang = dir === 1 ? -0.8 : Math.PI + 0.8;
  if (faction === "tian" || faction === "yao") {
    v.add(0.28, "front", (g, k) => { const e = easeOut(seg(k, 0, 0.5)); const pts = []; for (let i = 0; i <= 12 * e; i++) { const u = i / 12; const a = ang - 1.1 + u * 2.2; pts.push({ x: p.x + Math.cos(a) * 44 * r - dir * 8, y: p.y + Math.sin(a) * 44 * r }); } taper(g, pts, 1.5, 1.5, css(f.mid), (1 - k) * 0.8, 8 * r); taper(g, pts, 1, 1, css(f.hot), (1 - k) * 0.9, 3); });
  } else if (faction === "fan") {
    shockRing(v, p.x, p.y, 8, 38 * r, f, 0.3, 4);
    for (let i = 0; i < v.n(4); i++) v.emit({ kind: "petal", x: p.x, y: p.y, vx: (v.rng.next() - 0.5) * 120, vy: -40 - v.rng.next() * 40, ay: 100, life: 0.7, size: 6, col: PAL.pink, rot: v.rng.next() * TAU, vr: 5, sway: 5 });
  } else if (faction === "xuan") {
    for (const s of [0, 1]) v.add(0.26, "front", (g, k) => { const e = easeOut(seg(k, 0, 0.45)); const a0 = ang + (s ? 0.9 : -0.2); const pts = []; for (let i = 0; i <= 10 * e; i++) { const u = i / 10; pts.push({ x: p.x - Math.cos(a0) * 46 + Math.cos(a0) * 92 * u, y: p.y - Math.sin(a0) * 46 + Math.sin(a0) * 92 * u }); } taper(g, pts, 1, 1, css(f.hot), 1 - k, 4.5); glow(g, p.x, p.y, 28, f.mid, (1 - k) * 0.6); }, { delay: s * 0.05 });
  } else {
    for (let i = -1; i <= 1; i++) v.add(0.3, "front", (g, k) => { const e = easeOut(seg(k, 0, 0.4)); const pts = []; for (let j = 0; j <= 9 * e; j++) { const u = j / 9; pts.push({ x: p.x + (u - 0.5) * 60 * dir + i * 9 - dir * 6, y: p.y + (u - 0.5) * 60 + i * 9 * 0.4 - 30 }); } taper(g, pts, 1, 1, css(f.hot), 1 - k, 4); glow(g, p.x, p.y, 26, f.mid, (1 - k) * 0.5); }, { delay: (i + 1) * 0.03 });
  }
}
/** projectile for ranged basic attacks */
export function basicBolt(v: Vfx, a: Pt, b: Pt, faction: Faction, dur: number, done: () => void): void {
  const f = FPAL[faction];
  v.add(dur, "front", (g, k) => { const x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * 22; glow(g, x, y, 17, f.mid, 0.9); glow(g, x, y, 7, WHITE as never, 0.85); if (faction === "xuan") star4(g, x, y, 14, f.hot, 0.9, k * 12); });
  travel(v, a, b, dur, 22, (x, y) => { v.emit({ kind: faction === "you" ? "wisp" : "mote", x, y, life: 0.35, size: faction === "you" ? 5 : 4, col: f }); if (faction === "tian") v.emit({ kind: "star", x, y, life: 0.4, size: 6, col: f }); }, done);
}
/** impact sparks for any hit; faction styles the flavour */
export function hitFx(v: Vfx, p: Pt, faction: Faction, crit: boolean, dir: 1 | -1): void {
  const f = FPAL[faction];
  flare(v, p.x, p.y, crit ? 46 : 24, f, crit ? 0.32 : 0.2, "front", 0.55);
  burst(v, p.x, p.y, crit ? 14 : 7, { speed: crit ? 230 : 140, life: 0.42, size: crit ? 2.8 : 2, col: f, a0: dir === 1 ? -1.4 : Math.PI - 1.4, a1: dir === 1 ? 1.4 : Math.PI + 1.4 });
  if (crit) burst(v, p.x, p.y, 7, { kind: "shard", speed: 190, life: 0.62, size: 3.6, col: f, gy: 520, drag: 0.9, up: 90, floorY: p.y + 38 });
  shockRing(v, p.x, p.y, 4, crit ? 44 : 24, f, 0.24, crit ? 4 : 2);
  if (crit) { v.add(0.3, "front", (g, k) => { star4(g, p.x, p.y, 34 * (1 - k * 0.3), f.hot, (1 - k) * 0.85, k * 1.2); for (let i = 0; i < 8; i++) { const an = (i / 8) * TAU; line(g, p.x + Math.cos(an) * 12, p.y + Math.sin(an) * 12, p.x + Math.cos(an) * (22 + 26 * k), p.y + Math.sin(an) * (22 + 26 * k), 2, f.mid, (1 - k) * 0.6); } }); }
}
export function dotFx(v: Vfx, p: Pt, faction: Faction): void {
  const f = faction === "you" ? PAL.purple : faction === "tian" ? PAL.fire : PAL.blood;
  for (let i = 0; i < v.n(4); i++) v.emit({ kind: "ember", x: p.x + (v.rng.next() - 0.5) * 30, y: p.y + 6 + v.rng.next() * 16, vy: -40 - v.rng.next() * 30, life: 0.7, size: 4, col: f });
}
export function healFx(v: Vfx, p: Pt): void { healBloom(v, p, PAL.jade, 0, 0.9); }
export function shieldFx(v: Vfx, p: Pt): void { shieldDome(v, p, PAL.lantern, 0, 0.9, 36, 46); }
export function stunFx(v: Vfx, p: Pt): void { orbitStars(v, p, 1.2, 0, PAL.thunder); }
export function deathFx(v: Vfx, p: Pt, faction: Faction, boss: boolean): void {
  const f = FPAL[faction];
  flare(v, p.x, p.y, boss ? 160 : 80, f, 0.55); floorRing(v, p.x, foot(p).y, 6, boss ? 150 : 70, f, 0.6, 5);
  burst(v, p.x, p.y, boss ? 46 : 20, { speed: boss ? 260 : 170, life: 0.8, size: 3, col: f });
  for (let i = 0; i < v.n(boss ? 20 : 9); i++) v.emit({ kind: "mote", x: p.x + (v.rng.next() - 0.5) * 36, y: p.y + (v.rng.next() - 0.5) * 40, vy: -30 - v.rng.next() * 60, vx: (v.rng.next() - 0.5) * 20, drag: 0.4, life: 1.0 + v.rng.next() * 0.5, size: 4 + v.rng.next() * 3, col: PAL.soul, delay: v.rng.next() * 0.2 });
}
export function petFx(v: Vfx, a: Pt, b: Pt, done: () => void): void {
  const f = PAL.holy;
  v.add(0.5, "front", (g, k) => { const x = lerp(a.x, b.x, easeIn(k)), y = lerp(a.y, b.y, easeIn(k)) - Math.sin(k * Math.PI) * 50; glow(g, x, y, 34, f.mid, 1); glow(g, x, y, 14, WHITE as never, 1); });
  travel(v, a, b, 0.5, 50, (x, y) => v.emit({ kind: "star", x, y, life: 0.5, size: 8, col: f }), () => { flare(v, b.x, b.y, 90, f, 0.5); burst(v, b.x, b.y, 18, { speed: 220, life: 0.6, size: 3, col: f }); done(); });
}

/** Ground perspective casting magic circle beneath a hero when unleashing a skill */
export function castCircleFx(v: Vfx, p: Pt, faction: Faction): void {
  const f = FPAL[faction];
  const fy = foot(p).y;
  v.add(0.85, "back", (g, k, s) => {
    const enter = easeOut(seg(k, 0, 0.22));
    const fade = 1 - seg(k, 0.62, 1);
    const a = enter * fade;
    const rx = 56 * (0.4 + 0.6 * enter), ry = rx * 0.34;
    band(g, p.x, fy, rx, ry, 2.8, f.hot, a * 0.85);
    band(g, p.x, fy, rx * 0.72, ry * 0.72, 1.5, f.mid, a * 0.7);
    // Rotating 8-point mystic rune spokes on the ground plane
    g.save();
    g.translate(p.x, fy);
    g.scale(1, 0.34);
    g.rotate(s * 2.6);
    g.globalAlpha = a * 0.75;
    g.strokeStyle = css(f.hot);
    g.lineWidth = 1.6;
    for (let i = 0; i < 8; i++) {
      const an = (i / 8) * TAU;
      g.beginPath();
      g.moveTo(Math.cos(an) * rx * 0.72, Math.sin(an) * rx * 0.72);
      g.lineTo(Math.cos(an) * rx, Math.sin(an) * rx);
      g.stroke();
    }
    // Inner square diamond
    g.beginPath();
    for (let i = 0; i < 4; i++) {
      const an = (i / 4) * TAU + Math.PI / 4;
      const x = Math.cos(an) * rx * 0.72, y = Math.sin(an) * rx * 0.72;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
    g.stroke();
    g.restore();
    glow(g, p.x, fy - 18, 44 * enter, f.mid, a * 0.35);
  });
}

/** 4 Bespoke Faction Ultimate (神通) full-screen spectacles */
export function ultFx(v: Vfx, faction: Faction, targets: Pt[], healers: Pt[], W: number, H: number): void {
  const cx = W * 0.5, cy = H * 0.48;
  const midT = targets.length ? avg(targets) : { x: W * 0.72, y: cy };
  // 大招放出時目標可能已全滅：用敵方中心點代替，避免取到 undefined
  if (!targets.length) targets = [midT];

  if (faction === "tian") {
    // 九霄雷罰: Golden-violet celestial thunderbolts tear down from heaven onto every target
    const f = PAL.thunder;
    v.add(1.3, "back", (g, k) => {
      const a = bump(seg(k, 0, 0.9)) * 0.55;
      glow(g, cx, H * 0.14, W * 0.55, PAL.gold.mid, a);
    });
    targets.forEach((p, idx) => {
      const d = idx * 0.09;
      const topX = p.x + (idx % 2 ? 26 : -26);
      const pts = jag(v.rng, topX, -20, p.x, foot(p).y - 6, 13, 24);
      const branch = jag(v.rng, pts[5]!.x, pts[5]!.y, p.x + (idx % 2 ? -55 : 55), p.y - 10, 6, 14);
      v.add(0.68, "front", (g, k) => {
        const a = Math.min(1, k * 14) * (1 - seg(k, 0.25, 1));
        polyline(g, pts, 14 * (1 - k * 0.5), f.mid, a * 0.5);
        polyline(g, pts, 6 * (1 - k * 0.4), f.hot, a * 0.95);
        polyline(g, pts, 2.6, WHITE as never, a);
        polyline(g, branch, 3.2, f.hot, a * 0.7);
        glow(g, p.x, foot(p).y - 10, 88 * (1 - k * 0.3), f.mid, a * 0.85);
      }, { delay: d });
      v.at(d + 0.04, () => {
        flare(v, p.x, p.y, 110, f, 0.5);
        floorRing(v, p.x, foot(p).y, 10, 110, f, 0.65, 5);
        shockRing(v, p.x, p.y, 12, 95, f, 0.48, 4.5);
        burst(v, p.x, p.y, 18, { speed: 280, life: 0.65, size: 3.4, col: f });
      });
    });
  } else if (faction === "fan") {
    // 萬佛朝宗: Colossal rotating golden Mandala + celestial pillars + lotus petal storm
    const f = PAL.gold;
    v.add(1.6, "back", (g, k, s) => {
      const grow = easeOut(seg(k, 0, 0.28));
      const a = grow * (1 - seg(k, 0.72, 1));
      const R = Math.min(W, H) * 0.42 * (0.4 + 0.6 * grow);
      g.save();
      g.translate(cx, cy - 10);
      g.rotate(s * 0.9);
      g.globalAlpha = a * 0.72;
      g.strokeStyle = css(f.hot);
      g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, R, 0, TAU); g.stroke();
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(0, 0, R * 0.74, 0, TAU); g.stroke();
      for (let i = 0; i < 12; i++) {
        const an = (i / 12) * TAU;
        g.save(); g.rotate(an);
        g.beginPath();
        g.moveTo(0, -R * 0.74);
        g.quadraticCurveTo(R * 0.16, -R * 0.88, 0, -R);
        g.quadraticCurveTo(-R * 0.16, -R * 0.88, 0, -R * 0.74);
        g.stroke();
        g.restore();
      }
      g.restore();
      lotus(g, cx, cy - 10, 62 * grow, grow, PAL.pink, a * 0.58);
      glow(g, cx, cy - 10, R * 1.1, f.mid, a * 0.42);
    });
    for (const p of targets) {
      v.add(1.0, "front", (g, k) => {
        beam(g, p.x, -20, foot(p).y, 34 * (1 - k * 0.35), f, bump(k) * 0.9);
      });
      flare(v, p.x, p.y, 96, f, 0.55);
      floorRing(v, p.x, foot(p).y, 8, 95, f, 0.65, 5);
      burst(v, p.x, p.y, 14, { kind: "petal", speed: 170, life: 0.95, size: 6.5, col: PAL.pink, gy: 70 });
    }
    for (const p of healers) {
      healBloom(v, p, PAL.jade, 0.12, 1.15);
    }
  } else if (faction === "xuan") {
    // 太虛劍陣: Giant Bagua array opens aloft & rains luminous flying cyan swords across all enemies
    const f = PAL.cyan;
    v.add(1.4, "back", (g, k, s) => {
      const grow = easeOut(seg(k, 0, 0.25));
      const a = grow * (1 - seg(k, 0.72, 1));
      bagua(g, midT.x, cy - 64, 96 * grow, s * 1.8, f, a * 0.88);
      glow(g, midT.x, cy - 64, 130 * grow, f.mid, a * 0.42);
    });
    const swordCount = Math.max(8, targets.length * 3);
    for (let i = 0; i < swordCount; i++) {
      const tgt = A(targets, i % Math.max(1, targets.length));
      const d = 0.08 + i * 0.045;
      const sx = tgt.x - 120 + (i % 3 - 1) * 40, sy = -40 - (i % 4) * 20;
      const tx = tgt.x + (i % 3 - 1) * 18, ty = foot(tgt).y - 6;
      const ang = Math.atan2(ty - sy, tx - sx);
      v.add(0.45, "front", (g, k) => {
        const fly = easeIn(seg(k, 0, 0.55));
        const px = lerp(sx, tx, fly), py = lerp(sy, ty, fly);
        const a = 1 - seg(k, 0.65, 1);
        line(g, sx, sy, px, py, 3.2, f.mid, a * 0.45);
        sword(g, px, py, ang, 66, f, a, 5.5);
        glow(g, px, py, 26, f.hot, a * 0.7);
      }, { delay: d });
      v.at(d + 0.25, () => {
        flare(v, tx, ty - 14, 72, f, 0.35);
        shockRing(v, tx, ty - 14, 8, 72, f, 0.38, 3.5);
        burst(v, tx, ty - 14, 9, { speed: 240, life: 0.5, size: 2.8, col: f });
      });
    }
  } else {
    // 黃泉引渡: Abyssal purple void rift opens + swirling soul vortex + hellfire pillars under all targets
    const f = PAL.purple;
    v.add(1.5, "back", (g, k, s) => {
      const open = easeOut(seg(k, 0, 0.25));
      const a = open * (1 - seg(k, 0.72, 1));
      const rx = 130 * open, ry = 54 * open;
      glow(g, midT.x, midT.y + 8, 165 * open, f.mid, a * 0.6);
      band(g, midT.x, midT.y + 24, rx, ry, 7, f.mid, a * 0.75);
      band(g, midT.x, midT.y + 24, rx * 0.65, ry * 0.65, 4, PAL.soul.hot, a * 0.85);
      // Swirling soul-vortex arcs
      for (let i = 0; i < 6; i++) {
        const an = s * 3.5 + (i / 6) * TAU;
        const r1 = rx * (0.3 + 0.6 * ((i % 3) / 2));
        star4(g, midT.x + Math.cos(an) * r1, midT.y + 24 + Math.sin(an) * r1 * 0.4, 11, PAL.soul.hot, a * 0.9, an);
      }
    });
    targets.forEach((p, idx) => {
      const d = idx * 0.08;
      fireJet(v, p.x, foot(p).y, 0.85, 56, 165, f, d);
      v.at(d + 0.06, () => {
        flare(v, p.x, p.y, 100, f, 0.5);
        floorRing(v, p.x, foot(p).y, 10, 105, f, 0.65, 5);
        burst(v, p.x, p.y, 16, { kind: "wisp", speed: 210, life: 0.75, size: 6.5, col: PAL.soul, up: 70 });
        v.add(1.1, "front", (g, kk, s) => ghost(g, p.x, foot(p).y - 24 - kk * 95, 1.15 - kk * 0.3, f, (1 - kk) * 0.95, s));
      });
    });
  }
}

export const _unused = { easeOut, clamp, embers };
