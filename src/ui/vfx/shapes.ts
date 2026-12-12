// Hand-drawn (procedural) divine props used by the skill recipes: phoenix, bell, hammer, lotus, bagua, mountain,
// vase, drum, lantern, cauldron, talisman, flying sword, brush, claw slash, dome. All drawn in local coordinates.
import { css, lerp, mixc, WHITE, glow, taper, clamp, type G2, type Pt, type Ramp, type RGB } from "./engine";

const TAU = Math.PI * 2;

/** glowing flying sword; (x,y) is the tip, it points along `ang` (radians), tail trails behind */
export function sword(g: G2, x: number, y: number, ang: number, len: number, col: Ramp, a = 1, w = 5): void {
  const c = col.mid, hot = col.hot;
  g.save(); g.translate(x, y); g.rotate(ang);
  glow(g, -len * 0.5, 0, len * 0.7, c, a * 0.45);
  g.globalCompositeOperation = "source-over";
  const grad = g.createLinearGradient(-len, 0, 0, 0);
  grad.addColorStop(0, css(c, 0)); grad.addColorStop(0.55, css(c, 0.85)); grad.addColorStop(1, css(mixc(hot, WHITE, 0.6), 1));
  g.globalAlpha = a; g.fillStyle = grad;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(-w * 1.1, -w * 0.5); g.lineTo(-len, -w * 0.2); g.lineTo(-len, w * 0.2); g.lineTo(-w * 1.1, w * 0.5); g.closePath(); g.fill();
  g.globalAlpha = a * 0.9; g.fillStyle = css(WHITE); g.beginPath(); g.moveTo(0, 0); g.lineTo(-len * 0.32, -w * 0.18); g.lineTo(-len * 0.32, w * 0.18); g.closePath(); g.fill();
  g.restore();
}

