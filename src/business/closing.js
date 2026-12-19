import { GROUPS, GROUP_LABELS, zeroGroups } from '../shared/format.js';

// Komposisi satu kantong ayam utuh.
export const PACK_COMPOSITION = {
  dadaPahaAtas: 5,
  pahaBawah: 2,
  sayap: 2
};

function validateNonNegativeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} harus bilangan bulat >= 0.`);
  }
  return value;
}

function validateGroupValues(values, label) {
  if (!values || typeof values !== 'object') {
    throw new Error(`${label} tidak lengkap.`);
  }
  return Object.fromEntries(
    GROUPS.map((group) => [group, validateNonNegativeInteger(values[group], `${label}.${group}`)])
  );
}

/**
 * Menghitung hasil ayam yang digoreng.
 *
 * Rumus per kelompok:
 *   (kantong utuh x komposisi) - bongkaran (pcs) + goreng tambahan (pcs)
 */
export function calculateFriedProduction({
  wholeBags,
  dismantledPieces = zeroGroups(),
  extraPieces = zeroGroups()
}) {
  validateNonNegativeInteger(wholeBags, 'wholeBags');
  const dismantled = validateGroupValues(dismantledPieces, 'dismantledPieces');
  const extra = validateGroupValues(extraPieces, 'extraPieces');

  const fried = {};
  for (const group of GROUPS) {
    const availableFromWholeBags = wholeBags * PACK_COMPOSITION[group];
    if (dismantled[group] > availableFromWholeBags) {
      throw new Error(`Bongkaran ${GROUP_LABELS[group]} tidak boleh melebihi ${availableFromWholeBags} pcs dari kantong utuh.`);
    }
    fried[group] = availableFromWholeBags - dismantled[group] + extra[group];
  }

  return { wholeBags, dismantledPieces: dismantled, extraPieces: extra, fried };
}

export function calculateClosing({ opening, friedPacks, production, final, pos }) {
  // Mendukung format produksi baru dan format lama (hanya jumlah kantong).
  const productionResult = production
    ? calculateFriedProduction(production)
    : calculateFriedProduction({ wholeBags: validateNonNegativeInteger(friedPacks, 'friedPacks') });
  const fried = productionResult.fried;

  const rows = GROUPS.map((group) => {
    const available = opening[group] + fried[group];
    const physicalUse = available - final[group];
    const difference = physicalUse - pos[group];
    const status = difference === 0 ? 'VALID' : difference < 0 ? 'LEBIH KETIK' : 'KURANG KETIK';
    return {
      group,
      label: GROUP_LABELS[group],
      opening: opening[group],
      fried: fried[group],
      final: final[group],
      available,
      physicalUse,
      pos: pos[group],
      difference,
      status
    };
  });

  const totalKeys = ['opening', 'fried', 'final', 'available', 'physicalUse', 'pos', 'difference'];
  const totals = rows.reduce((acc, row) => {
    for (const key of totalKeys) acc[key] += row[key];
    return acc;
  }, Object.fromEntries(totalKeys.map((key) => [key, 0])));

  return { production: productionResult, rows, totals };
}

/**
 * Status keseluruhan diturunkan dari status TIAP kelompok, bukan dari selisih total
 * (selisih +2 dan -2 akan tampak 0 bila hanya total yang dilihat).
 * VALID bila semua VALID; KURANG KETIK / LEBIH KETIK bila semua yang menyimpang searah;
 * CAMPURAN bila ada kelompok kurang ketik sekaligus lebih ketik.
 */
export function summarizeOverallStatus(rows) {
  const deviating = new Set((rows || []).map((row) => row.status).filter((status) => status && status !== 'VALID'));
  if (deviating.size === 0) return 'VALID';
  if (deviating.size === 1) return [...deviating][0];
  return 'CAMPURAN';
}

export function emptyGroupInput() {
  return zeroGroups();
}
