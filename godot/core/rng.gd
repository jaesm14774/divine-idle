extends RefCounted
## mulberry32, bit-exact with src/core/rng.ts. State is a single uint32 kept in a
## 64-bit GDScript int masked to 32 bits. Pure core: no scene types, no IO.

var state: int = 1

func _init(seed_value: int = 1) -> void:
	state = seed_value & 0xFFFFFFFF

static func _imul(a: int, b: int) -> int:
	# 32x32 -> low 32 bits, via 16-bit halves so no 64-bit overflow is involved.
	var al: int = a & 0xFFFF
	var ah: int = (a >> 16) & 0xFFFF
	var bl: int = b & 0xFFFF
	var bh: int = (b >> 16) & 0xFFFF
	var low: int = al * bl
	var mid: int = (al * bh + ah * bl) & 0xFFFF
	return (low + (mid << 16)) & 0xFFFFFFFF

func next_float() -> float:
	state = (state + 0x6D2B79F5) & 0xFFFFFFFF
	var t: int = state
	t = _imul(t ^ (t >> 15), t | 1)
	t = (t ^ ((t + _imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
	return float((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

func int_range(min_value: int, max_inclusive: int) -> int:
	return min_value + int(floor(next_float() * float(max_inclusive - min_value + 1)))

func pick_index(count: int) -> int:
	return int(floor(next_float() * float(count)))

func weighted_index(weights: Array) -> int:
	var total: float = 0.0
	for w in weights:
		total += float(w)
	var r: float = next_float() * total
	for i in weights.size():
		r -= float(weights[i])
		if r < 0.0:
			return i
	return weights.size() - 1
