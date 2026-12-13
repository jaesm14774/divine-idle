import { Battle } from "../src/core/battle";
import type { Challenge } from "../src/core/modes/common";
import type { Session } from "../src/core/session";
export function fight(se: Session, ch: Challenge) {
  const b = new Battle(se.state, 1, se.rng, ch.setup);
  return ch.onEnd(b.runToEnd() === "win");
}
