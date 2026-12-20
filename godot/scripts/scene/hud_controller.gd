class_name HudController
extends Control
## Native Godot 4 Ink-Jade-Gold (墨玉鎏金) HUD Controller.
## Connects GameSession + Arena3D + PerfMonitor + AssetPackManager into a full playable UI.

const COL_BG := Color(0.055, 0.075, 0.118, 0.94)
const COL_CARD := Color(0.085, 0.115, 0.175, 0.96)
const COL_BORDER := Color(0.76, 0.60, 0.28, 0.72)
const COL_GOLD := Color(0.95, 0.80, 0.42)
const COL_TEXT := Color(0.92, 0.93, 0.96)
const COL_MUTED := Color(0.64, 0.69, 0.78)

var arena_ref: Arena3D = null

var _top_stage_lbl: Label
var _top_power_lbl: Label
var _top_cur_lbl: Label
var _perf_lbl: Label
var _speed_btn: Button
var _autocast_btn: Button
var _mute_btn: Button

var _domain_banner: Label
var _toast_lbl: Label
var _toast_timer: float = 0.0
var _float_layer: Control
var _hero_strip: HBoxContainer
var _ult_btn: Button
var _ult_bar: ProgressBar

var _tab_buttons: Dictionary = {}
var _active_tab: String = "battle"
var _panel_scroll: ScrollContainer
var _panel_body: VBoxContainer
var _last_gacha_results: Array = []

var _save_dialog: AcceptDialog
var _save_text: TextEdit

var _timing_panel: PanelContainer
var _timing_bar: ProgressBar
var _timing_phase: float = 0.0
var _timing_active: bool = false

var _float_texts: Array = [] # [{label, vel_y, life, max_life}]
var _perf_acc: float = 0.0
var _panel_dirty: bool = true
var _strip_acc: float = 0.0


func _al(node_name: String) -> Node:
	return get_tree().root.get_node(node_name)


