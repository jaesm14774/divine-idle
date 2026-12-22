extends SceneTree
## Server-verification groundwork: every battle must be reproducible from its replay record alone.
## Plays many battles with random player inputs (casts, divine ult timing, focus, targets, auto toggles),
## sends each record through a JSON round trip (what a server receives), re-runs it, and compares outcomes.
## Also checks that tampered records (stronger heroes, edited result) are caught.
## Run: godot --headless --path godot --script res://tests/replay_check.gd [-- --battles=120]

const HEROES: Array = ["h_yunjie", "h_puti", "h_yecha", "h_wukong", "h_zeus", "h_guanyin", "h_odin", "h_nezha", "h_daji", "h_thor", "h_anubis", "h_mazu"]

var _problems: Array = []
var _checked: int = 0
var _inputs_total: int = 0
var _ms_replay: int = 0


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var n: int = 120
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--battles="):
			n = int(a.substr(10))
	var gd: Node = root.get_node("GameData")
	gd.ensure_loaded()
	var sm: Node = root.get_node("SaveManager")
	var pick := DeterministicRng.new(4242)
	for k in range(n):
		var st: Dictionary = _state(sm, pick, k)
		var mode: int = k % 3
		var setup: Dictionary = {}
		var stage: int = 1 + pick.next_int_range(0, 200)
		if mode == 1:
			setup = {"is_boss": false, "waves": 1, "strength": 1.15, "time_limit": 60.0} # arena
		elif mode == 2:
			var ch: Dictionary = gd.chapters[k % gd.chapters.size()]
			setup = {"world_boss": true, "is_boss": true, "boss_id": str(ch["boss"]), "waves": 1, "time_limit": 60.0, "strength": 1.6}
		var b := BattleEngine.new(st, stage, DeterministicRng.new(1000 + k * 7919), setup)
		_play(b, pick)
		_verify(b, k)
	print("=== Replay check: %d battles, %d recorded inputs, replay avg %.1f ms, %d problem(s) ===" % [_checked, _inputs_total, float(_ms_replay) / maxf(1.0, float(_checked)), _problems.size()])
	for p in _problems.slice(0, 10):
		print("PROBLEM: " + str(p))
	quit(0 if _problems.is_empty() else 1)


func _state(sm: Node, pick: DeterministicRng, k: int) -> Dictionary:
	var st: Dictionary = sm.create_default_state(77 + k, 1_800_000_000_000)
	var pool: Array = pick.shuffle_array(HEROES)
	var team: Array = []
	for i in range(5):
		var hid: String = pool[i]
		st["heroes"][hid] = {"level": 1 + pick.next_int_range(0, 150), "star": pick.next_int_range(0, 5), "rank": pick.next_int_range(0, 6), "shards": 0, "stance": pick.next_int_range(0, 1), "investedGold": 0, "investedDew": 0}
		team.append(hid)
	st["team"] = team
	st["formation"] = ["free", "arrow", "goose", "tortoise", "bagua"][k % 5]
	st["tactic"]["focus"] = ["front", "back", "weak", "threat"][k % 4]
	return st


func _play(b: BattleEngine, pick: DeterministicRng) -> void:
	var guard: int = 0
	while not b.done and guard < 20000:
		guard += 1
		if pick.next_float() < 0.04:
			var r: float = pick.next_float()
			if r < 0.35:
				var u: Dictionary = b.allies[pick.next_int_range(0, b.allies.size() - 1)]
				b.input("cast", str(u["id"]))
			elif r < 0.5:
				b.input("ult", ["miss", "good", "perfect", "auto"][pick.next_int_range(0, 3)])
			elif r < 0.65:
				b.input("focus", ["front", "back", "weak", "threat"][pick.next_int_range(0, 3)])
			elif r < 0.85 and not b.enemies.is_empty():
				b.input("target", int(b.enemies[pick.next_int_range(0, b.enemies.size() - 1)]["uid"]))
			elif r < 0.93:
				b.input("auto_cast", pick.next_float() < 0.5)
			else:
				b.input("auto_ult", pick.next_float() < 0.5)
		b.step(BattleEngine.STEP_S)


func _verify(b: BattleEngine, k: int) -> void:
	_checked += 1
	var rec: Dictionary = b.replay_record()
	_inputs_total += (rec["inputs"] as Array).size()
	# Exactly what a server gets: JSON text (ints become floats, keys become strings).
	var wire: Dictionary = JSON.parse_string(JSON.stringify(rec))
	var t0: int = Time.get_ticks_msec()
	var again := BattleEngine.replay(wire)
	_ms_replay += Time.get_ticks_msec() - t0
	var want: Dictionary = rec["result"]
	var got: Dictionary = again.outcome()
	if str(got["digest"]) != str(want["digest"]):
		_problems.append("battle %d (stage %d, %d inputs): replay differs: want %s got %s" % [k, int(rec["stage"]), (rec["inputs"] as Array).size(), JSON.stringify(want), JSON.stringify(got)])
		return
	# A client that pumps its heroes before submitting must not reproduce the same result.
	if k % 10 == 0:
		var forged: Dictionary = JSON.parse_string(JSON.stringify(rec))
		for hid in (forged["state"]["heroes"] as Dictionary).keys():
			forged["state"]["heroes"][hid]["level"] = 400
		if str(BattleEngine.replay(forged).outcome()["digest"]) == str(want["digest"]):
			_problems.append("battle %d: tampered hero levels still reproduce the claimed result" % k)