/** curved feather blade from (0,0) outwards, used by the phoenix */
function feather(g: G2, len: number, w: number, bend: number, c0: RGB, c1: RGB, a: number): void {
  const grad = g.createLinearGradient(0, 0, len, 0);
  grad.addColorStop(0, css(c0, a)); grad.addColorStop(1, css(c1, a * 0.85));
  g.fillStyle = grad;
  g.beginPath(); g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.5, -w - bend, len, bend * 0.4);
  g.quadraticCurveTo(len * 0.5, w * 0.3 - bend, 0, 0); g.fill();
}
/** phoenix seen from the side, facing right. flap 0..1 */
export function phoenix(g: G2, x: number, y: number, s: number, flap: number, a: number, col: Ramp): void {
  g.save(); g.translate(x, y); g.scale(s, s);
  const body = col.at(0.7), tip = col.at(0.35), hot = col.hot;
  glow(g, 0, 0, 70, col.mid, a * 0.55); glow(g, 0, 0, 36, hot, a * 0.45);
  g.globalCompositeOperation = "source-over";
  // tail streamers
  for (let i = 0; i < 5; i++) {
    g.save(); g.translate(-14, 6); g.rotate(Math.PI + (i - 2) * 0.17 + Math.sin(flap * TAU + i) * 0.07);
    feather(g, 62 + (i % 2) * 14, 7 - Math.abs(i - 2) * 0.8, 6 * (i - 2) * 0.3, mixc(col.at(0.55), WHITE, 0.2), tip, a * 0.8); g.restore();
  }
  // wings: two layers, flapping
  for (const layer of [0, 1]) {
    const up = Math.sin(flap * TAU + layer * 0.5) * 0.55 - 0.45 - layer * 0.12;
    for (let i = 0; i < 7; i++) {
      g.save(); g.translate(-2, -4); g.rotate(-Math.PI / 2 + up * (0.9 + i * 0.1) - 0.2 + i * 0.2 - layer * 0.1);
      feather(g, 30 + i * 6.5 - layer * 7, 8.5 - i * 0.55, -3, mixc(body, hot, 0.2 + i * 0.07), mixc(tip, body, layer ? 0.5 : 0), a * (layer ? 0.55 : 0.95)); g.restore();
    }
  }
  // body, neck, head, beak
  g.globalAlpha = a; g.fillStyle = css(mixc(body, WHITE, 0.25));
  g.beginPath(); g.ellipse(0, 2, 17, 8.5, -0.15, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(14, -6, 5, 8, 0.7, 0, TAU); g.fill();
  g.beginPath(); g.arc(21, -12, 5, 0, TAU); g.fill();
  g.fillStyle = css(hot); g.beginPath(); g.moveTo(25, -13); g.lineTo(33, -10.5); g.lineTo(25, -9); g.fill();
  for (let i = 0; i < 3; i++) { g.fillStyle = css(mixc(tip, WHITE, 0.4), a); g.beginPath(); g.ellipse(18 - i * 4, -18 - i * 2, 2, 5, -0.9 - i * 0.25, 0, TAU); g.fill(); }
  g.fillStyle = css([20, 10, 10], a); g.beginPath(); g.arc(22, -12.5, 1.1, 0, TAU); g.fill();
  g.restore();
}

/** temple bell (hanging), (x,y) is the lip centre; h tall, w across at the lip */
export function bell(g: G2, x: number, y: number, w: number, h: number, col: Ramp, a: number, shake = 0): void {
  g.save(); g.translate(x + Math.sin(shake * 40) * shake * 2, y); g.globalCompositeOperation = "source-over"; g.globalAlpha = a;
  const OUT = "#4a2a05";
  // hanging loop
  g.strokeStyle = OUT; g.lineWidth = 5; g.beginPath(); g.arc(0, -h * 1.08, w * 0.1, 0, TAU); g.stroke();
  g.strokeStyle = css(col.at(0.85)); g.lineWidth = 2.4; g.beginPath(); g.arc(0, -h * 1.08, w * 0.1, 0, TAU); g.stroke();
  const body = () => {
    g.beginPath(); g.moveTo(-w / 2, 0);
    g.bezierCurveTo(-w * 0.52, -h * 0.35, -w * 0.38, -h * 0.55, -w * 0.2, -h * 0.84);
    g.quadraticCurveTo(0, -h * 1.04, w * 0.2, -h * 0.84);
    g.bezierCurveTo(w * 0.38, -h * 0.55, w * 0.52, -h * 0.35, w / 2, 0);
    g.quadraticCurveTo(0, h * 0.12, -w / 2, 0); g.closePath();
  };
  const grad = g.createLinearGradient(-w / 2, 0, w / 2, 0);
  grad.addColorStop(0, css(col.at(0.1))); grad.addColorStop(0.22, css(col.at(0.55))); grad.addColorStop(0.4, css(col.at(0.95)));
  grad.addColorStop(0.62, css(col.at(0.5))); grad.addColorStop(1, css(col.at(0.08)));
  body(); g.fillStyle = grad; g.fill(); g.strokeStyle = OUT; g.lineWidth = 3; g.stroke();
  g.save(); body(); g.clip();
  // lip band, shoulder band, boss studs
  g.fillStyle = css(col.at(0.85)); g.fillRect(-w, -h * 0.1, w * 2, h * 0.1);
  g.strokeStyle = OUT; g.lineWidth = 2; g.beginPath(); g.moveTo(-w, -h * 0.1); g.lineTo(w, -h * 0.1); g.moveTo(-w, -h * 0.5); g.lineTo(w, -h * 0.5); g.stroke();
  for (let r = 0; r < 2; r++) for (let c = -2; c <= 2; c++) { g.fillStyle = css(col.at(0.95)); g.strokeStyle = OUT; g.lineWidth = 1.2; g.beginPath(); g.arc(c * w * 0.17, -h * (0.3 + r * 0.22), w * 0.035, 0, TAU); g.fill(); g.stroke(); }
  g.fillStyle = css(WHITE, 0.45); g.beginPath(); g.ellipse(-w * 0.2, -h * 0.58, w * 0.05, h * 0.22, 0.1, 0, TAU); g.fill();
  g.restore();
  g.restore();
}

/** fire mace: a heavy head with a glowing core and a long handle; (x,y) is the head centre, ang rotates the whole thing */
export function hammer(g: G2, x: number, y: number, ang: number, s: number, col: Ramp, a: number, heat = 1): void {
  g.save(); g.translate(x, y); g.rotate(ang); g.scale(s, s);
  glow(g, 0, 0, 70, col.mid, a * 0.45 * heat); glow(g, 0, 0, 34, col.hot, a * 0.3 * heat);
  g.globalCompositeOperation = "source-over";
  // handle
  const hg = g.createLinearGradient(-6, 0, 6, 0);
  hg.addColorStop(0, css(col.at(0.1), a)); hg.addColorStop(0.5, css(col.at(0.55), a)); hg.addColorStop(1, css(col.at(0.1), a));
  g.fillStyle = hg; g.fillRect(-5, 10, 10, 110);
  g.fillStyle = css(col.at(0.85), a); for (let i = 0; i < 4; i++) g.fillRect(-6, 30 + i * 22, 12, 4);
  // head
  const bg = g.createLinearGradient(-32, -22, 32, 22);
  bg.addColorStop(0, css(col.at(0.25), a)); bg.addColorStop(0.45, css(col.at(0.75), a)); bg.addColorStop(1, css(col.at(0.2), a));
  g.fillStyle = bg;
  g.beginPath(); g.roundRect(-34, -22, 68, 44, 7); g.fill();
  g.strokeStyle = css(col.hot, a); g.lineWidth = 2.5; g.stroke();
  // molten cracks
  g.strokeStyle = css(mixc(col.hot, WHITE, 0.6), a * heat); g.lineWidth = 2;
  g.beginPath(); g.moveTo(-26, -10); g.lineTo(-8, -2); g.lineTo(-14, 12); g.moveTo(8, -16); g.lineTo(14, 0); g.lineTo(28, 8); g.stroke();
  g.fillStyle = css(WHITE, a * 0.35 * heat); g.beginPath(); g.ellipse(-14, -12, 14, 4, -0.2, 0, TAU); g.fill();
  g.restore();
}

/** lotus bloom lying on the floor plane. open 0..1 */
export function lotus(g: G2, x: number, y: number, r: number, open: number, col: Ramp, a: number): void {
  if (open <= 0.01) return;
  g.save(); g.translate(x, y); g.scale(1, 0.42);
  for (let ring = 0; ring < 3; ring++) {
    const n = 8 + ring * 2, rr = r * (1 - ring * 0.24), off = ring * 0.2;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * TAU + off;
      g.save(); g.rotate(ang);
      const len = rr * (0.45 + 0.55 * open), wd = rr * 0.2 * (0.6 + 0.4 * open);
      const grad = g.createLinearGradient(0, 0, len, 0);
      grad.addColorStop(0, css(col.at(0.95), a * 0.9)); grad.addColorStop(1, css(col.at(0.3 + ring * 0.2), a * 0.55));
      g.fillStyle = grad; g.globalAlpha = 1;
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.5, -wd * 1.6, len, 0); g.quadraticCurveTo(len * 0.5, wd * 1.6, 0, 0); g.fill();
      g.restore();
    }
  }
  g.restore();
  glow(g, x, y - 2, r * 0.55, col.hot, a * 0.8);
}

