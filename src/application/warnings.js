import { GROUPS, GROUP_LABELS } from '../shared/format.js';

export const SNAPSHOT_MAX_AGE_HOURS = 6;

// Peringatan tidak memblokir closing; operator yang memutuskan.
export function collectClosingWarnings({ opening, final, calculation, previousFinal, sales, now = new Date() } = {}) {
  const warnings = [];
  for (const row of calculation?.rows ?? []) {
    if (row.final > row.available) {
      warnings.push({
        code: 'STOK_AKHIR_MELEBIHI_TERSEDIA',
        message: `Stok akhir ${GROUP_LABELS[row.group]} (${row.final}) lebih besar dari stok tersedia (${row.available}); pemakaian fisik menjadi negatif. Periksa input.`
      });
    }
  }
  if (previousFinal && opening) {
    const different = GROUPS.filter((group) => previousFinal.final?.[group] !== opening[group]);
    if (different.length) {
      const detail = different.map((group) =>
        `${GROUP_LABELS[group]}: akhir shift sebelumnya ${previousFinal.final[group]}, awal sekarang ${opening[group]}`).join('; ');
      warnings.push({
        code: 'STOK_AWAL_BEDA_DARI_SHIFT_SEBELUMNYA',
        message: `Stok awal tidak sama dengan stok akhir shift sebelumnya (${previousFinal.date} shift ${previousFinal.shift}). ${detail}.`
      });
    }
  }
  const warning = snapshotAgeWarning(sales, now);
  if (warning) warnings.push(warning);
  return warnings;
}

export function snapshotAgeWarning(sales, now = new Date()) {
  if (!sales?.fetchedAt || sales.source === 'API') return null;
  const ageHours = (now.getTime() - new Date(sales.fetchedAt).getTime()) / 3_600_000;
  if (!Number.isFinite(ageHours) || ageHours <= SNAPSHOT_MAX_AGE_HOURS) return null;
  return {
    code: 'SNAPSHOT_LAMA',
    message: `Data POS berasal dari snapshot yang diambil ${Math.floor(ageHours)} jam lalu. Ambil data POS terbaru bila shift ini baru selesai.`
  };
}
