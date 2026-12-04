import { AsyncLocalStorage } from 'node:async_hooks';

const storage = new AsyncLocalStorage();

// Kode outlet dipakai sebagai nama folder, jadi dibatasi ketat (cegah path traversal).
const OUTLET_PATTERN = /^[A-Z0-9][A-Z0-9_-]{1,39}$/;

export function normalizeOutletCode(value) {
  const code = String(value ?? '').trim().toUpperCase();
  if (!OUTLET_PATTERN.test(code)) {
    throw new Error('Kode outlet tidak valid. Gunakan 2–40 karakter: huruf, angka, "-" atau "_" (contoh: OT-CCK30247).');
  }
  return code;
}

export function runWithOutlet(outletCode, task) {
  return storage.run({ outletCode: normalizeOutletCode(outletCode) }, task);
}

export function currentOutlet() {
  const store = storage.getStore();
  if (!store) throw new Error('Kode outlet belum dipilih. Silakan login terlebih dahulu.');
  return store.outletCode;
}

export function hasOutlet() {
  return Boolean(storage.getStore());
}
