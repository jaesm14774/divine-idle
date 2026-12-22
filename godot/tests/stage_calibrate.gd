extends SceneTree
## Stage difficulty probe for pacing: for each campaign stage, the hero level each of four teams needs to win
## half their fights: three well-built SSR teams and the R/SR team an unlucky early account fields. Spikes in this line are walls players hit for hours;
## data/encounters.json "tune" smooths them. Run in slices to use several cores:
##   godot --headless --path godot --script res://tests/stage_calibrate.gd -- --from=31 --to=90 [--out=f.json]
const TEAMS: Array = [
	["h_athena", "h_wukong", "h_laojun", "h_guanyin", "h_zeus"],
	["h_chiyan", "h_wukong", "h_zeus", "h_guanyin", "h_odin"],
	["h_dizang", "h_wukong", "h_athena", "h_mazu", "h_amaterasu"],
	["h_duee", "h_danlu", "h_fumo", "h_yunjie", "h_yecha"],
]
const STARS: Array = [[2, 2, 2, 2, 2], [2, 2, 2, 2, 2], [2, 2, 2, 2, 2], [0, 1, 1, 2, 2]]


func _wins(sm: Node, ti: int, stage: int, lv: int) -> int:
	var st: Dictionary = sm.create_default_state(3, 1_800_000_000_000)
	var team: Array = TEAMS[ti]
	for i in team.size():
		st["heroes"][team[i]] = {"level": lv, "star": STARS[ti][i], "rank": mini(6, lv / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = team.duplicate()
	var w: int = 0
	for sd in [1, 2, 3, 4, 5, 6]:
		var b := BattleEngine.new(st, stage, DeterministicRng.new(sd * 101 + stage))
		while not b.done:
			b.step(BattleEngine.STEP_S)
		if b.won:
			w += 1
	return w


func _need(sm: Node, ti: int, stage: int) -> int:
	var lo: int = 1
	var hi: int = 600
	while lo < hi:
		var mid: int = (lo + hi) / 2
		if _wins(sm, ti, stage, mid) >= 3:
			hi = mid
		else:
			lo = mid + 1
	return lo
func _initialize() -> void:
	call_deferred("_run")
func _run() -> void:
	root.get_node("GameData").ensure_loaded()
	var sm: Node = root.get_node("SaveManager")
	var a: int = 31
	var b: int = 120
	var out_path: String = ""
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--from="):
			a = int(arg.substr(7))
		elif arg.begins_with("--to="):
			b = int(arg.substr(5))
		elif arg.begins_with("--out="):
			out_path = arg.substr(6)
	var res: Dictionary = {}
	for s in range(a, b + 1):
		var needs: Array = []
		for ti in TEAMS.size():
			needs.append(_need(sm, ti, s))
		res[str(s)] = needs
		print("%d %s" % [s, str(needs)])
	if out_path != "":
		var f := FileAccess.open(out_path, FileAccess.WRITE)
		f.store_string(JSON.stringify(res))
	quit(0)
