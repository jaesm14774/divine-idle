// 2D skill effects for the 20 cross-pantheon heroes (跨界神明). The 3D recipes (recipes3d.ts) play when WebGL is up;
// these play on devices without WebGL, so every hero keeps its own look instead of the generic faction effect.
// Same contract as recipes.ts: a recipe schedules visuals and calls c.land(i) when target i is struck. Presentation only.
// A cast can report targets on both sides (e.g. damage on enemies plus heal on allies), so every recipe splits its
// targets into foes and allies and lands each group at its own moment.
import {
  band, bump, burst, easeIn, easeIO, easeOut, flare, floorRing, gather, glow, jag, lerp, line, polyline, ramp, seg, shockRing, star4, taper, css, mixc, WHITE,
  type G2, type Pt, type Ramp, type Vfx,
} from "./engine";
import { bagua, cauldron, dome, ghost, hammer, lotus, sword } from "./shapes";
import {
  A, PAL, RECIPES, avg, beam, every, fireJet, foot, head, healBloom, orbitStars, shieldDome, travel, type FxCtx, type Recipe,
} from "./recipes";

const TAU = Math.PI * 2;

const XP = {
  sand: ramp("#3a2400", "#b07a28", "#e8c070", "#fff0c8", "#ffffff"),
  storm: ramp("#0a2030", "#2a6a8a", "#7ac8e0", "#dff6ff", "#ffffff"),
  fox: ramp("#4a0830", "#c02a8a", "#ff6ac0", "#ffd0ee", "#ffffff"),
  dragon: ramp("#05301c", "#16905a", "#4ee0a0", "#c8ffe4", "#ffffff"),
  void: ramp("#08000f", "#3a0a6a", "#9a40ff", "#e2c4ff", "#ffffff"),
  silk: ramp("#5a0010", "#d0182a", "#ff5a5a", "#ffc0b0", "#ffffff"),
  sun: ramp("#7a2a00", "#e8701a", "#ffc040", "#fff2b0", "#ffffff"),
  wave: ramp("#06304a", "#1a7ab0", "#5ad0f0", "#d4f8ff", "#ffffff"),
};

/** where each reported target stands: an ally (heal / shield / buff) or a foe */
interface Side { foes: Array<{ p: Pt; i: number }>; allies: Array<{ p: Pt; i: number }> }
const near = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < 2 && Math.abs(a.y - b.y) < 2;
function split(c: FxCtx): Side {
  const out: Side = { foes: [], allies: [] };
  c.tgts.forEach((p, i) => (near(p, c.from) || c.mates.some((m) => near(m, p)) ? out.allies : out.foes).push({ p, i }));
  return out;
}
/** land a group, one after another every `step` seconds from t0 */
const landAll = (c: FxCtx, list: Array<{ i: number }>, t0: number, step = 0.04) => list.forEach((x, n) => c.v.at(t0 + n * step, () => c.land(x.i)));
/** the allies a cast also touches get a soft blessing in the hero's colour, landed at t0 */
function blessAllies(c: FxCtx, side: Side, t0: number, col: Ramp, shield = false): void {
  side.allies.forEach((x, n) => {
    const d = t0 + n * 0.06;
    healBloom(c.v, x.p, col, d, 0.85);
    if (shield) shieldDome(c.v, x.p, col, d + 0.08, 1.1, 34, 44);
    c.v.at(d + 0.1, () => c.land(x.i));
  });
}
/** a point the effects aim at when no foe was reported (pure self / ally casts still look outward) */
const foeMid = (c: FxCtx, side: Side): Pt => side.foes.length ? avg(side.foes.map((x) => x.p)) : avg(c.foes);

/** crescent blade drawn along an arc (centre cx,cy, radius r, from a0 to a1), thick in the middle */
function crescent(g: G2, cx: number, cy: number, r: number, a0: number, a1: number, w: number, col: Ramp, a: number): void {
  const pts: Pt[] = []; for (let i = 0; i <= 18; i++) { const an = lerp(a0, a1, i / 18); pts.push({ x: cx + Math.cos(an) * r, y: cy + Math.sin(an) * r * 0.7 }); }
  taper(g, pts, w * 0.15, w * 0.15, css(col.mid, a * 0.55), 1, w * 1.6);
  taper(g, pts, w * 0.08, w * 0.08, css(mixc(col.hot, WHITE, 0.5), a), 1, w * 0.7);
}
/** iron chain link run from a to b, `k` 0..1 how far it has reached */
function chain(g: G2, a: Pt, b: Pt, k: number, col: Ramp, al: number, sway: number): void {
  const n = 14, ex = lerp(a.x, b.x, k), ey = lerp(a.y, b.y, k);
  g.save(); g.globalCompositeOperation = "source-over"; g.globalAlpha = al; g.lineWidth = 2.4; g.strokeStyle = css(col.hot);
  for (let i = 0; i < n * k; i++) {
    const u = i / n, x = lerp(a.x, ex, u / Math.max(0.01, k)), y = lerp(a.y, ey, u / Math.max(0.01, k)) + Math.sin(u * Math.PI * 2 + sway) * 6 * (1 - k * 0.6);
    g.beginPath(); g.ellipse(x, y, 5, 3, Math.atan2(ey - a.y, ex - a.x) + (i % 2 ? Math.PI / 2 : 0), 0, TAU); g.stroke();
  }
  g.restore();
}
/** the sun disc with turning rays */
function sunDisc(g: G2, x: number, y: number, r: number, spin: number, col: Ramp, a: number): void {
  glow(g, x, y, r * 2.6, col.mid, a * 0.55);
  g.save(); g.translate(x, y); g.rotate(spin);
  for (let i = 0; i < 12; i++) { g.rotate(TAU / 12); g.globalAlpha = a * 0.7; g.fillStyle = css(col.hot); g.beginPath(); g.moveTo(r * 1.05, -4); g.lineTo(r * 1.75, 0); g.lineTo(r * 1.05, 4); g.closePath(); g.fill(); }
  g.restore();
  glow(g, x, y, r * 1.2, col.hot, a); glow(g, x, y, r * 0.6, WHITE, a * 0.8);
  band(g, x, y, r, r, 3, col.hot, a * 0.9);
}

