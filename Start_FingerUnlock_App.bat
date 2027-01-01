@echo off
cd /d "%~dp0"
echo Starting FingerUnlock Windows Companion App...
start "" /B node "%~dp0windows\FingerUnlockDesktop\desktop_app.js"
timeout /t 1 /nobreak >nul
start "" msedge --app=http://127.0.0.1:5598
