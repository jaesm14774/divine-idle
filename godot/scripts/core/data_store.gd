extends Node
## Canonical read-only content & balance database loaded from res://data/*.json.
## godot/data/*.json is the single source of truth: edit it directly (the TypeScript core was retired in v1.3).

const STAGES_PER_CHAPTER: int = 30

var heroes: Array = []
var skills: Array = []
var enemies: Array = []
var chapters: Array = []
var pets: Array = []
var mounts: Array = []
var talents: Array = []
var currencies: Array = []
var gear_def: Dictionary = {}
var synergy: Dictionary = {}
var poses: Variant = {}
var balance: Dictionary = {}
var traits_data: Dictionary = {}
var formations_data: Dictionary = {}
var stances_data: Dictionary = {}
var divine_data: Dictionary = {}
var enemy_moves_data: Dictionary = {}
var boss_kits_data: Dictionary = {}
var encounters_data: Dictionary = {}
var hero_by_id: Dictionary = {}
var skill_by_id: Dictionary = {}
var enemy_by_id: Dictionary = {}
var pet_by_id: Dictionary = {}
var mount_by_id: Dictionary = {}
var talent_by_id: Dictionary = {}
var set_by_id: Dictionary = {}
var formation_by_id: Dictionary = {}
var endless_from: int = 241

var _loaded: bool = false


func _ready() -> void:
	ensure_loaded()


func ensure_loaded() -> void:
	if _loaded:
		return
	heroes = _read_json("res://data/heroes.json", [])
	skills = _read_json("res://data/skills.json", [])
	var world: Dictionary = _read_json("res://data/world.json", {})
	enemies = world.get("enemies", [])
	chapters = world.get("chapters", [])
	pets = world.get("pets", [])
	mounts = world.get("mounts", [])
	talents = world.get("talents", [])
	currencies = world.get("currencies", [])
	gear_def = world.get("gear", {})
	synergy = _read_json("res://data/synergy.json", {})
	poses = _read_json("res://data/poses.json", {})
	balance = _read_json("res://data/balance.json", {})
	traits_data = _read_json("res://data/traits.json", {})
	formations_data = _read_json("res://data/formations.json", {})
	stances_data = _read_json("res://data/stances.json", {})
	divine_data = _read_json("res://data/divine.json", {})
	enemy_moves_data = _read_json("res://data/enemy_moves.json", {})
	boss_kits_data = _read_json("res://data/boss_kits.json", {})
	encounters_data = _read_json("res://data/encounters.json", {})
	hero_by_id.clear()
	for h in heroes:
		hero_by_id[h["id"]] = h
	skill_by_id.clear()
	for s in skills:
		skill_by_id[s["id"]] = s
	enemy_by_id.clear()
	for e in enemies:
		enemy_by_id[e["id"]] = e
	pet_by_id.clear()
	for p in pets:
		pet_by_id[p["id"]] = p
	mount_by_id.clear()
	for m in mounts:
		mount_by_id[m["id"]] = m
	talent_by_id.clear()
	for t in talents:
		talent_by_id[t["id"]] = t
	set_by_id.clear()
	for st in gear_def.get("sets", []):
		set_by_id[st["id"]] = st
	formation_by_id.clear()
	for f in formations_data.get("formations", []):
		formation_by_id[f["id"]] = f

	endless_from = chapters.size() * STAGES_PER_CHAPTER + 1
	_loaded = true


func _read_json(path: String, fallback):
	if not FileAccess.file_exists(path):
		push_error("[GameData] Missing data file: %s" % path)
		return fallback
	var text: String = FileAccess.get_file_as_string(path)
	var parsed = JSON.parse_string(text)
	if parsed == null:
		push_error("[GameData] Invalid JSON in %s" % path)
		return fallback
	return parsed


func chapter_index_of(stage: int) -> int:
	if chapters.is_empty():
		return 0
	var raw: int = int(floor(float(maxi(1, stage) - 1) / float(STAGES_PER_CHAPTER)))
	if raw < chapters.size():
		return raw
	return (raw - chapters.size()) % chapters.size()


func is_endless(stage: int) -> bool:
	return stage >= endless_from


func chapter_of(stage: int) -> Dictionary:
	var idx: int = chapter_index_of(stage)
	var ch: Dictionary = chapters[idx].duplicate(true)
	if is_endless(stage):
		var last_ch: Dictionary = chapters[chapters.size() - 1]
		ch["name"] = "萬界回潮・" + str(ch["name"])
		ch["finalBoss"] = last_ch.get("finalBoss", last_ch.get("boss", ""))
	return ch


func is_boss_stage(stage: int) -> bool:
	return stage % 10 == 0


## Monster ids of one wave (0-based) from the hand-built stage puzzles (godot/data/encounters.json). Deterministic.
func wave_of(stage: int, wave: int) -> Array:
	var s: int = maxi(1, stage)
	var tmax: int = int(encounters_data.get("tableMax", 0))
	var ef: int = int(encounters_data.get("endlessFrom", endless_from))
	if tmax > 0 and s > tmax:
		s = ef + (s - ef) % (tmax - ef + 1)
	var waves: Dictionary = encounters_data.get("waves", {})
	var per_stage = waves.get(str(s), null)
	if per_stage == null:
		return []
	return (per_stage[clampi(wave, 0, per_stage.size() - 1)] as Array).duplicate()


## Ordinary monster move (cd / windup / effects) or {} when this monster has none.
func enemy_move_of(enemy_id: String) -> Dictionary:
	return enemy_moves_data.get("moves", {}).get(enemy_id, {})


## Boss signature kit: {title, skill:{id,name,desc,cd,effects}}
func boss_kit_of(boss_id: String) -> Dictionary:
	return boss_kits_data.get("kits", {}).get(boss_id, boss_kits_data.get("defaultKit", {}))


