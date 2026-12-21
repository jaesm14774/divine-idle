extends SceneTree
## Visual playtest: boots the real main scene in a window, drives it, and saves screenshots.
## godot --path godot --script res://tests/playtest_capture.gd -- --out=<dir> [--tab=roster] [--frames=240]

var _out_dir: String = "user://shots"
var _frames: int = 240
var _tab: String = "battle"
var _speed: float = 1.0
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
	DirAccess.make_dir_recursive_absolute(_out_dir)
	var scene: PackedScene = load("res://scenes/main.tscn")
	_main = scene.instantiate()
	root.add_child(_main)
	var gs: Node = root.get_node("GameSession")
	gs.save_path = "user://saves/playtest_capture.json"
	gs.boot_session(gs.save_path)
	gs.active_challenge.clear()
	gs.game_speed = _speed


func _process(_delta: float) -> bool:
	_frame += 1
	if _frame == 3:
		var hud = _main.get_node("CanvasLayer/HudController")
		hud._active_tab = _tab
		hud._rebuild_panel()
	if _frame in [60, _frames / 2, _frames]:
		_shot("f%04d" % _frame)
	if _frame >= _frames:
		print("playtest_capture: wrote %d shots to %s" % [_shots.size(), _out_dir])
		quit(0)
	return false


func _shot(tag: String) -> void:
	var img: Image = root.get_viewport().get_texture().get_image()
	var path: String = "%s/%s_%s.png" % [_out_dir, _tab, tag]
	img.save_png(path)
	_shots.append(path)
