// Cross-platform Godot 4 executable resolver for CLI tests, asset import, and native desktop launch.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

function findInWinGet(preferConsole) {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const packagesDir = join(localAppData, "Microsoft", "WinGet", "Packages");
  if (!existsSync(packagesDir)) return null;
  const dirs = readdirSync(packagesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("GodotEngine.GodotEngine"))
    .map((d) => join(packagesDir, d.name));
  for (const dir of dirs) {
    const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".exe") && f.toLowerCase().includes("godot"));
    const consoleExe = files.find((f) => f.toLowerCase().includes("console"));
    const guiExe = files.find((f) => !f.toLowerCase().includes("console"));
    const chosen = preferConsole ? (consoleExe ?? guiExe) : (guiExe ?? consoleExe);
    if (chosen) return join(dir, chosen);
  }
  return null;
}

function which(cmd) {
  const probe = process.platform === "win32" ? "where" : "which";
  const res = spawnSync(probe, [cmd], { encoding: "utf8" });
  if (res.status === 0 && res.stdout) {
    const first = res.stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    if (first && existsSync(first)) return first;
  }
  return null;
}

export function resolveGodotBinary({ console: preferConsole = true } = {}) {
  if (process.env.GODOT_BIN && existsSync(process.env.GODOT_BIN)) {
    return process.env.GODOT_BIN;
  }
  const pathCandidates = preferConsole
    ? ["godot_console", "godot4", "godot"]
    : ["godot", "godot4", "godot_console"];
  for (const cmd of pathCandidates) {
    const found = which(cmd);
    if (found) return found;
  }
  if (process.platform === "win32") {
    const winget = findInWinGet(preferConsole);
    if (winget) return winget;
    const commonWin = [
      "C:\\Program Files\\Godot\\Godot_v4.8-stable_win64_console.exe",
      "C:\\Program Files\\Godot\\Godot_v4.8-stable_win64.exe",
      "C:\\Godot\\godot.exe",
    ];
    for (const p of commonWin) if (existsSync(p)) return p;
  } else if (process.platform === "darwin") {
    const mac = "/Applications/Godot.app/Contents/MacOS/Godot";
    if (existsSync(mac)) return mac;
  } else {
    for (const p of ["/usr/local/bin/godot4", "/usr/bin/godot4", "/usr/local/bin/godot", "/usr/bin/godot"]) {
      if (existsSync(p)) return p;
    }
  }
  return null;
}

export function requireGodotBinary(opts) {
  const bin = resolveGodotBinary(opts);
  if (!bin) {
    throw new Error(
      "Godot 4 binary not found. Install Godot 4 (e.g. `winget install GodotEngine.GodotEngine`) or set GODOT_BIN.",
    );
  }
  return bin;
}
