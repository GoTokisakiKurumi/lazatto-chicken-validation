import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readFileSync } from 'node:fs';

const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lazatto-online-'));
process.env.LAZATTO_DATA_DIR = dataDir;
const { runWithOutlet } = await import('../src/storage/outletContext.js');
const { getOnlineOrders } = await import('../src/http/closingService.js');
const { parseChannelBreakdown } = await import('../src/integrations/posChannels.js');
const { saveSalesSnapshot } = await import('../src/storage/salesSnapshots.js');

const sample = JSON.parse(readFileSync(new URL('./fixtures/summary-sales-2026-10-29.json', import.meta.url), 'utf8')).data;
const DATE = '2026-10-29';

function fakeClient({ failShift, withChannels = true } = {}) {
  return {
    async fetchSummary(date, shift) {
      if (shift === failShift) throw new Error('HTTP 503');
      const s = sample.sales_shift.find((x) => x.shift === shift);
      return {
        date, shift, outletCode: 'OT-CCK30247', fetchedAt: new Date().toISOString(),
        totalSales: s.sales_total, salesCount: s.sales_count,
        menus: Object.values(s.detail).map((i) => ({ menuCode: i.menu_code, menuName: i.menu_name, qty: i.total_qty })),
        channels: withChannels ? parseChannelBreakdown(s.detail_variant, s.detail) : undefined
      };
    }
  };
}

test.after(() => fs.rm(dataDir, { recursive: true, force: true }));

test('Shift 2: kanal online dengan nama menu dan qty', () => runWithOutlet('OT-CCK30247', async () => {
  const r = await getOnlineOrders(DATE, '2', { apiClient: fakeClient(), refresh: true });
  assert.equal(r.available, true);
  assert.equal(r.totalQty, 19);
  assert.deepEqual(r.platforms.map((p) => [p.label, p.totalQty]), [['ShopeeFood', 11], ['GoFood', 3], ['Qpon', 3], ['GrabFood', 2]]);
}));

test('Semua Shift: gabungan tiga shift, dan snapshot tersimpan memuat kanal', () => runWithOutlet('OT-CCK30247', async () => {
  const r = await getOnlineOrders(DATE, 'ALL', { apiClient: fakeClient(), refresh: true });
  assert.equal(r.totalQty, 50);
  const again = await getOnlineOrders(DATE, 'ALL', { apiClient: fakeClient({ failShift: '1' }) });
  assert.equal(again.source, 'SNAPSHOT');
  assert.equal(again.totalQty, 50);
}));

test('Semua Shift gagal total bila satu shift gagal', () => runWithOutlet('OT-CCK30247', async () => {
  await assert.rejects(getOnlineOrders('2026-10-28', 'ALL', { apiClient: fakeClient({ failShift: '2' }), refresh: true }), /Shift 2/);
}));

test('snapshot lama tanpa kanal -> available:false', () => runWithOutlet('OT-CCK30247', async () => {
  await saveSalesSnapshot('2026-10-27', '1', {
    date: '2026-10-27', shift: '1', outletCode: 'OT-CCK30247', fetchedAt: new Date().toISOString(),
    totalSales: 1, salesCount: 1, menus: [{ menuCode: 'MN-1', menuName: 'x', qty: 1 }]
  });
  const r = await getOnlineOrders('2026-10-27', '1', { apiClient: fakeClient() });
  assert.deepEqual([r.available, r.totalQty, r.platforms.length], [false, 0, 0]);
}));
