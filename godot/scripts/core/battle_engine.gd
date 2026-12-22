class_name BattleEngine
extends RefCounted
## Deterministic fixed-step (0.1s) 5v5 battle engine for Divine Idle (Godot 4 native core).
## The single battle rules core: 3 waves, 14 skill effects, 15 monster traits, 12 dual stances,
## 1★/3★ awakenings, 8 Divine Domains, 5 Team Divine Skills, boss phases, and typed events.

var stage: int = 1
var rng: DeterministicRng
var allies: Array = []
var enemies: Array = []
var events: Array = []
var pending_kills: Array = []

var elapsed: float = 0.0
var time_limit: float = 60.0
var wave: int = 0
var total_waves: int = 3
var done: bool = false
var won: bool = false
var is_boss: bool = false
var is_world_boss: bool = false
var total_damage_dealt: float = 0.0

var auto_cast: bool = true
var auto_ult: bool = true
var focus_policy: String = "front"
var manual_target_uid: int = -1

var ult_gauge: float = 0.0
var ult_ready_wait: float = 0.0
var ult_def: Dictionary = {}

var active_domain: Dictionary = {} # {id, name, stat, value, left, caster_side}
var affix: Dictionary = {}
var formation: Dictionary = {}
var team_fx: Dictionary = {}

var pet_def: Dictionary = {}
var pet_cd: float = 4.0
var pet_atk: float = 0.0
var pet_mult: float = 1.0

## Replay record (server verification): the battle is a pure function of its start snapshot, the RNG
## state it started from, and the player's inputs, each stamped with the step (tick) it came before.
const REPLAY_VERSION: int = 1
const STEP_S: float = 0.1
var tick: int = 0
var input_log: Array = [] # [{t, op, a}]
var _start: Dictionary = {} # {stage, setup, rng, state}

var _boss_uid: int = -1
var _next_uid: int = 1
var _state_ref: Dictionary = {}
var _custom_setup: Dictionary = {}
## Run-wide boons a mode grants (魔潮無盡 perks): ult_start, ult_gain, ult_power, kill_heal, execute, low_hp_dmg, wave_shield
var run_bonus: Dictionary = {}
var _report_by_hero: Dictionary = {}


static func _gd() -> Node:
	return (Engine.get_main_loop() as SceneTree).root.get_node("GameData")


func _init(state: Dictionary, p_stage: int, p_rng: DeterministicRng, custom_setup: Dictionary = {}) -> void:
	_start = {"stage": p_stage, "setup": custom_setup.duplicate(true), "rng": p_rng.state, "state": state.duplicate(true)}
	_state_ref = state
	stage = maxi(1, p_stage)
	rng = p_rng
	_custom_setup = custom_setup
	is_world_boss = bool(custom_setup.get("world_boss", false))
	is_boss = bool(custom_setup.get("is_boss", _gd().is_boss_stage(stage))) or is_world_boss
	total_waves = int(custom_setup.get("waves", 1 if is_world_boss else 3))
	if not (custom_setup.get("wave_list", []) as Array).is_empty():
		total_waves = (custom_setup["wave_list"] as Array).size()
	time_limit = float(custom_setup.get("time_limit", _gd().balance.get("bossTime", 90) if is_boss else _gd().balance.get("stageTime", 60)))
	focus_policy = str(state.get("tactic", {}).get("focus", "front"))
	formation = _gd().formation_of(str(state.get("formation", "free")))
	affix = custom_setup.get("affix", _gd().affix_of(stage))
	team_fx = Formulas.team_fx(state.get("team", []))
	var form_team: Dictionary = formation.get("team", {})
	for k in form_team.keys():
		team_fx[k] = float(team_fx.get(k, 0.0)) + float(form_team[k])
	# Mode rules that tilt the whole team (e.g. a puzzle where burns hit harder)
	var extra: Dictionary = custom_setup.get("team_fx_add", {})
	for k in extra.keys():
		team_fx[k] = float(team_fx.get(k, 0.0)) + float(extra[k])

	run_bonus = custom_setup.get("run_bonus", {})
	_spawn_allies(state)
	# A run that carries over between fights: wounds stay, the fallen stay down (their seat is empty)
	var carry_hp: Dictionary = custom_setup.get("ally_hp", {})
	for u in allies:
		if carry_hp.has(str(u["id"])):
			u["hp"] = maxf(1.0, floor(float(u["max_hp"]) * clampf(float(carry_hp[str(u["id"])]), 0.0, 1.0)))
	ult_gauge = minf(100.0, float(run_bonus.get("ult_start", 0.0)))
	_setup_pet(state)
	_spawn_wave(1)


func _alloc_uid() -> int:
	var u: int = _next_uid
	_next_uid += 1
	return u


func _spawn_allies(state: Dictionary) -> void:
	allies.clear()
	_report_by_hero.clear()
	var team: Array = state.get("team", [])
	var factions: Array = []
	var form_pos = formation.get("pos", null)
	var filled_count: int = 0
	for m in team:
		if m != null and not str(m).is_empty():
			filled_count += 1

	var placed: int = 0
	for i in range(team.size()):
		var hid_raw = team[i]
		if hid_raw == null or str(hid_raw).is_empty():
			continue
		var hid: String = str(hid_raw)
		var def: Dictionary = _gd().hero_by_id.get(hid, {})
		var hs: Dictionary = state.get("heroes", {}).get(hid, {})
		if def.is_empty() or hs.is_empty():
			continue
		factions.append(str(def["faction"]))

		var st: Dictionary = Formulas.hero_stats(state, hid)
		var sm: Dictionary = Formulas.seat_mods(formation, i, str(def["role"]))
		st = Formulas.apply_mods(st, sm)
		if custom_setup_has_mods():
			st = Formulas.apply_mods(st, _custom_setup["ally_mods"])
		if affix.has("fx") and affix["fx"].has("spd"):
			st["spd"] = float(st["spd"]) * (1.0 + float(affix["fx"]["spd"]))

		var depth: int = 0
		var lane: float = float(placed % 3)
		if form_pos is Array and i < form_pos.size():
			depth = int(form_pos[i].get("depth", 0))
			lane = float(form_pos[i].get("lane", 1.0))
		else:
			depth = 2 if (filled_count >= 3 and placed >= filled_count - 2) else 0
			lane = 0.0 if placed == 0 else (2.0 if placed == 1 else (1.0 if placed == 2 else (0.5 if placed == 3 else 1.5)))

		var active_sk: Dictionary = _gd().skill_by_id.get(str(def.get("active", "")), {})
		var ult_sk: Dictionary = _gd().skill_by_id.get(str(def.get("ultimate", "")), {})
		var base_cd: float = float(active_sk.get("cd", 8.0))
		var cdr: float = minf(0.5, float(team_fx.get("cdr", 0.0)))
		var eff_cd: float = maxf(2.0, base_cd * (1.0 - cdr))
		var init_cd: float = float(_gd().balance.get("supportOpen", 0.3)) if str(def["role"]) == "support" else eff_cd * 0.5

		var star: int = int(hs.get("star", 0))
		var stance_idx: int = int(hs.get("stance", 0))
		var stance_fx: String = _gd().active_stance_effect(hid, stance_idx)

		# Detect 4pc gear set combat trait
		var gear_items: Array = Formulas.hero_gear(state, hid)
		var set_counts: Dictionary = {}
		for g in gear_items:
			set_counts[g["set"]] = int(set_counts.get(g["set"], 0)) + 1
		var gear4_set: String = ""
		for sid in set_counts.keys():
			if int(set_counts[sid]) >= 4:
				gear4_set = str(sid)
				break

		var unit: Dictionary = {
			"uid": _alloc_uid(),
			"side": "ally",
			"seat": i,
			"id": hid,
			"name": str(def["name"]),
			"faction": str(def["faction"]),
			"role": str(def["role"]),
			"rarity": str(def["rarity"]),
			"star": star,
			"stance": stance_idx,
			"stance_fx": stance_fx,
			"awaken1": stance_idx > 0 and star >= 1,
			"awaken2": stance_idx > 0 and star >= 3,
			"gear4": gear4_set,
			"depth": depth,
			"lane": lane,
			"is_eye": i == int(formation.get("eye", -1)),
			"hp": float(st["hp"]),
			"max_hp": float(st["hp"]),
			"atk": float(st["atk"]),
			"def": float(st["def"]),
			"spd": float(st["spd"]),
			"crit": float(st["crit"]),
			"crit_dmg": float(st["critDmg"]),
			"dmg_pct": float(st["dmgPct"]),
			"heal_pct": float(st["healPct"]),
			"lifesteal": float(st["lifesteal"]),
			"reflect": float(st["reflect"]),
			"active_skill": active_sk,
			"ult_skill": ult_sk,
			"atk_cd": 0.4 + float(placed) * 0.12,
			"skill_cd": init_cd,
			"skill_cd_max": eff_cd,
			"spirit": 0.0,
			"basic_count": 0,
			"crit_echo_cd": 0.0,
			"shields": [],
			"dots": [],
			"buffs": [],
			"stun": 0.0,
			"silence": 0.0,
			"taunt": 0.0,
			"revive_dur": 0.0,
			"revive_pct": 0.0,
			"revive_used": false,
			"last_group_heal_at": -99.0,
			"alive": true,
		}
		allies.append(unit)
		_report_by_hero[hid] = {
			"id": hid,
			"name": str(def["name"]),
			"faction": str(def["faction"]),
			"role": str(def["role"]),
			"damage": 0.0,
			"taken": 0.0,
			"heal": 0.0,
			"shield": 0.0,
			"kills": 0,
		}
		placed += 1

	ult_def = _gd().ult_of(factions)


