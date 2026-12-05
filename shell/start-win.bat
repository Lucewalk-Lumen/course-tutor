@echo off
rem ============================================================
rem  Digital textbook launcher - double click to run offline
rem  Uses goto branches and keeps parentheses out of echo lines
rem  so cmd.exe never mis-parses the file.
rem ============================================================
setlocal EnableExtensions
chcp 65001 >nul
set "DIR=%~dp0"
set "NODE="
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE set "NODE=%%i"
if defined NODE goto RUN
echo [INFO] Node.js not found on this PC.
echo        Opening reading mode in your browser instead - all offline.
echo        Reading, glossary, self-tests and cases all work this way.
echo        To enable the local server features, install Node.js from https://nodejs.org then rerun.
echo.
start "" "%DIR%index.html"
pause
exit /b 0
:RUN
echo Starting digital textbook local server ...
echo Node: %NODE%
echo.
set "ZHSW_AUTOEXIT=1"
"%NODE%" "%DIR%serve.js"
echo.
echo Server stopped. Press any key to close.
pause >nul
