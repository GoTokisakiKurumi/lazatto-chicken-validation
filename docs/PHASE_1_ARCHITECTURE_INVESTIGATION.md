# Phase 1 — Architecture Investigation (TASK 01)

Project: Lazatto Chicken CLI · Phase 1: Business Logic Unification
Author: Claude (Temporary Software Engineer) · For: Project Manager
Status: **Read-only investigation. Nothing implemented.** Awaiting PM approval before any refactoring.

Semua nomor baris merujuk ke working tree saat investigasi (`index.js` berisi perubahan lokal awal: mode file dan satu baris kosong; tidak disentuh). Setiap klaim duplikasi sudah diperiksa pada implementasinya, bukan diasumsikan dari nama fungsi. Temuan dari analisis sebelumnya diverifikasi ulang terhadap source dan ditandai **[V]** bila terbukti.

---

## 1. Executive Summary

1. **Inti hitungan sudah terpusat dan tidak perlu dipindah.** `calculateClosing`, `calculateFriedProduction` (`src/business/closing.js`), `identifySalesMenus` (`src/business/identification.js`) dan `toClosingGroups` (`src/shared/format.js:12`) dipakai oleh CLI dan Web. Rekonsiliasi dan hitung ayam **tidak** terduplikasi.
2. **Yang terduplikasi adalah *application workflow*:** urutan "ambil POS → snapshot → identifikasi → cek UNMAPPED → hitung POS → bentuk record → simpan". Ia ditulis dua kali: `src/app/closingFlow.js` (CLI, 458 baris) dan `src/http/closingService.js` (Web, 139 baris). Keduanya sudah **menyimpang secara perilaku** (bagian 5).
3. **Penyebab struktural:** `closingService.js` bukan service netral. Ia membuat `HttpError` (status HTTP) di 12 tempat dan memetakan error POS lewat regex pada teks pesan (`:32-39`). Karena itu CLI tidak bisa memakainya tanpa mengimpor lapisan HTTP. Sementara `closingFlow.js` mencampur logika alur dengan `console.log`, `readline`, dan `process.argv`.
4. **Penyimpangan perilaku terverifikasi [V]:** (a) menu UNMAPPED: CLI boleh lanjut sebagai hasil sementara, Web memblokir; (b) snapshot: CLI menyimpan payload `raw` POS, Web membuangnya, dan CLI tidak memvalidasi snapshot yang dibaca; (c) record: ID, `inputSource`, `provisional`, sumber `outletCode` berbeda; (d) pencegahan duplikat history hanya ada di Web; (e) mapping menu: CLI menimpa, Web menolak menimpa.
5. **Rekomendasi:** tambah satu lapisan `src/application/` berisi service berbasis *dependency injection* dengan error domain (bukan `HttpError`), lalu pindahkan CLI dan Web ke sana **bertahap dalam 8 langkah kecil**, diawali test karakterisasi. Tidak ada rename folder besar, tidak ada perubahan business rule tanpa persetujuan PM. Empat perbedaan perilaku di atas butuh keputusan PM (bagian 10).

---

## 2. Current Architecture

### 2.1 Peta modul dan arah dependensi saat ini

```mermaid
flowchart TD
  subgraph CLI["CLI (presentation + workflow)"]
    index[index.js] --> runCli[app/runCli.js]
    runCli --> closingFlow[app/closingFlow.js]
    closingFlow --> prompts[terminal/prompts.js]
    closingFlow --> screens[terminal/screens.js]
    runCli --> args[terminal/arguments.js]
    prompts --> session[terminal/session.js<br/>readline dibuat saat import]
    screens --> session
  end
  subgraph WEB["Web"]
    server[server.js] --> routes[http/routes.js]
    routes --> validation[http/validation.js]
    routes --> svc[http/closingService.js]
    svc --> httperr[http/errors.js<br/>HttpError]
    FE[public/app.js + api.js] -. HTTP .-> routes
  end
  subgraph BIZ["Bisnis (murni)"]
    closing[business/closing.js]
    ident[business/identification.js]
    fmt[shared/format.js]
  end
  subgraph IO["I/O"]
    api[integrations/lazattoApi.js]
    store[storage/*<br/>DATA_DIR dibekukan saat import]
  end
  closingFlow --> closing & ident & fmt & store & api
  svc --> closing & ident & fmt & store
  server --> api
  runCli --> api
```

### 2.2 Inventaris (dibaca penuh)

