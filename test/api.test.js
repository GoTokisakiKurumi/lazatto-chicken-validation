import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'lazatto-http-api-'));
const dataDir = path.join(tempRoot, 'data');
const OUTLET = 'TEST';
const outletDir = path.join(dataDir, 'outlets', OUTLET);
const previousDataDir = process.env.LAZATTO_DATA_DIR;
process.env.LAZATTO_DATA_DIR = dataDir;
const { createApp } = await import('../server.js');
if (previousDataDir === undefined) delete process.env.LAZATTO_DATA_DIR;
else process.env.LAZATTO_DATA_DIR = previousDataDir;

const date = '2098-06-15';
const opening = { dadaPahaAtas: 10, pahaBawah: 5, sayap: 4 };
const final = { dadaPahaAtas: 2, pahaBawah: 3, sayap: 1 };
const input = {
  date, shift: '1', production: {
    wholeBags: 2,
    dismantledPieces: { dadaPahaAtas: 0, pahaBawah: 1, sayap: 0 },
    extraPieces: { dadaPahaAtas: 1, pahaBawah: 0, sayap: 2 }
  }, opening, final
};
const menus = [{ menuCode: 'TEST-NON-CHICKEN', menuName: 'Menu Uji', qty: 2 }];
let fetchResult;
let fetchCount = 0;
const apiClient = {
  outletCode: 'TEST-OUTLET',
  async fetchSummary(requestedDate, shift) {
    fetchCount++;
    if (fetchResult instanceof Error) throw fetchResult;
    return fetchResult || {
      date: requestedDate, shift, outletCode: 'TEST-OUTLET',
      fetchedAt: '2098-06-15T00:00:00.000Z', totalSales: 100, salesCount: 2, menus
    };
  }
};
const app = createApp({ createApiClient: () => apiClient });
let sessionCookie = '';
let server;
let baseUrl;

async function resetData({ withSnapshot = false, withHistory = false } = {}) {
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.mkdir(path.join(outletDir, 'sales-snapshots'), { recursive: true });
  await fs.mkdir(path.join(outletDir, 'closing-input'), { recursive: true });
  await fs.writeFile(path.join(outletDir, 'identifications.json'), JSON.stringify({ version: 1, items: [{
    menuCode: menus[0].menuCode,
    menuName: menus[0].menuName,
    status: 'NON_CHICKEN',
    composition: { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 },
    active: false
  }] }));
  if (withSnapshot) {
    await fs.writeFile(path.join(outletDir, 'sales-snapshots', `${date}-shift-1.json`), JSON.stringify({
      date, shift: '1', outletCode: 'TEST-OUTLET', fetchedAt: '2098-06-15T00:00:00.000Z', totalSales: 100, salesCount: 2, menus
    }));
  }
  if (withHistory) {
    await fs.mkdir(path.join(outletDir, 'history'), { recursive: true });
    await fs.writeFile(path.join(outletDir, 'history', 'closing-history.json'), JSON.stringify({ version: 1, records: [] }));
  }
  fetchResult = undefined;
  fetchCount = 0;
}

async function request(url, options = {}) {
  const response = await fetch(`${baseUrl}${url}`, {
    ...options,
    headers: { ...(sessionCookie ? { cookie: sessionCookie } : {}), ...(options.headers || {}) }
  });
  return { status: response.status, body: await response.json() };
}

before(async () => {
  await resetData({ withHistory: true });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'kasir', password: 'rahasia', outletCode: OUTLET })
  });
  sessionCookie = login.headers.get('set-cookie').split(';')[0];
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await fs.rm(tempRoot, { recursive: true, force: true });
});

test('GET /api/health mempertahankan respons Tahap 1', async () => {
  const result = await request('/api/health');
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { success: true, message: 'Lazatto Chicken API berjalan' });
});

test('Express menyajikan halaman dan aset frontend dari public', async () => {
  const [page, script, styles] = await Promise.all([
    fetch(`${baseUrl}/`), fetch(`${baseUrl}/app.js`), fetch(`${baseUrl}/styles.css`)
  ]);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Lazatto Chicken/);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('content-type'), /javascript/);
  assert.equal(styles.status, 200);
  assert.match(styles.headers.get('content-type'), /text\/css/);
});

test('GET initial memakai API bila snapshot belum ada dan mengembalikan status data', async () => {
  await resetData({ withHistory: true });
  const result = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.sales.source, 'API');
  assert.equal(result.body.data.availability.closingInput, 'NOT_FOUND');
  assert.deepEqual(result.body.data.pos, { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 });
  assert.equal(fetchCount, 1);
  assert.equal((await fs.stat(path.join(outletDir, 'sales-snapshots', `${date}-shift-1.json`))).isFile(), true);
});

