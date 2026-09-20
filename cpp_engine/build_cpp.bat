@echo off
setlocal enabledelayedexpansion

set CLANG_PATH="C:\Users\sudhanshu\AppData\Local\Microsoft\WinGet\Packages\MartinStorsjo.LLVM-MinGW.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe\llvm-mingw-20260616-ucrt-x86_64\bin\clang++.exe"

echo Compiling market_engine.dll with static runtime...
%CLANG_PATH% -std=c++17 -O3 -shared -static -o "%~dp0market_engine.dll" "%~dp0engine.cpp"

if exist "%~dp0market_engine.dll" (
    echo [SUCCESS] Self-contained market_engine.dll compiled successfully!
    exit /b 0
) else (
    echo [ERROR] Failed to compile market_engine.dll
    exit /b 1
)

