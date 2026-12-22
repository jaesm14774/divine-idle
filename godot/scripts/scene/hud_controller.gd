class_name HudController
extends Control
## Native Godot 4 Ink-Jade-Gold (墨玉鎏金) HUD Controller.
## Connects GameSession + Arena3D + PerfMonitor + AssetPackManager into a full playable UI.

const HeroCard := preload("res://scripts/scene/hero_card.gd")
const VfxStyles := preload("res://scripts/scene/vfx_styles.gd")
const BattleBanner := preload("res://scripts/scene/battle_banner.gd")
const Coach := preload("res://scripts/scene/coach.gd")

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
var _right_dock: PanelContainer
var _info_lbl: Label
var _boss_box: VBoxContainer
var _boss_name_lbl: Label
var _boss_bar: ProgressBar
var _warn_lbl: Label
var _hero_cards: Dictionary = {} # uid -> HeroCard
var _banner: BattleBanner
var _coach: Coach = Coach.new()
var _coach_on: bool = true
var _coach_panel: PanelContainer
var _coach_title: Label
var _coach_text: Label
var _coach_ok: Button
var _coach_held_auto: bool = false
var _coach_may_hold: bool = true
var _prompt_lbl: Label
var _prompt_box: PanelContainer
var _bottom_bar: PanelContainer
var _dock_btn: Button
var _help_dialog: AcceptDialog
var _pending_summary: String = ""
var _gacha_reveal: bool = false
var _gold_at_start: float = 0.0
var _last_input_ms: int = -100000
var _time: float = 0.0
var _hero_sig: String = ""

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

var _float_texts: Array = [] # [{label, vel_y, life, max_life, stage}]
var _stage_serial: int = 0 ## Counts battles shown; each floating number remembers the one it belongs to.
var _perf_acc: float = 0.0
var _panel_dirty: bool = true
var _strip_acc: float = 0.0


func _al(node_name: String) -> Node:
	return get_tree().root.get_node(node_name)


func _ready() -> void:
	apply_ui_scale(saved_ui_scale(), false)
	set_anchors_preset(PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_layout()
	_connect_session()
	_refresh_top_bar()
	_rebuild_panel()
	var gs: Node = _al("GameSession")
	_coach.load_progress(gs.save_path == _al("SaveManager").SAVE_PATH)
	_refresh_coach()


func bind_arena(arena: Arena3D) -> void:
	arena_ref = arena
	if arena_ref == null:
		return
	arena_ref.floating_text_requested.connect(_spawn_floating_text)
	arena_ref.skill_called.connect(_on_skill_called)
	arena_ref.stage_started.connect(_on_stage_started)
	arena_ref.wave_started.connect(_on_wave_started)
	arena_ref.battle_resolved.connect(_on_battle_resolved)


func _on_skill_called(info: Dictionary) -> void:
	_banner.speed = _al("GameSession").game_speed
	if bool(info["is_ult"]):
		_banner.cutin(info)
	else:
		_banner.skill_plate(info, (info["pos"] as Vector2) - _banner.global_position)


func _on_stage_started(b: BattleEngine) -> void:
	_stage_serial += 1
	_banner.clear_all()
	for ft in _float_texts:
		if is_instance_valid(ft["label"]):
			ft["label"].queue_free()
	_float_texts.clear()
	_banner.speed = _al("GameSession").game_speed
	_gold_at_start = float(_al("GameSession").state.get("gold", 0.0))
	_hero_sig = ""
	_refresh_top_bar()
	_refresh_battle_overlay()
	var gd: Node = _al("GameData")
	var ch: Dictionary = _al("GameSession").active_challenge
	var title: String = "第 %d 關・%s" % [b.stage, str(gd.chapter_of(b.stage).get("name", ""))]
	var goal: String = "擊退 %d 波妖物" % b.total_waves
	if not ch.is_empty():
		title = str(ch.get("label", "挑戰"))
	if str(ch.get("mode", "")) == "puzzle":
		goal = str(ch.get("goal", goal))
	elif str(ch.get("mode", "")) == "weekly":
		goal = str(ch.get("goal", goal))
	elif str(ch.get("mode", "")) == "horde":
		goal = "撐過 3 波；受的傷和倒下的神明會帶到下一節"
	elif b.is_world_boss:
		goal = "%d 秒內盡量打出最高傷害" % int(b.time_limit)
	elif b.is_boss:
		goal = "撐到最後一波，擊敗%s「%s」" % [_boss_word(b.stage), str(gd.enemy_by_id.get(gd.boss_of(b.stage), {}).get("name", "魔王"))]
	var lines: Array = [goal]
	if not b.affix.is_empty():
		lines.append("本關詞條【%s】%s" % [str(b.affix.get("name", "")), str(b.affix.get("desc", ""))])
	_banner.announce(title, lines, COL_GOLD, 0.95 / maxf(1.0, _banner.speed), b.is_boss)


func _on_wave_started(w: int, total: int, b: BattleEngine) -> void:
	var names: Array = []
	var boss_name: String = ""
	for e in b.enemies:
		if str(e.get("arch", "")) == "boss":
			boss_name = str(e["name"])
		if not names.has(str(e["name"])):
			names.append(str(e["name"]))
	if not boss_name.is_empty():
		_banner.announce("%s現身　%s" % [_boss_word(b.stage), boss_name], ["他蓄力時地面會變紅，用眩暈或沉默打斷"], Color(1.0, 0.52, 0.40), 1.0 / maxf(1.0, _banner.speed), true)
		_al("AudioManager").play_sfx("domain")
	else:
		_banner.announce("第 %d / %d 波" % [w, total], ["、".join(names)], Color(0.95, 0.96, 1.0), 0.45 / maxf(1.0, _banner.speed))


func _on_battle_resolved(b: BattleEngine) -> void:
	var gs: Node = _al("GameSession")
	var sp: float = clampf(float(gs.game_speed), 1.0, 1.6)
	if b.won:
		var lines: Array = [_pending_summary]
		var rep: Dictionary = b.build_report()
		var mvp: Dictionary = _al("GameData").hero_by_id.get(str(rep.get("mvp", "")), {})
		if not mvp.is_empty():
			lines.append("本場最佳：%s　用時 %.1f 秒" % [str(mvp["name"]), b.elapsed])
		_banner.announce("勝利", lines, COL_GOLD, 0.95 / sp)
	else:
		var why: String = "時間到，輸出不夠：先升級斬伐型神明" if b.elapsed >= b.time_limit else "隊伍倒下了：升級守護與輔佑，或換陣法"
		if b.elapsed < b.time_limit and b.allies.any(func(u): return bool(u["alive"])):
			why = "這次先撤退，隨時可以再來"
		var ls: Dictionary = gs.loss_streak
		var close: String = "打到第 %d / %d 波，這波妖物還剩 %d%% 血" % [int(ls["wave"]), int(ls["waves"]), int(round(float(ls["enemy_hp"]) * 100.0))]
		var hint: String = "右邊可以讓我用你現有的神明試打幾種陣容，看換人能不能過" if int(ls["count"]) >= 1 and gs.advised_stage != int(ls["stage"]) else "右邊「下一步」有最快的變強方法"
		_banner.announce("戰敗", [_pending_summary, close, why, hint], Color(1.0, 0.46, 0.40), 1.9 / sp, true)
	_al("AudioManager").play_sfx("victory" if b.won else "defeat")


func _connect_session() -> void:
	_al("GameSession").state_changed.connect(func():
		_refresh_top_bar()
		_panel_dirty = true
	)
	_al("GameSession").stage_finished.connect(func(_won: bool, _stg: int, summary: String):
		_pending_summary = summary
		_panel_dirty = true
	)
	_al("GameSession").challenge_finished.connect(func(res: Dictionary):
		_pending_summary = "%s：%s" % [str(res.get("title", "挑戰")), str(res.get("summary", ""))]
		# Back to 歷練, where the result waits and a 魔潮 印記 choice is made (not ranked online play)
		if str(res.get("mode", "")) in ["puzzle", "horde", "weekly", "tower", "arena"]:
			_active_tab = "modes"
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

	_autocast_btn = _make_btn("自動施法：開", func():
		_al("AudioManager").play_ui()
		_al("GameSession").auto_cast = not _al("GameSession").auto_cast
		_coach_held_auto = false
		_coach_may_hold = false # the player decided; the tutorial no longer touches this switch
		_refresh_top_bar()
	)
	top_h.add_child(_autocast_btn)

	_mute_btn = _make_btn("音效：開", func():
		_al("AudioManager").set_muted(not _al("AudioManager").muted)
		_refresh_top_bar()
	)
	top_h.add_child(_mute_btn)

	top_h.add_child(_make_btn("玩法說明", func():
		_al("AudioManager").play_ui()
		_open_dialog(_help_dialog)
	))
	_dock_btn = _make_btn("收起面板", _toggle_dock)
	top_h.add_child(_dock_btn)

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
	_perf_lbl.visible = false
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

	_banner = BattleBanner.new()
	left_overlay.add_child(_banner)

	_domain_banner = Label.new()
	_domain_banner.set_anchors_preset(PRESET_TOP_WIDE)
	_domain_banner.offset_top = 10
	_domain_banner.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_domain_banner.add_theme_color_override("font_color", COL_GOLD)
	_domain_banner.add_theme_font_size_override("font_size", 18)
	_domain_banner.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.95))
	_domain_banner.add_theme_constant_override("outline_size", 7)
	_domain_banner.visible = false
	left_overlay.add_child(_domain_banner)

	_toast_lbl = Label.new()
	_toast_lbl.set_anchors_preset(PRESET_BOTTOM_WIDE) # by the fighters' feet; _process keeps it above the tutorial panel
	_toast_lbl.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.95))
	_toast_lbl.add_theme_constant_override("outline_size", 7)
	_toast_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_toast_lbl.add_theme_color_override("font_color", Color(1.0, 0.93, 0.70))
	_toast_lbl.add_theme_font_size_override("font_size", 17)
	_toast_lbl.visible = false
	left_overlay.add_child(_toast_lbl)

	# Battle info (wave / time / foes), boss bar and charge warning along the top-left of the battlefield
	var info_v := VBoxContainer.new()
	info_v.position = Vector2(12, 8)
	info_v.custom_minimum_size = Vector2(330, 0)
	info_v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	info_v.add_theme_constant_override("separation", 4)
	left_overlay.add_child(info_v)
	_info_lbl = Label.new()
	_info_lbl.add_theme_color_override("font_color", COL_TEXT)
	_info_lbl.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.9))
	_info_lbl.add_theme_constant_override("outline_size", 6)
	_info_lbl.add_theme_font_size_override("font_size", 14)
	info_v.add_child(_info_lbl)
	_boss_box = VBoxContainer.new()
	_boss_box.visible = false
	_boss_box.add_theme_constant_override("separation", 2)
	info_v.add_child(_boss_box)
	_boss_name_lbl = Label.new()
	_boss_name_lbl.add_theme_color_override("font_color", Color(1.0, 0.72, 0.50))
	_boss_name_lbl.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.9))
	_boss_name_lbl.add_theme_constant_override("outline_size", 6)
	_boss_box.add_child(_boss_name_lbl)
	_boss_bar = ProgressBar.new()
	_boss_bar.custom_minimum_size = Vector2(320, 14)
	_boss_bar.max_value = 100.0
	_boss_bar.show_percentage = false
	_boss_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var bfill := StyleBoxFlat.new()
	bfill.bg_color = Color(0.86, 0.26, 0.24)
	bfill.set_corner_radius_all(4)
	var bbg := StyleBoxFlat.new()
	bbg.bg_color = Color(0.05, 0.05, 0.08, 0.85)
	bbg.set_corner_radius_all(4)
	_boss_bar.add_theme_stylebox_override("fill", bfill)
	_boss_bar.add_theme_stylebox_override("background", bbg)
	_boss_box.add_child(_boss_bar)
	_warn_lbl = Label.new()
	_warn_lbl.add_theme_color_override("font_color", Color(1.0, 0.45, 0.35))
	_warn_lbl.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.95))
	_warn_lbl.add_theme_constant_override("outline_size", 7)
	_warn_lbl.add_theme_font_size_override("font_size", 15)
	_warn_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_warn_lbl.visible = false
	info_v.add_child(_warn_lbl)

	left_overlay.move_child(_banner, -1) # a cut-in covers the small status lines, not the other way round
	_build_coach_panel(left_overlay)

	# Bottom: live prompt, divine skill bar and hero cards
	var bottom_bar := PanelContainer.new()
	_bottom_bar = bottom_bar
	bottom_bar.set_anchors_preset(PRESET_BOTTOM_WIDE)
	bottom_bar.grow_vertical = Control.GROW_DIRECTION_BEGIN
	bottom_bar.add_theme_stylebox_override("panel", _make_box(Color(0.04, 0.06, 0.10, 0.94), COL_BORDER, 6, 8))
	left_overlay.add_child(bottom_bar)

	var bot_v := VBoxContainer.new()
	bot_v.add_theme_constant_override("separation", 6)
	bottom_bar.add_child(bot_v)

	_prompt_box = PanelContainer.new()
	_prompt_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bot_v.add_child(_prompt_box)
	_prompt_lbl = Label.new()
	_prompt_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_prompt_lbl.clip_text = true
	_prompt_lbl.add_theme_font_size_override("font_size", 17)
	_prompt_box.add_child(_prompt_lbl)

	var ult_row := HBoxContainer.new()
	ult_row.add_theme_constant_override("separation", 10)
	bot_v.add_child(ult_row)

	_ult_bar = ProgressBar.new()
	_ult_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_ult_bar.max_value = 100.0
	_ult_bar.show_percentage = false
	_ult_bar.size_flags_vertical = Control.SIZE_FILL
	var ufill := StyleBoxFlat.new()
	ufill.bg_color = Color(0.92, 0.72, 0.26)
	ufill.set_corner_radius_all(4)
	var ubg := StyleBoxFlat.new()
	ubg.bg_color = Color(0.04, 0.05, 0.08, 0.9)
	ubg.set_corner_radius_all(4)
	_ult_bar.add_theme_stylebox_override("fill", ufill)
	_ult_bar.add_theme_stylebox_override("background", ubg)
	ult_row.add_child(_ult_bar)
	var ult_hint := Label.new()
	ult_hint.text = "全隊神通　打人、挨打都會累積"
	ult_hint.set_anchors_preset(PRESET_FULL_RECT)
	ult_hint.offset_left = 12
	ult_hint.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	ult_hint.add_theme_font_size_override("font_size", 14)
	ult_hint.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.9))
	ult_hint.add_theme_constant_override("outline_size", 6)
	_ult_bar.add_child(ult_hint)

	_ult_btn = _make_btn("神通蓄力中", _on_ult_button_pressed)
	_ult_btn.custom_minimum_size = Vector2(250, 34)
	ult_row.add_child(_ult_btn)

	_hero_strip = HBoxContainer.new()
	_hero_strip.add_theme_constant_override("separation", 8)
	bot_v.add_child(_hero_strip)

	# Timing Ring Overlay
	_timing_panel = PanelContainer.new()
	_timing_panel.set_anchors_preset(PRESET_CENTER)
	# Above the fighters' heads, wide enough to aim
	_timing_panel.custom_minimum_size = Vector2(520, 0)
	_timing_panel.offset_left = -260
	_timing_panel.offset_right = 260
	_timing_panel.offset_top = -232
	_timing_panel.offset_bottom = -112
	_timing_panel.add_theme_stylebox_override("panel", _make_box(Color(0.08, 0.09, 0.16, 0.96), COL_GOLD, 12, 14))
	_timing_panel.visible = false
	left_overlay.add_child(_timing_panel)

	var tv := VBoxContainer.new()
	tv.add_theme_constant_override("separation", 8)
	_timing_panel.add_child(tv)
	var t_lbl := Label.new()
	t_lbl.text = "再按一次空白鍵，停在金色威力 ×1.5"
	t_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	t_lbl.add_theme_color_override("font_color", COL_GOLD)
	tv.add_child(t_lbl)
	_timing_bar = ProgressBar.new()
	_timing_bar.max_value = 100.0
	_timing_bar.show_percentage = false
	_timing_bar.custom_minimum_size = Vector2(0, 38)
	_timing_bar.add_theme_stylebox_override("background", _make_box(Color(0.42, 0.12, 0.12, 1.0), Color(0, 0, 0, 0.6), 4, 0))
	_timing_bar.add_theme_stylebox_override("fill", StyleBoxEmpty.new())
	_timing_bar.draw.connect(_draw_timing_zones)
	tv.add_child(_timing_bar)
	var t_fire := _make_btn("立即釋放神通！", _confirm_timing_ring)
	tv.add_child(t_fire)

	# ---- Right 5-Pillar Dock ----
	var right_dock := PanelContainer.new()
	_right_dock = right_dock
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
	# Never scroll sideways: rows wrap and notes reflow to the dock's width (at 1366 px the old sideways
	# overflow cut off buttons and the ends of sentences).
	_panel_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	dock_v.add_child(_panel_scroll)

	_panel_body = VBoxContainer.new()
	_panel_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_panel_body.add_theme_constant_override("separation", 8)
	_panel_scroll.add_child(_panel_body)

	_build_help_dialog()

	# Save Import/Export Dialog (SAVE_VERSION=11 JSON, compatible with legacy saves)
	_save_dialog = AcceptDialog.new()
	_save_dialog.title = "存檔匯入 / 匯出（SAVE_VERSION=11 JSON）"
	_save_dialog.min_size = Vector2(620, 420)
	var dv := VBoxContainer.new()
	dv.add_theme_constant_override("separation", 8)
	_save_dialog.add_child(dv)
	var hint := Label.new()
	hint.text = "可匯出備份目前進度的 JSON，或貼入 SAVE_VERSION=11 存檔 JSON（含舊網頁版存檔）後按下「匯入存檔」："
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
	b.focus_mode = Control.FOCUS_NONE # keyboard is reserved for casting (1-5, space, A, S)
	b.pressed.connect(cb)
	return b