test('GET initial menolak tanggal dan shift tidak valid', async () => {
  for (const url of ['/api/closings/initial?date=2098-02-30&shift=1', `/api/closings/initial?date=${date}&shift=7`]) {
    const result = await request(url);
    assert.equal(result.status, 400);
    assert.equal(result.body.success, false);
    assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  }
});

test('mapping website memakai storage identifikasi yang sama dan membuka kalkulasi setelah semua menu dipetakan', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const snapshotFile = path.join(outletDir, 'sales-snapshots', `${date}-shift-1.json`);
  const menuRows = [
    { menuCode: 'MAP-CHICKEN', menuName: 'Ayam Baru', qty: 3 },
    { menuCode: 'MAP-NONCHICKEN', menuName: 'Kentang Baru', qty: 2 },
    { menuCode: 'MAP-EXCLUDED', menuName: 'Menu Dikecualikan', qty: 1 }
  ];
  await fs.writeFile(snapshotFile, JSON.stringify({ date, shift: '1', menus: [...menus, ...menuRows] }));

  const initial = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.equal(initial.body.data.identification.complete, false);
  assert.deepEqual(initial.body.data.identification.unmapped, menuRows);

  async function map(menuCode, status, composition) {
    return request('/api/menu-identifications', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date, shift: '1', menuCode, status, composition })
    });
  }

  const chicken = await map('MAP-CHICKEN', 'CHICKEN', { dada: 1, pahaAtas: 2, pahaBawah: 0, sayap: 1 });
  assert.equal(chicken.status, 201);
  assert.equal(chicken.body.data.mapping.status, 'CHICKEN');
  assert.deepEqual(chicken.body.data.mapping.composition, { dada: 1, pahaAtas: 2, pahaBawah: 0, sayap: 1 });
  const persisted = JSON.parse(await fs.readFile(path.join(outletDir, 'identifications.json'), 'utf8'));
  assert.equal(persisted.items.find((item) => item.menuCode === 'MAP-CHICKEN').active, true);
  const afterChicken = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.deepEqual(afterChicken.body.data.identification.unmapped.map((menu) => menu.menuCode), ['MAP-NONCHICKEN', 'MAP-EXCLUDED']);

  const blocked = await request('/api/closings/calculate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input)
  });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'UNMAPPED_MENUS');

  const nonChicken = await map('MAP-NONCHICKEN', 'NON_CHICKEN');
  assert.equal(nonChicken.status, 201);
  assert.equal(nonChicken.body.data.mapping.active, false);
  const excluded = await map('MAP-EXCLUDED', 'EXCLUDED');
  assert.equal(excluded.status, 201);
  assert.equal(excluded.body.data.mapping.status, 'EXCLUDED');

  // Membaca ulang dari storage membuktikan mapping bertahan setelah reload halaman.
  const reloaded = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.equal(reloaded.body.data.identification.complete, true);
  assert.deepEqual(reloaded.body.data.pos, { dadaPahaAtas: 9, pahaBawah: 0, sayap: 3 });
  const calculated = await request('/api/closings/calculate', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input)
  });
  assert.equal(calculated.status, 200);
  assert.deepEqual(calculated.body.data.pos, reloaded.body.data.pos);
});

test('endpoint mapping menolak komposisi invalid dan tidak mengganti mapping yang sudah ada', async () => {
  await resetData({ withSnapshot: true });
  const mappingRequest = (menuCode, status, composition) => request('/api/menu-identifications', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ date, shift: '1', menuCode, status, composition })
  });
  const invalid = await mappingRequest('TEST-NON-CHICKEN', 'CHICKEN', { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 });
  assert.equal(invalid.status, 400);
  const existing = await mappingRequest('TEST-NON-CHICKEN', 'EXCLUDED');
  assert.equal(existing.status, 409);
  const db = JSON.parse(await fs.readFile(path.join(outletDir, 'identifications.json'), 'utf8'));
  assert.equal(db.items.find((item) => item.menuCode === 'TEST-NON-CHICKEN').status, 'NON_CHICKEN');
});

test('GET sales-summary melaporkan sumber snapshot/API tanpa membocorkan raw payload', async () => {
  await resetData();
  const result = await request(`/api/sales-summary?date=${date}&shift=1`);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.source, 'API');
  assert.equal(result.body.data.status, 'AVAILABLE');
  assert.equal('raw' in result.body.data, false);
});