| Lapisan | File | Catatan penting |
| --- | --- | --- |
| Entry | `index.js`, `server.js` | `server.js` membuat `LazattoApi` default saat import (`:39`) |
| CLI workflow | `src/app/closingFlow.js`, `runCli.js` | Alur, state machine edit, dan I/O terminal bercampur |
| CLI presentation | `src/terminal/{prompts,screens,arguments,session}.js` | `session.js:4` membuat `readline` saat import; `screens.js:99` mendaftar listener `resize` saat import |
| HTTP | `src/http/{routes,validation,closingService,errors}.js` | `closingService` = application logic + HttpError |
| Bisnis | `src/business/{closing,identification}.js` | Fungsi murni |
| Shared | `src/shared/format.js` | Campuran: konstanta domain, format angka, validasi (`askInteger`, `validDate`, `normalizeShift`) |
| Integrasi | `src/integrations/lazattoApi.js` | `fetchSummary` mengembalikan juga `raw` (`:216`) |
| Storage | `src/storage/*` | `jsonStore.js:8-11` membekukan `DATA_DIR` saat modul di-import |
| Frontend | `public/*` | Browser, tidak bisa mengimpor `src/` |

---

## 3. CLI Workflow Map

Entry: `index.js` → `runCli` (`runCli.js:38`). Dengan argumen closing → `closingFlow(api, opts)` langsung (`:51-58`); tanpa argumen → loop menu (`:60`), pilihan 1 → `closingFlow(api)`.

| # | Langkah | Fungsi (file:baris) | Data keluar |
| --- | --- | --- | --- |
| 1 | Pilih tanggal dan shift | `askDate` (`prompts.js:16`) atau `parseCliArgs` (`arguments.js:48`); `closingFlow.js:324-328` | `date`, `shift` (string) |
| 2 | Ambil POS | `api.fetchSummary` (`closingFlow.js:79` → `lazattoApi.js:127`) | `{date, shift, outletCode, fetchedAt, totalSales, salesCount, menus, raw}` |
| 3 | Snapshot | `loadSalesSnapshot` (`:51`) lalu menu [1] pakai / [2] ambil ulang (`:54-69`); `saveSalesSnapshot` (`:81`) menyimpan **objek utuh termasuk `raw`** | snapshot JSON |
| 4 | Identifikasi | `loadIdentifications` (`:332`) → `identifySalesMenus` (`:334`) → bila ada unmapped: `identifyUnmapped` (`:34-48`, `:345`) → `saveIdentification` (menimpa) → hitung ulang (`:347-349`); `--audit` (`:354`, lewat `process.argv`) | `identified {totals, audit, unmapped}` |
| 4b | Kebijakan UNMAPPED | `:358-369`: peringatan, `Lanjutkan sebagai HASIL SEMENTARA [y/n]` | lanjut dengan total parsial |
| 5 | Input stok | `getInputs` (`:99-161`) → `loadClosingInput` / `saveClosingInput` | `{opening, final, source: JSON\|MANUAL}` |
| 6 | Input produksi | `getProduction` (`:185-262`) → `calculateFriedProduction` (`:254`) | `production {wholeBags, dismantledBags, extraPieces, fried}` |
| 7 | Kalkulasi | loop `:377-398`: `toClosingGroups(identified.totals)` (`:375`), `calculateClosing` (`:379`), `printResult` | `result {rows, totals}` |
| 8 | Konfirmasi dan simpan | menu 1-6 (`:400-434`); `appendHistory({...})` (`:436-453`) | record history |

```mermaid
sequenceDiagram
  actor Op as Operator
  participant CF as closingFlow.js
  participant API as LazattoApi
  participant ST as storage/*
  participant BZ as business/*
  Op->>CF: tanggal + shift
  CF->>ST: loadSalesSnapshot
  alt snapshot ada dan dipilih
    ST-->>CF: snapshot (tanpa validasi)
  else
    CF->>API: fetchSummary
    API-->>CF: sales (+raw)
    CF->>ST: saveSalesSnapshot (utuh)
  end
  CF->>BZ: identifySalesMenus
  opt ada UNMAPPED
    CF->>ST: saveIdentification (menimpa)
    CF->>Op: lanjut sebagai SEMENTARA?
  end
  CF->>ST: loadClosingInput / save
  Op->>CF: produksi
  CF->>BZ: calculateFriedProduction, calculateClosing
  CF->>ST: appendHistory (tanpa cek duplikat)
```

---

## 4. Web Workflow Map

