@echo off
rem usage: dvc.bat                      -> http://localhost:3000
rem        dvc.bat http://host/?r=ABCD  -> join a deployed room
setlocal
rem        dvc.bat ABCD                 -> join room ABCD on localhost
set "U=%~1"
if "%U%"=="" set "U=http://localhost:3000/?r=DVC"
echo %U% | findstr /i "^http" >nul || set "U=http://localhost:3000/?r=%~1"

set "B=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%B%" set "B=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%B%" set "B=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%B%" set "B=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%B%" set "B=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%B%" goto nobrowser

start "" "%B%" --app=%U%#app --window-size=340,300
exit /b 0

:nobrowser
echo Chrome / Edge not found.
pause
