class_name Ranked
extends RefCounted
## Rules for the ranked modes (tower, world boss, arena) shared by the game and the server verifier,
## so a submitted battle can be checked against what the mode really sets up and scored the same way.

const MODES: Array = ["tower", "world_boss", "arena"]
const ARENA_WIN: int = 18
const ARENA_LOSS: int = 10
const ARENA_FLOOR: int = 800


## {stage, setup, label, extra} for a ranked battle started from `state` on day `day_key`.
static func setup_for(mode: String, state: Dictionary, day_key: int, gd: Node) -> Dictionary:
	match mode:
		"tower":
			var next_floor: int = int(state.get("tower", {}).get("best", 0)) + 1
			var is_b: bool = next_floor % 10 == 0
			return {
				"stage": maxi(1, int(round(6.0 + float(next_floor - 1) * 2.2))),
				"setup": {"is_boss": is_b, "waves": 1, "strength": 1.1, "time_limit": 60.0 if is_b else 45.0},
				"label": "試煉之塔 第 %d 層" % next_floor,
				"floor": next_floor,
			}
		"world_boss":
			var ch: Dictionary = gd.chapters[day_key % gd.chapters.size()]
			return {
				"stage": maxi(8, int(round(float(state.get("maxCleared", 0)) * 0.85))),
				"setup": {"world_boss": true, "is_boss": true, "boss_id": str(ch["boss"]), "waves": 1, "time_limit": 60.0, "strength": 1.6},
				"label": "世界王・" + str(gd.enemy_by_id.get(ch["boss"], {}).get("name", "魔王")),
			}
		"arena":
			return {
				"stage": maxi(5, int(state.get("maxCleared", 0))),
				"setup": {"is_boss": false, "waves": 1, "strength": 1.15, "time_limit": 60.0},
				"label": "競技場對決（積分 %d）" % int(state.get("arena", {}).get("rating", 1000)),
			}
	return {}


## The leaderboard score of a finished ranked battle: tower floor reached, world boss damage, arena win (1/0).
static func score(mode: String, state: Dictionary, outcome: Dictionary) -> int:
	match mode:
		"tower":
			return int(state.get("tower", {}).get("best", 0)) + 1 if bool(outcome.get("won", false)) else 0
		"world_boss":
			return int(outcome.get("damage", 0))
		"arena":
			return 1 if bool(outcome.get("won", false)) else 0
	return 0


static func arena_rating_after(rating: int, won: bool) -> int:
	return rating + ARENA_WIN if won else maxi(ARENA_FLOOR, rating - ARENA_LOSS)
