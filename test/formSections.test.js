import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFriedProduction } from '../src/business/closing.js';
import { collectGroupValues, initializeDisclosure } from '../public/formSections.js';

const groups = [
  { key: 'dadaPahaAtas', label: 'Dada + Paha Atas' },
  { key: 'pahaBawah', label: 'Paha Bawah' },
  { key: 'sayap', label: 'Sayap' }
];

function fakeButton() {
  const attrs = new Map();
  attrs.set('aria-controls', 'panel');
  const events = new Map();
  return {
    textContent: '',
    setAttribute: (name, value) => attrs.set(name, value),
    getAttribute: (name) => attrs.get(name),
    addEventListener: (name, handler) => events.set(name, handler),
    click: () => events.get('click')(),
    attrs
  };
}

function makeDisclosure(collapsedLabel, expandedLabel) {
  const button = fakeButton();
  const panel = { hidden: false };
  initializeDisclosure(button, panel, { collapsedLabel, expandedLabel });
  return { button, panel };
}

test('bongkaran dan goreng tambahan tersembunyi saat disclosure diinisialisasi', () => {
  const dismantled = makeDisclosure('Tambah bongkaran', 'Tutup bongkaran');
  const extra = makeDisclosure('Tambah goreng tambahan', 'Tutup goreng tambahan');
  for (const { button, panel } of [dismantled, extra]) {
    assert.equal(panel.hidden, true);
    assert.equal(button.getAttribute('aria-expanded'), 'false');
    assert.equal(button.getAttribute('aria-controls'), 'panel');
  }
  assert.equal(dismantled.button.textContent, 'Tambah bongkaran');
  assert.equal(extra.button.textContent, 'Tambah goreng tambahan');
});

test('kedua kelompok bisa dibuka dan ditutup dengan state aksesibilitas yang sesuai', () => {
  for (const disclosure of [
    makeDisclosure('Tambah bongkaran', 'Tutup bongkaran'),
    makeDisclosure('Tambah goreng tambahan', 'Tutup goreng tambahan')
  ]) {
    disclosure.button.click();
    assert.equal(disclosure.panel.hidden, false);
    assert.equal(disclosure.button.getAttribute('aria-expanded'), 'true');
    disclosure.button.click();
    assert.equal(disclosure.panel.hidden, true);
    assert.equal(disclosure.button.getAttribute('aria-expanded'), 'false');
  }
});

test('menutup lalu membuka kelompok mempertahankan input dan payload tetap membacanya', () => {
  const disclosure = makeDisclosure('Tambah bongkaran', 'Tutup bongkaran');
  const values = { dadaPahaAtas: '0', pahaBawah: '0', sayap: '1' };
  disclosure.button.click();
  values.sayap = '2';
  disclosure.button.click();
  assert.equal(disclosure.panel.hidden, true);
  assert.equal(values.sayap, '2');
  disclosure.button.click();
  const dismantledPieces = collectGroupValues(groups, 'dismantled', (_id, group) => Number(values[groups.find((entry) => entry.label === group).key]));
  assert.deepEqual(dismantledPieces, { dadaPahaAtas: 0, pahaBawah: 0, sayap: 2 });
  assert.equal(disclosure.panel.hidden, false);
});

test('nilai tersembunyi tetap memakai kalkulasi produksi business logic lama', () => {
  const dismantledPieces = collectGroupValues(groups, 'dismantled', (_id, group) => group === 'Sayap' ? 1 : 0);
  const extraPieces = collectGroupValues(groups, 'extra', (_id, group) => group === 'Dada + Paha Atas' ? 2 : 0);
  const result = calculateFriedProduction({ wholeBags: 3, dismantledPieces, extraPieces });
  assert.deepEqual(result.fried, { dadaPahaAtas: 17, pahaBawah: 6, sayap: 5 });
});
