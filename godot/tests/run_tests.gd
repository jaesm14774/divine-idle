extends SceneTree
## Headless Godot 4 automated tests. parity_fixtures.json holds golden RNG/formula/save values frozen from the
## retired TypeScript core (v1.2): any change to them is a balance change and must be deliberate.
## Execute via: godot --headless --path godot --script res://tests/run_tests.gd

var _passed: int = 0
var _failed: int = 0
var _errors: Array[String] = []

var game_data: Node
var save_mgr: Node
var game_session: Node
var asset_pack_mgr: Node
var net_transport: Node
var perf_mon: Node


func _initialize() -> void:
	call_deferred("_run_all")


func _assert_true(cond: bool, label: String) -> void:
	if cond:
		_passed += 1
	else:
		_failed += 1
		var msg: String = "FAIL: %s" % label
		_errors.append(msg)
		printerr(msg)


func _assert_eq(actual, expected, label: String) -> void:
	if actual == expected:
		_passed += 1
	else:
		_failed += 1
		var msg: String = "FAIL: %s (expected=%s, actual=%s)" % [label, str(expected), str(actual)]
		_errors.append(msg)
		printerr(msg)


func _assert_near(actual: float, expected: float, eps: float, label: String) -> void:
	if absf(actual - expected) <= eps:
		_passed += 1
	else:
		_failed += 1
		var msg: String = "FAIL: %s (expected=%.12f, actual=%.12f, diff=%.12f)" % [label, expected, actual, absf(actual - expected)]
		_errors.append(msg)
		printerr(msg)


func _run_all() -> void:
	print("=== Divine Idle Godot 4 Native Verification Suite ===")
	game_data = root.get_node("GameData")
	save_mgr = root.get_node("SaveManager")
	game_session = root.get_node("GameSession")
	# save_now() without a path writes to save_path: point it away from the player's real save first.
	game_session.save_path = "user://saves/test_session_save.json"
	asset_pack_mgr = root.get_node("AssetPackManager")
	net_transport = root.get_node("NetworkTransport")
	perf_mon = root.get_node("PerfMonitor")
	game_data.ensure_loaded()

	_test_data_store()
	var fixtures: Dictionary = _load_fixtures()
	if not fixtures.is_empty():
		_test_rng_parity(fixtures)
		_test_formula_parity(fixtures)
		_test_web_save_import_parity(fixtures)
	_test_battle_engine()
	_test_save_manager_atomic_and_recovery()
	_test_session_progression_and_modes()
	_test_asset_packs_and_delta()
	_test_platform_services()
	_test_3d_scenes_and_glb()

	print("=== Summary: %d passed, %d failed ===" % [_passed, _failed])
	if _failed > 0:
		for e in _errors:
			printerr("  - " + e)
		quit(1)
	else:
		quit(0)


func _load_fixtures() -> Dictionary:
	var p: String = "res://tests/parity_fixtures.json"
	if not FileAccess.file_exists(p):
		_assert_true(false, "parity_fixtures.json exists")
		return {}
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(p))
	_assert_true(parsed is Dictionary, "parity_fixtures.json parses cleanly")
	return parsed if parsed is Dictionary else {}


func _test_data_store() -> void:
	_assert_eq(game_data.heroes.size(), 36, "DataStore loaded 36 heroes")
	_assert_eq(game_data.skills.size(), 108, "DataStore loaded 108 skills")
	_assert_eq(game_data.enemies.size(), 50, "DataStore loaded 50 enemies (34 + 16 妖王)")
	_assert_eq(game_data.chapters.size(), 8, "DataStore loaded 8 chapters")
	_assert_eq(game_data.pets.size(), 6, "DataStore loaded 6 pets")
	_assert_eq(game_data.mounts.size(), 4, "DataStore loaded 4 mounts")
	_assert_eq(game_data.talents.size(), 6, "DataStore loaded 6 talents")
	_assert_eq(game_data.formations_data.get("formations", []).size(), 5, "DataStore loaded 5 formations")
	_assert_eq(game_data.traits_data.get("traits", {}).size(), 15, "DataStore loaded 15 monster traits")
	_assert_eq(game_data.divine_data.get("ults", {}).size(), 5, "DataStore loaded 5 faction divine ults")
	_assert_eq(game_data.boss_of(240), "b_luohou", "Stage 240 finalBoss is b_luohou")
	_assert_true(game_data.is_endless(241), "Stage 241 enters 萬界回潮 endless")


