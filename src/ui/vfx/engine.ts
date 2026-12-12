// Divine VFX engine — a small canvas 2D effects runtime for the battle scene.
//
// Method borrowed from patch-gg/pixelfx (MIT; https://github.com/patch-gg/pixelfx): effects are choreographed in
// phases (charge -> white release -> spread -> linger), light is a separate ADDITIVE pass, every effect takes a
// colour ramp (dark -> bright) so one recipe can be recoloured, and randomness is seeded so a frame is reproducible.
// No pixelfx code or art is used here: pixel-art dithering would clash with our smooth anime line art, so everything
// is drawn smooth with pre-rendered glow sprites. All of this is presentation only; it never touches the simulation.

export type RGB = readonly [number, number, number];
export type G2 = CanvasRenderingContext2D;
export interface Pt { x: number; y: number }

export const WHITE: RGB = [255, 255, 255];
export const rgb = (h: string): RGB => {
  const n = parseInt(h.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const mixc = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
export const css = (c: RGB, a = 1): string => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const easeOut = (k: number) => 1 - (1 - k) * (1 - k) * (1 - k);
export const easeIn = (k: number) => k * k * k;
export const easeIO = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
export const bump = (k: number) => Math.sin(clamp(k) * Math.PI);

/** colour ramp, dark -> bright */
export class Ramp {
  constructor(readonly stops: RGB[]) {}
  at(k: number): RGB {
    const n = this.stops.length - 1;
    const f = clamp(k) * n, i = Math.min(n - 1, Math.floor(f));
    if (n === 0) return this.stops[0] as RGB;
    return mixc(this.stops[i] as RGB, this.stops[i + 1] as RGB, f - i);
  }
  get mid(): RGB { return this.at(0.6); }
  get hot(): RGB { return this.at(0.9); }
}
export const ramp = (...hex: string[]) => new Ramp(hex.map(rgb));

/** seeded rng (mulberry32) so a recipe plays the same way every time */
export class FxRng {
  constructor(private s: number) { this.s = s >>> 0; }
  next(): number { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = this.s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  pick<T>(a: readonly T[]): T { return a[Math.floor(this.next() * a.length)] as T; }
}

// ---------------------------------------------------------------- pre-rendered glow sprites
const glows = new Map<string, HTMLCanvasElement>();
function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = w; c.height = h; return c;
}
export function glowSprite(c: RGB): HTMLCanvasElement {
  const key = `${c[0] >> 3},${c[1] >> 3},${c[2] >> 3}`;
  let s = glows.get(key);
  if (s) return s;
  s = makeCanvas(64, 64);
  const g = s.getContext("2d") as G2;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, css(mixc(c, WHITE, 0.6), 0.95));
  grad.addColorStop(0.16, css(mixc(c, WHITE, 0.25), 0.62));
  grad.addColorStop(0.42, css(c, 0.22));
  grad.addColorStop(1, css(c, 0));
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  glows.set(key, s);
  return s;
}
const softs = new Map<string, HTMLCanvasElement>();
/** flat-coloured soft puff (smoke, mist): the colour itself, never mixed toward white */
function softSprite(c: RGB): HTMLCanvasElement {
  const key = `${c[0] >> 3},${c[1] >> 3},${c[2] >> 3}`;
  let s = softs.get(key);
  if (s) return s;
  s = makeCanvas(64, 64);
  const g = s.getContext("2d") as G2;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, css(c, 0.9)); grad.addColorStop(0.5, css(c, 0.4)); grad.addColorStop(1, css(c, 0));
  g.fillStyle = grad; g.fillRect(0, 0, 64, 64);
  softs.set(key, s);
  return s;
}

export function glow(g: G2, x: number, y: number, r: number, c: RGB, a = 1): void {
  if (a <= 0.003 || r <= 0.5) return;
  const op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter"; g.globalAlpha = Math.min(1, a);
  g.drawImage(glowSprite(c), x - r, y - r, r * 2, r * 2);
  g.globalCompositeOperation = op;
}

