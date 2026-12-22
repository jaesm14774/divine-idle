shader_type spatial;
render_mode unshaded, blend_mix, cull_disabled, depth_draw_never, shadows_disabled;
// The chapter painting already contains the ground. This plane only grounds the fighters:
// a soft dark pool under the battle line, plus a colour wash while a Divine Domain is active.

uniform vec4 pool_color : source_color = vec4(0.02, 0.03, 0.08, 0.42);
uniform vec4 domain_tint : source_color = vec4(0.0, 0.0, 0.0, 0.0);

void fragment() {
	vec2 p = (UV - 0.5) * 2.0;
	float pool = smoothstep(1.0, 0.15, length(p * vec2(1.0, 1.05)));
	float pulse = 0.82 + 0.18 * sin(TIME * 2.2 + length(p) * 5.0);
	ALBEDO = mix(pool_color.rgb, domain_tint.rgb * 1.3, domain_tint.a * 0.75);
	ALPHA = pool * mix(pool_color.a, 0.55 * pulse, domain_tint.a);
}
