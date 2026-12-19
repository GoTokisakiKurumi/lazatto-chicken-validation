# Product Readiness Audit — Lazatto Chicken Closing

Tanggal audit: 2026-12-19  
Scope: project Lazatto Chicken Closing saja. Audit tidak mengubah source code, database, atau data operasional.

## A. Executive Summary

Project memiliki struktur yang cukup rapi untuk pilot: business logic dipisahkan, semua endpoint data memakai session, input closing divalidasi, menu `UNMAPPED` memblokir kalkulasi, hasil dihitung ulang di backend, dan storage memakai atomic write + file lock.

Namun project belum layak dijual secara profesional. Default runtime membuka server ke IP LAN (`server.js:36-37`), sedangkan login memakai HTTP biasa; password POS dapat terbaca oleh pihak di jaringan lokal. Selain itu tidak ada prosedur backup/restore outlet yang dapat dijalankan operator, dan sesi hilang saat restart.

Persentase kesiapan tidak saya tetapkan karena belum dapat dibuktikan lewat browser Android nyata, POS production, uji jaringan, backup/restore, atau load test. Keputusan: **LAYAK UJI COBA TERBATAS**, belum layak jual.

## B. Audit Findings

| ID | Area | Temuan | Severity | File/Baris | Rekomendasi |
|---|---|---|---|---|---|
| SEC-01 | Security / Deployment | Bila `HOST` tidak diatur, server memilih IP non-loopback pertama dan listener aktif di LAN. Login dikirim ke server aplikasi melalui HTTP; warning di kode sendiri menyatakan password tidak terenkripsi. Pada audit, server aktif di `192.168.43.147:3000`. | **CRITICAL** | `server.js:22-37,77-84` | Default ke `127.0.0.1` atau wajibkan konfigurasi eksplisit untuk LAN; untuk akses HP gunakan HTTPS/reverse proxy yang terdokumentasi dan diuji. Jangan menjual konfigurasi default saat ini. |
| DATA-01 | Data integrity / Operations | Data operasional hanya JSON lokal. Backup yang ada hanya dibuat saat migrasi legacy, tidak ada command/prosedur backup, restore, verifikasi backup, atau pemulihan tablet rusak. | **HIGH** | `src/storage/migrateLegacy.js:33-44`; `README.md:27-29,81-85` | Sediakan backup terjadwal/manual, restore yang aman, verifikasi integritas, dan SOP penggantian perangkat sebelum deployment outlet. |
| DATA-02 | Data integrity | JSON corrupt menyebabkan read gagal dan request menjadi `INTERNAL_ERROR`; tidak ada fallback recovery atau pemulihan dari backup. Atomic write mencegah sebagian write, tetapi tidak menyelesaikan kerusakan file yang sudah ada. | **HIGH** | `src/storage/jsonStore.js:15-20,76-89`; `src/storage/history.js:41-47` | Tambahkan validasi startup/health storage, backup rotasi, recovery terkontrol, dan alarm operator. Uji corrupt-file + restore end-to-end. |
| OPS-01 | Deployment / Availability | Sesi disimpan di memory dan login limiter juga memory. Restart mengeluarkan semua user; beberapa instance tidak berbagi sesi/limiter. Ini didokumentasikan tetapi belum ada recovery workflow untuk outlet. | **HIGH** | `src/http/sessions.js:5-25`; `src/http/auth.js:25-44` | Dokumentasikan single-instance requirement dan login ulang, atau gunakan session store persisten bila multi-instance/availability diperlukan. Tambahkan prosedur restart aman. |
| OPS-02 | Runtime error handling | Percobaan menjalankan server kedua pada port yang sama menghasilkan `EADDRINUSE` sebagai unhandled `error` event dan proses exit. Tidak ada handler listener error atau pesan operasional yang rapi. | **MEDIUM** | `server.js:80-85` | Tangani error `listen`, tampilkan instruksi perbaikan, dan uji restart/port conflict di Termux. |
| SEC-02 | Security hardening | Express hanya mematikan `x-powered-by`; tidak ada CSP, HSTS (untuk mode HTTPS), atau security headers defense-in-depth. Tidak ditemukan dependency security middleware. | **MEDIUM** | `server.js:51-64`; `package.json:15-18` | Tambahkan header yang sesuai deployment, terutama CSP dan HSTS saat HTTPS; verifikasi tidak merusak print/UI. |
| DEP-01 | Compatibility | `package.json` mensyaratkan Node `>=20`; runtime audit adalah Node `v24.22.3`. Tidak ada matrix test pada Node 20 LTS atau device Termux Android yang bersih. | **MEDIUM** | `package.json:12-18`; `README.md:7-20` | Uji instalasi bersih pada Node 20 LTS/Termux yang ditargetkan, termasuk permission storage, restart, dan akses browser HP. |
| TEST-01 | QA evidence | Automated test hanya memakai fake POS/fetch dan test HTTP lokal; belum membuktikan respons POS production, browser Android nyata, jaringan Wi-Fi berubah, printer, atau restore. | **MEDIUM** | `test/*.test.js`; `test/lazattoApi.test.js:1-100` | Tambahkan staging/integration checklist dan device acceptance test sebelum penjualan. |
| UX-01 | UI/UX | Static test membuktikan viewport mobile, breakpoint, loading/error/empty text, dan navigasi dasar, tetapi tidak membuktikan visual layout pada ukuran HP, keyboard Android, touch, orientation, atau slow network. | **MEDIUM** | `public/index.html:12-292`; `public/styles.css:380-440`; `test/frontend.test.js:11-69` | Lakukan UAT pada minimal satu HP Android kecil dan tablet, termasuk keyboard, rotate, reconnect, serta print flow. |
| BUS-01 | Business logic | Rumus pack dan pembatas bongkaran diimplementasikan: 1 pack menjadi 5 dada/paha atas + 2 paha bawah + 2 sayap, ekuivalen 3 dada + 2 paha atas + 2 paha bawah + 2 sayap. `Chicken Extra` tidak otomatis menjadi empat potongan; hanya komposisi mapping yang dihitung. | **PASS** | `src/business/closing.js:3-7,32-50`; `src/business/identification.js:13-19`; `test/calculator.test.js:7-90` | Pertahankan. Tambahkan regression case bisnis dari POS aktual bila ada perubahan format. |
| BUS-02 | Business logic | `CHICKEN` aktif dihitung berdasarkan komposisi, `NON_CHICKEN`/`EXCLUDED` tidak menambah ayam, dan menu tidak dikenal dikembalikan sebagai `UNMAPPED`. | **PASS** | `src/business/identification.js:3-21`; `src/http/closingService.js:118-121,195-201`; `test/calculator.test.js:32-90`; `test/api.test.js:273-279` | Pertahankan. |
| BUS-03 | Business logic | Backend menolak calculate/save bila ada `UNMAPPED`; save menghitung ulang di server dan duplicate save berdekatan diuji. | **PASS** | `src/http/closingService.js:195-201,220-260`; `test/api.test.js:241-291,324-331` | Pertahankan. |
| BUS-04 | Business logic | Gabungan `ALL` mengambil tiga shift secara all-or-nothing, menjumlahkan menu per kode, dan test mencakup kegagalan salah satu shift. | **PASS** | `src/http/closingService.js:59-101`; `test/allShifts.test.js:82-150` | Pertahankan. |
| SEC-03 | Security / Session | Cookie session memakai `HttpOnly` dan `SameSite=Strict`, ID random 32 byte, sesi dicabut saat logout/login baru, dan seluruh route data berada di `requireSession`. | **PASS** | `src/http/auth.js:21-23,116-149`; `src/http/sessions.js:30-48`; `test/api.test.js:591-664` | Pertahankan; Secure cookie tetap bergantung pada HTTPS/proxy production. |
| DATA-03 | Data integrity | Storage memakai lock intra-process + lock directory lintas proses dan atomic temp-file rename; isolasi outlet diuji. | **PASS** | `src/storage/jsonStore.js:22-89`; `src/storage/outletContext.js`; `test/jsonStore.test.js`, `test/outletStorage.test.js`, `test/api.test.js:665-711` | Pertahankan; tetap perlu backup/restore nyata. |
| API-01 | Backend / API | Request validation, error mapping upstream, timeout POS, dan larangan menganggap kegagalan POS sebagai penjualan nol sudah ter-cover test. | **PASS** | `src/http/validation.js:13-160`; `src/integrations/lazattoApi.js:35-82,127-180`; `test/api.test.js:200-239,529-580`; `test/lazattoApi.test.js` | Pertahankan; lakukan integration test terhadap respons POS staging/production yang disensor. |

