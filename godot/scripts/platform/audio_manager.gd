extends Node
## Engine-native multi-bus AudioManager (Master / BGM / SFX / UI) with procedural PCM synth fallback.
## Runs on Godot's native AudioServer without browser autoplay/WebAudio restrictions.

const SAMPLE_RATE: int = 22050
const POOL_SIZE: int = 8

var muted: bool = false
var _sfx_pool: Array[AudioStreamPlayer] = []
var _ui_player: AudioStreamPlayer
var _pool_cursor: int = 0
var _cache: Dictionary = {}


func _ready() -> void:
	for i in range(POOL_SIZE):
		var p := AudioStreamPlayer.new()
		p.bus = &"SFX" if AudioServer.get_bus_index(&"SFX") >= 0 else &"Master"
		add_child(p)
		_sfx_pool.append(p)

	_ui_player = AudioStreamPlayer.new()
	_ui_player.bus = &"UI" if AudioServer.get_bus_index(&"UI") >= 0 else &"Master"
	add_child(_ui_player)

	# Pre-synthesize crisp combat & UI SFX waveforms natively in memory
	_cache["hit"] = _synth_tone(210.0, 95.0, 0.09, 0.25, true)
	_cache["crit"] = _synth_tone(520.0, 140.0, 0.16, 0.38, true)
	_cache["cast"] = _synth_tone(360.0, 720.0, 0.22, 0.28, false)
	_cache["ult"] = _synth_chord([220.0, 330.0, 440.0, 660.0], 0.55, 0.32)
	_cache["domain"] = _synth_chord([146.8, 220.0, 293.6, 440.0], 0.70, 0.34)
	_cache["heal"] = _synth_tone(523.25, 783.99, 0.18, 0.22, false)
	_cache["victory"] = _synth_chord([523.25, 659.25, 783.99], 0.42, 0.28)
	_cache["defeat"] = _synth_tone(260.0, 110.0, 0.38, 0.26, false)
	_cache["ui_click"] = _synth_tone(640.0, 480.0, 0.045, 0.16, false)
	_cache["boom"] = _synth_noise(0.42, 0.42, 0.10, 72.0)
	_cache["thunder"] = _synth_noise(0.36, 0.40, 0.55, 120.0)
	_cache["blade"] = _synth_noise(0.16, 0.26, 0.85, 0.0)
	_cache["wave"] = _synth_noise(0.50, 0.30, 0.22, 0.0)
	_cache["dark"] = _synth_tone(150.0, 58.0, 0.32, 0.34, true)
	_cache["bell"] = _synth_chord([587.3, 880.0, 1174.7], 0.50, 0.24)
	_cache["shield"] = _synth_chord([392.0, 784.0], 0.26, 0.20)
	_cache["death"] = _synth_tone(180.0, 48.0, 0.26, 0.30, true)
	_cache["warn"] = _synth_tone(740.0, 520.0, 0.24, 0.20, false)
	_cache["gacha"] = _synth_chord([392.0, 523.25, 659.25, 783.99], 0.48, 0.30)


func play_sfx(id: String, pitch_jitter: float = 0.08) -> void:
	if muted or DisplayServer.get_name() == "headless":
		return
	var stream: AudioStream = _cache.get(id, null)
	if stream == null or _sfx_pool.is_empty():
		return
	var player: AudioStreamPlayer = _sfx_pool[_pool_cursor]
	_pool_cursor = (_pool_cursor + 1) % _sfx_pool.size()
	player.stream = stream
	player.pitch_scale = randf_range(1.0 - pitch_jitter, 1.0 + pitch_jitter)
	player.play()


func play_ui(id: String = "ui_click") -> void:
	if muted or DisplayServer.get_name() == "headless":
		return
	var stream: AudioStream = _cache.get(id, null)
	if stream == null or _ui_player == null:
		return
	_ui_player.stream = stream
	_ui_player.pitch_scale = 1.0
	_ui_player.play()


func set_muted(value: bool) -> void:
	muted = value
	var idx: int = AudioServer.get_bus_index(&"Master")
	if idx >= 0:
		AudioServer.set_bus_mute(idx, muted)


func _synth_tone(freq_start: float, freq_end: float, dur: float, amp: float, add_noise: bool) -> AudioStreamWAV:
	var n: int = int(float(SAMPLE_RATE) * dur)
	var data := PackedByteArray()
	data.resize(n * 2)
	var phase: float = 0.0
	for i in range(n):
		var t: float = float(i) / float(maxi(1, n - 1))
		var freq: float = lerpf(freq_start, freq_end, t)
		phase += TAU * freq / float(SAMPLE_RATE)
		var env: float = pow(1.0 - t, 1.8) * minf(1.0, t * 25.0)
		var sig: float = sin(phase)
		if add_noise:
			sig = sig * 0.65 + (sin(float(i) * 12.9898) * 43758.5453 - floor(sin(float(i) * 12.9898) * 43758.5453) - 0.5) * 0.7
		var sample: int = clampi(int(sig * env * amp * 32767.0), -32768, 32767)
		data[i * 2] = sample & 0xFF
		data[i * 2 + 1] = (sample >> 8) & 0xFF
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = data
	return wav


## Filtered noise burst. `bright` 0..1 opens the low-pass; `thump_hz` adds a falling bass note under it.
func _synth_noise(dur: float, amp: float, bright: float, thump_hz: float) -> AudioStreamWAV:
	var n: int = int(float(SAMPLE_RATE) * dur)
	var data := PackedByteArray()
	data.resize(n * 2)
	var gen := RandomNumberGenerator.new()
	gen.seed = 77
	var low: float = 0.0
	var phase: float = 0.0
	for i in range(n):
		var t: float = float(i) / float(maxi(1, n - 1))
		low += (gen.randf_range(-1.0, 1.0) - low) * clampf(bright * (1.0 - t * 0.7), 0.02, 1.0)
		var sig: float = low * (1.6 if bright < 0.3 else 0.9)
		if thump_hz > 0.0:
			phase += TAU * thump_hz * (1.0 - t * 0.55) / float(SAMPLE_RATE)
			sig += sin(phase) * 0.8
		var env: float = pow(1.0 - t, 2.0) * minf(1.0, t * 40.0)
		data.encode_s16(i * 2, clampi(int(sig * env * amp * 32767.0), -32768, 32767))
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.data = data
	return wav


func _synth_chord(freqs: Array, dur: float, amp: float) -> AudioStreamWAV:
	var n: int = int(float(SAMPLE_RATE) * dur)
	var data := PackedByteArray()
	data.resize(n * 2)
	var inv_c: float = 1.0 / float(maxi(1, freqs.size()))
	for i in range(n):
		var t: float = float(i) / float(maxi(1, n - 1))
		var env: float = pow(1.0 - t, 1.5) * minf(1.0, t * 20.0)
		var acc: float = 0.0
		var sec: float = float(i) / float(SAMPLE_RATE)
		for f in freqs:
			acc += sin(TAU * float(f) * sec)
		var sample: int = clampi(int(acc * inv_c * env * amp * 32767.0), -32768, 32767)
		data[i * 2] = sample & 0xFF
		data[i * 2 + 1] = (sample >> 8) & 0xFF
	var wav := AudioStreamWAV.new()
	wav.format = AudioStreamWAV.FORMAT_16_BITS
	wav.mix_rate = SAMPLE_RATE
	wav.stereo = false
	wav.data = data
	return wav
