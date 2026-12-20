#!/usr/bin/env bash
# Salin database production ke QA (QA dihentikan sementara agar aman).
# Pakai: deploy/qa-refresh-db.sh
set -euo pipefail

PROD_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
QA_DIR="${PROD_DIR}-qa"

[ -d "$QA_DIR" ] || { echo "QA worktree tidak ditemukan di $QA_DIR"; exit 1; }

echo "==> Menghentikan QA"
systemctl --user stop aplikasi-guru-qa || true

echo "==> Backup DB QA lama"
if [ -f "$QA_DIR/data/app.db" ]; then
  cp "$QA_DIR/data/app.db" "$QA_DIR/data/app.db.bak-$(date +%Y%m%d-%H%M%S)"
fi

echo "==> Menyalin DB production -> QA (aman dengan .backup)"
mkdir -p "$QA_DIR/data"
rm -f "$QA_DIR/data/app.db-wal" "$QA_DIR/data/app.db-shm"
python3 - "$PROD_DIR/data/app.db" "$QA_DIR/data/app.db" <<'PY'
import sqlite3, sys
src, dst = sys.argv[1], sys.argv[2]
with sqlite3.connect(src) as s, sqlite3.connect(dst) as d:
    s.backup(d)
PY

echo "==> Menjalankan QA kembali"
systemctl --user start aplikasi-guru-qa
sleep 1
curl -fsS -o /dev/null http://127.0.0.1:3002/ && echo "OK - QA merespons di http://127.0.0.1:3002"
