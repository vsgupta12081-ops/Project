@echo off
REM DataRescue - start demo mode locally (Windows)
cd /d "%~dp0"
if not exist .env copy .env.example .env >nul
echo Installing dependencies (first run only)...
if not exist backend\node_modules npm --prefix backend install
if not exist frontend\node_modules npm --prefix frontend install
echo Starting backend on http://localhost:3000 and frontend on http://localhost:4200
start "DataRescue Backend" cmd /k "npm --prefix backend run dev"
start "DataRescue Frontend" cmd /k "npm --prefix frontend start"
echo Open http://localhost:4200 - use Demo Login.