| # | Langkah | Frontend | HTTP | Service / fungsi |
| --- | --- | --- | --- | --- |
| 1 | Pilih tanggal dan shift | `app.js:390 loadInitial` → `api.js:48 getInitial` | `GET /api/closings/initial` (`routes.js:19`) → `validateDateShift` (`validation.js:8`), `validateRefreshQuery` (`:130`) | `getInitialClosing` (`closingService.js:60-79`) |
| 2-3 | POS + snapshot | (dalam `getInitial`) | — | `getSales` (`:41-52`): snapshot bila ada dan `refresh=false`, kalau tidak `apiClient.fetchSummary` → `validateSales` (`:10-30`, membuang `raw`) → `saveSalesSnapshot` |
| 4 | Identifikasi | `renderInitial` (`app.js:173`), `submitMenuMapping` (`:328`) | `POST /api/menu-identifications` (`routes.js:25`) | `getIdentificationContext` (`:54-58`): `identifySalesMenus`, `pos = null` bila unmapped; `saveMenuIdentification` (`:81-98`, 409 bila sudah ada) |
| 5 | Stok | `applyInitialToForm` (`app.js:375`) | (ikut `initial`: `loadClosingInput`) | **Tidak ada jalur simpan stok** [V]: `routes.js` tidak punya endpoint tulis `closing-input` |
| 6 | Produksi | `collectInput` (`app.js:134`), validasi klien (`:121-156`) | — | dikirim saat hitung |
| 7 | Kalkulasi | `onCalculate` (`:507`) | `POST /api/closings/calculate` (`routes.js:30`) → `validateClosingInput` (`validation.js:43`) | `calculateClosingInput` (`:100-113`): 409 `UNMAPPED_MENUS` bila unmapped; `calculateClosing` |
| 8 | Simpan | `onSave` (`:565`) | `POST /api/closings` (`routes.js:36`) | `saveClosing` (`:115-139`): hitung ulang di server, bentuk record (`:118-135`), `appendHistoryOnce` → 409 `DUPLICATE_CLOSING` |

```mermaid
sequenceDiagram
  participant FE as public/app.js
  participant R as routes.js
  participant V as validation.js
  participant S as closingService.js
  participant ST as storage/*
  FE->>R: GET /closings/initial
  R->>V: validateDateShift
  R->>S: getInitialClosing
  S->>ST: snapshot atau API, validateSales, save
  S-->>FE: sales, identification, pos, closingInput
  FE->>R: POST /closings (input)
  R->>V: validateClosingInput
  R->>S: saveClosing
  S->>S: calculateClosingInput (ulang)
  S->>ST: appendHistoryOnce
  S-->>FE: 201 record atau 409
```

---

## 5. Duplication Analysis

Legenda: **BL** = business logic duplication, **AW** = application workflow duplication, **PR** = presentation (memang berbeda, jangan disatukan).

| # | Area | CLI (lokasi) | Web (lokasi) | Klasifikasi | Status dan perbedaan terverifikasi |
| --- | --- | --- | --- | --- | --- |
| 1 | Pengambilan data POS | `closingFlow.js:78-96` memanggil `api.fetchSummary` langsung | `closingService.js:46-48` + `mapApiError` (`:32-39`) | **AW** | Satu sumber (`lazattoApi.js`) tetapi dua pemanggil. CLI membiarkan pesan error mentah; Web memetakan ke kode lewat **regex pada teks pesan**. |
| 2 | Snapshot: kebijakan baca | `:50-69` tanya operator [1]/[2], **tanpa validasi** snapshot | `:41-45` default snapshot kecuali `refresh=true`, **divalidasi** `validateSales` | **AW** | Kebijakan berbeda; CLI bisa crash pada snapshot rusak (`identifySalesMenus` iterasi `sales.menus`). |
| 3 | Snapshot: format simpan | `:81` menyimpan objek API utuh (**ada `raw`**, `lazattoApi.js:216`) | `:21-29,50` menyimpan hasil `validateSales` (**tanpa `raw`**) | **BL** (kontrak data) | **[V]** di data: 12 dari 28 file snapshot memuat `raw` (CLI), sisanya tidak. Dua format hidup berdampingan. |
| 4 | Identifikasi menu: pencocokan | `identifySalesMenus` (`:334,349`) | `identifySalesMenus` (`:55`) | — | **Tidak duplikat**: fungsi yang sama. |
| 5 | Identifikasi: simpan mapping | `identifyUnmapped` (`:34-48`) → `saveIdentification` **menimpa** | `saveMenuIdentification` (`:81-98`) **menolak menimpa** (409) dan cek `menu` ada di POS (`:83`) | **AW** | Kebijakan timpa berbeda. Aturan "CHICKEN minimal 1 potongan" ditulis di **tiga tempat**: `prompts.js:118`, `identifications.js:14`, `validation.js:97`. |
| 6 | Perhitungan penjualan ayam | `toClosingGroups(identified.totals)` (`:375`) | `toClosingGroups(identified.totals)` (`:56`) | — | **Tidak duplikat**: fungsi yang sama. |
| 7 | Validasi UNMAPPED | `:336-369` peringatan, boleh lanjut, `provisional` | `:56,103-105`: `pos=null`, lempar 409 | **AW** (kebijakan beda) | **[V]** Perilaku berbeda. CLI memakai `posGroups` parsial (`:375`) dan menandai `provisional: identified.unmapped.length > 0` (`:452`); Web selalu `provisional: false` (`:134`). |
| 8 | Perhitungan produksi ayam | `calculateFriedProduction` (`:254,378`) | lewat `calculateClosing` (`closing.js:89`) | — | **Tidak duplikat** pada rumus. |
| 9 | Validasi angka/grup | `closing.js:10-29`, `format.js:28 askInteger`, `closingInputs.js:4-13` (koersi `Number()`) | `validation.js:16-41` (ketat: `typeof number`), `app.js:121-132` (klien) | **BL** | Lima validator berbeda untuk konsep "bilangan bulat ≥ 0 per grup". Perbedaan nyata: storage menerima `"5"` (koersi), HTTP menolak. Literal shift `['1','2','3']` ada di `validation.js:11,77,117` dan `format.js:35`. |
| 10 | Rekonsiliasi closing | `calculateClosing` (`:379`) | `calculateClosing` (`:107`) | — | **Tidak duplikat**. |
| 11 | Pembentukan record | `closingFlow.js:436-453` | `closingService.js:118-135` | **AW** | Kunci sama (16 kunci, identik). Nilai berbeda: `id` (`${date}-S${shift}-${Date.now()}` vs ditambah `Math.random` suffix), `inputSource` (`JSON\|MANUAL` vs `'WEB'`), `provisional`, `outletCode` (**CLI memakai `api.outletCode` (`:440`), Web memakai `sales.outletCode` (`:122`)**), `pos` (parsial vs selalu lengkap). |
| 12 | Pencegahan duplikat history | `appendHistory` (`history.js:2-9`): **tidak ada** | `appendHistoryOnce` (`history.js:15-23`, `sameClosing` `:10-14`) | **AW** | **[V]** CLI bisa menyimpan closing identik berkali-kali. |
| 13 | Presentasi hasil | `printResult` (`screens.js:283`), warna ANSI | `renderResult` (`app.js:463`), kelas CSS | **PR** | Memang berbeda. Jangan disatukan. |
| 14 | Konstanta kelompok | `GROUPS`/`GROUP_LABELS` (`format.js:6-9`) | `GROUPS` (`app.js:5-9`), kunci potongan (`:288-291`), peta status (`:468,475,610-615`) | **PR/BL** | Frontend tidak bisa mengimpor `src/`; duplikasi tak terhindarkan kecuali diserahkan lewat API (Open Question). |
| 15 | Error handling | `try/catch` di `runCli.js:75-96`, pesan teks | `errors.js` + `HttpError` | **PR** | Berbeda wajar, tetapi sumber error harus seragam (kode error, bukan teks). |