func _setup_pet(state: Dictionary) -> void:
	var pid = state.get("activePet", null)
	if pid == null or str(pid).is_empty():
		return
	pet_def = _gd().pet_by_id.get(str(pid), {})
	if pet_def.is_empty():
		return
	var ps: Dictionary = state.get("pets", {}).get(str(pid), {"level": 1})
	var lv: int = maxi(1, int(ps.get("level", 1)))
	var star_every: int = maxi(1, int(_gd().balance.get("petStarEvery", 5)))
	var extra_star: int = int(floor(float(lv) / float(star_every)))
	pet_mult = (1.0 + float(_gd().balance.get("petLevelGain", 0.08)) * float(lv - 1)) * (1.0 + float(_gd().balance.get("petStarGain", 0.25)) * float(extra_star))
	var team_atk_sum: float = 0.0
	for u in allies:
		team_atk_sum += float(u["atk"])
	pet_atk = team_atk_sum / float(maxi(1, allies.size()))
	pet_cd = float(pet_def.get("skill", {}).get("cd", 10.0)) * 0.6


func custom_setup_has_mods() -> bool:
	return not (_custom_setup.get("ally_mods", {}) as Dictionary).is_empty()


func _ult_add(amount: float) -> void:
	ult_gauge = minf(100.0, ult_gauge + amount * float(run_bonus.get("ult_gain", 1.0)))


func _spawn_wave(wave_num: int) -> void:
	wave = wave_num
	enemies.clear()
	_boss_uid = -1

	if float(run_bonus.get("wave_shield", 0.0)) > 0.0:
		for u in _living(allies):
			_add_shield(u, floor(float(u["max_hp"]) * float(run_bonus["wave_shield"])), 8.0)
	# Wave-start shields (菩提 4pc & shield_bash stance)
	var sh_mult: float = 1.0 + float(team_fx.get("shieldMult", 0.0))
	var live_a: Array = _living(allies)
	var front_ally = null
	for a in live_a:
		if int(a["depth"]) == 0:
			front_ally = a
			break
	for u in live_a:
		if str(u["gear4"]) == "puti":
			var amt_p: float = floor(float(u["max_hp"]) * 0.08 * sh_mult)
			_add_shield(u, amt_p, 8.0)
			_emit({"type": "shield", "actor": int(u["uid"]), "target": int(u["uid"]), "amount": int(amt_p)})
		if str(u["stance_fx"]) == "shield_bash":
			var dst = front_ally if (int(u["depth"]) == 2 and front_ally != null) else u
			var amt_s: float = floor(float(u["max_hp"]) * 0.14 * sh_mult)
			_add_shield(dst, amt_s, 6.0)
			_emit({"type": "shield", "actor": int(u["uid"]), "target": int(dst["uid"]), "amount": int(amt_s)})

	# Hand-written waves (神算殘局): exact monsters per wave, scaled by the setup's strength.
	var wave_list: Array = _custom_setup.get("wave_list", [])
	var custom_enemies: Array = _custom_setup.get("enemies", [])
	if not wave_list.is_empty():
		var ids: Array = wave_list[clampi(wave_num - 1, 0, wave_list.size() - 1)]
		var str_w: float = float(_custom_setup.get("strength", 1.0))
		var per_wave: Array = _custom_setup.get("wave_strength", [])
		if wave_num - 1 < per_wave.size():
			str_w = float(per_wave[wave_num - 1])
		for i in range(ids.size()):
			var e: Dictionary = _make_enemy(str(ids[i]), str_w, str_w, i, ids.size())
			enemies.append(e)
			if str(e.get("arch", "")) == "boss":
				_boss_uid = int(e["uid"])
	elif not custom_enemies.is_empty():
		for i in range(custom_enemies.size()):
			var ce: Dictionary = custom_enemies[i]
			enemies.append(_make_enemy(
				str(ce["id"]),
				float(ce.get("hp_mult", 1.0)),
				float(ce.get("atk_mult", 1.0)),
				i,
				custom_enemies.size(),
			))
	else:
		var ch: Dictionary = _gd().chapter_of(stage)
		var pool: Array = ch.get("enemies", ["e_xiaogui", "e_shanxiao", "e_huyao"])
		var strength: float = float(_custom_setup.get("strength", 1.0))
		var early: float = 1.0 if (is_boss and _gd().is_boss_stage(stage)) else Formulas.early_hp(stage)
		var tough: float = Formulas.campaign_tough(stage) * _gd().endless_tough_of(stage) * strength
		if _custom_setup.is_empty(): # campaign only: modes pick their own strength
			tough *= _gd().stage_tune_of(stage)
		var camp_hp: float = float(_gd().balance.get("campaignHp", 1.4)) * tough * early
		var camp_atk: float = Formulas.campaign_atk(stage) * tough * early

		if is_boss and wave == total_waves:
			var bid: String = str(_custom_setup.get("boss_id", _gd().boss_of(stage)))
			if is_world_boss:
				enemies.append(_make_enemy(bid, 9999.0, camp_atk * 0.75, 0, 1))
			else:
				# Chapter boss with two escorts of the chapter's first monster (same strength as the boss)
				enemies.append(_make_enemy(bid, camp_hp, camp_atk, 0, 3))
				var escort_id: String = str(pool[0])
				enemies.append(_make_enemy(escort_id, camp_hp, camp_atk, 1, 3))
				enemies.append(_make_enemy(escort_id, camp_hp, camp_atk, 2, 3))
		else:
			# Hand-built stage puzzle (godot/data/encounters.json): the same stage always spawns the same wave
			var ids: Array = _gd().wave_of(stage, mini(wave - 1, 2))
			if ids.is_empty():
				ids = [pool[0], pool[0], pool[0]]
			# Fronts first, casters / guards behind (matches the TS formation rank)
			var ranked: Array = []
			for eid in ids:
				ranked.append({"id": str(eid), "rank": _rank_of(str(eid))})
			ranked.sort_custom(func(a, b): return int(a["rank"]) < int(b["rank"]))
			for i in range(ranked.size()):
				enemies.append(_make_enemy(str(ranked[i]["id"]), camp_hp, camp_atk, i, ranked.size()))

	# Affix: 金剛結界 enemy shield
	if affix.has("fx") and affix["fx"].has("enemyShield"):
		var pct: float = float(affix["fx"]["enemyShield"])
		for e in enemies:
			_add_shield(e, float(e["max_hp"]) * pct, 20.0)

	_emit({"type": "wave", "wave": wave, "total": total_waves, "stage": stage})


func _rank_of(enemy_id: String) -> int:
	var def: Dictionary = _gd().enemy_by_id.get(enemy_id, {})
	var arch: String = str(def.get("arch", "swarm"))
	if arch == "boss":
		return 0
	var tr: Dictionary = _gd().trait_of(enemy_id)
	if str(tr.get("id", "")) == "guard":
		return 4
	match arch:
		"brute": return 1
		"swarm": return 2
		"caster": return 3
		_: return 2


static func _first_move_at(cd: float, slot: int, arch: String) -> float:
	if arch == "boss":
		return cd * 0.6
	return minf(cd * 0.6, 1.0 + 0.6 * float(maxi(0, slot)))


func _make_enemy(enemy_id: String, hp_mult: float, atk_mult: float, idx: int, total: int, summoned: bool = false) -> Dictionary:
	var def: Dictionary = _gd().enemy_by_id.get(enemy_id, {"id": enemy_id, "name": "妖物", "faction": "yao", "arch": "swarm"})
	var arch: String = str(def.get("arch", "swarm"))
	var base: Dictionary = Formulas.enemy_stats(arch, stage)
	var hp_val: float = maxf(10.0, floor(float(base["hp"]) * hp_mult))
	var atk_val: float = maxf(2.0, floor(float(base["atk"]) * atk_mult))
	if affix.has("fx") and affix["fx"].has("enemyAtk"):
		atk_val *= (1.0 + float(affix["fx"]["enemyAtk"]))
	var spd_val: float = float(base["spd"])
	if affix.has("fx") and affix["fx"].has("spd"):
		spd_val *= (1.0 + float(affix["fx"]["spd"]))
	spd_val *= 1.0 + float(_custom_setup.get("enemy_spd", 0.0)) # a mode rule that speeds up both sides

	var tr: Dictionary = _gd().trait_of(enemy_id)
	var tid: String = str(tr.get("id", ""))
	var is_back: bool = arch == "caster" or tid == "guard" or tid == "mend" or tid == "gaze"
	var depth: int = 2 if is_back else 0
	var lane: float = 1.0 if total <= 1 else (float(idx % 3))

	# Resolve enemy skill (boss signature kit, gaze trait, ordinary monster move, or fallback caster/boss skill)
	var enemy_skill: Dictionary = {}
	var skill_mult: float = 1.0
	var skill_windup: float = 0.0
	var skill_cd_init: float = 999.0
	if arch == "boss":
		var bkit: Dictionary = _gd().boss_kit_of(enemy_id)
		var bsk: Dictionary = bkit.get("skill", {})
		if not bsk.is_empty():
			enemy_skill = bsk.duplicate(true)
			skill_windup = float(_gd().balance.get("windupBoss", 2.0))
			skill_cd_init = _first_move_at(float(bsk.get("cd", 8.0)), idx, arch)
		else:
			var bconf: Dictionary = _gd().balance.get("enemyBossSkill", {"cd": 8.0, "coef": 1.0})
			enemy_skill = {"id": "es_mowei", "name": "魔威", "cd": float(bconf.get("cd", 8.0)), "effects": [{"type": "damage", "target": "enemy_all", "coef": float(bconf.get("coef", 1.0))}]}
			skill_windup = float(_gd().balance.get("windupBoss", 2.0))
			skill_cd_init = _first_move_at(float(enemy_skill["cd"]), idx, arch)
	elif not summoned:
		if tid == "gaze":
			var gaze_names: Dictionary = _gd().enemy_moves_data.get("gazeName", {})
			var gconf: Dictionary = _gd().traits_data.get("numbers", {}).get("gaze", {"windup": 2.0, "stun": 2.5, "cd": 9.0})
			enemy_skill = {
				"id": "es_xiezhou",
				"name": str(gaze_names.get(enemy_id, "凝視")),
				"cd": float(gconf.get("cd", 9.0)),
				"effects": [{"type": "stun", "target": "enemy_one", "dur": float(gconf.get("stun", 2.5))}],
			}
			skill_windup = float(gconf.get("windup", 2.0))
			skill_cd_init = float(enemy_skill["cd"]) * 0.5
		else:
			var mv: Dictionary = _gd().enemy_move_of(enemy_id)
			if not mv.is_empty():
				enemy_skill = mv.duplicate(true)
				skill_mult = float(_gd().balance.get("enemyMovePower", 2.0))
				skill_windup = float(mv.get("windup", 0.0))
				skill_cd_init = _first_move_at(float(mv.get("cd", 10.0)), idx, arch)
			elif arch == "caster":
				var cconf: Dictionary = _gd().balance.get("enemyCasterSkill", {"cd": 10.0, "coef": 0.7})
				var cburn: Dictionary = _gd().balance.get("curseBurn", {"coef": 0.2, "dur": 3.0})
				enemy_skill = {
					"id": "es_xiezhou",
					"name": "邪咒",
					"cd": float(cconf.get("cd", 10.0)),
					"effects": [
						{"type": "damage", "target": "enemy_all", "coef": float(cconf.get("coef", 0.7))},
						{"type": "dot", "target": "enemy_back", "coef": float(cburn.get("coef", 0.2)), "dur": float(cburn.get("dur", 3.0))},
					],
				}
				skill_windup = float(_gd().balance.get("windupCaster", 1.5))
				skill_cd_init = _first_move_at(float(enemy_skill["cd"]), idx, arch)

	var u_uid: int = _alloc_uid()
	if arch == "boss" and _boss_uid < 0 and not is_world_boss:
		_boss_uid = u_uid

	return {
		"uid": u_uid,
		"side": "enemy",
		"seat": idx,
		"id": enemy_id,
		"name": str(def["name"]),
		"faction": str(def["faction"]),
		"arch": arch,
		"trait": tid,
		"summoned": summoned,
		"depth": depth,
		"lane": lane,
		"hp": hp_val,
		"max_hp": hp_val,
		"atk": atk_val,
		"def": float(base["def"]),
		"spd": spd_val,
		"crit": 0.05,
		"crit_dmg": 1.5,
		"dmg_pct": 0.0,
		"reflect": float(_gd().traits_data.get("numbers", {}).get("thornsReflect", 0.3)) if tid == "thorns" else 0.0,
		"atk_cd": Formulas.attack_interval(spd_val) * (0.5 + 0.15 * float(idx + 1)),
		"skill_cd": skill_cd_init,
		"enemy_skill": enemy_skill,
		"skill_mult": skill_mult,
		"skill_windup": skill_windup,
		"base_skill": enemy_skill.duplicate(true) if arch == "boss" else {},
		"last_stand_pending": false,
		"trait_cd": 3.0,
		"charge_left": 0.0,
		"charge_max": 0.0,
		"charge_kind": "",
		"charge_skill": {},
		"charge_mult": 1.0,
		"break_left": 0.0,
		"boss_phase": 0,
		"boss_cc_count": 0,
		"boss_cc_reset": 0.0,
		"devour_stacks": 0,
		"revive_dur": 0.0,
		"revive_pct": 0.0,
		"revive_used": false,
		"revive_pending": -1.0,
		"revived_once": false,
		"shields": [],
		"dots": [],
		"buffs": [],
		"stun": 0.0,
		"silence": 0.0,
		"taunt": 0.0,
		"alive": true,
	}


