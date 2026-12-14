// 站位 (Dec 14): where a god stands decides who a monster can reach. A monster that fights in melee hits the god nearest to its own
// lane among those it can reach; a god is out of reach while a living ally stands in front of it in the same lane. So the
// front row shields its own lane, a lane whose front falls opens up its back row, and a 鋒矢陣 arrowhead draws every melee
// monster onto itself. Casters still pick the weakest back-row god; a taunt still pulls everything. Switch off with `on: false`.
export const LANES = {
  on: true,
  /** two units share a lane when their lane positions differ by at most this */
  reach: 0.6,
  /** share of a brute's basic attack that also hits the god right behind its target */
  pierce: 0.6,
};

// 敵陣 (Dec 14): a stage's monsters do not always spread evenly over the three lanes. The front line of a non-boss campaign
// stage takes one of these stances, fixed per stage and shown before the fight, so where your wall and your soft gods stand
// becomes a real choice: a massed lane needs a guard in front of it, and the gods in an empty lane are left alone.
export type Stance = "spread" | "top" | "bottom" | "center" | "flanks";
export interface StanceDef { id: Stance; name: string; desc: string; tip: string; lanes: (k: number, i: number) => number }
const even = (lo: number, hi: number) => (k: number, i: number): number => (k <= 1 ? (lo + hi) / 2 : lo + ((hi - lo) * i) / (k - 1));
export const STANCES: Record<Stance, StanceDef> = {
  spread: { id: "spread", name: "三路齊進", desc: "近戰妖物平均分在上、中、下三路。", tip: "每一路前面都要有人擋。", lanes: even(0, 2) },
  top: { id: "top", name: "猛攻上路", desc: "近戰妖物全擠在上路。", tip: "上路前排放守護；下路的神幾乎不會被近戰怪碰到。", lanes: even(0, 0.5) },
  bottom: { id: "bottom", name: "猛攻下路", desc: "近戰妖物全擠在下路。", tip: "下路前排放守護；上路的神幾乎不會被近戰怪碰到。", lanes: even(1.5, 2) },
  center: { id: "center", name: "中路突破", desc: "近戰妖物從中路直衝。", tip: "中路前排放守護；鋒矢陣的箭頭會吃下全部近戰怪。", lanes: even(0.8, 1.2) },
  flanks: { id: "flanks", name: "兩翼包抄", desc: "近戰妖物從上、下兩路包夾，中路空著。", tip: "上下兩路前面都要有人擋；中路是最安全的位置。", lanes: (k, i) => (k <= 1 ? 0 : i % 2 === 0 ? 0 : 2) },
};
const ROTATION: Stance[] = ["spread", "top", "center", "bottom", "flanks", "spread", "bottom", "flanks", "top", "center"];
/** the stance of a campaign stage: the opening stages and boss stages keep the even spread */
export function stanceOf(stage: number): StanceDef {
  if (!LANES.on || stage <= 10 || stage % 10 === 0) return STANCES.spread;
  return STANCES[ROTATION[(stage + 3 * Math.floor(stage / 30)) % ROTATION.length] as Stance];
}
