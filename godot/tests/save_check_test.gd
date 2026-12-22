extends SceneTree
## SaveCheck must pass honest saves and flag the obvious edits.

var _problems: Array = []


func _initialize() -> void:
	call_deferred("_run")


func _expect(name: String, r: Dictionary, ok: bool) -> void:
	if bool(r["ok"]) != ok:
		_problems.append("%s: expected %s, got %s %s" % [name, "ok" if ok else "flagged", "ok" if bool(r["ok"]) else "flagged", str(r["reasons"])])


func _run() -> void:
	var gd: Node = root.get_node("GameData")
	gd.ensure_loaded()
	var sm: Node = root.get_node("SaveManager")
	var a: Dictionary = sm.create_default_state(3, 1_800_000_000_000)
	a["maxCleared"] = 40
	a["cleared"] = 40
	a["heroes"]["h_yunjie"]["level"] = 60
	a["heroes"]["h_yunjie"]["rank"] = 2
	_expect("fresh save", SaveCheck.check({}, a, 0, gd), true)
	var b: Dictionary = a.duplicate(true)
	b["maxCleared"] = 45
	b["cleared"] = 45
	b["gold"] = float(a["gold"]) + 5000.0
	_expect("an hour of play", SaveCheck.check(a, b, 3_600_000, gd), true)

	var c: Dictionary = a.duplicate(true)
	c["gold"] = 1.0e15
	_expect("gold edit", SaveCheck.check(a, c, 300_000, gd), false)
	c = a.duplicate(true)
	c["ticket"] = 9999
	_expect("ticket edit", SaveCheck.check(a, c, 300_000, gd), false)
	c = a.duplicate(true)
	c["maxCleared"] = 400
	c["cleared"] = 400
	_expect("stage skip", SaveCheck.check(a, c, 300_000, gd), false)
	c = a.duplicate(true)
	c["heroes"]["h_yunjie"]["level"] = 999
	_expect("level above cap", SaveCheck.check({}, c, 0, gd), false)
	c = a.duplicate(true)
	c["team"] = ["h_zeus", null, null, null, null]
	_expect("unowned god on team", SaveCheck.check({}, c, 0, gd), false)
	c = a.duplicate(true)
	c["gold"] = -5.0
	_expect("negative gold", SaveCheck.check({}, c, 0, gd), false)
	c = a.duplicate(true)
	c["heroes"]["h_fake"] = {"level": 1, "star": 0, "rank": 0}
	_expect("made-up god", SaveCheck.check({}, c, 0, gd), false)
	print("=== Save check: %d problem(s) ===" % _problems.size())
	for p in _problems:
		print("PROBLEM: " + p)
	quit(0 if _problems.is_empty() else 1)
