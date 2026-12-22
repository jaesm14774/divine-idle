class_name Formulas
extends RefCounted
## Pure stat, damage, economy, synergy, and formation formulas (the single rules core; golden values live in tests/parity_fixtures.json).

const STAT_KEYS: Array = [
	"atk_pct", "def_pct", "hp_pct", "spd_pct", "crit", "crit_dmg",
	"dmg_pct", "heal_pct", "lifesteal", "reflect",
]


static func _gd() -> Node:
	return (Engine.get_main_loop() as SceneTree).root.get_node("GameData")


static func _b() -> Dictionary:
	return _gd().balance


static func rank_level_cap(rank: int) -> int:
	return 20 + 20 * rank


static func stage_scale(stage: int) -> float:
	var n: float = float(stage)
	return 1.0 + 0.12 * (n - 1.0) * (1.0 + n / 60.0)


static func campaign_tough(stage: int) -> float:
	var late: float = float(_b().get("lateTough", 1.0))
	return 1.0 + late * maxf(0.0, float(stage - 30)) / 100.0


static func campaign_atk(stage: int) -> float:
	var max_atk: float = float(_b().get("campaignAtkMax", 3.0))
	return 1.0 + (max_atk - 1.0) * minf(1.0, maxf(0.0, float(stage - 10) / 35.0))


static func early_hp(stage: int) -> float:
	return minf(1.0, 0.5 + 0.5 * (float(stage - 1) / 12.0))


static func early_crowd(stage: int) -> int:
	return 2 + int(floor(float(stage - 1) / 3.0))


static func level_cost(lv: int) -> int:
	return int(floor(40.0 * pow(float(_b().get("levelCostGrowth", 1.065)), float(lv - 1))))


## 淬體: spend 仙露 on a god for a few % stats. The 仙露 sink for walls: levels cost gold that grows faster than
## stats, and 仙露 otherwise piled up once ranks waited on the level cap (pacing bot: thousands unspent).
static func temper_cost(n: int) -> int:
	return int(floor(float(_b().get("temperBase", 20)) * pow(float(_b().get("temperGrowth", 1.3)), float(n))))


static func temper_pct(n: int) -> float:
	return float(_b().get("temperPct", 0.02)) * float(n)


static func rank_cost_dew(rank: int) -> int:
	return int(floor(12.0 * pow(float(rank + 1), 1.7)))


static func gear_level_cap(tier: int) -> int:
	return 10 + 10 * tier


static func gear_level_cost(tier: int, lv: int) -> int:
	return int(floor(30.0 * float(tier + 1) * pow(1.18, float(lv))))


static func gear_smelt_gold(tier: int) -> int:
	return int(round(40.0 * pow(3.0, float(tier))))


static func gold_per_kill_base(stage: int) -> int:
	return int(floor(6.0 * pow(stage_scale(stage), 1.3)))


static func dew_per_win(stage: int) -> int:
	return 1 + int(floor(float(stage) / 12.0))


static func incense_cost(level: int) -> int:
	var base_v: float = float(_b().get("incenseBase", 1e8))
	var growth: float = float(_b().get("incenseGrowth", 1.07))
	return int(round(base_v * pow(growth, float(level))))


static func dao_total(cleared: int) -> int:
	return int(floor(pow(maxf(0.0, float(cleared)) / 15.0, 2.2)))


static func dao_curve(total: float) -> float:
	var d: float = maxf(0.0, total)
	var per: float = float(_b().get("daoPowerPer", 0.01))
	var knee: float = 1.0 / per
	if d <= knee:
		return per * d
	return sqrt(d / knee)


static func dao_power(state: Dictionary) -> float:
	var prestige: Dictionary = state.get("prestige", {})
	return dao_curve(float(state.get("dao", 0)) + float(prestige.get("daoSpent", 0)))