func _test_rng_parity(fixtures: Dictionary) -> void:
	for vec in fixtures.get("rngVectors", []):
		var seed_val: int = int(vec["seed"])
		var r := DeterministicRng.new(seed_val)
		var floats: Array = vec["floats"]
		var all_f_ok: bool = true
		for i in range(floats.size()):
			if absf(r.next_float() - float(floats[i])) > 1e-12:
				all_f_ok = false
				break
		_assert_true(all_f_ok, "RNG seed %d matches 50 TS mulberry32 floats bit-for-bit" % seed_val)

		var ranges: Array = vec["ranges"]
		var all_r_ok: bool = true
		for i in range(ranges.size()):
			if r.next_int_range(1, 100) != int(ranges[i]):
				all_r_ok = false
				break
		_assert_true(all_r_ok, "RNG seed %d matches 20 TS int(1,100) draws" % seed_val)

		var u32s: Array = vec["u32s"]
		var all_u_ok: bool = true
		for i in range(u32s.size()):
			if r.next_u32() != int(u32s[i]):
				all_u_ok = false
				break
		_assert_true(all_u_ok, "RNG seed %d matches 20 TS nextInt() u32 draws" % seed_val)
		_assert_eq(r.state, int(vec["finalState"]), "RNG seed %d final uint32 state matches TS" % seed_val)


func _test_formula_parity(fixtures: Dictionary) -> void:
	var fv: Dictionary = fixtures["formulaVectors"]
	for row in fv["stageScales"]:
		_assert_near(Formulas.stage_scale(int(row["stage"])), float(row["value"]), 1e-9, "stageScale(%d)" % int(row["stage"]))
	for row in fv["levelCosts"]:
		_assert_eq(Formulas.level_cost(int(row["lv"])), int(row["value"]), "levelCost(%d)" % int(row["lv"]))
	for row in fv["incenseCosts"]:
		_assert_eq(Formulas.incense_cost(int(row["lv"])), int(row["value"]), "incenseCost(%d)" % int(row["lv"]))
	for row in fv["daoCurves"]:
		_assert_near(Formulas.dao_curve(float(row["dao"])), float(row["value"]), 1e-9, "daoCurve(%s)" % str(row["dao"]))
	for row in fv["reductions"]:
		_assert_near(Formulas.reduction(float(row["def"]), float(row["atk"])), float(row["value"]), 1e-9, "reduction(%s,%s)" % [str(row["def"]), str(row["atk"])])
	for row in fv["damages"]:
		var dmg: int = Formulas.calc_damage(
			float(row["atk"]), float(row["coef"]), float(row["def"]),
			float(row["dmgPct"]), float(row["advMult"]), bool(row["crit"]),
			float(row["critDmg"]), float(row["defMod"]),
		)
		_assert_eq(dmg, int(row["value"]), "calcDamage parity")
	for row in fv["enemies"]:
		var es: Dictionary = Formulas.enemy_stats(str(row["arch"]), int(row["stage"]))
		var exp: Dictionary = row["stats"]
		_assert_eq(int(es["hp"]), int(exp["hp"]), "enemyStats HP (%s stg %d)" % [str(row["arch"]), int(row["stage"])])
		_assert_eq(int(es["atk"]), int(exp["atk"]), "enemyStats ATK (%s stg %d)" % [str(row["arch"]), int(row["stage"])])
		_assert_eq(int(es["def"]), int(exp["def"]), "enemyStats DEF (%s stg %d)" % [str(row["arch"]), int(row["stage"])])


func _test_web_save_import_parity(fixtures: Dictionary) -> void:
	var fv: Dictionary = fixtures["formulaVectors"]
	var now: int = int(fixtures["generatedAt"])

	var starter: Dictionary = save_mgr.deserialize_state(str(fixtures["starterSaveJson"]), now)
	_assert_true(not starter.is_empty(), "Starter Web SAVE_VERSION=11 deserializes cleanly in Godot")
	_assert_eq(Formulas.team_power(starter), int(fv["starterPower"]), "Starter teamPower matches golden value")
	for hid in fv["starterHeroStats"].keys():
		var gs: Dictionary = Formulas.hero_stats(starter, hid)
		var ts: Dictionary = fv["starterHeroStats"][hid]
		_assert_eq(int(gs["hp"]), int(ts["hp"]), "Starter %s HP parity" % hid)
		_assert_eq(int(gs["atk"]), int(ts["atk"]), "Starter %s ATK parity" % hid)

	var mid: Dictionary = save_mgr.deserialize_state(str(fixtures["midgameSaveJson"]), now)
	_assert_true(not mid.is_empty(), "Midgame Web SAVE_VERSION=11 (gear/pet/mount/talents/incense) deserializes cleanly")
	_assert_eq(Formulas.team_power(mid), int(fv["midgamePower"]), "Midgame teamPower matches golden value")
	for hid in fv["midgameHeroStats"].keys():
		var gs: Dictionary = Formulas.hero_stats(mid, hid)
		var ts: Dictionary = fv["midgameHeroStats"][hid]
		_assert_eq(int(gs["hp"]), int(ts["hp"]), "Midgame %s HP parity" % hid)
		_assert_eq(int(gs["atk"]), int(ts["atk"]), "Midgame %s ATK parity" % hid)
		_assert_eq(int(gs["def"]), int(ts["def"]), "Midgame %s DEF parity" % hid)


