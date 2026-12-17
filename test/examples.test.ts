import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkKglYaml, convertText } from '../src/convert.js';
import { errorCodes } from './helpers.js';

const dir = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'examples');

const bases = readdirSync(dir).filter((f) => f.endsWith('.dogwood')).map((f) => f.replace(/\.dogwood$/, ''));

test('examples exist', () => assert.ok(bases.length >= 2));

for (const base of bases) {
  const expected = readFileSync(join(dir, `${base}.kgl.yaml`), 'utf8');
  test(`golden: ${base}.dogwood`, () => {
    const r = convertText(readFileSync(join(dir, `${base}.dogwood`), 'utf8'), 'dogwood');
    assert.deepEqual(errorCodes(r.diagnostics), []);
    assert.equal(r.yaml, expected);
  });
  test(`golden: ${base}.cedar`, { skip: !existsSync(join(dir, `${base}.cedar`)) }, () => {
    const r = convertText(readFileSync(join(dir, `${base}.cedar`), 'utf8'), 'cedar');
    assert.deepEqual(errorCodes(r.diagnostics), []);
    assert.equal(r.yaml, expected);
  });
  test(`golden output is valid KGL: ${base}`, () => {
    assert.deepEqual(errorCodes(checkKglYaml(expected)), []);
  });
}
