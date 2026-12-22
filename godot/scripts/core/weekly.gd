class_name Weekly
extends RefCounted
## 周天試煉: one rule a week that changes how fights play, five waves, unlimited retries. The score
## (up to ~6200) is the record; five score tiers each pay once a week. Monster strength is frozen at
## the first attempt of the week so leveling up mid-week makes the trial easier, not harder.
## Wave letters: A / B / C = the chapter's three ordinary monsters, K = the chapter boss.

## Each rule only uses engine knobs that exist: team_fx (dotMult, healMult, cdr), ally_mods,
## run_bonus (kill_heal, execute, wave_shield, low_hp_dmg, ult_start, ult_gain, back_taken, adv_scale)
## and enemy_spd.
const RULES: Array = [
	{"id": "w_fire", "name": "焚天週", "desc": "你的灼燒與持續傷害加倍。", "tip": "帶灼燒型神明，灼燒傷害會比平常痛一倍。",
		"waves": ["AAA", "AAB", "ABB", "ABBC", "KAB"], "fx": {"dotMult": 1.0}},
	{"id": "w_wither", "name": "枯榮週", "desc": "治療減弱 60%，但每擊殺一隻怪，全隊回 6% 生命。", "tip": "治療不可靠，改帶護盾，或用範圍技能多殺來回血。",
		"waves": ["AAAA", "AABB", "BBC", "AABC", "KBC"], "fx": {"healMult": -0.6}, "bonus": {"kill_heal": 0.06}},
	{"id": "w_gale", "name": "疾風週", "desc": "雙方速度 +30%，你的技能冷卻縮短 15%。", "tip": "節奏變快，眩暈與打斷的時機更重要。",
		"waves": ["ACC", "ABC", "AACC", "BBCC", "KCC"], "mods": {"spd_pct": 0.3}, "fx": {"cdr": 0.15}, "enemy_spd": 0.3},
	{"id": "w_back", "name": "破陣週", "desc": "後排單位受到的傷害 +40%（雙方都一樣）。", "tip": "選能保護後排的陣法，也用「後排」集火先拆敵方支援。",
		"waves": ["ACC", "BCC", "ABCC", "ACCC", "KCC"], "bonus": {"back_taken": 0.4}},
	{"id": "w_ult", "name": "神通週", "desc": "開場神通氣就有一半，充能速度 +50%。", "tip": "神通會放好幾次：留給魔王那一波效果最好。",
		"waves": ["AAB", "ABB", "BBB", "ABBC", "KBB"], "bonus": {"ult_start": 50.0, "ult_gain": 1.5}},
	{"id": "w_cycle", "name": "相剋週", "desc": "陣營相剋的加成與懲罰變成兩倍（雙方都一樣）。", "tip": "看清每一波的陣營，用剋制它的神明出戰。",
		"waves": ["AAA", "BBB", "CCC", "ABC", "KABC"], "bonus": {"adv_scale": 2.0}},
	{"id": "w_brink", "name": "背水週", "desc": "全隊生命 -20%，但生命低於一半時傷害 +50%。", "tip": "坦克先頂住，輸出殘血時反而最痛。",
		"waves": ["AAB", "AABB", "ABBB", "BBBC", "KAB"], "mods": {"hp_pct": -0.2}, "bonus": {"low_hp_dmg": 0.5}},
	{"id": "w_reap", "name": "斬首週", "desc": "對生命低於 30% 的敵人傷害 +40%；每波開場全隊獲得 8% 護盾。", "tip": "先把每隻怪壓到殘血，再一起收掉。",
		"waves": ["AAAA", "ABBB", "AABC", "ABCC", "KAC"], "bonus": {"execute": 0.4, "wave_shield": 0.08}},
]


## balance.json's per-wave strengths were set for the web engine's monster scaling; native hand-made
## waves need this multiple to make the same trial (tuned by tests/weekly_check.gd).
static var scale: float = 3.5


static func cfg(gd) -> Dictionary:
	return gd.balance.get("weekly", {})


## Weeks start on Monday 00:00 UTC (day 0 of the epoch was a Thursday).
static func week_key(day_key: int) -> int:
	return int(floor(float(day_key + 3) / 7.0))


