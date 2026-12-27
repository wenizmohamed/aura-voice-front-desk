@echo off
setlocal
title AURA Voice Front Desk - single inbound call
cd /d "%~dp0"
echo AURA Voice Front Desk
echo 1920 x 1080  /  Twilio dual-track audio  /  One inbound call
echo.
python -B "%~dp0Recorder\capture.py" %*
set "ret=%errorlevel%"
if "%ret%"=="0" if "%~1"=="" python -B "%~dp0Recorder\show_final.py"
if "%~1"=="" pause
exit /b %ret%
