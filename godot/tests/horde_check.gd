extends SceneTree
## 魔潮無盡 sanity and pacing. For a player sitting at their wall (lowest level whose team clears the
## stage they're stuck on), always pushing deeper: how many segments does a run last? The mode only
## has a real "cash out or push" choice if typical runs end somewhere in segments 2-5, not in 1 or 10.
## Also checks that carried HP, perks and the save/resume rule work through GameSession.

const TEAM: Array = ["h_yunjie", "h_puti", "h_yecha", "h_lingui", "h_leiding"]
var _problems: Array = []
var _gd: Node


func _initialize() -> void:
	call_deferred("_run")


func _player_at_wall(sm: Node, wall: int) -> Dictionary:
	for lv in range(5, 301, 5):
		var st: Dictionary = sm.create_default_state(5, 1_800_000_000_000)
		for hid in TEAM:
			st["heroes"][hid] = {"level": lv, "star": 1, "rank": mini(6, lv / 20), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
		st["team"] = TEAM.duplicate()
		st["maxCleared"] = wall
		var wins: int = 0
		for sd in [11, 22, 33]:
			var b := BattleEngine.new(st, wall, DeterministicRng.new(sd))
			while not b.done:
				b.step(BattleEngine.STEP_S)
			if b.won:
				wins += 1
		if wins >= 2:
			return st
	return {}


func _play_segment(st: Dictionary, run: Dictionary) -> bool:
	var bt: Dictionary = Horde.segment_battle(st, run, _gd)
	var b := BattleEngine.new(bt["state"], int(bt["stage"]), DeterministicRng.new(int(bt["seed"])), bt["setup"])
	var guard: int = 0
	while not b.done and guard < 3000:
		guard += 1
		b.step(BattleEngine.STEP_S)
	for u in b.allies:
		run["hp"][str(u["id"])] = maxf(0.01, float(u["hp"]) / float(u["max_hp"])) if bool(u["alive"]) else 0.0
	return b.won


func _run() -> void:
	_gd = root.get_node("GameData")
	_gd.ensure_loaded()
	var sm: Node = root.get_node("SaveManager")
	var args: Array = OS.get_cmdline_user_args()
	var combos: Array = [[Horde.base_scale, Horde.seg_step, Horde.stage_frac]]
	for a in args:
		if a.begins_with("--sweep"):
			combos = [[0.9, 0.2, 1.0], [1.0, 0.2, 1.0], [1.0, 0.3, 1.0], [1.1, 0.25, 1.0], [1.2, 0.3, 1.0]]
	var walls: Dictionary = {}
	for wall in [20, 45, 70]:
		walls[wall] = _player_at_wall(sm, wall)
	for cb in combos:
		Horde.base_scale = float(cb[0])
		Horde.seg_step = float(cb[1])
		Horde.stage_frac = float(cb[2])
		print("-- base %.2f step %.2f stage x%.2f" % [cb[0], cb[1], cb[2]])
		_pace(walls)
	_check_session(sm)
	print("=== Horde check: %d problem(s) ===" % _problems.size())
	for p in _problems:
		print("PROBLEM: " + p)
	quit(0 if _problems.is_empty() else 1)


func _pace(walls: Dictionary) -> void:
	for wall in walls.keys():
		var st: Dictionary = walls[wall]
		if st.is_empty():
			_problems.append("wall %d: no level clears it" % wall)
			continue
		var reached: Array = []
		for sd in range(1, 9):
			var run: Dictionary = Horde.new_run(st, sd * 7919)
			var segs: int = 0
			while segs < 12:
				if not _play_segment(st, run):
					break
				segs += 1
				run["segment"] = int(run["segment"]) + 1
				var opts: Array = Horde.roll_perks(run)
				# a sensible player: revive if anyone is down, else heal when hurt, else the first offer
				var pick: String = str(opts[0])
				var down: bool = run["hp"].values().any(func(v): return float(v) <= 0.0)
				if down and opts.has("hp_revive"):
					pick = "hp_revive"
				elif opts.has("hp_mend") and run["hp"].values().any(func(v): return float(v) < 0.5):
					pick = "hp_mend"
				Horde.apply_pick(run, pick)
			reached.append(segs)
		reached.sort()
		var lv: int = int(st["heroes"][TEAM[0]]["level"])
		var median: int = int(reached[reached.size() / 2])
		var r: Dictionary = Horde.reward_for(st, median * 3, int(round(wall * 0.85)), false)
		print("  wall %d (Lv%d): segments cleared %s  median %d -> cash-out gold %d dew %d ticket %d" % [wall, lv, str(reached), median, int(r["gold"]), int(r["dew"]), int(r["ticket"])])
		if median < 1 or median > 6:
			_problems.append("wall %d: median run clears %d segments (want 1-6)" % [wall, median])


func _check_session(sm: Node) -> void:
	var gs: Node = root.get_node("GameSession")
	gs.state = _player_at_wall(sm, 45)
	var r: Dictionary = gs.start_horde()
	if not bool(r["ok"]):
		_problems.append("session: start_horde refused: " + str(r["msg"]))
		return
	while not gs.battle.done:
		gs.battle.step(BattleEngine.STEP_S)
	var won: bool = gs.battle.won
	gs._finish_challenge()
	var run: Dictionary = gs.horde_run()
	if won:
		if (run["pending"] as Array).size() != 3:
			_problems.append("session: no perks offered after a cleared segment")
		var again: Dictionary = gs.start_horde_segment()
		if bool(again["ok"]):
			_problems.append("session: next segment started before picking a perk")
		gs.pick_horde_perk(str(run["pending"][0]))
		gs.start_horde_segment()
		# Pretend the app closed mid-fight: the run must settle as a loss, not wait for a free retry.
		gs.active_challenge.clear()
		var g0: float = float(gs.state["gold"])
		gs._settle_abandoned_horde()
		if not gs.horde_run().is_empty():
			_problems.append("session: a run cut off mid-fight was kept")
		if float(gs.state["gold"]) <= g0:
			_problems.append("session: a cut-off run paid nothing for its banked waves")
	elif not run.is_empty():
		_problems.append("session: a lost first segment left the run open")
	if int(gs.state["horde"]["used"]) != 1:
		_problems.append("session: entry count is %d after one run" % int(gs.state["horde"]["used"]))
	gs._start_campaign_battle()
	print("session: horde start/perk/resume ok" if _problems.is_empty() else "session: problems above")
