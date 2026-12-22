extends SceneTree
## Hero value probe: how much does each god add to a fixed team? Four plain fillers (the R gods) plus the
## hero under test; for each stage we find the lowest hero level at which the team wins at least half the
## time. Fewer levels needed = stronger hero. Reported as the % of levels saved against an empty fifth slot,
## so outliers on either end (must-picks, dead picks) stand out.
## Run: godot --headless --path godot --script res://tests/hero_value.gd [-- --seeds=6 --only=h_daji,h_zeus]

const FILLERS: Array = ["h_yunjie", "h_puti", "h_lingui", "h_yecha"]
const STAGES: Array = [30, 60, 90, 120]

var _seeds: int = 6
var _only: PackedStringArray = []
var _sm: Node
var _gd: Node


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--seeds="):
			_seeds = int(a.substr(8))
		elif a.begins_with("--only="):
			_only = a.substr(7).split(",")
	_gd = root.get_node("GameData")
	_gd.ensure_loaded()
	_sm = root.get_node("SaveManager")
	var base: Dictionary = {}
	for stage in STAGES:
		base[stage] = _need(stage, "")
	print("empty-slot levels needed: " + str(base.values()))
	var rows: Array = []
	for h in _gd.heroes:
		var hid: String = str(h["id"])
		if FILLERS.has(hid) or (not _only.is_empty() and not _only.has(hid)):
			continue
		var saved: float = 0.0
		var lv: Array = []
		for stage in STAGES:
			var need: int = _need(stage, hid)
			lv.append(need)
			saved += (1.0 - float(need) / float(base[stage])) / float(STAGES.size())
		rows.append({"id": hid, "name": str(h["name"]), "rarity": str(h.get("rarity", "")), "role": str(h.get("role", "")), "saved": saved, "lv": lv})
	rows.sort_custom(func(a, b): return float(a["saved"]) > float(b["saved"]))
	print("hero                      rarity role        levels saved   levels needed per stage")
	for r in rows:
		print("%-25s %-6s %-10s %6.0f%%        %s" % ["%s %s" % [r["id"], r["name"]], r["rarity"], r["role"], float(r["saved"]) * 100.0, str(r["lv"])])
	var by: Dictionary = {}
	for r in rows:
		var key: String = "%s %s" % [r["rarity"], r["role"]]
		var acc: Array = by.get(key, [0.0, 0])
		by[key] = [float(acc[0]) + float(r["saved"]), int(acc[1]) + 1]
	var parts: Array = []
	for k in by.keys():
		parts.append("%s %.0f%%" % [k, float(by[k][0]) / float(by[k][1]) * 100.0])
	print("average by rarity and role: " + ", ".join(parts))
	quit(0)


func _state(lvl: int, team: Array) -> Dictionary:
	var st: Dictionary = _sm.create_default_state(1, 1_800_000_000_000)
	for hid in team:
		st["heroes"][hid] = {"level": lvl, "star": 2, "rank": mini(6, lvl / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = team
	st["maxCleared"] = 999
	return st


func _winrate(stage: int, lvl: int, hid: String) -> float:
	var team: Array = FILLERS.duplicate()
	if not hid.is_empty():
		team.insert(2, hid)
	var st: Dictionary = _state(lvl, team)
	var wins: int = 0
	for s in range(_seeds):
		var b := BattleEngine.new(st.duplicate(true), stage, DeterministicRng.new(5000 + stage * 13 + s * 7919))
		var guard: int = 0
		while not b.done and guard < 3000:
			guard += 1
			b.step(BattleEngine.STEP_S)
		if b.won:
			wins += 1
	return float(wins) / float(_seeds)


## Lowest level (1-600) at which the team wins at least half the time.
func _need(stage: int, hid: String) -> int:
	var lo: int = 1
	var hi: int = 600
	while lo < hi:
		var mid: int = (lo + hi) / 2
		if _winrate(stage, mid, hid) >= 0.5:
			hi = mid
		else:
			lo = mid + 1
	return lo