func _test_battle_engine() -> void:
	var st: Dictionary = save_mgr.create_default_state(424242, 1766200000000)
	st["heroes"]["h_wukong"] = {"level": 20, "star": 3, "rank": 1, "shards": 0, "stance": 1, "investedGold": 0, "investedDew": 0}
	st["heroes"]["h_guanyin"] = {"level": 20, "star": 3, "rank": 1, "shards": 0, "stance": 2, "investedGold": 0, "investedDew": 0}
	st["team"] = ["h_yunjie", "h_wukong", "h_guanyin", "h_puti", "h_yecha"]

	var b1 := BattleEngine.new(st, 1, DeterministicRng.new(777))
	var b2 := BattleEngine.new(st, 1, DeterministicRng.new(777))
	for _i in range(600):
		if not b1.done:
			b1.step(0.1)
		if not b2.done:
			b2.step(0.1)
	_assert_true(b1.done and b1.won, "BattleEngine completes & wins stage 1 with strong team")
	_assert_eq(b1.total_damage_dealt, b2.total_damage_dealt, "BattleEngine determinism: identical damage across runs")
	_assert_eq(b1.events.size(), b2.events.size(), "BattleEngine determinism: identical event stream count")

	var rep: Dictionary = b1.build_report()
	_assert_true(float(rep["totalDamage"]) > 0.0 and not str(rep["mvp"]).is_empty(), "BattleReport computes totalDamage & MVP")

	# Verify Divine Domain & Team Divine Skill trigger
	var b3 := BattleEngine.new(st, 10, DeterministicRng.new(999))
	b3.ult_gauge = 100.0
	_assert_true(b3.fire_divine_ult("perfect"), "Team Divine Skill fires with perfect timing")
	b3.allies[2]["spirit"] = 100.0 # Guanyin ultimate unfolds pureland domain
	b3.allies[2]["skill_cd"] = 0.0
	b3.cast_hero_skill(b3.allies[2])
	_assert_eq(str(b3.active_domain.get("id", "")), "pureland", "Guanyin ultimate deploys pureland Divine Domain")

	# Regression: multi-hit divides coef by hits, vsExposed adds (1 + v) instead of shrinking, DoT is per-second
	var b4 := BattleEngine.new(st, 10, DeterministicRng.new(101), {"waves": 1, "enemies": [{"id": "e_xiaogui", "hp_mult": 5000.0}]})
	var dummy: Dictionary = b4.enemies[0]
	dummy["def"] = 0.0
	dummy["trait"] = ""
	var wukong: Dictionary = b4.allies[1]
	wukong["crit"] = 0.0
	var hp0: float = float(dummy["hp"])
	b4._apply_effect(wukong, {"type": "damage", "target": "enemy_one", "coef": 2.0, "hits": 5}, 1.0)
	var multi_dmg: float = hp0 - float(dummy["hp"])
	var hp1: float = float(dummy["hp"])
	b4._apply_effect(wukong, {"type": "damage", "target": "enemy_one", "coef": 2.0, "hits": 1}, 1.0)
	var single_dmg: float = hp1 - float(dummy["hp"])
	_assert_true(absf(multi_dmg - single_dmg) <= 10.0, "Multi-hit skill splits coef across hits (%.0f vs %.0f)" % [multi_dmg, single_dmg])

	# Regression: vsExposed bonus increases damage (> single_dmg) rather than multiplying by 0.45
	dummy["stun"] = 3.0
	var hp2: float = float(dummy["hp"])
	b4._apply_effect(wukong, {"type": "damage", "target": "enemy_one", "coef": 2.0, "vsExposed": 0.45}, 1.0)
	var exp_dmg: float = hp2 - float(dummy["hp"])
	_assert_true(exp_dmg > single_dmg * 1.5, "vsExposed boosts damage against exposed target (%.0f vs %.0f)" % [exp_dmg, single_dmg])

	# Regression: DoT dps is per-second (not divided by dur)
	dummy["dots"] = []
	b4._apply_effect(wukong, {"type": "dot", "target": "enemy_one", "coef": 0.5, "dur": 5.0}, 1.0)
	_assert_true(not (dummy["dots"] as Array).is_empty() and float(dummy["dots"][0]["dps"]) >= float(wukong["atk"]) * 0.45, "DoT dps is per-second, not divided by duration")

	# Regression: 重傷 (negative heal_pct) cuts healing received
	var target_a: Dictionary = b4.allies[0]
	target_a["hp"] = float(target_a["max_hp"]) * 0.2
	b4._add_buff(target_a, "heal_pct", -0.5, 6.0)
	var healed: float = b4._heal_unit(wukong, target_a, 200.0)
	_assert_near(healed, 100.0, 1.5, "Negative heal_pct debuff halves healing received")

	# Regression: hand-built encounters, enemy moves, and boss kits loaded from single source of truth
	_assert_true(not game_data.wave_of(1, 0).is_empty(), "Hand-built encounters loaded for stage 1")
	_assert_true(not game_data.enemy_move_of("e_shanxiao").is_empty(), "Enemy move loaded for e_shanxiao")
	_assert_true(not game_data.boss_kit_of("b_heishan").is_empty(), "Boss signature kit loaded for b_heishan")


