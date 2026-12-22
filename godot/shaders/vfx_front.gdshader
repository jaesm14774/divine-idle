shader_type spatial;
render_mode unshaded, blend_mix, cull_disabled, depth_draw_never, depth_test_disabled, skip_vertex_transform, shadows_disabled;
// Alpha-blended HDR quads drawn over the units (projectiles, slashes, impacts).

#include "res://shaders/vfx_sprite.gdshaderinc"
