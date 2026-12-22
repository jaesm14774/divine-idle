extends SceneTree
## Strategy depth probe: do the player's choices (team, formation, focus) change who wins?
## For a spread of stages it finds the hero level where the default setup wins about half the time, then
## plays every combination of 4 teams x 5 formations x 4 focus policies over several seeds and reports how
## much the best and worst choice differ, and whether the best choice changes from stage to stage
## (if one setup always wins, the choice is a no-brainer, not strategy).
## Run: godot --headless --path godot --script res://tests/strategy_probe.gd [-- --seeds=6]

## All SSR so the comparison is about team shape, not rarity.
const TEAMS: Dictionary = {
	"balanced": ["h_chiyan", "h_wukong", "h_zeus", "h_guanyin", "h_odin"],
	"wall": ["h_dizang", "h_athena", "h_yaochi", "h_guanyin", "h_yujian"],
	"burst": ["h_wukong", "h_zeus", "h_yujian", "h_nezha", "h_susanoo"],
	"control": ["h_thor", "h_odin", "h_laojun", "h_yanluo", "h_anubis"],
}
const FORMATIONS: Array = ["free", "arrow", "crane", "turtle", "bagua"]
const FOCUS: Array = ["front", "back", "weak", "threat"]
## Stages where hero level alone can reach par (later stages also need stars, gear and talents).
## Regular stages by default (9 in 10 fights); --bosses probes the every-10th boss stages instead.
const STAGES: Array = [25, 33, 41, 48, 57, 64, 72, 79, 86, 93, 101, 117, 124, 138]
const BOSS_STAGES: Array = [30, 40, 60, 70, 90, 100, 110, 120, 130, 140, 150]

var _seeds: int = 6
var _stages: Array = STAGES
var _sm: Node
var _win_s: Dictionary = {} # team -> [sum seconds, wins]
var _collect: bool = true


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--seeds="):
			_seeds = int(a.substr(8))
		elif a == "--bosses":
			_stages = BOSS_STAGES
	root.get_node("GameData").ensure_loaded()
	_sm = root.get_node("SaveManager")
	var t0: int = Time.get_ticks_msec()
	var best_minus_default: Array = []
	var best_minus_worst: Array = []
	var swing_stages: int = 0
	var best_keys: Dictionary = {}
	var form_gain: Array = []
	var focus_gain: Array = []
	var team_gain: Array = []
	var by_team: Dictionary = {}
	var by_form: Dictionary = {}
	var by_focus: Dictionary = {}
	print("stage  lvl  default  best(config)                 worst   >=67%")
	for stage in _stages:
		var lvl: int = _par_level(stage)
		var rows: Array = []
		for tk in TEAMS.keys():
			for f in FORMATIONS:
				for fo in FOCUS:
					rows.append({"key": "%s/%s/%s" % [tk, f, fo], "team": tk, "form": f, "focus": fo, "wr": _winrate(stage, lvl, tk, f, fo)})
		for r in rows:
			by_team[r["team"]] = float(by_team.get(r["team"], 0.0)) + float(r["wr"]) / float(FORMATIONS.size() * FOCUS.size()) / float(_stages.size())
			by_form[r["form"]] = float(by_form.get(r["form"], 0.0)) + float(r["wr"]) / float(TEAMS.size() * FOCUS.size()) / float(_stages.size())
			by_focus[r["focus"]] = float(by_focus.get(r["focus"], 0.0)) + float(r["wr"]) / float(TEAMS.size() * FORMATIONS.size()) / float(_stages.size())
		rows.sort_custom(func(a, b): return float(a["wr"]) > float(b["wr"]))
		var dflt: float = _find(rows, "balanced", "free", "front")
		var best: Dictionary = rows[0]
		var worst: float = float(rows[rows.size() - 1]["wr"])
		var good: int = rows.filter(func(r): return float(r["wr"]) >= 0.67).size()
		best_minus_default.append(float(best["wr"]) - dflt)
		best_minus_worst.append(float(best["wr"]) - worst)
		if float(best["wr"]) - worst >= 0.5:
			swing_stages += 1
		best_keys[str(best["key"])] = int(best_keys.get(str(best["key"]), 0)) + 1
		# One lever at a time from the default: best formation, best focus, best team.
		form_gain.append(_max_over(FORMATIONS.map(func(f): return _find(rows, "balanced", f, "front"))) - dflt)
		focus_gain.append(_max_over(FOCUS.map(func(fo): return _find(rows, "balanced", "free", fo))) - dflt)
		team_gain.append(_max_over(TEAMS.keys().map(func(tk): return _find(rows, tk, "free", "front"))) - dflt)
		print("%5d %4d  %5.0f%%   %5.0f%% %-26s %5.0f%%  %3d/%d" % [stage, lvl, dflt * 100.0, float(best["wr"]) * 100.0, best["key"], worst * 100.0, good, rows.size()])
	print("--- summary over %d stages, %d seeds per setup (%.0f s) ---" % [_stages.size(), _seeds, float(Time.get_ticks_msec() - t0) / 1000.0])
	print("  best vs default win rate gain:  avg %+.0f pp" % (_avg(best_minus_default) * 100.0))
	print("  best vs worst setup:            avg %.0f pp; stages with a 50pp+ swing: %d/%d" % [_avg(best_minus_worst) * 100.0, swing_stages, _stages.size()])
	print("  one lever from default:         formation %+.0f pp, focus %+.0f pp, team %+.0f pp" % [_avg(form_gain) * 100.0, _avg(focus_gain) * 100.0, _avg(team_gain) * 100.0])
	print("  avg win rate by team:      " + _fmt(by_team))
	print("  avg win rate by formation: " + _fmt(by_form))
	print("  avg win rate by focus:     " + _fmt(by_focus))
	var secs: Dictionary = {}
	for k in _win_s.keys():
		secs[k] = float(_win_s[k][0]) / maxf(1.0, float(_win_s[k][1])) / 100.0
	print("  avg seconds to win by team: " + _fmt(secs).replace("%", "s"))
	print("  distinct best setups:           %d (most common: %s)" % [best_keys.size(), _top(best_keys)])
	quit(0)