static func incense_mult(state: Dictionary) -> float:
	var prestige: Dictionary = state.get("prestige", {})
	var step: float = float(_b().get("incenseStep", 1.01))
	return pow(step, float(prestige.get("incense", 0)))


static func faction_mult(attacker_faction: String, defender_faction: String) -> float:
	var beats: Dictionary = _b().get("beats", {})
	if str(beats.get(attacker_faction, "")) == defender_faction:
		return float(_b().get("advantage", 1.2))
	if str(beats.get(defender_faction, "")) == attacker_faction:
		return float(_b().get("disadvantage", 0.85))
	return 1.0


## `tune` is a per-god balance knob (heroes.json "statMult", default 1) for gods whose kit alone leaves
## them far behind their rarity peers in tests/hero_value.gd.
static func base_stat(role: String, rarity: String, level: int, star: int, tune: float = 1.0) -> Dictionary:
	var rb: Dictionary = _b().get("roleBase", {}).get(role, {"hp": 1000, "atk": 90, "def": 55, "spd": 100})
	var rmult: float = float(_b().get("rarityMult", {}).get(rarity, 1.0))
	var per_lv: float = float(_b().get("perLevel", 0.08))
	var star_m: float = float(_b().get("starMult", 0.15))
	var k: float = rmult * tune * (1.0 + per_lv * float(level - 1)) * (1.0 + star_m * float(star))
	return {
		"hp": float(rb["hp"]) * k,
		"atk": float(rb["atk"]) * k,
		"def": float(rb["def"]) * k,
		"spd": float(rb["spd"]),
	}


static func gear_main_value(item: Dictionary) -> float:
	var tiers: Array = _b().get("tierMult", [1.0, 1.8, 3.2, 5.8, 10.0])
	var t_idx: int = clampi(int(item.get("tier", 0)), 0, tiers.size() - 1)
	var base_g: float = float(_b().get("gearBase", 0.04))
	var lv_bonus: float = float(_b().get("gearLevelBonus", 0.10))
	return base_g * float(tiers[t_idx]) * (1.0 + lv_bonus * float(item.get("level", 0)))


static func hero_gear(state: Dictionary, hero_id: String) -> Array:
	var eq_all: Dictionary = state.get("equipped", {})
	var eq: Dictionary = eq_all.get(hero_id, {})
	var gear_list: Array = state.get("gear", [])
	var out: Array = []
	for slot in _gd().gear_def.get("slots", ["weapon", "charm", "armor", "ring"]):
		if not eq.has(slot) or eq[slot] == null:
			continue
		var uid: int = int(eq[slot])
		for g in gear_list:
			if int(g.get("uid", -1)) == uid:
				out.append(g)
				break
	return out


static func set_bonuses(items: Array) -> Dictionary:
	var counts: Dictionary = {}
	for it in items:
		var sid: String = str(it.get("set", ""))
		counts[sid] = int(counts.get(sid, 0)) + 1
	var b: Dictionary = {}
	var traits: Dictionary = _gd().stances_data.get("gearSetTraits", {})
	var def2: Dictionary = _b().get("setBonus2", {"dmg_pct": 0.05})
	var def4: Dictionary = _b().get("setBonus4", {"atk_pct": 0.10, "hp_pct": 0.10})
	for sid in counts.keys():
		var n: int = int(counts[sid])
		var tr: Dictionary = traits.get(sid, {})
		if n >= 2:
			var s2: Dictionary = tr.get("twoStat", def2)
			for k in s2.keys():
				b[k] = float(b.get(k, 0.0)) + float(s2[k])
		if n >= 4:
			var s4: Dictionary = tr.get("fourStat", def4)
			for k in s4.keys():
				b[k] = float(b.get(k, 0.0)) + float(s4[k])
	return b


static func talent_value(state: Dictionary, stat: String) -> float:
	var v: float = 0.0
	var spent: Dictionary = state.get("prestige", {}).get("talents", {})
	for t in _gd().talents:
		if str(t.get("stat", "")) == stat:
			v += float(spent.get(t["id"], 0)) * float(t.get("per", 0.0))
	if stat == "atk_pct" or stat == "hp_pct" or stat == "gold_pct":
		v += dao_power(state)
	return v


