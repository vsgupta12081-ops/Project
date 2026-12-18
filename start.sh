#!/usr/bin/env bash
# DataRescue - start demo mode locally (Linux/macOS)
set -e
cd "$(dirname "$0")"
[ -f .env ] || cp .env.example .env
echo "Installing dependencies (first run only)..."
[ -d backend/node_modules ] || npm --prefix backend install
[ -d frontend/node_modules ] || npm --prefix frontend install
echo "Starting backend on http://localhost:3000 and frontend on http://localhost:4200"
npm --prefix backend run dev &
npm --prefix frontend start
