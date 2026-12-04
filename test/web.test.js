import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, apiRequest, calculateClosing, deleteHistory, getHistory, getInitial, saveClosing, saveMenuIdentification } from '../public/api.js';
import { confirmAndDeleteHistoryRecord } from '../public/historyActions.js';

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
}

test('client initial mengirim tanggal, shift, dan opsi refresh ke endpoint yang tersedia', async () => {
  let requested;
  const fetchImpl = async (url) => { requested = url; return jsonResponse({ success: true, data: { date: '2026-11-18' } }); };
  const response = await getInitial('2026-11-18', '2', { refresh: true, fetchImpl });
  assert.equal(requested, '/api/closings/initial?date=2026-11-18&shift=2&refresh=true');
  assert.equal(response.data.date, '2026-11-18');
});

test('client calculate dan save mengirim input yang sama ke backend tanpa endpoint lain', async () => {
  const input = { date: '2026-11-18', shift: '1', production: { wholeBags: 2 }, opening: {}, final: {} };
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) });
    return jsonResponse({ success: true, data: {} });
  };
  await calculateClosing(input, { fetchImpl });
  await saveClosing(input, { fetchImpl });
  assert.deepEqual(calls.map((call) => [call.url, call.options.method]), [
    ['/api/closings/calculate', 'POST'], ['/api/closings', 'POST']
  ]);
  assert.deepEqual(calls.map((call) => call.body), [input, input]);
});

test('client mengirim mapping menu ke endpoint backend', async () => {
  const mapping = {
    date: '2026-11-18', shift: '1', menuCode: 'MENU-1', status: 'CHICKEN',
    composition: { dada: 1, pahaAtas: 0, pahaBawah: 1, sayap: 0 }
  };
  let call;
  await saveMenuIdentification(mapping, {
    fetchImpl: async (url, options) => {
      call = { url, options, body: JSON.parse(options.body) };
      return jsonResponse({ success: true, data: { mapping } }, 201);
    }
  });
  assert.equal(call.url, '/api/menu-identifications');
  assert.equal(call.options.method, 'POST');
  assert.deepEqual(call.body, mapping);
});

test('client history mengirim filter tanggal dan shift dengan limit', async () => {
  let requested;
  await getHistory({ limit: 30, date: '2026-11-18', shift: '3' }, {
    fetchImpl: async (url) => { requested = url; return jsonResponse({ success: true, data: { records: [] } }); }
  });
  assert.equal(requested, '/api/history?limit=30&date=2026-11-18&shift=3');
});

test('client delete memakai endpoint spesifik ID dan method DELETE', async () => {
  let request;
  await deleteHistory('2026-11-18-S1-abc_123', {
    fetchImpl: async (url, options) => {
      request = { url, options };
      return jsonResponse({ success: true, data: { id: '2026-11-18-S1-abc_123' } });
    }
  });
  assert.equal(request.url, '/api/history/2026-11-18-S1-abc_123');
  assert.equal(request.options.method, 'DELETE');
});

test('client mempertahankan error code HTTP dan tidak menyamarkan kegagalan POS sebagai nol', async () => {
  await assert.rejects(apiRequest('/api/closings/calculate', {
    fetchImpl: async () => jsonResponse({ success: false, error: { code: 'UNMAPPED_MENUS', message: 'Menu belum dipetakan', details: [{ menuCode: 'UNKNOWN' }] } }, 409)
  }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 409);
    assert.equal(error.code, 'UNMAPPED_MENUS');
    assert.equal(error.details[0].menuCode, 'UNKNOWN');
    return true;
  });
});

test('client mengubah backend mati dan timeout menjadi pesan yang bisa dibaca', async () => {
  await assert.rejects(apiRequest('/api/health', { fetchImpl: async () => { throw new TypeError('failed'); } }), (error) => error.code === 'BACKEND_UNAVAILABLE');
  await assert.rejects(apiRequest('/api/health', {
    timeoutMs: 1,
    fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))) )
  }), (error) => error.code === 'REQUEST_TIMEOUT');
});

test('konfirmasi hapus yang dibatalkan tidak memanggil API atau callback tampilan', async () => {
  let requests = 0;
  let confirmed = 0;
  let succeeded = 0;
  const result = await confirmAndDeleteHistoryRecord({ id: 'record-cancel', date: '2026-11-18', shift: '1' }, {
    confirm: () => false,
    deleteRecord: async () => { requests++; },
    onConfirmed: () => { confirmed++; },
    onSuccess: () => { succeeded++; }
  });
  assert.equal(result.status, 'cancelled');
  assert.equal(requests, 0);
  assert.equal(confirmed, 0);
  assert.equal(succeeded, 0);
});

test('callback sukses penghapusan baru berjalan setelah server menjawab', async () => {
  let resolveDelete;
  let succeeded = 0;
  let confirmed = 0;
  const deletion = confirmAndDeleteHistoryRecord({ id: 'record-success', date: '2026-11-18', shift: '2' }, {
    confirm: () => true,
    deleteRecord: () => new Promise((resolve) => { resolveDelete = resolve; }),
    onConfirmed: () => { confirmed++; },
    onSuccess: () => { succeeded++; }
  });
  assert.equal(confirmed, 1);
  assert.equal(succeeded, 0);
  resolveDelete({ success: true });
  assert.equal((await deletion).status, 'deleted');
  assert.equal(succeeded, 1);
});

test('penghapusan gagal tidak menjalankan callback sukses dan pengiriman ganda dicegah', async () => {
  let resolveDelete;
  let confirms = 0;
  let requests = 0;
  let successes = 0;
  let failures = 0;
  const record = { id: 'record-single-delete', date: '2026-11-18', shift: '3' };
  const options = {
    confirm: () => { confirms++; return true; },
    deleteRecord: () => { requests++; return new Promise((resolve) => { resolveDelete = resolve; }); },
    onSuccess: () => { successes++; },
    onError: () => { failures++; }
  };
  const first = confirmAndDeleteHistoryRecord(record, options);
  const second = await confirmAndDeleteHistoryRecord(record, options);
  assert.equal(second.status, 'pending');
  assert.equal(confirms, 1);
  assert.equal(requests, 1);
  resolveDelete({ success: true });
  await first;

  const failed = await confirmAndDeleteHistoryRecord(record, {
    ...options,
    deleteRecord: async () => { throw new Error('gagal'); }
  });
  assert.equal(failed.status, 'error');
  assert.equal(successes, 1);
  assert.equal(failures, 1);
});
