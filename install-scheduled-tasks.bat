@echo off
chcp 65001 >nul
title Pharmacy-App - Task Scheduler installer

REM ============================================================
REM  Pharmacy-App autostart via Windows Task Scheduler
REM  Creates tasks that start at LOGON (no window shown):
REM    PharmacyApp-Server4300   node server\dist\index.js   (:4300)
REM    PharmacyApp-Dev5173      Vite dev server             (:5173)
REM    PharmacyApp-DotnetPos5000 dotnet-pos.exe (OPTIONAL)   (:5000)
REM  The dotnet-pos task is created only if its folder is found next
REM  to this one (see POSFOLDER below). If a process dies, Task
REM  Scheduler restarts it (up to 3 tries).
REM
REM  HOW TO USE (on the target PC):
REM    1) Copy the WHOLE Pharmacy-App folder to this PC.
REM    2) Install Node.js 20+  AND  .NET 10 runtime (for dotnet-pos if needed).
REM    3) In the Pharmacy-App folder run once:  npm install
REM       and in the server folder:             npm install  +  npm run build
REM    4) Double-click THIS file (run as Administrator if asked).
REM    5) Reboot or log off/on - all servers start automatically.
REM  Companion scripts in this folder:
REM    status-services.bat     - show what is running
REM    stop-services.bat       - stop the servers now
REM    uninstall-tasks.bat     - remove the scheduled tasks
REM ============================================================

setlocal
cd /d "%~dp0"
set "ROOT=%CD%"
set "NODE=C:\Program Files\nodejs\node.exe"
if not exist "%NODE%" set "NODE=node.exe"

REM --- locate dotnet-pos (optional third service) ---
set "POSFOLDER="
if exist "%ROOT%\dotnet-pos.exe" set "POSFOLDER=%ROOT%"
if not defined POSFOLDER if exist "%ROOT%\..\React-Backend-Portable-main\dotnet-pos.exe" set "POSFOLDER=%ROOT%\..\React-Backend-Portable-main"
if not defined POSFOLDER if exist "%ROOT%\..\dotnet-pos\dotnet-pos.exe" set "POSFOLDER=%ROOT%\..\dotnet-pos"
if not defined POSFOLDER if exist "%ROOT%\dotnet-pos\dotnet-pos.exe" set "POSFOLDER=%ROOT%\dotnet-pos"
if not defined POSFOLDER if exist "%ROOT%\React-Backend-Portable-main\dotnet-pos.exe" set "POSFOLDER=%ROOT%\React-Backend-Portable-main"
if defined POSFOLDER for %%I in ("%POSFOLDER%") do set "POSFOLDER=%%~fI"

echo Root folder : %ROOT%
echo Node        : %NODE%
if defined POSFOLDER (echo dotnet-pos  : %POSFOLDER%\dotnet-pos.exe) else (echo dotnet-pos  : not found - skipping :5000 task)
echo.

REM --- stop anything already listening on our ports (fresh start) ---
call :killport 4300
call :killport 5173
if defined POSFOLDER call :killport 5000

REM --- delete old copies so re-running this file is safe ---
schtasks /delete /tn "PharmacyApp-Server4300" /f >nul 2>&1
schtasks /delete /tn "PharmacyApp-Dev5173" /f >nul 2>&1
schtasks /delete /tn "PharmacyApp-DotnetPos5000" /f >nul 2>&1

REM --- task 1: Express server :4300 (compiled dist) ---
schtasks /create /tn "PharmacyApp-Server4300" /sc onlogon /rl limited ^
  /tr "cmd.exe /c cd /d \"\"%ROOT%\server\"\" ^&^& \"\"%NODE%\"\" \"\"%ROOT%\server\dist\index.js\"\"" /f
if errorlevel 1 goto :fail

REM --- task 2: Vite dev server :5173 (vite binary directly - no npm/cmd layer) ---
REM Vite takes its project root from the CURRENT directory, and scheduled
REM tasks start in System32. Without an explicit cd the watcher walks the OS
REM tree (EBUSY spam on locked registry hives) and deps fail to resolve - so
REM the action cds into the project first (verified: HTTP up, zero EBUSY).
REM --strictPort makes a busy 5173 fail loudly instead of escaping to 5174.
schtasks /create /tn "PharmacyApp-Dev5173" /sc onlogon /rl limited ^
  /tr "cmd.exe /c cd /d \"\"%ROOT%\"\" ^&^& \"\"%NODE%\"\" \"\"%ROOT%\node_modules\vite\bin\vite.js\"\" --host 127.0.0.1 --port 5173 --strictPort" /f