// =============================================================== 天界
// 混天乾坤擊 (哪吒) — a burning ring bounces from foe to foe three times, a red silk ribbon in its wake; a lotus guards him
const nezha: Recipe = (c) => {
  const v = c.v, s = split(c), me = c.from, f = PAL.fire, ring = PAL.gold;
  gather(v, me.x, me.y, 40, 16, 0.3, f, "ember"); flare(v, me.x, me.y, 46, f, 0.4);
  const stops = (s.foes.length ? s.foes.map((x) => x.p) : c.foes).slice(0, 5);
  let t = 0.25, from = { x: me.x + 16, y: me.y - 20 };
  for (let pass = 0; pass < 3; pass++) {
    const to = A(stops, pass % Math.max(1, stops.length)), dur = 0.22;
    const a0 = from;
    v.add(dur + 0.25, "front", (g, k, ss) => {
      const u = Math.min(1, k * (dur + 0.25) / dur), x = lerp(a0.x, to.x, u), y = lerp(a0.y, to.y - 10, u) - Math.sin(u * Math.PI) * 40;
      const al = 1 - seg(k, 0.85, 1);
      const pts: Pt[] = []; for (let i = 0; i <= 8; i++) { const uu = Math.max(0, u - i * 0.05); pts.push({ x: lerp(a0.x, to.x, uu), y: lerp(a0.y, to.y - 10, uu) - Math.sin(uu * Math.PI) * 40 + Math.sin(ss * 20 + i) * 3 }); }
      taper(g, pts, 14, 2, css(XP.silk.mid, al * 0.85), 1, 4); taper(g, pts, 5, 1, css(XP.silk.hot, al));
      glow(g, x, y, 40, f.mid, al * 0.75); band(g, x, y, 22, 22, 7, ring.mid, al); band(g, x, y, 22, 22, 3, ring.hot, al);
    }, { delay: t });
    v.at(t + dur, () => {
      v.hooks.shake(3 + pass * 2, 120); flare(v, to.x, to.y, 70 + pass * 16, f, 0.35);
      shockRing(v, to.x, to.y, 8, 70 + pass * 12, ring, 0.35, 4); burst(v, to.x, to.y, 14, { speed: 220, life: 0.5, size: 2.8, col: f });
    });
    from = { x: to.x, y: to.y - 10 }; t += dur + 0.06;
  }
  v.at(t, () => { v.hooks.freeze(70); for (const x of s.foes) fireJet(v, x.p.x, foot(x.p).y, 0.6, 30, 90, f); });
  landAll(c, s.foes, t);
  v.add(1.3, "back", (g, k) => lotus(g, me.x, foot(me).y, 60, easeOut(seg(k, 0, 0.3)), PAL.pink, (1 - seg(k, 0.6, 1)) * 0.9), { delay: t - 0.2 });
  blessAllies(c, s, t, PAL.pink);
  return t + 0.9;
};

// 青龍偃月斬 (關聖帝君) — he closes in and two jade crescents fall like a dragon's sweep
const guanyu: Recipe = (c) => {
  const v = c.v, s = split(c), f = XP.dragon, me = c.from, t = s.foes.length ? (s.foes[0] as { p: Pt }).p : A(c.foes, 0);
  gather(v, me.x, me.y, 40, 14, 0.3, f, "mote"); floorRing(v, me.x, foot(me).y, 8, 60, f, 0.5, 4);
  c.dash?.(t, 240);
  const cuts = [{ d: 0.32, a0: -2.4, a1: 0.2, r: 70 }, { d: 0.6, a0: 0.9, a1: -2.0, r: 86 }];
  cuts.forEach((q, i) => {
    v.add(0.42, "front", (g, k) => { const e = easeOut(seg(k, 0, 0.4)); crescent(g, t.x, t.y - 6, q.r, q.a0, lerp(q.a0, q.a1, e), 18 + i * 6, f, 1 - seg(k, 0.5, 1)); }, { delay: q.d });
    v.at(q.d + 0.12, () => {
      v.hooks.shake(4 + i * 4, 140); flare(v, t.x, t.y, 80 + i * 30, f, 0.35);
      burst(v, t.x, t.y, 16 + i * 8, { kind: "leaf", speed: 220, life: 0.7, size: 5, col: f });
      if (i === 1) { v.hooks.freeze(110); v.hooks.flash(0.3, "#c8ffe4"); floorRing(v, t.x, foot(t).y, 10, 120, f, 0.6, 6); }
    });
  });
  // a dragon's spine of light coils over the strike
  v.add(0.9, "front", (g, k, ss) => {
    const a = bump(k) * 0.8, pts: Pt[] = [];
    for (let i = 0; i <= 16; i++) { const u = i / 16; pts.push({ x: t.x - 90 + u * 180, y: t.y - 70 + Math.sin(u * 6 + ss * 6) * 18 }); }
    taper(g, pts, 2, 12, css(f.mid, a * 0.6)); taper(g, pts, 1, 5, css(f.hot, a));
  }, { delay: 0.5 });
  landAll(c, s.foes, 0.72);
  blessAllies(c, s, 0.72, f);
  return 1.5;
};

// 碧海驚濤護 (媽祖) — a tide rolls across the enemy line, then sea light heals and shields the team
const mazu: Recipe = (c) => {
  const v = c.v, s = split(c), f = XP.wave, me = c.from, mid = foeMid(c, s);
  gather(v, me.x, me.y, 44, 18, 0.35, f, "mote"); flare(v, me.x, me.y, 50, f, 0.4); floorRing(v, me.x, foot(me).y, 8, 70, f, 0.6, 4);
  const x0 = Math.min(...c.foes.map((p) => p.x)) - 90, x1 = Math.max(...c.foes.map((p) => p.x)) + 60, base = foot(mid).y + 10, T0 = 0.25, DUR = 0.9;
  v.add(DUR + 0.3, "front", (g, k) => {
    const u = easeIO(seg(k, 0, 0.75)), x = lerp(x0, x1, u), a = 1 - seg(k, 0.75, 1), h = 150 * bump(Math.min(1, k * 1.3));
    const crest: Pt[] = []; for (let i = 0; i <= 14; i++) { const w = i / 14; crest.push({ x: x - 160 + w * 160, y: base - h * Math.pow(w, 1.6) + Math.sin(w * 9 + k * 12) * 5 }); }
    g.save(); g.globalAlpha = a * 0.35; g.fillStyle = css(f.at(0.45)); g.beginPath(); g.moveTo(x - 160, base); for (const q of crest) g.lineTo(q.x, q.y); g.lineTo(x + 10, base); g.closePath(); g.fill(); g.restore();
    taper(g, crest, 4, 44, css(f.mid, a * 0.6)); taper(g, crest, 2, 16, css(f.hot, a * 0.95));
    glow(g, x - 10, base - h * 0.8, 60, f.hot, a * 0.6);
  }, { delay: T0 });
  every(v, T0, T0 + DUR * 0.75, 0.03, (tt) => { const u = easeIO(seg(tt - T0, 0, DUR * 0.75)); const x = lerp(x0, x1, u); v.emit({ kind: "drop", x: x - 10, y: base - 80, vx: 80 + (v.rng.next() - 0.5) * 60, vy: -120 * v.rng.next(), ay: 420, life: 0.7, size: 3, col: f }); });
  const hitAt = (p: Pt) => T0 + DUR * 0.75 * clamp01((p.x - x0) / (x1 - x0));
  s.foes.forEach((x) => { const d = hitAt(x.p); v.at(d, () => { flare(v, x.p.x, x.p.y, 70, f, 0.3); burst(v, x.p.x, x.p.y, 12, { kind: "drop", speed: 200, life: 0.6, size: 3, col: f, up: 80 }); c.land(x.i); }); });
  v.at(T0 + DUR * 0.4, () => v.hooks.shake(5, 300));
  blessAllies(c, s, T0 + DUR, f, true);
  return T0 + DUR + 0.9;
};
const clamp01 = (k: number) => Math.max(0, Math.min(1, k));

