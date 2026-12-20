extends SceneTree
## Headless test runner: godot --headless --path godot -s res://tests/run_tests.gd
## Exit code is explicit (push_error alone would leave CI green): quit(1) on
## any failure. Golden vectors come from executing the TypeScript core via
## tools/generate_vectors.mjs; see tests/vectors/golden.json provenance.

const Loader := preload("res://data/loader.gd")
const Validator := preload("res://tools/data_validator.gd")
const Rng := preload("res://core/rng.gd")
const Balance := preload("res://core/balance.gd")
const Economy := preload("res://core/economy.gd")
const Offline := preload("res://core/offline.gd")
const SaveModel := preload("res://core/save_model.gd")
const BattleSlice := preload("res://core/battle_slice.gd")
const Autoteam := preload("res://core/autoteam_slice.gd")
const SaveStore := preload("res://platform/save_store.gd")

var failures: Array = []
var checks: int = 0

func check(cond: bool, label: String) -> void:
	checks += 1
	if not cond:
		failures.append(label)
		print("FAIL: ", label)

func check_eq(actual: Variant, expected: Variant, label: String) -> void:
	checks += 1
	if actual != expected:
		failures.append(label)
		print("FAIL: ", label, " actual=", actual, " expected=", expected)

func check_close(actual: float, expected: float, label: String, eps: float = 1e-9) -> void:
	checks += 1
	if absf(actual - expected) > eps:
		failures.append(label)
		print("FAIL: ", label, " actual=", actual, " expected=", expected)

