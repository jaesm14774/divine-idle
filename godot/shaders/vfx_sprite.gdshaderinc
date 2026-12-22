// Shared body of the procedural VFX quad shader (see vfx_front / vfx_ground .gdshader).
// Every effect in the game is one quad with a `shape` id, two colours and a 0..1 `prog`.

instance uniform vec4 c_edge : source_color = vec4(1.0, 0.7, 0.2, 1.0);
instance uniform vec4 c_core : source_color = vec4(1.0, 1.0, 0.9, 1.0);
instance uniform float shape = 0.0;
instance uniform float prog = 0.0;
instance uniform float seed = 0.0;
instance uniform float rot = 0.0;
instance uniform float alpha = 1.0;
instance uniform float hdr = 1.7;
instance uniform float billboard = 1.0;

varying float v_aspect;

void vertex() {
	vec2 sc = vec2(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz));
	v_aspect = sc.x / max(sc.y, 0.001);
	if (billboard > 0.5) {
		vec2 v = VERTEX.xy * sc;
		float c = cos(rot);
		float s = sin(rot);
		v = vec2(c * v.x - s * v.y, s * v.x + c * v.y);
		vec3 center = (VIEW_MATRIX * vec4(MODEL_MATRIX[3].xyz, 1.0)).xyz;
		VERTEX = center + vec3(v, 0.0);
	} else {
		VERTEX = (MODELVIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
	}
	NORMAL = vec3(0.0, 0.0, 1.0);
}