## Gold button: "this one is worth pressing now"
func _mark_primary(b: Button) -> void:
	b.add_theme_stylebox_override("normal", _make_box(Color(0.46, 0.30, 0.06, 0.98), COL_GOLD, 6, 6))
	b.add_theme_stylebox_override("hover", _make_box(Color(0.60, 0.40, 0.10, 0.98), COL_GOLD, 6, 6))


func _rarity_color(r: String) -> Color:
	return COL_GOLD if r == "SSR" else (Color(0.78, 0.62, 1.0) if r == "SR" else Color(0.70, 0.84, 0.98))


func _portrait_box(hid: String, rarity: String, sz: Vector2) -> PanelContainer:
	var col: Color = _rarity_color(rarity)
	var pc := PanelContainer.new()
	pc.add_theme_stylebox_override("panel", _make_box(Color(col.r * 0.20, col.g * 0.18, col.b * 0.22, 1.0), col, 6, 2))
	pc.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var tr := TextureRect.new()
	tr.texture = Unit3D._load_unit_texture(hid, "ally")
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	tr.custom_minimum_size = sz
	pc.add_child(tr)
	return pc


## Small muted explanation under a section title
func _add_note(box: Control, text: String) -> void:
	var l := Label.new()
	l.text = text
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.add_theme_font_size_override("font_size", 14)
	l.add_theme_color_override("font_color", COL_MUTED)
	box.add_child(l)


## Only one dialog at a time: two exclusive windows would lock each other out.
func _open_dialog(d: AcceptDialog) -> void:
	for other in [_help_dialog, _save_dialog]:
		if other != d and other.visible:
			other.hide()
	if not d.visible:
		d.popup_centered()


func _toggle_dock() -> void:
	_right_dock.visible = not _right_dock.visible
	_dock_btn.text = "收起面板" if _right_dock.visible else "展開面板"


func _build_help_dialog() -> void:
	_help_dialog = AcceptDialog.new()
	_help_dialog.title = "玩法說明"
	_help_dialog.ok_button_text = "開打"
	_help_dialog.min_size = Vector2(620, 470)
	_help_dialog.add_theme_stylebox_override("panel", _make_box(Color(0.06, 0.08, 0.13, 1.0), COL_BORDER, 6, 12))
	var l := Label.new()
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size = Vector2(590, 0) # without a width the wrapped label asks for the whole screen height
	l.add_theme_font_size_override("font_size", 16)
	l.text = "\n".join([
		"目標：帶五位神明一路往上推關。每關 3 波；每章第 10、20 關有妖王，第 30 關是本章魔王。",
		"",
		"戰鬥",
		"・神明會自己普攻。技能好了卡片會亮金框，按 1～5 施放（自動施法開著時會自己放）。",
		"・敵人腳下出現紅圈代表在蓄力。用有「眩暈」或「沉默」的技能可以打斷。",
		"・被眩暈、灼燒、破甲的敵人有黃色準星，這時打他多 20% 傷害。",
		"・神通條滿了按空白鍵，再按一次停在金色區間，威力 ×1.5。",
		"・點妖物可以指定集火。",
		"",
		"變強",
		"・靈石升級、仙露突破、天命符抽神明。不知道做什麼就看右邊的「下一步」。",
		"・關掉遊戲也會累積收益，回來時一次領。",
		"",
		"按鍵：1～5 施放　空白鍵 神通　A 自動／手動　S 加速　H 說明",
	])
	_help_dialog.add_child(l)
	_help_dialog.add_button("重看新手引導", true, "coach")
	_help_dialog.custom_action.connect(func(_a: StringName):
		_coach.restart()
		_coach_may_hold = true
		_coach_on = true
		_help_dialog.hide()
		_refresh_coach()
	)
	add_child(_help_dialog)