test('GET sales-summary mengembalikan error eksplisit saat API gagal', async () => {
  await resetData();
  fetchResult = new Error('API timeout after 20000 ms.');
  const result = await request(`/api/sales-summary?date=${date}&shift=1`);
  assert.equal(result.status, 503);
  assert.equal(result.body.error.code, 'UPSTREAM_TIMEOUT');
  assert.equal('data' in result.body, false);
});

test('GET sales-summary memakai snapshot lama tanpa request API tambahan', async () => {
  await resetData({ withSnapshot: true });
  const result = await request(`/api/sales-summary?date=${date}&shift=1`);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.source, 'SNAPSHOT');
  assert.equal(result.body.data.fetchedAt, '2098-06-15T00:00:00.000Z');
  assert.equal(fetchCount, 0);
});

test('GET sales-summary memetakan kegagalan autentikasi dan 404 upstream secara aman', async () => {
  for (const [message, status, code] of [
    ['API Lazatto HTTP 401: Unauthorized', 502, 'UPSTREAM_AUTH_FAILED'],
    ['API Lazatto HTTP 404: Not Found', 404, 'SALES_NOT_FOUND']
  ]) {
    await resetData();
    fetchResult = new Error(message);
    const result = await request(`/api/sales-summary?date=${date}&shift=1`);
    assert.equal(result.status, status);
    assert.equal(result.body.error.code, code);
    assert.equal('data' in result.body, false);
  }
});

test('POST calculate menghitung, bisa diulang, dan tidak membuat history', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const first = await request('/api/closings/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const second = await request('/api/closings/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  assert.equal(first.status, 200);
  assert.deepEqual(second.body.data.calculation, first.body.data.calculation);
  assert.deepEqual(first.body.data.calculation.rows.map((row) => row.fried), [11, 3, 6]);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(outletDir, 'history', 'closing-history.json'), 'utf8')).records, []);
});

test('POST calculate menolak input kurang dan angka invalid', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const incomplete = await request('/api/closings/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date, shift: '1' }) });
  assert.equal(incomplete.status, 400);
  const invalid = await request('/api/closings/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, production: { ...input.production, wholeBags: -1 } }) });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
});

test('POST calculate dan save menolak bongkaran melebihi jumlah pcs tersedia tanpa menyimpan history', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const tooMany = { ...input, production: { ...input.production, dismantledPieces: { dadaPahaAtas: 11, pahaBawah: 0, sayap: 0 } } };
  for (const url of ['/api/closings/calculate', '/api/closings']) {
    const response = await request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(tooMany) });
    assert.equal(response.status, 400, url);
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    assert.match(response.body.error.message, /bongkaran melebihi jumlah pcs/i);
  }
  const history = await request('/api/history?limit=10');
  assert.equal(history.body.data.records.length, 0);
});

test('POST calculate menolak menu UNMAPPED daripada menghasilkan POS palsu', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  await fs.writeFile(path.join(outletDir, 'sales-snapshots', `${date}-shift-1.json`), JSON.stringify({ date, shift: '1', menus: [{ menuCode: 'UNKNOWN', menuName: 'Baru', qty: 1 }] }));
  const result = await request('/api/closings/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  assert.equal(result.status, 409);
  assert.equal(result.body.error.code, 'UNMAPPED_MENUS');
});

test('POST closings menghitung ulang, mengabaikan hasil frontend, dan menolak double-save', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const body = { ...input, result: { totals: { difference: 999999 } }, pos: { dadaPahaAtas: 999999 } };
  const options = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  const saved = await request('/api/closings', options);
  const duplicate = await request('/api/closings', options);
  assert.equal(saved.status, 201);
  assert.notEqual(saved.body.data.record.result.totals.difference, 999999);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'DUPLICATE_CLOSING');
  const history = JSON.parse(await fs.readFile(path.join(outletDir, 'history', 'closing-history.json'), 'utf8'));
  assert.equal(history.records.length, 1);
});

test('GET history mendukung filter dan mengembalikan array kosong', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const empty = await request('/api/history?limit=10');
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.data.records, []);
  await request('/api/closings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  const filtered = await request(`/api/history?limit=5&date=${date}&shift=1`);
  assert.equal(filtered.body.data.records.length, 1);
  assert.equal(filtered.body.data.records[0].date, date);
});

