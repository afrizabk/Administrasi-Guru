#!/usr/bin/env bash
# Promosikan perubahan dari QA (branch qa) ke Production (branch main).
#
# Pakai: deploy/promote.sh ["pesan commit"]
#
# Alur: commit perubahan QA -> merge ke main -> build release ->
# backup database production -> restart service -> smoke test.
set -euo pipefail

PROD_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
QA_DIR="${PROD_DIR}-qa"
SERVICE=aplikasi-guru
MSG="${1:-chore(qa): promosi dari QA}"

[ -d "$QA_DIR/.git" ] || [ -f "$QA_DIR/.git" ] || { echo "QA worktree tidak ditemukan di $QA_DIR"; exit 1; }

echo "==> 1/5 Commit perubahan QA"
cd "$QA_DIR"
git add -A
if git diff --cached --quiet; then
  echo "    tidak ada perubahan baru di QA"
else
  git commit -m "$MSG"
fi

echo "==> 2/5 Merge QA -> production (main)"
cd "$PROD_DIR"
git merge qa --no-edit

echo "==> 3/5 Build release"
cargo build --release

echo "==> 4/5 Backup database production"
BK="data/backup-$(date +%Y%m%d-%H%M%S)"
mkdir -p "$BK"
cp data/app.db "$BK"/ 2>/dev/null || true
cp data/app.db-wal "$BK"/ 2>/dev/null || true
cp data/app.db-shm "$BK"/ 2>/dev/null || true
echo "    backup di $BK"

echo "==> 5/5 Restart service + smoke test"
systemctl --user restart "$SERVICE"
sleep 2
if curl -fsS -o /dev/null http://127.0.0.1:3000/; then
  echo "    OK - production merespons di http://127.0.0.1:3000"
else
  echo "    GAGAL - production tidak merespons, cek: journalctl --user -u $SERVICE -n 50"
  exit 1
fi

echo "Selesai. Perubahan dari QA sudah aktif di production (dan di https://guru.merotik.web.id)."
echo "Jangan lupa: git push origin main"
