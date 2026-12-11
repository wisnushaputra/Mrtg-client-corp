# Passnet Corporate MRTG & SLA Portal

Portal monitoring traffic MRTG corporate, deteksi Link Down (`> 5 menit`), laporan SLA bulanan mandiri (`Asia/Jakarta` / WIB), dan manajemen tiket NOC untuk **PT PASS INTERNET INDONESIA (Passnet)**.

---

## Arsitektur Sistem (System Architecture)

Aplikasi dibangun dalam satu repositori Next.js 15 App Router yang terintegrasi dengan PostgreSQL 16 (Prisma 6) dan worker monitoring terpisah:

1. **Web Portal & API (`web` container / Next.js App Router):**
   - **Customer Portal (`/login`, `/monitoring`, `/sla`, `/tickets`):**
     - Customer masuk memakai **Username Cacti** dan kata sandi Cacti (`POST /api/auth/login`). Kredensial tidak pernah disimpan sebagai plaintext; cookie sesi Cacti dienkripsi dengan `AES-256-GCM` di tabel `PortalSession`, sementara browser hanya menerima cookie `passnet_session` (`HttpOnly`, `SameSite=Lax`, `Secure` di mode produksi).
     - Grafik MRTG Cacti `1.2.30` (`24 Jam`, `7 Hari`, `30 Hari`) dialirkan melalui proxy server-side anti-IDOR (`/api/graphs/[circuitId]`). Browser customer tidak pernah mengakses server Cacti secara langsung.
   - **Admin NOC Portal (`/admin/login`, `/admin`):**
     - Autentikasi Admin NOC menggunakan tabel lokal `AdminUser` (`scrypt` password hash) agar operasional tiket, threshold, dan SLA tetap berjalan meskipun server Cacti sedang down.
   - **Standalone Monthly SLA Engine (`/sla`, `/api/sla`, `/api/sla/export`):**
     - Menghitung persentase uptime bulanan pada zona waktu `Asia/Jakarta` (`UTC+7`) dari tabel `CircuitAlert` (`LINK_DOWN`, `excludedFromSla = false`) dan `SlaManualEvent` (`DOWNTIME` dihitung, `MAINTENANCE` dilaporkan terpisah sebagai `excludedMinutes`).
     - Mendukung penggabungan interval tumpang-tindih (*union merge*), ekspor CSV (dengan netralisasi formula CSV `=`, `+`, `-`, `@`), serta cetak PDF A4 melalui `@media print`.

2. **Background Monitor Worker (`monitor` container / `scripts/monitor-worker.ts`):**
   - Berjalan periodik setiap `MONITOR_INTERVAL_SEC` detik (default `60`).
   - Melakukan polling `graph_xport.php` CSV dari Cacti `1.2.30` menggunakan akun layanan read-only (`CACTI_SERVICE_USERNAME` dan `CACTI_SERVICE_PASSWORD`).

3. **Database (`postgres` container / PostgreSQL 16):**
   - Menyimpan profil customer tersinkron, mapping circuit (`CustomerCircuit`), sesi terenkripsi (`PortalSession`), tiket & balasan (`Ticket`, `TicketReply`), state threshold (`CircuitThreshold`), alert (`CircuitAlert`), dan event SLA manual (`SlaManualEvent`).

---

## Aturan Link Down (`> 5 Menit`) & Kalkulasi SLA Bulanan

- **Aturan Link Down (`> 5 menit`):**
  - Evaluator memantau sampel traffic `Inbound` dan `Outbound` dari `graph_xport.php`.
  - Traffic bernilai `<= minTrafficBps` (default `0 bps`) atau `NaN`/kosong pada satu sampel awal akan menandai circuit sebagai `SUSPECT` (belum memicu alert).
  - Status berubah menjadi `DOWN` dan membuka `CircuitAlert` (`LINK_DOWN`, `ACTIVE`) **hanya** jika traffic tetap down terus-menerus **lebih dari 300 detik (`> 5 menit`)** across minimal `2` sampel berurutan.
  - Saat traffic pulih di atas threshold, alert otomatis ditutup (`RESOLVED`) dan `downSince` direset.