static func mount_bonus(state: Dictionary) -> float:
	var v: float = 0.0
	var mounts_st: Dictionary = state.get("mounts", {})
	var base_m: float = float(_b().get("mountBase", 0.04))
	var per_lv: float = float(_b().get("mountPerLevel", 0.002))
	for m in _gd().mounts:
		var mid: String = str(m["id"])
		if mounts_st.has(mid):
			var lv: int = int(mounts_st[mid].get("level", 1))
			v += base_m + per_lv * float(lv - 1)
	return v


static func pet_aura(state: Dictionary) -> Dictionary:
	var pid = state.get("activePet", null)
	if pid == null or str(pid).is_empty():
		return {}
	var sid: String = str(pid)
	var def: Dictionary = _gd().pet_by_id.get(sid, {})
	var st: Dictionary = state.get("pets", {}).get(sid, {})
	if def.is_empty() or st.is_empty():
		return {}
	var lv: int = int(st.get("level", 1))
	var star_every: int = int(_b().get("petStarEvery", 20))
	var extra: int = int(floor(float(lv) / float(star_every)))
	var lv_gain: float = float(_b().get("petLevelGain", 0.03))
	var st_gain: float = float(_b().get("petStarGain", 0.5))
	return {
		"stat": str(def.get("aura", "atk_pct")),
		"value": float(def.get("base", 0.05)) * (1.0 + lv_gain * float(lv - 1)) * (1.0 + st_gain * float(extra)),
	}


static func codex_bonus(state: Dictionary) -> float:
	var claimed: Array = state.get("codex", {}).get("claimed", [])
	var count: int = 0
	for cid in claimed:
		if str(cid).begins_with("cx_"):
			count += 1
	return float(count) * 0.0025


static func blessing_faction(day_index: int) -> String:
	var order: Array = ["tian", "fan", "xuan", "you", "yao"]
	var idx: int = ((day_index % order.size()) + order.size()) % order.size()
	return str(order[idx])


static func blessing_for(state: Dictionary, hero_id: String) -> float:
	var hero: Dictionary = _gd().hero_by_id.get(hero_id, {})
	if hero.is_empty():
		return 0.0
	var dkey: int = int(state.get("daily", {}).get("day", 0))
	if str(hero.get("faction", "")) == blessing_faction(dkey):
		return 0.08
	return 0.0


static func team_fx(team: Array) -> Dictionary:
	var counts: Dictionary = {}
	var ids: Dictionary = {}
	for member in team:
		if member == null or str(member).is_empty():
			continue
		var hid: String = str(member)
		ids[hid] = true
		var h: Dictionary = _gd().hero_by_id.get(hid, {})
		if not h.is_empty():
			var fac: String = str(h["faction"])
			counts[fac] = int(counts.get(fac, 0)) + 1

	var total: Dictionary = {}
	var factions_def: Dictionary = _gd().synergy.get("factions", {})
	for f in factions_def.keys():
		var have: int = int(counts.get(f, 0))
		var tiers: Array = factions_def[f].get("tiers", [])
		var best_fx: Dictionary = {}
		for t in tiers:
			if have >= int(t.get("n", 99)):
				best_fx = t.get("fx", {})
		for k in best_fx.keys():
			total[k] = float(total.get(k, 0.0)) + float(best_fx[k])

	var four_ok: bool = (
		int(counts.get("tian", 0)) >= 1
		and int(counts.get("fan", 0)) >= 1
		and int(counts.get("xuan", 0)) >= 1
		and int(counts.get("you", 0)) >= 1
	)
	if four_ok:
		var mix_fx: Dictionary = _gd().synergy.get("mix", {}).get("fx", {})
		for k in mix_fx.keys():
			total[k] = float(total.get(k, 0.0)) + float(mix_fx[k])

	for pair in _gd().synergy.get("pairs", []):
		var pair_heroes: Array = pair.get("heroes", [])
		var all_in: bool = not pair_heroes.is_empty()
		for ph in pair_heroes:
			if not ids.has(str(ph)):
				all_in = false
				break
		if all_in:
			var pfx: Dictionary = pair.get("fx", {})
			for k in pfx.keys():
				total[k] = float(total.get(k, 0.0)) + float(pfx[k])
	return total


