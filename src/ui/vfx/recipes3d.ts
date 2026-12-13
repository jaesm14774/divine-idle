// 3D WebGL VFX Choreography for Divine Idle:
// Bespoke 3D skill spectacles, 4-faction full-screen 3D Divine Ultimates, and 3D basic/impact/status FX.
// Every recipe invokes ctx.land(i) at exact 3D impact timing so HP drops & numbers remain perfectly synchronized.

import * as THREE from "three";
import type { Faction } from "../../core/types";
import type { Pt } from "./engine";
import {
  Vfx3D,
  buildBell3D,
  buildBrush3D,
  buildCauldron3D,
  buildGlyphSeal3D,
  buildHammer3D,
  buildLantern3D,
  buildLightning3D,
  buildLotus3D,
  buildMountain3D,
  buildPhoenix3D,
  buildSlashArc3D,
  buildStaff3D,
  buildSword3D,
  buildTalisman3D,
  buildVase3D,
  createEnergyMaterial,
  createOrbMaterial,
  type CircleStyle,
} from "./vfx3d";
import { SPECTACLE_RECIPES } from "./spectacles3d";

export interface Fx3DCtx {
  v3: Vfx3D;
  from: Pt;
  tgts: Pt[];
  foes: Pt[];
  mates: Pt[];
  faction: Faction;
  dir: 1 | -1;
  W: number;
  H: number;
  land: (i: number) => void;
  dash?: (to: Pt, ms: number) => void;
  shake: (px: number, ms: number) => void;
  flash: (alpha: number, color?: string) => void;
  freeze: (ms: number) => void;
}

export type Recipe3D = (c: Fx3DCtx) => number;

interface FactionPalette3D {
  main: string;
  hot: string;
  dark: string;
  circle: CircleStyle;
}

export const FAC3D: Record<Faction, FactionPalette3D> = {
  tian: { main: "#ffba3b", hot: "#fff3b8", dark: "#9c4800", circle: "star" },
  fan: { main: "#ff9b3d", hot: "#ffe6a8", dark: "#8c3d00", circle: "lotus" },
  xuan: { main: "#38d9ff", hot: "#d8ffff", dark: "#005a8c", circle: "bagua" },
  you: { main: "#b85cff", hot: "#f2d6ff", dark: "#4c0a80", circle: "abyss" },
  yao: { main: "#ff6644", hot: "#ffd2b8", dark: "#7a1408", circle: "abyss" },
};

const avgPt = (pts: Pt[]): Pt =>
  pts.length
    ? { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length }
    : { x: 400, y: 240 };

const easeOut3 = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);
const easeIn3 = (k: number) => Math.pow(Math.max(0, Math.min(1, k)), 3);

// ========================================================================= Core Combat 3D Primitives

export function castCircle3D(v3: Vfx3D, pt: Pt, faction: Faction): void {
  if (!v3.ready) return;
  const pal = FAC3D[faction];
  // Crisp upward spirit gather & soft aura ring instead of slapping repetitive giant rune circles on every cast
  const foot = v3.toWorld(pt.x, pt.y + 30);
  v3.shockRing(foot, 0.15, 1.55, pal.main, 0.48, { floor: true, thickness: 0.055 });
  v3.energyPillar(foot, 0.45, 2.3, pal.main, pal.hot, 0.46, { spin: 3.5, taperTop: 1.35 });
  v3.burst(foot.clone().add(new THREE.Vector3(0, 0.35, 0)), 18, {
    speed: 2.6, life: 0.62, size: 0.32, color: pal.hot, colorEnd: pal.main, shape: 1, gravity: 2.8, up: 1.4, swirl: 4.2,
  });
}

export function basicSlash3D(v3: Vfx3D, pt: Pt, faction: Faction, dir: 1 | -1, crit: boolean): void {
  if (!v3.ready) return;
  const pal = FAC3D[faction];
  const center = v3.toWorld(pt.x, pt.y, 0, 0.45);
  const scale = crit ? 1.45 : 1.0;

  const layers = crit ? 2 : 1;
  for (let i = 0; i < layers; i++) {
    const { mesh, mat } = buildSlashArc3D(1.05 * scale + i * 0.2, Math.PI * 0.92, (0.48 - i * 0.1) * scale, pal.main, pal.hot);
    mesh.position.copy(center);
    const tiltZ = dir === 1 ? -0.45 + i * 0.7 : 0.45 - i * 0.7;
    mesh.rotation.set(Math.PI * 0.42 + i * 0.22, 0, tiltZ);
    const baseY = dir === 1 ? -1.4 : Math.PI - 1.4;
    v3.addObj(mesh, 0.32, (k, s) => {
      mat.uniforms.uTime!.value = s;
      const sweep = easeOut3(Math.min(1, k * 1.9));
      mesh.rotation.y = baseY + dir * sweep * 2.1;
      const sc = (0.75 + sweep * 0.45) * scale;
      mesh.scale.setScalar(sc);
      mat.uniforms.uOpacity!.value = Math.sin(k * Math.PI) * 1.15;
    }, i * 0.04);
  }

  v3.burst(center, crit ? 28 : 14, {
    speed: crit ? 5.6 : 3.4, life: 0.45, size: crit ? 0.38 : 0.26, color: pal.hot, colorEnd: pal.main, shape: 2, gravity: -4.2,
  });
  if (crit) {
    v3.shockRing(center, 0.2, 1.9, pal.hot, 0.34, { thickness: 0.08 });
    v3.flashSphere(center, 0.15, 1.05, pal.hot, 0.22);
    v3.cameraKick(0.18, 0.35, 0.22);
  }
}

export function basicBolt3D(v3: Vfx3D, from: Pt, to: Pt, faction: Faction, dur: number, done: () => void): void {
  if (!v3.ready) { done(); return; }
  const pal = FAC3D[faction];
  const a = v3.toWorld(from.x, from.y, 0.1, 0.35);
  const b = v3.toWorld(to.x, to.y, 0.1, 0.35);
  const orb = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 12),
    createOrbMaterial(pal.main, "#ffffff"),
  );
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.04, 8, 24),
    new THREE.MeshBasicMaterial({ color: pal.hot, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const grp = new THREE.Group();
  grp.add(orb, halo);
  let lastEmit = 0;

  v3.addObj(grp, dur, (k, s) => {
    (orb.material as THREE.ShaderMaterial).uniforms.uTime!.value = s * 3;
    const p = new THREE.Vector3().lerpVectors(a, b, k);
    p.y += Math.sin(k * Math.PI) * 0.85;
    p.z += Math.sin(k * Math.PI) * 0.5;
    grp.position.copy(p);
    halo.rotation.x = s * 11;
    halo.rotation.y = s * 8;
    if (s - lastEmit > 0.018) {
      lastEmit = s;
      v3.emit({
        pos: p.clone(),
        vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8),
        life: 0.32, size: 0.34, sizeEnd: 0.04, color: pal.hot, colorEnd: pal.main, shape: faction === "xuan" ? 1 : 0,
      });
    }
  });
  v3.at(dur, () => {
    v3.flashSphere(b, 0.12, 0.72, pal.hot, 0.2);
    v3.burst(b, 14, { speed: 3.4, life: 0.4, size: 0.28, color: pal.hot, colorEnd: pal.main, shape: 1 });
    done();
  });
}

export function hitFx3D(v3: Vfx3D, pt: Pt, faction: Faction, crit: boolean): void {
  if (!v3.ready) return;
  const pal = FAC3D[faction];
  const pos = v3.toWorld(pt.x, pt.y, 0.1, 0.5);
  v3.flashSphere(pos, 0.1, crit ? 1.15 : 0.62, pal.hot, crit ? 0.28 : 0.18);
  v3.shockRing(pos, 0.12, crit ? 1.85 : 0.95, pal.main, crit ? 0.35 : 0.22, { thickness: crit ? 0.08 : 0.05 });
  v3.burst(pos, crit ? 32 : 12, {
    speed: crit ? 5.8 : 3.2, life: crit ? 0.55 : 0.36, size: crit ? 0.36 : 0.24,
    color: pal.hot, colorEnd: pal.main, shape: crit ? 2 : 0, gravity: -6.5, floorY: pos.y - 0.95,
  });
  if (crit) {
    // Crisp 3D starburst cross on critical hit
    v3.shockRing(pos, 0.1, 1.4, "#ffffff", 0.26, { thickness: 0.05, tiltX: 0.9, tiltY: -0.7 });
    v3.cameraKick(0.16, 0.32, 0.22);
  }
}

export function healFx3D(v3: Vfx3D, pt: Pt, color = "#5affb8"): void {
  if (!v3.ready) return;
  const foot = v3.toWorld(pt.x, pt.y + 30, 0, 0.2);
  v3.magicCircle(pt, 54, "lotus", color, 0.95, { spin: 1.5, intensity: 0.85 });
  v3.energyPillar(foot, 0.52, 2.7, color, "#e8fff4", 0.72, { spin: 2.6, taperTop: 1.3 });
  v3.burst(foot.clone().add(new THREE.Vector3(0, 0.25, 0)), 22, {
    speed: 1.8, life: 0.95, size: 0.32, color: "#ffffff", colorEnd: color, shape: 1, gravity: 2.2, up: 1.5, swirl: 4.2,
  });
}