if errorlevel 1 goto :fail

REM --- task 3 (optional): dotnet-pos :5000 via a tiny launcher script ---
REM (schtasks /tr is capped at 261 chars, so the launcher command lives in
REM  run-dotnet-pos.vbs inside the POS folder instead. The .vbs is written by
REM  the :writeVbs subroutine - NEVER inside a ^(...) block: the parens in
REM  CreateObject^(^) would terminate the block and truncate the line.)
if defined POSFOLDER call :writeVbs
if defined POSFOLDER (
  schtasks /create /tn "PharmacyApp-DotnetPos5000" /sc onlogon /rl limited ^
    /tr "wscript.exe \"%POSFOLDER%\run-dotnet-pos.vbs\"" /f
  if errorlevel 1 goto :fail
)

REM --- enable auto-restart on failure (Settings: restart 3x, 1 min apart) ---
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try{ $names=@('PharmacyApp-Server4300','PharmacyApp-Dev5173'); if('%POSFOLDER%' -ne ''){$names+='PharmacyApp-DotnetPos5000'}; $s=New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -Hidden; foreach($n in $names){ Set-ScheduledTask -TaskName $n -Settings $s -ErrorAction Stop | Out-Null } }catch{ Write-Host ('note: restart settings skipped - ' + $_.Exception.Message) }"

REM --- start them right now (no reboot needed) ---
schtasks /run /tn "PharmacyApp-Server4300"
schtasks /run /tn "PharmacyApp-Dev5173"
if defined POSFOLDER schtasks /run /tn "PharmacyApp-DotnetPos5000"

echo.
echo Installed. Starting the servers now - give them ~10 seconds:
echo   http://localhost:4300/health
echo   http://localhost:5173
if defined POSFOLDER echo   http://localhost:5000/  (dotnet-pos)
echo.
echo To check anytime : status-services.bat
echo To stop now      : stop-services.bat
echo.
pause
exit /b 0

:killport
REM If port %~1 is listening, close the old listener; otherwise do nothing.
REM A short wait lets the OS release the port before the new service binds.
for /f "tokens=5" %%P in ('netstat -ano ^| findstr LISTENING ^| findstr ":%~1 "') do (
  echo Stopping previous listener on port %~1 (PID %%P)
  taskkill /PID %%P /F >nul 2>&1
)
ping -n 3 127.0.0.1 >nul
exit /b 0

:writeVbs
>"%POSFOLDER%\run-dotnet-pos.vbs" echo Set sh = CreateObject("WScript.Shell")
>>"%POSFOLDER%\run-dotnet-pos.vbs" echo sh.CurrentDirectory = "%POSFOLDER%"
>>"%POSFOLDER%\run-dotnet-pos.vbs" echo sh.Run "cmd.exe /c """"%POSFOLDER%\dotnet-pos.exe"" 1>""%POSFOLDER%\dotnet-pos.out.log"" 2>""%POSFOLDER%\dotnet-pos.err.log""""", 0, False
exit /b 0

:fail
echo.
echo schtasks needs elevation here - retrying via PowerShell
echo Register-ScheduledTask (current user, no admin)...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$srv=New-ScheduledTaskAction -Execute '%NODE%' -Argument '\"%ROOT%\server\dist\index.js\"' -WorkingDirectory '%ROOT%\server';" ^
  "$dev=New-ScheduledTaskAction -Execute '%NODE%' -Argument '\"%ROOT%\node_modules\vite\bin\vite.js\" --host 127.0.0.1 --port 5173 --strictPort --config \"%ROOT%\vite.config.ts\"' -WorkingDirectory '%ROOT%';" ^
  "$logon=New-ScheduledTaskTrigger -AtLogOn;" ^
  "$set=New-ScheduledTaskSettingsSet -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -Hidden;" ^
  "Register-ScheduledTask -TaskName 'PharmacyApp-Server4300' -Action $srv -Trigger $logon -Settings $set -Force | Out-Null;" ^
  "Register-ScheduledTask -TaskName 'PharmacyApp-Dev5173' -Action $dev -Trigger $logon -Settings $set -Force | Out-Null;" ^
  "if('%POSFOLDER%' -ne ''){ $pos=New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('\"%POSFOLDER%\run-dotnet-pos.vbs\"') -WorkingDirectory '%POSFOLDER%'; Register-ScheduledTask -TaskName 'PharmacyApp-DotnetPos5000' -Action $pos -Trigger $logon -Settings $set -Force | Out-Null; Start-ScheduledTask -TaskName 'PharmacyApp-DotnetPos5000' };" ^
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
