// 14+ Bespoke 3D Physical & Geometric Mythic Spectacles — ZERO recycled color-swapped rune circles!
// Each deity summons genuinely distinct 3D geometry & custom GLSL motion:
// 1. Expanding Giant Jingu Bang (Sun Wukong)     2. Coiling 3D Azure Dragon (Guan Yu)
// 3. Flowing Armillary Ribbons + Bouncing Ring (Nezha)  4. Colossal Golden Buddha Palm (Guanyin/Dizang)
// 5. Vertex-Displaced 3D Ocean Tsunami (Mazu)    6. Event-Horizon Abyss Black Hole (Yama/Xingtian)
// 7. Four Zhuxian Swords Spatial Laser Cage (Tongtian)  8. Olympus Golden Thunderbolt Spear (Zeus)
// 9. Spinning Boomerang Mjolnir (Thor)          10. Yggdrasil World Tree Branches + Gungnir (Odin)
// 11. Blazing Solar Corona Sun (Amaterasu)      12. Funnel Storm Vortex + 5-Slash (Susanoo)
// 13. 3D Tilting Scales of Ma'at + Sandstorm (Anubis)  14. Soul-Binding Metal Chains (Wuchang)
// 15. Aegis Hexagonal Shield Dome + Light Spears (Athena)  16. 3D Yin-Yang Taiji Sphere + Samadhi Fire (Laojun)
// 17. Nine-Tail Fox Flame Dance (Daji)          18. Flaming Bull Horns Ground Stampede (Bull Demon King)

import * as THREE from "three";
import type { Pt } from "./engine";
import {
  buildLightning3D,
  buildLotus3D,
  buildSlashArc3D,
  buildSword3D,
  createEnergyMaterial,
  createHexShieldMaterial,
  createOrbMaterial,
} from "./vfx3d";
import type { Fx3DCtx, Recipe3D } from "./recipes3d";

const avgPt = (pts: Pt[]): Pt =>
  pts.length
    ? { x: pts.reduce((s, p) => s + p.x, 0) / pts.length, y: pts.reduce((s, p) => s + p.y, 0) / pts.length }
    : { x: 400, y: 240 };

const easeOut3 = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);
const easeIn3 = (k: number) => Math.pow(Math.max(0, Math.min(1, k)), 3);

/** 1. 齊天大聖・孫悟空 — 3D Ruyi Jingu Bang expands to colossal pillar size and slams down cracking the earth! */
export const wukongStaff3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const mid = avgPt(foes);
  const midFoot = v3.toWorld(mid.x, mid.y + 30, 0, 0.3);
  const fromW = v3.toWorld(from.x, from.y, 0.4, 0.3);

  // Build 3D Jingu Bang: blazing crimson-gold shaft + heavy embossed golden end caps
  const staff = new THREE.Group();
  const shaftMat = createEnergyMaterial("#ff3810", "#ffe060", { speed: 4.5, noiseScale: 4.0, intensity: 1.4, radialFade: true });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 5.2, 16), shaftMat);
  const capGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.85, 16);
  const capMat = new THREE.MeshBasicMaterial({ color: "#ffd84a", transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false });
  const capT = new THREE.Mesh(capGeo, capMat); capT.position.y = 2.4;
  const capB = new THREE.Mesh(capGeo, capMat); capB.position.y = -2.4;
  staff.add(shaft, capT, capB);

  const skyP = midFoot.clone().add(new THREE.Vector3(-1.5, 6.2, 0.5));
  const slamP = midFoot.clone().add(new THREE.Vector3(0, 1.3, 0.5));

  // Golden Somersault Cloud burst under caster
  v3.burst(fromW, 24, { speed: 3.2, life: 0.7, size: 0.44, color: "#fff2b0", colorEnd: "#ffaa22", shape: 0, gravity: 1.2 });

  v3.addObj(staff, 1.25, (k, s) => {
    shaftMat.uniforms.uTime!.value = s * 2.5;
    if (k < 0.38) {
      // Rapidly grows in 3D space while spinning overhead!
      const g = easeOut3(k / 0.38);
      staff.position.lerpVectors(fromW, skyP, g);
      staff.scale.set(0.25 + g * 1.35, 0.25 + g * 1.45, 0.25 + g * 1.35);
      staff.rotation.set(0.2, 0, s * 14);
    } else if (k < 0.54) {
      // Massive vertical slam down!
      const sl = easeIn3((k - 0.38) / 0.16);
      staff.position.lerpVectors(skyP, slamP, sl);
      staff.scale.set(1.6, 1.75, 1.6);
      staff.rotation.set(0.15, 0, -0.5 + sl * 0.5);
    } else {
      const fade = Math.max(0, 1 - (k - 0.65) / 0.35);
      staff.position.copy(slamP);
      staff.scale.set(1.6 * fade, 1.75, 1.6 * fade);
      capMat.opacity = fade * 0.95;
      shaftMat.uniforms.uOpacity!.value = fade;
    }
  });

  v3.at(0.68, () => {
    c.freeze(110); c.shake(14, 420); c.flash(0.45, "#ffd866");
    v3.cameraKick(0.38, 1.0, 0.45);
    // 3D Glowing Earth-Fissure Cracks radiating across the floor
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      const crack = buildLightning3D(midFoot, midFoot.clone().add(new THREE.Vector3(Math.cos(a) * 4.2, -0.1, Math.sin(a) * 1.8)), "#ff8a18", 0.075, 0.25, 7);
      v3.addObj(crack, 0.85, (k) => crack.scale.setScalar(1 - k * 0.3));
    }
    v3.shockRing(midFoot, 0.3, 5.4, "#ffaa18", 0.65, { floor: true, thickness: 0.12 });
    v3.shockRing(midFoot, 0.2, 3.8, "#fff498", 0.45, { floor: true, thickness: 0.08, delay: 0.06 });
    v3.burst(midFoot.clone().add(new THREE.Vector3(0, 0.3, 0)), 85, { speed: 8.2, life: 0.95, size: 0.44, color: "#fff6b0", colorEnd: "#ff3800", shape: 2, gravity: -6.5, up: 4.0, floorY: midFoot.y });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.55;
};