export function shieldFx3D(v3: Vfx3D, pt: Pt, color = "#62d4ff"): void {
  if (!v3.ready) return;
  v3.shieldDome(pt, color, 1.25, 0, 46);
  v3.magicCircle(pt, 54, "star", color, 0.8, { spin: -2.0 });
}

export function deathFx3D(v3: Vfx3D, pt: Pt, faction: Faction, boss: boolean): void {
  if (!v3.ready) return;
  const pal = FAC3D[faction];
  const pos = v3.toWorld(pt.x, pt.y, 0.1, 0.3);
  v3.flashSphere(pos, 0.2, boss ? 2.8 : 1.4, pal.hot, boss ? 0.5 : 0.3);
  v3.shockRing(pos, 0.2, boss ? 4.2 : 2.1, pal.main, boss ? 0.7 : 0.42, { floor: true, thickness: 0.09 });
  v3.burst(pos, boss ? 85 : 32, {
    speed: boss ? 7.5 : 4.2, life: boss ? 1.15 : 0.72, size: boss ? 0.45 : 0.3,
    color: pal.hot, colorEnd: pal.main, shape: 1, gravity: 1.4, up: 1.8, swirl: 2.8,
  });
  if (boss) v3.cameraKick(0.32, 0.7, 0.45);
}

