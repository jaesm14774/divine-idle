extends Node
## Live GameSession autoload: owns GameState, DeterministicRng, active BattleEngine,
## progression, gacha, gear, rebirth, daily tasks, and challenge modes (Tower/Dungeon/WorldBoss/Arena).

signal state_changed
signal battle_events_emitted(events: Array)
signal battle_restarted(battle: BattleEngine)
signal stage_finished(won: bool, stage: int, summary: String)
signal challenge_finished(result: Dictionary)
signal offline_reward_ready(reward: Dictionary)
signal notice_pushed(msg: String)
## A ranked battle played with a server-issued seed has ended; the cloud client submits its record.
signal ranked_battle_finished(match_id: String, record: Dictionary)

const STEP_S: float = 0.1

var state: Dictionary = {}
var rng: DeterministicRng
## Set only while start_ranked_online starts a ranked mode: {match_id, rng, day, saved}.
var _ranked_ticket: Dictionary = {}
var battle: BattleEngine
var last_report: Dictionary = {}
var offline_reward: Dictionary = {}

var game_speed: float = 1.0
var ring_slow: bool = false ## true while the divine-skill timing ring is open: simulation crawls instead of the whole engine
var save_path: String = SaveManager.SAVE_PATH ## overridable so tools/tests never touch the player's real save
var auto_cast: bool = true
var auto_ult: bool = false
var active_challenge: Dictionary = {} # {mode, label, on_end_meta}

## Presentation only: real seconds the simulation still waits so the arena can finish showing what just
## happened (killing blow, wave intro, result). Fight rules and results are unaffected.
var hold_s: float = 0.0
## Presentation only: extra slow factor (e.g. while the divine skill is waiting for a tap).
var focus_slow: float = 1.0

var _acc: float = 0.0
var _seen_events: int = 0
var _autosave_acc: float = 0.0
var _booted: bool = false


func _ready() -> void:
	boot_session()


func now_ms() -> int:
	return int(Time.get_unix_time_from_system() * 1000.0)


func boot_session(custom_path: String = "") -> void:
	if custom_path.is_empty():
		custom_path = save_path
	GameData.ensure_loaded()
	var now: int = now_ms()
	var existed: bool = FileAccess.file_exists(custom_path)
	state = SaveManager.load_from_disk(now, 20261114, custom_path)
	rng = DeterministicRng.new(int(state.get("rngState", 20261114)))
	_roll_daily(now)
	_sync_unlocks()
	_settle_abandoned_horde()
	if existed:
		offline_reward = _settle_offline(now)
		if not offline_reward.is_empty():
			offline_reward_ready.emit(offline_reward)
	if not SaveManager.last_notice.is_empty():
		notice_pushed.emit(SaveManager.last_notice)
	_start_campaign_battle()
	_booted = true
	state_changed.emit()


func _process(delta: float) -> void:
	if not _booted or battle == null:
		return
	advance_simulation(delta)
	_autosave_acc += delta
	if _autosave_acc >= 15.0:
		_autosave_acc = 0.0
		save_now()


func _notification(what: int) -> void:
	if what == NOTIFICATION_WM_CLOSE_REQUEST and _booted:
		save_now()


func save_now(path: String = "") -> bool:
	if state.is_empty() or rng == null:
		return false
	if path.is_empty():
		path = save_path
	state["savedAt"] = maxi(int(state.get("savedAt", 0)), now_ms())
	state["rngState"] = rng.state
	return SaveManager.save_to_disk(state, path)


func import_web_save_json(raw_json: String) -> Dictionary:
	var now: int = now_ms()
	var imported: Dictionary = SaveManager.deserialize_state(raw_json, now)
	if imported.is_empty():
		return {"ok": false, "msg": "存檔 JSON 無效或版本不支援"}
	state = imported
	rng = DeterministicRng.new(int(state.get("rngState", 20261114)))
	active_challenge.clear()
	_roll_daily(now)
	_sync_unlocks()
	_start_campaign_battle()
	save_now()
	state_changed.emit()
	return {"ok": true, "msg": "已匯入 SAVE_VERSION=%d 存檔（第 %d 關）" % [SaveManager.SAVE_VERSION, int(state["stage"])]}


func export_save_json() -> String:
	state["savedAt"] = maxi(int(state.get("savedAt", 0)), now_ms())
	state["rngState"] = rng.state
	return SaveManager.serialize_state(state)


func hold(seconds: float) -> void:
	hold_s = maxf(hold_s, seconds)


## Hands new battle events to the arena and HUD. Called every frame, also during a hold, because a cast the
## player triggers by hand happens between two steps and must not show its result before its animation.
func flush_events() -> void:
	if battle != null and battle.events.size() > _seen_events:
		var fresh: Array = battle.events.slice(_seen_events)
		_seen_events = battle.events.size()
		battle_events_emitted.emit(fresh)


func advance_simulation(real_dt: float) -> void:
	flush_events()
	if hold_s > 0.0:
		hold_s = maxf(0.0, hold_s - real_dt)
		return
	_acc += minf(real_dt, 0.5) * game_speed * (0.05 if ring_slow else focus_slow)
	var guard: int = 0
	while _acc >= STEP_S and guard < 120:
		_acc -= STEP_S
		guard += 1
		step_once()
		if hold_s > 0.0:
			_acc = 0.0
			break


func step_once() -> void:
	if battle == null:
		return
	if battle.auto_cast != auto_cast:
		battle.input("auto_cast", auto_cast)
	if battle.auto_ult != auto_ult:
		battle.input("auto_ult", auto_ult)
	battle.step(STEP_S)
	state["playMs"] = int(state.get("playMs", 0)) + int(STEP_S * 1000.0)
	# 天命符 trickle while playing, at the offline rate: being at the screen must never earn fewer summons than
	# being away, and a player parked at a wall keeps getting new gods to try (playtest: 0 tickets for 6 hours).
	var t_rate: float = float(GameData.balance.get("offlineTicketPerHour", 0.5))
	# Stuck on one wall for 30+ minutes of play: summons come three times as fast, so new gods keep arriving to
	# try against it (playtest round 2: 8-12 of 36 gods owned after 8 hours).
	if int(state.get("playMs", 0)) - int(state.get("frontierMs", 0)) > 1_800_000:
		t_rate *= float(GameData.balance.get("stuckTicketMult", 3.0))
	var tf: float = float(state.get("ticketFrac", 0.0)) + t_rate * STEP_S / 3600.0
	if tf >= 1.0:
		state["ticket"] = int(state["ticket"]) + 1
		tf -= 1.0
	state["ticketFrac"] = tf

	# Collect kill rewards during campaign
	if active_challenge.is_empty() and not battle.pending_kills.is_empty():
		for k in battle.pending_kills:
			_on_campaign_kill(k)
		battle.pending_kills.clear()
	else:
		battle.pending_kills.clear()

	flush_events()

	if battle.done:
		if not active_challenge.is_empty():
			_finish_challenge()
		else:
			_finish_campaign_battle()


## A loss pauses 自動推關 so the team farms the stage below. It used to stay off until the player came back,
## so a night away made no progress (playtest round 2). Now the wall is tried again after 10 minutes of play
## or once team power is up 10%. A pause the player set with the 自動推關 button is left alone.
const RETRY_MS: int = 600_000


func _maybe_retry_frontier() -> void:
	var pr: Dictionary = state.get("pushRetry", {})
	if pr.is_empty() or bool(state.get("autoPush", true)):
		return
	var waited: bool = int(state.get("playMs", 0)) - int(pr.get("at", 0)) >= RETRY_MS
	var stronger: bool = float(Formulas.team_power(state)) >= float(pr.get("power", 0)) * 1.10
	if waited or stronger:
		state["autoPush"] = true
		state.erase("pushRetry")


func _start_campaign_battle() -> void:
	battle = BattleEngine.new(state, int(state.get("stage", 1)), rng)
	battle.input("auto_cast", auto_cast)
	battle.input("auto_ult", auto_ult)
	_seen_events = 0
	battle_restarted.emit(battle)