static func hero_stats(state: Dictionary, hero_id: String, include_blessing: bool = true) -> Dictionary:
	var def: Dictionary = _gd().hero_by_id.get(hero_id, {})
	var hs: Dictionary = state.get("heroes", {}).get(hero_id, {})
	if def.is_empty() or hs.is_empty():
		return {"hp": 100, "atk": 10, "def": 10, "spd": 100, "crit": 0.05, "critDmg": 1.5, "dmgPct": 0.0, "healPct": 0.0, "lifesteal": 0.0, "reflect": 0.0}

	var base: Dictionary = base_stat(
		str(def["role"]), str(def["rarity"]), int(hs.get("level", 1)), int(hs.get("star", 0)), float(def.get("statMult", 1.0))
	)
	var b: Dictionary = {}

	# Passives: own (self + team) and teammate team-scope mods
	for member in state.get("team", []):
		if member == null or str(member).is_empty():
			continue
		var mid: String = str(member)
		var mdef: Dictionary = _gd().hero_by_id.get(mid, {})
		var psk: Dictionary = _gd().skill_by_id.get(str(mdef.get("passive", "")), {})
		for mod in psk.get("mods", []):
			if str(mod.get("scope", "")) == "team" or mid == hero_id:
				var sk: String = str(mod["stat"])
				b[sk] = float(b.get(sk, 0.0)) + float(mod["value"])

	var tp: float = temper_pct(int(hs.get("temper", 0)))
	if tp > 0.0:
		for k in ["hp_pct", "atk_pct", "def_pct"]:
			b[k] = float(b.get(k, 0.0)) + tp

	# Team synergy (faction resonance + pairs)
	var tf: Dictionary = team_fx(state.get("team", []))
	for k in STAT_KEYS:
		if tf.has(k):
			b[k] = float(b.get(k, 0.0)) + float(tf[k])

	# Gear + Set Bonuses
	var gear: Array = hero_gear(state, hero_id)
	var slot_main: Dictionary = _b().get("gearSlotMain", {"weapon": "atk_pct", "charm": "def_pct", "armor": "hp_pct", "ring": "dmg_pct"})
	for it in gear:
		var stat_k: String = str(slot_main.get(str(it["slot"]), "atk_pct"))
		b[stat_k] = float(b.get(stat_k, 0.0)) + gear_main_value(it)
	var sb: Dictionary = set_bonuses(gear)
	for k in sb.keys():
		b[k] = float(b.get(k, 0.0)) + float(sb[k])

	# Mounts, Pet Aura, Talents + Dao, Codex, Daily Blessing, Incense
	var mb: float = mount_bonus(state)
	b["atk_pct"] = float(b.get("atk_pct", 0.0)) + mb
	b["hp_pct"] = float(b.get("hp_pct", 0.0)) + mb
	b["def_pct"] = float(b.get("def_pct", 0.0)) + mb

	var pa: Dictionary = pet_aura(state)
	if not pa.is_empty():
		var pk: String = str(pa["stat"])
		b[pk] = float(b.get(pk, 0.0)) + float(pa["value"])

	b["atk_pct"] = float(b.get("atk_pct", 0.0)) + talent_value(state, "atk_pct")
	b["hp_pct"] = float(b.get("hp_pct", 0.0)) + talent_value(state, "hp_pct")

	var cb: float = codex_bonus(state)
	if cb > 0.0:
		b["atk_pct"] = float(b.get("atk_pct", 0.0)) + cb
		b["hp_pct"] = float(b.get("hp_pct", 0.0)) + cb

	if include_blessing:
		var bl: float = blessing_for(state, hero_id)
		if bl > 0.0:
			b["atk_pct"] = float(b.get("atk_pct", 0.0)) + bl
			b["hp_pct"] = float(b.get("hp_pct", 0.0)) + bl

	var inc: float = incense_mult(state)
	return {
		"hp": int(floor(float(base["hp"]) * (1.0 + float(b.get("hp_pct", 0.0))) * inc)),
		"atk": int(floor(float(base["atk"]) * (1.0 + float(b.get("atk_pct", 0.0))) * inc)),
		"def": int(floor(float(base["def"]) * (1.0 + float(b.get("def_pct", 0.0))))),
		"spd": int(floor(float(base["spd"]) * (1.0 + float(b.get("spd_pct", 0.0))))),
		"crit": minf(1.0, float(_b().get("baseCrit", 0.05)) + float(b.get("crit", 0.0))),
		"critDmg": float(_b().get("baseCritDmg", 1.5)) + float(b.get("crit_dmg", 0.0)),
		"dmgPct": float(b.get("dmg_pct", 0.0)),
		"healPct": float(b.get("heal_pct", 0.0)),
		"lifesteal": float(b.get("lifesteal", 0.0)),
		"reflect": float(b.get("reflect", 0.0)),
	}


