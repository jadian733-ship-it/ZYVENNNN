extends CanvasLayer

@onready var score_label: Label = $Root/TopBar/ScoreLabel
@onready var pause_button: Button = $Root/TopBar/PauseButton

func _ready() -> void:
	GameState.score_changed.connect(_on_score_changed)
	pause_button.pressed.connect(_on_pause_pressed)
	_on_score_changed(GameState.score)

func _on_score_changed(val: int) -> void:
	score_label.text = "Score: %d" % val

func _on_pause_pressed() -> void:
	get_tree().paused = not get_tree().paused
