extends Control
## Slice presentation: battlefield + one cultivation panel, assembled in code
## (no large hand-edited .tscn). Reads core state and tables, sends player
## intent (level up / fight / save / load) to core + platform layers.
## 1280x720 landscape is the primary layout (PC/Steam decision).

const Loader := preload("res://data/loader.gd")
const Validator := preload("res://tools/data_validator.gd")
const Economy := preload("res://core/economy.gd")
const BattleSlice := preload("res://core/battle_slice.gd")
const SaveStore := preload("res://platform/save_store.gd")

var tables: Dictionary = {}
var heroes_by_id: Dictionary = {}
var skills_by_id: Dictionary = {}
var enemies_by_id: Dictionary = {}
var state: Dictionary = {}
var store: RefCounted = SaveStore.new()

var status_label: Label
var resource_label: Label
var team_box: HBoxContainer
var enemy_box: HBoxContainer

func _ready() -> void:
	tables = Loader.load_tables()
	var errors: Array = Validator.validate(tables)
	heroes_by_id = Loader.index_by_id(tables["heroes"])
	skills_by_id = Loader.index_by_id(tables["skills"])
	enemies_by_id = Loader.index_by_id(tables["world"]["enemies"])
	state = Economy.default_state(1, int(Time.get_unix_time_from_system() * 1000.0))
	_build_ui()
	if errors.is_empty():
		_set_status("資料驗證通過：%d 神明 / %d 技能。按「出戰」跑 slice 戰鬥（非完整 parity）。" % [tables["heroes"].size(), tables["skills"].size()])
	else:
		_set_status("資料驗證失敗：" + "; ".join(errors))
	_refresh()

func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.color = Color(0.08, 0.10, 0.14)
	bg.set_anchors_preset(Control.PRESET_FULL_RECT)
	add_child(bg)
	var bg_tex: Texture2D = _load_texture("res://assets/bg/c1.png")
	if bg_tex != null:
		var bg_img := TextureRect.new()
		bg_img.texture = bg_tex
		bg_img.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		bg_img.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		bg_img.set_anchors_preset(Control.PRESET_FULL_RECT)
		bg_img.modulate = Color(1, 1, 1, 0.45)
		add_child(bg_img)

	var margin := MarginContainer.new()
	margin.set_anchors_preset(Control.PRESET_FULL_RECT)
	for side in ["left", "top", "right", "bottom"]:
		margin.add_theme_constant_override("margin_" + side, 24)
	add_child(margin)
	var vbox := VBoxContainer.new()
	vbox.add_theme_constant_override("separation", 12)
	margin.add_child(vbox)

	var title := Label.new()
	title.text = "divine-idle — Godot vertical slice（階段 0+1）"
	title.add_theme_font_size_override("font_size", 28)
	vbox.add_child(title)

	resource_label = Label.new()
	vbox.add_child(resource_label)

	enemy_box = HBoxContainer.new()
	enemy_box.add_theme_constant_override("separation", 16)
	vbox.add_child(enemy_box)
	team_box = HBoxContainer.new()
	team_box.add_theme_constant_override("separation", 16)
	vbox.add_child(team_box)

	var buttons := HBoxContainer.new()
	buttons.add_theme_constant_override("separation", 12)
	vbox.add_child(buttons)
	for spec in [["出戰（slice 戰鬥）", "_on_fight"], ["存檔", "_on_save"], ["讀檔", "_on_load"]]:
		var b := Button.new()
		b.text = spec[0]
		b.pressed.connect(Callable(self, spec[1]))
		buttons.add_child(b)

	status_label = Label.new()
	status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	vbox.add_child(status_label)

func _load_texture(path: String) -> Texture2D:
	# Assets are synced from public/assets by tools/sync_assets.mjs; when the
	# sync has not run, the slice still works with labelled placeholders.
	if ResourceLoader.exists(path):
		return load(path) as Texture2D
	return null

