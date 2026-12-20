extends Node
## Native Godot 4 Engine Telemetry Monitor (FPS, Frame Time, Draw Calls, VRAM, Threads).

func snapshot() -> Dictionary:
	var fps: float = Performance.get_monitor(Performance.TIME_FPS)
	var process_ms: float = Performance.get_monitor(Performance.TIME_PROCESS) * 1000.0
	var draw_calls: int = int(Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME))
	var primitives: int = int(Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME))
	var vram_mb: float = Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / (1024.0 * 1024.0)
	var static_mem_mb: float = Performance.get_monitor(Performance.MEMORY_STATIC) / (1024.0 * 1024.0)
	var renderer: String = RenderingServer.get_video_adapter_name()
	if renderer.is_empty():
		renderer = DisplayServer.get_name()
	return {
		"fps": int(round(fps)),
		"frameMs": snappedf(process_ms, 0.01),
		"drawCalls": draw_calls,
		"primitives": primitives,
		"vramMb": snappedf(vram_mb, 0.1),
		"ramMb": snappedf(static_mem_mb, 0.1),
		"renderer": renderer,
		"cpuCores": OS.get_processor_count(),
	}


func format_line() -> String:
	var s: Dictionary = snapshot()
	return "Godot 4 Native | %d FPS (%.2fms) | Draws:%d | VRAM:%.1fMB | RAM:%.1fMB | Cores:%d" % [
		int(s["fps"]), float(s["frameMs"]), int(s["drawCalls"]),
		float(s["vramMb"]), float(s["ramMb"]), int(s["cpuCores"]),
	]
