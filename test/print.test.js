import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPosReportHtml, buildResultReportHtml, esc, menusFromRecord, overallStatus, recordReportInput, shiftLabel } from '../public/print.js';
import { calculateClosing, summarizeOverallStatus } from '../src/business/closing.js';

const printedAt = '28 Nov 2026, 20.00';

test('laporan POS: nama menu, qty, identitas outlet, tanggal, shift, total qty; tanpa harga/status', () => {
  const html = buildPosReportHtml({
    outletCode: 'OT-CCK30247', outletName: 'Lazatto Simpur', date: '2026-11-25', shift: 'ALL', printedAt,
    menus: [{ menuCode: 'B', menuName: 'Sayap Box', qty: 6, status: 'CHICKEN', totalSales: 99999 }, { menuCode: 'A', menuName: 'Dada Utuh', qty: 12 }]
  });
  assert.match(html, /Lazatto Simpur \(OT-CCK30247\)/);
  assert.match(html, /Semua Shift \(1 \+ 2 \+ 3\)/);
  assert.match(html, /Rabu, 25 November 2026/);
  assert.match(html, /TOTAL QTY<\/td><td class="num">18</);
  assert.ok(html.indexOf('Dada Utuh') < html.indexOf('Sayap Box'), 'diurutkan menurut nama');
  assert.doesNotMatch(html, />CHICKEN<|99999|Rp/);
  assert.doesNotMatch(html, /M-|menuCode/);
});

test('laporan POS meng-escape nama menu dan menangani penjualan kosong', () => {
  const html = buildPosReportHtml({ outletCode: 'X-1', date: '2026-11-25', shift: '1', menus: [{ menuName: '<img src=x onerror=alert(1)>', qty: 1 }], printedAt });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /&lt;img/);
  assert.match(buildPosReportHtml({ outletCode: 'X-1', date: '2026-11-25', shift: '1', menus: [], printedAt }), /Tidak ada penjualan/);
});

const calc = (opening, final) => calculateClosing({
  opening, final,
  production: { wholeBags: 3, dismantledPieces: { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 }, extraPieces: { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 } },
  pos: { dadaPahaAtas: 12, pahaBawah: 2, sayap: 6 }
});

test('laporan hasil: per potongan (pemakaian, selisih, status, sisa akhir) dan status keseluruhan', () => {
  const result = calc({ dadaPahaAtas: 2, pahaBawah: 0, sayap: 0 }, { dadaPahaAtas: 3, pahaBawah: 4, sayap: 2 });
  const html = buildResultReportHtml({ outletCode: 'OT-1', outletName: 'Cabang', date: '2026-11-25', shift: '2', result, printedAt, saved: true, savedAt: 'tadi' });
  for (const text of ['Dada/Paha Atas', 'Paha Bawah', 'Sayap', 'Sisa matang akhir', 'Pemakaian aktual', 'Selisih', 'KURANG KETIK', 'LEBIH KETIK', 'VALID', 'Shift 2', 'Tersimpan di riwayat (tadi)']) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /KURANG &amp; LEBIH KETIK \(CAMPURAN\)/, 'total selisih 0 tidak menyembunyikan penyimpangan per potongan');
  assert.match(html, /\+2/);
  assert.match(html, /-2/);
  // sisa matang akhir per potongan: 3 / 4 / 2
  assert.match(html, /<td>Paha Bawah<\/td>(\s*<td class="num">[^<]*<\/td>){2}\s*<td class="num">4<\/td>/);
});

test('laporan hasil: belum disimpan, hasil sementara, dan record lama tanpa rincian', () => {
  const result = calc({ dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 }, { dadaPahaAtas: 0, pahaBawah: 0, sayap: 0 });
  assert.match(buildResultReportHtml({ date: '2026-11-25', shift: '1', result, printedAt }), /belum disimpan ke riwayat/);
  assert.match(buildResultReportHtml({ date: '2026-11-25', shift: '1', result, provisional: true, saved: true, printedAt }), /Hasil sementara/);
  assert.match(buildResultReportHtml({ date: '2026-11-25', shift: '1', result: undefined, printedAt }), /Rincian kalkulasi tidak tersedia/);
  // record lama dengan baris minimal tidak membuat error dan tampil sebagai tanda strip
  const old = buildResultReportHtml({ date: '2026-11-25', shift: '1', result: { rows: [{ label: 'Sayap', pos: 3, difference: 0, status: 'VALID' }] }, printedAt });
  assert.match(old, /—/);
});

test('overallStatus frontend selalu sama dengan summarizeOverallStatus backend', () => {
  const statuses = ['VALID', 'KURANG KETIK', 'LEBIH KETIK'];
  for (const a of statuses) for (const b of statuses) for (const c of statuses) {
    const rows = [{ status: a }, { status: b }, { status: c }];
    assert.equal(overallStatus(rows), summarizeOverallStatus(rows), `${a}/${b}/${c}`);
  }
  assert.equal(overallStatus([]), summarizeOverallStatus([]));
});

test('data riwayat: menu dari audit, identitas dari record; record tanpa audit tidak bisa dicetak sumber POS-nya', () => {
  const record = { outletCode: 'OT-1', date: '2026-11-25', shift: 'ALL', audit: [{ menuCode: 'A', menuName: 'Dada Utuh', qty: 4, status: 'CHICKEN' }] };
  assert.deepEqual(menusFromRecord(record), [{ menuCode: 'A', menuName: 'Dada Utuh', qty: 4 }]);
  assert.equal(menusFromRecord({ date: '2026-11-25' }), null);
  assert.equal(menusFromRecord({ audit: [] }), null);
  assert.deepEqual(recordReportInput(record, { outletCode: 'OT-1', outletName: 'Cabang' }), { outletCode: 'OT-1', outletName: 'Cabang', date: '2026-11-25', shift: 'ALL' });
  assert.equal(recordReportInput(record, { outletCode: 'OT-2', outletName: 'Lain' }).outletName, '', 'nama outlet lain tidak dipinjam');
});

test('esc dan shiftLabel', () => {
  assert.equal(esc(`<a href="x">&'</a>`), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(shiftLabel('3'), 'Shift 3');
  assert.equal(shiftLabel('all'), 'Semua Shift (1 + 2 + 3)');
});
