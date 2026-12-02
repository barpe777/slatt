@echo off
setlocal
chcp 65001 >nul
title Slatt - servidor local
cd /d "%~dp0"

echo.
echo  ===========================================
echo    Slatt - iniciando servidor local
echo  ===========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [ERROR] No se encontro Node.js. Instala Node 22 o superior desde https://nodejs.org
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo  Instalando dependencias principales ^(solo la primera vez^)...
  call npm install
  if errorlevel 1 goto :fallo
)

if not exist "api\node_modules" (
  echo  Instalando dependencias de la API ^(solo la primera vez^)...
  pushd api
  call npm install
  if errorlevel 1 ( popd & goto :fallo )
  popd
)

if not exist "frontend\node_modules" (
  echo  Instalando dependencias del frontend ^(solo la primera vez^)...
  pushd frontend
  call npm install
  if errorlevel 1 ( popd & goto :fallo )
  popd
)

if not exist "mongodb\bin\mongod.exe" (
  echo  Descargando MongoDB 7.0.14 desde mongodb.org ^(unos 600 MB, solo la primera vez^)...
  powershell -NoProfile -Command "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $z=Join-Path $env:TEMP 'mongodb-7.0.14.zip'; $t=Join-Path $env:TEMP 'mongodb-x'; Invoke-WebRequest -Uri 'https://fastdl.mongodb.org/windows/mongodb-windows-x86_64-7.0.14.zip' -OutFile $z -ErrorAction Stop; Expand-Archive $z $t -Force; New-Item -ItemType Directory -Force 'mongodb\bin' | Out-Null; Copy-Item (Join-Path $t 'mongodb-win32-x86_64-windows-7.0.14\bin\*') 'mongodb\bin' -Recurse -Force; Remove-Item $t -Recurse -Force; Remove-Item $z -Force"
  if not exist "mongodb\bin\mongod.exe" goto :fallo
)

echo.
echo  Arrancando base de datos + API. Cuando diga que esta escuchando,
echo  se abre solo http://localhost:3000/public/login.html en el navegador.
echo  Para apagar el servidor: Ctrl+C en esta ventana.
echo.

start "" cmd /c "timeout /t 30 >nul & start http://localhost:3000/public/login.html"
call npm run dev
goto :eof

:fallo
echo.
echo  [ERROR] Fallo la instalacion de dependencias o la descarga de MongoDB. Revisa los mensajes de arriba.
pause
exit /b 1