// 奧林匹斯神雷 (宙斯) — a golden thunder spear flies through the line, then two bolts fall on every foe
const zeus: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.thunder, me = c.from, mid = foeMid(c, s);
  gather(v, me.x, me.y - 30, 44, 18, 0.35, f, "spark"); flare(v, me.x, me.y - 30, 50, f, 0.4);
  const a = { x: me.x + 10, y: me.y - 60 }, b = { x: mid.x + 160 * c.dir, y: mid.y - 10 }, ang = Math.atan2(b.y - a.y, b.x - a.x);
  v.add(0.5, "front", (g, k) => { const u = easeIn(seg(k, 0.1, 0.7)), x = lerp(a.x, b.x, u), y = lerp(a.y, b.y, u); line(g, a.x, a.y, x, y, 4, f.mid, (1 - k) * 0.5); sword(g, x, y, ang, 84, PAL.gold, 1 - seg(k, 0.8, 1), 6); }, { delay: 0.15 });
  const strike = (t0: number, n: number) => {
    v.at(t0, () => {
      v.hooks.flash(0.35, "#fff6b0"); v.hooks.shake(6 + n * 3, 260); if (n) v.hooks.freeze(90);
      for (const x of s.foes.length ? s.foes.map((q) => q.p) : c.foes) {
        const pts = jag(v.rng, x.x + v.rng.range(-20, 20), -10, x.x, foot(x).y - 10, 10, 18);
        v.add(0.3, "front", (g, k) => { const al = (1 - k) * (k < 0.2 || (k > 0.35 && k < 0.5) ? 1 : 0.55); polyline(g, pts, 10, f.mid, al * 0.5); polyline(g, pts, 4, f.hot, al); polyline(g, pts, 1.6, WHITE as never, al); });
        flare(v, x.x, x.y, 80, f, 0.3); burst(v, x.x, x.y, 12, { speed: 240, life: 0.45, size: 2.4, col: f });
      }
    });
  };
  strike(0.55, 0); strike(0.85, 1);
  landAll(c, s.foes, 0.85, 0.03);
  const main = s.foes[0];
  if (main) orbitStars(v, main.p, 1.2, 0.95, f);
  blessAllies(c, s, 0.85, PAL.gold);
  return 1.7;
};

// 八咫烈日降臨 (天照大神) — a sun rises over the enemy line and pours down rays; its warmth heals the team
const amaterasu: Recipe = (c) => {
  const v = c.v, s = split(c), f = XP.sun, me = c.from, mid = foeMid(c, s), sp = { x: mid.x, y: Math.max(60, mid.y - 150) };
  gather(v, me.x, me.y, 44, 16, 0.35, f, "mote"); flare(v, me.x, me.y, 50, f, 0.4);
  v.add(1.8, "back", (g, k, ss) => { const rise = easeOut(seg(k, 0, 0.3)), a = rise * (1 - seg(k, 0.75, 1)); sunDisc(g, sp.x, sp.y + (1 - rise) * 60, 30 * (0.6 + 0.4 * rise), ss * 0.8, f, a); }, { delay: 0.1 });
  const hits = s.foes.length ? s.foes : c.foes.map((p) => ({ p, i: -1 }));
  hits.forEach((x, n) => {
    const d = 0.62 + n * 0.06;
    v.add(0.8, "front", (g, k) => beam(g, x.p.x, sp.y, foot(x.p).y, 26 * (1 - k * 0.4), f, bump(k) * 0.9), { delay: d });
    v.at(d + 0.1, () => { flare(v, x.p.x, x.p.y, 80, f, 0.35); fireJet(v, x.p.x, foot(x.p).y, 0.5, 28, 80, f); if (x.i >= 0) c.land(x.i); });
  });
  v.at(0.7, () => { v.hooks.flash(0.3, "#fff2b0"); v.hooks.shake(4, 220); });
  blessAllies(c, s, 0.9, PAL.gold);
  return 2.0;
};

// =============================================================== 佛門
// 如意金箍・裂地轟 (孫悟空) — the staff grows to a pillar and slams the ground three times
const wukong: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.gold, me = c.from, mid = foeMid(c, s), ft = foot(mid);
  gather(v, me.x, me.y, 40, 16, 0.3, f, "spark");
  const slams = [0.4, 0.66, 0.92];
  v.add(1.4, "front", (g, k, ss) => {
    const grow = easeOut(seg(ss, 0, 0.35)), a = 1 - seg(ss, 1.1, 1.4);
    let lift = 1; for (const t of slams) lift = Math.min(lift, Math.abs(ss - t) * 5);
    const w = 16 + 18 * grow, h = 60 + 260 * grow, y1 = ft.y - 4 - lift * 40, x = mid.x;
    g.save(); g.globalCompositeOperation = "source-over"; g.globalAlpha = a;
    const grad = g.createLinearGradient(x - w, 0, x + w, 0);
    grad.addColorStop(0, css(PAL.bronze.at(0.3))); grad.addColorStop(0.5, css(f.at(0.85))); grad.addColorStop(1, css(PAL.bronze.at(0.3)));
    g.fillStyle = grad; g.fillRect(x - w / 2, y1 - h, w, h);
    g.fillStyle = css(PAL.blood.at(0.9)); g.fillRect(x - w / 2 - 3, y1 - 18, w + 6, 16); g.fillRect(x - w / 2 - 3, y1 - h, w + 6, 16);
    g.fillStyle = css(f.at(1)); g.fillRect(x - w / 2 - 3, y1 - 22, w + 6, 3); g.fillRect(x - w / 2 - 3, y1 - h + 16, w + 6, 3);
    g.restore();
    for (let i = 0; i < 4; i++) glow(g, x, y1 - h * (0.15 + i * 0.25), 34, f.mid, a * 0.35);
    glow(g, x, y1 - 10, 50, f.hot, a * 0.7);
  });
  slams.forEach((t, i) => v.at(t, () => {
    v.hooks.shake(6 + i * 3, 200); if (i === 2) { v.hooks.freeze(110); v.hooks.flash(0.35, "#fff0b0"); }
    floorRing(v, mid.x, ft.y, 10, 120 + i * 40, f, 0.6, 6); shockRing(v, mid.x, ft.y - 10, 10, 100 + i * 30, f, 0.4, 5);
    for (let j = 0; j < 5; j++) { const an = j * 1.25 + i, pts = jag(v.rng, mid.x, ft.y, mid.x + Math.cos(an) * (90 + i * 30), ft.y + Math.sin(an) * 30, 6, 6); v.add(0.8, "back", (g, k) => { polyline(g, pts, 3, f.mid, (1 - k) * 0.9); polyline(g, pts, 1.2, WHITE as never, 1 - k); }); }
    burst(v, mid.x, ft.y - 4, 18, { kind: "shard", speed: 220, life: 0.7, size: 4, col: PAL.bronze, a0: Math.PI, a1: TAU });
  }));
  landAll(c, s.foes, slams[0] as number, 0.03);
  blessAllies(c, s, slams[2] as number, f);
  return 1.8;
};