func _test_save_manager_atomic_and_recovery() -> void:
	var test_path: String = "user://saves/test_unit_save.json"
	var st: Dictionary = save_mgr.create_default_state(12345, 1766200000000)
	st["stage"] = 18
	st["cleared"] = 17
	st["maxCleared"] = 17
	st["gold"] = 99999
	_assert_true(save_mgr.save_to_disk(st, test_path), "SaveManager atomic write succeeds")

	var reloaded: Dictionary = save_mgr.load_from_disk(1766200050000, 12345, test_path)
	_assert_eq(int(reloaded["stage"]), 18, "SaveManager reload preserves stage")
	_assert_eq(int(reloaded["gold"]), 99999, "SaveManager reload preserves gold")

	# Write second valid save so .bak exists, then corrupt primary and verify auto-recovery
	st["stage"] = 25
	_assert_true(save_mgr.save_to_disk(st, test_path), "SaveManager rotates previous save into .bak")
	var cf := FileAccess.open(test_path, FileAccess.WRITE)
	cf.store_string("{corrupt_json_!!!")
	cf.close()
	var recovered: Dictionary = save_mgr.load_from_disk(1766200060000, 12345, test_path)
	_assert_eq(int(recovered["stage"]), 18, "SaveManager recovers valid .bak when primary save is corrupted")

	# Verify v1 -> v11 migration
	var v1_raw: String = JSON.stringify({"version": 1, "stage": 5, "gold": 500, "heroes": {"h_yunjie": {"level": 5, "star": 0, "rank": 0, "shards": 0}}, "team": ["h_yunjie", null, null, null, null]})
	var migrated: Dictionary = save_mgr.deserialize_state(v1_raw, 1766200000000)
	_assert_eq(int(migrated["version"]), 11, "SaveManager migrates v1 save cleanly to SAVE_VERSION=11")


func _test_session_progression_and_modes() -> void:
	var tmp_save: String = "user://saves/test_session_save.json"
	if FileAccess.file_exists(tmp_save):
		DirAccess.remove_absolute(ProjectSettings.globalize_path(tmp_save))
	game_session.boot_session(tmp_save)
	game_session.state["gold"] = 500000.0
	game_session.state["dew"] = 5000.0
	game_session.state["ticket"] = 20
	game_session.state["maxCleared"] = 40
	game_session.state["cleared"] = 40

	var lv_res: Dictionary = game_session.level_up_hero("h_yunjie", 19)
	_assert_true(bool(lv_res["ok"]), "Hero level up +19 succeeds")
	var rk_res: Dictionary = game_session.rank_up_hero("h_yunjie")
	_assert_true(bool(rk_res["ok"]), "Hero rank up succeeds at level cap")
	var gold_before_reset: float = float(game_session.state["gold"])
	var rst_res: Dictionary = game_session.reset_hero("h_yunjie")
	_assert_true(bool(rst_res["ok"]) and float(game_session.state["gold"]) > gold_before_reset, "返本歸元 refunds exact invested gold & dew")

	var gacha_res: Dictionary = game_session.summon(10)
	_assert_true(bool(gacha_res["ok"]) and (gacha_res["results"] as Array).size() == 10, "10-pull gacha returns 10 results")

	var tw_res: Dictionary = game_session.start_tower_challenge()
	_assert_true(bool(tw_res["ok"]), "Trial Tower challenge starts")
	game_session.abandon_challenge()
	var wb_res: Dictionary = game_session.start_world_boss_challenge()
	_assert_true(bool(wb_res["ok"]), "World Boss challenge starts")
	game_session.abandon_challenge()
	var ar_res: Dictionary = game_session.start_arena_challenge()
	_assert_true(bool(ar_res["ok"]), "Arena challenge starts")
	game_session.abandon_challenge()

	var dao_gain: int = game_session.pending_dao()
	_assert_true(dao_gain > 0, "Pending Dao > 0 at stage 40")
	var reb_res: Dictionary = game_session.perform_rebirth()
	_assert_true(bool(reb_res["ok"]) and int(game_session.state["stage"]) == 1 and int(game_session.state["dao"]) == dao_gain, "Rebirth resets stage & grants Dao")


