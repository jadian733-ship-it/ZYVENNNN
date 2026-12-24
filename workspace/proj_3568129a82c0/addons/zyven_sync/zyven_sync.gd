@tool
extends EditorPlugin
## ZYVEN AI Studio Sync Plugin — Compatible with Godot 4.3 through 4.8 (Android & Desktop)

const CONFIG_PATH := "res://addons/zyven_sync/config.cfg"

var dock: VBoxContainer
var url_edit: LineEdit
var code_edit: LineEdit
var status_label: Label
var http_pull: HTTPRequest
var http_push: HTTPRequest

var server_url: String = "https://ais-dev-hpqjiuxljl7g4hohprdh5k-171330561290.europe-west2.run.app"
var pairing_token: String = ""
var project_id: String = "proj_3568129a82c0"

func _enter_tree() -> void:
	_load_config()
	_build_dock()
	add_control_to_dock(DOCK_SLOT_RIGHT_UL, dock)

func _exit_tree() -> void:
	if dock:
		remove_control_from_docks(dock)
		dock.queue_free()

func _build_dock() -> void:
	dock = VBoxContainer.new()
	dock.name = "ZYVEN Sync"
	dock.custom_minimum_size = Vector2(210, 0)

	var title := Label.new()
	title.text = "ZYVEN AI (Godot 4.8)"
	dock.add_child(title)

	url_edit = LineEdit.new()
	url_edit.placeholder_text = "https://your-zyven-url"
	url_edit.text = server_url
	dock.add_child(url_edit)

	code_edit = LineEdit.new()
	code_edit.placeholder_text = "Pairing code (e.g. ZYV-48K)"
	code_edit.text = pairing_token
	dock.add_child(code_edit)

	var pair_btn := Button.new()
	pair_btn.text = "Pair with Code"
	pair_btn.pressed.connect(_on_pair_pressed)
	dock.add_child(pair_btn)

	var pull_btn := Button.new()
	pull_btn.text = "Pull AI Files"
	pull_btn.pressed.connect(_on_pull_pressed)
	dock.add_child(pull_btn)

	var push_btn := Button.new()
	push_btn.text = "Push Mobile Changes"
	push_btn.pressed.connect(_on_push_pressed)
	dock.add_child(push_btn)

	status_label = Label.new()
	status_label.text = "Ready to pair."
	status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	dock.add_child(status_label)

	http_pull = HTTPRequest.new()
	http_pull.request_completed.connect(_on_pull_completed)
	dock.add_child(http_pull)

	http_push = HTTPRequest.new()
	http_push.request_completed.connect(_on_push_completed)
	dock.add_child(http_push)

func _on_pair_pressed() -> void:
	server_url = url_edit.text.strip_edges().trim_suffix("/")
	var code := code_edit.text.strip_edges().to_upper()
	if server_url.is_empty() or code.is_empty():
		status_label.text = "Enter both URL and code."
		return
	var req := HTTPRequest.new()
	dock.add_child(req)
	req.request_completed.connect(func(_r, status, _h, body):
		if status == 200:
			var data = JSON.parse_string(body.get_string_from_utf8())
			if data is Dictionary and data.has("token"):
				pairing_token = String(data["token"])
				project_id = String(data.get("activeProjectId", project_id))
				_save_config()
				status_label.text = "Paired! Tap Pull AI Files."
			else:
				status_label.text = "Invalid pair response."
		else:
			status_label.text = "Pair failed (%d)." % status
		req.queue_free()
	)
	var body := JSON.stringify({"code": code, "deviceLabel": "Godot 4.8 Mobile"})
	req.request(server_url + "/api/cli/pair/redeem", ["Content-Type: application/json"], HTTPClient.METHOD_POST, body)

func _on_pull_pressed() -> void:
	if pairing_token.is_empty():
		status_label.text = "Pair first with your 6-char code."
		return
	status_label.text = "Pulling from ZYVEN..."
	var headers := ["Authorization: Bearer " + pairing_token]
	var q := server_url + "/api/cli/projects/" + project_id + "/pull"
	http_pull.request(q, headers, HTTPClient.METHOD_GET)

func _on_pull_completed(_result: int, status: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
	if status != 200:
		status_label.text = "Pull error (%d)." % status
		return
	var parsed = JSON.parse_string(body.get_string_from_utf8())
	if not (parsed is Dictionary) or not parsed.has("files"):
		status_label.text = "No files returned."
		return
	var count := 0
	for f in parsed["files"]:
		var rel := String(f.get("path", ""))
		if rel.is_empty() or rel.begins_with("addons/zyven_sync/"):
			continue
		var full := "res://" + rel
		DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(full.get_base_dir()))
		var fh := FileAccess.open(full, FileAccess.WRITE)
		if fh:
			fh.store_string(String(f.get("content", "")))
			fh.close()
			count += 1
	get_editor_interface().get_resource_filesystem().scan()
	status_label.text = "Synced %d files!" % count

func _on_push_pressed() -> void:
	if pairing_token.is_empty():
		status_label.text = "Pair first."
		return
	var files: Array = []
	_collect_dir("res://scripts", "scripts", files)
	_collect_dir("res://scenes", "scenes", files)
	var payload := JSON.stringify({"files": files})
	var headers := ["Authorization: Bearer " + pairing_token, "Content-Type: application/json"]
	http_push.request(server_url + "/api/cli/projects/" + project_id + "/push", headers, HTTPClient.METHOD_POST, payload)
	status_label.text = "Pushing %d files..." % files.size()

func _on_push_completed(_result: int, status: int, _headers: PackedStringArray, _body: PackedByteArray) -> void:
	status_label.text = "Pushed to ZYVEN!" if status == 200 else "Push error (%d)." % status

func _collect_dir(abs_res: String, rel_prefix: String, out: Array) -> void:
	var d := DirAccess.open(abs_res)
	if d == null:
		return
	d.list_dir_begin()
	var name := d.get_next()
	while name != "":
		if not name.begins_with("."):
			var p := abs_res + "/" + name
			var r := rel_prefix + "/" + name
			if d.current_is_dir():
				_collect_dir(p, r, out)
			elif name.ends_with(".gd") or name.ends_with(".tscn") or name.ends_with(".tres") or name.ends_with(".gdshader"):
				var fh := FileAccess.open(p, FileAccess.READ)
				if fh:
					out.append({"path": r, "content": fh.get_as_text()})
					fh.close()
		name = d.get_next()
	d.list_dir_end()

func _save_config() -> void:
	var cfg := ConfigFile.new()
	cfg.set_value("zyven", "server_url", server_url)
	cfg.set_value("zyven", "pairing_token", pairing_token)
	cfg.set_value("zyven", "project_id", project_id)
	cfg.save(CONFIG_PATH)

func _load_config() -> void:
	var cfg := ConfigFile.new()
	if cfg.load(CONFIG_PATH) == OK:
		server_url = String(cfg.get_value("zyven", "server_url", server_url))
		pairing_token = String(cfg.get_value("zyven", "pairing_token", ""))
		project_id = String(cfg.get_value("zyven", "project_id", project_id))
