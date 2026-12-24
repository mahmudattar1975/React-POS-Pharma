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

REM --- port-aware start: if a port is already listening, close the old
REM     listener first, then start ours; otherwise just start. This stops
REM     duplicate Vite instances jumping to 5174/5175.
call :ensureport 4300
echo Server :4300 ...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Start-Process -FilePath '%NODE%' -ArgumentList '\"%ROOT%\server\dist\index.js\"' -WorkingDirectory '%ROOT%\server' -WindowStyle Hidden"

call :ensureport 5173
call :sweepvite
echo Dev    :5173 ...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "Start-Process -FilePath '%NODE%' -ArgumentList '\"%ROOT%\node_modules\vite\bin\vite.js\" --host 127.0.0.1 --port 5173 --strictPort --config \"%ROOT%\vite.config.ts\"' -WorkingDirectory '%ROOT%' -WindowStyle Hidden"

REM --- dotnet-pos :5000 (optional - same folder detection as the installer) ---
set "POSFOLDER="
if exist "%ROOT%\dotnet-pos.exe" set "POSFOLDER=%ROOT%"
if not defined POSFOLDER if exist "%ROOT%\..\React-Backend-Portable-main\dotnet-pos.exe" set "POSFOLDER=%ROOT%\..\React-Backend-Portable-main"
if not defined POSFOLDER if exist "%ROOT%\..\dotnet-pos\dotnet-pos.exe" set "POSFOLDER=%ROOT%\..\dotnet-pos"
if not defined POSFOLDER if exist "%ROOT%\dotnet-pos\dotnet-pos.exe" set "POSFOLDER=%ROOT%\dotnet-pos"
if not defined POSFOLDER if exist "%ROOT%\React-Backend-Portable-main\dotnet-pos.exe" set "POSFOLDER=%ROOT%\React-Backend-Portable-main"
if defined POSFOLDER (
  call :ensureport 5000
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
exit /b 0

REM --- if port %~1 is listening, close the old listener; give it a moment
REM     to release the port before the caller starts the new service.
REM     (ping wait, not `timeout` - timeout refuses redirected stdin.)
:ensureport
for /f "tokens=5" %%P in ('netstat -ano ^| findstr LISTENING ^| findstr ":%~1 "') do (
  echo  port %~1 in use ^(PID %%P^) - closing old instance...
  taskkill /PID %%P /F >nul 2>&1
)
ping -n 3 127.0.0.1 >nul
exit /b 0

REM --- sweep stray Vite instances that escaped to 5174/5175 (only kills
REM     processes whose command line actually contains vite) ---
:sweepvite
for %%Q in (5174 5175) do (
  for /f "tokens=5" %%P in ('netstat -ano ^| findstr LISTENING ^| findstr ":%%Q "') do (
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "if((Get-CimInstance Win32_Process -Filter \"ProcessId=%%P\").CommandLine -match 'vite'){ Stop-Process -Id %%P -Force; Write-Host ' stray vite on %%Q (PID %%P) closed' }"
  )
)
exit /b 0
