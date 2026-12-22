class_name Puzzles
extends RefCounted
## 神算殘局: hand-made strategy puzzles with fixed, equal stats (every god Lv50 / 2★ / rank 2), fixed
## monsters and a fixed seed, so the only thing that decides the fight is the player's plan: which gods,
## formation, focus and stances. The same plan always gives the same result, so trying again is about
## thinking, not luck. Ported from the archived TypeScript mode; each puzzle's intended solution must win
## and its default team must lose (tests/puzzle_check.gd).

const UNLOCK: int = 8
const FAIR_LEVEL: int = 50
const FAIR_STAR: int = 2
const FAIR_RANK: int = 2

const LIST: Array = [
	{"id": "pz_1", "name": "殘局一・斬斷回春", "tag": "集火策略",
		"desc": "兩隻山魈鐵皮擋路，後排雙九尾狐妖不停回春。用起始三神找對集火方向，限時內破陣！",
		"hint": "把集火改成「後排」或「威脅」，先斬九尾狐妖，再收山魈。",
		"pool": ["h_yunjie", "h_puti", "h_yecha", "h_banruo"], "max": 3,
		"default": ["h_yunjie", "h_puti", "h_yecha"],
		"solution": {"team": ["h_yunjie", "h_yecha", "h_banruo"], "formation": "free", "focus": "back", "stances": {"h_yecha": 1}},
		"stage": 32, "strength": 2.5, "waves": [["e_shanxiao", "e_shanxiao", "e_huyao", "e_huyao"]], "limit": 55,
		"reward": {"ticket": 2, "dew": 300}},
	{"id": "pz_2", "name": "殘局二・業火破荊", "tag": "灼燒引爆",
		"desc": "骷髏兵身披荊棘反傷，純直傷打得越痛自己倒得越快。組出灼燒＋引爆隊伍燒穿它們！",
		"hint": "派出焚獄魔皇、妲己、血月夜叉搭配渡厄慈尊，開啟「灼燒擴散」心法。",
		"pool": ["h_fenyu", "h_daji", "h_yecha", "h_duee", "h_puti", "h_guanyu"], "max": 4,
		"default": ["h_puti", "h_guanyu", "h_duee", "h_yecha"],
		"solution": {"team": ["h_duee", "h_fenyu", "h_daji", "h_yecha"], "formation": "free", "focus": "front", "stances": {"h_fenyu": 1, "h_daji": 1, "h_yecha": 2}},
		"stage": 42, "strength": 4.1, "waves": [["e_kulou", "e_kulou", "e_kulou", "e_huyao"]], "limit": 60,
		"rules": {"dotMult": 0.6}, "reward": {"ticket": 2, "dew": 300}},
	{"id": "pz_3", "name": "殘局三・當頭棒喝", "tag": "蓄力斷招",
		"desc": "溺水鬼與美杜莎輪番蓄力沉默與石化凝視！必須編入足夠的控制手搶斷蓄力。",
		"hint": "帶上太虛符籙、般若醒世僧、瑤羽鳳儀仙，選「威脅」專打蓄力怪。",
		"pool": ["h_fulu", "h_banruo", "h_leiding", "h_yaochi", "h_chiyan", "h_puti"], "max": 4,
		"default": ["h_chiyan", "h_puti", "h_leiding", "h_yaochi"],
		"solution": {"team": ["h_chiyan", "h_fulu", "h_banruo", "h_yaochi"], "formation": "free", "focus": "threat", "stances": {"h_fulu": 1, "h_banruo": 1}},
		"stage": 48, "strength": 4.0, "waves": [["e_shuigui", "e_medusa", "e_shuigui", "e_medusa"]], "limit": 60,
		"reward": {"ticket": 2, "dew": 350}},
	{"id": "pz_4", "name": "殘局四・金身抗狂", "tag": "護盾反傷",
		"desc": "狂怒紅孩兒與噬魂獸半血後爆發恐怖，脆皮全輸出隊會被瞬間秒殺！組出反傷金身陣穩紮穩打。",
		"hint": "雅典娜＋地藏王＋觀世音築起護盾與不死防線，配孫悟空收割。",
		"pool": ["h_athena", "h_dizang", "h_guanyin", "h_wukong", "h_nezha", "h_yecha"], "max": 4,
		"default": ["h_wukong", "h_nezha", "h_yecha", "h_athena"],
		"solution": {"team": ["h_athena", "h_dizang", "h_wukong", "h_guanyin"], "formation": "turtle", "focus": "threat", "stances": {"h_athena": 1, "h_dizang": 1, "h_wukong": 1}},
		"stage": 54, "strength": 4.3, "waves": [["e_honghaier", "e_shihun", "e_honghaier", "e_shihun"]], "limit": 65,
		"reward": {"ticket": 2, "dew": 350}},
	{"id": "pz_5", "name": "殘局五・斬蛇破守", "tag": "貫穿切後",
		"desc": "後排斯芬克斯與石魔衛讓前排減傷！善用貫穿直線與後排優先，先瓦解守護怪。",
		"hint": "牛魔王扛前排，奧丁＋宙斯＋通天教主貫穿與沉默，配「後排」優先打守護怪。",
		"pool": ["h_odin", "h_zeus", "h_tongtian", "h_mazu", "h_niumowang", "h_fumo"], "max": 4,
		"default": ["h_fumo", "h_niumowang", "h_mazu", "h_zeus"],
		"solution": {"team": ["h_niumowang", "h_zeus", "h_odin", "h_tongtian"], "formation": "arrow", "focus": "back", "stances": {"h_odin": 1, "h_tongtian": 1}},
		"stage": 58, "strength": 2.7, "waves": [["e_shimo", "e_sphinx", "e_shimo", "e_duoyu"]], "limit": 65,
		"reward": {"ticket": 2, "dew": 400}},
	{"id": "pz_6", "name": "殘局六・焚屍滅跡", "tag": "灼燒止屍",
		"desc": "白骨夫人與夜行殭屍倒下後會屍變起身，唯有用灼燒完成最後一擊才能徹底淨化！",
		"hint": "哪吒＋天照大神＋焚獄魔皇＋閻羅王，全場鋪滿灼燒，讓殭屍再也站不起來。",
		"pool": ["h_nezha", "h_amaterasu", "h_fenyu", "h_yanluo", "h_guanyu", "h_susanoo"], "max": 4,
		"default": ["h_guanyu", "h_susanoo", "h_nezha", "h_amaterasu"],
		"solution": {"team": ["h_nezha", "h_fenyu", "h_yanluo", "h_amaterasu"], "formation": "crane", "focus": "front", "stances": {"h_nezha": 1, "h_fenyu": 1, "h_yanluo": 1}},
		"stage": 62, "strength": 4.7, "waves": [["e_yexing", "e_yexing", "e_baigu", "e_baigu"]], "limit": 65,
		"reward": {"ticket": 2, "dew": 400}},
	{"id": "pz_7", "name": "殘局七・四象歸位", "tag": "跨陣共鳴",
		"desc": "兩波高壓混編妖潮襲來！組成天・梵・玄・幽四陣營混合隊，同時兼顧爆發、控制與續航。",
		"hint": "雅典娜＋孫悟空（梵）＋宙斯（天）＋奧丁（玄）＋閻羅王（幽），兼得四象歸位。",
		"pool": ["h_zeus", "h_wukong", "h_odin", "h_yanluo", "h_mazu", "h_athena", "h_tongtian"], "max": 5,
		"default": ["h_athena", "h_wukong", "h_mazu", "h_zeus", "h_tongtian"],
		"solution": {"team": ["h_athena", "h_wukong", "h_zeus", "h_odin", "h_yanluo"], "formation": "bagua", "focus": "threat", "stances": {"h_wukong": 1, "h_odin": 1}},
		"stage": 66, "strength": 2.9, "waves": [["e_cerberus", "e_valkyrie_shadow", "e_huyao", "e_medusa"], ["e_frostgiant", "e_shuten", "e_xiangliu", "e_sphinx"]], "limit": 75,
		"reward": {"ticket": 3, "dew": 500}},
	{"id": "pz_8", "name": "殘局八・降伏羅睺", "tag": "終極神算",
		"desc": "太古魔祖・羅睺率領護衛現身！三階段狂暴與蓄力全開，唯有神域連攜與打斷配合方能斬魔！",
		"hint": "雅典娜守前排、太上老君＋奧丁雙斷招、孫悟空切「斬王專精」、觀世音保底！",
		"pool": ["h_athena", "h_wukong", "h_laojun", "h_odin", "h_guanyin", "h_guanyu", "h_xingtian", "h_amaterasu"], "max": 5,
		"default": ["h_athena", "h_guanyu", "h_xingtian", "h_amaterasu", "h_guanyin"],
		"solution": {"team": ["h_athena", "h_wukong", "h_laojun", "h_odin", "h_guanyin"], "formation": "bagua", "focus": "threat", "stances": {"h_wukong": 2, "h_laojun": 1, "h_odin": 1}},
		"stage": 70, "strength": 1.9, "waves": [["b_luohou", "e_shimo", "e_duoyu"]], "limit": 90, "boss": true,
		"reward": {"ticket": 4, "dew": 800}},
]


