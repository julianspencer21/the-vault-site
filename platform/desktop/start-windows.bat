@echo off
rem Double-click to start VaultScope. The first start downloads Node.js from nodejs.org and checks it before use.
title VaultScope
cd /d "%~dp0"
if not exist "app\desktop\launch.mjs" goto unzip
set "V=@V@"
set "K=win-x64"
set "H=@win-x64@"
if /i not "%PROCESSOR_ARCHITECTURE%"=="ARM64" goto picked
set "K=win-arm64"
set "H=@win-arm64@"
:picked
set "R=%LOCALAPPDATA%\VaultScope"
set "N=%R%\node-%V%-%K%\node.exe"
if exist "%N%" goto run
echo Getting VaultScope ready. This happens once and takes about a minute.
if not exist "%R%" mkdir "%R%"
set "T=%R%\download.zip"
"%SystemRoot%\System32\curl.exe" -fL --progress-bar -o "%T%" "https://nodejs.org/dist/%V%/node-%V%-%K%.zip"
if errorlevel 1 goto offline
"%SystemRoot%\System32\certutil.exe" -hashfile "%T%" SHA256 | "%SystemRoot%\System32\findstr.exe" /i "%H%" >nul
if errorlevel 1 goto damaged
"%SystemRoot%\System32\tar.exe" -xf "%T%" -C "%R%"
if errorlevel 1 goto unpack
del "%T%"
:run
"%N%" --disable-warning=ExperimentalWarning "app\desktop\launch.mjs"
if errorlevel 1 goto crashed
exit /b 0
:unzip
echo Please unzip the whole download first: right-click the zip and choose Extract All.
echo Then open this file again from the new folder.
goto end
:offline
echo The download failed. Check your internet connection and try again.
goto end
:damaged
del "%T%"
echo The download was damaged. Please try again.
goto end
:unpack
echo Could not unpack the download.
goto end
:crashed
echo VaultScope stopped unexpectedly. Send the text above and we can fix it.
:end
echo.
pause
exit /b 1
