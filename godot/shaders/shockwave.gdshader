shader_type spatial;
render_mode unshaded, blend_add, cull_disabled, depth_draw_never;

uniform vec4 ring_color : source_color = vec4(1.0, 0.82, 0.32, 1.0);
uniform float progress : hint_range(0.0, 1.0) = 0.2;
uniform float thickness : hint_range(0.02, 0.35) = 0.12;

void fragment() {
	vec2 centered = UV * 2.0 - vec2(1.0);
	float dist = length(centered);
	float radius = mix(0.08, 0.96, progress);
	float band = 1.0 - smoothstep(0.0, thickness, abs(dist - radius));
	float fade = (1.0 - progress) * smoothstep(1.0, 0.85, dist);
	ALBEDO = ring_color.rgb * 2.2;
	ALPHA = clamp(band * fade * ring_color.a, 0.0, 1.0);
}
