extends RefCounted
## File save store for the slice: versioned JSON envelope + SHA-256 checksum,
## atomic write via temp file + rename, previous-good backup, unreadable-save
## quarantine. The checksum only detects corruption / raises the cost of
## hand-editing; it is NOT security (the key would ship in the binary).
## Pure single-player buyout build: no server validation is claimed.

const SAVE_VERSION := 1

var dir_path: String
var file_name: String = "save.json"

func _init(p_dir: String = "user://") -> void:
	dir_path = p_dir

func _path(suffix: String = "") -> String:
	return dir_path.path_join(file_name + suffix)

static func checksum(payload: String) -> String:
	var ctx := HashingContext.new()
	ctx.start(HashingContext.HASH_SHA256)
	ctx.update(payload.to_utf8_buffer())
	return ctx.finish().hex_encode()

static func encode(state: Dictionary) -> String:
	var payload: String = JSON.stringify(state)
	return JSON.stringify({"version": SAVE_VERSION, "checksum": checksum(payload), "payload": payload})

static func decode(raw: String) -> Dictionary:
	var parser := JSON.new()
	if parser.parse(raw) != OK:
		return {}
	var env: Variant = parser.data
	if typeof(env) != TYPE_DICTIONARY:
		return {}
	if int(env.get("version", -1)) != SAVE_VERSION:
		return {}
	var payload: String = String(env.get("payload", ""))
	if payload == "" or checksum(payload) != String(env.get("checksum", "")):
		return {}
	var payload_parser := JSON.new()
	if payload_parser.parse(payload) != OK:
		return {}
	var state: Variant = payload_parser.data
	return state if typeof(state) == TYPE_DICTIONARY else {}

func write_save(state: Dictionary) -> bool:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(dir_path))
	var tmp: String = _path(".tmp")
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(encode(state))
	f.close()
	# Keep the previous good save as backup before replacing it.
	if FileAccess.file_exists(_path()):
		var prev: String = FileAccess.get_file_as_string(_path())
		if not decode(prev).is_empty():
			var bak := FileAccess.open(_path(".bak"), FileAccess.WRITE)
			if bak != null:
				bak.store_string(prev)
				bak.close()
	var dir := DirAccess.open(dir_path)
	if dir == null:
		return false
	if FileAccess.file_exists(_path()):
		dir.remove(file_name)
	return dir.rename(file_name + ".tmp", file_name) == OK

## Returns the loaded state, or {} when there is no readable save. A corrupt
## main save is quarantined (renamed aside, never silently deleted) and the
## backup is tried next.
func read_save() -> Dictionary:
	if FileAccess.file_exists(_path()):
		var raw: String = FileAccess.get_file_as_string(_path())
		var state: Dictionary = decode(raw)
		if not state.is_empty():
			return state
		var dir := DirAccess.open(dir_path)
		if dir != null:
			dir.rename(file_name, file_name + ".unreadable")
	if FileAccess.file_exists(_path(".bak")):
		return decode(FileAccess.get_file_as_string(_path(".bak")))
	return {}