/** trigram: 3 stacked lines, each solid or broken, drawn along +x at radius r from the centre of the circle */
function trigram(g: G2, bits: number, r: number, w: number, c: RGB, a: number): void {
  g.strokeStyle = css(c); g.lineWidth = 6; g.lineCap = "round"; g.globalAlpha = a;
  for (let i = 0; i < 3; i++) {
    const rr = r + i * 11, ang = 0.2;
    const solid = (bits >> i) & 1;
    if (solid) { g.beginPath(); g.arc(0, 0, rr, -ang, ang); g.stroke(); }
    else { g.beginPath(); g.arc(0, 0, rr, -ang, -ang * 0.2); g.stroke(); g.beginPath(); g.arc(0, 0, rr, ang * 0.2, ang); g.stroke(); }
  }
  void w;
}
/** bagua formation on the floor plane */
export function bagua(g: G2, x: number, y: number, r: number, spin: number, col: Ramp, a: number, half: "far" | "near" | "all" = "all"): void {
  g.save(); g.translate(x, y); g.scale(1, 0.34);
  if (half !== "all") { g.beginPath(); if (half === "far") g.rect(-r * 2, -r * 2, r * 4, r * 2); else g.rect(-r * 2, 0, r * 4, r * 2); g.clip(); }
  g.strokeStyle = css(col.mid); g.globalAlpha = a * 0.8; g.lineWidth = 12; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
  g.strokeStyle = css(col.hot); g.globalAlpha = a; g.lineWidth = 5; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.stroke();
  g.beginPath(); g.arc(0, 0, r * 0.62, 0, TAU); g.stroke(); g.beginPath(); g.arc(0, 0, r * 0.2, 0, TAU); g.stroke();
  g.save(); g.rotate(spin);
  for (let i = 0; i < 8; i++) { g.save(); g.rotate((i / 8) * TAU); trigram(g, i, r * 0.7, 1, col.hot, a); g.restore(); }
  g.strokeStyle = css(col.mid); g.globalAlpha = a * 0.6; g.lineWidth = 1.4;
  for (let i = 0; i < 8; i++) { const an = (i / 8) * TAU + TAU / 16; g.beginPath(); g.moveTo(Math.cos(an) * r * 0.22, Math.sin(an) * r * 0.22); g.lineTo(Math.cos(an) * r * 0.62, Math.sin(an) * r * 0.62); g.stroke(); }
  g.restore(); g.restore();
}

