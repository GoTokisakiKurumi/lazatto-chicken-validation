# Progres Implementasi: Semua Shift + Print

Terakhir diperbarui: 2026-11-28. Dokumen ini agar pekerjaan bisa dilanjutkan bila sesi terputus.
Proyek bukan repositori git, jadi tidak ada commit; tiap tahap dicatat di sini.

## Tahap
- [x] **1. Backend Semua Shift** (selesai, teruji)
  - `shift=ALL` diterima di validasi (`http/validation.js`), query riwayat, dan rute.
  - `closingService.getSales` untuk ALL: ambil shift 1/2/3 (snapshot atau POS), jumlahkan qty per menu. Satu shift gagal → seluruhnya gagal (pesan diawali `Shift N:`), tidak ada hasil, tidak ada riwayat.
  - Kalkulator tidak diubah. Ditambah `summarizeOverallStatus(rows)` (status keseluruhan dari status tiap kelompok; selisih total tidak dipakai) → respons `calculate` punya field `overall`.
  - Carry-over: ALL memakai pendahulu yang sama dengan shift 1; stok akhir shift 3 kemarin boleh berasal dari closing ALL kemarin.
  - Test: `test/allShifts.test.js`.
- [x] **2. Frontend Semua Shift** (selesai, diuji di browser)
  - Opsi "Semua Shift (1+2+3)" di Dashboard dan filter Riwayat; rincian per shift di ringkasan; status keseluruhan di hasil; label "Semua Shift" di riwayat.
- [x] **3. Print** (selesai, diuji: PDF A4 satu halaman dirender dari Chromium)
  - `public/print.js` (HTML ter-escape, fungsi murni) + CSS `@media print`.
  - Sumber penjualan POS: tombol di Dashboard dan Riwayat (nama menu + qty + total qty + identitas outlet/tanggal/shift).
  - Hasil kalkulator: tombol di hasil Closing dan Riwayat (per potongan: stok awal, produksi, sisa matang akhir, pemakaian aktual, POS, selisih, status; status keseluruhan).
  - Riwayat mencetak dari data tersimpan (`record.result`, `record.audit`), tidak menghitung ulang.
  - Test: `test/print.test.js`.
- [x] **4. Test dan regresi penuh**: `npm test` hijau (lihat laporan akhir).

## Catatan keputusan
- "Potongan" di kalkulator = tiga kelompok pembukuan (Dada/Paha Atas, Paha Bawah, Sayap), sesuai `rows` kalkulator.
- Status keseluruhan: VALID bila semua VALID; KURANG KETIK / LEBIH KETIK bila semua penyimpangan searah; **CAMPURAN** bila ada keduanya.
- Record riwayat tetap 16 kunci; `shift` bernilai `"ALL"` untuk Semua Shift.

## Tahap 5 — Struk thermal 58 mm (selesai)
- `public/receipt.js`: template struk (Laporan POS, Hasil Closing). Fungsi murni, tidak menghitung ulang; angka/status dari `result.rows` kalkulator atau record riwayat tersimpan.
- `public/print.js`: `printHtml` kini menerima `pageCss` dinamis (`THERMAL_PAGE_CSS` = `@page { size: 58mm auto; margin: 0 }`, `A4_PAGE_CSS`); template A4 lama tetap ada.
- UI: pratinjau (dialog) sebelum cetak; tombol "Cetak Laporan POS" / "Cetak Hasil Closing" di Dashboard, Closing, dan Riwayat; pilihan "Cetak struk 58 mm" atau "Cetak A4".
- Test: `test/receipt.test.js` (+ satu test integrasi di `test/allShifts.test.js`).
- Belum ada: koneksi Bluetooth RPP02N (sesuai instruksi); file referensi `algoPOS_detail_omset_screen.js` tidak ada di lampiran.
