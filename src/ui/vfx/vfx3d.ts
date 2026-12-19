// True 3D WebGL VFX Engine powered by Three.js + UnrealBloom HDR post-processing + custom GLSL shaders.
// Renders on a transparent-blended (CSS mix-blend-mode: screen) WebGL canvas aligned precisely to the 2.5D battle stage.
// Headless / Vitest safe: silently no-ops when WebGL is unavailable.

import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import type { Pt } from "./engine";

export interface Timed3D {
  t0: number;
  dur: number;
  update: (k: number, s: number, dt: number) => void;
  cleanup: () => void;
}

interface Timer3D {
  at: number;
  fn: () => void;
}

export interface ParticleEmit3D {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  acc?: THREE.Vector3;
  drag?: number;
  life: number;
  size: number;
  sizeEnd?: number;
  color: THREE.ColorRepresentation;
  colorEnd?: THREE.ColorRepresentation;
  shape?: 0 | 1 | 2 | 3; // 0: soft glow, 1: 4-point star, 2: sharp spark/shard, 3: petal/feather
  floorY?: number;
  swirl?: number;
  delay?: number;
}

interface LiveParticle {
  active: boolean;
  delay: number;
  age: number;
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  ax: number; ay: number; az: number;
  drag: number;
  size0: number; size1: number;
  r0: number; g0: number; b0: number;
  r1: number; g1: number; b1: number;
  shape: number;
  floorY: number;
  swirl: number;
  seed: number;
}

const MAX_PARTICLES = 2400;

// ========================================================================= Procedural High-Res Textures (Cached)
const texCache = new Map<string, THREE.CanvasTexture>();

export type CircleStyle = "bagua" | "lotus" | "star" | "sword" | "abyss";

export function getMagicCircleTexture(style: CircleStyle): THREE.CanvasTexture {
  const key = `circle_${style}`;
  const cached = texCache.get(key);
  if (cached) return cached;

  const S = 512;
  const c = document.createElement("canvas");
  c.width = S; c.height = S;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;

  const ring = (r: number, w: number, alpha = 1, dash?: number[]) => {
    g.save();
    g.strokeStyle = `rgba(255,255,255,${alpha})`;
    g.lineWidth = w;
    if (dash) g.setLineDash(dash);
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    g.restore();
  };

  // Subtle edge rim glow only (keep center crisp & transparent so runes never wash out to white)
  const rg = g.createRadialGradient(cx, cy, S * 0.25, cx, cy, S * 0.49);
  rg.addColorStop(0, "rgba(255,255,255,0)");
  rg.addColorStop(0.75, "rgba(255,255,255,0.06)");
  rg.addColorStop(0.92, "rgba(255,255,255,0.16)");
  rg.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = rg;
  g.fillRect(0, 0, S, S);

  // Outer double crisp rings + tick ring
  ring(236, 5, 0.95);
  ring(222, 2.2, 0.75);
  ring(188, 3.2, 0.85);
  ring(176, 1.8, 0.6, [8, 8]);
  ring(112, 3, 0.85);
  ring(64, 2, 0.7);

  // 48 celestial degree ticks around outer perimeter
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = "rgba(255,255,255,0.85)";
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const long = i % 6 === 0;
    g.lineWidth = long ? 3 : 1.4;
    g.beginPath();
    g.moveTo(Math.cos(a) * (long ? 216 : 224), Math.sin(a) * (long ? 216 : 224));
    g.lineTo(Math.cos(a) * 235, Math.sin(a) * 235);
    g.stroke();
  }

  if (style === "bagua" || style === "sword") {
    // 8 trigrams around ring r=196..214
    for (let i = 0; i < 8; i++) {
      g.save();
      g.rotate((i / 8) * Math.PI * 2);
      g.strokeStyle = "rgba(255,255,255,0.95)";
      g.lineWidth = 4.5;
      g.lineCap = "round";
      for (let b = 0; b < 3; b++) {
        const rr = 194 + b * 9;
        const solid = ((i >> b) & 1) === 1;
        if (solid) {
          g.beginPath(); g.arc(0, 0, rr, -0.17, 0.17); g.stroke();
        } else {
          g.beginPath(); g.arc(0, 0, rr, -0.17, -0.035); g.stroke();
          g.beginPath(); g.arc(0, 0, rr, 0.035, 0.17); g.stroke();
        }
      }
      g.restore();
    }
    // Inscribed octagram (two rotated squares)
    g.strokeStyle = "rgba(255,255,255,0.72)";
    g.lineWidth = 2.6;
    for (const rot of [0, Math.PI / 4]) {
      g.save(); g.rotate(rot);
      g.strokeRect(-124, -124, 248, 248);
      g.restore();
    }
    // Center taiji / sword crest
    if (style === "sword") {
      for (let i = 0; i < 8; i++) {
        g.save(); g.rotate((i / 8) * Math.PI * 2);
        g.fillStyle = "rgba(255,255,255,0.9)";
        g.beginPath();
        g.moveTo(0, -172); g.lineTo(7, -120); g.lineTo(0, -108); g.lineTo(-7, -120);
        g.closePath(); g.fill();
        g.restore();
      }
    } else {
      // Taiji swirl center
      g.strokeStyle = "rgba(255,255,255,0.9)";
      g.lineWidth = 3;
      g.beginPath(); g.arc(0, -32, 32, -Math.PI / 2, Math.PI / 2); g.arc(0, 32, 32, -Math.PI / 2, Math.PI / 2, true); g.stroke();
      g.fillStyle = "rgba(255,255,255,0.95)";
      g.beginPath(); g.arc(0, -32, 8, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.arc(0, 32, 8, 0, Math.PI * 2); g.stroke();
    }
  } else if (style === "lotus") {
    // 12 ornate radiant lotus petals
    for (let layer = 0; layer < 2; layer++) {
      const n = layer === 0 ? 12 : 8;
      const rOut = layer === 0 ? 215 : 155;
      const rIn = layer === 0 ? 90 : 40;
      g.strokeStyle = `rgba(255,255,255,${layer === 0 ? 0.9 : 0.78})`;
      g.fillStyle = `rgba(255,255,255,${layer === 0 ? 0.14 : 0.22})`;
      g.lineWidth = layer === 0 ? 3.2 : 2.5;
      for (let i = 0; i < n; i++) {
        g.save();
        g.rotate((i / n) * Math.PI * 2 + layer * (Math.PI / n));
        g.beginPath();
        g.moveTo(0, -rIn);
        g.quadraticCurveTo(34, -(rIn + rOut) * 0.52, 0, -rOut);
        g.quadraticCurveTo(-34, -(rIn + rOut) * 0.52, 0, -rIn);
        g.fill(); g.stroke();
        g.restore();
      }
    }
  } else if (style === "abyss") {
    // Jagged demonic sigil + sharp crescents
    g.strokeStyle = "rgba(255,255,255,0.92)";
    g.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      g.save(); g.rotate((i / 6) * Math.PI * 2);
      g.beginPath(); g.moveTo(0, -234); g.lineTo(18, -172); g.lineTo(0, -148); g.lineTo(-18, -172); g.closePath();
      g.fillStyle = "rgba(255,255,255,0.28)"; g.fill(); g.stroke();
      g.restore();
    }
    // Hexagram
    for (const rot of [0, Math.PI]) {
      g.save(); g.rotate(rot);
      g.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
        const x = Math.cos(a) * 168, y = Math.sin(a) * 168;
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.closePath(); g.stroke();
      g.restore();
    }
  } else {
    // Celestial Star Compass
    for (let i = 0; i < 8; i++) {
      g.save(); g.rotate((i / 8) * Math.PI * 2);
      const len = i % 2 === 0 ? 225 : 172;
      g.fillStyle = "rgba(255,255,255,0.85)";
      g.beginPath(); g.moveTo(0, -len); g.lineTo(14, -40); g.lineTo(0, -26); g.lineTo(-14, -40); g.closePath(); g.fill();
      g.restore();
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.fillStyle = "rgba(255,255,255,0.95)";
      g.beginPath(); g.arc(Math.cos(a) * 204, Math.sin(a) * 204, 5, 0, Math.PI * 2); g.fill();
    }
  }
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  texCache.set(key, tex);
  return tex;
}

