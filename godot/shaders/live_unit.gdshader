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

void vertex() {
	// Foot-anchored breathing & subtle robe sway (UV.y = 1.0 at bottom feet, 0.0 at head)
	float h_factor = clamp(1.0 - UV.y, 0.0, 1.0);
	float breath = sin(TIME * breath_speed + phase_offset) * breath_amp;
	VERTEX.y += breath * h_factor;
	VERTEX.x += sin(TIME * (breath_speed * 0.65) + phase_offset) * 0.018 * h_factor * h_factor;
}

void fragment() {
	vec2 uv = UV;
	if (flip_x > 0.5) {
		uv.x = 1.0 - uv.x;
	}
	vec4 tex = texture(sprite_tex, uv);
	if (tex.a < 0.08) {
		discard;
	}
	vec3 col = tex.rgb * tint_color.rgb;
	// Stun desaturation
	if (stunned > 0.01) {
		float luma = dot(col, vec3(0.299, 0.587, 0.114));
		col = mix(col, vec3(luma) * vec3(0.75, 0.85, 1.0), stunned * 0.7);
	}
	// Golden/faction cast aura
	col += rim_color.rgb * cast_glow * 0.65;
	// Hit red-white flash
	col = mix(col, vec3(1.0, 0.38, 0.28), hit_flash * 0.85);
	ALBEDO = col;
	ALPHA = tex.a * tint_color.a;
}
