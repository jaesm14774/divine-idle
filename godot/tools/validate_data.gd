extends SceneTree
## CI data gate: godot --headless --path godot -s res://tools/validate_data.gd
const Loader := preload("res://data/loader.gd")
const Validator := preload("res://tools/data_validator.gd")
func _init() -> void:
	var tables: Dictionary = Loader.load_tables()
	var errors: Array = Validator.validate(tables)
	if errors.is_empty():
		print("data validation OK: %d heroes, %d skills, %d enemies, %d chapters" % [tables["heroes"].size(), tables["skills"].size(), tables["world"]["enemies"].size(), tables["world"]["chapters"].size()])
		quit(0)
	else:
		for e in errors:
			print("DATA ERROR: ", e)
		quit(1)