/** 3D Orbiting Golden Dizzy Stars above a stunned unit */
export function stunFx3D(v3: Vfx3D, pt: Pt, dur = 1.25): void {
  if (!v3.ready) return;
  const head = v3.toWorld(pt.x, pt.y - 44, 0.15, 0.4);
  const ring = new THREE.Group();
  const starGeo = new THREE.OctahedronGeometry(0.14, 0);
  const starMat = new THREE.MeshBasicMaterial({ color: "#ffe858", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const s = new THREE.Mesh(starGeo, starMat);
    s.position.set(Math.cos(a) * 0.65, 0, Math.sin(a) * 0.35);
    ring.add(s);
  }
  ring.position.copy(head);
  v3.addObj(ring, dur, (k, s) => {
    ring.rotation.y = s * 5.2;
    const fade = Math.min(1, k * 6) * Math.min(1, (1 - k) * 3.5);
    starMat.opacity = fade * 0.95;
  });
}

/** 3D Burn / Curse DoT tick embers */
export function dotFx3D(v3: Vfx3D, pt: Pt, faction: Faction): void {
  if (!v3.ready) return;
  const pal = FAC3D[faction];
  const pos = v3.toWorld(pt.x, pt.y, 0.1, 0.35);
  v3.burst(pos, 10, { speed: 2.2, life: 0.58, size: 0.3, color: pal.hot, colorEnd: pal.main, shape: 0, gravity: 2.6, up: 1.4, swirl: 4.0 });
}

/** 3D Spirit Pet Meteor Strike */
export function petFx3D(v3: Vfx3D, from: Pt, to: Pt, done: () => void): void {
  if (!v3.ready) { done(); return; }
  const a = v3.toWorld(from.x, from.y, 1.5, -0.5);
  const b = v3.toWorld(to.x, to.y, 0.1, 0.4);
  const orb = new THREE.Mesh(new THREE.SphereGeometry(0.45, 18, 14), createOrbMaterial("#ff9a20", "#fff8c8"));
  let lastEmit = 0;
  v3.addObj(orb, 0.46, (k, s) => {
    (orb.material as THREE.ShaderMaterial).uniforms.uTime!.value = s * 3;
    const p = new THREE.Vector3().lerpVectors(a, b, easeIn3(k));
    p.y += Math.sin(k * Math.PI) * 1.4;
    orb.position.copy(p);
    if (s - lastEmit > 0.018) {
      lastEmit = s;
      v3.emit({ pos: p.clone(), vel: new THREE.Vector3(-0.6, 0.4, 0), life: 0.45, size: 0.42, sizeEnd: 0.06, color: "#fff4b0", colorEnd: "#ff8818", shape: 1 });
    }
  });
  v3.at(0.46, () => {
    v3.flashSphere(b, 0.2, 2.2, "#ffd966", 0.35);
    v3.shockRing(b, 0.2, 2.9, "#ffb838", 0.55, { floor: true, thickness: 0.09 });
    v3.burst(b, 38, { speed: 6.0, life: 0.75, size: 0.38, color: "#ffffff", colorEnd: "#ffaa22", shape: 1, gravity: -4.0, up: 2.0 });
    v3.cameraKick(0.18, 0.35, 0.25);
    done();
  });
}

/** 3D Boss Warning Charge Converging Red Magic Ring */
export function chargeFx3D(v3: Vfx3D, pt: Pt, dur = 1.5): void {
  if (!v3.ready) return;
  v3.magicCircle(pt, 96, "abyss", "#ff3020", dur, { spin: -2.4, intensity: 0.78 });
  const foot = v3.toWorld(pt.x, pt.y + 30, 0, 0.2);
  v3.shockRing(foot, 2.4, 0.3, "#ff4a28", dur * 0.85, { floor: true, thickness: 0.07 });
}

/** 3D Boss Phase Transition Shockwave */
export function phaseFx3D(v3: Vfx3D, pt: Pt, enraged: boolean): void {
  if (!v3.ready) return;
  const col = enraged ? "#ff2818" : "#ffaa28";
  const foot = v3.toWorld(pt.x, pt.y + 30, 0, 0.25);
  v3.magicCircle(pt, 145, "abyss", col, 1.35, { spin: -2.2 });
  v3.energyPillar(foot, 1.25, 6.2, col, "#fff0c0", 0.9, { spin: 5.0, taperTop: 1.7 });
  v3.shockRing(foot, 0.2, 4.8, col, 0.72, { floor: true, thickness: 0.11 });
  v3.burst(foot.clone().add(new THREE.Vector3(0, 0.6, 0)), 64, { speed: 7.4, life: 0.95, size: 0.44, color: "#fff2c0", colorEnd: col, shape: 2, gravity: -4.2, up: 3.2 });
  v3.cameraKick(0.38, 0.95, 0.5);
}

/** 3D Stun Interrupt Shatter */
export function interruptFx3D(v3: Vfx3D, pt: Pt): void {
  if (!v3.ready) return;
  const pos = v3.toWorld(pt.x, pt.y, 0.1, 0.45);
  const seal = buildGlyphSeal3D("破", "#ffe258", 0.85);
  seal.position.copy(pos).add(new THREE.Vector3(0, 0.8, 0.2));
  v3.addObj(seal, 0.75, (k) => {
    const sc = 0.45 + 0.75 * easeOut3(Math.min(1, k * 3.5));
    seal.scale.setScalar(sc);
    (seal.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 8) * (1 - k);
  });
  v3.shockRing(pos, 0.15, 2.4, "#ffe258", 0.42, { thickness: 0.08 });
  v3.burst(pos, 26, { speed: 5.5, life: 0.6, size: 0.34, color: "#ffffff", colorEnd: "#ffd038", shape: 2, gravity: -5.0 });
}

/** 3D Golden Spirit-Stone Loot Fountain on Enemy Kill */
export function coinFx3D(v3: Vfx3D, pt: Pt): void {
  if (!v3.ready) return;
  const pos = v3.toWorld(pt.x, pt.y, 0.1, 0.35);
  v3.burst(pos, 10, { speed: 3.2, life: 0.85, size: 0.34, color: "#fff4a8", colorEnd: "#ffb820", shape: 1, gravity: -6.8, up: 3.4, floorY: pos.y - 0.95 });
}

// ========================================================================= 8 Signature 3D Hero Skills

/** 1. 萬劍歸宗 (九霄御劍真人) — Swirling 3D sword halo, giant sky sword-circle, 36 flying 3D crystal swords rain, giant finisher sword */
const yujian3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const mid = avgPt(foes);
  const meW = v3.toWorld(from.x, from.y, 0.2, 0.3);
  const midFoot = v3.toWorld(mid.x, mid.y + 30, 0, 0.2);

  // Phase 1: Caster opens dual cyan sword circles & 10 3D swords orbit upward
  v3.magicCircle(from, 74, "sword", "#38e8ff", 1.15, { spin: 2.6 });
  v3.magicCircle(from, 52, "bagua", "#b8ffff", 1.0, { spin: -3.4 });
  v3.energyPillar(v3.toWorld(from.x, from.y + 30), 0.7, 3.6, "#18b8ff", "#e8ffff", 0.65);

  const ringCount = 10;
  for (let i = 0; i < ringCount; i++) {
    const sw = buildSword3D("#1cd4ff", "#ecffff", 0.52);
    const a0 = (i / ringCount) * Math.PI * 2;
    v3.addObj(sw, 0.82, (k, s) => {
      const m = sw.userData.energyMat as THREE.ShaderMaterial | undefined;
      if (m) m.uniforms.uTime!.value = s;
      const lift = easeIn3(Math.max(0, (k - 0.45) / 0.55));
      const r = 0.35 + 1.15 * easeOut3(Math.min(1, k * 2.6));
      const ang = a0 + s * 6.8;
      sw.position.set(meW.x + Math.cos(ang) * r, meW.y + 0.6 + lift * 8.5, meW.z + Math.sin(ang) * r * 0.65);
      sw.rotation.set(0, -ang, 0);
    });
  }

  // Phase 2: Giant heavenly sword-formation circle opens high above enemies
  const skyCenter = midFoot.clone().add(new THREE.Vector3(0, 4.6, -0.4));
  const skyCircle = new THREE.Mesh(
    new THREE.PlaneGeometry(7.2, 7.2),
    new THREE.MeshBasicMaterial({
      map: v3.ready ? undefined : null,
      color: "#5ef2ff", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  // Use magicCircle helper elevated via custom plane with sword texture
  v3.magicCircle(mid, 145, "sword", "#2ce6ff", 1.5, { spin: 1.6, delay: 0.45, yOffset: -140, intensity: 0.95 });
  v3.magicCircle(mid, 118, "bagua", "#a8ffff", 1.5, { spin: -2.2, delay: 0.48, yOffset: 34, intensity: 0.9 });
  void skyCircle; void skyCenter;

  // Phase 3: 32 3D Crystal Swords rain down in 3D perspective and impale the battlefield
  const N = 32;
  const baseT = 0.56;
  for (let i = 0; i < N; i++) {
    const p = foes[i % foes.length]!;
    const hitPos = v3.toWorld(p.x + (Math.random() - 0.5) * 95, p.y + 22 + (Math.random() - 0.5) * 34, 0, (Math.random() - 0.5) * 1.4);
    const delay = baseT + i * 0.022;
    const tiltX = (Math.random() - 0.5) * 0.22;
    const tiltZ = (Math.random() - 0.5) * 0.28;
    const startPos = hitPos.clone().add(new THREE.Vector3(-tiltZ * 9, 7.8, -1.2));
    const sw = buildSword3D("#20d8ff", "#ffffff", 0.58 + Math.random() * 0.25);

    v3.addObj(sw, 0.72, (k, s) => {
      const m = sw.userData.energyMat as THREE.ShaderMaterial | undefined;
      if (m) m.uniforms.uTime!.value = s * 2;
      if (k < 0.28) {
        const f = easeIn3(k / 0.28);
        sw.position.lerpVectors(startPos, hitPos, f);
        sw.rotation.set(Math.PI + tiltX, s * 6, tiltZ);
      } else {
        sw.position.copy(hitPos);
        sw.rotation.set(Math.PI + tiltX, 0, tiltZ);
        const fade = Math.max(0, 1 - (k - 0.55) / 0.45);
        sw.scale.setScalar(0.65 * Math.max(0.01, fade));
      }
    }, delay);

    v3.at(delay + 0.2, () => {
      v3.shockRing(hitPos, 0.08, 0.95, "#78f4ff", 0.32, { floor: true, thickness: 0.05 });
      v3.burst(hitPos, 5, { speed: 3.4, life: 0.4, size: 0.24, color: "#ffffff", colorEnd: "#18c4ff", shape: 2, gravity: -5.5, floorY: hitPos.y });
      if (i % 6 === 0) c.shake(3, 90);
    });
  }

  // Land damage progressively during the sword storm
  tgts.forEach((_, i) => v3.at(baseT + 0.34 + i * 0.07, () => c.land(i)));

  // Phase 4: Colossal Celestial Sovereign Sword descends from heaven!
  const finT = baseT + N * 0.022 + 0.14;
  const giant = buildSword3D("#1cd4ff", "#ffffff", 2.1);
  const gStart = midFoot.clone().add(new THREE.Vector3(0, 9.5, 0.3));
  v3.addObj(giant, 0.92, (k, s) => {
    const m = giant.userData.energyMat as THREE.ShaderMaterial | undefined;
    if (m) m.uniforms.uTime!.value = s * 2.5;
    if (k < 0.22) {
      giant.position.lerpVectors(gStart, midFoot.clone().add(new THREE.Vector3(0, 1.1, 0.3)), easeIn3(k / 0.22));
      giant.rotation.set(Math.PI, s * 4, 0);
    } else {
      giant.position.copy(midFoot).add(new THREE.Vector3(0, 1.1, 0.3));
      giant.rotation.set(Math.PI, 0, 0);
      const fade = Math.max(0, 1 - (k - 0.55) / 0.45);
      giant.scale.set(2.1 * (0.6 + 0.4 * fade), 2.1, 2.1 * (0.6 + 0.4 * fade));
    }
  }, finT);

  v3.at(finT + 0.2, () => {
    c.freeze(100);
    c.shake(12, 380);
    c.flash(0.42, "#c8f8ff");
    v3.cameraKick(0.32, 0.85, 0.42);
    v3.flashSphere(midFoot.clone().add(new THREE.Vector3(0, 0.6, 0.3)), 0.3, 3.2, "#a8f8ff", 0.38);
    v3.shockRing(midFoot, 0.2, 4.8, "#38e8ff", 0.68, { floor: true, thickness: 0.11 });
    v3.shockRing(midFoot, 0.15, 3.4, "#ffffff", 0.48, { floor: true, thickness: 0.07, delay: 0.06 });
    v3.energyPillar(midFoot, 1.2, 6.2, "#18c8ff", "#ffffff", 0.65, { spin: 5.0, taperTop: 1.7 });
    v3.burst(midFoot.clone().add(new THREE.Vector3(0, 0.4, 0)), 75, {
      speed: 7.4, life: 0.9, size: 0.42, color: "#ffffff", colorEnd: "#24d4ff", shape: 2, gravity: -5.2, up: 3.2, floorY: midFoot.y,
    });
  });

  return finT + 1.05;
};

/** 2. 百鳥朝鳳 (瑤羽鳳儀仙) — Radiant 3D Phoenix sweeps across the sky scattering glowing feathers + healing pillars */
const yaochi3D: Recipe3D = (c) => {
  const { v3, from, mates, tgts } = c;
  const meW = v3.toWorld(from.x, from.y, 0.2, 0.4);
  const mc = avgPt(mates);
  const mcW = v3.toWorld(mc.x, mc.y, 0.2, 0.4);

  v3.magicCircle(from, 72, "lotus", "#ff82b8", 1.3, { spin: 1.8 });
  v3.magicCircle(from, 50, "star", "#ffd97d", 1.1, { spin: -2.4 });
  v3.burst(meW, 30, { speed: 3.4, life: 0.9, size: 0.38, color: "#ffe090", colorEnd: "#ff66aa", shape: 3, gravity: 0.6, up: 1.5, swirl: 3.5 });

  // 3D Phoenix sweeping in a majestic 3D curve across the team
  const ph = buildPhoenix3D("#ff6a98", "#ffd466");
  const p0 = meW.clone().add(new THREE.Vector3(-0.4, 0.6, 0.5));
  const p1 = mcW.clone().add(new THREE.Vector3(0.4, 3.1, 1.4));
  const p2 = mcW.clone().add(new THREE.Vector3(6.5, 4.2, -1.2));
  let lastFeather = 0;

  v3.addObj(ph, 1.65, (k, s) => {
    const t = easeOut3(k);
    // Quadratic bezier flight
    const u = 1 - t;
    ph.position.set(
      u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
      u * u * p0.z + 2 * u * t * p1.z + t * t * p2.z,
    );
    const flap = Math.sin(s * 14) * 0.55;
    (ph.userData.wingL as THREE.Group).rotation.y = flap;
    (ph.userData.wingR as THREE.Group).rotation.y = -flap;
    ph.rotation.set(0.25, 0.45, Math.sin(s * 5) * 0.14);
    const sc = (0.45 + Math.sin(Math.min(1, k * 1.1) * Math.PI) * 1.05);
    ph.scale.setScalar(Math.max(0.05, sc));

    if (s - lastFeather > 0.028 && k < 0.86) {
      lastFeather = s;
      for (let j = 0; j < 2; j++) {
        v3.emit({
          pos: ph.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.6)),
          vel: new THREE.Vector3(-0.8 + (Math.random() - 0.5) * 1.2, -0.7 - Math.random() * 0.6, (Math.random() - 0.5) * 0.8),
          acc: new THREE.Vector3(0, -0.35, 0),
          drag: 0.6,
          life: 1.25, size: 0.48, sizeEnd: 0.12,
          color: j === 0 ? "#ffd97d" : "#ff72b2", colorEnd: "#fff2d0", shape: 3, swirl: 1.8,
        });
      }
    }
  }, 0.15);

  // Each ally receives a celestial phoenix pillar + blossoming 3D lotus ring
  mates.forEach((m, i) => {
    const d = 0.52 + i * 0.09;
    const foot = v3.toWorld(m.x, m.y + 30, 0, 0.2);
    v3.at(d, () => {
      v3.magicCircle(m, 64, "lotus", "#ff82b8", 1.25, { spin: 1.6 });
      v3.energyPillar(foot, 0.65, 3.8, "#ff78aa", "#ffe8a0", 0.9, { spin: 3.2, taperTop: 1.5 });
      v3.shockRing(foot, 0.15, 2.0, "#ffd878", 0.65, { floor: true, thickness: 0.065 });
      v3.burst(foot.clone().add(new THREE.Vector3(0, 0.3, 0)), 26, {
        speed: 2.6, life: 1.05, size: 0.38, color: "#fff0b0", colorEnd: "#ff74b4", shape: 3, gravity: 1.6, up: 1.8, swirl: 4.5,
      });
      if (i === 0) { c.flash(0.16, "#ffdce8"); v3.cameraKick(0.08, 0.3, 0.25); }
      const gi = tgts.findIndex((q) => Math.abs(q.x - m.x) < 2 && Math.abs(q.y - m.y) < 2);
      if (gi >= 0) c.land(gi);
    });
  });

  return 1.9;
};

/** 3. 引路燈明 (雲階執燈使) — 3D Octagonal Starlight Lantern rises, radiates azure shockwave, wraps all allies in 3D Hex Fresnel Shield Domes */
const yunjie3D: Recipe3D = (c) => {
  const { v3, from, mates } = c;
  const mc = avgPt(mates);
  const lampBase = v3.toWorld(from.x + 10, from.y - 46, 0.2, 0.5);
  const lamp = buildLantern3D("#4ad8ff", 0.85);

  v3.magicCircle(from, 64, "star", "#5ad4ff", 1.35, { spin: 2.0 });

  v3.addObj(lamp, 1.55, (k, s) => {
    const cageMat = lamp.userData.cageMat as THREE.ShaderMaterial;
    cageMat.uniforms.uTime!.value = s * 2;
    const intro = Math.min(1, k * 4.5);
    const outro = Math.min(1, (1 - k) * 3.5);
    lamp.position.set(lampBase.x, lampBase.y + Math.sin(intro * Math.PI * 0.5) * 0.75 + Math.sin(s * 6) * 0.08, lampBase.z);
    (lamp.userData.core as THREE.Mesh).rotation.y = s * 4.5;
    (lamp.userData.ring1 as THREE.Mesh).rotation.z = s * 3.8;
    (lamp.userData.ring2 as THREE.Mesh).rotation.z = -s * 2.8;
    lamp.scale.setScalar(0.85 * (0.3 + 0.7 * easeOut3(intro)) * outro);
    cageMat.uniforms.uOpacity!.value = intro * outro;
  });

  v3.at(0.38, () => {
    c.flash(0.18, "#d4f4ff");
    v3.cameraKick(0.1, 0.35, 0.28);
    v3.flashSphere(lampBase.clone().add(new THREE.Vector3(0, 0.7, 0)), 0.2, 2.4, "#88e8ff", 0.42);
    v3.shockRing(lampBase.clone().add(new THREE.Vector3(0, 0.7, 0)), 0.25, 5.2, "#4cd4ff", 0.75, { thickness: 0.08 });
    v3.magicCircle(mc, 130, "star", "#48c8ff", 1.2, { spin: -1.4, intensity: 0.85 });
    v3.burst(lampBase.clone().add(new THREE.Vector3(0, 0.7, 0)), 42, {
      speed: 5.2, life: 0.9, size: 0.38, color: "#fff2b0", colorEnd: "#42c8ff", shape: 1, gravity: -0.5, swirl: 2.5,
    });
  });

  mates.forEach((m, i) => {
    const d = 0.48 + i * 0.07;
    const foot = v3.toWorld(m.x, m.y + 30, 0, 0.25);
    v3.at(d, () => {
      v3.energyPillar(foot, 0.58, 3.6, "#38b8ff", "#e0faff", 0.72, { spin: 2.8, taperTop: 1.25 });
      v3.shieldDome(m, "#4ed8ff", 1.5, 0.08, 52);
      v3.shockRing(foot, 0.12, 1.7, "#8ae8ff", 0.55, { floor: true, thickness: 0.06 });
      v3.burst(foot.clone().add(new THREE.Vector3(0, 0.3, 0)), 16, {
        speed: 2.2, life: 0.85, size: 0.32, color: "#ffffff", colorEnd: "#48ccff", shape: 1, gravity: 2.0, up: 1.6, swirl: 3.8,
      });
      c.land(i);
    });
  });

  return 1.85;
};

/** 4. 果擲連珠 (菩提小沙彌) — Three luminous 3D emerald-gold spirit pearls with helical energy tails bombard the target */
const puti3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const t = tgts[0]!;
  const a = v3.toWorld(from.x + 18, from.y - 12, 0.2, 0.45);
  const b = v3.toWorld(t.x, t.y, 0.1, 0.45);
  const bFoot = v3.toWorld(t.x, t.y + 30, 0, 0.25);

  v3.magicCircle(from, 56, "lotus", "#48f088", 0.85, { spin: 2.5 });

  let last = 0;
  for (let i = 0; i < 3; i++) {
    const delay = 0.14 + i * 0.17;
    const dur = 0.36;
    last = delay + dur;
    const targetPos = b.clone().add(new THREE.Vector3(0, (i - 1) * 0.35, 0));
    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.32 + i * 0.06, 18, 14),
      createOrbMaterial("#1ad868", "#f6ffaa"),
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.46 + i * 0.08, 0.045, 8, 28),
      new THREE.MeshBasicMaterial({ color: "#b8ff88", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    const grp = new THREE.Group();
    grp.add(orb, ring);
    let lastEmit = 0;

    v3.addObj(grp, dur, (k, s) => {
      (orb.material as THREE.ShaderMaterial).uniforms.uTime!.value = s * 4;
      const p = new THREE.Vector3().lerpVectors(a, targetPos, k);
      p.y += Math.sin(k * Math.PI) * (1.8 - i * 0.35);
      p.z += Math.sin(k * Math.PI) * (i === 1 ? -0.7 : 0.9);
      grp.position.copy(p);
      ring.rotation.x = s * 14;
      ring.rotation.y = s * 10;
      if (s - lastEmit > 0.016) {
        lastEmit = s;
        v3.emit({
          pos: p.clone(),
          vel: new THREE.Vector3(-0.6 + (Math.random() - 0.5), (Math.random() - 0.5) * 1.1, (Math.random() - 0.5)),
          life: 0.48, size: 0.4, sizeEnd: 0.06, color: "#c8ff82", colorEnd: "#1cd66e", shape: 3, swirl: 4.0,
        });
      }
    }, delay);

    v3.at(delay + dur, () => {
      const big = i === 2;
      c.shake(big ? 8 : 3 + i, big ? 240 : 120);
      v3.flashSphere(targetPos, 0.15, big ? 2.1 : 1.15, big ? "#e8ffaa" : "#78ff98", big ? 0.35 : 0.24);
      v3.shockRing(targetPos, 0.12, big ? 2.8 : 1.5, "#68ff8a", big ? 0.48 : 0.32, { thickness: big ? 0.09 : 0.06, tiltX: i * 0.6, tiltY: -0.4 });
      v3.burst(targetPos, big ? 48 : 20, {
        speed: big ? 6.2 : 3.8, life: big ? 0.8 : 0.5, size: big ? 0.42 : 0.3,
        color: big ? "#fff6b0" : "#88ff9e", colorEnd: "#22d46a", shape: 3, gravity: -3.5, up: 1.6, floorY: bFoot.y,
      });
      if (big) {
        c.freeze(70);
        c.flash(0.24, "#dcffba");
        v3.cameraKick(0.22, 0.5, 0.28);
        v3.magicCircle(t, 82, "lotus", "#52ff92", 0.9, { spin: 2.2 });
        c.land(0);
      }
    });
  }

  return last + 0.72;
};

