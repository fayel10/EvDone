@echo off
REM One-time setup: install dependencies, create backend\.env, build the frontend, create + seed the database.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 18+ is required: https://nodejs.org & pause & exit /b 1)
call npm run install:all || (pause & exit /b 1)
if not exist backend\.env (
  copy backend\.env.example backend\.env >nul
  echo.
  echo Created backend\.env. Opening it now: set DB_PASSWORD, JWT_SECRET and ADMIN_PASSWORD, save, close Notepad.
  echo ^(Do not use the # character in values.^)
  notepad backend\.env
)
call npm run build || (pause & exit /b 1)
call npm run db:setup || (echo Fix DB_USER / DB_PASSWORD in backend\.env and run setup.bat again. & pause & exit /b 1)
echo.
echo Setup complete. Now run start.bat
pause