- **Kalkulasi SLA Bulanan WIB (`UTC+7`):**
  - Batas bulan dihitung presisi dalam WIB (`Asia/Jakarta`), termasuk pemotongan insiden lintas bulan ke `[monthStart, min(nextMonthStart, now)]`.
  - Jika circuit baru dibuat setelah akhir bulan yang diminta, API mengembalikan `hasData: false` (`slaPercent: null`).
  - Permintaan bulan masa depan ditolak dengan HTTP `400 FUTURE_MONTH_NOT_ALLOWED`.

---

## Keamanan Jaringan Cacti HTTP & HTTPS Portal (Wajib di Produksi)

Target Cacti `1.2.30` diakses melalui HTTP (`CACTI_BASE_URL`). Untuk menjaga keamanan kredensial dan sesi:

1. **Private Tunnel / IP Whitelist ke Cacti:**
   - Wajib menempatkan jalur antara VPS portal dan server Cacti `1.2.30` di dalam **WireGuard / VPN privat**, atau membatasi akses port HTTP Cacti dengan **IP whitelist firewall** hanya untuk IP VPS portal.
   - Jangan pernah membuka `CACTI_BASE_URL` ke publik atau meneruskan URL/cookie Cacti mentah ke browser client.
2. **HTTPS Reverse Proxy di Depan VPS Portal:**
   - Pada mode produksi (`NODE_ENV=production`), cookie `passnet_session` diset dengan flag `Secure`. Pasang **Nginx** atau **Caddy** dengan sertifikat TLS/HTTPS di depan port `3000` agar browser mengirim cookie sesi secara aman dan header `X-Forwarded-Proto: https` diteruskan dengan benar.
3. **Read-Only Cacti Service Account:**
   - Buat akun Cacti khusus dengan hak akses **read-only** untuk viewing graph/export (`CACTI_SERVICE_USERNAME` dan `CACTI_SERVICE_PASSWORD`). Jangan gunakan akun administrator Cacti untuk background worker. Jika tidak diset, worker akan melewati polling secara aman (`CACTI_SERVICE_NOT_CONFIGURED`) tanpa crash.

---

## Environment Variables (`.env`)

Salin `.env.example` menjadi `.env` lalu sesuaikan nilainya:

| Variabel | Wajib | Keterangan |
| --- | --- | --- |
| `DATABASE_URL` | Ya | Connection string PostgreSQL (`postgresql://user:pass@host:5432/passnet_mrtg?schema=public`) |
| `CACTI_BASE_URL` | Ya | Base URL HTTP/HTTPS server Cacti `1.2.30` (misal `http://10.10.10.20/cacti`) |
| `SESSION_ENCRYPTION_KEY` | Ya | Kunci `AES-256-GCM`: 64 karakter hex atau minimal 32 byte UTF-8 |
| `SESSION_TTL_HOURS` | Tidak | Masa berlaku sesi portal dalam jam (default `8`) |
| `CACTI_RRA_MAP` | Tidak | JSON opsional pemetaan RRA ID Cacti untuk `daily`, `weekly`, `30d` |
| `CACTI_SERVICE_USERNAME` | Disarankan | Username Cacti read-only untuk background worker polling `graph_xport.php` |
| `CACTI_SERVICE_PASSWORD` | Disarankan | Kata sandi Cacti read-only untuk background worker |
| `MONITOR_INTERVAL_SEC` | Tidak | Interval polling worker dalam detik (default `60`) |
| `SEED_ADMIN_EMAIL` | Opsional | Email awal Admin NOC untuk seeding (`prisma/seed.ts`) |
| `SEED_ADMIN_PASSWORD` | Opsional | Kata sandi awal Admin NOC (min 8 karakter) |
| `POSTGRES_DB` | Opsional (Docker) | Nama database PostgreSQL pada Compose (default `passnet_mrtg`) |
| `POSTGRES_USER` | Opsional (Docker) | User PostgreSQL pada Compose (default `passnet`) |
| `POSTGRES_PASSWORD` | Wajib (Docker) | Kata sandi PostgreSQL pada Compose (wajib diisi di `.env`) |
| `BIND_HOST` | Opsional (Docker) | IP host binding untuk port web (default `127.0.0.1` agar hanya reverse proxy lokal yang mengakses HTTP port `3000`) |
| `PORT` | Opsional (Docker) | Port host untuk container `web` (default `3000`) |

