import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseChannelBreakdown } from '../src/integrations/posChannels.js';
import { buildOnlineOrders, channelLabel } from '../src/application/onlineOrders.js';
import { normalizeSales } from '../src/application/salesSnapshot.js';

const sample = JSON.parse(readFileSync(new URL('./fixtures/summary-sales-2026-10-29.json', import.meta.url), 'utf8')).data;
const shiftChannels = (n) => {
  const s = sample.sales_shift.find((x) => x.shift === String(n));
  return parseChannelBreakdown(s.detail_variant, s.detail);
};

test('parser: qty per kanal cocok dengan detail_class POS', () => {
  for (const s of sample.sales_shift) {
    const ch = parseChannelBreakdown(s.detail_variant, s.detail);
    for (const [code, cls] of Object.entries(s.detail_class)) assert.equal(ch[code].qty, cls.total_qty, `${s.shift}/${code}`);
    assert.deepEqual(Object.keys(ch).sort(), Object.keys(s.detail_class).sort());
  }
});

test('parser: menu per kanal berisi kode, nama dari detail, dan qty', () => {
  const grab = shiftChannels(2)['grab-food'];
  assert.equal(grab.qty, 2);
  assert.ok(grab.menus.every((m) => m.menuCode.startsWith('MN-') && m.menuName && m.menuName !== 'Nama menu tidak tersedia'));
});

test('parser: data kosong atau rusak -> null', () => {
  assert.equal(parseChannelBreakdown(undefined, {}), null);
  assert.equal(parseChannelBreakdown([], {}), null);
  assert.equal(parseChannelBreakdown({ a: { menu_class_code: 'go-food', menu_detail_code: 'X.y.z', total_qty: 'abc' } }, {}), null);
});

test('buildOnlineOrders: Semua Shift = jumlah tiga shift, take-away dibuang', () => {
  const r = buildOnlineOrders([1, 2, 3].map(shiftChannels));
  const by = Object.fromEntries(r.platforms.map((p) => [p.code, p.totalQty]));
  assert.deepEqual(by, { 'shopee-food': 27, 'go-food': 9, 'grab-food': 11, 'qpon-merchant': 3 });
  assert.equal(r.totalQty, 50);
  assert.equal(r.platforms[0].code, 'shopee-food');
  for (const p of r.platforms) assert.equal(p.menus.reduce((t, m) => t + m.qty, 0), p.totalQty);
});

test('buildOnlineOrders: shift hanya take-away -> kosong', () => {
  assert.deepEqual(buildOnlineOrders([shiftChannels(1)]), { totalQty: 0, platforms: [] });
});

test('label kanal dikenal dan fallback', () => {
  assert.equal(channelLabel('go-food'), 'GoFood');
  assert.equal(channelLabel('tokopedia-now'), 'Tokopedia Now');
});

test('normalizeSales: channels dipertahankan bila valid, key lama tak berubah bila tak ada', () => {
  const base = { menus: [{ menuCode: 'A', menuName: 'x', qty: 1 }], salesCount: 1 };
  assert.deepEqual(Object.keys(normalizeSales(base, '2026-10-29', '1')), ['date', 'shift', 'outletCode', 'fetchedAt', 'totalSales', 'salesCount', 'menus']);
  const withCh = normalizeSales({ ...base, channels: shiftChannels(2) }, '2026-10-29', '2');
  assert.equal(withCh.channels['go-food'].qty, 3);
  const bad = normalizeSales({ ...base, channels: { x: { menus: [{ menuCode: '', qty: 1 }] } } }, '2026-10-29', '1');
  assert.equal('channels' in bad, false);
});
