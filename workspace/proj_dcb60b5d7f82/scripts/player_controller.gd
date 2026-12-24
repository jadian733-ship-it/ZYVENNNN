extends CharacterBody2D
# Responsive Top-Down Exploration Adventure controller with smooth acceleration & mobile touch hook.

@export var speed: float = 260.0
@export var sprint_multiplier: float = 1.45
@export var acceleration: float = 1600.0
@export var friction: float = 1800.0

var touch_vector: Vector2 = Vector2.ZERO

func _physics_process(delta: float) -> void:
	var input_dir := Input.get_vector("move_left", "move_right", "move_up", "move_down")
	if touch_vector.length() > 0.05:
		input_dir = touch_vector.normalized()
	var mult := sprint_multiplier if Input.is_key_pressed(KEY_SHIFT) else 1.0
	if input_dir.length() > 0.05:
		velocity = velocity.move_toward(input_dir * speed * mult, acceleration * delta)
	else:
		velocity = velocity.move_toward(Vector2.ZERO, friction * delta)
	move_and_slide()