// ---------------------------------------------------------------- shape helpers (additive unless noted)
/** ellipse ring seen on a tilted plane; a0..a1 selects the far half (PI..2PI) or near half (0..PI) */
export function band(g: G2, x: number, y: number, rx: number, ry: number, w: number, c: RGB, a: number, a0 = 0, a1 = Math.PI * 2): void {
  if (a <= 0.003 || rx <= 0.5) return;
  const op = g.globalCompositeOperation; g.globalCompositeOperation = "lighter";
  g.globalAlpha = Math.min(1, a); g.strokeStyle = css(c); g.lineWidth = w;
  g.beginPath(); g.ellipse(x, y, rx, ry, 0, a0, a1); g.stroke();
  g.globalCompositeOperation = op;
}
export function line(g: G2, x0: number, y0: number, x1: number, y1: number, w: number, c: RGB, a: number): void {
  if (a <= 0.003) return;
  const op = g.globalCompositeOperation; g.globalCompositeOperation = "lighter";
  g.globalAlpha = Math.min(1, a); g.strokeStyle = css(c); g.lineWidth = w; g.lineCap = "round";
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
  g.globalCompositeOperation = op;
}
/** 4-point star glint */
export function star4(g: G2, x: number, y: number, r: number, c: RGB, a: number, rot = 0): void {
  if (a <= 0.003 || r <= 0.5) return;
  g.save(); g.globalCompositeOperation = "lighter";
  g.globalAlpha = Math.min(1, a); g.fillStyle = css(c);
  g.translate(x, y); g.rotate(rot);
  g.beginPath();
  g.moveTo(0, -r); g.quadraticCurveTo(r * 0.12, -r * 0.12, r, 0); g.quadraticCurveTo(r * 0.12, r * 0.12, 0, r);
  g.quadraticCurveTo(-r * 0.12, r * 0.12, -r, 0); g.quadraticCurveTo(-r * 0.12, -r * 0.12, 0, -r); g.fill();
  g.restore();
}
/** jagged lightning path between two points */
export function jag(rng: FxRng, x0: number, y0: number, x1: number, y1: number, n = 9, amp = 14): Pt[] {
  const pts: Pt[] = [{ x: x0, y: y0 }];
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
  for (let i = 1; i < n; i++) {
    const k = i / n, o = (rng.next() - 0.5) * 2 * amp * (1 - Math.abs(k - 0.5) * 0.6);
    pts.push({ x: x0 + dx * k + nx * o, y: y0 + dy * k + ny * o });
  }
  pts.push({ x: x1, y: y1 });
  return pts;
}
export function polyline(g: G2, pts: Pt[], w: number, c: RGB, a: number): void {
  if (a <= 0.003 || pts.length < 2) return;
  const op = g.globalCompositeOperation; g.globalCompositeOperation = "lighter";
  g.globalAlpha = Math.min(1, a); g.strokeStyle = css(c); g.lineWidth = w; g.lineCap = "round"; g.lineJoin = "round";
  g.beginPath(); g.moveTo((pts[0] as Pt).x, (pts[0] as Pt).y);
  for (let i = 1; i < pts.length; i++) g.lineTo((pts[i] as Pt).x, (pts[i] as Pt).y);
  g.stroke();
  g.globalCompositeOperation = op;
}
/** variable-width stroke: width eases w0 -> w1 along the path, drawn as a filled strip */
export function taper(g: G2, pts: Pt[], w0: number, w1: number, fill: string | CanvasGradient, a = 1, mid = 0): void {
  if (pts.length < 2 || a <= 0.003) return;
  const L: Pt[] = [], R: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i] as Pt, q = pts[Math.min(pts.length - 1, i + 1)] as Pt, o = pts[Math.max(0, i - 1)] as Pt;
    const dx = q.x - o.x, dy = q.y - o.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
    const k = i / (pts.length - 1), w = (lerp(w0, w1, k) + mid * Math.sin(k * Math.PI)) / 2;
    L.push({ x: p.x + nx * w, y: p.y + ny * w }); R.push({ x: p.x - nx * w, y: p.y - ny * w });
  }
  g.globalAlpha = Math.min(1, a); g.fillStyle = fill;
  g.beginPath(); g.moveTo((L[0] as Pt).x, (L[0] as Pt).y);
  for (const p of L) g.lineTo(p.x, p.y);
  for (let i = R.length - 1; i >= 0; i--) g.lineTo((R[i] as Pt).x, (R[i] as Pt).y);
  g.closePath(); g.fill();
}