func _on_campaign_kill(k: Dictionary) -> void:
	var stg: int = int(state["stage"])
	var g: int = Formulas.gold_per_kill(state, stg)
	state["gold"] = float(state["gold"]) + float(g)
	state["stats"]["kills"] = int(state["stats"].get("kills", 0)) + 1
	if bool(k.get("boss", false)):
		state["stats"]["bossKills"] = int(state["stats"].get("bossKills", 0)) + 1
	var eid: String = str(k.get("id", ""))
	if not eid.is_empty():
		state["bestiary"][eid] = int(state["bestiary"].get(eid, 0)) + 1
	_track_daily("kill", 1)
	if rng.next_float() < float(GameData.balance.get("gearDropChance", 0.05)):
		_grant_random_gear(stg)


func _finish_campaign_battle() -> void:
	last_report = battle.build_report()
	var stg: int = int(state["stage"])
	var summary: String = ""
	if battle.won:
		var dew_gain: int = Formulas.dew_per_win(stg)
		state["dew"] = float(state["dew"]) + float(dew_gain)
		var first_clear: bool = stg > int(state["maxCleared"])
		if stg > int(state["cleared"]):
			state["cleared"] = stg
		if first_clear:
			state["maxCleared"] = stg
			if stg % 5 == 0:
				state["ticket"] = int(state["ticket"]) + 1
				summary = "首通第 %d 關！仙露 +%d、天命符 +1" % [stg, dew_gain]
			else:
				summary = "首通第 %d 關！仙露 +%d" % [stg, dew_gain]
			# Record 前世之路 minimum clearing power
			var pwr: int = Formulas.team_power(state)
			var path_map: Dictionary = state["prestige"].get("path", {})
			var key: String = str(stg)
			if not path_map.has(key) or pwr < int(path_map[key]):
				path_map[key] = pwr
			state["prestige"]["path"] = path_map
		else:
			summary = "擊破第 %d 關！仙露 +%d" % [stg, dew_gain]

		_track_daily("stage", 1)
		_sync_unlocks()
		if stg >= int(state["cleared"]):
			state["frontierMs"] = int(state.get("playMs", 0))
		_maybe_retry_frontier()
		if bool(state.get("autoPush", true)) and stg <= int(state["cleared"]):
			state["stage"] = stg + 1
	else:
		# 前世之路 check: auto-pass if re-climbing previously cleared stage with >= recorded power
		var path_map: Dictionary = state["prestige"].get("path", {})
		var key: String = str(stg)
		if stg <= int(state["maxCleared"]) and path_map.has(key) and Formulas.team_power(state) >= int(path_map[key]):
			state["cleared"] = maxi(int(state["cleared"]), stg)
			if bool(state.get("autoPush", true)):
				state["stage"] = stg + 1
			summary = "前世之路：戰力達前世水準，直接突破第 %d 關！" % stg
		else:
			# Step back one stage to farm, but never slide far below the best clear: a close loss on a stage
			# already beaten used to cascade (playtest: 60 → 49 over an hour of idling).
			var floor_stage: int = maxi(1, int(state["cleared"]) - 2)
			if stg > floor_stage:
				state["stage"] = stg - 1
				summary = "第 %d 關受阻，已退回前關歷練" % stg
			else:
				summary = "第 %d 關受阻，留在此關繼續歷練" % stg
			if stg > 1:
				state["autoPush"] = false
				# Paused by a loss, not by the player: it resumes by itself (see _maybe_retry_frontier).
				if stg > int(state["cleared"]):
					state["pushRetry"] = {"at": int(state.get("playMs", 0)), "power": Formulas.team_power(state)}

	_note_campaign_result(battle.won, stg)
	stage_finished.emit(battle.won, stg, summary)
	_start_campaign_battle()
	state_changed.emit()


# ---------------- Hero Growth & Team Management ----------------

func level_up_hero(hero_id: String, times: int = 1) -> Dictionary:
	var h: Dictionary = state["heroes"].get(hero_id, {})
	if h.is_empty():
		return {"ok": false, "msg": "尚未獲得此神明"}
	var cap: int = Formulas.rank_level_cap(int(h["rank"]))
	var count: int = 0
	for _i in range(times):
		if int(h["level"]) >= cap:
			break
		var cost: int = Formulas.level_cost(int(h["level"]))
		if float(state["gold"]) < float(cost):
			break
		state["gold"] = float(state["gold"]) - float(cost)
		h["level"] = int(h["level"]) + 1
		h["investedGold"] = int(h.get("investedGold", 0)) + cost
		count += 1
	if count == 0:
		return {"ok": false, "msg": "已達境界等級上限，請先突破" if int(h["level"]) >= cap else "靈石不足"}
	_track_daily("levelup", count)
	state_changed.emit()
	return {"ok": true, "count": count, "msg": "升級 +%d（Lv.%d）" % [count, int(h["level"])]}


func rank_up_hero(hero_id: String) -> Dictionary:
	var h: Dictionary = state["heroes"].get(hero_id, {})
	if h.is_empty():
		return {"ok": false, "msg": "尚未獲得此神明"}
	var rank: int = int(h["rank"])
	if rank >= 9:
		return {"ok": false, "msg": "已達最高境界"}
	if int(h["level"]) < Formulas.rank_level_cap(rank):
		return {"ok": false, "msg": "需先升至等級上限 Lv.%d" % Formulas.rank_level_cap(rank)}
	var cost: int = Formulas.rank_cost_dew(rank)
	if float(state["dew"]) < float(cost):
		return {"ok": false, "msg": "仙露不足（需 %d）" % cost}
	state["dew"] = float(state["dew"]) - float(cost)
	h["rank"] = rank + 1
	h["investedDew"] = int(h.get("investedDew", 0)) + cost
	_track_daily("levelup", 1)
	state_changed.emit()
	return {"ok": true, "msg": "境界突破至 %d 階！" % int(h["rank"])}


func star_up_hero(hero_id: String) -> Dictionary:
	var h: Dictionary = state["heroes"].get(hero_id, {})
	if h.is_empty():
		return {"ok": false, "msg": "尚未獲得此神明"}
	var star: int = int(h["star"])
	var costs: Array = GameData.balance.get("starShards", [10, 20, 40, 80, 160])
	if star >= costs.size():
		return {"ok": false, "msg": "已滿 5 星"}
	var need: int = int(costs[star])
	if int(h["shards"]) < need:
		return {"ok": false, "msg": "魂魄碎片不足（%d/%d）" % [int(h["shards"]), need]}
	h["shards"] = int(h["shards"]) - need
	h["star"] = star + 1
	_track_daily("levelup", 1)
	state_changed.emit()
	return {"ok": true, "msg": "升星成功！現為 %d★" % int(h["star"])}


func set_formation(fid: String) -> Dictionary:
	var fm: Dictionary = GameData.formation_of(fid)
	if fm.is_empty():
		return {"ok": false, "msg": "未知陣法"}
	var req: int = int(fm.get("unlock", 0))
	if int(state.get("maxCleared", 0)) < req:
		return {"ok": false, "msg": "需通關第 %d 關解鎖 %s" % [req, str(fm.get("name", fid))]}
	state["formation"] = str(fm["id"])
	if active_challenge.is_empty():
		_start_campaign_battle()
	state_changed.emit()
	return {"ok": true, "msg": "已切換陣法：%s" % str(fm.get("name", fid))}


func challenge_next_stage() -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	var nxt: int = int(state.get("cleared", 0)) + 1
	state["stage"] = nxt
	state["autoPush"] = true
	_start_campaign_battle()
	state_changed.emit()
	return {"ok": true, "msg": "開始挑戰第 %d 關！" % nxt}


func set_hero_stance(hero_id: String, stance_idx: int) -> Dictionary:
	var h: Dictionary = state["heroes"].get(hero_id, {})
	if h.is_empty():
		return {"ok": false, "msg": "尚未獲得此神明"}
	h["stance"] = stance_idx if (stance_idx == 1 or stance_idx == 2) else 0
	if active_challenge.is_empty():
		_start_campaign_battle()
	state_changed.emit()
	return {"ok": true, "msg": "心法流派已切換"}


