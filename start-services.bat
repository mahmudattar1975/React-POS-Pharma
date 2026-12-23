@echo off
chcp 65001 >nul
title Pharmacy-App - start services (no scheduler needed)
REM Fallback launcher: starts the :4300 server and the :5173 dev server
REM hidden in the background, without Task Scheduler / admin rights.
REM They keep running after this window closes; use stop-services.bat
REM to stop them. For auto-start at logon use install-scheduled-tasks.bat
REM (run as Administrator) instead.

setlocal
cd /d "%~dp0"
set "ROOT=%CD%"
set "NODE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node.exe"

echo Server :4300 ...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Start-Process -FilePath '%NODE%' -ArgumentList '\"%ROOT%\server\dist\index.js\"' -WorkingDirectory '%ROOT%' -WindowStyle Hidden"

echo Dev    :5173 ...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Start-Process -FilePath '%NODE%' -ArgumentList '\"%ROOT%\node_modules\vite\bin\vite.js\"' -WorkingDirectory '%ROOT%' -WindowStyle Hidden"

REM --- dotnet-pos :5000 (optional - same folder detection as the installer) ---
set "POSFOLDER="
if exist "%ROOT%\dotnet-pos.exe" set "POSFOLDER=%ROOT%"
if not defined POSFOLDER if exist "%ROOT%\..\React-Backend-Portable-main\dotnet-pos.exe" set "POSFOLDER=%ROOT%\..\React-Backend-Portable-main"
if not defined POSFOLDER if exist "%ROOT%\..\dotnet-pos\dotnet-pos.exe" set "POSFOLDER=%ROOT%\..\dotnet-pos"
if not defined POSFOLDER if exist "%ROOT%\dotnet-pos\dotnet-pos.exe" set "POSFOLDER=%ROOT%\dotnet-pos"
if defined POSFOLDER (
  echo dotnet-pos :5000 ...
  powershell -NoProfile -ExecutionPolicy Bypass -Command ^
    "Start-Process -FilePath '%POSFOLDER%\dotnet-pos.exe' -WorkingDirectory '%POSFOLDER%' -WindowStyle Hidden -RedirectStandardOutput '%POSFOLDER%\dotnet-pos.out.log' -RedirectStandardError '%POSFOLDER%\dotnet-pos.err.log'"
) else (
  echo dotnet-pos :5000 skipped ^(folder not found next to this one^)
)

echo.
echo Started. Wait ~10 seconds, then open:
echo   http://localhost:5173        (app)
echo   http://localhost:4300/health (server check)
echo.
pause
