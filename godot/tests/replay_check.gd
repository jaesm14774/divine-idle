extends SceneTree
## Server-verification groundwork: every battle must be reproducible from its replay record alone.
## Plays many battles with random player inputs (casts, divine ult timing, focus, targets, auto toggles),
## sends each record through a JSON round trip (what a server receives), re-runs it, and compares outcomes.
## Also checks that tampered records (stronger heroes, edited result) are caught.
## Run: godot --headless --path godot --script res://tests/replay_check.gd [-- --battles=120] [--dump=jobs.json]
## --dump also adds the 8 puzzle solutions and a weekly trial, then writes all records as verifier jobs, so the
## same battles can be re-run with server/verify.gd --in=jobs.json on another CPU (e.g. ARM, see docs/SERVER.md).

const Verifier = preload("res://server/verify.gd")
const HEROES: Array = ["h_yunjie", "h_puti", "h_yecha", "h_wukong", "h_zeus", "h_guanyin", "h_odin", "h_nezha", "h_daji", "h_thor", "h_anubis", "h_mazu"]

var _problems: Array = []
var _checked: int = 0
var _inputs_total: int = 0
var _ms_replay: int = 0
var _dump: Array = [] # with --dump=<file>: every honest record as a verifier job, to re-run on another CPU


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var n: int = 120
	var dump_path: String = ""
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--battles="):
			n = int(a.substr(10))
		elif a.begins_with("--dump="):
			dump_path = a.substr(7)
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
	_check_ranked(sm, gd, pick)
	if not dump_path.is_empty():
		var base: Dictionary = sm.create_default_state(1, 1_800_000_000_000)
		for pz in Puzzles.LIST:
			_dump.append({"id": str(pz["id"]), "record": JSON.parse_string(JSON.stringify(Puzzles.play(base, pz, pz["solution"]).replay_record(), "", true, true))})
		var wst: Dictionary = _state(sm, pick, 7)
		wst["maxCleared"] = 80
		var wb: Dictionary = Weekly.battle_for(wst, gd)
		var w := BattleEngine.new(wst, int(wb["stage"]), DeterministicRng.new(777), wb["setup"])
		_play(w, pick)
		_dump.append({"id": "weekly", "record": JSON.parse_string(JSON.stringify(w.replay_record(), "", true, true))})
		var f := FileAccess.open(dump_path, FileAccess.WRITE)
		f.store_string(JSON.stringify(_dump, "", true, true))
		f.close()
		print("replay_check: wrote %d records to %s" % [_dump.size(), dump_path])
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
	st["formation"] = ["free", "arrow", "crane", "turtle", "bagua"][k % 5]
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
	var wire: Dictionary = JSON.parse_string(JSON.stringify(rec, "", true, true))
	_dump.append({"id": str(k), "record": wire})
	var t0: int = Time.get_ticks_msec()
	var v: Dictionary = Verifier.verify_one({"id": str(k), "record": wire})
	_ms_replay += Time.get_ticks_msec() - t0
	var want: Dictionary = rec["result"]
	if not bool(v["ok"]):
		_problems.append("battle %d (stage %d, %d inputs): verifier rejected an honest record (%s): want %s got %s" % [k, int(rec["stage"]), (rec["inputs"] as Array).size(), v["reason"], JSON.stringify(want), JSON.stringify(v["outcome"])])
		return
	# A client that pumps its heroes before submitting must not reproduce the same result.
	if k % 10 == 0:
		var forged: Dictionary = JSON.parse_string(JSON.stringify(rec))
		for hid in (forged["state"]["heroes"] as Dictionary).keys():
			forged["state"]["heroes"][hid]["level"] = 400
		if bool(Verifier.verify_one({"id": "f", "record": forged})["ok"]):
			_problems.append("battle %d: tampered hero levels still reproduce the claimed result" % k)
		# A client that claims a win it did not get.
		var lie: Dictionary = JSON.parse_string(JSON.stringify(rec))
		lie["result"]["digest"] = "0".repeat(64)
		if bool(Verifier.verify_one({"id": "l", "record": lie})["ok"]):
			_problems.append("battle %d: an edited result was accepted" % k)
	if k == 0:
		for junk in [null, {"id": "x"}, {"id": "x", "record": {"v": 1}}, {"id": "x", "record": {"v": 99, "stage": 1, "rng": 1, "state": {}, "inputs": [], "result": {}}}, {"id": "x", "record": {"v": 1, "stage": 1, "rng": 1, "state": {}, "inputs": [{"t": 3, "op": "cast", "a": "h_zeus"}], "result": {}}}]:
			if bool(Verifier.verify_one(junk)["ok"]):
				_problems.append("malformed job accepted: %s" % JSON.stringify(junk))


## Ranked jobs: an honest tower/world-boss/arena battle is accepted and scored; the same record submitted
## for another mode, or with a softer setup, is rejected.
func _check_ranked(sm: Node, gd: Node, pick: DeterministicRng) -> void:
	var day: int = 20500
	for mode in Ranked.MODES:
		var st: Dictionary = _state(sm, pick, 7)
		st["maxCleared"] = 40
		var rk: Dictionary = Ranked.setup_for(mode, st, day, gd)
		var b := BattleEngine.new(st, int(rk["stage"]), DeterministicRng.new(99), rk["setup"])
		_play(b, pick)
		var rec: Dictionary = JSON.parse_string(JSON.stringify(b.replay_record(), "", true, true))
		var v: Dictionary = Verifier.verify_one({"id": mode, "record": rec, "mode": mode, "day": day, "rating": 1000})
		if not bool(v["ok"]) or not v.has("score"):
			_problems.append("ranked %s: honest battle rejected (%s)" % [mode, v["reason"]])
		var other: String = "arena" if mode != "arena" else "tower"
		if bool(Verifier.verify_one({"id": mode, "record": rec, "mode": other, "day": day})["ok"]):
			_problems.append("ranked %s: record accepted as %s" % [mode, other])
		# A cheater who plays a softer battle locally gets a self-consistent record; the setup check must catch it.
		var easy: Dictionary = (rk["setup"] as Dictionary).duplicate(true)
		easy["strength"] = 0.5
		var eb := BattleEngine.new(st, int(rk["stage"]), DeterministicRng.new(99), easy)
		_play(eb, pick)
		var soft: Dictionary = JSON.parse_string(JSON.stringify(eb.replay_record(), "", true, true))
		if bool(Verifier.verify_one({"id": mode, "record": soft, "mode": mode, "day": day})["ok"]):
			_problems.append("ranked %s: softened setup accepted" % mode)
