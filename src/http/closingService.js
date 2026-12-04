import { calculateClosing, summarizeOverallStatus } from '../business/closing.js';
import { identifySalesMenus } from '../business/identification.js';
import { toClosingGroups } from '../shared/format.js';
import { AppError } from '../application/errors.js';
import { findPreviousFinal } from '../application/carryOver.js';
import { buildClosingRecord } from '../application/closingRecord.js';
import { buildOnlineOrders } from '../application/onlineOrders.js';
import { normalizeSales } from '../application/salesSnapshot.js';
import { collectClosingWarnings, snapshotAgeWarning } from '../application/warnings.js';
import { appendHistoryOnce } from '../storage/history.js';
import { loadClosingInput, saveClosingInput } from '../storage/closingInputs.js';
import { loadIdentifications, saveIdentification } from '../storage/identifications.js';
import { loadSalesSnapshot, saveSalesSnapshot } from '../storage/salesSnapshots.js';
import { HttpError } from './errors.js';

function validateSales(sales, date, shift) {
  try {
    return normalizeSales(sales, date, shift);
  } catch (error) {
    if (error instanceof AppError) throw new HttpError(502, error.code, error.message, error.details);
    throw error;
  }
}

const UPSTREAM_ERRORS = {
  UPSTREAM_TIMEOUT: [503, 'Layanan POS melewati batas waktu.'],
  API_NOT_CONFIGURED: [503, 'Integrasi POS belum dikonfigurasi.'],
  UPSTREAM_AUTH_FAILED: [502, 'Autentikasi ke layanan POS gagal.'],
  SALES_NOT_FOUND: [404, 'Data penjualan untuk tanggal dan shift tersebut tidak ditemukan.'],
  UPSTREAM_UNAVAILABLE: [503, 'Layanan POS tidak tersedia atau mengembalikan respons yang tidak valid.']
};

function mapApiError(error) {
  // Error bertipe dari LazattoApi dipetakan berdasarkan kode, bukan teks pesan.
  if (error instanceof AppError && UPSTREAM_ERRORS[error.code]) {
    const [status, message] = UPSTREAM_ERRORS[error.code];
    return new HttpError(status, error.code, message);
  }
  // Cadangan untuk klien POS lain yang hanya melempar Error biasa.
  const message = String(error?.message || '');
  if (/timeout/i.test(message)) return new HttpError(503, 'UPSTREAM_TIMEOUT', UPSTREAM_ERRORS.UPSTREAM_TIMEOUT[1]);
  if (/belum diatur|not configured/i.test(message)) return new HttpError(503, 'API_NOT_CONFIGURED', UPSTREAM_ERRORS.API_NOT_CONFIGURED[1]);
  if (/HTTP 401|login|accessToken/i.test(message)) return new HttpError(502, 'UPSTREAM_AUTH_FAILED', UPSTREAM_ERRORS.UPSTREAM_AUTH_FAILED[1]);
  if (/HTTP 404|Shift .*tidak ditemukan/i.test(message)) return new HttpError(404, 'SALES_NOT_FOUND', UPSTREAM_ERRORS.SALES_NOT_FOUND[1]);
  return new HttpError(503, 'UPSTREAM_UNAVAILABLE', UPSTREAM_ERRORS.UPSTREAM_UNAVAILABLE[1]);
}

const ALL_SHIFTS = ['1', '2', '3'];

function withShiftContext(error, shift) {
  if (!(error instanceof HttpError)) return error;
  const details = Array.isArray(error.details) && error.details.length ? error.details : [{ shift }];
  return new HttpError(error.statusCode, error.code, `Shift ${shift}: ${error.message}`, details);
}

function sumOrNull(values) {
  return values.every((value) => Number.isFinite(value)) ? values.reduce((total, value) => total + value, 0) : null;
}

// Kanal gabungan hanya ada bila SEMUA shift punya rincian kanal; sebagian = tidak tersedia.
function combineChannels(parts) {
  if (!parts.every(({ sales }) => sales.channels)) return null;
  const merged = {};
  for (const { sales } of parts) {
    for (const [code, entry] of Object.entries(sales.channels)) {
      const target = (merged[code] ??= { qty: 0, menus: [] });
      for (const menu of entry.menus) {
        const existing = target.menus.find((m) => m.menuCode === menu.menuCode);
        if (existing) existing.qty += menu.qty; else target.menus.push({ ...menu });
      }
    }
  }
  return merged;
}

