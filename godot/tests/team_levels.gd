extends SceneTree
## Team strength probe: the hero level each archetype team needs to win at least half its fights on a
## spread of regular stages (lower = stronger). Unlike a win rate at one fixed level, this does not
## saturate at 100%, so it shows how far ahead a dominant team really is and whether a change moves it.
## Run: godot --headless --path godot --script res://tests/team_levels.gd [-- --tag=label]
const STAGES: Array = [33, 57, 79, 101, 124]
var TEAMS: Dictionary = {
	"balanced": ["h_chiyan", "h_wukong", "h_zeus", "h_guanyin", "h_odin"],
	"wall": ["h_dizang", "h_athena", "h_yaochi", "h_guanyin", "h_yujian"],
	"burst": ["h_wukong", "h_zeus", "h_yujian", "h_nezha", "h_susanoo"],
	"control": ["h_thor", "h_odin", "h_laojun", "h_yanluo", "h_anubis"],
	# two well-built non-control teams, so a dominant archetype is judged against strong peers, not only
	# against the deliberately lopsided wall / burst teams
	"topvalue": ["h_dizang", "h_wukong", "h_athena", "h_mazu", "h_amaterasu"],
	"mixed": ["h_athena", "h_wukong", "h_laojun", "h_guanyin", "h_zeus"],
}
func _initialize() -> void:
	call_deferred("_run")
func _wins(sm: Node, team: Array, stage: int, lv: int) -> int:
	var st: Dictionary = sm.create_default_state(3, 1_800_000_000_000)
	for hid in team:
		st["heroes"][hid] = {"level": lv, "star": 2, "rank": mini(6, lv / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = team.duplicate()
	var w: int = 0
	for sd in [1, 2, 3, 4, 5, 6]:
		var b := BattleEngine.new(st, stage, DeterministicRng.new(sd * 101 + stage))
		while not b.done:
			b.step(BattleEngine.STEP_S)
		if b.won:
			w += 1
	return w
func _need(sm: Node, team: Array, stage: int) -> int:
	var lo: int = 1
	var hi: int = 600
	while lo < hi:
		var mid: int = (lo + hi) / 2
		if _wins(sm, team, stage, mid) >= 3:
			hi = mid
		else:
			lo = mid + 1
	return lo
func _run() -> void:
	var gd: Node = root.get_node("GameData")
	gd.ensure_loaded()
	var sm: Node = root.get_node("SaveManager")
	var tag: String = "base"
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--tag="):
			tag = a.substr(6)
	var line: String = "LV %-10s" % tag
	for tn in TEAMS.keys():
		var arr: Array = []
		for s in STAGES:
			arr.append(_need(sm, TEAMS[tn], s))
		line += "  %s %s" % [tn, str(arr)]
	print(line)
	quit(0)
