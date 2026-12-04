import test from 'node:test';
import assert from 'node:assert/strict';
import { platformSummary } from '../public/onlineOrders.js';

test('ringkasan: siap, kosong, dan tidak tersedia', () => {
  assert.deepEqual(platformSummary({ available: true, totalQty: 50, platforms: [{}, {}, {}, {}] }), { state: 'ready', text: '50 porsi dari 4 platform' });
  assert.equal(platformSummary({ available: true, totalQty: 0, platforms: [] }).state, 'empty');
  const na = platformSummary({ available: false, platforms: [] });
  assert.equal(na.state, 'unavailable');
  assert.match(na.text, /Ambil POS terbaru/);
});