func _emit(ev: Dictionary) -> void:
	ev["t"] = elapsed
	events.append(ev)


func step(dt: float = 0.1) -> void:
	if done:
		return
	tick += 1
	elapsed += dt

	# Active Divine Domain countdown
	if not active_domain.is_empty():
		active_domain["left"] = float(active_domain["left"]) - dt
		if float(active_domain["left"]) <= 0.0:
			active_domain.clear()

	# Tick all units (status timers, DoTs, revives)
	for u in allies:
		_tick_unit(u, dt)
	for e in enemies:
		_tick_unit(e, dt)

	# Team Divine Skill auto-fire
	if ult_gauge >= 100.0:
		if auto_ult:
			fire_divine_ult("auto")
		elif auto_cast:
			# auto-cast on: wait autoDelay for a timed tap; auto-cast off: wait for the player
			ult_ready_wait += dt
			if ult_ready_wait >= float(_gd().divine_data.get("config", {}).get("autoDelay", 1.0)):
				fire_divine_ult("auto")

	# Active Pet Skill
	if not pet_def.is_empty():
		pet_cd -= dt
		if pet_cd <= 0.0 and _living(allies).size() > 0 and _living(enemies).size() > 0:
			_fire_pet_skill()

	# Check if any enemy is charging so stun/silence allies can react immediately
	var any_enemy_charging: bool = false
	for e in enemies:
		if bool(e["alive"]) and float(e.get("charge_left", 0.0)) > 0.0:
			any_enemy_charging = true
			break

	# Allies act on their attack cadence (auto-interrupt reacts immediately to enemy charges)
	for u in allies:
		if not bool(u["alive"]):
			continue
		u["crit_echo_cd"] = maxf(0.0, float(u["crit_echo_cd"]) - dt)
		u["skill_cd"] = maxf(0.0, float(u["skill_cd"]) - dt)
		if float(u["stun"]) > 0.0:
			continue
		u["atk_cd"] = maxf(0.0, float(u["atk_cd"]) - dt)

		var can_auto_skill: bool = auto_cast and float(u["skill_cd"]) <= 0.0 and float(u["silence"]) <= 0.0
		if can_auto_skill and any_enemy_charging and _skill_breaks_charge(u):
			u["atk_cd"] = 0.0

		if float(u["atk_cd"]) > 0.0:
			continue

		if can_auto_skill:
			var should_cast: bool = true
			if str(u["role"]) == "support" and elapsed < float(u["skill_cd_max"]) * 0.45:
				should_cast = _any_ally_needs_support()
			if should_cast:
				cast_hero_skill(u)
				continue

		_basic_attack(u)

	# Enemies act
	for e in enemies:
		if not bool(e["alive"]):
			if float(e["revive_pending"]) > 0.0:
				e["revive_pending"] = float(e["revive_pending"]) - dt
				if float(e["revive_pending"]) <= 0.0:
					e["alive"] = true
					e["revived_once"] = true
					e["hp"] = floor(float(e["max_hp"]) * 0.4)
					_emit({"type": "heal", "target": int(e["uid"]), "amount": int(e["hp"]), "revive": true})
			continue

		if float(e["boss_cc_reset"]) > 0.0:
			e["boss_cc_reset"] = maxf(0.0, float(e["boss_cc_reset"]) - dt)
			if float(e["boss_cc_reset"]) <= 0.0:
				e["boss_cc_count"] = 0
		if float(e["break_left"]) > 0.0:
			e["break_left"] = maxf(0.0, float(e["break_left"]) - dt)

		# Boss phases trigger the moment HP crosses 75% / 50% / 25% (even if stunned)
		if str(e["arch"]) == "boss" and not is_world_boss:
			_check_boss_phases(e)

		# Cooldowns tick by wall-clock time even while stunned (matches TS cdUntil)
		e["skill_cd"] = maxf(0.0, float(e["skill_cd"]) - dt)

		if float(e["stun"]) > 0.0:
			continue

		# Charging skill
		if float(e["charge_left"]) > 0.0:
			e["charge_left"] = float(e["charge_left"]) - dt
			if float(e["charge_left"]) <= 0.0:
				_resolve_enemy_charge(e)
			continue

		# Trait periodic ticks (mend, decoy, silence, curse)
		_tick_enemy_trait(e, dt)

		e["atk_cd"] = maxf(0.0, float(e["atk_cd"]) - dt)

		var esk: Dictionary = e.get("enemy_skill", {})
		if float(e["atk_cd"]) <= 0.0:
			if not esk.is_empty() and float(e["skill_cd"]) <= 0.0 and float(e["silence"]) <= 0.0:
				var windup: float = float(e.get("skill_windup", 0.0))
				var base_cd: float = float(esk.get("cd", 10.0))
				if int(e["boss_phase"]) >= 2 and not bool(e.get("last_stand_pending", false)):
					base_cd *= float(_gd().balance.get("bossEnrage", {}).get("cd", 0.75))
				e["skill_cd"] = base_cd
				if windup > 0.0:
					e["charge_left"] = windup
					e["charge_max"] = windup
					e["charge_skill"] = esk
					e["charge_mult"] = float(e.get("skill_mult", 1.0))
					e["charge_kind"] = str(esk.get("name", str(e["name"])))
					_emit({"type": "charge", "actor": int(e["uid"]), "name": "%s・%s" % [str(e["name"]), str(esk.get("name", ""))], "dur": windup})
				else:
					_execute_enemy_skill(e, esk, float(e.get("skill_mult", 1.0)))
				continue
			_basic_attack(e)

	# Check battle end / wave transition
	var live_allies: Array = _living(allies)
	var live_enemies: Array = _living_or_reviving(enemies)
	if live_allies.is_empty():
		done = true
		won = false
		return
	if live_enemies.is_empty():
		if wave < total_waves:
			_spawn_wave(wave + 1)
		else:
			done = true
			won = true
			return
	if elapsed >= time_limit:
		done = true
		won = is_world_boss
		return


func _tick_unit(u: Dictionary, dt: float) -> void:
	if not bool(u["alive"]):
		return
	u["stun"] = maxf(0.0, float(u["stun"]) - dt)
	u["silence"] = maxf(0.0, float(u["silence"]) - dt)
	u["taunt"] = maxf(0.0, float(u["taunt"]) - dt)
	if u.has("revive_dur"):
		u["revive_dur"] = maxf(0.0, float(u["revive_dur"]) - dt)

	# Shields expiration
	var kept_shields: Array = []
	for sh in u["shields"]:
		sh["dur"] = float(sh["dur"]) - dt
		if float(sh["dur"]) > 0.0 and float(sh["amt"]) > 0.0:
			kept_shields.append(sh)
	u["shields"] = kept_shields

	# Buffs expiration
	var kept_buffs: Array = []
	for bf in u["buffs"]:
		bf["dur"] = float(bf["dur"]) - dt
		if float(bf["dur"]) > 0.0:
			kept_buffs.append(bf)
	u["buffs"] = kept_buffs

	# DoTs tick every 1.0s
	var kept_dots: Array = []
	for d in u["dots"]:
		d["dur"] = float(d["dur"]) - dt
		d["tick"] = float(d["tick"]) - dt
		if float(d["tick"]) <= 0.0:
			d["tick"] = float(d["tick"]) + 1.0
			var dmg: int = maxi(1, int(floor(float(d["dps"]))))
			_apply_damage(d.get("src", null), u, dmg, false, true, false, false)
			if not bool(u["alive"]):
				return
		if float(d["dur"]) > 0.0:
			kept_dots.append(d)
	u["dots"] = kept_dots


