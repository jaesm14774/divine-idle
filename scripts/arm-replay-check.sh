#!/usr/bin/env bash
# Phones run ARM; the verifier runs on x86. This plays ~130 battles on this machine (x86), writes their replay
# records, and re-runs every one with the official Godot ARM64 build under qemu user emulation. Any record the
# ARM run does not reproduce bit for bit is reported. Needs GODOT_BIN (x86) and GODOT_ARM_BIN, plus
# qemu-user-static (or qemu-user) and libc6-arm64-cross / libstdc++6-arm64-cross (Ubuntu packages).
# Caveat: this checks ARM's CPU and glibc's math library. Android uses its own libm (bionic), so one real-device
# run is still on the pre-launch list (docs/SERVER.md).
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp -d)"
qemu="$(command -v qemu-aarch64-static || command -v qemu-aarch64)"
"$GODOT_BIN" --headless --path "$here/godot" --script res://tests/replay_check.gd -- --dump="$out/corpus.json" | grep -E "wrote|=== Replay"
"$qemu" -L /usr/aarch64-linux-gnu "$GODOT_ARM_BIN" --headless --path "$here/godot" --script res://server/verify.gd -- --in="$out/corpus.json" --out="$out/arm.json" 2>&1 | grep -E "^verify:"
node -e '
const r = require(process.argv[1]);
const bad = r.filter((x) => !x.ok);
console.log(`ARM replay: ${r.length} records, ${bad.length} not reproduced`);
for (const b of bad.slice(0, 10)) console.log(`  ${b.id}: ${b.reason}`);
process.exit(bad.length ? 1 : 0);
' "$out/arm.json"
