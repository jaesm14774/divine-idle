// 神器降臨: the five faction artifacts (modelled in Blender by scripts/blender/artifacts.py, shipped as glTF in
// public/assets/models) descend onto the field when the team 神通 fires. They are real lit, metallic 3D meshes,
// unlike the additive energy shapes of the other recipes, so the biggest moment of a fight looks different from
// every basic hit. Models are loaded in the background once the 3D layer is up; until one has arrived, the
// ultimate simply plays without it.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { Faction } from "../../core/types";
import type { Pt } from "./engine";
import type { Vfx3D } from "./vfx3d";
import { FAC3D } from "./recipes3d";

export const ARTIFACT_FACTIONS: readonly Faction[] = ["tian", "fan", "xuan", "you", "yao"];
export const artifactUrl = (f: Faction): string => `./assets/models/artifact_${f}.glb`;

const loaded = new Map<Faction, THREE.Group>();
const pending = new Map<Faction, Promise<THREE.Group | null>>();

/** fetch one artifact (once); resolves null when the file or WebGL loader fails */
export function loadArtifact(f: Faction): Promise<THREE.Group | null> {
  let p = pending.get(f);
  if (!p) {
    p = new GLTFLoader().loadAsync(artifactUrl(f)).then((g) => { loaded.set(f, g.scene); return g.scene; }, (e) => { console.warn("artifact", f, e); return null; });
    pending.set(f, p);
  }
  return p;
}

/** start loading all five, one after another so they never compete with the battle's first frames */
export function preloadArtifacts(): void {
  void ARTIFACT_FACTIONS.reduce<Promise<unknown>>((acc, f) => acc.then(() => loadArtifact(f)), Promise.resolve());
}

export const artifactReady = (f: Faction): boolean => loaded.has(f);

let env: THREE.Texture | null = null;
function envMap(v3: Vfx3D): THREE.Texture | null {
  if (env) return env;
  const gl = v3.gl;
  if (!gl) return null;
  const pm = new THREE.PMREMGenerator(gl);
  env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  return env;
}

/** a private copy (the effect layer disposes what it removes, the cached model must survive) */
function instance(src: THREE.Group, v3: Vfx3D): { root: THREE.Group; mats: THREE.MeshStandardMaterial[] } {
  const root = src.clone(true);
  const mats: THREE.MeshStandardMaterial[] = [];
  const e = envMap(v3);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry = m.geometry.clone();
    const mat = (m.material as THREE.MeshStandardMaterial).clone();
    mat.transparent = true;
    mat.envMap = e;
    mat.envMapIntensity = 0.72;
    mat.userData.emit = Math.min(0.6, mat.emissiveIntensity);
    m.material = mat;
    mats.push(mat);
  });
  return { root, mats };
}

const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);
const easeIn = (k: number) => k * k * k;

/**
 * The artifact of `fac` falls from the sky above the enemies, lands with a slam (shockwaves on every target),
 * hovers while it glows, then dissolves upward. Returns false when the model is not loaded yet.
 */