func _tick_enemy_trait(e: Dictionary, dt: float) -> void:
	var tid: String = str(e.get("trait", ""))
	if tid.is_empty():
		return
	e["trait_cd"] = float(e["trait_cd"]) - dt
	if float(e["trait_cd"]) > 0.0:
		return
	match tid:
		"mend":
			var wounded = _lowest_hp_ratio(_living(enemies).filter(func(x): return float(x["hp"]) < float(x["max_hp"])))
			if wounded != null:
				e["trait_cd"] = float(_gd().traits_data.get("numbers", {}).get("mendEvery", 4.0))
				var pct: float = float(_gd().traits_data.get("numbers", {}).get("mendPct", 0.14))
				var amt: float = floor(float(wounded["max_hp"]) * pct)
				_heal_unit(e, wounded, amt)
			else:
				e["trait_cd"] = 1.0
		"decoy":
			e["trait_cd"] = float(_gd().traits_data.get("numbers", {}).get("decoyEvery", 7.0))
			e["taunt"] = float(_gd().traits_data.get("numbers", {}).get("decoyDur", 3.0))
		"silence":
			e["trait_cd"] = float(_gd().traits_data.get("numbers", {}).get("silenceEvery", 6.0))
			var live_a: Array = _living(allies)
			if not live_a.is_empty():
				live_a.sort_custom(func(a, b): return float(a["skill_cd"]) < float(b["skill_cd"]))
				var target = live_a[0]
				target["skill_cd"] = float(target["skill_cd"]) + float(_gd().traits_data.get("numbers", {}).get("silenceCd", 4.0))
		"curse":
			e["trait_cd"] = float(_gd().traits_data.get("numbers", {}).get("curseEvery", 7.0))
			var top_ally = _highest_atk(_living(allies))
			if top_ally != null:
				_add_buff(top_ally, "atk_pct", float(_gd().traits_data.get("numbers", {}).get("curseAtk", -0.2)), float(_gd().traits_data.get("numbers", {}).get("curseDur", 6.0)))
		_:
			e["trait_cd"] = 999.0


func _check_boss_phases(boss: Dictionary) -> void:
	var ratio: float = float(boss["hp"]) / maxf(1.0, float(boss["max_hp"]))
	var ph: int = int(boss["boss_phase"])
	if ph < 1 and ratio <= 0.75:
		boss["boss_phase"] = 1
		var ch: Dictionary = _gd().chapter_of(stage)
		var pool: Array = ch.get("enemies", ["e_xiaogui"])
		var adds_conf: Dictionary = _gd().balance.get("bossAdds", {"count": 2, "hp": 0.4, "atk": 0.6})
		var strength: float = float(_custom_setup.get("strength", 1.0))
		var tough: float = Formulas.campaign_tough(stage) * _gd().endless_tough_of(stage) * strength
		var camp_hp: float = float(_gd().balance.get("campaignHp", 1.4)) * tough * float(adds_conf.get("hp", 0.4))
		var camp_atk: float = Formulas.campaign_atk(stage) * tough * float(adds_conf.get("atk", 0.6))
		for _i in range(int(adds_conf.get("count", 2))):
			if _living(enemies).size() >= 5:
				break
			enemies.append(_make_enemy(str(pool[0]), camp_hp, camp_atk, enemies.size(), 5, true))
		_emit({"type": "phase", "actor": int(boss["uid"]), "phase": 1, "label": "號令群妖"})
	if ph < 2 and ratio <= 0.50:
		boss["boss_phase"] = 2
		var enr: Dictionary = _gd().balance.get("bossEnrage", {"atk": 0.3, "spd": 0.2, "cd": 0.75})
		# Cleanse negative debuffs, DoTs, and stun on enrage
		boss["dots"] = []
		boss["stun"] = 0.0
		var clean_b: Array = []
		for bf in boss["buffs"]:
			if float(bf["val"]) >= 0.0:
				clean_b.append(bf)
		boss["buffs"] = clean_b
		_add_buff(boss, "atk_pct", float(enr.get("atk", 0.3)), 999.0)
		_add_buff(boss, "spd_pct", float(enr.get("spd", 0.2)), 999.0)
		boss["skill_cd"] = minf(float(boss["skill_cd"]), 1.2)
		_emit({"type": "phase", "actor": int(boss["uid"]), "phase": 2, "label": "魔王狂暴"})
	if ph < 3 and ratio <= 0.25:
		boss["boss_phase"] = 3
		var ls: Dictionary = _gd().balance.get("bossLastStand", {"coef": 1.8, "windup": 3.0, "retry": 7.0})
		boss["last_stand_pending"] = true
		boss["enemy_skill"] = {
			"id": "es_mowei",
			"name": "天崩",
			"cd": float(ls.get("retry", 7.0)),
			"effects": [{"type": "damage", "target": "enemy_all", "coef": float(ls.get("coef", 1.8))}],
		}
		boss["skill_mult"] = 1.0
		boss["skill_windup"] = float(ls.get("windup", 3.0))
		boss["skill_cd"] = 0.3
		boss["charge_left"] = 0.0
		_emit({"type": "phase", "actor": int(boss["uid"]), "phase": 3, "label": "垂死・天崩"})


func _execute_enemy_skill(e: Dictionary, sk: Dictionary, mult: float) -> void:
	if sk.is_empty():
		return
	e["atk_cd"] = Formulas.attack_interval(_eff_spd(e))
	_emit({
		"type": "cast",
		"actor": int(e["uid"]),
		"hero_id": str(e["id"]),
		"skill_id": str(sk.get("id", "")),
		"skill_name": str(sk.get("name", "")),
		"faction": str(e["faction"]),
		"is_ult": str(e["arch"]) == "boss",
	})
	var e_cache: Dictionary = {}
	for ef in sk.get("effects", []):
		_apply_effect(e, ef, mult, e_cache)
	# After boss successfully casts 天崩 once, restore its normal signature skill
	if bool(e.get("last_stand_pending", false)):
		e["last_stand_pending"] = false
		var base_sk: Dictionary = e.get("base_skill", {})
		if not base_sk.is_empty():
			e["enemy_skill"] = base_sk.duplicate(true)
			e["skill_windup"] = float(_gd().balance.get("windupBoss", 2.0))
			e["skill_cd"] = float(base_sk.get("cd", 8.0)) * float(_gd().balance.get("bossEnrage", {}).get("cd", 0.75))


func _resolve_enemy_charge(e: Dictionary) -> void:
	var sk: Dictionary = e.get("charge_skill", {})
	var mult: float = float(e.get("charge_mult", 1.0))
	e["charge_kind"] = ""
	e["charge_skill"] = {}
	if sk.is_empty():
		return
	_execute_enemy_skill(e, sk, mult)


func _basic_attack(u: Dictionary) -> void:
	var spd: float = _eff_spd(u)
	u["atk_cd"] = Formulas.attack_interval(spd)
	var target = _pick_target(u)
	if target == null:
		return
	_deal_hit(u, target, 1.0, true, false)

	if str(u["side"]) == "ally":
		u["spirit"] = minf(100.0, float(u["spirit"]) + 2.0)
		u["basic_count"] = int(u["basic_count"]) + 1
		if str(u["stance_fx"]) == "tri_strike" and int(u["basic_count"]) % 3 == 0 and bool(target["alive"]):
			var mult: float = 0.65 * (1.3 if _is_exposed(target) else 1.0)
			_deal_hit(u, target, mult, false, false, true)
	else:
		# Enemy brute pierces to the hero behind target
		if str(u["arch"]) == "brute":
			var behind = _ally_behind(target)
			if behind != null:
				_deal_hit(u, behind, 0.6, true, true)
		if str(u.get("trait", "")) == "poison" and bool(target["alive"]):
			_add_dot(u, target, _eff_atk(u) * 0.12, 3.0)


## Every player action on a running battle goes through here so it can be recorded and replayed.
func input(op: String, a = null) -> bool:
	if done:
		return false
	var ok: bool = false
	match op:
		"cast":
			ok = manual_cast_hero(str(a))
		"ult":
			ok = fire_divine_ult(str(a))
		"focus":
			focus_policy = str(a)
			ok = true
		"target":
			manual_target_uid = int(a)
			ok = true
		"auto_cast":
			auto_cast = bool(a)
			ok = true
		"auto_ult":
			auto_ult = bool(a)
			ok = true
	if ok:
		input_log.append({"t": tick, "op": op, "a": a})
	return ok


## Everything a verifier needs to re-run this battle, plus the result the client saw. JSON-safe.
func replay_record() -> Dictionary:
	return {
		"v": REPLAY_VERSION,
		"stage": int(_start["stage"]),
		"setup": _start["setup"],
		"rng": int(_start["rng"]),
		"state": _start["state"],
		"inputs": input_log.duplicate(true),
		"result": outcome(),
	}


## Compact, comparable outcome: who won, when, and a digest of the final board.
func outcome() -> Dictionary:
	var board: Array = []
	for u in allies + enemies:
		board.append([str(u.get("id", "")), int(round(float(u.get("hp", 0.0)))), bool(u.get("alive", false))])
	return {
		"won": won,
		"done": done,
		"ticks": tick,
		"damage": int(round(total_damage_dealt)),
		"digest": JSON.stringify([won, tick, events.size(), int(round(total_damage_dealt)), board]).sha256_text(),
	}