func _init() -> void:
	var tables: Dictionary = Loader.load_tables()
	var heroes_by_id: Dictionary = Loader.index_by_id(tables["heroes"])
	var skills_by_id: Dictionary = Loader.index_by_id(tables["skills"])
	var enemies_by_id: Dictionary = Loader.index_by_id(tables["world"]["enemies"])
	var vectors: Dictionary = Loader.load_json("res://tests/vectors/golden.json")
	check(not vectors.is_empty(), "golden vectors load")

	# --- data validation, positive and negative ---
	check_eq(Validator.validate(tables).size(), 0, "real tables validate clean")
	var broken: Dictionary = tables.duplicate(true)
	broken["heroes"][0]["active"] = "s_does_not_exist"
	broken["heroes"].append(broken["heroes"][1].duplicate(true))
	var broken_errors: Array = Validator.validate(broken)
	check(broken_errors.size() >= 2, "validator rejects missing skill ref + duplicate hero id (got %d errors)" % broken_errors.size())

	# balance.json mirrors the constants compiled into balance.gd
	check_close(float(tables["balance"]["per_level"]), Balance.PER_LEVEL, "balance.json per_level matches core")
	check_close(float(tables["balance"]["offline_efficiency"]), Balance.OFFLINE_EFFICIENCY, "balance.json offline_efficiency matches core")

	# --- RNG exactness ---
	for seq in vectors["rng"]:
		var rng: RefCounted = Rng.new(int(seq["seed"]))
		for i in seq["next"].size():
			check_close(rng.next_float(), float(seq["next"][i]), "rng seed %d step %d" % [int(seq["seed"]), i], 1e-12)
		check_eq(rng.state, int(seq["state_after"]), "rng seed %d final state" % int(seq["seed"]))

	# --- formulas ---
	var f: Dictionary = vectors["formulas"]
	for row in f["stage_scale"]:
		check_close(Balance.stage_scale(int(row[0])), float(row[1]), "stage_scale(%d)" % int(row[0]))
	for row in f["gold_per_kill"]:
		check_eq(Balance.gold_per_kill_base(int(row[0])), int(row[1]), "gold_per_kill(%d)" % int(row[0]))
	for row in f["level_cost"]:
		check_eq(Balance.level_cost(int(row[0])), int(row[1]), "level_cost(%d)" % int(row[0]))
	for row in f["rank_cost_dew"]:
		check_eq(Balance.rank_cost_dew(int(row[0])), int(row[1]), "rank_cost_dew(%d)" % int(row[0]))
	for row in f["dao_total"]:
		check_eq(Balance.dao_total(int(row[0])), int(row[1]), "dao_total(%d)" % int(row[0]))
	for row in f["base_stat"]:
		var got: Dictionary = Balance.base_stat(String(row["role"]), String(row["rarity"]), int(row["level"]), int(row["star"]))
		for key in ["hp", "atk", "def", "spd"]:
			check_close(float(got[key]), float(row[key]), "base_stat %s/%s Lv%d %s" % [row["role"], row["rarity"], int(row["level"]), key])
	for row in f["enemy_stats"]:
		var got2: Dictionary = Balance.enemy_stats(String(row["arch"]), int(row["stage"]))
		for key in ["hp", "atk", "def", "spd"]:
			check_eq(int(got2[key]), int(row[key]), "enemy_stats %s stage %d %s" % [row["arch"], int(row["stage"]), key])
	for row in f["calc_damage"]:
		var i: Dictionary = row["in"]
		check_eq(Balance.calc_damage(float(i["atk"]), float(i["coef"]), float(i["def"]), float(i["dmgPct"]), float(i["advMult"]), bool(i["crit"]), float(i["critDmg"])), int(row["out"]), "calc_damage %s" % str(i))
	for row in f["faction"]:
		check_close(Balance.faction_mult(String(row[0]), String(row[1])), float(row[2]), "faction %s>%s" % [row[0], row[1]])
	for row in f["attack_interval"]:
		check_close(Balance.attack_interval(float(row[0])), float(row[1]), "attack_interval(%s)" % str(row[0]))

	# --- economy: level-up sequence ---
	var eco: Dictionary = vectors["economy"]
	var st: Dictionary = Economy.default_state(int(eco["seed"]), int(eco["now_ms"]))
	st["gold"] = int(eco["gold_before"])
	var up: Dictionary = Economy.level_up_hero(st, String(eco["hero"]), int(eco["times"]))
	check_eq(bool(up["ok"]), bool(eco["ok"]), "level_up ok")
	check_eq(int(up["levels"]), int(eco["levels"]), "level_up levels")
	check_eq(int(st["gold"]), int(eco["gold_after"]), "level_up gold_after")
	check_eq(int(st["heroes"][String(eco["hero"])]["level"]), int(eco["level_after"]), "level_up level_after")

	# --- offline settlement, including gear rolls and RNG consumption ---
	var gear_sets: Array = []
	for s in tables["world"]["gear"]["sets"]:
		gear_sets.append(String(s["id"]))
	var gear_slots: Array = tables["world"]["gear"]["slots"]
	for row in vectors["offline"]:
		var s2: Dictionary = Economy.default_state(int(row["seed"]), int(row["now_ms"]))
		s2["cleared"] = int(row["cleared"])
		s2["max_cleared"] = int(row["cleared"])
		var rng2: RefCounted = Rng.new(int(row["seed"]))
		var reward: Dictionary = Offline.apply_offline(s2, int(row["now_ms"]) + int(row["away_ms"]), rng2, gear_sets, gear_slots)
		if bool(row["expect_null"]):
			check(reward.is_empty(), "offline %s returns null" % row["label"])
		else:
			for key in ["gold", "dew", "ticket", "gear", "smelted", "seconds", "away"]:
				check_eq(int(reward[key]), int(row[key]), "offline %s %s" % [row["label"], key])
			check_eq(bool(reward["capped"]), bool(row["capped"]), "offline %s capped" % row["label"])
			check_eq(rng2.state, int(row["rng_state_after"]), "offline %s rng state after" % row["label"])
			check_eq(int(s2["gold"]), int(row["gold_balance_after"]), "offline %s gold balance" % row["label"])
			check_eq(s2["gear"].size(), int(row["gear_owned_after"]), "offline %s gear owned" % row["label"])

	# --- bot curve subset: 12 hourly settlements + level-ups vs TS ---
	var bot: Dictionary = vectors["bot_curve_ts"]
	var bs: Dictionary = Economy.default_state(int(bot["seed"]), 0)
	bs["cleared"] = int(bot["cleared"])
	bs["max_cleared"] = int(bot["cleared"])
	var bot_rng: RefCounted = Rng.new(int(bot["seed"]))
	for point in bot["points"]:
		Offline.apply_offline(bs, int(point["hour"]) * 3600 * 1000, bot_rng, gear_sets, gear_slots)
		for hid in bs["team"]:
			if hid != null:
				Economy.level_up_hero(bs, String(hid), 100)
		check_eq(int(bs["gold"]), int(point["gold"]), "bot curve hour %d gold" % int(point["hour"]))
		check_eq(int(bs["dew"]), int(point["dew"]), "bot curve hour %d dew" % int(point["hour"]))
		check_eq(bs["gear"].size(), int(point["gear"]), "bot curve hour %d gear" % int(point["hour"]))
		var levels: Array = []
		for hid in bs["team"]:
			if hid != null:
				levels.append(int(bs["heroes"][String(hid)]["level"]))
		check_eq(levels, point["levels"].map(func(x: Variant) -> int: return int(x)), "bot curve hour %d levels" % int(point["hour"]))

	# --- save normalize subset ---
	var sv: Dictionary = vectors["save_normalize"]
	var normalized: Dictionary = SaveModel.normalize_subset(sv["input"], heroes_by_id, int(sv["now_ms"]))
	for key in sv["expect"].keys():
		if key == "heroes":
			check_eq(normalized["heroes"].keys(), sv["expect"]["heroes"].keys(), "save normalize hero ids")
			for hid in sv["expect"]["heroes"].keys():
				for field in sv["expect"]["heroes"][hid].keys():
					check_eq(int(normalized["heroes"][hid][field]), int(sv["expect"]["heroes"][hid][field]), "save normalize %s.%s" % [hid, field])
		elif key == "team":
			check_eq(normalized["team"], sv["expect"]["team"], "save normalize team")
		else:
			check_eq(int(normalized.get(key)), int(sv["expect"][key]), "save normalize %s" % key)

	# --- save store round-trip, backup, corruption quarantine ---
	var store: RefCounted = SaveStore.new("user://slice_tests")
	var state_a: Dictionary = Economy.default_state(7, 1000)
	state_a["gold"] = 4242
	check(store.write_save(state_a), "save write A")
	var state_b: Dictionary = Economy.default_state(7, 2000)
	state_b["gold"] = 9999
	check(store.write_save(state_b), "save write B (keeps A as backup)")
	check_eq(int(store.read_save()["gold"]), 9999, "save read B")
	var corrupt := FileAccess.open("user://slice_tests/save.json", FileAccess.WRITE)
	corrupt.store_string("{not json, tampered")
	corrupt.close()
	check_eq(int(store.read_save()["gold"]), 4242, "corrupt main save quarantined, backup A restored")
	check(FileAccess.file_exists("user://slice_tests/save.json.unreadable"), "unreadable save kept aside, not deleted")

	# --- battle slice determinism (NOT TS parity; gap is printed) ---
	var allies: Array = []
	for hid in ["h_yunjie", "h_puti", "h_yecha"]:
		var h: Dictionary = heroes_by_id[hid]
		allies.append(BattleSlice.make_ally(h, 1, 0, skills_by_id.get(String(h["active"]), {})))
	for h in tables["heroes"]:
		if allies.size() >= 5:
			break
		if not ["h_yunjie", "h_puti", "h_yecha"].has(String(h["id"])):
			allies.append(BattleSlice.make_ally(h, 1, 0, skills_by_id.get(String(h["active"]), {})))
	var enemies: Array = []
	for eid in ["e_xiaogui", "e_shanxiao", "e_huyao", "e_xiaogui", "e_shanxiao"]:
		enemies.append(BattleSlice.make_enemy(enemies_by_id[eid], 1))
	var r1: Dictionary = BattleSlice.run(allies, enemies, 99, 60.0)
	var r2: Dictionary = BattleSlice.run(allies, enemies, 99, 60.0)
	check_eq(r1, r2, "battle slice deterministic for fixed seed")
	print("battle slice (5v5 stage1 seed99): ", r1)
	print("TS battle target (stage3 seed99, default 3-hero team): ", vectors["battle_ts"])

	# --- data-table change takes effect without touching scenes ---
	var hero_copy: Dictionary = heroes_by_id["h_yunjie"].duplicate(true)
	var before: Dictionary = BattleSlice.make_ally(hero_copy, 1, 0, {})
	hero_copy["role"] = "striker"
	var after: Dictionary = BattleSlice.make_ally(hero_copy, 1, 0, {})
	check(int(after["atk"]) != int(before["atk"]), "editing heroes.json role changes unit stats in game")

	# --- autoteam subset ---
	var team: Array = Autoteam.best_team(tables["heroes"])
	check_eq(team.size(), 5, "autoteam picks five")
	var ids: Array = []
	for h in team:
		ids.append(String(h["id"]))
	print("autoteam slice pick: ", ids, " score=", Autoteam.team_score(team))

	print("checks=", checks, " failures=", failures.size())
	if failures.is_empty():
		print("ALL TESTS PASSED")
		quit(0)
	else:
		print("FAILURES: ", failures)
		quit(1)