func _build_coach_panel(parent: Control) -> void:
	_coach_panel = PanelContainer.new()
	# Above the battle, not over the gods' feet: the first look at the battlefield should be unobstructed.
	_coach_panel.set_anchors_preset(PRESET_CENTER_TOP)
	_coach_panel.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_coach_panel.grow_vertical = Control.GROW_DIRECTION_END
	_coach_panel.offset_top = 34
	_coach_panel.offset_bottom = 34
	_coach_panel.custom_minimum_size = Vector2(560, 0)
	_coach_panel.add_theme_stylebox_override("panel", _make_box(Color(0.10, 0.08, 0.03, 0.96), COL_GOLD, 10, 12))
	_coach_panel.visible = false
	parent.add_child(_coach_panel)
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 12)
	_coach_panel.add_child(h)
	var v := VBoxContainer.new()
	v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.add_theme_constant_override("separation", 2)
	h.add_child(v)
	_coach_title = Label.new()
	_coach_title.add_theme_color_override("font_color", COL_GOLD)
	_coach_title.add_theme_font_size_override("font_size", 19)
	v.add_child(_coach_title)
	_coach_text = Label.new()
	_coach_text.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_coach_text.add_theme_font_size_override("font_size", 15)
	v.add_child(_coach_text)
	var bv := VBoxContainer.new()
	h.add_child(bv)
	_coach_ok = _make_btn("知道了", func(): _coach_did("look"))
	bv.add_child(_coach_ok)
	bv.add_child(_make_btn("略過教學", func():
		_coach.skip()
		_refresh_coach()
	))


func set_coach_enabled(on: bool) -> void:
	_coach_on = on
	_refresh_coach()


func _coach_did(id: String) -> void:
	_last_input_ms = Time.get_ticks_msec()
	if _coach_on and _coach.did(id):
		_al("AudioManager").play_sfx("bell")
		if _coach.done:
			show_toast("教學完成！之後照著金色提示玩就行")
		_refresh_coach()


func _refresh_coach() -> void:
	var st: Dictionary = _coach.current() if _coach_on else {}
	_coach_panel.visible = not st.is_empty()
	var gs: Node = _al("GameSession")
	# Casting is taught by hand: auto-cast would grab every skill before the player can. Only once they pressed
	# "got it", and only while somebody is there: an idle save must keep fighting at full strength.
	# The tutorial no longer switches auto-cast off (playtest: five ready cards sat unused and the team looked
	# weaker). It only points at a ready card; see _coach_tick for the gentle auto-advance.
	var wants_manual: bool = false
	if wants_manual and gs.auto_cast:
		_coach_held_auto = true
		gs.auto_cast = false
	elif not wants_manual and _coach_held_auto:
		_coach_held_auto = false
		gs.auto_cast = true
	_refresh_top_bar()
	if st.is_empty():
		return
	_coach_title.text = "新手 %d/%d　%s" % [_coach.step + 1, Coach.STEPS.size(), str(st["title"])]
	_coach_text.text = str(st["text"])
	_coach_ok.visible = not str(st["btn"]).is_empty()


## Steps that are learned by doing must not block a player who just watches: after a while the step passes
## on its own with a one-line reminder, so the tutorial never sits on screen for stage after stage.
var _coach_step_seen: int = -1
var _coach_step_since: float = 0.0


func _coach_tick(b: BattleEngine) -> void:
	if not _coach_on or _coach.done:
		return
	if _coach.step != _coach_step_seen:
		_coach_step_seen = _coach.step
		_coach_step_since = b.elapsed if b != null else 0.0
		return
	var id: String = str(_coach.current().get("id", ""))
	var waited: float = (b.elapsed if b != null else 0.0) - _coach_step_since
	if id == "look" and b != null and b.wave >= 2:
		_coach_did("look")
	elif id in ["cast", "focus", "divine"] and waited > 25.0:
		var hint: Dictionary = {"cast": "技能好了也可以自己按 1～5 放，搶在妖物出招前打斷", "focus": "點妖物可以讓全隊先打牠", "divine": "神通滿了按空白鍵，停在金色區間威力 ×1.5"}
		show_toast(str(hint[id]))
		_coach_did(id)
	elif waited < 0.0:
		_coach_step_since = b.elapsed


func _player_active(within_s: float) -> bool:
	return Time.get_ticks_msec() - _last_input_ms < int(within_s * 1000.0)


# ---------------------------------------------------------------- keyboard

func _input(event: InputEvent) -> void:
	if event is InputEventMouseButton or event is InputEventKey:
		_last_input_ms = Time.get_ticks_msec()
		if not _coach_held_auto and _coach_may_hold and _coach_on and str(_coach.current().get("id", "")) == "cast":
			_refresh_coach()


func _unhandled_key_input(event: InputEvent) -> void:
	var k := event as InputEventKey
	if k == null or not k.pressed or k.echo or _help_dialog.visible or _save_dialog.visible:
		return
	match k.keycode:
		KEY_1, KEY_2, KEY_3, KEY_4, KEY_5:
			_cast_slot(int(k.keycode) - int(KEY_1))
		KEY_KP_1, KEY_KP_2, KEY_KP_3, KEY_KP_4, KEY_KP_5:
			_cast_slot(int(k.keycode) - int(KEY_KP_1))
		KEY_SPACE:
			if _timing_active:
				_confirm_timing_ring()
			else:
				_on_ult_button_pressed()
		KEY_A: _autocast_btn.pressed.emit()
		KEY_S: _speed_btn.pressed.emit()
		KEY_H: _open_dialog(_help_dialog)
		_: return
	get_viewport().set_input_as_handled()


func _cast_slot(i: int) -> void:
	var b: BattleEngine = _al("GameSession").battle
	if b != null and i < b.allies.size():
		_try_cast(str(b.allies[i]["id"]))


func _try_cast(hid: String) -> bool:
	var gs: Node = _al("GameSession")
	if gs.battle == null or gs.hold_s > 0.6:
		return false
	if gs.battle.input("cast", hid):
		gs.flush_events()
		_coach_did("cast")
		return true
	show_toast("技能還在冷卻，或這位神明被控制住了")
	return false


func on_enemy_focused() -> void:
	_coach_did("focus")


var _suggest_dialog: ConfirmationDialog = null
var _puzzle_open: String = "" # 神算殘局 whose plan board is unfolded in the 歷練 tab


## Runs the team advisor and asks before swapping the team (the player may have a reason for theirs).
func _suggest_team() -> void:
	if is_instance_valid(_suggest_dialog) or _help_dialog.visible or _save_dialog.visible:
		return
	var gs: Node = _al("GameSession")
	var r: Dictionary = gs.suggest_team()
	_panel_dirty = true # the next-step card stops offering the advisor for this stage
	var gd: Node = _al("GameData")
	var cur: Array = (gs.state.get("team", []) as Array).filter(func(h): return h != null)
	var same: bool = (r["team"] as Array).size() == cur.size() and (r["team"] as Array).all(func(h): return cur.has(h))
	if same:
		show_toast("目前的陣容就是最好的選擇（第 %d 關試打勝率 %d%%）。差距在養成，不在陣容。" % [int(r["stage"]), int(round(float(r["current_wr"]) * 100.0))])
		return
	var names: Array = (r["team"] as Array).map(func(h): return str(gd.hero_by_id.get(h, {}).get("name", h)))
	var d := ConfirmationDialog.new()
	d.exclusive = false # other panels (help, saves) may open on top
	_suggest_dialog = d
	d.title = "推薦陣容"
	d.dialog_text = "第 %d 關試打結果（各打 %d 場）：\n目前陣容勝率 %d%%\n推薦陣容勝率 %d%%\n\n%s\n\n要換上嗎？隨時可在仙班換回。" % [
		int(r["stage"]), TeamAdvisor.SEEDS, int(round(float(r["current_wr"]) * 100.0)), int(round(float(r["wr"]) * 100.0)), "、".join(names)]
	d.ok_button_text = "換上"
	d.cancel_button_text = "先不要"
	d.confirmed.connect(func():
		show_toast(str(gs.apply_team(r["team"])["msg"]))
		d.queue_free())
	d.canceled.connect(func(): d.queue_free())
	add_child(d)
	d.popup_centered()


## A small moment for a rare pull: an SSR gets a gold title over the battlefield, the way the battle's big
## beats do (playtest: pulls had no ceremony). New SRs get a quieter one.
func _announce_rare_pulls(results: Array) -> void:
	var gd: Node = _al("GameData")
	var ssr: Array = results.filter(func(x): return str(x["rarity"]) == "SSR").map(func(x): return str(x["name"]))
	var new_sr: Array = results.filter(func(x): return str(x["rarity"]) == "SR" and bool(x["is_new"])).map(func(x): return str(x["name"]))
	if not ssr.is_empty():
		var lines: Array = ["、".join(ssr)]
		var first: Dictionary = gd.hero_by_id.get(str(results.filter(func(x): return str(x["rarity"]) == "SSR")[0]["id"]), {})
		if not str(first.get("title", "")).is_empty():
			lines.append(str(first["title"]))
		_banner.announce("✦ SSR 神明降臨 ✦", lines, COL_GOLD, 1.8)
		_al("AudioManager").play_sfx("victory")
	elif not new_sr.is_empty():
		_banner.announce("新神明加入", ["、".join(new_sr)], Color(0.78, 0.66, 1.0), 1.1)


func show_toast(msg: String) -> void:
	if _toast_lbl == null:
		return
	_toast_lbl.text = msg
	_toast_lbl.visible = true
	_toast_timer = 4.2


