extends Node
## Cloud client for the Divine Idle API (server/): anonymous account, cloud save with revisions, and
## ranked matches played with a server seed and verified server-side. Offline-first: with no API address
## configured (the default until the owner decides to launch), every call returns {"ok": false, "offline": true}
## and the game plays exactly as before.
## Address: project setting "divine_idle/cloud/api_base", or set_api_base() (tests, settings screen).

signal status_changed(text: String)
signal ranked_result(match_id: String, result: Dictionary)

const TIMEOUT_S: float = 15.0

var api_base: String = ""
var account_id: String = ""
var revision: int = 0
var cfg_path: String = "user://cloud.cfg"
var _token: String = ""


func _ready() -> void:
	api_base = str(ProjectSettings.get_setting("divine_idle/cloud/api_base", ""))
	_load_cfg()
	var gs: Node = get_node_or_null("/root/GameSession")
	if gs != null:
		gs.ranked_battle_finished.connect(func(mid: String, rec: Dictionary): submit_result(mid, rec))


func enabled() -> bool:
	return not api_base.is_empty()


func set_api_base(url: String, config_path: String = "") -> void:
	api_base = url.rstrip("/")
	if not config_path.is_empty():
		cfg_path = config_path
	_load_cfg()


func status_text() -> String:
	if not enabled():
		return "離線（雲端尚未開放）"
	if _token.is_empty():
		return "雲端：尚未建立帳號"
	return "雲端：已連線（存檔第 %d 版）" % revision


## Creates the anonymous account on first use. The token stays on this device only.
func ensure_account() -> Dictionary:
	if not enabled():
		return {"ok": false, "offline": true}
	if not _token.is_empty():
		return {"ok": true}
	var r: Dictionary = await _call(HTTPClient.METHOD_POST, "/v1/account", null, false)
	if int(r["code"]) != 201:
		return {"ok": false, "msg": "建立雲端帳號失敗"}
	account_id = str(r["body"]["account_id"])
	_token = str(r["body"]["token"])
	_save_cfg()
	status_changed.emit(status_text())
	return {"ok": true}


## Uploads the current game state. On a revision conflict (another device saved in between) nothing is
## overwritten: the result carries the server's revision and the caller decides (pull or force).
func push_save(force: bool = false) -> Dictionary:
	var acc: Dictionary = await ensure_account()
	if not bool(acc["ok"]):
		return acc
	var gs: Node = get_node("/root/GameSession")
	var saved: Dictionary = JSON.parse_string(gs.export_save_json())
	var base: int = revision
	if force:
		var cur: Dictionary = await _call(HTTPClient.METHOD_GET, "/v1/save", null, true)
		if int(cur["code"]) == 200:
			base = int(cur["body"].get("revision", 0))
	var r: Dictionary = await _call(HTTPClient.METHOD_PUT, "/v1/save", {"base_revision": base, "save": saved}, true)
	if int(r["code"]) == 409:
		return {"ok": false, "conflict": true, "revision": int(r["body"].get("revision", 0)), "msg": "另一台裝置已經存過新的進度"}
	if int(r["code"]) != 200:
		return {"ok": false, "msg": "雲端存檔失敗（%d）" % int(r["code"])}
	revision = int(r["body"]["revision"])
	_save_cfg()
	status_changed.emit(status_text())
	return {"ok": true, "revision": revision, "saved": saved}


## Downloads the cloud save (does not apply it; see apply_cloud_save).
func pull_save() -> Dictionary:
	var acc: Dictionary = await ensure_account()
	if not bool(acc["ok"]):
		return acc
	var r: Dictionary = await _call(HTTPClient.METHOD_GET, "/v1/save", null, true)
	if int(r["code"]) != 200:
		return {"ok": false, "msg": "讀取雲端存檔失敗"}
	return {"ok": true, "revision": int(r["body"].get("revision", 0)), "check": r["body"].get("check"), "save": r["body"].get("save")}


func apply_cloud_save(pulled: Dictionary) -> Dictionary:
	if not (pulled.get("save") is Dictionary):
		return {"ok": false, "msg": "雲端沒有存檔"}
	var res: Dictionary = get_node("/root/GameSession").import_web_save_json(JSON.stringify(pulled["save"], "", true, true))
	if bool(res["ok"]):
		revision = int(pulled["revision"])
		_save_cfg()
	return res


## Ranked: upload the save, take a match ticket, and start the battle from exactly that save with the
## server's seed. When the battle ends GameSession emits ranked_battle_finished and we submit it.
func start_ranked(mode: String) -> Dictionary:
	var up: Dictionary = await push_save()
	if not bool(up["ok"]):
		return up
	var m: Dictionary = await _call(HTTPClient.METHOD_POST, "/v1/match", {"mode": mode}, true)
	if int(m["code"]) != 201:
		return {"ok": false, "msg": str(m["body"].get("error", "無法開始排行戰")) if m["body"] is Dictionary else "無法開始排行戰"}
	return get_node("/root/GameSession").start_ranked_online(m["body"], up["saved"])


func submit_result(match_id: String, record: Dictionary) -> Dictionary:
	if not enabled():
		return {"ok": false, "offline": true}
	var r: Dictionary = await _call(HTTPClient.METHOD_POST, "/v1/match/%s/result" % match_id, {"record": record}, true)
	var out: Dictionary = {"ok": int(r["code"]) == 202, "code": int(r["code"]), "body": r["body"]}
	ranked_result.emit(match_id, out)
	return out


func match_status(match_id: String) -> Dictionary:
	var r: Dictionary = await _call(HTTPClient.METHOD_GET, "/v1/match/%s" % match_id, null, true)
	return r["body"] if r["body"] is Dictionary else {}


func token_for_tests() -> String:
	return _token


func _call(method: int, path: String, body, auth: bool) -> Dictionary:
	var req := HTTPRequest.new()
	req.timeout = TIMEOUT_S
	add_child(req)
	var headers: PackedStringArray = ["content-type: application/json"]
	if auth:
		headers.append("authorization: Bearer " + _token)
	var err: Error = req.request(api_base + path, headers, method, "" if body == null else JSON.stringify(body, "", true, true)) # full precision: replays must see the same floats
	if err != OK:
		req.queue_free()
		return {"code": 0, "body": null}
	var res: Array = await req.request_completed
	req.queue_free()
	var text: String = (res[3] as PackedByteArray).get_string_from_utf8()
	return {"code": int(res[1]), "body": JSON.parse_string(text) if not text.is_empty() else null}


func _load_cfg() -> void:
	var c := ConfigFile.new()
	if c.load(cfg_path) == OK and str(c.get_value("cloud", "api", "")) == api_base:
		account_id = str(c.get_value("cloud", "account", ""))
		_token = str(c.get_value("cloud", "token", ""))
		revision = int(c.get_value("cloud", "revision", 0))
	else:
		account_id = ""
		_token = ""
		revision = 0


func _save_cfg() -> void:
	var c := ConfigFile.new()
	c.set_value("cloud", "api", api_base)
	c.set_value("cloud", "account", account_id)
	c.set_value("cloud", "token", _token)
	c.set_value("cloud", "revision", revision)
	c.save(cfg_path)
