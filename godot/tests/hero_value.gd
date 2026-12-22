extends SceneTree
## Hero value probe: how much does each god add to a fixed team? Four neutral fillers plus the hero under
## test fight a spread of stages at a level where the fillers alone win about a third of the time.
## Outliers on either end are balance problems: a must-pick or a dead pick.
## Run: godot --headless --path godot --script res://tests/hero_value.gd [-- --seeds=6]

const FILLERS: Array = ["h_yunjie", "h_puti", "h_lingui", "h_yecha"] # the four R gods: weak, plain kits
const STAGES: Array = [30, 60, 90, 120]

var _seeds: int = 6
var _sm: Node
var _gd: Node


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--seeds="):
			_seeds = int(a.substr(8))
	_gd = root.get_node("GameData")
	_gd.ensure_loaded()
	_sm = root.get_node("SaveManager")
	var levels: Dictionary = {}
	for stage in STAGES:
		levels[stage] = _par(stage)
	var rows: Array = []
	for h in _gd.heroes:
		var hid: String = str(h["id"])
		if FILLERS.has(hid):
			continue
		var wr: float = 0.0
		var secs: float = 0.0
		for stage in STAGES:
			var r: Array = _play(stage, int(levels[stage]), hid)
			wr += float(r[0]) / float(STAGES.size())
			secs += float(r[1]) / float(STAGES.size())
		rows.append({"id": hid, "name": str(h["name"]), "rarity": str(h.get("rarity", "")), "role": str(h.get("role", "")), "wr": wr, "secs": secs})
	rows.sort_custom(func(a, b): return float(a["wr"]) > float(b["wr"]))
	print("hero               rarity role        win%%  avg win s")
	for r in rows:
		print("%-18s %-6s %-10s %5.0f%%  %5.1f" % ["%s %s" % [r["id"], r["name"]], r["rarity"], r["role"], float(r["wr"]) * 100.0, float(r["secs"])])
	var by_role: Dictionary = {}
	for r in rows:
		if str(r["rarity"]) != "SSR":
			continue
		var acc: Array = by_role.get(r["role"], [0.0, 0])
		by_role[r["role"]] = [float(acc[0]) + float(r["wr"]), int(acc[1]) + 1]
	var parts: Array = []
	for k in by_role.keys():
		parts.append("%s %.0f%%" % [k, float(by_role[k][0]) / float(by_role[k][1]) * 100.0])
	print("SSR average by role: " + ", ".join(parts))
	quit(0)


func _state(lvl: int, team: Array) -> Dictionary:
	var st: Dictionary = _sm.create_default_state(1, 1_800_000_000_000)
	for hid in team:
		st["heroes"][hid] = {"level": lvl, "star": 2, "rank": mini(6, lvl / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = team
	st["maxCleared"] = 999
	return st


## [win rate, avg seconds of the wins]
func _play(stage: int, lvl: int, hid: String) -> Array:
	var team: Array = FILLERS.duplicate()
	if not hid.is_empty():
		team.insert(2, hid)
	var st: Dictionary = _state(lvl, team)
	var wins: int = 0
	var secs: float = 0.0
	for s in range(_seeds):
		var b := BattleEngine.new(st.duplicate(true), stage, DeterministicRng.new(5000 + stage * 13 + s * 7919))
		var guard: int = 0
		while not b.done and guard < 3000:
			guard += 1
			b.step(BattleEngine.STEP_S)
		if b.won:
			wins += 1
			secs += b.elapsed
	return [float(wins) / float(_seeds), secs / maxf(1.0, float(wins))]


## Level at which the four fillers plus an average SR god win about a third of the time.
func _par(stage: int) -> int:
	var lo: int = 1
	var hi: int = 400
	while lo < hi:
		var mid: int = (lo + hi) / 2
		if float(_play(stage, mid, "h_leiding")[0]) >= 0.34:
			hi = mid
		else:
			lo = mid + 1
	return lo
