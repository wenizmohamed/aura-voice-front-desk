@echo off
setlocal
title AURA Voice Front Desk - existing phone line
cd /d "%~dp0"
python -B "%~dp0Recorder\configure_line.py" %*
set "ret=%errorlevel%"
if "%~1"=="" pause
exit /b %ret%
