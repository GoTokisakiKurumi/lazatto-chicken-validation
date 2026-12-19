import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { buildClosingReceiptHtml, buildPosReceiptHtml } from '../public/receipt.js';
import { recordReportInput } from '../public/print.js';
import { calculateClosing } from '../src/business/closing.js';

const printedAt = '29 Nov 2026, 18.00';
const deepFreeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); Object.values(value).forEach(deepFreeze); }
  return value;
};
const text = (html) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

const production = { wholeBags: 3, dismantledPieces: { dadaPahaAtas: 0, pahaBawah: 1, sayap: 0 }, extraPieces: { dadaPahaAtas: 2, pahaBawah: 0, sayap: 0 } };
const opening = { dadaPahaAtas: 2, pahaBawah: 0, sayap: 0 };
const final = { dadaPahaAtas: 3, pahaBawah: 4, sayap: 2 };
const pos = { dadaPahaAtas: 12, pahaBawah: 2, sayap: 6 };
const audit = [
  { menuCode: 'M-1', menuName: 'Dada Utuh', qty: 8, status: 'CHICKEN', pieces: { dada: 8, pahaAtas: 0, pahaBawah: 0, sayap: 0 } },
  { menuCode: 'M-2', menuName: 'Paha Atas', qty: 4, status: 'CHICKEN', pieces: { dada: 0, pahaAtas: 4, pahaBawah: 0, sayap: 0 } },
  { menuCode: 'M-3', menuName: 'Es Teh', qty: 9, status: 'NON_CHICKEN', pieces: { dada: 0, pahaAtas: 0, pahaBawah: 0, sayap: 0 } }
];
const result = calculateClosing({ opening, production, final, pos });

test('struk POS: identitas, nama menu + qty, total menu dan total qty; tanpa kode teknis', () => {
  const menus = [{ menuCode: 'M-ZZ', menuName: 'Sayap Pedas', qty: 6, totalSales: 5000 }, { menuCode: 'M-AA', menuName: 'Dada Utuh', qty: 12 }];
  const html = buildPosReceiptHtml({ outletCode: 'OT-CCK30247', outletName: 'Lazatto Simpur', date: '2026-11-20', shift: 'ALL', menus, printedAt });
  const plain = text(html);
  for (const expected of ['LAPORAN SUMBER POS', 'Lazatto Simpur', 'Jumat, 20 November 2026', 'Semua Shift (1 + 2 + 3)', 'Gabungan Shift 1, 2, 3', 'Dada Utuh', 'Sayap Pedas']) {
    assert.ok(plain.includes(expected), expected);
  }
  assert.match(html, /Total menu<\/span><span>2</);
  assert.match(html, /Total qty<\/span><span>18</);
  assert.doesNotMatch(html, /M-ZZ|M-AA|menu_code|menuCode|5000|[{}]|OT-CCK30247/);
  assert.ok(html.indexOf('Dada Utuh') < html.indexOf('Sayap Pedas'));
  assert.match(buildPosReceiptHtml({ outletCode: 'OT-1', date: '2026-11-20', shift: '1', menus: [], printedAt }), /Tidak ada penjualan/);
  assert.match(buildPosReceiptHtml({ outletCode: 'OT-1', date: '2026-11-20', shift: '1', menus: [], printedAt }), /Total qty<\/span><span>0</);
  assert.doesNotMatch(buildPosReceiptHtml({ outletCode: 'OT-1', date: '2026-11-20', shift: '2', menus: [], printedAt }), /Gabungan/);
});

