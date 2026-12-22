extends RefCounted
## Data table behind every combat effect: element palettes, and which element / attack form each unit uses.
## The *shape* of a skill (volley, rush, line, row slam, rain) comes from its real effect targets in
## skills.json / enemy_moves.json / boss_kits.json, so new skills get a fitting effect without extra work here.

enum Shape { ORB, RING, SLASH, BURST, BOLT, FLAME, LOTUS, CIRCLE, BUBBLE, BEAM, SWORD, TALISMAN, SPEAR, CLAW, VORTEX, WAVE, CHEVRON, CRACK, STAR, RETICLE, PLUS, PILLAR, DISC }

## edge / core colours, proj = travelling shape, hit = impact shape, rain = how an all-target skill lands
## (bolt | fall | pillar | wave | erupt | vortex), sfx = AudioManager id of the impact.
const ELEMENTS: Dictionary = {
	"fire": {"edge": Color(1.0, 0.30, 0.05), "core": Color(1.0, 0.86, 0.35), "proj": Shape.ORB, "hit": Shape.FLAME, "rain": "fall", "sfx": "boom"},
	"thunder": {"edge": Color(0.36, 0.52, 1.0), "core": Color(0.95, 0.97, 1.0), "proj": Shape.BOLT, "hit": Shape.BURST, "rain": "bolt", "sfx": "thunder"},
	"sword": {"edge": Color(0.10, 0.66, 0.95), "core": Color(0.86, 1.0, 1.0), "proj": Shape.SWORD, "hit": Shape.SLASH, "rain": "fall", "sfx": "blade"},
	"holy": {"edge": Color(1.0, 0.62, 0.10), "core": Color(1.0, 0.96, 0.68), "proj": Shape.ORB, "hit": Shape.LOTUS, "rain": "pillar", "sfx": "bell"},
	"water": {"edge": Color(0.04, 0.42, 0.86), "core": Color(0.72, 0.97, 1.0), "proj": Shape.ORB, "hit": Shape.RING, "rain": "wave", "sfx": "wave"},
	"ghost": {"edge": Color(0.46, 0.13, 0.92), "core": Color(0.90, 0.68, 1.0), "proj": Shape.FLAME, "hit": Shape.VORTEX, "rain": "erupt", "sfx": "dark"},
	"blood": {"edge": Color(0.82, 0.03, 0.14), "core": Color(1.0, 0.56, 0.50), "proj": Shape.SLASH, "hit": Shape.CLAW, "rain": "erupt", "sfx": "blade"},
	"rune": {"edge": Color(0.86, 0.34, 0.04), "core": Color(1.0, 0.90, 0.42), "proj": Shape.TALISMAN, "hit": Shape.CIRCLE, "rain": "fall", "sfx": "bell"},
	"wind": {"edge": Color(0.04, 0.62, 0.50), "core": Color(0.78, 1.0, 0.90), "proj": Shape.SLASH, "hit": Shape.SLASH, "rain": "vortex", "sfx": "blade"},
	"earth": {"edge": Color(0.62, 0.32, 0.08), "core": Color(1.0, 0.80, 0.40), "proj": Shape.ORB, "hit": Shape.CRACK, "rain": "erupt", "sfx": "boom"},
	"frost": {"edge": Color(0.16, 0.50, 0.96), "core": Color(0.88, 0.97, 1.0), "proj": Shape.SPEAR, "hit": Shape.BURST, "rain": "fall", "sfx": "blade"},
	"light": {"edge": Color(0.96, 0.66, 0.16), "core": Color(1.0, 0.99, 0.90), "proj": Shape.SPEAR, "hit": Shape.BURST, "rain": "fall", "sfx": "bell"},
	"sand": {"edge": Color(0.78, 0.48, 0.10), "core": Color(1.0, 0.88, 0.52), "proj": Shape.SLASH, "hit": Shape.VORTEX, "rain": "vortex", "sfx": "wave"},
	"fox": {"edge": Color(0.96, 0.14, 0.52), "core": Color(1.0, 0.80, 0.92), "proj": Shape.FLAME, "hit": Shape.FLAME, "rain": "erupt", "sfx": "dark"},
	"tao": {"edge": Color(0.08, 0.56, 0.72), "core": Color(0.92, 1.0, 1.0), "proj": Shape.ORB, "hit": Shape.CIRCLE, "rain": "vortex", "sfx": "bell"},
	"wood": {"edge": Color(0.16, 0.62, 0.12), "core": Color(0.86, 1.0, 0.52), "proj": Shape.ORB, "hit": Shape.BURST, "rain": "pillar", "sfx": "heal"},
	"miasma": {"edge": Color(0.30, 0.56, 0.06), "core": Color(0.80, 1.0, 0.36), "proj": Shape.ORB, "hit": Shape.BURST, "rain": "erupt", "sfx": "dark"},
}

