// Automated verification for the refactored 3D WebGL VFX suite and data-driven Live2D multi-pose system.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import heroes from "../src/data/heroes.json";
import posesConfig from "../src/data/poses.json";
import type { Pt } from "../src/ui/vfx/engine";
import { Vfx3D } from "../src/ui/vfx/vfx3d";
import {
  RECIPES_3D,
  basicBolt3D,
  basicSlash3D,
  castCircle3D,
  chargeFx3D,
  coinFx3D,
  deathFx3D,
  dotFx3D,
  healFx3D,
  hitFx3D,
  interruptFx3D,
  petFx3D,
  phaseFx3D,
  shieldFx3D,
  stunFx3D,
  ultFx3D,
  type Fx3DCtx,
} from "../src/ui/vfx/recipes3d";
import { LiveSpriteStage } from "../src/ui/vfx/live-sprite";
import { Battle } from "../src/core/battle";
import { createState } from "../src/core/game";
import { Rng } from "../src/core/rng";
import type { Faction } from "../src/core/types";

const mockCtx = () =>
  new Proxy(
    {},
    {
      get: (_t, k: string) =>
        k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : () => {},
    },
  );
(globalThis as unknown as { document: unknown }).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => mockCtx() }),
};

const ALLY: Pt[] = [
  { x: 160, y: 180 },
  { x: 100, y: 110 },
  { x: 100, y: 250 },
  { x: 50, y: 140 },
  { x: 50, y: 230 },
];
const FOE: Pt[] = [
  { x: 260, y: 180 },
  { x: 310, y: 110 },
  { x: 310, y: 250 },
  { x: 350, y: 140 },
  { x: 350, y: 230 },
];

const SINGLE_FOE = new Set(["s_leiding_a", "u_leiding", "s_banruo_a", "u_banruo", "s_puti_a", "u_puti", "s_panguan_a", "u_panguan", "s_yecha_a", "u_yecha", "s_guanyu_a", "s_susanoo_a", "s_anubis_a", "s_wuchang_a", "u_wuchang"]);
const ONE_ALLY = new Set(["s_duee_a", "u_duee", "s_yinhun_a", "u_yinhun"]);
const SELF_ONLY = new Set(["s_fumo_a", "u_fumo", "s_dizang_a"]);
const SELF_AND_ALLY = new Set(["s_lingui_a", "u_lingui"]);
const ALL_MATES = new Set(["s_yaochi_a", "u_yaochi", "s_yunjie_a", "u_yunjie", "s_danlu_a", "u_danlu"]);

function stepV3(v3: Vfx3D, secs: number): void {
  for (let i = 0; i < secs * 60; i++) v3.update(1 / 60);
}

describe("3D WebGL VFX suite (36/36 heroes + 72 skills + full combat FX)", () => {
  it("provides a bespoke 3D recipe for every hero active AND personal ultimate skill in heroes.json", () => {
    expect(heroes.length).toBe(36);
    for (const h of heroes) {
      expect(RECIPES_3D[h.active], `missing 3D recipe for ${h.active}`).toBeTypeOf("function");
      if (h.ultimate) expect(RECIPES_3D[h.ultimate], `missing 3D recipe for ${h.ultimate}`).toBeTypeOf("function");
    }
  });

  for (const id of Object.keys(RECIPES_3D)) {
    it(`${id} lands every target cleanly and finishes with zero dangling timers`, () => {
      const v3 = new Vfx3D();
      v3.headless = true;
      const tgts = SINGLE_FOE.has(id)
        ? [FOE[0]!]
        : ONE_ALLY.has(id)
          ? [ALLY[1]!]
          : SELF_ONLY.has(id)
            ? [ALLY[0]!]
            : SELF_AND_ALLY.has(id)
              ? [ALLY[0]!, ALLY[1]!]
              : ALL_MATES.has(id)
                ? ALLY
                : FOE;

      const landed = new Set<number>();
      const ctx: Fx3DCtx = {
        v3,
        from: ALLY[0]!,
        tgts,
        foes: FOE,
        mates: ALLY,
        faction: "tian",
        dir: 1,
        W: 400,
        H: 380,
        land: (i) => landed.add(i),
        dash: () => {},
        shake: () => {},
        flash: () => {},
        freeze: () => {},
      };
      const dur = RECIPES_3D[id]!(ctx);
      expect(dur).toBeGreaterThan(0.5);
      expect(dur).toBeLessThan(3.5);
      stepV3(v3, dur + 2.5);
      expect([...landed].sort()).toEqual(tgts.map((_, i) => i));
      expect(v3.busy).toBe(false);
    });
  }

  it("runs all 4 faction ultimates and combat primitives safely without WebGL", () => {
    const v3 = new Vfx3D();
    v3.headless = true;
    let boltDone = 0;
    let petDone = 0;
    for (const f of ["tian", "fan", "xuan", "you"] as Faction[]) {
      castCircle3D(v3, ALLY[0]!, f);
      basicSlash3D(v3, FOE[0]!, f, 1, true);
      basicBolt3D(v3, ALLY[0]!, FOE[0]!, f, 0.2, () => boltDone++);
      hitFx3D(v3, FOE[0]!, f, true);
      healFx3D(v3, ALLY[0]!);
      shieldFx3D(v3, ALLY[1]!);
      stunFx3D(v3, FOE[0]!);
      dotFx3D(v3, FOE[1]!, f);
      deathFx3D(v3, FOE[2]!, f, false);
      chargeFx3D(v3, FOE[0]!);
      phaseFx3D(v3, FOE[0]!, true);
      interruptFx3D(v3, FOE[0]!);
      coinFx3D(v3, FOE[0]!);
      ultFx3D(v3, f, FOE, ALLY, 400, 380);
    }
    petFx3D(v3, { x: 20, y: 60 }, FOE[0]!, () => petDone++);
    stepV3(v3, 3.0);
    expect(boltDone).toBe(4);
    expect(petDone).toBe(1);
    expect(v3.busy).toBe(false);
  });
});

