import { dataPath, readJson, updateJson } from './jsonStore.js';
import { CUTS, zeroCuts } from '../shared/format.js';

const file = () => dataPath('identifications.json');
export async function loadIdentifications() {
  const db = await readJson(file(), { version: 1, items: [] });
  if (!Array.isArray(db.items)) throw new Error('Format identifications.json tidak valid: items harus berupa array.');
  return db;
}
export async function saveIdentification(menu, status, composition = zeroCuts(), note = '', { onlyIfMissing = false } = {}) {
  if (!['CHICKEN', 'NON_CHICKEN', 'EXCLUDED'].includes(status)) throw new Error('Status identifikasi tidak valid.');
  const clean = Object.fromEntries(CUTS.map((cut) => [cut, Number(composition[cut] ?? 0)]));
  if (CUTS.some((cut) => !Number.isSafeInteger(clean[cut]) || clean[cut] < 0)) throw new Error('Komposisi harus bilangan bulat >= 0.');
  if (status === 'CHICKEN' && !CUTS.some((cut) => clean[cut] > 0)) throw new Error('Menu CHICKEN minimal harus memiliki satu potongan.');
  const item = { menuCode: menu.menuCode, menuName: menu.menuName, status, composition: clean, active: status === 'CHICKEN', ...(note ? { note } : {}) };
  await updateJson(file(), { version: 1, items: [] }, (db) => {
    if (!Array.isArray(db.items)) throw new Error('Format identifications.json tidak valid: items harus berupa array.');
    const index = db.items.findIndex((row) => row.menuCode === menu.menuCode);
    if (index >= 0 && onlyIfMissing) return { write: false, result: null };
    if (index >= 0) db.items[index] = item; else db.items.push(item);
    return { value: db };
  });
  return item;
}
