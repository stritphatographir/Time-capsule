#!/bin/sh
set -eu
alembic -c 'Time-capsule backend/alembic.ini' upgrade head
exec uvicorn app.main:app --app-dir 'Time-capsule backend' --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*'
