import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lazatto-all-'));
const dataDir = path.join(root, 'data');
const outletDir = path.join(dataDir, 'outlets', 'TEST');
process.env.LAZATTO_DATA_DIR = dataDir;
const { createApp } = await import('../server.js');
const { AppError } = await import('../src/application/errors.js');
const { calculateClosing, summarizeOverallStatus } = await import('../src/business/closing.js');

const date = '2098-07-20';
const qtyByShift = {
  1: { 'M-DADA': 3, 'M-PB': 2, 'M-SAYAP': 1 },
  2: { 'M-DADA': 4, 'M-PB': 0, 'M-SAYAP': 2 },
  3: { 'M-DADA': 5, 'M-PB': 0, 'M-SAYAP': 3 }
};
const names = { 'M-DADA': 'Dada Utuh', 'M-PB': 'Paha Bawah Box', 'M-SAYAP': 'Sayap Box' };
let failShift = null;
const calls = [];
const apiClient = {
  outletCodes: ['TEST'],
  async login() {},
  async fetchSummary(requestedDate, shift) {
    calls.push(`${requestedDate}:${shift}`);
    if (shift === failShift) throw new AppError('SALES_NOT_FOUND', 'tidak ada');
    const source = qtyByShift[shift] || qtyByShift[1];
    return {
      date: requestedDate, shift, outletCode: 'TEST', fetchedAt: `2098-07-20T0${shift}:00:00.000Z`,
      totalSales: 100 * Number(shift), salesCount: Number(shift),
      menus: Object.entries(source).map(([menuCode, qty]) => ({ menuCode, menuName: names[menuCode], qty }))
    };
  }
};

let server; let base; let cookie;
async function call(url, { body, method = body ? 'POST' : 'GET' } = {}) {
  const response = await fetch(`${base}${url}`, {
    method,
    headers: { cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
}
async function reset() {
  await fs.rm(dataDir, { recursive: true, force: true });
  await fs.mkdir(outletDir, { recursive: true });
  const item = (menuCode, composition) => ({ menuCode, menuName: names[menuCode], status: 'CHICKEN', active: true, composition: { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0, ...composition } });
  await fs.writeFile(path.join(outletDir, 'identifications.json'), JSON.stringify({ version: 1, items: [
    item('M-DADA', { dada: 1 }), item('M-PB', { pahaBawah: 1 }), item('M-SAYAP', { sayap: 1 })
  ] }));
  failShift = null;
  calls.length = 0;
}

before(async () => {
  const app = createApp({ createApiClient: () => ({ ...apiClient }) });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'kasir', password: 'x' }) });
  cookie = login.headers.get('set-cookie').split(';')[0];
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(root, { recursive: true, force: true });
});

// POS gabungan: dada 12, paha bawah 2, sayap 6.
// Produksi 3 kantong utuh = dada 15, paha bawah 6, sayap 6.
const input = (overrides = {}) => ({
  date, shift: 'ALL',
  production: { wholeBags: 3, dismantledBags: { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 }, extraPieces: { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 } },
  opening: { dadaPahaAtas: 2, pahaBawah: 0, sayap: 0 },
  final: { dadaPahaAtas: 3, pahaBawah: 4, sayap: 2 },
  ...overrides
});

test('Semua Shift menjumlahkan penjualan shift 1+2+3 dari tiga sumber POS', async () => {
  await reset();
  const response = await call(`/api/sales-summary?date=${date}&shift=ALL`);
  assert.equal(response.status, 200);
  const sales = response.body.data;
  assert.deepEqual(Object.fromEntries(sales.menus.map((menu) => [menu.menuCode, menu.qty])), { 'M-DADA': 12, 'M-PB': 2, 'M-SAYAP': 6 });
  assert.equal(sales.shift, 'ALL');
  assert.equal(sales.salesCount, 6);
  assert.equal(sales.totalSales, 600);
  assert.equal(sales.fetchedAt, '2098-07-20T01:00:00.000Z', 'memakai waktu ambil terlama');
  assert.deepEqual(sales.shifts.map((item) => [item.shift, item.totalQty]), [['1', 6], ['2', 6], ['3', 8]]);
  assert.deepEqual(calls.sort(), [`${date}:1`, `${date}:2`, `${date}:3`]);
  assert.equal(sales.source, 'API');
});

test('Semua Shift memakai rumus kalkulator lama dan menilai selisih per potongan', async () => {
  await reset();
  const response = await call('/api/closings/calculate', { body: input() });
  assert.equal(response.status, 200);
  const expected = calculateClosing({
    opening: input().opening, production: input().production, final: input().final,
    pos: { dadaPahaAtas: 12, pahaBawah: 2, sayap: 6 }
  });
  assert.deepEqual(response.body.data.calculation, expected);
  const byGroup = Object.fromEntries(response.body.data.calculation.rows.map((row) => [row.group, [row.difference, row.status]]));
  assert.deepEqual(byGroup, { dadaPahaAtas: [2, 'KURANG KETIK'], pahaBawah: [0, 'VALID'], sayap: [-2, 'LEBIH KETIK'] });
  // Total selisih 0 menyembunyikan dua penyimpangan; status keseluruhan tidak boleh VALID.
  assert.equal(response.body.data.calculation.totals.difference, 0);
  assert.equal(response.body.data.overall, 'CAMPURAN');
});