/** 2. 關聖帝君・青龍偃月 — 3D Coiling Jade Dragon swims through 3D curve + crescent jade glaive cleave */
export const dragonStrike3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const t = tgts[0] ?? avgPt(foes);
  const a = v3.toWorld(from.x, from.y, 0.3, 0.3);
  const b = v3.toWorld(t.x, t.y, 0.2, 0.45);

  // Coiling 3D flight spline for the Azure Dragon
  const pts = [
    a.clone().add(new THREE.Vector3(-0.6, 0.3, -0.4)),
    a.clone().add(new THREE.Vector3(1.2, 2.2, 0.9)),
    new THREE.Vector3().lerpVectors(a, b, 0.55).add(new THREE.Vector3(0, -0.6, 1.3)),
    b.clone().add(new THREE.Vector3(-0.5, 1.8, 0.4)),
    b.clone().add(new THREE.Vector3(1.6, 0.2, -0.6)),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const bodyGeo = new THREE.TubeGeometry(curve, 48, 0.34, 10, false);
  const bodyMat = createEnergyMaterial("#00c888", "#d8fff0", { speed: 5.5, noiseScale: 5.0, intensity: 1.45, radialFade: true });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);

  // Stylized 3D Dragon Head with antlers tracking the leading tip
  const head = new THREE.Group();
  const snout = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.1, 6), new THREE.MeshBasicMaterial({ color: "#98ffda", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
  snout.rotation.x = Math.PI / 2;
  const hornGeo = new THREE.ConeGeometry(0.08, 0.85, 5);
  const hornMat = new THREE.MeshBasicMaterial({ color: "#ffe26a", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const hL = new THREE.Mesh(hornGeo, hornMat); hL.position.set(-0.24, 0.38, -0.2); hL.rotation.set(-0.5, 0, 0.45);
  const hR = new THREE.Mesh(hornGeo, hornMat); hR.position.set(0.24, 0.38, -0.2); hR.rotation.set(-0.5, 0, -0.45);
  head.add(snout, hL, hR);

  let lastEmit = 0;
  v3.addObj(bodyMesh, 1.15, (k, s) => {
    bodyMat.uniforms.uTime!.value = s * 2.5;
    const prog = Math.min(1, k * 1.9);
    const total = bodyGeo.index!.count;
    const startIdx = Math.floor(Math.max(0, (k - 0.45) / 0.55) * total);
    const endIdx = Math.floor(prog * total);
    bodyGeo.setDrawRange(startIdx, Math.max(0, endIdx - startIdx));
    bodyMat.uniforms.uOpacity!.value = Math.min(1, (1 - k) * 3.0);
  });

  v3.addObj(head, 0.72, (k, s) => {
    const p = curve.getPoint(Math.min(0.99, k));
    const tan = curve.getTangent(Math.min(0.99, k));
    head.position.copy(p);
    head.lookAt(p.clone().add(tan));
    if (s - lastEmit > 0.02) {
      lastEmit = s;
      v3.emit({ pos: p.clone(), vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.6, (Math.random() - 0.5)), life: 0.55, size: 0.4, sizeEnd: 0.08, color: "#a8ffe2", colorEnd: "#00b878", shape: 1 });
    }
  });

  v3.at(0.56, () => {
    c.freeze(95); c.shake(11, 340); c.flash(0.35, "#b8ffe4");
    v3.cameraKick(0.3, 0.75, 0.36);
    // Colossal Green Dragon Crescent Glaive Arc
    const { mesh, mat } = buildSlashArc3D(2.35, Math.PI * 1.15, 0.85, "#00e898", "#fff8c0");
    mesh.position.copy(b);
    mesh.rotation.set(Math.PI * 0.35, -1.6, -0.35);
    v3.addObj(mesh, 0.45, (k, s) => {
      mat.uniforms.uTime!.value = s * 2;
      mesh.rotation.y = -1.6 + easeOut3(k) * 2.6;
      mat.uniforms.uOpacity!.value = Math.sin(k * Math.PI) * 1.25;
    });
    v3.shockRing(b, 0.2, 3.6, "#38ffb8", 0.52, { thickness: 0.09 });
    v3.burst(b, 52, { speed: 6.8, life: 0.75, size: 0.4, color: "#e8fff6", colorEnd: "#00c888", shape: 2, gravity: -4.2 });
    tgts.forEach((_, i) => v3.at(i * 0.05, () => c.land(i)));
  });

  return 1.35;
};

/** 3. 哪吒 — Flowing 3D Armillary Red Silk Ribbons + Golden Universe Ring Ricocheting between Enemies! */
export const nezhaArsenal3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const fromW = v3.toWorld(from.x, from.y, 0.25, 0.35);
  const foeWs = foes.map((p) => v3.toWorld(p.x, p.y, 0.2, 0.45));

  // Two undulating 3D red silk ribbons sweeping across the arena
  for (let r = 0; r < 2; r++) {
    const mid = avgPt(foes);
    const mW = v3.toWorld(mid.x, mid.y, 0.5, 0.3);
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 12; i++) {
      const u = i / 12;
      pts.push(new THREE.Vector3().lerpVectors(fromW, mW.clone().add(new THREE.Vector3(1.5, 0, 0)), u).add(
        new THREE.Vector3(0, Math.sin(u * Math.PI * 3 + r * Math.PI) * 1.15, Math.cos(u * Math.PI * 2 + r) * 0.8),
      ));
    }
    const rCurve = new THREE.CatmullRomCurve3(pts);
    const rGeo = new THREE.TubeGeometry(rCurve, 40, 0.16, 8, false);
    const rMat = createEnergyMaterial("#ff1828", "#ffb848", { speed: 6.0, noiseScale: 4.5, intensity: 1.4 });
    const rMesh = new THREE.Mesh(rGeo, rMat);
    v3.addObj(rMesh, 1.1, (k, s) => {
      rMat.uniforms.uTime!.value = s * 3;
      const tot = rGeo.index!.count;
      const e = Math.floor(Math.min(1, k * 2.1) * tot);
      const st = Math.floor(Math.max(0, (k - 0.45) / 0.55) * tot);
      rGeo.setDrawRange(st, Math.max(0, e - st));
      rMat.uniforms.uOpacity!.value = Math.min(1, (1 - k) * 3.0);
    }, r * 0.08);
  }

  // Golden 3D Universe Ring (乾坤圈) physically ricocheting between every enemy!
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.11, 12, 32),
    new THREE.MeshBasicMaterial({ color: "#ffd84a", transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  const stops = [fromW, ...foeWs, fromW];
  const segDur = 0.22;
  const totalDur = (stops.length - 1) * segDur;
  v3.addObj(ring, totalDur, (k, s) => {
    const f = k * (stops.length - 1);
    const idx = Math.min(stops.length - 2, Math.floor(f));
    const local = f - idx;
    ring.position.lerpVectors(stops[idx]!, stops[idx + 1]!, local);
    ring.position.y += Math.sin(local * Math.PI) * 0.7;
    ring.rotation.set(s * 16, s * 12, s * 18);
    if (Math.random() < 0.7) {
      v3.emit({ pos: ring.position.clone(), vel: new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.8, 0), life: 0.38, size: 0.34, sizeEnd: 0.06, color: "#ffe478", colorEnd: "#ff3210", shape: 1 });
    }
  }, 0.12);

  foeWs.forEach((p, i) => {
    v3.at(0.12 + (i + 1) * segDur, () => {
      c.shake(5, 140);
      v3.shockRing(p, 0.15, 2.1, "#ff6218", 0.38, { thickness: 0.07 });
      v3.burst(p, 24, { speed: 5.4, life: 0.55, size: 0.34, color: "#fff098", colorEnd: "#ff2810", shape: 2, gravity: -4.0 });
      if (i < tgts.length) c.land(i);
    });
  });

  // Safety land for any remaining targets
  v3.at(0.12 + totalDur, () => {
    c.flash(0.24, "#ffd28a");
    tgts.forEach((_, i) => c.land(i));
  });

  return Math.max(1.35, totalDur + 0.45);
};

