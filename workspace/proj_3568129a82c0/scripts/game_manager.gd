extends Node2D
# Main gameplay coordinator for Audit Architecture Check (Top-Down Exploration Adventure).

func _ready() -> void:
	SaveSystem.load_progress()
	GameState.reset_run()

func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("pause"):
		var next_paused := not get_tree().paused
		get_tree().paused = next_paused
		GameState.set_state("paused" if next_paused else "playing")
	elif event.is_action_pressed("interact"):
		GameState.add_score(10)
		SaveSystem.save_progress()