test('Semua Shift tidak menghitung atau menyimpan bila salah satu shift gagal diambil', async () => {
  for (const failing of ['1', '2', '3']) {
    await reset();
    failShift = failing;
    const sales = await call(`/api/sales-summary?date=${date}&shift=ALL`);
    assert.equal(sales.status, 404, `shift ${failing}`);
    assert.match(sales.body.error.message, new RegExp(`^Shift ${failing}:`));
    const calculate = await call('/api/closings/calculate', { body: input() });
    assert.equal(calculate.status, 404);
    assert.equal(calculate.body.data, undefined);
    const save = await call('/api/closings', { body: input() });
    assert.equal(save.status, 404);
    const history = await call('/api/history?limit=10');
    assert.equal(history.body.data.records.length, 0);
  }
});

test('shift tidak dikenal ditolak; "all" huruf kecil diterima', async () => {
  await reset();
  assert.equal((await call(`/api/sales-summary?date=${date}&shift=4`)).status, 400);
  assert.equal((await call(`/api/sales-summary?date=${date}&shift=SEMUA`)).status, 400);
  assert.equal((await call(`/api/history?shift=SEMUA`)).status, 400);
  assert.equal((await call(`/api/sales-summary?date=${date}&shift=all`)).status, 200);
});

test('closing Semua Shift tersimpan sebagai shift ALL, tidak ganda, bisa difilter, dan menjadi stok awal hari berikutnya', async () => {
  await reset();
  const saved = await call('/api/closings', { body: input() });
  assert.equal(saved.status, 201);
  const record = saved.body.data.record;
  assert.equal(record.shift, 'ALL');
  assert.equal(record.pos.dadaPahaAtas, 12);
  assert.equal(Object.keys(record).length, 16, 'bentuk record history tidak berubah');
  assert.equal((await call('/api/closings', { body: input() })).status, 409);

  const filtered = await call('/api/history?shift=ALL');
  assert.equal(filtered.body.data.records.length, 1);
  assert.equal((await call('/api/history?shift=1')).body.data.records.length, 0);

  const nextDay = await call('/api/closings/initial?date=2098-07-21&shift=1');
  assert.equal(nextDay.status, 200);
  assert.deepEqual(nextDay.body.data.carryOver.final, input().final);
  assert.equal(nextDay.body.data.carryOver.fromAllShifts, true);

  // Semua Shift sendiri mengambil stok awal dari stok akhir shift 3 hari sebelumnya.
  await call('/api/closings', { body: input({ date: '2098-07-19', shift: '3' }) }).catch(() => {});
});

test('summarizeOverallStatus: dinilai dari status tiap kelompok', () => {
  const rows = (...statuses) => statuses.map((status) => ({ status }));
  assert.equal(summarizeOverallStatus(rows('VALID', 'VALID', 'VALID')), 'VALID');
  assert.equal(summarizeOverallStatus(rows('VALID', 'KURANG KETIK', 'KURANG KETIK')), 'KURANG KETIK');
  assert.equal(summarizeOverallStatus(rows('LEBIH KETIK', 'VALID', 'VALID')), 'LEBIH KETIK');
  assert.equal(summarizeOverallStatus(rows('LEBIH KETIK', 'KURANG KETIK', 'VALID')), 'CAMPURAN');
  assert.equal(summarizeOverallStatus([]), 'VALID');
});

test('struk thermal Semua Shift: agregasi tiga shift dan status per kelompok dari hasil backend asli', async () => {
  const { buildPosReceiptHtml, buildClosingReceiptHtml } = await import('../public/receipt.js');
  await reset();
  const sales = (await call(`/api/sales-summary?date=${date}&shift=ALL`)).body.data;
  const posReceipt = buildPosReceiptHtml({ outletCode: 'TEST', date, shift: 'ALL', menus: sales.menus, printedAt: 'x' });
  assert.match(posReceipt, /Total menu<\/span><span>3</);
  assert.match(posReceipt, /Total qty<\/span><span>20</, '12 + 2 + 6 dari tiga shift');
  assert.doesNotMatch(posReceipt, /M-DADA|M-PB|M-SAYAP/);

  const calculated = (await call('/api/closings/calculate', { body: input() })).body.data;
  const receipt = buildClosingReceiptHtml({
    outletCode: 'TEST', date, shift: 'ALL', result: calculated.calculation, overall: calculated.overall,
    production: input().production, opening: input().opening, final: input().final, audit: calculated.audit, printedAt: 'x'
  });
  for (const expected of ['>KURANG KETIK<', '>VALID<', '>LEBIH KETIK<', '>KURANG &amp; LEBIH KETIK<', '+2', '-2', 'POS: Dada 12 + Paha Atas 0']) {
    assert.ok(receipt.includes(expected), expected);
  }

  // riwayat: struk dari record tersimpan, identik walau data POS berubah setelahnya
  const saved = (await call('/api/closings', { body: input() })).body.data.record;
  qtyByShift[1]['M-DADA'] = 999;
  const stored = (await call('/api/history?shift=ALL')).body.data.records[0];
  const fromHistory = buildClosingReceiptHtml({
    outletCode: stored.outletCode, date: stored.date, shift: stored.shift, result: stored.result, production: stored.production,
    opening: stored.opening, final: stored.final, audit: stored.audit, saved: true, printedAt: 'x'
  });
  assert.ok(fromHistory.includes('>KURANG &amp; LEBIH KETIK<'));
  assert.ok(!fromHistory.includes('999'));
  assert.equal(stored.id, saved.id);
  qtyByShift[1]['M-DADA'] = 3;
});
