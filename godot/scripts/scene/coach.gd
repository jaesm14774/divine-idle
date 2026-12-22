extends RefCounted
## Tells the player what is going on and what to press.
## - prompt(): one live line above the hero cards, from the current battle state.
## - tutorial steps: short, finished by actually doing the thing. Progress lives in its own file, so the
##   save format stays untouched.

const Styles := preload("res://scripts/scene/vfx_styles.gd")
const FILE: String = "user://coach.cfg"

const STEPS: Array = [
	{"id": "look", "title": "這是你的戰場", "text": "左邊是你的神明，右邊紅圈是妖物。打完 3 波就過關，每 10 關有一隻魔王。", "btn": "知道了"},
	{"id": "cast", "title": "親手放一招", "text": "下方金框卡片代表技能好了。按鍵盤 1～5 或直接點卡片。", "btn": ""},
	{"id": "focus", "title": "集火一隻妖物", "text": "點右邊任何一隻妖物，全隊會先打他。危險的先打掉。", "btn": ""},
	{"id": "divine", "title": "全隊神通", "text": "打人和挨打都會累積神通。滿了按空白鍵，再按一次停在金色區間，威力 ×1.5。", "btn": ""},
	{"id": "grow", "title": "變強再往上推", "text": "右邊「下一步」會告訴你現在最划算的事：升級、抽神明或補滿隊伍。照著按一次試試。", "btn": ""},
]

var step: int = 0
var done: bool = false
var persist: bool = true


func load_progress(allow_file: bool) -> void:
	persist = allow_file
	if not allow_file:
		return
	var cf := ConfigFile.new()
	if cf.load(FILE) == OK:
		done = bool(cf.get_value("coach", "done", false))
		step = clampi(int(cf.get_value("coach", "step", 0)), 0, STEPS.size() - 1)


func _store() -> void:
	if not persist:
		return
	var cf := ConfigFile.new()
	cf.set_value("coach", "done", done)
	cf.set_value("coach", "step", step)
	cf.save(FILE)


func current() -> Dictionary:
	return {} if done else STEPS[step]


## Returns true when this action finished the current step.
func did(id: String) -> bool:
	if done or str(STEPS[step]["id"]) != id:
		return false
	step += 1
	if step >= STEPS.size():
		step = STEPS.size() - 1
		done = true
	_store()
	return true


func skip() -> void:
	done = true
	_store()


func restart() -> void:
	done = false
	step = 0
	_store()


static func _skill_now(u: Dictionary) -> Dictionary:
	return u["ult_skill"] if (float(u["spirit"]) >= 100.0 and not (u["ult_skill"] as Dictionary).is_empty()) else u["active_skill"]


static func _castable(u: Dictionary) -> bool:
	return bool(u["alive"]) and float(u["skill_cd"]) <= 0.0 and float(u["stun"]) <= 0.0 and float(u["silence"]) <= 0.0


static func _first_with(b: BattleEngine, types: Array) -> int:
	for i in range(b.allies.size()):
		if _castable(b.allies[i]):
			for ef in _skill_now(b.allies[i]).get("effects", []):
				if types.has(str(ef.get("type", ""))):
					return i
	return -1


## {text, level (0 calm, 1 tip, 2 act now), card (index of the hero to press or -1), divine}
static func prompt(b: BattleEngine, auto_cast: bool) -> Dictionary:
	var ult_ready: bool = b.ult_gauge >= 100.0
	var charging: Dictionary = {}
	var exposed: Dictionary = {}
	for e in b.enemies:
		if not bool(e["alive"]):
			continue
		if float(e.get("charge_left", 0.0)) > 0.0 and (charging.is_empty() or float(e["charge_left"]) < float(charging["charge_left"])):
			charging = e
		if exposed.is_empty() and b._is_exposed(e):
			exposed = e
	if not charging.is_empty():
		var left_c: float = float(charging["charge_left"])
		var head: String = "⚠ %s要放「%s」（%s）" % [str(charging["name"]), str((charging["charge_skill"] as Dictionary).get("name", "大招")), ("%.1f 秒" % left_c) if left_c >= 0.1 else "就是現在"]
		for i in range(b.allies.size()):
			if _castable(b.allies[i]) and Styles.can_interrupt(_skill_now(b.allies[i]).get("effects", [])):
				return {"text": "%s　按 %d 打斷！" % [head, i + 1], "level": 2, "card": i, "divine": false}
		if ult_ready and Styles.can_interrupt(b.ult_def.get("effects", [])):
			return {"text": "%s　按空白鍵用「%s」打斷！" % [head, str(b.ult_def.get("name", "神通"))], "level": 2, "card": -1, "divine": true}
		var guard_i: int = _first_with(b, ["shield", "heal"])
		if guard_i >= 0:
			return {"text": "%s　按 %d 先護住隊友" % [head, guard_i + 1], "level": 2, "card": guard_i, "divine": false}
		return {"text": "%s　點他集火，搶在放出來前打倒" % head, "level": 2, "card": -1, "divine": false}
	if ult_ready:
		return {"text": "神通「%s」蓄滿了！按空白鍵施放" % str(b.ult_def.get("name", "神通")), "level": 2, "card": -1, "divine": true}
	if not auto_cast:
		if not exposed.is_empty():
			var dmg_i: int = _first_with(b, ["damage", "detonate"])
			if dmg_i >= 0:
				return {"text": "%s露出破綻，傷害 +20%%　按 %d 追擊" % [str(exposed["name"]), dmg_i + 1], "level": 1, "card": dmg_i, "divine": false}
		for i in range(b.allies.size()):
			if _castable(b.allies[i]):
				var sk: Dictionary = _skill_now(b.allies[i])
				return {"text": "按 %d 施放「%s」（%s）" % [i + 1, str(sk.get("name", "")), Styles.tags_of(sk.get("effects", []))], "level": 1, "card": i, "divine": false}
		return {"text": "手動模式：等卡片亮金框就按 1～5", "level": 0, "card": -1, "divine": false}
	return {"text": "自動施法中，神明會自己放招。按 A 改成手動；點妖物可以集火", "level": 0, "card": -1, "divine": false}
