# Lazatto Chicken Closing

From a manual operational process to a practical web-based solution.

Aplikasi web lokal yang dikembangkan untuk membantu proses perhitungan dan validasi ayam di outlet Lazatto.

Current Version: v1.0.0

---

## The Story Behind This Project

Cerita proyek ini dimulai ketika saya pertama kali bekerja di Lazatto.

Saat itu, saya cukup terkejut melihat bahwa beberapa proses administrasi operasional masih dilakukan secara manual, termasuk perhitungan dan validasi ayam.

Hal yang menarik perhatian saya adalah kasir sebenarnya sudah menggunakan tablet dengan aplikasi POS dari perusahaan. Namun, aplikasi tersebut belum menyediakan fitur khusus untuk menghitung validasi kebutuhan ayam berdasarkan data penjualan.

Akibatnya, karyawan masih harus mengandalkan struk POS dan menghitung potongan ayam satu per satu. Proses ini membutuhkan waktu dan memiliki risiko human error. Kesalahan perhitungan bukan hanya berpotensi menyebabkan ketidaksesuaian jumlah ayam, tetapi juga dapat berdampak pada selisih keuangan outlet.

Saat itu saya bahkan masih dalam masa training. Namun, saya melihat ada celah yang bisa diperbaiki melalui teknologi.

Saya kemudian berinisiatif mencari cara untuk mengakses API dari sistem POS agar data penjualan dapat dimanfaatkan sebagai sumber perhitungan yang lebih terstruktur dan akurat.

Inisiatif tersebut berkembang menjadi Lazatto Chicken Closing, sebuah aplikasi web lokal yang dirancang untuk membantu karyawan melakukan perhitungan closing ayam dengan lebih praktis, mengurangi risiko kesalahan manual, dan menghemat waktu operasional.

Bagi saya, proyek ini bukan sekadar latihan coding, tetapi contoh bagaimana memahami masalah di lingkungan kerja dapat melahirkan solusi yang benar-benar berguna.

---

## ✨ Key Features

- Automatic Calculation — Menghitung kebutuhan potongan ayam berdasarkan data penjualan POS.
- Menu Identification — Mengidentifikasi menu berdasarkan kategori perhitungan ayam.
- Shift Calculation — Mendukung perhitungan per shift maupun gabungan seluruh shift.
- Closing History — Menyimpan dan melihat hasil closing sebelumnya.
- Print Results — Menyediakan hasil perhitungan yang siap dicetak.
- Local Web Access — Dapat diakses melalui browser HP dalam jaringan lokal.

---

## 🛠️ Built With

- Node.js
- Express.js
- JavaScript
- HTML
- CSS
- JSON

---

## 🚀 Getting Started

### Requirements

- Node.js v20 atau lebih baru.
- npm.
- Koneksi internet untuk mengakses layanan POS Lazatto.
- Jaringan lokal untuk menghubungkan perangkat pengguna dengan server.

### Installation

1. Clone Repository

`git clone https://github.com/GoTokisakiKurumi/lazatto-chicken-validation.git`

2. Masuk ke Folder Proyek

`cd lazatto-chicken-validation`

3. Install Dependencies

`npm install`

4. Jalankan Aplikasi

`npm start`

Pastikan perintah "start" tersedia di "package.json".

---

👨‍💻 Project Information

| 
Developer| Lutfi Aulia Sidik
Project Started| November 14, 2026
First Release| December 19, 2026
Development Period| 35 Days
Current Version| v1.0.0
Project Type| Local Web Application
Development Approach| AI-assisted

Development Collaboration

Proyek ini dikembangkan oleh Lutfi Aulia Sidik dengan bantuan:

- Lutfi Aulia Sidik — Inisiator proyek, perancang kebutuhan, pengembang, dan penguji aplikasi.
- ChatGPT — Partner diskusi, perancangan, analisis, dan pendampingan teknis.
- OpenAI Codex — Bantuan implementasi kode dan audit proyek.

---

🗺️ Roadmap

- [x] Implementasi perhitungan closing ayam.
- [x] Integrasi sumber data POS.
- [x] Identifikasi menu.
- [x] Perhitungan berdasarkan shift.
- [x] Riwayat closing.
- [x] Fitur cetak hasil closing.
- [x] Audit automated tests untuk rilis awal.

---

Started with an observation. Built with initiative. Developed to solve a real-world problem.

Lazatto Chicken Validation — Built by Lutfi Aulia Sidik.
