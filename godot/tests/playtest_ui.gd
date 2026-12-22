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
var _stale_s: float = 0.0
var _lost_frames: int = 0
var _last_shown: RefCounted = null
var _switches: int = 0
const STALE_LIMIT_S: float = 6.0


func _initialize() -> void:
	_rng.seed = 11
	_gs = root.get_node("GameSession")
	_gs.save_path = TMP_SAVE
	DirAccess.remove_absolute(ProjectSettings.globalize_path(TMP_SAVE))
	_gs.game_speed = 3.0
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(_main)


## Rich state so every button has something to do. Runs on the first frame: GameSession boots itself in
## _ready, after _initialize, and would replace anything set earlier.
func _enrich() -> void:
	_gs.state["ticket"] = 200
	_gs.state["gold"] = 5.0e7
	_gs.state["dew"] = 5.0e5
	_gs.state["maxCleared"] = 60
	_gs.state["cleared"] = 60
	_gs.state["stage"] = 61
	_gs._start_campaign_battle()


func _all_buttons(n: Node, out: Array) -> void:
	for c in n.get_children():
		if c is Button and not (c as Button).disabled and (c as Button).is_visible_in_tree():
			out.append(c)
		_all_buttons(c, out)


func _process(delta: float) -> bool:
	_frame += 1
	if _frame == 1:
		_enrich()
	_check_arena_follows(delta)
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
	# Replace the battle while the previous result is still on screen (what "next step" does after a defeat).
	if _frame % 400 == 200:
		_gs.battle.done = true
		_gs.battle.won = _frame % 800 == 200
		_gs.step_once() # finishes it now, even if the arena is holding the simulation
	if _frame % 400 == 203:
		_gs._start_campaign_battle()
	# Replace the battle in the middle of a divine skill (changing the team while the artifact is still falling).
	if _frame % 400 == 300 and _gs.battle != null and not _gs.battle.done:
		_main.get_node("Arena3D")._play_divine({"faction": "tian", "name": "test"}, [], _gs.battle)
		_hud._spawn_floating_text(Vector2(300, 300), "123", Color.WHITE, 1.0)
		_gs._start_campaign_battle()
	if _frame >= 2400:
		print("=== UI playtest: %d buttons pressed over %d frames, %d battles shown ===" % [_pressed, _frame, _switches])
		DirAccess.remove_absolute(ProjectSettings.globalize_path(TMP_SAVE))
		for p in _problems:
			print("PROBLEM: " + p)
		quit(0 if _problems.is_empty() else 1)
	return false


## The arena may lag behind while a result card leads to the next battle. Lagging with no such transition
## running, or for too long, means the player watches a dead fight.
func _check_arena_follows(delta: float) -> void:
	var arena: Node = _main.get_node("Arena3D")
	if arena.shown_battle() != _last_shown:
		_last_shown = arena.shown_battle()
		_switches += 1
		if arena.artifact_descent._playing and _problems.size() < 5:
			_problems.append("divine artifact of the previous battle is still in the new one (frame %d)" % _frame)
		if _hud != null and _problems.size() < 5:
			var left: Array = _hud._banner.get_children().filter(func(c): return not c.is_queued_for_deletion() and c != _hud._banner._center)
			# Numbers the new battle already showed (opening shields...) are fine; only older ones are stale.
			var stale: Array = _hud._float_texts.filter(func(ft): return int(ft.get("stage", 0)) < _hud._stage_serial)
			if not stale.is_empty() or not left.is_empty():
				_problems.append("%d damage numbers and %d skill banners of the previous battle are still in the new one (frame %d)" % [stale.size(), left.size(), _frame])
	if _gs.battle == null or arena.shown_battle() == _gs.battle:
		_stale_s = 0.0
		_lost_frames = 0
		return
	_stale_s += delta
	_lost_frames = _lost_frames + 1 if arena._pending_battle == null else 0
	if (_lost_frames == 5 or _stale_s >= STALE_LIMIT_S) and _problems.size() < 5:
		_problems.append("arena shows an old battle for %.1f s, transition running: %s (frame %d)" % [_stale_s, arena._pending_battle != null, _frame])
		_stale_s = 0.0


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