---

## Menjalankan Secara Lokal (Local Development)

Prasyarat: Node.js 22+ dan PostgreSQL 16+.

```bash
# 1. Install dependencies
npm install

# 2. Salin konfigurasi environment
cp .env.example .env

# 3. Sinkronkan schema Prisma ke database lokal
npx prisma generate
npx prisma db push

# 4. Seed Admin NOC awal (menggunakan SEED_ADMIN_EMAIL & SEED_ADMIN_PASSWORD dari .env)
npx tsx prisma/seed.ts

# 5. Jalankan web portal (Terminal 1)
npm run dev

# 6. Jalankan background monitoring worker (Terminal 2)
npm run monitor:worker
```

Jika repositori telah memiliki folder `prisma/migrations`, gunakan `npx prisma migrate dev` (lokal) atau `npx prisma migrate deploy` (produksi).

---

## Deployment VPS dengan Docker Compose

Repositori menyediakan `Dockerfile` multi-stage (`node:22-alpine`) dan `docker-compose.yml` berisi 3 layanan (`postgres`, `web`, `monitor`):

```bash
# 1. Siapkan .env produksi pada server VPS
cp .env.example .env
# Edit .env: wajib isi POSTGRES_PASSWORD yang kuat, SESSION_ENCRYPTION_KEY acak
# (openssl rand -hex 32), DATABASE_URL (mengarah ke host `postgres` bila memakai Compose),
# CACTI_BASE_URL lewat WireGuard/IP privat, CACTI_SERVICE_USERNAME/PASSWORD,
# serta SEED_ADMIN_EMAIL dan SEED_ADMIN_PASSWORD.

# 2. Build dan jalankan seluruh layanan di background
docker compose up -d --build

# 3. Cek status container dan log
docker compose ps
docker compose logs -f web monitor
```

Catatan deployment:
- Layanan `web` menunggu `postgres` sehat (`pg_isready`), menjalankan sinkronisasi schema Prisma + seeding Admin NOC bila env diset, lalu menjalankan `node server.js` yang terikat pada `${BIND_HOST:-127.0.0.1}:${PORT:-3000}` (`127.0.0.1:3000` secara default).
- Layanan `monitor` menunggu `postgres` dan `web` berstatus healthy sebelum menjalankan `npx tsx scripts/monitor-worker.ts`, sehingga tidak mendahului migrasi schema saat boot pertama.
- Arahkan reverse proxy HTTPS (Nginx/Caddy) ke `127.0.0.1:3000` dengan meneruskan header `Host`, `X-Real-IP`, `X-Forwarded-For`, dan `X-Forwarded-Proto`. Jangan membuka port HTTP `3000` langsung ke publik karena mode produksi menandai cookie sesi sebagai `Secure`.

---

## Pengujian, Linting & Build

```bash
# Unit & integration tests (Vitest + coverage)
npm run test:coverage

# TypeScript strict check
npm run typecheck

# ESLint 9 flat config check
npm run lint

# Production standalone build
npm run build

# Playwright E2E + Antislop viewport checks (butuh PostgreSQL test instance & Chromium)
npm run test:e2e
```
