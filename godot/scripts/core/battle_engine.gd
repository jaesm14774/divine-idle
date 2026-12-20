class_name BattleEngine
extends RefCounted
## Deterministic fixed-step (0.1s) 5v5 battle engine for Divine Idle (Godot 4 native core).
## Mirrors src/core/battle.ts: 3 waves, 14 skill effects, 15 monster traits, 12 dual stances,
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

var _next_uid: int = 1
var _state_ref: Dictionary = {}
var _custom_setup: Dictionary = {}
var _report_by_hero: Dictionary = {}


static func _gd() -> Node:
	return (Engine.get_main_loop() as SceneTree).root.get_node("GameData")


func _init(state: Dictionary, p_stage: int, p_rng: DeterministicRng, custom_setup: Dictionary = {}) -> void:
	_state_ref = state
	stage = maxi(1, p_stage)
	rng = p_rng
	_custom_setup = custom_setup
	is_world_boss = bool(custom_setup.get("world_boss", false))
	is_boss = bool(custom_setup.get("is_boss", _gd().is_boss_stage(stage))) or is_world_boss
	total_waves = int(custom_setup.get("waves", 1 if is_world_boss else 3))
	time_limit = float(custom_setup.get("time_limit", _gd().balance.get("bossTime", 90) if is_boss else _gd().balance.get("stageTime", 60)))
	focus_policy = str(state.get("tactic", {}).get("focus", "front"))
	formation = _gd().formation_of(str(state.get("formation", "free")))
	affix = custom_setup.get("affix", _gd().affix_of(stage))
	team_fx = Formulas.team_fx(state.get("team", []))
	var form_team: Dictionary = formation.get("team", {})
	for k in form_team.keys():
		team_fx[k] = float(team_fx.get(k, 0.0)) + float(form_team[k])

	_spawn_allies(state)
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
	var team_atk_sum: float = 0.0
	for u in allies:
		team_atk_sum += float(u["atk"])
	pet_atk = team_atk_sum / float(maxi(1, allies.size()))
	pet_cd = float(pet_def.get("skill", {}).get("cd", 10.0)) * 0.5


func _spawn_wave(wave_num: int) -> void:
	wave = wave_num
	enemies.clear()

	# Wave-start shields (菩提 4pc & shield_bash stance)
	for u in allies:
		if not bool(u["alive"]):
			continue
		if str(u["gear4"]) == "puti":
			_add_shield(u, float(u["max_hp"]) * 0.08, 12.0)
		if str(u["stance_fx"]) == "shield_bash":
			_add_shield(u, float(u["max_hp"]) * 0.14, 10.0)

	var custom_enemies: Array = _custom_setup.get("enemies", [])
	if not custom_enemies.is_empty():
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
		var camp_hp: float = float(_gd().balance.get("campaignHp", 1.4)) * Formulas.campaign_tough(stage) * _gd().endless_tough_of(stage) * strength
		var camp_atk: float = Formulas.campaign_atk(stage) * Formulas.campaign_tough(stage) * _gd().endless_tough_of(stage) * strength
		if not is_boss and stage <= 12:
			camp_hp *= Formulas.early_hp(stage)

		if is_boss and wave == total_waves:
			var bid: String = str(_custom_setup.get("boss_id", _gd().boss_of(stage)))
			if is_world_boss:
				enemies.append(_make_enemy(bid, 9999.0, camp_atk * 0.75, 0, 1))
			else:
				enemies.append(_make_enemy(bid, camp_hp, camp_atk, 0, 3))
				var escort_id: String = str(pool[0])
				enemies.append(_make_enemy(escort_id, camp_hp * 0.8, camp_atk * 0.8, 1, 3))
				enemies.append(_make_enemy(escort_id, camp_hp * 0.8, camp_atk * 0.8, 2, 3))
		else:
			var count: int = mini(4, Formulas.early_crowd(stage)) if (stage <= 12 and not is_boss) else (3 if wave == 1 else (4 if wave == 2 else 4))
			for i in range(count):
				var eid: String = str(pool[(wave + i + stage) % pool.size()])
				enemies.append(_make_enemy(eid, camp_hp, camp_atk, i, count))

	# Affix: 金剛結界 enemy shield
	if affix.has("fx") and affix["fx"].has("enemyShield"):
		var pct: float = float(affix["fx"]["enemyShield"])
		for e in enemies:
			_add_shield(e, float(e["max_hp"]) * pct, 20.0)

	_emit({"type": "wave", "wave": wave, "total": total_waves, "stage": stage})


