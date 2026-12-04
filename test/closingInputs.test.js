import baseTest, { after } from 'node:test';
const test = (name, fn) => baseTest(name, (context) => runWithOutlet('TEST', () => fn(context)));
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zeroGroups } from '../src/shared/format.js';
import { runWithOutlet } from '../src/storage/outletContext.js';

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lazatto-closing-inputs-'));

// Arahkan storage ke direktori tes sebelum modul storage dimuat.
const previousDataDir = process.env.LAZATTO_DATA_DIR;
process.env.LAZATTO_DATA_DIR = path.join(tempRoot, 'data');
let closingInputs;
try {
  closingInputs = await import('../src/storage/closingInputs.js');
} finally {
  if (previousDataDir === undefined) delete process.env.LAZATTO_DATA_DIR;
  else process.env.LAZATTO_DATA_DIR = previousDataDir;
}

const { blankInput, loadClosingInput, saveClosingInput } = closingInputs;
after(() => fs.rmSync(tempRoot, { recursive: true, force: true }));

test('blankInput mengembalikan semua GROUPS bernilai nol', () => {
  assert.deepEqual(blankInput(), zeroGroups());
});

test('saveClosingInput menyimpan opening dan final dengan struktur JSON yang benar', async () => {
  const date = '2099-01-01';
  const opening = { dadaPahaAtas: 8, pahaBawah: 4, sayap: 6 };
  const final = { dadaPahaAtas: 3, pahaBawah: 2, sayap: 1 };

  await saveClosingInput(date, '1', opening, final);

  const file = path.join(tempRoot, 'data', 'outlets', 'TEST', 'closing-input', `${date}.json`);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.version, 1);
  assert.equal(saved.date, date);
  assert.deepEqual(saved.shifts['1'].sisaMatengAwal, opening);
  assert.deepEqual(saved.shifts['1'].sisaMatengAkhir, final);
  assert.ok(saved.shifts['1'].updatedAt);
});

test('loadClosingInput membaca kembali data dan mengembalikan source serta note default', async () => {
  const date = '2099-01-02';
  const opening = { dadaPahaAtas: 7, pahaBawah: 5, sayap: 3 };
  const final = { dadaPahaAtas: 2, pahaBawah: 1, sayap: 0 };

  await saveClosingInput(date, '2', opening, final);

  assert.deepEqual(await loadClosingInput(date, '2'), {
    opening,
    final,
    source: 'JSON',
    note: ''
  });
});

test('loadClosingInput mempertahankan note dari data shift tersimpan', async () => {
  const date = '2099-01-03';
  const groups = { dadaPahaAtas: 1, pahaBawah: 2, sayap: 3 };
  await saveClosingInput(date, '3', groups, groups);

  const file = path.join(tempRoot, 'data', 'outlets', 'TEST', 'closing-input', `${date}.json`);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.shifts['3'].note = 'catatan uji';
  fs.writeFileSync(file, JSON.stringify(saved));

  assert.deepEqual(await loadClosingInput(date, '3'), {
    opening: groups,
    final: groups,
    source: 'JSON',
    note: 'catatan uji'
  });
});

test('saveClosingInput tidak menimpa data shift lain', async () => {
  const date = '2099-01-04';
  const shiftOneOpening = { dadaPahaAtas: 1, pahaBawah: 2, sayap: 3 };
  const shiftOneFinal = { dadaPahaAtas: 4, pahaBawah: 5, sayap: 6 };
  const shiftTwoOpening = { dadaPahaAtas: 7, pahaBawah: 8, sayap: 9 };
  const shiftTwoFinal = { dadaPahaAtas: 10, pahaBawah: 11, sayap: 12 };

  await saveClosingInput(date, '1', shiftOneOpening, shiftOneFinal);
  await saveClosingInput(date, '2', shiftTwoOpening, shiftTwoFinal);
  await saveClosingInput(date, '1', shiftTwoOpening, shiftOneFinal);

  assert.deepEqual(await loadClosingInput(date, '2'), {
    opening: shiftTwoOpening,
    final: shiftTwoFinal,
    source: 'JSON',
    note: ''
  });
});

test('saveClosingInput menolak bilangan negatif', async () => {
  const invalid = { dadaPahaAtas: -1, pahaBawah: 0, sayap: 0 };
  await assert.rejects(
    saveClosingInput('2099-01-05', '1', invalid, zeroGroups()),
    /harus bilangan bulat >= 0/
  );
  await assert.rejects(
    saveClosingInput('2099-01-05', '1', zeroGroups(), invalid),
    /harus bilangan bulat >= 0/
  );
});

test('saveClosingInput menolak bilangan desimal', async () => {
  const invalid = { dadaPahaAtas: 1.5, pahaBawah: 0, sayap: 0 };
  await assert.rejects(
    saveClosingInput('2099-01-06', '1', invalid, zeroGroups()),
    /harus bilangan bulat >= 0/
  );
  await assert.rejects(
    saveClosingInput('2099-01-06', '1', zeroGroups(), invalid),
    /harus bilangan bulat >= 0/
  );
});

test('saveClosingInput menolak nilai yang bukan bilangan bulat', async () => {
  const invalid = { dadaPahaAtas: 'bukan angka', pahaBawah: 0, sayap: 0 };
  await assert.rejects(
    saveClosingInput('2099-01-07', '1', invalid, zeroGroups()),
    /harus bilangan bulat >= 0/
  );
  await assert.rejects(
    saveClosingInput('2099-01-07', '1', zeroGroups(), invalid),
    /harus bilangan bulat >= 0/
  );
});