func temper_hero(hero_id: String) -> Dictionary:
	var h: Dictionary = state["heroes"].get(hero_id, {})
	if h.is_empty():
		return {"ok": false, "msg": "尚未獲得此神明"}
	var n: int = int(h.get("temper", 0))
	if n >= 200:
		return {"ok": false, "msg": "淬體已達上限"}
	var cost: int = Formulas.temper_cost(n)
	if float(state["dew"]) < float(cost):
		return {"ok": false, "msg": "仙露不足（需 %d）" % cost}
	state["dew"] = float(state["dew"]) - float(cost)
	h["temper"] = n + 1
	h["investedDew"] = int(h.get("investedDew", 0)) + cost
	state_changed.emit()
	return {"ok": true, "msg": "淬體 %d 重，攻防血 +%d%%" % [n + 1, int(round(Formulas.temper_pct(n + 1) * 100.0))]}


func reset_hero(hero_id: String) -> Dictionary:
	var h: Dictionary = state["heroes"].get(hero_id, {})
	if h.is_empty():
		return {"ok": false, "msg": "尚未獲得此神明"}
	if int(h["level"]) <= 1 and int(h["rank"]) <= 0 and int(h.get("temper", 0)) <= 0:
		return {"ok": false, "msg": "神明已是初始狀態"}
	var rg: int = int(h.get("investedGold", 0))
	var rd: int = int(h.get("investedDew", 0))
	state["gold"] = float(state["gold"]) + float(rg)
	state["dew"] = float(state["dew"]) + float(rd)
	h["level"] = 1
	h["rank"] = 0
	h["temper"] = 0
	h["investedGold"] = 0
	h["investedDew"] = 0
	if active_challenge.is_empty():
		_start_campaign_battle()
	state_changed.emit()
	return {"ok": true, "msg": "返本歸元完成！退還靈石 %d、仙露 %d" % [rg, rd]}


func toggle_team_member(hero_id: String) -> Dictionary:
	if not state["heroes"].has(hero_id):
		return {"ok": false, "msg": "尚未擁有此神明"}
	var team: Array = state["team"]
	var existing_idx: int = team.find(hero_id)
	if existing_idx >= 0:
		var count: int = 0
		for m in team:
			if m != null:
				count += 1
		if count <= 1:
			return {"ok": false, "msg": "隊伍至少需保留 1 位神明"}
		team[existing_idx] = null
	else:
		var empty_idx: int = team.find(null)
		if empty_idx < 0:
			return {"ok": false, "msg": "出戰位置已滿（5/5），請先下陣一位"}
		team[empty_idx] = hero_id
	if active_challenge.is_empty():
		_start_campaign_battle()
	state_changed.emit()
	return {"ok": true, "msg": "陣容已更新"}


## Losses in a row on the same campaign stage, and how close the last one got, so the HUD can say why and
## offer 推薦陣容 instead of pointing at the gacha. Session-only on purpose: a fresh session starts fresh.
var last_challenge_result: Dictionary = {}
var loss_streak: Dictionary = {"stage": 0, "count": 0, "wave": 0, "waves": 0, "enemy_hp": 0.0, "timeout": false}
var advised_stage: int = 0


func _note_campaign_result(won: bool, stg: int) -> void:
	if won:
		if stg >= int(loss_streak["stage"]):
			loss_streak = {"stage": 0, "count": 0, "wave": 0, "waves": 0, "enemy_hp": 0.0, "timeout": false}
		return
	if stg <= int(state["cleared"]):
		return # a slip on a farming stage says nothing new about the wall ahead
	var hp: float = 0.0
	var mhp: float = 0.0
	for e in battle.enemies:
		mhp += float(e["max_hp"])
		if bool(e["alive"]):
			hp += float(e["hp"])
	var count: int = int(loss_streak["count"]) + 1 if int(loss_streak["stage"]) == stg else 1
	loss_streak = {"stage": stg, "count": count, "wave": battle.wave, "waves": battle.total_waves,
		"enemy_hp": hp / mhp if mhp > 0.0 else 0.0, "timeout": battle.elapsed >= battle.time_limit}


## 推薦陣容: try the owned gods against the next stage to clear and return the best team found.
func suggest_team() -> Dictionary:
	var stage: int = int(state.get("cleared", 0)) + 1
	var r: Dictionary = TeamAdvisor.suggest(state, stage, GameData)
	r["stage"] = stage
	advised_stage = stage
	return r


func apply_team(team: Array) -> Dictionary:
	var t: Array = []
	for h in team:
		if state["heroes"].has(str(h)) and not t.has(str(h)):
			t.append(str(h))
	if t.is_empty():
		return {"ok": false, "msg": "隊伍至少需要 1 位神明"}
	while t.size() < 5:
		t.append(null)
	state["team"] = t.slice(0, 5)
	if active_challenge.is_empty():
		_start_campaign_battle()
	state_changed.emit()
	return {"ok": true, "msg": "已換上推薦陣容"}


func bulk_upgrade_team() -> Dictionary:
	var actions: int = 0
	# Auto-equip best gear
	actions += auto_equip_team()
	# Level & rank up fielded team evenly
	var progress: bool = true
	var loops: int = 0
	while progress and loops < 200:
		progress = false
		loops += 1
		var fielded: Array = state["team"].filter(func(x): return x != null)
		fielded.sort_custom(func(a, b): return int(state["heroes"][a]["level"]) < int(state["heroes"][b]["level"]))
		for hid in fielded:
			var h: Dictionary = state["heroes"][hid]
			if int(h["level"]) >= Formulas.rank_level_cap(int(h["rank"])) and int(h["rank"]) < 9:
				if bool(rank_up_hero(hid)["ok"]):
					actions += 1
					progress = true
					continue
			if bool(level_up_hero(hid, 1)["ok"]):
				actions += 1
				progress = true
	# 淬體 with the 仙露 left after the next 突破 the team will need (ranks come first: they lift the level cap)
	var fielded_t: Array = state["team"].filter(func(x): return x != null)
	var reserve: float = 0.0
	for hid in fielded_t:
		var hr: Dictionary = state["heroes"][hid]
		if int(hr["rank"]) < 9 and int(hr["level"]) >= Formulas.rank_level_cap(int(hr["rank"])) - 10:
			reserve = maxf(reserve, float(Formulas.rank_cost_dew(int(hr["rank"]))))
	var tempered: bool = true
	while tempered and not fielded_t.is_empty():
		tempered = false
		fielded_t.sort_custom(func(a, b): return int(state["heroes"][a].get("temper", 0)) < int(state["heroes"][b].get("temper", 0)))
		var low: String = str(fielded_t[0])
		if float(state["dew"]) - float(Formulas.temper_cost(int(state["heroes"][low].get("temper", 0)))) >= reserve:
			if bool(temper_hero(low)["ok"]):
				actions += 1
				tempered = true
	# Star up any owned hero with enough shards
	for hid in state["heroes"].keys():
		while bool(star_up_hero(hid)["ok"]):
			actions += 1
	if active_challenge.is_empty():
		_start_campaign_battle()
	state_changed.emit()
	return {"ok": actions > 0, "actions": actions, "msg": "一鍵養成完成（%d 項強化）" % actions if actions > 0 else "目前無可進行的強化"}


func auto_equip_team() -> int:
	var changed: int = 0
	var used_uids: Dictionary = {}
	for hid in state["equipped"].keys():
		var mp: Dictionary = state["equipped"][hid]
		for sl in mp.keys():
			used_uids[int(mp[sl])] = true

	for hid in state["team"]:
		if hid == null:
			continue
		if not state["equipped"].has(hid):
			state["equipped"][hid] = {}
		for sl in GameData.gear_def.get("slots", ["weapon", "charm", "armor", "ring"]):
			var cur_uid: int = int(state["equipped"][hid].get(sl, -1))
			var cur_val: float = -1.0
			for g in state["gear"]:
				if int(g["uid"]) == cur_uid:
					cur_val = Formulas.gear_main_value(g)
					break
			var best_g: Dictionary = {}
			var best_val: float = cur_val
			for g in state["gear"]:
				if str(g["slot"]) != sl or used_uids.has(int(g["uid"])):
					continue
				var v: float = Formulas.gear_main_value(g)
				if v > best_val:
					best_val = v
					best_g = g
			if not best_g.is_empty():
				if cur_uid > 0:
					used_uids.erase(cur_uid)
				state["equipped"][hid][sl] = int(best_g["uid"])
				used_uids[int(best_g["uid"])] = true
				changed += 1
	return changed