/** layered mountain silhouette; base at (x,y), rise 0..1 reveals from the floor */
export function mountain(g: G2, x: number, y: number, w: number, h: number, rise: number, col: Ramp, a: number): void {
  g.save(); g.globalCompositeOperation = "source-over";
  g.beginPath(); g.rect(x - w, y - h * 1.2, w * 2, h * 1.2 + 6); g.clip();
  g.translate(x, y + (1 - rise) * h);
  const peaks: Array<[number, number, number]> = [[-0.32, 0.62, 0.55], [0.34, 0.55, 0.5], [0, 1, 0.75]];
  for (const [px, ph, pw] of peaks) {
    const grad = g.createLinearGradient(0, -h * ph, 0, 0);
    grad.addColorStop(0, css(col.at(0.85), a)); grad.addColorStop(0.35, css(col.at(0.5), a)); grad.addColorStop(1, css(col.at(0.12), a));
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(w * (px - pw / 2), 0); g.lineTo(w * (px - pw * 0.12), -h * ph * 0.85); g.lineTo(w * px, -h * ph);
    g.lineTo(w * (px + pw * 0.14), -h * ph * 0.78); g.lineTo(w * (px + pw / 2), 0); g.closePath(); g.fill();
    g.strokeStyle = css(col.hot, a * 0.8); g.lineWidth = 1.6; g.stroke();
    g.fillStyle = css(WHITE, a * 0.4); g.beginPath(); g.moveTo(w * (px - pw * 0.12), -h * ph * 0.85); g.lineTo(w * px, -h * ph); g.lineTo(w * (px + pw * 0.14), -h * ph * 0.78); g.lineTo(w * px, -h * ph * 0.7); g.fill();
  }
  g.restore();
}

/** thick red ink check mark path; returns its points */
export function checkStroke(x: number, y: number, s: number): Pt[] {
  const pts: Pt[] = [];
  const A = { x: x - 38 * s, y: y - 4 * s }, B = { x: x - 12 * s, y: y + 30 * s }, C = { x: x + 52 * s, y: y - 50 * s };
  for (let i = 0; i <= 8; i++) pts.push({ x: lerp(A.x, B.x, i / 8), y: lerp(A.y, B.y, i / 8) + Math.sin((i / 8) * Math.PI) * -2 });
  for (let i = 1; i <= 16; i++) pts.push({ x: lerp(B.x, C.x, i / 16), y: lerp(B.y, C.y, i / 16) + Math.sin((i / 16) * Math.PI) * -8 * s });
  return pts;
}
/** big brush: tip at (x,y), handle up-right */
export function brush(g: G2, x: number, y: number, s: number, col: Ramp, a: number): void {
  g.save(); g.translate(x, y); g.rotate(-0.55); g.scale(s, s);
  glow(g, 0, 0, 34, col.mid, a * 0.8); g.globalCompositeOperation = "source-over";
  g.globalAlpha = a; g.fillStyle = css(col.at(0.75));
  g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(-8, -14, -5, -32); g.lineTo(5, -32); g.quadraticCurveTo(8, -14, 0, 0); g.fill();
  g.fillStyle = css([52, 28, 20], a); g.fillRect(-4, -32, 8, 70);
  g.fillStyle = css(col.hot, a); g.fillRect(-5.5, -36, 11, 4); g.fillRect(-5, 36, 10, 5);
  g.restore();
}

