shader_type spatial;
render_mode unshaded, blend_mix, cull_disabled, depth_draw_never, depth_test_disabled, shadows_disabled;
// Billboarded spark for GPUParticles3D: soft glow, stretched along its velocity by the process material.

varying float v_life;

void vertex() {
	mat4 m = mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
	m = m * mat4(vec4(length(MODEL_MATRIX[0].xyz), 0.0, 0.0, 0.0), vec4(0.0, length(MODEL_MATRIX[1].xyz), 0.0, 0.0), vec4(0.0, 0.0, 1.0, 0.0), vec4(0.0, 0.0, 0.0, 1.0));
	MODELVIEW_MATRIX = VIEW_MATRIX * m;
	v_life = INSTANCE_CUSTOM.y;
}

void fragment() {
	float r = length(UV * 2.0 - 1.0);
	float b = pow(max(0.0, 1.0 - r), 1.3);
	ALBEDO = mix(COLOR.rgb, vec3(1.0), smoothstep(0.45, 0.0, r) * 0.8) * 2.0;
	ALPHA = clamp(b * 1.6, 0.0, 1.0) * COLOR.a * (1.0 - v_life * v_life);
}
