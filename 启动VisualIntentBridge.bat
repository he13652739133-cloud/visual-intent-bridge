@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Visual Intent Bridge

if not exist "node_modules" (
  echo [Visual Intent Bridge] 首次运行，正在安装依赖...
  call npm install
  if errorlevel 1 (
    echo.
    echo 依赖安装失败，请检查网络或 Node.js 环境。
    pause
    exit /b 1
  )
)

echo [Visual Intent Bridge] 正在启动...
call npm run dev