static func team_power(state: Dictionary) -> int:
	var p: float = 0.0
	for id in state.get("team", []):
		if id == null or str(id).is_empty():
			continue
		var s: Dictionary = hero_stats(state, str(id))
		p += float(s["hp"]) / 10.0 + float(s["atk"]) * 2.0 + float(s["def"]) * 2.0
	return int(floor(p))


static func enemy_stats(arch: String, stage: int) -> Dictionary:
	var eb: Dictionary = _b().get("enemyBase", {"hp": 400, "atk": 50, "def": 30, "spd": 100})
	var ea: Dictionary = _b().get("enemyArch", {}).get(arch, {"hp": 1.0, "atk": 1.0, "def": 1.0, "spd": 1.0})
	var sc: float = stage_scale(stage)
	return {
		"hp": int(floor(float(eb["hp"]) * float(ea["hp"]) * sc)),
		"atk": int(floor(float(eb["atk"]) * float(ea["atk"]) * sc)),
		"def": int(floor(float(eb["def"]) * float(ea["def"]) * sc)),
		"spd": int(floor(float(eb["spd"]) * float(ea["spd"]))),
		"crit": 0.05,
		"critDmg": 1.5,
		"dmgPct": 0.0,
		"healPct": 0.0,
		"lifesteal": 0.0,
		"reflect": 0.0,
	}


static func reduction(def_val: float, attacker_atk: float) -> float:
	if def_val <= 0.0:
		return 0.0
	var def_k: float = float(_b().get("defK", 1.5))
	var def_cap: float = float(_b().get("defCap", 0.75))
	return minf(def_cap, def_val / (def_val + def_k * maxf(1.0, attacker_atk)))


static func calc_damage(
	atk: float,
	coef: float,
	def_val: float,
	dmg_pct: float,
	adv_mult: float,
	is_crit: bool,
	crit_dmg: float,
	def_mod: float = 0.0,
) -> int:
	var eff_def: float = maxf(0.0, def_val * (1.0 + def_mod))
	var red: float = reduction(eff_def, atk)
	var d: float = atk * coef * (1.0 - red) * adv_mult * (1.0 + dmg_pct)
	if is_crit:
		d *= crit_dmg
	var min_dmg: int = int(_b().get("minDamage", 1))
	return maxi(min_dmg, int(floor(d)))


static func attack_interval(spd: float) -> float:
	return 1.6 * (100.0 / maxf(10.0, spd))


