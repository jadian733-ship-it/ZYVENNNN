extends Node
# Centralized volume control hooks for Master, Music, and SFX buses.

var master_volume: float = 0.85
var music_volume: float = 0.70
var sfx_volume: float = 0.85

func set_bus_volume(bus_name: String, linear_value: float) -> void:
	var clamped := clampf(linear_value, 0.0, 1.0)
	var idx := AudioServer.get_bus_index(bus_name)
	if idx >= 0:
		AudioServer.set_bus_volume_db(idx, linear_to_db(maxf(clamped, 0.0001)))
