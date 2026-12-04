import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { LazattoApi } from '../src/integrations/lazattoApi.js';
import { AppError } from '../src/application/errors.js';

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

const env = { LAZATTO_BASE_URL: 'http://pos.test', API_TIMEOUT_MS: '60' };
const credentials = { username: 'user', password: 'pass', outletCode: 'OUT-1' };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const html = (status) => new Response('<html>error</html>', { status, headers: { 'content-type': 'text/html' } });
const loginOk = () => json({ success: true, accessToken: 'token-1' });
const summary = (detail, extra = {}) => json({ success: true, data: { sales_shift: [{ shift: 1, sales_total: 1000, sales_count: 2, detail, ...extra }] } });
const detail = { a: { menu_code: 'M1', menu_name: 'Menu Satu', total_qty: 3 } };

function script(handlers) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    const handler = handlers.shift();
    if (!handler) throw new Error(`fetch tak terduga: ${url}`);
    return handler(String(url), options);
  };
  return calls;
}

async function failure(promise) {
  try { await promise; } catch (error) { return error; }
  assert.fail('seharusnya gagal');
}

test('fetchSummary login lalu mengembalikan menu shift yang diminta', async () => {
  const calls = script([loginOk, () => summary(detail)]);
  const result = await new LazattoApi(env, credentials).fetchSummary('2098-01-01', '1');
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /summary-sales\/OUT-1\/2098-01-01$/);
  assert.equal(calls[1].options.headers.Authorization, 'Bearer token-1');
  assert.deepEqual(result.menus, [{ menuCode: 'M1', menuName: 'Menu Satu', qty: 3 }]);
  assert.equal(result.totalSales, 1000);
  assert.equal(result.shift, '1');
});

test('401 berisi HTML memicu login ulang dan request diulang', async () => {
  const calls = script([loginOk, () => html(401), loginOk, () => summary(detail)]);
  const result = await new LazattoApi(env, credentials).fetchSummary('2098-01-01', '1');
  assert.equal(calls.length, 4);
  assert.equal(result.menus.length, 1);
});

test('request bersamaan berbagi satu proses login', async () => {
  let logins = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/auth/login')) { logins++; await new Promise((resolve) => setTimeout(resolve, 10)); return loginOk(); }
    return summary(detail);
  };
  const api = new LazattoApi(env, credentials);
  await Promise.all([api.fetchSummary('2098-01-01', '1'), api.fetchSummary('2098-01-01', '1'), api.fetchSummary('2098-01-01', '1')]);
  assert.equal(logins, 1);
});

test('kegagalan POS selalu melempar AppError bertipe, tidak pernah penjualan nol', async () => {
  const cases = [
    ['HTML 500', [loginOk, () => html(500)], 'UPSTREAM_UNAVAILABLE'],
    ['404', [loginOk, () => json({ message: 'nope' }, 404)], 'SALES_NOT_FOUND'],
    ['login ditolak', [() => json({ message: 'salah' }, 401)], 'UPSTREAM_AUTH_FAILED'],
    ['tanpa accessToken', [() => json({ success: true })], 'UPSTREAM_AUTH_FAILED'],
    ['sales_shift hilang', [loginOk, () => json({ success: true, data: {} })], 'UPSTREAM_UNAVAILABLE'],
    ['shift tidak ada', [loginOk, () => json({ success: true, data: { sales_shift: [{ shift: 2, detail }] } })], 'SALES_NOT_FOUND'],
    ['detail bukan object', [loginOk, () => summary([])], 'UPSTREAM_UNAVAILABLE'],
    ['qty tidak valid', [loginOk, () => summary({ a: { menu_code: 'M1', total_qty: 'x' } })], 'UPSTREAM_UNAVAILABLE'],
    ['success=false', [loginOk, () => json({ success: false, message: 'gagal' })], 'UPSTREAM_UNAVAILABLE']
  ];
  for (const [name, handlers, code] of cases) {
    script(handlers);
    const error = await failure(new LazattoApi(env, credentials).fetchSummary('2098-01-01', '1'));
    assert.ok(error instanceof AppError, name);
    assert.equal(error.code, code, name);
  }
});

test('rincian kosong hanya sah bila POS menyatakan 0 transaksi', async () => {
  script([loginOk, () => summary({}, { sales_count: 0 })]);
  const empty = await new LazattoApi(env, credentials).fetchSummary('2098-01-01', '1');
  assert.deepEqual(empty.menus, []);
  assert.equal(empty.salesCount, 0);

  script([loginOk, () => summary({})]);
  assert.equal((await failure(new LazattoApi(env, credentials).fetchSummary('2098-01-01', '1'))).code, 'UPSTREAM_UNAVAILABLE');
  script([loginOk, () => summary({}, { sales_count: 5 })]);
  assert.equal((await failure(new LazattoApi(env, credentials).fetchSummary('2098-01-01', '1'))).code, 'UPSTREAM_UNAVAILABLE');
});

test('timeout dan kredensial kosong dilaporkan dengan kode yang jelas', async () => {
  globalThis.fetch = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { const error = new Error('aborted'); error.name = 'AbortError'; reject(error); });
  });
  assert.equal((await failure(new LazattoApi(env, credentials).fetchSummary('2098-01-01', '1'))).code, 'UPSTREAM_TIMEOUT');
  const unconfigured = await failure(new LazattoApi(env, { ...credentials, username: '', password: '' }).fetchSummary('2098-01-01', '1'));
  assert.equal(unconfigured.code, 'API_NOT_CONFIGURED');
});