// 萬丈佛光普渡 (觀世音菩薩) — a halo of golden light opens above the team; lotus light falls on each ally
const guanyin: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.holy, me = c.from, mc = avg(c.mates), hp = { x: mc.x, y: Math.max(60, mc.y - 140) };
  gather(v, me.x, me.y, 44, 18, 0.35, f, "mote"); flare(v, me.x, me.y, 50, f, 0.45);
  v.add(2.0, "back", (g, k, ss) => {
    const open = easeOut(seg(k, 0, 0.3)), a = open * (1 - seg(k, 0.75, 1));
    glow(g, hp.x, hp.y, 140 * open, f.mid, a * 0.6);
    for (let i = 0; i < 3; i++) band(g, hp.x, hp.y, (50 + i * 26) * open, (50 + i * 26) * open, 3 - i * 0.6, f.hot, a * (0.9 - i * 0.2));
    for (let i = 0; i < 12; i++) { const an = ss * 0.4 + (i / 12) * TAU, r0 = 54 * open, r1 = (i % 2 ? 110 : 140) * open; taper(g, [{ x: hp.x + Math.cos(an) * r0, y: hp.y + Math.sin(an) * r0 }, { x: hp.x + Math.cos(an) * r1, y: hp.y + Math.sin(an) * r1 }], 12, 0, css(f.mid, a * 0.35)); }
    lotus(g, hp.x, hp.y + 30, 50 * open, open, PAL.pink, a * 0.8);
  }, { delay: 0.1 });
  const list = s.allies.length ? s.allies : c.mates.map((p) => ({ p, i: -1 }));
  list.forEach((x, n) => {
    const d = 0.55 + n * 0.08;
    v.add(0.9, "front", (g, k) => beam(g, x.p.x, hp.y, foot(x.p).y, 24, f, bump(k) * 0.8), { delay: d });
    healBloom(v, x.p, f, d + 0.1, 1);
    v.add(1.2, "back", (g, k) => lotus(g, x.p.x, foot(x.p).y, 46, easeOut(seg(k, 0, 0.3)), PAL.pink, (1 - seg(k, 0.6, 1)) * 0.8), { delay: d + 0.1 });
    if (x.i >= 0) v.at(d + 0.2, () => c.land(x.i));
  });
  v.at(0.6, () => v.hooks.flash(0.2, "#fffbe0"));
  landAll(c, s.foes, 0.7);
  return 2.1;
};

// 地獄不空・大願金身 (地藏王菩薩) — a golden body of vows glows behind him; his ringing staff calls every foe to him
const dizang: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.gold, me = c.from, e = avg(c.foes);
  gather(v, me.x, me.y, 44, 18, 0.35, f, "mote");
  v.add(2.0, "back", (g, k, ss) => {
    const open = easeOut(seg(k, 0, 0.25)), a = open * (1 - seg(k, 0.78, 1));
    glow(g, me.x, me.y - 20, 110 * open, f.mid, a * 0.6);
    band(g, me.x, me.y - 20, 46 * open, 74 * open, 5, f.hot, a);
    band(g, me.x, me.y - 70, 24 * open, 24 * open, 3, f.hot, a * 0.9);
    for (let i = 0; i < 10; i++) { const an = ss * 0.8 + (i / 10) * TAU; star4(g, me.x + Math.cos(an) * 58 * open, me.y - 20 + Math.sin(an) * 84 * open, 6, f.hot, a * 0.8, an); }
  });
  v.add(1.4, "back", (g, k) => lotus(g, me.x, foot(me).y, 66, easeOut(seg(k, 0, 0.3)), PAL.pink, (1 - seg(k, 0.6, 1)) * 0.9), { delay: 0.2 });
  v.at(0.45, () => {
    v.hooks.shake(6, 260); v.hooks.flash(0.22, "#ffe9a0");
    for (let i = 0; i < 3; i++) shockRing(v, me.x, me.y - 20, 20, 140 + i * 40, f, 0.6, 4, i * 0.18);
    for (let i = 0; i < 3; i++) v.add(0.7, "front", (g, k) => { const x = lerp(me.x + 30, e.x, easeOut(k)); g.globalAlpha = (1 - k) * 0.8; g.strokeStyle = css(f.hot); g.lineWidth = 3; g.beginPath(); g.ellipse(x, me.y, 8 + k * 10, 34 + k * 30, 0, -1.2, 1.2); g.stroke(); }, { delay: 0.12 * i });
    for (const p of c.foes) v.add(1.0, "front", (g, k) => { const al = bump(k); line(g, p.x, p.y - 40, p.x, p.y - 60, 4, PAL.ink.hot, al); glow(g, p.x, p.y - 50, 12, PAL.ink.mid, al * 0.8); }, { delay: 0.25 });
  });
  shieldDome(v, me, f, 0.55, 1.4, 42, 56);
  landAll(c, s.allies, 0.6);
  landAll(c, s.foes, 0.8);
  return 2.1;
};

// 埃癸斯聖盾陣 (雅典娜) — a great shield dome rises over the team, then a spear of light pins the enemy leader
const athena: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.holy, me = c.from, mc = avg(c.mates);
  const rx = Math.max(90, (Math.max(...c.mates.map((p) => p.x)) - Math.min(...c.mates.map((p) => p.x))) / 2 + 60);
  const ry = Math.max(90, (Math.max(...c.mates.map((p) => p.y)) - Math.min(...c.mates.map((p) => p.y))) / 2 + 60);
  gather(v, me.x, me.y, 40, 16, 0.3, f, "mote");
  v.add(1.6, "front", (g, k, ss) => { const grow = easeOut(seg(k, 0, 0.3)); dome(g, mc.x, mc.y, rx * grow, ry * grow, f, (1 - seg(k, 0.7, 1)) * 0.9, ss); }, { delay: 0.15 });
  v.at(0.3, () => { floorRing(v, mc.x, foot(mc).y, 14, rx * 1.2, f, 0.8, 7); v.hooks.flash(0.15, "#fffbe0"); });
  landAll(c, s.allies, 0.4, 0.03);
  const tgt = s.foes[0];
  if (tgt) {
    const a = { x: me.x + 10, y: me.y - 40 }, b = tgt.p, ang = Math.atan2(b.y - a.y, b.x - a.x);
    v.add(0.4, "front", (g, k) => { const u = easeIn(seg(k, 0, 0.7)); sword(g, lerp(a.x, b.x, u), lerp(a.y, b.y, u), ang, 90, PAL.gold, 1 - seg(k, 0.8, 1), 6); }, { delay: 0.7 });
    v.at(0.98, () => { v.hooks.freeze(90); v.hooks.shake(7, 220); flare(v, b.x, b.y, 110, PAL.gold, 0.4); shockRing(v, b.x, b.y, 8, 90, PAL.gold, 0.4, 5); burst(v, b.x, b.y, 20, { speed: 260, life: 0.5, size: 2.8, col: PAL.gold }); });
    landAll(c, s.foes, 0.98);
  }
  return 1.9;
};