/** three-claw swipe, progress k 0..1 reveals along the stroke; returns nothing */
export function claws(g: G2, x: number, y: number, ang: number, size: number, k: number, col: Ramp, a: number): void {
  g.save(); g.translate(x, y); g.rotate(ang);
  const sweep = clamp(k * 1.25);
  for (let i = -1; i <= 1; i++) {
    const off = i * size * 0.2, len = size * (1 - Math.abs(i) * 0.12);
    const pts: Pt[] = [];
    const n = 14;
    for (let j = 0; j <= n * sweep; j++) { const t = j / n; pts.push({ x: -len / 2 + len * t, y: off + Math.sin(t * Math.PI) * -size * 0.22 }); }
    if (pts.length < 2) continue;
    const grad = g.createLinearGradient(-len / 2, 0, len / 2, 0);
    grad.addColorStop(0, css(col.at(0.2), 0)); grad.addColorStop(0.5, css(col.at(0.7), 1)); grad.addColorStop(1, css(col.at(0.3), 0.6));
    taper(g, pts, 1.5, 1.5, grad, a, size * 0.12);
    taper(g, pts, 0.5, 0.5, css(WHITE), a, size * 0.045);
  }
  g.restore();
}

/** jade/porcelain vase tilted by `tilt` radians, (x,y) = centre; spout is on the right */
export function vase(g: G2, x: number, y: number, tilt: number, s: number, col: Ramp, a: number): void {
  g.save(); g.translate(x, y); g.rotate(tilt); g.scale(s, s);
  glow(g, 0, 0, 44, col.mid, a * 0.6); g.globalCompositeOperation = "source-over";
  const grad = g.createLinearGradient(-16, 0, 16, 0);
  grad.addColorStop(0, css(col.at(0.25), a)); grad.addColorStop(0.35, css(col.at(0.95), a)); grad.addColorStop(1, css(col.at(0.3), a));
  g.fillStyle = grad;
  g.beginPath(); g.moveTo(-6, -22); g.lineTo(6, -22); g.quadraticCurveTo(7, -14, 15, -6); g.bezierCurveTo(21, 6, 15, 22, 0, 24); g.bezierCurveTo(-15, 22, -21, 6, -15, -6); g.quadraticCurveTo(-7, -14, -6, -22); g.fill();
  g.strokeStyle = css(col.hot, a); g.lineWidth = 1.6; g.stroke();
  g.fillStyle = css(WHITE, a * 0.5); g.beginPath(); g.ellipse(-8, 2, 3, 10, 0.1, 0, TAU); g.fill();
  g.fillStyle = css(col.hot, a); g.beginPath(); g.ellipse(0, -24, 8, 3, 0, 0, TAU); g.fill();
  g.restore();
}

/** war drum facing the camera */
export function drum(g: G2, x: number, y: number, r: number, hit: number, col: Ramp, a: number): void {
  g.save(); g.translate(x, y); g.scale(1 + hit * 0.12, 1 + hit * 0.12);
  glow(g, 0, 0, r * 2.2, col.mid, a * (0.35 + hit * 0.5)); g.globalCompositeOperation = "source-over"; g.globalAlpha = a;
  const OUT = "#3a1208";
  g.fillStyle = "#b8281c"; g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fill(); g.strokeStyle = OUT; g.lineWidth = 3; g.stroke();
  for (let i = 0; i < 16; i++) { const an = (i / 16) * TAU; g.fillStyle = css(col.at(0.9)); g.strokeStyle = OUT; g.lineWidth = 1; g.beginPath(); g.arc(Math.cos(an) * r * 0.9, Math.sin(an) * r * 0.9, r * 0.055, 0, TAU); g.fill(); g.stroke(); }
  const face = g.createRadialGradient(-r * 0.2, -r * 0.25, r * 0.05, 0, 0, r * 0.78);
  face.addColorStop(0, "#fff4cc"); face.addColorStop(1, "#d9b676");
  g.fillStyle = face; g.beginPath(); g.arc(0, 0, r * 0.76, 0, TAU); g.fill(); g.strokeStyle = OUT; g.lineWidth = 2; g.stroke();
  // three-comma swirl
  g.fillStyle = "#b8281c";
  for (let i = 0; i < 3; i++) { g.save(); g.rotate((i / 3) * TAU + hit * 0.6); g.beginPath(); g.arc(r * 0.3, 0, r * 0.15, 0, TAU); g.fill(); g.beginPath(); g.moveTo(r * 0.3, -r * 0.15); g.quadraticCurveTo(r * 0.02, -r * 0.34, -r * 0.08, -r * 0.05); g.quadraticCurveTo(r * 0.12, -r * 0.14, r * 0.3, -r * 0.15); g.fill(); g.restore(); }
  if (hit > 0.05) { glow(g, 0, 0, r * 1.2, col.hot, hit * 0.7); }
  g.restore();
}