static func gold_per_kill(state: Dictionary, stage: int) -> int:
	return int(floor(float(gold_per_kill_base(stage)) * (1.0 + talent_value(state, "gold_pct"))))


static func idle_rate_per_hour(state: Dictionary, stage: int) -> Dictionary:
	var kps: float = float(_b().get("killsPerSec", 0.55))
	var kills_per_hour: float = kps * 3600.0
	return {
		"gold": int(floor(kills_per_hour * float(gold_per_kill(state, stage)))),
		"dew": int(floor(60.0 * (1.0 + float(stage) / 12.0) * (1.0 + talent_value(state, "dew_pct")))),
		"ticket": float(_b().get("offlineTicketPerHour", 0.5)) * (1.0 + talent_value(state, "ticket_pct")),
		"gear": float(_b().get("offlineGearPerHour", 40.0)),
	}


static func offline_cap_hours(state: Dictionary) -> float:
	return float(_b().get("offlineBaseHours", 8.0)) + talent_value(state, "offline_hours")


static func seat_mods(formation: Dictionary, seat_idx: int, role: String) -> Dictionary:
	var pos = formation.get("pos", null)
	if pos == null or not (pos is Array) or seat_idx >= pos.size():
		return {}
	var depth: int = int(pos[seat_idx].get("depth", 0))
	var mods: Dictionary = {}
	for k in formation.get("all", {}).keys():
		mods[k] = float(mods.get(k, 0.0)) + float(formation["all"][k])
	var row_map: Dictionary = formation.get("row", {})
	var row_mods = row_map.get(str(depth), row_map.get(depth, {}))
	if row_mods is Dictionary:
		for k in row_mods.keys():
			mods[k] = float(mods.get(k, 0.0)) + float(row_mods[k])
	if seat_idx == int(formation.get("eye", -1)):
		var eye_mods: Dictionary = formation.get("eyeMods", {})
		for k in eye_mods.keys():
			mods[k] = float(mods.get(k, 0.0)) + float(eye_mods[k])
	# Role-depth fit
	if role == "guard" and depth == 0:
		mods["hp_pct"] = float(mods.get("hp_pct", 0.0)) + 0.05
		mods["def_pct"] = float(mods.get("def_pct", 0.0)) + 0.05
	elif role == "striker" and depth <= 1:
		mods["atk_pct"] = float(mods.get("atk_pct", 0.0)) + 0.04
	elif role == "controller" and depth >= 1:
		mods["spd_pct"] = float(mods.get("spd_pct", 0.0)) + 0.04
	elif role == "support" and depth == 2:
		mods["heal_pct"] = float(mods.get("heal_pct", 0.0)) + 0.06
	return mods


static func apply_mods(st: Dictionary, mods: Dictionary) -> Dictionary:
	var r: Dictionary = st.duplicate()
	r["atk"] = int(floor(float(r["atk"]) * (1.0 + float(mods.get("atk_pct", 0.0)))))
	r["def"] = int(floor(float(r["def"]) * (1.0 + float(mods.get("def_pct", 0.0)))))
	r["hp"] = int(floor(float(r["hp"]) * (1.0 + float(mods.get("hp_pct", 0.0)))))
	r["spd"] = float(r["spd"]) * (1.0 + float(mods.get("spd_pct", 0.0)))
	r["crit"] = minf(1.0, float(r["crit"]) + float(mods.get("crit", 0.0)))
	r["critDmg"] = float(r["critDmg"]) + float(mods.get("crit_dmg", 0.0))
	r["dmgPct"] = float(r["dmgPct"]) + float(mods.get("dmg_pct", 0.0))
	r["healPct"] = float(r["healPct"]) + float(mods.get("heal_pct", 0.0))
	r["lifesteal"] = float(r["lifesteal"]) + float(mods.get("lifesteal", 0.0))
	r["reflect"] = float(r["reflect"]) + float(mods.get("reflect", 0.0))
	return r