// =============================================================== 玄門
// 紫金八卦煉化 (太上老君) — a bagua seal turns under the enemy line while the elixir furnace pours down light
const laojun: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.purple, me = c.from, mid = foeMid(c, s), ft = foot(mid);
  gather(v, me.x, me.y, 44, 18, 0.35, PAL.gold, "mote"); flare(v, me.x, me.y, 46, f, 0.4);
  v.add(1.7, "back", (g, k, ss) => { const grow = easeOut(seg(k, 0, 0.3)); bagua(g, mid.x, ft.y, 140 * grow, ss * 1.5, PAL.gold, (1 - seg(k, 0.75, 1)) * 0.9); }, { delay: 0.1 });
  v.add(1.3, "front", (g, k, ss) => { const a = Math.min(1, k * 5) * (1 - seg(k, 0.8, 1)); cauldron(g, mid.x, Math.max(50, mid.y - 140) + Math.sin(ss * 6) * 4, 2.2, 1, f, a); }, { delay: 0.2 });
  v.at(0.7, () => {
    v.hooks.freeze(90); v.hooks.shake(8, 300); v.hooks.flash(0.3, "#ecd0ff");
    for (const p of c.foes) { v.add(0.7, "front", (g, k) => beam(g, p.x, Math.max(50, mid.y - 120), foot(p).y, 22, f, bump(k) * 0.9)); flare(v, p.x, p.y, 70, f, 0.35); }
    floorRing(v, mid.x, ft.y, 14, 180, PAL.gold, 0.7, 7);
  });
  for (const x of s.foes) orbitStars(v, x.p, 1.4, 0.8, PAL.gold);
  landAll(c, s.foes, 0.72, 0.03);
  s.allies.forEach((x, n) => { v.at(0.9 + n * 0.05, () => { gather(v, x.p.x, x.p.y, 30, 8, 0.3, f, "mote"); c.land(x.i); }); });
  return 2.0;
};

// 誅仙四劍牢 (通天教主) — four giant swords plunge around the enemy line and cut across it four times
const tongtian: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.cyan, me = c.from, mid = foeMid(c, s), ft = foot(mid);
  gather(v, me.x, me.y - 30, 44, 18, 0.35, f, "mote");
  const R = 120, posts = [-0.85, 0.85, Math.PI - 0.85, Math.PI + 0.85].map((an) => ({ x: mid.x + Math.cos(an) * R, y: ft.y + Math.sin(an) * R * 0.35 }));
  const cols = [PAL.cyan, PAL.blood, PAL.purple, PAL.gold];
  posts.forEach((p, i) => {
    const d = 0.15 + i * 0.08;
    v.add(1.5, "front", (g, k) => { const fall = easeIn(seg(k, 0, 0.18)), a = 1 - seg(k, 0.75, 1); sword(g, p.x, lerp(p.y - 260, p.y, fall), Math.PI / 2, 110, cols[i] as Ramp, a, 7); }, { delay: d });
    v.at(d + 0.27, () => { v.hooks.shake(4, 120); floorRing(v, p.x, p.y, 6, 60, cols[i] as Ramp, 0.5, 4); burst(v, p.x, p.y, 10, { kind: "shard", speed: 160, life: 0.5, size: 3, col: cols[i] as Ramp, a0: Math.PI, a1: TAU }); });
  });
  const cuts = [[0, 3], [1, 2], [0, 1], [2, 3]] as const;
  cuts.forEach(([a, b], i) => {
    const d = 0.7 + i * 0.12, pa = posts[a] as Pt, pb = posts[b] as Pt;
    v.add(0.3, "front", (g, k) => { const al = 1 - k; line(g, pa.x, pa.y - 40, pb.x, pb.y - 40, 10, f.mid, al * 0.5); line(g, pa.x, pa.y - 40, pb.x, pb.y - 40, 3, WHITE as never, al); }, { delay: d });
    v.at(d, () => { v.hooks.shake(3 + i * 2, 100); if (i === 3) { v.hooks.freeze(100); v.hooks.flash(0.3, "#d0fbff"); } });
  });
  landAll(c, s.foes, 0.7, 0.03);
  blessAllies(c, s, 1.1, f);
  return 2.0;
};

// 昆古尼爾・必中貫穿 (奧丁) — a rune circle opens, the spear is thrown and runs straight through every foe
const odin: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.gold, me = c.from, mid = foeMid(c, s);
  const runes = "ᚠᚢᚦᚨᚱᚲᚷᚹ";
  v.add(1.0, "back", (g, k, ss) => { const open = easeOut(seg(k, 0, 0.3)), a = open * (1 - seg(k, 0.7, 1)); band(g, me.x, me.y - 20, 50 * open, 50 * open, 3, PAL.soul.hot, a); band(g, me.x, me.y - 20, 34 * open, 34 * open, 2, f.hot, a); void ss; });
  for (let i = 0; i < runes.length; i++) v.emit({ kind: "glyph", glyph: runes[i] as string, x: me.x + Math.cos((i / runes.length) * TAU) * 46, y: me.y - 20 + Math.sin((i / runes.length) * TAU) * 46, vy: -20, life: 0.9, size: 12, col: PAL.soul, delay: 0.05 * i });
  const list = (s.foes.length ? s.foes : c.foes.map((p) => ({ p, i: -1 }))).slice().sort((a, b) => (a.p.x - b.p.x) * c.dir);
  const a = { x: me.x + 20 * c.dir, y: me.y - 24 }, last = list.length ? (list[list.length - 1] as { p: Pt }).p : mid, b = { x: last.x + 140 * c.dir, y: mid.y - 10 };
  const T0 = 0.45, DUR = 0.45, ang = Math.atan2(b.y - a.y, b.x - a.x);
  v.add(DUR + 0.4, "front", (g, k) => { const u = easeIn(seg(k, 0, DUR / (DUR + 0.4))), x = lerp(a.x, b.x, u), y = lerp(a.y, b.y, u), al = 1 - seg(k, 0.8, 1); line(g, a.x, a.y, x, y, 8, f.mid, al * 0.4); line(g, a.x, a.y, x, y, 2, WHITE as never, al * 0.8); sword(g, x, y, ang, 110, f, al, 6); }, { delay: T0 });
  list.forEach((x) => {
    const u = clamp01((x.p.x - a.x) / (b.x - a.x || 1)), d = T0 + DUR * Math.cbrt(u);
    v.at(d, () => { flare(v, x.p.x, x.p.y, 80, f, 0.3); shockRing(v, x.p.x, x.p.y, 6, 70, PAL.soul, 0.35, 4); burst(v, x.p.x, x.p.y, 12, { speed: 240, life: 0.45, size: 2.6, col: f }); v.hooks.shake(3, 90); if (x.i >= 0) c.land(x.i); });
  });
  v.at(T0 + DUR, () => { v.hooks.freeze(80); v.hooks.flash(0.25, "#fff0b0"); });
  blessAllies(c, s, T0 + DUR, f);
  return T0 + DUR + 1.0;
};

