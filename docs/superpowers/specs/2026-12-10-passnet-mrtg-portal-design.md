# Spesifikasi Desain: Portal MRTG Customer Corporate Passnet

**Perusahaan:** PT PASS INTERNET INDONESIA (Passnet)  
**Tanggal:** 2026-12-10  
**Referensi Desain UI:** [passnet-mrtg-portal.figcraft](file:///d:/Kerja/project/Mrtg%20client%20corp/passnet-mrtg-portal.figcraft) (Halaman `Passnet MRTG Portal V5 Corporate`)  
**Status:** Disetujui (2026-12-11)  

---

## 1. Objective & Scope

Membangun portal web monitoring traffic MRTG untuk pelanggan corporate **PT PASS INTERNET INDONESIA (Passnet)** yang di-hosting pada VPS terpisah dari server Cacti, dengan desain antarmuka selaras dokumen V5 Corporate Navy & Cool Ice-Mist.

### Cakupan Fitur Inti (MVP)
- **Login Customer Corporate (Read-Only):** Customer masuk menggunakan akun yang sudah terdaftar di Cacti melalui **Proxy HTTP Session Cacti** di backend Next.js. Customer hanya dapat melihat data miliknya sendiri.
- **Embed Grafik Traffic Cacti Aman:** Backend proxy mengambil gambar PNG langsung dari `graph_image.php` di server Cacti dan menampilkannya pada portal dengan pilihan riwayat:
  - **Per Hari (24 Jam)**
  - **Per Minggu (7 Hari)**
  - **30 Hari**
  - Dilengkapi switcher link/circuit apabila customer memiliki lebih dari 1 link aktif.
- **Fitur Tiket Kendala Customer:** Customer dapat membuat tiket laporan gangguan terkait circuit tertentu, memilih kategori & prioritas, serta memantau status penanganan dan balasan dari tim NOC Passnet.
- **Deteksi Threshold & Notifikasi Link Down (> 5 Menit) di Portal:** Service background monitor di VPS portal memeriksa CSV terbaru dari `graph_xport.php` Cacti `1.2.30`. Jika traffic turun/hilang (`inbound` dan `outbound <= minTrafficBps`, default `0` bps, atau `NaN`) secara terus-menerus selama **lebih dari 5 menit** (`> 300` detik, minimal 2 sampel), portal menandai status `DOWN` dan menampilkan banner peringatan Link Down di halaman Customer & panel Admin NOC, lalu otomatis menutup insiden saat traffic kembali normal (`UP`).
- **Laporan SLA Bulanan Mandiri (`/sla` & Admin NOC):** Portal menghitung persentase SLA bulanan (`Asia/Jakarta`, WIB) secara mandiri di PostgreSQL dari riwayat insiden `LINK_DOWN` (`CircuitAlert`) dan catatan manual NOC (`SlaManualEvent`: gangguan atau maintenance terjadwal) di luar gambar PNG/CSV Cacti. Mendukung pemotongan lintas bulan, penggabungan interval tumpang-tindih agar tidak terhitung ganda, target SLA per circuit (default `99.50%`), penanda pengecualian alert, serta ekspor **CSV** dan **Cetak / Simpan PDF**.
- **Portal Admin NOC (`/admin`):** Tim NOC Passnet dapat memantau daftar akun customer tersinkron, mengatur nama alias circuit atau manual override `local_graph_id`, mengatur aturan threshold, durasi down, dan target SLA per circuit, memantau insiden Link Down aktif, mengecualikan alert atau mencatat maintenance SLA, menangani antrean tiket kendala + mengirim balasan, serta menguji konektivitas ke server Cacti.

### Di Luar Cakupan Fase Awal (Non-Goals)
Disiapkan batas modul yang rapi agar mudah ditambahkan pada fase lanjutan tanpa merombak inti aplikasi:
- Pengiriman notifikasi keluar ke WhatsApp, Telegram, atau Email saat insiden terjadi atau tiket dibuat/dibalas (disiapkan interface hook di `src/services/notifications/`, sementara fase awal hanya tampil di dalam portal).
- Reset password akun Cacti langsung dari portal.
- Aplikasi mobile native Android/iOS.

---

## 2. Keputusan Terkonfirmasi & Asumsi

1. Autentikasi customer corporate memakai **Proxy HTTP Session Cacti**: backend Next.js memverifikasi `username` + `password` ke server Cacti, menyimpan cookie sesi Cacti secara terenkripsi (`AES-256-GCM`) di PostgreSQL, dan **tidak pernah** menyimpan password Cacti.
2. Target server Cacti dikunci ke **Cacti versi `1.2.30`** melalui **jalur HTTP** (`CACTI_BASE_URL=http://...`). Karena jalur internal menggunakan HTTP, koneksi antar VPS portal dan server Cacti **wajib** melalui jaringan privat (VPN/WireGuard) atau pembatasan IP whitelist firewall agar cookie dan kredensial tidak melintas di internet publik tanpa enkripsi.
3. **Admin NOC** menggunakan akun login admin lokal di PostgreSQL (`/admin/login`, password di-hash dengan `scrypt`, seed awal via `.env`) agar panel Admin NOC tetap dapat diakses untuk menangani tiket walaupun server Cacti sedang gangguan atau maintenance.
4. Daftar grafik customer disinkronkan otomatis dari hak akses user di Cacti `1.2.30` saat login (serta tombol sinkronisasi manual), ditambah kemampuan Admin NOC mengatur `displayAlias` agar nama circuit lebih mudah dibaca serta opsi manual override `local_graph_id` bila diperlukan.
5. Konfigurasi **Threshold & Link Down (> 5 Menit)** dikelola 100% di database PostgreSQL portal (tidak bergantung plugin `thold` di Cacti). Background worker di VPS polling endpoint bawaan Cacti `graph_xport.php` memakai 1 akun service Cacti read-only (`CACTI_SERVICE_USERNAME` & `CACTI_SERVICE_PASSWORD` di `.env`, opsional; worker melewati polling secara aman jika env belum diisi).
6. Deployment menggunakan **Docker Compose** (`web` Next.js + `monitor` worker + `postgres` PostgreSQL 16) di 1 VPS terpisah di belakang reverse proxy Nginx/Caddy dengan HTTPS.
7. Target tampilan adalah browser modern desktop (`1440px`) dan mobile (`390px+`).

---

## 3. Tech Stack

- **Runtime & Framework:** Next.js 15 (App Router), React 19, TypeScript 5
- **Styling & UI:** Tailwind CSS 4, Lucide React (token warna, tipografi, dan grid V5 FigCraft)
- **Database & ORM:** PostgreSQL 16 + Prisma 6
- **Integrasi Cacti & Validasi:** `fetch` bawaan Node.js + `cheerio` (HTML/CSRF parser ringan) + `zod` (validasi payload request & environment variables)
- **Keamanan:** Enkripsi cookie sesi Cacti dengan `node:crypto` (`AES-256-GCM`), hashing password admin lokal dengan `node:crypto` (`scrypt`), cookie sesi portal `HttpOnly; Secure; SameSite=Lax`
- **Testing:** Vitest + React Testing Library (unit & integration), Playwright (E2E & verifikasi visual desktop/mobile)
- **Deployment:** Docker + Docker Compose + Nginx/Caddy (HTTPS)

---

## 4. Arsitektur Sistem & Alur Keamanan Proxy Cacti

```text
+-------------------+        HTTPS        +---------------------------+      HTTP/HTTPS (VPN/Whitelist)     +-------------------+
| Browser Customer  | <-----------------> |  Portal Next.js (VPS)     | <---------------------------------> |   Server Cacti    |
| & Admin NOC       |   Cookie Portal     |  - App Router UI          |   Cookie Cacti (Server-Side Only)   |  - index.php      |
+-------------------+   (HttpOnly)        |  - Route Handlers (/api)  |                                     |  - graph_view.php |
                                          |  - Proxy Cacti & Tiket    |                                     |  - graph_image.php|
                                          |  - Monitor Worker (>5m)   |                                     |  - graph_xport.php|
                                          +-------------+-------------+                                     +-------------------+
                                                        |
                                                        v
                                          +---------------------------+
                                          |  PostgreSQL 16 (VPS)      |
                                          |  Prisma ORM               |
                                          +---------------------------+
```

### 4.1 Alur Login Customer (`POST /api/auth/login`)
1. Validasi body request (`username`, `password`) menggunakan `zod`. Terapkan rate limit (`10 percobaan / 15 menit` per kombinasi IP + username).
2. `CactiClient.login()` mengirim `GET {CACTI_BASE_URL}/index.php`, mengambil cookie awal + token `__csrf_magic` (jika ada), lalu mengirim `POST` form login Cacti.
3. Backend memeriksa hasil login (memastikan tidak muncul pesan invalid login atau redirect kembali ke form login).
4. Setelah login Cacti berhasil, backend menjalankan `CactiClient.fetchAllowedGraphs(cactiCookie)` ke `graph_view.php` untuk mem-parsing daftar `(local_graph_id, title)` yang diizinkan untuk user tersebut.
5. Backend melakukan upsert `CustomerProfile` dan sinkronisasi daftar `CustomerCircuit` (`source = SYNCED`) di PostgreSQL.
6. Cookie sesi Cacti dienkripsi memakai `SESSION_ENCRYPTION_KEY` (`AES-256-GCM`, format `iv:authTag:ciphertext`), lalu disimpan ke tabel `PortalSession` bersama token acak 32-byte yang disimpan sebagai hash `SHA-256`.
7. Browser hanya menerima cookie `passnet_session` (`HttpOnly`, `Secure` di production, `SameSite=Lax`). Password Cacti dibuang segera setelah autentikasi selesai.

### 4.2 Alur Proxy Grafik MRTG (`GET /api/graphs/[circuitId]?range=daily|weekly|30d`)
1. Verifikasi cookie `passnet_session` (harus valid & role `CUSTOMER`) dan pastikan `circuitId` dimiliki oleh `session.customerId` (**pencegahan IDOR**: browser tidak pernah mengirim `local_graph_id` mentah).
2. Petakan parameter `range` ke rentang waktu Cacti (`graph_start` & `graph_end`):
   - `daily`: 24 jam terakhir (`86400` detik)
   - `weekly`: 7 hari terakhir (`604800` detik)
   - `30d`: 30 hari terakhir (`2592000` detik)
   - Sertakan dukungan opsional pemetaan `rra_id` via konfigurasi env bila server Cacti lama memerlukannya.
3. Dekripsi cookie sesi Cacti dari `PortalSession` dan panggil:
   `GET {CACTI_BASE_URL}/graph_image.php?action=view&local_graph_id={id}&graph_start={start}&graph_end={end}`
4. Validasi `Content-Type` respons dari Cacti harus berupa gambar (`image/png` atau `image/*`):
   - Jika Cacti membalas HTML atau redirect ke halaman login (artinya sesi Cacti kedaluwarsa), backend mencabut `PortalSession` terkait dan mengembalikan HTTP `401`:
     `{ "ok": false, "error": { "code": "CACTI_SESSION_EXPIRED", "message": "Sesi Cacti berakhir, silakan masuk kembali." } }`
5. Jika valid, alirkan byte PNG ke browser dengan header `Content-Type: image/png` dan `Cache-Control: private, max-age=60`.

### 4.3 Alur Monitor Threshold & Link Down (> 5 Menit)
1. **Sumber Data:** Background worker (`scripts/monitor-worker.ts`) berjalan berkala setiap `MONITOR_INTERVAL_SEC` detik (default `60` detik) di container terpisah (atau dipicu manual oleh Admin NOC lewat `POST /api/admin/alerts/check-now`).
2. **Pengambilan CSV Cacti:** Worker login memakai akun service read-only Cacti, lalu mengambil CSV terbaru untuk tiap circuit aktif (`CircuitThreshold.enabled = true`) melalui:
   `GET {CACTI_BASE_URL}/graph_xport.php?local_graph_id={id}&graph_start={now-1800}&graph_end={now}`
3. **Evaluasi Aturan > 5 Menit (Anti-Flapping):**
   - Satu sampel CSV dihitung sebagai **traffic down** bila `inbound` dan `outbound` keduanya `<= minTrafficBps` (default `0` bps) atau bernilai `NaN`/kosong.
   - Saat sampel pertama bernilai traffic down, status berubah dari `UP`/`UNKNOWN` ke `SUSPECT` dan `downSince` dicatat pada waktu sampel tersebut (belum membuat alert).
   - Circuit masuk status **`DOWN`** dan memicu record `CircuitAlert` (`alertType = LINK_DOWN`, `status = ACTIVE`) **hanya jika** traffic tetap down terus-menerus selama **lebih dari `minDownSeconds`** (`(sampleAt - downSince) > 300` detik secara default) dengan minimal **2 sampel down berurutan**.
   - Ketika sampel berikutnya kembali normal (`inbound > minTrafficBps || outbound > minTrafficBps`, bukan `NaN`), status kembali ke `UP`, `downSince` dikosongkan, dan `CircuitAlert` aktif otomatis ditutup (`status = RESOLVED`, `resolvedAt = now`).
4. **Serialisasi BigInt Aman:** Seluruh field bps (`BigInt`) dikonversi ke `number` atau `string` di layer DTO/API agar respons JSON Next.js selalu valid.

### 4.4 Alur Kalkulasi Laporan SLA Bulanan Mandiri
1. **Batas Waktu & Zona Waktu (`Asia/Jakarta` / WIB, `UTC+7`):** Parameter bulan `YYYY-MM` dipetakan ke `[monthStart, windowEnd]`, di mana `monthStart` adalah tanggal 1 pukul `00:00:00+07:00` dan `windowEnd` adalah `min(awal bulan berikutnya, waktu sekarang)`. Bulan di masa depan ditolak (`400 FUTURE_MONTH_NOT_ALLOWED`). Mendukung bulan 28, 29 (kabisat), 30, dan 31 hari secara presisi.
2. **Sumber Interval Downtime & Maintenance:**
   - **Insiden Otomatis:** `CircuitAlert` bertipe `LINK_DOWN` milik circuit dengan `excludedFromSla = false`, menggunakan `[startedAt, resolvedAt ?? windowEnd]` yang dipotong (`clipped`) ke `[monthStart, windowEnd]`.
   - **Catatan Manual NOC:** `SlaManualEvent` bertipe `DOWNTIME` (`countsTowardSla = true`) ikut dihitung ke downtime SLA; bertipe `MAINTENANCE` (`countsTowardSla = false`) tidak mengurangi SLA tetapi dijumlahkan pada kolom terpisah `excludedMinutes`.
3. **Anti Double-Count (Union Merge):** Seluruh interval downtime yang sudah dipotong diurutkan dan digabungkan (*interval union merge*) sebelum dijumlahkan ke `mergedDowntimeMs`, sehingga insiden otomatis dan manual yang waktunya bertumpukan tidak dihitung dua kali.
4. **Rumus & Guard Kejujuran Data:**
   - Jika `circuit.createdAt > windowEnd` (circuit belum tercatat pada bulan tersebut), sistem mengembalikan `hasData: false` (`slaPercent: null`) dan tidak memalsukan angka `100.00%`.
   - Rumus resmi: `slaPercent = Math.round(((totalWindowMs - mergedDowntimeMs) / totalWindowMs) * 10000) / 100`, dan `meetsTarget = slaPercent >= circuit.targetSlaPercent` (default `99.50%`).
5. **Ekspor Aman:** Endpoint ekspor CSV menetralkan potensi *CSV formula injection* (sel yang diawali `=`, `+`, `-`, `@` diawali tanda petik tunggal `'`), dan UI menyediakan stylesheet `@media print` bersih dengan header resmi PT PASS INTERNET INDONESIA Bandung untuk `Cetak / Simpan PDF` lewat browser tanpa dependensi Chromium berat di VPS.

### 4.5 Kontrol Keamanan Wajib
- **Anti-SSRF:** `CACTI_BASE_URL` hanya dibaca dari environment variable server, tidak pernah berasal dari parameter URL atau input user.
- **Anti-IDOR:** Seluruh endpoint customer (`/api/circuits`, `/api/graphs/[circuitId]`, `/api/tickets`, `/api/tickets/[id]`) wajib memfilter query database dengan `customerId = session.customerId`.
- **Anti-CSRF:** Cookie memakai `SameSite=Lax` disertai verifikasi kesesuaian header `Origin` / `Host` pada semua request mutasi (`POST`, `PATCH`, `DELETE`).
- **Zero Secret Leakage:** Password Cacti tidak disimpan; error internal dari Cacti/PostgreSQL dicatat di server log saja dan disanitasi sebelum dikirim ke UI.

---

## 5. Model Data (Prisma / PostgreSQL)

1. **`AdminUser`**
   - `id` (String, cuid/uuid PK), `email` (String, unique), `name` (String), `passwordHash` (String), `isActive` (Boolean, default true), `createdAt`, `updatedAt`
2. **`CustomerProfile`**
   - `id` (String, PK), `cactiUsername` (String, unique), `companyName` (String?), `picName` (String?), `picPhone` (String?), `isActive` (Boolean, default true), `lastSyncedAt` (DateTime?), `createdAt`, `updatedAt`
3. **`CustomerCircuit`**
   - `id` (String, PK), `customerId` (String, FK -> `CustomerProfile`), `cactiGraphId` (Int), `cactiRawTitle` (String), `displayAlias` (String?), `description` (String?), `source` (Enum: `SYNCED` | `MANUAL_OVERRIDE`), `targetSlaPercent` (Float, default `99.5`), `isActive` (Boolean, default true), `createdAt`, `updatedAt`
   - Constraint: `@@unique([customerId, cactiGraphId])`
4. **`PortalSession`**
   - `id` (String, PK), `tokenHash` (String, unique), `role` (Enum: `CUSTOMER` | `ADMIN`), `customerId` (String?, FK), `adminUserId` (String?, FK), `encryptedCactiCookie` (String?), `expiresAt` (DateTime), `createdAt`, `lastSeenAt` (DateTime)
5. **`Ticket`**
   - `id` (String, PK), `ticketCode` (String, unique, format `TKT-0001`), `customerId` (String, FK), `circuitId` (String?, FK -> `CustomerCircuit`), `category` (Enum: `LINK_DOWN` | `SLOW_CONNECTION` | `PACKET_LOSS` | `GRAPH_ISSUE` | `OTHER`), `priority` (Enum: `NORMAL` | `URGENT`), `status` (Enum: `OPEN` | `IN_PROGRESS` | `RESOLVED`), `subject` (String), `description` (String), `picContact` (String), `createdAt`, `updatedAt`, `resolvedAt` (DateTime?)
6. **`TicketReply`**
   - `id` (String, PK), `ticketId` (String, FK -> `Ticket`), `authorRole` (Enum: `ADMIN` | `CUSTOMER`), `authorName` (String), `message` (String), `createdAt`
7. **`CircuitThreshold`**
   - `id` (String, PK), `circuitId` (String, unique FK -> `CustomerCircuit`), `enabled` (Boolean, default true), `minTrafficBps` (BigInt, default `0`), `minDownSeconds` (Int, default `300`), `maxTrafficBps` (BigInt?), `currentState` (Enum: `UNKNOWN` | `UP` | `SUSPECT` | `DOWN`), `downSince` (DateTime?), `lastSampleAt` (DateTime?), `lastInboundBps` (BigInt?), `lastOutboundBps` (BigInt?), `lastCheckedAt` (DateTime?), `updatedAt`
8. **`CircuitAlert`**
   - `id` (String, PK), `circuitId` (String, FK -> `CustomerCircuit`), `customerId` (String, FK -> `CustomerProfile`), `alertType` (Enum: `LINK_DOWN` | `HIGH_TRAFFIC`), `status` (Enum: `ACTIVE` | `RESOLVED`), `startedAt` (DateTime), `triggeredAt` (DateTime), `resolvedAt` (DateTime?), `message` (String), `excludedFromSla` (Boolean, default false), `slaExclusionReason` (String?), `createdAt`, `updatedAt`
9. **`SlaManualEvent`**
   - `id` (String, PK), `circuitId` (String, FK -> `CustomerCircuit`), `customerId` (String, FK -> `CustomerProfile`), `eventType` (Enum: `DOWNTIME` | `MAINTENANCE`), `startedAt` (DateTime), `endedAt` (DateTime), `countsTowardSla` (Boolean, default true), `reason` (String), `createdByAdminId` (String, FK -> `AdminUser`), `createdAt`, `updatedAt`

---

## 6. Kontrak API & Halaman UI

### 6.1 Format Respons JSON Konsisten
- Sukses: `{ "ok": true, "data": ... }`
- Gagal: `{ "ok": false, "error": { "code": "...", "message": "..." } }`
- Pengecualian: `GET /api/graphs/[circuitId]` mengembalikan binary `image/png` saat sukses, dan JSON error envelope saat gagal (`401`/`403`/`404`/`502`).

### 6.2 Daftar Route Handler API
- **Autentikasi:**
  - `POST /api/auth/login` (login customer via Cacti)
  - `POST /api/auth/admin/login` (login admin NOC lokal)
  - `POST /api/auth/logout` (cabut sesi portal)
  - `GET /api/auth/me` (profil sesi aktif)
- **Customer Monitoring MRTG, Alert & SLA:**
  - `GET /api/circuits` (daftar circuit aktif milik customer login beserta ringkasan state threshold)
  - `POST /api/circuits/sync` (sinkron ulang daftar grafik dari sesi Cacti aktif)
  - `GET /api/graphs/[circuitId]?range=daily|weekly|30d` (proxy PNG Cacti)
  - `GET /api/alerts` (daftar alert Link Down aktif & riwayat terbaru milik customer login, anti-IDOR)
  - `GET /api/sla?month=YYYY-MM&circuitId=...` (kalkulasi SLA bulanan & rincian insiden milik customer login)
  - `GET /api/sla/export?month=YYYY-MM&format=csv` (unduh CSV laporan SLA milik customer login)
- **Customer Tiket Kendala:**
  - `GET /api/tickets` (daftar tiket milik customer + filter status)
  - `POST /api/tickets` (buat tiket baru dengan kode `TKT-XXXX`)
  - `GET /api/tickets/[id]` (detail tiket + daftar `TicketReply` milik customer)
- **Admin NOC Workbench:**
  - `GET /api/admin/customers` (daftar customer tersinkron + jumlah circuit)
  - `PATCH /api/admin/customers/[id]` (ubah `companyName`, `picName`, `picPhone`, `isActive`)
  - `POST /api/admin/customers/[id]/circuits` (tambah/override `cactiGraphId` manual)
  - `PATCH /api/admin/circuits/[circuitId]` (ubah `displayAlias`, `description`, `targetSlaPercent`, `isActive`)
  - `PATCH /api/admin/circuits/[circuitId]/threshold` (atur `enabled`, `minTrafficBps`, `minDownSeconds`, `maxTrafficBps`)
  - `POST /api/admin/circuits/[circuitId]/sla-events` (tambah catatan `DOWNTIME` atau `MAINTENANCE` manual)
  - `GET /api/admin/alerts` (daftar seluruh alert aktif & riwayat terbaru)
  - `POST /api/admin/alerts/check-now` (picu pengecekan CSV Cacti sekarang juga untuk semua circuit aktif)
  - `PATCH /api/admin/alerts/[alertId]/sla` (ubah `excludedFromSla` + `slaExclusionReason` pada alert)
  - `GET /api/admin/sla?month=YYYY-MM&customerId=...` (rekap SLA bulanan seluruh customer corporate)
  - `GET /api/admin/sla/export?month=YYYY-MM&format=csv` (unduh CSV laporan SLA Admin NOC)
  - `GET /api/admin/tickets` (antrean seluruh tiket masuk)
  - `PATCH /api/admin/tickets/[id]` (ubah status tiket: `OPEN`, `IN_PROGRESS`, `RESOLVED`)
  - `POST /api/admin/tickets/[id]/replies` (kirim balasan NOC ke customer)
  - `GET /api/admin/cacti/health` (cek keterjangkauan server Cacti)

### 6.3 Halaman UI & Penyelarasan Desain V5
- `/login`: Halaman Login Corporate (`01 - Login Corporate`) dengan input **Username Cacti** dan Kata Sandi, informasi kontak resmi Passnet Bandung (`+62 813-2442-2005`, WA `+62 89 9224 4777`, `Jl Kalijati Indah Barat No 48, Antapani Kulon, Bandung, Jawa Barat 40291`).
- `/admin/login`: Halaman login terpisah untuk Admin NOC Passnet.
- `/` dan `/monitoring`: Dashboard Monitoring Traffic MRTG (`02` & `05`), berisi header `Read-Only`, context bar pilihan circuit + dot status `UP`/`SUSPECT`/`DOWN`, banner **Link Down (> 5 Menit)** warna Corporate Crimson (`#FDEEEF`/`#B4232C`) bila ada alert aktif + tombol cepat buat tiket, tab `Per Hari (24 Jam)` / `Per Minggu (7 Hari)` / `30 Hari`, viewport gambar PNG Cacti, strip preview 7 hari & 30 hari, kartu bantuan NOC, serta layout mobile `390px` dengan bottom nav dan kontrol min. tinggi `44px`.
- `/sla`: Halaman Laporan SLA Bulanan Customer (`Laporan SLA`), berisi pemilih bulan `YYYY-MM`, tabel ringkasan uptime `%` vs `targetSlaPercent` dengan lencana status `Memenuhi Target` (`#1B6B4F`) atau `Di Bawah Target` (`#B4232C`), rincian daftar insiden downtime & maintenance, serta tombol `Unduh CSV` dan `Cetak / Simpan PDF`.
- `/tickets`: Halaman Tiket Kendala & Dukungan NOC (`03`), berisi filter tab status, daftar tiket hairline beserta balasan NOC, dan form panel `Buat Tiket Kendala Baru`.
- `/admin`: Halaman Admin NOC Workbench (`04`), berisi panel Alert Link Down Aktif + tombol `Cek Sekarang`, tabel customer tersinkron, antrean tiket masuk, tab **Laporan SLA** (exclude/include alert, tambah event manual `DOWNTIME`/`MAINTENANCE`, ekspor CSV/PDF), dan panel inspektor untuk mengatur alias/override `local_graph_id`, `targetSlaPercent`, serta konfigurasi threshold (`minTrafficBps`, `minDownSeconds`, `enabled`) per circuit.
- **Token Visual V5:** Menggunakan tepat 7 keluarga warna V5 (`#12264A`, `#19376D`, `#2155A4`, `#EBF2FC`, `#A83254`, `#FDF0F4`, `#F4F7FB`, `#EDF2F8`, `#1B6B4F`, `#EAF6F1`, `#8E520E`, `#FEF5E7`, `#B4232C`, `#FDEEEF`, border `#7A8CA5`), skala huruf `12/14/18/24/36px`, radii `4/6/8px`, tanpa gradasi/neon, serta state eksplisit **Memuat**, **Kosong**, **Gagal Muat**, dan **Sesi Cacti Berakhir**.

---

## 7. Commands

```bash
npm run dev                  # Menjalankan server development Next.js
npm run build                # Build production Next.js
npm run typecheck            # Pemeriksaan tipe TypeScript (tsc --noEmit)
npm run lint                 # Pemeriksaan ESLint
npm test                     # Menjalankan unit & integration test Vitest
npm run test:coverage        # Test + laporan coverage
npm run test:e2e             # Menjalankan E2E & check layout Playwright
npx prisma migrate dev       # Menjalankan migrasi schema PostgreSQL
docker compose up -d --build # Menjalankan aplikasi Next.js + PostgreSQL di VPS
```

---

## 8. Project Structure

```text
src/
  app/                      # Halaman App Router (/login, /monitoring, /sla, /tickets, /admin) & /api/*
  components/               # Komponen UI V5 (layout, mrtg, sla, tickets, admin)
  services/
    cacti/                  # HTTP session client, HTML/CSV parser Cacti 1.2.30, graph proxy
    auth/                   # Session DB, enkripsi AES-256-GCM, scrypt admin, rate limiter
    customers/              # Sinkronisasi profil & circuit alias
    monitoring/             # Evaluator aturan Link Down (> 5 menit) & service polling graph_xport
    sla/                    # Kalkulator SLA bulanan mandiri (WIB, union merge) & ekspor CSV
    tickets/                # CRUD tiket kendala, kode TKT-XXXX, balasan NOC
    notifications/          # Interface hook ekstensi untuk notifikasi WA/Telegram/Email masa depan
  scripts/
    monitor-worker.ts       # Worker polling berkala threshold & link down
  lib/                      # prisma.ts, env.ts (validasi Zod), http.ts (JSON envelope)
prisma/
  schema.prisma             # Model PostgreSQL
  seed.ts                   # Seed Admin NOC awal dari .env
tests/                      # Unit & integration tests (termasuk fixture HTML/PNG Cacti)
e2e/                        # Playwright E2E tests (1440px desktop & 390px mobile)
docs/superpowers/           # Dokumen spesifikasi & rencana implementasi
```

---

## 9. Code Style

Semua handler API memvalidasi input menggunakan Zod, memanggil lapisan service terpisah, memakai transformasi immutable, dan mengembalikan JSON error envelope secara eksplisit tanpa silent error swallowing.

```typescript
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireCustomerSession } from "@/services/auth/session";
import { createCustomerTicket } from "@/services/tickets/service";

const createTicketSchema = z.object({
  circuitId: z.string().min(1).optional(),
  category: z.enum(["LINK_DOWN", "SLOW_CONNECTION", "PACKET_LOSS", "GRAPH_ISSUE", "OTHER"]),
  priority: z.enum(["NORMAL", "URGENT"]),
  subject: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(2000),
  picContact: z.string().trim().min(6).max(60),
});

export async function POST(request: Request) {
  const session = await requireCustomerSession();
  if (!session) {
    return NextResponse.json(
      { ok: false, error: { code: "UNAUTHORIZED", message: "Silakan masuk terlebih dahulu." } },
      { status: 401 }
    );
  }

  const parsed = createTicketSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: { code: "VALIDATION_ERROR", message: "Data tiket belum lengkap atau tidak valid." } },
      { status: 400 }
    );
  }

  const ticket = await createCustomerTicket({ customerId: session.customerId, ...parsed.data });
  return NextResponse.json({ ok: true, data: ticket }, { status: 201 });
}
```

---

## 10. Testing Strategy

- **Alur TDD (RED-GREEN-REFACTOR):** Setiap layanan dan route API ditulis test-nya terlebih dahulu sebelum implementasi.
- **Target Coverage:** Minimal **80%** pada seluruh modul di `src/services/` dan `src/app/api/`.
- **Mock Fixture Cacti (Tanpa Ketergantungan Server Live saat CI):** Menguji parser login CSRF, `graph_view.php`, dan CSV `graph_xport.php` (termasuk sampel `NaN` dan `0 bps`) terhadap fixture Cacti `1.2.30`, serta respons binary PNG vs HTML redirect pada proxy `graph_image.php`.
- **Uji Threshold & Link Down (> 5 Menit):**
  - Traffic down selama `<= 300` detik (`5` menit) atau baru 1 sampel masih berstatus `SUSPECT` dan belum memicu `CircuitAlert`.
  - Traffic down terus-menerus selama `> 300` detik (misal `360` detik) dengan >= 2 sampel memicu `DOWN` dan `CircuitAlert` (`ACTIVE`).
  - Traffic kembali normal menutup alert (`RESOLVED`) dan mereset `downSince`.
  - Field `BigInt` (`minTrafficBps`, `lastInboundBps`) terserialisasi aman ke JSON tanpa exception.
- **Uji Kalkulasi SLA Bulanan Mandiri:**
  - Insiden lintas batas bulan dipotong presisi terhadap batas bulan WIB (`Asia/Jakarta`), termasuk tahun kabisat (29 Februari).
  - Insiden otomatis dan catatan manual yang tumpang-tindih digabungkan (*union merge*) agar downtime tidak terhitung ganda.
  - Alert dengan `excludedFromSla = true` atau event `MAINTENANCE` tidak mengurangi persentase SLA dan muncul terpisah di `excludedMinutes`.
  - Circuit yang baru dibuat setelah akhir bulan yang diminta mengembalikan `hasData: false` (`slaPercent: null`), dan ekspor CSV menetralkan sel awalan `=`, `+`, `-`, `@`.
- **Uji Keamanan Wajib:**
  - Customer A tidak dapat mengambil grafik maupun detail tiket milik Customer B (`403`/`404` anti-IDOR).
  - Parameter `range` selain `daily|weekly|30d` ditolak (`400`).
  - Saat Cacti mengembalikan halaman login pada endpoint gambar, sesi portal tercabut dan API mengembalikan `401 CACTI_SESSION_EXPIRED`.
  - Akses endpoint `/api/admin/*` menggunakan sesi customer ditolak (`403`).
- **Uji E2E & Antislop Runtime:** Playwright menguji alur login customer, ganti range `24 Jam`/`7 Hari`/`30 Hari`, buat tiket, serta alur Admin NOC membalas tiket pada viewport `1440px` dan `390px` dengan verifikasi zero horizontal overflow dan kontras >= WCAG AA.

---

## 11. Boundaries

- **Always:**
  - Validasi semua input user dan env variable dengan Zod.
  - Lindungi setiap Route Handler dengan verifikasi sesi + role yang sesuai.
  - Jalankan `npm test`, `npm run typecheck`, `npm run lint`, dan `npm run build` sebelum menyatakan perubahan selesai.
  - Terapkan standar visual & aksesibilitas V5 FigCraft serta bebas AI slop.
- **Ask First:**
  - Perubahan struktur schema database setelah migrasi awal diterapkan.
  - Penambahan library/dependency baru di luar daftar pada Bab 3.
  - Perubahan mekanisme autentikasi ke Cacti (misalnya beralih dari HTTP Session ke Query DB langsung).
- **Never:**
  - Menyimpan password plaintext Cacti di database, cookie, atau log.
  - Mengekspos `CACTI_BASE_URL` atau cookie Cacti mentah ke browser client.
  - Menyimpan secret, kunci enkripsi, atau kredensial Admin di repositori Git.
  - Menonaktifkan atau melonggarkan assertion test yang gagal demi meloloskan build.

---

## 12. Success Criteria

1. Customer dapat login ke portal memakai username & password akun Cacti yang aktif, melihat daftar circuit yang terotorisasi, dan berganti tampilan grafik **Per Hari (24 Jam)**, **Per Minggu (7 Hari)**, dan **30 Hari** melalui `/api/graphs/[circuitId]`.
2. Customer tidak dapat mengakses grafik atau tiket milik customer lain meskipun memanipulasi ID pada URL atau API (ditolak HTTP `403`/`404`).
3. Customer dapat membuat tiket kendala baru dengan kode unik `TKT-XXXX`, serta melihat pembaruan status dan balasan dari tim NOC Passnet.
4. Admin NOC dapat login melalui `/admin/login`, melihat customer tersinkron, mengatur alias/override `local_graph_id`, mengatur threshold & melihat alert Link Down aktif, memperbarui status tiket, dan mengirim balasan.
5. Worker/evaluator threshold menandai circuit `DOWN` hanya setelah traffic turun/hilang terus-menerus **lebih dari 5 menit** (`> 300` detik), menampilkan banner Link Down di portal Customer & Admin NOC, lalu menutup alert otomatis saat traffic pulih.
6. Customer & Admin NOC dapat melihat laporan SLA bulanan mandiri (`/sla` & `/admin`) hasil kalkulasi interval downtime portal (tanpa mengandalkan PNG/CSV Cacti), mengecualikan alert atau menambah event maintenance di sisi Admin, serta mengunduh laporan CSV dan mencetak PDF.
7. Seluruh suite test lulus (`coverage >= 80%` pada modul layanan), `npm run typecheck` dan `npm run build` bebas error, serta UI desktop (`1440px`) dan mobile (`390px`) lolos pemeriksaan visual & aksesibilitas Antislop tanpa horizontal overflow.

---

## 13. Keputusan Terkonfirmasi (Tertutup)

1. **Versi & Jalur Cacti:** Server target menggunakan **Cacti `1.2.30`** melalui **HTTP** (dengan kewajiban pengamanan transport melalui VPN/WireGuard atau IP whitelist antar VPS dan server Cacti).
2. **Autentikasi Admin NOC:** Dikonfirmasi menggunakan **akun lokal portal** (`/admin/login`) agar manajemen tiket dan circuit tetap berjalan meski server Cacti sedang down.
3. **Sinkronisasi Desain FigCraft V5:** Label login dan daftar akun customer pada [passnet-mrtg-portal.figcraft](file:///d:/Kerja/project/Mrtg%20client%20corp/passnet-mrtg-portal.figcraft) telah diperbarui menjadi **Username Cacti** dan terminologi akun tersinkron Cacti.
4. **Threshold & Notifikasi Link Down di Portal:** Ditambahkan langsung ke MVP menggunakan polling CSV `graph_xport.php` Cacti `1.2.30`, aturan traffic down terus-menerus **lebih dari 5 menit** (`> 300` detik), serta tampilan alert di dalam portal Customer & Admin NOC terlebih dahulu (ekstensi WA/Telegram/Email disiapkan lewat hook untuk fase berikutnya).
5. **Laporan SLA Bulanan Mandiri:** Ditambahkan langsung ke MVP dengan kalkulasi mandiri berbasis PostgreSQL (`CircuitAlert` + `SlaManualEvent`, batas WIB `Asia/Jakarta`, penggabungan interval tumpang-tindih anti double-count), halaman `/sla`, kontrol Admin NOC, serta ekspor CSV dan Cetak/Simpan PDF browser.
