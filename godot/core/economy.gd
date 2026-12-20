extends RefCounted
## Slice economy: default state + hero level-up, mirroring createState /
## levelUpHero in src/core/game.ts for the fields this slice owns.
## State is a plain Dictionary so it serialises straight to the save file.

const Balance := preload("res://core/balance.gd")

static func default_state(seed_value: int, now_ms: int) -> Dictionary:
	var hero := func() -> Dictionary:
		return {"level": 1, "star": 0, "rank": 0, "shards": 0, "stance": 0, "invested_gold": 0, "invested_dew": 0}
	return {
		"version": 1,
		"saved_at_ms": now_ms,
		"rng_state": seed_value & 0xFFFFFFFF,
		"stage": 1, "cleared": 0, "max_cleared": 0,
		"gold": 100, "dew": 0, "ticket": 10,
		"heroes": {"h_yunjie": hero.call(), "h_puti": hero.call(), "h_yecha": hero.call()},
		"team": ["h_yunjie", "h_puti", "h_yecha", null, null],
		"gear": [], "next_gear_uid": 1,
	}

## Returns {"ok": bool, "levels": int}. Mutates state like the TS original:
## stops at the rank level cap or when gold runs out, whichever comes first.
static func level_up_hero(state: Dictionary, hero_id: String, times: int = 1) -> Dictionary:
	var heroes: Dictionary = state["heroes"]
	if not heroes.has(hero_id):
		return {"ok": false, "levels": 0}
	var h: Dictionary = heroes[hero_id]
	var cap: int = Balance.rank_level_cap(int(h["rank"]))
	var n: int = 0
	for i in times:
		if int(h["level"]) >= cap:
			break
		var cost: int = Balance.level_cost(int(h["level"]))
		if int(state["gold"]) < cost:
			break
		state["gold"] = int(state["gold"]) - cost
		h["level"] = int(h["level"]) + 1
		h["invested_gold"] = int(h.get("invested_gold", 0)) + cost
		n += 1
	return {"ok": n > 0, "levels": n}