## C. Testing Results

| Pemeriksaan | Hasil | Catatan |
|---|---:|---|
| Automated tests `npm test` | **128 pass, 0 fail, 0 skipped** | Selesai, 16.6 detik. Test memakai fake POS dan temporary data untuk banyak skenario. |
| Syntax check `node --check` | **Pass** | `server.js`, source JS, public JS, dan test JS diperiksa. |
| Dependency audit `npm audit --omit=dev --audit-level=low` | **0 vulnerability** | Dependency production yang terpasang diaudit; ini bukan pengganti review konfigurasi deployment. |
| Validitas JSON data project | **72 valid, 0 invalid** | Seluruh file `.json` di bawah `data/` diparse read-only. |
| Smoke `GET /api/health` | **Pass, HTTP 200** | Server yang sudah berjalan merespons. |
| Smoke endpoint tanpa session | **Pass kontrol auth, HTTP 401** | `GET /api/history` ditolak tanpa cookie. |
| Start server kedua | **Fail operasional** | Gagal `EADDRINUSE` karena port sudah dipakai server aktif; kegagalan berupa unhandled event, dicatat sebagai OPS-02. |
| POS live / response production | **Belum dilakukan** | Tidak ada kredensial/otorisasi untuk memakai akun POS production dan tidak aman mengklaim integrasi live lulus. |
| Browser Android/device UAT | **Belum dilakukan** | Tidak ada automated browser/device harness dalam project. |
| LAN HTTPS, jaringan putus/berubah, printer | **Belum dilakukan** | Membutuhkan environment fisik/outlet. |
| Backup, restore, tablet replacement | **Belum dilakukan** | Tidak ada workflow restore yang tersedia untuk diuji. |
| Load/concurrency real multi-user | **Belum dilakukan** | Unit test lock/concurrent save ada, tetapi bukan load test server atau filesystem Termux produksi. |

