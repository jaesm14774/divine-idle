extends Node
## Engine-native local filesystem save store (user://saves/) with atomic swap, rolling .bak backup,
## corrupt-file quarantine, and full SAVE_VERSION = 11 schema compatibility with Web Preview saves.

const SAVE_VERSION: int = 11
const SAVE_DIR: String = "user://saves"
const SAVE_PATH: String = "user://saves/divine_idle_save.json"
const SAVE_TMP_PATH: String = "user://saves/divine_idle_save.json.tmp"
const SAVE_BAK_PATH: String = "user://saves/divine_idle_save.json.bak"

var last_notice: String = ""


func _ready() -> void:
	DirAccess.make_dir_recursive_absolute(SAVE_DIR)


static func day_key(now_ms: int) -> int:
	return int(floor(float(now_ms) / 86400000.0))


func create_default_state(seed_val: int, now_ms: int) -> Dictionary:
	var dkey: int = day_key(now_ms)
	var hero_tpl = func() -> Dictionary:
		return {
			"level": 1, "star": 0, "rank": 0, "shards": 0,
			"stance": 0, "investedGold": 0, "investedDew": 0,
		}
	return {
		"version": SAVE_VERSION,
		"savedAt": now_ms,
		"playMs": 0,
		"rngState": seed_val & 0xFFFFFFFF,
		"stage": 1,
		"cleared": 0,
		"maxCleared": 0,
		"autoPush": true,
		"gold": 100,
		"dew": 0,
		"ticket": 10,
		"dao": 0,
		"heroes": {
			"h_yunjie": hero_tpl.call(),
			"h_puti": hero_tpl.call(),
			"h_yecha": hero_tpl.call(),
		},
		"team": ["h_yunjie", "h_puti", "h_yecha", null, null],
		"formation": "free",
		"tactic": {"focus": "front", "holdStun": false},
		"codex": {"claimed": []},
		"bestiary": {},
		"gear": [],
		"equipped": {},
		"nextGearUid": 1,
		"pets": {},
		"activePet": null,
		"mounts": {},
		"gacha": {"sinceSSR": 0, "sinceSR": 0, "total": 0},
		"prestige": {"count": 0, "talents": {}, "daoSpent": 0, "best": 0, "incense": 0, "merit": 0, "path": {}},
		"quick": {"day": dkey, "used": 0, "lastAt": -1000000000},
		"stats": {"kills": 0, "bossKills": 0},
		"tower": {"best": 0},
		"puzzles": {"cleared": [], "plans": {}, "fails": {}},
		"horde": {"day": dkey, "used": 0, "bestWaves": 0, "totalRuns": 0, "run": null},
		"shop": {"day": dkey, "bought": {}},
		"worldBoss": {"day": dkey, "used": 0, "best": 0, "claimed": [], "top": 0, "eq": 0, "carry": 0},
		"weekly": {"week": int(floor(float(dkey + 3) / 7.0)), "eq": 0, "best": 0, "tries": 0, "claimed": [], "top": 0, "history": []},
		"dungeon": {"day": dkey, "used": {}, "cleared": {}},
		"arena": {"rating": 1000, "best": 1000, "day": dkey, "used": 0, "refresh": 0, "wins": 0, "losses": 0, "rewardDay": -1, "carry": 0},
		"daily": {"day": dkey, "progress": {}, "done": [], "milestones": [], "signin": {"streak": 0, "lastDay": -1}},
		"rift": {"day": dkey, "used": 0, "extra": 0, "best": 0, "wins": 0, "run": null},
	}


func serialize_state(state: Dictionary) -> String:
	return JSON.stringify(state, "", true, true) # full precision, so a save reloads to the same numbers


func deserialize_state(raw: String, now_ms: int) -> Dictionary:
	if raw.strip_edges().is_empty():
		return {}
	var parser := JSON.new()
	if parser.parse(raw) != OK:
		return {}
	var parsed = parser.data
	if not (parsed is Dictionary):
		return {}
	var obj: Dictionary = parsed
	var ver: int = int(obj.get("version", 0))
	if ver < 1 or ver > SAVE_VERSION:
		return {}
	# Migrate v1 -> v11
	while ver < SAVE_VERSION:
		if ver == 2 and not obj.has("formation"):
			obj["formation"] = "free"
		if ver == 3 and not obj.has("tactic"):
			obj["tactic"] = {"focus": "front", "holdStun": false}
		if ver == 4 and not obj.has("codex"):
			obj["codex"] = {"claimed": []}
		if ver == 5 and not obj.has("bestiary"):
			obj["bestiary"] = {}
		ver += 1
		obj["version"] = ver
	return normalize_state(obj, now_ms)