## e = element, m = melee (dashes to the target instead of shooting)
const UNITS: Dictionary = {
	"h_chiyan": {"e": "fire", "m": true}, "h_yaochi": {"e": "holy"}, "h_leiding": {"e": "thunder"}, "h_yunjie": {"e": "light", "m": true},
	"h_duee": {"e": "water"}, "h_fumo": {"e": "earth", "m": true}, "h_banruo": {"e": "holy"}, "h_puti": {"e": "wood"},
	"h_yujian": {"e": "sword"}, "h_fulu": {"e": "rune"}, "h_danlu": {"e": "fire"}, "h_lingui": {"e": "earth", "m": true},
	"h_fenyu": {"e": "ghost", "m": true}, "h_panguan": {"e": "blood"}, "h_yinhun": {"e": "ghost"}, "h_yecha": {"e": "blood", "m": true},
	"h_nezha": {"e": "fire", "m": true}, "h_guanyu": {"e": "wind", "m": true}, "h_mazu": {"e": "water"}, "h_zeus": {"e": "thunder"},
	"h_amaterasu": {"e": "light"}, "h_wukong": {"e": "holy", "m": true}, "h_guanyin": {"e": "holy"}, "h_dizang": {"e": "holy", "m": true},
	"h_athena": {"e": "light", "m": true}, "h_laojun": {"e": "tao"}, "h_tongtian": {"e": "sword"}, "h_odin": {"e": "frost"},
	"h_susanoo": {"e": "wind", "m": true}, "h_yanluo": {"e": "ghost"}, "h_wuchang": {"e": "ghost", "m": true}, "h_anubis": {"e": "sand", "m": true},
	"h_thor": {"e": "thunder", "m": true}, "h_niumowang": {"e": "earth", "m": true}, "h_xingtian": {"e": "blood", "m": true}, "h_daji": {"e": "fox"},
	"e_xiaogui": {"e": "ghost"}, "e_shanxiao": {"e": "earth", "m": true}, "e_huyao": {"e": "fox"}, "e_goushou": {"e": "ghost", "m": true},
	"e_kulou": {"e": "blood", "m": true}, "e_shuigui": {"e": "water"}, "e_wugong": {"e": "miasma", "m": true}, "e_feitou": {"e": "blood"},
	"e_yexing": {"e": "miasma", "m": true}, "e_duoyu": {"e": "light"}, "e_shimo": {"e": "earth", "m": true}, "e_yunwu": {"e": "wind"},
	"e_hundun": {"e": "ghost", "m": true}, "e_shihun": {"e": "ghost", "m": true}, "e_motong": {"e": "miasma"}, "e_baigu": {"e": "ghost"},
	"e_zhizhu": {"e": "miasma"}, "e_honghaier": {"e": "fire"}, "e_medusa": {"e": "miasma"}, "e_cerberus": {"e": "fire", "m": true},
	"e_frostgiant": {"e": "frost", "m": true}, "e_sphinx": {"e": "sand", "m": true}, "e_shuten": {"e": "blood", "m": true}, "e_xiangliu": {"e": "miasma"},
	"e_valkyrie_shadow": {"e": "frost", "m": true}, "b_heishan": {"e": "earth", "m": true}, "b_jiuyou": {"e": "water"}, "b_wangu": {"e": "ghost"},
	"b_duotian": {"e": "light", "m": true}, "b_tianmo": {"e": "ghost"}, "b_liuer": {"e": "earth", "m": true}, "b_fenrir": {"e": "frost", "m": true},
	"b_yamata": {"e": "miasma"}, "b_luohou": {"e": "ghost"},
}

const FACTION_ELEMENT: Dictionary = {"tian": "thunder", "fan": "holy", "xuan": "sword", "you": "ghost", "yao": "blood"}

const OFFENSIVE: Array = ["damage", "dot", "detonate", "stun", "silence", "debuff"]


static func unit_style(unit_id: String, faction: String = "yao") -> Dictionary:
	var u: Dictionary = UNITS.get(unit_id, {"e": FACTION_ELEMENT.get(faction, "blood")})
	return style_of(str(u["e"]), bool(u.get("m", false)))


static func style_of(element: String, melee: bool = false) -> Dictionary:
	var st: Dictionary = (ELEMENTS.get(element, ELEMENTS["holy"]) as Dictionary).duplicate()
	st["id"] = element
	st["melee"] = melee
	return st


## Which stage direction a skill uses, from its first offensive effect's target:
## volley (single target), line, row, rain (everyone) or "support" when it never touches the other side.
static func form_of(effects: Array) -> String:
	for want_damage in [true, false]:
		for ef in effects:
			var tgt: String = str(ef.get("target", ""))
			if not tgt.begins_with("enemy") or not OFFENSIVE.has(str(ef.get("type", ""))):
				continue
			if want_damage and str(ef["type"]) != "damage":
				continue
			match tgt:
				"enemy_all": return "rain"
				"enemy_row": return "row"
				"enemy_line": return "line"
				_: return "volley"
	return "support"


## Two- or three-word role tags shown on hero cards ("群攻・眩暈").
static func tags_of(effects: Array) -> String:
	var out: Array = []
	for ef in effects:
		var tgt: String = str(ef.get("target", ""))
		var tag: String = ""
		match str(ef.get("type", "")):
			"damage":
				tag = {"enemy_all": "群攻", "enemy_row": "掃前排", "enemy_line": "貫穿", "enemy_back": "刺後排"}.get(tgt, "單體重擊")
			"heal": tag = "治療"
			"shield": tag = "護盾"
			"stun": tag = "眩暈"
			"silence": tag = "沉默"
			"dot": tag = "灼燒"
			"detonate": tag = "引爆"
			"taunt": tag = "嘲諷"
			"revive": tag = "復活"
			"cleanse": tag = "淨化"
			"cdcut": tag = "減冷卻"
			"domain": tag = "神域"
			"debuff": tag = "削弱"
			"buff": tag = "增益"
		if not tag.is_empty() and not out.has(tag):
			out.append(tag)
	return "・".join(out.slice(0, 3))


static func can_interrupt(effects: Array) -> bool:
	for ef in effects:
		if str(ef.get("type", "")) in ["stun", "silence"] and str(ef.get("target", "")).begins_with("enemy"):
			return true
	return false