/** 4. 觀世音 / 地藏王 — Colossal 3D Golden Buddha Palm descends from heaven with lotus petal rain! */
export const buddhaPalm3D: Recipe3D = (c) => {
  const { v3, foes, mates, tgts } = c;
  const hasEnemyTgt = tgts.some((q) => foes.some((f) => Math.abs(f.x - q.x) < 3 && Math.abs(f.y - q.y) < 3));
  const center = avgPt(hasEnemyTgt ? foes : mates);
  const foot = v3.toWorld(center.x, center.y + 30, 0, 0.3);

  // Build sculpted 3D Golden Buddha Palm (palm base + 5 splayed glowing fingers + sacred core)
  const palm = new THREE.Group();
  const goldMat = createHexShieldMaterial("#ffc838", "#fffbe0");
  const coreMat = new THREE.MeshBasicMaterial({ color: "#ffe478", transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false });
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.35, 1.85), goldMat);
  palm.add(base);
  const fingerSpecs: Array<[number, number, number, number]> = [
    [-0.72, 0.95, 1.25, -0.14],
    [-0.26, 1.15, 1.5, -0.05],
    [0.24, 1.18, 1.55, 0.04],
    [0.7, 1.0, 1.3, 0.14],
    [-1.18, 0.15, 0.95, -0.68],
  ];
  for (const [fx, fz, len, ang] of fingerSpecs) {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, len, 6, 10), coreMat);
    f.rotation.x = Math.PI / 2;
    f.rotation.z = ang;
    f.position.set(fx, 0, -fz - 0.35);
    palm.add(f);
  }
  // Face the palm downwards tilted slightly toward the camera
  palm.rotation.x = 0.25;
  const sky = foot.clone().add(new THREE.Vector3(0, 6.8, 0.3));

  v3.addObj(palm, 1.25, (k, s) => {
    goldMat.uniforms.uTime!.value = s * 2;
    if (k < 0.42) {
      const f = easeIn3(k / 0.42);
      palm.position.lerpVectors(sky, foot.clone().add(new THREE.Vector3(0, 0.35, 0.3)), f);
      palm.scale.setScalar(1.1 + f * 0.55);
    } else {
      const fade = Math.max(0, 1 - (k - 0.55) / 0.45);
      palm.position.copy(foot).add(new THREE.Vector3(0, 0.35, 0.3));
      palm.scale.setScalar(1.65 + (1 - fade) * 0.25);
      goldMat.uniforms.uOpacity!.value = fade;
      coreMat.opacity = fade * 0.8;
    }
  });

  v3.at(0.54, () => {
    c.freeze(100); c.shake(11, 360); c.flash(0.38, "#fff2b0");
    v3.cameraKick(0.3, 0.8, 0.4);
    const lotus = buildLotus3D("#ffd058", 2.1);
    lotus.position.copy(foot);
    v3.addObj(lotus, 1.15, (k, s) => {
      const open = easeOut3(Math.min(1, k * 3.5));
      lotus.scale.set(2.1 * open, 1.6 * open * (1 - k * 0.5), 2.1 * open);
      lotus.rotation.y = s * 1.4;
    });
    v3.shockRing(foot, 0.3, 5.2, "#ffd84a", 0.72, { floor: true, thickness: 0.11 });
    v3.burst(foot.clone().add(new THREE.Vector3(0, 1.4, 0)), 72, { speed: 5.5, life: 1.2, size: 0.44, color: "#fff6c8", colorEnd: "#ff92cc", shape: 3, gravity: -1.4, up: 2.5, swirl: 2.2 });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.6;
};

/** 5. 天上聖母・媽祖 — GLSL Vertex-Displaced 3D Emerald Ocean Tsunami Sweeping Across the Battlefield! */
export const mazuTsunami3D: Recipe3D = (c) => {
  const { v3, foes, mates, tgts } = c;
  const startW = v3.toWorld(c.W * 0.05, c.H * 0.75, 0, 0.5);
  const endW = v3.toWorld(c.W * 0.95, c.H * 0.75, 0, 0.5);

  const waveGeo = new THREE.PlaneGeometry(4.6, 2.8, 36, 18);
  const waveMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 } },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vCrest;
      void main() {
        vUv = uv;
        vec3 p = position;
        float curl = pow(uv.y, 1.8) * 1.15;
        float ripple = sin(uv.x * 12.0 + uTime * 8.0) * 0.22 + cos(uv.y * 8.0 - uTime * 6.0) * 0.15;
        p.z += curl + ripple;
        p.y += sin(uv.x * 6.0 + uTime * 5.0) * 0.24 * uv.y;
        vCrest = smoothstep(0.62, 1.0, uv.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vCrest;
      void main() {
        float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x) * smoothstep(0.0, 0.2, vUv.y);
        float foam = smoothstep(0.45, 0.92, sin(vUv.x * 26.0 + uTime * 10.0) * 0.35 + vCrest * 1.1);
        vec3 col = mix(vec3(0.03, 0.56, 0.78), vec3(0.16, 0.90, 0.78), vUv.y);
        col = mix(col, vec3(0.82, 0.98, 1.0), foam * 0.42);
        gl_FragColor = vec4(col * 0.78 * edge * uOpacity, edge * uOpacity);
      }
    `,
  });
  const wave = new THREE.Mesh(waveGeo, waveMat);
  wave.rotation.y = -0.35;

  let lastSpray = 0;
  v3.addObj(wave, 1.25, (k, s) => {
    waveMat.uniforms.uTime!.value = s;
    wave.position.lerpVectors(startW, endW, easeOut3(k));
    wave.position.y += 0.9;
    waveMat.uniforms.uOpacity!.value = Math.sin(k * Math.PI) * 0.85;
    if (s - lastSpray > 0.024) {
      lastSpray = s;
      for (let j = 0; j < 3; j++) {
        v3.emit({
          pos: wave.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.8 + Math.random() * 0.9, (Math.random() - 0.5) * 1.6)),
          vel: new THREE.Vector3(2.8, 1.6 + Math.random() * 1.4, (Math.random() - 0.5) * 1.2),
          acc: new THREE.Vector3(0, -5.2, 0), life: 0.75, size: 0.36, sizeEnd: 0.08, color: "#e8ffff", colorEnd: "#22e0c8", shape: 0,
        });
      }
    }
  });

  v3.at(0.45, () => {
    c.shake(7, 260); c.flash(0.22, "#aef8ff");
    mates.forEach((m) => v3.shieldDome(m, "#48f2d8", 1.3, 0, 48));
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.5;
};

/** 6. 十殿閻羅王 / 刑天 — 3D Space-Rift Abyssal Black Hole with Spinning Accretion Disk & Soul Implosion! */
export const abyssBlackHole3D: Recipe3D = (c) => {
  const { v3, foes, tgts } = c;
  const mid = avgPt(foes);
  const center = v3.toWorld(mid.x, mid.y, 0.55, 0.3);

  const bh = new THREE.Group();
  // Swirling Accretion Disk
  const diskMat = createEnergyMaterial("#6812ff", "#ff3878", { speed: 6.0, noiseScale: 5.5, intensity: 1.45 });
  const disk = new THREE.Mesh(new THREE.RingGeometry(0.42, 2.45, 48), diskMat);
  disk.rotation.x = Math.PI * 0.35;
  // Event horizon outer corona ring
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.75, 0.09, 12, 40),
    new THREE.MeshBasicMaterial({ color: "#e8a8ff", transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  // Relativistic polar energy jets
  const jetMat = createEnergyMaterial("#a038ff", "#ffffff", { speed: 7.0, noiseScale: 4.0, intensity: 1.25, radialFade: true });
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.08, 6.2, 16, 1, true), jetMat);
  jet.rotation.z = 0.28;
  bh.add(disk, rim, jet);
  bh.position.copy(center);

  let lastPull = 0;
  v3.addObj(bh, 1.35, (k, s) => {
    diskMat.uniforms.uTime!.value = s * 2.5;
    jetMat.uniforms.uTime!.value = s * 3;
    const grow = easeOut3(Math.min(1, k * 3.5));
    const implosion = k > 0.68 ? Math.max(0.01, 1 - (k - 0.68) / 0.32) : 1;
    bh.scale.setScalar(grow * implosion);
    disk.rotation.z = s * 5.2;
    rim.rotation.x = s * 3.2; rim.rotation.y = s * 4.1;
    if (k < 0.68 && s - lastPull > 0.025) {
      lastPull = s;
      const a = Math.random() * Math.PI * 2;
      const rr = 3.2 + Math.random() * 1.4;
      const sp = center.clone().add(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr * 0.65, (Math.random() - 0.5) * 1.5));
      const vel = center.clone().sub(sp).multiplyScalar(2.4);
      v3.emit({ pos: sp, vel, drag: 0.3, life: 0.45, size: 0.38, sizeEnd: 0.06, color: "#f0b8ff", colorEnd: "#ff2058", shape: 2, swirl: 4.5 });
    }
  });

  // Supernova implosion detonation!
  v3.at(0.92, () => {
    c.freeze(110); c.shake(13, 380); c.flash(0.38, "#e2a8ff");
    v3.cameraKick(0.38, 0.95, 0.45);
    v3.shockRing(center, 0.2, 5.2, "#c248ff", 0.65, { thickness: 0.11 });
    v3.shockRing(center, 0.15, 3.8, "#ff3868", 0.5, { floor: true, thickness: 0.09, delay: 0.05 });
    v3.burst(center, 85, { speed: 8.0, life: 0.95, size: 0.44, color: "#ffffff", colorEnd: "#8a18ff", shape: 2, gravity: -2.0, swirl: 3.0 });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.65;
};

/** 7. 通天教主 — 3D Zhuxian Four-Sword Prison (4 distinct giant swords impale corners + crisscrossing spatial laser web!) */
export const zhuxianCage3D: Recipe3D = (c) => {
  const { v3, foes, tgts } = c;
  const mid = avgPt(foes);
  const midFoot = v3.toWorld(mid.x, mid.y + 30, 0, 0.2);

  const swordSpecs: Array<[string, number, number, number]> = [
    ["#ff3848", -2.6, -1.0, 0.28],  // 誅仙劍 (Crimson)
    ["#28e8ff", 2.6, -1.0, -0.28],  // 戮仙劍 (Cyan)
    ["#c048ff", -2.2, 1.2, 0.22],   // 陷仙劍 (Violet)
    ["#ffd248", 2.2, 1.2, -0.22],   // 絕仙劍 (Gold)
  ];

  const tips: THREE.Vector3[] = [];
  swordSpecs.forEach(([col, dx, dz, tilt], i) => {
    const landP = midFoot.clone().add(new THREE.Vector3(dx, 0.6, dz));
    const startP = landP.clone().add(new THREE.Vector3(-tilt * 10, 8.2, 0));
    tips.push(landP.clone().add(new THREE.Vector3(0, 1.4, 0)));
    const sw = buildSword3D(col, "#ffffff", 1.55);
    v3.addObj(sw, 1.5, (k, s) => {
      const m = sw.userData.energyMat as THREE.ShaderMaterial | undefined;
      if (m) m.uniforms.uTime!.value = s * 2;
      if (k < 0.22) {
        sw.position.lerpVectors(startP, landP, easeIn3(k / 0.22));
        sw.rotation.set(Math.PI, 0, tilt);
      } else {
        sw.position.copy(landP);
        sw.rotation.set(Math.PI, 0, tilt);
        const out = Math.min(1, (1 - k) * 3.5);
        sw.scale.setScalar(1.55 * out);
      }
    }, i * 0.09);

    v3.at(i * 0.09 + 0.3, () => {
      c.shake(5, 140);
      v3.shockRing(landP.clone().add(new THREE.Vector3(0, -0.5, 0)), 0.15, 2.2, col, 0.42, { floor: true, thickness: 0.08 });
    });
  });

  // Crisscrossing 3D Spatial Sword-Laser Cage slicing across all 4 swords!
  v3.at(0.68, () => {
    c.freeze(110); c.shake(13, 380); c.flash(0.24, "#ffd8e4");
    v3.cameraKick(0.36, 0.9, 0.42);
    const pairs: Array<[number, number, string]> = [
      [0, 1, "#ff2e48"], [2, 3, "#18d8ff"], [0, 3, "#b840ff"], [1, 2, "#ffbe28"], [0, 2, "#ff5878"], [1, 3, "#38e0ff"],
    ];
    for (const [ia, ib, col] of pairs) {
      const beam = buildLightning3D(tips[ia]!, tips[ib]!, col, 0.042, 0.14, 8);
      v3.addObj(beam, 0.58, (k) => beam.scale.set(1, 1 - k * 0.45, 1));
    }
    for (let s = 0; s < 4; s++) {
      const { mesh, mat } = buildSlashArc3D(2.45, Math.PI * 0.95, 0.36, swordSpecs[s]![0], swordSpecs[s]![0]);
      mesh.position.copy(midFoot).add(new THREE.Vector3(0, 0.95, 0.3));
      mesh.rotation.set(0.5 + s * 0.55, -1.4, (s - 1.5) * 0.6);
      v3.addObj(mesh, 0.42, (k, t) => { mat.uniforms.uTime!.value = t * 3; mesh.rotation.y = -1.4 + easeOut3(k) * 2.5; mat.uniforms.uOpacity!.value = Math.sin(k * Math.PI) * 0.68; }, s * 0.09);
    }
    v3.burst(midFoot.clone().add(new THREE.Vector3(0, 0.8, 0)), 44, { speed: 7.2, life: 0.85, size: 0.32, color: "#ff7898", colorEnd: "#22d8ff", shape: 2, gravity: -4.5 });
    tgts.forEach((_, i) => v3.at(i * 0.05, () => c.land(i)));
  });

  return 1.75;
};

/** 8. 眾神之王・宙斯 — 3D Golden Olympus Thunderbolt Spear hurled from heaven + chained high-voltage lightning web */
export const olympusSpear3D: Recipe3D = (c) => {
  const { v3, foes, tgts } = c;
  const mid = avgPt(foes);
  const midFoot = v3.toWorld(mid.x, mid.y + 30, 0, 0.3);
  const sky = midFoot.clone().add(new THREE.Vector3(-3.2, 7.2, -0.4));

  // Sculpted 3D Golden Thunderbolt Spear (zig-zag blazing lance)
  const boltSpear = buildLightning3D(new THREE.Vector3(0, 2.4, 0), new THREE.Vector3(0, -2.4, 0), "#ffe048", 0.14, 0.28, 7);
  v3.addObj(boltSpear, 0.52, (k) => {
    boltSpear.position.lerpVectors(sky, midFoot.clone().add(new THREE.Vector3(0, 0.6, 0)), easeIn3(k));
    boltSpear.rotation.set(0, 0, -0.42);
  });

  v3.at(0.5, () => {
    c.freeze(100); c.shake(13, 380); c.flash(0.46, "#fff4b0");
    v3.cameraKick(0.36, 0.95, 0.42);
    // Chained 3D high-voltage lightning web linking every enemy!
    const fWs = foes.map((p) => v3.toWorld(p.x, p.y, 0.25, 0.35));
    for (let i = 0; i < fWs.length; i++) {
      const top = fWs[i]!.clone().add(new THREE.Vector3((Math.random() - 0.5) * 1.2, 7.0, 0));
      const strike = buildLightning3D(top, fWs[i]!, "#ffe448", 0.11, 0.55, 11);
      v3.addObj(strike, 0.48, (k) => strike.scale.set(1 - k * 0.4, 1, 1 - k * 0.4), i * 0.04);
      if (i + 1 < fWs.length) {
        const arc = buildLightning3D(fWs[i]!, fWs[i + 1]!, "#68e0ff", 0.075, 0.4, 8);
        v3.addObj(arc, 0.45, (k) => arc.scale.setScalar(1 - k * 0.3), i * 0.04 + 0.06);
      }
    }
    v3.shockRing(midFoot, 0.2, 5.2, "#ffe448", 0.65, { floor: true, thickness: 0.11 });
    v3.burst(midFoot.clone().add(new THREE.Vector3(0, 0.5, 0)), 45, { speed: 7.8, life: 0.7, size: 0.34, color: "#ffe88a", colorEnd: "#ffb820", shape: 2, gravity: -5.0, floorY: midFoot.y });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.45;
};

/** 9. 雷神索爾 — 3D Mjolnir Warhammer Boomerang Spin through Enemies + Electromagnetic Pulse Sphere */
export const mjolnirStorm3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const fromW = v3.toWorld(from.x, from.y, 0.2, 0.35);
  const mid = avgPt(foes);
  const midW = v3.toWorld(mid.x, mid.y, 0.3, 0.4);

  const mj = new THREE.Group();
  const hMat = createHexShieldMaterial("#68d8ff", "#ffffff");
  const head = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 0.72), hMat);
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 1.35, 8), new THREE.MeshBasicMaterial({ color: "#ffd878", transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }));
  handle.position.y = -0.95;
  mj.add(head, handle);

  v3.addObj(mj, 1.2, (k, s) => {
    hMat.uniforms.uTime!.value = s * 4;
    if (k < 0.4) {
      mj.position.lerpVectors(fromW, midW, easeOut3(k / 0.4));
      mj.position.y += Math.sin((k / 0.4) * Math.PI) * 0.8;
    } else if (k < 0.65) {
      mj.position.copy(midW).add(new THREE.Vector3(Math.cos(s * 24) * 0.4, Math.sin(s * 24) * 0.3, 0));
    } else {
      mj.position.lerpVectors(midW, fromW, easeIn3((k - 0.65) / 0.35));
    }
    mj.rotation.set(s * 18, s * 14, s * 22);
    if (Math.random() < 0.75) {
      v3.emit({ pos: mj.position.clone(), vel: new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 0), life: 0.35, size: 0.34, sizeEnd: 0.05, color: "#d8f8ff", colorEnd: "#38b8ff", shape: 2 });
    }
  });

  v3.at(0.48, () => {
    c.freeze(90); c.shake(12, 340); c.flash(0.38, "#c0f0ff");
    v3.cameraKick(0.32, 0.8, 0.36);
    v3.shieldDome(from, "#62d8ff", 1.35, 0, 52);
    v3.shockRing(midW, 0.2, 4.4, "#58d8ff", 0.58, { thickness: 0.1 });
    v3.shockRing(midW, 0.15, 3.6, "#ffffff", 0.45, { floor: true, thickness: 0.08 });
    v3.burst(midW, 65, { speed: 7.4, life: 0.78, size: 0.38, color: "#ffffff", colorEnd: "#38b8ff", shape: 2, gravity: -4.5 });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.4;
};

/** 10. 奧丁 — 3D Yggdrasil World Tree Glowing Golden Branches + Unerring Spear Gungnir Space Beam */
export const yggdrasilGungnir3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const fromW = v3.toWorld(from.x, from.y + 20, 0, -0.3);
  const mid = avgPt(foes);
  const midW = v3.toWorld(mid.x, mid.y, 0.2, 0.35);

  // Sculpted 3D Golden-Cyan Yggdrasil Branches blossoming behind Odin
  const tree = new THREE.Group();
  const branchMat = new THREE.MeshBasicMaterial({ color: "#88f0ff", transparent: true, opacity: 0.82, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let b = -2; b <= 2; b++) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(b * 0.35, 1.5, -0.2),
      new THREE.Vector3(b * 1.15, 3.1 + (2 - Math.abs(b)) * 0.45, 0.2),
    ]);
    tree.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.08 - Math.abs(b) * 0.01, 6, false), branchMat));
  }
  tree.position.copy(fromW);
  v3.addObj(tree, 1.35, (k) => {
    const g = easeOut3(Math.min(1, k * 3.5));
    const out = Math.min(1, (1 - k) * 3.0);
    tree.scale.set(g, g, g);
    branchMat.opacity = g * out * 0.85;
  });

  // Unerring Spear Gungnir pierces straight across the battlefield with golden helical trail
  v3.at(0.42, () => {
    c.freeze(90); c.shake(11, 320); c.flash(0.36, "#c8f4ff");
    v3.cameraKick(0.3, 0.8, 0.36);
    const dirVec = midW.clone().sub(fromW).normalize();
    const len = 11.5;
    const beamMat = createEnergyMaterial("#48d4ff", "#ffe888", { speed: 7.0, noiseScale: 4.0, intensity: 1.55, radialFade: true });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.14, len, 18, 1, true), beamMat);
    beam.position.copy(fromW).add(new THREE.Vector3(0, 1.0, 0.5)).addScaledVector(dirVec, len * 0.42);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirVec);
    v3.addObj(beam, 0.65, (k, s) => {
      beamMat.uniforms.uTime!.value = s * 3;
      const w = Math.sin(k * Math.PI);
      beam.scale.set(w * 1.35, 1, w * 1.35);
      beamMat.uniforms.uOpacity!.value = w * 1.2;
    });
    v3.shockRing(midW, 0.2, 4.2, "#ffe478", 0.58, { thickness: 0.09 });
    v3.burst(midW, 60, { speed: 6.8, life: 0.85, size: 0.38, color: "#fff4b0", colorEnd: "#48d8ff", shape: 1, gravity: -1.5, swirl: 3.5 });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.5;
};

/** 11. 天照大神 — Colossal 3D Blazing Sun with Rotating Corona Rings rises above battlefield + Purifying Solar Beams */
export const amaterasuSolar3D: Recipe3D = (c) => {
  const { v3, foes, mates, tgts } = c;
  const sunPos = v3.toWorld(c.W * 0.52, c.H * 0.24, 0, -0.4);

  const sun = new THREE.Group();
  const sMat = createOrbMaterial("#ff6810", "#fff498");
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(1.55, 28, 22), sMat);
  const r1 = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.075, 10, 48), new THREE.MeshBasicMaterial({ color: "#ffd84a", transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  const r2 = new THREE.Mesh(new THREE.TorusGeometry(2.55, 0.045, 10, 48), new THREE.MeshBasicMaterial({ color: "#ff7a30", transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }));
  sun.add(sphere, r1, r2);
  sun.position.copy(sunPos);

  v3.addObj(sun, 1.55, (k, s) => {
    sMat.uniforms.uTime!.value = s * 2.2;
    const grow = easeOut3(Math.min(1, k * 3.5));
    const out = Math.min(1, (1 - k) * 3.0);
    sun.scale.setScalar(grow * (0.7 + 0.3 * out));
    r1.rotation.set(s * 1.4, s * 2.2, 0);
    r2.rotation.set(-s * 1.8, 0, s * 2.6);
    sMat.uniforms.uOpacity!.value = grow * out;
  });

  v3.at(0.48, () => {
    c.flash(0.32, "#ffe8a0"); c.shake(7, 260);
    v3.cameraKick(0.2, 0.55, 0.35);
    foes.forEach((p, i) => {
      const fp = v3.toWorld(p.x, p.y + 30, 0, 0.25);
      v3.energyPillar(fp, 0.78, 5.5, "#ff7a18", "#fff6b0", 0.85, { delay: i * 0.04, spin: 4.0, taperTop: 1.4 });
    });
    mates.forEach((m, i) => {
      const mp = v3.toWorld(m.x, m.y + 30, 0, 0.2);
      v3.energyPillar(mp, 0.58, 3.6, "#ffbe48", "#fffbe0", 0.78, { delay: i * 0.04, spin: -2.5 });
    });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.65;
};

/** 12. 須佐之男 — 3D Swirling Ocean-Blue Storm Funnel Tornado + 5-Angle Rapid Tempest Slashes */
export const susanooTempest3D: Recipe3D = (c) => {
  const { v3, foes, tgts } = c;
  const t = tgts[0] ?? avgPt(foes);
  const foot = v3.toWorld(t.x, t.y + 30, 0, 0.25);
  const mid = v3.toWorld(t.x, t.y, 0.2, 0.4);

  // Double counter-rotating 3D funnel vortex
  for (let l = 0; l < 2; l++) {
    const geo = new THREE.CylinderGeometry(2.2 + l * 0.6, 0.35 + l * 0.2, 5.4, 24, 1, true);
    geo.translate(0, 2.7, 0);
    const mat = createEnergyMaterial(l === 0 ? "#0888ff" : "#38f0ff", "#e8ffff", { speed: 6.5, noiseScale: 4.5, intensity: 1.25, radialFade: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(foot);
    v3.addObj(mesh, 1.35, (k, s) => {
      mat.uniforms.uTime!.value = s * 2.5;
      mesh.rotation.y = (l === 0 ? 1 : -1) * s * 8.5;
      const sc = easeOut3(Math.min(1, k * 4)) * Math.min(1, (1 - k) * 3.0);
      mesh.scale.set(sc, 0.4 + 0.6 * sc, sc);
      mat.uniforms.uOpacity!.value = sc;
    });
  }

  for (let s = 0; s < 5; s++) {
    const d = 0.22 + s * 0.12;
    const { mesh, mat } = buildSlashArc3D(1.65 + s * 0.18, Math.PI * 1.05, 0.46, "#18b8ff", "#ffffff");
    mesh.position.copy(mid);
    mesh.rotation.set(0.35 + s * 0.38, -1.5, (s - 2) * 0.55);
    v3.addObj(mesh, 0.34, (k, tm) => {
      mat.uniforms.uTime!.value = tm * 3;
      mesh.rotation.y = -1.5 + easeOut3(k) * 2.5;
      mat.uniforms.uOpacity!.value = Math.sin(k * Math.PI) * 1.2;
    }, d);
    v3.at(d + 0.05, () => {
      c.shake(4 + s, 110);
      v3.burst(mid, 14, { speed: 5.8, life: 0.48, size: 0.32, color: "#e8ffff", colorEnd: "#18a8ff", shape: 2, swirl: 6.0 });
      if (s === 4) {
        c.freeze(90); c.flash(0.32, "#c0f4ff");
        v3.cameraKick(0.28, 0.7, 0.34);
        tgts.forEach((_, i) => c.land(i));
      }
    });
  }

  return 1.5;
};

/** 13. 阿努比斯 — Sculpted 3D Golden Scales of Ma'at Tipping Overhead + Swirling Dark-Gold Sandstorm! */
export const anubisJudgment3D: Recipe3D = (c) => {
  const { v3, foes, tgts } = c;
  const t = tgts[0] ?? avgPt(foes);
  const tW = v3.toWorld(t.x, t.y, 0.2, 0.35);
  const foot = v3.toWorld(t.x, t.y + 30, 0, 0.25);

  const scales = new THREE.Group();
  const gMat = new THREE.MeshBasicMaterial({ color: "#ffd858", transparent: true, opacity: 0.94, blending: THREE.AdditiveBlending, depthWrite: false });
  const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 2.2, 8), gMat);
  const beam = new THREE.Group();
  beam.position.y = 0.85;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.8, 8), gMat);
  bar.rotation.z = Math.PI / 2;
  const panL = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.18, 0.22, 12), gMat); panL.position.set(-1.3, -0.65, 0);
  const panR = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.18, 0.22, 12), gMat); panR.position.set(1.3, -0.65, 0);
  beam.add(bar, panL, panR);
  scales.add(pillar, beam);
  scales.position.copy(tW).add(new THREE.Vector3(0, 2.2, 0.2));

  v3.addObj(scales, 1.4, (k) => {
    const intro = easeOut3(Math.min(1, k * 4));
    const out = Math.min(1, (1 - k) * 3.0);
    scales.scale.setScalar(intro * out);
    // Scales tip dramatically to condemn the sinner!
    beam.rotation.z = -easeIn3(Math.max(0, Math.min(1, (k - 0.18) / 0.4))) * 0.52;
  });

  v3.at(0.62, () => {
    c.freeze(100); c.shake(11, 320); c.flash(0.32, "#ffe090");
    v3.cameraKick(0.3, 0.78, 0.36);
    v3.energyPillar(foot, 1.15, 5.2, "#9a40ff", "#ffd860", 0.95, { spin: -6.5, taperTop: 1.7 });
    v3.shockRing(foot, 0.2, 4.2, "#ffd048", 0.6, { floor: true, thickness: 0.1 });
    v3.burst(tW, 65, { speed: 6.5, life: 0.95, size: 0.4, color: "#ffe888", colorEnd: "#7820ff", shape: 2, gravity: 1.5, swirl: 5.8 });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.6;
};

/** 14. 黑白無常 — Multi-Link 3D Iron Soul-Binding Chains shoot across stage & rip souls! */
export const soulChains3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const fromW = v3.toWorld(from.x, from.y, 0.2, 0.35);
  const t = tgts[0] ?? avgPt(foes);
  const tW = v3.toWorld(t.x, t.y, 0.2, 0.45);

  for (let ch = 0; ch < 2; ch++) {
    const grp = new THREE.Group();
    const col = ch === 0 ? "#c088ff" : "#d8f8ff";
    const linkMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
    const links: THREE.Mesh[] = [];
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 14), linkMat);
      grp.add(m); links.push(m);
    }
    v3.addObj(grp, 1.1, (k, s) => {
      const ext = easeOut3(Math.min(1, k * 2.8));
      const out = Math.min(1, (1 - k) * 3.0);
      linkMat.opacity = out * 0.92;
      links.forEach((m, i) => {
        const u = (i / (links.length - 1)) * ext;
        m.position.lerpVectors(fromW, tW, u);
        m.position.y += Math.sin(u * Math.PI * 2 + ch * Math.PI + s * 10) * 0.35;
        m.rotation.set(i % 2 ? Math.PI / 2 : 0, s * 8, 0);
      });
    }, ch * 0.08);
  }

  v3.at(0.42, () => {
    c.freeze(80); c.shake(8, 260); c.flash(0.26, "#d8c8ff");
    v3.shockRing(tW, 0.15, 2.8, "#b878ff", 0.48, { thickness: 0.085 });
    v3.burst(tW, 44, { speed: 5.5, life: 0.8, size: 0.36, color: "#e8ffff", colorEnd: "#8a38ff", shape: 0, swirl: 4.5 });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.35;
};

/** 15. 雅典娜 — 3D Golden Aegis Shield Dome over Team + Volley of Victory Light Spears */
export const aegisSpears3D: Recipe3D = (c) => {
  const { v3, mates, foes, tgts } = c;
  mates.forEach((m, i) => v3.shieldDome(m, "#ffd858", 1.5, i * 0.05, 52));
  const fWs = foes.map((p) => v3.toWorld(p.x, p.y, 0.2, 0.35));

  for (let i = 0; i < 12; i++) {
    const dst = fWs[i % fWs.length]!.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 0, 0));
    const src = dst.clone().add(new THREE.Vector3(-2.5, 6.2, -0.5));
    const sp = buildSword3D("#ffd84a", "#ffffff", 1.15);
    v3.addObj(sp, 0.55, (k, s) => {
      const m = sp.userData.energyMat as THREE.ShaderMaterial | undefined;
      if (m) m.uniforms.uTime!.value = s * 2;
      sp.position.lerpVectors(src, dst, easeIn3(Math.min(1, k * 2.6)));
      sp.rotation.set(Math.PI, 0, -0.38);
    }, 0.15 + i * 0.04);
  }

  v3.at(0.58, () => {
    c.shake(9, 280); c.flash(0.32, "#fff0a8");
    v3.cameraKick(0.24, 0.6, 0.32);
    for (const p of fWs) v3.shockRing(p, 0.15, 2.4, "#ffe060", 0.45, { floor: true, thickness: 0.08 });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.45;
};

/** 16. 太上老君 — 3D Sculpted Rotating Yin-Yang Taiji Dual Orbs + Samadhi Golden Fire Cascade */
export const taijiCosmos3D: Recipe3D = (c) => {
  const { v3, foes, tgts } = c;
  const mid = avgPt(foes);
  const center = v3.toWorld(mid.x, mid.y, 1.4, 0.3);

  const taiji = new THREE.Group();
  const yang = new THREE.Mesh(new THREE.SphereGeometry(0.65, 18, 14), createOrbMaterial("#ffd048", "#ffffff"));
  const yin = new THREE.Mesh(new THREE.SphereGeometry(0.65, 18, 14), createOrbMaterial("#1040c8", "#78f0ff"));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.08, 10, 48), new THREE.MeshBasicMaterial({ color: "#ffe680", transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
  taiji.add(yang, yin, ring);
  taiji.position.copy(center);

  v3.addObj(taiji, 1.4, (k, s) => {
    const r = 1.15 * easeOut3(Math.min(1, k * 3.5));
    const out = Math.min(1, (1 - k) * 3.0);
    yang.position.set(Math.cos(s * 6) * r, Math.sin(s * 6) * r * 0.5, Math.sin(s * 6) * r * 0.5);
    yin.position.set(-yang.position.x, -yang.position.y, -yang.position.z);
    ring.rotation.set(Math.PI * 0.35, 0, s * 3.5);
    taiji.scale.setScalar(out);
  });

  v3.at(0.62, () => {
    c.freeze(90); c.shake(9, 300); c.flash(0.32, "#e0f6ff");
    foes.forEach((p, i) => {
      const fp = v3.toWorld(p.x, p.y + 30, 0, 0.25);
      v3.energyPillar(fp, 0.8, 4.6, "#38d8ff", "#ffe878", 0.85, { delay: i * 0.04, spin: 5.0 });
    });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.6;
};

/** 17. 九尾妖后・妲己 — 9 Luminous Rose-Violet 3D Fox-Fire Ribbons Spiraling Across the Stage */
export const foxIllusion3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const fromW = v3.toWorld(from.x, from.y, 0.3, 0.35);
  const fWs = foes.map((p) => v3.toWorld(p.x, p.y, 0.2, 0.4));

  for (let i = 0; i < 9; i++) {
    const dst = fWs[i % fWs.length]!;
    const arcY = (i - 4) * 0.42;
    const orb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 10), createOrbMaterial("#ff2898", "#ffd0ff"));
    v3.addObj(orb, 0.58, (k, s) => {
      (orb.material as THREE.ShaderMaterial).uniforms.uTime!.value = s * 4;
      orb.position.lerpVectors(fromW, dst, easeOut3(k));
      orb.position.y += Math.sin(k * Math.PI) * (1.2 + arcY);
      orb.position.z += Math.cos(k * Math.PI * 2 + i) * 0.6;
      if (Math.random() < 0.65) {
        v3.emit({ pos: orb.position.clone(), vel: new THREE.Vector3(-0.6, 0.5, 0), life: 0.5, size: 0.36, sizeEnd: 0.06, color: "#ff88d8", colorEnd: "#9a28ff", shape: 3 });
      }
    }, i * 0.045);
  }

  v3.at(0.68, () => {
    c.shake(7, 240); c.flash(0.28, "#ffc0ec");
    fWs.forEach((p) => {
      v3.shockRing(p, 0.15, 2.5, "#ff48b8", 0.52, { thickness: 0.08 });
      v3.burst(p, 22, { speed: 4.8, life: 0.85, size: 0.38, color: "#ffd8f4", colorEnd: "#b828ff", shape: 3, swirl: 4.5 });
    });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.45;
};

/** 18. 平天大聖・牛魔王 — Twin Colossal 3D Flaming Bull Horns Charge & Earth-Shattering Impact */
export const bullStampede3D: Recipe3D = (c) => {
  const { v3, from, foes, tgts } = c;
  const fromW = v3.toWorld(from.x, from.y, 0.2, 0.35);
  const mid = avgPt(foes);
  const midFoot = v3.toWorld(mid.x, mid.y + 30, 0, 0.3);

  const horns = new THREE.Group();
  const hMat = createEnergyMaterial("#ff3008", "#ffe060", { speed: 5.5, noiseScale: 4.0, intensity: 1.45 });
  for (const sgn of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, sgn * 0.35),
      new THREE.Vector3(0.4, 0.35, sgn * 1.3),
      new THREE.Vector3(1.5, 1.25, sgn * 1.15),
    ]);
    horns.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.24, 8, false), hMat));
  }

  v3.addObj(horns, 0.72, (k, s) => {
    hMat.uniforms.uTime!.value = s * 3;
    horns.position.lerpVectors(fromW, midFoot.clone().add(new THREE.Vector3(0.5, 0.8, 0)), easeIn3(Math.min(1, k * 1.6)));
    const out = Math.min(1, (1 - k) * 3.0);
    horns.scale.setScalar(1.25 * out);
  });

  v3.at(0.46, () => {
    c.freeze(95); c.shake(13, 360); c.flash(0.38, "#ffba60");
    v3.cameraKick(0.36, 0.9, 0.42);
    v3.shieldDome(from, "#ff7828", 1.35, 0, 56);
    v3.shockRing(midFoot, 0.2, 5.0, "#ff4810", 0.65, { floor: true, thickness: 0.12 });
    v3.burst(midFoot.clone().add(new THREE.Vector3(0, 0.3, 0)), 75, { speed: 7.8, life: 0.9, size: 0.42, color: "#fff098", colorEnd: "#ff2800", shape: 2, gravity: -6.5, up: 3.6, floorY: midFoot.y });
    tgts.forEach((_, i) => v3.at(i * 0.04, () => c.land(i)));
  });

  return 1.45;
};

export const SPECTACLE_RECIPES: Record<string, Recipe3D> = {
  s_wukong_a: wukongStaff3D, u_wukong: wukongStaff3D,
  s_guanyu_a: dragonStrike3D, u_guanyu: dragonStrike3D,
  s_nezha_a: nezhaArsenal3D, u_nezha: nezhaArsenal3D,
  s_guanyin_a: buddhaPalm3D, u_guanyin: buddhaPalm3D,
  s_dizang_a: buddhaPalm3D, u_dizang: buddhaPalm3D,
  s_mazu_a: mazuTsunami3D, u_mazu: mazuTsunami3D,
  s_yanluo_a: abyssBlackHole3D, u_yanluo: abyssBlackHole3D,
  s_xingtian_a: abyssBlackHole3D, u_xingtian: abyssBlackHole3D,
  s_tongtian_a: zhuxianCage3D, u_tongtian: zhuxianCage3D,
  s_zeus_a: olympusSpear3D, u_zeus: olympusSpear3D,
  s_thor_a: mjolnirStorm3D, u_thor: mjolnirStorm3D,
  s_odin_a: yggdrasilGungnir3D, u_odin: yggdrasilGungnir3D,
  s_amaterasu_a: amaterasuSolar3D, u_amaterasu: amaterasuSolar3D,
  s_susanoo_a: susanooTempest3D, u_susanoo: susanooTempest3D,
  s_anubis_a: anubisJudgment3D, u_anubis: anubisJudgment3D,
  s_wuchang_a: soulChains3D, u_wuchang: soulChains3D,
  s_athena_a: aegisSpears3D, u_athena: aegisSpears3D,
  s_laojun_a: taijiCosmos3D, u_laojun: taijiCosmos3D,
  s_daji_a: foxIllusion3D, u_daji: foxIllusion3D,
  s_niumowang_a: bullStampede3D, u_niumowang: bullStampede3D,
};
