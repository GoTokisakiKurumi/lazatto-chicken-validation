import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { currentOutlet } from './outletContext.js';

const STORAGE_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(STORAGE_DIR, '../..');
const configuredDataDir = process.env.LAZATTO_DATA_DIR;
export const DATA_DIR = configuredDataDir
  ? path.resolve(ROOT, configuredDataDir)
  : path.join(ROOT, 'data');
// Seluruh data operasional dipisah per outlet: data/outlets/<KODE>/...
export const outletDir = (outletCode = currentOutlet()) => path.join(DATA_DIR, 'outlets', outletCode);
export async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return structuredClone(fallback);
    throw new Error(`Gagal membaca ${path.relative(ROOT, file)}: ${error.message}`);
  }
}
export async function writeJsonAtomic(file, value) {
  return withFileLock(file, () => writeJsonAtomicUnlocked(file, value));
}

const fileQueues = new Map();
const LOCK_TIMEOUT_MS = 10_000;
const LOCK_STALE_MS = 30_000;
const LOCK_RETRY_MS = 25;

// Kunci lintas proses (mis. dua instance server): direktori `<file>.lock` bersifat atomik.
async function withProcessLock(file, task) {
  const lockDir = `${file}.lock`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  const startedAt = Date.now();
  while (true) {
    try {
      await fs.mkdir(lockDir);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const { mtimeMs } = await fs.stat(lockDir);
        if (Date.now() - mtimeMs > LOCK_STALE_MS) {
          await fs.rm(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch (statError) {
        if (statError.code === 'ENOENT') continue;
        throw statError;
      }
      if (Date.now() - startedAt > LOCK_TIMEOUT_MS) {
        throw new Error(`Gagal mengunci ${path.relative(ROOT, file)}: proses lain masih menulis.`);
      }
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_MS));
    }
  }
  try { return await task(); }
  finally { await fs.rm(lockDir, { recursive: true, force: true }); }
}

async function withFileLock(file, task) {
  const key = path.resolve(file);
  const previous = fileQueues.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => { release = resolve; });
  fileQueues.set(key, current);
  await previous;
  try { return await withProcessLock(file, task); }
  finally {
    release();
    if (fileQueues.get(key) === current) fileQueues.delete(key);
  }
}

async function writeJsonAtomicUnlocked(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(temp, file);
}

export async function updateJson(file, fallback, updater) {
  return withFileLock(file, async () => {
    const current = await readJson(file, fallback);
    const updated = await updater(current);
    if (updated.write !== false) await writeJsonAtomicUnlocked(file, updated.value);
    return updated.result;
  });
}
export const dataPath = (...parts) => path.join(outletDir(), ...parts);