**Ringkasan klasifikasi.** BL murni terduplikasi hanya di validasi (baris 3, 9). Duplikasi terbesar adalah **AW** (baris 1, 2, 5, 7, 11, 12), dan semuanya dapat dipindah ke satu service. Baris 13-15 adalah presentasi yang sah.

---

## 6. Dependency Analysis

### 6.1 Dependensi masing-masing workflow

| | CLI `closingFlow.js` | Web `closingService.js` |
| --- | --- | --- |
| Business | `closing`, `identification` | `closing`, `identification` |
| Shared | `format.js` | `format.js` |
| Storage | identifications, closingInputs, history, salesSnapshots | identifications, closingInputs, history, salesSnapshots |
| Integrasi | `api` diterima sebagai argumen (`api.fetchSummary`, `api.outletCode`) | `apiClient` diinjeksi (`createApp({apiClient})`) |
| Terminal | `prompts`, `screens`, `readline`, `console`, `process.argv` | — |
| HTTP | — | `HttpError` |

Dependensi bersama sudah identik. Selisihnya hanya dua: CLI terikat ke terminal, Web terikat ke `HttpError`. Itulah yang harus dilepas.

### 6.2 Keputusan penempatan fungsi

| Kategori | Fungsi / blok |
| --- | --- |
| **Sudah shared, biarkan** | `calculateClosing`, `calculateFriedProduction`, `identifySalesMenus`, `toClosingGroups`, `validDate`, `normalizeShift`, semua `storage/*` (dengan catatan DI di bawah) |
| **Pindah ke application layer** | `getSales` + kebijakan snapshot (`closingService.js:41-52`); `validateSales` (`:10-30`); `getIdentificationContext` (`:54-58`); aturan mapping menu (`:81-98`); `calculateClosingInput` (`:100-113`); pembentuk record (`closingService.js:118-135` dan `closingFlow.js:436-453` menjadi satu); kebijakan duplikat; pemetaan error POS ke kode (`mapApiError`, diganti error bertipe dari `LazattoApi`) |
| **Tetap di CLI** | `prompts.js`, `screens.js`, `session.js`, `arguments.js`; state machine konfirmasi/edit (`closingFlow.js:377-457`); `getInputs`, `getProduction`, `editProduction`, `editStockGroup` (interaksi), keputusan "snapshot [1]/[2]" (hanya UI-nya) |
| **Tetap di HTTP** | `routes.js`, `validation.js` (validasi *bentuk* request JSON), pemetaan `AppError → status HTTP`, `errorHandler`, static files |
| **Tidak boleh dipindah** | Kode terminal (`console.*`, `readline`, ANSI) ke application/business, karena `session.js:4` dan `screens.js:99` punya efek samping saat import; `HttpError`/status ke application layer; apa pun dari `src/` ke `public/` (browser) |

