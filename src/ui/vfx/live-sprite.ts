// 2.5D Live Mesh-Deformation Sprite Renderer (Live2D-like soft skeletal motion) + Multi-Pose Expression State Machine.
// Uses a single lightweight transparent Three.js WebGL context to render every unit on the battlefield with:
// - Foot-pinned breathing & torso inflation (no more floating flat image bobbing)
// - Independent head nodding / tilting / idle quirks
// - Flowing wind-wave physics on ribbons, sleeves, hair, scarves, and tails
// - Multi-pose texture switching (idle / attack / cast / hurt / stun / victory) when pose sheets exist
// - Expressive physical hurt recoil, pain shudder, hit-flash & red flush, cast wind-up, and attack lunge!

import * as THREE from "three";
import posesConfig from "../../data/poses.json";
import { art } from "../art";

export type PoseState = "idle" | "attack" | "cast" | "hurt" | "stun" | "victory" | "charge";

/** Heroes that have dedicated 4-pose multi-expression sheets under public/assets/heroes/poses/<id>_<pose>.png */
export const MULTI_POSE_HEROES = new Set<string>(posesConfig.multiPoseHeroes);

interface AfterimageGhost {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  born: number;
  dur: number;
}

/**
 * Size of the sprite quad inside its DOM box, like CSS object-fit: contain.
 * The quad used to fill the whole box, which stretched every portrait whose shape is not the box's (a 0.6-wide Q-version
 * hero in a near-square box came out 1.6x too wide). Until the image has loaded the box is used as is.
 */
export function containSize(tex: { image?: unknown } | null | undefined, boxW: number, boxH: number): [number, number] {
  const img = tex?.image as { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number } | undefined;
  const iw = img?.naturalWidth || img?.width || 0, ih = img?.naturalHeight || img?.height || 0;
  if (!iw || !ih || boxW <= 0 || boxH <= 0) return [boxW, boxH];
  const a = iw / ih;
  return a > boxW / boxH ? [boxW, boxW / a] : [boxH * a, boxH];
}

interface UnitRig {
  uid: number;
  defId: string;
  cat: string;
  flipX: boolean;
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  textures: Partial<Record<"idle" | "attack" | "cast" | "hurt", THREE.Texture>>;
  baseTex: THREE.Texture;
  state: PoseState;
  stateAt: number;
  stateDur: number;
  hurtStrong: boolean;
  phase: number;
  nextQuirkAt: number;
  quirkUntil: number;
  // Screen-space pixel rect synced from DOM unit box
  cx: number;
  bottomY: number;
  w: number;
  h: number;
  offsetX: number;
  offsetY: number;
  dashStart: number;
  dashDur: number;
  dashDx: number;
  dashDy: number;
  alive: boolean;
  fade: number;
  auraColor: THREE.Color;
  isSSR: boolean;
  isBoss: boolean;
  enraged: boolean;
}

const STATE_CODE: Record<PoseState, number> = {
  idle: 0,
  attack: 1,
  cast: 2,
  hurt: 3,
  stun: 4,
  victory: 5,
  charge: 6,
};

