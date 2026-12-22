extends SceneTree
## 靈石坊: prices follow idle income, daily limits hold, the ticket extra price doubles, a new day resets.

var _problems: Array = []


func _initialize() -> void:
	call_deferred("_run")


func _run() -> void:
	root.get_node("GameData").ensure_loaded()
	var gs: Node = root.get_node("GameSession")
	gs.state = root.get_node("SaveManager").create_default_state(9, 1_800_000_000_000)
	gs.state["maxCleared"] = 40
	gs.state["cleared"] = 40
	gs.state["gold"] = 1.0e12
	var items: Array = gs.shop_items()
	var low: int = 0
	for it in items:
		var iid: String = str(it["id"])
		var limit: int = int(it.get("limit", 1))
		for i in range(limit):
			if not bool(gs.buy_shop_item(iid)["ok"]):
				_problems.append("%s: buy %d of %d refused" % [iid, i + 1, limit])
		var after: Dictionary = gs.buy_shop_item(iid)
		if it.has("extra"):
			var p1: int = gs.shop_next_price(it)
			gs.buy_shop_item(iid)
			var p2: int = gs.shop_next_price(it)
			if not bool(after["ok"]) or p2 != p1 * 2:
				_problems.append("%s: extra buys should work and double (%d -> %d)" % [iid, p1, p2])
		elif bool(after["ok"]):
			_problems.append("%s: bought past the daily limit" % iid)
		low = gs.shop_price(it)
	gs.state["cleared"] = 120
	if gs.shop_price(items[items.size() - 1]) <= low:
		_problems.append("prices did not rise with progress")
	gs.state["shop"]["day"] = -1
	gs._roll_daily(1_800_000_000_000)
	if not (gs.state["shop"]["bought"] as Dictionary).is_empty():
		_problems.append("a new day did not reset the shop")
	gs.state["gold"] = 10.0
	if bool(gs.buy_shop_item(str(items[0]["id"]))["ok"]):
		_problems.append("bought without enough gold")
	# 淬體: 仙露 buys stats, 歸元 refunds it, bulk 養成 spends spare 仙露 on it
	var hid: String = str(gs.state["team"][0])
	var atk0: float = float(Formulas.hero_stats(gs.state, hid)["atk"])
	gs.state["dew"] = 1000.0
	var c0: int = Formulas.temper_cost(0)
	if not bool(gs.temper_hero(hid)["ok"]) or absf(float(gs.state["dew"]) - (1000.0 - c0)) > 0.01:
		_problems.append("淬體 did not charge its 仙露")
	if float(Formulas.hero_stats(gs.state, hid)["atk"]) <= atk0:
		_problems.append("淬體 did not raise attack")
	gs.reset_hero(hid)
	if int(gs.state["heroes"][hid].get("temper", 0)) != 0 or float(gs.state["dew"]) < 999.99:
		_problems.append("歸元 did not undo 淬體 and refund its 仙露")
	gs.state["dew"] = 5000.0
	gs.bulk_upgrade_team()
	if int(gs.state["heroes"][hid].get("temper", 0)) <= 0:
		_problems.append("一鍵養成 left spare 仙露 unspent")
	print("=== Shop check: %d problem(s) ===" % _problems.size())
	for p in _problems:
		print("PROBLEM: " + p)
	quit(0 if _problems.is_empty() else 1)