// 天叢雲・八岐嵐斬 (須佐之男) — a storm column wraps the target and four blade cuts flash through it
const susanoo: Recipe = (c) => {
  const v = c.v, s = split(c), f = XP.storm, me = c.from, t = s.foes.length ? (s.foes[0] as { p: Pt }).p : A(c.foes, 0), ft = foot(t);
  gather(v, me.x, me.y, 40, 14, 0.3, f, "wisp");
  v.add(1.5, "back", (g, k, ss) => {
    const grow = easeOut(seg(k, 0, 0.25)), a = grow * (1 - seg(k, 0.75, 1));
    for (let i = 0; i < 7; i++) { const y = ft.y - i * 26 * grow, r = (22 + i * 9) * grow; band(g, t.x + Math.sin(ss * 8 + i) * 6, y, r, r * 0.3, 3, i % 2 ? f.hot : f.mid, a * (0.9 - i * 0.08), ss * 9 + i, ss * 9 + i + 4.2); }
    glow(g, t.x, t.y, 80 * grow, f.mid, a * 0.4);
  }, { delay: 0.1 });
  every(v, 0.15, 1.2, 0.05, () => v.emit({ kind: "leaf", x: t.x + (v.rng.next() - 0.5) * 70, y: ft.y - v.rng.next() * 120, vx: (v.rng.next() - 0.5) * 120, vy: -60, life: 0.6, size: 5, col: f, rot: v.rng.next() * TAU, vr: 8 }));
  const cuts = [-0.5, 0.6, -1.1, 0.1];
  cuts.forEach((an, i) => {
    const d = 0.4 + i * 0.13;
    v.add(0.28, "front", (g, k) => { const L = 90, dx = Math.cos(an) * L, dy = Math.sin(an) * L, e = easeOut(seg(k, 0, 0.5)), al = 1 - seg(k, 0.4, 1); line(g, t.x - dx, t.y - dy, t.x - dx + 2 * dx * e, t.y - dy + 2 * dy * e, 9, f.mid, al * 0.6); line(g, t.x - dx, t.y - dy, t.x - dx + 2 * dx * e, t.y - dy + 2 * dy * e, 2.4, WHITE as never, al); }, { delay: d });
    v.at(d + 0.05, () => { v.hooks.shake(3 + i * 2, 100); flare(v, t.x, t.y, 60 + i * 12, f, 0.25); if (i === 3) { v.hooks.freeze(110); v.hooks.flash(0.3, "#dff6ff"); } });
  });
  landAll(c, s.foes, 0.66);
  blessAllies(c, s, 0.9, f);
  return 1.8;
};

// =============================================================== 幽冥
// 生死簿・黑洞吞魂 (十殿閻羅王) — a black hole opens over the enemy line, pulls their souls in and bursts into hellfire
const yanluo: Recipe = (c) => {
  const v = c.v, s = split(c), f = XP.void, me = c.from, mid = foeMid(c, s), hc = { x: mid.x, y: mid.y - 60 };
  gather(v, me.x, me.y, 44, 18, 0.35, f, "wisp");
  v.add(1.6, "back", (g, k, ss) => {
    const open = easeOut(seg(k, 0, 0.3)), a = open * (1 - seg(k, 0.7, 0.9));
    glow(g, hc.x, hc.y, 150 * open, f.mid, a * 0.6);
    for (let i = 0; i < 4; i++) band(g, hc.x, hc.y, (40 + i * 20) * open, (14 + i * 7) * open, 4 - i * 0.6, i % 2 ? PAL.soul.hot : f.hot, a * (0.95 - i * 0.15), -ss * (5 - i), -ss * (5 - i) + 4.5);
    g.save(); g.globalCompositeOperation = "source-over"; g.globalAlpha = a * 0.95; g.fillStyle = css(f.at(0)); g.beginPath(); g.ellipse(hc.x, hc.y, 28 * open, 10 * open, 0, 0, TAU); g.fill(); g.restore();
  });
  for (const p of c.foes) v.add(0.7, "front", (g, k, ss) => { const u = easeIn(k); ghost(g, lerp(p.x, hc.x, u), lerp(p.y - 20, hc.y, u), 1 - u * 0.6, PAL.soul, (1 - u) * 0.9, ss); }, { delay: 0.35 });
  v.at(1.05, () => {
    v.hooks.freeze(110); v.hooks.shake(10, 340); v.hooks.flash(0.35, "#e2c4ff");
    flare(v, hc.x, hc.y, 160, f, 0.5); shockRing(v, hc.x, hc.y, 10, 170, f, 0.5, 6);
    for (const p of c.foes) fireJet(v, p.x, foot(p).y, 0.7, 40, 120, f);
  });
  landAll(c, s.foes, 1.07, 0.03);
  blessAllies(c, s, 1.1, f);
  return 2.0;
};

