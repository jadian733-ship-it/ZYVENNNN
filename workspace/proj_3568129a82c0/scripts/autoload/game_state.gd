extends Node
# Autoload singleton coordinating cross-scene session state.

signal score_changed(new_score: int)
signal state_changed(new_state: String)

var score: int = 0
var best_score: int = 0
var level_index: int = 1
var game_mode: String = "top-down-adventure"
var performance_profile: String = "balanced"
var max_particles: int = 180
var current_state: String = "title"

func reset_run() -> void:
	score = 0
	level_index = 1
	score_changed.emit(score)
	set_state("playing")

func add_score(points: int) -> void:
	score += points
	if score > best_score:
		best_score = score
	score_changed.emit(score)

func set_state(next_state: String) -> void:
	current_state = next_state
	state_changed.emit(next_state)