static func seed_of(pid: String) -> int:
	for i in range(LIST.size()):
		if LIST[i]["id"] == pid:
			return 9001 + i * 77
	return 9001


static func by_id(pid: String) -> Dictionary:
	for p in LIST:
		if p["id"] == pid:
			return p
	return {}


## The battle a plan produces: a throw-away state with only the puzzle's gods at fair stats.
## plan = {team: [ids], formation: id, focus: front|back|weak|threat, stances: {id: 0|1|2}}
static func build(base_state: Dictionary, pz: Dictionary, plan: Dictionary) -> Dictionary:
	var pool: Array = pz["pool"]
	var team: Array = []
	for h in plan.get("team", []):
		if pool.has(h) and not team.has(h) and team.size() < int(pz["max"]):
			team.append(h)
	var st: Dictionary = base_state.duplicate(true)
	st["heroes"] = {}
	var stances: Dictionary = plan.get("stances", {})
	for h in pool:
		st["heroes"][h] = {"level": FAIR_LEVEL, "star": FAIR_STAR, "rank": FAIR_RANK, "shards": 0,
			"stance": clampi(int(stances.get(h, 0)), 0, 2), "investedGold": 0, "investedDew": 0}
	# Fair means fair: no gear, pets, mounts, talents or blessings from the player's own save.
	st["equipped"] = {}
	st["gear"] = []
	st["pets"] = {}
	st["activePet"] = null
	st["mounts"] = {}
	st["prestige"] = {"count": 0, "talents": {}, "daoSpent": 0, "best": 0, "incense": 0, "merit": 0, "path": {}}
	var t: Array = team.duplicate()
	while t.size() < 5:
		t.append(null)
	st["team"] = t
	st["formation"] = str(plan.get("formation", "free"))
	st["tactic"] = {"focus": str(plan.get("focus", "front")), "holdStun": false}
	var setup: Dictionary = {"wave_list": pz["waves"], "strength": float(pz["strength"]), "time_limit": float(pz["limit"]),
		"is_boss": bool(pz.get("boss", false)), "affix": {}}
	if pz.has("rules"):
		setup["team_fx_add"] = pz["rules"]
	return {"state": st, "stage": int(pz["stage"]), "setup": setup, "seed": seed_of(str(pz["id"])), "team": team}


## Plays a plan to the end headless (tests, hints). Returns the finished battle.
static func play(base_state: Dictionary, pz: Dictionary, plan: Dictionary) -> BattleEngine:
	var bt: Dictionary = build(base_state, pz, plan)
	var b := BattleEngine.new(bt["state"], bt["stage"], DeterministicRng.new(int(bt["seed"])), bt["setup"])
	var guard: int = 0
	while not b.done and guard < 5000:
		guard += 1
		b.step(BattleEngine.STEP_S)
	return b
