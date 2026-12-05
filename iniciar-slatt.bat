@echo off
setlocal
chcp 65001 >nul
title Slatt - servidor local
cd /d "%~dp0"

rem Sin nada arrancan TODOS los comercios a la vez y en el login se elige en
rem cuál entrar. Con un nombre (iniciar-slatt.bat globaltech) arranca solo ese.
rem Cada comercio tiene su propia base (honeywhale: PosnicPro, la de siempre;
rem los demás: Slatt_<comercio>). Los datos no se mezclan.
set "SLATT_SOLO=%~1"
if not "%SLATT_SOLO%"=="" if not exist "slatt\locales\%SLATT_SOLO%\local.json" (
  echo  [ERROR] No existe el comercio "%SLATT_SOLO%" ^(falta slatt\locales\%SLATT_SOLO%\local.json^)
  pause
  exit /b 1
)
if "%SLATT_SOLO%"=="" (title Slatt - todos los comercios) else (title Slatt - %SLATT_SOLO%)

echo.
echo  ===========================================
echo    Slatt - iniciando servidor local %SLATT_SOLO%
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
echo  Arrancando base de datos + comercios. Cuando esten listos se abre solo
echo  el navegador en la pantalla de login, donde se elige el comercio.
echo  Para apagar todo: Ctrl+C en esta ventana.
echo.

rem La primera vez de un comercio nuevo pide el usuario administrador.
call node slatt\herramientas\iniciar-locales.js %SLATT_SOLO%
goto :eof

:fallo
echo.
echo  [ERROR] Fallo la instalacion de dependencias o la descarga de MongoDB. Revisa los mensajes de arriba.
pause
exit /b 1
