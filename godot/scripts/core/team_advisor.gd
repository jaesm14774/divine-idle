class_name TeamAdvisor
extends RefCounted
## "推薦陣容": builds a handful of sensible teams from the gods the player owns (synergy pairs, role
## coverage, raw power), plays each a few times against the stage the player is stuck on, and returns the
## one that wins most (then fastest). It uses the real BattleEngine, so it sees everything the player would:
## pairs, faction bonuses, formation rows, enemy traits.

const MAX_CANDIDATES: int = 12
const SEEDS: int = 3
const ROLE_ORDER: Dictionary = {"guard": 0, "striker": 1, "controller": 2, "support": 3}


## {team, wr, secs, current_wr, current_secs, tried}
static func suggest(state: Dictionary, stage: int, gd: Node, seeds: int = SEEDS) -> Dictionary:
	var owned: Array = (state.get("heroes", {}) as Dictionary).keys()
	var current: Array = (state.get("team", []) as Array).filter(func(h): return h != null and not str(h).is_empty())
	var cands: Array = candidates(state, gd)
	var best: Dictionary = {}
	var cur: Dictionary = {}
	for team in cands:
		var r: Dictionary = evaluate(state, team, stage, seeds)
		r["team"] = team
		if _same(team, current):
			cur = r
		if best.is_empty() or float(r["wr"]) > float(best["wr"]) or (is_equal_approx(float(r["wr"]), float(best["wr"])) and float(r["secs"]) < float(best["secs"])):
			best = r
	if cur.is_empty():
		cur = evaluate(state, current, stage, seeds)
	return {"team": best.get("team", current), "wr": float(best.get("wr", 0.0)), "secs": float(best.get("secs", 0.0)),
		"current_wr": float(cur["wr"]), "current_secs": float(cur["secs"]), "tried": cands.size(), "owned": owned.size()}


## Win rate and average seconds to win over `seeds` fixed seeds (fixed so two teams face the same fights).
static func evaluate(state: Dictionary, team: Array, stage: int, seeds: int = SEEDS) -> Dictionary:
	var st: Dictionary = state.duplicate(true)
	var t: Array = team.duplicate()
	while t.size() < 5:
		t.append(null)
	st["team"] = t
	var wins: int = 0
	var secs: float = 0.0
	for s in range(seeds):
		var b := BattleEngine.new(st, stage, DeterministicRng.new(424242 + stage * 97 + s * 7919))
		var guard: int = 0
		while not b.done and guard < 3000:
			guard += 1
			b.step(BattleEngine.STEP_S)
		if b.won:
			wins += 1
			secs += b.elapsed
	return {"wr": float(wins) / float(seeds), "secs": secs / float(wins) if wins > 0 else 999.0}


## Up to MAX_CANDIDATES distinct 5-god teams worth trying.
static func candidates(state: Dictionary, gd: Node) -> Array:
	var owned: Array = (state.get("heroes", {}) as Dictionary).keys()
	if owned.size() <= 5:
		return [_ordered(owned, gd)]
	var power: Dictionary = {}
	for hid in owned:
		var solo: Dictionary = state.duplicate(true)
		solo["team"] = [hid]
		power[hid] = Formulas.team_power(solo)
	var by_power: Array = owned.duplicate()
	by_power.sort_custom(func(a, b): return int(power[a]) > int(power[b]))
	var out: Array = []
	var add := func(seed_members: Array) -> void:
		var team: Array = _fill(seed_members, by_power, gd)
		for t in out:
			if _same(t, team):
				return
		if out.size() < MAX_CANDIDATES:
			out.append(team)
	var current: Array = (state.get("team", []) as Array).filter(func(h): return h != null and not str(h).is_empty())
	add.call(current)
	add.call([])
	# Every synergy pair the player can field, strongest pairs first
	var pairs: Array = []
	for p in gd.synergy.get("pairs", []):
		var hs: Array = p.get("heroes", [])
		if hs.size() == 2 and owned.has(hs[0]) and owned.has(hs[1]):
			pairs.append(hs)
	pairs.sort_custom(func(a, b): return int(power[a[0]]) + int(power[a[1]]) > int(power[b[0]]) + int(power[b[1]]))
	for i in range(pairs.size()):
		add.call(pairs[i])
		for j in range(i + 1, pairs.size()):
			var both: Array = pairs[i] + pairs[j]
			var uniq: Array = []
			for h in both:
				if not uniq.has(h):
					uniq.append(h)
			if uniq.size() <= 4:
				add.call(uniq)
	# Faction stacks (3-4 of one pantheon unlock bigger resonance)
	var by_faction: Dictionary = {}
	for hid in by_power:
		var f: String = str(gd.hero_by_id.get(hid, {}).get("faction", ""))
		(by_faction.get_or_add(f, []) as Array).append(hid)
	for f in by_faction.keys():
		if (by_faction[f] as Array).size() >= 3:
			add.call((by_faction[f] as Array).slice(0, 4))
	return out


## Completes a team to 5 by power, making sure it has a guard and a support when the player owns one,
## then orders it guards first and supports last (free formation puts the first gods in the front row).
static func _fill(seed_members: Array, by_power: Array, gd: Node) -> Array:
	var team: Array = seed_members.duplicate()
	for role in ["guard", "support"]:
		if team.size() >= 5 or team.any(func(h): return _role(h, gd) == role):
			continue
		for hid in by_power:
			if not team.has(hid) and _role(hid, gd) == role:
				team.append(hid)
				break
	for hid in by_power:
		if team.size() >= 5:
			break
		if not team.has(hid):
			team.append(hid)
	return _ordered(team.slice(0, 5), gd)


static func _ordered(team: Array, gd: Node) -> Array:
	var t: Array = team.duplicate()
	t.sort_custom(func(a, b): return int(ROLE_ORDER.get(_role(a, gd), 1)) < int(ROLE_ORDER.get(_role(b, gd), 1)))
	return t


static func _role(hid, gd: Node) -> String:
	return str(gd.hero_by_id.get(str(hid), {}).get("role", "striker"))


static func _same(a: Array, b: Array) -> bool:
	if a.size() != b.size():
		return false
	for h in a:
		if not b.has(h):
			return false
	return true
