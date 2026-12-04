import test from 'node:test';
import assert from 'node:assert/strict';
import { extractOutletCodes } from '../src/integrations/outletFromLogin.js';

test('kode outlet dikenali dari berbagai bentuk respons login', () => {
  const cases = [
    [{ accessToken: 't', outlet_code: 'ot-1' }, ['OT-1']],
    [{ data: { user: { outletCode: 'OT-2' } } }, ['OT-2']],
    [{ user: { outlet: { code: 'OT-3', name: 'Cabang' } } }, ['OT-3']],
    [{ outlet: 'OT-4' }, ['OT-4']],
    [{ user: { outlets: [{ outlet_code: 'OT-5' }, { code: 'OT-6' }, 'OT-5'] } }, ['OT-5', 'OT-6']],
    [{ accessToken: 'abc', user: { name: 'Budi' } }, []],
    [{ outlet_code: '../x' }, []]
  ];
  for (const [payload, expected] of cases) assert.deepEqual(extractOutletCodes(payload), expected, JSON.stringify(payload));
});

test('bentuk respons login POS asli: outlet dari user.staff_.branch_code, bukan kode gudang', async () => {
  const { extractOutletName } = await import('../src/integrations/outletFromLogin.js');
  const payload = {
    accessToken: 't',
    user: { staff_: { branch_code: 'OT-CCK30247', branch_: { branch_name: 'Lazatto Simpur', warehouse_: { branch_code: 'GD-CGH11492' } } } }
  };
  assert.deepEqual(extractOutletCodes(payload), ['OT-CCK30247']);
  assert.equal(extractOutletName(payload), 'Lazatto Simpur');
  assert.equal(extractOutletName({}), null);
});