// 雙生鎖魂鐵鏈 (黑白無常) — a black chain and a white chain shoot to the back row, snap tight and burn with soul fire
const wuchang: Recipe = (c) => {
  const v = c.v, s = split(c), me = c.from, dark = PAL.purple, light = PAL.soul;
  const list = s.foes.length ? s.foes : [{ p: A(c.foes, 0), i: -1 }];
  gather(v, me.x, me.y, 40, 16, 0.3, light, "wisp");
  list.forEach((x, n) => {
    const d = 0.2 + n * 0.08, a1 = { x: me.x + 10, y: me.y - 30 }, a2 = { x: me.x + 10, y: me.y - 6 };
    v.add(1.1, "front", (g, k, ss) => { const reach = easeOut(seg(k, 0, 0.35)), al = 1 - seg(k, 0.8, 1); chain(g, a1, { x: x.p.x, y: x.p.y - 14 }, reach, dark, al, ss * 6); chain(g, a2, { x: x.p.x, y: x.p.y + 6 }, reach, light, al, ss * 6 + 2); }, { delay: d });
    v.at(d + 0.4, () => { v.hooks.shake(5, 160); flare(v, x.p.x, x.p.y, 80, light, 0.35); burst(v, x.p.x, x.p.y, 14, { kind: "wisp", speed: 180, life: 0.6, size: 5, col: light, up: 40 }); });
    v.at(d + 0.62, () => { v.hooks.shake(7, 200); shockRing(v, x.p.x, x.p.y, 8, 80, dark, 0.4, 5); fireJet(v, x.p.x, foot(x.p).y, 0.6, 30, 90, light); if (x.i >= 0) c.land(x.i); });
    orbitStars(v, x.p, 1.4, d + 0.66, light);
  });
  blessAllies(c, s, 0.9, light);
  return 1.9;
};

// 真理天秤・沙暴處刑 (阿努比斯) — the scale of truth tips over the target and a sandstorm falls on it twice
const anubis: Recipe = (c) => {
  const v = c.v, s = split(c), f = XP.sand, me = c.from, t = s.foes.length ? (s.foes[0] as { p: Pt }).p : A(c.foes, 0), sp = { x: t.x, y: t.y - 120 };
  gather(v, me.x, me.y, 40, 16, 0.3, f, "mote");
  v.add(1.4, "front", (g, k) => {
    const a = Math.min(1, k * 6) * (1 - seg(k, 0.8, 1)), tilt = easeIO(seg(k, 0.25, 0.55)) * 0.35;
    glow(g, sp.x, sp.y, 50, f.mid, a * 0.6);
    g.save(); g.translate(sp.x, sp.y); g.globalCompositeOperation = "source-over"; g.globalAlpha = a; g.strokeStyle = css(f.hot); g.fillStyle = css(f.at(0.8)); g.lineWidth = 3;
    g.fillRect(-2, -16, 4, 44); g.rotate(tilt);
    g.beginPath(); g.moveTo(-44, 0); g.lineTo(44, 0); g.stroke();
    for (const sx of [-44, 44]) { g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx - 10, 22); g.moveTo(sx, 0); g.lineTo(sx + 10, 22); g.stroke(); g.beginPath(); g.ellipse(sx, 22, 13, 4, 0, 0, Math.PI); g.fill(); }
    g.restore();
  }, { delay: 0.05 });
  const hits = [0.75, 1.0];
  hits.forEach((d, i) => {
    every(v, d - 0.2, d + 0.1, 0.02, () => v.emit({ kind: "smoke", x: t.x + (v.rng.next() - 0.5) * 80, y: t.y - 100 + v.rng.next() * 40, vy: 220, vx: (v.rng.next() - 0.5) * 40, life: 0.5, size: 14, col: f }));
    v.at(d, () => { v.hooks.shake(6 + i * 4, 200); flare(v, t.x, t.y, 90 + i * 30, f, 0.35); floorRing(v, t.x, foot(t).y, 8, 100 + i * 20, f, 0.6, 6); burst(v, t.x, foot(t).y, 18, { kind: "smoke", speed: 160, life: 0.7, size: 10, col: f, a0: Math.PI, a1: TAU }); if (i === 1) { v.hooks.freeze(110); v.hooks.flash(0.3, "#fff0c8"); } });
  });
  landAll(c, s.foes, hits[0] as number);
  shieldDome(v, me, PAL.gold, 1.0, 1.0, 36, 48);
  landAll(c, s.allies, 1.05);
  return 1.9;
};

// =============================================================== 妖界
// 妙爾尼爾迴旋轟 (雷神・索爾) — the hammer flies through the enemy line with lightning and comes back to his hand
const thor: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.thunder, me = c.from;
  const list = (s.foes.length ? s.foes : c.foes.map((p) => ({ p, i: -1 }))).slice().sort((a, b) => a.p.y - b.p.y);
  gather(v, me.x, me.y, 40, 16, 0.3, f, "spark");
  const path: Pt[] = [{ x: me.x + 16, y: me.y - 20 }, ...list.map((x) => x.p), { x: me.x + 16, y: me.y - 20 }];
  const leg = 0.16; let t = 0.25;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i] as Pt, b = path[i + 1] as Pt, d = t;
    travel(v, a, b, leg, 24, (x, y) => { v.emit({ kind: "spark", x, y, vx: (v.rng.next() - 0.5) * 60, vy: (v.rng.next() - 0.5) * 60, life: 0.25, size: 2.4, col: f }); }, () => {}, d);
    v.add(leg, "front", (g, k, ss) => { const x = lerp(a.x, b.x, k), y = lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * 24; hammer(g, x, y, ss * 22, 0.42, PAL.grey, 1, 0.6); glow(g, x, y, 30, f.mid, 0.6); }, { delay: d });
    const hit = list[i];
    if (hit) v.at(d + leg, () => {
      const pts = jag(v.rng, hit.p.x, hit.p.y - 90, hit.p.x, hit.p.y, 7, 12);
      v.add(0.25, "front", (g, k) => { polyline(g, pts, 7, f.mid, (1 - k) * 0.5); polyline(g, pts, 2.4, f.hot, 1 - k); });
      v.hooks.shake(4, 110); flare(v, hit.p.x, hit.p.y, 80, f, 0.3); burst(v, hit.p.x, hit.p.y, 12, { speed: 240, life: 0.45, size: 2.4, col: f });
      if (hit.i >= 0) c.land(hit.i);
    });
    t += leg;
  }
  v.at(t, () => { v.hooks.flash(0.2, "#fffbc0"); flare(v, me.x, me.y, 60, f, 0.35); });
  const main = list[0];
  if (main) orbitStars(v, main.p, 1.2, 0.4, f);
  shieldDome(v, me, PAL.cyan, t, 1.2, 38, 50);
  landAll(c, s.allies, t + 0.05);
  return t + 1.0;
};

