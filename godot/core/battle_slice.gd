extends RefCounted
## Deterministic 5v5 battle SUBSET for the vertical slice.
##
## This is deliberately NOT a port of src/core/battle.ts (1,293 lines plus
## strategy/boss/formation/lanes/encounters/proto/traits/divine/enemy-moves/
## talents). It implements only: base stats, faction advantage, defence
## reduction, crit rolls from the seeded RNG, attack intervals, one active
## skill coefficient (damage or heal) on cooldown, front-target basic attacks,
## fixed 0.1s ticks. Passives, formation, gear, pets, ults, traits, boss
## phases, DoTs, shields, stuns and wave composition are NOT implemented, so
## its results will differ from the TypeScript battle. Golden vectors record
## the TS result for the same seed/stage so the gap is measured, not hidden.
## Acceptance criterion 1 (battle parity) is therefore NOT claimed by this PR.

const Balance := preload("res://core/balance.gd")
const Rng := preload("res://core/rng.gd")

static func make_ally(hero: Dictionary, level: int, star: int, active_skill: Dictionary) -> Dictionary:
	var base: Dictionary = Balance.base_stat(String(hero["role"]), String(hero["rarity"]), level, star)
	return _unit(String(hero["id"]), String(hero["name"]), String(hero["faction"]), "ally", base, active_skill)

static func make_enemy(enemy: Dictionary, stage: int) -> Dictionary:
	var stats: Dictionary = Balance.enemy_stats(String(enemy["arch"]), stage)
	var base: Dictionary = {"hp": float(stats["hp"]), "atk": float(stats["atk"]), "def": float(stats["def"]), "spd": float(stats["spd"])}
	return _unit(String(enemy["id"]), String(enemy["name"]), String(enemy["faction"]), "enemy", base, {})

static func _unit(id: String, unit_name: String, faction: String, side: String, base: Dictionary, skill: Dictionary) -> Dictionary:
	var coef: float = 0.0
	var heal_coef: float = 0.0
	for e in skill.get("effects", []):
		if String(e.get("type", "")) == "damage" and coef == 0.0:
			coef = float(e.get("coef", 0.0))
		if String(e.get("type", "")) == "heal" and heal_coef == 0.0:
			heal_coef = float(e.get("coef", 0.0))
	return {
		"id": id, "name": unit_name, "faction": faction, "side": side,
		"hp": int(floor(float(base["hp"]))), "max_hp": int(floor(float(base["hp"]))),
		"atk": int(floor(float(base["atk"]))), "def": int(floor(float(base["def"]))),
		"spd": int(floor(float(base["spd"]))),
		"crit": Balance.BASE_CRIT, "crit_dmg": Balance.BASE_CRIT_DMG,
		"skill_coef": coef, "heal_coef": heal_coef,
		"skill_cd": float(skill.get("cd", 0.0)),
		"next_act": 0.0, "cd_until": 0.0, "alive": true,
	}

static func run(allies_in: Array, enemies_in: Array, seed_value: int, limit: float = 60.0) -> Dictionary:
	var rng: RefCounted = Rng.new(seed_value)
	var allies: Array = []
	var enemies: Array = []
	for u in allies_in:
		var c: Dictionary = u.duplicate(true)
		c["next_act"] = Balance.attack_interval(float(c["spd"])) * 0.5
		c["cd_until"] = float(c["skill_cd"]) * 0.6
		allies.append(c)
	for u in enemies_in:
		var c: Dictionary = u.duplicate(true)
		c["next_act"] = Balance.attack_interval(float(c["spd"])) * 0.5
		c["cd_until"] = float(c["skill_cd"]) * 0.6
		enemies.append(c)
	var t: float = 0.0
	var events: int = 0
	var kills: int = 0
	var dmg_dealt: int = 0
	var result: String = "ongoing"
	while result == "ongoing" and t < limit:
		t += 0.1
		for unit in allies + enemies:
			if not bool(unit["alive"]) or t < float(unit["next_act"]):
				continue
			unit["next_act"] = t + Balance.attack_interval(float(unit["spd"]))
			var foes: Array = enemies if String(unit["side"]) == "ally" else allies
			var friends: Array = allies if String(unit["side"]) == "ally" else enemies
			var use_skill: bool = float(unit["skill_cd"]) > 0.0 and t >= float(unit["cd_until"]) and (float(unit["skill_coef"]) > 0.0 or float(unit["heal_coef"]) > 0.0)
			if use_skill:
				unit["cd_until"] = t + float(unit["skill_cd"])
			if use_skill and float(unit["heal_coef"]) > 0.0 and float(unit["skill_coef"]) == 0.0:
				var target: Dictionary = {}
				for f in friends:
					if bool(f["alive"]) and (target.is_empty() or float(f["hp"]) / float(f["max_hp"]) < float(target["hp"]) / float(target["max_hp"])):
						target = f
				if not target.is_empty():
					var amount: int = int(floor(float(unit["atk"]) * float(unit["heal_coef"])))
					target["hp"] = mini(int(target["max_hp"]), int(target["hp"]) + amount)
					events += 1
				continue
			var foe: Dictionary = {}
			for f in foes:
				if bool(f["alive"]):
					foe = f
					break
			if foe.is_empty():
				break
			var coef: float = float(unit["skill_coef"]) if use_skill and float(unit["skill_coef"]) > 0.0 else 1.0
			var crit: bool = rng.next_float() < float(unit["crit"])
			var dmg: int = Balance.calc_damage(float(unit["atk"]), coef, float(foe["def"]), 0.0, Balance.faction_mult(String(unit["faction"]), String(foe["faction"])), crit, float(unit["crit_dmg"]))
			foe["hp"] = int(foe["hp"]) - dmg
			events += 1
			if String(unit["side"]) == "ally":
				dmg_dealt += dmg
			if int(foe["hp"]) <= 0 and bool(foe["alive"]):
				foe["alive"] = false
				foe["hp"] = 0
				events += 1
				if String(foe["side"]) == "enemy":
					kills += 1
		if enemies.all(func(u: Dictionary) -> bool: return not bool(u["alive"])):
			result = "win"
		elif allies.all(func(u: Dictionary) -> bool: return not bool(u["alive"])):
			result = "lose"
	if result == "ongoing":
		result = "lose"
	var hp_left: int = 0
	var hp_max: int = 0
	for u in allies:
		hp_left += maxi(0, int(u["hp"]))
		hp_max += int(u["max_hp"])
	return {"result": result, "t": snappedf(t, 0.1), "kills": kills, "dmg_dealt": dmg_dealt, "events": events, "ally_hp_frac": float(hp_left) / float(maxi(1, hp_max))}
