@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 or newer is required to start the local trial.
  pause
  exit /b 1
)
node "%~dp0server.cjs" --open
if errorlevel 1 pause