// Penjualan gabungan shift 1+2+3: qty tiap menu dijumlahkan; data tetap datang dari tiga
// sumber shift. Waktu ambil memakai yang TERLAMA agar peringatan snapshot lama tetap jujur.
function combineSales(date, parts) {
  const byCode = new Map();
  for (const { sales } of parts) {
    for (const menu of sales.menus) {
      const existing = byCode.get(menu.menuCode);
      if (existing) existing.qty += menu.qty;
      else byCode.set(menu.menuCode, { ...menu });
    }
  }
  const fetchedTimes = parts.map(({ sales }) => sales.fetchedAt);
  const fetchedAt = fetchedTimes.every(Boolean)
    ? fetchedTimes.reduce((oldest, value) => (new Date(value) < new Date(oldest) ? value : oldest))
    : null;
  const combined = validateSales({
    outletCode: parts.map(({ sales }) => sales.outletCode).find(Boolean) || '',
    fetchedAt,
    totalSales: sumOrNull(parts.map(({ sales }) => sales.totalSales)),
    salesCount: sumOrNull(parts.map(({ sales }) => sales.salesCount)),
    menus: [...byCode.values()],
    channels: combineChannels(parts)
  }, date, 'ALL');
  return {
    ...combined,
    shifts: parts.map(({ shift, sales, source }) => ({
      shift, source, fetchedAt: sales.fetchedAt, salesCount: sales.salesCount,
      totalQty: sales.menus.reduce((total, menu) => total + menu.qty, 0)
    }))
  };
}

// Semua-atau-tidak-sama-sekali: bila satu shift gagal diambil/tidak valid, tidak ada hasil gabungan.
async function getAllShiftsSales(date, options) {
  // allSettled: semua pengambilan selesai dulu, jadi tidak ada penulisan snapshot yang masih
  // berjalan setelah respons error, dan shift yang dilaporkan gagal selalu yang terkecil.
  const settled = await Promise.allSettled(ALL_SHIFTS.map((shift) => getSales(date, shift, options)));
  const failureIndex = settled.findIndex((item) => item.status === 'rejected');
  if (failureIndex !== -1) throw withShiftContext(settled[failureIndex].reason, ALL_SHIFTS[failureIndex]);
  const parts = settled.map((item, index) => ({ shift: ALL_SHIFTS[index], ...item.value }));
  return {
    sales: combineSales(date, parts),
    source: parts.some((part) => part.source === 'SNAPSHOT') ? 'SNAPSHOT' : 'API'
  };
}

export async function getSales(date, shift, { apiClient, refresh = false } = {}) {
  if (String(shift) === 'ALL') return getAllShiftsSales(date, { apiClient, refresh });
  if (!refresh) {
    const snapshot = await loadSalesSnapshot(date, shift);
    if (snapshot) return { sales: validateSales(snapshot, date, shift), source: 'SNAPSHOT' };
  }
  let fetched;
  try { fetched = await apiClient.fetchSummary(date, String(shift)); }
  catch (error) { throw mapApiError(error); }
  const sales = validateSales(fetched, date, shift);
  await saveSalesSnapshot(date, shift, sales);
  return { sales, source: 'API' };
}

// Pesanan online satu shift atau Semua Shift (all-or-nothing lewat getSales).
// Snapshot lama tanpa rincian kanal -> available:false agar UI mengajak ambil POS terbaru.
export async function getOnlineOrders(date, shift, options) {
  const { sales, source } = await getSales(date, shift, options);
  const base = { date, shift: String(shift), source, fetchedAt: sales.fetchedAt };
  if (!sales.channels) return { ...base, available: false, totalQty: 0, platforms: [] };
  return { ...base, available: true, ...buildOnlineOrders([sales.channels]) };
}

async function getIdentificationContext(sales) {
  const identified = identifySalesMenus(sales, await loadIdentifications());
  const pos = identified.unmapped.length ? null : toClosingGroups(identified.totals);
  return { identified, pos };
}