func _spawn_floating_text(screen_pos: Vector2, text: String, color: Color, scale_mult: float) -> void:
	if _float_layer == null or _float_texts.size() > 70:
		return
	# Hits on the same target a moment apart add up into one number instead of a pile (playtest: multi-hit
	# skills printed five overlapping numbers). Plain damage numbers only; labels like 護盾 or 眩暈 still stack.
	var digits: String = text.replace("!", "").replace("！", "").strip_edges()
	if digits.is_valid_int():
		var probe: Vector2 = screen_pos - _float_layer.global_position
		for ft in _float_texts:
			var o: Label = ft["label"]
			if not is_instance_valid(o) or float(ft["life"]) > 0.45 or ft.get("sum") == null:
				continue
			if ft["color"] != color:
				continue
			var oc: Vector2 = o.position + o.size * 0.5
			if absf(oc.x - probe.x) < 70.0 and absf(oc.y - probe.y) < 90.0:
				ft["sum"] = int(ft["sum"]) + int(digits)
				o.text = str(int(ft["sum"])) + ("!" if text.ends_with("!") or o.text.ends_with("!") else "")
				o.reset_size()
				o.pivot_offset = o.size * 0.5
				ft["life"] = minf(float(ft["life"]), 0.06) # restarts the pop-in, so the growing total reads as one hit
				return
	var l := Label.new()
	l.text = text
	var fs: int = int(round(23.0 * scale_mult))
	l.add_theme_color_override("font_color", color)
	l.add_theme_color_override("font_outline_color", Color(0.03, 0.02, 0.05, 0.96))
	l.add_theme_constant_override("outline_size", 7 + int(fs / 8.0))
	l.add_theme_font_size_override("font_size", fs)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_float_layer.add_child(l)
	l.reset_size()
	l.pivot_offset = l.size * 0.5
	# screen_pos is in viewport space; the layer starts below the top bar
	var pos: Vector2 = screen_pos - _float_layer.global_position - l.size * 0.5 + Vector2(randf_range(-10.0, 10.0), 0.0)
	# Stack fresh numbers instead of printing them on top of each other
	for ft in _float_texts:
		var o: Label = ft["label"]
		if is_instance_valid(o) and float(ft["life"]) < 0.30 and absf(o.position.x - pos.x) < 60.0 and absf(o.position.y - pos.y) < float(fs) * 0.85:
			pos.y = o.position.y - float(fs) * 0.85
	var bounds: Vector2 = _float_layer.size
	if bounds.x > 160.0 and bounds.y > 160.0:
		pos.x = clampf(pos.x, 6.0, bounds.x - l.size.x - 6.0)
		pos.y = clampf(pos.y, 30.0, bounds.y - 200.0)
	l.position = pos
	_float_texts.append({"label": l, "vel_y": -46.0, "life": 0.0, "color": color, "sum": int(digits) if digits.is_valid_int() else null, "max_life": (0.85 + 0.15 * minf(2.0, scale_mult)) / clampf(float(_al("GameSession").game_speed), 1.0, 2.2), "stage": _stage_serial})


func _process(delta: float) -> void:
	_time += delta
	if _help_dialog.visible or _save_dialog.visible or (is_instance_valid(_suggest_dialog) and _suggest_dialog.visible): # nobody should lose a fight while reading
		_al("GameSession").hold(0.1)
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
		lbl.position.y += float(ft["vel_y"]) * delta * (1.0 - r)
		lbl.scale = Vector2.ONE * (1.0 + 0.7 * maxf(0.0, 1.0 - float(ft["life"]) / 0.13))
		lbl.modulate.a = 1.0 - pow(r, 4.0)
		kept.append(ft)
	_float_texts = kept

	if _toast_timer > 0.0:
		_toast_timer -= delta
		_toast_lbl.offset_bottom = -200.0 - (_coach_panel.size.y + 4.0 if _coach_panel.visible else 0.0)
		_toast_lbl.offset_top = _toast_lbl.offset_bottom - 28.0
		if _toast_timer <= 0.0:
			_toast_lbl.visible = false

	# Timing ring oscillator (real time: delta is only scaled by the boss-kill slow-mo)
	if _timing_active:
		var gs: Node = _al("GameSession")
		if gs.battle == null or gs.battle.ult_gauge < 100.0 or gs.battle.done:
			_close_timing_ring()
		else:
			_timing_phase += delta * 2.4
			_timing_bar.value = (sin(_timing_phase) * 0.5 + 0.5) * 100.0

	# Perf monitor & Hero Strip refresh
	_perf_acc += delta
	if _perf_acc >= 0.35:
		_perf_acc = 0.0
		if _perf_lbl.visible:
			_perf_lbl.text = _al("PerfMonitor").format_line()
	_strip_acc += delta
	if _strip_acc >= 0.05:
		_strip_acc = 0.0
		_refresh_battle_overlay()
	if _panel_dirty and not Input.is_mouse_button_pressed(MOUSE_BUTTON_LEFT):
		_panel_dirty = false
		_rebuild_panel()
	if arena_ref != null and _right_dock != null:
		var vp_w: float = get_viewport_rect().size.x
		arena_ref.set_right_inset(maxf(0.0, vp_w - _right_dock.get_global_rect().position.x) if _right_dock.visible else 0.0)
		arena_ref.set_bottom_inset(_bottom_bar.size.y)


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
	_autocast_btn.text = "自動施法：" + ("開" if _al("GameSession").auto_cast else "關")
	_mute_btn.text = "音效：" + ("關" if _al("AudioManager").muted else "開")


## 妖王 guard stages 10 and 20 of a chapter, the chapter's 魔王 waits at 30: say which one is coming.
func _boss_word(stage: int) -> String:
	return "妖王" if stage % 30 != 0 else "魔王"


func _refresh_battle_overlay() -> void:
	var gs: Node = _al("GameSession")
	# While a result is on screen the arena still shows the finished battle: keep the HUD on the same one.
	var b: BattleEngine = arena_ref.shown_battle() if arena_ref != null and arena_ref.shown_battle() != null else gs.battle
	if b == null:
		return
	# Domain banner
	if not b.active_domain.is_empty():
		_domain_banner.text = "✦ 神域展開：%s（%.1fs）" % [str(b.active_domain["name"]), float(b.active_domain["left"])]
		_domain_banner.visible = true
	else:
		_domain_banner.visible = false

	# Divine Ult gauge (bar and button show the same rounded percentage)
	_ult_bar.value = b.ult_gauge
	var u_name: String = str(b.ult_def.get("name", "神通"))
	var ult_ready: bool = b.ult_gauge >= 100.0
	if ult_ready:
		_ult_btn.text = "⚡ 空白鍵 施放「%s」" % u_name
	else:
		_ult_btn.text = "神通「%s」 %d%%" % [u_name, int(floor(b.ult_gauge))]
	_ult_btn.modulate = Color.WHITE.lerp(Color(1.8, 1.4, 0.7), 0.5 + 0.5 * sin(_time * 8.0)) if ult_ready else Color.WHITE
	# A full gauge auto-fires after one battle second. If somebody is at the controls, stretch that moment.
	gs.focus_slow = 0.35 if ult_ready and b == gs.battle and _player_active(20.0) and gs.auto_cast and not b.done else 1.0
	if _coach_held_auto and not _player_active(40.0):
		_refresh_coach()
	if b == gs.battle:
		_coach_tick(b)
	if _coach_panel != null and _coach_panel.visible:
		# Fade the coach out while a banner or skill cut-in is showing (playtest: the two printed over each other)
		var target_a: float = 0.12 if (_banner != null and _banner.is_showing()) else 1.0
		_coach_panel.modulate.a = move_toward(_coach_panel.modulate.a, target_a, 0.12)
	_ult_btn.disabled = not ult_ready or _timing_active

	_refresh_battle_info(b)
	_refresh_hero_cards(b)
	_refresh_prompt(b)


func _refresh_prompt(b: BattleEngine) -> void:
	var pr: Dictionary = Coach.prompt(b, _al("GameSession").auto_cast) if not b.done else {"text": "", "level": 0, "card": -1, "divine": false}
	_prompt_lbl.text = "再按一次空白鍵，停在金色！" if _timing_active else str(pr["text"])
	var lv: int = int(pr["level"])
	var hot: float = 0.5 + 0.5 * sin(_time * 8.0)
	_prompt_lbl.add_theme_color_override("font_color", [COL_MUTED, COL_GOLD, Color(1.0, 0.97, 0.86)][lv])
	_prompt_box.add_theme_stylebox_override("panel", _make_box([Color(0.05, 0.07, 0.12, 0.6), Color(0.16, 0.12, 0.04, 0.9), Color(0.42, 0.10, 0.06, 0.95).lerp(Color(0.62, 0.20, 0.06, 0.95), hot)][lv], [Color(0.3, 0.36, 0.48, 0.5), COL_BORDER, Color(1.0, 0.62, 0.26)][lv], 6, 4))
	for i in range(b.allies.size()):
		var card: HeroCard = _hero_cards.get(int(b.allies[i]["uid"]), null)
		if card != null:
			card.nudge = i == int(pr["card"]) and lv > 0


## Wave / timer line, boss HP bar and the "interrupt it!" warning for any charging enemy.
func _refresh_battle_info(b: BattleEngine) -> void:
	var live: int = 0
	var boss: Dictionary = {}
	var charging: Dictionary = {}
	for e in b.enemies:
		if bool(e["alive"]):
			live += 1
			if str(e.get("arch", "")) == "boss" and boss.is_empty():
				boss = e
			if float(e.get("charge_left", 0.0)) > 0.0 and (charging.is_empty() or float(e["charge_left"]) < float(charging["charge_left"])):
				charging = e
	var pips: String = ""
	for i in range(b.total_waves):
		pips += "●" if i < b.wave else "○"
	_info_lbl.text = "%s 第 %d/%d 波　敵人 %d　剩 %d 秒" % [pips, b.wave, b.total_waves, live, maxi(0, int(ceil(b.time_limit - b.elapsed)))]
	if boss.is_empty():
		_boss_box.visible = false
	else:
		_boss_box.visible = true
		_boss_name_lbl.text = "%s  %d%%" % [str(boss["name"]), int(ceil(float(boss["hp"]) / maxf(1.0, float(boss["max_hp"])) * 100.0))]
		_boss_bar.value = float(boss["hp"]) / maxf(1.0, float(boss["max_hp"])) * 100.0
	if charging.is_empty():
		_warn_lbl.visible = false
	else:
		_warn_lbl.visible = false # the prompt line above the hero cards says it, with the key to press


## Hero cards are built once per line-up and then updated in place; rebuilding them every refresh
## swallowed clicks (the button under the cursor was replaced between mouse-down and mouse-up).
func _refresh_hero_cards(b: BattleEngine) -> void:
	var sig_parts: Array = []
	for u in b.allies:
		sig_parts.append(str(int(u["uid"])))
	var sig: String = ",".join(sig_parts)
	if sig != _hero_sig:
		_hero_sig = sig
		_hero_cards.clear()
		for c in _hero_strip.get_children():
			_hero_strip.remove_child(c)
			c.queue_free()
		for i in range(b.allies.size()):
			_hero_cards[int(b.allies[i]["uid"])] = _build_hero_card(str(b.allies[i]["id"]), i + 1)
	for u in b.allies:
		var card: HeroCard = _hero_cards.get(int(u["uid"]), null)
		if card != null:
			card.update_from(u)


