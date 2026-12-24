import { buildZipBuffer } from './godotGenerator.ts';
import { writeWorkspaceFile } from './workspace.ts';

export const GODOT_MOBILE_PLUGIN_FILES = (defaultServerUrl: string, defaultProjectId: string) => [
  {
    path: 'addons/zyven_sync/plugin.cfg',
    content: `[plugin]

name="ZYVEN AI Sync (Godot 4.8 Mobile)"
description="Connects Godot 4.8 on Android directly to ZYVEN AI Studio via short pairing code for live Pull/Push sync of scenes, scripts, shaders, images, and 3D GLB assets."
author="ZYVEN AI Studio"
version="1.2.0"
script="zyven_sync.gd"
`,
  },
  {
    path: 'addons/zyven_sync/icon.svg',
    content: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">
  <rect width="64" height="64" rx="14" fill="#1F1E1C"/>
  <path d="M18 22h28l-20 20h20" fill="none" stroke="#D97757" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`,
  },
  {
    path: 'addons/zyven_sync/zyven_sync.gd',
    content: `@tool
extends EditorPlugin
## ZYVEN AI Studio Sync Plugin — Compatible with Godot 4.3 through 4.8 (Android & Desktop)

const CONFIG_PATH := "res://addons/zyven_sync/config.cfg"

var dock: VBoxContainer
var url_edit: LineEdit
var code_edit: LineEdit
var status_label: Label
var http_pull: HTTPRequest
var http_push: HTTPRequest

var server_url: String = "${defaultServerUrl}"
var pairing_token: String = ""
var project_id: String = "${defaultProjectId}"

func _enter_tree() -> void:
\t_load_config()
\t_build_dock()
\tadd_control_to_dock(DOCK_SLOT_RIGHT_UL, dock)

func _exit_tree() -> void:
\tif dock:
\t\tremove_control_from_docks(dock)
\t\tdock.queue_free()

func _build_dock() -> void:
\tdock = VBoxContainer.new()
\tdock.name = "ZYVEN Sync"
\tdock.custom_minimum_size = Vector2(210, 0)

\tvar title := Label.new()
\ttitle.text = "ZYVEN AI (Godot 4.8)"
\tdock.add_child(title)

\turl_edit = LineEdit.new()
\turl_edit.placeholder_text = "https://your-zyven-url"
\turl_edit.text = server_url
\tdock.add_child(url_edit)

\tcode_edit = LineEdit.new()
\tcode_edit.placeholder_text = "Pairing code (e.g. ZYV-48K)"
\tcode_edit.text = pairing_token
\tdock.add_child(code_edit)

\tvar pair_btn := Button.new()
\tpair_btn.text = "Pair with Code"
\tpair_btn.pressed.connect(_on_pair_pressed)
\tdock.add_child(pair_btn)

\tvar pull_btn := Button.new()
\tpull_btn.text = "Pull AI Files"
\tpull_btn.pressed.connect(_on_pull_pressed)
\tdock.add_child(pull_btn)

\tvar push_btn := Button.new()
\tpush_btn.text = "Push Mobile Changes"
\tpush_btn.pressed.connect(_on_push_pressed)
\tdock.add_child(push_btn)

\tstatus_label = Label.new()
\tstatus_label.text = "Ready to pair."
\tstatus_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
\tdock.add_child(status_label)

\thttp_pull = HTTPRequest.new()
\thttp_pull.request_completed.connect(_on_pull_completed)
\tdock.add_child(http_pull)

\thttp_push = HTTPRequest.new()
\thttp_push.request_completed.connect(_on_push_completed)
\tdock.add_child(http_push)

func _on_pair_pressed() -> void:
\tserver_url = url_edit.text.strip_edges().trim_suffix("/")
\tvar code := code_edit.text.strip_edges().to_upper()
\tif server_url.is_empty() or code.is_empty():
\t\tstatus_label.text = "Enter both URL and code."
\t\treturn
\tvar req := HTTPRequest.new()
\tdock.add_child(req)
\treq.request_completed.connect(func(_r, status, _h, body):
\t\tif status == 200:
\t\t\tvar data = JSON.parse_string(body.get_string_from_utf8())
\t\t\tif data is Dictionary and data.has("token"):
\t\t\t\tpairing_token = String(data["token"])
\t\t\t\tproject_id = String(data.get("activeProjectId", project_id))
\t\t\t\t_save_config()
\t\t\t\tstatus_label.text = "Paired! Tap Pull AI Files."
\t\t\telse:
\t\t\t\tstatus_label.text = "Invalid pair response."
\t\telse:
\t\t\tstatus_label.text = "Pair failed (%d)." % status
\t\treq.queue_free()
\t)
\tvar body := JSON.stringify({"code": code, "deviceLabel": "Godot 4.8 Mobile"})
\treq.request(server_url + "/api/cli/pair/redeem", ["Content-Type: application/json"], HTTPClient.METHOD_POST, body)

func _on_pull_pressed() -> void:
\tif pairing_token.is_empty():
\t\tstatus_label.text = "Pair first with your 6-char code."
\t\treturn
\tstatus_label.text = "Pulling from ZYVEN..."
\tvar headers := ["Authorization: Bearer " + pairing_token]
\tvar q := server_url + "/api/cli/projects/" + project_id + "/pull"
\thttp_pull.request(q, headers, HTTPClient.METHOD_GET)

func _on_pull_completed(_result: int, status: int, _headers: PackedStringArray, body: PackedByteArray) -> void:
\tif status != 200:
\t\tstatus_label.text = "Pull error (%d)." % status
\t\treturn
\tvar parsed = JSON.parse_string(body.get_string_from_utf8())
\tif not (parsed is Dictionary) or not parsed.has("files"):
\t\tstatus_label.text = "No files returned."
\t\treturn
\tvar count := 0
\tfor f in parsed["files"]:
\t\tvar rel := String(f.get("path", ""))
\t\tif rel.is_empty() or rel.begins_with("addons/zyven_sync/"):
\t\t\tcontinue
\t\tvar full := "res://" + rel
\t\tDirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(full.get_base_dir()))
\t\tvar fh := FileAccess.open(full, FileAccess.WRITE)
\t\tif fh:
\t\t\tfh.store_string(String(f.get("content", "")))
\t\t\tfh.close()
\t\t\tcount += 1
\tget_editor_interface().get_resource_filesystem().scan()
\tstatus_label.text = "Synced %d files!" % count

func _on_push_pressed() -> void:
\tif pairing_token.is_empty():
\t\tstatus_label.text = "Pair first."
\t\treturn
\tvar files: Array = []
\t_collect_dir("res://scripts", "scripts", files)
\t_collect_dir("res://scenes", "scenes", files)
\tvar payload := JSON.stringify({"files": files})
\tvar headers := ["Authorization: Bearer " + pairing_token, "Content-Type: application/json"]
\thttp_push.request(server_url + "/api/cli/projects/" + project_id + "/push", headers, HTTPClient.METHOD_POST, payload)
\tstatus_label.text = "Pushing %d files..." % files.size()

func _on_push_completed(_result: int, status: int, _headers: PackedStringArray, _body: PackedByteArray) -> void:
\tstatus_label.text = "Pushed to ZYVEN!" if status == 200 else "Push error (%d)." % status

func _collect_dir(abs_res: String, rel_prefix: String, out: Array) -> void:
\tvar d := DirAccess.open(abs_res)
\tif d == null:
\t\treturn
\td.list_dir_begin()
\tvar name := d.get_next()
\twhile name != "":
\t\tif not name.begins_with("."):
\t\t\tvar p := abs_res + "/" + name
\t\t\tvar r := rel_prefix + "/" + name
\t\t\tif d.current_is_dir():
\t\t\t\t_collect_dir(p, r, out)
\t\t\telif name.ends_with(".gd") or name.ends_with(".tscn") or name.ends_with(".tres") or name.ends_with(".gdshader"):
\t\t\t\tvar fh := FileAccess.open(p, FileAccess.READ)
\t\t\t\tif fh:
\t\t\t\t\tout.append({"path": r, "content": fh.get_as_text()})
\t\t\t\t\tfh.close()
\t\tname = d.get_next()
\td.list_dir_end()

func _save_config() -> void:
\tvar cfg := ConfigFile.new()
\tcfg.set_value("zyven", "server_url", server_url)
\tcfg.set_value("zyven", "pairing_token", pairing_token)
\tcfg.set_value("zyven", "project_id", project_id)
\tcfg.save(CONFIG_PATH)

func _load_config() -> void:
\tvar cfg := ConfigFile.new()
\tif cfg.load(CONFIG_PATH) == OK:
\t\tserver_url = String(cfg.get_value("zyven", "server_url", server_url))
\t\tpairing_token = String(cfg.get_value("zyven", "pairing_token", ""))
\t\tproject_id = String(cfg.get_value("zyven", "project_id", project_id))
`,
  },
  {
    path: 'addons/zyven_sync/README_MOBILE.md',
    content: `# ZYVEN AI ↔ Godot 4.8 Mobile Setup (Android)

1. Unzip \`addons/zyven_sync\` into your Godot 4.8 mobile project root folder.
2. Open the project in Godot 4.8 Android → **Project → Project Settings → Plugins**.
3. Enable **ZYVEN AI Sync (Godot 4.8 Mobile)**.
4. Open the **ZYVEN Sync** dock, enter your ZYVEN URL and the 6-character pairing code (e.g. \`ZYV-48K\`) from **Godot 4.8 & Termux**.
5. Tap **Pair with Code**, then **Pull AI Files** to bring every scene, script, shader, image, and 3D \`.glb\` asset right into your phone!
`,
  },
];

