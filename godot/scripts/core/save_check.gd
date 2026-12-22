class_name SaveCheck
extends RefCounted
## Plausibility check for an uploaded cloud save, run by the headless verifier (godot/server/verify.gd)
## with the game's own formulas. It cannot prove a save is honest; it catches saves that no amount of
## play could produce: impossible levels, unowned gods on the team, or progress and currency that grew
## faster than the game allows in the real time between two uploads. A flagged save keeps working for
## the player; only ranked play is closed to that account.
## Bounds are deliberately loose (honest autopilot and session-fuzz play must never trip them; see
## tests/playtest_bot.gd) because a false flag costs a real player, while ranked results are re-run anyway.

const SAVE_VERSION: int = 11
## Fastest believable campaign pace: one new stage per this many seconds of real time.
const SECONDS_PER_STAGE: float = 8.0
## Currency growth allowed per real hour, in hours of the save's own idle income (kills, quests, modes).
const INCOME_HOURS_PER_HOUR: float = 6.0
## One-off rewards that can land at any time (offline settle, patrols, weekly tiers, horde cash-out...).
const INCOME_HOURS_FLAT: float = 40.0
const TICKETS_PER_HOUR: float = 6.0
const TICKETS_FLAT: int = 40


static func check(prev: Dictionary, next: Dictionary, elapsed_ms: int, gd) -> Dictionary:
	var why: Array = []
	var use: float = 0.0 # largest share of any growth allowance used, for tuning
	if int(next.get("version", -1)) != SAVE_VERSION:
		why.append("unsupported save version")
		return {"ok": false, "reasons": why}
	for k in ["gold", "dew", "ticket", "dao"]:
		var v = next.get(k, 0)
		if not (v is float or v is int) or is_nan(float(v)) or is_inf(float(v)) or float(v) < 0.0:
			why.append("%s is not a valid amount" % k)
	var heroes: Dictionary = next.get("heroes", {}) if next.get("heroes", {}) is Dictionary else {}
	var max_rank: int = int(gd.balance.get("maxRank", 9))
	var max_star: int = int(gd.balance.get("maxStar", 5))
	for hid in heroes.keys():
		if not gd.hero_by_id.has(str(hid)):
			why.append("unknown god %s" % str(hid))
			continue
		var h = heroes[hid]
		if not (h is Dictionary):
			why.append("%s is malformed" % str(hid))
			continue
		var rank: int = int(h.get("rank", 0))
		if rank < 0 or rank > max_rank:
			why.append("%s rank %d out of range" % [str(hid), rank])
		if int(h.get("level", 1)) < 1 or int(h.get("level", 1)) > Formulas.rank_level_cap(rank):
			why.append("%s level %d above its rank cap" % [str(hid), int(h.get("level", 1))])
		if int(h.get("star", 0)) < 0 or int(h.get("star", 0)) > max_star:
			why.append("%s star %d out of range" % [str(hid), int(h.get("star", 0))])
	for m in next.get("team", []):
		if m != null and not heroes.has(str(m)):
			why.append("team has a god the save does not own")
	var top: int = int(next.get("maxCleared", 0))
	if top < 0 or int(next.get("cleared", 0)) > top:
		why.append("progress fields disagree")

	if not prev.is_empty():
		var hours: float = maxf(0.0, float(elapsed_ms) / 3_600_000.0)
		var grew: int = top - int(prev.get("maxCleared", 0))
		use = maxf(use, float(grew) / (hours * 3600.0 / SECONDS_PER_STAGE + 5.0))
		if float(grew) > hours * 3600.0 / SECONDS_PER_STAGE + 5.0:
			why.append("cleared %d stages in %.0f minutes" % [grew, hours * 60.0])
		var rate: Dictionary = Formulas.idle_rate_per_hour(next, maxi(1, top))
		var allow_h: float = hours * INCOME_HOURS_PER_HOUR + INCOME_HOURS_FLAT
		for pair in [["gold", "gold", 10000.0], ["dew", "dew", 2000.0]]:
			var gain: float = float(next.get(pair[0], 0)) - float(prev.get(pair[0], 0))
			var cap: float = float(rate[pair[1]]) * allow_h + float(pair[2])
			use = maxf(use, gain / cap)
			if gain > cap:
				why.append("%s grew by %.0f, more than %.0f allowed" % [pair[0], gain, cap])
		var t_gain: int = int(next.get("ticket", 0)) - int(prev.get("ticket", 0))
		var t_cap: int = int(hours * TICKETS_PER_HOUR) + TICKETS_FLAT + maxi(0, grew) / 5 * 2
		use = maxf(use, float(t_gain) / float(t_cap))
		if t_gain > t_cap:
			why.append("tickets grew by %d, more than %d allowed" % [t_gain, t_cap])
	return {"ok": why.is_empty(), "reasons": why, "use": use}
