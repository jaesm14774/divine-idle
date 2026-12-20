extends RefCounted
## Autoteam search SUBSET for the performance budget check: role factor +
## greedy fill + single-swap rounds over base-stat team power, mirroring the
## shape of bestTeam(sim=false) in src/core/autoteam.ts. The sim-refinement
## half (trial battles per candidate) is benchmarked separately in
## tools/benchmark.gd using battle_slice, because full Battle parity does
## not exist yet. Numbers are therefore a load estimate, not parity.

const Balance := preload("res://core/balance.gd")

static func role_factor(roles: Array) -> float:
	var n: Dictionary = {"guard": 0, "support": 0, "controller": 0, "striker": 0}
	for r in roles:
		if n.has(String(r)):
			n[String(r)] += 1
	var f: float = 1.0
	f *= 0.9 if int(n["guard"]) == 0 else (pow(0.85, float(int(n["guard"]) - 2)) if int(n["guard"]) > 2 else 1.0)
	f *= 1.0 if int(n["support"]) <= 1 else pow(0.85, float(int(n["support"]) - 1))
	f *= 0.92 if int(n["controller"]) == 0 else (0.9 if int(n["controller"]) > 2 else 1.0)
	f *= 0.6 if int(n["striker"]) == 0 else (0.85 if int(n["striker"]) == 1 else 1.0)
	return f

static func hero_power(hero: Dictionary, level: int = 1, star: int = 0) -> float:
	var base: Dictionary = Balance.base_stat(String(hero["role"]), String(hero["rarity"]), level, star)
	return floor(float(base["hp"])) / 10.0 + floor(float(base["atk"])) * 2.0 + floor(float(base["def"])) * 2.0

static func team_score(team: Array) -> float:
	var power: float = 0.0
	var roles: Array = []
	for h in team:
		power += hero_power(h)
		roles.append(String(h["role"]))
	return power * role_factor(roles)

## Greedy quota fill + up to 3 single-swap rounds over a per-role pool,
## same candidate shape as the TS original (top 3 per role, 6 strikers).
static func best_team(heroes: Array) -> Array:
	var by_role: Dictionary = {}
	for role in ["guard", "support", "controller", "striker"]:
		var rows: Array = heroes.filter(func(h: Dictionary) -> bool: return String(h["role"]) == role)
		rows.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return hero_power(a) > hero_power(b))
		by_role[role] = rows
	var pool: Array = []
	for role in ["guard", "support", "controller", "striker"]:
		var take: int = 6 if role == "striker" else 3
		for h in by_role[role].slice(0, take):
			if not pool.has(h):
				pool.append(h)
	var team: Array = []
	for quota in [["guard", 1], ["support", 1], ["controller", 1], ["striker", 2]]:
		for h in by_role[quota[0]].slice(0, int(quota[1])):
			team.append(h)
	var sorted_all: Array = heroes.duplicate()
	sorted_all.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return hero_power(a) > hero_power(b))
	for h in sorted_all:
		if team.size() >= 5:
			break
		if not team.has(h):
			team.append(h)
	team = team.slice(0, 5)
	var best: float = team_score(team)
	for round_i in 3:
		var improved: bool = false
		for i in team.size():
			for cand in pool:
				if team.has(cand):
					continue
				var trial_team: Array = team.duplicate()
				trial_team[i] = cand
				var sc: float = team_score(trial_team)
				if sc > best * 1.001:
					best = sc
					team = trial_team
					improved = true
		if not improved:
			break
	return team