static func rule_of(week: int) -> Dictionary:
	return RULES[posmod(week, RULES.size())]


## A new week archives the last one (if it was played) and starts fresh.
static func roll(state: Dictionary, day_key: int, gd) -> void:
	var wk: int = week_key(day_key)
	var w: Dictionary = state["weekly"]
	if wk <= int(w.get("week", 0)):
		return
	var history: Array = (w.get("history", []) as Array).duplicate(true)
	if int(w.get("tries", 0)) > 0:
		history.push_front({"week": int(w["week"]), "rule": str(rule_of(int(w["week"]))["id"]), "best": int(w.get("best", 0))})
		history = history.slice(0, int(cfg(gd).get("historyMax", 8)))
	state["weekly"] = {"week": wk, "eq": 0, "best": 0, "tries": 0, "claimed": [], "top": int(w.get("top", 0)), "history": history}


static func battle_for(state: Dictionary, gd) -> Dictionary:
	var c: Dictionary = cfg(gd)
	var w: Dictionary = state["weekly"]
	var eq: int = int(w["eq"]) if int(w.get("eq", 0)) > 0 else maxi(int(c.get("minStage", 60)), int(state["maxCleared"]))
	var rule: Dictionary = rule_of(int(w["week"]))
	var ch: Dictionary = gd.chapter_of(eq)
	var en: Array = ch["enemies"]
	var wave_list: Array = []
	for letters in rule["waves"]:
		var ids: Array = []
		for l in str(letters):
			if l == "K":
				ids.append(str(ch["boss"]))
			else:
				ids.append(str(en[mini(en.size() - 1, l.unicode_at(0) - 65)]))
		wave_list.append(ids)
	var setup: Dictionary = {
		"wave_list": wave_list,
		"wave_strength": (c.get("strength", [0.75, 0.85, 0.95, 1.05, 1.15]) as Array).map(func(x): return float(x) * scale),
		"time_limit": float(c.get("limit", 120)),
		"is_boss": true,
		"affix": {},
		"ally_mods": rule.get("mods", {}),
		"run_bonus": rule.get("bonus", {}),
		"team_fx_add": rule.get("fx", {}),
		"enemy_spd": float(rule.get("enemy_spd", 0.0)),
	}
	return {"eq": eq, "stage": eq, "setup": setup, "rule": rule, "label": "周天試煉・" + str(rule["name"])}


## 1000 per cleared wave, the wave you fell in counts by how much of its HP you took off, and a full clear
## adds 10 points per second left, so a faster clear always ranks higher.
static func score_of(b: BattleEngine, gd) -> int:
	var waves: int = int(cfg(gd).get("waves", 5))
	if b.won:
		return waves * 1000 + int(floor(maxf(0.0, b.time_limit - b.elapsed) * 10.0))
	var mx: float = 0.0
	var left: float = 0.0
	for e in b.enemies:
		mx += float(e["max_hp"])
		left += maxf(0.0, float(e["hp"])) if bool(e["alive"]) else 0.0
	var part: float = clampf(1.0 - left / mx, 0.0, 0.999) if mx > 0.0 else 0.0
	return mini(waves * 1000 - 1, int(floor((float(clampi(b.wave - 1, 0, waves - 1)) + part) * 1000.0)))


static func tier_reward(state: Dictionary, i: int, gd) -> Dictionary:
	var t: Dictionary = cfg(gd)["tiers"][i]
	var eq: int = int(state["weekly"]["eq"]) if int(state["weekly"].get("eq", 0)) > 0 else maxi(1, int(state["maxCleared"]))
	return {"dew": int(t["dew"]), "ticket": int(t["ticket"]), "gold": int(floor(float(Formulas.gold_per_kill(state, eq)) * float(t["goldK"])))}


static func ready_tiers(state: Dictionary, gd) -> Array:
	var out: Array = []
	var tiers: Array = cfg(gd).get("tiers", [])
	for i in range(tiers.size()):
		if not (state["weekly"].get("claimed", []) as Array).has(i) and int(state["weekly"].get("best", 0)) >= int(tiers[i]["score"]):
			out.append(i)
	return out
