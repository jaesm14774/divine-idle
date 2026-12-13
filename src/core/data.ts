import heroesJson from "../data/heroes.json";
import skillsJson from "../data/skills.json";
import worldJson from "../data/world.json";
import type {
  ChapterDef, EnemyDef, HeroDef, MountDef, PetDef, SkillDef, Slot, TalentDef,
} from "./types";

export const HEROES = heroesJson as HeroDef[];
export const SKILLS = skillsJson as SkillDef[];
export const ENEMIES = worldJson.enemies as EnemyDef[];
export const CHAPTERS = worldJson.chapters as ChapterDef[];
export const PETS = worldJson.pets as PetDef[];
export const MOUNTS = worldJson.mounts as MountDef[];
export const TALENTS = worldJson.talents as TalentDef[];
export const CURRENCIES = worldJson.currencies as { id: string; name: string; art: string }[];
export const GEAR = worldJson.gear as {
  slots: Slot[]; slotNames: Record<Slot, string>;
  sets: { id: string; name: string; items: Record<Slot, string>; art: Record<Slot, string> }[];
};

export const heroById = new Map(HEROES.map((h) => [h.id, h]));
export const skillById = new Map(SKILLS.map((s) => [s.id, s]));
export const enemyById = new Map(ENEMIES.map((e) => [e.id, e]));
export const petById = new Map(PETS.map((p) => [p.id, p]));
export const mountById = new Map(MOUNTS.map((m) => [m.id, m]));
export const talentById = new Map(TALENTS.map((t) => [t.id, t]));
export const setById = new Map(GEAR.sets.map((s) => [s.id, s]));

export const STAGES_PER_CHAPTER = 30;
/** 萬界回潮 (原創): the first stage past the last chapter. From here on each 30-stage lap brings back one chapter's monsters
 *  (in chapter order, the last chapter included) at endless strength; its 30th stage still belongs to the last chapter's finalBoss. */
export const ENDLESS_FROM = CHAPTERS.length * STAGES_PER_CHAPTER + 1;
const LAST = CHAPTERS[CHAPTERS.length - 1] as ChapterDef;
/** which chapter each endless lap brings back, in turn */
export const ENDLESS_ORDER: number[] = CHAPTERS.map((_, i) => i);
const ENDLESS: ChapterDef[] = CHAPTERS.map((c) => ({ ...c, name: `萬界回潮・${c.name}`, finalBoss: LAST.finalBoss ?? LAST.boss }));
/** index into CHAPTERS whose monsters, boss and puzzles a stage uses (past the last chapter: the 萬界回潮 guest) */
export function chapterIndexOf(stage: number): number {
  const raw = Math.floor((Math.max(1, stage) - 1) / STAGES_PER_CHAPTER);
  return raw < CHAPTERS.length ? raw : (ENDLESS_ORDER[(raw - CHAPTERS.length) % ENDLESS_ORDER.length] as number);
}
export const isEndless = (stage: number): boolean => stage >= ENDLESS_FROM;
/** 萬界回潮 toughness at this stage: B.endlessToughAt eased from the lap before (1 when the stage is not endless) */
export function endlessToughOf(stage: number, B: { endlessToughAt(stage: number, chapter: number, prev: number | null): number }): number {
  if (!isEndless(stage)) return 1;
  return B.endlessToughAt(stage, chapterIndexOf(stage), isEndless(stage - STAGES_PER_CHAPTER) ? chapterIndexOf(stage - STAGES_PER_CHAPTER) : null);
}
export function chapterOf(stage: number): ChapterDef {
  const i = chapterIndexOf(stage);
  return (isEndless(stage) ? ENDLESS[i] : CHAPTERS[i]) as ChapterDef;
}
/** the last chapter's monsters: 萬界回潮 slips one of them into each guest lap's third wave */
export const LAST_CHAPTER = LAST;
export const isBossStage = (stage: number) => stage % 10 === 0;
/** the boss of a boss stage: the chapter's finalBoss on its 30th stage (and every 30th stage of the endless last chapter), else its boss */
export function bossOf(stage: number): string {
  const ch = chapterOf(stage);
  const inCh = (stage - 1) % STAGES_PER_CHAPTER + 1;
  return inCh === STAGES_PER_CHAPTER && ch.finalBoss ? ch.finalBoss : ch.boss;
}