## Re-runs a recorded battle from scratch. The caller compares outcome() with the record's result.
static func replay(record: Dictionary, max_ticks: int = 20000) -> BattleEngine:
	var r := DeterministicRng.new(0)
	r.state = int(record["rng"]) & 0xFFFFFFFF
	var st: Dictionary = (record["state"] as Dictionary).duplicate(true)
	var b := BattleEngine.new(st, int(record["stage"]), r, (record.get("setup", {}) as Dictionary).duplicate(true))
	var inputs: Array = record.get("inputs", [])
	var i: int = 0
	while not b.done and b.tick < max_ticks:
		while i < inputs.size() and int(inputs[i]["t"]) <= b.tick:
			b.input(str(inputs[i]["op"]), inputs[i].get("a"))
			i += 1
		b.step(STEP_S)
	return b


func manual_cast_hero(hero_id: String) -> bool:
	for u in allies:
		if str(u["id"]) == hero_id and bool(u["alive"]) and float(u["skill_cd"]) <= 0.0 and float(u["stun"]) <= 0.0 and float(u["silence"]) <= 0.0:
			cast_hero_skill(u)
			return true
	return false


func cast_hero_skill(u: Dictionary) -> void:
	var is_ult: bool = float(u["spirit"]) >= 100.0 and not (u["ult_skill"] as Dictionary).is_empty()
	var sk: Dictionary = u["ult_skill"] if is_ult else u["active_skill"]
	if sk.is_empty():
		return
	u["skill_cd"] = float(u["skill_cd_max"])
	# Casting a skill uses the hero's action turn (prevents double-acting & instant 0.1s resetOnKill loops)
	u["atk_cd"] = Formulas.attack_interval(_eff_spd(u))
	if is_ult:
		u["spirit"] = 0.0
		if bool(u["awaken2"]):
			u["spirit"] = 15.0
			for a in _living(allies):
				_add_buff(a, "dmg_pct", 0.08, 4.0)
	else:
		u["spirit"] = minf(100.0, float(u["spirit"]) + 45.0)

	_emit({
		"type": "cast",
		"actor": int(u["uid"]),
		"hero_id": str(u["id"]),
		"skill_id": str(sk.get("id", "")),
		"skill_name": str(sk.get("name", "")),
		"faction": str(u["faction"]),
		"is_ult": is_ult,
	})

	var star_mult: float = 1.0 + float(_gd().balance.get("starSkillMult", 0.10)) * float(u["star"])
	var effects: Array = sk.get("effects", [])
	var pre_burn_uids: Dictionary = {}
	if str(u["stance_fx"]) == "burn_splash":
		for e in _living(enemies):
			if not (e["dots"] as Array).is_empty():
				pre_burn_uids[int(e["uid"])] = true
	var hit_enemies: Array = []
	var target_cache: Dictionary = {}
	for ef in effects:
		var hit_list: Array = _apply_effect(u, ef, star_mult, target_cache)
		if str(ef.get("target", "")).begins_with("enemy"):
			for t in hit_list:
				if not hit_enemies.has(t):
					hit_enemies.append(t)

	# Stance: spirit_battery
	if str(u["stance_fx"]) == "spirit_battery":
		var others: Array = _living(allies)
		others.sort_custom(func(a, b): return float(a["spirit"]) < float(b["spirit"]))
		for k in range(mini(2, others.size())):
			others[k]["spirit"] = minf(100.0, float(others[k]["spirit"]) + 12.0)

	# Stance: burn_splash (triggers once per skill cast if any hit enemy was burning)
	if str(u["stance_fx"]) == "burn_splash" and not hit_enemies.is_empty():
		var hit_burning: bool = false
		var hit_uids: Dictionary = {}
		for t in hit_enemies:
			hit_uids[int(t["uid"])] = true
			if pre_burn_uids.has(int(t["uid"])) or not (t["dots"] as Array).is_empty():
				hit_burning = true
		if hit_burning:
			var live_e: Array = _living(enemies)
			var spread_to = null
			var best_hp: float = -1.0
			for e in live_e:
				if not hit_uids.has(int(e["uid"])) and float(e["hp"]) > best_hp:
					best_hp = float(e["hp"])
					spread_to = e
			if spread_to == null:
				for e in live_e:
					if float(e["hp"]) > best_hp:
						best_hp = float(e["hp"])
						spread_to = e
			if spread_to != null:
				var dot_m: float = 1.0 + float(team_fx.get("dotMult", 0.0))
				_add_dot(u, spread_to, _eff_atk(u) * 0.30 * dot_m, 4.0)

	# 1★ Awakening role bonus
	if bool(u["awaken1"]):
		match str(u["role"]):
			"striker":
				for t in hit_enemies:
					if bool(t["alive"]) and _is_exposed(t):
						_deal_hit(u, t, 0.30, false, false)
						break
			"support":
				for a in _living(allies):
					a["skill_cd"] = maxf(0.0, float(a["skill_cd"]) - 1.0)
			"guard":
				var others_a: Array = _living(allies).filter(func(a): return int(a["uid"]) != int(u["uid"]))
				var back_only: Array = others_a.filter(func(a): return int(a["depth"]) == 2)
				var back = _lowest_hp_ratio(back_only if not back_only.is_empty() else others_a)
				if back != null:
					_add_shield(back, float(u["max_hp"]) * 0.08, 5.0)
			"controller":
				for e in _living(enemies):
					_add_buff(e, "def_pct", -0.10, 4.0)


func fire_divine_ult(quality: String = "auto") -> bool:
	if ult_gauge < 100.0 or ult_def.is_empty():
		return false
	ult_gauge = 0.0
	ult_ready_wait = 0.0
	var qmap: Dictionary = _gd().divine_data.get("config", {}).get("quality", {"miss": 0.85, "auto": 1.0, "good": 1.2, "perfect": 1.5})
	var qmult: float = float(qmap.get(quality, 1.0)) * float(_gd().divine_data.get("config", {}).get("power", 1.0)) * (1.0 + float(run_bonus.get("ult_power", 0.0)))

	var live_allies: Array = _living(allies)
	if live_allies.is_empty():
		return false
	# Strongest living hero channels the Team Divine Skill (preserves crit / dmgPct / max_hp)
	var caster: Dictionary = live_allies[0]
	var best_atk: float = _eff_atk(caster)
	for a in live_allies:
		var aa: float = _eff_atk(a)
		if aa > best_atk:
			best_atk = aa
			caster = a

	_emit({
		"type": "ult",
		"faction": str(ult_def.get("faction", "tian")),
		"name": str(ult_def.get("name", "神通")),
		"quality": quality,
		"mult": qmult,
	})
	var ult_cache: Dictionary = {}
	for ef in ult_def.get("effects", []):
		_apply_effect(caster, ef, qmult, ult_cache)
	return true


func _fire_pet_skill() -> void:
	var sk: Dictionary = pet_def.get("skill", {})
	pet_cd = float(sk.get("cd", 10.0))
	var kind: String = str(sk.get("type", "damage"))
	var coef: float = float(sk.get("coef", 1.2)) * pet_mult
	_emit({"type": "pet", "pet_id": str(pet_def.get("id", "")), "name": str(sk.get("name", "神獸技"))})
	var live_e: Array = _living(enemies)
	var live_a: Array = _living(allies)
	match kind:
		"damage":
			if not live_e.is_empty():
				var t = live_e[0]
				var dmg: int = Formulas.calc_damage(pet_atk, coef, float(t["def"]), 0.0, 1.0, false, 1.5)
				_apply_damage(null, t, dmg, false, false, false, true)
		"damage_all":
			for t in live_e:
				var dmg: int = Formulas.calc_damage(pet_atk, coef, float(t["def"]), 0.0, 1.0, false, 1.5)
				_apply_damage(null, t, dmg, false, false, false, true)
		"dot":
			for t in live_e:
				_add_dot(null, t, pet_atk * coef * 0.3, 4.0)
		"shield":
			for a in live_a:
				_add_shield(a, float(a["max_hp"]) * minf(0.6, coef), 6.0)
		"heal":
			for a in live_a:
				var h: float = floor(pet_atk * coef)
				_heal_unit(null, a, h)
		"buff_spd":
			for a in live_a:
				_add_buff(a, "spd_pct", minf(0.8, coef), 6.0)


func _heal_unit(actor, target: Dictionary, raw_amt: float) -> float:
	if not bool(target["alive"]) or raw_amt <= 0.0:
		return 0.0
	# 重傷: negative heal_pct debuffs on the target cut healing received (never below 20%)
	var cut: float = 0.0
	for bf in target["buffs"]:
		if str(bf["stat"]) == "heal_pct" and float(bf["val"]) < 0.0:
			cut += float(bf["val"])
	var amt: float = raw_amt
	if cut < 0.0:
		amt = floor(amt * maxf(0.2, 1.0 + cut))
	if amt <= 0.0:
		return 0.0
	var before: float = float(target["hp"])
	target["hp"] = minf(float(target["max_hp"]), before + amt)
	var actual: float = float(target["hp"]) - before
	var overflow: float = maxf(0.0, amt - actual)
	if actor != null and str(actor["side"]) == "ally" and str(target["side"]) == "ally":
		_record_report(actor, "heal", actual)
		if overflow > 0.0 and str(actor.get("role", "")) == "support":
			var ward: float = minf(float(target["max_hp"]) * float(_gd().balance.get("overhealWardCap", 0.15)), overflow * float(_gd().balance.get("overhealWard", 0.30)))
			if ward > 0.0:
				_add_shield(target, ward, float(_gd().balance.get("overhealWardDur", 5.0)))
		if str(actor.get("stance_fx", "")) == "heal_haste":
			_add_buff(target, "spd_pct", 0.15, 4.0)
	_emit({"type": "heal", "actor": int(actor["uid"]) if actor != null else -1, "target": int(target["uid"]), "amount": int(floor(actual))})
	return actual


