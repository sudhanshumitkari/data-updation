@echo off
title Upstox Continuous Market Streamer
echo =======================================================
echo    UPSTOX CONTINUOUS MARKET STREAMER
echo    C++ Core Engine + Python WebSocket + React.js UI
echo =======================================================
echo.

:: Check if C++ DLL exists
if not exist "%~dp0cpp_engine\market_engine.dll" (
    echo [INFO] Building C++ High-Performance Engine...
    call "%~dp0cpp_engine\build_cpp.bat"
)

:: Launch browser after 2 seconds in background
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:8000"

:: Start Python Backend Server
echo [INFO] Starting Backend Server on http://127.0.0.1:8000 ...
python "%~dp0backend\server.py"
pause