# ---------------- Gacha Summoning ----------------

func summon(count: int = 1) -> Dictionary:
	if int(state["ticket"]) < count:
		return {"ok": false, "msg": "天命符不足（需 %d）" % count}
	state["ticket"] = int(state["ticket"]) - count
	var gconf: Dictionary = GameData.balance.get("gacha", {})
	var ssr_pool: Array = GameData.heroes.filter(func(h): return str(h["rarity"]) == "SSR")
	var sr_pool: Array = GameData.heroes.filter(func(h): return str(h["rarity"]) == "SR")
	var r_pool: Array = GameData.heroes.filter(func(h): return str(h["rarity"]) == "R")
	var dup_shards: Dictionary = GameData.balance.get("dupShards", {"R": 8, "SR": 12, "SSR": 20})

	var results: Array = []
	var gstate: Dictionary = state["gacha"]
	var is_first_ten: bool = count == 10 and int(gstate.get("total", 0)) == 0
	var new_count: int = 0

	for i in range(count):
		gstate["sinceSSR"] = int(gstate["sinceSSR"]) + 1
		gstate["sinceSR"] = int(gstate["sinceSR"]) + 1
		gstate["total"] = int(gstate["total"]) + 1

		var ssr_rate: float = float(gconf.get("SSR", 0.03))
		var soft_start: int = int(gconf.get("softStart", 45))
		if int(gstate["sinceSSR"]) >= soft_start:
			ssr_rate += float(int(gstate["sinceSSR"]) - soft_start + 1) * float(gconf.get("softStep", 0.06))
		if int(gstate["sinceSSR"]) >= int(gconf.get("hardPity", 60)):
			ssr_rate = 1.0

		var rarity: String = "R"
		var roll: float = rng.next_float()
		if roll < ssr_rate:
			rarity = "SSR"
		elif int(gstate["sinceSR"]) >= int(gconf.get("srGuaranteeEvery", 10)) or roll < ssr_rate + float(gconf.get("SR", 0.25)):
			rarity = "SR"

		# First-10 anti-bad-luck protection
		# 初心十連: the very first ten-pull always holds one well-rounded SSR and two new SRs. Without it the
		# first eight hours swung from stage 56 to 78 on luck alone (pacing bot over four gacha seeds).
		if is_first_ten and i <= 2:
			rarity = "SSR" if i == 0 else "SR"
		var pool: Array = ssr_pool if rarity == "SSR" else (sr_pool if rarity == "SR" else r_pool)
		if is_first_ten and i <= 2:
			var starters: Array = gconf.get("starterSSR", [])
			var fresh: Array = pool.filter(func(h): return not state["heroes"].has(h["id"]) and (i > 0 or starters.is_empty() or starters.has(h["id"])))
			if not fresh.is_empty():
				pool = fresh
		if is_first_ten and i == 9 and new_count < 2:
			var unowned: Array = (ssr_pool + sr_pool).filter(func(h): return not state["heroes"].has(h["id"]))
			if not unowned.is_empty():
				pool = unowned
				rarity = "SR"

		var picked: Dictionary = rng.pick(pool)
		var hid: String = str(picked["id"])
		var actual_rarity: String = str(picked["rarity"])
		if actual_rarity == "SSR":
			gstate["sinceSSR"] = 0
			gstate["sinceSR"] = 0
		elif actual_rarity == "SR":
			gstate["sinceSR"] = 0

		var is_new: bool = not state["heroes"].has(hid)
		var shards_gained: int = 0
		if is_new:
			new_count += 1
			state["heroes"][hid] = {"level": 1, "star": 0, "rank": 0, "shards": 0, "stance": 0, "investedGold": 0, "investedDew": 0}
		else:
			shards_gained = int(dup_shards.get(actual_rarity, 8))
			state["heroes"][hid]["shards"] = int(state["heroes"][hid]["shards"]) + shards_gained

		results.append({
			"id": hid,
			"name": str(picked["name"]),
			"rarity": actual_rarity,
			"faction": str(picked["faction"]),
			"is_new": is_new,
			"shards": shards_gained,
		})

	# New gods walk straight into empty seats (rarest first): a fresh account with two gods and three empty
	# seats should see its pulls fight at once, not sit on the bench until it finds the roster tab.
	var placed: Array = []
	var team: Array = state["team"]
	var order: Dictionary = {"SSR": 0, "SR": 1, "R": 2}
	var fresh: Array = results.filter(func(r): return bool(r["is_new"]))
	fresh.sort_custom(func(a, b): return int(order.get(str(a["rarity"]), 3)) < int(order.get(str(b["rarity"]), 3)))
	for r in fresh:
		var seat: int = team.find(null)
		if seat < 0:
			break
		if not team.has(str(r["id"])):
			team[seat] = str(r["id"])
			placed.append(str(r["name"]))
	if not placed.is_empty() and active_challenge.is_empty():
		_start_campaign_battle()

	_track_daily("summon", count)
	save_now()
	state_changed.emit()
	return {"ok": true, "results": results, "placed": placed}


# ---------------- Rebirth, Talents, Incense & Patrol ----------------

func pending_dao() -> int:
	var best: int = int(state["prestige"].get("best", 0))
	var cur: int = int(state.get("cleared", 0))
	if cur < int(GameData.balance.get("prestigeMinStage", 30)) or cur <= best:
		return 0
	return maxi(0, Formulas.dao_total(cur) - Formulas.dao_total(best))


func perform_rebirth() -> Dictionary:
	var gain: int = pending_dao()
	if gain <= 0:
		return {"ok": false, "msg": "需突破歷次最高通關紀錄（至少第 30 關）方可輪迴"}
	state["dao"] = int(state["dao"]) + gain
	state["prestige"]["count"] = int(state["prestige"].get("count", 0)) + 1
	state["prestige"]["best"] = maxi(int(state["prestige"].get("best", 0)), int(state["cleared"]))
	state["stage"] = 1
	state["cleared"] = 0
	state["autoPush"] = true
	state["gold"] = 100.0
	for hid in state["heroes"].keys():
		var h: Dictionary = state["heroes"][hid]
		h["level"] = 1
		h["rank"] = 0
		h["temper"] = 0
		h["investedGold"] = 0
		h["investedDew"] = 0
	active_challenge.clear()
	_start_campaign_battle()
	save_now()
	state_changed.emit()
	return {"ok": true, "dao": gain, "msg": "輪迴重修成功！獲得道果 +%d" % gain}


func upgrade_talent(talent_id: String) -> Dictionary:
	var tdef: Dictionary = GameData.talent_by_id.get(talent_id, {})
	if tdef.is_empty():
		return {"ok": false, "msg": "未知天命"}
	var cur: int = int(state["prestige"]["talents"].get(talent_id, 0))
	if cur >= int(tdef.get("max", 20)):
		return {"ok": false, "msg": "已達最高等級"}
	var cost: int = 1 + cur
	if int(state["dao"]) < cost:
		return {"ok": false, "msg": "道果不足（需 %d）" % cost}
	state["dao"] = int(state["dao"]) - cost
	state["prestige"]["daoSpent"] = int(state["prestige"].get("daoSpent", 0)) + cost
	state["prestige"]["talents"][talent_id] = cur + 1
	state_changed.emit()
	return {"ok": true, "msg": "%s Lv.%d" % [str(tdef["name"]), cur + 1]}


func offer_incense() -> Dictionary:
	if int(state["maxCleared"]) < int(GameData.balance.get("incenseUnlock", 240)):
		return {"ok": false, "msg": "通關第 240 關後開放香火"}
	var lv: int = int(state["prestige"].get("incense", 0))
	var cost: int = Formulas.incense_cost(lv)
	if float(state["gold"]) < float(cost):
		return {"ok": false, "msg": "靈石不足（需 %d）" % cost}
	state["gold"] = float(state["gold"]) - float(cost)
	state["prestige"]["incense"] = lv + 1
	_track_daily("levelup", 1)
	state_changed.emit()
	return {"ok": true, "msg": "香火升至 Lv.%d（全隊攻命 ×%.2f）" % [lv + 1, Formulas.incense_mult(state)]}


