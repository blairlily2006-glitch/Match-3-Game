@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0.."
node -e "process.exit(process.arch === 'x64' && Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" >nul 2>nul
if errorlevel 1 goto missing
if not exist "node_modules\vite\bin\vite.js" goto install
if not exist "node_modules\sharp\package.json" goto install
if not exist "node_modules\onnxruntime-node\package.json" goto install
if not exist "node_modules\qrcode-generator\package.json" goto install
popd
exit /b 0

:install
where npm.cmd >nul 2>nul
if errorlevel 1 goto missing
set "ONNXRUNTIME_NODE_INSTALL=skip"
call npm.cmd ci
if errorlevel 1 goto failed
popd
exit /b 0

:missing
echo Please install Node.js 24 x64 with npm, then try again.
:failed
popd
if not defined BUBBLE_NO_PAUSE pause
exit /b 1
