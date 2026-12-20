extends RefCounted
## Formula subset ported from src/core/balance.ts + src/core/formulas.ts.
## Every function here is locked by tests/vectors/golden.json, which is generated
## by executing the TypeScript core (tools/generate_vectors.mjs), not by hand.
## Constants also live in data/balance.json for data-driven tuning; the values
## below must stay equal to that file (the test suite checks both against the
## golden vectors).

const ROLE_BASE := {
	"guard": {"hp": 1400.0, "atk": 70.0, "def": 80.0, "spd": 90.0},
	"striker": {"hp": 900.0, "atk": 120.0, "def": 45.0, "spd": 105.0},
	"support": {"hp": 1000.0, "atk": 80.0, "def": 50.0, "spd": 100.0},
	"controller": {"hp": 1000.0, "atk": 90.0, "def": 55.0, "spd": 100.0},
}
const RARITY_MULT := {"R": 1.0, "SR": 1.25, "SSR": 1.6}
const PER_LEVEL := 0.08
const STAR_MULT := 0.15
const BASE_CRIT := 0.05
const BASE_CRIT_DMG := 1.5
const DEF_K := 1.5
const DEF_CAP := 0.75
const ADVANTAGE := 1.2
const DISADVANTAGE := 0.85
const BEATS := {"tian": "you", "you": "xuan", "xuan": "fan", "fan": "tian"}
const ENEMY_ARCH := {
	"swarm": {"hp": 0.7, "atk": 0.8, "def": 0.8, "spd": 1.15},
	"brute": {"hp": 1.6, "atk": 0.9, "def": 1.3, "spd": 0.85},
	"caster": {"hp": 0.8, "atk": 1.3, "def": 0.7, "spd": 1.0},
	"boss": {"hp": 6.0, "atk": 1.4, "def": 1.4, "spd": 1.0},
}
const ENEMY_BASE := {"hp": 400.0, "atk": 50.0, "def": 30.0, "spd": 100.0}
const KILLS_PER_SEC := 0.55
const OFFLINE_BASE_HOURS := 8.0
const OFFLINE_EFFICIENCY := 0.5
const OFFLINE_TICKET_PER_HOUR := 0.5
const OFFLINE_GEAR_PER_HOUR := 40.0
const GEAR_CAP := 80
const MAX_RANK := 9
const MAX_STAR := 5

static func rank_level_cap(rank: int) -> int:
	return 20 + 20 * rank

static func stage_scale(n: int) -> float:
	return 1.0 + 0.12 * float(n - 1) * (1.0 + float(n) / 60.0)

static func gold_per_kill_base(n: int) -> int:
	return int(floor(6.0 * pow(stage_scale(n), 1.3)))

static func level_cost(lv: int) -> int:
	return int(floor(40.0 * pow(1.065, float(lv - 1))))

static func rank_cost_dew(rank: int) -> int:
	return int(floor(12.0 * pow(float(rank + 1), 1.7)))

static func dew_per_win(n: int) -> int:
	return 1 + int(floor(float(n) / 12.0))

static func dao_total(cleared: int) -> int:
	return int(floor(pow(float(maxi(0, cleared)) / 15.0, 2.2)))

static func offline_dew_per_hour(n: int) -> float:
	return 60.0 * (1.0 + float(n) / 12.0)

static func base_stat(role: String, rarity: String, level: int, star: int) -> Dictionary:
	var r: Dictionary = ROLE_BASE[role]
	var k: float = float(RARITY_MULT[rarity]) * (1.0 + PER_LEVEL * float(level - 1)) * (1.0 + STAR_MULT * float(star))
	return {"hp": float(r["hp"]) * k, "atk": float(r["atk"]) * k, "def": float(r["def"]) * k, "spd": float(r["spd"])}

static func enemy_stats(arch: String, stage: int) -> Dictionary:
	var a: Dictionary = ENEMY_ARCH[arch]
	var sc: float = stage_scale(stage)
	return {
		"hp": int(floor(float(ENEMY_BASE["hp"]) * float(a["hp"]) * sc)),
		"atk": int(floor(float(ENEMY_BASE["atk"]) * float(a["atk"]) * sc)),
		"def": int(floor(float(ENEMY_BASE["def"]) * float(a["def"]) * sc)),
		"spd": int(floor(float(ENEMY_BASE["spd"]) * float(a["spd"]))),
		"crit": BASE_CRIT, "crit_dmg": BASE_CRIT_DMG,
	}

static func faction_mult(a: String, b: String) -> float:
	if BEATS.get(a, "") == b:
		return ADVANTAGE
	if BEATS.get(b, "") == a:
		return DISADVANTAGE
	return 1.0

static func reduction(def_value: float, attacker_atk: float) -> float:
	if def_value <= 0.0:
		return 0.0
	return minf(DEF_CAP, def_value / (def_value + DEF_K * maxf(1.0, attacker_atk)))

static func calc_damage(atk: float, coef: float, def_value: float, dmg_pct: float, adv_mult: float, crit: bool, crit_dmg: float) -> int:
	var red: float = reduction(maxf(0.0, def_value), atk)
	var d: float = atk * coef * (1.0 - red) * adv_mult * (1.0 + dmg_pct)
	if crit:
		d *= crit_dmg
	return maxi(1, int(floor(d)))

static func attack_interval(spd: float) -> float:
	return 1.6 * (100.0 / maxf(10.0, spd))