func normalize_state(obj: Dictionary, now_ms: int) -> Dictionary:
	GameData.ensure_loaded()
	var seed_val: int = int(obj.get("rngState", 20261114)) & 0xFFFFFFFF
	var base: Dictionary = create_default_state(seed_val, now_ms)

	# Shallow-merge top-level sections while preserving default shapes
	for k in obj.keys():
		var v = obj[k]
		if base.has(k):
			var d = base[k]
			if d is Dictionary and v is Dictionary:
				var merged: Dictionary = d.duplicate(true)
				for sub_k in v.keys():
					merged[sub_k] = v[sub_k]
				base[k] = merged
			elif d is Array and v is Array:
				base[k] = v.duplicate(true)
			elif not (d is Dictionary) and not (d is Array):
				base[k] = v
		else:
			# Preserve additional web-save fields (premium, domain, duel, war, peak, adventure, events, horde, puzzles)
			base[k] = v

	# Normalize heroes
	var clean_heroes: Dictionary = {}
	var raw_heroes = base.get("heroes", {})
	if raw_heroes is Dictionary:
		for hid in raw_heroes.keys():
			if not GameData.hero_by_id.has(hid):
				continue
			var h = raw_heroes[hid]
			if not (h is Dictionary):
				continue
			var rank: int = clampi(int(h.get("rank", 0)), 0, 9)
			var lv_cap: int = Formulas.rank_level_cap(rank)
			var lv: int = clampi(int(h.get("level", 1)), 1, lv_cap)
			var star: int = clampi(int(h.get("star", 0)), 0, 5)
			var shards: int = clampi(int(h.get("shards", 0)), 0, 1000000000)
			var stance_raw: int = int(h.get("stance", 0))
			var stance: int = stance_raw if (stance_raw == 1 or stance_raw == 2) else 0
			var inv_gold: int = int(h.get("investedGold", -1))
			if inv_gold < 0:
				var nom: int = 0
				for lv_i in range(1, lv):
					nom += Formulas.level_cost(lv_i)
				inv_gold = int(floor(float(nom) * 0.8))
			clean_heroes[hid] = {
				"level": lv,
				"star": star,
				"rank": rank,
				"shards": shards,
				"stance": stance,
				"investedGold": maxi(0, inv_gold),
				"investedDew": maxi(0, int(h.get("investedDew", 0))),
				"temper": clampi(int(h.get("temper", 0)), 0, 200),
			}

	if clean_heroes.is_empty():
		return create_default_state(seed_val, now_ms)
	base["heroes"] = clean_heroes

	# Normalize team (5 slots, unique owned heroes)
	var raw_team = base.get("team", [])
	var seen: Dictionary = {}
	var clean_team: Array = []
	for i in range(5):
		var member = raw_team[i] if (raw_team is Array and i < raw_team.size()) else null
		if member is String and clean_heroes.has(member) and not seen.has(member):
			seen[member] = true
			clean_team.append(member)
		else:
			clean_team.append(null)
	if seen.is_empty():
		var idx: int = 0
		for hid in clean_heroes.keys():
			if idx >= 5:
				break
			clean_team[idx] = hid
			idx += 1
	base["team"] = clean_team

	# Normalize currencies & progress bounds
	base["version"] = SAVE_VERSION
	base["stage"] = maxi(1, int(base.get("stage", 1)))
	base["cleared"] = maxi(0, int(base.get("cleared", 0)))
	base["maxCleared"] = maxi(int(base["cleared"]), int(base.get("maxCleared", 0)))
	base["gold"] = maxf(0.0, float(base.get("gold", 0)))
	base["dew"] = maxf(0.0, float(base.get("dew", 0)))
	base["ticket"] = maxi(0, int(base.get("ticket", 0)))
	base["dao"] = maxi(0, int(base.get("dao", 0)))
	base["rngState"] = int(base.get("rngState", seed_val)) & 0xFFFFFFFF

	# Normalize formation & tactic
	var fid: String = str(base.get("formation", "free"))
	if not GameData.formation_by_id.has(fid):
		base["formation"] = "free"
	var focus: String = str(base.get("tactic", {}).get("focus", "front"))
	if not (focus in ["front", "back", "weak", "threat"]):
		base["tactic"]["focus"] = "front"

	return base


func save_to_disk(state: Dictionary, path: String = SAVE_PATH) -> bool:
	DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	var payload: String = serialize_state(state)
	var tmp_path: String = path + ".tmp"
	var bak_path: String = path + ".bak"

	# Rotate previous good save to .bak before replacing
	if FileAccess.file_exists(path):
		var prev_raw: String = FileAccess.get_file_as_string(path)
		if not deserialize_state(prev_raw, 0).is_empty():
			var bf := FileAccess.open(bak_path, FileAccess.WRITE)
			if bf != null:
				bf.store_string(prev_raw)
				bf.close()

	# Atomic write: write tmp then rename over main save
	var tf := FileAccess.open(tmp_path, FileAccess.WRITE)
	if tf == null:
		push_error("[SaveManager] Failed to open temp save file: %s" % tmp_path)
		return false
	tf.store_string(payload)
	tf.flush()
	tf.close()

	var abs_tmp: String = ProjectSettings.globalize_path(tmp_path)
	var abs_dst: String = ProjectSettings.globalize_path(path)
	if FileAccess.file_exists(path):
		DirAccess.remove_absolute(abs_dst)
	var err: int = DirAccess.rename_absolute(abs_tmp, abs_dst)
	return err == OK


func load_from_disk(now_ms: int, seed_val: int = 20261114, path: String = SAVE_PATH) -> Dictionary:
	last_notice = ""
	if FileAccess.file_exists(path):
		var raw: String = FileAccess.get_file_as_string(path)
		var loaded: Dictionary = deserialize_state(raw, now_ms)
		if not loaded.is_empty():
			return loaded
		# Quarantine unreadable save rather than silently deleting it
		var qpath: String = "%s/quarantine_%d.json" % [path.get_base_dir(), now_ms]
		var qf := FileAccess.open(qpath, FileAccess.WRITE)
		if qf != null:
			qf.store_string(raw)
			qf.close()
		# Attempt recovery from .bak
		var bak_path: String = path + ".bak"
		if FileAccess.file_exists(bak_path):
			var bak_raw: String = FileAccess.get_file_as_string(bak_path)
			var bak_state: Dictionary = deserialize_state(bak_raw, now_ms)
			if not bak_state.is_empty():
				last_notice = "存檔損毀，已自動從本地備份還原"
				return bak_state
		last_notice = "存檔格式異常，已隔離原檔並建立新進度"
	return create_default_state(seed_val, now_ms)
