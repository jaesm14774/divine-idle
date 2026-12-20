extends RefCounted
## Slice save model: field clamping / unknown-id dropping for the fields the
## slice owns, mirroring the corresponding rules in src/core/save.ts
## normalize(). The full v11 normalize (200 lines, every mode) is NOT ported;
## golden vectors pin the subset behaviour so drift is visible.

const Balance := preload("res://core/balance.gd")
const Economy := preload("res://core/economy.gd")

static func _num(v: Variant, fallback: float) -> float:
	if typeof(v) == TYPE_INT or typeof(v) == TYPE_FLOAT:
		return float(v) if is_finite(float(v)) else fallback
	if typeof(v) == TYPE_STRING and String(v).strip_edges() != "":
		var x: float = String(v).to_float()
		return x
	return fallback

static func normalize_subset(obj: Dictionary, hero_ids: Dictionary, now_ms: int) -> Dictionary:
	var base: Dictionary = Economy.default_state(int(_num(obj.get("rng_state", obj.get("rngState", 1)), 1.0)), now_ms)
	var out: Dictionary = base.duplicate(true)
	out["gold"] = maxi(0, int(floor(_num(obj.get("gold", base["gold"]), float(base["gold"])))))
	out["dew"] = maxi(0, int(floor(_num(obj.get("dew", 0), 0.0))))
	out["ticket"] = maxi(0, int(floor(_num(obj.get("ticket", 0), 0.0))))
	out["stage"] = maxi(1, int(floor(_num(obj.get("stage", 1), 1.0))))
	out["cleared"] = maxi(0, int(floor(_num(obj.get("cleared", 0), 0.0))))
	out["max_cleared"] = clampi(int(floor(_num(obj.get("max_cleared", obj.get("maxCleared", 0)), 0.0))), 0, 1000000)
	out["saved_at_ms"] = int(_num(obj.get("saved_at_ms", obj.get("savedAt", now_ms)), float(now_ms)))

	var heroes_in: Variant = obj.get("heroes", {})
	# TS normalize shallow-merges object fields over createState defaults, so
	# default heroes survive when the save only lists some of them.
	var heroes: Dictionary = base["heroes"].duplicate(true)
	if typeof(heroes_in) == TYPE_DICTIONARY:
		for id in heroes_in.keys():
			if not hero_ids.has(String(id)):
				continue
			var h: Variant = heroes_in[id]
			if typeof(h) != TYPE_DICTIONARY:
				continue
			var rank: int = clampi(int(floor(_num(h.get("rank", 0), 0.0))), 0, Balance.MAX_RANK)
			heroes[String(id)] = {
				"level": clampi(int(floor(_num(h.get("level", 1), 1.0))), 1, Balance.rank_level_cap(rank)),
				"star": clampi(int(floor(_num(h.get("star", 0), 0.0))), 0, Balance.MAX_STAR),
				"rank": rank,
				"shards": clampi(int(floor(_num(h.get("shards", 0), 0.0))), 0, 1000000000),
				"stance": int(h.get("stance", 0)) if int(h.get("stance", 0)) in [1, 2] else 0,
				"invested_gold": maxi(0, int(floor(_num(h.get("invested_gold", h.get("investedGold", 0)), 0.0)))),
				"invested_dew": maxi(0, int(floor(_num(h.get("invested_dew", h.get("investedDew", 0)), 0.0)))),
			}
			# ensureInvested: a hero saved before invested tracking gets a
			# conservative estimate (80% of nominal level costs, no dew).
			if not h.has("invested_gold") and not h.has("investedGold"):
				var nominal: int = 0
				for lv in range(1, int(heroes[String(id)]["level"])):
					nominal += Balance.level_cost(lv)
				heroes[String(id)]["invested_gold"] = int(floor(float(nominal) * 0.8))
	out["heroes"] = heroes

	var team_in: Variant = obj.get("team", [])
	var team: Array = [null, null, null, null, null]
	if typeof(team_in) == TYPE_ARRAY:
		for i in mini(5, team_in.size()):
			var id: Variant = team_in[i]
			if typeof(id) == TYPE_STRING and hero_ids.has(String(id)) and out["heroes"].has(String(id)) and not team.has(String(id)):
				team[i] = String(id)
	if team.all(func(x: Variant) -> bool: return x == null) and not out["heroes"].is_empty():
		team[0] = String(out["heroes"].keys()[0])
	out["team"] = team
	return out
