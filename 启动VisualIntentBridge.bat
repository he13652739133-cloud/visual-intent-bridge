@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title Visual Intent Bridge

where npm >nul 2>nul
if errorlevel 1 (
  echo [Visual Intent Bridge] npm was not found. Please install Node.js first.
  pause
  exit /b 1
)

if not exist "node_modules\vite" (
  echo [Visual Intent Bridge] First run: installing dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo [Visual Intent Bridge] npm install failed. Check network and Node.js.
    pause
    exit /b 1
  )
)

set "PORT_INFO=%TEMP%\visual-intent-bridge-port-5173.txt"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$c=Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1; if($c){(Get-CimInstance Win32_Process -Filter \"ProcessId=$($c.OwningProcess)\").CommandLine}" > "%PORT_INFO%" 2>nul

findstr /i /c:"VisualIntentBridge" "%PORT_INFO%" >nul 2>nul
if not errorlevel 1 (
  findstr /i /c:"vite" "%PORT_INFO%" >nul 2>nul
  if not errorlevel 1 (
    echo [Visual Intent Bridge] Dev server is already running on port 5173.
    echo [Visual Intent Bridge] Opening Electron window only...
    start "" "%CD%\node_modules\electron\dist\electron.exe" .
    goto :done
  )
)

netstat -ano | findstr /r /c:":5173 .*LISTENING" >nul 2>nul
if not errorlevel 1 (
  echo [Visual Intent Bridge] Port 5173 is already in use by another process.
  echo Close the process using port 5173, then run this file again.
  echo.
  type "%PORT_INFO%"
  pause
  exit /b 1
)

echo [Visual Intent Bridge] Starting dev server and Electron...
call npm run dev

:done
del "%PORT_INFO%" >nul 2>nul
endlocal
