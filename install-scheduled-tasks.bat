@echo off
chcp 65001 >nul
title Pharmacy-App - Task Scheduler installer

REM ============================================================
REM  Pharmacy-App autostart via Windows Task Scheduler
REM  Creates TWO tasks that start at LOGON (no window shown):
REM    PharmacyApp-Server4300   node server\dist\index.js   (:4300)
REM    PharmacyApp-Dev5173      npm run dev  (Vite)          (:5173)
REM  If a process dies, Task Scheduler restarts it (up to 3 tries).
REM
REM  HOW TO USE (on the target PC):
REM    1) Copy the WHOLE Pharmacy-App folder to this PC.
REM    2) Install Node.js 20+  AND  .NET 10 runtime (for dotnet-pos if needed).
REM    3) In the Pharmacy-App folder run once:  npm install
REM       and in the server folder:             npm install  +  npm run build
REM    4) Double-click THIS file (run as Administrator if asked).
REM    5) Reboot or log off/on - both servers start automatically.
REM  Companion scripts in this folder:
REM    status-services.bat     - show what is running
REM    stop-services.bat       - stop both servers now
REM    uninstall-tasks.bat     - remove the two scheduled tasks
REM ============================================================

setlocal
cd /d "%~dp0"
set "ROOT=%CD%"
set "NODE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node.exe"

echo Root folder : %ROOT%
echo Node        : %NODE%
echo.

REM --- stop anything already listening on our ports (fresh start) ---
call :killport 4300
call :killport 5173

REM --- delete old copies so re-running this file is safe ---
schtasks /delete /tn "PharmacyApp-Server4300" /f >nul 2>&1
schtasks /delete /tn "PharmacyApp-Dev5173" /f >nul 2>&1

REM --- task 1: Express server :4300 (compiled dist) ---
schtasks /create /tn "PharmacyApp-Server4300" /sc onlogon /rl limited ^
  /tr "\"%NODE%\" \"%ROOT%\server\dist\index.js\"" /f
if errorlevel 1 goto :fail

REM --- task 2: Vite dev server :5173 (vite binary directly - no npm/cmd layer) ---
schtasks /create /tn "PharmacyApp-Dev5173" /sc onlogon /rl limited ^
  /tr "\"%NODE%\" \"%ROOT%\node_modules\vite\bin\vite.js\"" /f
if errorlevel 1 goto :fail

REM --- enable auto-restart on failure (Settings: restart 3x, 1 min apart) ---
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "foreach($n in 'PharmacyApp-Server4300','PharmacyApp-Dev5173'){ $s=New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero); $t=Get-ScheduledTask -TaskName $n; Set-ScheduledTask -TaskName $n -Settings $s | Out-Null }"

REM --- start them right now (no reboot needed) ---
schtasks /run /tn "PharmacyApp-Server4300"
schtasks /run /tn "PharmacyApp-Dev5173"

echo.
echo Installed. Starting both servers now - give them ~10 seconds:
echo   http://localhost:4300/health
echo   http://localhost:5173
echo.
echo To check anytime : status-services.bat
echo To stop now      : stop-services.bat
echo.
pause
exit /b 0

:killport
for /f "tokens=5" %%P in ('netstat -ano ^| findstr LISTENING ^| findstr ":%~1 "') do (
  echo Stopping previous listener on port %~1 (PID %%P)
  taskkill /PID %%P /F >nul 2>&1
)
exit /b 0

:fail
echo.
echo schtasks needs elevation here - retrying via PowerShell
echo Register-ScheduledTask (current user, no admin)...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$srv=New-ScheduledTaskAction -Execute '%NODE%' -Argument '\"%ROOT%\server\dist\index.js\"' -WorkingDirectory '%ROOT%';" ^
  "$dev=New-ScheduledTaskAction -Execute '%NODE%' -Argument '\"%ROOT%\node_modules\vite\bin\vite.js\"' -WorkingDirectory '%ROOT%';" ^
  "$logon=New-ScheduledTaskTrigger -AtLogOn;" ^
  "$set=New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -Hidden;" ^
  "Register-ScheduledTask -TaskName 'PharmacyApp-Server4300' -Action $srv -Trigger $logon -Settings $set -Force | Out-Null;" ^
  "Register-ScheduledTask -TaskName 'PharmacyApp-Dev5173' -Action $dev -Trigger $logon -Settings $set -Force | Out-Null;" ^
  "Start-ScheduledTask -TaskName 'PharmacyApp-Server4300';" ^
  "Start-ScheduledTask -TaskName 'PharmacyApp-Dev5173';" ^
  "Write-Host 'Tasks installed via PowerShell.'"
if errorlevel 1 goto :fail2
echo.
echo Installed (PowerShell fallback). Servers starting now:
echo   http://localhost:4300/health
echo   http://localhost:5173
pause
exit /b 0

:fail2
echo.
echo ERROR: could not create the scheduled tasks.
echo Right-click this file and choose "Run as administrator", then try again.
pause
exit /b 1