func _build_hero_card(hid: String, key: int) -> HeroCard:
	var card := HeroCard.new()
	card.build(hid, key)
	card.add_overlay()
	card.pressed.connect(func():
		_al("AudioManager").play_ui()
		_try_cast(hid)
	)
	_hero_strip.add_child(card)
	return card


func _on_ult_button_pressed() -> void:
	var gs: Node = _al("GameSession")
	if gs.battle == null or gs.battle.ult_gauge < 100.0 or _timing_active:
		return
	_al("AudioManager").play_ui()
	_timing_active = true
	_timing_phase = 0.0
	_timing_panel.visible = true
	_ult_btn.disabled = true
	# Slow the simulation (not the whole engine) while the timing ring is open.
	gs.ring_slow = true


## Red = weak, green = good, gold = perfect; the white pointer is where it stops now.
func _draw_timing_zones() -> void:
	var w: float = _timing_bar.size.x
	var h: float = _timing_bar.size.y
	_timing_bar.draw_rect(Rect2(w * 0.25, 2, w * 0.50, h - 4), Color(0.20, 0.52, 0.34))
	_timing_bar.draw_rect(Rect2(w * 0.40, 2, w * 0.20, h - 4), Color(1.0, 0.78, 0.24))
	var f: Font = _timing_bar.get_theme_default_font()
	for z in [[0.0, 0.25, "×0.85"], [0.25, 0.15, "×1.2"], [0.40, 0.20, "×1.5"], [0.60, 0.15, "×1.2"], [0.75, 0.25, "×0.85"]]:
		_timing_bar.draw_string(f, Vector2(w * float(z[0]), h * 0.5 + 6.0), str(z[2]), HORIZONTAL_ALIGNMENT_CENTER, w * float(z[1]), 16, Color(0.12, 0.08, 0.02) if str(z[2]) == "×1.5" else Color(1, 1, 1, 0.9))
	var x: float = w * _timing_bar.value / 100.0
	_timing_bar.draw_rect(Rect2(x - 4.0, -5.0, 8.0, h + 10.0), Color(0.05, 0.05, 0.08))
	_timing_bar.draw_rect(Rect2(x - 2.0, -5.0, 4.0, h + 10.0), Color.WHITE)


func _close_timing_ring() -> void:
	_timing_active = false
	_timing_panel.visible = false
	_al("GameSession").ring_slow = false


func _confirm_timing_ring() -> void:
	if not _timing_active:
		return
	var v: float = _timing_bar.value
	_close_timing_ring()
	var q: String = "perfect" if (v >= 40.0 and v <= 60.0) else ("good" if (v >= 25.0 and v <= 75.0) else "miss")
	if _al("GameSession").battle != null and _al("GameSession").battle.input("ult", q):
		_al("GameSession").flush_events()
		_coach_did("divine")
		show_toast("神通時機判定：%s！" % ("完美 ×1.5" if q == "perfect" else ("良好 ×1.2" if q == "good" else "失準 ×0.85")))


func _rebuild_panel() -> void:
	for tid in _tab_buttons.keys():
		var tb: Button = _tab_buttons[tid]
		tb.add_theme_color_override("font_color", COL_GOLD if tid == _active_tab else COL_TEXT)
	var keep_scroll: int = _panel_scroll.scroll_vertical
	# Detach at once: queue_free alone leaves the old rows in the layout until the frame ends.
	for c in _panel_body.get_children():
		_panel_body.remove_child(c)
		c.queue_free()

	match _active_tab:
		"battle": _build_battle_tab()
		"roster": _build_roster_tab()
		"modes": _build_modes_tab()
		"gacha": _build_gacha_tab()
		"archive": _build_archive_tab()
	_restore_scroll.call_deferred(keep_scroll)


