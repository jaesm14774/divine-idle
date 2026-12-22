extends Control
## Big readable announcements over the battlefield: stage / wave / boss intro, result card,
## ultimate cut-in and the small plate that names each skill as it is cast.

const HeroCard := preload("res://scripts/scene/hero_card.gd")
const GOLD := Color(1.0, 0.84, 0.44)

var speed: float = 1.0
var _center: Control = null
var _cutin: Control = null


func _ready() -> void:
	set_anchors_preset(PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_contents = true


func _lbl(text: String, font_size: int, col: Color, outline: int = 8) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", font_size)
	l.add_theme_color_override("font_color", col)
	l.add_theme_color_override("font_outline_color", Color(0.02, 0.02, 0.05, 0.95))
	l.add_theme_constant_override("outline_size", outline)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l


func _strip(y: float, h: float, col: Color) -> Control:
	var c := Control.new()
	c.mouse_filter = Control.MOUSE_FILTER_IGNORE
	# Anchored, not sized from us: the very first banner is created before the first layout pass
	c.set_anchors_preset(PRESET_TOP_WIDE)
	c.offset_top = y
	c.offset_bottom = y + h
	c.draw.connect(func():
		# Horizontal band that fades out at both ends
		var w: float = c.size.x
		var clear := Color(col.r, col.g, col.b, 0.0)
		c.draw_polygon([Vector2(0, 0), Vector2(w * 0.28, 0), Vector2(w * 0.28, h), Vector2(0, h)], [clear, col, col, clear])
		c.draw_rect(Rect2(w * 0.28, 0, w * 0.44, h), col)
		c.draw_polygon([Vector2(w * 0.72, 0), Vector2(w, 0), Vector2(w, h), Vector2(w * 0.72, h)], [col, clear, clear, col])
	)
	add_child(c)
	return c


## True while a title (stage, wave, boss, result) or a skill cut-in is on screen, so other overlays at the top
## of the battlefield can step aside instead of printing over it.
func is_showing() -> bool:
	return (is_instance_valid(_center) and _center.visible) or (is_instance_valid(_cutin) and _cutin.visible)


func clear_center() -> void:
	if _center != null and is_instance_valid(_center):
		_center.queue_free()
	_center = null


## Drops every plate, cut-in and card of the battle that just left the screen.
func clear_all() -> void:
	for c in get_children():
		c.queue_free()
	_center = null
	_cutin = null


## title + optional lines in the middle of the battlefield
func announce(title: String, lines: Array, col: Color, dur: float, danger: bool = false) -> void:
	clear_center()
	var h: float = 74.0 + 25.0 * float(lines.size())
	var c: Control = _strip(36.0, h, Color(0.20, 0.02, 0.04, 0.86) if danger else Color(0.03, 0.05, 0.10, 0.84))
	_center = c
	var v := VBoxContainer.new()
	v.set_anchors_preset(PRESET_FULL_RECT)
	v.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_theme_constant_override("separation", 0)
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	c.add_child(v)
	var t := _lbl(title, 38, col, 10)
	t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(t)
	for ln in lines:
		var l := _lbl(str(ln), 17, Color(0.93, 0.95, 1.0), 6)
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(l)
	c.pivot_offset = Vector2(size.x * 0.5, h * 0.5)
	c.resized.connect(func():
		c.pivot_offset = c.size * 0.5
		c.queue_redraw()
	)
	c.scale = Vector2(1.25, 0.2)
	c.modulate.a = 0.0
	var tw := c.create_tween()
	tw.tween_property(c, "scale", Vector2.ONE, 0.16).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.parallel().tween_property(c, "modulate:a", 1.0, 0.10)
	tw.tween_interval(dur)
	tw.tween_property(c, "modulate:a", 0.0, 0.22)
	tw.tween_callback(c.queue_free)


## Plate above the caster: icon + skill name + what it does.
func skill_plate(info: Dictionary, pos: Vector2) -> void:
	var enemy: bool = str(info["side"]) == "enemy"
	var col: Color = (info["color"] as Color)
	var p := PanelContainer.new()
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.24, 0.03, 0.05, 0.93) if enemy else Color(0.04, 0.06, 0.12, 0.93)
	sb.border_color = Color(1.0, 0.34, 0.26) if enemy else col.lerp(Color.WHITE, 0.35)
	sb.set_border_width_all(2)
	sb.set_corner_radius_all(8)
	sb.content_margin_left = 6
	sb.content_margin_right = 10
	sb.content_margin_top = 3
	sb.content_margin_bottom = 3
	p.add_theme_stylebox_override("panel", sb)
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 7)
	p.add_child(h)
	var tex: Texture2D = HeroCard.skill_icon(str(info["skill_id"]))
	if tex != null:
		var ic := TextureRect.new()
		ic.texture = tex
		ic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		ic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		ic.custom_minimum_size = Vector2(36, 36)
		h.add_child(ic)
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", -3)
	h.add_child(v)
	v.add_child(_lbl(str(info["name"]), 19, Color(1.0, 0.80, 0.74) if enemy else Color(1.0, 0.95, 0.80), 5))
	if not str(info["tags"]).is_empty():
		v.add_child(_lbl(str(info["tags"]), 12, Color(0.80, 0.88, 0.96), 3))
	add_child(p)
	p.reset_size()
	var target := Vector2(clampf(pos.x - p.size.x * 0.5, 6.0, maxf(6.0, size.x - p.size.x - 6.0)), clampf(pos.y - p.size.y, 60.0, maxf(60.0, size.y - 240.0)))
	# Two heroes often cast together: stack the plates instead of covering one another
	for other in get_tree().get_nodes_in_group("skill_plate"):
		if other != p and (other as Control).get_rect().intersects(Rect2(target, p.size)):
			target.y = maxf(6.0, (other as Control).position.y - p.size.y - 3.0)
	p.add_to_group("skill_plate")
	p.position = target
	p.pivot_offset = p.size * 0.5
	p.scale = Vector2(0.5, 0.5)
	var tw := p.create_tween()
	tw.tween_property(p, "scale", Vector2.ONE, 0.14).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
	tw.tween_interval(0.95 / minf(2.0, speed))
	tw.tween_property(p, "modulate:a", 0.0, 0.2)
	tw.tween_callback(p.queue_free)