const VERTEX_SHADER = `
  uniform float uTime;
  uniform float uPhase;
  uniform float uState;       // 0 idle, 1 attack, 2 cast, 3 hurt, 4 stun, 5 victory
  uniform float uStateK;      // 0..1 progress within current action state
  uniform float uHurtStrong;  // 0..1 intensity of hit recoil
  uniform float uQuirk;       // 0..1 playful idle micro-motion
  uniform float uFlip;        // 1 facing right, -1 facing left
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec3 p = position; // local plane: x in [-0.5, 0.5], y in [0, 1] (0 = feet pinned on floor, 1 = head top)

    float y = uv.y;
    float xCentered = uv.x - 0.5;
    float footPin = smoothstep(0.04, 0.24, y);        // feet stay grounded on the jade terrace
    float torso = smoothstep(0.14, 0.55, y) * (1.0 - smoothstep(0.68, 0.92, y));
    float upper = smoothstep(0.22, 0.82, y);
    float head = smoothstep(0.56, 0.88, y);
    float sideEdge = pow(clamp(abs(xCentered) * 2.0, 0.0, 1.0), 1.45) * smoothstep(0.12, 0.5, y);

    float t = uTime + uPhase;

    // 1. Organic chest breathing + gentle alive sway (feet stay planted!)
    float breath = sin(t * 2.75);
    p.y += breath * 0.014 * footPin;
    p.x += xCentered * breath * 0.022 * torso;
    p.x += sin(t * 1.45) * 0.018 * upper;

    // 2. Independent head micro-nod & curious tilt + periodic idle quirk
    float nod = sin(t * 2.75 - 0.7) * 0.012 + uQuirk * sin(uTime * 10.0) * 0.022;
    p.y += nod * head;
    p.x += (sin(t * 1.15) * 0.022 + uQuirk * 0.035 * uFlip) * head;

    // 3. Secondary wind physics on outer ribbons, sleeves, scarf, hair tips, feathers & tails
    float windAmp = (uState > 1.5 && uState < 2.5) ? 2.4 : 1.0; // stronger wind during ultimate cast!
    float wave1 = sin(t * 4.4 - y * 6.5 + xCentered * 4.0);
    float wave2 = cos(t * 6.8 - y * 9.5);
    p.x += (wave1 * 0.024 + wave2 * 0.010) * sideEdge * windAmp;
    p.y += (wave1 * 0.012) * sideEdge * windAmp;

    // 4. State-driven skeletal action deformations
    if (uState > 0.5 && uState < 1.5) {
      // ATTACK: wind-up crouch -> explosive forward lean & stretch -> elastic rebound
      float k = uStateK;
      float lean = k < 0.22
        ? -sin((k / 0.22) * 1.5708) * 0.10
        : (k < 0.56 ? sin(((k - 0.22) / 0.34) * 3.14159) * 0.22 : -sin(((k - 0.56) / 0.44) * 3.14159) * 0.04);
      float squash = k < 0.22 ? -0.06 * (k / 0.22) : (k < 0.52 ? 0.07 * sin(((k - 0.22) / 0.30) * 3.14159) : 0.0);
      p.x += lean * uFlip * upper;
      p.y += squash * footPin;
      p.x += xCentered * (-squash * 0.8) * torso;
    } else if (uState > 1.5 && uState < 2.5) {
      // CAST SKILL: deep gather -> proud soaring lift & chest expansion
      float k = uStateK;
      float lift = k < 0.25 ? -0.05 * sin((k / 0.25) * 3.14159) : sin(clamp((k - 0.2) / 0.8, 0.0, 1.0) * 3.14159) * 0.11;
      float swell = sin(k * 3.14159) * 0.065;
      p.y += lift * footPin;
      p.x += xCentered * swell * upper;
      p.x += -0.04 * uFlip * sin(k * 3.14159) * head;
    } else if (uState > 2.5 && uState < 3.5) {
      // HURT / PAIN RECOIL: sharp knockback bend-back, head snap & pain shudder!
      float k = uStateK;
      float impact = pow(1.0 - k, 1.6);
      float bendBack = sin(min(1.0, k * 2.8) * 1.5708) * impact * (0.20 + 0.11 * uHurtStrong);
      float shudder = sin(uTime * 58.0) * impact * (0.026 + 0.018 * uHurtStrong);
      float crunch = impact * (0.07 + 0.04 * uHurtStrong);
      p.x += (-bendBack * uFlip + shudder) * upper;
      p.y -= crunch * torso;
      p.x += xCentered * crunch * 0.9 * torso;
      p.x += -bendBack * 0.55 * uFlip * head;
    } else if (uState > 3.5 && uState < 4.5) {
      // STUNNED: dizzy figure-8 head wobble & slumped shoulders
      p.x += sin(uTime * 7.5) * 0.075 * head;
      p.y -= (0.045 + cos(uTime * 15.0) * 0.015) * upper;
    } else if (uState > 4.5 && uState < 5.5) {
      // VICTORY: happy rhythmic bounce
      float hop = abs(sin(uTime * 7.2 + uPhase));
      p.y += hop * 0.08;
      p.x += sin(uTime * 7.2 + uPhase) * 0.03 * upper;
    } else if (uState > 5.5) {
      // CHARGE: intense high-frequency tremor & crouched power build-up (boss/caster windup)
      p.x += sin(uTime * 52.0) * 0.022 * upper;
      p.y -= 0.035 * footPin;
      p.x += xCentered * (0.04 + 0.025 * sin(uTime * 22.0)) * torso;
    }

    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  uniform sampler2D uMap;
  uniform float uFlip;
  uniform float uState;
  uniform float uStateK;
  uniform float uHurtStrong;
  uniform float uFade;
  uniform vec3 uAuraColor;
  uniform float uGlowBoost;
  uniform float uEnraged;
  varying vec2 vUv;

  void main() {
    vec2 uv = vec2(uFlip < 0.0 ? 1.0 - vUv.x : vUv.x, vUv.y);
    vec4 tex = texture2D(uMap, uv);
    if (tex.a < 0.02) discard;

    vec3 col = tex.rgb;

    // Hurt: brief white impact flash + painful crimson cheek/body tint
    if (uState > 2.5 && uState < 3.5) {
      float flash = exp(-uStateK * 9.0) * (0.55 + 0.35 * uHurtStrong);
      float painRed = sin(uStateK * 3.14159) * (0.24 + 0.16 * uHurtStrong);
      col = mix(col, vec3(1.0, 0.28, 0.32), painRed);
      col = mix(col, vec3(1.0, 0.98, 0.96), flash);
    }
    // Cast: luminous divine aura brighten & warm faction tint
    else if (uState > 1.5 && uState < 2.5) {
      float glow = sin(uStateK * 3.14159) * 0.28;
      col += uAuraColor * glow + vec3(0.08) * glow;
    }
    // Stunned: slightly desaturated dizzy look
    else if (uState > 3.5 && uState < 4.5) {
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(col, vec3(l) * 0.88, 0.45);
    }
    // Charging: pulsing crimson warning aura
    else if (uState > 5.5) {
      float p = 0.5 + 0.5 * sin(uStateK * 24.0);
      col = mix(col, vec3(1.0, 0.35, 0.22), 0.18 + p * 0.22);
    }

    // Subtle heroic rim glow for SSR / enraged bosses
    if (uGlowBoost > 0.01) {
      col += uAuraColor * uGlowBoost * 0.08;
    }
    if (uEnraged > 0.5) {
      col = mix(col, col * vec3(1.25, 0.82, 0.78), 0.35);
    }

    float a = tex.a * uFade;
    gl_FragColor = vec4(col, a);
  }
`;