func quick_patrol() -> Dictionary:
	if int(state["maxCleared"]) < int(GameData.balance.get("quickMinStage", 20)):
		return {"ok": false, "msg": "通關第 20 關後開放快速巡遊"}
	var q: Dictionary = state["quick"]
	var max_uses: int = int(GameData.balance.get("quickClaimMax", 3))
	if int(q["used"]) >= max_uses:
		return {"ok": false, "msg": "今日快速巡遊次數已用盡"}
	var hrs: float = 0.5 if int(state["maxCleared"]) < 60 else 2.0
	var rate: Dictionary = Formulas.idle_rate_per_hour(state, maxi(1, int(state["maxCleared"])))
	var g: int = int(floor(float(rate["gold"]) * hrs))
	var d: int = int(floor(float(rate["dew"]) * hrs))
	state["gold"] = float(state["gold"]) + float(g)
	state["dew"] = float(state["dew"]) + float(d)
	q["used"] = int(q["used"]) + 1
	q["lastAt"] = now_ms()
	_track_daily("patrol", 1)
	state_changed.emit()
	return {"ok": true, "msg": "快速巡遊完成！靈石 +%d、仙露 +%d" % [g, d]}


# ---------------- Challenge Modes (Tower, Dungeons, World Boss, Arena) ----------------

func start_tower_challenge() -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	var rk: Dictionary = Ranked.setup_for("tower", _ranked_ticket.get("saved", state), int(_ranked_ticket.get("day", SaveManager.day_key(now_ms()))), GameData)
	var next_floor: int = int(rk["floor"])
	active_challenge = {"mode": "tower", "floor": next_floor, "label": str(rk["label"])}
	battle = _ranked_battle(rk) if not _ranked_ticket.is_empty() else BattleEngine.new(state, int(rk["stage"]), rng, rk["setup"])
	_seen_events = 0
	battle_restarted.emit(battle)
	state_changed.emit()
	return {"ok": true, "msg": "進入試煉之塔 第 %d 層" % next_floor}


func start_dungeon_challenge(dungeon_id: String) -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	var cleared_lv: int = int(state["dungeon"]["cleared"].get(dungeon_id, 0))
	var next_lv: int = mini(80, cleared_lv + 1)
	var is_new: bool = next_lv > cleared_lv
	var used: int = int(state["dungeon"]["used"].get(dungeon_id, 0))
	if not is_new and used >= 3:
		return {"ok": false, "msg": "今日此副本挑戰次數已用盡"}
	var eq_stage: int = maxi(1, int(round(8.0 + float(next_lv - 1) * 3.2)))
	active_challenge = {"mode": "dungeon", "dungeon_id": dungeon_id, "level": next_lv, "is_new": is_new, "label": "資源副本 Lv.%d" % next_lv}
	battle = BattleEngine.new(state, eq_stage, rng, {"is_boss": false, "waves": 2, "strength": 1.0, "time_limit": 50.0})
	_seen_events = 0
	battle_restarted.emit(battle)
	state_changed.emit()
	return {"ok": true, "msg": "進入副本 第 %d 層" % next_lv}


func start_world_boss_challenge() -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	if int(state["maxCleared"]) < 8:
		return {"ok": false, "msg": "通關第 8 關後開放世界王"}
	var wb: Dictionary = state["worldBoss"]
	var total_tries: int = 3 + int(wb.get("carry", 0))
	if int(wb["used"]) >= total_tries:
		return {"ok": false, "msg": "今日世界王次數已用盡"}
	wb["used"] = int(wb["used"]) + 1
	var rk: Dictionary = Ranked.setup_for("world_boss", _ranked_ticket.get("saved", state), int(_ranked_ticket.get("day", SaveManager.day_key(now_ms()))), GameData)
	active_challenge = {"mode": "world_boss", "eq": int(rk["stage"]), "label": str(rk["label"])}
	battle = _ranked_battle(rk) if not _ranked_ticket.is_empty() else BattleEngine.new(state, int(rk["stage"]), rng, rk["setup"])
	_seen_events = 0
	battle_restarted.emit(battle)
	state_changed.emit()
	return {"ok": true, "msg": "開始挑戰 " + str(active_challenge["label"])}


func start_arena_challenge() -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	var ar: Dictionary = state["arena"]
	if int(ar["used"]) >= 3 + int(ar.get("carry", 0)):
		return {"ok": false, "msg": "今日競技場次數已用盡"}
	ar["used"] = int(ar["used"]) + 1
	var rk: Dictionary = Ranked.setup_for("arena", _ranked_ticket.get("saved", state), int(_ranked_ticket.get("day", SaveManager.day_key(now_ms()))), GameData)
	active_challenge = {"mode": "arena", "label": str(rk["label"])}
	battle = _ranked_battle(rk) if not _ranked_ticket.is_empty() else BattleEngine.new(state, int(rk["stage"]), rng, rk["setup"])
	_seen_events = 0
	battle_restarted.emit(battle)
	state_changed.emit()
	return {"ok": true, "msg": "進入競技場對決"}


# ---------------- 神算殘局 (fair-stat strategy puzzles) ----------------

func puzzles_unlocked() -> bool:
	return int(state["maxCleared"]) >= Puzzles.UNLOCK


func puzzle_cleared(pid: String) -> bool:
	return (state["puzzles"].get("cleared", []) as Array).has(pid)


## The plan on the board: the player's last edits for this puzzle, else its default team.
func puzzle_plan(pid: String) -> Dictionary:
	var pz: Dictionary = Puzzles.by_id(pid)
	if pz.is_empty():
		return {}
	var saved: Dictionary = state["puzzles"].get("plans", {}).get(pid, {})
	var plan: Dictionary = {"team": (pz["default"] as Array).duplicate(), "formation": "free", "focus": "front", "stances": {}}
	if not saved.is_empty():
		plan["team"] = (saved.get("team", []) as Array).filter(func(h): return (pz["pool"] as Array).has(h)).slice(0, int(pz["max"]))
		plan["formation"] = str(saved.get("formation", "free"))
		plan["focus"] = str(saved.get("focus", "front"))
		plan["stances"] = (saved.get("stances", {}) as Dictionary).duplicate()
	return plan


func set_puzzle_plan(pid: String, plan: Dictionary) -> void:
	if Puzzles.by_id(pid).is_empty():
		return
	if not state["puzzles"].has("plans"):
		state["puzzles"]["plans"] = {}
	state["puzzles"]["plans"][pid] = plan.duplicate(true)
	state_changed.emit()


func start_puzzle(pid: String) -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	if not puzzles_unlocked():
		return {"ok": false, "msg": "通關第 %d 關後開放神算殘局" % Puzzles.UNLOCK}
	var pz: Dictionary = Puzzles.by_id(pid)
	if pz.is_empty():
		return {"ok": false, "msg": "找不到這個殘局"}
	var plan: Dictionary = puzzle_plan(pid)
	if (plan["team"] as Array).is_empty():
		return {"ok": false, "msg": "請至少選 1 位神明出戰"}
	var bt: Dictionary = Puzzles.build(state, pz, plan)
	active_challenge = {"mode": "puzzle", "puzzle": pid, "label": str(pz["name"]), "goal": str(pz["tag"]) + "：" + str(pz["desc"])}
	battle = BattleEngine.new(bt["state"], int(bt["stage"]), DeterministicRng.new(int(bt["seed"])), bt["setup"])
	battle.input("auto_cast", auto_cast)
	battle.input("auto_ult", auto_ult)
	_seen_events = 0
	battle_restarted.emit(battle)
	state_changed.emit()
	return {"ok": true, "msg": "進入" + str(pz["name"])}