/** paper lantern with a flame; (x,y) is the centre */
export function lantern(g: G2, x: number, y: number, s: number, col: Ramp, a: number, flick = 0): void {
  g.save(); g.translate(x, y); g.scale(s, s);
  glow(g, 0, 0, 62 + flick * 4, col.mid, a * 0.7); glow(g, 0, 0, 28, col.hot, a * 0.8); g.globalCompositeOperation = "source-over";
  g.globalAlpha = a; g.strokeStyle = css(col.at(0.4)); g.lineWidth = 2; g.beginPath(); g.moveTo(0, -30); g.lineTo(0, -19); g.stroke();
  const grad = g.createRadialGradient(0, 0, 3, 0, 0, 20);
  grad.addColorStop(0, css(WHITE, a)); grad.addColorStop(0.5, css(col.at(0.85), a)); grad.addColorStop(1, css(col.at(0.35), a));
  g.fillStyle = grad; g.beginPath(); g.ellipse(0, 0, 14, 19, 0, 0, TAU); g.fill();
  g.strokeStyle = css(col.at(0.3), a * 0.9); g.lineWidth = 1.4;
  for (const k of [-0.5, 0, 0.5]) { g.beginPath(); g.ellipse(0, 0, 14 * Math.abs(k) + 0.1, 19, 0, 0, TAU); g.stroke(); }
  g.fillStyle = css(col.at(0.2), a); g.fillRect(-8, -21, 16, 4); g.fillRect(-8, 17, 16, 4);
  g.beginPath(); g.moveTo(0, 21); g.lineTo(0, 30); g.stroke();
  g.restore();
}

/** little bronze alchemy cauldron on the floor */
export function cauldron(g: G2, x: number, y: number, s: number, fire: number, col: Ramp, a: number): void {
  g.save(); g.translate(x, y); g.scale(s, s);
  glow(g, 0, 6, 46 * fire, col.mid, a * 0.7 * fire); g.globalCompositeOperation = "source-over";
  g.globalAlpha = a; g.fillStyle = css(col.at(0.18));
  g.fillRect(-14, 8, 5, 12); g.fillRect(9, 8, 5, 12);
  const grad = g.createLinearGradient(-20, 0, 20, 0);
  grad.addColorStop(0, css(col.at(0.2), a)); grad.addColorStop(0.4, css(col.at(0.75), a)); grad.addColorStop(1, css(col.at(0.15), a));
  g.fillStyle = grad; g.beginPath(); g.moveTo(-18, -4); g.quadraticCurveTo(-24, 12, 0, 14); g.quadraticCurveTo(24, 12, 18, -4); g.fill();
  g.fillStyle = css(col.hot, a); g.beginPath(); g.ellipse(0, -4, 18, 5, 0, 0, TAU); g.fill();
  g.fillStyle = css(WHITE, a * 0.7 * fire); g.beginPath(); g.ellipse(0, -4, 12, 3, 0, 0, TAU); g.fill();
  g.strokeStyle = css(col.hot, a); g.lineWidth = 2; g.beginPath(); g.arc(-18, 0, 4, Math.PI * 0.5, Math.PI * 1.5); g.arc(18, 0, 4, -Math.PI * 0.5, Math.PI * 0.5); g.stroke();
  g.restore();
}

/** paper talisman: yellow slip with red marks, (x,y) centre */
export function talisman(g: G2, x: number, y: number, ang: number, s: number, a: number, glowCol: RGB): void {
  g.save(); g.translate(x, y); g.rotate(ang); g.scale(s, s);
  glow(g, 0, 0, 34, glowCol, a * 0.7); g.globalCompositeOperation = "source-over";
  g.globalAlpha = a; g.fillStyle = "#ffe08a"; g.fillRect(-9, -20, 18, 40);
  g.strokeStyle = "#b8741a"; g.lineWidth = 1.2; g.strokeRect(-9, -20, 18, 40);
  g.strokeStyle = "#d02a1c"; g.lineWidth = 2; g.lineCap = "round";
  g.beginPath(); g.moveTo(-4, -14); g.lineTo(4, -14); g.moveTo(0, -14); g.lineTo(0, -4); g.moveTo(-5, -4); g.lineTo(5, -4);
  g.moveTo(-4, 4); g.lineTo(4, 8); g.lineTo(-4, 12); g.lineTo(4, 16); g.stroke();
  g.restore();
}

