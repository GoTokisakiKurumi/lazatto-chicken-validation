import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './jsonStore.js';
import { normalizeOutletCode } from './outletContext.js';

// Sebelum fitur per-outlet, data disimpan langsung di data/. Semua data lama itu
// dibuat untuk satu outlet (kode yang dulu tertanam di aplikasi), jadi dipindahkan
// ke folder outlet tersebut. Salinan cadangan utuh dibuat lebih dulu.
export const LEGACY_ENTRIES = ['identifications.json', 'history', 'closing-input', 'sales-snapshots'];
const DEFAULT_LEGACY_OUTLET = 'OT-CCK30247';

async function exists(target) {
  try { await fs.access(target); return true; } catch { return false; }
}

export async function migrateLegacyData({ legacyOutlet = process.env.LAZATTO_LEGACY_OUTLET_CODE || DEFAULT_LEGACY_OUTLET, dataDir = DATA_DIR } = {}) {
  const code = normalizeOutletCode(legacyOutlet);
  const present = [];
  for (const entry of LEGACY_ENTRIES) {
    if (await exists(path.join(dataDir, entry))) present.push(entry);
  }
  if (present.length === 0) return { migrated: false, outlet: code, entries: [] };

  const target = path.join(dataDir, 'outlets', code);
  const conflicts = [];
  for (const entry of present) {
    if (await exists(path.join(target, entry))) conflicts.push(entry);
  }
  if (conflicts.length > 0) {
    throw new Error(`Migrasi data lama dibatalkan: ${conflicts.join(', ')} sudah ada di data/outlets/${code}. Periksa manual agar data tidak tertimpa.`);
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(dataDir, `_backup-sebelum-per-outlet-${stamp}`);
  await fs.mkdir(backup, { recursive: true });
  for (const entry of present) {
    await fs.cp(path.join(dataDir, entry), path.join(backup, entry), { recursive: true });
  }

  await fs.mkdir(target, { recursive: true });
  for (const entry of present) {
    await fs.rename(path.join(dataDir, entry), path.join(target, entry));
  }
  return { migrated: true, outlet: code, entries: present, backup };
}