func boss_of(stage: int) -> String:
	var ch: Dictionary = chapter_of(stage)
	var in_ch: int = ((maxi(1, stage) - 1) % STAGES_PER_CHAPTER) + 1
	if in_ch == STAGES_PER_CHAPTER and ch.has("finalBoss") and not str(ch["finalBoss"]).is_empty():
		return str(ch["finalBoss"])
	# Stages 10 and 20 of a chapter meet a 妖王 (a grown chapter monster with its own kit); the chapter boss
	# waits at 30, so the same boss is no longer fought three times in a row.
	var mids: Array = ch.get("midBosses", [])
	var slot: int = in_ch / 10 - 1
	if in_ch % 10 == 0 and slot >= 0 and slot < mids.size() and in_ch < STAGES_PER_CHAPTER:
		return str(mids[slot])
	return str(ch.get("boss", ""))


## Per-stage pacing tune from encounters.json (tests/stage_calibrate.gd measures it): evens out stages whose
## hand-built waves made them far harder or easier than their neighbours. Campaign stages only.
func stage_tune_of(stage: int) -> float:
	return float((encounters_data.get("tune", {}) as Dictionary).get(str(stage), 1.0)) * pace_of(stage)


## Overall pacing shape (balance.json "paceCurve", [stage, multiplier] points, linear between them):
## harder early chapters so the first hour has real fights, gentler mid-game so idle progress keeps moving.
func pace_of(stage: int) -> float:
	var pts: Array = balance.get("paceCurve", [])
	if pts.is_empty():
		return 1.0
	if stage <= int(pts[0][0]):
		return float(pts[0][1])
	for i in range(1, pts.size()):
		var a: Array = pts[i - 1]
		var b: Array = pts[i]
		if stage <= int(b[0]):
			var t: float = float(stage - int(a[0])) / maxf(1.0, float(int(b[0]) - int(a[0])))
			return lerpf(float(a[1]), float(b[1]), t)
	return float(pts[pts.size() - 1][1])


func endless_tough_of(stage: int) -> float:
	if not is_endless(stage):
		return 1.0
	var arr: Array = balance.get("endlessToughByChapter", [1.12, 1.24, 1.26, 1.24, 1.27, 1.32, 1.33, 1.0])
	var ch_idx: int = chapter_index_of(stage)
	var cur: float = float(arr[ch_idx]) if ch_idx < arr.size() else 1.0
	var pos: int = (maxi(1, stage) - 1) % STAGES_PER_CHAPTER
	var ramp: int = int(balance.get("endlessRamp", 6))
	if pos >= ramp:
		return cur
	var prev_val: float = 1.0
	if is_endless(stage - STAGES_PER_CHAPTER):
		var prev_idx: int = chapter_index_of(stage - STAGES_PER_CHAPTER)
		prev_val = float(arr[prev_idx]) if prev_idx < arr.size() else 1.0
	return prev_val + (cur - prev_val) * float(pos + 1) / float(ramp)


func trait_of(enemy_id: String) -> Dictionary:
	var trait_map: Dictionary = traits_data.get("traitOf", {})
	var tid: String = str(trait_map.get(enemy_id, ""))
	if tid.is_empty():
		return {}
	return traits_data.get("traits", {}).get(tid, {})


func affix_of(stage: int) -> Dictionary:
	if stage < 5:
		return {}
	var idx: int = stage % 6
	if idx == 0:
		return {}
	var affixes: Array = synergy.get("affixes", [])
	if idx - 1 < affixes.size():
		return affixes[idx - 1]
	return {}


func formation_of(fid: String) -> Dictionary:
	if formation_by_id.has(fid):
		return formation_by_id[fid]
	var list: Array = formations_data.get("formations", [])
	return list[0] if not list.is_empty() else {"id": "free", "name": "自由陣", "pos": null, "eye": -1}


func hero_build_of(hero_id: String) -> Dictionary:
	return stances_data.get("heroBuilds", {}).get(hero_id, {})


func active_stance_effect(hero_id: String, stance_idx: int) -> String:
	if stance_idx != 1 and stance_idx != 2:
		return ""
	var meta: Dictionary = hero_build_of(hero_id)
	var stances: Array = meta.get("stances", [])
	if stance_idx - 1 < stances.size():
		return str(stances[stance_idx - 1].get("effect", ""))
	return ""


func ult_of(factions: Array) -> Dictionary:
	var counts: Dictionary = {}
	for f in factions:
		counts[f] = int(counts.get(f, 0)) + 1
	var best: String = "tian"
	var bn: int = 0
	for f in factions:
		var c: int = int(counts.get(f, 0))
		if c > bn:
			best = str(f)
			bn = c
	var ults: Dictionary = divine_data.get("ults", {})
	return ults.get(best, ults.get("tian", {}))


func faction_color(faction: String) -> Color:
	match faction:
		"tian":
			return Color(0.98, 0.80, 0.28)
		"fan":
			return Color(0.98, 0.57, 0.24)
		"xuan":
			return Color(0.22, 0.82, 0.88)
		"you":
			return Color(0.68, 0.36, 0.96)
		"yao":
			return Color(0.92, 0.26, 0.34)
		_:
			return Color(0.85, 0.82, 0.72)


func faction_name(faction: String) -> String:
	match faction:
		"tian":
			return "天界"
		"fan":
			return "梵境"
		"xuan":
			return "玄門"
		"you":
			return "幽冥"
		"yao":
			return "妖魔"
		_:
			return faction


func role_name(role: String) -> String:
	match role:
		"guard":
			return "守護"
		"striker":
			return "斬伐"
		"support":
			return "輔佑"
		"controller":
			return "封鎮"
		_:
			return role