/** 5. 月影連爪 (血月夜叉) — Giant glowing 3D Blood Moon rises behind target + 3 angled 3D crimson crescent claw rips */
const yecha3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const t = tgts[0]!;
  const tPos = v3.toWorld(t.x, t.y, 0.15, 0.35);
  const tFoot = v3.toWorld(t.x, t.y + 30, 0, 0.2);

  v3.magicCircle(from, 56, "abyss", "#ff2244", 0.7, { spin: -3.0 });
  c.dash?.(t, 280);

  // Colossal 3D Blood Moon Sphere + Corona Ring rising behind the target
  const moonPos = tPos.clone().add(new THREE.Vector3(0, 0.7, -1.2));
  const moonMat = createOrbMaterial("#5c0010", "#e61938");
  const moon = new THREE.Mesh(new THREE.SphereGeometry(1.12, 28, 22), moonMat);
  const corona = new THREE.Mesh(
    new THREE.TorusGeometry(1.32, 0.055, 10, 48),
    new THREE.MeshBasicMaterial({ color: "#ff2a48", transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const moonGrp = new THREE.Group();
  moonGrp.add(moon, corona);
  moonGrp.position.copy(moonPos);

  v3.addObj(moonGrp, 1.45, (k, s) => {
    moonMat.uniforms.uTime!.value = s * 1.4;
    const intro = easeOut3(Math.min(1, k * 4));
    const outro = Math.min(1, (1 - k) * 3.2);
    moonGrp.position.y = moonPos.y - (1 - intro) * 1.2;
    moonGrp.scale.setScalar((0.45 + 0.55 * intro) * (0.8 + 0.2 * outro));
    moon.rotation.y = s * 0.9;
    corona.rotation.z = -s * 2.4;
    moonMat.uniforms.uOpacity!.value = intro * outro * 0.95;
    (corona.material as THREE.MeshBasicMaterial).opacity = intro * outro * 0.78;
  });

  // Three spatial 3D triple-claw slashes slicing across target at dramatic angles
  const slashes = [
    { delay: 0.3, tiltX: 0.55, tiltZ: -0.75, scale: 1.35 },
    { delay: 0.45, tiltX: 0.35, tiltZ: 0.65, scale: 1.55 },
    { delay: 0.6, tiltX: 0.72, tiltZ: -0.25, scale: 1.95 },
  ];

  slashes.forEach((sl, idx) => {
    for (let claw = -1; claw <= 1; claw++) {
      const { mesh, mat } = buildSlashArc3D(1.25 * sl.scale, Math.PI * 0.95, 0.38 * sl.scale, "#ff1838", "#ffd4d4");
      mesh.position.copy(tPos).add(new THREE.Vector3(0, claw * 0.26, 0.5));
      mesh.rotation.set(Math.PI * 0.4 + sl.tiltX, -1.3, sl.tiltZ);
      v3.addObj(mesh, 0.36, (k, s) => {
        mat.uniforms.uTime!.value = s * 2;
        const sw = easeOut3(Math.min(1, k * 2.1));
        mesh.rotation.y = -1.5 + sw * 2.4;
        mat.uniforms.uOpacity!.value = Math.sin(k * Math.PI) * 1.2;
      }, sl.delay + (claw + 1) * 0.018);
    }

    v3.at(sl.delay + 0.06, () => {
      const fin = idx === 2;
      c.shake(fin ? 10 : 4 + idx * 2, fin ? 300 : 120);
      v3.flashSphere(tPos, 0.12, fin ? 1.25 : 0.72, "#ff2a48", fin ? 0.28 : 0.18);
      v3.shockRing(tPos, 0.15, fin ? 2.4 : 1.3, "#ff1e3a", fin ? 0.42 : 0.28, { thickness: fin ? 0.065 : 0.045, tiltX: sl.tiltX, tiltY: sl.tiltZ });
      v3.burst(tPos, fin ? 52 : 22, {
        speed: fin ? 7.2 : 4.5, life: fin ? 0.78 : 0.48, size: fin ? 0.42 : 0.3,
        color: "#ffccd4", colorEnd: "#ff1430", shape: 2, gravity: -6.2, up: 1.5, floorY: tFoot.y,
      });
      if (fin) {
        c.freeze(100);
        c.flash(0.35, "#ff8a96");
        v3.cameraKick(0.28, 0.68, 0.34);
        v3.magicCircle(t, 92, "abyss", "#ff2040", 0.95, { spin: -2.8 });
        c.land(0);
      }
    });
  });

  return 1.55;
};

/** 6. 焚天怒鎚 (赤燄戍天君) — Colossal 3D Molten Hammer slams from orbit + volcanic 3D fire vortex pillars under every enemy */
const chiyan3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const mid = avgPt(foes);
  const midFoot = v3.toWorld(mid.x, mid.y + 30, 0, 0.2);

  v3.magicCircle(from, 68, "star", "#ff6818", 0.9, { spin: 2.4 });
  v3.magicCircle(mid, 128, "abyss", "#ff4808", 1.35, { spin: -1.8, delay: 0.18 });

  const ham = buildHammer3D("#ff7a18", 1.35);
  const startP = midFoot.clone().add(new THREE.Vector3(-1.4, 7.6, 0.4));
  const hitP = midFoot.clone().add(new THREE.Vector3(0, 0.75, 0.4));

  v3.addObj(ham, 1.05, (k, s) => {
    const hm = ham.userData.headMat as THREE.ShaderMaterial;
    hm.uniforms.uTime!.value = s * 3;
    (ham.userData.halo as THREE.Mesh).rotation.x = s * 8;
    if (k < 0.36) {
      const f = easeOut3(k / 0.36);
      ham.position.copy(startP).add(new THREE.Vector3(0, (1 - f) * 1.2, 0));
      ham.rotation.set(0, 0, 0.85);
      ham.scale.setScalar(1.35 * (0.3 + 0.7 * f));
    } else if (k < 0.56) {
      const sl = easeIn3((k - 0.36) / 0.2);
      ham.position.lerpVectors(startP, hitP, sl);
      ham.rotation.set(0, 0, 0.85 - sl * 1.45);
      ham.scale.setScalar(1.35);
    } else {
      const fade = Math.max(0, 1 - (k - 0.65) / 0.35);
      ham.position.copy(hitP);
      ham.rotation.set(0, 0, -0.6);
      ham.scale.setScalar(1.35 * Math.max(0.01, fade));
    }
  }, 0.16);

  v3.at(0.16 + 0.59, () => {
    c.freeze(100);
    c.shake(12, 380);
    c.flash(0.45, "#ffd080");
    v3.cameraKick(0.35, 0.9, 0.45);
    v3.flashSphere(midFoot.clone().add(new THREE.Vector3(0, 0.6, 0.3)), 0.3, 3.6, "#ffbc48", 0.42);
    v3.shockRing(midFoot, 0.2, 5.2, "#ff5c10", 0.72, { floor: true, thickness: 0.12 });
    v3.shockRing(midFoot, 0.15, 3.6, "#ffe488", 0.52, { floor: true, thickness: 0.08, delay: 0.06 });
    v3.burst(midFoot.clone().add(new THREE.Vector3(0, 0.3, 0)), 85, {
      speed: 7.8, life: 1.0, size: 0.46, color: "#fff2a0", colorEnd: "#ff3200", shape: 2, gravity: -6.8, up: 4.0, floorY: midFoot.y,
    });

    foes.forEach((p, i) => {
      const fp = v3.toWorld(p.x, p.y + 30, 0, 0.25);
      v3.energyPillar(fp, 0.78, 4.4, "#ff3800", "#ffe478", 0.88, { delay: i * 0.04, spin: 5.5, taperTop: 1.55 });
    });
    tgts.forEach((_, i) => v3.at(i * 0.03, () => c.land(i)));
    v3.shieldDome(from, "#ffd058", 1.3, 0.18, 52);
  });

  return 1.7;
};

/** 7. 九霄鼓雷 (霆鼓雷童子) — 3D Thunder rings build overhead, then a thick multi-branch 3D lightning column strikes down */
const leiding3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const t = tgts[0]!;
  const tPos = v3.toWorld(t.x, t.y, 0.1, 0.35);
  const tFoot = v3.toWorld(t.x, t.y + 30, 0, 0.25);
  const sky = tPos.clone().add(new THREE.Vector3(0, 5.6, 0));

  v3.magicCircle(from, 56, "star", "#ffe248", 0.85, { spin: 3.0 });
  v3.magicCircle(t, 82, "star", "#ffd838", 1.1, { spin: -2.6, delay: 0.15, yOffset: -135 });

  // Three drum-beat thunder shock rings
  [0.2, 0.36, 0.52].forEach((at, i) => {
    v3.at(at, () => {
      v3.shockRing(sky.clone().add(new THREE.Vector3(0, -1.8, 0)), 0.2, 2.2 + i * 0.7, "#ffe858", 0.38, { floor: true, thickness: 0.07 });
      c.shake(2 + i * 1.5, 100);
    });
  });

  v3.at(0.66, () => {
    c.freeze(90);
    c.shake(11, 320);
    c.flash(0.48, "#fff8b0");
    v3.cameraKick(0.3, 0.75, 0.36);

    for (let b = 0; b < 3; b++) {
      const bolt = buildLightning3D(
        sky.clone().add(new THREE.Vector3((b - 1) * 0.45, 0, (b - 1) * 0.2)),
        tFoot.clone().add(new THREE.Vector3((b - 1) * 0.15, 0, 0)),
        b === 0 ? "#ffe84a" : "#64d8ff",
        b === 0 ? 0.11 : 0.065,
        0.55,
      );
      v3.addObj(bolt, 0.38, (k) => {
        const flick = k < 0.25 || (k > 0.4 && k < 0.55) ? 1 : 0.45;
        bolt.scale.set(flick * (1 - k * 0.4), 1, flick * (1 - k * 0.4));
      }, b * 0.03);
    }

    v3.energyPillar(tFoot, 0.85, 6.2, "#ffdc30", "#ffffff", 0.46, { spin: 6.5, taperTop: 1.3 });
    v3.flashSphere(tPos, 0.2, 2.4, "#fff498", 0.35);
    v3.shockRing(tFoot, 0.15, 3.4, "#ffe448", 0.58, { floor: true, thickness: 0.1 });
    v3.burst(tPos, 56, {
      speed: 7.4, life: 0.7, size: 0.38, color: "#ffffff", colorEnd: "#ffd828", shape: 2, gravity: -5.0, floorY: tFoot.y,
    });
    c.land(0);
  });

  return 1.65;
};

