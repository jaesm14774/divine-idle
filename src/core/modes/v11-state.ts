// 三界爭鋒 / 巔峰論劍 / 奇遇抉擇 — save-state shapes, defaults and save hygiene (save v11).
// Kept apart from the mode logic (war.ts / peak.ts / adventure.ts) because game.ts imports the defaults from here,
// and the mode logic needs game.ts (createState for synthetic rivals). This file must NOT import ../game.
// Each section is owned by its mode; the logic modules extend these shapes and their normalizers.

// ---------------------------------------------------------------- 三界爭鋒 (war map) — filled in by modes/war.ts
export interface WarState {
  /** season number (3-day seasons); 0 = not started yet */
  season: number;
  /** up to three 戰隊 (squads); each a list of up to five hero ids; a hero is in at most one squad. Shared with 巔峰論劍. */
  squads: (string | null)[][];
  /** everything else of the war map; shape owned by modes/war.ts (validated by normalizeWarBody there) */
  body: Record<string, unknown> | null;
}
export const defaultWar = (): WarState => ({ season: 0, squads: [[], [], []], body: null });

// ---------------------------------------------------------------- 巔峰論劍 — filled in by modes/peak.ts
export interface PeakState {
  day: number; used: number; rating: number; best: number; wins: number; losses: number; scouted: number; refresh: number;
  /** the best-of-three in progress (kept in the save, a reload never rerolls it); shape owned by modes/peak.ts */
  run: Record<string, unknown> | null;
}
export const defaultPeak = (day: number): PeakState => ({ day, used: 0, rating: 1000, best: 1000, wins: 0, losses: 0, scouted: 0, refresh: 0, run: null });

// ---------------------------------------------------------------- 奇遇抉擇 — filled in by modes/adventure.ts
export interface AdventureState {
  /** the event card waiting for a choice (id), or null */
  pending: string | null;
  /** cleared-stage count at which the next card appears; and the wall-clock fallback (ms) */
  nextStage: number; nextAt: number;
  /** story flags set by earlier choices (unlock follow-up events) */
  flags: string[];
  /** event ids already seen (one-shot events do not repeat) */
  seen: string[];
  /** a short campaign buff: stat bonuses that last until `until` stages have been cleared */
  buff: { atk: number; hp: number; gold: number; until: number; name: string } | null;
  /** how many choices made (for the codex / stats) */
  made: number;
}
export const defaultAdventure = (): AdventureState => ({ pending: null, nextStage: 3, nextAt: 0, flags: [], seen: [], buff: null, made: 0 });

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const num = (x: unknown, lo: number, hi: number, def: number) => { const v = typeof x === "number" && Number.isFinite(x) ? x : def; return Math.min(hi, Math.max(lo, v)); };
const int = (x: unknown, lo: number, hi: number, def: number) => Math.floor(num(x, lo, hi, def));

/** squads only: ids must be owned heroes, unique across squads, five at most per squad */
export function normalizeSquads(raw: unknown, owned: Record<string, unknown>): (string | null)[][] {
  const seen = new Set<string>();
  const out: (string | null)[][] = [[], [], []];
  if (!Array.isArray(raw)) return out;
  for (let k = 0; k < 3; k++) {
    const sq = raw[k];
    if (!Array.isArray(sq)) continue;
    out[k] = sq.slice(0, 5).map((id) => (typeof id === "string" && Object.prototype.hasOwnProperty.call(owned, id) && !seen.has(id) ? (seen.add(id), id) : null));
  }
  return out;
}
export function normalizeWarShell(raw: unknown, owned: Record<string, unknown>): WarState {
  const d = defaultWar();
  if (!isObj(raw)) return d;
  d.season = int(raw.season, 0, 1e7, 0);
  d.squads = normalizeSquads(raw.squads, owned);
  d.body = isObj(raw.body) ? raw.body : null;
  return d;
}
export function normalizePeakShell(raw: unknown, today: number): PeakState {
  const d = defaultPeak(today);
  if (!isObj(raw)) return d;
  d.day = int(raw.day, 0, today, today);
  d.used = int(raw.used, 0, 50, 0); d.rating = int(raw.rating, 0, 99999, 1000); d.best = Math.max(d.rating, int(raw.best, 0, 99999, 1000));
  d.wins = int(raw.wins, 0, 1e7, 0); d.losses = int(raw.losses, 0, 1e7, 0); d.scouted = int(raw.scouted, 0, 50, 0); d.refresh = int(raw.refresh, 0, 50, 0);
  d.run = isObj(raw.run) ? raw.run : null;
  return d;
}
export function normalizeAdventureShell(raw: unknown): AdventureState {
  const d = defaultAdventure();
  if (!isObj(raw)) return d;
  d.pending = typeof raw.pending === "string" ? raw.pending.slice(0, 40) : null;
  d.nextStage = int(raw.nextStage, 0, 1e7, 3); d.nextAt = num(raw.nextAt, 0, 1e15, 0);
  const strs = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string").map((v) => v.slice(0, 40)))].slice(0, 200) : []);
  d.flags = strs(raw.flags); d.seen = strs(raw.seen);
  const b = raw.buff;
  d.buff = isObj(b) ? { atk: num(b.atk, 0, 1, 0), hp: num(b.hp, 0, 1, 0), gold: num(b.gold, 0, 2, 0), until: int(b.until, 0, 1e7, 0), name: typeof b.name === "string" ? b.name.slice(0, 30) : "" } : null;
  d.made = int(raw.made, 0, 1e7, 0);
  return d;
}
