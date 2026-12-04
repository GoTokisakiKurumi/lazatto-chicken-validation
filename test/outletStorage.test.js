import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { currentOutlet, normalizeOutletCode, runWithOutlet } from '../src/storage/outletContext.js';
import { migrateLegacyData } from '../src/storage/migrateLegacy.js';

test('kode outlet dinormalisasi dan path berbahaya ditolak', () => {
  assert.equal(normalizeOutletCode('  ot-cck30247 '), 'OT-CCK30247');
  for (const bad of ['', 'A', '../etc', 'a/b', 'a b', '.hidden', 'x'.repeat(41), null]) {
    assert.throws(() => normalizeOutletCode(bad), /Kode outlet tidak valid/, String(bad));
  }
});

test('konteks outlet terpisah antar permintaan bersamaan dan wajib ada', async () => {
  assert.throws(() => currentOutlet(), /Kode outlet belum dipilih/);
  const seen = await Promise.all(['AA-1', 'BB-2'].map((code) =>
    runWithOutlet(code, async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return currentOutlet();
    })));
  assert.deepEqual(seen, ['AA-1', 'BB-2']);
});

test('migrasi data lama: backup dibuat, data pindah ke folder outlet, aman dijalankan ulang', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lazatto-migrate-'));
  try {
    await fs.mkdir(path.join(dir, 'history'), { recursive: true });
    await fs.writeFile(path.join(dir, 'history', 'closing-history.json'), '{"version":1,"records":[{"id":"x"}]}');
    await fs.writeFile(path.join(dir, 'identifications.json'), '{"version":1,"items":[]}');

    const result = await migrateLegacyData({ legacyOutlet: 'ot-lama', dataDir: dir });
    assert.equal(result.migrated, true);
    assert.equal(result.outlet, 'OT-LAMA');
    const moved = await fs.readFile(path.join(dir, 'outlets', 'OT-LAMA', 'history', 'closing-history.json'), 'utf8');
    assert.match(moved, /"id":"x"/);
    const backed = await fs.readFile(path.join(result.backup, 'history', 'closing-history.json'), 'utf8');
    assert.equal(backed, moved);
    assert.equal(await fs.stat(path.join(dir, 'history')).catch(() => null), null);

    assert.equal((await migrateLegacyData({ legacyOutlet: 'OT-LAMA', dataDir: dir })).migrated, false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('migrasi dibatalkan bila tujuan sudah berisi data (tidak menimpa)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lazatto-migrate-'));
  try {
    await fs.writeFile(path.join(dir, 'identifications.json'), '{"legacy":true}');
    await fs.mkdir(path.join(dir, 'outlets', 'OT-LAMA'), { recursive: true });
    await fs.writeFile(path.join(dir, 'outlets', 'OT-LAMA', 'identifications.json'), '{"new":true}');
    await assert.rejects(() => migrateLegacyData({ legacyOutlet: 'OT-LAMA', dataDir: dir }), /dibatalkan/);
    assert.equal(await fs.readFile(path.join(dir, 'outlets', 'OT-LAMA', 'identifications.json'), 'utf8'), '{"new":true}');
    assert.equal(await fs.readFile(path.join(dir, 'identifications.json'), 'utf8'), '{"legacy":true}');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