float hash1(float n) { return fract(sin(n * 127.1 + 11.7) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm2(vec2 p) { return noise2(p) * 0.6 + noise2(p * 2.1 + 3.7) * 0.28 + noise2(p * 4.3 + 9.1) * 0.12; }
float band(float d, float w) { return 1.0 - smoothstep(0.0, w, abs(d)); }
vec2 rot2(vec2 p, float a) { float c = cos(a); float s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

// x = coverage (alpha), y = heat (0 edge colour .. 1 core colour)
vec2 shade(int id, vec2 p, float t, float time, float sd, float asp) {
	float r = length(p);
	float a = atan(p.y, p.x);
	if (id == 0) { // soft orb
		float b = pow(max(0.0, 1.0 - r), 1.6);
		return vec2(b * 1.25, smoothstep(0.62, 0.05, r));
	}
	if (id == 1) { // expanding ring
		float rad = mix(0.12, 0.9, 1.0 - pow(1.0 - t, 2.2));
		float w = mix(0.26, 0.05, t);
		float b = band(r - rad, w) + 0.25 * smoothstep(rad, 0.0, r) * (1.0 - t);
		return vec2(b * (1.0 - t * t), band(r - rad, w * 0.45));
	}
	if (id == 2) { // crescent slash, wiped along its arc
		vec2 q = p - vec2(-0.32, 0.0);
		float outer = smoothstep(1.02, 0.94, length(q * vec2(0.82, 1.0)));
		float inner = smoothstep(0.78, 0.98, length((q - vec2(-0.30, 0.0)) * vec2(0.86, 1.0)));
		float ang = clamp((atan(q.y, q.x) + 1.35) / 2.7, 0.0, 1.0);
		float head = t * 1.9;
		float wipe = smoothstep(head - 0.02, head - 0.16, ang) * smoothstep(head - 1.15, head - 0.75, ang);
		float body = outer * inner * wipe * smoothstep(0.0, 0.12, ang) * smoothstep(1.0, 0.88, ang);
		return vec2(body * 1.6, body * inner * smoothstep(0.86, 1.0, length(q * vec2(0.82, 1.0))) * 1.4 + 0.25);
	}
	if (id == 3) { // impact star burst
		float n = 7.0;
		float sp = pow(abs(cos(a * n * 0.5 + sd * 6.28)), 9.0) * (0.55 + 0.45 * hash1(floor((a + sd * 6.28 + 3.1416) / 6.2832 * n) + sd * 31.0));
		float reach = mix(0.25, 1.0, 1.0 - pow(1.0 - t, 3.0));
		float b = smoothstep(reach, 0.0, r / max(0.12, sp * 0.92 + 0.10)) + smoothstep(0.42 * (1.0 - t), 0.0, r) * 1.5;
		return vec2(b * (1.0 - t * t * t) * smoothstep(1.0, 0.8, r), smoothstep(0.5, 0.0, r) + 0.2);
	}
	if (id == 4) { // lightning bolt, top to bottom
		float fr = floor(time * 26.0);
		float y = p.y * 3.2;
		float off = (noise2(vec2(y * 1.3 + sd * 40.0, fr)) - 0.5) * 0.95 + (noise2(vec2(y * 4.7 + sd * 13.0, fr + 7.0)) - 0.5) * 0.36;
		off *= smoothstep(-1.0, -0.72, p.y);
		float d = abs(p.x - off);
		float w = mix(0.13, 0.02, t);
		float core = smoothstep(w, w * 0.25, d);
		float glow = 0.055 / (d + 0.05) * smoothstep(1.0, 0.35, d);
		float off2 = off + (noise2(vec2(y * 2.2 + sd * 71.0, fr + 3.0)) - 0.5) * 1.3;
		float fork = smoothstep(w * 0.55, 0.0, abs(p.x - off2)) * step(0.5, noise2(vec2(y * 0.9, fr + sd * 5.0)));
		return vec2((core + glow + fork * 0.7) * (1.0 - t * t), core + fork * 0.6);
	}
	if (id == 5) { // flame tongue
		vec2 q = vec2(p.x, (p.y + 1.0) * 0.5);
		float n = fbm2(vec2(q.x * 2.4 + sd * 17.0, q.y * 2.6 - time * 2.6));
		float w = (1.0 - q.y) * 0.78 * smoothstep(0.0, 0.16, q.y + 0.03);
		float x = q.x + (n - 0.5) * 0.85 * q.y;
		float b = smoothstep(w, w * 0.25, abs(x) + (n - 0.42) * 0.42);
		return vec2(b * 1.3, smoothstep(0.55, 0.0, abs(x) + q.y * 0.55));
	}
	if (id == 6) { // lotus bloom
		float open = mix(0.35, 1.0, 1.0 - pow(1.0 - min(1.0, t * 1.8), 3.0));
		float l1 = 0.50 + 0.42 * pow(abs(cos(a * 4.0)), 0.7);
		float l2 = 0.34 + 0.34 * pow(abs(cos(a * 4.0 + 1.5708)), 0.7);
		float o1 = smoothstep(l1 * open, l1 * open - 0.07, r);
		float o2 = smoothstep(l2 * open, l2 * open - 0.06, r);
		float rim = band(r - l1 * open + 0.04, 0.06) + band(r - l2 * open + 0.03, 0.05);
		float fade = 1.0 - smoothstep(0.62, 1.0, t);
		return vec2((o1 * 0.55 + o2 * 0.35 + rim * 0.6) * fade, rim * 0.8 + smoothstep(0.3, 0.0, r));
	}
	if (id == 7) { // magic circle
		vec2 q = rot2(p, time * 0.9 + sd);
		float qa = atan(q.y, q.x);
		float g = band(r - 0.93, 0.03) + band(r - 0.80, 0.016) + band(r - 0.46, 0.02);
		float cell = fract(qa / 6.2832 * 16.0);
		g += step(0.83, r) * step(r, 0.90) * step(0.35, hash1(floor(qa / 6.2832 * 16.0) + 2.0)) * step(0.25, cell) * step(cell, 0.72) * 0.9;
		vec2 h = rot2(p, -time * 0.6);
		for (int i = 0; i < 2; i++) {
			vec2 k = rot2(h, float(i) * 1.0472);
			float tri = max(max(dot(k, vec2(0.0, -1.0)), dot(k, vec2(0.866, 0.5))), dot(k, vec2(-0.866, 0.5)));
			g += band(tri - 0.39, 0.02);
		}
		float grow = smoothstep(0.0, 0.18, t) * (1.0 - smoothstep(0.72, 1.0, t));
		return vec2((g + 0.16 * smoothstep(1.0, 0.2, r)) * grow * step(r, 0.98), g * 0.75);
	}
	if (id == 8) { // shield bubble
		float rim = smoothstep(0.55, 0.97, r) * step(r, 0.985);
		vec2 h = p * 5.0;
		h.x += 0.5 * mod(floor(h.y), 2.0);
		vec2 f = abs(fract(h) - 0.5);
		float hex = smoothstep(0.40, 0.49, max(f.x, f.y)) * smoothstep(0.25, 0.9, r) * step(r, 0.97);
		float shine = smoothstep(0.32, 0.0, length(p - vec2(-0.38, 0.46)));
		float pop = 1.0 + 1.6 * smoothstep(0.25, 0.0, t);
		return vec2((rim * 0.75 + hex * 0.30 + shine * 0.5 + 0.07 * step(r, 0.97)) * pop, rim * 0.5 + shine);
	}
	if (id == 9) { // beam along +x
		float n = noise2(vec2(p.x * asp * 1.6 - time * 26.0, sd * 9.0)) * 0.35;
		float w = mix(0.85, 0.08, t * t) * (0.82 + n);
		float d = abs(p.y);
		float reach = smoothstep(t * 9.0, t * 9.0 - 0.3, (p.x + 1.0) * 0.5);
		float b = smoothstep(w, w * 0.2, d) * reach * smoothstep(1.0, 0.94, abs(p.x));
		return vec2(b * 1.4, smoothstep(w * 0.55, 0.0, d));
	}
	if (id == 10) { // sword pointing +x
		float x = p.x;
		float blade = 0.26 * smoothstep(1.0, 0.45, x) * step(-0.38, x);
		float b = smoothstep(blade, blade * 0.55, abs(p.y));
		b = max(b, step(abs(x + 0.42), 0.06) * step(abs(p.y), 0.62));
		b = max(b, step(abs(x + 0.64), 0.18) * step(abs(p.y), 0.13));
		float trail = smoothstep(0.42, 0.0, abs(p.y)) * smoothstep(-1.0, 0.2, x) * 0.45;
		return vec2(max(b, trail), smoothstep(blade * 0.7, 0.0, abs(p.y)) * b + 0.1);
	}
	if (id == 11) { // paper talisman
		vec2 q = abs(p);
		float body = step(q.x, 0.46) * step(q.y, 0.92);
		float sq = band(p.x - sin(p.y * 13.0 + sd * 6.0) * 0.20, 0.07) * step(q.y, 0.62);
		float frame = body * step(0.36, max(q.x, q.y * 0.46));
		float glow = smoothstep(1.0, 0.45, max(q.x * 1.1, q.y)) * 0.35;
		return vec2(max(body, glow), body * (1.0 - max(sq, frame) * 0.95));
	}
	if (id == 12) { // spear pointing +x
		float shaft = step(abs(p.y), 0.09) * step(p.x, 0.5);
		float tip = step(0.42, p.x) * smoothstep(0.0, 0.06, (1.0 - p.x) * 0.62 - abs(p.y));
		float trail = smoothstep(0.75, 0.0, abs(p.y)) * smoothstep(-1.0, 0.7, p.x) * 0.55;
		return vec2(max(max(shaft, tip), trail), max(shaft * 0.7, tip));
	}
	if (id == 13) { // triple claw rake
		vec2 q = rot2(p, -0.6);
		float b = 0.0;
		for (int i = -1; i <= 1; i++) {
			float x = q.x - float(i) * 0.36 - q.y * q.y * 0.16;
			float len = smoothstep(0.95, 0.35, abs(q.y));
			b += smoothstep(0.11 * len, 0.02 * len, abs(x)) * smoothstep(t * 5.0, t * 5.0 - 0.5, (1.0 - q.y) * 0.5 + float(i + 1) * 0.12);
		}
		return vec2(b * 1.5 * (1.0 - smoothstep(0.5, 1.0, t)), b * 0.55);
	}
	if (id == 14) { // vortex
		float arms = 0.5 + 0.5 * cos(a * 3.0 + r * 9.0 - time * 11.0);
		float n = noise2(vec2(a * 2.0 + time * 2.0, r * 6.0 - time * 3.0));
		float grow = smoothstep(0.0, 0.2, t) * (1.0 - smoothstep(0.75, 1.0, t));
		float b = smoothstep(1.0, 0.55, r) * (0.30 + arms * 0.8) * (0.6 + n * 0.7);
		return vec2(b * grow, band(r - 0.24, 0.12) + arms * 0.35);
	}
	if (id == 15) { // rolling wave crest
		float crest = 0.22 + 0.34 * sin(p.x * 2.6 + 0.7) + (noise2(vec2(p.x * 5.0 - time * 5.0, sd * 7.0)) - 0.5) * 0.35;
		float body = smoothstep(crest + 0.03, crest - 0.06, p.y);
		float foam = band(p.y - crest, 0.14);
		float lines = band(fract((p.y - crest) * 3.0 + noise2(p * 3.0 + time) * 0.7) - 0.5, 0.12) * body;
		float side = smoothstep(1.0, 0.7, abs(p.x));
		return vec2((body * 0.62 + foam + lines * 0.3) * side * smoothstep(0.0, 0.15, t) * (1.0 - smoothstep(0.7, 1.0, t)), foam * 0.9 + lines * 0.5);
	}
	if (id == 16) { // rising chevrons
		float y = fract(p.y * 1.5 - time * 1.5 + abs(p.x) * 0.9);
		float b = smoothstep(0.42, 0.30, abs(y - 0.5) * 2.0) * smoothstep(0.62, 0.42, abs(p.x)) * smoothstep(1.0, 0.45, abs(p.y));
		return vec2(b * sin(min(1.0, t) * 3.1416) * 1.1, 0.35);
	}
	if (id == 17) { // cracked ground
		float n = noise2(vec2(a * 3.2 + sd * 20.0, r * 2.0));
		float rays = abs(fract(a / 6.2832 * 9.0 + n * 0.8 + sd) - 0.5) * 2.0;
		float open = smoothstep(0.0, 0.18, t);
		float crack = smoothstep(0.16 * (1.05 - r), 0.0, 1.0 - rays) * step(r, open * (0.7 + 0.3 * n));
		float hot = smoothstep(0.7, 0.0, r) * 0.55;
		return vec2((crack * 1.4 + hot) * (1.0 - smoothstep(0.45, 1.0, t)), crack * 0.7);
	}
	if (id == 18) { // little star
		float s5 = cos(floor(0.5 + a / 1.2566) * 1.2566 - a) * r;
		return vec2(smoothstep(0.62, 0.50, s5) + 0.35 * smoothstep(1.0, 0.2, r), smoothstep(0.5, 0.2, s5));
	}
	if (id == 19) { // lock-on reticle
		vec2 q = rot2(p, time * 1.4);
		float qa = atan(q.y, q.x);
		float g = band(r - 0.80, 0.07) * step(0.35, abs(cos(qa * 2.0)));
		g += step(abs(abs(cos(qa * 2.0)) - 1.0), 0.02) * step(0.62, r) * step(r, 1.0);
		return vec2(g, 0.35);
	}
	if (id == 20) { // healing plus
		vec2 q = abs(p);
		float b = max(step(q.x, 0.24) * step(q.y, 0.74), step(q.y, 0.24) * step(q.x, 0.74));
		return vec2(b + 0.35 * smoothstep(1.0, 0.2, r), b);
	}
	if (id == 21) { // light pillar (quad stands on its bottom edge)
		float n = noise2(vec2(p.x * 7.0 + sd * 9.0, p.y * 1.2 - time * 4.0));
		float w = mix(0.9, 0.12, t * t);
		float b = smoothstep(w, w * 0.15, abs(p.x)) * (0.62 + 0.55 * n) * smoothstep(1.0, 0.45, p.y);
		return vec2(b * smoothstep(0.0, 0.10, t), smoothstep(w * 0.55, 0.0, abs(p.x)));
	}
	if (id == 22) { // danger disc: outline + fill growing with prog
		float fill = smoothstep(t, t - 0.03, r) * 0.38;
		float g = band(r - 0.94, 0.05) + fill + band(r - t, 0.03) * 0.8;
		return vec2(g * step(r, 1.0), 0.15 + band(r - t, 0.05));
	}
	return vec2(smoothstep(1.0, 0.0, r), 0.0);
}

void fragment() {
	vec2 p = vec2(UV.x * 2.0 - 1.0, 1.0 - UV.y * 2.0);
	vec2 s = shade(int(shape + 0.5), p, prog, TIME, seed, v_aspect);
	float heat = clamp(s.y, 0.0, 1.0);
	ALBEDO = mix(c_edge.rgb, c_core.rgb * 1.35, heat) * hdr;
	ALPHA = clamp(s.x, 0.0, 1.0) * alpha;
}
