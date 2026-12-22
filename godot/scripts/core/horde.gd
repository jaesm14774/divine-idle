class_name Horde
extends RefCounted
## 魔潮無盡: a push-your-luck run with your own team. Fight 3-wave segments (the 3rd wave has a chapter
## boss); wounds and deaths carry over. After each cleared segment pick 1 of 3 perks that last for the
## run, then either cash out (full loot) or go deeper (stronger foes, better pay per segment). Losing
## pays 60% of what was banked. Everything is deterministic from the run's seed, so a run can be
## replayed and verified like any other battle.

const UNLOCK: int = 12
const DAILY: int = 2
const WAVES_PER_SEGMENT: int = 3
const SEGMENT_LIMIT: float = 90.0
## Foe strength in segment n = base_scale + (n-1) * seg_step, at the player's best stage times stage_frac.
## Tuned by tests/horde_check.gd: a player at their wall who always pushes clears about 3 segments (2-7).
static var base_scale: float = 1.0
static var seg_step: float = 0.3
static var stage_frac: float = 1.0
const LOSS_SHARE: float = 0.6

## mods = stat mods for every god; bonus = BattleEngine.run_bonus; fx = team_fx_add; heal/revive = applied on pick
const PERKS: Array = [
	{"id": "hp_atk", "name": "天兵鋒銳", "rarity": "common", "desc": "全隊攻擊 +18%", "mods": {"atk_pct": 0.18}},
	{"id": "hp_spd", "name": "疾雷神行", "rarity": "common", "desc": "全隊速度 +16%、暴擊 +8%", "mods": {"spd_pct": 0.16, "crit": 0.08}},
	{"id": "hp_wall", "name": "護陣金光", "rarity": "common", "desc": "每波開場全隊獲得 15% 生命護盾", "bonus": {"wave_shield": 0.15}},
	{"id": "hp_ls", "name": "血戰長歌", "rarity": "common", "desc": "全隊吸血 +8%、防禦 +20%", "mods": {"lifesteal": 0.08, "def_pct": 0.2}},
	{"id": "hp_mend", "name": "靈泉甘露", "rarity": "common", "desc": "立刻回復全隊 35% 生命，治療 +25%", "mods": {"heal_pct": 0.25}, "heal": 0.35},
	{"id": "hp_burn", "name": "業火燎原", "rarity": "rare", "desc": "全隊灼燒與持續傷害 +60%", "fx": {"dotMult": 0.6}},
	{"id": "hp_kill", "name": "越戰越勇", "rarity": "rare", "desc": "每擊殺 1 名敵人，全隊回復 6% 生命", "bonus": {"kill_heal": 0.06}},
	{"id": "hp_exec", "name": "斬妖除魔", "rarity": "rare", "desc": "對生命低於 30% 的敵人傷害 +50%", "bonus": {"execute": 0.5}},
	{"id": "hp_ultg", "name": "天命奔湧", "rarity": "rare", "desc": "神通充能 +50%，每節開場神通值 40", "bonus": {"ult_gain": 0.5, "ult_start": 40.0}},
	{"id": "hp_crit", "name": "破天絕斬", "rarity": "rare", "desc": "暴擊率 +15%、暴擊傷害 +45%", "mods": {"crit": 0.15, "crit_dmg": 0.45}},
	{"id": "hp_revive", "name": "九轉還魂", "rarity": "epic", "desc": "立刻復活陣亡隊友（50% 生命），全隊回血 30%", "heal": 0.3, "revive": 0.5},
	{"id": "hp_fury", "name": "背水狂瀾", "rarity": "epic", "desc": "生命低於 50% 時傷害 +60%，攻擊 +20%", "mods": {"atk_pct": 0.2}, "bonus": {"low_hp_dmg": 0.6}},
	{"id": "hp_ultp", "name": "諸天神威", "rarity": "epic", "desc": "神通威力 +60%，每節開場神通全滿", "bonus": {"ult_power": 0.6, "ult_start": 100.0}},
	{"id": "hp_titan", "name": "太古金身", "rarity": "epic", "desc": "全隊生命 +35%、傷害 +22%、反彈 +15%", "mods": {"hp_pct": 0.35, "dmg_pct": 0.22, "reflect": 0.15}},
]


static func perk(pid: String) -> Dictionary:
	for p in PERKS:
		if p["id"] == pid:
			return p
	return {}


static func default_state(day: int) -> Dictionary:
	return {"day": day, "used": 0, "bestWaves": 0, "totalRuns": 0, "run": null}


static func new_run(state: Dictionary, seed_val: int) -> Dictionary:
	var hp: Dictionary = {}
	for h in state["team"]:
		if h != null and not str(h).is_empty():
			hp[str(h)] = 1.0
	return {"seed": maxi(1, seed_val), "team": (state["team"] as Array).duplicate(),
		"stageEq": maxi(UNLOCK, int(round(float(state["maxCleared"]) * stage_frac))),
		"wavesCleared": 0, "segment": 1, "hp": hp, "perks": [], "pending": [], "started": false}


