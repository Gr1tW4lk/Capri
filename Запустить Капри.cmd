@echo off
rem Zapusk Kapri (etap 0). Vyhod: Ctrl+Alt+Esc ili menyu v tree.
if not exist "%~dp0app\out\main\index.js" (
  pushd "%~dp0app"
  call npm run build
  popd
)
start "" "%~dp0app\node_modules\electron\dist\electron.exe" "%~dp0app"
