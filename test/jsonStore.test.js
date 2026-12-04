import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const storeUrl = new URL('../src/storage/jsonStore.js', import.meta.url).href;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

function worker(file, rounds) {
  const code = `import { updateJson } from ${JSON.stringify(storeUrl)};
for (let i = 0; i < ${rounds}; i++) {
  await updateJson(${JSON.stringify(file)}, { n: 0 }, (db) => ({ value: { n: db.n + 1 }, result: null }));
}`;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (exit) => exit === 0 ? resolve() : reject(new Error(stderr)));
  });
}

test('dua proses yang menulis file yang sama tidak saling menimpa (lock lintas proses)', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lazatto-lock-'));
  const file = path.join(dir, 'counter.json');
  try {
    await Promise.all([worker(file, 25), worker(file, 25), worker(file, 25)]);
    assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).n, 75);
    assert.deepEqual((await fs.readdir(dir)).filter((name) => name.endsWith('.lock')), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
