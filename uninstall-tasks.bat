@echo off
chcp 65001 >nul
title Pharmacy-App - uninstall scheduled tasks
echo Removing Pharmacy-App scheduled tasks and stopping the servers...
schtasks /end /tn "PharmacyApp-Server4300" >nul 2>&1
schtasks /end /tn "PharmacyApp-Dev5173" >nul 2>&1
schtasks /end /tn "PharmacyApp-DotnetPos5000" >nul 2>&1
for %%P in (4300 5000 5173) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr LISTENING ^| findstr ":%%P "') do (
    taskkill /PID %%I /F >nul 2>&1
  )
)
schtasks /delete /tn "PharmacyApp-Server4300" /f
schtasks /delete /tn "PharmacyApp-Dev5173" /f
schtasks /delete /tn "PharmacyApp-DotnetPos5000" /f
echo Done. Autostart removed.
pause
