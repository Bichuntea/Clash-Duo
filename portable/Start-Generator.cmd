@echo off
cd /d "%~dp0"
if not exist "%~dp0node.exe" (
  echo Missing node.exe. Please use the complete portable package.
  pause
  exit /b 1
)
"%~dp0node.exe" "%~dp0src\desktop.js"
if errorlevel 1 pause
