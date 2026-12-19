import { PACK_COMPOSITION } from '../business/closing.js';
import { CUTS, GROUPS, validDate, zeroCuts } from '../shared/format.js';
import { HttpError } from './errors.js';

function invalid(message, details = []) {
  throw new HttpError(400, 'VALIDATION_ERROR', message, details);
}

// Shift 1/2/3, atau ALL (gabungan ketiga shift pada tanggal operasional yang sama).
export const normalizeShiftValue = (shift) => String(shift).trim().toUpperCase();
const SHIFT_VALUES = ['1', '2', '3', 'ALL'];

export function validateDateShift(date, shift) {
  const details = [];
  if (!validDate(date)) details.push({ field: 'date', message: 'Gunakan tanggal kalender YYYY-MM-DD yang valid.' });
  if (!SHIFT_VALUES.includes(normalizeShiftValue(shift))) details.push({ field: 'shift', message: 'Shift harus 1, 2, 3, atau ALL.' });
  if (details.length) invalid('Parameter tanggal atau shift tidak valid.', details);
  return { date, shift: normalizeShiftValue(shift) };
}

function validateNonNegativeInteger(value, field) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    invalid('Input angka tidak valid.', [{ field, message: 'Nilai harus bilangan bulat aman >= 0.' }]);
  }
  return value;
}

export function validateGroups(value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    invalid('Input kelompok tidak lengkap.', [{ field, message: 'Berikan objek dengan semua grup ayam.' }]);
  }

  const details = [];
  for (const group of GROUPS) {
    if (!Object.hasOwn(value, group)) {
      details.push({ field: `${field}.${group}`, message: 'Grup wajib diisi.' });
    } else if (typeof value[group] !== 'number' || !Number.isSafeInteger(value[group]) || value[group] < 0) {
      details.push({ field: `${field}.${group}`, message: 'Nilai harus bilangan bulat aman >= 0.' });
    }
  }
  for (const group of Object.keys(value)) {
    if (!GROUPS.includes(group)) details.push({ field: `${field}.${group}`, message: 'Grup tidak dikenal.' });
  }
  if (details.length) invalid('Input kelompok tidak valid.', details);
  return Object.fromEntries(GROUPS.map((group) => [group, value[group]]));
}

export function validateClosingInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Body request harus berupa objek JSON.');
  const { date, shift } = validateDateShift(body.date, body.shift);
  const production = body.production;
  if (!production || typeof production !== 'object' || Array.isArray(production)) {
    invalid('Data produksi tidak lengkap.', [{ field: 'production', message: 'Objek produksi wajib diisi.' }]);
  }

  const wholeBags = validateNonNegativeInteger(production.wholeBags, 'production.wholeBags');
  const dismantledPieces = validateGroups(production.dismantledPieces, 'production.dismantledPieces');
  const extraPieces = validateGroups(production.extraPieces, 'production.extraPieces');
  const tooManyDismantled = GROUPS.filter((group) => dismantledPieces[group] > wholeBags * PACK_COMPOSITION[group]);
  if (tooManyDismantled.length) {
    invalid('Jumlah bongkaran melebihi jumlah pcs dari kantong utuh.', tooManyDismantled.map((group) => ({
      field: `production.dismantledPieces.${group}`,
      message: `Maksimal ${wholeBags * PACK_COMPOSITION[group]} pcs.`
    })));
  }

  return {
    date,
    shift,
    production: { wholeBags, dismantledPieces, extraPieces },
    opening: validateGroups(body.opening, 'opening'),
    final: validateGroups(body.final, 'final')
  };
}

function validateMappingFields(body) {
  if (!['CHICKEN', 'NON_CHICKEN', 'EXCLUDED'].includes(body.status)) {
    invalid('Status identifikasi tidak valid.', [{ field: 'status', message: 'Pilih CHICKEN, NON_CHICKEN, atau EXCLUDED.' }]);
  }

  let composition = zeroCuts();
  if (body.status === 'CHICKEN') {
    if (!body.composition || typeof body.composition !== 'object' || Array.isArray(body.composition)) {
      invalid('Komposisi ayam tidak lengkap.', [{ field: 'composition', message: 'Komposisi wajib diisi untuk status CHICKEN.' }]);
    }
    const details = [];
    for (const cut of CUTS) {
      const value = body.composition[cut];
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
        details.push({ field: `composition.${cut}`, message: 'Nilai harus bilangan bulat aman >= 0.' });
      } else composition[cut] = value;
    }
    for (const cut of Object.keys(body.composition)) {
      if (!CUTS.includes(cut)) details.push({ field: `composition.${cut}`, message: 'Jenis potongan tidak dikenal.' });
    }
    if (details.length) invalid('Komposisi ayam tidak valid.', details);
    if (!CUTS.some((cut) => composition[cut] > 0)) {
      invalid('Menu CHICKEN minimal harus memiliki satu potongan.', [{ field: 'composition', message: 'Isi minimal satu potongan lebih dari nol.' }]);
    }
  }

  let note = '';
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string' || body.note.length > 200) {
      invalid('Catatan tidak valid.', [{ field: 'note', message: 'Catatan berupa teks maksimal 200 karakter.' }]);
    }
    note = body.status === 'EXCLUDED' ? body.note.trim() : '';
  }
  return { status: body.status, composition, note };
}

export function validateMenuCode(value, field = 'menuCode') {
  if (typeof value !== 'string' || !value.trim() || value.length > 160) {
    invalid('Kode menu tidak valid.', [{ field, message: 'Kode menu wajib diisi (maksimal 160 karakter).' }]);
  }
  return value.trim();
}

export function validateMenuIdentificationInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Body request harus berupa objek JSON.');
  const { date, shift } = validateDateShift(body.date, body.shift);
  const menuCode = validateMenuCode(body.menuCode);
  return { date, shift, menuCode, ...validateMappingFields(body) };
}

export function validateMenuIdentificationUpdate(menuCode, body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Body request harus berupa objek JSON.');
  return { menuCode: validateMenuCode(menuCode, 'menuCode'), ...validateMappingFields(body) };
}

export function validateHistoryQuery(query) {
  const limit = query.limit === undefined ? 30 : Number(query.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    invalid('Limit tidak valid.', [{ field: 'limit', message: 'Limit harus bilangan bulat antara 1 dan 100.' }]);
  }

  let date;
  let shift;
  if (query.date !== undefined) {
    if (!validDate(query.date)) invalid('Tanggal filter tidak valid.', [{ field: 'date', message: 'Gunakan tanggal kalender YYYY-MM-DD yang valid.' }]);
    date = query.date;
  }
  if (query.shift !== undefined) {
    if (!SHIFT_VALUES.includes(normalizeShiftValue(query.shift))) invalid('Shift filter tidak valid.', [{ field: 'shift', message: 'Shift harus 1, 2, 3, atau ALL.' }]);
    shift = normalizeShiftValue(query.shift);
  }
  return { limit, date, shift };
}

export function validateHistoryId(id) {
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
    invalid('ID riwayat tidak valid.', [{ field: 'id', message: 'ID hanya boleh berisi huruf, angka, garis bawah, atau tanda hubung.' }]);
  }
  return id;
}

export function validateRefreshQuery(value) {
  if (value === undefined || value === 'false') return false;
  if (value === 'true') return true;
  invalid('Parameter refresh tidak valid.', [{ field: 'refresh', message: 'Gunakan true atau false.' }]);
}