/** translucent barrier dome around a unit, with hex cells and a bright rim */
export function dome(g: G2, x: number, y: number, rx: number, ry: number, col: Ramp, a: number, t = 0): void {
  g.save(); g.translate(x, y);
  const grad = g.createRadialGradient(0, 0, ry * 0.3, 0, 0, ry);
  grad.addColorStop(0, css(col.at(0.5), 0)); grad.addColorStop(0.75, css(col.at(0.6), a * 0.05)); grad.addColorStop(1, css(col.hot, a * 0.3));
  g.fillStyle = grad; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); g.fill();
  g.strokeStyle = css(col.hot); g.globalAlpha = a * 0.9; g.lineWidth = 2; g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); g.stroke();
  g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, TAU); g.clip();
  g.strokeStyle = css(col.at(0.8)); g.globalAlpha = a * 0.16; g.lineWidth = 1;
  const hs = 11;
  for (let row = -6; row <= 6; row++) for (let col2 = -6; col2 <= 6; col2++) {
    const cx = col2 * hs * 1.5, cy = row * hs * 1.74 + (col2 % 2) * hs * 0.87;
    g.beginPath(); for (let i = 0; i < 6; i++) { const an = (i / 6) * TAU + Math.PI / 6; const px = cx + Math.cos(an) * hs * 0.9, py = cy + Math.sin(an) * hs * 0.9; if (i === 0) g.moveTo(px, py); else g.lineTo(px, py); } g.closePath(); g.stroke();
  }
  // sweeping highlight
  const sx = Math.sin(t * 3) * rx * 0.7; g.globalAlpha = a * 0.14; g.fillStyle = css(WHITE); g.fillRect(sx - 4, -ry, 8, ry * 2);
  g.restore();
}

/** tall flame column with flicker; base at (x,y), rises h */
export function flameColumn(g: G2, x: number, y: number, w: number, h: number, t: number, col: Ramp, a: number, seed = 0): void {
  g.save(); g.translate(x, y);
  for (let layer = 0; layer < 3; layer++) {
    const ww = w * (1 - layer * 0.28), hh = h * (1 - layer * 0.2);
    const grad = g.createLinearGradient(0, 0, 0, -hh);
    const c = layer === 0 ? col.at(0.35) : layer === 1 ? col.at(0.7) : col.at(1);
    grad.addColorStop(0, css(c, a)); grad.addColorStop(0.7, css(c, a * 0.55)); grad.addColorStop(1, css(c, 0));
    g.fillStyle = grad;
    g.beginPath(); g.moveTo(-ww / 2, 0);
    const n = 5;
    for (let i = 0; i <= n; i++) { const k = i / n, sw = Math.sin(t * 9 + k * 5 + seed + layer) * ww * 0.18; g.lineTo(-ww / 2 + ww * 0.1 * (1 - k) + sw * k, -hh * k * (0.88 + 0.12 * Math.sin(t * 13 + i + seed))); }
    for (let i = n; i >= 0; i--) { const k = i / n, sw = Math.sin(t * 9 + k * 5 + seed + layer + 2) * ww * 0.18; g.lineTo(ww / 2 - ww * 0.1 * (1 - k) + sw * k, -hh * k * (0.88 + 0.12 * Math.sin(t * 11 + i + seed))); }
    g.closePath(); g.fill();
  }
  glow(g, 0, -h * 0.25, w * 1.6, col.mid, a * 0.5);
  g.restore();
}

/** ghost face (soul fire): glowing blob with two dark eyes and a streaming tail */
export function ghost(g: G2, x: number, y: number, s: number, col: Ramp, a: number, t = 0): void {
  g.save(); g.translate(x, y); g.scale(s, s);
  glow(g, 0, 0, 30, col.mid, a * 0.7); g.globalCompositeOperation = "source-over";
  g.globalAlpha = a; g.fillStyle = css(mixc(col.hot, WHITE, 0.35));
  g.beginPath(); g.arc(0, 0, 8, Math.PI, 0); g.lineTo(8, 10); for (let i = 0; i < 4; i++) g.quadraticCurveTo(8 - i * 4 - 2, 15 + Math.sin(t * 8 + i) * 2, 8 - (i + 1) * 4, 10); g.closePath(); g.fill();
  g.fillStyle = css(col.at(0.1), a); g.beginPath(); g.ellipse(-3, -1, 1.8, 2.6, 0, 0, TAU); g.ellipse(3, -1, 1.8, 2.6, 0, 0, TAU); g.fill();
  g.restore();
}
