@echo off
chcp 65001 >nul
title Pharmacy-App - stop services
echo Stopping Pharmacy-App servers (4300 + 5000 + 5173)...
for %%P in (4300 5000 5173) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr LISTENING ^| findstr ":%%P "') do (
    echo  port %%P PID %%I - stopping
    taskkill /PID %%I /F >nul 2>&1
  )
)
REM End the scheduled-task instances too, so the restart-on-failure
REM policy does not immediately bring them back.
schtasks /end /tn "PharmacyApp-Server4300" >nul 2>&1
schtasks /end /tn "PharmacyApp-Dev5173" >nul 2>&1
schtasks /end /tn "PharmacyApp-DotnetPos5000" >nul 2>&1
echo Done. (Tasks still exist and will start again at next logon.
echo         Run uninstall-tasks.bat to remove them completely.)
pause