## D. Release Blockers

1. **SEC-01:** jangan expose default HTTP listener ke LAN; tetapkan desain akses HP yang terenkripsi dan diuji.
2. **DATA-01/DATA-02:** sediakan dan uji backup, restore, corrupt-file recovery, serta SOP pemindahan ke tablet baru.
3. **OPS-02:** perbaiki error handling startup/port conflict agar deployment tidak berakhir dengan unhandled exception.
4. Selesaikan acceptance test outlet: POS nyata/staging, browser Android, Wi-Fi reconnect, dan print flow.
5. Dokumentasikan instalasi outlet baru, konfigurasi host/IP, HTTPS, update tanpa menghapus data, backup, restore, dan restart.

## E. Improvement Backlog

- Security headers defense-in-depth (SEC-02).
- Uji Node 20 LTS dan Termux bersih sebagai compatibility matrix (DEP-01).
- Pertimbangkan session store persisten hanya bila kebutuhan multi-instance/availability muncul (OPS-01).
- Tambahkan browser automation atau checklist device regression untuk UI/UX (UX-01).
- Tambahkan health check storage dan alert yang membedakan POS down, JSON corrupt, dan disk penuh.

## F. Final Verdict

**Belum layak dijual; layak uji coba terbatas pada lingkungan yang dikontrol.**

Kualitas automated test dan business logic inti sudah baik, tetapi risiko keamanan jaringan dan ketiadaan pemulihan data merupakan risiko langsung terhadap kredensial POS dan riwayat closing outlet. Project baru dapat naik ke **layak jual bersyarat** setelah seluruh release blocker ditutup dan dibuktikan dengan acceptance test deployment nyata.
