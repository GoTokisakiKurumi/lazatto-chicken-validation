import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { buildMappingBody, describeComposition, filterMenus } from '../public/menuManager.js';
import { apiRequest, listMenuIdentifications, updateMenuIdentification } from '../public/api.js';

const items = [
  { menuCode: 'MN-1', menuName: 'Ayam Geprek', status: 'CHICKEN', composition: { dada: 1, pahaAtas: 0, pahaBawah: 0, sayap: 0 } },
  { menuCode: 'MN-2', menuName: 'Kentang Goreng', status: 'NON_CHICKEN', composition: { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 } },
  { menuCode: 'MN-3', menuName: 'Chicken Extra', status: 'EXCLUDED', note: 'dihitung terpisah', composition: { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 } }
];

test('filterMenus mencari nama atau kode dan menyaring status', () => {
  assert.deepEqual(filterMenus(items, { query: 'geprek' }).map((i) => i.menuCode), ['MN-1']);
  assert.deepEqual(filterMenus(items, { query: 'mn-2' }).map((i) => i.menuCode), ['MN-2']);
  assert.deepEqual(filterMenus(items, { status: 'EXCLUDED' }).map((i) => i.menuCode), ['MN-3']);
  assert.equal(filterMenus(items, { query: 'tidak ada' }).length, 0);
  assert.equal(filterMenus(items).length, 3);
});

test('describeComposition merangkum potongan, catatan, atau menu non-ayam', () => {
  assert.equal(describeComposition(items[0]), 'Dada 1');
  assert.equal(describeComposition({ status: 'CHICKEN', composition: { dada: 1, pahaAtas: 2, pahaBawah: 0, sayap: 1 } }), 'Dada 1 · Paha atas 2 · Sayap 1');
  assert.equal(describeComposition(items[1]), 'Tidak memakai ayam pada closing');
  assert.equal(describeComposition(items[2]), 'Catatan: dihitung terpisah');
});

test('buildMappingBody memvalidasi sebelum dikirim ke server', () => {
  const zero = { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 };
  assert.deepEqual(buildMappingBody({ status: 'NON_CHICKEN', composition: zero }), { status: 'NON_CHICKEN' });
  assert.deepEqual(buildMappingBody({ status: 'CHICKEN', composition: { ...zero, sayap: 2 } }), { status: 'CHICKEN', composition: { ...zero, sayap: 2 } });
  assert.deepEqual(buildMappingBody({ status: 'EXCLUDED', composition: zero, note: ' catatan ' }), { status: 'EXCLUDED', note: 'catatan' });
  assert.throws(() => buildMappingBody({ status: '', composition: zero }), /Pilih status/);
  assert.throws(() => buildMappingBody({ status: 'CHICKEN', composition: zero }), /minimal memiliki satu potongan/);
  assert.throws(() => buildMappingBody({ status: 'CHICKEN', composition: { ...zero, dada: 1.5 } }), /bilangan bulat/);
  assert.throws(() => buildMappingBody({ status: 'CHICKEN', composition: { ...zero, dada: -1 } }), /bilangan bulat/);
});

test('klien API memakai PUT dengan kode menu ter-encode untuk koreksi mapping', async () => {
  const calls = [];
  const fetchImpl = async (path, options) => { calls.push({ path, options }); return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) }; };
  await updateMenuIdentification('MN/1 A', { status: 'NON_CHICKEN' }, { fetchImpl });
  await listMenuIdentifications({ fetchImpl });
  assert.equal(calls[0].path, '/api/menu-identifications/MN%2F1%20A');
  assert.equal(calls[0].options.method, 'PUT');
  assert.deepEqual(JSON.parse(calls[0].options.body), { status: 'NON_CHICKEN' });
  assert.equal(calls[1].path, '/api/menu-identifications');
  assert.equal(calls[1].options.method, 'GET');
});

test('klien API memberi tahu UI saat sesi habis (401) tanpa meminta token', async () => {
  const { setUnauthorizedHandler } = await import('../public/api.js');
  let notified = 0;
  setUnauthorizedHandler(() => { notified++; });
  const sent = [];
  const fetchImpl = async (_path, options) => {
    sent.push(options);
    return { ok: false, status: 401, json: async () => ({ success: false, error: { code: 'UNAUTHORIZED', message: 'x' } }) };
  };
  try {
    await assert.rejects(() => apiRequest('/api/x', { fetchImpl }), (error) => error.code === 'UNAUTHORIZED');
    assert.equal(notified, 1);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].headers.Authorization, undefined);
    assert.equal(sent[0].credentials, 'same-origin');
  } finally {
    setUnauthorizedHandler(null);
  }
});

test('halaman memiliki navigasi Menu dan area peringatan', async () => {
  const html = await fs.readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const id of ['view-menus', 'menu-list', 'menu-search', 'menu-filter', 'initial-warnings', 'result-warnings']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  assert.match(html, /data-view="menus"/);
});
