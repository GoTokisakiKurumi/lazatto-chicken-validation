import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateClosing } from '../src/business/closing.js';
import { identifySalesMenus } from '../src/business/identification.js';
import { zeroCuts, toClosingGroups, zeroGroups, validDate } from '../src/shared/format.js';

test('15 kantong dikonversi ke tiga kelompok 75/30/30', () => {
  const result = calculateClosing({ opening: zeroGroups(), friedPacks: 15, final: zeroGroups(), pos: zeroGroups() });
  assert.deepEqual(result.rows.map((r) => r.fried), [75,30,30]);
  assert.equal(result.totals.fried, 135);
});
test('closing menggabungkan dada dan paha atas sebagai satu kelompok', () => {
  const pos = toClosingGroups({dada:36,pahaAtas:21,pahaBawah:22,sayap:27});
  assert.deepEqual(pos, {dadaPahaAtas:57,pahaBawah:22,sayap:27});
  const result = calculateClosing({
    opening: {dadaPahaAtas:12,pahaBawah:1,sayap:16},
    friedPacks: 12,
    final: {dadaPahaAtas:15,pahaBawah:9,sayap:13},
    pos
  });
  assert.deepEqual(result.rows.map(r => r.fried), [60,24,24]);
  assert.deepEqual(result.rows.map(r => r.physicalUse), [57,16,27]);
  assert.deepEqual(result.rows.map(r => r.difference), [0,-6,0]);
  assert.deepEqual(result.rows.map(r => r.status), ['VALID','LEBIH KETIK','VALID']);
});
test('closing selisih dihitung sebagai pemakaian fisik minus POS', () => {
  const result = calculateClosing({ opening: {dadaPahaAtas:5,pahaBawah:0,sayap:0}, friedPacks:0, final:{dadaPahaAtas:2,pahaBawah:0,sayap:0}, pos:{dadaPahaAtas:2,pahaBawah:0,sayap:0} });
  assert.equal(result.rows[0].physicalUse, 3);
  assert.equal(result.rows[0].difference, 1);
  assert.equal(result.rows[0].status, 'KURANG KETIK');
});
test('menu CHICKEN aktif dihitung berdasarkan komposisinya', () => {
  const sales = { menus: [{menuCode:'CHICK1',menuName:'Menu Ayam',qty:2}] };
  const db = {items:[{
    menuCode:'CHICK1',
    status:'CHICKEN',
    active:true,
    composition:{dada:1,pahaAtas:2,pahaBawah:1,sayap:0}
  }]};
  const result = identifySalesMenus(sales, db);
  assert.deepEqual(result.totals, {dada:2,pahaAtas:4,pahaBawah:2,sayap:0});
  assert.equal(result.audit[0].status, 'CHICKEN');
  assert.deepEqual(result.audit[0].pieces, {dada:2,pahaAtas:4,pahaBawah:2,sayap:0});
  assert.equal(result.unmapped.length, 0);
});

test('menu CHICKEN nonaktif tidak menambah konsumsi ayam', () => {
  const sales = { menus: [{menuCode:'INACTIVE1',menuName:'Menu Nonaktif',qty:3}] };
  const db = {items:[{
    menuCode:'INACTIVE1',
    status:'CHICKEN',
    active:false,
    composition:{dada:1,pahaAtas:1,pahaBawah:1,sayap:1}
  }]};
  const result = identifySalesMenus(sales, db);
  assert.deepEqual(result.totals, zeroCuts());
  assert.equal(result.audit[0].status, 'CHICKEN');
  assert.deepEqual(result.audit[0].pieces, zeroCuts());
  assert.equal(result.unmapped.length, 0);
});

test('menu NON_CHICKEN tidak menambah konsumsi ayam', () => {
  const sales = { menus: [{menuCode:'NONCHICK1',menuName:'Menu Non Ayam',qty:4}] };
  const db = {items:[{
    menuCode:'NONCHICK1',
    status:'NON_CHICKEN',
    active:false,
    composition:zeroCuts()
  }]};
  const result = identifySalesMenus(sales, db);
  assert.deepEqual(result.totals, zeroCuts());
  assert.equal(result.audit[0].status, 'NON_CHICKEN');
  assert.deepEqual(result.audit[0].pieces, zeroCuts());
  assert.equal(result.unmapped.length, 0);
});

test('menu UNMAPPED tidak dihitung dan tetap ditandai', () => {
  const sales = { menus: [{menuCode:'NEW1',menuName:'Menu Baru',qty:4}] };
  const result = identifySalesMenus(sales, {items:[]});
  assert.equal(result.unmapped.length, 1);
  assert.deepEqual(result.totals, zeroCuts());
  assert.equal(result.audit[0].status, 'UNMAPPED');
  assert.notEqual(result.audit[0].status, 'NON_CHICKEN');
});
test('Chicken Extra excluded dari empat detail POS', () => {
  const sales = { menus: [{menuCode:'MN-BKS01106',menuName:'Chicken Extra',qty:3}] };
  const db = {items:[{menuCode:'MN-BKS01106',status:'EXCLUDED',active:false,composition:zeroCuts()}]};
  const result = identifySalesMenus(sales, db);
  assert.equal(Object.values(toClosingGroups(result.totals)).reduce((a,b)=>a+b,0), 0);
  assert.equal(result.audit[0].status, 'EXCLUDED');
});

test('format tanggal menerima tanggal valid dan menolak tanggal tidak valid', () => {
  assert.equal(validDate('2026-11-14'), true);
  assert.equal(validDate('2026-02-28'), true);
  assert.equal(validDate('2026-2-14'), false);
  assert.equal(validDate('14-11-2026'), false);
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('teks'), false);
});
