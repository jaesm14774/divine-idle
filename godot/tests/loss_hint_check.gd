extends SceneTree
## Losing the frontier stage twice: the streak counts, the stage steps back once (not lower than best − 2),
## and a win clears the streak.

var _problems: Array = []


func _initialize() -> void:
	call_deferred("_run")


func _play_one(gs: Node) -> void:
	var guard: int = 0
	var start: Object = gs.battle
	while gs.battle == start and guard < 20000:
		gs.step_once()
		guard += 1


func _run() -> void:
	root.get_node("GameData").ensure_loaded()
	var gs: Node = root.get_node("GameSession")
	gs.state = root.get_node("SaveManager").create_default_state(5, 1_800_000_000_000)
	gs.state["maxCleared"] = 59
	gs.state["cleared"] = 59
	gs.state["stage"] = 60
	gs._start_campaign_battle()
	_play_one(gs)
	if int(gs.loss_streak["count"]) != 1 or int(gs.loss_streak["stage"]) != 60:
		_problems.append("first loss not counted: %s" % str(gs.loss_streak))
	if int(gs.state["stage"]) != 59:
		_problems.append("first loss should step back to 59, got %d" % int(gs.state["stage"]))
	gs.challenge_next_stage()
	_play_one(gs)
	if int(gs.loss_streak["count"]) != 2:
		_problems.append("second loss not counted: %s" % str(gs.loss_streak))
	print("streak after two losses: ", gs.loss_streak)
	# Keep losing at the farming stages: never below cleared − 2.
	for i in range(6):
		_play_one(gs)
	if int(gs.loss_streak["stage"]) != 60:
		_problems.append("farming losses replaced the frontier streak: %s" % str(gs.loss_streak))
	if int(gs.state["stage"]) < 57:
		_problems.append("slid to stage %d, floor is 57" % int(gs.state["stage"]))
	# 自動推關 paused by the loss resumes after 10 minutes of play; a pause the player set does not.
	if bool(gs.state.get("autoPush", true)) or not gs.state.has("pushRetry"):
		_problems.append("a frontier loss should pause 自動推關 with a retry pending")
	gs.state["playMs"] = int(gs.state["playMs"]) + gs.RETRY_MS + 1
	gs._maybe_retry_frontier()
	if not bool(gs.state.get("autoPush", false)):
		_problems.append("自動推關 did not resume after 10 minutes")
	gs.state["autoPush"] = false
	gs.state.erase("pushRetry") # what the 自動推關 button does
	gs.state["playMs"] = int(gs.state["playMs"]) + gs.RETRY_MS * 3
	gs._maybe_retry_frontier()
	if bool(gs.state.get("autoPush", true)):
		_problems.append("a pause the player chose was overridden")
	# A win at or past the streak stage clears it.
	gs.state["cleared"] = 0
	gs.state["stage"] = 1
	gs._note_campaign_result(true, 60)
	if int(gs.loss_streak["count"]) != 0:
		_problems.append("win did not clear the streak")
	for p in _problems:
		printerr("PROBLEM: ", p)
	print("=== Loss hint check: %d problem(s) ===" % _problems.size())
	quit(1 if not _problems.is_empty() else 0)