func _state(lvl: int, team_key: String, form: String, focus: String) -> Dictionary:
	var st: Dictionary = _sm.create_default_state(1, 1_800_000_000_000)
	for tk in TEAMS.keys():
		for hid in TEAMS[tk]:
			st["heroes"][hid] = {"level": lvl, "star": 2, "rank": mini(6, lvl / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = (TEAMS[team_key] as Array).duplicate()
	st["formation"] = form
	st["tactic"]["focus"] = focus
	st["maxCleared"] = 999
	return st


func _winrate(stage: int, lvl: int, tk: String, f: String, fo: String) -> float:
	var wins: int = 0
	var st: Dictionary = _state(lvl, tk, f, fo)
	for s in range(_seeds):
		var b := BattleEngine.new(st.duplicate(true), stage, DeterministicRng.new(7000 + stage * 31 + s * 977))
		var guard: int = 0
		while not b.done and guard < 3000:
			guard += 1
			b.step(BattleEngine.STEP_S)
		if b.won:
			wins += 1
			if _collect:
				var acc: Array = _win_s.get(tk, [0.0, 0])
				_win_s[tk] = [float(acc[0]) + b.elapsed, int(acc[1]) + 1]
	return float(wins) / float(_seeds)


## Lowest level at which the default setup wins at least half the time.
func _par_level(stage: int) -> int:
	_collect = false
	var lo: int = 1
	var hi: int = 400
	while lo < hi:
		var mid: int = (lo + hi) / 2
		if _winrate(stage, mid, "balanced", "free", "front") >= 0.5:
			hi = mid
		else:
			lo = mid + 1
	_collect = true
	return lo


static func _find(rows: Array, tk: String, f: String, fo: String) -> float:
	for r in rows:
		if r["team"] == tk and r["form"] == f and r["focus"] == fo:
			return float(r["wr"])
	return 0.0


static func _max_over(a: Array) -> float:
	var m: float = -1.0
	for v in a:
		m = maxf(m, float(v))
	return m


static func _avg(a: Array) -> float:
	var s: float = 0.0
	for v in a:
		s += float(v)
	return s / maxf(1.0, float(a.size()))


static func _top(d: Dictionary) -> String:
	var bk: String = ""
	var bv: int = -1
	for k in d.keys():
		if int(d[k]) > bv:
			bv = int(d[k])
			bk = str(k)
	return "%s x%d" % [bk, bv]


static func _fmt(d: Dictionary) -> String:
	var parts: Array = []
	for k in d.keys():
		parts.append("%s %.0f%%" % [k, float(d[k]) * 100.0])
	return ", ".join(parts)