/** 8. 焚獄紫焰 (焚獄魔皇) — Sweeping 3D Violet Hellfire Vortex Pillars erupt across all enemies */
const fenyu3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const mid = avgPt(foes);

  v3.magicCircle(from, 68, "abyss", "#b442ff", 0.95, { spin: -2.8 });
  v3.magicCircle(mid, 138, "abyss", "#9a2aff", 1.6, { spin: 1.8, delay: 0.25 });

  foes.forEach((p, i) => {
    const d = 0.36 + i * 0.085;
    const fp = v3.toWorld(p.x, p.y + 30, 0, 0.25);
    v3.at(d, () => {
      v3.energyPillar(fp, 0.88, 4.9, "#7a16ff", "#f6c8ff", 1.0, { spin: -6.0, taperTop: 1.65 });
      v3.shockRing(fp, 0.15, 2.4, "#c868ff", 0.55, { floor: true, thickness: 0.085 });
      v3.flashSphere(fp.clone().add(new THREE.Vector3(0, 0.8, 0)), 0.18, 1.8, "#d488ff", 0.34);
      v3.burst(fp.clone().add(new THREE.Vector3(0, 0.3, 0)), 32, {
        speed: 5.5, life: 0.95, size: 0.4, color: "#f6d6ff", colorEnd: "#8418ff", shape: 0, gravity: 2.2, up: 3.0, swirl: 5.5,
      });
      c.shake(5, 160);
      const gi = tgts.findIndex((q) => Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2);
      if (gi >= 0) c.land(gi);
    });
  });

  v3.at(0.36 + foes.length * 0.085, () => {
    c.freeze(80);
    c.flash(0.32, "#dfb0ff");
    v3.cameraKick(0.28, 0.72, 0.38);
  });

  return 1.85;
};