func _unit_card(id: String, caption: String, tex_path: String) -> VBoxContainer:
	var card := VBoxContainer.new()
	card.custom_minimum_size = Vector2(180, 0)
	var tex: Texture2D = _load_texture(tex_path)
	if tex != null:
		var img := TextureRect.new()
		img.texture = tex
		img.custom_minimum_size = Vector2(180, 180)
		img.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		img.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		card.add_child(img)
	else:
		var ph := Label.new()
		ph.text = "[%s]" % id
		ph.custom_minimum_size = Vector2(180, 180)
		ph.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		ph.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		card.add_child(ph)
	var label := Label.new()
	label.text = caption
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	card.add_child(label)
	return card

func _refresh() -> void:
	resource_label.text = "靈石 %d　仙露 %d　天命符 %d　關卡 %d（已通關 %d）" % [int(state["gold"]), int(state["dew"]), int(state["ticket"]), int(state["stage"]), int(state["cleared"])]
	for child in enemy_box.get_children():
		child.queue_free()
	for child in team_box.get_children():
		child.queue_free()
	for eid in ["e_xiaogui", "e_shanxiao", "e_huyao"]:
		var e: Dictionary = enemies_by_id[eid]
		enemy_box.add_child(_unit_card(eid, "%s（%s）" % [e["name"], e["arch"]], "res://assets/enemies/%s.png" % eid))
	for hid in state["team"]:
		if hid == null:
			continue
		var h: Dictionary = heroes_by_id[hid]
		var hs: Dictionary = state["heroes"][hid]
		var card: VBoxContainer = _unit_card(hid, "%s Lv%d %d★" % [h["name"], int(hs["level"]), int(hs["star"])], "res://assets/heroes/%s.png" % hid)
		var up := Button.new()
		up.text = "升級"
		up.pressed.connect(_on_level_up.bind(String(hid)))
		card.add_child(up)
		team_box.add_child(card)

func _set_status(text: String) -> void:
	status_label.text = text

func _on_level_up(hero_id: String) -> void:
	var r: Dictionary = Economy.level_up_hero(state, hero_id, 1)
	_set_status("升級 %s：%s" % [heroes_by_id[hero_id]["name"], "成功" if bool(r["ok"]) else "靈石不足或已達上限"])
	_refresh()

func _on_fight() -> void:
	var allies: Array = []
	for hid in state["team"]:
		if hid == null:
			continue
		var h: Dictionary = heroes_by_id[hid]
		var hs: Dictionary = state["heroes"][hid]
		allies.append(BattleSlice.make_ally(h, int(hs["level"]), int(hs["star"]), skills_by_id.get(String(h["active"]), {})))
	# Fill to five with the next roster heroes so the slice fields a 5v5 line-up.
	for h in tables["heroes"]:
		if allies.size() >= 5:
			break
		if not state["heroes"].has(String(h["id"])):
			allies.append(BattleSlice.make_ally(h, 1, 0, skills_by_id.get(String(h["active"]), {})))
	var enemies: Array = []
	for eid in ["e_xiaogui", "e_shanxiao", "e_huyao", "e_xiaogui", "e_shanxiao"]:
		enemies.append(BattleSlice.make_enemy(enemies_by_id[eid], int(state["stage"])))
	var r: Dictionary = BattleSlice.run(allies, enemies, 99, 60.0)
	_set_status("slice 戰鬥：%s，%.1f 秒，擊殺 %d，總傷害 %d，事件 %d，我方剩餘血量 %.0f%%。（子集戰鬥，非 TS parity）" % [r["result"], float(r["t"]), int(r["kills"]), int(r["dmg_dealt"]), int(r["events"]), float(r["ally_hp_frac"]) * 100.0])

func _on_save() -> void:
	state["saved_at_ms"] = int(Time.get_unix_time_from_system() * 1000.0)
	_set_status("存檔%s（user://save.json，含校驗碼與備份）" % ("成功" if store.write_save(state) else "失敗"))

func _on_load() -> void:
	var loaded: Dictionary = store.read_save()
	if loaded.is_empty():
		_set_status("沒有可讀的存檔（或存檔損毀已隔離、備份也不可讀）")
		return
	state = loaded
	_set_status("讀檔成功")
	_refresh()