func _apply_effect(actor: Dictionary, ef: Dictionary, mult: float, target_cache: Dictionary = {}) -> Array:
	var etype: String = str(ef.get("type", ""))
	var is_ally: bool = str(actor["side"]) == "ally"
	var tgt_key: String = str(ef.get("target", "enemy_one"))
	var targets: Array
	if target_cache.has(tgt_key):
		targets = target_cache[tgt_key]
	else:
		targets = _resolve_targets(actor, tgt_key)
		target_cache[tgt_key] = targets
	var is_aoe: bool = tgt_key in ["enemy_all", "enemy_row", "enemy_line"]

	match etype:
		"damage":
			var hits: int = maxi(1, int(ef.get("hits", 1)))
			var shatter: bool = bool(ef.get("shatter", false))
			var base_per_hit: float = (float(ef.get("coef", 1.0)) * mult) / float(hits)
			if shatter:
				base_per_hit *= 1.15
			var ult_scale: float = 1.0 / float(hits)
			var killed_any: bool = false
			for t in targets:
				if not bool(t["alive"]):
					continue
				if shatter:
					t["shields"] = []
				var per_hit_coef: float = base_per_hit
				if ef.has("vsExposed") and _is_exposed(t):
					per_hit_coef *= (1.0 + float(ef["vsExposed"]))
				if ef.has("execute"):
					var ex: Dictionary = ef["execute"]
					if float(t["hp"]) / maxf(1.0, float(t["max_hp"])) < float(ex.get("below", 0.35)):
						per_hit_coef *= float(ex.get("mult", 1.5))
				for _h in range(hits):
					if not bool(t["alive"]):
						break
					_deal_hit(actor, t, per_hit_coef, false, is_aoe, false, ult_scale)
					if not bool(t["alive"]):
						killed_any = true
			if killed_any and bool(ef.get("resetOnKill", false)):
				actor["skill_cd"] = 0.0
				if is_ally:
					actor["spirit"] = minf(100.0, float(actor["spirit"]) + 20.0)
		"heal":
			var is_group: bool = tgt_key == "ally_all"
			var heal_mult: float = 1.0 + float(actor.get("heal_pct", 0.0))
			if is_ally:
				heal_mult += float(team_fx.get("healMult", 0.0))
				if affix.has("fx") and affix["fx"].has("allyHeal"):
					heal_mult *= (1.0 + float(affix["fx"]["allyHeal"]))
			for t in targets:
				if not bool(t["alive"]):
					continue
				var missing: float = 1.0 - float(t["hp"]) / maxf(1.0, float(t["max_hp"]))
				var scale_m: float = 1.0 + float(ef.get("scaleMissing", 0.0)) * missing
				var amt: float = floor(_eff_atk(actor) * float(ef.get("coef", 1.0)) * mult * maxf(0.0, heal_mult) * scale_m)
				if is_group and is_ally:
					var last_src: int = int(t.get("last_group_heal_src", -1))
					if last_src != int(actor["uid"]) and elapsed - float(t.get("last_group_heal_at", -99.0)) < float(_gd().balance.get("groupHealWindow", 4.0)):
						amt = floor(amt * float(_gd().balance.get("groupHealStack", 0.45)))
					t["last_group_heal_at"] = elapsed
					t["last_group_heal_src"] = int(actor["uid"])
				_heal_unit(actor, t, amt)
		"shield":
			var sh_mult: float = (1.0 + float(team_fx.get("shieldMult", 0.0))) if is_ally else 1.0
			for t in targets:
				if not bool(t["alive"]):
					continue
				var amt: float = floor(float(actor["max_hp"]) * float(ef.get("coef", 0.15)) * mult * sh_mult)
				_add_shield(t, amt, float(ef.get("dur", 5.0)))
				if is_ally:
					_record_report(actor, "shield", amt)
				_emit({"type": "shield", "actor": int(actor["uid"]), "target": int(t["uid"]), "amount": int(amt)})
		"dot":
			var dot_m: float = (1.0 + float(team_fx.get("dotMult", 0.0))) if is_ally else 1.0
			if affix.has("fx") and affix["fx"].has("dotMult"):
				dot_m *= (1.0 + float(affix["fx"]["dotMult"]))
			var dur: float = maxf(1.0, float(ef.get("dur", 4.0)))
			var dps: float = _eff_atk(actor) * float(ef.get("coef", 0.5)) * mult * dot_m
			for t in targets:
				if bool(t["alive"]):
					_add_dot(actor, t, dps, dur)
		"stun":
			var dur: float = float(ef.get("dur", 1.5)) + (float(team_fx.get("stunPlus", 0.0)) if is_ally else 0.0)
			for t in targets:
				if not bool(t["alive"]):
					continue
				_apply_cc(actor, t, "stun", dur)
		"silence":
			var dur: float = float(ef.get("dur", 2.0))
			for t in targets:
				if not bool(t["alive"]):
					continue
				_apply_cc(actor, t, "silence", dur)
		"taunt":
			actor["taunt"] = maxf(float(actor["taunt"]), float(ef.get("dur", 3.0)))
			if is_ally and str(actor.get("stance_fx", "")) == "taunt_ward":
				var h: float = floor(float(actor["max_hp"]) * 0.10)
				_heal_unit(actor, actor, h)
		"buff", "debuff":
			var stat: String = str(ef.get("stat", "atk_pct"))
			var val: float = float(ef.get("value", 0.1))
			if etype == "debuff" and val > 0.0:
				val = -val
			for t in targets:
				if bool(t["alive"]):
					_add_buff(t, stat, val, float(ef.get("dur", 5.0)))
		"detonate":
			for t in targets:
				if not bool(t["alive"]) or (t["dots"] as Array).is_empty():
					continue
				var rem: float = 0.0
				for d in t["dots"]:
					rem += maxf(1.0, floor(float(d["dps"]))) * maxf(1.0, ceil(float(d["dur"])))
				t["dots"] = []
				var dmg: int = maxi(1, int(floor(rem * float(ef.get("coef", 1.0)))))
				_apply_damage(actor, t, dmg, false, true, false, false)
		"cleanse":
			for t in targets:
				if not bool(t["alive"]):
					continue
				t["stun"] = 0.0
				t["silence"] = 0.0
				t["dots"] = []
				var clean_b: Array = []
				for bf in t["buffs"]:
					if float(bf["val"]) >= 0.0:
						clean_b.append(bf)
				t["buffs"] = clean_b
		"cdcut":
			var cut: float = float(ef.get("value", 2.0))
			for t in targets:
				if bool(t["alive"]):
					t["skill_cd"] = maxf(0.0, float(t["skill_cd"]) - cut)
		"revive":
			var friends_pool: Array = _living(allies if is_ally else enemies)
			for t in targets:
				var who = t
				if not bool(who["alive"]) or bool(who.get("revive_used", false)):
					var candidates: Array = friends_pool.filter(func(a): return not bool(a.get("revive_used", false)))
					who = _lowest_hp_ratio(candidates)
				if who != null and bool(who["alive"]) and not bool(who.get("revive_used", false)):
					who["revive_dur"] = float(ef.get("dur", 8.0))
					who["revive_pct"] = float(ef.get("hpPct", 0.35))
		"domain":
			var ddur: float = float(ef.get("dur", 10.0)) + (2.0 if bool(actor.get("awaken2", false)) else 0.0)
			active_domain = {
				"id": str(ef.get("domain", "pureland")),
				"name": str(ef.get("name", "神域展開")),
				"stat": str(ef.get("stat", "atk_pct")),
				"value": float(ef.get("value", 0.25)),
				"left": ddur,
				"caster_side": str(actor["side"]),
			}
			_emit({
				"type": "domain",
				"actor": int(actor["uid"]),
				"domain": active_domain["id"],
				"name": active_domain["name"],
				"dur": ddur,
			})
	return targets


func _apply_cc(actor: Dictionary, target: Dictionary, kind: String, dur: float) -> void:
	var eff_dur: float = dur
	var boss_shrugged: bool = false
	if kind == "stun" and str(target.get("arch", "")) == "boss":
		var dr_list: Array = _gd().balance.get("bossCcDr", [1.0, 0.5, 0.25])
		var idx: int = int(target.get("boss_cc_count", 0))
		if idx >= dr_list.size():
			boss_shrugged = true
		else:
			eff_dur = dur * float(_gd().balance.get("bossStunMult", 0.5)) * float(dr_list[idx])
			target["boss_cc_count"] = idx + 1
			target["boss_cc_reset"] = eff_dur + float(_gd().balance.get("bossCcReset", 8.0))

	if boss_shrugged:
		# Even when a World Boss shrugs off stuns, a stun during its charge still breaks the charge
		if is_world_boss and float(target.get("charge_left", 0.0)) > 0.0:
			target["charge_left"] = 0.0
			target["charge_kind"] = ""
			target["charge_skill"] = {}
			target["break_left"] = 4.0
			_emit({"type": "interrupt", "actor": int(actor["uid"]), "target": int(target["uid"])})
		return

	if kind == "stun":
		target["stun"] = maxf(float(target["stun"]), eff_dur)
		_emit({"type": "stun", "actor": int(actor["uid"]), "target": int(target["uid"]), "dur": eff_dur})
	else:
		target["silence"] = maxf(float(target["silence"]), eff_dur)
		target["skill_cd"] = float(target["skill_cd"]) + eff_dur * 0.7

	# Interrupt charging boss/caster/brute/gaze!
	if float(target.get("charge_left", 0.0)) > 0.0:
		target["charge_left"] = 0.0
		target["charge_kind"] = ""
		target["charge_skill"] = {}
		if is_world_boss:
			target["break_left"] = 4.0
		_emit({"type": "interrupt", "actor": int(actor["uid"]), "target": int(target["uid"])})

	# Stance: interrupt_punish (ally only)
	if str(actor["side"]) == "ally" and str(actor.get("stance_fx", "")) == "interrupt_punish":
		_add_buff(target, "def_pct", -0.20, 5.0)
		ult_gauge = minf(100.0, ult_gauge + 5.0)