// ---------------------------------------------------------------- particles
export type PKind = "spark" | "mote" | "ember" | "smoke" | "star" | "petal" | "feather" | "glyph" | "drop" | "wisp" | "leaf" | "shard";
export interface PSpec {
  kind: PKind; x: number; y: number; vx?: number; vy?: number; ax?: number; ay?: number; drag?: number;
  life: number; size: number; size1?: number; col: Ramp; delay?: number; rot?: number; vr?: number;
  sway?: number; glyph?: string; layer?: "back" | "front"; a?: number; floorY?: number;
}
interface Particle extends Required<Omit<PSpec, "glyph" | "layer" | "floorY">> { glyph: string; layer: "back" | "front"; floorY: number; age: number; trail: Pt[]; ph: number }

interface Item { t0: number; dur: number; layer: "back" | "front"; blend: "lighter" | "source-over"; draw: (g: G2, k: number, s: number) => void }
interface Timer { at: number; fn: () => void }

export interface VfxHooks {
  shake: (px: number, ms: number) => void;
  flash: (alpha: number, color?: string) => void;
  freeze: (ms: number) => void;
}

const MAX_PARTS = 900;

export class Vfx {
  t = 0;
  quality = 1;
  rng = new FxRng(1);
  private gb: G2 | null = null; private gf: G2 | null = null;
  private w = 0; private h = 0; private dpr = 1;
  private parts: Particle[] = [];
  private items: Item[] = [];
  private timers: Timer[] = [];
  hooks: VfxHooks = { shake: () => {}, flash: () => {}, freeze: () => {} };

  /** w / h are in LOGICAL px; `dpr` is the combined canvas-pixels-per-logical-px factor (device ratio x stage scale) */
  attach(back: G2, front: G2, w: number, h: number, dpr = 1): void { this.gb = back; this.gf = front; this.w = w; this.h = h; this.dpr = dpr; }

  // ambient drifting lights (spirit motes / embers / petals): a cheap separate layer, never counted as "busy"
  private amb: Array<{ x: number; y: number; vx: number; vy: number; r: number; ph: number; life: number; age: number }> = [];
  private ambCol: Ramp | null = null; private ambRate = 0; private ambAcc = 0; private ambRise = -1;
  /** rate = lights per second; rise < 0 floats up (spirit motes), > 0 falls (petals / snow) */
  setAmbient(col: Ramp | null, rate = 6, rise = -1): void { this.ambCol = col; this.ambRate = rate; this.ambRise = rise; if (!col) this.amb = []; }
  private updateAmbient(dt: number): void {
    if (this.ambCol && this.w > 8 && this.h > 8) {
      this.ambAcc += dt * this.ambRate * this.quality;
      while (this.ambAcc >= 1 && this.amb.length < 70) {
        this.ambAcc -= 1;
        const fall = this.ambRise > 0;
        this.amb.push({ x: this.rng.range(0, this.w), y: fall ? this.rng.range(-10, this.h * 0.3) : this.rng.range(this.h * 0.45, this.h * 1.02), vx: this.rng.range(-8, 8) + (fall ? 10 : 0), vy: (fall ? 1 : -1) * this.rng.range(10, 28), r: this.rng.range(2, 5.5), ph: this.rng.range(0, 6.28), life: this.rng.range(5, 10), age: 0 });
      }
      if (this.ambAcc > 3) this.ambAcc = 0;
    }
    for (let i = this.amb.length - 1; i >= 0; i--) {
      const m = this.amb[i] as (typeof this.amb)[number];
      m.age += dt; m.x += (m.vx + Math.sin(m.age * 1.3 + m.ph) * 9) * dt; m.y += m.vy * dt;
      if (m.age >= m.life || m.y < -20 || m.y > this.h + 20) this.amb.splice(i, 1);
    }
  }
  private drawAmbient(g: G2): void {
    if (!this.ambCol) return;
    for (const m of this.amb) {
      const k = m.age / m.life, a = Math.min(1, k * 5, (1 - k) * 3) * (0.55 + 0.45 * Math.sin(m.age * 3 + m.ph));
      glow(g, m.x, m.y, m.r * 3.2, this.ambCol.at(0.55 + 0.3 * Math.sin(m.ph)), a * 0.55);
    }
  }
  get busy(): boolean { return this.parts.length + this.items.length + this.timers.length > 0; }
  clear(): void { this.parts = []; this.items = []; this.timers = []; }
  seed(n: number): void { this.rng = new FxRng(n); }

