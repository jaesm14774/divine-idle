extends SceneTree
## Test tool for the server integration test: builds a deterministic mid-game save, plays one ranked
## battle of `--mode` with the server's `--rng` seed and `--day`, and prints {"save", "record"} as JSON.
## godot --headless --path godot --script res://tests/make_ranked_record.gd -- --mode=arena --rng=123 --day=20500


func _initialize() -> void:
	var mode: String = "arena"
	var seed_u32: int = 1
	var day: int = 0
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--mode="):
			mode = a.substr(7)
		elif a.begins_with("--rng="):
			seed_u32 = int(a.substr(6))
		elif a.begins_with("--day="):
			day = int(a.substr(6))
	var gd: Node = root.get_node("GameData")
	gd.ensure_loaded()
	var st: Dictionary = root.get_node("SaveManager").create_default_state(5150, 1_800_000_000_000)
	var team: Array = ["h_wukong", "h_guanyin", "h_zeus", "h_nezha", "h_yunjie"]
	for i in range(team.size()):
		st["heroes"][team[i]] = {"level": 60 + i * 5, "star": 2, "rank": 3, "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	st["team"] = team
	st["maxCleared"] = 45
	st["tower"]["best"] = 12
	# What the client uploads is the save as stored (JSON), so start the battle from that same text.
	var saved: Dictionary = JSON.parse_string(JSON.stringify(st))
	var rk: Dictionary = Ranked.setup_for(mode, saved, day, gd)
	var r := DeterministicRng.new(0)
	r.state = seed_u32 & 0xFFFFFFFF
	var b := BattleEngine.new(saved.duplicate(true), int(rk["stage"]), r, rk["setup"])
	var guard: int = 0
	while not b.done and guard < 20000:
		guard += 1
		if guard % 50 == 0:
			b.input("cast", str(b.allies[guard / 50 % b.allies.size()]["id"]))
		b.step(BattleEngine.STEP_S)
	print("RECORD_JSON " + JSON.stringify({"save": saved, "record": b.replay_record()}))
	quit(0)
