@echo off
rem Double-click to play: starts the game server on http://127.0.0.1:5174/ and opens it in your browser.
rem Close this window to stop the game.
chcp 65001 >nul
cd /d "%~dp0"

rem already running (for example started earlier)? then just open the browser
netstat -ano | findstr /R /C:":5174 .*LISTENING" >nul
if %errorlevel%==0 (
  echo The game server is already running. Opening the browser...
  start "" http://127.0.0.1:5174/
  exit /b 0
)

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it from https://nodejs.org/ and try again.
  pause
  exit /b 1
)
rem install on first run, and again whenever package.json changed since the last install (new packages after a pull)
fc /b package.json node_modules\.installed-package.json >nul 2>nul
if errorlevel 1 (
  echo Installing dependencies...
  call npm install
  if not errorlevel 1 copy /y package.json node_modules\.installed-package.json >nul
)
start "" cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:5174/"
call npm run dev
if errorlevel 1 (
  echo.
  echo The game server stopped with an error. Is Node.js installed? See the message above.
  pause
)