export interface RigSpec {
  uid: number;
  defId: string;
  cat: string;
  flipX: boolean;
  auraHex: string;
  isSSR: boolean;
  isBoss: boolean;
}

export class LiveSpriteStage {
  ready = false;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.OrthographicCamera | null = null;
  private loader = new THREE.TextureLoader();
  private texCache = new Map<string, THREE.Texture>();
  private rigs = new Map<number, UnitRig>();
  private pending = new Map<number, RigSpec>();
  private ghosts: AfterimageGhost[] = [];
  private sharedGeo: THREE.PlaneGeometry | null = null;
  private t = 0;
  private rw = 800;
  private rh = 480;

  attach(canvas: HTMLCanvasElement, w: number, h: number, dpr: number): void {
    this.rw = Math.max(8, w);
    this.rh = Math.max(8, h);
    if (!this.renderer) {
      try {
        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: true,
          antialias: true,
          premultipliedAlpha: false,
          powerPreference: "high-performance",
        });
        renderer.setClearColor(0x000000, 0);

        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(0, this.rw, 0, -this.rh, -100, 100);
        camera.position.z = 10;

        // Plane with origin at bottom-center (x in [-0.5, 0.5], y in [0, 1]) so feet stay pinned!
        const geo = new THREE.PlaneGeometry(1, 1, 20, 24);
        geo.translate(0, 0.5, 0);

        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;
        this.sharedGeo = geo;
        this.ready = true;
        // Flush any units that were registered during initial sync() before first resize()/attach()
        for (const spec of this.pending.values()) this.ensureUnit(spec);
        this.pending.clear();
      } catch {
        this.ready = false;
        return;
      }
    }
    this.resize(w, h, dpr);
  }

  resize(w: number, h: number, dpr: number): void {
    this.rw = Math.max(8, w);
    this.rh = Math.max(8, h);
    if (!this.ready || !this.renderer || !this.camera) return;
    this.renderer.setPixelRatio(Math.min(dpr, 2));
    this.renderer.setSize(this.rw, this.rh, false);
    this.camera.left = 0;
    this.camera.right = this.rw;
    this.camera.top = 0;
    this.camera.bottom = -this.rh;
    this.camera.updateProjectionMatrix();
  }

  private loadTex(url: string): THREE.Texture {
    const cached = this.texCache.get(url);
    if (cached) return cached;
    const tex = this.loader.load(url);
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    this.texCache.set(url, tex);
    return tex;
  }

  ensureUnit(opts: RigSpec): boolean {
    if (!this.ready || !this.scene || !this.sharedGeo) {
      this.pending.set(opts.uid, opts);
      return false;
    }
    this.pending.delete(opts.uid);
    let rig = this.rigs.get(opts.uid);
    if (rig) return true;

    const baseUrl = art(opts.cat, opts.defId);
    const baseTex = this.loadTex(baseUrl);
    const textures: UnitRig["textures"] = {};

    // Preload 4 dedicated multi-pose & multi-expression sprites if available for this hero!
    if (opts.cat === "heroes" && MULTI_POSE_HEROES.has(opts.defId)) {
      textures.idle = this.loadTex(art("heroes/poses", `${opts.defId}_idle`));
      textures.attack = this.loadTex(art("heroes/poses", `${opts.defId}_attack`));
      textures.cast = this.loadTex(art("heroes/poses", `${opts.defId}_cast`));
      textures.hurt = this.loadTex(art("heroes/poses", `${opts.defId}_hurt`));
    }

    const auraColor = new THREE.Color(opts.auraHex);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: {
        uMap: { value: textures.idle ?? baseTex },
        uTime: { value: 0 },
        uPhase: { value: (opts.uid * 1.73) % 6.28 },
        uState: { value: 0 },
        uStateK: { value: 0 },
        uHurtStrong: { value: 0 },
        uQuirk: { value: 0 },
        uFlip: { value: opts.flipX ? -1 : 1 },
        uFade: { value: 1 },
        uAuraColor: { value: auraColor },
        uGlowBoost: { value: opts.isSSR || opts.isBoss ? 1 : 0 },
        uEnraged: { value: 0 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
    });

    const mesh = new THREE.Mesh(this.sharedGeo, mat);
    mesh.frustumCulled = false;
    this.scene.add(mesh);

    rig = {
      uid: opts.uid,
      defId: opts.defId,
      cat: opts.cat,
      flipX: opts.flipX,
      mesh,
      mat,
      textures,
      baseTex,
      state: "idle",
      stateAt: 0,
      stateDur: 1,
      hurtStrong: false,
      phase: (opts.uid * 1.73) % 6.28,
      nextQuirkAt: this.t + 1.8 + Math.random() * 3.0,
      quirkUntil: 0,
      cx: 0,
      bottomY: 0,
      w: 118,
      h: 122,
      offsetX: 0,
      offsetY: 0,
      dashStart: -10,
      dashDur: 0.3,
      dashDx: 0,
      dashDy: 0,
      alive: true,
      fade: 1,
      auraColor,
      isSSR: opts.isSSR,
      isBoss: opts.isBoss,
      enraged: false,
    };
    this.rigs.set(opts.uid, rig);
    return true;
  }

  /** Sync unit visual placement directly from its DOM sprite rectangle */
  syncUnitRect(uid: number, cx: number, bottomY: number, w: number, h: number, opts: { alive: boolean; stunned: boolean; charging?: boolean; enraged?: boolean }): void {
    const rig = this.rigs.get(uid);
    if (!rig) return;
    rig.cx = cx;
    rig.bottomY = bottomY;
    rig.w = Math.max(8, w);
    rig.h = Math.max(8, h);
    rig.alive = opts.alive;
    rig.enraged = !!opts.enraged;
    if (opts.stunned && rig.state === "idle") {
      rig.state = "stun";
      rig.stateAt = this.t;
      rig.stateDur = 99;
    } else if (!opts.stunned && rig.state === "stun") {
      rig.state = "idle";
    } else if (opts.charging && rig.state === "idle") {
      rig.state = "charge";
      rig.stateAt = this.t;
      rig.stateDur = 99;
    } else if (!opts.charging && rig.state === "charge") {
      rig.state = "idle";
    }
  }

  /** Trigger a dramatic pose & expression change (attack / cast / hurt / victory) */
  trigger(uid: number, state: PoseState, durSec: number, strong = false): void {
    const rig = this.rigs.get(uid);
    if (!rig) return;
    // Do not interrupt an active cast with a minor hurt unless strong crit
    if (rig.state === "cast" && state === "hurt" && !strong && this.t - rig.stateAt < rig.stateDur * 0.6) return;
    rig.state = state;
    rig.stateAt = this.t;
    rig.stateDur = Math.max(0.18, durSec);
    rig.hurtStrong = strong;
  }

  /** Smooth melee dash trajectory synced with the 2.5D skeletal attack lunge + WebGL afterimage ghosts */
  dash(uid: number, dxPx: number, dyPx: number, durSec: number): void {
    const rig = this.rigs.get(uid);
    if (!rig) return;
    rig.dashStart = this.t;
    rig.dashDur = Math.max(0.15, durSec);
    rig.dashDx = dxPx;
    rig.dashDy = dyPx;
    this.trigger(uid, "attack", Math.max(durSec * 1.15, 0.42), false);

    // Spawn 2 luminous WebGL ghost trails along the dash path
    if (this.scene && this.sharedGeo && rig.w > 8) {
      const tex = rig.textures.attack ?? rig.textures.idle ?? rig.baseTex;
      for (const frac of [0.28, 0.58]) {
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          color: rig.auraColor,
          transparent: true,
          opacity: 0.44,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: false,
        });
        const mesh = new THREE.Mesh(this.sharedGeo, mat);
        mesh.position.set(rig.cx + dxPx * frac, -(rig.bottomY + dyPx * frac), 0);
        const [gw, gh] = containSize(tex, rig.w, rig.h);
        mesh.scale.set(rig.flipX ? -gw : gw, gh, 1);
        mesh.renderOrder = Math.round(rig.bottomY + dyPx * frac) - 1;
        this.scene.add(mesh);
        this.ghosts.push({ mesh, mat, born: this.t + frac * 0.09, dur: 0.28 });
      }
    }
  }

  removeUnit(uid: number): void {
    this.pending.delete(uid);
    const rig = this.rigs.get(uid);
    if (!rig) return;
    this.scene?.remove(rig.mesh);
    rig.mat.dispose();
    this.rigs.delete(uid);
  }

  clear(): void {
    this.pending.clear();
    for (const uid of [...this.rigs.keys()]) this.removeUnit(uid);
    for (const g of this.ghosts) { this.scene?.remove(g.mesh); g.mat.dispose(); }
    this.ghosts = [];
  }

  update(dt: number): void {
    if (!this.ready) return;
    this.t += dt;

    for (const rig of this.rigs.values()) {
      // Return transient action states cleanly back to idle when finished
      let k = 0;
      if (rig.state !== "idle" && rig.state !== "stun" && rig.state !== "victory" && rig.state !== "charge") {
        k = (this.t - rig.stateAt) / rig.stateDur;
        if (k >= 1) {
          rig.state = "idle";
          k = 0;
        }
      } else if (rig.state === "charge") {
        k = (this.t - rig.stateAt) % 1;
      }

      // Periodic subtle idle micro-gesture so idle characters look genuinely alive
      let quirk = 0;
      if (rig.state === "idle") {
        if (this.t >= rig.nextQuirkAt) {
          rig.quirkUntil = this.t + 0.55;
          rig.nextQuirkAt = this.t + 2.8 + Math.random() * 3.5;
        }
        if (this.t < rig.quirkUntil) {
          const qk = 1 - (rig.quirkUntil - this.t) / 0.55;
          quirk = Math.sin(qk * Math.PI);
        }
      }

      // Dash offset interpolation (anticipate -> lunge -> return)
      let ox = 0, oy = 0;
      const ds = (this.t - rig.dashStart) / rig.dashDur;
      if (ds >= 0 && ds < 1) {
        let f = 0;
        if (ds < 0.14) f = -(ds / 0.14) * 0.08;
        else if (ds < 0.48) f = -0.08 + ((ds - 0.14) / 0.34) * 1.08;
        else f = 1 - (ds - 0.48) / 0.52;
        ox = rig.dashDx * f;
        oy = rig.dashDy * f;
      }

      // Smooth fade on death
      const targetFade = rig.alive ? 1 : 0;
      rig.fade += (targetFade - rig.fade) * Math.min(1, dt * 8.5);

      // Select best matching pose texture for the current state
      let desiredTex = rig.textures.idle ?? rig.baseTex;
      if (rig.state === "attack" && rig.textures.attack) desiredTex = rig.textures.attack;
      else if (rig.state === "cast" && rig.textures.cast) desiredTex = rig.textures.cast;
      else if ((rig.state === "hurt" || rig.state === "stun") && rig.textures.hurt) desiredTex = rig.textures.hurt;

      const u = rig.mat.uniforms;
      if (u.uMap!.value !== desiredTex) u.uMap!.value = desiredTex;
      u.uTime!.value = this.t;
      u.uState!.value = STATE_CODE[rig.state];
      u.uStateK!.value = Math.max(0, Math.min(1, k));
      u.uHurtStrong!.value = rig.hurtStrong ? 1 : 0;
      u.uQuirk!.value = quirk;
      u.uFade!.value = rig.fade;
      u.uEnraged!.value = rig.enraged ? 1 : 0;

      // Orthographic coordinates: x right, y down is negative
      rig.mesh.position.set(rig.cx + ox, -(rig.bottomY + oy), 0);
      const [qw, qh] = containSize(desiredTex, rig.w, rig.h);
      rig.mesh.scale.set(qw, qh, 1);
      rig.mesh.renderOrder = Math.round(rig.bottomY + oy);
      rig.mesh.visible = rig.fade > 0.01 && rig.w > 2;
    }

    // Update & fade dash afterimage ghosts
    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      const g = this.ghosts[i]!;
      const age = this.t - g.born;
      if (age < 0) { g.mesh.visible = false; continue; }
      if (age >= g.dur) {
        this.scene?.remove(g.mesh);
        g.mat.dispose();
        this.ghosts.splice(i, 1);
        continue;
      }
      g.mesh.visible = true;
      g.mat.opacity = 0.44 * (1 - age / g.dur);
    }
  }

  render(): void {
    if (!this.ready || !this.renderer || !this.scene || !this.camera) return;
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.clear();
    this.sharedGeo?.dispose();
    for (const tex of this.texCache.values()) tex.dispose();
    this.texCache.clear();
    this.renderer?.dispose();
    this.ready = false;
  }
}
