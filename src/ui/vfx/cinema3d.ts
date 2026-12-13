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
    mat.envMapIntensity = 1.4;
    mat.userData.emit = mat.emissiveIntensity;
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
  const key = new THREE.DirectionalLight("#fff1d6", 3.2); key.position.set(2, 4, 6); rig.add(key);
  const rim = new THREE.PointLight(pal.main, 40, 12, 1.6); rim.position.set(-1.5, 1.5, -2); rig.add(rim);
  rig.add(new THREE.HemisphereLight("#fff6e0", "#1a1030", 0.9));

  const S = fac === "tian" ? 2.0 : 1.75;
  const LAND = 0.62, DUR = 2.15;
  let slammed = false;
  const slam = (): void => {
    slammed = true;
    v3.cameraKick(0.55, 1.4, 0.5);
    v3.flashSphere(ground.clone().add(new THREE.Vector3(0, 0.6, 0)), 0.3, 3.2, pal.hot, 0.32);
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
    const glow = s < LAND ? 1 : 1 + 2.5 * Math.exp(-(s - LAND) * 3);
    for (const m of mats) { m.opacity = fade; m.emissiveIntensity = (m.userData.emit as number) * glow; }
    key.intensity = 3.2 * fade; rim.intensity = 40 * fade * glow;
    void k;
  });
  return true;
}
