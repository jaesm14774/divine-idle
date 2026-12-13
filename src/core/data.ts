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
export function chapterOf(stage: number): ChapterDef {
  const i = Math.min(CHAPTERS.length - 1, Math.floor((stage - 1) / STAGES_PER_CHAPTER));
  return CHAPTERS[i] as ChapterDef;
}
export const isBossStage = (stage: number) => stage % 10 === 0;
/** the boss of a boss stage: the chapter's finalBoss on its 30th stage (and every 30th stage of the endless last chapter), else its boss */
export function bossOf(stage: number): string {
  const ch = chapterOf(stage);
  const inCh = (stage - 1) % STAGES_PER_CHAPTER + 1;
  return inCh === STAGES_PER_CHAPTER && ch.finalBoss ? ch.finalBoss : ch.boss;
}