func _deal_hit(actor: Dictionary, target: Dictionary, coef: float, is_basic: bool, is_aoe: bool, force_crit: bool = false, ult_scale: float = 1.0) -> void:
	if not bool(target["alive"]):
		return
	# Enemy dodge trait (35% single-target)
	if str(target["side"]) == "enemy" and str(target.get("trait", "")) == "dodge" and not is_aoe:
		if rng.next_float() < 0.35:
			_emit({"type": "dodge", "target": int(target["uid"])})
			return

	var atk_val: float = _eff_atk(actor)
	var def_mod: float = _sum_buff(target, "def_pct")
	var adv: float = Formulas.faction_mult(str(actor["faction"]), str(target["faction"]))
	if run_bonus.has("adv_scale"): # 相剋週: counters and penalties both stretched
		adv = 1.0 + (adv - 1.0) * float(run_bonus["adv_scale"])
	var dmg_pct: float = float(actor.get("dmg_pct", 0.0)) + _sum_buff(actor, "dmg_pct")
	var crit_rate: float = clampf(float(actor.get("crit", 0.05)) + _sum_buff(actor, "crit"), 0.0, 1.0)
	var crit_dmg: float = float(actor.get("crit_dmg", 1.5)) + _sum_buff(actor, "crit_dmg")
	var is_crit: bool = force_crit or (rng.next_float() < crit_rate)

	var dmg: float = float(Formulas.calc_damage(atk_val, coef, float(target["def"]), dmg_pct, adv, is_crit, crit_dmg, def_mod))
	if float(run_bonus.get("back_taken", 0.0)) > 0.0 and int(target.get("depth", 0)) == 2:
		dmg *= 1.0 + float(run_bonus["back_taken"])
	if not run_bonus.is_empty() and str(actor.get("side", "")) == "ally":
		if float(target["hp"]) < float(target["max_hp"]) * 0.3:
			dmg *= 1.0 + float(run_bonus.get("execute", 0.0))
		if float(actor["hp"]) < float(actor["max_hp"]) * 0.5:
			dmg *= 1.0 + float(run_bonus.get("low_hp_dmg", 0.0))

	# Tactical multipliers
	if _is_exposed(target):
		dmg *= float(_gd().balance.get("exposedMult", 1.2))
		if str(actor.get("stance_fx", "")) == "exposed_surge":
			dmg *= 1.18
			actor["spirit"] = minf(100.0, float(actor["spirit"]) + 6.0)
		if str(actor.get("gear4", "")) == "jiuyou":
			dmg *= 1.10

	if str(actor.get("stance_fx", "")) == "boss_slayer":
		if str(target.get("arch", "")) == "boss" or float(target["hp"]) / maxf(1.0, float(target["max_hp"])) >= 0.6:
			dmg *= 1.18

	if str(target["side"]) == "enemy":
		if is_basic and str(target.get("trait", "")) == "ironhide":
			dmg *= 0.5
		if str(target.get("trait", "")) == "pack":
			var peers: int = 0
			for peer_e in _living(enemies):
				if int(peer_e["uid"]) != int(target["uid"]) and str(peer_e.get("trait", "")) == "pack":
					peers += 1
			dmg *= (1.0 - minf(0.36, float(peers) * 0.12))
		if str(target.get("trait", "")) == "decoy" and float(target["taunt"]) > 0.0:
			dmg *= 0.5
		if str(target.get("trait", "")) != "guard" and _has_living_trait(enemies, "guard"):
			dmg *= 0.7
		if not is_aoe and str(target.get("trait", "")) != "guard" and int(target["depth"]) == 2 and _has_living_front(enemies):
			dmg *= 0.75
		if float(target.get("break_left", 0.0)) > 0.0:
			dmg *= 2.0
		if affix.has("fx") and affix["fx"].has("enemyTaken"):
			dmg *= (1.0 + float(affix["fx"]["enemyTaken"]))
	else:
		if str(target.get("stance_fx", "")) == "taunt_ward" and float(target["taunt"]) > 0.0:
			dmg *= 0.82

	var final_dmg: int = maxi(1, int(floor(dmg)))
	_apply_damage(actor, target, final_dmg, is_crit, false, is_basic, false, ult_scale)

	# Crit hooks (天罡 4pc + crit_echo stance)
	if is_crit and str(actor["side"]) == "ally" and bool(actor["alive"]):
		if str(actor.get("gear4", "")) == "tiangang":
			actor["spirit"] = minf(100.0, float(actor["spirit"]) + 4.0)
		if str(actor.get("stance_fx", "")) == "crit_echo" and float(actor["crit_echo_cd"]) <= 0.0:
			actor["crit_echo_cd"] = 1.0
			actor["skill_cd"] = maxf(0.0, float(actor["skill_cd"]) - 0.6)
			actor["spirit"] = minf(100.0, float(actor["spirit"]) + 4.0)

	# Lifesteal
	var ls: float = float(actor.get("lifesteal", 0.0)) + _sum_buff(actor, "lifesteal")
	if str(actor.get("stance_fx", "")) == "low_hp_fury" and float(actor["hp"]) / maxf(1.0, float(actor["max_hp"])) < 0.55:
		ls += 0.10
	if ls > 0.0 and bool(actor["alive"]):
		var heal_amt: float = floor(float(final_dmg) * ls)
		if heal_amt > 0.0:
			_heal_unit(actor, actor, heal_amt)

	# Reflect (Thorns / Fortress) — only if target survived the hit
	var has_active_shield: bool = false
	for sh in target["shields"]:
		if float(sh["amt"]) > 0.0:
			has_active_shield = true
			break
	var refl: float = float(target.get("reflect", 0.0)) + _sum_buff(target, "reflect")
	if str(target.get("stance_fx", "")) == "shield_bash" and has_active_shield:
		refl += 0.15
	if refl > 0.0 and bool(target["alive"]) and bool(actor["alive"]):
		var rdmg: int = maxi(1, int(floor(float(final_dmg) * refl)))
		_apply_damage(null, actor, rdmg, false, false, false, false)


func _apply_damage(actor, target: Dictionary, dmg: int, is_crit: bool, is_dot: bool, _is_basic: bool, _is_pet: bool, ult_scale: float = 1.0) -> void:
	if not bool(target["alive"]):
		return
	var rem: float = float(dmg)
	for sh in target["shields"]:
		if rem <= 0.0:
			break
		var absorb: float = minf(float(sh["amt"]), rem)
		sh["amt"] = float(sh["amt"]) - absorb
		rem -= absorb

	var hp_loss: float = minf(float(target["hp"]), rem)
	target["hp"] = float(target["hp"]) - hp_loss

	if str(target["side"]) == "enemy":
		total_damage_dealt += float(dmg)
		if actor != null:
			_record_report(actor, "damage", float(dmg))
			if not is_dot:
				_ult_add(1.6 * ult_scale * (1.5 if is_crit else 1.0))
	else:
		_record_report(target, "taken", float(dmg))
		var lost_pct: float = (hp_loss / maxf(1.0, float(target["max_hp"]))) * 100.0
		_ult_add(lost_pct * 0.5)

	var feel_tier: String = "small"
	var pct_max: float = float(dmg) / maxf(1.0, float(target["max_hp"]))
	if pct_max >= 0.22:
		feel_tier = "heavy"
	elif pct_max >= 0.08:
		feel_tier = "medium"

	_emit({
		"type": "crit" if is_crit else ("dot" if is_dot else "hit"),
		"actor": int(actor["uid"]) if actor != null else -1,
		"target": int(target["uid"]),
		"amount": dmg,
		"tier": feel_tier,
		"side": str(target["side"]),
	})

	if float(target["hp"]) <= 0.0:
		# 屍變 trait: first non-burn death immediately revives at 40% HP while stunned (matches TS kill())
		if str(target["side"]) == "enemy" and str(target.get("trait", "")) == "revive" and not bool(target.get("revived_once", false)) and not is_dot:
			target["revived_once"] = true
			target["hp"] = maxf(1.0, floor(float(target["max_hp"]) * float(_gd().traits_data.get("numbers", {}).get("reviveHp", 0.4))))
			target["dots"] = []
			target["buffs"] = []
			target["charge_left"] = 0.0
			target["charge_kind"] = ""
			target["charge_skill"] = {}
			target["stun"] = float(_gd().traits_data.get("numbers", {}).get("reviveDelay", 2.0))
			_emit({"type": "heal", "target": int(target["uid"]), "amount": int(target["hp"]), "revive": true})
			return

		# Check 不死庇護 revive (works for both allies and enemies like 白骨回生)
		if float(target.get("revive_dur", 0.0)) > 0.0 and not bool(target.get("revive_used", false)):
			target["revive_used"] = true
			target["revive_dur"] = 0.0
			target["hp"] = maxf(1.0, floor(float(target["max_hp"]) * float(target.get("revive_pct", 0.35))))
			target["dots"] = []
			target["stun"] = 0.0
			target["silence"] = 0.0
			if str(target["side"]) == "ally":
				target["spirit"] = minf(100.0, float(target["spirit"]) + 50.0)
			_emit({"type": "heal", "target": int(target["uid"]), "amount": int(target["hp"]), "revive": true})
			return

		target["alive"] = false
		target["hp"] = 0.0
		target["charge_left"] = 0.0
		target["charge_kind"] = ""
		target["charge_skill"] = {}
		if int(target["uid"]) == manual_target_uid:
			manual_target_uid = -1
		_emit({"type": "death", "target": int(target["uid"]), "side": str(target["side"]), "is_boss": str(target.get("arch", "")) == "boss"})

		if str(target["side"]) == "enemy":
			if not bool(target.get("summoned", false)):
				pending_kills.append({"uid": int(target["uid"]), "id": str(target["id"]), "boss": str(target.get("arch", "")) == "boss"})
			_ult_add(5.0)
			if float(run_bonus.get("kill_heal", 0.0)) > 0.0:
				for a in _living(allies):
					_heal_unit(null, a, floor(float(a["max_hp"]) * float(run_bonus["kill_heal"])))
			if actor != null:
				_record_report(actor, "kills", 1.0)
				if str(actor.get("stance_fx", "")) == "kill_frenzy" and bool(actor["alive"]):
					_heal_unit(actor, actor, floor(float(actor["max_hp"]) * 0.15))
					actor["skill_cd"] = maxf(0.0, float(actor["skill_cd"]) - 2.5)
			# Campaign boss dies -> its escorts & summons vanish with it
			if int(target["uid"]) == _boss_uid:
				for peer in enemies:
					if bool(peer["alive"]) and int(peer["uid"]) != int(target["uid"]):
						peer["alive"] = false
						peer["hp"] = 0.0
						peer["charge_left"] = 0.0
						peer["charge_kind"] = ""
						_emit({"type": "death", "target": int(peer["uid"]), "side": "enemy", "is_boss": false})
				return
			# Enemy death traits: split / devour
			if str(target.get("trait", "")) == "split" and _living(enemies).size() + 2 <= 6:
				for s_i in range(2):
					# Shallow copy: a deep copy loops forever once burns and poisons point at each other
					# (a DoT keeps a reference to the unit that applied it). Every container is reset below.
					var mini_e: Dictionary = target.duplicate(false)
					mini_e["base_skill"] = {}
					mini_e["charge_skill"] = {}
					mini_e["uid"] = _alloc_uid()
					mini_e["trait"] = ""
					mini_e["summoned"] = true
					mini_e["enemy_skill"] = {}
					mini_e["alive"] = true
					mini_e["max_hp"] = maxf(10.0, floor(float(target["max_hp"]) * 0.35))
					mini_e["hp"] = mini_e["max_hp"]
					mini_e["atk"] = maxf(1.0, floor(float(target["atk"]) * 0.5))
					mini_e["shields"] = []
					mini_e["dots"] = []
					mini_e["buffs"] = []
					mini_e["lane"] = clampf(float(target["lane"]) + (-0.45 if s_i == 0 else 0.45), 0.0, 2.0)
					mini_e["seat"] = enemies.size()
					enemies.append(mini_e)
			for peer in _living(enemies):
				if str(peer.get("trait", "")) == "devour" and int(peer["devour_stacks"]) < 5:
					peer["devour_stacks"] = int(peer["devour_stacks"]) + 1
					_add_buff(peer, "atk_pct", 0.15, 999.0)


