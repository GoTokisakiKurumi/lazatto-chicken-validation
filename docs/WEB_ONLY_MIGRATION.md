# Perubahan Arah Produk: Website Only (berlaku 25 November 2026)

Dokumen ini mencatat audit, rencana, dan risiko penghapusan CLI. Disusun **sebelum** kode diubah.
Baseline: 126 test lulus. Salinan sebelum perubahan disimpan di luar proyek.

## 1. Hasil audit dependensi

Arah import (diperiksa dari seluruh `import`/`import()` di `index.js`, `server.js`, `src/`, `public/`, `test/`):

- **Sisi web** (`server.js`, `src/http`, `src/application`, `src/business`, `src/storage`, `src/integrations`, `src/shared`, `public/`) **tidak mengimpor** apa pun dari `src/terminal`, `src/app`, atau `src/cli`. Dependensi hanya satu arah: CLI → logic bersama.
- **Khusus CLI (kandidat hapus):**
  - Entry point: `index.js`, `src/cli/app.js` (re-export satu baris), `bin` di `package.json`, script `start`.
  - Alur: `src/app/runCli.js`, `src/app/closingFlow.js`.
  - Antarmuka terminal: `src/terminal/{arguments,prompts,screens,session}.js`.
  - Test: `test/closingReview.test.js` (subproses CLI), `test/arguments.test.js`, `test/terminalResultStyle.test.js`.
  - Ekspor di modul bersama yang hanya dipakai CLI: `shared/format.js` → `CUT_LABELS`, `formatNumber`, `askInteger`, `normalizeShift`; `storage/jsonStore.js` → `ensureDataDirs` (penulisan file di web membuat folder sendiri); `storage/outletContext.js` → `enterOutlet`.
  - Konfigurasi khusus CLI: env `LAZATTO_USERNAME`, `LAZATTO_PASSWORD`, `LAZATTO_OUTLET_CODE` (fallback di konstruktor `LazattoApi`); web memakai kredensial dari form login.
- **Dipakai bersama (dipertahankan):** `business/*` (kalkulasi closing, identifikasi menu), `application/*` (snapshot, record closing, carry-over, shift, peringatan), `storage/*` (per-outlet, riwayat, input, snapshot, mapping, migrasi), `integrations/*` (POS), `http/*` (auth, sesi, rute, service).
- `dotenv` **tetap dibutuhkan** (`server.js` memuatnya); jadi tidak ada dependensi npm yang bisa dihapus. `express` juga tetap.

## 2. Business logic yang hanya hidup di alur CLI

Alur CLI (`closingFlow.js`) dibandingkan dengan `http/closingService.js`:

| Aturan | Web | CLI | Keputusan |
|---|---|---|---|
| Kalkulasi, identifikasi, carry-over, peringatan, pembuatan record, anti-duplikat | modul bersama | modul bersama yang sama | Tidak ada yang dipindah; satu implementasi |
| Validasi bongkaran ≤ kantong utuh | `http/validation.js` | ulang di prompt | Web sudah punya |
| Ada menu UNMAPPED | **diblokir** (409 `UNMAPPED_MENUS`) | boleh lanjut sebagai "HASIL SEMENTARA" (`provisional: true`) | Mengikuti Web (sumber kebenaran tunggal). Aturan "sementara" tidak dipindah ke Web |
| Edit/ulang input, pilih snapshot vs ambil ulang, menu riwayat | UI web | prompt terminal | Hanya soal antarmuka, ikut dihapus |

Catatan kompatibilitas: field `provisional` **tetap** ada di bentuk record (16 kunci) dan `public/app.js` tetap menampilkan "BELUM LENGKAP" untuk record lama yang mungkin sudah tersimpan di mesin pengguna. Tidak ada record `provisional` di data contoh proyek.

## 3. Rencana

1. Hapus `index.js`, `src/app/`, `src/cli/`, `src/terminal/`, dan tiga file test khusus CLI.
2. Hapus ekspor yang hanya dipakai CLI (daftar di atas). Ekspor tak terpakai lain yang bukan urusan CLI **tidak disentuh**.
3. `LazattoApi`: kredensial dan outlet hanya dari form login (parameter `credentials`); env hanya untuk `LAZATTO_BASE_URL` dan `API_TIMEOUT_MS`.
4. `package.json`: hapus `bin`; `start` menjalankan server; `start:server` dipertahankan sebagai alias; nama paket menjadi `lazatto-chicken-closing`.
5. Perbarui test: `lazattoApi.test.js` memakai `credentials`; judul di `application.test.js` tidak lagi menyebut CLI. Cakupan regresi web (kalkulasi, carry-over, POS, persistensi, auth, isolasi outlet) sudah ada di `api.test.js`, `application.test.js`, `calculator.test.js`, `lazattoApi.test.js`, `outletStorage.test.js`.
6. Perbarui `README.md` dan `.env.example`.

## 4. Risiko

- **Pengguna CLI di lapangan kehilangan jalur kerja.** Disengaja oleh keputusan produk; data dan riwayat tetap utuh dan terbaca web.
- **Perubahan lokal pengguna di `index.js`** (mode + baris kosong) ikut terhapus bersama file-nya; tidak ada logic bisnis di dalamnya.
- **Test CLI memuat skenario yang harus punya padanan di web.** Dipetakan di rencana butir 5; tidak ada skenario bisnis yang hanya terlindungi oleh test CLI.
- **`.env` lama** masih berisi `LAZATTO_USERNAME/PASSWORD/OUTLET_CODE`; kini diabaikan. Sebaiknya dihapus dari `.env` agar kredensial tidak tersimpan tanpa guna.
- Konflik migrasi data lama (`data/` vs `data/outlets/`) tetap menghentikan server; tidak diubah dalam pekerjaan ini.

## 5. Hasil pelaksanaan

- **Dihapus:** `index.js`, `src/app/`, `src/cli/`, `src/terminal/`, `test/closingReview.test.js`, `test/arguments.test.js`, `test/terminalResultStyle.test.js` (23 test khusus CLI); ekspor `CUT_LABELS`, `formatNumber`, `askInteger`, `normalizeShift`, `ensureDataDirs`, `enterOutlet`; fallback env `LAZATTO_USERNAME/PASSWORD/OUTLET_CODE` di `LazattoApi`; `bin` di `package.json`.
- **Diubah:** `package.json` (nama, `start` menjalankan server, `start:server` tetap ada), `README.md`, `.env.example`, teks UI yang menyebut CLI, komentar kode.
- **Tidak berubah:** seluruh `business/`, `application/` (selain komentar), `storage/` (selain ekspor CLI), `http/`, `integrations/` (selain konstruktor `LazattoApi`), dan format data di `data/`.
- **Test:** 126 → 104 lulus. 23 test CLI dihapus, 1 test regresi HTTP ditambahkan (bongkaran melebihi kantong utuh ditolak di calculate dan save tanpa menulis riwayat).
- **Verifikasi end-to-end** pada server asli dengan POS tiruan: login, pemetaan menu, hitung, simpan, simpan ganda ditolak (409), riwayat per outlet terpisah, logout mencabut akses (401), health tetap terbuka.
- **Tidak dihapus karena bukan urusan CLI** (kode tak terpakai yang sudah ada sebelumnya): `PACK_COMPOSITION`, `emptyGroupInput`, `validateMenuCode`, `appendHistory`, `findLatestHistory`, `hasOutlet`.
