#!/usr/bin/env bash
# Start backend (port 8000) and frontend (port 5173) for local development.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
: "${DEMO_PASSWORD:?Set DEMO_PASSWORD to create the demo accounts}"
(cd "$ROOT/backend" && uvicorn app.main:app --reload --port 8000) &
(cd "$ROOT/frontend" && npm run dev) &
wait
