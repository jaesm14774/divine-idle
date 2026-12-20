extends RefCounted
## Offline / idle settlement mirroring grantIdle + applyOffline in
## src/core/game.ts, including gear rolls, so the RNG stream consumption
## matches the TypeScript core exactly for the slice state shape.
## Talent/perk multipliers are zero in the slice (no talents ported yet);
## idleRatePerHour therefore reduces to its base terms, which the golden
## vectors cover. Porting talents must extend this file and the vectors.

const Balance := preload("res://core/balance.gd")

static func idle_rate_per_hour(stage: int) -> Dictionary:
	var kills_per_hour: float = Balance.KILLS_PER_SEC * 3600.0
	return {
		"gold": int(floor(kills_per_hour * float(Balance.gold_per_kill_base(stage)))),
		"dew": int(floor(Balance.offline_dew_per_hour(stage))),
		"ticket": Balance.OFFLINE_TICKET_PER_HOUR,
		"gear": Balance.OFFLINE_GEAR_PER_HOUR,
	}

static func _roll_gear(state: Dictionary, stage: int, rng: RefCounted, gear_sets: Array, gear_slots: Array) -> Dictionary:
	var max_tier: int = mini(4, int(floor(float(stage) / 35.0)))
	var tiers: Array = []
	var weights: Array = []
	for t in range(maxi(0, max_tier - 2), max_tier + 1):
		tiers.append(t)
		weights.append(pow(0.35, float(max_tier - t)))
	var tier: int = int(tiers[rng.weighted_index(weights)])
	var gear_set: String = String(gear_sets[rng.pick_index(gear_sets.size())])
	var slot: String = String(gear_slots[rng.pick_index(gear_slots.size())])
	var uid: int = int(state["next_gear_uid"])
	state["next_gear_uid"] = uid + 1
	return {"uid": uid, "set": gear_set, "slot": slot, "tier": tier, "level": 0}

static func _add_gear(state: Dictionary, item: Dictionary) -> int:
	var gear: Array = state["gear"]
	gear.append(item)
	var smelted: int = 0
	if gear.size() > Balance.GEAR_CAP:
		# Slice has no equipped gear yet, so every item is a smelt candidate;
		# weakest = lowest tier, then lowest level (TS addGear order).
		var worst_i: int = 0
		for i in gear.size():
			var g: Dictionary = gear[i]
			var w: Dictionary = gear[worst_i]
			if int(g["tier"]) < int(w["tier"]) or (int(g["tier"]) == int(w["tier"]) and int(g["level"]) < int(w["level"])):
				worst_i = i
		var worst: Dictionary = gear[worst_i]
		smelted = int(floor(40.0 * pow(3.0, float(int(worst["tier"])))))
		state["gold"] = int(state["gold"]) + smelted
		gear.remove_at(worst_i)
	return smelted

static func grant_idle(state: Dictionary, hours: float, rng: RefCounted, efficiency: float, gear_sets: Array, gear_slots: Array) -> Dictionary:
	var stage: int = maxi(1, int(state["cleared"]))
	var rate: Dictionary = idle_rate_per_hour(stage)
	var gold: int = int(floor(float(rate["gold"]) * hours * efficiency))
	var dew: int = int(floor(float(rate["dew"]) * hours * efficiency))
	var tf: float = float(rate["ticket"]) * hours * efficiency
	var ticket: int = int(floor(tf)) + (1 if rng.next_float() < tf - floor(tf) else 0)
	var gear_n: int = mini(40, int(floor(float(rate["gear"]) * hours * efficiency)))
	state["gold"] = int(state["gold"]) + gold
	state["dew"] = int(state["dew"]) + dew
	state["ticket"] = int(state["ticket"]) + ticket
	var smelted: int = 0
	for i in gear_n:
		smelted += _add_gear(state, _roll_gear(state, stage, rng, gear_sets, gear_slots))
	return {"seconds": int(floor(hours * 3600.0)), "gold": gold, "dew": dew, "ticket": ticket, "gear": gear_n, "capped": false, "smelted": smelted}

## Returns {} when nothing is owed (clock rewound or away < 60s), like the
## TS original returning null. saved_at_ms never moves backwards.
static func apply_offline(state: Dictionary, now_ms: int, rng: RefCounted, gear_sets: Array, gear_slots: Array) -> Dictionary:
	if now_ms <= int(state["saved_at_ms"]):
		return {}
	var elapsed: float = float(now_ms - int(state["saved_at_ms"])) / 1000.0
	state["saved_at_ms"] = now_ms
	if elapsed < 60.0:
		return {}
	var cap: float = Balance.OFFLINE_BASE_HOURS
	var hours: float = minf(elapsed / 3600.0, cap)
	var r: Dictionary = grant_idle(state, hours, rng, Balance.OFFLINE_EFFICIENCY, gear_sets, gear_slots)
	r["capped"] = elapsed / 3600.0 > cap
	r["away"] = int(floor(elapsed))
	r["cap_hours"] = cap
	r["efficiency"] = Balance.OFFLINE_EFFICIENCY
	return r
