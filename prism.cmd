@echo off
REM One command: set up Prism and open Firefox.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Prism  Node.js 18+ is required. Install it from https://nodejs.org and run prism.cmd again.
  exit /b 1
)
node "%~dp0scripts\prism.js" %*
