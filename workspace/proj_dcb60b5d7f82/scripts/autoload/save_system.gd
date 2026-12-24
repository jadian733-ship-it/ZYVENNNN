extends Node
# Safe JSON save/load manager using Godot user:// storage.

const SAVE_PATH: String = "user://zyven_save.json"
const SAVE_VERSION: int = 1

func save_progress() -> bool:
	var payload := {
		"version": SAVE_VERSION,
		"best_score": GameState.best_score,
		"level_index": GameState.level_index,
		"saved_at": Time.get_datetime_string_from_system(true)
	}
	var file := FileAccess.open(SAVE_PATH, FileAccess.WRITE)
	if file == null:
		return false
	file.store_string(JSON.stringify(payload, "\t"))
	return true

func load_progress() -> Dictionary:
	if not FileAccess.file_exists(SAVE_PATH):
		return {}
	var file := FileAccess.open(SAVE_PATH, FileAccess.READ)
	if file == null:
		return {}
	var parsed = JSON.parse_string(file.get_as_text())
	if typeof(parsed) != TYPE_DICTIONARY:
		return {}
	GameState.best_score = int(parsed.get("best_score", 0))
	GameState.level_index = int(parsed.get("level_index", 1))
	return parsed
