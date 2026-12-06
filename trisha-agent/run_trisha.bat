@echo off
title Trisha AI Assistant
echo ===================================================
echo           TRISHA AI - EXECUTIVE ASSISTANT
echo ===================================================
echo Initializing environment...
cd /d "%~dp0"
"%~dp0.venv\Scripts\python.exe" -u main.py
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo Trisha exited with error code %ERRORLEVEL%.
    pause
)