/** 9. 甘露淨瓶 (渡厄慈尊) — 3D Jade Vase tilts pouring radiant nectar stream + blooming 3D Lotus pedestal + water hex shield */
const duee3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const t = tgts[0]!;
  const tFoot = v3.toWorld(t.x, t.y + 30, 0, 0.25);
  const vasePos = tFoot.clone().add(new THREE.Vector3(-0.7, 3.3, 0.4));

  v3.magicCircle(from, 60, "lotus", "#3ef0c0", 1.1, { spin: 1.6 });

  const vase = buildVase3D("#4ef5cc", 0.85);
  let lastDrop = 0;
  v3.addObj(vase, 1.45, (k, s) => {
    (vase.userData.mat as THREE.ShaderMaterial).uniforms.uTime!.value = s * 2;
    const intro = easeOut3(Math.min(1, k * 4));
    const outro = Math.min(1, (1 - k) * 3.5);
    vase.position.copy(vasePos).add(new THREE.Vector3(-(1 - intro) * 1.2, (1 - intro) * 0.5, 0));
    vase.rotation.z = -easeOut3(Math.max(0, Math.min(1, (k - 0.18) / 0.35))) * 1.25;
    vase.scale.setScalar(0.85 * intro * outro);
    if (k > 0.32 && k < 0.78 && s - lastDrop > 0.025) {
      lastDrop = s;
      v3.emit({
        pos: vasePos.clone().add(new THREE.Vector3(0.5, -0.1, 0)),
        vel: new THREE.Vector3(0.75 + (Math.random() - 0.5) * 0.4, -2.5, (Math.random() - 0.5) * 0.3),
        acc: new THREE.Vector3(0, -6.5, 0),
        life: 0.55, size: 0.34, sizeEnd: 0.08, color: "#e8ffff", colorEnd: "#2cd8ff", shape: 0, floorY: tFoot.y,
      });
    }
  });

  v3.at(0.72, () => {
    const lotus = buildLotus3D("#ff82c4", 1.35);
    lotus.position.copy(tFoot);
    v3.addObj(lotus, 1.3, (k, s) => {
      const open = easeOut3(Math.min(1, k * 3.5));
      const out = Math.min(1, (1 - k) * 3.0);
      lotus.scale.set(1.35 * open, 1.35 * open * out, 1.35 * open);
      lotus.rotation.y = s * 1.1;
    });
    v3.magicCircle(t, 82, "lotus", "#3ef0c0", 1.2, { spin: -1.4 });
    v3.energyPillar(tFoot, 0.72, 3.8, "#28d8ff", "#d8fff4", 0.9, { spin: 2.5, taperTop: 1.4 });
    v3.shieldDome(t, "#58e8ff", 1.3, 0.15, 50);
    v3.burst(tFoot.clone().add(new THREE.Vector3(0, 0.4, 0)), 34, {
      speed: 2.8, life: 1.0, size: 0.36, color: "#ffffff", colorEnd: "#4af5c8", shape: 3, gravity: 1.8, up: 1.8, swirl: 4.0,
    });
    c.land(0);
  });

  return 1.85;
};

/** 10. 金剛不壞 (伏魔金剛羅漢) — Colossal 3D Golden Temple Bell slams down over caster + 3 golden sonic shockwaves strike foes */
const fumo3D: Recipe3D = (c) => {
  const { v3, from, foes } = c;
  const meFoot = v3.toWorld(from.x, from.y + 30, 0, 0.35);
  const foeMid = v3.toWorld(avgPt(foes).x, avgPt(foes).y, 0.1, 0.35);

  v3.magicCircle(from, 86, "lotus", "#ffbe38", 1.5, { spin: 1.8 });

  const bell = buildBell3D("#ffbd38", 1.25);
  const sky = meFoot.clone().add(new THREE.Vector3(0, 6.5, 0));
  v3.addObj(bell, 1.65, (k, s) => {
    (bell.userData.bellMat as THREE.ShaderMaterial).uniforms.uTime!.value = s * 2.5;
    if (k < 0.25) {
      bell.position.lerpVectors(sky, meFoot, easeIn3(k / 0.25));
    } else {
      const ring = Math.max(0, 1 - (k - 0.25) / 0.45);
      bell.position.copy(meFoot).add(new THREE.Vector3(Math.sin(s * 55) * ring * 0.1, 0, 0));
      const out = Math.min(1, (1 - k) * 3.2);
      bell.scale.setScalar(1.25 * (0.85 + 0.15 * out));
      (bell.userData.bellMat as THREE.ShaderMaterial).uniforms.uOpacity!.value = out * 0.85;
    }
  });

  v3.at(0.42, () => {
    c.freeze(70);
    c.shake(8, 300);
    c.flash(0.24, "#ffe9a0");
    v3.cameraKick(0.22, 0.5, 0.3);
    v3.shockRing(meFoot, 0.2, 3.8, "#ffcf48", 0.65, { floor: true, thickness: 0.1 });
    v3.shieldDome(from, "#ffd050", 1.4, 0.12, 56);
    v3.burst(meFoot.clone().add(new THREE.Vector3(0, 0.4, 0)), 36, {
      speed: 5.5, life: 0.75, size: 0.36, color: "#fff6b8", colorEnd: "#ffaa22", shape: 1, gravity: -3.5, up: 2.2,
    });
    // 3 golden sonic wave rings travelling toward the enemy line
    for (let i = 0; i < 3; i++) {
      const wave = new THREE.Mesh(
        new THREE.TorusGeometry(0.9 + i * 0.2, 0.055, 8, 36),
        new THREE.MeshBasicMaterial({ color: "#ffe078", transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      wave.rotation.y = Math.PI * 0.42;
      v3.addObj(wave, 0.55, (k) => {
        wave.position.lerpVectors(meFoot.clone().add(new THREE.Vector3(0.6, 0.8, 0)), foeMid, easeOut3(k));
        wave.scale.setScalar(0.7 + k * 0.9);
        (wave.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.85;
      }, i * 0.1);
    }
    c.land(0);
  });

  return 1.85;
};

/** 11. 當頭棒喝 (般若醒世僧) — 3D Golden Khakkhara Staff slams overhead + Giant glowing 3D 「喝」 Calligraphy Seal shockwave */
const banruo3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const t = tgts[0]!;
  const tPos = v3.toWorld(t.x, t.y, 0.1, 0.35);
  const tFoot = v3.toWorld(t.x, t.y + 30, 0, 0.25);

  v3.magicCircle(from, 58, "lotus", "#ffd248", 0.85, { spin: 2.0 });

  const staff = buildStaff3D("#ffd858", 1.1);
  const start = tFoot.clone().add(new THREE.Vector3(0, 6.2, 0.3));
  v3.addObj(staff, 0.95, (k) => {
    if (k < 0.45) {
      staff.position.lerpVectors(start, tFoot.clone().add(new THREE.Vector3(0, 0.1, 0.3)), easeIn3(k / 0.45));
      staff.rotation.z = (1 - k / 0.45) * 0.25;
    } else {
      staff.position.copy(tFoot).add(new THREE.Vector3(0, 0.1, 0.3));
      const out = Math.max(0, 1 - (k - 0.55) / 0.45);
      staff.scale.setScalar(1.1 * Math.max(0.01, out));
    }
  });

  v3.at(0.45, () => {
    c.freeze(100);
    c.shake(10, 320);
    c.flash(0.36, "#fff0b8");
    v3.cameraKick(0.28, 0.7, 0.34);

    const seal = buildGlyphSeal3D("喝", "#ffe060", 1.25);
    seal.position.copy(tPos).add(new THREE.Vector3(0, 0.9, 0.6));
    v3.addObj(seal, 0.95, (k) => {
      const sc = 0.45 + 0.85 * easeOut3(Math.min(1, k * 3.8));
      seal.scale.setScalar(sc);
      (seal.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 8) * Math.max(0, 1 - Math.max(0, (k - 0.4) / 0.6));
    });

    for (let i = 0; i < 3; i++) {
      v3.shockRing(tPos, 0.2, 2.4 + i * 0.9, "#ffd848", 0.5, { thickness: 0.075, delay: i * 0.07 });
    }
    v3.magicCircle(t, 96, "lotus", "#ffbe30", 1.0, { spin: -2.2 });
    v3.burst(tPos, 42, { speed: 6.2, life: 0.72, size: 0.36, color: "#ffffff", colorEnd: "#ffc830", shape: 1, gravity: -4.5, floorY: tFoot.y });
    stunFx3D(v3, t, 1.35);
    c.land(0);
  });

  return 1.55;
};

/** 12. 定身符陣 (太虛符籙道君) — Colossal rotating 3D Bagua Formation locks enemy arena + spinning 3D golden talismans seal every foe */
const fulu3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const mid = avgPt(foes);
  const fromW = v3.toWorld(from.x, from.y, 0.2, 0.35);

  v3.magicCircle(from, 64, "bagua", "#ffda48", 0.95, { spin: 2.2 });
  v3.magicCircle(mid, 165, "bagua", "#ffd038", 1.9, { spin: 1.4, delay: 0.12, intensity: 0.85 });
  v3.magicCircle(mid, 125, "star", "#fff2a0", 1.75, { spin: -2.0, delay: 0.16, intensity: 0.7 });

  foes.forEach((p, i) => {
    const d = 0.34 + i * 0.075;
    const dstW = v3.toWorld(p.x, p.y, 0.15, 0.5);
    const tal = buildTalisman3D("#ffe260", 1.15);
    v3.addObj(tal, 1.25, (k, s) => {
      if (k < 0.28) {
        const f = easeOut3(k / 0.28);
        tal.position.lerpVectors(fromW, dstW, f);
        tal.position.y += Math.sin(f * Math.PI) * 1.3;
        tal.rotation.set(s * 12, s * 14, s * 9);
      } else {
        tal.position.copy(dstW);
        tal.rotation.set(0, Math.sin(s * 18) * 0.12, 0);
        const out = Math.min(1, (1 - k) * 3.5);
        tal.scale.setScalar(1.15 * out);
      }
    }, d);

    v3.at(d + 0.35, () => {
      const seal = buildGlyphSeal3D("定", "#ff5238", 0.72);
      seal.position.copy(dstW).add(new THREE.Vector3(0, 0.9, 0.2));
      v3.addObj(seal, 0.85, (k) => {
        seal.scale.setScalar(0.5 + 0.65 * easeOut3(Math.min(1, k * 4)));
        (seal.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * 8) * (1 - k);
      });
      v3.shockRing(dstW, 0.15, 1.8, "#ffe048", 0.42, { thickness: 0.065 });
      v3.burst(dstW, 18, { speed: 4.0, life: 0.6, size: 0.3, color: "#fff2a0", colorEnd: "#ff9a18", shape: 1 });
      stunFx3D(v3, p, 1.25);
      c.shake(3, 100);
      const gi = tgts.findIndex((q) => Math.abs(q.x - p.x) < 2 && Math.abs(q.y - p.y) < 2);
      if (gi >= 0) c.land(gi);
    });
  });

  v3.at(0.34 + foes.length * 0.075 + 0.35, () => {
    c.freeze(70);
    c.flash(0.2, "#fff0a8");
    v3.cameraKick(0.16, 0.45, 0.28);
  });

  return 1.95;
};

/** 13. 九轉金丹 (丹爐煉藥童) — 3D Alchemy Cauldron brews a radiant golden elixir + 9 orbiting orbs fly to heal & shield allies */
const danlu3D: Recipe3D = (c) => {
  const { v3, from, mates } = c;
  const meFoot = v3.toWorld(from.x + 12, from.y + 30, 0, 0.35);
  const top = meFoot.clone().add(new THREE.Vector3(0, 2.6, 0.2));

  const caul = buildCauldron3D("#ffba38", 0.9);
  caul.position.copy(meFoot).add(new THREE.Vector3(0, 0.55, 0));
  v3.addObj(caul, 1.25, (k, s) => {
    (caul.userData.bowlMat as THREE.ShaderMaterial).uniforms.uTime!.value = s * 3;
    const intro = easeOut3(Math.min(1, k * 5));
    const out = Math.min(1, (1 - k) * 3.5);
    caul.scale.setScalar(0.9 * intro * out);
    caul.rotation.y = s * 2.2;
  });

  const pill = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 14), createOrbMaterial("#ff9a18", "#fffbe0"));
  v3.addObj(pill, 0.95, (k, s) => {
    (pill.material as THREE.ShaderMaterial).uniforms.uTime!.value = s * 4;
    pill.position.lerpVectors(meFoot.clone().add(new THREE.Vector3(0, 0.8, 0)), top, easeOut3(Math.min(1, k * 1.8)));
    pill.scale.setScalar(0.4 + 0.7 * Math.sin(k * Math.PI));
  }, 0.08);
  v3.burst(meFoot.clone().add(new THREE.Vector3(0, 0.7, 0)), 24, {
    speed: 2.5, life: 0.85, size: 0.32, color: "#fff2a0", colorEnd: "#ff6618", shape: 0, gravity: 2.2, up: 1.5, swirl: 4.5,
  });

  mates.forEach((m, i) => {
    const d = 0.62 + i * 0.07;
    const dstW = v3.toWorld(m.x, m.y, 0.2, 0.35);
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), createOrbMaterial("#ffaa22", "#ffffff"));
    v3.addObj(orb, 0.45, (k) => {
      const p = new THREE.Vector3().lerpVectors(top, dstW, easeOut3(k));
      p.y += Math.sin(k * Math.PI) * 1.5;
      orb.position.copy(p);
    }, d);
    v3.at(d + 0.45, () => {
      healFx3D(v3, m, "#ffd868");
      v3.shieldDome(m, "#ffbe48", 1.1, 0.05, 46);
      c.land(i);
    });
  });

  return 1.85;
};