  at(delay: number, fn: () => void): void {
    if (delay <= 0) fn(); else this.timers.push({ at: this.t + delay, fn });
  }
  add(dur: number, layer: "back" | "front", draw: (g: G2, k: number, s: number) => void, opt: { delay?: number; blend?: "lighter" | "source-over" } = {}): void {
    this.items.push({ t0: this.t + (opt.delay ?? 0), dur, layer, blend: opt.blend ?? "lighter", draw });
  }
  emit(p: PSpec): void {
    if (this.parts.length >= MAX_PARTS) return;
    this.parts.push({
      kind: p.kind, x: p.x, y: p.y, vx: p.vx ?? 0, vy: p.vy ?? 0, ax: p.ax ?? 0, ay: p.ay ?? 0, drag: p.drag ?? 0,
      life: p.life, size: p.size, size1: p.size1 ?? p.size, col: p.col, delay: p.delay ?? 0, rot: p.rot ?? 0, vr: p.vr ?? 0,
      sway: p.sway ?? 0, glyph: p.glyph ?? "", layer: p.layer ?? "front", a: p.a ?? 1, floorY: p.floorY ?? 0, age: 0, trail: [], ph: this.rng.next() * 6.28,
    });
  }
  private density = 1;
  private flares: Array<{ x: number; y: number; t: number }> = [];
  /** number of additive items alive right now (a rough measure of how much light is on screen) */
  get load(): number { let n = 0; for (const it of this.items) if (it.blend === "lighter" && this.t - it.t0 < it.dur) n++; return n; }
  /** 0..1 multiplier for a new flare at (x,y): 1 on a quiet screen, lower when busy or when stacking on a recent flare */
  lightBudget(x: number, y: number): number {
    this.flares = this.flares.filter((f) => this.t - f.t < 0.3);
    const near = this.flares.filter((f) => Math.abs(f.x - x) < 34 && Math.abs(f.y - y) < 34).length;
    const busy = Math.max(0, this.load - 8);
    this.flares.push({ x, y, t: this.t });
    return Math.max(0.15, 1 / (1 + 0.35 * near) / (1 + 0.04 * busy));
  }
  /** scaled particle count (3x speed / mobile / low quality) */
  n(count: number): number { return Math.max(1, Math.round(count * this.quality)); }

