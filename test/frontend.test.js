import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const [html, css, app] = await Promise.all([
  fs.readFile(new URL('../public/index.html', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/styles.css', import.meta.url), 'utf8'),
  fs.readFile(new URL('../public/app.js', import.meta.url), 'utf8')
]);

test('halaman menyediakan viewport mobile dan empat bagian navigasi', () => {
  assert.match(html, /name="viewport"[^>]+width=device-width/);
  for (const view of ['dashboard', 'closing', 'menus', 'history']) {
    assert.match(html, new RegExp(`data-view="${view}"`));
    assert.match(html, new RegExp(`id="view-${view}"`));
  }
});

test('form menggunakan nama kelompok dan input sesuai payload backend', () => {
  for (const group of ['dadaPahaAtas', 'pahaBawah', 'sayap']) assert.ok(app.includes(`key: '${group}'`));
  for (const prefix of ['dismantled', 'extra', 'opening', 'final']) {
    assert.ok(app.includes(`id: \`${prefix}-\${group.key}\``));
  }
  assert.match(app, /production: \{ wholeBags, dismantledPieces, extraPieces \}/);
  assert.match(app, /calculateClosing\(input\)/);
  assert.match(app, /saveClosing\(input\)/);
});

test('kelompok bongkaran dan goreng tambahan tersembunyi default dengan tombol aksesibel', () => {
  for (const [toggle, panel, title] of [
    ['dismantled-toggle', 'dismantled-panel', 'Tambah bongkaran'],
    ['extra-toggle', 'extra-panel', 'Tambah goreng tambahan']
  ]) {
    assert.match(html, new RegExp(`id="${toggle}"[^>]+aria-expanded="false"[^>]+aria-controls="${panel}"`));
    assert.match(html, new RegExp(`id="${toggle}"[^>]*>${title}</button>`));
    assert.match(html, new RegExp(`id="${panel}"[^>]+hidden`));
  }
  assert.match(app, /updateOptionalIndicators/);
  assert.match(app, /collectGroupValues/);
});

test('kartu riwayat menyediakan hapus berlabel, dialog, dan DELETE berdasarkan ID', () => {
  assert.match(app, /deleteButton\.textContent = 'Hapus'/);
  assert.match(app, /window\.confirm\(`Hapus closing tanggal/);
  assert.match(app, /deleteRecord: deleteHistory/);
  assert.match(app, /onSuccess: \(\) => \{/);
});

test('UI mempertahankan status rekonsiliasi dan menyediakan breakpoint layar HP', () => {
  for (const status of ['VALID', 'LEBIH KETIK', 'KURANG KETIK']) assert.ok(app.includes(status));
  assert.match(css, /@media \(max-width: 640px\)/);
  assert.match(css, /@media \(max-width: 370px\)/);
  assert.match(css, /min-height: 47px/);
});

test('UI meminta konfirmasi sebelum memanggil endpoint simpan', () => {
  const confirmation = app.indexOf('window.confirm(');
  const saveCall = app.indexOf('await saveClosing(input)');
  assert.ok(confirmation >= 0 && saveCall > confirmation);
});

test('dashboard menampilkan form mapping dan menahan closing sampai identifikasi lengkap', () => {
  assert.match(html, /id="unmapped-list" class="mapping-list"/);
  for (const status of ['CHICKEN', 'NON_CHICKEN', 'EXCLUDED']) assert.ok(app.includes(status));
  for (const cut of ['dada', 'pahaAtas', 'pahaBawah', 'sayap']) assert.ok(app.includes(`['${cut}'`));
  assert.match(app, /saveMenuIdentification\(/);
  assert.match(app, /await loadInitial\(\)/);
  assert.match(app, /!identification\.complete/);
  assert.match(app, /!state\.initial\?\.identification\.complete/);
  assert.match(css, /\.mapping-composition/);
});


test('fitur Pesanan Online sudah dihapus dari UI, klien API, dan route backend', async () => {
  const [api, routes] = await Promise.all([
    fs.readFile(new URL('../public/api.js', import.meta.url), 'utf8'),
    fs.readFile(new URL('../src/http/routes.js', import.meta.url), 'utf8')
  ]);
  assert.doesNotMatch(html, /data-view="online"|id="view-online"|Pesanan Online/i);
  assert.doesNotMatch(app, /getOnlineOrders|initOnlineOrders|online-list|online-date/);
  assert.doesNotMatch(api, /getOnlineOrders|\/api\/online-orders/);
  assert.doesNotMatch(routes, /online-orders|getOnlineOrders/);
});
