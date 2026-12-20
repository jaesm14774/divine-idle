extends RefCounted
## Loads the JSON content tables. Tables are copied from src/data/*.json
## (heroes/skills/world/synergy) so the slice runs on the real content;
## balance.json holds the slice constants. No scene types here.

static func load_json(path: String) -> Variant:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		push_error("cannot open " + path)
		return null
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	if parsed == null:
		push_error("invalid JSON in " + path)
	return parsed

static func load_tables(base: String = "res://data") -> Dictionary:
	return {
		"heroes": load_json(base + "/heroes.json"),
		"skills": load_json(base + "/skills.json"),
		"world": load_json(base + "/world.json"),
		"synergy": load_json(base + "/synergy.json"),
		"balance": load_json(base + "/balance.json"),
	}

static func index_by_id(rows: Array) -> Dictionary:
	var out: Dictionary = {}
	for row in rows:
		out[String(row["id"])] = row
	return out
