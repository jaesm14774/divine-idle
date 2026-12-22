extends SceneTree
## 周天試煉: every rule runs, scores land in a sensible band for a player at their wall (some tiers
## reachable, the top ones not free), the rule actually changes the result, and the session flow works.

const TEAM: Array = ["h_yunjie", "h_puti", "h_yecha", "h_lingui", "h_leiding", "h_daji", "h_guanyu"]
var _problems: Array = []
var _gd: Node


func _initialize() -> void:
	call_deferred("_run")


func _player(sm: Node, wall: int, lv: int) -> Dictionary:
	var st: Dictionary = sm.create_default_state(5, 1_800_000_000_000)
	for hid in TEAM:
		st["heroes"][hid] = {"level": lv, "star": 2, "rank": mini(6, lv / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = TEAM.slice(0, 5)
	st["maxCleared"] = wall
	return st


func _wall_level(sm: Node, wall: int) -> int:
	for lv in range(10, 301, 5):
		var st: Dictionary = _player(sm, wall, lv)
		var wins: int = 0
		for sd in [11, 22, 33]:
			var b := BattleEngine.new(st, wall, DeterministicRng.new(sd))
			while not b.done:
				b.step(BattleEngine.STEP_S)
			if b.won:
				wins += 1
		if wins >= 2:
			return lv
	return -1


func _score(st: Dictionary, setup_override: Dictionary, sd: int) -> int:
	var bt: Dictionary = Weekly.battle_for(st, _gd)
	var setup: Dictionary = bt["setup"].duplicate(true)
	for k in setup_override.keys():
		setup[k] = setup_override[k]
	var b := BattleEngine.new(st, int(bt["stage"]), DeterministicRng.new(sd), setup)
	var guard: int = 0
	while not b.done and guard < 4000:
		guard += 1
		b.step(BattleEngine.STEP_S)
	return Weekly.score_of(b, _gd)


func _run() -> void:
	_gd = root.get_node("GameData")
	_gd.ensure_loaded()
	var sm: Node = root.get_node("SaveManager")
	var scales: Array = [Weekly.scale]
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--sweep="):
			scales = Array(a.substr(8).split(",")).map(func(x): return float(x))
	var levels: Dictionary = {55: _wall_level(sm, 55), 85: _wall_level(sm, 85)}
	for sc in scales:
		Weekly.scale = float(sc)
		print("-- scale %.2f" % Weekly.scale)
		_pace(sm, levels)
	_check_session(sm)
	print("=== Weekly check: %d problem(s) ===" % _problems.size())
	for p in _problems:
		print("PROBLEM: " + p)
	quit(0 if _problems.is_empty() else 1)


func _pace(sm: Node, levels: Dictionary) -> void:
	for wall in levels.keys():
		var lv: int = int(levels[wall])
		if lv < 0:
			_problems.append("wall %d: no level clears it" % wall)
			continue
		var st: Dictionary = _player(sm, wall, lv)
		var all_scores: Array = []
		for wi in range(Weekly.RULES.size()):
			st["weekly"]["week"] = wi
			st["weekly"]["eq"] = 0
			var with_rule: Array = []
			var plain: Array = []
			for sd in [1, 2, 3]:
				with_rule.append(_score(st, {}, sd))
				plain.append(_score(st, {"ally_mods": {}, "run_bonus": {}, "team_fx_add": {}, "enemy_spd": 0.0}, sd))
			var avg_r: float = (with_rule[0] + with_rule[1] + with_rule[2]) / 3.0
			var avg_p: float = (plain[0] + plain[1] + plain[2]) / 3.0
			all_scores.append(avg_r)
			print("wall %d Lv%d %s: %s (no rule %s)" % [wall, lv, str(Weekly.RULES[wi]["name"]), str(with_rule), str(plain)])
			if absf(avg_r - avg_p) < 1.0:
				_problems.append("wall %d %s: the rule changes nothing" % [wall, str(Weekly.RULES[wi]["name"])])
		all_scores.sort()
		var med: float = all_scores[all_scores.size() / 2]
		print("wall %d: median rule score %.0f" % [wall, med])
		if med < 1000.0 or med > 5600.0:
			_problems.append("wall %d: median score %.0f is outside 1000-5600" % [wall, med])


func _check_session(sm: Node) -> void:
	var gs: Node = root.get_node("GameSession")
	gs.state = _player(sm, 60, 200)
	var wk: int = int(gs.state["weekly"]["week"])
	var r: Dictionary = gs.start_weekly()
	if not bool(r["ok"]):
		_problems.append("session: start_weekly refused: " + str(r["msg"]))
		return
	var eq: int = int(gs.state["weekly"]["eq"])
	while not gs.battle.done:
		gs.battle.step(BattleEngine.STEP_S)
	gs._finish_challenge()
	if int(gs.state["weekly"]["best"]) <= 0:
		_problems.append("session: no score recorded")
	var t0: int = int(gs.state["ticket"])
	gs.claim_weekly_rewards()
	if not Weekly.ready_tiers(gs.state, _gd).is_empty():
		_problems.append("session: tiers left unclaimed after claiming")
	if int(gs.state["weekly"]["best"]) >= 2500 and int(gs.state["ticket"]) <= t0:
		_problems.append("session: tier rewards paid no tickets")
	gs.state["maxCleared"] = 200
	gs.start_weekly()
	if int(gs.state["weekly"]["eq"]) != eq:
		_problems.append("session: the week's strength moved after the first attempt")
	gs.abandon_challenge()
	Weekly.roll(gs.state, (wk + 1) * 7 - 3, _gd)
	if int(gs.state["weekly"]["best"]) != 0 or (gs.state["weekly"]["history"] as Array).is_empty():
		_problems.append("session: a new week did not archive and reset")
	print("session: weekly start/score/claim/roll ok" if _problems.is_empty() else "session: problems above")