export function artifactDescent(v3: Vfx3D, fac: Faction, targets: Pt[], W: number, H: number): boolean {
  const src = loaded.get(fac);
  if (!v3.ready || !src) return false;
  const pal = FAC3D[fac] ?? FAC3D.tian;
  const c: Pt = targets.length ? { x: targets.reduce((s, p) => s + p.x, 0) / targets.length, y: targets.reduce((s, p) => s + p.y, 0) / targets.length } : { x: W * 0.65, y: H * 0.5 };
  const ground = v3.toWorld(c.x, c.y + 30, 0, 0.6);
  const hover = ground.clone().add(new THREE.Vector3(0, fac === "tian" ? 2.3 : 2.6, 0.4));
  const sky = hover.clone().add(new THREE.Vector3(fac === "yao" ? -5 : 0.6, 7.5, -3));
  const { root, mats } = instance(src, v3);

  const rig = new THREE.Group();
  rig.add(root);
  // lighting only exists while the artifact does: warm key from the front, faction-coloured rim from behind
  const key = new THREE.DirectionalLight("#fff1d6", 1.55); key.position.set(2, 4, 6); rig.add(key);
  const rim = new THREE.PointLight(pal.main, 12, 10, 1.8); rim.position.set(-1.5, 1.5, -2); rig.add(rim);
  rig.add(new THREE.HemisphereLight("#ffeacc", "#1a1030", 0.55));

  const S = fac === "tian" ? 1.85 : 1.55;
  const LAND = 0.62, DUR = 2.15;
  let slammed = false;
  const slam = (): void => {
    slammed = true;
    v3.cameraKick(0.55, 1.4, 0.5);
    v3.flashSphere(ground.clone().add(new THREE.Vector3(0, 0.6, 0)), 0.25, 1.8, pal.hot, 0.28);
    v3.shockRing(ground, 0.3, 5.2, pal.main, 0.75, { floor: true, thickness: 0.12 });
    v3.shockRing(ground, 0.2, 3.4, pal.hot, 0.55, { floor: true, thickness: 0.07, delay: 0.08 });
    v3.burst(ground.clone().add(new THREE.Vector3(0, 0.4, 0)), 60, { speed: 8, life: 0.9, size: 0.4, color: "#ffffff", colorEnd: pal.main, shape: 2, gravity: -6, floorY: ground.y });
    targets.forEach((p, i) => {
      const fp = v3.toWorld(p.x, p.y + 30, 0, 0.3);
      v3.shockRing(fp, 0.1, 1.6, pal.hot, 0.5, { floor: true, thickness: 0.06, delay: 0.05 + i * 0.04 });
      v3.burst(fp.clone().add(new THREE.Vector3(0, 0.5, 0)), 16, { speed: 5, life: 0.6, size: 0.3, color: pal.hot, colorEnd: pal.main, shape: 1, gravity: -4 });
    });
  };

  v3.addObj(rig, DUR, (k, s) => {
    let pos: THREE.Vector3, sc: number, fade = 1;
    if (s < LAND) {
      const e = easeIn(s / LAND);
      pos = sky.clone().lerp(fac === "tian" ? ground.clone().add(new THREE.Vector3(0, 1.4, 0.4)) : hover, e);
      sc = S * (0.35 + 0.65 * easeOut(s / LAND));
    } else {
      if (!slammed) slam();
      const h = (s - LAND) / (DUR - LAND);
      const bob = Math.sin(h * Math.PI * 2) * 0.12;
      const settle = fac === "tian" ? ground.clone().add(new THREE.Vector3(0, 1.4 + easeOut(Math.min(1, h * 3)) * 0.9, 0.4)) : hover;
      pos = settle.clone().add(new THREE.Vector3(0, bob + Math.max(0, h - 0.7) * 3.2, 0));
      sc = S * (1 + Math.max(0, h - 0.7) * 0.6);
      fade = h < 0.7 ? 1 : 1 - (h - 0.7) / 0.3;
    }
    rig.position.copy(pos);
    rig.scale.setScalar(sc);
    // per-artifact motion: the sword stands tip-down, discs spin face-on, the bell swings, the crescent wheels in
    if (fac === "tian") root.rotation.set(0, Math.sin(s * 2) * 0.25, Math.sin(s * 9) * 0.04 * (s < LAND ? 1 : 0.3));
    else if (fac === "you") root.rotation.set(0.15, s * 0.8, Math.sin(s * 7) * (s < LAND ? 0.05 : 0.32 * Math.exp(-(s - LAND) * 1.6)));
    else root.rotation.set(0.12, Math.sin(s * 1.5) * 0.2, -(s < LAND ? 18 * s : 18 * LAND + (s - LAND) * 2.2));
    const glow = s < LAND ? 0.8 : 0.8 + 0.7 * Math.exp(-(s - LAND) * 3);
    for (const m of mats) { m.opacity = fade * 0.92; m.emissiveIntensity = (m.userData.emit as number) * glow; }
    key.intensity = 1.55 * fade; rim.intensity = 12 * fade * glow;
    void k;
  });
  return true;
}

const CIRCLE_OF: Record<string, "bagua" | "lotus" | "star" | "sword" | "abyss"> = {
  tian: "sword", fan: "lotus", xuan: "bagua", you: "abyss", yao: "star",
};

/**
 * 神威奧義 "ascension": the caster of a personal ultimate rises on stacked magic circles inside a column of light,
 * with motes spiralling up around them. Drawn only on the caster, so it marks *who* is about to do something big
 * before the skill's own effect plays.
 */