  update(dt: number): void {
    this.t += dt;
    this.updateAmbient(dt);
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i] as Timer;
      if (tm.at <= this.t) { this.timers.splice(i, 1); tm.fn(); }
    }
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i] as Particle;
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.age += dt;
      if (p.age >= p.life) { this.parts.splice(i, 1); continue; }
      const d = Math.exp(-p.drag * dt);
      p.vx = (p.vx + p.ax * dt) * d; p.vy = (p.vy + p.ay * dt) * d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      // pixelfx-style floor bounce for simulated debris shards
      if (p.floorY > 0 && p.y >= p.floorY && p.vy > 0) {
        p.y = p.floorY; p.vy = -p.vy * 0.48; p.vx *= 0.72; p.vr *= 0.7;
      }
      if (p.kind === "wisp") { p.trail.push({ x: p.x, y: p.y }); if (p.trail.length > 9) p.trail.shift(); }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i] as Item;
      if (this.t - it.t0 >= it.dur) this.items.splice(i, 1);
    }
  }

  draw(): void {
    const gb = this.gb, gf = this.gf; if (!gb || !gf || this.w < 8 || this.h < 8 || gb.canvas.width === 0 || gf.canvas.width === 0) return;
    for (const g of [gb, gf]) {
      g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h);
    }
    // many particles at once (several AoE skills overlapping) add up to white: dim each one as the crowd grows
    this.drawAmbient(gb);
    this.density = 1 / (1 + Math.max(0, this.parts.length - 160) / 260);
    for (const layer of ["back", "front"] as const) {
      const g = layer === "back" ? gb : gf;
      for (const it of this.items) {
        if (it.layer !== layer) continue;
        const s = this.t - it.t0; if (s < 0 || s >= it.dur) continue;
        g.save(); g.globalCompositeOperation = it.blend; it.draw(g, s / it.dur, s); g.restore();
      }
      g.save(); g.globalCompositeOperation = "lighter";
      for (const p of this.parts) if (p.layer === layer && p.delay <= 0 && p.kind !== "smoke") this.drawPart(g, p);
      g.globalCompositeOperation = "source-over";
      for (const p of this.parts) if (p.layer === layer && p.delay <= 0 && p.kind === "smoke") this.drawPart(g, p);
      g.restore();
    }
    this.bloom(gf);
  }

  /** cheap bloom: shrink the light layer twice, then add it back enlarged, so bright things get a soft halo */
  private bloom(g: G2): void {
    if (this.quality < 0.5 || typeof document === "undefined" || this.items.length + this.parts.length === 0 || g.canvas.width < 8 || g.canvas.height < 8) return;
    const w1 = Math.max(8, this.w >> 2), h1 = Math.max(8, this.h >> 2);
    if (!this.b1 || this.b1.width !== w1) { this.b1 = makeCanvas(w1, h1); this.b2 = makeCanvas(w1 >> 1, h1 >> 1); }
    const b2 = this.b2 as HTMLCanvasElement;
    const c1 = this.b1.getContext("2d") as G2, c2 = b2.getContext("2d") as G2;
    c1.globalCompositeOperation = "source-over"; c1.clearRect(0, 0, w1, h1); c1.drawImage(g.canvas, 0, 0, w1, h1);
    c2.globalCompositeOperation = "source-over"; c2.clearRect(0, 0, w1 >> 1, h1 >> 1); c2.drawImage(this.b1, 0, 0, w1 >> 1, h1 >> 1);
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "lighter"; g.imageSmoothingEnabled = true;
    const k = 1 / (1 + 0.05 * Math.max(0, this.load - 8)); // less halo when many lights overlap
    g.globalAlpha = 0.2 * k; g.drawImage(b2, 0, 0, g.canvas.width, g.canvas.height);
    g.globalAlpha = 0.09 * k; g.drawImage(this.b1, 0, 0, g.canvas.width, g.canvas.height);
    g.restore();
  }
  private b1: HTMLCanvasElement | null = null; private b2: HTMLCanvasElement | null = null;

  private drawPart(g: G2, p: Particle): void {
    const k = p.age / p.life, fade = Math.min(1, (1 - k) * 2.2, k * 14 + 0.25) * p.a * this.density;
    const size = lerp(p.size, p.size1, k);
    switch (p.kind) {
      case "spark": {
        const c = p.col.at(1 - k * 0.8), sp = Math.hypot(p.vx, p.vy), l = Math.min(26, 2 + sp * 0.045);
        const ux = sp > 1 ? p.vx / sp : 0, uy = sp > 1 ? p.vy / sp : 0;
        g.globalAlpha = fade; g.lineCap = "round";
        g.strokeStyle = css(c); g.lineWidth = size;
        g.beginPath(); g.moveTo(p.x - ux * l, p.y - uy * l); g.lineTo(p.x, p.y); g.stroke();
        g.strokeStyle = css(mixc(c, WHITE, 0.7)); g.lineWidth = Math.max(0.8, size * 0.45);
        g.beginPath(); g.moveTo(p.x - ux * l * 0.5, p.y - uy * l * 0.5); g.lineTo(p.x, p.y); g.stroke();
        glow(g, p.x, p.y, size * 3.2, c, fade * 0.55);
        break;
      }
      case "mote": glow(g, p.x, p.y, size * (1.4 - k * 0.5), p.col.at(0.7), fade); break;
      case "ember": glow(g, p.x, p.y, size * (1.25 - k * 0.6), p.col.at(0.12 + 0.72 * (1 - k)), fade * 0.8); break;
      case "star": {
        const tw = 0.55 + 0.45 * Math.sin(p.age * 14 + p.ph), c = p.col.at(0.9);
        star4(g, p.x, p.y, size * tw * (1 - k * 0.4), c, fade, p.rot);
        glow(g, p.x, p.y, size * 1.6, p.col.at(0.6), fade * 0.5);
        break;
      }
      case "smoke": {
        const c = p.col.at(0.25 + 0.3 * (1 - k)), r = size * (0.7 + k * 0.7);
        g.globalAlpha = fade * 0.5; g.drawImage(softSprite(c), p.x - r, p.y - r, r * 2, r * 2);
        break;
      }
      case "petal": case "leaf": case "feather": {
        const c = p.col.at(0.45 + 0.4 * (1 - k)), sx = Math.sin(p.age * 5 + p.ph) * p.sway;
        const flip = Math.cos(p.age * 6 + p.ph), len = p.kind === "feather" ? size * 2.4 : size * 1.6;
        g.save(); g.translate(p.x + sx, p.y); g.rotate(p.rot); g.scale(1, Math.max(0.15, Math.abs(flip)));
        g.globalAlpha = fade * 0.9; g.fillStyle = css(c);
        g.beginPath(); g.moveTo(-len / 2, 0); g.quadraticCurveTo(0, -size * 0.62, len / 2, 0); g.quadraticCurveTo(0, size * 0.62, -len / 2, 0); g.fill();
        g.globalAlpha = fade * 0.7; g.strokeStyle = css(mixc(c, WHITE, 0.7)); g.lineWidth = 1;
        g.beginPath(); g.moveTo(-len / 2, 0); g.lineTo(len / 2, 0); g.stroke();
        g.restore();
        glow(g, p.x + sx, p.y, size * 1.6, c, fade * 0.3);
        break;
      }
      case "drop": {
        const c = p.col.at(0.7), sp = Math.hypot(p.vx, p.vy), ux = sp > 1 ? p.vx / sp : 0, uy = sp > 1 ? p.vy / sp : 1;
        g.globalAlpha = fade; g.strokeStyle = css(c); g.lineWidth = size; g.lineCap = "round";
        g.beginPath(); g.moveTo(p.x - ux * size * 2.4, p.y - uy * size * 2.4); g.lineTo(p.x, p.y); g.stroke();
        g.strokeStyle = css(WHITE); g.lineWidth = Math.max(0.7, size * 0.35);
        g.beginPath(); g.moveTo(p.x - ux * size, p.y - uy * size); g.lineTo(p.x, p.y); g.stroke();
        break;
      }
      case "glyph": {
        const c = p.col.at(0.85);
        glow(g, p.x, p.y, size * 1.5, p.col.at(0.5), fade * 0.7);
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.globalAlpha = fade; g.fillStyle = css(mixc(c, WHITE, 0.4));
        g.font = `900 ${size}px "Noto Serif TC","PMingLiU",serif`; g.textAlign = "center"; g.textBaseline = "middle";
        g.fillText(p.glyph, 0, 0); g.restore();
        break;
      }
      case "wisp": {
        const c = p.col.at(0.75);
        for (let i = 0; i < p.trail.length; i++) {
          const q = p.trail[i] as Pt, f = (i + 1) / p.trail.length;
          glow(g, q.x, q.y, size * (0.3 + f * 0.9), c, fade * f * 0.55);
        }
        glow(g, p.x, p.y, size * 1.5, p.col.at(0.9), fade);
        break;
      }
      case "shard": {
        const c = p.col.at(0.85 - k * 0.55);
        g.save(); g.translate(p.x, p.y); g.rotate(p.rot);
        g.globalAlpha = fade; g.fillStyle = css(c);
        g.beginPath(); g.moveTo(0, -size * 1.5); g.lineTo(size * 0.65, 0); g.lineTo(0, size * 1.5); g.lineTo(-size * 0.65, 0); g.closePath(); g.fill();
        g.fillStyle = css(mixc(c, WHITE, 0.75));
        g.beginPath(); g.moveTo(0, -size * 0.8); g.lineTo(size * 0.3, 0); g.lineTo(0, size * 0.8); g.lineTo(-size * 0.3, 0); g.closePath(); g.fill();
        g.restore();
        glow(g, p.x, p.y, size * 2.2, c, fade * 0.4);
        break;
      }
    }
  }
}

