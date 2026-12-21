extends SceneTree
## Compares Godot BattleEngine against the TypeScript core on identical teams / stages.
## Prereq: node scripts/export-battle-parity.mjs  ->  godot/tests/battle_parity.json
## Run: godot --headless --path godot --script res://tests/battle_parity.gd

const SEEDS_PER: int = 10


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	var gd: Node = root.get_node("GameData")
	var sm: Node = root.get_node("SaveManager")
	gd.ensure_loaded()
	var raw: String = FileAccess.get_file_as_string("res://tests/battle_parity.json")
	var data: Dictionary = JSON.parse_string(raw)
	var rows: Array = []
	var by_hero: Dictionary = {}
	var by_tier: Dictionary = {}
	for sc in data["scenarios"]:
		var wins: int = 0
		var time_sum: float = 0.0
		var alive_sum: float = 0.0
		for k in range(SEEDS_PER):
			var st: Dictionary = sm.create_default_state(1000 + int(sc["n"]), 1766200000000)
			st["heroes"] = (sc["heroes"] as Dictionary).duplicate(true)
			st["team"] = (sc["team"] as Array).duplicate()
			st["stage"] = int(sc["stage"])
			st["cleared"] = int(sc["stage"]) - 1
			st["maxCleared"] = int(sc["stage"]) - 1
			var b := BattleEngine.new(st, int(sc["stage"]), DeterministicRng.new(7000 + int(sc["n"]) * 31 + k))
			var steps: int = 0
			while not b.done and steps < 2000:
				b.step(0.1)
				steps += 1
			if b.won:
				wins += 1
			time_sum += b.elapsed
			for a in b.allies:
				if bool(a["alive"]):
					alive_sum += 1.0
		var gw: float = float(wins) / float(SEEDS_PER)
		var diff: float = gw - float(sc["tsWins"])
		rows.append({"n": int(sc["n"]), "stage": int(sc["stage"]), "ts": float(sc["tsWins"]), "gd": gw, "diff": diff,
			"tsT": float(sc["tsTime"]), "gdT": time_sum / SEEDS_PER, "team": sc["team"]})
		for hid in sc["team"]:
			var e: Dictionary = by_hero.get(hid, {"sum": 0.0, "n": 0})
			e["sum"] = float(e["sum"]) + diff
			e["n"] = int(e["n"]) + 1
			by_hero[hid] = e
		var te: Dictionary = by_tier.get(int(sc["stage"]), {"ts": 0.0, "gd": 0.0, "tsT": 0.0, "gdT": 0.0, "n": 0})
		te["ts"] = float(te["ts"]) + float(sc["tsWins"])
		te["gd"] = float(te["gd"]) + gw
		te["tsT"] = float(te["tsT"]) + float(sc["tsTime"])
		te["gdT"] = float(te["gdT"]) + time_sum / SEEDS_PER
		te["n"] = int(te["n"]) + 1
		by_tier[int(sc["stage"])] = te

	print("=== Win-rate by stage tier (TS vs Godot) / mean fight seconds ===")
	var tiers: Array = by_tier.keys()
	tiers.sort()
	for t in tiers:
		var e: Dictionary = by_tier[t]
		var n: float = float(e["n"])
		print("  stage %3d  TS win %.2f  Godot win %.2f   TS %.1fs  Godot %.1fs  (n=%d)" % [t, e["ts"] / n, e["gd"] / n, e["tsT"] / n, e["gdT"] / n, int(e["n"])])
	print("=== Heroes whose teams do worse (-) / better (+) in Godot than TS (mean win-rate diff) ===")
	var hl: Array = []
	for hid in by_hero.keys():
		hl.append({"id": hid, "avg": float(by_hero[hid]["sum"]) / float(by_hero[hid]["n"]), "n": by_hero[hid]["n"]})
	hl.sort_custom(func(a, b): return a["avg"] < b["avg"])
	for i in range(mini(8, hl.size())):
		print("  %-14s %+.2f (n=%d)" % [hl[i]["id"], hl[i]["avg"], hl[i]["n"]])
	print("  ...")
	for i in range(maxi(0, hl.size() - 8), hl.size()):
		print("  %-14s %+.2f (n=%d)" % [hl[i]["id"], hl[i]["avg"], hl[i]["n"]])
	rows.sort_custom(func(a, b): return absf(a["diff"]) > absf(b["diff"]))
	print("=== Worst 10 scenarios ===")
	for i in range(mini(10, rows.size())):
		var r: Dictionary = rows[i]
		print("  #%d stage %d TS %.1f Godot %.1f  %s" % [r["n"], r["stage"], r["ts"], r["gd"], str(r["team"])])
	quit(0)