### 6.3 Hambatan teknis yang terverifikasi

1. `closingService.js` mengimpor `HttpError` (`:8`) dan membuat error dengan status HTTP di 12 titik (`:12,17,34-38,85,90,95,104,137`).
2. `jsonStore.js:8-11` membaca `LAZATTO_DATA_DIR` **saat import**. Test harus menukar env sebelum `import()` (`api.test.js:9-13`); service tidak bisa diberi data dir berbeda per instance.
3. `closingFlow.js:354` membaca `process.argv.includes('--audit')` langsung (ketergantungan global tersembunyi, redundan dengan `options.audit`).
4. `closingFlow.js:440` memakai `api.outletCode` sehingga hasil bergantung pada konfigurasi proses, bukan pada snapshot.
5. `LazattoApi` tidak melempar error bertipe, sehingga pemetaan mengandalkan regex pesan (`closingService.js:34-37`).

---

## 7. Proposed Target Architecture

### 7.1 Prinsip

Satu service aplikasi, tanpa dependensi ke CLI maupun HTTP. Setiap *adapter* (CLI, HTTP) hanya menerjemahkan input/output. **Business rule tidak berubah**; perbedaan kebijakan CLI/Web dinyatakan sebagai **parameter eksplisit**, bukan cabang tersembunyi.

### 7.2 Struktur folder (tambahan minimal, tanpa rename besar)

```text
src/
├── application/              ← BARU
│   ├── closingService.js     createClosingService(deps) → use case
│   ├── closingRecord.js      buildClosingRecord() (murni)
│   ├── salesSnapshot.js      normalizeSales() (ganti validateSales)
│   └── errors.js             AppError(code, message, details)
├── business/                 tetap (closing.js, identification.js)
├── shared/                   tetap (format.js; konstanta kelompok)
├── integrations/             tetap; LazattoApi melempar AppError bertipe
├── storage/                  tetap; DATA_DIR bisa diinjeksi (tahap akhir)
├── app/        (CLI)         closingFlow.js → hanya interaksi, memanggil service
├── terminal/   (CLI)         tetap
└── http/                     routes.js memanggil service; errors.js memetakan AppError→status
```

Rename `business/` menjadi `domain/` atau pemindahan `app/` ke `cli/` **ditunda**; tidak ada manfaat teknis yang sepadan dengan risikonya.

### 7.3 Tanggung jawab layer

| Layer | Boleh | Dilarang |
| --- | --- | --- |
| `business` | Fungsi murni: hitung, identifikasi | I/O, `process`, status HTTP |
| `application` | Orkestrasi use case, kebijakan (snapshot, duplikat, unmapped), pembentukan record, `AppError` | `console`, `readline`, `express`, `HttpError`, `process.argv` |
| `integrations`/`storage` | I/O, parsing, error bertipe | Logika kebijakan |
| `app`/`terminal` (CLI) | Prompt, layar, state edit, argv | Menghitung atau membentuk record sendiri |
| `http` | Validasi bentuk request, status code, JSON | Aturan bisnis |

### 7.4 Interface yang diusulkan (contoh, belum diimplementasi)

```js
// src/application/closingService.js
export function createClosingService({
  salesGateway,          // { fetchSummary(date, shift), outletCode }
  snapshots,             // { load(date, shift), save(date, shift, sales) }
  identifications,       // { load(), save(menu, status, composition, note, {onlyIfMissing}) }
  closingInputs,         // { load(date, shift), save(date, shift, opening, final) }
  history,               // { append(record), appendOnce(record) }
  clock = () => new Date(),
  idFactory              // (date, shift, now) => string  (strategi ID dibawa pemanggil)
}) {
  return {
    inspectSnapshot({ date, shift }),                 // → { exists, fetchedAt, menuCount } | null   (untuk menu CLI [1]/[2])
    getSales({ date, shift, refresh = false }),       // → { sales, source: 'SNAPSHOT'|'API' }
    loadShiftContext({ date, shift, refresh }),       // → { sales, identification, pos|null, closingInput|null, availability }
    identifyMenu({ menu, status, composition, note, overwrite = false }), // → { mapping }
    calculate({ date, shift, production, opening, final, allowUnmapped = false }),
                                                      // → { calculation, sales, pos, audit, unmapped, provisional }
    saveClosing({ date, shift, production, opening, final, inputSource,
                  allowUnmapped = false, dedupe = true })
                                                      // → { record, saved }
  };
}

// src/application/errors.js
export class AppError extends Error { constructor(code, message, details = []) {/*…*/} }
// kode: VALIDATION_ERROR, UNMAPPED_MENUS, SALES_NOT_FOUND, UPSTREAM_TIMEOUT,
//       UPSTREAM_AUTH_FAILED, UPSTREAM_UNAVAILABLE, API_NOT_CONFIGURED,
//       INVALID_SALES_DATA, MENU_NOT_FOUND, MENU_ALREADY_IDENTIFIED, DUPLICATE_CLOSING
```

