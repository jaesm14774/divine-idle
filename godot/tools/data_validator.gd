extends RefCounted
## Schema + reference validation for the content tables. Returns a list of
## error strings; empty means valid. CI runs this before any test, and the
## test suite feeds it deliberately broken tables to prove it can fail.

const ROLES := ["guard", "striker", "support", "controller"]
const RARITIES := ["R", "SR", "SSR"]
const FACTIONS := ["tian", "you", "xuan", "fan", "yao"]
const ARCHES := ["swarm", "brute", "caster", "boss"]

static func validate(tables: Dictionary) -> Array:
	var errors: Array = []
	var heroes: Variant = tables.get("heroes")
	var skills: Variant = tables.get("skills")
	var world: Variant = tables.get("world")
	var synergy: Variant = tables.get("synergy")
	if typeof(heroes) != TYPE_ARRAY or heroes.is_empty():
		errors.append("heroes: missing or empty")
		return errors
	if typeof(skills) != TYPE_ARRAY or skills.is_empty():
		errors.append("skills: missing or empty")
		return errors
	if typeof(world) != TYPE_DICTIONARY:
		errors.append("world: missing")
		return errors

	var skill_ids: Dictionary = {}
	for s in skills:
		var sid: String = String(s.get("id", ""))
		if sid == "":
			errors.append("skills: row without id")
		elif skill_ids.has(sid):
			errors.append("skills: duplicate id " + sid)
		skill_ids[sid] = s
		var kind: String = String(s.get("kind", ""))
		if not ["active", "passive", "ultimate"].has(kind):
			errors.append("skills: " + sid + " unknown kind " + kind)
		if kind == "active" and float(s.get("cd", -1)) < 0.0:
			errors.append("skills: " + sid + " active cd must be >= 0")
		if kind in ["active", "ultimate"] and typeof(s.get("effects")) != TYPE_ARRAY:
			errors.append("skills: " + sid + " effects must be an array")
		if kind == "passive" and typeof(s.get("mods")) != TYPE_ARRAY:
			errors.append("skills: " + sid + " passive mods must be an array")

	var hero_ids: Dictionary = {}
	for h in heroes:
		var hid: String = String(h.get("id", ""))
		if hid == "":
			errors.append("heroes: row without id")
			continue
		if hero_ids.has(hid):
			errors.append("heroes: duplicate id " + hid)
		hero_ids[hid] = h
		if not ROLES.has(String(h.get("role", ""))):
			errors.append("heroes: " + hid + " unknown role " + String(h.get("role", "")))
		if not RARITIES.has(String(h.get("rarity", ""))):
			errors.append("heroes: " + hid + " unknown rarity " + String(h.get("rarity", "")))
		if not FACTIONS.has(String(h.get("faction", ""))):
			errors.append("heroes: " + hid + " unknown faction " + String(h.get("faction", "")))
		if String(h.get("basic", "")) == "":
			errors.append("heroes: " + hid + " basic attack name missing")
		for key in ["active", "passive", "ultimate"]:
			var ref: String = String(h.get(key, ""))
			if ref != "" and not skill_ids.has(ref):
				errors.append("heroes: " + hid + " " + key + " references missing skill " + ref)

	for s in skills:
		var owner: String = String(s.get("hero", ""))
		if owner != "" and not hero_ids.has(owner):
			errors.append("skills: " + String(s.get("id", "")) + " references missing hero " + owner)

	var enemy_ids: Dictionary = {}
	for e in world.get("enemies", []):
		var eid: String = String(e.get("id", ""))
		if enemy_ids.has(eid):
			errors.append("world.enemies: duplicate id " + eid)
		enemy_ids[eid] = e
		if not ARCHES.has(String(e.get("arch", ""))):
			errors.append("world.enemies: " + eid + " unknown arch " + String(e.get("arch", "")))
		if not FACTIONS.has(String(e.get("faction", ""))):
			errors.append("world.enemies: " + eid + " unknown faction " + String(e.get("faction", "")))

	for c in world.get("chapters", []):
		var cid: String = String(c.get("id", ""))
		for eid in c.get("enemies", []):
			if not enemy_ids.has(String(eid)):
				errors.append("world.chapters: " + cid + " references missing enemy " + String(eid))
		for key in ["boss", "finalBoss"]:
			var ref: String = String(c.get(key, ""))
			if ref != "" and not enemy_ids.has(ref):
				errors.append("world.chapters: " + cid + " " + key + " references missing enemy " + ref)

	var gear: Dictionary = world.get("gear", {})
	if typeof(gear.get("slots")) != TYPE_ARRAY or gear["slots"].is_empty():
		errors.append("world.gear: slots missing")
	if typeof(gear.get("sets")) != TYPE_ARRAY or gear["sets"].is_empty():
		errors.append("world.gear: sets missing")

	if typeof(synergy) == TYPE_DICTIONARY:
		for pair in synergy.get("pairs", []):
			for key in ["a", "b"]:
				var ref: String = String(pair.get(key, ""))
				if ref != "" and not hero_ids.has(ref):
					errors.append("synergy.pairs: references missing hero " + ref)
	return errors