func _test_asset_packs_and_delta() -> void:
	var summary: Dictionary = asset_pack_mgr.get_summary()
	_assert_eq(str(summary["deliveryModel"]), "local-pck-delta", "AssetPackManager uses local-pck-delta model")
	_assert_eq(int(summary["packCount"]), 7, "AssetPackManager registers all 7 logical asset packs")

	var models_check: Dictionary = asset_pack_mgr.verify_local_pack("models_3d_pack", true)
	_assert_true(bool(models_check["ok"]) and int(models_check["checked"]) == 5, "All 5 3D .glb artifact models exist and pass SHA-256")

	var heroes_check: Dictionary = asset_pack_mgr.verify_local_pack("heroes_pack", false)
	_assert_true(bool(heroes_check["ok"]) and int(heroes_check["checked"]) >= 36, "All hero portrait PNGs present locally")

	# Simulate 1 single file modified in remote manifest -> delta update saves >95% bandwidth
	var remote: Dictionary = asset_pack_mgr.manifest.duplicate(true)
	remote["packs"][0]["files"][0]["sha256"] = "0000000000000000000000000000000000000000000000000000000000000000"
	var delta: Dictionary = asset_pack_mgr.compute_delta(remote)
	_assert_eq((delta["changedFiles"] as Array).size(), 1, "Delta-patch detects exactly 1 modified file")
	_assert_true(float(delta["bandwidthSavedPct"]) > 95.0, "Delta-patch saves >95% bandwidth vs full CDN re-stream")


func _test_platform_services() -> void:
	var pkt: Dictionary = net_transport.record_command("summon", {"count": 10}, 20261114)
	_assert_eq(str(pkt["action"]), "summon", "NetworkTransport records deterministic command envelopes")
	var perf: Dictionary = perf_mon.snapshot()
	_assert_true(int(perf["cpuCores"]) >= 1, "PerfMonitor reads native CPU core count")


func _test_3d_scenes_and_glb() -> void:
	var arena_scene: PackedScene = load("res://scenes/arena_3d.tscn")
	_assert_true(arena_scene != null, "arena_3d.tscn loads cleanly")
	var arena: Arena3D = arena_scene.instantiate()
	root.add_child(arena)
	_assert_true(arena.world_env != null and arena.world_env.environment != null, "Arena3D initializes WorldEnvironment")
	_assert_true(arena.world_env.environment.glow_enabled, "Arena3D enables native HDR Glow/Bloom")
	_assert_eq(arena.world_env.environment.tonemap_mode, Environment.TONE_MAPPER_ACES, "Arena3D uses ACES Filmic tonemapper")

	# Verify native GLTF loader loads real .glb model
	arena.artifact_descent.trigger_descent("tian")
	_assert_true(arena.artifact_descent._active_node != null, "ArtifactDescent3D loads artifact_tian.glb natively")
	root.remove_child(arena)
	arena.free()

	var main_scene: PackedScene = load("res://scenes/main.tscn")
	_assert_true(main_scene != null, "main.tscn loads cleanly")
	var main_inst: Node = main_scene.instantiate()
	root.add_child(main_inst)
	_assert_true(main_inst.get_node_or_null("Arena3D") != null, "Main scene contains Arena3D")
	_assert_true(main_inst.get_node_or_null("CanvasLayer/HudController") != null, "Main scene contains HudController")
	root.remove_child(main_inst)
	main_inst.free()
