extends SceneTree
## TeamAdvisor check: a player who fields their oldest gods against a stage they can't beat gets a team
## that wins more often, built from what they own, in reasonable time.

const OWNED: Array = ["h_yunjie", "h_puti", "h_yecha", "h_lingui", "h_leiding", "h_daji", "h_fumo", "h_danlu",
	"h_chiyan", "h_wukong", "h_nezha", "h_guanyin", "h_odin", "h_thor", "h_zeus"]

var _problems: Array = []


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var gd: Node = root.get_node("GameData")
	gd.ensure_loaded()
	var sm: Node = root.get_node("SaveManager")
	for case in [[60, 40], [90, 120], [120, 220]]:
		var stage: int = case[0]
		var st: Dictionary = sm.create_default_state(3, 1_800_000_000_000)
		for hid in OWNED:
			st["heroes"][hid] = {"level": case[1], "star": 2, "rank": mini(6, int(case[1]) / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
		st["team"] = ["h_yunjie", "h_puti", "h_yecha", "h_lingui", "h_leiding"]
		var t0: int = Time.get_ticks_msec()
		var r: Dictionary = TeamAdvisor.suggest(st, stage, gd)
		var ms: int = Time.get_ticks_msec() - t0
		var names: Array = (r["team"] as Array).map(func(h): return str(gd.hero_by_id[h]["name"]))
		print("stage %d lv %d: current %.0f%% -> suggested %.0f%% (%s), %d teams tried in %d ms" % [stage, case[1], float(r["current_wr"]) * 100.0, float(r["wr"]) * 100.0, "、".join(names), int(r["tried"]), ms])
		if float(r["wr"]) < float(r["current_wr"]):
			_problems.append("stage %d: suggestion is worse than the current team" % stage)
		if (r["team"] as Array).size() != 5 or (r["team"] as Array).any(func(h): return not OWNED.has(h)):
			_problems.append("stage %d: suggestion is not 5 owned gods: %s" % [stage, str(r["team"])])
		if ms > 4000:
			_problems.append("stage %d: took %d ms" % [stage, ms])
	print("=== Advisor check: %d problem(s) ===" % _problems.size())
	for p in _problems:
		print("PROBLEM: " + p)
	quit(0 if _problems.is_empty() else 1)