// ========================================================================= Custom GLSL Shaders

/** Energy flow / flame / slash / light-beam shader with scrolling procedural noise & HDR white-hot core */
export function createEnergyMaterial(
  colorA: THREE.ColorRepresentation,
  colorB: THREE.ColorRepresentation,
  opts: { speed?: number; noiseScale?: number; intensity?: number; radialFade?: boolean; doubleSide?: boolean } = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: opts.doubleSide === false ? THREE.FrontSide : THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uSpeed: { value: opts.speed ?? 2.8 },
      uScale: { value: opts.noiseScale ?? 4.5 },
      uIntensity: { value: opts.intensity ?? 0.92 },
      uRadial: { value: opts.radialFade ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uSpeed;
      uniform float uScale;
      uniform float uIntensity;
      uniform float uRadial;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.05 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }
      void main() {
        vec2 uv = vUv;
        float n1 = fbm(vec2(uv.x * uScale, uv.y * uScale * 1.4 - uTime * uSpeed));
        float n2 = fbm(vec2(uv.x * uScale * 1.8 + n1 * 1.4, uv.y * uScale * 0.9 - uTime * uSpeed * 1.45));
        float edgeV = smoothstep(0.0, 0.2, uv.y) * smoothstep(1.0, 0.65, uv.y);
        float edgeU = uRadial > 0.5 ? 1.0 : (smoothstep(0.0, 0.16, uv.x) * smoothstep(1.0, 0.84, uv.x));
        // Soft volumetric cylinder falloff: fades smoothly at silhouette edges instead of showing hard vertical seams!
        float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float volSoft = mix(1.0, pow(ndv, 0.85), uRadial);
        float energy = smoothstep(0.16, 0.86, n2 * 0.72 + n1 * 0.45) * edgeV * edgeU * volSoft;
        float core = smoothstep(0.62, 0.96, energy);
        vec3 col = mix(uColorA, uColorB, smoothstep(0.18, 0.78, energy));
        col = mix(col, vec3(1.0, 0.99, 0.96), core * 0.55);
        gl_FragColor = vec4(col * uIntensity * energy * uOpacity, energy * uOpacity);
      }
    `,
  });
}

/** 3D Fresnel Hexagonal Energy Shield Dome Shader */
export function createHexShieldMaterial(color: THREE.ColorRepresentation, coreColor: THREE.ColorRepresentation = "#ffffff"): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uColor: { value: new THREE.Color(color) },
      uCore: { value: new THREE.Color(coreColor) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform vec3 uCore;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocal;

      float hexDist(vec2 p) {
        p = abs(p);
        return max(dot(p, normalize(vec2(1.0, 1.7320508))), p.x);
      }
      float hexGrid(vec2 uv) {
        vec2 r = vec2(1.0, 1.7320508);
        vec2 h = r * 0.5;
        vec2 a = mod(uv, r) - h;
        vec2 b = mod(uv - h, r) - h;
        vec2 gv = dot(a, a) < dot(b, b) ? a : b;
        float d = 0.5 - hexDist(gv);
        return smoothstep(0.06, 0.012, d);
      }
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
        float fresnel = pow(1.0 - ndv, 2.35);
        vec2 sphUv = vec2(atan(vLocal.z, vLocal.x) * 3.1, vLocal.y * 5.2);
        float hex = hexGrid(sphUv + vec2(uTime * 0.35, -uTime * 0.45));
        float scan = exp(-pow((vLocal.y - sin(uTime * 3.2) * 0.95) * 4.5, 2.0));
        float pulse = 0.82 + 0.18 * sin(uTime * 7.0);
        float lum = (fresnel * 1.15 + hex * (0.24 + fresnel * 0.75) + scan * (0.4 + hex * 0.45)) * pulse;
        vec3 col = mix(uColor, uCore, clamp(fresnel * 0.45 + scan * 0.3, 0.0, 1.0));
        gl_FragColor = vec4(col * lum * 0.95 * uOpacity, clamp(lum, 0.0, 1.0) * uOpacity);
      }
    `,
  });
}

