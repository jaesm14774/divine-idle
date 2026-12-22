extends Button
## Battle card of one hero: portrait, skill icon, what the skill does, cooldown wipe and hotkey.
## Built once per line-up and updated in place (rebuilding would swallow clicks).

const Styles := preload("res://scripts/scene/vfx_styles.gd")

const GOLD := Color(0.98, 0.82, 0.42)
const MUTED := Color(0.66, 0.72, 0.82)

var hero_id: String = ""
var hotkey: int = 1
var nudge: bool = false ## set by the coach: "press this one now"

var _portrait: TextureRect
var _icon: TextureRect
var _name: Label
var _skill: Label
var _tags: Label
var _state: Label
var _cd_ratio: float = 0.0
var _cd_text: String = ""
var _hp: float = 1.0
var _spirit: float = 0.0
var _ready_now: bool = false
var _ult_ready: bool = false
var _dead: bool = false
var _skill_id: String = ""
var _flash: float = 0.0
var _time: float = 0.0


static func _gd() -> Node:
	return (Engine.get_main_loop() as SceneTree).root.get_node("GameData")


static func skill_icon(skill_id: String) -> Texture2D:
	var p: String = "res://assets/skills/%s.png" % skill_id
	return load(p) if ResourceLoader.exists(p) else null


func build(hid: String, key: int) -> void:
	hero_id = hid
	hotkey = key
	custom_minimum_size = Vector2(0, 98)
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	clip_contents = true
	focus_mode = Control.FOCUS_NONE
	for s in ["normal", "hover", "pressed", "disabled"]:
		var sb := StyleBoxFlat.new()
		sb.bg_color = Color(0.075, 0.105, 0.165, 0.97) if s != "hover" else Color(0.12, 0.16, 0.25, 0.98)
		sb.set_corner_radius_all(8)
		add_theme_stylebox_override(s, sb)

	_portrait = TextureRect.new()
	_portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	_portrait.texture = Unit3D._load_unit_texture(hid, "ally")
	_portrait.position = Vector2(4, 4)
	_portrait.size = Vector2(58, 74)
	_portrait.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_portrait)
	_icon = TextureRect.new()
	_icon.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_icon.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	_icon.position = Vector2(34, 48)
	_icon.size = Vector2(30, 30)
	_icon.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_icon)

	_name = _mk_label(12, MUTED, 4)
	_skill = _mk_label(16, Color(0.96, 0.97, 1.0), 20)
	_tags = _mk_label(12, Color(0.55, 0.86, 0.95), 43)
	_state = _mk_label(13, GOLD, 60)
	_name.text = str(_gd().hero_by_id.get(hid, {}).get("name", hid))


func _mk_label(font_size: int, col: Color, y: float) -> Label:
	var l := Label.new()
	l.add_theme_font_size_override("font_size", font_size)
	l.add_theme_color_override("font_color", col)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	l.clip_text = true
	l.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	l.position = Vector2(70, y)
	add_child(l)
	return l


func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED and _name != null:
		for l in [_name, _skill, _tags, _state]:
			(l as Label).size.x = maxf(20.0, size.x - 76.0)


func update_from(u: Dictionary) -> void:
	_dead = not bool(u["alive"])
	disabled = _dead
	_hp = clampf(float(u["hp"]) / maxf(1.0, float(u["max_hp"])), 0.0, 1.0)
	_spirit = clampf(float(u["spirit"]) / 100.0, 0.0, 1.0)
	_ult_ready = _spirit >= 1.0 and not (u["ult_skill"] as Dictionary).is_empty()
	var sk: Dictionary = u["ult_skill"] if _ult_ready else u["active_skill"]
	if str(sk.get("id", "")) != _skill_id:
		_skill_id = str(sk.get("id", ""))
		_icon.texture = skill_icon(_skill_id)
		_skill.text = str(sk.get("name", ""))
		_tags.text = Styles.tags_of(sk.get("effects", []))
		tooltip_text = "%s「%s」\n%s\n\n按 %d 或點卡片施放。每次施法累積怒氣，滿了下一招變成奧義。" % [_name.text, _skill.text, str(sk.get("desc", "")), hotkey]
	_skill.add_theme_color_override("font_color", Color(1.0, 0.66, 0.26) if _ult_ready else Color(0.96, 0.97, 1.0))
	var cd: float = float(u["skill_cd"])
	var blocked: bool = float(u["stun"]) > 0.0 or float(u["silence"]) > 0.0
	var was_ready: bool = _ready_now
	_ready_now = not _dead and cd <= 0.0 and not blocked
	if _ready_now and not was_ready:
		_flash = 1.0
	_cd_ratio = clampf(cd / maxf(0.1, float(u["skill_cd_max"])), 0.0, 1.0)
	_cd_text = "%d" % int(ceil(cd)) if cd > 0.0 else ""
	if _dead:
		_state.text = "倒下"
	elif float(u["stun"]) > 0.0:
		_state.text = "眩暈中"
	elif float(u["silence"]) > 0.0:
		_state.text = "沉默中"
	elif _ready_now:
		_state.text = "奧義！按 %d" % hotkey if _ult_ready else "可施放・按 %d" % hotkey
	else:
		_state.text = "冷卻 %.1f 秒" % cd
	_state.add_theme_color_override("font_color", GOLD if _ready_now else MUTED)
	modulate = Color(0.55, 0.55, 0.62) if _dead else Color.WHITE


