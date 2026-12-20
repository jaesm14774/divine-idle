extends Node
## Engine-native Multiplayer / Server-Authority Transport Adapter.
## Uses Godot's built-in MultiplayerAPI / ENetMultiplayerPeer for low-latency native networking
## while defaulting to LOCAL_DETERMINISTIC offline mode with command-log replay envelopes.

signal command_committed(packet: Dictionary)
signal peer_status_changed(mode_name: String, connected: bool)

enum TransportMode { LOCAL_DETERMINISTIC, ENET_CLIENT, ENET_HOST }

var mode: TransportMode = TransportMode.LOCAL_DETERMINISTIC
var command_log: Array[Dictionary] = []
var _seq: int = 0


func mode_label() -> String:
	match mode:
		TransportMode.ENET_HOST:
			return "ENet Host"
		TransportMode.ENET_CLIENT:
			return "ENet Client"
		_:
			return "Local Deterministic"


func record_command(action: String, payload: Dictionary = {}, rng_seed: int = 0) -> Dictionary:
	_seq += 1
	var packet: Dictionary = {
		"seq": _seq,
		"ts": int(Time.get_unix_time_from_system() * 1000.0),
		"action": action,
		"seed": rng_seed,
		"payload": payload,
	}
	command_log.append(packet)
	if command_log.size() > 500:
		command_log.pop_front()
	command_committed.emit(packet)
	return packet


func start_enet_host(port: int = 27890, max_clients: int = 16) -> Error:
	var peer := ENetMultiplayerPeer.new()
	var err: Error = peer.create_server(port, max_clients)
	if err == OK:
		multiplayer.multiplayer_peer = peer
		mode = TransportMode.ENET_HOST
		peer_status_changed.emit(mode_label(), true)
	return err


func connect_enet(address: String, port: int = 27890) -> Error:
	var peer := ENetMultiplayerPeer.new()
	var err: Error = peer.create_client(address, port)
	if err == OK:
		multiplayer.multiplayer_peer = peer
		mode = TransportMode.ENET_CLIENT
		peer_status_changed.emit(mode_label(), true)
	return err


func disconnect_transport() -> void:
	if multiplayer.multiplayer_peer != null:
		multiplayer.multiplayer_peer.close()
		multiplayer.multiplayer_peer = null
	mode = TransportMode.LOCAL_DETERMINISTIC
	peer_status_changed.emit(mode_label(), false)