func _ready() -> void:
	set_anchors_preset(PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_layout()
	_connect_session()
	_refresh_top_bar()
	_rebuild_panel()


func bind_arena(arena: Arena3D) -> void:
	arena_ref = arena
	if arena_ref != null:
		arena_ref.floating_text_requested.connect(_spawn_floating_text)


func _connect_session() -> void:
	_al("GameSession").state_changed.connect(func():
		_refresh_top_bar()
		_panel_dirty = true
	)
	_al("GameSession").stage_finished.connect(func(won: bool, _stg: int, summary: String):
		show_toast(summary)
		_al("AudioManager").play_sfx("victory" if won else "defeat")
		_panel_dirty = true
	)
	_al("GameSession").challenge_finished.connect(func(res: Dictionary):
		show_toast("%s：%s" % [str(res.get("title", "挑戰")), str(res.get("summary", ""))])
		_al("AudioManager").play_sfx("victory" if bool(res.get("won", false)) else "defeat")
		_panel_dirty = true
	)
	_al("GameSession").offline_reward_ready.connect(func(r: Dictionary):
		show_toast("離線 %.1f 小時結算：靈石 +%d、仙露 +%d、天命符 +%d" % [
			float(r.get("countedHours", 0.0)), int(r.get("gold", 0)), int(r.get("dew", 0)), int(r.get("ticket", 0)),
		])
	)
	_al("GameSession").notice_pushed.connect(func(msg: String): show_toast(msg))


func _make_box(bg: Color, border: Color = COL_BORDER, radius: int = 8, pad: int = 10) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = pad
	sb.content_margin_right = pad
	sb.content_margin_top = pad
	sb.content_margin_bottom = pad
	return sb


func _build_layout() -> void:
	var root_vbox := VBoxContainer.new()
	root_vbox.set_anchors_preset(PRESET_FULL_RECT)
	root_vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root_vbox.add_theme_constant_override("separation", 0)
	add_child(root_vbox)

	# ---- Top Status Bar ----
	var top_bar := PanelContainer.new()
	top_bar.add_theme_stylebox_override("panel", _make_box(COL_BG, COL_BORDER, 0, 8))
	root_vbox.add_child(top_bar)

	var top_h := HBoxContainer.new()
	top_h.add_theme_constant_override("separation", 14)
	top_bar.add_child(top_h)

	_top_stage_lbl = Label.new()
	_top_stage_lbl.add_theme_color_override("font_color", COL_GOLD)
	_top_stage_lbl.add_theme_font_size_override("font_size", 16)
	top_h.add_child(_top_stage_lbl)

	_top_power_lbl = Label.new()
	_top_power_lbl.add_theme_color_override("font_color", Color(0.55, 0.92, 0.68))
	_top_power_lbl.add_theme_font_size_override("font_size", 15)
	top_h.add_child(_top_power_lbl)

	_top_cur_lbl = Label.new()
	_top_cur_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_top_cur_lbl.add_theme_color_override("font_color", COL_TEXT)
	_top_cur_lbl.add_theme_font_size_override("font_size", 14)
	top_h.add_child(_top_cur_lbl)

	_speed_btn = _make_btn("1×", func():
		_al("AudioManager").play_ui()
		_al("GameSession").game_speed = 2.0 if _al("GameSession").game_speed < 1.5 else (3.0 if _al("GameSession").game_speed < 2.5 else 1.0)
		_refresh_top_bar()
	)
	top_h.add_child(_speed_btn)

	_autocast_btn = _make_btn("自動施法:開", func():
		_al("AudioManager").play_ui()
		_al("GameSession").auto_cast = not _al("GameSession").auto_cast
		_refresh_top_bar()
	)
	top_h.add_child(_autocast_btn)

	_mute_btn = _make_btn("音效:開", func():
		_al("AudioManager").set_muted(not _al("AudioManager").muted)
		_refresh_top_bar()
	)
	top_h.add_child(_mute_btn)

	var perf_toggle := _make_btn("效能", func():
		_al("AudioManager").play_ui()
		_perf_lbl.visible = not _perf_lbl.visible
	)
	top_h.add_child(perf_toggle)

	# ---- Perf Telemetry Strip ----
	_perf_lbl = Label.new()
	_perf_lbl.add_theme_color_override("font_color", Color(0.48, 0.88, 0.96))
	_perf_lbl.add_theme_font_size_override("font_size", 12)
	_perf_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	root_vbox.add_child(_perf_lbl)

	# ---- Main Split: Left 3D Viewport Overlay + Right 5-Pillar Dock ----
	var body_h := HBoxContainer.new()
	body_h.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body_h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	body_h.add_theme_constant_override("separation", 0)
	root_vbox.add_child(body_h)

	# Left Battlefield Overlay
	var left_overlay := Control.new()
	left_overlay.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_overlay.size_flags_stretch_ratio = 1.45
	left_overlay.mouse_filter = Control.MOUSE_FILTER_IGNORE
	body_h.add_child(left_overlay)

	_float_layer = Control.new()
	_float_layer.set_anchors_preset(PRESET_FULL_RECT)
	_float_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	left_overlay.add_child(_float_layer)

	_domain_banner = Label.new()
	_domain_banner.set_anchors_preset(PRESET_TOP_WIDE)
	_domain_banner.offset_top = 10
	_domain_banner.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_domain_banner.add_theme_color_override("font_color", COL_GOLD)
	_domain_banner.add_theme_font_size_override("font_size", 18)
	_domain_banner.visible = false
	left_overlay.add_child(_domain_banner)

	_toast_lbl = Label.new()
	_toast_lbl.set_anchors_preset(PRESET_TOP_WIDE)
	_toast_lbl.offset_top = 42
	_toast_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_toast_lbl.add_theme_color_override("font_color", Color(1.0, 0.93, 0.70))
	_toast_lbl.add_theme_font_size_override("font_size", 14)
	_toast_lbl.visible = false
	left_overlay.add_child(_toast_lbl)

	# Bottom Hero Strip + Divine Skill Bar inside Left Overlay
	var bottom_bar := PanelContainer.new()
	bottom_bar.set_anchors_preset(PRESET_BOTTOM_WIDE)
	bottom_bar.offset_top = -114
	bottom_bar.add_theme_stylebox_override("panel", _make_box(Color(0.04, 0.06, 0.10, 0.88), COL_BORDER, 6, 8))
	left_overlay.add_child(bottom_bar)

	var bot_v := VBoxContainer.new()
	bot_v.add_theme_constant_override("separation", 6)
	bottom_bar.add_child(bot_v)

	var ult_row := HBoxContainer.new()
	ult_row.add_theme_constant_override("separation", 10)
	bot_v.add_child(ult_row)

	_ult_bar = ProgressBar.new()
	_ult_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_ult_bar.max_value = 100.0
	_ult_bar.show_percentage = true
	ult_row.add_child(_ult_bar)

	_ult_btn = _make_btn("神通蓄力中", _on_ult_button_pressed)
	_ult_btn.custom_minimum_size = Vector2(150, 30)
	ult_row.add_child(_ult_btn)

	_hero_strip = HBoxContainer.new()
	_hero_strip.add_theme_constant_override("separation", 8)
	bot_v.add_child(_hero_strip)

	# Timing Ring Overlay
	_timing_panel = PanelContainer.new()
	_timing_panel.set_anchors_preset(PRESET_CENTER)
	_timing_panel.custom_minimum_size = Vector2(340, 120)
	_timing_panel.offset_left = -170
	_timing_panel.offset_right = 170
	_timing_panel.offset_top = -60
	_timing_panel.offset_bottom = 60
	_timing_panel.add_theme_stylebox_override("panel", _make_box(Color(0.08, 0.09, 0.16, 0.96), COL_GOLD, 12, 14))
	_timing_panel.visible = false
	left_overlay.add_child(_timing_panel)

	var tv := VBoxContainer.new()
	tv.add_theme_constant_override("separation", 8)
	_timing_panel.add_child(tv)
	var t_lbl := Label.new()
	t_lbl.text = "✦ 神通時機環：停在金色區間（40%–60%）釋放 ×1.5！"
	t_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	t_lbl.add_theme_color_override("font_color", COL_GOLD)
	tv.add_child(t_lbl)
	_timing_bar = ProgressBar.new()
	_timing_bar.max_value = 100.0
	tv.add_child(_timing_bar)
	var t_fire := _make_btn("立即釋放神通！", _confirm_timing_ring)
	tv.add_child(t_fire)

	# ---- Right 5-Pillar Dock ----
	var right_dock := PanelContainer.new()
	right_dock.custom_minimum_size = Vector2(440, 0)
	right_dock.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_dock.size_flags_stretch_ratio = 0.72
	right_dock.add_theme_stylebox_override("panel", _make_box(COL_BG, COL_BORDER, 0, 10))
	body_h.add_child(right_dock)

	var dock_v := VBoxContainer.new()
	dock_v.add_theme_constant_override("separation", 8)
	right_dock.add_child(dock_v)

	# 5-Pillar Tab Row
	var tab_row := HBoxContainer.new()
	tab_row.add_theme_constant_override("separation", 4)
	dock_v.add_child(tab_row)
	var tabs: Array = [
		["battle", "征戰"],
		["roster", "仙班"],
		["modes", "歷練"],
		["gacha", "祈願"],
		["archive", "典藏"],
	]
	for t in tabs:
		var tid: String = str(t[0])
		var btn := _make_btn(str(t[1]), func():
			_al("AudioManager").play_ui()
			_active_tab = tid
			_rebuild_panel()
		)
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tab_row.add_child(btn)
		_tab_buttons[tid] = btn

	_panel_scroll = ScrollContainer.new()
	_panel_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	dock_v.add_child(_panel_scroll)

	_panel_body = VBoxContainer.new()
	_panel_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_panel_body.add_theme_constant_override("separation", 8)
	_panel_scroll.add_child(_panel_body)

	# Web <-> Native Save Import/Export Dialog
	_save_dialog = AcceptDialog.new()
	_save_dialog.title = "SAVE_VERSION=11 跨端存檔（Web ↔ Godot 原生）"
	_save_dialog.min_size = Vector2(620, 420)
	var dv := VBoxContainer.new()
	dv.add_theme_constant_override("separation", 8)
	_save_dialog.add_child(dv)
	var hint := Label.new()
	hint.text = "可複製下方 JSON 帶回網頁預覽版，或貼入網頁版存檔 JSON 並按下「匯入存檔」："
	hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	dv.add_child(hint)
	_save_text = TextEdit.new()
	_save_text.size_flags_vertical = Control.SIZE_EXPAND_FILL
	dv.add_child(_save_text)
	var d_btns := HBoxContainer.new()
	d_btns.add_theme_constant_override("separation", 8)
	dv.add_child(d_btns)
	d_btns.add_child(_make_btn("匯出目前存檔", func():
		_save_text.text = _al("GameSession").export_save_json()
		DisplayServer.clipboard_set(_save_text.text)
		show_toast("已匯出並複製存檔 JSON 到剪貼簿")
	))
	d_btns.add_child(_make_btn("匯入貼上的存檔 JSON", func():
		var res: Dictionary = _al("GameSession").import_web_save_json(_save_text.text)
		show_toast(str(res.get("msg", "")))
		if bool(res.get("ok", false)):
			_save_dialog.hide()
	))
	add_child(_save_dialog)


func _make_btn(label_text: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = label_text
	b.add_theme_stylebox_override("normal", _make_box(COL_CARD, COL_BORDER, 6, 6))
	b.add_theme_stylebox_override("hover", _make_box(Color(0.14, 0.18, 0.27, 0.98), COL_GOLD, 6, 6))
	b.add_theme_stylebox_override("pressed", _make_box(Color(0.18, 0.16, 0.12, 0.98), COL_GOLD, 6, 6))
	b.add_theme_color_override("font_color", COL_TEXT)
	b.pressed.connect(cb)
	return b


func show_toast(msg: String) -> void:
	if _toast_lbl == null:
		return
	_toast_lbl.text = msg
	_toast_lbl.visible = true
	_toast_timer = 4.2


func _spawn_floating_text(screen_pos: Vector2, text: String, color: Color, scale_mult: float) -> void:
	if _float_layer == null:
		return
	var l := Label.new()
	l.text = text
	l.add_theme_color_override("font_color", color)
	l.add_theme_font_size_override("font_size", int(round(16.0 * scale_mult)))
	l.position = screen_pos + Vector2(randf_range(-24.0, 24.0), -12.0)
	_float_layer.add_child(l)
	_float_texts.append({"label": l, "vel_y": -48.0, "life": 0.0, "max_life": 0.85})


func _process(delta: float) -> void:
	# Floating combat numbers
	var kept: Array = []
	for ft in _float_texts:
		var lbl: Label = ft["label"]
		if not is_instance_valid(lbl):
			continue
		ft["life"] = float(ft["life"]) + delta
		var r: float = float(ft["life"]) / float(ft["max_life"])
		if r >= 1.0:
			lbl.queue_free()
			continue
		lbl.position.y += float(ft["vel_y"]) * delta
		lbl.modulate.a = 1.0 - r * r
		kept.append(ft)
	_float_texts = kept

	if _toast_timer > 0.0:
		_toast_timer -= delta
		if _toast_timer <= 0.0:
			_toast_lbl.visible = false

	# Timing ring oscillator
	if _timing_active:
		_timing_phase += delta * 2.4
		_timing_bar.value = (sin(_timing_phase) * 0.5 + 0.5) * 100.0

	# Perf monitor & Hero Strip refresh
	_perf_acc += delta
	if _perf_acc >= 0.35:
		_perf_acc = 0.0
		if _perf_lbl.visible:
			_perf_lbl.text = _al("PerfMonitor").format_line()
	_strip_acc += delta
	if _strip_acc >= 0.20:
		_strip_acc = 0.0
		_refresh_battle_overlay()
	if _panel_dirty:
		_panel_dirty = false
		_rebuild_panel()


func _refresh_top_bar() -> void:
	var st: Dictionary = _al("GameSession").state
	if st.is_empty():
		return
	var stage_num: int = int(st.get("stage", 1))
	var ch: Dictionary = _al("GameData").chapter_of(stage_num)
	if not _al("GameSession").active_challenge.is_empty():
		_top_stage_lbl.text = "⚔ %s" % str(_al("GameSession").active_challenge.get("label", "挑戰"))
	else:
		_top_stage_lbl.text = "第 %d 關｜%s" % [stage_num, str(ch.get("name", ""))]
	_top_power_lbl.text = "戰力 %d" % Formulas.team_power(st)
	_top_cur_lbl.text = "靈石 %s  仙露 %s  天命符 %d  道果 %d" % [
		_fmt_num(float(st.get("gold", 0))),
		_fmt_num(float(st.get("dew", 0))),
		int(st.get("ticket", 0)),
		int(st.get("dao", 0)),
	]
	_speed_btn.text = "%d×" % int(round(_al("GameSession").game_speed))
	_autocast_btn.text = "自動施法:" + ("開" if _al("GameSession").auto_cast else "關")
	_mute_btn.text = "音效:" + ("關" if _al("AudioManager").muted else "開")


func _refresh_battle_overlay() -> void:
	var b: BattleEngine = _al("GameSession").battle
	if b == null:
		return
	# Domain banner
	if not b.active_domain.is_empty():
		_domain_banner.text = "✦ 神域展開：%s（%.1fs）" % [str(b.active_domain["name"]), float(b.active_domain["left"])]
		_domain_banner.visible = true
	else:
		_domain_banner.visible = false

	# Divine Ult gauge
	_ult_bar.value = b.ult_gauge
	var u_name: String = str(b.ult_def.get("name", "神通"))
	if b.ult_gauge >= 100.0:
		_ult_btn.text = "⚡ 施放 %s！" % u_name
		_ult_btn.disabled = false
	else:
		_ult_btn.text = "%s (%d%%)" % [u_name, int(b.ult_gauge)]
		_ult_btn.disabled = true

	# Rebuild compact hero cards
	for c in _hero_strip.get_children():
		c.queue_free()
	for u in b.allies:
		var hid: String = str(u["id"])
		var hp_pct: int = int(round((float(u["hp"]) / maxf(1.0, float(u["max_hp"]))) * 100.0))
		var cd_left: float = float(u["skill_cd"])
		var sp_pct: int = int(round(float(u["spirit"])))
		var status_str: String = "陣亡" if not bool(u["alive"]) else ("奧義就緒!" if sp_pct >= 100 and cd_left <= 0.0 else ("可施法" if cd_left <= 0.0 else "%.1fs" % cd_left))
		var card := _make_btn("%s\nHP %d%% | 怒 %d | %s" % [str(u["name"]), hp_pct, sp_pct, status_str], func():
			_al("AudioManager").play_ui()
			if _al("GameSession").battle != null:
				_al("GameSession").battle.manual_cast_hero(hid)
		)
		card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_hero_strip.add_child(card)


func _on_ult_button_pressed() -> void:
	if _al("GameSession").battle == null or _al("GameSession").battle.ult_gauge < 100.0:
		return
	_al("AudioManager").play_ui()
	_timing_active = true
	_timing_phase = 0.0
	_timing_panel.visible = true
	Engine.time_scale = 0.05


func _confirm_timing_ring() -> void:
	_timing_active = false
	_timing_panel.visible = false
	Engine.time_scale = 1.0
	var v: float = _timing_bar.value
	var q: String = "perfect" if (v >= 40.0 and v <= 60.0) else ("good" if (v >= 25.0 and v <= 75.0) else "miss")
	if _al("GameSession").battle != null:
		_al("GameSession").battle.fire_divine_ult(q)
	show_toast("神通時機判定：%s！" % ("完美 ×1.5" if q == "perfect" else ("良好 ×1.2" if q == "good" else "失準 ×0.85")))


func _rebuild_panel() -> void:
	for tid in _tab_buttons.keys():
		var tb: Button = _tab_buttons[tid]
		tb.add_theme_color_override("font_color", COL_GOLD if tid == _active_tab else COL_TEXT)
	for c in _panel_body.get_children():
		c.queue_free()

	match _active_tab:
		"battle": _build_battle_tab()
		"roster": _build_roster_tab()
		"modes": _build_modes_tab()
		"gacha": _build_gacha_tab()
		"archive": _build_archive_tab()


func _add_section(title: String) -> VBoxContainer:
	var pc := PanelContainer.new()
	pc.add_theme_stylebox_override("panel", _make_box(COL_CARD, COL_BORDER, 8, 10))
	_panel_body.add_child(pc)
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 6)
	pc.add_child(vb)
	var lbl := Label.new()
	lbl.text = title
	lbl.add_theme_color_override("font_color", COL_GOLD)
	lbl.add_theme_font_size_override("font_size", 15)
	vb.add_child(lbl)
	return vb


func _build_battle_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	var s1 := _add_section("征戰控制與減負")
	var row1 := HBoxContainer.new()
	row1.add_theme_constant_override("separation", 6)
	s1.add_child(row1)
	row1.add_child(_make_btn("自動推關: " + ("開" if bool(st.get("autoPush", true)) else "關"), func():
		st["autoPush"] = not bool(st.get("autoPush", true))
		_al("GameSession").state_changed.emit()
	))
	row1.add_child(_make_btn("一鍵養成", func():
		var r: Dictionary = _al("GameSession").bulk_upgrade_team()
		show_toast(str(r["msg"]))
	))
	row1.add_child(_make_btn("快速巡遊", func():
		var r: Dictionary = _al("GameSession").quick_patrol()
		show_toast(str(r["msg"]))
	))

	# Focus tactic
	var s2 := _add_section("集火戰術與陣法")
	var f_row := HBoxContainer.new()
	f_row.add_theme_constant_override("separation", 4)
	s2.add_child(f_row)
	var cur_focus: String = str(st.get("tactic", {}).get("focus", "front"))
	for pair in [["front", "前排"], ["back", "後排"], ["weak", "殘血"], ["threat", "威脅"]]:
		var fid: String = str(pair[0])
		var b := _make_btn(("✓ " if fid == cur_focus else "") + str(pair[1]), func():
			st["tactic"]["focus"] = fid
			if _al("GameSession").battle != null:
				_al("GameSession").battle.focus_policy = fid
			_al("GameSession").state_changed.emit()
		)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		f_row.add_child(b)

	var form_row := HBoxContainer.new()
	form_row.add_theme_constant_override("separation", 4)
	s2.add_child(form_row)
	var cur_form: String = str(st.get("formation", "free"))
	var max_clr: int = int(st.get("maxCleared", 0))
	for fm in _al("GameData").formations_data.get("formations", []):
		var fmid: String = str(fm["id"])
		var unlocked: bool = max_clr >= int(fm.get("unlock", 0))
		var b := _make_btn(("✓" if fmid == cur_form else "") + str(fm["name"]), func():
			if not unlocked:
				show_toast("需通關第 %d 關解鎖 %s" % [int(fm["unlock"]), str(fm["name"])])
				return
			st["formation"] = fmid
			_al("GameSession").state_changed.emit()
		)
		b.disabled = not unlocked
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		form_row.add_child(b)

	# Monster intel
	var s3 := _add_section("本關妖物特性與對策")
	var ch: Dictionary = _al("GameData").chapter_of(int(st.get("stage", 1)))
	for eid in ch.get("enemies", []):
		var edef: Dictionary = _al("GameData").enemy_by_id.get(str(eid), {})
		var tr: Dictionary = _al("GameData").trait_of(str(eid))
		if not tr.is_empty():
			var l := Label.new()
			l.text = "• %s【%s】：%s" % [str(edef.get("name", eid)), str(tr["name"]), str(tr["counter"])]
			l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			l.add_theme_color_override("font_color", COL_MUTED)
			s3.add_child(l)

	# Battle Report
	var s4 := _add_section("上一場戰報")
	if _al("GameSession").last_report.is_empty():
		var empty_l := Label.new()
		empty_l.text = "完成一場戰鬥後將顯示輸出、承傷、治療與 MVP。"
		empty_l.add_theme_color_override("font_color", COL_MUTED)
		s4.add_child(empty_l)
	else:
		var rep: Dictionary = _al("GameSession").last_report
		var head := Label.new()
		head.text = "第 %d 關｜%s｜耗時 %.1fs" % [int(rep["stage"]), "勝利" if bool(rep["won"]) else "戰敗", float(rep["elapsed"])]
		head.add_theme_color_override("font_color", COL_GOLD if bool(rep["won"]) else Color(0.95, 0.45, 0.45))
		s4.add_child(head)
		for row in rep.get("rows", []):
			var is_mvp: bool = str(row["id"]) == str(rep.get("mvp", ""))
			var rl := Label.new()
			rl.text = "%s%s — 輸出 %s | 承傷 %s | 治療 %s" % [
				"★MVP " if is_mvp else "",
				str(row["name"]),
				_fmt_num(float(row["damage"])),
				_fmt_num(float(row["taken"])),
				_fmt_num(float(row["heal"])),
			]
			rl.add_theme_color_override("font_color", COL_GOLD if is_mvp else COL_TEXT)
			s4.add_child(rl)


func _build_roster_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	var s_top := _add_section("仙班總覽（已擁有 %d / %d 位神明｜法器 %d 件）" % [
		(st["heroes"] as Dictionary).size(), _al("GameData").heroes.size(), (st["gear"] as Array).size(),
	])
	s_top.add_child(_make_btn("一鍵全隊養成 & 自動穿裝", func():
		var r: Dictionary = _al("GameSession").bulk_upgrade_team()
		show_toast(str(r["msg"]))
	))

	var owned_ids: Array = (st["heroes"] as Dictionary).keys()
	owned_ids.sort_custom(func(a, b):
		var in_a: int = 1 if (st["team"] as Array).has(a) else 0
		var in_b: int = 1 if (st["team"] as Array).has(b) else 0
		if in_a != in_b:
			return in_a > in_b
		return int(st["heroes"][a]["level"]) > int(st["heroes"][b]["level"])
	)

	for hid in owned_ids:
		var def: Dictionary = _al("GameData").hero_by_id.get(hid, {})
		var h: Dictionary = st["heroes"][hid]
		var fielded: bool = (st["team"] as Array).has(hid)
		var card := _add_section("%s%s [%s・%s・%s] Lv.%d｜%d階｜%d★" % [
			"⚔ " if fielded else "",
			str(def.get("name", hid)),
			str(def.get("rarity", "R")),
			_al("GameData").faction_name(str(def.get("faction", ""))),
			_al("GameData").role_name(str(def.get("role", ""))),
			int(h["level"]), int(h["rank"]), int(h["star"]),
		])
		var stance_i: int = int(h.get("stance", 0))
		var meta: Dictionary = _al("GameData").hero_build_of(hid)
		var st_label: String = "正宗本源"
		if stance_i > 0 and meta.has("stances"):
			st_label = str(meta["stances"][stance_i - 1].get("name", "心法"))
		var info := Label.new()
		info.text = "碎片 %d｜心法：%s｜1★/3★覺醒：%s" % [
			int(h["shards"]), st_label,
			"二覺" if (stance_i > 0 and int(h["star"]) >= 3) else ("一覺" if (stance_i > 0 and int(h["star"]) >= 1) else "未啟用"),
		]
		info.add_theme_color_override("font_color", COL_MUTED)
		card.add_child(info)

		var btns := HBoxContainer.new()
		btns.add_theme_constant_override("separation", 4)
		card.add_child(btns)
		btns.add_child(_make_btn("下陣" if fielded else "上陣", func(): show_toast(str(_al("GameSession").toggle_team_member(hid)["msg"]))))
		btns.add_child(_make_btn("+1級", func(): show_toast(str(_al("GameSession").level_up_hero(hid, 1)["msg"]))))
		btns.add_child(_make_btn("+10級", func(): show_toast(str(_al("GameSession").level_up_hero(hid, 10)["msg"]))))
		btns.add_child(_make_btn("突破", func(): show_toast(str(_al("GameSession").rank_up_hero(hid)["msg"]))))
		btns.add_child(_make_btn("升星", func(): show_toast(str(_al("GameSession").star_up_hero(hid)["msg"]))))
		btns.add_child(_make_btn("心法", func():
			var nxt: int = (int(h.get("stance", 0)) + 1) % 3
			show_toast(str(_al("GameSession").set_hero_stance(hid, nxt)["msg"]))
		))
		btns.add_child(_make_btn("歸元", func(): show_toast(str(_al("GameSession").reset_hero(hid)["msg"]))))


func _build_modes_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	if not _al("GameSession").active_challenge.is_empty():
		var active_s := _add_section("進行中：%s" % str(_al("GameSession").active_challenge["label"]))
		active_s.add_child(_make_btn("放棄目前挑戰並返回主線", func(): _al("GameSession").abandon_challenge()))

	var s_tower := _add_section("試煉之塔（最高第 %d 層）" % int(st["tower"].get("best", 0)))
	s_tower.add_child(_make_btn("挑戰第 %d 層" % (int(st["tower"].get("best", 0)) + 1), func():
		show_toast(str(_al("GameSession").start_tower_challenge()["msg"]))
	))

	var s_dung := _add_section("四大資源副本（各 80 層）")
	for d in _al("GameData").balance.get("dungeons", []):
		var did: String = str(d["id"])
		var clr: int = int(st["dungeon"]["cleared"].get(did, 0))
		var used: int = int(st["dungeon"]["used"].get(did, 0))
		s_dung.add_child(_make_btn("%s（%s）— 已通 %d 層｜今日已用 %d/3" % [str(d["name"]), str(d["sub"]), clr, used], func():
			show_toast(str(_al("GameSession").start_dungeon_challenge(did)["msg"]))
		))

	var wb: Dictionary = st["worldBoss"]
	var s_wb := _add_section("世界王（今日最高 %s｜剩餘 %d 次）" % [_fmt_num(float(wb.get("best", 0))), maxi(0, 3 + int(wb.get("carry", 0)) - int(wb.get("used", 0)))])
	s_wb.add_child(_make_btn("進入世界王 60s 輸出競速", func():
		show_toast(str(_al("GameSession").start_world_boss_challenge()["msg"]))
	))

	var ar: Dictionary = st["arena"]
	var s_ar := _add_section("競技場（積分 %d｜勝 %d / 負 %d）" % [int(ar.get("rating", 1000)), int(ar.get("wins", 0)), int(ar.get("losses", 0))])
	s_ar.add_child(_make_btn("開始競技場對決", func():
		show_toast(str(_al("GameSession").start_arena_challenge()["msg"]))
	))


func _build_gacha_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	var gs: Dictionary = st["gacha"]
	var s1 := _add_section("祈願召請（天命符：%d｜距 SSR 硬保底：%d 抽）" % [int(st["ticket"]), maxi(0, 60 - int(gs.get("sinceSSR", 0)))])
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	s1.add_child(row)
	row.add_child(_make_btn("祈願 1 次（1 符）", func():
		var r: Dictionary = _al("GameSession").summon(1)
		if bool(r["ok"]):
			_last_gacha_results = r["results"]
			_al("AudioManager").play_sfx("gacha")
			_panel_dirty = true
		else:
			show_toast(str(r["msg"]))
	))
	row.add_child(_make_btn("十連祈願（10 符・必出 SR+）", func():
		var r: Dictionary = _al("GameSession").summon(10)
		if bool(r["ok"]):
			_last_gacha_results = r["results"]
			_al("AudioManager").play_sfx("gacha")
			_panel_dirty = true
		else:
			show_toast(str(r["msg"]))
	))

	if not _last_gacha_results.is_empty():
		var s2 := _add_section("本次祈願結果")
		for item in _last_gacha_results:
			var l := Label.new()
			var tag: String = "【新神明】" if bool(item["is_new"]) else ("碎片 +%d" % int(item["shards"]))
			l.text = "[%s] %s（%s） %s" % [str(item["rarity"]), str(item["name"]), _al("GameData").faction_name(str(item["faction"])), tag]
			var col: Color = COL_GOLD if str(item["rarity"]) == "SSR" else (Color(0.75, 0.58, 0.98) if str(item["rarity"]) == "SR" else COL_TEXT)
			l.add_theme_color_override("font_color", col)
			s2.add_child(l)


func _build_archive_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	var gain: int = _al("GameSession").pending_dao()
	var s_reb := _add_section("輪迴重修與天命樹（道果：%d｜累計輪迴 %d 次）" % [int(st["dao"]), int(st["prestige"].get("count", 0))])
	s_reb.add_child(_make_btn("輪迴重修（可得道果 +%d）" % gain, func():
		show_toast(str(_al("GameSession").perform_rebirth()["msg"]))
	))
	for t in _al("GameData").talents:
		var tid: String = str(t["id"])
		var lv: int = int(st["prestige"]["talents"].get(tid, 0))
		s_reb.add_child(_make_btn("%s Lv.%d/%d（耗 %d 道果）" % [str(t["name"]), lv, int(t["max"]), 1 + lv], func():
			show_toast(str(_al("GameSession").upgrade_talent(tid)["msg"]))
		))
	s_reb.add_child(_make_btn("供奉香火（Lv.%d｜240關開放）" % int(st["prestige"].get("incense", 0)), func():
		show_toast(str(_al("GameSession").offer_incense()["msg"]))
	))

	var s_daily := _add_section("每日簽到與存檔互通")
	s_daily.add_child(_make_btn("領取今日簽到獎勵（已連簽 %d 天）" % int(st["daily"]["signin"].get("streak", 0)), func():
		show_toast(str(_al("GameSession").claim_daily_signin()["msg"]))
	))
	s_daily.add_child(_make_btn("立即保存本地存檔（user://saves/）", func():
		show_toast("本地原生存檔已寫入" if _al("GameSession").save_now() else "寫入失敗")
	))
	s_daily.add_child(_make_btn("匯入 / 匯出 Web 存檔 JSON（v11 相容）", func():
		_save_text.text = _al("GameSession").export_save_json()
		_save_dialog.popup_centered()
	))

	# Native Engine Diagnostics & Asset Pack Status
	var s_eng := _add_section("原生引擎架構狀態（Godot 4）")
	var pack_sum: Dictionary = _al("AssetPackManager").get_summary()
	var info := Label.new()
	info.text = "資產分發模式：%s\n本地資源包：%d 包 / %d 檔 / %.2f MB\n網路傳輸層：%s\n本地存檔路徑：%s" % [
		str(pack_sum["deliveryModel"]),
		int(pack_sum["packCount"]),
		int(pack_sum["totalFiles"]),
		float(pack_sum["totalBytes"]) / (1024.0 * 1024.0),
		_al("NetworkTransport").mode_label(),
		ProjectSettings.globalize_path(_al("SaveManager").SAVE_PATH),
	]
	info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	info.add_theme_color_override("font_color", COL_MUTED)
	s_eng.add_child(info)


static func _fmt_num(n: float) -> String:
	if n >= 1e8:
		return "%.2f億" % (n / 1e8)
	if n >= 1e4:
		return "%.1f萬" % (n / 1e4)
	return str(int(floor(n)))