Kebijakan hari ini dipertahankan lewat parameter: **Web** = `allowUnmapped:false`, `dedupe:true`, `inputSource:'WEB'`, `overwrite:false`. **CLI** = `allowUnmapped:true`, `dedupe:false` (sampai PM memutuskan), `overwrite:true`. Dengan begitu langkah awal refactor tidak mengubah perilaku apa pun.

### 7.5 Dependency flow target

```mermaid
flowchart TD
  CLI["CLI adapter<br/>app/ + terminal/"] --> APP
  HTTP["HTTP adapter<br/>http/routes + validation"] --> APP
  FE["public/ (browser)"] -. HTTP .-> HTTP
  APP["application/<br/>closingService, closingRecord,<br/>salesSnapshot, AppError"] --> BIZ["business/ + shared/<br/>(murni)"]
  APP --> PORTS{{"port (objek biasa)<br/>salesGateway, snapshots,<br/>identifications, closingInputs, history"}}
  PORTS --> INT["integrations/lazattoApi"]
  PORTS --> STO["storage/*"]
  HTTP -. "AppError → status" .-> ERR["http/errors.js"]
```

Aturan: panah hanya ke bawah. `application` tidak mengimpor `app/`, `terminal/`, `http/`. Komposisi (menyambung port ke implementasi) dilakukan di `index.js`/`server.js`.

### 7.6 Alur pemanggilan (target)

- Web: `routes.js` → `validateClosingInput` → `service.saveClosing(...)` → `AppError`? → `errors.js` memetakan ke status.
- CLI: `closingFlow` → `service.inspectSnapshot` → prompt → `service.getSales({refresh})` → `service.loadShiftContext` → prompt mapping → `service.identifyMenu` → … → `service.saveClosing({allowUnmapped:true, inputSource})`.

---

## 8. Refactoring Roadmap

Semua langkah kecil, masing-masing dapat di-merge dan di-revert sendiri. Test hijau (80 awal + tambahan) wajib sebelum lanjut.

| Tahap | Perubahan | File berubah | Risiko regresi | Test yang harus ada | Kriteria berhasil |
| --- | --- | --- | --- | --- | --- |
| **0** | **Test karakterisasi** (tanpa ubah source) | `test/parity.*.test.js` baru | Tidak ada (hanya test) | Lihat bagian 9: parity hitung, bentuk record, bentuk snapshot, UNMAPPED, kegagalan API | Test baru lulus pada kode **sekarang**; mengunci perilaku saat ini, termasuk perbedaan yang diketahui |
| **1** | Ekstrak `buildClosingRecord` murni; CLI dan Web memanggilnya dengan `{id, inputSource, provisional, outletCode, pos}` eksplisit | `application/closingRecord.js` (baru), `closingFlow.js:436-453`, `closingService.js:118-135` | Rendah. Hasil harus identik byte-per-byte | Golden test record CLI dan Web | Output record tidak berubah (diff kosong pada test tahap 0) |
| **2** | Ekstrak `AppError` dan terapkan di `closingService.js`; `errors.js` memetakan `AppError→HttpError` | `application/errors.js`, `http/closingService.js`, `http/errors.js` | Sedang. Kode dan status HTTP harus sama persis | Seluruh `api.test.js` + tabel kode→status | Semua respons error identik (kode, status, pesan) |
| **3** | `LazattoApi` melempar `AppError` bertipe; hapus `mapApiError` berbasis regex | `lazattoApi.js`, `closingService.js:32-39` | Sedang. Mengubah titik pemetaan error | **Test baru `LazattoApi`** (login, 401-retry, timeout, non-JSON, struktur salah) dengan `fetch` palsu | Pemetaan kode sama untuk semua kasus pada test tahap 0; kegagalan tidak pernah menjadi nol |
| **4** | Pindahkan isi `closingService.js` ke `application/closingService.js` (factory dengan DI); file lama menjadi adapter tipis | `application/*`, `http/closingService.js`, `routes.js`, `server.js` | Sedang | `api.test.js` penuh, tanpa edit | Test Web lulus tanpa diubah; `application/` tidak mengimpor `http/` |
| **5** | CLI: ganti `loadOrFetchSales` dengan `inspectSnapshot` + `getSales` | `closingFlow.js:50-97` | Sedang. **Mengubah format snapshot CLI bila `normalizeSales` diterapkan** | Test snapshot format; `closingReview` | Snapshot dari CLI dan Web identik (butuh keputusan PM, Open Question 2) |
| **6** | CLI: identifikasi dan kebijakan UNMAPPED lewat `loadShiftContext`/`identifyMenu` | `closingFlow.js:34-48,332-369` | Sedang | Tes UNMAPPED CLI (lanjut sementara, batal), tes `overwrite` | Perilaku CLI sama dengan tahap 0; Web tetap memblokir |
| **7** | CLI: kalkulasi dan simpan lewat `service.calculate/saveClosing` | `closingFlow.js:375-457` | Sedang-tinggi (state machine edit) | `closingReview` (7 test) + parity | Record CLI = hasil `buildClosingRecord`; satu entri per simpan |
| **8** | Rapikan: satukan validator angka/grup, hapus kode mati, DI untuk `DATA_DIR`, hapus `process.argv.includes('--audit')` | `closing.js`, `closingInputs.js`, `validation.js`, `jsonStore.js`, `closingFlow.js:354` | Rendah-sedang | Test validator tunggal; test DATA_DIR per-instance | Satu sumber validasi; test tidak lagi menukar env sebelum import |

