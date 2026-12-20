extends Node
## Native Local Asset Pack & Delta-Patch Manager.
## Solves the Web CDN streaming cost ceiling: native clients install once locally and only
## download/mount changed packs (.pck) or changed files verified by SHA-256.

const PACK_MANIFEST_PATH: String = "res://data/asset_packs.json"

var manifest: Dictionary = {}
var mounted_pcks: Array[String] = []


func _ready() -> void:
	load_manifest()


func load_manifest() -> Dictionary:
	if not FileAccess.file_exists(PACK_MANIFEST_PATH):
		manifest = {}
		return manifest
	var parsed = JSON.parse_string(FileAccess.get_file_as_string(PACK_MANIFEST_PATH))
	manifest = parsed if parsed is Dictionary else {}
	return manifest


func get_summary() -> Dictionary:
	if manifest.is_empty():
		load_manifest()
	var packs: Array = manifest.get("packs", [])
	return {
		"deliveryModel": str(manifest.get("deliveryModel", "local-pck-delta")),
		"packCount": packs.size(),
		"totalFiles": int(manifest.get("totalFiles", 0)),
		"totalBytes": int(manifest.get("totalBytes", 0)),
		"overallHash": str(manifest.get("overallHash", "")),
		"mountedPcks": mounted_pcks.size(),
	}


func verify_local_pack(pack_id: String, check_hashes: bool = false) -> Dictionary:
	if manifest.is_empty():
		load_manifest()
	var target_pack: Dictionary = {}
	for p in manifest.get("packs", []):
		if str(p.get("id", "")) == pack_id:
			target_pack = p
			break
	if target_pack.is_empty():
		return {"ok": false, "missing": [], "mismatched": [], "checked": 0}

	var missing: Array = []
	var mismatched: Array = []
	var checked: int = 0
	for entry in target_pack.get("files", []):
		var path: String = str(entry.get("path", ""))
		checked += 1
		if not FileAccess.file_exists(path):
			missing.append(path)
			continue
		if check_hashes:
			var expected: String = str(entry.get("sha256", ""))
			if not expected.is_empty():
				var actual: String = _sha256_file(path)
				if actual != expected:
					mismatched.append(path)
	return {
		"ok": missing.is_empty() and mismatched.is_empty(),
		"packId": pack_id,
		"checked": checked,
		"missing": missing,
		"mismatched": mismatched,
	}


func compute_delta(remote_manifest: Dictionary) -> Dictionary:
	## Computes the exact minimal delta download required between local installed packs
	## and a newer remote manifest (only changed files / packs are transferred).
	if manifest.is_empty():
		load_manifest()
	var local_files: Dictionary = {}
	for p in manifest.get("packs", []):
		for f in p.get("files", []):
			local_files[str(f["rel"])] = str(f["sha256"])

	var changed_files: Array = []
	var changed_packs: Dictionary = {}
	var delta_bytes: int = 0
	var full_bytes: int = 0

	for rp in remote_manifest.get("packs", []):
		var pid: String = str(rp.get("id", ""))
		for rf in rp.get("files", []):
			var rel: String = str(rf.get("rel", ""))
			var b: int = int(rf.get("bytes", 0))
			full_bytes += b
			if str(local_files.get(rel, "")) != str(rf.get("sha256", "")):
				changed_files.append(rf)
				changed_packs[pid] = true
				delta_bytes += b

	var savings_pct: float = 0.0 if full_bytes <= 0 else (1.0 - float(delta_bytes) / float(full_bytes)) * 100.0
	return {
		"changedFiles": changed_files,
		"changedPacks": changed_packs.keys(),
		"deltaBytes": delta_bytes,
		"fullBytes": full_bytes,
		"bandwidthSavedPct": savings_pct,
	}


func mount_pck(pck_path: String) -> bool:
	if not FileAccess.file_exists(pck_path):
		return false
	var ok: bool = ProjectSettings.load_resource_pack(pck_path, true)
	if ok and not (pck_path in mounted_pcks):
		mounted_pcks.append(pck_path)
	return ok


func _sha256_file(path: String) -> String:
	var ctx := HashingContext.new()
	ctx.start(HashingContext.HASH_SHA256)
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return ""
	while not f.eof_reached():
		var chunk: PackedByteArray = f.get_buffer(65536)
		if chunk.size() > 0:
			ctx.update(chunk)
	f.close()
	return ctx.finish().hex_encode()
