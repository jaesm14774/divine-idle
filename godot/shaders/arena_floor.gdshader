shader_type spatial;
render_mode cull_back;

uniform vec4 base_color : source_color = vec4(0.055, 0.075, 0.11, 1.0);
uniform vec4 grid_color : source_color = vec4(0.86, 0.68, 0.26, 0.45);
uniform vec4 domain_tint : source_color = vec4(0.0, 0.0, 0.0, 0.0);

void fragment() {
	vec2 uv = UV * vec2(12.0, 6.0);
	vec2 f = abs(fract(uv - 0.5) - 0.5) / fwidth(uv);
	float line = 1.0 - min(min(f.x, f.y), 1.0);
	float center_fade = smoothstep(0.55, 0.05, length(UV - vec2(0.5)));
	float pulse = 0.72 + 0.28 * sin(TIME * 1.6 + UV.x * 6.2831);

	vec3 col = mix(base_color.rgb, domain_tint.rgb, domain_tint.a * 0.45);
	ALBEDO = col;
	ROUGHNESS = 0.92;
	METALLIC = 0.0;
	SPECULAR = 0.0;
	EMISSION = mix(grid_color.rgb, domain_tint.rgb * 1.4, domain_tint.a * 0.6) * line * center_fade * pulse * 0.65;
}
