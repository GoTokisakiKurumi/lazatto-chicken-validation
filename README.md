# Lazatto Chicken Closing

Aplikasi **website** untuk menghitung pemakaian ayam per shift berdasarkan data POS Lazatto. Aplikasi ini **bukan** sistem inventaris dan tidak memiliki perpindahan stok otomatis antar-shift.

Sejak 25 November 2026 aplikasi ini **Website Only**: antarmuka CLI sudah dihapus. Catatan audit dan keputusan ada di `docs/WEB_ONLY_MIGRATION.md`.

## Kebutuhan
- Node.js 20 atau lebih baru
- Akses internet untuk mengambil data POS
- Akun POS yang sah (username dan password)

## Menjalankan
```bash
npm install
cp .env.example .env   # opsional: hanya untuk pengaturan server
npm start              # sama dengan: npm run start:server
```
Buka `http://localhost:3000`. Gunakan `HOST` dan `PORT` untuk mengubah alamat. Pemeriksaan server: `GET /api/health`.

Di Termux: `pkg install nodejs-lts`, lalu langkah di atas dari folder proyek.

## Login, logout, dan outlet
- Isi **username** dan **password** akun POS. Kode outlet diambil otomatis dari respons login POS (`user.staff_.branch_code`). Bila akun punya beberapa outlet, muncul pilihan; bila POS tidak menyebutkannya, muncul kolom isi manual.
- Server memvalidasi kredensial ke `POST /api/v1/auth/login` milik POS. Password tidak disimpan di disk dan tidak dikirim balik ke browser. Sesi memakai cookie `HttpOnly` + `SameSite=Strict`. Tombol **Keluar** mencabut sesi di server.
- Sesi disimpan di memori server: bila server di-restart, semua pengguna harus login lagi. Lama sesi dapat diatur lewat `SESSION_IDLE_HOURS` dan `SESSION_MAX_HOURS`.
- Setelah 5 kali gagal login berturut-turut, login diblokir sementara (15 menit).
- Seluruh data (mapping menu, input stok, snapshot POS, riwayat) disimpan **terpisah per outlet** di `data/outlets/<KODE_OUTLET>/`. Outlet baru mulai dengan mapping menu kosong.
- Bila `HOST` dibuka ke jaringan, pasang HTTPS (reverse proxy) dan atur `TRUST_PROXY=true`; login lewat HTTP biasa mengirim password tanpa enkripsi.
- Upgrade dari versi lama: saat server pertama dijalankan, data lama di `data/` dipindahkan otomatis ke `data/outlets/OT-CCK30247/` (atau `LAZATTO_LEGACY_OUTLET_CODE`) setelah dibuatkan cadangan `data/_backup-sebelum-per-outlet-*`. Bila tujuan sudah berisi data, migrasi dibatalkan dan server berhenti agar tidak ada yang tertimpa.
- `LAZATTO_USERNAME`, `LAZATTO_PASSWORD`, dan `LAZATTO_OUTLET_CODE` di `.env` lama **tidak dipakai lagi** dan sebaiknya dihapus.

## Struktur kode
Arah dependensi: Website → HTTP/API → Application → Business → Storage / POS.
```text
public/          # Antarmuka website (HTML, CSS, JavaScript)
server.js        # Entry point: Express, sesi, migrasi data lama
src/
├── http/          # Rute API, autentikasi, sesi, validasi, service closing
├── application/   # Error bertipe, snapshot, record closing, peringatan, carry-over, urutan shift
├── business/      # Kalkulasi closing dan identifikasi menu (murni, tanpa I/O)
├── integrations/  # Klien API POS Lazatto dan pembaca respons login
├── storage/       # Penyimpanan JSON per outlet, kunci tulis, migrasi data lama
└── shared/        # Konstanta dan helper bersama
```

## Cara kerja
1. Login, lalu buka **Dashboard**.
2. Pilih tanggal operasional dan shift 1/2/3, tekan **Muat data shift**. Server mengambil summary POS untuk tanggal itu dan memilih rincian shift yang diminta. Data tersimpan sebagai snapshot; **Ambil POS terbaru** mengambil ulang.
3. Kode menu dicocokkan dengan `identifications.json` milik outlet. Menu baru tampil sebagai `UNMAPPED`; petakan sebagai CHICKEN/NON_CHICKEN/EXCLUDED. Closing tidak bisa dihitung atau disimpan selama masih ada menu UNMAPPED.
4. Di **Closing**, isi jumlah kantong ayam utuh yang digoreng. Satu kantong menghasilkan 5 Dada/Paha Atas, 2 Paha Bawah, dan 2 Sayap.
5. Bila ada potongan dari kantong utuh yang tidak ikut digoreng, isi **Bongkaran** per kelompok dalam pcs (maksimal sesuai komposisi kantong: Dada/Paha Atas 5 pcs, Paha Bawah 2 pcs, Sayap 2 pcs per kantong). Bila ada potongan yang digoreng di luar kantong utuh, isi **Goreng tambahan** dalam pcs.
6. Isi stok awal dan stok akhir. Stok awal terisi otomatis dari stok akhir shift sebelumnya.
7. Tekan **Hitung closing**, periksa hasilnya, lalu **Konfirmasi dan simpan**.