## Ultimate: a slanted band slides across with the hero's portrait and the skill name.
func cutin(info: Dictionary) -> void:
	if _cutin != null and is_instance_valid(_cutin):
		_cutin.queue_free()
	var enemy: bool = str(info["side"]) == "enemy"
	var col: Color = info["color"]
	var h: float = 142.0
	var c := Control.new()
	_cutin = c
	c.mouse_filter = Control.MOUSE_FILTER_IGNORE
	c.size = Vector2(size.x, h)
	c.position = Vector2(0.0, 4.0) # above the heads: the blow itself must stay visible
	c.draw.connect(func():
		var w: float = c.size.x
		var dark := Color(col.r * 0.22, col.g * 0.22, col.b * 0.30, 0.94)
		c.draw_colored_polygon([Vector2(-20, 26), Vector2(w + 20, 0), Vector2(w + 20, h - 26), Vector2(-20, h)], dark)
		for i in range(14):
			var y: float = 18.0 + float(i) * (h - 36.0) / 14.0 + 6.0 * sin(float(i) * 7.3)
			var x0: float = fposmod(float(i) * 173.0, w)
			c.draw_line(Vector2(x0, y), Vector2(x0 + 160.0 + 60.0 * sin(float(i)), y - 2.0), Color(col.r, col.g, col.b, 0.34), 3.0)
		c.draw_line(Vector2(-20, 26), Vector2(w + 20, 0), col.lerp(Color.WHITE, 0.4), 4.0, true)
		c.draw_line(Vector2(-20, h), Vector2(w + 20, h - 26), col.lerp(Color.WHITE, 0.4), 4.0, true)
	)
	add_child(c)
	var art: Control = null
	if not str(info["unit_id"]).is_empty():
		var clip := Control.new()
		clip.clip_contents = true
		clip.mouse_filter = Control.MOUSE_FILTER_IGNORE
		clip.position = Vector2(0, 8)
		clip.size = Vector2(size.x, h - 16.0)
		c.add_child(clip)
		var tr := TextureRect.new()
		tr.texture = Unit3D._load_unit_texture(str(info["unit_id"]), "enemy" if enemy else "ally")
		tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
		tr.size = Vector2(320, 340)
		tr.position = Vector2(size.x - 380.0 if enemy else 10.0, -42.0)
		clip.add_child(tr)
		art = tr
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", -4)
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	c.add_child(v)
	v.add_child(_lbl(("敵方大招・" if enemy else ("" if bool(info.get("divine", false)) else "奧義・")) + str(info["unit"]), 18, Color(1.0, 0.72, 0.62) if enemy else Color(0.92, 0.95, 1.0), 6))
	v.add_child(_lbl(str(info["name"]), 44, col.lerp(Color.WHITE, 0.62), 12))
	v.add_child(_lbl(str(info["tags"]), 17, GOLD, 6))
	v.reset_size()
	var text_x: float = size.x * 0.06 if enemy else (size.x * 0.40 if art != null else (size.x - v.size.x) * 0.5)
	v.position = Vector2(clampf(text_x, 10.0, maxf(10.0, size.x - v.size.x - 14.0)), 16.0)
	var from_x: float = size.x * (0.5 if enemy else -0.5)
	c.position.x = from_x
	c.modulate.a = 0.0
	var k: float = 1.0 / clampf(speed, 1.0, 2.2)
	var tw := c.create_tween()
	tw.tween_property(c, "position:x", 0.0, 0.16 * k).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.parallel().tween_property(c, "modulate:a", 1.0, 0.10 * k)
	if art != null:
		tw.tween_property(art, "position:x", art.position.x + (-22.0 if enemy else 22.0), 0.52 * k)
	else:
		tw.tween_interval(0.52 * k)
	tw.tween_property(c, "position:x", -from_x * 0.7, 0.18 * k).set_ease(Tween.EASE_IN)
	tw.parallel().tween_property(c, "modulate:a", 0.0, 0.16 * k)
	tw.tween_callback(c.queue_free)
