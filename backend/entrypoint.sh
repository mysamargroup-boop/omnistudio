#!/bin/sh
set -e

# outputs holds the database and backups: only the app user may write, others on the host cannot read
umask 027
mkdir -p /app/outputs/images /app/outputs/videos /app/outputs/audio /app/outputs/final /app/outputs/trash 2>/dev/null || true
chmod -R u=rwX,g=rX,o= /app/outputs 2>/dev/null || true

exec "$@"
