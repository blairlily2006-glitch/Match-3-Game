@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"
set "PATH=%~dp0.tools\runtime;%PATH%"
call "%~dp0server\install.cmd"
if errorlevel 1 exit /b 1
node server\online.ts --open
if errorlevel 1 pause