## Everything the run's perks add up to.
static func build(run: Dictionary) -> Dictionary:
	var mods: Dictionary = {}
	var bonus: Dictionary = {}
	var fx: Dictionary = {}
	for pid in run.get("perks", []):
		var p: Dictionary = perk(str(pid))
		for k in p.get("mods", {}).keys():
			mods[k] = float(mods.get(k, 0.0)) + float(p["mods"][k])
		for k in p.get("fx", {}).keys():
			fx[k] = float(fx.get(k, 0.0)) + float(p["fx"][k])
		for k in p.get("bonus", {}).keys():
			bonus[k] = float(bonus.get(k, 0.0)) + float(p["bonus"][k])
	if bonus.has("ult_start"):
		bonus["ult_start"] = minf(100.0, float(bonus["ult_start"]))
	if bonus.has("ult_gain"):
		bonus["ult_gain"] = 1.0 + float(bonus["ult_gain"])
	return {"mods": mods, "bonus": bonus, "fx": fx}


## The battle for the run's current segment: the player's own gods (fallen ones sit out), carried HP.
static func segment_battle(state: Dictionary, run: Dictionary, gd) -> Dictionary:
	var seg: int = int(run["segment"])
	var ch: Dictionary = gd.chapters[(seg - 1) % gd.chapters.size()]
	var en: Array = ch["enemies"]
	var a: String = str(en[0])
	var b: String = str(en[1]) if en.size() > 1 else a
	var c: String = str(en[2]) if en.size() > 2 else b
	var k: float = base_scale + float(seg - 1) * seg_step
	var st: Dictionary = state.duplicate(true)
	var team: Array = []
	for h in run["team"]:
		team.append(h if (h != null and float(run["hp"].get(str(h), 0.0)) > 0.0) else null)
	st["team"] = team
	var built: Dictionary = build(run)
	var setup: Dictionary = {
		# Per-wave strength rides on the monster list: the engine scales a wave_list by one strength,
		# so the three waves use the same k and the boss wave is made harder by its line-up instead.
		"wave_list": [[a, a, b, c], [a, b, b, c], [str(ch["boss"]), a, c]],
		"strength": k,
		"time_limit": SEGMENT_LIMIT,
		"is_boss": seg >= 2,
		"affix": {},
		"ally_hp": (run["hp"] as Dictionary).duplicate(),
		"ally_mods": built["mods"],
		"run_bonus": built["bonus"],
		"team_fx_add": built["fx"],
	}
	return {"state": st, "stage": int(run["stageEq"]), "setup": setup, "seed": (int(run["seed"]) ^ (seg * 131071)) & 0x3FFFFFFF,
		"label": "魔潮無盡・第 %d 節（第 %d–%d 波）" % [seg, (seg - 1) * 3 + 1, seg * 3]}


static func roll_perks(run: Dictionary) -> Array:
	var r := DeterministicRng.new((int(run["seed"]) ^ (int(run["segment"]) * 48271) ^ ((run["perks"] as Array).size() * 97)) & 0x3FFFFFFF)
	var pool: Array = []
	for p in PERKS:
		pool.append(str(p["id"]))
	var out: Array = []
	while out.size() < 3 and not pool.is_empty():
		var i: int = int(floor(r.next_float() * float(pool.size()))) % pool.size()
		out.append(pool[i])
		pool.remove_at(i)
	return out


static func apply_pick(run: Dictionary, pid: String) -> void:
	var p: Dictionary = perk(pid)
	(run["perks"] as Array).append(pid)
	run["pending"] = []
	for h in run["hp"].keys():
		var v: float = float(run["hp"][h])
		if v <= 0.0 and p.has("revive"):
			run["hp"][h] = float(p["revive"])
		elif v > 0.0 and p.has("heal"):
			run["hp"][h] = minf(1.0, v + float(p["heal"]))


## Loot for the waves banked so far. Deeper segments pay more per wave; a loss keeps 60%.
static func reward_for(state: Dictionary, waves: int, stage_eq: int, lost: bool) -> Dictionary:
	if waves <= 0:
		return {"gold": 0, "dew": 0, "ticket": 0}
	var mult: float = LOSS_SHARE if lost else 1.0
	var segs: int = waves / WAVES_PER_SEGMENT
	var risk: float = 1.0 + float(segs) * 0.18
	var rate: Dictionary = Formulas.idle_rate_per_hour(state, stage_eq)
	# Each wave is worth about 7 minutes of idle income before the depth bonus.
	var hours: float = float(waves) * 0.12 * risk * mult
	return {
		"gold": int(floor(float(rate["gold"]) * hours)),
		"dew": maxi(5, int(floor(float(rate["dew"]) * hours))),
		"ticket": int(floor(float(segs / 2) * mult)),
	}
