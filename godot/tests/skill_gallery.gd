extends SceneTree
## Visual check of every skill: force-casts all active + ultimate skills (and the divine arts) on tough
## dummies in the real main scene and writes contact sheets, one skill per row, time running left to right.
## godot --path godot --fixed-fps 20 --script res://tests/skill_gallery.gd -- --out=<dir> [--part=0/2] [--only=h_zeus,h_nezha]
## Every cast is also checked: a skill that puts nothing on screen is reported and the run fails.

const ROWS: int = 9
const CELL := Vector2i(456, 263)
const SHOTS := {"active": [6, 9, 13, 19], "ultimate": [7, 13, 18, 25], "divine": [6, 14, 20, 28]}
const GAP: int = 40

var _out: String = "user://gallery"
var _part: int = 0
var _parts: int = 1
var _only: PackedStringArray = []
var _main: Node
var _gs: Node
var _arena: Arena3D
var _jobs: Array = []
var _job: int = -1
var _t: int = 0
var _peak: int = 0
var _base: int = 0 # effects already alive before the cast (enemies arriving)
var _control: bool = false
var _sheet: Image
var _row: int = 0
var _sheet_no: int = 0
var _bad: Array = []
var _boot: int = 0


func _initialize() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="):
			_out = a.substr(6)
		elif a.begins_with("--part="):
			_part = int(a.substr(7).get_slice("/", 0))
			_parts = maxi(1, int(a.substr(7).get_slice("/", 1)))
		elif a == "--control": # casts nothing: every row must then be reported as missing
			_control = true
		elif a.begins_with("--only="):
			_only = a.substr(7).split(",", false)
	DirAccess.make_dir_recursive_absolute(_out)
	_gs = root.get_node("GameSession")
	_gs.save_path = "user://saves/gallery_%d.json" % _part
	for suffix in ["", ".bak"]:
		DirAccess.remove_absolute(ProjectSettings.globalize_path(_gs.save_path + suffix))
	_main = (load("res://scenes/main.tscn") as PackedScene).instantiate()
	root.add_child(_main)
	_arena = _main.get_node("Arena3D")


## Runs on the first frame: the data tables are loaded by GameData._ready, after _initialize.
func _build_jobs() -> void:
	var all: Array = []
	for h in root.get_node("GameData").heroes:
		if _only.is_empty() or _only.has(str(h["id"])):
			for kind in ["active", "ultimate"]:
				all.append({"hero": str(h["id"]), "kind": kind})
	if _only.is_empty() or _only.has("divine"):
		for d in root.get_node("GameData").divine_data.get("ults", {}).values():
			all.append({"hero": "h_yunjie", "kind": "divine", "ult": d})
	for i in range(all.size()):
		if i * _parts / all.size() == _part:
			_jobs.append(all[i])


func _process(_delta: float) -> bool:
	_boot += 1
	if _boot == 1:
		_build_jobs()
	if _boot < 4:
		_main.get_node("CanvasLayer/HudController").set_coach_enabled(false)
		return false
	_gs.hold_s = 1.0e9 # the gallery casts by hand; the simulation itself must not run
	_t += 1
	if _job < 0 or _t > GAP:
		_finish_row()
		_job += 1
		if _job >= _jobs.size():
			_flush()
			print("skill_gallery: %d casts, %d without visible effect %s" % [_jobs.size(), _bad.size(), _bad])
			quit(0 if _bad.is_empty() and not _jobs.is_empty() else 1)
			return false
		_start(_jobs[_job])
		_t = 0
		return false
	_peak = maxi(_peak, _arena.vfx_manager.active_count() - _base)
	var shots: Array = SHOTS[_jobs[_job]["kind"]]
	var col: int = shots.find(_t)
	if col >= 0:
		_shot(col)
	return false


func _start(job: Dictionary) -> void:
	var st: Dictionary = _gs.state.duplicate(true)
	var team: Array = [job["hero"]]
	for x in ["h_yunjie", "h_puti", "h_yecha"]:
		if not team.has(x):
			team.append(x)
	for x in team:
		st["heroes"][x] = {"level": 40, "star": 2, "rank": 4, "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
	while team.size() < 5:
		team.append(null)
	st["team"] = team
	var b := BattleEngine.new(st, 18, DeterministicRng.new(99), {"waves": 1})
	for e in b.enemies:
		e["hp"] = 1.0e9
		e["max_hp"] = 1.0e9
		e["trait"] = ""
	for a in b.allies:
		a["hp"] = float(a["max_hp"]) * 0.6
	_gs.battle = b
	_arena._shown_battle = null
	_arena.sync_battle(b)
	var banner: Control = _main.get_node("CanvasLayer/HudController")._banner
	for c in banner.get_children():
		banner.remove_child(c)
		c.queue_free()
	for n in _arena.unit_nodes.values(): # skip the walk-in
		n._enter_t = 0.999
	_arena.update_unit_states(b) # a frame of calm first, as in a real fight
	_peak = 0
	_base = _arena.vfx_manager.active_count()
	if _control:
		return
	var seen: int = b.events.size()
	if job["kind"] == "divine":
		b.ult_def = job["ult"]
		b.ult_gauge = 100.0
		b.fire_divine_ult("perfect")
	else:
		var u: Dictionary = b.allies.filter(func(x): return str(x["id"]) == job["hero"])[0]
		u["skill_cd"] = 0.0
		if job["kind"] == "ultimate":
			u["spirit"] = 100.0
		b.cast_hero_skill(u)
	_gs._seen_events = seen
	_gs.flush_events() # the same route a hand-cast skill takes in the game


func _shot(col: int) -> void:
	if _sheet == null:
		_sheet = Image.create(CELL.x * 4, CELL.y * ROWS, false, Image.FORMAT_RGB8)
	var img: Image = root.get_viewport().get_texture().get_image()
	img.convert(Image.FORMAT_RGB8)
	var cell: Image = img.get_region(Rect2i(0, 50, 912, 526))
	cell.resize(CELL.x, CELL.y, Image.INTERPOLATE_BILINEAR)
	_sheet.blit_rect(cell, Rect2i(Vector2i.ZERO, CELL), Vector2i(col * CELL.x, _row * CELL.y))


func _finish_row() -> void:
	if _job < 0:
		return
	var job: Dictionary = _jobs[_job]
	var label: String = "%s/%s" % [job["ult"]["name"] if job["kind"] == "divine" else job["hero"], job["kind"]]
	print("sheet %d row %d  %s  peak vfx %d" % [_sheet_no, _row, label, _peak])
	if _peak < 5:
		_bad.append(label)
	_row += 1
	if _row >= ROWS:
		_flush()


func _flush() -> void:
	if _sheet != null and _row > 0:
		_sheet.save_jpg("%s/gallery_p%d_%d.jpg" % [_out, _part, _sheet_no], 0.86)
	_sheet = null
	_row = 0
	_sheet_no += 1
