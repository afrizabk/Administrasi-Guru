# Deployment publik: guru.merotik.web.id

Arsitektur: **Cloudflare Tunnel** (`cloudflared`) → `localhost:3000` (aplikasi Rust).
Tidak ada port masuk yang dibutuhkan; TLS ditangani Cloudflare di edge.

```
Internet ──► Cloudflare (HTTPS 443, sertifikat edge)
               │  CNAME guru → ee374a47-d30b-4445-9cc0-f6640216dc54.cfargotunnel.com (proxied)
               ▼
        cloudflared (koneksi keluar QUIC dari 10.10.10.26)
               │
               ▼
        aplikasi-guru  (localhost:3000)
```

## Kenapa tunnel, bukan port forwarding

- Port 80/443 diblokir di hulu (ISP/modem) sehingga ACME HTTP-01 dan akses HTTPS
  langsung tidak mungkin. Port lain (mis. 9999) sampai ke router, jadi blokirnya
  spesifik pada 80/443.
- Modem ISP memakai DMZ ke MikroTik (192.168.1.10), tetapi 80/443 tetap tidak
  diteruskan karena diblokir.
- Zona `merotik.web.id` sudah dikelola Cloudflare, jadi tunnel adalah jalur
  terbersih tanpa menyentuh router sama sekali.

## Konfigurasi yang aktif

- Tunnel Cloudflare `administrasi-guru` (id `ee374a47-d30b-4445-9cc0-f6640216dc54`),
  ingress: `guru.merotik.web.id` → `http://localhost:3000`,
  `afriza.merotik.web.id` → `http://localhost:3001` (landing page), sisanya 404.
- DNS: CNAME `guru` → `<tunnel-id>.cfargotunnel.com` (proxied); CNAME `afriza` idem.
- `~/.local/bin/cloudflared` (2026.12.2).
- Unit systemd user (terpasang & enabled):
  - `aplikasi-guru.service` - Production (aktif, 127.0.0.1:3000)
  - `aplikasi-guru-qa.service` - QA (aktif, 127.0.0.1:3002)
  - `cloudflared.service` - tunnel (aktif); salinannya ada di `deploy/cloudflared.service`

Token tunnel disimpan di `~/.cloudflared/tunnel.env` (mode 600), dibaca via
`EnvironmentFile` di unit.

## Perintah berguna

```bash
systemctl --user status cloudflared aplikasi-guru
journalctl --user -u cloudflared -f
curl -I https://guru.merotik.web.id/
```

## Catatan

- Agar tetap jalan setelah logout/reboot (butuh sudo sekali):
  `sudo loginctl enable-linger merotik`
- MikroTik: rule NAT 80/443 untuk aplikasi ini sudah dihapus (tidak terpakai).
  Akses manajemen router dari WAN dibatasi rule firewall `administrasi-guru`.
- App membatasi percobaan login per IP; di belakang Cloudflare semua request
  terlihat dari satu IP sehingga rate-limit berlaku global. Perbaikan: baca
  `CF-Connecting-IP` di `src/api.rs`.
- Akses langsung ke `:3000` dari LAN sudah ditutup (app listen `127.0.0.1`).

## Dua lingkungan: QA (lokal) dan Production (publik)

Satu repo git, dua worktree:

| Lingkungan | Direktori | Branch | Port | Akses | Service |
|---|---|---|---|---|---|
| Production | `~/Project/Administrasi-Guru` | `main` | 3000 | publik via Cloudflare Tunnel | `aplikasi-guru` |
| QA | `~/Project/Administrasi-Guru-qa` | `qa` | 3002 | jaringan lokal (`http://10.10.10.26:3002`) | `aplikasi-guru-qa` |

Production listen di `127.0.0.1` (publik lewat tunnel); QA listen di `0.0.0.0:3002`
sehingga bisa diakses dari perangkat lain di jaringan lokal, tetapi tidak diekspos ke internet.
QA punya database dan folder `uploads/` sendiri, jadi uji coba tidak mengganggu data production.

### Alur kerja QA → Production

1. Ubah kode di QA (`~/Project/Administrasi-Guru-qa`), build & restart:
   ```bash
   cd ~/Project/Administrasi-Guru-qa
   cargo build --release && systemctl --user restart aplikasi-guru-qa
   ```
2. Uji di browser: http://127.0.0.1:3002
3. Bila sudah OK, promosikan:
   ```bash
   cd ~/Project/Administrasi-Guru
   deploy/promote.sh "feat: pesan perubahan"
   ```
   Script: commit QA → merge `qa` ke `main` → build release → backup DB →
   restart `aplikasi-guru` → smoke test.
4. Push ke GitHub: `git push origin main`

Menyegarkan database QA dari Production (opsional): `deploy/qa-refresh-db.sh`.
QA dapat diakses dari perangkat lain di jaringan lokal: `http://10.10.10.26:3002`
(tidak diekspos ke internet).
