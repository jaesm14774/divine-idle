// 今日行程 — what is still worth doing today, in one short list on the main screen.
// Idle-game players on the forums ask for two things here: a single place that shows what is left (instead of red dots
// on a dozen entrances), and no hidden daily rules. Everything below is read from the same counters the modes use.
// Pure: it works on a copy where a mode's own helper would roll the day forward.
import { tabUnlocked } from "./unlocks";
import { B } from "./balance";
import { oneClickDaily } from "./bulk";
import { quickClaimsLeft, quickUnlocked } from "./game";
import { entriesLeft } from "./modes/dungeon";
import { ticketsLeft } from "./modes/arena";
import { wbAttemptsLeft, wbQuickOpen, wbUnlocked } from "./modes/worldboss";
import { weeklyReady, weeklyUnlocked } from "./modes/weekly";
import { Rng } from "./rng";
import type { GameState } from "./types";

/** the 歷練 sub-panel an item opens (null = handled on the 征戰 screen itself) */
export type AgendaPanel = "tower" | "dungeon" | "arena" | "boss" | "weekly" | null;

export interface AgendaItem {
  key: string;
  label: string;
  /** short count, e.g. "2/3" */
  left: string;
  panel: AgendaPanel;
}

export interface Agenda {
  items: AgendaItem[];
  /** 一鍵日常 has something to collect (sign-in, tasks, chests, patrols, sweeps, goals) */
  collect: boolean;
  /** activity points done today / the top milestone */
  points: number; maxPoints: number;
}

const taskLeft = (s: GameState, id: string): number => {
  const t = B.daily.tasks.find((x) => x.id === id);
  if (!t || s.daily.done.includes(id)) return 0;
  return Math.max(0, t.need - (s.daily.progress[id] ?? 0));
};

export function dailyAgenda(s: GameState, now: number): Agenda {
  const c = structuredClone(s); // the mode helpers roll the day forward on read; never on the real state from here
  const items: AgendaItem[] = [];
  const trial = tabUnlocked(c, "trial"); // the chips open 歷練 pages: list none while that tab is still closed
  if (trial && wbUnlocked(c)) {
    const n = wbAttemptsLeft(c, now);
    if (n > 0) items.push({ key: "boss", label: "世界王", left: `${n} 次`, panel: "boss" });
  }
  const tower = taskLeft(c, "tower");
  if (trial && tower > 0) items.push({ key: "tower", label: "試煉之塔", left: `再 ${tower} 次`, panel: "tower" });
  const dg = taskLeft(c, "dungeon");
  const dgEntries = B.dungeons.reduce((a, d) => a + entriesLeft(c, d.id), 0);
  if (trial && dg > 0 && dgEntries > 0) items.push({ key: "dungeon", label: "副本", left: `再 ${Math.min(dg, dgEntries)} 次`, panel: "dungeon" });
  const ar = Math.min(taskLeft(c, "arena"), ticketsLeft(c));
  if (trial && ar > 0) items.push({ key: "arena", label: "競技場", left: `再 ${ar} 次`, panel: "arena" });
  if (trial && weeklyUnlocked(c)) {
    const ready = weeklyReady(c, now).length; // rolls the week on the copy
    if (ready > 0) items.push({ key: "weekly", label: "周天試煉", left: `可領 ${ready} 階`, panel: "weekly" });
    else if (c.weekly.tries === 0) items.push({ key: "weekly", label: "周天試煉", left: "本週未挑戰", panel: "weekly" });
  }
  if (tabUnlocked(c, "summon") && taskLeft(c, "summon") > 0) items.push({ key: "summon", label: "祈願", left: "1 次", panel: null });
  const collect = oneClickDaily(structuredClone(s), now, new Rng(1), false).ok
    || (quickUnlocked(c) && quickClaimsLeft(c, now) > 0)
    || (wbUnlocked(c) && wbQuickOpen(c) && wbAttemptsLeft(c, now) > 0);
  const points = B.daily.tasks.reduce((p, t) => p + (c.daily.done.includes(t.id) ? t.pts : 0), 0);
  const maxPoints = Math.max(...B.daily.milestones.map((m) => m.pts));
  return { items, collect, points, maxPoints };
}
