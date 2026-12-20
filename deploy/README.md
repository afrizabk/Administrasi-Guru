# Deployment publik: guru.merotik.web.id

Arsitektur: **Cloudflare Tunnel** (`cloudflared`) → `localhost:3000` (aplikasi Rust).
Tidak ada port masuk yang dibutuhkan; TLS ditangani Cloudflare di edge.

```
Internet ──► Cloudflare (HTTPS 443, sertifikat edge)
               │  CNAME guru2 → ee374a47-d30b-4445-9cc0-f6640216dc54.cfargotunnel.com (proxied)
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
  ingress: `guru.merotik.web.id` → `http://localhost:3000`, sisanya 404.
- DNS: CNAME `guru2` → `<tunnel-id>.cfargotunnel.com`, proxy ON.
- `~/.local/bin/cloudflared` (2026.12.2).
- Unit systemd user (terpasang & enabled):
  - `aplikasi-guru.service` - backend Rust (aktif)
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
- Direct access ke `:3000` dari LAN masih terbuka (app listen `0.0.0.0`).
