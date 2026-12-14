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
