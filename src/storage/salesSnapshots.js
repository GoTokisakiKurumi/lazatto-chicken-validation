import fs from 'node:fs/promises';
import { dataPath, writeJsonAtomic } from './jsonStore.js';

function snapshotPath(date, shift) {
  return dataPath('sales-snapshots', `${date}-shift-${shift}.json`);
}

export async function loadSalesSnapshot(date, shift) {
  const file = snapshotPath(date, shift);

  return fs.readFile(file, 'utf8')
    .then((raw) => JSON.parse(raw))
    .catch((error) => error.code === 'ENOENT' ? null : Promise.reject(error));
}

export async function saveSalesSnapshot(date, shift, sales) {
  await writeJsonAtomic(snapshotPath(date, shift), sales);
}