// 蠻牛裂地衝鋒 (平天大聖・牛魔王) — he charges, the ground splits toward the enemy line and erupts in fire
const niumowang: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.fire, me = c.from, mid = foeMid(c, s), ft = foot(mid);
  gather(v, me.x, me.y, 40, 16, 0.3, f, "ember"); floorRing(v, me.x, foot(me).y, 8, 70, PAL.bronze, 0.5, 5);
  c.dash?.({ x: lerp(me.x, mid.x, 0.5), y: me.y }, 300);
  every(v, 0.05, 0.4, 0.03, () => v.emit({ kind: "smoke", x: me.x + (v.rng.next() - 0.5) * 30, y: foot(me).y, vx: -60 * c.dir, vy: -20, life: 0.6, size: 12, col: PAL.bronze }));
  const crack = jag(v.rng, me.x + 20 * c.dir, foot(me).y, mid.x + 90 * c.dir, ft.y, 14, 10);
  v.add(1.2, "back", (g, k) => { const n = Math.max(2, Math.ceil(crack.length * easeOut(seg(k, 0, 0.35)))); const pts = crack.slice(0, n); const a = 1 - seg(k, 0.7, 1); polyline(g, pts, 8, f.mid, a * 0.6); polyline(g, pts, 3, f.hot, a); polyline(g, pts, 1.2, WHITE as never, a); }, { delay: 0.25 });
  v.at(0.62, () => {
    v.hooks.freeze(100); v.hooks.shake(11, 360); v.hooks.flash(0.3, "#ffd890");
    floorRing(v, mid.x, ft.y, 14, 190, f, 0.7, 8);
    for (const p of c.foes) { fireJet(v, p.x, foot(p).y, 0.6, 40, 130, f); burst(v, p.x, foot(p).y, 10, { kind: "shard", speed: 200, life: 0.7, size: 4, col: PAL.bronze, a0: Math.PI, a1: TAU }); }
  });
  landAll(c, s.foes, 0.64, 0.03);
  shieldDome(v, me, PAL.bronze, 0.8, 1.3, 42, 56);
  landAll(c, s.allies, 0.85);
  return 1.9;
};

// 干戚裂空斬 (戰神・刑天) — two axe strokes tear the air across the enemy line; blood light flows back to him
const xingtian: Recipe = (c) => {
  const v = c.v, s = split(c), f = PAL.blood, me = c.from, mid = foeMid(c, s);
  gather(v, me.x, me.y, 40, 16, 0.3, f, "ember");
  const cuts = [{ d: 0.3, a0: -2.6, a1: -0.2 }, { d: 0.6, a0: 2.6, a1: 0.2 }];
  cuts.forEach((q, i) => {
    v.add(0.5, "front", (g, k) => { const e = easeOut(seg(k, 0, 0.35)); crescent(g, mid.x, mid.y - 10, 150, q.a0, lerp(q.a0, q.a1, e), 26, f, 1 - seg(k, 0.45, 1)); }, { delay: q.d });
    v.at(q.d + 0.14, () => {
      v.hooks.shake(7 + i * 4, 200); if (i === 1) { v.hooks.freeze(120); v.hooks.flash(0.3, "#ffb0b0"); }
      for (const p of c.foes) { flare(v, p.x, p.y, 70, f, 0.3); burst(v, p.x, p.y, 10, { kind: "drop", speed: 200, life: 0.6, size: 3, col: f }); }
    });
  });
  // the tear in the air stays a moment between the two strokes
  v.add(0.9, "back", (g, k) => { const a = bump(k) * 0.9; line(g, mid.x - 160, mid.y - 30, mid.x + 160, mid.y + 10, 14, PAL.purple.mid, a * 0.5); line(g, mid.x - 160, mid.y - 30, mid.x + 160, mid.y + 10, 3, WHITE as never, a); }, { delay: 0.45 });
  for (const p of c.foes) travel(v, p, head(me), 0.5, 40, (x, y) => v.emit({ kind: "mote", x, y, life: 0.3, size: 3.5, col: f }), () => {}, 0.9);
  v.at(1.4, () => healBloom(v, me, f, 0, 0.8));
  landAll(c, s.foes, 0.44, 0.03);
  landAll(c, s.allies, 1.4);
  return 2.0;
};

// 傾城九尾幻焰 (九尾妖后・妲己) — nine fox fires fan out behind her like tails and fall on the enemy line
const daji: Recipe = (c) => {
  const v = c.v, s = split(c), f = XP.fox, me = c.from;
  const list = s.foes.length ? s.foes : c.foes.map((p) => ({ p, i: -1 }));
  gather(v, me.x, me.y, 44, 18, 0.35, f, "petal");
  const tails = 9, T0 = 0.15;
  v.add(0.75, "back", (g, k, ss) => {
    const open = easeOut(seg(k, 0, 0.5)), a = open * (1 - seg(k, 0.8, 1));
    for (let i = 0; i < tails; i++) { const an = Math.PI + (i - (tails - 1) / 2) * 0.22 * open; const pts: Pt[] = []; for (let j = 0; j <= 8; j++) { const u = j / 8; pts.push({ x: me.x + Math.cos(an) * u * 90 * c.dir, y: me.y - 10 + Math.sin(an) * u * 90 + Math.sin(ss * 6 + i + u * 3) * 6 }); } taper(g, pts, 6, 1, css(f.mid, a * 0.7)); }
  }, { delay: T0 });
  let lastHit = 0;
  for (let i = 0; i < tails; i++) {
    const x = list[i % list.length] as { p: Pt; i: number }, d = T0 + 0.5 + i * 0.07, a = { x: me.x - 40 * c.dir, y: me.y - 60 + (i - 4) * 10 }, b = { x: x.p.x + (v.rng.next() - 0.5) * 20, y: x.p.y };
    lastHit = Math.max(lastHit, d + 0.35);
    v.add(0.35, "front", (g, k, ss) => { const xx = lerp(a.x, b.x, k), yy = lerp(a.y, b.y, k) - Math.sin(k * Math.PI) * 60; glow(g, xx, yy, 20, f.mid, 0.9); ghost(g, xx, yy, 0.9, f, 0.9, ss); }, { delay: d });
    v.at(d + 0.35, () => { flare(v, b.x, b.y, 60, f, 0.3); burst(v, b.x, b.y, 8, { kind: "petal", speed: 160, life: 0.6, size: 5, col: f }); v.hooks.shake(2, 80); });
  }
  v.at(lastHit, () => { v.hooks.flash(0.22, "#ffd0ee"); for (const x of list) fireJet(v, x.p.x, foot(x.p).y, 0.5, 30, 90, f); });
  landAll(c, s.foes, T0 + 0.85, 0.05);
  blessAllies(c, s, lastHit, f);
  return lastHit + 0.9;
};

export const RECIPES_X: Record<string, Recipe> = {
  s_nezha_a: nezha, s_guanyu_a: guanyu, s_mazu_a: mazu, s_zeus_a: zeus, s_amaterasu_a: amaterasu,
  s_wukong_a: wukong, s_guanyin_a: guanyin, s_dizang_a: dizang, s_athena_a: athena,
  s_laojun_a: laojun, s_tongtian_a: tongtian, s_odin_a: odin, s_susanoo_a: susanoo,
  s_yanluo_a: yanluo, s_wuchang_a: wuchang, s_anubis_a: anubis,
  s_thor_a: thor, s_niumowang_a: niumowang, s_xingtian_a: xingtian, s_daji_a: daji,
};

/** every 2D skill recipe: the 16 original heroes plus the 20 cross-pantheon ones */
export const ALL_RECIPES: Record<string, Recipe> = { ...RECIPES, ...RECIPES_X };