func _make_enemy(enemy_id: String, hp_mult: float, atk_mult: float, idx: int, total: int) -> Dictionary:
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

	var tr: Dictionary = _gd().trait_of(enemy_id)
	var tid: String = str(tr.get("id", ""))
	var is_back: bool = arch == "caster" or tid == "guard" or tid == "mend" or tid == "gaze"
	var depth: int = 2 if is_back else 0
	var lane: float = 1.0 if total <= 1 else (float(idx % 3))

	return {
		"uid": _alloc_uid(),
		"side": "enemy",
		"seat": idx,
		"id": enemy_id,
		"name": str(def["name"]),
		"faction": str(def["faction"]),
		"arch": arch,
		"trait": tid,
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
		"atk_cd": 0.7 + float(idx) * 0.18,
		"skill_cd": 5.0 if arch == "boss" else (6.5 if arch == "caster" else 999.0),
		"trait_cd": 4.0,
		"charge_left": 0.0,
		"charge_max": 0.0,
		"charge_kind": "",
		"break_left": 0.0,
		"boss_phase": 0,
		"boss_cc_count": 0,
		"boss_cc_reset": 0.0,
		"devour_stacks": 0,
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
		else:
			ult_ready_wait += dt
			if ult_ready_wait >= float(_gd().divine_data.get("config", {}).get("autoDelay", 1.0)):
				fire_divine_ult("auto")

	# Active Pet Skill
	if not pet_def.is_empty():
		pet_cd -= dt
		if pet_cd <= 0.0 and _living(allies).size() > 0 and _living(enemies).size() > 0:
			_fire_pet_skill()

	# Allies act
	for u in allies:
		if not bool(u["alive"]):
			continue
		if float(u["stun"]) > 0.0:
			continue
		u["crit_echo_cd"] = maxf(0.0, float(u["crit_echo_cd"]) - dt)
		u["skill_cd"] = maxf(0.0, float(u["skill_cd"]) - dt)
		u["atk_cd"] = maxf(0.0, float(u["atk_cd"]) - dt)

		# Auto-interrupt charging enemy if hero has stun/silence active skill ready
		if auto_cast and float(u["skill_cd"]) <= 0.0 and float(u["silence"]) <= 0.0:
			var should_cast: bool = true
			if str(u["role"]) == "support" and elapsed < float(u["skill_cd_max"]) * 0.45:
				should_cast = _any_ally_needs_support()
			if should_cast:
				cast_hero_skill(u)
				continue

		if float(u["atk_cd"]) <= 0.0:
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

		if float(e["stun"]) > 0.0:
			continue

		# Charging skill
		if float(e["charge_left"]) > 0.0:
			e["charge_left"] = float(e["charge_left"]) - dt
			if float(e["charge_left"]) <= 0.0:
				_resolve_enemy_charge(e)
			continue

		# Boss phases (75% escorts, 50% enrage, 25% last stand)
		if str(e["arch"]) == "boss" and not is_world_boss:
			_check_boss_phases(e)

		# Trait periodic ticks (mend, decoy, silence, curse, gaze)
		_tick_enemy_trait(e, dt)

		e["skill_cd"] = maxf(0.0, float(e["skill_cd"]) - dt)
		e["atk_cd"] = maxf(0.0, float(e["atk_cd"]) - dt)

		if (str(e["arch"]) == "boss" or str(e["arch"]) == "caster") and float(e["skill_cd"]) <= 0.0 and float(e["silence"]) <= 0.0:
			var windup: float = float(_gd().balance.get("windupBoss", 2.0)) if str(e["arch"]) == "boss" else float(_gd().balance.get("windupCaster", 1.5))
			e["charge_left"] = windup
			e["charge_max"] = windup
			e["charge_kind"] = "boss_aoe" if str(e["arch"]) == "boss" else "caster_curse"
			e["skill_cd"] = float(_gd().balance.get("enemyBossSkill", {}).get("cd", 8.0)) if str(e["arch"]) == "boss" else float(_gd().balance.get("enemyCasterSkill", {}).get("cd", 10.0))
			if int(e["boss_phase"]) >= 2:
				e["skill_cd"] = float(e["skill_cd"]) * 0.75
			_emit({"type": "charge", "actor": int(e["uid"]), "name": str(e["name"]), "dur": windup})
			continue

		if float(e["atk_cd"]) <= 0.0:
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
			e["trait_cd"] = 4.0
			var wounded = _lowest_hp_ratio(_living(enemies))
			if wounded != null:
				var amt: float = floor(float(wounded["max_hp"]) * 0.14)
				wounded["hp"] = minf(float(wounded["max_hp"]), float(wounded["hp"]) + amt)
				_emit({"type": "heal", "actor": int(e["uid"]), "target": int(wounded["uid"]), "amount": int(amt)})
		"decoy":
			e["trait_cd"] = 7.0
			e["taunt"] = 3.0
		"silence":
			e["trait_cd"] = 6.0
			var target = rng.pick(_living(allies))
			if target != null:
				target["skill_cd"] = float(target["skill_cd"]) + 4.0
		"curse":
			e["trait_cd"] = 7.0
			var top_ally = _highest_atk(_living(allies))
			if top_ally != null:
				_add_buff(top_ally, "atk_pct", -0.2, 6.0)
		"gaze":
			e["trait_cd"] = 9.0
			e["charge_left"] = 2.0
			e["charge_max"] = 2.0
			e["charge_kind"] = "gaze_stun"
			_emit({"type": "charge", "actor": int(e["uid"]), "name": str(e["name"]) + "・石化凝視", "dur": 2.0})
		_:
			e["trait_cd"] = 999.0


func _check_boss_phases(boss: Dictionary) -> void:
	var ratio: float = float(boss["hp"]) / maxf(1.0, float(boss["max_hp"]))
	var ph: int = int(boss["boss_phase"])
	if ph < 1 and ratio <= 0.75:
		boss["boss_phase"] = 1
		var ch: Dictionary = _gd().chapter_of(stage)
		var pool: Array = ch.get("enemies", ["e_xiaogui"])
		for i in range(2):
			enemies.append(_make_enemy(str(pool[0]), 0.4, 0.6, enemies.size(), 5))
		_emit({"type": "phase", "actor": int(boss["uid"]), "phase": 1, "label": "號令群妖"})
	elif ph < 2 and ratio <= 0.50:
		boss["boss_phase"] = 2
		_add_buff(boss, "atk_pct", 0.3, 999.0)
		_add_buff(boss, "spd_pct", 0.2, 999.0)
		_emit({"type": "phase", "actor": int(boss["uid"]), "phase": 2, "label": "魔王狂暴"})
	elif ph < 3 and ratio <= 0.25:
		boss["boss_phase"] = 3
		boss["charge_left"] = 3.0
		boss["charge_max"] = 3.0
		boss["charge_kind"] = "boss_last_stand"
		_emit({"type": "phase", "actor": int(boss["uid"]), "phase": 3, "label": "垂死・天崩"})
		_emit({"type": "charge", "actor": int(boss["uid"]), "name": str(boss["name"]) + "・天崩", "dur": 3.0})


func _resolve_enemy_charge(e: Dictionary) -> void:
	var kind: String = str(e["charge_kind"])
	e["charge_kind"] = ""
	var targets: Array = _living(allies)
	if targets.is_empty():
		return
	match kind:
		"gaze_stun":
			var t = rng.pick(targets)
			if t != null:
				t["stun"] = maxf(float(t["stun"]), 2.5)
				_emit({"type": "stun", "actor": int(e["uid"]), "target": int(t["uid"]), "dur": 2.5})
		"boss_last_stand":
			for t in targets:
				_deal_hit(e, t, 1.8, false, true)
		"boss_aoe":
			for t in targets:
				_deal_hit(e, t, 1.0, false, true)
		_:
			for t in targets:
				_deal_hit(e, t, 0.7, false, true)
			var weak = _lowest_hp_ratio(_living(allies))
			if weak != null:
				_add_dot(e, weak, _eff_atk(e) * 0.2, 3.0)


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
	for ef in effects:
		_apply_effect(u, ef, star_mult)

	# Stance: spirit_battery
	if str(u["stance_fx"]) == "spirit_battery":
		var others: Array = _living(allies)
		others.sort_custom(func(a, b): return float(a["spirit"]) < float(b["spirit"]))
		for k in range(mini(2, others.size())):
			others[k]["spirit"] = minf(100.0, float(others[k]["spirit"]) + 12.0)

	# 1★ Awakening role bonus
	if bool(u["awaken1"]):
		match str(u["role"]):
			"support":
				for a in _living(allies):
					a["skill_cd"] = maxf(0.0, float(a["skill_cd"]) - 1.0)
			"guard":
				var back = _lowest_hp_ratio(_living(allies))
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
	var qmult: float = float(qmap.get(quality, 1.0))

	var live_allies: Array = _living(allies)
	if live_allies.is_empty():
		return false
	var avg_atk: float = 0.0
	for a in live_allies:
		avg_atk += _eff_atk(a)
	avg_atk /= float(live_allies.size())
	var proxy: Dictionary = live_allies[0].duplicate()
	proxy["atk"] = avg_atk

	_emit({
		"type": "ult",
		"faction": str(ult_def.get("faction", "tian")),
		"name": str(ult_def.get("name", "神通")),
		"quality": quality,
		"mult": qmult,
	})
	for ef in ult_def.get("effects", []):
		_apply_effect(proxy, ef, qmult)
	return true


func _fire_pet_skill() -> void:
	var sk: Dictionary = pet_def.get("skill", {})
	pet_cd = float(sk.get("cd", 10.0))
	var kind: String = str(sk.get("type", "damage"))
	var coef: float = float(sk.get("coef", 1.2))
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
				_add_shield(a, float(a["max_hp"]) * coef, 6.0)
		"heal":
			for a in live_a:
				var h: float = floor(pet_atk * coef)
				a["hp"] = minf(float(a["max_hp"]), float(a["hp"]) + h)
				_emit({"type": "heal", "target": int(a["uid"]), "amount": int(h)})
		"buff_spd":
			for a in live_a:
				_add_buff(a, "spd_pct", coef, 6.0)


func _apply_effect(actor: Dictionary, ef: Dictionary, mult: float) -> void:
	var etype: String = str(ef.get("type", ""))
	var targets: Array = _resolve_targets(actor, str(ef.get("target", "enemy_one")))
	var is_aoe: bool = str(ef.get("target", "")) in ["enemy_all", "enemy_row", "enemy_line"]

	match etype:
		"damage":
			var hits: int = int(ef.get("hits", 1))
			var coef: float = float(ef.get("coef", 1.0)) * mult
			var killed_any: bool = false
			for t in targets:
				if not bool(t["alive"]):
					continue
				if bool(ef.get("shatter", false)):
					t["shields"] = []
				var per_hit_coef: float = coef
				if ef.has("vsExposed") and _is_exposed(t):
					per_hit_coef *= float(ef["vsExposed"])
				if ef.has("execute"):
					var ex: Dictionary = ef["execute"]
					if float(t["hp"]) / maxf(1.0, float(t["max_hp"])) < float(ex.get("below", 0.35)):
						per_hit_coef *= float(ex.get("mult", 1.5))
				for _h in range(hits):
					if not bool(t["alive"]):
						break
					_deal_hit(actor, t, per_hit_coef, false, is_aoe)
					if not bool(t["alive"]):
						killed_any = true
				# Burn splash stance
				if str(actor.get("stance_fx", "")) == "burn_splash" and not (t["dots"] as Array).is_empty():
					for other in _living(enemies):
						if int(other["uid"]) != int(t["uid"]):
							_add_dot(actor, other, _eff_atk(actor) * 0.30, 4.0)
							break
			if killed_any and bool(ef.get("resetOnKill", false)):
				actor["skill_cd"] = 0.0
				actor["spirit"] = minf(100.0, float(actor["spirit"]) + 20.0)
		"heal":
			var is_group: bool = targets.size() > 1
			var heal_mult: float = (1.0 + float(actor.get("heal_pct", 0.0)) + float(team_fx.get("healMult", 0.0)))
			if affix.has("fx") and affix["fx"].has("allyHeal"):
				heal_mult *= (1.0 + float(affix["fx"]["allyHeal"]))
			for t in targets:
				if not bool(t["alive"]):
					continue
				var missing: float = 1.0 - float(t["hp"]) / maxf(1.0, float(t["max_hp"]))
				var scale_m: float = 1.0 + float(ef.get("scaleMissing", 0.0)) * missing
				var amt: float = _eff_atk(actor) * float(ef.get("coef", 1.0)) * mult * heal_mult * scale_m
				if is_group and elapsed - float(t.get("last_group_heal_at", -99.0)) < float(_gd().balance.get("groupHealWindow", 4.0)):
					amt *= float(_gd().balance.get("groupHealStack", 0.45))
				if is_group:
					t["last_group_heal_at"] = elapsed
				var before: float = float(t["hp"])
				t["hp"] = minf(float(t["max_hp"]), before + amt)
				var actual: float = float(t["hp"]) - before
				var overflow: float = maxf(0.0, amt - actual)
				if overflow > 0.0 and str(actor.get("role", "")) == "support":
					var ward: float = minf(float(t["max_hp"]) * 0.15, overflow * 0.30)
					_add_shield(t, ward, 5.0)
				_record_report(actor, "heal", actual)
				_emit({"type": "heal", "actor": int(actor["uid"]), "target": int(t["uid"]), "amount": int(floor(actual))})
				if str(actor.get("stance_fx", "")) == "heal_haste":
					_add_buff(t, "spd_pct", 0.15, 4.0)
		"shield":
			var sh_mult: float = 1.0 + float(team_fx.get("shieldMult", 0.0))
			for t in targets:
				if not bool(t["alive"]):
					continue
				var amt: float = float(t["max_hp"]) * float(ef.get("coef", 0.15)) * mult * sh_mult
				_add_shield(t, amt, float(ef.get("dur", 5.0)))
				_record_report(actor, "shield", amt)
				_emit({"type": "shield", "actor": int(actor["uid"]), "target": int(t["uid"]), "amount": int(floor(amt))})
		"dot":
			var dot_m: float = 1.0 + float(team_fx.get("dotMult", 0.0))
			if affix.has("fx") and affix["fx"].has("dotMult"):
				dot_m *= (1.0 + float(affix["fx"]["dotMult"]))
			var dur: float = float(ef.get("dur", 4.0))
			var dps: float = (_eff_atk(actor) * float(ef.get("coef", 0.5)) * mult * dot_m) / maxf(1.0, dur)
			for t in targets:
				if bool(t["alive"]):
					_add_dot(actor, t, dps, dur)
		"stun":
			var dur: float = float(ef.get("dur", 1.5)) + float(team_fx.get("stunPlus", 0.0))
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
			if str(actor.get("stance_fx", "")) == "taunt_ward":
				var h: float = float(actor["max_hp"]) * 0.10
				actor["hp"] = minf(float(actor["max_hp"]), float(actor["hp"]) + h)
				_emit({"type": "heal", "actor": int(actor["uid"]), "target": int(actor["uid"]), "amount": int(floor(h))})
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
					rem += float(d["dps"]) * maxf(0.5, float(d["dur"]))
				t["dots"] = []
				var dmg: int = maxi(1, int(floor(rem * float(ef.get("coef", 1.0)) * mult)))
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
			for t in targets:
				if bool(t["alive"]) and not bool(t.get("revive_used", false)):
					t["revive_dur"] = float(ef.get("dur", 8.0))
					t["revive_pct"] = float(ef.get("hpPct", 0.35))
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


func _apply_cc(actor: Dictionary, target: Dictionary, kind: String, dur: float) -> void:
	var eff_dur: float = dur
	if str(target.get("arch", "")) == "boss":
		var dr_list: Array = _gd().balance.get("bossCcDr", [1.0, 0.5, 0.25])
		var idx: int = int(target.get("boss_cc_count", 0))
		if idx >= dr_list.size():
			return
		eff_dur = dur * float(_gd().balance.get("bossStunMult", 0.5)) * float(dr_list[idx])
		target["boss_cc_count"] = idx + 1
		target["boss_cc_reset"] = float(_gd().balance.get("bossCcReset", 8.0))

	if kind == "stun":
		target["stun"] = maxf(float(target["stun"]), eff_dur)
		_emit({"type": "stun", "actor": int(actor["uid"]), "target": int(target["uid"]), "dur": eff_dur})
	else:
		target["silence"] = maxf(float(target["silence"]), eff_dur)
		target["skill_cd"] = float(target["skill_cd"]) + eff_dur

	# Interrupt charging boss/caster!
	if float(target.get("charge_left", 0.0)) > 0.0:
		target["charge_left"] = 0.0
		target["charge_kind"] = ""
		if is_world_boss:
			target["break_left"] = 4.0
		_emit({"type": "interrupt", "actor": int(actor["uid"]), "target": int(target["uid"])})

	# Stance: interrupt_punish
	if str(actor.get("stance_fx", "")) == "interrupt_punish":
		_add_buff(target, "def_pct", -0.20, 5.0)
		ult_gauge = minf(100.0, ult_gauge + 5.0)


func _deal_hit(actor: Dictionary, target: Dictionary, coef: float, is_basic: bool, is_aoe: bool, force_crit: bool = false) -> void:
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
	var dmg_pct: float = float(actor.get("dmg_pct", 0.0)) + _sum_buff(actor, "dmg_pct")
	var crit_rate: float = clampf(float(actor.get("crit", 0.05)) + _sum_buff(actor, "crit"), 0.0, 1.0)
	var crit_dmg: float = float(actor.get("crit_dmg", 1.5)) + _sum_buff(actor, "crit_dmg")
	var is_crit: bool = force_crit or (rng.next_float() < crit_rate)

	var dmg: float = float(Formulas.calc_damage(atk_val, coef, float(target["def"]), dmg_pct, adv, is_crit, crit_dmg, def_mod))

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
			var peers: int = maxi(0, _living(enemies).size() - 1)
			dmg *= (1.0 - minf(0.36, float(peers) * 0.12))
		if str(target.get("trait", "")) == "decoy" and float(target["taunt"]) > 0.0:
			dmg *= 0.5
		if str(target.get("trait", "")) != "guard" and _has_living_trait(enemies, "guard"):
			dmg *= 0.7
		if not is_aoe and int(target["depth"]) == 2 and _has_living_front(enemies):
			dmg *= 0.75
		if float(target.get("break_left", 0.0)) > 0.0:
			dmg *= 2.0
		if affix.has("fx") and affix["fx"].has("enemyTaken"):
			dmg *= (1.0 + float(affix["fx"]["enemyTaken"]))
	else:
		if str(target.get("stance_fx", "")) == "taunt_ward" and float(target["taunt"]) > 0.0:
			dmg *= 0.82

	var final_dmg: int = maxi(1, int(floor(dmg)))
	_apply_damage(actor, target, final_dmg, is_crit, false, is_basic, false)

	# Crit hooks (天罡 4pc + crit_echo stance)
	if is_crit and str(actor["side"]) == "ally":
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
			actor["hp"] = minf(float(actor["max_hp"]), float(actor["hp"]) + heal_amt)

	# Reflect (Thorns / Fortress)
	var refl: float = float(target.get("reflect", 0.0)) + _sum_buff(target, "reflect")
	if str(target.get("stance_fx", "")) == "shield_bash" and not (target["shields"] as Array).is_empty():
		refl += 0.15
	if refl > 0.0 and bool(actor["alive"]):
		var rdmg: int = maxi(1, int(floor(float(final_dmg) * refl)))
		_apply_damage(null, actor, rdmg, false, false, false, false)


func _apply_damage(actor, target: Dictionary, dmg: int, is_crit: bool, is_dot: bool, _is_basic: bool, _is_pet: bool) -> void:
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
				ult_gauge = minf(100.0, ult_gauge + 1.6 * (1.5 if is_crit else 1.0))
	else:
		_record_report(target, "taken", float(dmg))
		var lost_pct: float = (hp_loss / maxf(1.0, float(target["max_hp"]))) * 100.0
		ult_gauge = minf(100.0, ult_gauge + lost_pct * 0.5)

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
		# Check ally 不死庇護 revive
		if str(target["side"]) == "ally" and float(target.get("revive_dur", 0.0)) > 0.0 and not bool(target.get("revive_used", false)):
			target["revive_used"] = true
			target["revive_dur"] = 0.0
			target["hp"] = maxf(1.0, floor(float(target["max_hp"]) * float(target.get("revive_pct", 0.35))))
			target["spirit"] = minf(100.0, float(target["spirit"]) + 50.0)
			_emit({"type": "heal", "target": int(target["uid"]), "amount": int(target["hp"]), "revive": true})
			return

		target["alive"] = false
		target["hp"] = 0.0
		_emit({"type": "death", "target": int(target["uid"]), "side": str(target["side"]), "is_boss": str(target.get("arch", "")) == "boss"})

		if str(target["side"]) == "enemy":
			pending_kills.append({"uid": int(target["uid"]), "id": str(target["id"]), "boss": str(target.get("arch", "")) == "boss"})
			ult_gauge = minf(100.0, ult_gauge + 5.0)
			if actor != null:
				_record_report(actor, "kills", 1.0)
				if str(actor.get("stance_fx", "")) == "kill_frenzy":
					actor["hp"] = minf(float(actor["max_hp"]), float(actor["hp"]) + float(actor["max_hp"]) * 0.15)
					actor["skill_cd"] = maxf(0.0, float(actor["skill_cd"]) - 2.5)
			# Enemy death traits: revive / split / devour
			if str(target.get("trait", "")) == "revive" and not bool(target.get("revived_once", false)) and not is_dot:
				target["revive_pending"] = 2.0
			elif str(target.get("trait", "")) == "split":
				for s_i in range(2):
					var mini_e: Dictionary = target.duplicate(true)
					mini_e["uid"] = _alloc_uid()
					mini_e["trait"] = ""
					mini_e["alive"] = true
					mini_e["max_hp"] = maxf(10.0, floor(float(target["max_hp"]) * 0.35))
					mini_e["hp"] = mini_e["max_hp"]
					mini_e["atk"] = maxf(1.0, floor(float(target["atk"]) * 0.5))
					mini_e["shields"] = []
					mini_e["dots"] = []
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