test('GET history mempertahankan record lama dan label historis apa adanya', async () => {
  await resetData({ withHistory: true });
  const legacy = { date, shift: 2, status: 'OVER_RECORDED', result: { status: 'CLOP' }, note: 'legacy' };
  await fs.writeFile(path.join(outletDir, 'history', 'closing-history.json'), JSON.stringify({ version: 1, records: [legacy] }));
  const result = await request(`/api/history?date=${date}&shift=2`);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.data.records, [legacy]);
});

test('Error handler menghasilkan JSON untuk endpoint dan body JSON yang salah', async () => {
  const notFound = await request('/api/no-such-endpoint');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.body.success, false);
  const malformed = await request('/api/closings/calculate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{invalid' });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'INVALID_JSON');
});

test('request save berdekatan hanya menulis satu closing ke history', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const options = { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) };
  const results = await Promise.all([request('/api/closings', options), request('/api/closings', options)]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 409]);
  const history = JSON.parse(await fs.readFile(path.join(outletDir, 'history', 'closing-history.json'), 'utf8'));
  assert.equal(history.records.length, 1);
});

test('history limit ditolak di luar batas', async () => {
  const result = await request('/api/history?limit=1000');
  assert.equal(result.status, 400);
});

test('DELETE history menghapus tepat satu record berdasarkan ID dan mempertahankan data lain', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const first = { id: '2026-11-18-S1-1794754256438', date, shift: '1', marker: 'delete-me' };
  const second = { id: '2026-11-18-S1-1794754256439', date, shift: '1', marker: 'keep-me' };
  const historyFile = path.join(outletDir, 'history', 'closing-history.json');
  const inputFile = path.join(outletDir, 'closing-input', `${date}.json`);
  const snapshotFile = path.join(outletDir, 'sales-snapshots', `${date}-shift-1.json`);
  const identificationFile = path.join(outletDir, 'identifications.json');
  await fs.writeFile(historyFile, JSON.stringify({ version: 1, records: [first, second] }));
  await fs.writeFile(inputFile, JSON.stringify({ version: 1, date, shifts: { '1': { sisaMatengAwal: opening, sisaMatengAkhir: final } } }));
  const preserveFiles = [inputFile, snapshotFile, identificationFile];
  const before = await Promise.all(preserveFiles.map((file) => fs.readFile(file, 'utf8')));

  const result = await request(`/api/history/${encodeURIComponent(first.id)}`, { method: 'DELETE' });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.data, { id: first.id, date, shift: '1' });
  const history = JSON.parse(await fs.readFile(historyFile, 'utf8'));
  assert.deepEqual(history.records, [second]);
  assert.deepEqual(await Promise.all(preserveFiles.map((file) => fs.readFile(file, 'utf8'))), before);
});

test('DELETE history mengembalikan 404 untuk ID yang tidak ditemukan dan 400 untuk ID invalid', async () => {
  await resetData({ withHistory: true });
  const missing = await request('/api/history/2026-11-18-S1-0000000000000', { method: 'DELETE' });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'HISTORY_NOT_FOUND');
  const invalid = await request('/api/history/bad%20id', { method: 'DELETE' });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error.code, 'VALIDATION_ERROR');
});

test('DELETE history menolak ID duplikat tanpa menghapus salah satu record', async () => {
  await resetData({ withHistory: true });
  const duplicateId = 'legacy-duplicate-123';
  const rows = [{ id: duplicateId, date, shift: '1' }, { id: duplicateId, date, shift: '2' }];
  const file = path.join(outletDir, 'history', 'closing-history.json');
  await fs.writeFile(file, JSON.stringify({ version: 1, records: rows }));
  const result = await request(`/api/history/${duplicateId}`, { method: 'DELETE' });
  assert.equal(result.status, 409);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')).records, rows);
});