// ---------------------------------------------------------------- reusable emitters
export function burst(v: Vfx, x: number, y: number, n: number, o: { speed: number; life: number; size: number; col: Ramp; kind?: PKind; gy?: number; drag?: number; a0?: number; a1?: number; up?: number; floorY?: number }): void {
  const count = v.n(n);
  for (let i = 0; i < count; i++) {
    const a = lerp(o.a0 ?? 0, o.a1 ?? Math.PI * 2, v.rng.next()), sp = o.speed * (0.35 + v.rng.next() * 0.75);
    v.emit({ kind: o.kind ?? "spark", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (o.up ?? 0), ay: o.gy ?? 260, drag: o.drag ?? 1.4, life: o.life * (0.6 + v.rng.next() * 0.7), size: o.size * (0.6 + v.rng.next() * 0.8), col: o.col, rot: v.rng.next() * 6.28, vr: (v.rng.next() - 0.5) * 14, floorY: o.floorY });
  }
}
/** a lit flare: soft glow that blooms and dies, with a hot core */
export function flare(v: Vfx, x: number, y: number, r: number, col: Ramp, dur = 0.35, layer: "back" | "front" = "front", a = 1): void {
  // light budget: many casts at once (auto-cast) would add up to a white-out, so each flare dims when the screen is already
  // busy or when another flare was just placed on the same spot
  a *= v.lightBudget(x, y);
  if (a < 0.08) return;
  v.add(dur, layer, (g, k) => {
    const e = easeOut(k), f = (1 - k) * (1 - k) * a;
    glow(g, x, y, r * (0.25 + e * 0.7), col.mid, f * 0.85);
    glow(g, x, y, r * 0.38 * (1 - k * 0.5), col.hot, f * 0.6);
  });
}
/** ring that expands on the floor plane (flat ellipse), far half in `back`, near half in `front` */
export function floorRing(v: Vfx, x: number, y: number, r0: number, r1: number, col: Ramp, dur = 0.7, w = 5, a = 1, delay = 0): void {
  const draw = (half: "far" | "near") => (g: G2, k: number) => {
    const r = lerp(r0, r1, easeOut(k)), f = (1 - k) * a;
    const a0 = half === "far" ? Math.PI : 0, a1 = half === "far" ? Math.PI * 2 : Math.PI;
    band(g, x, y, r, r * 0.34, w * (1 - k * 0.6) + 1, col.mid, f * 0.55, a0, a1);
    band(g, x, y, r, r * 0.34, Math.max(1, w * 0.4 * (1 - k)), col.hot, f, a0, a1);
  };
  v.add(dur, "back", draw("far"), { delay }); v.add(dur, "front", draw("near"), { delay });
}
/** radial ring facing the camera (sound/shock ring) */
export function shockRing(v: Vfx, x: number, y: number, r0: number, r1: number, col: Ramp, dur = 0.5, w = 4, delay = 0): void {
  v.add(dur, "front", (g, k) => {
    const r = lerp(r0, r1, easeOut(k)), f = 1 - k;
    g.globalAlpha = f * 0.5; g.strokeStyle = css(col.mid); g.lineWidth = w * (1 - k * 0.5) + 2; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
    g.globalAlpha = f; g.strokeStyle = css(col.hot); g.lineWidth = Math.max(1, w * 0.45 * f); g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  }, { delay });
}
export function embers(v: Vfx, x: number, y: number, n: number, spread: number, col: Ramp, life = 1.1, up = 70): void {
  for (let i = 0; i < v.n(n); i++) {
    v.emit({ kind: "ember", x: x + (v.rng.next() - 0.5) * spread, y: y + v.rng.next() * 8, vx: (v.rng.next() - 0.5) * 20, vy: -up * (0.5 + v.rng.next()), ay: -8, drag: 0.6, life: life * (0.6 + v.rng.next() * 0.8), size: 2.5 + v.rng.next() * 3.5, col, delay: v.rng.next() * 0.25 });
  }
}
/** things gathering in toward a point */
export function gather(v: Vfx, x: number, y: number, r: number, n: number, dur: number, col: Ramp, kind: PKind = "mote"): void {
  for (let i = 0; i < v.n(n); i++) {
    const a = v.rng.next() * Math.PI * 2, rr = r * (0.7 + v.rng.next() * 0.6), life = dur * (0.55 + v.rng.next() * 0.45);
    v.emit({ kind, x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr * 0.8, vx: (-Math.cos(a) * rr) / life, vy: (-Math.sin(a) * rr * 0.8) / life, life, size: 3 + v.rng.next() * 3, col, delay: v.rng.next() * dur * 0.6 });
  }
}