test('struk POS meng-escape nama menu', () => {
  const html = buildPosReceiptHtml({ outletCode: 'X-1', date: '2026-11-20', shift: '1', menus: [{ menuName: '<script>alert(1)</script>', qty: 1 }], printedAt });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

test('struk closing: stok awal, produksi, stok akhir, fisik vs POS per kelompok, selisih, status, status keseluruhan', () => {
  const html = buildClosingReceiptHtml({ outletCode: 'OT-1', outletName: 'Cabang', date: '2026-11-20', shift: '2', result, production, opening, final, audit, printedAt, saved: true, savedAt: 'kemarin' });
  const plain = text(html);
  for (const expected of ['HASIL CLOSING AYAM', 'Cabang', 'Shift 2', 'STOK AWAL', 'PRODUKSI', 'Kantong utuh digoreng', 'Bongkaran (pcs)', 'Goreng tambahan (pcs)', 'STOK AKHIR', 'FISIK vs POS', 'Dada/Paha Atas', 'Paha Bawah', 'Sayap']) {
    assert.ok(plain.includes(expected), expected);
  }
  // nilai dan status persis mengikuti hasil kalkulator asli
  for (const row of result.rows) {
    const block = html.slice(html.indexOf(row.label.toUpperCase().replace('/', '/')));
    assert.ok(block.length > 0, row.label);
    assert.ok(html.includes(`>${row.status}<`), row.status);
  }
  assert.match(html, /Pakai fisik<\/span><span>16</, 'dada/paha atas: 2 + 15 + 2 tambahan - 3 = 16');
  assert.equal(result.rows[0].physicalUse, 16);
  assert.match(html, /Selisih<\/span><span>\+4</);
  assert.match(html, /Selisih<\/span><span>-2</);
  assert.match(html, />KURANG &amp; LEBIH KETIK</, 'penyimpangan per kelompok tidak tertutup total');
  assert.match(html, /POS: Dada 8 \+ Paha Atas 4/);
  assert.match(html, /Tersimpan di riwayat kemarin/);
  assert.doesNotMatch(html, /menuCode|M-1|\{|\}/);
});


test('struk riwayat lama tetap menampilkan bongkaran dengan satuan kantong', () => {
  const legacyProduction = {
    wholeBags: 2,
    dismantledBags: { dadaPahaAtas: 1, pahaBawah: 0, sayap: 0 },
    extraPieces: { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 },
    fried: { dadaPahaAtas: 5, pahaBawah: 4, sayap: 4 }
  };
  const html = buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', result, production: legacyProduction, opening, final, printedAt });
  assert.match(html, /Bongkaran \(kantong\)/);
  assert.match(html, /Bongkaran \(kantong\)[\s\S]*Dada\/Paha Atas/);
});

test('rincian Dada/Paha Atas dihilangkan bila audit tidak cocok dengan angka POS hasil kalkulasi', () => {
  const mismatched = audit.map((item) => ({ ...item, pieces: { ...item.pieces, dada: item.pieces.dada ? 1 : 0 } }));
  const html = buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', result, production, opening, final, audit: mismatched, printedAt });
  assert.doesNotMatch(html, /POS: Dada/);
  assert.doesNotMatch(buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', result, production, opening, final, printedAt }), /POS: Dada/);
});

test('struk closing tidak mengubah data masukan dan menolak mengarang untuk record lama', () => {
  const frozen = deepFreeze(structuredClone({ result, production, opening, final, audit }));
  assert.doesNotThrow(() => buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', ...frozen, printedAt }));
  assert.doesNotThrow(() => buildPosReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', menus: deepFreeze(structuredClone(audit)), printedAt }));
  // record lama: tanpa production dan tanpa audit
  const old = buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', result: { rows: result.rows }, opening, final, printedAt });
  assert.match(old, /Total digoreng \(pcs\)/);
  assert.match(old, /HASIL CLOSING AYAM/);
  const empty = buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', result: undefined, printedAt });
  assert.match(empty, /Rincian kalkulasi tidak tersedia/);
  assert.match(buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', result, provisional: true, printedAt }), /Hasil sementara/);
  assert.match(buildClosingReceiptHtml({ date: '2026-11-20', shift: '1', outletCode: 'OT-1', result, printedAt }), /Belum disimpan ke riwayat/);
});

test('struk riwayat memakai identitas record dan tidak meminjam nama outlet sesi lain', () => {
  const record = { outletCode: 'OT-A', date: '2026-11-20', shift: '3', result, production, opening, final, audit };
  const html = buildClosingReceiptHtml({ ...recordReportInput(record, { outletCode: 'OT-B', outletName: 'Cabang B' }), result: record.result, production, opening, final, audit, printedAt });
  assert.doesNotMatch(html, /Cabang B|OT-B/);
  assert.match(html, /OT-A/);
});

test('CSS struk 58 mm monokrom (tanpa warna selain hitam/putih)', async () => {
  const css = await fs.readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  const receiptRules = css.split('\n').filter((line) => line.trimStart().startsWith('.receipt'));
  assert.ok(receiptRules.length > 10);
  assert.match(css, /\.receipt \{[^}]*width: 48mm/);
  for (const rule of receiptRules) {
    const colors = rule.match(/#[0-9a-fA-F]{3,6}\b|rgba?\([^)]*\)/g) || [];
    for (const color of colors) assert.ok(['#000', '#fff'].includes(color.toLowerCase()), `${color} di: ${rule}`);
  }
});