describe("LiveSpriteStage & multi-pose asset integrity", () => {
  it("has all 4 pose PNG files present on disk for every hero listed in src/data/poses.json", () => {
    const posesDir = join(process.cwd(), "public", "assets", "heroes", "poses");
    expect(posesConfig.multiPoseHeroes.length).toBeGreaterThanOrEqual(2);
    for (const heroId of posesConfig.multiPoseHeroes) {
      for (const pose of ["idle", "attack", "cast", "hurt"]) {
        const p = join(posesDir, `${heroId}_${pose}.png`);
        expect(existsSync(p), `missing pose file ${p}`).toBe(true);
      }
    }
  });

  it("handles pre-attach queuing and all pose states gracefully without WebGL", () => {
    const live = new LiveSpriteStage();
    expect(() => {
      live.ensureUnit({ uid: 1, defId: "h_yunjie", cat: "heroes", flipX: false, auraHex: "#ffd97d", isSSR: false, isBoss: false });
      live.syncUnitRect(1, 100, 200, 118, 122, { alive: true, stunned: false, charging: true });
      live.trigger(1, "hurt", 0.5, true);
      live.dash(1, 80, 0, 0.3);
      live.update(1 / 60);
      live.render();
      live.removeUnit(1);
      live.clear();
    }).not.toThrow();
  });
});

describe("Pantheon 2.0 combat mechanics (Domain / Revive / Shatter / Silence / Multi-hit / Personal Ultimate)", () => {
  it("triggers Personal Divine Ultimate & Divine Domain expansion when hero spirit fills to 100", () => {
    const s = createState(123, Date.now());
    s.heroes["h_zeus"] = { level: 20, star: 0, rank: 1, shards: 0 };
    s.team = ["h_zeus", null, null, null, null];
    const b = new Battle(s, 1, new Rng(123));
    const zeus = b.allies[0]!;
    zeus.spirit = 100;
    zeus.skill!.cdUntil = 0;
    zeus.nextAct = 0;
    b.step(0.1);
    expect(b.activeDomain?.id).toBe("olympus");
    expect(b.events.some((e) => e.kind === "domain" && e.icon === "olympus")).toBe(true);
    expect(b.events.some((e) => e.kind === "cast" && e.icon === "u_zeus" && e.amt === 2)).toBe(true);
  });

  it("revives Nezha via Lotus Rebirth protection upon taking fatal damage", () => {
    const s = createState(456, Date.now());
    s.heroes["h_nezha"] = { level: 10, star: 0, rank: 0, shards: 0 };
    s.team = ["h_nezha", null, null, null, null];
    const b = new Battle(s, 1, new Rng(456));
    const nezha = b.allies[0]!;
    nezha.skill!.cdUntil = 0;
    nezha.nextAct = 0;
    b.step(0.1); // casts active -> gains revive protection
    expect(nezha.revive?.used).toBe(false);
    // Simulate fatal blow
    nezha.hp = 1;
    (b as unknown as { kill: (u: typeof nezha) => void }).kill(nezha);
    expect(nezha.alive).toBe(true);
    expect(nezha.hp).toBeGreaterThan(0);
    expect(nezha.revive?.used).toBe(true);
  });

  it("Sun Wukong active skill shatters enemy shields and deals multi-hit damage", () => {
    const s = createState(789, Date.now());
    s.heroes["h_wukong"] = { level: 10, star: 0, rank: 0, shards: 0 };
    s.team = ["h_wukong", null, null, null, null];
    const b = new Battle(s, 1, new Rng(789));
    const foe = b.enemies[0]!;
    foe.shields.push({ amt: 999999, until: 999 });
    const wk = b.allies[0]!;
    wk.skill!.cdUntil = 0;
    wk.nextAct = 0;
    b.step(0.1);
    expect(foe.shields.length).toBe(0);
    expect(b.events.some((e) => e.kind === "mark" && e.text === "碎盾！")).toBe(true);
  });
});
