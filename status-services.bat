@echo off
chcp 65001 >nul
title Pharmacy-App - services status
echo ============================================
echo  Pharmacy-App services status
echo ============================================
echo.
echo Task Scheduler entries:
schtasks /query /tn "PharmacyApp-Server4300" /fo LIST 2>nul | findstr /I "TaskName Status"
schtasks /query /tn "PharmacyApp-Dev5173" /fo LIST 2>nul | findstr /I "TaskName Status"
schtasks /query /tn "PharmacyApp-DotnetPos5000" /fo LIST 2>nul | findstr /I "TaskName Status"
echo.
echo Listening ports (4300 = server, 5000 = dotnet-pos, 5173 = dev):
netstat -ano | findstr LISTENING | findstr ":4300 :5000 :5173"
echo.
echo Health checks:
curl.exe -s -m 5 http://localhost:4300/health
echo   ^- :4300 server
curl.exe -s -m 5 http://localhost:5000/
echo   ^- :5000 dotnet-pos
curl.exe -s -m 5 -o NUL -w "HTTP %%{http_code}" http://localhost:5173/
echo   ^- :5173 dev server
echo.
pause
