shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_opaque;

uniform sampler2D sprite_tex : source_color, filter_linear_mipmap;
uniform float breath_amp = 0.025;
uniform float breath_speed = 2.6;
uniform float phase_offset = 0.0;
uniform float hit_flash : hint_range(0.0, 1.0) = 0.0;
uniform float cast_glow : hint_range(0.0, 1.0) = 0.0;
uniform float stunned : hint_range(0.0, 1.0) = 0.0;
uniform float flip_x = 0.0;
uniform vec4 tint_color : source_color = vec4(1.0, 1.0, 1.0, 1.0);
uniform vec4 rim_color : source_color = vec4(1.0, 0.82, 0.35, 1.0);
uniform vec4 outline_color : source_color = vec4(0.03, 0.03, 0.06, 1.0);
uniform float outline_hdr = 1.0;
uniform float fade : hint_range(0.0, 1.0) = 1.0;
uniform float fallen : hint_range(0.0, 1.0) = 0.0;

void vertex() {
	// Foot-anchored breathing & subtle robe sway (UV.y = 1.0 at bottom feet, 0.0 at head)
	float h_factor = clamp(1.0 - UV.y, 0.0, 1.0);
	float alive = 1.0 - fallen;
	float breath = sin(TIME * breath_speed + phase_offset) * breath_amp * alive;
	VERTEX.y += breath * h_factor;
	VERTEX.x += sin(TIME * (breath_speed * 0.65) + phase_offset) * 0.018 * h_factor * h_factor * alive;
}

void fragment() {
	vec2 uv = UV;
	if (flip_x > 0.5) {
		uv.x = 1.0 - uv.x;
	}
	vec4 tex = texture(sprite_tex, uv);
	// Silhouette outline: keeps dark demons readable on dark floors and pale gods on pale ones.
	float o = 0.0;
	for (int i = 0; i < 8; i++) {
		float a = float(i) * 0.7854;
		o = max(o, texture(sprite_tex, uv + vec2(cos(a), sin(a)) * 0.0085).a);
	}
	float edge = smoothstep(0.35, 0.8, o) * (1.0 - smoothstep(0.35, 0.8, tex.a));
	float cover = max(tex.a, edge * outline_color.a);
	if (cover < 0.08) {
		discard;
	}
	vec3 col = tex.rgb * tint_color.rgb;
	float luma = dot(col, vec3(0.299, 0.587, 0.114));
	col = mix(col, vec3(luma) * vec3(0.75, 0.85, 1.0), max(stunned * 0.7, fallen * 0.95));
	// Golden/faction cast aura
	col += rim_color.rgb * cast_glow * 0.28;
	// White-hot hit flash
	col = mix(col, vec3(1.5, 1.3, 1.2), hit_flash * 0.62);
	ALBEDO = mix(col, outline_color.rgb * outline_hdr + rim_color.rgb * cast_glow * 1.8, edge);
	ALPHA = cover * tint_color.a * fade * (1.0 - fallen * 0.62);
}