test('DELETE history tidak sukses jika file history gagal dibaca', async () => {
  await resetData();
  const file = path.join(outletDir, 'history', 'closing-history.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  const invalidJson = '{broken history';
  await fs.writeFile(file, invalidJson);
  const result = await request('/api/history/record-1', { method: 'DELETE' });
  assert.equal(result.status, 500);
  assert.equal(result.body.success, false);
  assert.equal(await fs.readFile(file, 'utf8'), invalidJson);
});

test('DELETE history berdekatan dengan save tidak kehilangan record lain', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const remove = { id: 'record-to-remove', date, shift: '1' };
  const keep = { id: 'record-to-keep', date, shift: '2' };
  const file = path.join(outletDir, 'history', 'closing-history.json');
  await fs.writeFile(file, JSON.stringify({ version: 1, records: [remove, keep] }));
  const saveInput = { ...input, production: { ...input.production, wholeBags: 3 } };
  const [deleted, saved] = await Promise.all([
    request(`/api/history/${remove.id}`, { method: 'DELETE' }),
    request('/api/closings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(saveInput) })
  ]);
  assert.equal(deleted.status, 200);
  assert.equal(saved.status, 201);
  const records = JSON.parse(await fs.readFile(file, 'utf8')).records;
  assert.deepEqual(records.map((record) => record.id), [keep.id, saved.body.data.record.id]);
});

// ---- Perbaikan Phase 1: koreksi mapping, stok, carry-over, peringatan, token ----
const jsonHeaders = { 'content-type': 'application/json' };
const send = (url, method, body) => request(url, { method, headers: jsonHeaders, body: JSON.stringify(body) });

test('GET menu-identifications menampilkan daftar dan hitungan per status', async () => {
  await resetData();
  const result = await request('/api/menu-identifications');
  assert.equal(result.status, 200);
  assert.equal(result.body.data.total, 1);
  assert.deepEqual(result.body.data.counts, { CHICKEN: 0, NON_CHICKEN: 1, EXCLUDED: 0 });
  assert.equal(result.body.data.items[0].menuCode, 'TEST-NON-CHICKEN');
});

test('PUT menu-identifications mengoreksi mapping dan perhitungan berikutnya memakainya', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const before = await send('/api/closings/calculate', 'POST', input);
  assert.deepEqual(before.body.data.pos, { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 });

  const updated = await send('/api/menu-identifications/TEST-NON-CHICKEN', 'PUT',
    { status: 'CHICKEN', composition: { dada: 1, pahaAtas: 0, pahaBawah: 1, sayap: 0 } });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.data.mapping.status, 'CHICKEN');
  assert.equal(updated.body.data.mapping.active, true);
  assert.equal(updated.body.data.previous.status, 'NON_CHICKEN');

  const after = await send('/api/closings/calculate', 'POST', input);
  assert.deepEqual(after.body.data.pos, { dadaPahaAtas: 2, pahaBawah: 2, sayap: 0 });
  const stored = JSON.parse(await fs.readFile(path.join(outletDir, 'identifications.json'), 'utf8'));
  assert.equal(stored.items.length, 1);
});

test('koreksi mapping tidak mengubah record history yang sudah tersimpan', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  const saved = await send('/api/closings', 'POST', input);
  assert.equal(saved.status, 201);
  const historyFile = path.join(outletDir, 'history', 'closing-history.json');
  const before = await fs.readFile(historyFile, 'utf8');
  await send('/api/menu-identifications/TEST-NON-CHICKEN', 'PUT', { status: 'EXCLUDED', note: 'dikoreksi' });
  assert.equal(await fs.readFile(historyFile, 'utf8'), before);
  const stored = JSON.parse(await fs.readFile(path.join(outletDir, 'identifications.json'), 'utf8'));
  assert.equal(stored.items[0].status, 'EXCLUDED');
});

test('PUT menu-identifications menolak menu tak dikenal dan komposisi tidak valid', async () => {
  await resetData();
  const missing = await send('/api/menu-identifications/NO-SUCH', 'PUT', { status: 'NON_CHICKEN' });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'MENU_NOT_MAPPED');
  for (const body of [
    { status: 'LAIN' },
    { status: 'CHICKEN' },
    { status: 'CHICKEN', composition: { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 } },
    { status: 'CHICKEN', composition: { dada: 1.5, pahaAtas: 0, pahaBawah: 0, sayap: 0 } },
    { status: 'CHICKEN', composition: { dada: 1, pahaAtas: 0, pahaBawah: 0, sayap: 0, kepala: 1 } },
    { status: 'EXCLUDED', note: 'x'.repeat(201) }
  ]) {
    const result = await send('/api/menu-identifications/TEST-NON-CHICKEN', 'PUT', body);
    assert.equal(result.status, 400, JSON.stringify(body));
    assert.equal(result.body.error.code, 'VALIDATION_ERROR');
  }
  const stored = JSON.parse(await fs.readFile(path.join(outletDir, 'identifications.json'), 'utf8'));
  assert.equal(stored.items[0].status, 'NON_CHICKEN');
});