/** 3D Luminous Celestial Orb / Blood Moon / Spirit Pearl Shader */
export function createOrbMaterial(colorDark: THREE.ColorRepresentation, colorBright: THREE.ColorRepresentation): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uDark: { value: new THREE.Color(colorDark) },
      uBright: { value: new THREE.Color(colorBright) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uDark;
      uniform vec3 uBright;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec2 vUv;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
      }
      void main() {
        float ndv = max(0.0, dot(normalize(vNormal), normalize(vViewDir)));
        float fres = pow(1.0 - ndv, 2.0);
        float n = noise(vUv * 7.0 + vec2(uTime * 0.65, -uTime * 0.35)) * 0.6
                + noise(vUv * 14.0 - vec2(uTime * 0.9, uTime * 0.5)) * 0.4;
        vec3 col = mix(uDark, uBright, clamp(n * 0.75 + fres * 0.72, 0.0, 1.0));
        col += uBright * pow(fres, 2.4) * 0.85;
        float alpha = (0.68 + fres * 0.32) * uOpacity;
        gl_FragColor = vec4(col * 0.92 * alpha, alpha);
      }
    `,
  });
}

// ========================================================================= 3D Procedural Geometry Builders

/** Sleek faceted 3D crystal flying sword with golden crossguard and trailing energy aura */
export function buildSword3D(color: THREE.ColorRepresentation, coreColor: THREE.ColorRepresentation = "#e8ffff", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const bladeGeo = new THREE.OctahedronGeometry(0.16, 0);
  bladeGeo.scale(0.55, 4.6, 0.28);
  const bladeMat = new THREE.MeshBasicMaterial({ color: coreColor, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.position.y = 0.25;

  const auraGeo = new THREE.OctahedronGeometry(0.24, 0);
  auraGeo.scale(0.75, 5.2, 0.4);
  const auraMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
  const aura = new THREE.Mesh(auraGeo, auraMat);
  aura.position.y = 0.22;

  // Ornate wing crossguard
  const guardGeo = new THREE.OctahedronGeometry(0.26, 0);
  guardGeo.scale(1.6, 0.26, 0.35);
  const guardMat = new THREE.MeshBasicMaterial({ color: "#ffd97d", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const guard = new THREE.Mesh(guardGeo, guardMat);
  guard.position.y = -0.45;

  // Luminous wake cone trailing behind sword
  const tailGeo = new THREE.ConeGeometry(0.18, 2.2, 8, 1, true);
  tailGeo.rotateX(Math.PI);
  const tailMat = createEnergyMaterial(color, coreColor, { speed: 4.2, noiseScale: 3.0, intensity: 1.5, radialFade: true });
  const tail = new THREE.Mesh(tailGeo, tailMat);
  tail.position.y = -1.35;

  grp.add(aura, blade, guard, tail);
  grp.scale.setScalar(scale);
  grp.userData.energyMat = tailMat;
  return grp;
}

/** 3D Crescent Slash / Claw Arc Mesh (curved tapered ribbon in XZ plane) */
export function buildSlashArc3D(
  radius: number,
  arcAngle: number,
  maxWidth: number,
  colorA: THREE.ColorRepresentation,
  colorB: THREE.ColorRepresentation = "#ffffff",
): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
  const segs = 28;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const ang = (t - 0.5) * arcAngle;
    const w = Math.sin(t * Math.PI) * maxWidth;
    const rIn = Math.max(0.05, radius - w * 0.65);
    const rOut = radius + w * 0.35;
    const c = Math.cos(ang), s = Math.sin(ang);
    // Slight 3D dish curve along Y
    const lift = Math.sin(t * Math.PI) * maxWidth * 0.18;
    pos.push(c * rIn, lift * 0.4, s * rIn);
    uvs.push(t, 0);
    pos.push(c * rOut, lift, s * rOut);
    uvs.push(t, 1);
    if (i < segs) {
      const a = i * 2, b = a + 1, c2 = a + 2, d = a + 3;
      idx.push(a, b, c2, b, d, c2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = createEnergyMaterial(colorA, colorB, { speed: 5.0, noiseScale: 3.5, intensity: 1.35 });
  return { mesh: new THREE.Mesh(geo, mat), mat };
}

/** 3D Jagged Branching Lightning Bolt Tube */
export function buildLightning3D(
  from: THREE.Vector3,
  to: THREE.Vector3,
  color: THREE.ColorRepresentation,
  radius = 0.085,
  jitter = 0.42,
  segs = 11,
): THREE.Group {
  const grp = new THREE.Group();
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = new THREE.Vector3().lerpVectors(from, to, t);
    if (i > 0 && i < segs) {
      const amp = jitter * (1 - Math.abs(t - 0.5) * 0.8);
      p.x += (Math.random() - 0.5) * amp * 2;
      p.y += (Math.random() - 0.5) * amp * 0.5;
      p.z += (Math.random() - 0.5) * amp * 2;
    }
    pts.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const outerGeo = new THREE.TubeGeometry(curve, segs * 2, radius * 2.2, 6, false);
  const innerGeo = new THREE.TubeGeometry(curve, segs * 2, radius * 0.72, 6, false);
  const outerMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
  const innerMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false });
  grp.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, innerMat));

  // Add 2 branching forks off mid-bolt
  for (const bi of [Math.floor(segs * 0.35), Math.floor(segs * 0.62)]) {
    const start = pts[bi];
    if (!start) continue;
    const end = start.clone().add(new THREE.Vector3((Math.random() - 0.5) * 2.4, -0.8 - Math.random() * 1.1, (Math.random() - 0.5) * 1.8));
    const mid = new THREE.Vector3().lerpVectors(start, end, 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6));
    const fCurve = new THREE.CatmullRomCurve3([start, mid, end]);
    const fGeo = new THREE.TubeGeometry(fCurve, 8, radius * 0.85, 5, false);
    grp.add(new THREE.Mesh(fGeo, outerMat));
  }
  return grp;
}

/** 3D Celestial Octagonal Lantern with rotating inner star crystal & rings */
export function buildLantern3D(color: THREE.ColorRepresentation, scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const coreGeo = new THREE.OctahedronGeometry(0.45, 0);
  const coreMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false });
  const core = new THREE.Mesh(coreGeo, coreMat);

  const cageGeo = new THREE.CylinderGeometry(0.55, 0.42, 1.05, 8, 1, true);
  const cageMat = createHexShieldMaterial(color, "#fff5cc");
  const cage = new THREE.Mesh(cageGeo, cageMat);

  const ring1 = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.032, 8, 40),
    new THREE.MeshBasicMaterial({ color: "#ffe394", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(1.12, 0.022, 8, 40),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  ring1.rotation.x = Math.PI * 0.42;
  ring2.rotation.x = Math.PI * 0.58;
  ring2.rotation.y = Math.PI * 0.25;

  grp.add(cage, core, ring1, ring2);
  grp.scale.setScalar(scale);
  grp.userData = { core, cageMat, ring1, ring2 };
  return grp;
}

/** 3D Molten Divine War Hammer */
export function buildHammer3D(color: THREE.ColorRepresentation, scale = 1): THREE.Group {
  const grp = new THREE.Group();
  // Faceted octagonal warhammer head
  const headGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.55, 8);
  headGeo.rotateZ(Math.PI / 2);
  const headMat = createOrbMaterial("#ff4500", "#fff0a0");
  const head = new THREE.Mesh(headGeo, headMat);

  // Glowing golden end-caps
  const capGeo = new THREE.CylinderGeometry(0.7, 0.7, 0.18, 8);
  capGeo.rotateZ(Math.PI / 2);
  const capMat = new THREE.MeshBasicMaterial({ color: "#ffd866", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const capL = new THREE.Mesh(capGeo, capMat); capL.position.x = -0.78;
  const capR = new THREE.Mesh(capGeo, capMat); capR.position.x = 0.78;

  // Long handle
  const shaftGeo = new THREE.CylinderGeometry(0.11, 0.14, 2.8, 8);
  const shaftMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  shaft.position.y = 1.45;

  // Halo fire ring around head
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.15, 0.06, 10, 36),
    new THREE.MeshBasicMaterial({ color: "#ff9b24", transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  halo.rotation.y = Math.PI / 2;

  grp.add(head, capL, capR, shaft, halo);
  grp.scale.setScalar(scale);
  grp.userData = { headMat, halo };
  return grp;
}

/** 3D Radiant Phoenix Wings + Star Core */
export function buildPhoenix3D(colorA: THREE.ColorRepresentation, colorB: THREE.ColorRepresentation): THREE.Group {
  const grp = new THREE.Group();
  const wingL = new THREE.Group();
  const wingR = new THREE.Group();

  const featherGeo = new THREE.ConeGeometry(0.18, 1.65, 5);
  featherGeo.translate(0, 0.82, 0);
  const fMatA = new THREE.MeshBasicMaterial({ color: colorA, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const fMatB = new THREE.MeshBasicMaterial({ color: colorB, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });

  for (let i = 0; i < 8; i++) {
    const k = i / 7;
    const len = 0.75 + Math.sin(k * Math.PI * 0.85) * 1.1;
    const fL = new THREE.Mesh(featherGeo, i % 2 === 0 ? fMatA : fMatB);
    fL.scale.set(0.95 - k * 0.3, len, 0.35);
    fL.rotation.z = 0.45 + k * 1.15;
    fL.position.set(-0.15 - k * 0.2, 0.1 - k * 0.25, -k * 0.12);
    wingL.add(fL);

    const fR = new THREE.Mesh(featherGeo, i % 2 === 0 ? fMatA : fMatB);
    fR.scale.set(0.95 - k * 0.3, len, 0.35);
    fR.rotation.z = -(0.45 + k * 1.15);
    fR.position.set(0.15 + k * 0.2, 0.1 - k * 0.25, -k * 0.12);
    wingR.add(fR);
  }

  // Luminous body & 3 trailing tail plumes
  const body = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.36, 1),
    new THREE.MeshBasicMaterial({ color: "#fff8e0", transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  body.scale.set(0.85, 0.7, 1.6);

  for (let i = -1; i <= 1; i++) {
    const tail = new THREE.Mesh(featherGeo, fMatB);
    tail.scale.set(0.65, 1.55 - Math.abs(i) * 0.25, 0.3);
    tail.rotation.x = Math.PI * 0.65;
    tail.rotation.z = i * 0.28;
    tail.position.set(i * 0.14, -0.1, -0.2);
    grp.add(tail);
  }

  grp.add(body, wingL, wingR);
  grp.userData = { wingL, wingR };
  return grp;
}

/** 3D Golden Temple Bell (金剛不壞) with glowing lotus rim and rotating energy rings */
export function buildBell3D(color: THREE.ColorRepresentation = "#ffbd38", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const pts = [
    new THREE.Vector2(1.05, 0),
    new THREE.Vector2(0.95, 0.35),
    new THREE.Vector2(0.76, 1.05),
    new THREE.Vector2(0.56, 1.65),
    new THREE.Vector2(0.28, 1.98),
    new THREE.Vector2(0.01, 2.08),
  ];
  const bellGeo = new THREE.LatheGeometry(pts, 24);
  const bellMat = createHexShieldMaterial(color, "#fff4c0");
  const body = new THREE.Mesh(bellGeo, bellMat);

  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(1.05, 0.065, 10, 40),
    new THREE.MeshBasicMaterial({ color: "#ffe88a", transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  rim.rotation.x = Math.PI / 2;

  const crown = new THREE.Mesh(
    new THREE.TorusGeometry(0.24, 0.05, 8, 20),
    new THREE.MeshBasicMaterial({ color: "#ffe078", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  crown.position.y = 2.18;

  grp.add(body, rim, crown);
  grp.scale.setScalar(scale);
  grp.userData = { bellMat };
  return grp;
}

/** 3D Jade Nectar Vase (甘露淨瓶) using lathe silhouette */
export function buildVase3D(color: THREE.ColorRepresentation = "#3ef0c0", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const pts = [
    new THREE.Vector2(0.01, -0.85),
    new THREE.Vector2(0.32, -0.82),
    new THREE.Vector2(0.58, -0.35),
    new THREE.Vector2(0.55, 0.15),
    new THREE.Vector2(0.22, 0.55),
    new THREE.Vector2(0.18, 0.82),
    new THREE.Vector2(0.28, 0.96),
  ];
  const geo = new THREE.LatheGeometry(pts, 20);
  const mat = createOrbMaterial("#109878", color);
  const body = new THREE.Mesh(geo, mat);
  const lip = new THREE.Mesh(
    new THREE.TorusGeometry(0.28, 0.035, 8, 24),
    new THREE.MeshBasicMaterial({ color: "#e8fff6", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  lip.position.y = 0.96;
  lip.rotation.x = Math.PI / 2;
  grp.add(body, lip);
  grp.scale.setScalar(scale);
  grp.userData = { mat };
  return grp;
}

/** 3D Multi-layered Blooming Celestial Lotus (立體光蓮臺) */
export function buildLotus3D(color: THREE.ColorRepresentation = "#ff82c4", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const petalGeo = new THREE.ConeGeometry(0.28, 1.05, 5);
  petalGeo.scale(1, 1, 0.35);
  petalGeo.translate(0, 0.52, 0);
  const matOut = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false });
  const matIn = new THREE.MeshBasicMaterial({ color: "#fff0f8", transparent: true, opacity: 0.88, blending: THREE.AdditiveBlending, depthWrite: false });

  for (let ring = 0; ring < 2; ring++) {
    const n = ring === 0 ? 10 : 7;
    const tilt = ring === 0 ? 1.05 : 0.62;
    const sc = ring === 0 ? 1.0 : 0.72;
    for (let i = 0; i < n; i++) {
      const piv = new THREE.Group();
      piv.rotation.y = (i / n) * Math.PI * 2 + ring * 0.3;
      const m = new THREE.Mesh(petalGeo, ring === 0 ? matOut : matIn);
      m.rotation.x = tilt;
      m.scale.setScalar(sc);
      piv.add(m);
      grp.add(piv);
    }
  }
  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.26, 1),
    new THREE.MeshBasicMaterial({ color: "#fff6d6", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  core.position.y = 0.25;
  grp.add(core);
  grp.scale.setScalar(scale);
  return grp;
}

/** 3D Alchemy Cauldron (九轉金丹爐) with glowing ember core */
export function buildCauldron3D(color: THREE.ColorRepresentation = "#ffb840", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const bowlGeo = new THREE.SphereGeometry(0.75, 18, 14, 0, Math.PI * 2, Math.PI * 0.32, Math.PI * 0.68);
  const bowlMat = createOrbMaterial("#8c4a08", color);
  const bowl = new THREE.Mesh(bowlGeo, bowlMat);
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.64, 0.06, 8, 28),
    new THREE.MeshBasicMaterial({ color: "#ffe694", transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  rim.position.y = 0.4;
  rim.rotation.x = Math.PI / 2;

  const legGeo = new THREE.CylinderGeometry(0.08, 0.05, 0.55, 6);
  const legMat = new THREE.MeshBasicMaterial({ color: "#d88a28", transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(Math.cos(a) * 0.48, -0.62, Math.sin(a) * 0.48);
    grp.add(leg);
  }
  grp.add(bowl, rim);
  grp.scale.setScalar(scale);
  grp.userData = { bowlMat };
  return grp;
}

/** 3D Faceted Jade Kunlun Mountain Peaks (背山崑崙神峰) */
export function buildMountain3D(color: THREE.ColorRepresentation = "#2ce8a8", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const specs: Array<[number, number, number, number]> = [
    [0, 1.35, 0, 1.15],
    [-0.95, 0.9, -0.25, 0.78],
    [0.98, 0.82, -0.2, 0.72],
  ];
  const matMain = createHexShieldMaterial(color, "#d8fff0");
  const wireMat = new THREE.MeshBasicMaterial({ color: "#b8ffe8", wireframe: true, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const [x, h, z, r] of specs) {
    const geo = new THREE.ConeGeometry(r, h * 2.1, 6);
    geo.translate(0, h * 1.05, 0);
    const m = new THREE.Mesh(geo, matMain);
    m.position.set(x, 0, z);
    const w = new THREE.Mesh(geo, wireMat);
    w.position.set(x, 0, z);
    w.scale.setScalar(1.02);
    grp.add(m, w);
  }
  grp.scale.setScalar(scale);
  grp.userData = { matMain };
  return grp;
}

/** 3D Glowing Daoist Paper Talisman Slip (定身符) */
export function buildTalisman3D(color: THREE.ColorRepresentation = "#ffd84a", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const key = "talisman_tex";
  let tex = texCache.get(key);
  if (!tex) {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 256;
    const g = c.getContext("2d")!;
    g.fillStyle = "#ffe68a"; g.fillRect(8, 8, 112, 240);
    g.strokeStyle = "#fff6cc"; g.lineWidth = 6; g.strokeRect(10, 10, 108, 236);
    g.strokeStyle = "#ff2e18"; g.lineWidth = 10; g.lineCap = "round"; g.lineJoin = "round";
    g.beginPath();
    g.moveTo(34, 42); g.lineTo(94, 42); g.moveTo(64, 42); g.lineTo(64, 96);
    g.moveTo(30, 96); g.lineTo(98, 96);
    g.moveTo(36, 130); g.lineTo(92, 158); g.lineTo(36, 186); g.lineTo(92, 214);
    g.stroke();
    tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    texCache.set(key, tex);
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.88),
    new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  grp.add(mesh);
  grp.scale.setScalar(scale);
  return grp;
}

/** 3D Ringed Monk Khakkhara Staff (當頭棒喝錫杖) */
export function buildStaff3D(color: THREE.ColorRepresentation = "#ffd452", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.4, 8), mat);
  shaft.position.y = 1.7;
  const ringTop = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 28), mat);
  ringTop.position.y = 3.65;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI - Math.PI * 0.5;
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.025, 6, 14), mat);
    r.position.set(Math.cos(a) * 0.42, 3.55 + Math.sin(a) * 0.12, 0);
    grp.add(r);
  }
  grp.add(shaft, ringTop);
  grp.scale.setScalar(scale);
  return grp;
}

/** 3D Luminous Calligraphy Glyph Seal (「喝」「定」「破」立體光印) */
export function buildGlyphSeal3D(char: string, color: THREE.ColorRepresentation, scale = 1): THREE.Mesh {
  const key = `glyph_${char}`;
  let tex = texCache.get(key);
  if (!tex) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, 256, 256);
    g.strokeStyle = "rgba(255,255,255,0.65)"; g.lineWidth = 6;
    g.beginPath(); g.arc(128, 128, 108, 0, Math.PI * 2); g.stroke();
    g.font = `900 148px "Noto Serif TC","PMingLiU",serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#ffffff";
    g.fillText(char, 128, 134);
    tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    texCache.set(key, tex);
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.2 * scale, 2.2 * scale),
    new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
  );
  return mesh;
}

