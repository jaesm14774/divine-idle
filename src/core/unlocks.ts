import type { GameState } from "./types";

/** 漸進解鎖: the five main tabs open one by one, by the highest stage ever cleared (survives 輪迴),
 *  so a new player starts with two tabs instead of five pillars and a dozen sub-pages. */
export type MainTab = "battle" | "roster" | "summon" | "trial" | "archive";

export interface TabUnlock { stage: number; name: string; why: string }

export const TAB_UNLOCK: Record<MainTab, TabUnlock> = {
  battle: { stage: 0, name: "征戰", why: "推關、掛機與今日行程" },
  roster: { stage: 0, name: "仙班", why: "養成神明、佈陣與法器" },
  // the starting 10 天命符 are the first goal, so 祈願 opens right after the first win
  summon: { stage: 1, name: "祈願", why: "用天命符召來新神明，也能逛靈石坊與仙玉閣" },
  trial: { stage: 5, name: "歷練", why: "試煉之塔、資源本、競技場等挑戰，每天多拿資源" },
  archive: { stage: 10, name: "典藏", why: "圖鑑目標可領獎，之後也在這裡輪迴" },
};

/** sub-pages that wait for the player too (seventh playtest: every pill was open by minute 2, ten things to read at once).
 *  A hidden page still opens when something points straight at it, so an old link or hint never lands on nothing. */
export const SUB_UNLOCK: Record<string, number> = {
  gear: 3, rift: 15,
};
export const subUnlocked = (s: GameState, id: string): boolean => s.maxCleared >= (SUB_UNLOCK[id] ?? 0);

/** tabs in the order they open */
export const UNLOCK_ORDER: MainTab[] = (Object.keys(TAB_UNLOCK) as MainTab[]).sort((a, b) => TAB_UNLOCK[a].stage - TAB_UNLOCK[b].stage);

export const tabUnlocked = (s: GameState, tab: MainTab): boolean => s.maxCleared >= TAB_UNLOCK[tab].stage;

/** the next tab still closed, or null once everything is open */
export function nextUnlock(s: GameState): ({ tab: MainTab } & TabUnlock) | null {
  for (const tab of UNLOCK_ORDER) if (!tabUnlocked(s, tab)) return { tab, ...TAB_UNLOCK[tab] };
  return null;
}

/** one line for a closed tab: when it opens and what it holds */
export const lockReason = (tab: MainTab): string => `通關第 ${TAB_UNLOCK[tab].stage} 關後開放「${TAB_UNLOCK[tab].name}」：${TAB_UNLOCK[tab].why}`;