export function buildGodotMobilePluginZip(serverUrl: string, projectId = ''): Buffer {
  return buildZipBuffer(GODOT_MOBILE_PLUGIN_FILES(serverUrl, projectId));
}

export function installGodotMobilePluginIntoProject(projectId: string, serverUrl: string): string[] {
  const files = GODOT_MOBILE_PLUGIN_FILES(serverUrl, projectId);
  for (const f of files) {
    writeWorkspaceFile(projectId, f.path, f.content, { agentId: 'release-manager', createCheckpoint: false });
  }
  return files.map((f) => f.path);
}

export function buildTermuxInstallScript(serverUrl: string): string {
  const base = serverUrl.replace(/\/$/, '');
  return `#!/usr/bin/env sh
set -e
echo "Installing ZYVEN CLI for Termux..."
mkdir -p "$HOME/.zyven" "$PREFIX/bin"
curl -fsSL "${base}/api/cli/zyven-cli.mjs" -o "$HOME/.zyven/zyven-cli.mjs"
cat > "$PREFIX/bin/zyven" <<'EOF'
#!/usr/bin/env sh
exec node "$HOME/.zyven/zyven-cli.mjs" "$@"
EOF
chmod +x "$PREFIX/bin/zyven"
echo "Done! Next step: zyven pair-code ${base} <YOUR-6-CHAR-CODE>"
`;
}