func _restore_scroll(v: int) -> void:
	if _panel_scroll == null:
		return
	_panel_scroll.scroll_vertical = v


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
	_build_next_step(st)
	var s1 := _add_section("推關設定")
	var row1 := HBoxContainer.new()
	row1.add_theme_constant_override("separation", 6)
	s1.add_child(row1)
	row1.add_child(_make_btn("自動推關: " + ("開" if bool(st.get("autoPush", true)) else "關"), func():
		st["autoPush"] = not bool(st.get("autoPush", true))
		st.erase("pushRetry") # the player's own choice: no automatic retry overrides it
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
	row1.add_child(_make_btn("推薦陣容", func():
		show_toast("推演中：用你擁有的神明試打下一關…")
		_suggest_team.call_deferred()
	))
	if _al("GameSession").active_challenge.is_empty() and int(st.get("stage", 1)) <= int(st.get("cleared", 0)):
		var nxt_stg: int = int(st.get("cleared", 0)) + 1
		s1.add_child(_make_btn("⚔ 重新挑戰第 %d 關" % nxt_stg, func():
			show_toast(str(_al("GameSession").challenge_next_stage()["msg"]))
		))

	# Focus tactic
	var s2 := _add_section("優先攻擊誰／站位陣法")
	var f_row := HFlowContainer.new()
	f_row.add_theme_constant_override("h_separation", 4)
	f_row.add_theme_constant_override("v_separation", 4)
	s2.add_child(f_row)
	var cur_focus: String = str(st.get("tactic", {}).get("focus", "front"))
	for pair in [["front", "前排"], ["back", "後排"], ["weak", "殘血"], ["threat", "威脅"]]:
		var fid: String = str(pair[0])
		var b := _make_btn(("✓ " if fid == cur_focus else "") + str(pair[1]), func():
			st["tactic"]["focus"] = fid
			if _al("GameSession").battle != null:
				_al("GameSession").battle.input("focus", fid)
			_al("GameSession").state_changed.emit()
		)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		f_row.add_child(b)

	var form_row := HFlowContainer.new()
	form_row.add_theme_constant_override("h_separation", 4)
	form_row.add_theme_constant_override("v_separation", 4)
	s2.add_child(form_row)
	var cur_form: String = str(st.get("formation", "free"))
	var max_clr: int = int(st.get("maxCleared", 0))
	for fm in _al("GameData").formations_data.get("formations", []):
		var fmid: String = str(fm["id"])
		var unlocked: bool = max_clr >= int(fm.get("unlock", 0))
		var label: String = ("✓" if fmid == cur_form else "") + str(fm["name"])
		if not unlocked:
			label += "（%d 關）" % int(fm.get("unlock", 0)) # say when it opens, not just grey it out
		var b := _make_btn(label, func():
			show_toast(str(_al("GameSession").set_formation(fmid)["msg"]))
		)
		b.disabled = not unlocked
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		form_row.add_child(b)

	# Monster intel for the actual monsters appearing in this stage's waves
	var cur_stg: int = int(st.get("stage", 1))
	var s3 := _add_section("這關的妖物怎麼打")
	var seen_eids: Dictionary = {}
	var stage_eids: Array = []
	for w_i in range(3):
		for eid in _al("GameData").wave_of(cur_stg, w_i):
			var sid: String = str(eid)
			if not seen_eids.has(sid):
				seen_eids[sid] = true
				stage_eids.append(sid)
	if stage_eids.is_empty():
		var ch_fb: Dictionary = _al("GameData").chapter_of(cur_stg)
		stage_eids = ch_fb.get("enemies", [])
	for eid in stage_eids:
		var edef: Dictionary = _al("GameData").enemy_by_id.get(str(eid), {})
		var tr: Dictionary = _al("GameData").trait_of(str(eid))
		var mv: Dictionary = _al("GameData").enemy_move_of(str(eid))
		var parts: Array = []
		if not tr.is_empty():
			parts.append("【%s】%s" % [str(tr["name"]), str(tr["counter"])])
		if not mv.is_empty():
			parts.append("招式「%s」：%s" % [str(mv["name"]), str(mv["counter"])])
		if not parts.is_empty():
			var l := Label.new()
			l.text = "• %s — %s" % [str(edef.get("name", eid)), " ".join(parts)]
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


## What to aim for and the single most useful thing to do right now, with a button that does it.
func _build_next_step(st: Dictionary) -> void:
	var gd: Node = _al("GameData")
	var gs: Node = _al("GameSession")
	var stg: int = int(st.get("stage", 1))
	var boss_stg: int = int(ceil(float(stg) / 10.0)) * 10
	var box := _add_section("目標：第 %d 關%s「%s」" % [boss_stg, _boss_word(boss_stg), str(gd.enemy_by_id.get(gd.boss_of(boss_stg), {}).get("name", ""))])
	var bar := ProgressBar.new()
	bar.max_value = 10.0
	bar.value = float((stg - 1) % 10)
	bar.show_percentage = false
	bar.custom_minimum_size = Vector2(0, 12)
	var fill := StyleBoxFlat.new()
	fill.bg_color = Color(0.90, 0.66, 0.24)
	fill.set_corner_radius_all(5)
	var bg := StyleBoxFlat.new()
	bg.bg_color = Color(0.03, 0.04, 0.07, 0.9)
	bg.set_corner_radius_all(5)
	bar.add_theme_stylebox_override("fill", fill)
	bar.add_theme_stylebox_override("background", bg)
	box.add_child(bar)
	var step: Dictionary = _next_step(st, gs, gd)
	var l := Label.new()
	l.text = "下一步　" + str(step["text"])
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.add_theme_font_size_override("font_size", 15)
	box.add_child(l)
	if step.has("btn"):
		var b := _make_btn(str(step["btn"]), func():
			(step["fn"] as Callable).call()
			_coach_did("grow")
		)
		_mark_primary(b)
		b.add_theme_font_size_override("font_size", 16)
		box.add_child(b)


func _next_step(st: Dictionary, gs: Node, gd: Node) -> Dictionary:
	var team: Array = st["team"]
	var bench: Array = (st["heroes"] as Dictionary).keys().filter(func(h): return not team.has(h))
	if team.has(null) and not bench.is_empty():
		bench.sort_custom(func(a, b): return Formulas.hero_stats(st, a)["atk"] > Formulas.hero_stats(st, b)["atk"])
		var hid: String = str(bench[0])
		return {"text": "隊伍有空位，%s 還在休息。人越多打越快。" % str(gd.hero_by_id[hid]["name"]), "btn": "派 %s 上場" % str(gd.hero_by_id[hid]["name"]),
			"fn": func(): show_toast(str(gs.toggle_team_member(hid)["msg"]))}
	var ls: Dictionary = gs.loss_streak
	var lost_stg: int = int(ls["stage"])
	if int(ls["count"]) >= 1 and lost_stg == int(st.get("cleared", 0)) + 1 and gs.advised_stage != lost_stg:
		var cause: String = "時間到還沒打完" if bool(ls["timeout"]) else "隊伍先倒下"
		return {"text": "第 %d 關輸了 %d 次（%s，打到第 %d 波）。先用你現有的神明試打幾種陣容，看換人能不能過。" % [lost_stg, int(ls["count"]), cause, int(ls["wave"])],
			"btn": "試打推薦陣容", "fn": func(): _suggest_team()}
	if int(st.get("ticket", 0)) >= 10:
		return {"text": "天命符有 %d 張，夠抽十連，保證拿到稀有神明。" % int(st["ticket"]), "btn": "去祈願十連抽", "fn": func():
			_active_tab = "gacha"
			_panel_dirty = true}
	var cheapest: float = INF
	for hid in team:
		if hid != null and int(st["heroes"][hid]["level"]) < Formulas.rank_level_cap(int(st["heroes"][hid]["rank"])):
			cheapest = minf(cheapest, float(Formulas.level_cost(int(st["heroes"][hid]["level"]))))
	if float(st.get("gold", 0.0)) >= cheapest:
		return {"text": "靈石夠升級了。升級直接加攻擊和生命。", "btn": "一鍵升級全隊", "fn": func(): show_toast(str(gs.bulk_upgrade_team()["msg"]))}
	if gs.active_challenge.is_empty() and stg_blocked(st):
		var nxt: int = int(st.get("cleared", 0)) + 1
		return {"text": "上次卡在第 %d 關，現在邊打邊存資源。準備好就再挑戰。" % nxt, "btn": "再挑戰第 %d 關" % nxt, "fn": func(): show_toast(str(gs.challenge_next_stage()["msg"]))}
	return {"text": "自動推關中。靈石存夠就能升級，每 5 關首通送 1 張天命符。"}


static func stg_blocked(st: Dictionary) -> bool:
	return int(st.get("stage", 1)) <= int(st.get("cleared", 0))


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
		var lv: int = int(h["level"])
		var cap: int = Formulas.rank_level_cap(int(h["rank"]))
		var card := _add_section("%s　%s　Lv.%d / %d%s" % [
			str(def.get("name", hid)), str(def.get("rarity", "R")), lv, cap, "　上陣中" if fielded else "",
		])
		(card.get_child(0) as Label).add_theme_color_override("font_color", _rarity_color(str(def.get("rarity", "R"))))
		var body := HBoxContainer.new()
		body.add_theme_constant_override("separation", 10)
		card.add_child(body)
		body.add_child(_portrait_box(hid, str(def.get("rarity", "R")), Vector2(64, 78)))
		var stance_i: int = int(h.get("stance", 0))
		var meta: Dictionary = _al("GameData").hero_build_of(hid)
		var st_label: String = "正宗本源"
		if stance_i > 0 and meta.has("stances"):
			st_label = str(meta["stances"][stance_i - 1].get("name", "心法"))
		var hst: Dictionary = Formulas.hero_stats(st, hid)
		var ask: Dictionary = _al("GameData").skill_by_id.get(str(def.get("active", "")), {})
		var info := Label.new()
		var role: String = str(def.get("role", ""))
		info.text = "%s・%s（%s）\n攻 %s　血 %s　%d★　碎片 %d\n「%s」%s\n心法 %s%s" % [
			_al("GameData").faction_name(str(def.get("faction", ""))), _al("GameData").role_name(role),
			{"guard": "站前排擋傷害", "striker": "主要輸出", "support": "補血加強隊友", "controller": "眩暈沉默打斷"}.get(role, ""),
			_fmt_num(float(hst["atk"])), _fmt_num(float(hst["hp"])), int(h["star"]), int(h["shards"]),
			str(ask.get("name", "")), VfxStyles.tags_of(ask.get("effects", [])), st_label,
			"・二覺" if (stance_i > 0 and int(h["star"]) >= 3) else ("・一覺" if (stance_i > 0 and int(h["star"]) >= 1) else ""),
		]
		info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		info.add_theme_font_size_override("font_size", 14)
		info.add_theme_color_override("font_color", COL_MUTED)
		body.add_child(info)

		# Only the buttons that mean something for this god right now (playtest: seven equal buttons per god
		# from the first minute, locked ones unexplained). A locked step says what it waits for.
		var btns := HFlowContainer.new()
		btns.add_theme_constant_override("h_separation", 4)
		btns.add_theme_constant_override("v_separation", 4)
		card.add_child(btns)
		var cost: int = Formulas.level_cost(lv)
		var shown: Array = []
		shown.append(_make_btn("下陣" if fielded else "上陣", func(): show_toast(str(_al("GameSession").toggle_team_member(hid)["msg"]))))
		if lv < cap:
			var b_lv := _make_btn("升級（%s）" % _fmt_num(float(cost)), func(): show_toast(str(_al("GameSession").level_up_hero(hid, 1)["msg"])))
			b_lv.tooltip_text = "升 1 級要 %s 靈石，攻擊和生命都會增加" % _fmt_num(float(cost))
			if float(st["gold"]) >= float(cost):
				_mark_primary(b_lv)
			else:
				b_lv.disabled = true
			shown.append(b_lv)
			if float(st["gold"]) >= float(cost) * 3.0:
				shown.append(_make_btn("+10級", func(): show_toast(str(_al("GameSession").level_up_hero(hid, 10)["msg"]))))
		elif int(h["rank"]) < int(_al("GameData").balance.get("maxRank", 9)):
			var dew_need: int = Formulas.rank_cost_dew(int(h["rank"]))
			var b_rank := _make_btn("突破上限（仙露 %d）" % dew_need, func(): show_toast(str(_al("GameSession").rank_up_hero(hid)["msg"])))
			b_rank.tooltip_text = "用仙露把等級上限提高 20"
			if float(st["dew"]) >= float(dew_need):
				_mark_primary(b_rank)
			else:
				b_rank.disabled = true
			shown.append(b_rank)
		var stars: Array = _al("GameData").balance.get("starShards", [])
		if int(h["star"]) < stars.size():
			var need_sh: int = int(stars[int(h["star"])])
			var b_star := _make_btn("升星（碎片 %d/%d）" % [int(h["shards"]), need_sh], func(): show_toast(str(_al("GameSession").star_up_hero(hid)["msg"])))
			b_star.tooltip_text = "祈願抽到重複的神明會變成碎片，碎片夠了就能升星"
			if int(h["shards"]) >= need_sh:
				_mark_primary(b_star)
			else:
				b_star.disabled = true
			shown.append(b_star)
		var tn: int = int(h.get("temper", 0))
		var t_cost: int = Formulas.temper_cost(tn)
		if lv >= 20 or tn > 0:
			var b_temper := _make_btn("淬體 %d 重（仙露 %d）" % [tn + 1, t_cost], func(): show_toast(str(_al("GameSession").temper_hero(hid)["msg"])))
			b_temper.tooltip_text = "用仙露淬鍊肉身：每重攻擊、防禦、生命 +2%%（目前 +%d%%）。卡關時仙露的好去處。" % int(round(Formulas.temper_pct(tn) * 100.0))
			b_temper.disabled = float(st["dew"]) < float(t_cost)
			shown.append(b_temper)
		var b_stance := _make_btn("換心法", func():
			var nxt: int = (int(h.get("stance", 0)) + 1) % 3
			show_toast(str(_al("GameSession").set_hero_stance(hid, nxt)["msg"]))
		)
		b_stance.tooltip_text = "切換流派，改變這位神明的打法（共三種，隨時可換）"
		shown.append(b_stance)
		if lv > 1:
			var b_reset := _make_btn("歸元", func(): show_toast(str(_al("GameSession").reset_hero(hid)["msg"])))
			b_reset.tooltip_text = "等級歸 1，投入的靈石和仙露全額退還"
			shown.append(b_reset)
		for b in shown:
			btns.add_child(b)


func _build_modes_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	var busy: bool = not _al("GameSession").active_challenge.is_empty()
	if busy:
		var active_s := _add_section("進行中：%s" % str(_al("GameSession").active_challenge["label"]))
		active_s.add_child(_make_btn("放棄目前挑戰並返回主線", func(): _al("GameSession").abandon_challenge()))

	var last: Dictionary = _al("GameSession").last_challenge_result
	if not busy and not last.is_empty():
		var s_last := _add_section("上次挑戰：%s　%s" % [str(last.get("title", "挑戰")), "勝利" if bool(last.get("won", false)) else "未成功"])
		_add_note(s_last, str(last.get("summary", "")))
		s_last.add_child(_make_btn("知道了", func():
			_al("GameSession").last_challenge_result = {}
			_panel_dirty = true))

	var s_tower := _add_section("試煉之塔（最高第 %d 層）" % int(st["tower"].get("best", 0)))
	_add_note(s_tower, "一層比一層難。每層給仙露，每 5 層加送 1 張天命符。")
	# Who waits on the next floor, and their one counter line, before the fight starts
	var rk_t: Dictionary = Ranked.setup_for("tower", st, 0, _al("GameData"))
	var gd_t: Node = _al("GameData")
	var t_ids: Array = [gd_t.boss_of(int(rk_t["stage"]))] if bool(rk_t["setup"].get("is_boss", false)) else gd_t.wave_of(int(rk_t["stage"]), 0)
	if not t_ids.is_empty():
		var cnt: Dictionary = {}
		for eid in t_ids:
			cnt[str(eid)] = int(cnt.get(str(eid), 0)) + 1
		var parts: Array = []
		for eid in cnt.keys():
			parts.append(str(gd_t.enemy_by_id.get(eid, {}).get("name", eid)) + ("×%d" % int(cnt[eid]) if int(cnt[eid]) > 1 else ""))
		var tip: String = str(gd_t.enemy_moves_data.get("moves", {}).get(str(cnt.keys()[0]), {}).get("counter", ""))
		_add_note(s_tower, "下一層：%s（一波，%d 秒）%s" % ["、".join(parts), int(rk_t["setup"].get("time_limit", 45)), ("\n%s：%s" % [str(gd_t.enemy_by_id.get(str(cnt.keys()[0]), {}).get("name", "")), tip]) if not tip.is_empty() else ""])
	var b_tower := _make_btn("挑戰第 %d 層" % (int(st["tower"].get("best", 0)) + 1), func():
		show_toast(str(_al("GameSession").start_tower_challenge()["msg"]))
	)
	b_tower.disabled = busy
	s_tower.add_child(b_tower)

	_build_weekly_section(busy)
	_build_horde_section(busy)
	_build_puzzle_section(busy)

	var s_dung := _add_section("四大資源副本（各 80 層）")
	_add_note(s_dung, "缺什麼就打什麼，一層一層往上。打到 80 層之前不限次數。")
	for d in _al("GameData").balance.get("dungeons", []):
		var did: String = str(d["id"])
		var clr: int = int(st["dungeon"]["cleared"].get(did, 0))
		var used: int = int(st["dungeon"]["used"].get(did, 0))
		var b_dung := _make_btn("%s（%s）— 已通 %d 層｜今日已用 %d/3" % [str(d["name"]), str(d["sub"]), clr, used], func():
			show_toast(str(_al("GameSession").start_dungeon_challenge(did)["msg"]))
		)
		b_dung.disabled = busy
		s_dung.add_child(b_dung)

	var wb: Dictionary = st["worldBoss"]
	var s_wb := _add_section("世界王（今日最高 %s｜剩餘 %d 次）" % [_fmt_num(float(wb.get("best", 0))), maxi(0, 3 + int(wb.get("carry", 0)) - int(wb.get("used", 0)))])
	_add_note(s_wb, "通關第 8 關開放。打不死的王，比的是 60 秒內的總傷害，傷害越高仙露越多。")
	var b_wb := _make_btn("進入世界王 60s 輸出競速", func():
		show_toast(str(_al("GameSession").start_world_boss_challenge()["msg"]))
	)
	b_wb.disabled = busy
	s_wb.add_child(b_wb)

	var ar: Dictionary = st["arena"]
	var s_ar := _add_section("競技場（積分 %d｜勝 %d / 負 %d）" % [int(ar.get("rating", 1000)), int(ar.get("wins", 0)), int(ar.get("losses", 0))])
	_add_note(s_ar, "對上另一支神明隊伍。贏了加 18 分和 12 仙露，輸了扣 10 分。")
	var b_ar := _make_btn("開始競技場對決", func():
		show_toast(str(_al("GameSession").start_arena_challenge()["msg"]))
	)
	b_ar.disabled = busy
	s_ar.add_child(b_ar)


## 周天試煉: this week's rule, best score, tier rewards.
func _build_weekly_section(busy: bool) -> void:
	var gs: Node = _al("GameSession")
	var gd: Node = _al("GameData")
	var c: Dictionary = Weekly.cfg(gd)
	var w: Dictionary = gs.state["weekly"]
	var rule: Dictionary = Weekly.rule_of(int(w.get("week", 0)))
	var sec := _add_section("周天試煉・%s（本週最佳 %d 分）" % [str(rule["name"]), int(w.get("best", 0))])
	if int(gs.state["maxCleared"]) < int(c.get("minStage", 60)):
		_add_note(sec, "通關第 %d 關後開放。每週一換規則，五波，可無限重打，依分數領獎勵。" % int(c.get("minStage", 60)))
		return
	_add_note(sec, "本週規則：%s\n%s" % [str(rule["desc"]), str(rule["tip"])])
	var tiers: Array = c.get("tiers", [])
	var parts: Array = []
	for i in range(tiers.size()):
		var mark: String = "✓" if (w.get("claimed", []) as Array).has(i) else ("●" if int(w.get("best", 0)) >= int(tiers[i]["score"]) else "○")
		parts.append("%s%d" % [mark, int(tiers[i]["score"])])
	_add_note(sec, "分數階段：" + "　".join(parts) + "（每階每週領一次）")
	var b_go := _make_btn("挑戰周天試煉（不限次數）", func():
		show_toast(str(gs.start_weekly()["msg"]))
	)
	b_go.disabled = busy
	sec.add_child(b_go)
	var ready: int = Weekly.ready_tiers(gs.state, gd).size()
	if ready > 0:
		var b_claim := _make_btn("領取 %d 階獎勵" % ready, func():
			show_toast(str(gs.claim_weekly_rewards()["msg"]))
		)
		_mark_primary(b_claim)
		sec.add_child(b_claim)


## 魔潮無盡: start a run, pick a perk after each segment, then push deeper or cash out.
func _build_horde_section(busy: bool) -> void:
	var gs: Node = _al("GameSession")
	var gd: Node = _al("GameData")
	var hs: Dictionary = gs.state["horde"]
	var left: int = maxi(0, Horde.DAILY - int(hs.get("used", 0)))
	var sec := _add_section("魔潮無盡（最佳 %d 波｜今日剩 %d 次）" % [int(hs.get("bestWaves", 0)), left])
	if int(gs.state["maxCleared"]) < Horde.UNLOCK:
		_add_note(sec, "通關第 %d 關後開放。" % Horde.UNLOCK)
		return
	var run: Dictionary = gs.horde_run()
	if run.is_empty():
		_add_note(sec, "用目前隊伍連戰，每節 3 波、越深越強。每過一節選一個印記，再決定見好就收（全拿）或繼續深入（輸了只帶回六成）。受傷和陣亡會一路帶著走。")
		var b_start := _make_btn("開啟魔潮（用掉今日 1 次）", func():
			show_toast(str(gs.start_horde()["msg"]))
		)
		b_start.disabled = busy or left <= 0
		sec.add_child(b_start)
		return

	var hp_parts: Array = []
	for h in run["team"]:
		if h == null:
			continue
		var v: float = float(run["hp"].get(str(h), 0.0))
		hp_parts.append("%s %s" % [str(gd.hero_by_id.get(str(h), {}).get("name", h)), "倒下" if v <= 0.0 else "%d%%" % int(round(v * 100.0))])
	_add_note(sec, "已突破 %d 波｜下一節：第 %d 節\n隊伍：%s" % [int(run["wavesCleared"]), int(run["segment"]), "、".join(hp_parts)])
	if not (run["perks"] as Array).is_empty():
		_add_note(sec, "印記：" + "、".join((run["perks"] as Array).map(func(p): return str(Horde.perk(str(p)).get("name", p)))))
	if busy:
		return
	var pending: Array = run["pending"]
	if not pending.is_empty():
		var t := Label.new()
		t.text = "選一個戰術印記（本次戰役一直有效）"
		t.add_theme_color_override("font_color", COL_TEXT)
		sec.add_child(t)
		for pid in pending:
			var p: Dictionary = Horde.perk(str(pid))
			var tag: String = {"common": "普通", "rare": "稀有", "epic": "史詩"}.get(str(p.get("rarity", "")), "")
			var b_p := _make_btn("%s〔%s〕\n%s" % [str(p["name"]), tag, str(p["desc"])], func():
				show_toast(str(gs.pick_horde_perk(str(pid))["msg"]))
			)
			b_p.alignment = HORIZONTAL_ALIGNMENT_LEFT
			sec.add_child(b_p)
		return
	var cur: Dictionary = Horde.reward_for(gs.state, int(run["wavesCleared"]), int(run["stageEq"]), false)
	var b_go := _make_btn("深入第 %d 節" % int(run["segment"]), func():
		show_toast(str(gs.start_horde_segment()["msg"]))
	)
	_mark_primary(b_go)
	sec.add_child(b_go)
	var b_out := _make_btn("見好就收：靈石 %s、仙露 %d%s" % [_fmt_num(float(cur["gold"])), int(cur["dew"]), ("、天命符 %d" % int(cur["ticket"])) if int(cur["ticket"]) > 0 else ""], func():
		show_toast(str(gs.cash_out_horde()["msg"]))
	)
	sec.add_child(b_out)


## 神算殘局: a list of puzzles; the open one shows its plan board (gods, stances, formation, focus).
func _build_puzzle_section(busy: bool) -> void:
	var gs: Node = _al("GameSession")
	var gd: Node = _al("GameData")
	var done: int = 0
	for pz in Puzzles.LIST:
		if gs.puzzle_cleared(str(pz["id"])):
			done += 1
	var sec := _add_section("神算殘局（已破 %d / %d）" % [done, Puzzles.LIST.size()])
	if not gs.puzzles_unlocked():
		_add_note(sec, "通關第 %d 關後開放。" % Puzzles.UNLOCK)
		return
	_add_note(sec, "公平對決：每位神明都是 Lv50・2★，怪物和隨機數固定，同樣的佈陣結果一定相同。贏靠想法，不靠練度。首破送天命符。")
	for pz in Puzzles.LIST:
		var pid: String = str(pz["id"])
		var open: bool = _puzzle_open == pid
		var head := _make_btn("%s %s〔%s〕%s" % ["✓" if gs.puzzle_cleared(pid) else "○", str(pz["name"]), str(pz["tag"]), "  ▲" if open else "  ▼"], func():
			_puzzle_open = "" if _puzzle_open == pid else pid
			_panel_dirty = true
		)
		head.alignment = HORIZONTAL_ALIGNMENT_LEFT
		sec.add_child(head)
		if open:
			_build_puzzle_board(sec, pz, busy)


func _build_puzzle_board(sec: VBoxContainer, pz: Dictionary, busy: bool) -> void:
	var gs: Node = _al("GameSession")
	var gd: Node = _al("GameData")
	var pid: String = str(pz["id"])
	var plan: Dictionary = gs.puzzle_plan(pid)
	var team: Array = plan["team"]
	var stances: Dictionary = plan["stances"]
	_add_note(sec, str(pz["desc"]))
	var save := func(): gs.set_puzzle_plan(pid, plan)

	var t_lbl := Label.new()
	t_lbl.text = "出戰神明（%d / %d）" % [team.size(), int(pz["max"])]
	t_lbl.add_theme_color_override("font_color", COL_TEXT)
	sec.add_child(t_lbl)
	for hid in pz["pool"]:
		var h_id: String = str(hid)
		var def: Dictionary = gd.hero_by_id.get(h_id, {})
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 4)
		sec.add_child(row)
		var on: bool = team.has(h_id)
		var b_pick := _make_btn("%s %s（%s）" % ["✓" if on else "　", str(def.get("name", h_id)), str(def.get("rarity", ""))], func():
			if team.has(h_id):
				team.erase(h_id)
			elif team.size() < int(pz["max"]):
				team.append(h_id)
			else:
				show_toast("最多 %d 位，先取消一位" % int(pz["max"]))
				return
			save.call()
		)
		b_pick.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b_pick.alignment = HORIZONTAL_ALIGNMENT_LEFT
		if on:
			b_pick.add_theme_color_override("font_color", _rarity_color(str(def.get("rarity", "R"))))
		row.add_child(b_pick)
		var meta: Dictionary = gd.hero_build_of(h_id)
		var si: int = int(stances.get(h_id, 0))
		var st_name: String = "基本"
		if si > 0 and meta.has("stances"):
			st_name = str(meta["stances"][si - 1].get("name", "心法%d" % si))
		var b_st := _make_btn("心法：" + st_name, func():
			stances[h_id] = (int(stances.get(h_id, 0)) + 1) % 3
			save.call()
		)
		b_st.custom_minimum_size = Vector2(150, 0)
		row.add_child(b_st)

	var f_row := HBoxContainer.new()
	f_row.add_theme_constant_override("separation", 4)
	sec.add_child(f_row)
	for pair in [["front", "前排"], ["back", "後排"], ["weak", "殘血"], ["threat", "威脅"]]:
		var fid: String = str(pair[0])
		var b := _make_btn(("✓ " if fid == str(plan["focus"]) else "") + "集火" + str(pair[1]), func():
			plan["focus"] = fid
			save.call()
		)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		f_row.add_child(b)
	var m_row := HBoxContainer.new()
	m_row.add_theme_constant_override("separation", 4)
	sec.add_child(m_row)
	for fm in gd.formations_data.get("formations", []):
		var fmid: String = str(fm["id"])
		var b2 := _make_btn(("✓ " if fmid == str(plan["formation"]) else "") + str(fm["name"]), func():
			plan["formation"] = fmid
			save.call()
		)
		b2.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		m_row.add_child(b2)

	var b_go := _make_btn("開始破陣", func():
		show_toast(str(gs.start_puzzle(pid)["msg"]))
	)
	b_go.disabled = busy or team.is_empty()
	_mark_primary(b_go)
	sec.add_child(b_go)
	var fails: int = int(gs.state["puzzles"].get("fails", {}).get(pid, 0))
	if fails >= 2:
		_add_note(sec, "錦囊：" + str(pz["hint"]))


func _build_gacha_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	var gs: Dictionary = st["gacha"]
	var s1 := _add_section("祈願抽神明　天命符 %d 張" % int(st["ticket"]))
	_add_note(s1, "SSR 最強，其次 SR、R。再抽 %d 次以內必出 SSR。抽到重複的會變碎片，拿來升星。\n天命符來源：每 5 關首通、試煉之塔每 5 層、天命符副本、周天試煉、魔潮無盡、神算殘局、靈石坊。" % maxi(1, 60 - int(gs.get("sinceSSR", 0))))
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	s1.add_child(row)
	row.add_child(_make_btn("祈願 1 次（1 符）", func():
		var r: Dictionary = _al("GameSession").summon(1)
		if bool(r["ok"]):
			_last_gacha_results = r["results"]
			_announce_rare_pulls(r["results"])
			if not (r.get("placed", []) as Array).is_empty():
				show_toast("%s 已補進隊伍空位，馬上就會上場" % "、".join(r["placed"]))
			_gacha_reveal = true
			_al("AudioManager").play_sfx("gacha")
			_panel_dirty = true
		else:
			show_toast(str(r["msg"]))
	))
	row.add_child(_make_btn("十連祈願（10 符・必出 SR+）", func():
		var r: Dictionary = _al("GameSession").summon(10)
		if bool(r["ok"]):
			_last_gacha_results = r["results"]
			_announce_rare_pulls(r["results"])
			if not (r.get("placed", []) as Array).is_empty():
				show_toast("%s 已補進隊伍空位，馬上就會上場" % "、".join(r["placed"]))
			_gacha_reveal = true
			_al("AudioManager").play_sfx("gacha")
			_panel_dirty = true
		else:
			show_toast(str(r["msg"]))
	))

	if not _last_gacha_results.is_empty():
		var s2 := _add_section("本次祈願結果")
		var grid := GridContainer.new()
		grid.columns = 5
		grid.add_theme_constant_override("h_separation", 6)
		grid.add_theme_constant_override("v_separation", 8)
		s2.add_child(grid)
		var i: int = 0
		for item in _last_gacha_results:
			var rar: String = str(item["rarity"])
			var cell := VBoxContainer.new()
			cell.add_theme_constant_override("separation", 1)
			grid.add_child(cell)
			cell.add_child(_portrait_box(str(item["id"]), rar, Vector2(68, 80)))
			for ln in [[rar + (" 新！" if bool(item["is_new"]) else ""), _rarity_color(rar)], [str(item["name"]), COL_TEXT], ["加入仙班" if bool(item["is_new"]) else "碎片 +%d" % int(item["shards"]), COL_MUTED]]:
				var l := Label.new()
				l.text = str(ln[0])
				l.custom_minimum_size = Vector2(74, 0)
				l.clip_text = true
				l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				l.add_theme_font_size_override("font_size", 13)
				l.add_theme_color_override("font_color", ln[1])
				cell.add_child(l)
			if _gacha_reveal: # cards turn up one after another
				cell.modulate = Color(1, 1, 1, 0)
				var tw := cell.create_tween()
				tw.tween_interval(0.09 * float(i))
				tw.tween_property(cell, "modulate", Color(3.0, 2.6, 1.8, 1.0) if rar == "SSR" else Color(1.6, 1.6, 1.8, 1.0), 0.08)
				tw.tween_property(cell, "modulate", Color.WHITE, 0.45 if rar == "SSR" else 0.2)
			i += 1
		_gacha_reveal = false
		var step: Dictionary = _next_step(st, _al("GameSession"), _al("GameData"))
		if (st["team"] as Array).has(null) and step.has("btn"):
			var b := _make_btn(str(step["btn"]), step["fn"])
			_mark_primary(b)
			s2.add_child(b)
		elif _last_gacha_results.any(func(x): return bool(x["is_new"])):
			_add_note(s2, "隊伍滿了。想換人就到「仙班」，先下陣一位再派新神明上陣。")
	_build_shop_section()


## 靈石坊: spend surplus 靈石 on 仙露, 天命符 and 法器. Prices follow your idle income, limits reset daily.
func _build_shop_section() -> void:
	var gs: Node = _al("GameSession")
	var sec := _add_section("靈石坊（每日更新）")
	if int(gs.state["maxCleared"]) < gs.SHOP_UNLOCK:
		_add_note(sec, "通關第 %d 關後開放。" % gs.SHOP_UNLOCK)
		return
	_add_note(sec, "多的靈石來這裡換。價格跟著掛機收入走，天命符賣完還能加價再買。")
	for it in gs.shop_items():
		var iid: String = str(it["id"])
		var price: int = gs.shop_next_price(it)
		var left: int = maxi(0, int(it.get("limit", 1)) - gs.shop_bought(iid))
		var what: String = str(it["desc"])
		if it.has("dew"):
			what = "仙露 +%d" % gs.shop_dew(it)
		var label: String
		if price < 0:
			label = "%s　%s\n今日已售完" % [str(it["name"]), what]
		elif left > 0:
			label = "%s　%s\n靈石 %s（今日剩 %d）" % [str(it["name"]), what, _fmt_num(float(price)), left]
		else:
			label = "加購%s　%s\n靈石 %s" % [str(it["name"]), what, _fmt_num(float(price))]
		var b := _make_btn(label, func():
			show_toast(str(gs.buy_shop_item(iid)["msg"]))
		)
		b.alignment = HORIZONTAL_ALIGNMENT_LEFT
		b.disabled = price < 0 or float(gs.state["gold"]) < float(price)
		sec.add_child(b)


const UI_SCALE_CFG: String = "user://display.cfg"
const UI_SCALES: Array = [["標準", 1.0], ["大", 1.15], ["特大", 1.3]]


## Interface size. Phones default to 大: at the desktop size a 6-inch screen shows 14 px text barely 1.5 mm
## tall (playtest). Kept per device, not in the save.
static func saved_ui_scale() -> float:
	var cf := ConfigFile.new()
	if cf.load(UI_SCALE_CFG) == OK:
		return clampf(float(cf.get_value("display", "ui_scale", 1.0)), 1.0, 1.3)
	return 1.15 if OS.has_feature("mobile") else 1.0


func apply_ui_scale(f: float, remember: bool = true) -> void:
	get_window().content_scale_factor = clampf(f, 1.0, 1.3)
	# Only the player's real game remembers it (test runs use throw-away saves and must not change the device)
	if remember and _al("GameSession").save_path == _al("SaveManager").SAVE_PATH:
		var cf := ConfigFile.new()
		cf.load(UI_SCALE_CFG)
		cf.set_value("display", "ui_scale", f)
		cf.save(UI_SCALE_CFG)


func _build_archive_tab() -> void:
	var st: Dictionary = _al("GameSession").state
	var s_ui := _add_section("介面大小（手機建議「大」）")
	var ui_row := HFlowContainer.new()
	ui_row.add_theme_constant_override("h_separation", 4)
	s_ui.add_child(ui_row)
	var cur_ui: float = get_window().content_scale_factor
	for pair in UI_SCALES:
		var f: float = float(pair[1])
		ui_row.add_child(_make_btn(("✓ " if absf(cur_ui - f) < 0.01 else "") + str(pair[0]), func():
			apply_ui_scale(f)
			_panel_dirty = true))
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
	s_daily.add_child(_make_btn("匯入 / 匯出存檔 JSON（v11 相容）", func():
		_save_text.text = _al("GameSession").export_save_json()
		_open_dialog(_save_dialog)
	))

	# Cloud save (only when an API address is configured; offline-first otherwise)
	var cloud: Node = _al("Cloud")
	if cloud.enabled():
		var s_cl := _add_section("雲端存檔")
		_add_note(s_cl, cloud.status_text() + "。上傳會用目前進度建立新版本；另一台裝置先存過時不會覆蓋，會請你選。")
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 6)
		s_cl.add_child(row)
		var b_up := _make_btn("上傳到雲端", func():
			var r: Dictionary = await cloud.push_save()
			show_toast("已上傳（第 %d 版）" % int(r["revision"]) if bool(r.get("ok", false)) else str(r.get("msg", "上傳失敗")))
			_panel_dirty = true
		)
		var b_down := _make_btn("用雲端存檔覆蓋本機", func():
			var p: Dictionary = await cloud.pull_save()
			show_toast(str(cloud.apply_cloud_save(p)["msg"]) if bool(p.get("ok", false)) else str(p.get("msg", "讀取失敗")))
			_panel_dirty = true
		)
		for b in [b_up, b_down]:
			b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			row.add_child(b)

	# Native Engine Diagnostics & Asset Pack Status
	var s_eng := _add_section("原生引擎架構狀態（Godot 4）")
	var pack_sum: Dictionary = _al("AssetPackManager").get_summary()
	var info := Label.new()
	info.text = "資產分發模式：%s\n本地資源包：%d 包 / %d 檔 / %.2f MB\n%s\n本地存檔路徑：%s" % [
		str(pack_sum["deliveryModel"]),
		int(pack_sum["packCount"]),
		int(pack_sum["totalFiles"]),
		float(pack_sum["totalBytes"]) / (1024.0 * 1024.0),
		_al("Cloud").status_text(),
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