**Urutan dan alasan.** Tahap 0-1 mengunci perilaku dan menyatukan bagian paling murni. Tahap 2-3 melepas HTTP dari service. Tahap 4 membuat service bisa dipakai bersama. Tahap 5-7 memindahkan CLI satu bagian per tahap. Tahap 8 membersihkan. Tahap 0-4 tidak mengubah perilaku CLI sama sekali.

---

## 9. Testing Strategy

### 9.1 Evaluasi 80 test yang ada

| File | Jumlah | Jenis | Catatan |
| --- | --- | --- | --- |
| `api.test.js` | 24 | Integrasi Express dengan `apiClient` palsu dan data dir sementara | Kuat. Mencakup validasi, UNMAPPED, duplikat, delete, konkurensi simpan |
| `arguments.test.js` | 10 | Unit parser argv | Baik |
| `calculator.test.js` | 9 | Unit bisnis | Baik; memverifikasi komposisi dan status menu |
| `closingInputs.test.js` | 8 | Unit storage | Baik |
| `closingReview.test.js` | 7 | E2E CLI via subprocess dan skrip stdin | Satu-satunya cakupan alur CLI. **Rapuh**: mencocokkan teks prompt (`'Pilihan: '`, `'[y/n]: '`); hanya kasus tanpa UNMAPPED |
| `web.test.js` | 10 | Unit klien `api.js` dengan `fetch` palsu | Baik |
| `frontend.test.js` | 7 | **Regex pada teks source HTML/JS** | Rapuh terhadap rename; tidak menguji perilaku |
| `formSections.test.js` | 4 | Unit helper DOM | Baik |
| `terminalResultStyle.test.js` | 1 | Unit tampilan | Baik |

**Kesenjangan terverifikasi:**

- `lazattoApi.js` **tidak punya test sendiri** (login, retry 401, parsing `sales_shift`/`detail`, timeout). Test Web memakai `fetchSummary` palsu.
- **Tidak ada test paritas CLI vs Web.** Satu-satunya yang mendekati (`arguments.test.js:85`) hanya membandingkan `calculateFriedProduction` argv vs manual, bukan alur penuh.
- Tidak ada test CLI untuk UNMAPPED, snapshot CLI, API gagal, atau `provisional`.
- Tidak ada test bentuk snapshot yang ditulis CLI; test Web hanya memastikan `raw` tidak bocor lewat endpoint (`api.test.js:189`).
- Test bergantung pada trik penukaran env sebelum `import()` karena `DATA_DIR` dibekukan saat import.

### 9.2 Test yang perlu ditambahkan

