extends SceneTree
## Client half of the server integration test (server/test/integration.test.mjs): the real game client
## (Cloud autoload + GameSession) against the local Worker. Creates an account, uploads, hits a revision
## conflict and resolves it, then plays one ranked tower battle with the server's seed and submits it.
## Prints E2E_JSON {...} for the Node test, which runs the verifier and checks the outcome.
## godot --headless --path godot --script res://tests/cloud_e2e.gd -- --api=http://127.0.0.1:18787

var _problems: Array = []


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var api: String = ""
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--api="):
			api = a.substr(6)
	var gd: Node = root.get_node("GameData")
	gd.ensure_loaded()
	var gs: Node = root.get_node("GameSession")
	var cloud: Node = root.get_node("Cloud")
	gs.set_process(false) # the test steps the battle itself
	DirAccess.remove_absolute(ProjectSettings.globalize_path("user://cloud_e2e.cfg"))
	var off: Dictionary = await cloud.push_save()
	if not bool(off.get("offline", false)):
		_problems.append("with no API address the client should stay offline")
	cloud.set_api_base(api, "user://cloud_e2e.cfg")

	var st: Dictionary = root.get_node("SaveManager").create_default_state(5150, 1_800_000_000_000)
	var team: Array = ["h_wukong", "h_guanyin", "h_zeus", "h_nezha", "h_yunjie"]
	for i in range(team.size()):
		st["heroes"][team[i]] = {"level": 60 + i * 5, "star": 2, "rank": 3, "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = team
	st["maxCleared"] = 45
	st["cleared"] = 45
	st["tower"]["best"] = 12
	gs.state = st
	gs.rng = DeterministicRng.new(5150)
	gs.active_challenge.clear()

	var up: Dictionary = await cloud.push_save()
	if not bool(up.get("ok", false)) or int(up.get("revision", 0)) != 1:
		_problems.append("first upload: " + str(up))
	# Another device saved meanwhile: pretend this one still thinks the cloud is at revision 0.
	cloud.revision = 0
	var clash: Dictionary = await cloud.push_save()
	if not bool(clash.get("conflict", false)):
		_problems.append("stale upload should report a conflict: " + str(clash))
	var forced: Dictionary = await cloud.push_save(true)
	if int(forced.get("revision", 0)) != 2:
		_problems.append("forced upload should become revision 2: " + str(forced))
	var pulled: Dictionary = await cloud.pull_save()
	if int(pulled.get("revision", 0)) != 2 or not (pulled.get("save") is Dictionary):
		_problems.append("pull: " + str(pulled))

	var start: Dictionary = await cloud.start_ranked("tower")
	if not bool(start.get("ok", false)):
		_problems.append("ranked start: " + str(start))
		_finish("", -1)
		return
	var mid: String = str(gs.active_challenge.get("match_id", ""))
	var guard: int = 0
	while not gs.battle.done and guard < 20000:
		guard += 1
		gs.battle.step(BattleEngine.STEP_S)
	var sub: Array = []
	cloud.ranked_result.connect(func(m: String, r: Dictionary): sub.append(r))
	gs._finish_challenge()
	var waited: int = 0
	while sub.is_empty() and waited < 200:
		await create_timer(0.05).timeout
		waited += 1
	var code: int = int(sub[0]["code"]) if not sub.is_empty() else -1
	if code != 202:
		_problems.append("ranked submit answered %d: %s" % [code, str(sub)])
	_finish(mid, code)


func _finish(mid: String, code: int) -> void:
	var cloud: Node = root.get_node("Cloud")
	print("E2E_JSON " + JSON.stringify({"token": cloud.token_for_tests(), "match_id": mid, "submit": code, "problems": _problems}))
	quit(0 if _problems.is_empty() else 1)