test('menyimpan closing dari web menyimpan stok dan menjadi carry-over shift berikutnya', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  assert.equal((await send('/api/closings', 'POST', input)).status, 201);

  const stored = JSON.parse(await fs.readFile(path.join(outletDir, 'closing-input', `${date}.json`), 'utf8'));
  assert.deepEqual(stored.shifts['1'].sisaMatengAwal, opening);
  assert.deepEqual(stored.shifts['1'].sisaMatengAkhir, final);
  const sameShift = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.deepEqual(sameShift.body.data.closingInput.final, final);

  const next = await request(`/api/closings/initial?date=${date}&shift=2`);
  assert.equal(next.status, 200);
  assert.deepEqual(next.body.data.carryOver, { date, shift: '1', final, source: 'INPUT' });
  assert.equal(next.body.data.closingInput, null);

  await fs.rm(path.join(outletDir, 'closing-input'), { recursive: true, force: true });
  const fromHistory = await request(`/api/closings/initial?date=${date}&shift=2`);
  assert.equal(fromHistory.body.data.carryOver.source, 'HISTORY');
  assert.deepEqual(fromHistory.body.data.carryOver.final, final);
});

test('shift 1 mengambil carry-over dari shift 3 hari sebelumnya', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  await fs.mkdir(path.join(outletDir, 'closing-input'), { recursive: true });
  await fs.writeFile(path.join(outletDir, 'closing-input', '2098-06-14.json'), JSON.stringify({
    version: 1, date: '2098-06-14', shifts: { 3: { sisaMatengAwal: opening, sisaMatengAkhir: final } }
  }));
  const result = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.deepEqual(result.body.data.carryOver, { date: '2098-06-14', shift: '3', final, source: 'INPUT' });
});

test('calculate memberi peringatan untuk stok awal berbeda dan stok akhir melebihi tersedia', async () => {
  await resetData({ withSnapshot: true, withHistory: true });
  await send('/api/closings', 'POST', { ...input, shift: '1', date });
  await fs.writeFile(path.join(outletDir, 'sales-snapshots', `${date}-shift-2.json`), JSON.stringify({ date, shift: '2', fetchedAt: '2098-06-15T00:00:00.000Z', menus }));
  const mismatch = await send('/api/closings/calculate', 'POST', { ...input, shift: '2', opening: { ...final, sayap: final.sayap + 1 } });
  assert.deepEqual(mismatch.body.data.warnings.map((warning) => warning.code), ['STOK_AWAL_BEDA_DARI_SHIFT_SEBELUMNYA']);

  const tooHigh = await send('/api/closings/calculate', 'POST', { ...input, final: { ...final, dadaPahaAtas: 500 } });
  assert.ok(tooHigh.body.data.warnings.some((warning) => warning.code === 'STOK_AKHIR_MELEBIHI_TERSEDIA'));
  assert.equal(tooHigh.status, 200);

  const clean = await send('/api/closings/calculate', 'POST', input);
  assert.deepEqual(clean.body.data.warnings, []);
});

test('snapshot yang sudah lama diberi peringatan pada data awal', async () => {
  await resetData();
  await fs.writeFile(path.join(outletDir, 'sales-snapshots', `${date}-shift-1.json`),
    JSON.stringify({ date, shift: '1', fetchedAt: '2000-01-01T00:00:00.000Z', menus }));
  const result = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.deepEqual(result.body.data.warnings.map((warning) => warning.code), ['SNAPSHOT_LAMA']);
  const fresh = await request(`/api/closings/initial?date=${date}&shift=1&refresh=true`);
  assert.deepEqual(fresh.body.data.warnings, []);
});

test('shift tanpa penjualan hanya diterima bila POS menyatakan 0 transaksi', async () => {
  await resetData();
  fetchResult = { date, shift: '1', outletCode: 'TEST-OUTLET', fetchedAt: '2098-06-15T00:00:00.000Z', totalSales: 0, salesCount: 0, menus: [] };
  const empty = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body.data.pos, { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 });

  await resetData();
  fetchResult = { ...fetchResult, salesCount: undefined, menus: [] };
  const unknown = await request(`/api/closings/initial?date=${date}&shift=1`);
  assert.equal(unknown.status, 502);
  assert.equal(unknown.body.error.code, 'INVALID_SALES_DATA');
  await assert.rejects(fs.stat(path.join(outletDir, 'sales-snapshots', `${date}-shift-1.json`)));
});

