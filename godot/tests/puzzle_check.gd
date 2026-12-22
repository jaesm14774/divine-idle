extends SceneTree
## Every 神算殘局 must be a real puzzle: the intended solution wins, the default team loses, and a few
## other reasonable plans should mostly lose too (so there is something to figure out).

var _problems: Array = []


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	root.get_node("GameData").ensure_loaded()
	var base: Dictionary = root.get_node("SaveManager").create_default_state(1, 1_800_000_000_000)
	for pz in Puzzles.LIST:
		var sol: Dictionary = pz["solution"]
		var win: BattleEngine = Puzzles.play(base, pz, sol)
		var dflt: BattleEngine = Puzzles.play(base, pz, {"team": pz["default"], "formation": "free", "focus": "front"})
		# Other plans: the default team with each focus, the solution team with no stances / default focus
		var others: int = 0
		var other_wins: int = 0
		for fo in ["front", "back", "weak", "threat"]:
			others += 1
			if Puzzles.play(base, pz, {"team": pz["default"], "formation": "free", "focus": fo}).won:
				other_wins += 1
		others += 1
		if Puzzles.play(base, pz, {"team": sol["team"], "formation": "free", "focus": "front"}).won:
			other_wins += 1
		print("%s %-16s solution %s (%.0fs)  default %s  other plans won %d/%d" % [pz["id"], pz["name"], "WIN " if win.won else "loss", win.elapsed, "win " if dflt.won else "LOSS", other_wins, others])
		if not win.won:
			_problems.append("%s: the intended solution loses" % pz["id"])
		if dflt.won:
			_problems.append("%s: the default team already wins" % pz["id"])
	_check_session()
	print("=== Puzzle check: %d problem(s) ===" % _problems.size())
	for p in _problems:
		print("PROBLEM: " + p)
	quit(0 if _problems.is_empty() else 1)


## Through GameSession: the saved plan is what gets played, the first clear pays once, a miss counts.
func _check_session() -> void:
	var gs: Node = root.get_node("GameSession")
	gs.state = root.get_node("SaveManager").create_default_state(7, 1_800_000_000_000)
	gs.state["maxCleared"] = 10
	var own_team: Array = (gs.state["team"] as Array).duplicate()
	var pz: Dictionary = Puzzles.LIST[0]
	var pid: String = str(pz["id"])
	var t0: int = int(gs.state["ticket"])
	for attempt in [{"team": pz["default"], "formation": "free", "focus": "front"}, pz["solution"], pz["solution"]]:
		gs.set_puzzle_plan(pid, attempt)
		var r: Dictionary = gs.start_puzzle(pid)
		if not bool(r["ok"]):
			_problems.append("session: start_puzzle refused: " + str(r["msg"]))
			return
		var guard: int = 0
		while not gs.battle.done and guard < 5000:
			guard += 1
			gs.battle.step(BattleEngine.STEP_S)
		gs._finish_challenge()
	if not gs.puzzle_cleared(pid):
		_problems.append("session: solving %s did not mark it cleared" % pid)
	if int(gs.state["ticket"]) - t0 != int(pz["reward"]["ticket"]):
		_problems.append("session: first-clear ticket reward paid %d times its value" % (int(gs.state["ticket"]) - t0))
	if gs.state["team"] != own_team:
		_problems.append("session: a puzzle changed the player's own team")
	if gs.state["puzzles"]["fails"].has(pid):
		_problems.append("session: the miss counter was not cleared after the win")
	print("session: start/finish/reward ok" if _problems.is_empty() else "session: problems above")
