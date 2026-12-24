extends Control

@onready var play_button: Button = $CenterBox/PlayButton
@onready var quit_button: Button = $CenterBox/QuitButton

func _ready() -> void:
	play_button.pressed.connect(_on_play)
	quit_button.pressed.connect(_on_quit)

func _on_play() -> void:
	get_tree().change_scene_to_file("res://scenes/Main.tscn")

func _on_quit() -> void:
	get_tree().quit()