func _finish_puzzle(ch: Dictionary, res: Dictionary) -> void:
	var pid: String = str(ch["puzzle"])
	var pz: Dictionary = Puzzles.by_id(pid)
	var ps: Dictionary = state["puzzles"]
	if not ps.has("fails"):
		ps["fails"] = {}
	if battle.won:
		var cleared: Array = ps.get("cleared", [])
		if not cleared.has(pid):
			cleared.append(pid)
			ps["cleared"] = cleared
			var rw: Dictionary = pz["reward"]
			state["ticket"] = int(state["ticket"]) + int(rw.get("ticket", 0))
			state["dew"] = float(state["dew"]) + float(rw.get("dew", 0))
			res["summary"] = "破陣成功（%.0f 秒）！首破獎勵：天命符 +%d、仙露 +%d" % [battle.elapsed, int(rw.get("ticket", 0)), int(rw.get("dew", 0))]
		else:
			res["summary"] = "破陣成功（%.0f 秒）！已領過首破獎勵，可以再找更快的解法" % battle.elapsed
		ps["fails"].erase(pid)
	else:
		var n: int = int(ps["fails"].get(pid, 0)) + 1
		ps["fails"][pid] = n
		# The full answer only after two honest tries; the first miss gets a nudge.
		if n >= 2:
			res["summary"] = "未破陣。錦囊：" + str(pz["hint"])
		else:
			res["summary"] = "未破陣。想想這關的重點「%s」，調整神明、陣法、集火或心法再試（同樣佈陣結果必定相同）" % str(pz["tag"])


# ---------------- 周天試煉 (weekly rule trial, score tiers) ----------------

func start_weekly() -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	var c: Dictionary = Weekly.cfg(GameData)
	if int(state["maxCleared"]) < int(c.get("minStage", 60)):
		return {"ok": false, "msg": "通關第 %d 關後開放周天試煉" % int(c.get("minStage", 60))}
	Weekly.roll(state, SaveManager.day_key(now_ms()), GameData)
	var bt: Dictionary = Weekly.battle_for(state, GameData)
	var w: Dictionary = state["weekly"]
	if int(w.get("eq", 0)) <= 0:
		w["eq"] = int(bt["eq"])
	w["tries"] = int(w.get("tries", 0)) + 1
	active_challenge = {"mode": "weekly", "week": int(w["week"]), "label": str(bt["label"]), "goal": "%s %s" % [str(bt["rule"]["desc"]), str(bt["rule"]["tip"])]}
	battle = BattleEngine.new(state, int(bt["stage"]), DeterministicRng.new((int(w["week"]) * 2654435 + int(w["tries"]) * 97) & 0x3FFFFFFF), bt["setup"])
	battle.input("auto_cast", auto_cast)
	battle.input("auto_ult", auto_ult)
	_seen_events = 0
	battle_restarted.emit(battle)
	state_changed.emit()
	return {"ok": true, "msg": "進入" + str(bt["label"])}


func _finish_weekly(ch: Dictionary, res: Dictionary) -> void:
	var score: int = Weekly.score_of(battle, GameData)
	var w: Dictionary = state["weekly"]
	if int(w["week"]) != int(ch["week"]):
		res["summary"] = "本次 %d 分，但挑戰途中已進入新的一週，這一場不計分。" % score
		return
	var before: int = int(w.get("best", 0))
	w["best"] = maxi(before, score)
	w["top"] = maxi(int(w.get("top", 0)), int(w["best"]))
	var msg: String = "本次 %d 分（%s）。%s" % [score, "全部通關" if battle.won else "打到第 %d 波" % battle.wave, ("刷新本週最佳！" if score > before else "本週最佳 %d 分。" % int(w["best"]))]
	var ready: int = Weekly.ready_tiers(state, GameData).size()
	if ready > 0:
		msg += "有 %d 階獎勵可以領。" % ready
	res["summary"] = msg


func claim_weekly_rewards() -> Dictionary:
	var ready: Array = Weekly.ready_tiers(state, GameData)
	if ready.is_empty():
		return {"ok": false, "msg": "沒有可領的周天試煉獎勵"}
	var dew: int = 0
	var ticket: int = 0
	var gold: int = 0
	for i in ready:
		var r: Dictionary = Weekly.tier_reward(state, int(i), GameData)
		dew += int(r["dew"])
		ticket += int(r["ticket"])
		gold += int(r["gold"])
		(state["weekly"]["claimed"] as Array).append(int(i))
	state["dew"] = float(state["dew"]) + float(dew)
	state["ticket"] = int(state["ticket"]) + ticket
	state["gold"] = float(state["gold"]) + float(gold)
	state_changed.emit()
	return {"ok": true, "msg": "領取 %d 階：仙露 +%d、天命符 +%d、靈石 +%d" % [ready.size(), dew, ticket, gold]}


# ---------------- 靈石坊 (daily gold sink, priced in minutes of the player's own idle gold) ----------------

const SHOP_UNLOCK: int = 5


func shop_items() -> Array:
	return GameData.balance.get("shop", [])


func shop_price(it: Dictionary) -> int:
	var rate: Dictionary = Formulas.idle_rate_per_hour(state, maxi(1, int(state["cleared"])))
	return maxi(50, int(floor(float(rate["gold"]) / 60.0 * float(it.get("minutes", 10)))))


## 仙露包 gives as many minutes of idle 仙露 as it costs minutes of 靈石 (never less than its base amount).
func shop_dew(it: Dictionary) -> int:
	if not it.has("dew"):
		return 0
	var rate: Dictionary = Formulas.idle_rate_per_hour(state, maxi(1, int(state["cleared"])))
	return maxi(int(it["dew"]), int(floor(float(rate["dew"]) / 60.0 * float(it.get("minutes", 10)))))


func shop_bought(iid: String) -> int:
	return int(state["shop"]["bought"].get(iid, 0))


## Price of the next buy: the list price within today's limit, then (only for items with "extra")
## extra x the price, doubling each time. -1 when sold out.
func shop_next_price(it: Dictionary) -> int:
	var over: int = shop_bought(str(it["id"])) - int(it.get("limit", 1))
	if over < 0:
		return shop_price(it)
	if not it.has("extra"):
		return -1
	return int(floor(float(shop_price(it)) * float(it["extra"]) * pow(2.0, float(over))))


func buy_shop_item(iid: String) -> Dictionary:
	if int(state["maxCleared"]) < SHOP_UNLOCK:
		return {"ok": false, "msg": "通關第 %d 關後開放靈石坊" % SHOP_UNLOCK}
	var it: Dictionary = {}
	for x in shop_items():
		if str(x["id"]) == iid:
			it = x
	if it.is_empty():
		return {"ok": false, "msg": "沒有這個商品"}
	var price: int = shop_next_price(it)
	if price < 0:
		return {"ok": false, "msg": "%s今日已售完" % str(it["name"])}
	if float(state["gold"]) < float(price):
		return {"ok": false, "msg": "靈石不足（需要 %d）" % price}
	state["gold"] = float(state["gold"]) - float(price)
	state["shop"]["bought"][iid] = shop_bought(iid) + 1
	var gain: Array = []
	var dew: int = shop_dew(it)
	if dew > 0:
		state["dew"] = float(state["dew"]) + float(dew)
		gain.append("仙露 +%d" % dew)
	if int(it.get("ticket", 0)) > 0:
		state["ticket"] = int(state["ticket"]) + int(it["ticket"])
		gain.append("天命符 +%d" % int(it["ticket"]))
	for g in range(int(it.get("gear", 0))):
		_grant_random_gear(maxi(1, int(state["cleared"])))
		gain.append("法器 ×1")
	state_changed.emit()
	return {"ok": true, "msg": "購買%s（靈石 −%d）：%s" % [str(it["name"]), price, "、".join(gain)]}


# ---------------- 魔潮無盡 (push-your-luck run with your own team) ----------------

func horde_run() -> Dictionary:
	var r = state["horde"].get("run", null)
	return r if r is Dictionary else {}


func start_horde() -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	if int(state["maxCleared"]) < Horde.UNLOCK:
		return {"ok": false, "msg": "通關第 %d 關後開放魔潮無盡" % Horde.UNLOCK}
	if not horde_run().is_empty():
		return {"ok": false, "msg": "已有進行中的魔潮戰役"}
	var hs: Dictionary = state["horde"]
	if int(hs["used"]) >= Horde.DAILY:
		return {"ok": false, "msg": "今日魔潮次數已用完"}
	if (state["team"] as Array).filter(func(h): return h != null).is_empty():
		return {"ok": false, "msg": "隊伍沒有神明"}
	hs["used"] = int(hs["used"]) + 1
	hs["totalRuns"] = int(hs.get("totalRuns", 0)) + 1
	hs["run"] = Horde.new_run(state, int(floor(rng.next_float() * 1073741823.0)))
	return start_horde_segment()


