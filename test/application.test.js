import test from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/application/errors.js';
import { buildClosingRecord } from '../src/application/closingRecord.js';
import { normalizeSales } from '../src/application/salesSnapshot.js';
import { previousShift } from '../src/application/shiftSequence.js';
import { collectClosingWarnings, snapshotAgeWarning } from '../src/application/warnings.js';
import { calculateClosing, calculateFriedProduction } from '../src/business/closing.js';

const groups = (a, b, c) => ({ dadaPahaAtas: a, pahaBawah: b, sayap: c });

test('pesan error produksi menyebut nama field sebenarnya, bukan template literal mentah', () => {
  assert.throws(() => calculateFriedProduction({ wholeBags: -1 }), (error) => error.message === 'wholeBags harus bilangan bulat >= 0.');
  assert.throws(() => calculateFriedProduction({ wholeBags: 1, extraPieces: { dadaPahaAtas: 1.5, pahaBawah: 0, sayap: 0 } }),
    (error) => error.message === 'extraPieces.dadaPahaAtas harus bilangan bulat >= 0.' && !error.message.includes('${'));
  assert.throws(() => calculateFriedProduction({ wholeBags: 1, dismantledPieces: groups(6, 0, 0) }), /Bongkaran Dada\/Paha Atas tidak boleh melebihi 5 pcs/);
});


test('bongkaran dikurangi per pcs dari komposisi kantong, bukan per kantong', () => {
  const result = calculateFriedProduction({
    wholeBags: 1,
    dismantledPieces: groups(2, 1, 1),
    extraPieces: groups(1, 0, 2)
  });
  assert.deepEqual(result.fried, { dadaPahaAtas: 4, pahaBawah: 1, sayap: 3 });
  assert.deepEqual(result.dismantledPieces, groups(2, 1, 1));
});

test('normalizeSales membuang raw, menjaga bentuk, dan menolak data tidak valid', () => {
  const normalized = normalizeSales({
    outletCode: 'X', fetchedAt: '2098-01-01T00:00:00.000Z', totalSales: 10, salesCount: 1, raw: { besar: true },
    menus: [{ menuCode: 'A', menuName: 'Menu', qty: 2, ekstra: 'dibuang' }]
  }, '2098-01-01', 1);
  assert.deepEqual(Object.keys(normalized), ['date', 'shift', 'outletCode', 'fetchedAt', 'totalSales', 'salesCount', 'menus']);
  assert.equal(normalized.shift, '1');
  assert.deepEqual(normalized.menus, [{ menuCode: 'A', menuName: 'Menu', qty: 2 }]);
  for (const bad of [null, {}, { menus: 'x' }, { menus: [{ menuCode: '', qty: 1 }] }, { menus: [{ menuCode: 'A', qty: -1 }] }, { menus: [{ menuCode: 'A', qty: '1' }] }]) {
    assert.throws(() => normalizeSales(bad, '2098-01-01', '1'), (error) => error instanceof AppError && error.code === 'INVALID_SALES_DATA');
  }
});

test('shift kosong hanya diterima bila salesCount eksplisit 0', () => {
  assert.deepEqual(normalizeSales({ menus: [], salesCount: 0 }, '2098-01-01', '1').menus, []);
  assert.throws(() => normalizeSales({ menus: [] }, '2098-01-01', '1'), AppError);
  assert.throws(() => normalizeSales({ menus: [], salesCount: 3 }, '2098-01-01', '1'), AppError);
});

test('buildClosingRecord menghasilkan 16 kunci berurutan tetap untuk seluruh closing yang disimpan', () => {
  const calculation = calculateClosing({
    opening: groups(10, 5, 4), final: groups(2, 3, 1), pos: groups(0, 0, 0),
    production: { wholeBags: 2, dismantledPieces: groups(0, 0, 0), extraPieces: groups(0, 0, 0) }
  });
  const now = new Date('2098-01-01T03:00:00.000Z');
  const record = buildClosingRecord({
    date: '2098-01-01', shift: 1, outletCode: 'X', fetchedAt: null, inputSource: 'WEB',
    production: calculation.production, opening: groups(10, 5, 4), final: groups(2, 3, 1),
    pos: groups(0, 0, 0), audit: [], result: calculation, now
  });
  assert.deepEqual(Object.keys(record), ['id', 'date', 'shift', 'outletCode', 'fetchedAt', 'inputSource', 'friedPacks',
    'production', 'opening', 'fried', 'final', 'pos', 'audit', 'result', 'savedAt', 'provisional']);
  assert.equal(record.shift, '1');
  assert.equal(record.friedPacks, 2);
  assert.equal(record.provisional, false);
  assert.equal(record.savedAt, now.toISOString());
  assert.match(record.id, /^2098-01-01-S1-\d+-[0-9a-f]{6}$/);
});

test('previousShift menyambung antar hari dan menolak masukan tidak valid', () => {
  assert.deepEqual(previousShift('2098-03-01', '1'), { date: '2098-02-28', shift: '3' });
  assert.deepEqual(previousShift('2098-01-01', '1'), { date: '2097-12-31', shift: '3' });
  assert.deepEqual(previousShift('2098-01-05', '2'), { date: '2098-01-05', shift: '1' });
  assert.deepEqual(previousShift('2098-01-05', 3), { date: '2098-01-05', shift: '2' });
  assert.equal(previousShift('2098-13-01', '1'), null);
  assert.equal(previousShift('2098-01-05', '9'), null);
});

test('peringatan: stok akhir melebihi tersedia, stok awal beda dari shift sebelumnya, snapshot lama', () => {
  const opening = groups(10, 5, 4);
  const calculation = calculateClosing({
    opening, final: groups(99, 3, 1), pos: groups(0, 0, 0),
    production: { wholeBags: 1, dismantledPieces: groups(0, 0, 0), extraPieces: groups(0, 0, 0) }
  });
  const now = new Date('2098-01-01T12:00:00.000Z');
  const warnings = collectClosingWarnings({
    opening, final: groups(99, 3, 1), calculation,
    previousFinal: { date: '2098-01-01', shift: '1', final: groups(10, 6, 4) },
    sales: { source: 'SNAPSHOT', fetchedAt: '2098-01-01T01:00:00.000Z' }, now
  });
  assert.deepEqual(warnings.map((warning) => warning.code), ['STOK_AKHIR_MELEBIHI_TERSEDIA', 'STOK_AWAL_BEDA_DARI_SHIFT_SEBELUMNYA', 'SNAPSHOT_LAMA']);
  assert.match(warnings[1].message, /Paha Bawah: akhir shift sebelumnya 6, awal sekarang 5/);

  const clean = collectClosingWarnings({
    opening, final: groups(2, 3, 1), calculation: calculateClosing({ opening, final: groups(2, 3, 1), pos: groups(0, 0, 0), production: { wholeBags: 1, dismantledPieces: groups(0, 0, 0), extraPieces: groups(0, 0, 0) } }),
    previousFinal: { date: '2098-01-01', shift: '1', final: opening }, sales: { source: 'API', fetchedAt: '2000-01-01T00:00:00.000Z' }, now
  });
  assert.deepEqual(clean, []);
  assert.equal(snapshotAgeWarning({ source: 'SNAPSHOT', fetchedAt: '2098-01-01T11:00:00.000Z' }, now), null);
});