/** 14. 背山 (崑崙靈龜老祖) — 3D Faceted Jade Kunlun Mountain rises behind guardian + colossal emerald hex-shell barrier */
const lingui3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const meFoot = v3.toWorld(from.x, from.y + 30, 0, -0.3);

  v3.magicCircle(from, 96, "bagua", "#2ce8a8", 1.65, { spin: 1.2 });

  const mt = buildMountain3D("#28e8a4", 1.15);
  mt.position.copy(meFoot);
  v3.addObj(mt, 1.85, (k, s) => {
    (mt.userData.matMain as THREE.ShaderMaterial).uniforms.uTime!.value = s * 2;
    const rise = easeOut3(Math.min(1, k * 3.5));
    const out = Math.min(1, (1 - k) * 3.2);
    mt.scale.set(1.15, 1.15 * rise * out, 1.15);
  }, 0.1);

  v3.at(0.36, () => {
    c.freeze(70);
    c.shake(7, 340);
    v3.cameraKick(0.22, 0.5, 0.3);
    v3.shockRing(meFoot, 0.2, 3.8, "#38f5b4", 0.65, { floor: true, thickness: 0.1 });
    v3.burst(meFoot.clone().add(new THREE.Vector3(0, 0.3, 0)), 36, {
      speed: 5.2, life: 0.85, size: 0.36, color: "#d8fff0", colorEnd: "#18c888", shape: 2, gravity: -5.2, up: 3.0, floorY: meFoot.y,
    });
  });

  v3.at(0.68, () => {
    tgts.forEach((p, i) => {
      v3.shieldDome(p, "#38f5b8", 1.45, i * 0.08, 54);
      v3.magicCircle(p, 64, "bagua", "#38f5b8", 1.0, { spin: -1.6 });
      c.land(i);
    });
  });

  return 1.95;
};

/** 15. 硃筆勾魂 (枉死城判官) — 3D Vermilion Brush slashes a blazing 3D calligraphy checkmark + blue soul wisps torn toward caster */
const panguan3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const t = tgts[0]!;
  const meW = v3.toWorld(from.x, from.y, 0.2, 0.35);
  const tW = v3.toWorld(t.x, t.y, 0.15, 0.45);
  const tFoot = v3.toWorld(t.x, t.y + 30, 0, 0.25);

  v3.magicCircle(from, 58, "abyss", "#ff2a38", 0.9, { spin: -2.2 });

  // 3D Calligraphy Checkmark curve across target
  const pA = tW.clone().add(new THREE.Vector3(-1.35, 0.15, 0.3));
  const pB = tW.clone().add(new THREE.Vector3(-0.35, -1.05, 0.45));
  const pC = tW.clone().add(new THREE.Vector3(1.85, 1.55, 0.55));
  const curve = new THREE.CatmullRomCurve3([pA, pB, pC]);

  const brush = buildBrush3D("#ff2432", 1.0);
  v3.addObj(brush, 0.95, (k) => {
    const u = Math.min(1, k * 1.65);
    brush.position.copy(curve.getPoint(easeOut3(u)));
    brush.rotation.z = -0.45;
    const out = Math.min(1, (1 - k) * 4);
    brush.scale.setScalar(out);
  }, 0.22);

  const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.16, 8, false);
  const tubeMat = createEnergyMaterial("#ff1424", "#ffd0b8", { speed: 4.5, noiseScale: 4.0, intensity: 1.45 });
  const stroke = new THREE.Mesh(tubeGeo, tubeMat);
  v3.addObj(stroke, 1.15, (k, s) => {
    tubeMat.uniforms.uTime!.value = s * 2;
    const drawProg = Math.min(1, k * 2.2);
    tubeGeo.setDrawRange(0, Math.floor(drawProg * tubeGeo.index!.count));
    tubeMat.uniforms.uOpacity!.value = Math.min(1, (1 - k) * 3.0);
  }, 0.26);

  v3.at(0.75, () => {
    c.freeze(100);
    c.shake(9, 300);
    c.flash(0.32, "#ffa8a0");
    v3.cameraKick(0.26, 0.65, 0.32);
    v3.shockRing(tW, 0.15, 2.8, "#ff2a38", 0.48, { thickness: 0.085 });
    v3.magicCircle(t, 86, "abyss", "#ff2030", 0.95, { spin: 2.4 });
    v3.burst(tW, 38, { speed: 5.8, life: 0.7, size: 0.36, color: "#ffd4c8", colorEnd: "#ff1828", shape: 2, gravity: -4.5, floorY: tFoot.y });
    // Blue soul wisps ripped from target toward caster!
    const pullDir = meW.clone().sub(tW);
    for (let i = 0; i < 14; i++) {
      v3.emit({
        pos: tW.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.8, 0)),
        vel: pullDir.clone().multiplyScalar(1.1).add(new THREE.Vector3(0, 1.2 + Math.random(), (Math.random() - 0.5) * 1.2)),
        drag: 0.4, life: 0.85, size: 0.44, sizeEnd: 0.1, color: "#9ce8ff", colorEnd: "#2a7aff", shape: 0, delay: i * 0.03,
      });
    }
    c.land(0);
  });

  return 1.65;
};

