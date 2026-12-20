extends Node
## Main scene coordinator linking GameSession (deterministic core) <-> Arena3D (Forward+ 3D) <-> HudController.

@onready var arena_3d: Arena3D = $Arena3D
@onready var hud: HudController = $CanvasLayer/HudController


func _ready() -> void:
	hud.bind_arena(arena_3d)
	arena_3d.unit_selected.connect(_on_unit_selected)
	GameSession.battle_restarted.connect(_on_battle_restarted)
	GameSession.battle_events_emitted.connect(_on_battle_events)

	if GameSession.battle != null:
		arena_3d.sync_battle(GameSession.battle)


func _process(_delta: float) -> void:
	if GameSession.battle != null:
		arena_3d.update_unit_states(GameSession.battle)


func _on_battle_restarted(battle: BattleEngine) -> void:
	arena_3d.sync_battle(battle)


func _on_battle_events(events: Array) -> void:
	if GameSession.battle != null:
		arena_3d.handle_battle_events(events, GameSession.battle)


func _on_unit_selected(uid: int, side: String) -> void:
	if GameSession.battle == null:
		return
	if side == "enemy":
		GameSession.battle.manual_target_uid = uid
		AudioManager.play_ui()
		hud.show_toast("已鎖定集火目標")
	else:
		for u in GameSession.battle.allies:
			if int(u["uid"]) == uid:
				if GameSession.battle.manual_cast_hero(str(u["id"])):
					hud.show_toast("手動施放 %s 技能！" % str(u["name"]))
				break