export async function getInitialClosing(date, shift, options) {
  const [{ sales, source }, closingInput, carryOver] = await Promise.all([
    getSales(date, shift, options),
    loadClosingInput(date, shift),
    findPreviousFinal(date, shift)
  ]);
  const { identified, pos } = await getIdentificationContext(sales);
  const warnings = [];
  const ageWarning = snapshotAgeWarning({ ...sales, source });
  if (ageWarning) warnings.push(ageWarning);
  return {
    date,
    shift: String(shift),
    sales: { ...sales, source },
    identification: { audit: identified.audit, unmapped: identified.unmapped, complete: identified.unmapped.length === 0 },
    pos,
    closingInput,
    carryOver,
    warnings,
    availability: {
      sales: 'AVAILABLE',
      identification: identified.unmapped.length ? 'INCOMPLETE' : 'COMPLETE',
      closingInput: closingInput ? 'AVAILABLE' : 'NOT_FOUND'
    }
  };
}

export async function saveMenuIdentification(input, options) {
  const { sales } = await getSales(input.date, input.shift, options);
  const menu = sales.menus.find((item) => item.menuCode === input.menuCode);
  if (!menu) {
    throw new HttpError(404, 'MENU_NOT_FOUND', 'Menu tidak ditemukan pada data POS untuk tanggal dan shift ini.');
  }

  const db = await loadIdentifications();
  if (db.items.some((item) => item.menuCode === input.menuCode)) {
    throw new HttpError(409, 'MENU_ALREADY_IDENTIFIED', 'Mapping menu ini sudah tersimpan. Gunakan halaman Menu untuk mengoreksinya.');
  }

  const mapping = await saveIdentification(menu, input.status, input.composition, input.note || '', { onlyIfMissing: true });
  if (!mapping) {
    throw new HttpError(409, 'MENU_ALREADY_IDENTIFIED', 'Mapping menu ini sudah tersimpan. Gunakan halaman Menu untuk mengoreksinya.');
  }
  return { mapping };
}

export async function listMenuIdentifications() {
  const db = await loadIdentifications();
  const items = [...db.items].sort((a, b) => String(a.menuCode).localeCompare(String(b.menuCode)));
  const counts = { CHICKEN: 0, NON_CHICKEN: 0, EXCLUDED: 0 };
  for (const item of items) if (item.status in counts) counts[item.status]++;
  return { items, counts, total: items.length };
}

// Koreksi mapping yang sudah ada. Hanya memengaruhi perhitungan berikutnya;
// record history lama menyimpan audit-nya sendiri dan tidak berubah.
export async function updateMenuIdentification(menuCode, input) {
  const db = await loadIdentifications();
  const existing = db.items.find((item) => item.menuCode === menuCode);
  if (!existing) {
    throw new HttpError(404, 'MENU_NOT_MAPPED', 'Menu ini belum memiliki mapping.');
  }
  const mapping = await saveIdentification(
    { menuCode, menuName: existing.menuName },
    input.status,
    input.composition,
    input.note || ''
  );
  return { mapping, previous: existing };
}

export async function calculateClosingInput(input, options) {
  const { sales, source } = await getSales(input.date, input.shift, options);
  const { identified, pos } = await getIdentificationContext(sales);
  if (identified.unmapped.length) {
    throw new HttpError(409, 'UNMAPPED_MENUS', 'Closing belum dapat dihitung karena ada menu yang belum diidentifikasi.', identified.unmapped);
  }
  const calculation = calculateClosing({ opening: input.opening, production: input.production, final: input.final, pos });
  const previousFinal = await findPreviousFinal(input.date, input.shift);
  const warnings = collectClosingWarnings({
    opening: input.opening,
    final: input.final,
    calculation,
    previousFinal,
    sales: { ...sales, source }
  });
  return {
    calculation,
    overall: summarizeOverallStatus(calculation.rows),
    sales: { ...sales, source },
    pos,
    audit: identified.audit,
    unmapped: [],
    warnings
  };
}

export async function saveClosing(input, options) {
  const { sales, calculation, pos, audit } = await calculateClosingInput(input, options);
  const record = buildClosingRecord({
    date: input.date,
    shift: input.shift,
    outletCode: sales.outletCode,
    fetchedAt: sales.fetchedAt,
    inputSource: 'WEB',
    production: calculation.production,
    opening: input.opening,
    final: input.final,
    pos,
    audit,
    result: calculation
  });
  const outcome = await appendHistoryOnce(record);
  if (!outcome.saved) throw new HttpError(409, 'DUPLICATE_CLOSING', 'Closing dengan tanggal, shift, dan input yang sama sudah tersimpan.');
  // Stok yang sudah dikonfirmasi disimpan agar menjadi bahan awal shift berikutnya.
  await saveClosingInput(input.date, input.shift, input.opening, input.final);
  return record;
}
