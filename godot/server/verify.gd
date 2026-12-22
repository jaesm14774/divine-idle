extends SceneTree
## Headless battle verifier: re-runs replay records with the game's own BattleEngine and reports the
## server-side outcome. The server trusts only this outcome; the client's claimed result is compared.
##
## Batch mode (tests, tooling):
##   godot --headless --path godot --script res://server/verify.gd -- --in=jobs.json --out=results.json
##   jobs.json: [{"id": "...", "record": <BattleEngine.replay_record()>, "mode"?: "tower|world_boss|arena", "day"?: int, "rating"?: int}]
## Poll mode (next to the API; local development only for now):
##   godot --headless --path godot --script res://server/verify.gd -- --api=http://127.0.0.1:8787 --key=<verifier key>
##   GET  /internal/jobs?limit=N   -> {"jobs": [{"id", "record"}]}
##   POST /internal/results        <- {"results": [{"id", "ok", "reason", "outcome"}]}

const MAX_TICKS: int = 20000 # 2000 s of battle time; real fights end far sooner
const POLL_IDLE_S: float = 1.0

var _api: String = ""
var _key: String = ""
var _once: bool = false


func _initialize() -> void:
	var inp: String = ""
	var out: String = ""
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--in="):
			inp = a.substr(5)
		elif a.begins_with("--out="):
			out = a.substr(6)
		elif a.begins_with("--api="):
			_api = a.substr(6).trim_suffix("/")
		elif a.begins_with("--key="):
			_key = a.substr(6)
		elif a == "--once":
			_once = true
	root.get_node("GameData").ensure_loaded()
	if not inp.is_empty():
		var raw: String = FileAccess.get_file_as_string(inp)
		var jobs = JSON.parse_string(raw)
		if not (jobs is Array):
			printerr("verify: %s is not a JSON array" % inp)
			quit(2)
			return
		var results: Array = verify_all(jobs)
		var text: String = JSON.stringify(results, "  ")
		if out.is_empty():
			print(text)
		else:
			var f := FileAccess.open(out, FileAccess.WRITE)
			f.store_string(text)
			f.close()
		var bad: int = results.filter(func(r): return not bool(r["ok"])).size()
		print("verify: %d record(s), %d rejected" % [results.size(), bad])
		quit(0)
		return
	if _api.is_empty():
		printerr("verify: give --in=<file> or --api=<url>")
		quit(2)
		return
	call_deferred("_poll_loop")


static func verify_all(jobs: Array) -> Array:
	var out: Array = []
	for j in jobs:
		out.append(verify_one(j))
	return out


## Never throws on bad input: a malformed record is simply rejected with a reason.
static func verify_one(job) -> Dictionary:
	var id: String = str(job.get("id", "")) if job is Dictionary else ""
	if job is Dictionary and str(job.get("kind", "")) == "save":
		return check_save(job)
	if not (job is Dictionary) or not (job.get("record") is Dictionary):
		return {"id": id, "ok": false, "reason": "malformed job", "outcome": {}}
	var rec: Dictionary = job["record"]
	for k in ["v", "stage", "rng", "state", "inputs", "result"]:
		if not rec.has(k):
			return {"id": id, "ok": false, "reason": "missing " + k, "outcome": {}}
	if int(rec["v"]) != BattleEngine.REPLAY_VERSION:
		return {"id": id, "ok": false, "reason": "replay version %d not supported" % int(rec["v"]), "outcome": {}}
	if not (rec["state"] is Dictionary) or not (rec["inputs"] is Array) or not (rec["result"] is Dictionary):
		return {"id": id, "ok": false, "reason": "malformed record", "outcome": {}}
	if (rec["inputs"] as Array).size() > 5000:
		return {"id": id, "ok": false, "reason": "too many inputs", "outcome": {}}
	var b := BattleEngine.replay(rec, MAX_TICKS)
	var got: Dictionary = b.outcome()
	if not bool(got["done"]):
		return {"id": id, "ok": false, "reason": "battle did not finish", "outcome": got}
	var claimed: Dictionary = rec["result"]
	var ok: bool = str(claimed.get("digest", "")) == str(got["digest"])
	var out: Dictionary = {"id": id, "ok": ok, "reason": "" if ok else "result does not match replay", "outcome": got}
	# Ranked job: the battle must be the one this mode sets up for that save on that day; the score and the
	# arena rating are worked out here, from the game's own rules, never taken from the client.
	var mode: String = str(job.get("mode", ""))
	if ok and not mode.is_empty():
		if not Ranked.MODES.has(mode):
			return {"id": id, "ok": false, "reason": "unknown mode " + mode, "outcome": got}
		var gd: Node = (Engine.get_main_loop() as SceneTree).root.get_node("GameData")
		var want: Dictionary = Ranked.setup_for(mode, rec["state"], int(job.get("day", 0)), gd)
		if int(rec["stage"]) != int(want["stage"]) or _norm(rec.get("setup", {})) != _norm(want["setup"]):
			return {"id": id, "ok": false, "reason": "battle is not the %s battle for this save" % mode, "outcome": got}
		out["score"] = Ranked.score(mode, rec["state"], got)
		if mode == "arena":
			out["rating_after"] = Ranked.arena_rating_after(int(job.get("rating", 1000)), bool(got["won"]))
	return out


## Cloud-save job: is the new revision something honest play could reach from the previous one?
static func check_save(job: Dictionary) -> Dictionary:
	var id: String = str(job.get("id", ""))
	if not (job.get("next") is Dictionary):
		return {"id": id, "ok": false, "reason": "malformed save"}
	var prev: Dictionary = job["prev"] if job.get("prev") is Dictionary else {}
	var gd: Node = (Engine.get_main_loop() as SceneTree).root.get_node("GameData")
	var r: Dictionary = SaveCheck.check(prev, job["next"], int(job.get("elapsed_ms", 0)), gd)
	return {"id": id, "ok": bool(r["ok"]), "reason": "; ".join(PackedStringArray(r["reasons"]))}


static func _norm(v) -> String:
	return JSON.stringify(JSON.parse_string(JSON.stringify(v)), "", true)


func _poll_loop() -> void:
	while true:
		var res: Dictionary = await _request(HTTPClient.METHOD_GET, "/internal/jobs?limit=20", "")
		var jobs: Array = []
		if int(res.get("code", 0)) == 200 and res.get("body") is Dictionary:
			jobs = res["body"].get("jobs", [])
		if not jobs.is_empty():
			var results: Array = verify_all(jobs)
			await _request(HTTPClient.METHOD_POST, "/internal/results", JSON.stringify({"results": results}))
			print("verify: %d job(s) done" % results.size())
		elif _once:
			quit(0)
			return
		else:
			await create_timer(POLL_IDLE_S).timeout


func _request(method: int, path: String, body: String) -> Dictionary:
	var req := HTTPRequest.new()
	root.add_child(req)
	var headers := PackedStringArray(["Content-Type: application/json", "Authorization: Bearer " + _key])
	var err: Error = req.request(_api + path, headers, method, body)
	if err != OK:
		req.queue_free()
		return {"code": 0}
	var r: Array = await req.request_completed
	req.queue_free()
	var text: String = (r[3] as PackedByteArray).get_string_from_utf8()
	return {"code": int(r[1]), "body": JSON.parse_string(text) if not text.is_empty() else null}