/** 16. 引魂燈火 (幽泉引魂使) — 3D Pale-Blue Spirit Lantern sends twin soul-fire helices into ally + ascending speed chevrons */
const yinhun3D: Recipe3D = (c) => {
  const { v3, from, tgts } = c;
  const t = tgts[0]!;
  const lampPos = v3.toWorld(from.x + 8, from.y - 44, 0.2, 0.45);
  const tW = v3.toWorld(t.x, t.y, 0.1, 0.35);
  const tFoot = v3.toWorld(t.x, t.y + 30, 0, 0.25);

  const lamp = buildLantern3D("#58b8ff", 0.9);
  v3.addObj(lamp, 1.5, (k, s) => {
    const cageMat = lamp.userData.cageMat as THREE.ShaderMaterial;
    cageMat.uniforms.uTime!.value = s * 2;
    const intro = Math.min(1, k * 4.5);
    const out = Math.min(1, (1 - k) * 3.5);
    lamp.position.copy(lampPos).add(new THREE.Vector3(0, Math.sin(s * 5) * 0.12, 0));
    (lamp.userData.core as THREE.Mesh).rotation.y = s * 4.0;
    (lamp.userData.ring1 as THREE.Mesh).rotation.z = s * 3.5;
    lamp.scale.setScalar(0.9 * easeOut3(intro) * out);
    cageMat.uniforms.uOpacity!.value = intro * out;
  });

  // Twin streaming soul wisps flying from lantern to ally
  for (let i = 0; i < 16; i++) {
    const d = 0.28 + i * 0.035;
    const side = i % 2 === 0 ? 1 : -1;
    v3.at(d, () => {
      const vel = tW.clone().sub(lampPos).multiplyScalar(1.85);
      vel.y += 1.6;
      vel.z += side * 1.4;
      v3.emit({
        pos: lampPos.clone(),
        vel,
        acc: new THREE.Vector3(0, -3.2, -side * 2.4),
        drag: 0.3, life: 0.56, size: 0.44, sizeEnd: 0.12, color: "#dff6ff", colorEnd: "#3898ff", shape: 0,
      });
    });
  }

  v3.at(0.86, () => {
    v3.magicCircle(t, 76, "star", "#58c8ff", 1.15, { spin: 2.2 });
    v3.energyPillar(tFoot, 0.68, 3.8, "#3898ff", "#e8f8ff", 0.85, { spin: 4.0, taperTop: 1.4 });
    v3.burst(tFoot.clone().add(new THREE.Vector3(0, 0.3, 0)), 30, {
      speed: 2.6, life: 0.95, size: 0.36, color: "#ffffff", colorEnd: "#48b8ff", shape: 1, gravity: 2.5, up: 2.2, swirl: 5.2,
    });
    c.land(0);
  });

  return 1.75;
};

export const RECIPES_3D: Record<string, Recipe3D> = {
  // Original 16 Heroes (Active + Personal Divine Ultimates)
  s_chiyan_a: chiyan3D, u_chiyan: chiyan3D,
  s_yaochi_a: yaochi3D, u_yaochi: yaochi3D,
  s_leiding_a: leiding3D, u_leiding: leiding3D,
  s_yunjie_a: yunjie3D, u_yunjie: yunjie3D,
  s_duee_a: duee3D, u_duee: duee3D,
  s_fumo_a: fumo3D, u_fumo: fumo3D,
  s_banruo_a: banruo3D, u_banruo: banruo3D,
  s_puti_a: puti3D, u_puti: puti3D,
  s_yujian_a: yujian3D, u_yujian: yujian3D,
  s_fulu_a: fulu3D, u_fulu: fulu3D,
  s_danlu_a: danlu3D, u_danlu: danlu3D,
  s_lingui_a: lingui3D, u_lingui: lingui3D,
  s_fenyu_a: fenyu3D, u_fenyu: fenyu3D,
  s_panguan_a: panguan3D, u_panguan: panguan3D,
  s_yinhun_a: yinhun3D, u_yinhun: yinhun3D,
  s_yecha_a: yecha3D, u_yecha: yecha3D,
  // 20 Cross-Mythology Deities & Demon Lords (18 bespoke 3D geometric spectacles, Active + Personal Ultimates!)
  ...SPECTACLE_RECIPES,
};

// ========================================================================= 4-Faction Full-Screen 3D Divine Ultimates

export function ultFx3D(v3: Vfx3D, fac: Faction, targets: Pt[], healers: Pt[], W: number, H: number): void {
  if (!v3.ready) return;
  const pal = FAC3D[fac] ?? FAC3D.tian;
  const centerPt: Pt = targets.length ? avgPt(targets) : { x: W * 0.65, y: H * 0.5 };
  const centerW = v3.toWorld(centerPt.x, centerPt.y + 30, 0, 0.2);

  v3.cameraKick(0.42, 1.15, 0.65);
  v3.magicCircle(centerPt, 185, pal.circle, pal.main, 1.75, { spin: 1.6, intensity: 1.0 });
  v3.magicCircle(centerPt, 140, "star", pal.hot, 1.55, { spin: -2.4, intensity: 0.9 });

  if (fac === "tian") {
    // 九霄雷罰 — Multiple giant 3D heavenly lightning pillars strike every target
    targets.forEach((p, i) => {
      const fp = v3.toWorld(p.x, p.y + 30, 0, 0.3);
      const sky = fp.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 7.5, 0));
      v3.at(0.08 + i * 0.08, () => {
        const bolt = buildLightning3D(sky, fp, "#ffe650", 0.13, 0.65, 13);
        v3.addObj(bolt, 0.45, (k) => bolt.scale.set(1 - k * 0.5, 1, 1 - k * 0.5));
        v3.energyPillar(fp, 0.9, 6.8, "#ffcf30", "#ffffff", 0.58, { spin: 6.0 });
        v3.shockRing(fp, 0.2, 3.2, "#ffe868", 0.6, { floor: true, thickness: 0.1 });
        v3.burst(fp.clone().add(new THREE.Vector3(0, 0.5, 0)), 38, {
          speed: 6.8, life: 0.85, size: 0.42, color: "#ffffff", colorEnd: "#ffd028", shape: 2, gravity: -5.5, floorY: fp.y,
        });
      });
    });
  } else if (fac === "xuan") {
    // 星河劍陣 — 3D Starlight sword barrage from all directions
    for (let i = 0; i < 24; i++) {
      const p = targets[i % Math.max(1, targets.length)] ?? centerPt;
      const fp = v3.toWorld(p.x + (Math.random() - 0.5) * 80, p.y + 20, 0, (Math.random() - 0.5) * 1.2);
      const start = fp.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 7.5, -1));
      const sw = buildSword3D("#28e0ff", "#ffffff", 0.78);
      v3.addObj(sw, 0.7, (k, s) => {
        const m = sw.userData.energyMat as THREE.ShaderMaterial | undefined;
        if (m) m.uniforms.uTime!.value = s * 2;
        sw.position.lerpVectors(start, fp, easeIn3(Math.min(1, k * 2.8)));
        sw.rotation.set(Math.PI, s * 6, 0);
      }, 0.05 + i * 0.028);
    }
    v3.energyPillar(centerW, 1.5, 6.8, "#22c8ff", "#ffffff", 0.9, { spin: 5.5, taperTop: 1.8 });
  } else if (fac === "you") {
    // 九幽業火 — Enormous twin 3D violet abyss vortexes
    targets.forEach((p, i) => {
      const fp = v3.toWorld(p.x, p.y + 30, 0, 0.25);
      v3.energyPillar(fp, 1.0, 5.8, "#7e18ff", "#f6ccff", 1.05, { delay: i * 0.06, spin: -6.5, taperTop: 1.8 });
      v3.shockRing(fp, 0.2, 3.0, "#c864ff", 0.65, { floor: true, thickness: 0.1, delay: i * 0.06 });
    });
  } else {
    // 佛門 萬佛朝宗 — Golden radiant heaven pillars + team healing lotuses
    v3.energyPillar(centerW, 1.6, 7.0, "#ffa628", "#fff4c0", 1.1, { spin: 3.2, taperTop: 1.6 });
    v3.shockRing(centerW, 0.3, 5.8, "#ffd868", 0.85, { floor: true, thickness: 0.12 });
    healers.forEach((h, i) => v3.at(0.12 + i * 0.06, () => healFx3D(v3, h, "#ffd870")));
  }

  v3.burst(centerW.clone().add(new THREE.Vector3(0, 1.0, 0)), 90, {
    speed: 8.2, life: 1.2, size: 0.48, color: "#ffffff", colorEnd: pal.main, shape: 1, gravity: -2.0, up: 3.5, swirl: 3.5,
  });
}