func _eff_atk(u: Dictionary) -> float:
	var mod: float = _sum_buff(u, "atk_pct")
	if str(u["side"]) == "enemy" and str(u.get("trait", "")) == "frenzy" and float(u["hp"]) / maxf(1.0, float(u["max_hp"])) < 0.4:
		mod += 0.5
	if str(u.get("stance_fx", "")) == "low_hp_fury" and float(u["hp"]) / maxf(1.0, float(u["max_hp"])) < 0.55:
		mod += 0.2
	return maxf(1.0, float(u["atk"]) * (1.0 + mod))


func _eff_spd(u: Dictionary) -> float:
	var mod: float = _sum_buff(u, "spd_pct")
	if str(u["side"]) == "enemy" and str(u.get("trait", "")) == "frenzy" and float(u["hp"]) / maxf(1.0, float(u["max_hp"])) < 0.4:
		mod += 0.3
	return maxf(10.0, float(u["spd"]) * (1.0 + mod))


func _sum_buff(u: Dictionary, stat: String) -> float:
	var total: float = 0.0
	for bf in u["buffs"]:
		if str(bf["stat"]) == stat:
			total += float(bf["val"])
	if not active_domain.is_empty() and str(active_domain["caster_side"]) == str(u["side"]) and str(active_domain["stat"]) == stat:
		total += float(active_domain["value"])
	return total


func _is_exposed(u: Dictionary) -> bool:
	return float(u["stun"]) > 0.0 or not (u["dots"] as Array).is_empty() or _sum_buff(u, "def_pct") < 0.0


func _add_shield(u: Dictionary, amt: float, dur: float) -> void:
	if amt <= 0.0:
		return
	u["shields"].append({"amt": amt, "dur": dur})


func _add_buff(u: Dictionary, stat: String, val: float, dur: float) -> void:
	u["buffs"].append({"stat": stat, "val": val, "dur": dur})


func _add_dot(src, target: Dictionary, dps: float, dur: float) -> void:
	target["dots"].append({"src": src, "dps": dps, "dur": dur, "tick": 1.0})


func _pick_target(actor: Dictionary):
	var foes: Array = _living(enemies if str(actor["side"]) == "ally" else allies)
	if foes.is_empty():
		return null
	# Taunt always pulls
	for f in foes:
		if float(f["taunt"]) > 0.0:
			return f
	if str(actor["side"]) == "ally":
		if manual_target_uid > 0:
			for f in foes:
				if int(f["uid"]) == manual_target_uid:
					return f
		match focus_policy:
			"back":
				var backs: Array = foes.filter(func(x): return int(x["depth"]) == 2)
				return _lowest_hp_ratio(backs if not backs.is_empty() else foes)
			"weak":
				return _lowest_hp_ratio(foes)
			"threat":
				return _highest_threat(foes)
			_:
				var fronts: Array = foes.filter(func(x): return int(x["depth"]) == 0)
				return fronts[0] if not fronts.is_empty() else foes[0]
	else:
		# Arrow formation eye draws melee
		if bool(formation.get("draw", false)) and str(actor.get("arch", "")) != "caster":
			for f in foes:
				if bool(f.get("is_eye", false)):
					return f
		if str(actor.get("arch", "")) == "caster":
			var backs: Array = foes.filter(func(x): return int(x["depth"]) == 2)
			return _lowest_hp_ratio(backs if not backs.is_empty() else foes)
		var fronts: Array = foes.filter(func(x): return int(x["depth"]) == 0)
		var pool: Array = fronts if not fronts.is_empty() else foes
		pool.sort_custom(func(a, b): return absf(float(a["lane"]) - float(actor["lane"])) < absf(float(b["lane"]) - float(actor["lane"])))
		return pool[0]


func _resolve_targets(actor: Dictionary, target_kind: String) -> Array:
	var foe_pool: Array = _living(enemies if str(actor["side"]) == "ally" else allies)
	var ally_pool: Array = _living(allies if str(actor["side"]) == "ally" else enemies)
	match target_kind:
		"self":
			return [actor]
		"ally_all":
			return ally_pool
		"ally_lowhp":
			var low = _lowest_hp_ratio(ally_pool)
			return [low] if low != null else []
		"enemy_all":
			return foe_pool
		"enemy_back":
			var backs: Array = foe_pool.filter(func(x): return int(x["depth"]) == 2)
			var pick_b = _lowest_hp_ratio(backs if not backs.is_empty() else foe_pool)
			return [pick_b] if pick_b != null else []
		"enemy_row":
			var fronts: Array = foe_pool.filter(func(x): return int(x["depth"]) == 0)
			return fronts if not fronts.is_empty() else foe_pool
		"enemy_line":
			var main_t = _pick_target(actor)
			if main_t == null:
				return []
			var out: Array = [main_t]
			for f in foe_pool:
				if int(f["uid"]) != int(main_t["uid"]) and absf(float(f["lane"]) - float(main_t["lane"])) <= 0.65:
					out.append(f)
			return out
		_:
			var one = _pick_target(actor)
			return [one] if one != null else []


func _ally_behind(front_unit: Dictionary):
	var best = null
	for a in _living(allies):
		if int(a["depth"]) > int(front_unit["depth"]) and absf(float(a["lane"]) - float(front_unit["lane"])) <= 0.65:
			if best == null or int(a["depth"]) < int(best["depth"]):
				best = a
	return best


func _skill_breaks_charge(u: Dictionary) -> bool:
	var is_ult: bool = float(u.get("spirit", 0.0)) >= 100.0 and not (u.get("ult_skill", {}) as Dictionary).is_empty()
	var sk: Dictionary = u["ult_skill"] if is_ult else u.get("active_skill", {})
	for ef in sk.get("effects", []):
		var t: String = str(ef.get("type", ""))
		if t == "stun" or t == "silence":
			return true
	return false


func _any_ally_needs_support() -> bool:
	for a in _living(allies):
		if float(a["hp"]) / maxf(1.0, float(a["max_hp"])) < 0.90:
			return true
		if float(a["stun"]) > 0.0 or not (a["dots"] as Array).is_empty():
			return true
	return false


func _living(list: Array) -> Array:
	return list.filter(func(u): return bool(u["alive"]))


func _living_or_reviving(list: Array) -> Array:
	return list.filter(func(u): return bool(u["alive"]) or float(u.get("revive_pending", -1.0)) > 0.0)


func _has_living_trait(list: Array, tid: String) -> bool:
	for u in list:
		if bool(u["alive"]) and str(u.get("trait", "")) == tid:
			return true
	return false


func _has_living_front(list: Array) -> bool:
	for u in list:
		if bool(u["alive"]) and int(u["depth"]) == 0:
			return true
	return false


func _lowest_hp_ratio(list: Array):
	var best = null
	var br: float = 2.0
	for u in list:
		var r: float = float(u["hp"]) / maxf(1.0, float(u["max_hp"]))
		if r < br:
			br = r
			best = u
	return best


func _highest_atk(list: Array):
	var best = null
	var ba: float = -1.0
	for u in list:
		var a: float = _eff_atk(u)
		if a > ba:
			ba = a
			best = u
	return best


func _highest_threat(list: Array):
	var best = null
	var bs: int = -1
	for u in list:
		var score: int = 1
		if float(u.get("charge_left", 0.0)) > 0.0:
			score = 100
		else:
			match str(u.get("trait", "")):
				"mend": score = 80
				"gaze": score = 70
				"silence": score = 65
				"curse": score = 60
				"devour": score = 55
				"guard": score = 10
				_: score = 40 if str(u.get("arch", "")) == "caster" else 20
		if score > bs:
			bs = score
			best = u
	return best


func _record_report(u: Dictionary, field: String, val: float) -> void:
	var hid: String = str(u.get("id", ""))
	if _report_by_hero.has(hid):
		_report_by_hero[hid][field] = float(_report_by_hero[hid][field]) + val


func build_report() -> Dictionary:
	var rows: Array = _report_by_hero.values()
	rows.sort_custom(func(a, b): return float(a["damage"]) > float(b["damage"]))
	var total_dmg: float = 0.0
	var mvp_id: String = ""
	var mvp_score: float = -1.0
	for r in rows:
		total_dmg += float(r["damage"])
		var score: float = float(r["damage"]) + float(r["heal"]) * 1.1 + float(r["taken"]) * 0.35
		if score > mvp_score:
			mvp_score = score
			mvp_id = str(r["id"])
	return {
		"won": won,
		"stage": stage,
		"elapsed": elapsed,
		"totalDamage": total_dmg,
		"mvp": mvp_id,
		"rows": rows,
	}