/** 3D Vermilion Judge Brush (硃筆勾魂) */
export function buildBrush3D(color: THREE.ColorRepresentation = "#ff2e3a", scale = 1): THREE.Group {
  const grp = new THREE.Group();
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.11, 2.1, 8),
    new THREE.MeshBasicMaterial({ color: "#ffb86c", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  handle.position.y = 1.3;
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.65, 10),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.98, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  tip.rotation.x = Math.PI;
  tip.position.y = 0.05;
  grp.add(handle, tip);
  grp.scale.setScalar(scale);
  return grp;
}

// ========================================================================= GPU 3D Particle System
class ParticleSystem3D {
  readonly points: THREE.Points;
  private pool: LiveParticle[] = [];
  private posAttr: THREE.BufferAttribute;
  private colAttr: THREE.BufferAttribute;
  private sizeAttr: THREE.BufferAttribute;
  private shapeAttr: THREE.BufferAttribute;
  private alphaAttr: THREE.BufferAttribute;
  private cursor = 0;

  constructor(scene: THREE.Scene) {
    const pos = new Float32Array(MAX_PARTICLES * 3);
    const col = new Float32Array(MAX_PARTICLES * 3);
    const sizes = new Float32Array(MAX_PARTICLES);
    const shapes = new Float32Array(MAX_PARTICLES);
    const alphas = new Float32Array(MAX_PARTICLES);

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool.push({
        active: false, delay: 0, age: 0, life: 1,
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, drag: 0,
        size0: 1, size1: 0, r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1,
        shape: 0, floorY: -999, swirl: 0, seed: Math.random() * 6.28,
      });
    }

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3);
    this.colAttr = new THREE.BufferAttribute(col, 3);
    this.sizeAttr = new THREE.BufferAttribute(sizes, 1);
    this.shapeAttr = new THREE.BufferAttribute(shapes, 1);
    this.alphaAttr = new THREE.BufferAttribute(alphas, 1);

    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.shapeAttr.setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);

    geo.setAttribute("position", this.posAttr);
    geo.setAttribute("aColor", this.colAttr);
    geo.setAttribute("aSize", this.sizeAttr);
    geo.setAttribute("aShape", this.shapeAttr);
    geo.setAttribute("aAlpha", this.alphaAttr);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: 1 } },
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aShape;
        attribute float aAlpha;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vShape;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vShape = aShape;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (18.0 / max(1.0, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vShape;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.002) discard;
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          float r = length(p);
          float m = 0.0;
          if (vShape < 0.5) {
            // Soft luminous orb with hot core
            m = exp(-r * r * 3.8) + 0.55 * exp(-r * r * 14.0);
          } else if (vShape < 1.5) {
            // Crisp 4-point celestial star glint
            float sx = exp(-abs(p.x) * 7.5) * exp(-abs(p.y) * 1.6);
            float sy = exp(-abs(p.y) * 7.5) * exp(-abs(p.x) * 1.6);
            float core = exp(-r * r * 12.0);
            m = clamp((sx + sy) * 0.9 + core, 0.0, 1.5);
          } else if (vShape < 2.5) {
            // Sharp diamond energy shard
            float d = abs(p.x) * 1.45 + abs(p.y) * 0.72;
            m = smoothstep(1.0, 0.12, d) * 1.2;
          } else {
            // Luminous petal / feather silhouette
            vec2 q = vec2(p.x * 1.35, p.y + 0.15 * p.x * p.x);
            float d = length(q * vec2(1.4, 0.85));
            float vein = exp(-abs(p.x) * 12.0) * smoothstep(1.0, 0.1, abs(p.y));
            m = smoothstep(0.95, 0.25, d) * 0.85 + vein * 0.55;
          }
          if (m <= 0.01) discard;
          vec3 rgb = mix(vColor, vec3(1.0, 0.99, 0.96), clamp(m - 0.92, 0.0, 0.45));
          gl_FragColor = vec4(rgb * m * 1.05 * vAlpha, clamp(m * vAlpha, 0.0, 1.0));
        }
      `,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setPixelRatio(pr: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uPixelRatio!.value = pr;
  }

  emit(spec: ParticleEmit3D): void {
    const p = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;
    const c0 = new THREE.Color(spec.color);
    const c1 = spec.colorEnd != null ? new THREE.Color(spec.colorEnd) : c0;

    p.active = true;
    p.delay = spec.delay ?? 0;
    p.age = 0;
    p.life = Math.max(0.05, spec.life);
    p.x = spec.pos.x; p.y = spec.pos.y; p.z = spec.pos.z;
    p.vx = spec.vel.x; p.vy = spec.vel.y; p.vz = spec.vel.z;
    p.ax = spec.acc?.x ?? 0; p.ay = spec.acc?.y ?? 0; p.az = spec.acc?.z ?? 0;
    p.drag = spec.drag ?? 1.2;
    p.size0 = spec.size;
    p.size1 = spec.sizeEnd ?? spec.size * 0.25;
    p.r0 = c0.r; p.g0 = c0.g; p.b0 = c0.b;
    p.r1 = c1.r; p.g1 = c1.g; p.b1 = c1.b;
    p.shape = spec.shape ?? 0;
    p.floorY = spec.floorY ?? -999;
    p.swirl = spec.swirl ?? 0;
    p.seed = Math.random() * 6.28;
  }

  clear(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.pool[i]!.active = false;
      this.alphaAttr.setX(i, 0);
    }
    this.alphaAttr.needsUpdate = true;
  }

  update(dt: number): void {
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const siz = this.sizeAttr.array as Float32Array;
    const shp = this.shapeAttr.array as Float32Array;
    const alp = this.alphaAttr.array as Float32Array;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.pool[i]!;
      if (!p.active) { alp[i] = 0; continue; }
      if (p.delay > 0) { p.delay -= dt; alp[i] = 0; continue; }
      p.age += dt;
      if (p.age >= p.life) { p.active = false; alp[i] = 0; continue; }

      const k = p.age / p.life;
      const damp = Math.exp(-p.drag * dt);
      p.vx = (p.vx + p.ax * dt) * damp;
      p.vy = (p.vy + p.ay * dt) * damp;
      p.vz = (p.vz + p.az * dt) * damp;
      if (p.swirl !== 0) {
        const ang = p.swirl * dt;
        const cs = Math.cos(ang), sn = Math.sin(ang);
        const nvx = p.vx * cs - p.vz * sn;
        const nvz = p.vx * sn + p.vz * cs;
        p.vx = nvx; p.vz = nvz;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < p.floorY && p.vy < 0) {
        p.y = p.floorY;
        p.vy = -p.vy * 0.45;
        p.vx *= 0.72;
        p.vz *= 0.72;
      }

      const fade = Math.min(1, k * 10 + 0.15) * (1 - k * k);
      const j = i * 3;
      pos[j] = p.x; pos[j + 1] = p.y; pos[j + 2] = p.z;
      col[j] = p.r0 + (p.r1 - p.r0) * k;
      col[j + 1] = p.g0 + (p.g1 - p.g0) * k;
      col[j + 2] = p.b0 + (p.b1 - p.b0) * k;
      siz[i] = p.size0 + (p.size1 - p.size0) * k;
      shp[i] = p.shape;
      alp[i] = fade;
    }

    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.shapeAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

// ========================================================================= Main 3D VFX Runtime
export class Vfx3D {
  ready = false;
  t = 0;
  quality = 1;

  private canvas: HTMLCanvasElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  scene: THREE.Scene | null = null;
  camera: THREE.PerspectiveCamera | null = null;
  particles: ParticleSystem3D | null = null;

  private items: Timed3D[] = [];
  private timers: Timer3D[] = [];
  private cw = 800;
  private ch = 480;
  private baseCamPos = new THREE.Vector3(0, 2.2, 15.2);
  private camShake = 0;
  private camShakeDur = 0;
  private camZoom = 0;
  private ambientColor: THREE.ColorRepresentation = "#ffd97d";
  private ambientAcc = 0;
  private domainId: string | null = null;
  private domainUntil = 0;

  private tmpVec = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();

  attach(canvas: HTMLCanvasElement, logicalW: number, logicalH: number, pixelW: number, pixelH: number, dpr: number): void {
    this.cw = Math.max(8, logicalW);
    this.ch = Math.max(8, logicalH);

    if (!this.renderer) {
      try {
        this.canvas = canvas;
        const renderer = new THREE.WebGLRenderer({
          canvas,
          alpha: false,
          antialias: true,
          powerPreference: "high-performance",
        });
        renderer.setClearColor(0x000000, 1);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.84;

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(40, this.cw / this.ch, 0.1, 120);
        camera.position.copy(this.baseCamPos);
        camera.lookAt(0, -0.15, 0);

        const composer = new EffectComposer(renderer);
        const renderPass = new RenderPass(scene, camera);
        const bloomPass = new UnrealBloomPass(
          new THREE.Vector2(Math.max(16, pixelW), Math.max(16, pixelH)),
          0.26, // strength: crisp faction glow without blinding white-out on bright 2.5D stages
          0.25, // radius: tight halo preserving metallic artifact & rune detail
          0.64, // threshold: only the hottest energy cores bloom
        );
        composer.addPass(renderPass);
        composer.addPass(bloomPass);

        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;
        this.composer = composer;
        this.bloomPass = bloomPass;
        this.particles = new ParticleSystem3D(scene);
        this.ready = true;
      } catch {
        this.ready = false;
        return;
      }
    }

    this.resize(logicalW, logicalH, pixelW, pixelH, dpr);
  }

  resize(logicalW: number, logicalH: number, pixelW: number, pixelH: number, dpr: number): void {
    this.cw = Math.max(8, logicalW);
    this.ch = Math.max(8, logicalH);
    if (!this.ready || !this.renderer || !this.camera || !this.composer || !this.bloomPass) return;
    const w = Math.max(8, Math.round(pixelW / Math.max(1, dpr)));
    const h = Math.max(8, Math.round(pixelH / Math.max(1, dpr)));
    this.renderer.setPixelRatio(Math.min(dpr, 2));
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(Math.min(dpr, 2));
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.particles?.setPixelRatio(Math.min(dpr, 2));
  }

  /** Precisely project a 2D logical stage point (x, y) onto the 3D z=depth plane, plus vertical height elev */
  toWorld(x: number, y: number, elev = 0, zPlane = 0): THREE.Vector3 {
    if (!this.camera) return new THREE.Vector3(0, 0, 0);
    const nx = (x / this.cw) * 2 - 1;
    const ny = -(y / this.ch) * 2 + 1;
    this.tmpVec.set(nx, ny, 0.5).unproject(this.camera);
    this.tmpDir.copy(this.tmpVec).sub(this.camera.position).normalize();
    const t = (zPlane - this.camera.position.z) / (this.tmpDir.z || -1);
    const hit = this.camera.position.clone().addScaledVector(this.tmpDir, t);
    hit.y += elev;
    return hit;
  }

  /** World-space units per logical pixel at z=0 */
  pxScale(): number {
    const a = this.toWorld(0, this.ch * 0.5);
    const b = this.toWorld(this.cw, this.ch * 0.5);
    return Math.abs(b.x - a.x) / Math.max(1, this.cw);
  }

  /** the WebGL renderer (null before attach / without WebGL), for effects that need PMREM environment maps */
  get gl(): THREE.WebGLRenderer | null { return this.renderer; }

  setAmbientColor(col: THREE.ColorRepresentation): void {
    this.ambientColor = col;
  }

  /** Activate a 3D Divine Domain weather system (changes drifting 3D sky particles, color & motion for `dur` seconds) */
  setDomain(id: string | null, dur = 10): void {
    this.domainId = id;
    this.domainUntil = id ? this.t + dur : 0;
  }

  cameraKick(shake = 0.22, zoom = 0.65, dur = 0.32): void {
    this.camShake = Math.max(this.camShake, shake);
    this.camShakeDur = Math.max(this.camShakeDur, dur);
    this.camZoom = Math.max(this.camZoom, zoom);
  }

  /** Enable deterministic headless timer stepping for automated recipe tests (no WebGL context needed) */
  headless = false;
  get busy(): boolean { return this.items.length + this.timers.length > 0; }

  at(delay: number, fn: () => void): void {
    if (!this.ready && !this.headless) return;
    if (delay <= 0) fn();
    else this.timers.push({ at: this.t + delay, fn });
  }

  addObj(obj: THREE.Object3D, dur: number, update: (k: number, s: number, dt: number) => void, delay = 0): void {
    if (!this.ready || !this.scene) return;
    obj.visible = delay <= 0;
    this.scene.add(obj);
    this.items.push({
      t0: this.t + delay,
      dur: Math.max(0.02, dur),
      update: (k, s, dt) => {
        obj.visible = true;
        update(k, s, dt);
      },
      cleanup: () => {
        this.scene?.remove(obj);
        disposeObject(obj);
      },
    });
  }

  emit(spec: ParticleEmit3D): void {
    if (!this.ready || !this.particles) return;
    this.particles.emit(spec);
  }

  burst(
    origin: THREE.Vector3,
    count: number,
    opts: {
      speed: number;
      life: number;
      size: number;
      color: THREE.ColorRepresentation;
      colorEnd?: THREE.ColorRepresentation;
      shape?: 0 | 1 | 2 | 3;
      gravity?: number;
      up?: number;
      spreadZ?: number;
      floorY?: number;
      swirl?: number;
    },
  ): void {
    const n = Math.max(1, Math.round(count * this.quality));
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = (Math.random() - 0.5) * Math.PI * 0.9;
      const sp = opts.speed * (0.4 + Math.random() * 0.85);
      this.emit({
        pos: origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.25)),
        vel: new THREE.Vector3(
          Math.cos(th) * Math.cos(ph) * sp,
          Math.sin(ph) * sp + (opts.up ?? 0),
          Math.sin(th) * Math.cos(ph) * sp * (opts.spreadZ ?? 0.7),
        ),
        acc: new THREE.Vector3(0, opts.gravity ?? -5.5, 0),
        drag: 1.4,
        life: opts.life * (0.65 + Math.random() * 0.55),
        size: opts.size * (0.65 + Math.random() * 0.75),
        sizeEnd: opts.size * 0.1,
        color: opts.color,
        colorEnd: opts.colorEnd,
        shape: opts.shape ?? 0,
        floorY: opts.floorY,
        swirl: opts.swirl,
      });
    }
  }

  /** 3D Tilted Magic Circle on the 2.5D battlefield floor */
  magicCircle(
    pt: Pt,
    radius: number,
    style: CircleStyle,
    color: THREE.ColorRepresentation,
    dur = 1.2,
    opts: { spin?: number; delay?: number; zPlane?: number; yOffset?: number; intensity?: number } = {},
  ): void {
    if (!this.ready) return;
    const pos = this.toWorld(pt.x, pt.y + (opts.yOffset ?? 30), 0, opts.zPlane ?? 0);
    const worldR = radius * this.pxScale();
    const tex = getMagicCircleTexture(style);
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldR * 2, worldR * 2), mat);
    mesh.position.copy(pos);
    // Tilt cleanly into the 2.5D battlefield floor plane
    mesh.rotation.x = -Math.PI * 0.36;
    const spin = opts.spin ?? 1.4;
    const maxOp = opts.intensity ?? 0.7;
    this.addObj(mesh, dur, (k, s) => {
      const intro = Math.min(1, k * 5);
      const outro = Math.min(1, (1 - k) * 3.5);
      const sc = 0.35 + 0.65 * (1 - Math.pow(1 - intro, 3));
      mesh.scale.setScalar(sc);
      mesh.rotation.z = s * spin;
      mat.opacity = intro * outro * maxOp;
    }, opts.delay ?? 0);
  }

  /** Expanding 3D Shockwave Ring (tilted on floor or camera-facing) */
  shockRing(
    origin: THREE.Vector3,
    r0: number,
    r1: number,
    color: THREE.ColorRepresentation,
    dur = 0.55,
    opts: { floor?: boolean; thickness?: number; delay?: number; tiltX?: number; tiltY?: number } = {},
  ): void {
    if (!this.ready) return;
    const thick = opts.thickness ?? 0.085;
    const geo = new THREE.TorusGeometry(1, thick, 10, 48);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    if (opts.floor) {
      mesh.rotation.x = Math.PI * 0.36;
    } else {
      mesh.rotation.x = opts.tiltX ?? (Math.random() - 0.5) * 0.5;
      mesh.rotation.y = opts.tiltY ?? (Math.random() - 0.5) * 0.5;
    }
    this.addObj(mesh, dur, (k) => {
      const e = 1 - Math.pow(1 - k, 3);
      const r = r0 + (r1 - r0) * e;
      mesh.scale.set(r, r, r * (1 - k * 0.65));
      mat.opacity = Math.pow(1 - k, 1.35) * 0.95;
    }, opts.delay ?? 0);
  }

  /** Vertical 3D Luminous Pillar / Vortex Beam with GLSL Noise Shader */
  energyPillar(
    origin: THREE.Vector3,
    radius: number,
    height: number,
    colorA: THREE.ColorRepresentation,
    colorB: THREE.ColorRepresentation,
    dur = 0.9,
    opts: { delay?: number; spin?: number; taperTop?: number } = {},
  ): void {
    if (!this.ready) return;
    const rTop = radius * (opts.taperTop ?? 1.25);
    const geo = new THREE.CylinderGeometry(rTop, radius, height, 24, 1, true);
    geo.translate(0, height * 0.5, 0);
    const mat = createEnergyMaterial(colorA, colorB, { speed: 3.8, noiseScale: 4.0, intensity: 0.68, radialFade: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    const spin = opts.spin ?? 2.8;
    this.addObj(mesh, dur, (k, s) => {
      mat.uniforms.uTime!.value = s;
      const intro = Math.min(1, k * 6);
      const outro = Math.min(1, (1 - k) * 2.8);
      const sx = 0.4 + 0.6 * (1 - Math.pow(1 - intro, 3));
      mesh.scale.set(sx * (1 + k * 0.25), 0.25 + 0.75 * intro, sx * (1 + k * 0.25));
      mesh.rotation.y = s * spin;
      mat.uniforms.uOpacity!.value = intro * outro * 0.65;
    }, opts.delay ?? 0);
  }

  /** 3D Fresnel Hexagonal Barrier Dome wrapping a unit */
  shieldDome(pt: Pt, color: THREE.ColorRepresentation, dur = 1.4, delay = 0, radiusPx = 46): void {
    if (!this.ready) return;
    const pos = this.toWorld(pt.x, pt.y + 4, 0, 0.35);
    const r = radiusPx * this.pxScale();
    const geo = new THREE.SphereGeometry(r, 28, 20);
    const mat = createHexShieldMaterial(color, "#ffffff");
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.scale.set(0.88, 1.08, 0.88);
    this.addObj(mesh, dur, (k, s) => {
      mat.uniforms.uTime!.value = s;
      const intro = Math.min(1, k * 6);
      const outro = Math.min(1, (1 - k) * 3.0);
      const sc = 0.6 + 0.4 * (1 - Math.pow(1 - intro, 3));
      mesh.scale.set(0.88 * sc, 1.08 * sc, 0.88 * sc);
      mesh.rotation.y = s * 0.9;
      mat.uniforms.uOpacity!.value = intro * outro;
    }, delay);
  }

  /** Expanding 3D Impact Flash Sphere */
  flashSphere(origin: THREE.Vector3, r0: number, r1: number, color: THREE.ColorRepresentation, dur = 0.28, delay = 0): void {
    if (!this.ready) return;
    const geo = new THREE.SphereGeometry(1, 18, 14);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    this.addObj(mesh, dur, (k) => {
      const e = 1 - Math.pow(1 - k, 3);
      mesh.scale.setScalar((r0 + (r1 - r0) * e) * 0.68);
      mat.opacity = Math.pow(1 - k, 2.2) * 0.48;
    }, delay);
  }

  clear(): void {
    for (const it of this.items) it.cleanup();
    this.items = [];
    this.timers = [];
    this.particles?.clear();
    this.camShake = 0;
    this.camZoom = 0;
    this.domainId = null;
    this.domainUntil = 0;
  }

  update(dt: number): void {
    if (!this.ready && !this.headless) return;
    this.t += dt;

    if (!this.ready) {
      for (let i = this.timers.length - 1; i >= 0; i--) {
        const tm = this.timers[i]!;
        if (tm.at <= this.t) { this.timers.splice(i, 1); tm.fn(); }
      }
      return;
    }
    if (!this.camera) return;

    if (this.domainId && this.t >= this.domainUntil) this.domainId = null;

    // 3D Ambient / Divine Domain dynamic weather particles with real depth!
    const dom = this.domainId;
    const rate = dom ? 20 : 7;
    this.ambientAcc += dt * rate * this.quality;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      const x = (Math.random() - 0.5) * 15;
      const z = -2.5 + Math.random() * 5.2;
      if (dom === "pureland") {
        this.emit({ pos: new THREE.Vector3(x, 4.5, z), vel: new THREE.Vector3((Math.random() - 0.5) * 0.8, -0.9 - Math.random() * 0.7, 0), drag: 0.2, life: 5.5, size: 0.34, sizeEnd: 0.14, color: Math.random() < 0.5 ? "#ffd97d" : "#ff94cc", colorEnd: "#fff4d8", shape: 3, swirl: 0.8 });
      } else if (dom === "olympus") {
        this.emit({ pos: new THREE.Vector3(x, (Math.random() - 0.3) * 7, z), vel: new THREE.Vector3((Math.random() - 0.5) * 2.5, -1.8 - Math.random() * 2, 0), drag: 0.4, life: 1.6, size: 0.32, sizeEnd: 0.05, color: "#fff4a0", colorEnd: "#62d4ff", shape: 2 });
      } else if (dom === "asgard") {
        this.emit({ pos: new THREE.Vector3(x, 4.8, z), vel: new THREE.Vector3(-0.6 + (Math.random() - 0.5) * 0.6, -1.1 - Math.random() * 0.6, 0), drag: 0.15, life: 5.5, size: 0.34, sizeEnd: 0.12, color: "#b8f4ff", colorEnd: "#66ffd8", shape: 1, swirl: 0.6 });
      } else if (dom === "zhuxian") {
        this.emit({ pos: new THREE.Vector3(x, 4.8, z), vel: new THREE.Vector3(-0.5, -4.2 - Math.random() * 2.5, 0), drag: 0.1, life: 2.2, size: 0.36, sizeEnd: 0.08, color: Math.random() < 0.5 ? "#ff4258" : "#38e8ff", colorEnd: "#ffffff", shape: 2 });
      } else if (dom === "eastsea") {
        this.emit({ pos: new THREE.Vector3(x, -3.6, z), vel: new THREE.Vector3(0.8 + Math.random() * 0.6, 0.8 + Math.random() * 0.8, 0), drag: 0.2, life: 4.8, size: 0.32, sizeEnd: 0.1, color: "#48f5cc", colorEnd: "#d8ffff", shape: 0, swirl: 1.0 });
      } else if (dom === "takamagahara") {
        this.emit({ pos: new THREE.Vector3(x, -3.5 + Math.random() * 7, z), vel: new THREE.Vector3((Math.random() - 0.5) * 0.7, 0.9 + Math.random() * 0.9, 0), drag: 0.18, life: 4.2, size: 0.36, sizeEnd: 0.08, color: Math.random() < 0.6 ? "#ffd048" : "#ff6848", colorEnd: "#ffffff", shape: 1 });
      } else if (dom === "underworld") {
        this.emit({ pos: new THREE.Vector3(x, -3.6, z), vel: new THREE.Vector3((Math.random() - 0.5) * 0.7, 1.0 + Math.random() * 0.9, 0), drag: 0.2, life: 4.8, size: 0.38, sizeEnd: 0.1, color: Math.random() < 0.5 ? "#ff2848" : "#9c48ff", colorEnd: "#d8a0ff", shape: 3, swirl: 1.6 });
      } else if (dom === "chaos") {
        this.emit({ pos: new THREE.Vector3(x, (Math.random() - 0.5) * 6, z), vel: new THREE.Vector3(-x * 0.35, (Math.random() - 0.5) * 1.4, 0), drag: 0.25, life: 3.6, size: 0.38, sizeEnd: 0.08, color: "#b838ff", colorEnd: "#ff3048", shape: 2, swirl: 2.8 });
      } else {
        const y = -3.8 + Math.random() * 2.5;
        this.emit({
          pos: new THREE.Vector3(x, y, z),
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.35, 0.45 + Math.random() * 0.65, (Math.random() - 0.5) * 0.2),
          drag: 0.15,
          life: 4.5 + Math.random() * 3.5,
          size: 0.16 + Math.random() * 0.22,
          sizeEnd: 0.04,
          color: this.ambientColor,
          colorEnd: "#ffffff",
          shape: Math.random() < 0.35 ? 1 : 0,
        });
      }
    }
    if (this.ambientAcc > 4) this.ambientAcc = 0;

    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i]!;
      if (tm.at <= this.t) {
        this.timers.splice(i, 1);
        tm.fn();
      }
    }

    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i]!;
      const s = this.t - it.t0;
      if (s < 0) continue;
      if (s >= it.dur) {
        it.cleanup();
        this.items.splice(i, 1);
        continue;
      }
      it.update(s / it.dur, s, dt);
    }

    this.particles?.update(dt);

    // Smooth camera shake + zoom punch decay
    if (this.camShake > 0.002 || this.camZoom > 0.002) {
      const sx = (Math.random() - 0.5) * this.camShake;
      const sy = (Math.random() - 0.5) * this.camShake;
      this.camera.position.set(this.baseCamPos.x + sx, this.baseCamPos.y + sy, this.baseCamPos.z - this.camZoom);
      this.camera.lookAt(sx * 0.2, -0.15 + sy * 0.2, 0);
      const dec = Math.exp(-8.5 * dt);
      this.camShake *= dec;
      this.camZoom *= Math.exp(-5.5 * dt);
    } else {
      this.camera.position.copy(this.baseCamPos);
      this.camera.lookAt(0, -0.15, 0);
    }
  }

  render(): void {
    if (!this.ready || !this.composer) return;
    this.composer.render();
  }

  dispose(): void {
    this.clear();
    this.particles?.dispose();
    this.renderer?.dispose();
    this.ready = false;
  }
}

function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    if (m.material) {
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) mat.dispose();
    }
  });
}