func _process(delta: float) -> void:
	_time += delta
	_flash = maxf(0.0, _flash - delta * 2.0)
	queue_redraw()


func _draw() -> void:
	# HP and spirit bars
	var w: float = size.x - 8.0
	draw_rect(Rect2(4, size.y - 17, w, 7), Color(0.02, 0.03, 0.05, 0.9))
	draw_rect(Rect2(4, size.y - 17, w * _hp, 7), Color(0.30, 0.86, 0.44).lerp(Color(0.95, 0.30, 0.24), clampf((0.6 - _hp) * 2.2, 0.0, 1.0)))
	draw_rect(Rect2(4, size.y - 8, w, 4), Color(0.02, 0.03, 0.05, 0.9))
	draw_rect(Rect2(4, size.y - 8, w * _spirit, 4), Color(1.0, 0.62, 0.18) if _spirit >= 1.0 else Color(0.72, 0.48, 0.95))
	# Frame: grey while cooling down, gold when ready, pulsing when the coach asks for it
	var pulse: float = 0.5 + 0.5 * sin(_time * 7.0)
	var col := Color(0.30, 0.36, 0.48, 0.8)
	var th: float = 1.0
	if nudge:
		col = Color(1.0, 0.36, 0.22).lerp(Color(1.0, 0.95, 0.6), pulse)
		th = 4.0
	elif _ult_ready and _ready_now:
		col = Color(1.0, 0.55, 0.15).lerp(Color(1.0, 0.9, 0.5), pulse)
		th = 3.0
	elif _ready_now:
		col = GOLD
		th = 2.0
	draw_rect(Rect2(Vector2.ONE * th * 0.5, size - Vector2.ONE * th), col, false, th)
	if _flash > 0.0:
		draw_rect(Rect2(Vector2.ZERO, size), Color(1.0, 0.92, 0.6, _flash * 0.35))


## Cooldown wipe over the portrait; drawn by a child so it sits above the texture.
func add_overlay() -> void:
	var o := Control.new()
	o.mouse_filter = Control.MOUSE_FILTER_IGNORE
	o.position = _portrait.position
	o.size = _portrait.size
	o.draw.connect(func():
		if _cd_ratio > 0.0:
			o.draw_rect(Rect2(0, 0, o.size.x, o.size.y * _cd_ratio), Color(0.02, 0.03, 0.08, 0.72))
			var f: Font = get_theme_default_font()
			o.draw_string_outline(f, Vector2(0, 42), _cd_text, HORIZONTAL_ALIGNMENT_CENTER, o.size.x, 26, 8, Color(0, 0, 0, 0.9))
			o.draw_string(f, Vector2(0, 42), _cd_text, HORIZONTAL_ALIGNMENT_CENTER, o.size.x, 26, Color(1, 1, 1))
		o.draw_circle(Vector2(9, 9), 9.0, Color(0.04, 0.06, 0.10, 0.92))
		o.draw_string(get_theme_default_font(), Vector2(0, 14), str(hotkey), HORIZONTAL_ALIGNMENT_CENTER, 18.0, 13, GOLD)
	)
	add_child(o)
	set_process(true)
	o.set_process(false)
	resized.connect(o.queue_redraw)
	var t := Timer.new()
	t.wait_time = 0.1
	t.autostart = true
	t.timeout.connect(o.queue_redraw)
	add_child(t)
