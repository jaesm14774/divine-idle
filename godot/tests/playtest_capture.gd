extends SceneTree
## Visual playtest: boots the real main scene in a window, drives it, and saves screenshots.
## Always starts from a fresh throw-away save, so two runs with the same arguments are comparable.
## godot --path godot --script res://tests/playtest_capture.gd -- --out=<dir> [--tab=roster] [--frames=240]
##       [--stage=10] [--team=h_zeus,h_guanyin] [--level=40] [--speed=3] [--save=a] [--coach] [--ult-at=200]
## Add `--write-movie x.avi --fixed-fps 20` before --script to record a clip.

var _out_dir: String = "user://shots"
var _frames: int = 240
var _tab: String = "battle"
var _speed: float = 1.0
var _stage: int = 1
var _level: int = 1
var _team: PackedStringArray = []
var _save_tag: String = "capture"
var _coach: bool = false
var _ui_scale: float = 1.0
var _ult_at: int = -1
var _press: Dictionary = {} # frame -> action (a key name, "enemy" or "btn/<part of a button label>")
var _shots_at: Array = []
var _main: Node = null
var _frame: int = 0
var _shots: Array = []


func _initialize() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="):
			_out_dir = a.substr(6)
		elif a.begins_with("--frames="):
			_frames = int(a.substr(9))
		elif a.begins_with("--tab="):
			_tab = a.substr(6)
		elif a.begins_with("--speed="):
			_speed = float(a.substr(8))
		elif a.begins_with("--stage="):
			_stage = int(a.substr(8))
		elif a.begins_with("--level="):
			_level = int(a.substr(8))
		elif a.begins_with("--team="):
			_team = a.substr(7).split(",", false)
		elif a.begins_with("--save="):
			_save_tag = a.substr(7).validate_filename()
		elif a.begins_with("--ult-at="):
			_ult_at = int(a.substr(9))
		elif a.begins_with("--press="): # e.g. --press=60:1,90:enemy,120:space,160:btn/知道了
			for p in a.substr(8).split(",", false):
				_press[int(p.get_slice(":", 0))] = p.get_slice(":", 1)
		elif a.begins_with("--shots="):
			for p in a.substr(8).split(",", false):
				_shots_at.append(int(p))
		elif a == "--coach":
			_coach = true
		elif a.begins_with("--ui-scale="): # interface size as on a phone: 1.0 / 1.15 / 1.3
			_ui_scale = float(a.substr(11))
	DirAccess.make_dir_recursive_absolute(_out_dir)
	var gs: Node = root.get_node("GameSession")
	gs.save_path = "user://saves/playtest_%s.json" % _save_tag
	for suffix in ["", ".bak"]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(gs.save_path + suffix))


## Runs on the first frame: GameSession boots itself in _ready, which comes after _initialize.
func _setup_scenario() -> void:
	var gs: Node = root.get_node("GameSession")
	gs.active_challenge.clear()
	gs.game_speed = _speed
	var st: Dictionary = gs.state
	if not _team.is_empty():
		var team: Array = []
		for hid in _team: # gods past the fifth are owned but sit on the bench
			st["heroes"][hid] = {"level": _level, "star": 1, "rank": mini(9, _level / 10), "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
			if team.size() < 5:
				team.append(hid)
		while team.size() < 5:
			team.append(null)
		st["team"] = team
	elif _level > 1:
		for hid in st["heroes"].keys():
			st["heroes"][hid]["level"] = _level
	st["stage"] = _stage
	st["cleared"] = _stage - 1
	st["maxCleared"] = _stage - 1
	gs._start_campaign_battle()
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(_main)


func _process(_delta: float) -> bool:
	_frame += 1
	if _frame == 1:
		_setup_scenario()
	var hud: Node = _main.get_node("CanvasLayer/HudController")
	if _frame == 2:
		hud.set_coach_enabled(_coach)
		hud.apply_ui_scale(_ui_scale, false)
	if _frame == 3:
		hud._active_tab = _tab
		hud._rebuild_panel()
	if _frame == _ult_at:
		root.get_node("GameSession").battle.ult_gauge = 100.0
	if _press.has(_frame):
		_do_press(str(_press[_frame]), hud)
	if _shots_at.has(_frame) or (_shots_at.is_empty() and _frame in [60, _frames / 2, _frames]):
		_shot("f%04d" % _frame)
	if _frame >= _frames:
		print("playtest_capture: wrote %d shots to %s" % [_shots.size(), _out_dir])
		quit(0)
	return false


## Goes through the real input path, so hotkeys and click targets are exercised too.
func _do_press(what: String, hud: Node) -> void:
	var gs: Node = root.get_node("GameSession")
	if what == "enemy":
		for e in gs.battle.enemies:
			if bool(e["alive"]):
				_main.get_node("Arena3D").unit_selected.emit(int(e["uid"]), "enemy")
				break
	elif what.begins_with("btn/"):
		var btns: Array = hud.find_children("*", "Button", true, false).filter(func(b): return b.is_visible_in_tree() and str(b.text).contains(what.substr(4)))
		if not btns.is_empty():
			btns[0].pressed.emit()
	else:
		for down in [true, false]:
			var ev := InputEventKey.new()
			ev.keycode = OS.find_keycode_from_string(what)
			ev.pressed = down
			root.push_input(ev)
	print("press %s @%d  auto=%s ult=%d coach=%s" % [what, _frame, gs.auto_cast, int(gs.battle.ult_gauge), hud._coach.current().get("id", "done")])


func _shot(tag: String) -> void:
	var img: Image = root.get_viewport().get_texture().get_image()
	var path: String = "%s/%s_%s.png" % [_out_dir, _tab, tag]
	img.save_png(path)
	_shots.append(path)