| Jaminan | Test yang diusulkan |
| --- | --- |
| **Kalkulasi CLI = Web** | Satu fixture (snapshot + identifikasi + stok + produksi) dijalankan lewat CLI (subprocess atau service) dan `POST /api/closings`; bandingkan `record.result`, `record.production`, `record.pos` dengan `deepEqual`. Tambahkan kasus bongkaran dan goreng tambahan. |
| **Format snapshot konsisten** | Jalankan `fetchSummary` palsu yang mengembalikan `raw`; simpan lewat jalur CLI dan jalur Web; assert himpunan kunci sama dan `raw` tidak ada (setelah keputusan PM). Test tahap 0 mencatat perbedaan saat ini. |
| **Identifikasi konsisten** | Menu CHICKEN/NON_CHICKEN/EXCLUDED/nonaktif lewat kedua jalur menghasilkan `audit` dan `totals` sama; mapping CHICKEN dengan komposisi nol ditolak di ketiga titik (`prompts`, `storage`, `validation`). |
| **Struktur record sama** | Assert himpunan 16 kunci dan tipe tiap field (`shift` string, `id` pola, `savedAt` ISO) pada record CLI dan Web; nilai yang boleh beda (`inputSource`, `id`) dinyatakan eksplisit. |
| **Kegagalan API ≠ nol** | `LazattoApi` + `fetch` palsu: 500, timeout, JSON rusak, `sales_shift` hilang, `detail` kosong → selalu melempar, tidak pernah mengembalikan penjualan nol. Sisi CLI: API gagal → tidak ada snapshot ditulis dan tidak ada history ditulis. Sisi Web: kode `UPSTREAM_*` dan tidak ada snapshot ditulis. |
| **UNMAPPED** | CLI: lanjut sementara → record `provisional:true`; batal → tidak ada history. Web: 409 dan `pos=null`. Dikunci sebagai perilaku saat ini sampai PM memutuskan. |
| **Duplikat history** | Dua simpan identik: Web 409 (ada), CLI menambah dua entri (dikunci sebagai perilaku saat ini). |
| **Service murni** | Test `createClosingService` dengan port palsu di memori, tanpa file system dan tanpa proses anak, untuk menggantikan sebagian test subprocess yang rapuh. |

---

## 10. Risks and Open Questions

### 10.1 Risiko refactoring

| Risiko | Kemungkinan | Dampak | Mitigasi |
| --- | --- | --- | --- |
| State machine edit CLI (`closingFlow.js:377-457`) berubah perilaku | Sedang | Operator mendapat alur berbeda | Tahap 7 paling akhir dari CLI; `closingReview` + test baru; jangan ubah teks prompt (test mencocokkannya) |
| Kode/status error HTTP bergeser | Sedang | Frontend salah menampilkan pesan (`friendlyError`, `app.js:42-58`) | Tahap 2-3 dengan tabel kode→status dan test penuh |
| Format snapshot lama dan baru bercampur | Pasti sudah ada | Pembaca harus toleran | Loader tetap menerima `raw`; hanya penulis yang diseragamkan |
| Menyatukan kebijakan CLI/Web diam-diam mengubah business rule | Tinggi bila tidak dijaga | Selisih closing berubah | Kebijakan hanya lewat parameter; perubahan perilaku hanya setelah keputusan PM |
| Dua proses (CLI dan server) menulis JSON bersamaan | Rendah | Lost update (kunci hanya in-memory, `jsonStore.js:28-41`) | Di luar scope Phase 1; catat |
| Test rapuh (`frontend.test.js`, prompt string) | Sedang | False failure saat refactor | Jangan ubah teks; tambah test service murni |

### 10.2 Open Questions untuk PM

1. **UNMAPPED:** apakah CLI boleh tetap melanjutkan sebagai hasil sementara, sedangkan Web memblokir? Atau seragamkan ke satu kebijakan?
2. **Snapshot:** apakah payload `raw` masih dibutuhkan (audit/debug)? Bila tidak, CLI akan mengikuti Web (tanpa `raw`). Bila ya, Web perlu menyimpannya juga.
3. **Duplikat history di CLI:** apakah CLI harus menolak closing identik seperti Web?
4. **Mapping menu:** apakah CLI tetap boleh menimpa mapping, atau harus mengikuti Web (tidak menimpa)? Catatan: tidak ada jalur UI untuk mengoreksi mapping di salah satu sisi.
5. **ID record dan `outletCode`:** satukan format ID? `outletCode` diambil dari snapshot (Web) atau konfigurasi proses (CLI)?
6. **Konstanta kelompok di frontend:** cukup tetap duplikat, atau ditawarkan dari endpoint (mis. `/api/meta`)?
7. **Penyimpanan stok dari Web** (belum ada) termasuk scope Phase 1 atau fase berikutnya?

---

## 11. Recommendation

1. **Setujui pendekatan *application service* dengan DI** (bagian 7) dan **jalankan roadmap 0 → 8 secara berurutan.** Mulai dari Tahap 0 (hanya test), karena ia memberi jaring pengaman sebelum satu baris source berubah.
2. **Jangan menunda keputusan Open Question 1-4** sampai Tahap 5; keempatnya menentukan apakah Tahap 5-7 murni refactoring atau mengubah perilaku.
3. **Tahap 0-4 aman dikerjakan tanpa keputusan tambahan**, karena tidak mengubah perilaku CLI dan Web yang sekarang.
4. **Batasi scope Phase 1** pada penyatuan alur. Perbaikan lain yang sudah ditemukan (simpan stok dari Web, koreksi mapping, peringatan snapshot basi, validasi kewajaran stok) menjadi fase terpisah yang jauh lebih mudah setelah service tunggal ada.

*Tidak ada source code, data JSON, konfigurasi, atau git state yang diubah oleh investigasi ini. Satu-satunya berkas baru adalah laporan ini.*
