@echo off
rem Double-click to launch Divine Idle Native Edition (Godot 4 Forward+ 3D engine).
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

call node scripts/launch-godot.mjs
if errorlevel 1 (
  echo.
  echo Failed to launch Godot 4 Native Client.
  echo Install Godot 4 via: winget install GodotEngine.GodotEngine
  echo Or set GODOT_BIN to your Godot 4 executable path.
  pause
  exit /b 1
)