test('error bertipe dari klien POS dipetakan lewat kode, bukan teks pesan', async () => {
  const { AppError } = await import('../src/application/errors.js');
  for (const [code, status] of [['UPSTREAM_TIMEOUT', 503], ['UPSTREAM_AUTH_FAILED', 502], ['SALES_NOT_FOUND', 404], ['API_NOT_CONFIGURED', 503], ['UPSTREAM_UNAVAILABLE', 503]]) {
    await resetData();
    fetchResult = new AppError(code, 'pesan bebas tanpa kata kunci');
    const result = await request(`/api/sales-summary?date=${date}&shift=1`);
    assert.equal(result.status, status, code);
    assert.equal(result.body.error.code, code);
  }
});

function authApp(overrides = {}, loginOutlets = []) {
  const logins = [];
  const created = createApp({
    createApiClient: (credentials) => ({
      ...apiClient,
      outletCode: credentials.outletCode,
      outletCodes: loginOutlets,
      async login() {
        logins.push(credentials);
        if (credentials.password !== 'benar') {
          const { AppError } = await import('../src/application/errors.js');
          throw new AppError('UPSTREAM_AUTH_FAILED', 'ditolak');
        }
      }
    }),
    ...overrides
  });
  return { created, logins };
}

async function withServer(application, task) {
  const srv = application.listen(0, '127.0.0.1');
  await new Promise((resolve) => srv.once('listening', resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (url, { cookie, body, method = body ? 'POST' : 'GET' } = {}) => {
    const response = await fetch(`${base}${url}`, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json(), setCookie: response.headers.get('set-cookie') };
  };
  try { return await task(call); }
  finally { await new Promise((resolve) => srv.close(resolve)); }
}

test('login: data wajib sesi, health tetap terbuka, kredensial divalidasi ke POS', async () => {
  const { created, logins } = authApp();
  await withServer(created, async (call) => {
    assert.equal((await call('/api/health')).status, 200);
    const denied = await call('/api/menu-identifications');
    assert.equal(denied.status, 401);
    assert.equal(denied.body.error.code, 'UNAUTHORIZED');

    const bad = await call('/api/auth/login', { body: { username: 'a', password: 'salah', outletCode: 'out-1' } });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error.code, 'INVALID_CREDENTIALS');
    assert.equal(bad.setCookie, null);

    const missing = await call('/api/auth/login', { body: { username: 'a' } });
    assert.equal(missing.status, 400);
    const badOutlet = await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode: '../x' } });
    assert.equal(badOutlet.status, 400);

    const ok = await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode: ' out-1 ' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data, { authenticated: true, username: 'a', outletCode: 'OUT-1' });
    assert.match(ok.setCookie, /HttpOnly/);
    assert.match(ok.setCookie, /SameSite=Strict/);
    assert.doesNotMatch(JSON.stringify(ok.body), /benar/);
    assert.equal(logins.at(-1).outletCode, 'OUT-1');
    const cookie = ok.setCookie.split(';')[0];

    assert.equal((await call('/api/auth/session', { cookie })).body.data.outletCode, 'OUT-1');
    assert.equal((await call('/api/menu-identifications', { cookie })).status, 200);
    assert.equal((await call('/api/auth/session')).body.data.authenticated, false);
  });
});

test('logout mencabut sesi di server dan menghapus cookie', async () => {
  const { created } = authApp();
  await withServer(created, async (call) => {
    const ok = await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode: 'OUT-LOGOUT' } });
    const cookie = ok.setCookie.split(';')[0];
    const out = await call('/api/auth/logout', { cookie, body: {} });
    assert.equal(out.status, 200);
    assert.match(out.setCookie, /Max-Age=0/);
    assert.equal((await call('/api/menu-identifications', { cookie })).status, 401);
    assert.equal((await call('/api/auth/session', { cookie })).body.data.authenticated, false);
  });
});

test('login dibatasi setelah terlalu banyak percobaan gagal', async () => {
  const { createLoginLimiter } = await import('../src/http/auth.js');
  const { created } = authApp({ limiter: createLoginLimiter({ maxFailures: 3 }) });
  await withServer(created, async (call) => {
    for (let i = 0; i < 3; i++) {
      assert.equal((await call('/api/auth/login', { body: { username: 'x', password: 'salah', outletCode: 'OUT-1' } })).status, 401);
    }
    const blocked = await call('/api/auth/login', { body: { username: 'x', password: 'benar', outletCode: 'OUT-1' } });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');
  });
});

