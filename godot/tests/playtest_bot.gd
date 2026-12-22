extends SceneTree
## Headless auto-playtest bot for the Godot 4 native core.
## Plays every hero, force-casts every skill, fuzzes the GameSession API for hours of simulated play
## and checks invariants on every battle step. Any violation (or engine SCRIPT ERROR) fails the run.
## Run: godot --headless --path godot --script res://tests/playtest_bot.gd [-- --hours=2 --seed=7]

const TMP_SAVE: String = "user://saves/playtest_bot.json"

var _problems: Array[String] = []
var _stats: Dictionary = {}
var _hours: float = 2.0
var _pacing_only: bool = false
var _autopilot_rebirth: bool = false
var _seed: int = 7
var _gd: Node
var _gs: Node
var _sm: Node


func _initialize() -> void:
	call_deferred("_run")


func _bump(key: String, n: int = 1) -> void:
	_stats[key] = int(_stats.get(key, 0)) + n


func _problem(msg: String) -> void:
	_bump("problems")
	if _problems.size() < 60 and not _problems.has(msg):
		_problems.append(msg)
		printerr("PROBLEM: " + msg)


func _fresh_state() -> Dictionary:
	return _sm.create_default_state(20261114 + _seed, 1_800_000_000_000)


func _grant(state: Dictionary, hero_id: String, level: int, rank: int, star: int) -> void:
	state["heroes"][hero_id] = {"level": level, "star": star, "rank": rank, "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}


func _check_unit(b: BattleEngine, u: Dictionary, ctx: String) -> void:
	var hp: float = float(u["hp"])
	var mx: float = float(u["max_hp"])
	if is_nan(hp) or is_inf(hp) or is_nan(mx) or is_inf(mx):
		_problem("%s: NaN/inf hp on %s" % [ctx, str(u["name"])])
		return
	if hp < 0.0:
		_problem("%s: negative hp %.1f on %s" % [ctx, hp, str(u["name"])])
	if hp > mx + 0.01:
		_problem("%s: hp %.1f > max %.1f on %s" % [ctx, hp, mx, str(u["name"])])
	if bool(u["alive"]) and hp <= 0.0:
		_problem("%s: alive with hp<=0 on %s" % [ctx, str(u["name"])])
	if (not bool(u["alive"])) and hp > 0.0 and float(u.get("revive_pending", -1.0)) <= 0.0:
		_problem("%s: dead but hp>0 on %s" % [ctx, str(u["name"])])
	for sh in u["shields"]:
		if float(sh["amt"]) < 0.0 or is_nan(float(sh["amt"])):
			_problem("%s: bad shield on %s" % [ctx, str(u["name"])])
	for k in ["skill_cd", "atk_cd", "stun", "silence", "taunt", "spirit"]:
		if u.has(k):
			var v: float = float(u[k])
			if is_nan(v) or is_inf(v) or v < -0.001:
				_problem("%s: bad %s=%s on %s" % [ctx, k, str(v), str(u["name"])])
	if float(u.get("spirit", 0.0)) > 100.01:
		_problem("%s: spirit>100 on %s" % [ctx, str(u["name"])])
	if is_nan(float(u["atk"])) or float(u["atk"]) <= 0.0:
		_problem("%s: atk invalid %s on %s" % [ctx, str(u["atk"]), str(u["name"])])


func _check_battle(b: BattleEngine, ctx: String) -> void:
	for u in b.allies:
		_check_unit(b, u, ctx)
	for e in b.enemies:
		_check_unit(b, e, ctx)
	if b.ult_gauge < -0.001 or b.ult_gauge > 100.01 or is_nan(b.ult_gauge):
		_problem("%s: ult gauge out of range %s" % [ctx, str(b.ult_gauge)])


func _run_battle(state: Dictionary, stage: int, ctx: String, setup: Dictionary = {}, max_steps: int = 2400) -> BattleEngine:
	var rng := DeterministicRng.new(1234 + stage)
	var b := BattleEngine.new(state, stage, rng, setup)
	var steps: int = 0
	while not b.done and steps < max_steps:
		b.step(0.1)
		steps += 1
		if steps % 5 == 0:
			_check_battle(b, ctx)
	if not b.done:
		_problem("%s: battle never ended after %d steps (t=%.1f limit=%.1f)" % [ctx, steps, b.elapsed, b.time_limit])
	_bump("battles")
	_bump("battle_steps", steps)
	for ev in b.events:
		_bump("ev_" + str(ev.get("type", "?")))
	return b


func _run() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--hours="):
			_hours = float(a.substr(8))
		elif a.begins_with("--seed="):
			_seed = int(a.substr(7))
		elif a == "--pacing":
			_pacing_only = true
		elif a == "--rebirth":
			_autopilot_rebirth = true
	_gd = root.get_node("GameData")
	_gs = root.get_node("GameSession")
	_sm = root.get_node("SaveManager")
	_gd.ensure_loaded()
	# Never touch the player's real save.
	_gs.save_path = TMP_SAVE
	_gs.boot_session(TMP_SAVE)
	print("=== Divine Idle playtest bot (hours=%.1f seed=%d) ===" % [_hours, _seed])

	if _pacing_only: # quick balance loop: only the stage-per-hour autopilot
		_scenario_autopilot()
		print("=== Playtest: %d problem(s) ===" % _problems.size())
		quit(1 if not _problems.is_empty() else 0)
		return
	_scenario_every_hero()
	_scenario_every_skill()
	_scenario_stances()
	_scenario_boss_and_traits()
	_scenario_autopilot()
	_scenario_session_fuzz()
	_scenario_modes()

	print("--- stats ---")
	var keys: Array = _stats.keys()
	keys.sort()
	for k in keys:
		print("  %s = %s" % [k, str(_stats[k])])
	print("=== Playtest: %d problem(s) ===" % _problems.size())
	for p in _problems:
		print("  - " + p)
	DirAccess.remove_absolute(ProjectSettings.globalize_path(TMP_SAVE))
	quit(1 if _problems.size() > 0 else 0)


# ---------------------------------------------------------------- scenarios

func _scenario_every_hero() -> void:
	print("[1/6] every hero leads a team across 3 stage tiers")
	var filler: Array = ["h_yunjie", "h_puti", "h_yecha", "h_danlu"]
	for h in _gd.heroes:
		var hid: String = str(h["id"])
		for stg in [3, 25, 70]:
			var st: Dictionary = _fresh_state()
			_grant(st, hid, 10 + stg, mini(9, stg / 12), 1)
			var team: Array = [hid]
			for f in filler:
				if f != hid and _gd.hero_by_id.has(f) and team.size() < 5:
					_grant(st, f, 10 + stg, mini(9, stg / 12), 0)
					team.append(f)
			while team.size() < 5:
				team.append(null)
			st["team"] = team
			var b: BattleEngine = _run_battle(st, stg, "hero %s @%d" % [hid, stg])
			var casts: int = 0
			for ev in b.events:
				if str(ev.get("type", "")) == "cast" and str(ev.get("hero_id", "")) == hid:
					casts += 1
			if stg == 25 and casts == 0 and b.elapsed > 8.0:
				_problem("hero %s never cast a skill in %.1fs @25" % [hid, b.elapsed])


func _mk_dummy_battle(hero_id: String, extra_heroes: Array = []) -> BattleEngine:
	var st: Dictionary = _fresh_state()
	_grant(st, hero_id, 40, 2, 0)
	var team: Array = [hero_id]
	for x in extra_heroes:
		_grant(st, str(x), 40, 2, 0)
		team.append(str(x))
	for x in ["h_yunjie", "h_puti", "h_yecha", "h_danlu"]:
		if team.size() < 5 and not team.has(x):
			_grant(st, x, 40, 2, 0)
			team.append(x)
	st["team"] = team
	var rng := DeterministicRng.new(99)
	var bb := BattleEngine.new(st, 18, rng, {"waves": 1})
	# Tough dummies: nothing dies mid-cast, so every effect can be observed in isolation.
	for e in bb.enemies:
		e["hp"] = 1.0e9
		e["max_hp"] = 1.0e9
		e["trait"] = ""
	return bb


func _unit_of(b: BattleEngine, hid: String) -> Dictionary:
	for u in b.allies:
		if str(u["id"]) == hid:
			return u
	return {}


func _scenario_every_skill() -> void:
	print("[2/6] force-cast every active + ultimate skill and verify each effect landed")
	for h in _gd.heroes:
		var hid: String = str(h["id"])
		for kind in ["active", "ultimate"]:
			var sk: Dictionary = _gd.skill_by_id.get(str(h[kind]), {})
			if sk.is_empty():
				_problem("hero %s has no %s skill %s" % [hid, kind, str(h[kind])])
				continue
			var b: BattleEngine = _mk_dummy_battle(hid)
			var u: Dictionary = _unit_of(b, hid)
			# Hurt the team a bit so heals / lowhp targets are meaningful.
			for a in b.allies:
				a["hp"] = float(a["max_hp"]) * 0.6
			var foes_hp_before: Dictionary = {}
			for e in b.enemies:
				foes_hp_before[int(e["uid"])] = float(e["hp"])
			var ally_hp_before: Dictionary = {}
			for a in b.allies:
				ally_hp_before[int(a["uid"])] = float(a["hp"])
			if kind == "ultimate":
				u["spirit"] = 100.0
			u["skill_cd"] = 0.0
			b.cast_hero_skill(u)
			_check_battle(b, "cast %s" % str(sk["id"]))
			_bump("skills_cast")
			for ef in sk.get("effects", []):
				_verify_effect(b, u, sk, ef, foes_hp_before, ally_hp_before)
			if kind == "ultimate" and float(u["spirit"]) >= 100.0:
				_problem("ultimate %s did not consume spirit" % str(sk["id"]))
			var resets_on_kill: bool = false
			for ef2 in sk.get("effects", []):
				if bool(ef2.get("resetOnKill", false)):
					resets_on_kill = true
			var someone_died: bool = b.enemies.any(func(e): return not bool(e["alive"]))
			if float(u["skill_cd"]) <= 0.0 and not (resets_on_kill and someone_died):
				_problem("skill %s did not enter cooldown" % str(sk["id"]))


func _verify_effect(b: BattleEngine, u: Dictionary, sk: Dictionary, ef: Dictionary, foes_before: Dictionary, allies_before: Dictionary) -> void:
	var sid: String = str(sk["id"])
	var t: String = str(ef.get("type", ""))
	var tgt: String = str(ef.get("target", ""))
	var any_foe_hurt: bool = false
	var any_foe_state: bool = false
	for e in b.enemies:
		var after_pool: float = float(e["hp"])
		for shd in e["shields"]:
			after_pool += float(shd["amt"])
		if after_pool < float(foes_before.get(int(e["uid"]), 0.0)) - 0.001 or not bool(e["alive"]):
			any_foe_hurt = true
		if float(e["stun"]) > 0.0 or float(e["silence"]) > 0.0 or not (e["dots"] as Array).is_empty() or not (e["buffs"] as Array).is_empty() or not (e["shields"] as Array).is_empty():
			any_foe_state = true
	var any_ally_healed: bool = false
	var any_ally_shield: bool = false
	var any_ally_buff: bool = false
	for a in b.allies:
		if float(a["hp"]) > float(allies_before.get(int(a["uid"]), 0.0)) + 0.001:
			any_ally_healed = true
		if not (a["shields"] as Array).is_empty():
			any_ally_shield = true
		if not (a["buffs"] as Array).is_empty():
			any_ally_buff = true
	match t:
		"damage":
			if not any_foe_hurt and not b.events.any(func(ev): return str(ev.get("type", "")) == "dodge"):
				_problem("skill %s: damage effect (%s) hurt nobody" % [sid, tgt])
		"heal":
			if not any_ally_healed:
				_problem("skill %s: heal effect healed nobody" % sid)
		"shield":
			if not any_ally_shield:
				_problem("skill %s: shield effect left no shield" % sid)
		"stun", "silence", "dot", "debuff":
			if not any_foe_state:
				_problem("skill %s: %s effect applied no state to enemies" % [sid, t])
		"buff":
			if not any_ally_buff:
				_problem("skill %s: buff effect (%s %s) left no buff" % [sid, tgt, str(ef.get("stat", ""))])
		"taunt":
			if float(u["taunt"]) <= 0.0:
				_problem("skill %s: taunt not applied" % sid)
		"revive":
			if float(u["revive_dur"]) <= 0.0:
				_problem("skill %s: revive window not armed" % sid)
		"domain":
			if b.active_domain.is_empty():
				_problem("skill %s: domain not opened" % sid)


func _scenario_stances() -> void:
	print("[3/6] all 12 stances x 2 awakening tiers in live battles")
	var builds: Dictionary = _gd.stances_data.get("heroBuilds", {})
	for hid in builds.keys():
		if not _gd.hero_by_id.has(hid):
			_problem("stance table references unknown hero %s" % str(hid))
			continue
		for idx in [1, 2]:
			for star in [0, 1, 3]:
				var st: Dictionary = _fresh_state()
				_grant(st, str(hid), 45, 2, star)
				st["heroes"][str(hid)]["stance"] = idx
				var team: Array = [hid]
				for x in ["h_yunjie", "h_puti", "h_yecha", "h_danlu"]:
					if team.size() < 5 and x != hid:
						_grant(st, x, 45, 2, 0)
						team.append(x)
				st["team"] = team
				_run_battle(st, 30, "stance %s#%d star%d" % [str(hid), idx, star])


func _scenario_boss_and_traits() -> void:
	print("[4/6] every chapter boss, boss phases, every enemy trait, every formation / focus policy")
	for stg in [10, 20, 30, 60, 90, 120, 150, 180, 210, 240, 250, 300]:
		var st: Dictionary = _fresh_state()
		var power_lv: int = clampi(stg / 2, 10, 120)
		for hid in ["h_yunjie", "h_puti", "h_yecha", "h_danlu", "h_chiyan"]:
			_grant(st, hid, power_lv, mini(9, power_lv / 20), 2)
		st["team"] = ["h_yunjie", "h_puti", "h_yecha", "h_danlu", "h_chiyan"]
		var b: BattleEngine = _run_battle(st, stg, "boss stage %d" % stg)
		if _gd.is_boss_stage(stg) and b.enemies.is_empty():
			_problem("boss stage %d spawned no enemies" % stg)
	for fm in _gd.formations_data.get("formations", []):
		for focus in ["front", "back", "weak", "threat"]:
			var st2: Dictionary = _fresh_state()
			for hid in ["h_yunjie", "h_puti", "h_yecha", "h_danlu", "h_chiyan"]:
				_grant(st2, hid, 40, 2, 0)
			st2["team"] = ["h_yunjie", "h_puti", "h_yecha", "h_danlu", "h_chiyan"]
			st2["formation"] = str(fm["id"])
			st2["tactic"]["focus"] = focus
			_run_battle(st2, 22, "formation %s/%s" % [str(fm["id"]), focus])
	# Every enemy at every chapter via custom enemy lists.
	for e in _gd.enemies:
		var st3: Dictionary = _fresh_state()
		for hid in ["h_yunjie", "h_puti", "h_yecha", "h_danlu", "h_chiyan"]:
			_grant(st3, hid, 60, 3, 1)
		st3["team"] = ["h_yunjie", "h_puti", "h_yecha", "h_danlu", "h_chiyan"]
		var setup: Dictionary = {"enemies": [{"id": str(e["id"])}, {"id": str(e["id"])}, {"id": str(e["id"])}], "waves": 1}
		_run_battle(st3, 40, "enemy %s" % str(e["id"]), setup)


func _fuzz_action(rng: RandomNumberGenerator) -> void:
	var st: Dictionary = _gs.state
	var heroes: Array = (st["heroes"] as Dictionary).keys()
	var r: int = rng.randi() % 22
	var hid: String = str(heroes[rng.randi() % heroes.size()])
	match r:
		0: _gs.level_up_hero(hid, 1 + rng.randi() % 10)
		1: _gs.rank_up_hero(hid)
		2: _gs.star_up_hero(hid)
		3: _gs.set_hero_stance(hid, rng.randi() % 3)
		4: _gs.toggle_team_member(hid)
		5: _gs.bulk_upgrade_team()
		6: _gs.summon(1 if rng.randf() < 0.6 else 10)
		7: _gs.quick_patrol()
		8: _gs.perform_rebirth()
		9: _gs.upgrade_talent(str(_gd.talents[rng.randi() % _gd.talents.size()]["id"]))
		10: _gs.offer_incense()
		11: _gs.claim_daily_signin()
		12: _gs.start_tower_challenge()
		13: _gs.start_dungeon_challenge(str(_gd.balance["dungeons"][rng.randi() % _gd.balance["dungeons"].size()]["id"]))
		14: _gs.start_world_boss_challenge()
		15: _gs.start_arena_challenge()
		16: _gs.abandon_challenge()
		17: _gs.reset_hero(hid)
		18:
			st["autoPush"] = rng.randf() < 0.7
		19:
			st["formation"] = str(_gd.formations_data["formations"][rng.randi() % _gd.formations_data["formations"].size()]["id"])
		20:
			st["tactic"]["focus"] = ["front", "back", "weak", "threat"][rng.randi() % 4]
		21:
			if _gs.battle != null:
				_gs.battle.manual_cast_hero(hid)
				if _gs.battle.ult_gauge >= 100.0:
					_gs.battle.fire_divine_ult(["miss", "good", "perfect", "auto"][rng.randi() % 4])


func _check_session(ctx: String) -> void:
	var st: Dictionary = _gs.state
	for k in ["gold", "dew", "ticket", "dao"]:
		var v: float = float(st[k])
		if is_nan(v) or is_inf(v) or v < 0.0:
			_problem("%s: currency %s invalid (%s)" % [ctx, k, str(v)])
	var team: Array = st["team"]
	if team.size() != 5:
		_problem("%s: team size %d" % [ctx, team.size()])
	var filled: int = 0
	var seen: Dictionary = {}
	for m in team:
		if m != null:
			filled += 1
			if not (st["heroes"] as Dictionary).has(m):
				_problem("%s: team holds unowned hero %s" % [ctx, str(m)])
			if seen.has(m):
				_problem("%s: duplicate hero in team %s" % [ctx, str(m)])
			seen[m] = true
	if filled == 0:
		_problem("%s: empty team" % ctx)
	if int(st["stage"]) < 1:
		_problem("%s: stage < 1" % ctx)
	if int(st["cleared"]) > int(st["maxCleared"]):
		_problem("%s: cleared %d > maxCleared %d" % [ctx, int(st["cleared"]), int(st["maxCleared"])])
	if int(st["stage"]) > int(st["cleared"]) + 1 and bool(st["autoPush"]):
		_problem("%s: stage %d jumped past cleared+1 (%d)" % [ctx, int(st["stage"]), int(st["cleared"])])
	for hid in (st["heroes"] as Dictionary).keys():
		var h: Dictionary = st["heroes"][hid]
		if int(h["level"]) > Formulas.rank_level_cap(int(h["rank"])):
			_problem("%s: %s level %d exceeds rank cap" % [ctx, str(hid), int(h["level"])])
		if int(h["star"]) > 5 or int(h["rank"]) > 9 or int(h["shards"]) < 0:
			_problem("%s: %s star/rank/shards out of range" % [ctx, str(hid)])
	var gear_uids: Dictionary = {}
	for g in st["gear"]:
		if gear_uids.has(int(g["uid"])):
			_problem("%s: duplicate gear uid %d" % [ctx, int(g["uid"])])
		gear_uids[int(g["uid"])] = true
	var used: Dictionary = {}
	for hid in (st["equipped"] as Dictionary).keys():
		for sl in st["equipped"][hid].keys():
			var uid: int = int(st["equipped"][hid][sl])
			if used.has(uid):
				_problem("%s: gear uid %d equipped twice" % [ctx, uid])
			used[uid] = true
			if uid > 0 and not gear_uids.has(uid):
				_problem("%s: equipped gear uid %d missing from inventory" % [ctx, uid])
	if _gs.battle == null:
		_problem("%s: no active battle" % ctx)


func _scenario_autopilot() -> void:
	print("[5a/6] autopilot (spends everything every 5 min) -> stage per hour, compare with TS pacing bot")
	DirAccess.remove_absolute(ProjectSettings.globalize_path(TMP_SAVE))
	_gs.boot_session(TMP_SAVE)
	_gs.active_challenge.clear()
	_gs.game_speed = 1.0
	if _pacing_only and _seed != 7: # other gacha luck: compare a change over several seeds, one run is noisy
		_gs.rng = DeterministicRng.new(20261114 + _seed * 7919)
		_gs._start_campaign_battle()
	var hours: int = 8
	var per_turn: int = 3000
	var line: Array = []
	var first_hour: Array = [] # every 10 minutes
	for turn in range(hours * 12):
		var before: Dictionary = _gs.state.duplicate(true)
		_autopilot_turn()
		for _i in range(per_turn):
			_gs.step_once()
			if _gs.battle != null and _i % 25 == 0:
				_check_battle(_gs.battle, "autopilot")
		_check_session("autopilot turn %d" % turn)
		# Honest play must never look like a cheat to the cloud-save check (5 minutes between uploads).
		var sc: Dictionary = SaveCheck.check(before, _gs.state, per_turn * 100, _gd)
		_stats["save_check_max_use"] = maxf(float(_stats.get("save_check_max_use", 0.0)), float(sc["use"]))
		if not bool(sc["ok"]):
			_problem("autopilot turn %d: honest save flagged: %s" % [turn, str(sc["reasons"])])
		if (turn + 1) % 12 == 0:
			line.append(int(_gs.state["cleared"]))
			if _pacing_only:
				var st: Dictionary = _gs.state
				var tm: Array = []
				for h in st["team"]:
					if h != null:
						var hh: Dictionary = st["heroes"][h]
						tm.append("%s %s Lv%d/%d★%d" % [str(h), str(_gd.hero_by_id[h]["rarity"]), int(hh["level"]), Formulas.rank_level_cap(int(hh["rank"])), int(hh["star"])])
				print("  h%d cleared %d gold %d dew %d ticket %d owned %d | %s" % [(turn + 1) / 12, int(st["cleared"]), int(st["gold"]), int(st.get("dew", 0)), int(st["ticket"]), (st["heroes"] as Dictionary).size(), ", ".join(tm)])
		if turn < 12 and (turn + 1) % 2 == 0:
			first_hour.append(int(_gs.state["cleared"]))
	print("  autopilot cleared by hour: " + str(line))
	print("  first hour, every 10 min: " + str(first_hour) + "  rebirths: %d, best %d" % [_rebirths, int(_gs.state["prestige"].get("best", 0))])
	_stats["autopilot_cleared_h2"] = line[1]
	_stats["autopilot_cleared_h8"] = line[7]


var _stuck_turns: int = 0
var _last_cleared: int = 0
var _rebirths: int = 0
var _advised_at: int = 0
var _advised_team: Array = []


func _autopilot_turn() -> void:
	var st: Dictionary = _gs.state
	# A reasonable player also spends 靈石坊's daily stock and is reborn after an hour and a half on one wall.
	for it in _gs.shop_items():
		while _gs.shop_bought(str(it["id"])) < int(it.get("limit", 1)) and bool(_gs.buy_shop_item(str(it["id"]))["ok"]):
			pass
	if int(st["cleared"]) > _last_cleared:
		_last_cleared = int(st["cleared"])
		_stuck_turns = 0
	else:
		_stuck_turns += 1
	if _autopilot_rebirth and _stuck_turns >= 18 and _gs.pending_dao() > 0:
		_gs.perform_rebirth()
		_rebirths += 1
		_last_cleared = 0
		_stuck_turns = 0
	while int(st["ticket"]) >= 1:
		var r: Dictionary = _gs.summon(10 if int(st["ticket"]) >= 10 else 1)
		if not bool(r.get("ok", false)):
			break
	var ids: Array = (st["heroes"] as Dictionary).keys()
	var rar: Dictionary = _gd.balance.get("rarityMult", {})
	ids.sort_custom(func(a, b):
		var ha: Dictionary = st["heroes"][a]
		var hb: Dictionary = st["heroes"][b]
		var sa: float = float(rar.get(str(_gd.hero_by_id[a]["rarity"]), 1.0)) * (1.0 + 0.08 * float(ha["level"] - 1)) * (1.0 + 0.15 * float(ha["star"]))
		var sb: float = float(rar.get(str(_gd.hero_by_id[b]["rarity"]), 1.0)) * (1.0 + 0.08 * float(hb["level"] - 1)) * (1.0 + 0.15 * float(hb["star"]))
		return sa > sb)
	var team: Array = []
	for i in range(mini(5, ids.size())):
		team.append(ids[i])
	while team.size() < 5:
		team.append(null)
	st["team"] = team
	# Stuck for 15 minutes: do what the defeat screen now offers and take 推薦陣容 (once per wall).
	if _stuck_turns >= 3 and _advised_at != int(st["cleared"]) + 1:
		_advised_at = int(st["cleared"]) + 1
		_advised_team = _gs.suggest_team()["team"]
	if _advised_at == int(st["cleared"]) + 1 and not _advised_team.is_empty():
		var t2: Array = _advised_team.duplicate()
		while t2.size() < 5:
			t2.append(null)
		st["team"] = t2
	_gs.bulk_upgrade_team()
	if not bool(st.get("autoPush", true)) and int(st["stage"]) <= int(st["cleared"]):
		st["stage"] = int(st["cleared"]) + 1
		st["autoPush"] = true
		_gs._start_campaign_battle()


func _scenario_session_fuzz() -> void:
	print("[5/6] session fuzz: %.1f simulated hours with random API calls" % _hours)
	var rng := RandomNumberGenerator.new()
	rng.seed = _seed
	_gs.boot_session(TMP_SAVE)
	_gs.game_speed = 1.0
	var total_steps: int = int(_hours * 3600.0 / 0.1)
	var step: int = 0
	var last_stage: int = 0
	var uploaded: Dictionary = _gs.state.duplicate(true)
	while step < total_steps:
		_gs.step_once()
		step += 1
		if _gs.battle != null and step % 7 == 0:
			_check_battle(_gs.battle, "session")
		if step % 40 == 0 and rng.randf() < 0.35:
			_fuzz_action(rng)
			_check_session("after fuzz @%d" % step)
		if step % 3000 == 0:
			# Roundtrip the save to make sure nothing the session produced is unserialisable.
			var raw: String = _gs.export_save_json()
			var back: Dictionary = _sm.deserialize_state(raw, 1_800_000_000_000)
			if back.is_empty():
				_problem("save roundtrip failed @%d" % step)
			elif int(back["stage"]) != int(_gs.state["stage"]) or float(back["gold"]) != float(_gs.state["gold"]):
				_problem("save roundtrip lost stage/gold @%d" % step)
			# Every 5 minutes is an upload: random honest play must pass the cloud-save check.
			var sc: Dictionary = SaveCheck.check(uploaded, _gs.state, 300_000, _gd)
			_stats["save_check_max_use"] = maxf(float(_stats.get("save_check_max_use", 0.0)), float(sc["use"]))
			if not bool(sc["ok"]):
				_problem("honest fuzz save flagged @%d: %s" % [step, str(sc["reasons"])])
			uploaded = _gs.state.duplicate(true)
		if step % 18000 == 0:
			_bump("sim_hours_done")
			_gs.state["ticket"] = int(_gs.state["ticket"]) + 20
		last_stage = maxi(last_stage, int(_gs.state["maxCleared"]))
	_stats["max_cleared_after_fuzz"] = last_stage
	_stats["final_stage"] = int(_gs.state["stage"])
	_stats["owned_heroes"] = (_gs.state["heroes"] as Dictionary).size()


func _scenario_modes() -> void:
	print("[6/6] challenge modes run to a clean finish")
	_gs.boot_session(TMP_SAVE)
	_gs.active_challenge.clear()
	_gs.state["arena"]["used"] = 0
	_gs.state["worldBoss"]["used"] = 0
	_gs.state["maxCleared"] = 40
	_gs.state["cleared"] = 40
	_gs.state["stage"] = 41
	for hid in _gs.state["heroes"].keys():
		_gs.state["heroes"][hid]["level"] = 60
		_gs.state["heroes"][hid]["rank"] = 2
	for launcher in [
		func(): return _gs.start_tower_challenge(),
		func(): return _gs.start_dungeon_challenge("d_gold"),
		func(): return _gs.start_dungeon_challenge("d_gear"),
		func(): return _gs.start_world_boss_challenge(),
		func(): return _gs.start_arena_challenge(),
	]:
		var res: Dictionary = launcher.call()
		if not bool(res.get("ok", false)):
			_problem("mode launcher failed: %s" % str(res.get("msg", "")))
			continue
		var guard: int = 0
		while not _gs.active_challenge.is_empty() and guard < 3000:
			_gs.step_once()
			guard += 1
		if not _gs.active_challenge.is_empty():
			_problem("challenge %s never finished" % str(_gs.active_challenge.get("label", "?")))
			_gs.abandon_challenge()
		_check_session("mode")
		_bump("modes_done")