## Aturan hitung
Satu kantong: 3 dada + 2 paha atas + 2 paha bawah + 2 sayap. Pembukuan memakai tiga kelompok: Dada/Paha Atas (5 potong), Paha Bawah (2 potong), dan Sayap (2 potong). Detail identifikasi POS tetap empat jenis agar menu dada dan paha atas tetap bisa dipetakan terpisah.

- Dada/Paha Atas POS = total dada POS + total paha atas POS.
- Pemakaian fisik = Stok awal + ayam digoreng - Stok akhir
- Selisih = Pemakaian fisik - penjualan POS
- Selisih 0 = VALID; positif = KURANG KETIK; negatif = LEBIH KETIK

## Halaman web
- **Dashboard**: muat data POS per tanggal dan shift, petakan menu baru, lihat peringatan snapshot lama.
- **Closing**: hitung dan simpan. Stok yang dikonfirmasi saat menyimpan ikut tersimpan sebagai bahan shift berikutnya.
- **Menu**: koreksi identifikasi menu yang sudah tersimpan (status dan komposisi). Perubahan hanya memengaruhi perhitungan berikutnya; riwayat yang sudah tersimpan tidak berubah.
- **Riwayat**: lihat dan hapus catatan.

### Peringatan (tidak memblokir)
Closing menampilkan peringatan bila stok awal berbeda dari stok akhir shift sebelumnya, stok akhir lebih besar dari stok tersedia (pemakaian fisik negatif), atau data POS berasal dari snapshot yang lebih dari 6 jam lalu. Operator yang memutuskan.

## Endpoint API
Semua endpoint di bawah `/api` (kecuali health dan auth) memerlukan sesi login.
- `GET /api/health`
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/session`
- `GET /api/sales-summary`, `GET /api/closings/initial`
- `POST /api/closings/calculate`, `POST /api/closings`
- `GET /api/menu-identifications`, `POST /api/menu-identifications`, `PUT /api/menu-identifications/:menuCode`
- `GET /api/history`, `DELETE /api/history/:id`

## Data lokal (per outlet)
- `data/outlets/<KODE_OUTLET>/identifications.json`: master identifikasi menu.
- `data/outlets/<KODE_OUTLET>/closing-input/YYYY-MM-DD.json`: stok awal/akhir per tanggal dan shift.
- `data/outlets/<KODE_OUTLET>/sales-snapshots/`: snapshot POS per tanggal dan shift.
- `data/outlets/<KODE_OUTLET>/history/closing-history.json`: riwayat hasil yang disimpan.

Contoh `closing-input` (biasanya dibuat otomatis oleh aplikasi):
```json
{
  "version": 1,
  "date": "2026-11-15",
  "shifts": {
    "1": {
      "sisaMatengAwal": {"dadaPahaAtas":8,"pahaBawah":4,"sayap":6},
      "sisaMatengAkhir": {"dadaPahaAtas":3,"pahaBawah":3,"sayap":2}
    }
  }
}
```

## Penting tentang API POS
Endpoint summary: `/api/v1/sales-pos/summary-sales/{outletCode}/{date}`. Parser sengaja gagal dengan pesan jelas bila struktur rincian shift tidak cocok; kegagalan API tidak pernah dianggap penjualan nol. Shift tanpa penjualan hanya diterima bila POS menyatakan jumlah transaksi 0 secara eksplisit. Semua request ke POS hanya login dan GET summary; tidak ada endpoint tulis ke POS.

Jika struktur respons berubah, sesuaikan `src/integrations/lazattoApi.js` berdasarkan satu respons JSON aktual yang sudah disensor dari token dan data pribadi.

## Tes
```bash
npm test
```
Mencakup kalkulasi closing, carry-over antar-shift, integrasi POS, persistensi data, autentikasi/sesi, dan isolasi data antar-outlet.