func start_horde_segment() -> Dictionary:
	if not active_challenge.is_empty():
		return {"ok": false, "msg": "已有進行中的挑戰"}
	var run: Dictionary = horde_run()
	if run.is_empty():
		return {"ok": false, "msg": "請先開啟魔潮無盡"}
	if not (run["pending"] as Array).is_empty():
		return {"ok": false, "msg": "請先選擇一項戰術印記"}
	var bt: Dictionary = Horde.segment_battle(state, run, GameData)
	run["started"] = true
	active_challenge = {"mode": "horde", "segment": int(run["segment"]), "label": str(bt["label"])}
	battle = BattleEngine.new(bt["state"], int(bt["stage"]), DeterministicRng.new(int(bt["seed"])), bt["setup"])
	battle.input("auto_cast", auto_cast)
	battle.input("auto_ult", auto_ult)
	_seen_events = 0
	battle_restarted.emit(battle)
	save_now()
	state_changed.emit()
	return {"ok": true, "msg": "魔潮來襲：" + str(bt["label"])}


func pick_horde_perk(pid: String) -> Dictionary:
	var run: Dictionary = horde_run()
	if run.is_empty() or not (run["pending"] as Array).has(pid):
		return {"ok": false, "msg": "目前沒有這個印記可選"}
	Horde.apply_pick(run, pid)
	var p: Dictionary = Horde.perk(pid)
	state_changed.emit()
	return {"ok": true, "msg": "獲得印記「%s」：%s" % [str(p["name"]), str(p["desc"])]}


func cash_out_horde() -> Dictionary:
	var run: Dictionary = horde_run()
	if run.is_empty() or not active_challenge.is_empty():
		return {"ok": false, "msg": "沒有可結算的魔潮戰役"}
	var lines: String = _pay_horde(run, false)
	state["horde"]["run"] = null
	save_now()
	state_changed.emit()
	return {"ok": true, "msg": "見好就收（突破 %d 波）：%s" % [int(run["wavesCleared"]), lines if not lines.is_empty() else "沒有獎勵"]}


func _pay_horde(run: Dictionary, lost: bool) -> String:
	var r: Dictionary = Horde.reward_for(state, int(run["wavesCleared"]), int(run["stageEq"]), lost)
	state["gold"] = float(state["gold"]) + float(r["gold"])
	state["dew"] = float(state["dew"]) + float(r["dew"])
	state["ticket"] = int(state["ticket"]) + int(r["ticket"])
	var parts: Array = []
	if int(r["gold"]) > 0:
		parts.append("靈石 +%d" % int(r["gold"]))
	if int(r["dew"]) > 0:
		parts.append("仙露 +%d" % int(r["dew"]))
	if int(r["ticket"]) > 0:
		parts.append("天命符 +%d" % int(r["ticket"]))
	return "、".join(parts)


## A run whose fight was cut off (app closed mid-segment) counts as lost, or quitting would be a free retry.
func _settle_abandoned_horde() -> void:
	var run: Dictionary = horde_run()
	if run.is_empty():
		state["horde"]["run"] = null
		return
	if not run.has("pending") or not run.has("hp"):
		state["horde"]["run"] = null # a web-edition run in the old shape: drop it, the entry was already spent
		return
	if bool(run.get("started", false)):
		var lines: String = _pay_horde(run, true)
		state["horde"]["run"] = null
		notice_pushed.emit("上次魔潮戰役中途離開，以失敗結算%s" % ("：" + lines if not lines.is_empty() else ""))


func _finish_horde(res: Dictionary) -> void:
	var hs: Dictionary = state["horde"]
	var run: Dictionary = horde_run()
	if run.is_empty():
		return
	run["started"] = false
	for u in battle.allies:
		run["hp"][str(u["id"])] = maxf(0.01, float(u["hp"]) / maxf(1.0, float(u["max_hp"]))) if bool(u["alive"]) else 0.0
	var seg: int = int(run["segment"])
	if battle.won:
		run["wavesCleared"] = int(run["wavesCleared"]) + Horde.WAVES_PER_SEGMENT
		hs["bestWaves"] = maxi(int(hs.get("bestWaves", 0)), int(run["wavesCleared"]))
		run["segment"] = seg + 1
		run["pending"] = Horde.roll_perks(run)
		var cur: Dictionary = Horde.reward_for(state, int(run["wavesCleared"]), int(run["stageEq"]), false)
		res["summary"] = "第 %d 節突破（累計 %d 波）！現在收手可得靈石 %d、仙露 %d%s。選一個印記，再決定收手或深入。" % [
			seg, int(run["wavesCleared"]), int(cur["gold"]), int(cur["dew"]), ("、天命符 %d" % int(cur["ticket"])) if int(cur["ticket"]) > 0 else ""]
	else:
		run["wavesCleared"] = int(run["wavesCleared"]) + clampi(battle.wave - 1, 0, Horde.WAVES_PER_SEGMENT - 1)
		hs["bestWaves"] = maxi(int(hs.get("bestWaves", 0)), int(run["wavesCleared"]))
		var lines: String = _pay_horde(run, true)
		hs["run"] = null
		res["summary"] = "魔潮止步於第 %d 波。%s" % [int(run["wavesCleared"]) + 1, ("帶回六成戰利品：" + lines) if not lines.is_empty() else "沒能突破第一波，整頓陣容再來"]


## Ranked play against the server: the battle starts from the exact save the server holds (as uploaded)
## with the server's seed, so the headless verifier can re-run it. match = {match_id, mode, rng, day}.
func start_ranked_online(match: Dictionary, saved: Dictionary) -> Dictionary:
	var mode: String = str(match.get("mode", ""))
	if not Ranked.MODES.has(mode):
		return {"ok": false, "msg": "不支援的排行模式"}
	_ranked_ticket = {"match_id": str(match["match_id"]), "rng": int(match["rng"]), "day": int(match["day"]), "saved": saved}
	var r: Dictionary
	match mode:
		"tower": r = start_tower_challenge()
		"world_boss": r = start_world_boss_challenge()
		_: r = start_arena_challenge()
	if bool(r.get("ok", false)):
		active_challenge["match_id"] = str(match["match_id"])
	_ranked_ticket = {}
	return r


func _ranked_battle(rk: Dictionary) -> BattleEngine:
	var r := DeterministicRng.new(0)
	r.state = int(_ranked_ticket["rng"]) & 0xFFFFFFFF
	return BattleEngine.new((_ranked_ticket["saved"] as Dictionary).duplicate(true), int(rk["stage"]), r, rk["setup"])


func abandon_challenge() -> void:
	if active_challenge.is_empty():
		return
	active_challenge.erase("match_id") # an abandoned ranked battle is not submitted (it never finished)
	battle.done = true
	battle.won = false
	_finish_challenge()


