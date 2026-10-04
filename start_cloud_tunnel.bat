@echo off
title Upstox 24/7 Backend + Cloudflare Tunnel
echo =======================================================
echo    UPSTOX 24/7 CONTINUOUS BACKEND + SECURE CLOUD TUNNEL
echo =======================================================
echo.

:: 1. Check for cloudflared
where cloudflared >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [INFO] Cloudflare tunnel tool not found. Installing via winget...
    winget install --id Cloudflare.cloudflared --silent --accept-source-agreements --accept-package-agreements
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Could not install cloudflared automatically.
        echo Please download it from https://github.com/cloudflare/cloudflared/releases
        pause
        exit /b 1
    )
)

:: 2. Launch Backend in background
echo [1/2] Starting Continuous Python Backend Server on port 8000...
start "Upstox Backend Server" cmd /k "python backend\server.py"

:: Wait 3 seconds for backend to start
timeout /t 3 /nobreak >nul

:: 3. Launch Cloudflare Tunnel
echo.
echo [2/2] Exposing port 8000 to public HTTPS tunnel...
echo Copy the HTTPS URL printed below (e.g. https://xxxx.trycloudflare.com)
echo and paste it into Settings -> Backend API Server URL on your Vercel website!
echo =======================================================
cloudflared tunnel --url http://127.0.0.1:8000

pause
