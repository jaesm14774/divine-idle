extends SceneTree
## UI fuzz: boots the real main scene (headless-safe) and presses every button on every HUD tab,
## including hero cards, the divine-skill timing ring, speed / auto-cast toggles and the save dialog,
## while the battle runs. The runner fails on any engine SCRIPT ERROR. Never touches the real save.
## Run: godot --headless --path godot --script res://tests/playtest_ui.gd

const TMP_SAVE: String = "user://saves/playtest_ui.json"

var _main: Node
var _hud: Control
var _gs: Node
var _frame: int = 0
var _rng := RandomNumberGenerator.new()
var _pressed: int = 0
var _problems: Array[String] = []
var _tabs: Array = ["battle", "roster", "modes", "gacha", "archive"]
var _phase_frames: int = 0


func _initialize() -> void:
	_rng.seed = 11
	_gs = root.get_node("GameSession")
	_gs.save_path = TMP_SAVE
	DirAccess.remove_absolute(ProjectSettings.globalize_path(TMP_SAVE))
	_gs.boot_session(TMP_SAVE)
	_gs.active_challenge.clear()
	# Rich state so every button has something to do.
	_gs.state["ticket"] = 200
	_gs.state["gold"] = 5.0e7
	_gs.state["dew"] = 5.0e5
	_gs.state["maxCleared"] = 60
	_gs.state["cleared"] = 60
	_gs.game_speed = 3.0
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(_main)


func _all_buttons(n: Node, out: Array) -> void:
	for c in n.get_children():
		if c is Button and not (c as Button).disabled and (c as Button).is_visible_in_tree():
			out.append(c)
		_all_buttons(c, out)


func _process(_delta: float) -> bool:
	_frame += 1
	if _hud == null:
		_hud = _main.get_node_or_null("CanvasLayer/HudController")
		return false
	# One interaction burst every few frames.
	if _frame % 6 == 0:
		_burst()
	# Keep the ult gauge topped up now and then so the timing ring path is exercised.
	if _frame % 90 == 0 and _gs.battle != null:
		_gs.battle.ult_gauge = 100.0
		_hud._on_ult_button_pressed()
		_hud._timing_bar.value = float(_rng.randi() % 100)
	if _frame % 90 == 45 and _hud._timing_active:
		_hud._confirm_timing_ring()
	if _frame >= 2400:
		print("=== UI playtest: %d buttons pressed over %d frames ===" % [_pressed, _frame])
		DirAccess.remove_absolute(ProjectSettings.globalize_path(TMP_SAVE))
		quit(0)
	return false


func _burst() -> void:
	if _rng.randf() < 0.12:
		_hud._active_tab = _tabs[_rng.randi() % _tabs.size()]
		_hud._rebuild_panel()
		return
	var btns: Array = []
	_all_buttons(_hud, btns)
	# The destructive-for-the-run buttons are fine: state is throw-away.
	if btns.is_empty():
		return
	var b: Button = btns[_rng.randi() % btns.size()]
	if not is_instance_valid(b):
		return
	b.pressed.emit()
	_pressed += 1