func _finish_challenge() -> void:
	var ch: Dictionary = active_challenge.duplicate(true)
	active_challenge.clear()
	if ch.has("match_id") and battle.done:
		ranked_battle_finished.emit(str(ch["match_id"]), battle.replay_record())
	last_report = battle.build_report()
	var mode: String = str(ch.get("mode", ""))
	var res: Dictionary = {"mode": mode, "won": battle.won, "title": str(ch.get("label", "挑戰")), "summary": ""}

	match mode:
		"tower":
			_track_daily("tower", 1)
			if battle.won:
				var fl: int = int(ch["floor"])
				state["tower"]["best"] = maxi(int(state["tower"]["best"]), fl)
				var dew_g: int = 8 + fl * 2
				state["dew"] = float(state["dew"]) + float(dew_g)
				if fl % 5 == 0:
					state["ticket"] = int(state["ticket"]) + 1
					res["summary"] = "通關第 %d 層！仙露 +%d、天命符 +1" % [fl, dew_g]
				else:
					res["summary"] = "通關第 %d 層！仙露 +%d" % [fl, dew_g]
			else:
				res["summary"] = "挑戰失敗，可調整陣容或心法後重試"
		"dungeon":
			_track_daily("dungeon", 1)
			var did: String = str(ch["dungeon_id"])
			var lv: int = int(ch["level"])
			if not bool(ch["is_new"]):
				state["dungeon"]["used"][did] = int(state["dungeon"]["used"].get(did, 0)) + 1
			if battle.won:
				state["dungeon"]["cleared"][did] = maxi(int(state["dungeon"]["cleared"].get(did, 0)), lv)
				var rate: Dictionary = Formulas.idle_rate_per_hour(state, maxi(1, int(round(8.0 + float(lv - 1) * 3.2))))
				match did:
					"d_gold":
						var g: int = int(floor(float(rate["gold"]) * 0.5))
						state["gold"] = float(state["gold"]) + float(g)
						res["summary"] = "副本通關！靈石 +%d" % g
					"d_dew":
						var d: int = int(floor(float(rate["dew"]) * 0.5))
						state["dew"] = float(state["dew"]) + float(d)
						res["summary"] = "副本通關！仙露 +%d" % d
					"d_gear":
						_grant_random_gear(maxi(1, int(state["maxCleared"])))
						res["summary"] = "副本通關！獲得法器 ×1"
					"d_ticket":
						state["ticket"] = int(state["ticket"]) + 1
						res["summary"] = "副本通關！天命符 +1"
			else:
				res["summary"] = "副本挑戰失敗"
		"world_boss":
			var dmg: int = int(floor(battle.total_damage_dealt))
			var wb: Dictionary = state["worldBoss"]
			wb["best"] = maxi(int(wb["best"]), dmg)
			wb["top"] = maxi(int(wb["top"]), dmg)
			var dew_r: int = maxi(5, int(floor(float(dmg) / 2500.0)))
			state["dew"] = float(state["dew"]) + float(dew_r)
			res["summary"] = "世界王結算！累計傷害 %d，仙露 +%d" % [dmg, dew_r]
		"puzzle":
			_finish_puzzle(ch, res)
		"horde":
			_finish_horde(res)
		"weekly":
			_finish_weekly(ch, res)
		"arena":
			_track_daily("arena", 1)
			var ar: Dictionary = state["arena"]
			if battle.won:
				ar["rating"] = Ranked.arena_rating_after(int(ar["rating"]), true)
				ar["best"] = maxi(int(ar["best"]), int(ar["rating"]))
				ar["wins"] = int(ar["wins"]) + 1
				state["dew"] = float(state["dew"]) + 12.0
				res["summary"] = "競技勝利！積分 +18（現 %d）、仙露 +12" % int(ar["rating"])
			else:
				ar["rating"] = Ranked.arena_rating_after(int(ar["rating"]), false)
				ar["losses"] = int(ar["losses"]) + 1
				res["summary"] = "競技惜敗，積分 -10（現 %d）" % int(ar["rating"])

	# Kept until the player looks at it: the banner alone is gone in two seconds (playtest: puzzle results
	# vanished before they were read). Session-only.
	last_challenge_result = res.duplicate()
	_start_campaign_battle()
	save_now()
	challenge_finished.emit(res)
	state_changed.emit()


# ---------------- Internal Helpers ----------------

func _grant_random_gear(stg: int) -> void:
	var sets: Array = GameData.gear_def.get("sets", [])
	var slots: Array = GameData.gear_def.get("slots", ["weapon", "charm", "armor", "ring"])
	if sets.is_empty():
		return
	var tier: int = clampi(int(floor(float(stg) / 55.0)), 0, 4)
	var item: Dictionary = {
		"uid": int(state.get("nextGearUid", 1)),
		"set": str(rng.pick(sets)["id"]),
		"slot": str(rng.pick(slots)),
		"tier": tier,
		"level": 0,
	}
	state["nextGearUid"] = int(state["nextGearUid"]) + 1
	if (state["gear"] as Array).size() >= int(GameData.balance.get("gearCap", 80)):
		state["gold"] = float(state["gold"]) + float(Formulas.gear_smelt_gold(tier))
	else:
		state["gear"].append(item)


func _sync_unlocks() -> void:
	var best: int = int(state.get("maxCleared", 0))
	for p in GameData.pets:
		var req: int = int(p.get("unlock", {}).get("stage", 999))
		if best >= req and not state["pets"].has(p["id"]):
			state["pets"][p["id"]] = {"level": 1}
			if state["activePet"] == null:
				state["activePet"] = p["id"]
	for m in GameData.mounts:
		var req: int = int(m.get("unlock", {}).get("stage", 999))
		if best >= req and not state["mounts"].has(m["id"]):
			state["mounts"][m["id"]] = {"level": 1}


func _roll_daily(now: int) -> void:
	var today: int = SaveManager.day_key(now)
	if int(state["quick"].get("day", -1)) != today:
		state["quick"]["day"] = today
		state["quick"]["used"] = 0
	if int(state["daily"].get("day", -1)) != today:
		state["daily"]["day"] = today
		state["daily"]["progress"] = {}
		state["daily"]["done"] = []
		state["daily"]["milestones"] = []
	if int(state["dungeon"].get("day", -1)) != today:
		state["dungeon"]["day"] = today
		state["dungeon"]["used"] = {}
	if int(state["worldBoss"].get("day", -1)) != today:
		var missed_left: int = maxi(0, 3 + int(state["worldBoss"].get("carry", 0)) - int(state["worldBoss"].get("used", 0)))
		state["worldBoss"]["carry"] = mini(3, missed_left)
		state["worldBoss"]["day"] = today
		state["worldBoss"]["used"] = 0
		state["worldBoss"]["best"] = 0
		state["worldBoss"]["claimed"] = []
	Weekly.roll(state, today, GameData)
	if int(state["shop"].get("day", -1)) != today:
		state["shop"] = {"day": today, "bought": {}}
	if int(state["horde"].get("day", -1)) != today:
		state["horde"]["day"] = today
		state["horde"]["used"] = 0
	if int(state["arena"].get("day", -1)) != today:
		var a_left: int = maxi(0, 3 + int(state["arena"].get("carry", 0)) - int(state["arena"].get("used", 0)))
		state["arena"]["carry"] = mini(3, a_left)
		state["arena"]["day"] = today
		state["arena"]["used"] = 0


func _track_daily(task_id: String, delta_n: int) -> void:
	var prog: Dictionary = state["daily"]["progress"]
	prog[task_id] = int(prog.get(task_id, 0)) + delta_n


func claim_daily_signin() -> Dictionary:
	var today: int = SaveManager.day_key(now_ms())
	var si: Dictionary = state["daily"]["signin"]
	if int(si.get("lastDay", -1)) == today:
		return {"ok": false, "msg": "今日已簽到"}
	var streak: int = (int(si.get("streak", 0)) % 7) + 1
	si["streak"] = streak
	si["lastDay"] = today
	var rewards: Array = GameData.balance.get("daily", {}).get("signin", [])
	var r: Dictionary = rewards[streak - 1] if streak - 1 < rewards.size() else {"gold": 1000, "dew": 20, "ticket": 1}
	state["gold"] = float(state["gold"]) + float(r.get("gold", 0))
	state["dew"] = float(state["dew"]) + float(r.get("dew", 0))
	state["ticket"] = int(state["ticket"]) + int(r.get("ticket", 0))
	state_changed.emit()
	return {"ok": true, "msg": "第 %d 天簽到完成！" % streak}


func _settle_offline(now: int) -> Dictionary:
	var saved_at: int = int(state.get("savedAt", now))
	var dt_sec: float = maxf(0.0, float(now - saved_at) / 1000.0)
	if dt_sec < 60.0:
		return {}
	var cap_hrs: float = Formulas.offline_cap_hours(state)
	var hrs: float = minf(cap_hrs, dt_sec / 3600.0)
	var eff: float = float(GameData.balance.get("offlineEfficiency", 0.5))
	var rate: Dictionary = Formulas.idle_rate_per_hour(state, maxi(1, int(state.get("maxCleared", 1))))
	var g: int = int(floor(float(rate["gold"]) * hrs * eff))
	var d: int = int(floor(float(rate["dew"]) * hrs * eff))
	var t: int = int(floor(float(rate["ticket"]) * hrs * eff))
	state["gold"] = float(state["gold"]) + float(g)
	state["dew"] = float(state["dew"]) + float(d)
	state["ticket"] = int(state["ticket"]) + t
	return {
		"awaySeconds": dt_sec,
		"countedHours": hrs,
		"capHours": cap_hrs,
		"gold": g,
		"dew": d,
		"ticket": t,
	}
