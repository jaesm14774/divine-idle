extends SceneTree
## Performance budget probe (not a pass/fail gate; machine-dependent):
##   godot --headless --path godot -s res://tools/benchmark.gd
## Budgets from the audit report: single battle tick < 1ms,
## autoteam search < 300ms. Battle/autoteam here are the slice subsets,
## so this estimates load shape, it does not prove full-port performance.

const Loader := preload("res://data/loader.gd")
const BattleSlice := preload("res://core/battle_slice.gd")
const Autoteam := preload("res://core/autoteam_slice.gd")

func _init() -> void:
	var tables: Dictionary = Loader.load_tables()
	var skills_by_id: Dictionary = Loader.index_by_id(tables["skills"])
	var enemies_by_id: Dictionary = Loader.index_by_id(tables["world"]["enemies"])

	var t0: int = Time.get_ticks_usec()
	var team: Array = []
	for i in 20:
		team = Autoteam.best_team(tables["heroes"])
	var autoteam_ms: float = float(Time.get_ticks_usec() - t0) / 1000.0 / 20.0
	print("autoteam_slice best_team avg ms: ", autoteam_ms, " pick=", team.map(func(h: Dictionary) -> String: return String(h["id"])))

	var allies: Array = []
	for h in team:
		allies.append(BattleSlice.make_ally(h, 20, 1, skills_by_id.get(String(h["active"]), {})))
	var enemies: Array = []
	for eid in ["e_xiaogui", "e_shanxiao", "e_huyao", "e_shanxiao", "e_huyao"]:
		enemies.append(BattleSlice.make_enemy(enemies_by_id[eid], 30))

	t0 = Time.get_ticks_usec()
	var total_ticks: float = 0.0
	var last: Dictionary = {}
	for i in 200:
		last = BattleSlice.run(allies, enemies, 1000 + i, 60.0)
		total_ticks += float(last["t"]) / 0.1
	var battle_total_ms: float = float(Time.get_ticks_usec() - t0) / 1000.0
	print("battle_slice avg ms per battle: ", battle_total_ms / 200.0, " avg ms per tick: ", battle_total_ms / total_ticks, " sample=", last)

	# Trial-search load shape: 20 candidate teams x 5 seeds of slice battles.
	t0 = Time.get_ticks_usec()
	var battles: int = 0
	for cand in 20:
		var cand_team: Array = team.duplicate()
		cand_team[cand % 5] = tables["heroes"][(cand * 7) % tables["heroes"].size()]
		var cand_allies: Array = []
		for h in cand_team:
			cand_allies.append(BattleSlice.make_ally(h, 20, 1, skills_by_id.get(String(h["active"]), {})))
		for seed_value in [11, 23, 37, 41, 53]:
			BattleSlice.run(cand_allies, enemies, seed_value, 60.0)
			battles += 1
	print("trial load: ", battles, " slice battles in ms: ", float(Time.get_ticks_usec() - t0) / 1000.0)
	quit(0)
