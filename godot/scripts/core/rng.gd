class_name DeterministicRng
extends RefCounted
## Seeded deterministic RNG (mulberry32). Golden draws are frozen in tests/parity_fixtures.json.
## State is a single uint32 so battles, drops, and server replays are identical across engines.

var state: int = 0


func _init(seed_value: int = 20261114) -> void:
	state = seed_value & 0xFFFFFFFF


static func _imul32(a: int, b: int) -> int:
	# Overflow-safe 32-bit multiplication matching JavaScript Math.imul()
	var ua: int = a & 0xFFFFFFFF
	var ub: int = b & 0xFFFFFFFF
	var a_lo: int = ua & 0xFFFF
	var a_hi: int = (ua >> 16) & 0xFFFF
	var b_lo: int = ub & 0xFFFF
	var b_hi: int = (ub >> 16) & 0xFFFF
	return ((a_lo * b_lo) + (((a_lo * b_hi + a_hi * b_lo) & 0xFFFF) << 16)) & 0xFFFFFFFF


func next_float() -> float:
	state = (state + 0x6D2B79F5) & 0xFFFFFFFF
	var t: int = state
	t = _imul32(t ^ (t >> 15), t | 1)
	t = (t ^ ((t + _imul32(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
	return float((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0


func next_int_range(min_val: int, max_inclusive: int) -> int:
	return min_val + int(floor(next_float() * float(max_inclusive - min_val + 1)))


func next_u32() -> int:
	return int(floor(next_float() * 4294967295.0)) & 0xFFFFFFFF


func shuffle_array(arr: Array) -> Array:
	var a: Array = arr.duplicate()
	for i in range(a.size() - 1, 0, -1):
		var j: int = int(floor(next_float() * float(i + 1)))
		var tmp = a[i]
		a[i] = a[j]
		a[j] = tmp
	return a


func pick(arr: Array):
	if arr.is_empty():
		return null
	return arr[int(floor(next_float() * float(arr.size())))]


func weighted(items: Array, weights: Array):
	if items.is_empty():
		return null
	var total: float = 0.0
	for w in weights:
		total += float(w)
	var r: float = next_float() * total
	for i in range(items.size()):
		r -= float(weights[i])
		if r < 0.0:
			return items[i]
	return items[items.size() - 1]
