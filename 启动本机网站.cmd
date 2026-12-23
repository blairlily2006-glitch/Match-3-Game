@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
set "PATH=%~dp0.tools\runtime;%PATH%"
call "%~dp0server\install.cmd"
if errorlevel 1 exit /b 1
node node_modules\vite\bin\vite.js --host 127.0.0.1 --port 5173 --strictPort --open /create
if errorlevel 1 pause
