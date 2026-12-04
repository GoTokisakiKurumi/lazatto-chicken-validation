import { dataPath, readJson, updateJson } from './jsonStore.js';
import { GROUPS, zeroGroups } from '../shared/format.js';
const fileFor = (date) => dataPath('closing-input', `${date}.json`);
function validateGroups(value, label) {
  if (!value || typeof value !== 'object') throw new Error(`${label} tidak lengkap.`);
  const out = {};
  for (const group of GROUPS) {
    const n = Number(value[group]);
    if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${label}.${group} harus bilangan bulat >= 0.`);
    out[group] = n;
  }
  return out;
}
export async function loadClosingInput(date, shift) {
  const db = await readJson(fileFor(date), { version: 1, date, shifts: {} });
  const row = db.shifts?.[String(shift)];
  if (!row) return null;
  return { opening: validateGroups(row.sisaMatengAwal, 'sisaMatengAwal'), final: validateGroups(row.sisaMatengAkhir, 'sisaMatengAkhir'), source: 'JSON', note: row.note || '' };
}
export async function saveClosingInput(date, shift, opening, final) {
  const file = fileFor(date);
  await updateJson(file, { version: 1, date, shifts: {} }, (db) => {
    db.shifts ||= {};
    db.shifts[String(shift)] = { sisaMatengAwal: validateGroups(opening, 'sisaMatengAwal'), sisaMatengAkhir: validateGroups(final, 'sisaMatengAkhir'), updatedAt: new Date().toISOString() };
    return { value: db };
  });
}
export function blankInput() { return zeroGroups(); }