test('sesi kedaluwarsa ditolak', async () => {
  const { createSessionStore } = await import('../src/http/sessions.js');
  let clock = 1_000;
  const sessions = createSessionStore({ idleMs: 100, maxMs: 10_000, now: () => clock });
  const { created } = authApp({ sessions });
  await withServer(created, async (call) => {
    const ok = await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode: 'OUT-1' } });
    const cookie = ok.setCookie.split(';')[0];
    assert.equal((await call('/api/menu-identifications', { cookie })).status, 200);
    clock += 500;
    assert.equal((await call('/api/menu-identifications', { cookie })).status, 401);
  });
  sessions.close();
});

test('data riwayat, mapping, snapshot, dan stok terpisah per outlet', async () => {
  const { created } = authApp();
  await withServer(created, async (call) => {
    const loginAs = async (outletCode) => (await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode } })).setCookie.split(';')[0];
    const cookieA = await loginAs('OUT-A');
    const cookieB = await loginAs('OUT-B');
    await resetDataKeepOutlets();
    // Outlet A: petakan menu lalu simpan closing.
    const map = await call('/api/menu-identifications', { cookie: cookieA, body: { date, shift: '1', menuCode: menus[0].menuCode, status: 'NON_CHICKEN', composition: { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 } } });
    assert.equal(map.status, 201);
    const saved = await call('/api/closings', { cookie: cookieA, body: input });
    assert.equal(saved.status, 201);

    const historyA = await call('/api/history?limit=10', { cookie: cookieA });
    const historyB = await call('/api/history?limit=10', { cookie: cookieB });
    assert.equal(historyA.body.data.records.length, 1);
    assert.equal(historyB.body.data.records.length, 0);

    const menusB = await call('/api/menu-identifications', { cookie: cookieB });
    assert.equal(menusB.body.data.total, 0);
    assert.equal((await call('/api/menu-identifications', { cookie: cookieA })).body.data.total, 1);

    // Outlet B tidak melihat stok/snapshot A (tidak ada carry-over, snapshot terpisah).
    const initialB = await call(`/api/closings/initial?date=${date}&shift=1`, { cookie: cookieB });
    assert.equal(initialB.body.data.sales.source, 'API');
    assert.equal(initialB.body.data.availability.closingInput, 'NOT_FOUND');

    // Penghapusan di outlet B tidak menyentuh riwayat A.
    const id = historyA.body.data.records[0].id;
    assert.equal((await call(`/api/history/${encodeURIComponent(id)}`, { cookie: cookieB, method: 'DELETE' })).status, 404);
    assert.equal((await call('/api/history?limit=10', { cookie: cookieA })).body.data.records.length, 1);

    for (const code of ['OUT-A', 'OUT-B']) {
      assert.equal((await fs.stat(path.join(dataDir, 'outlets', code))).isDirectory(), true);
    }
    assert.equal(await fs.stat(path.join(dataDir, 'history')).catch(() => null), null);
  });
});

async function resetDataKeepOutlets() {
  for (const code of ['OUT-A', 'OUT-B']) {
    await fs.rm(path.join(dataDir, 'outlets', code), { recursive: true, force: true });
  }
  fetchResult = undefined;
  fetchCount = 0;
}

test('outlet diambil otomatis dari respons login; pilihan/manual hanya bila perlu', async () => {
  await withServer(authApp({}, ['OT-AUTO']).created, async (call) => {
    const ok = await call('/api/auth/login', { body: { username: 'a', password: 'benar' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.outletCode, 'OT-AUTO');
    const wrong = await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode: 'OT-LAIN' } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.error.code, 'OUTLET_NOT_ALLOWED');
  });
  await withServer(authApp({}, ['OT-1', 'OT-2']).created, async (call) => {
    const need = await call('/api/auth/login', { body: { username: 'a', password: 'benar' } });
    assert.equal(need.status, 409);
    assert.equal(need.body.error.code, 'OUTLET_CHOICE_REQUIRED');
    assert.deepEqual(need.body.error.details, [{ outletCode: 'OT-1' }, { outletCode: 'OT-2' }]);
    assert.equal(need.setCookie, null);
    const picked = await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode: 'ot-2' } });
    assert.equal(picked.body.data.outletCode, 'OT-2');
  });
  await withServer(authApp({}, []).created, async (call) => {
    const none = await call('/api/auth/login', { body: { username: 'a', password: 'benar' } });
    assert.equal(none.status, 422);
    assert.equal(none.body.error.code, 'OUTLET_NOT_FOUND');
    const manual = await call('/api/auth/login', { body: { username: 'a', password: 'benar', outletCode: 'OT-MANUAL' } });
    assert.equal(manual.body.data.outletCode, 'OT-MANUAL');
  });
});
