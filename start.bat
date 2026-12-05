@echo off
cd /d "%~dp0"
if not exist backend\.env (echo Run setup.bat first. & pause & exit /b 1)
start "" http://localhost:5000
call npm start
pause