export function ascension(v3: Vfx3D, pt: Pt, fac: Faction): void {
  if (!v3.ready) return;
  const pal = FAC3D[fac] ?? FAC3D.tian;
  const style = CIRCLE_OF[fac] ?? "star";
  const s = v3.pxScale();
  // three crisp circles stacked up the body, balanced so overlapping ultimates never white-out the arena
  v3.magicCircle(pt, 64, style, pal.main, 1.1, { spin: 1.8, intensity: 0.55 });
  v3.magicCircle(pt, 46, style, pal.hot, 0.95, { spin: -2.6, delay: 0.1, yOffset: -6, intensity: 0.45 });
  v3.magicCircle(pt, 30, style, pal.hot, 0.85, { spin: 3.4, delay: 0.2, yOffset: -40, intensity: 0.38 });
  const base = v3.toWorld(pt.x, pt.y + 30);
  v3.energyPillar(base, 16 * s, 140 * s, pal.hot, pal.main, 0.85, { spin: 3.0, taperTop: 0.55 });
  v3.shockRing(base, 8 * s, 72 * s, pal.hot, 0.5, { floor: true, thickness: 0.05 });
  v3.flashSphere(v3.toWorld(pt.x, pt.y - 10), 3 * s, 26 * s, pal.hot, 0.24, 0.05);
  // motes spiralling up the column
  v3.burst(base, 24, { speed: 1.2, life: 1.0, size: 0.25, color: pal.hot, colorEnd: pal.main, up: 3.2, gravity: 0.6, swirl: 5, spreadZ: 0.5 });
  v3.burst(v3.toWorld(pt.x, pt.y - 20), 10, { speed: 2.2, life: 0.48, size: 0.26, color: pal.hot, colorEnd: pal.main, shape: 1, gravity: -2 });
}

/** the killing blow of a wave: a vertical light slash and a ring of embers where the last enemy fell */
export function finisherFx(v3: Vfx3D, pt: Pt, fac: Faction, boss: boolean): void {
  if (!v3.ready) return;
  const pal = FAC3D[fac] ?? FAC3D.tian;
  const s = v3.pxScale();
  const c = v3.toWorld(pt.x, pt.y - 10);
  v3.flashSphere(c, 6 * s, (boss ? 120 : 70) * s, "#ffffff", 0.24);
  v3.shockRing(v3.toWorld(pt.x, pt.y + 30), 8 * s, (boss ? 190 : 120) * s, pal.hot, 0.75, { floor: true, thickness: 0.1 });
  v3.shockRing(c, 6 * s, (boss ? 110 : 70) * s, "#ffffff", 0.45, { tiltX: 0, tiltY: 0, thickness: 0.05, delay: 0.06 });
  v3.burst(c, boss ? 70 : 40, { speed: boss ? 7 : 5, life: 0.9, size: 0.32, color: "#fff6d8", colorEnd: pal.main, gravity: -4, floorY: v3.toWorld(pt.x, pt.y + 34).y });
  v3.cameraKick(boss ? 0.6 : 0.35, boss ? 1.2 : 0.8, boss ? 0.55 : 0.4);
}

const OMEN_COL: Record<string, [string, string]> = {
  ult: ["#ffb347", "#ff4a2a"], spirit: ["#e8fbff", "#5fd6ff"], gold: ["#fff1a0", "#ffb81f"], dew: ["#d9fff4", "#36d3b0"],
};

/** a 天降祥瑞 caught: it bursts into light that rains down on the team */
export function omenFx3D(v3: Vfx3D, pt: Pt, kind: string): void {
  if (!v3.ready) return;
  const [hot, main] = OMEN_COL[kind] ?? OMEN_COL.gold!;
  const s = v3.pxScale();
  const c = v3.toWorld(pt.x, pt.y);
  v3.flashSphere(c, 4 * s, 60 * s, hot, 0.3);
  v3.shockRing(c, 6 * s, 80 * s, main, 0.5, { tiltX: 0, tiltY: 0, thickness: 0.05 });
  v3.burst(c, 36, { speed: 4.2, life: 1.1, size: 0.3, color: hot, colorEnd: main, shape: 1, gravity: -3.5 });
  v3.burst(c, 18, { speed: 1.4, life: 1.4, size: 0.22, color: "#ffffff", colorEnd: hot, gravity: -6, swirl: 3 });
}
