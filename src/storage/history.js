import { dataPath, readJson, updateJson } from './jsonStore.js';
const file = () => dataPath('history', 'closing-history.json');
export async function appendHistory(record) {
  await updateJson(file(), { version: 1, records: [] }, (db) => {
    if (!Array.isArray(db.records)) throw new Error('Format closing-history.json tidak valid: records harus berupa array.');
    db.records.push(record);
    return { value: db };
  });
}
function sameClosing(left, right) {
  return left?.date === right.date && String(left?.shift) === String(right.shift) &&
    JSON.stringify([left?.production, left?.opening, left?.final, left?.pos]) ===
    JSON.stringify([right.production, right.opening, right.final, right.pos]);
}
export async function appendHistoryOnce(record) {
  return updateJson(file(), { version: 1, records: [] }, (db) => {
    if (!Array.isArray(db.records)) throw new Error('Format closing-history.json tidak valid: records harus berupa array.');
    const duplicate = db.records.find((existing) => sameClosing(existing, record));
    if (duplicate) return { value: db, result: { saved: false, record: duplicate } };
    db.records.push(record);
    return { value: db, result: { saved: true, record } };
  });
}
export async function removeHistoryRecord(id) {
  return updateJson(file(), { version: 1, records: [] }, (db) => {
    if (!Array.isArray(db.records)) throw new Error('Format closing-history.json tidak valid: records harus berupa array.');
    const matches = [];
    for (let index = 0; index < db.records.length; index++) {
      if (db.records[index]?.id === id) matches.push(index);
    }
    if (matches.length === 0) return { value: db, write: false, result: { deleted: false } };
    if (matches.length > 1) return { value: db, write: false, result: { deleted: false, ambiguous: true } };
    const [record] = db.records.splice(matches[0], 1);
    return { value: db, result: { deleted: true, record } };
  });
}
export async function getHistory(limit = 20) {
  const db = await readJson(file(), { version: 1, records: [] });
  return db.records.slice(-limit).reverse();
}
export async function getFilteredHistory({ limit = 30, date, shift } = {}) {
  const db = await readJson(file(), { version: 1, records: [] });
  if (!Array.isArray(db.records)) throw new Error('Format closing-history.json tidak valid: records harus berupa array.');
  return db.records.filter((record) =>
    (date === undefined || record.date === date) &&
    (shift === undefined || String(record.shift) === shift)
  ).slice(-limit).reverse();
}
export async function findLatestHistory(date, shift) {
  const db = await readJson(file(), { version: 1, records: [] });
  if (!Array.isArray(db.records)) throw new Error('Format closing-history.json tidak valid: records harus berupa array.');
  for (let index = db.records.length - 1; index >= 0; index--) {
    const record = db.records[index];
    if (record?.date === date && String(record?.shift) === String(shift)) return record;
  }
  return null;
}
