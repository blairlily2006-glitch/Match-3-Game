@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "PATH=%~dp0.tools\runtime;%PATH%"
call "%~dp0server\install.cmd"
if errorlevel 1 exit /b 1
node "%~dp0server\cli.ts" --cel %*
if errorlevel 1 (
  if not defined BUBBLE_NO_PAUSE pause
  exit /b 1
)
