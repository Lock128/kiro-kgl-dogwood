import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addSettings, checkKglYaml, convertText, loadSettingsFile, parsePolicy } from '../src/convert.js';
import { errorCodes } from './helpers.js';

const dir = join(resolve(dirname(fileURLToPath(import.meta.url)), '..', '..'), 'examples', 'invalid');

// Each file is named after the code it must trigger. UNKNOWN_FORMAT is a CLI-level code (tested in cli.test.ts).
for (const f of readdirSync(dir).filter((n) => !n.startsWith('UNKNOWN_FORMAT') && !n.endsWith('.settings.yaml'))) {
  const code = f.split('.')[0];
  test(`invalid example ${f} triggers ${code}`, () => {
    const text = readFileSync(join(dir, f), 'utf8');
    if (code === 'DUPLICATE_SETTING') {
      // needs a second source of settings: the sidecar --settings file
      const p = parsePolicy(text, 'dogwood').policy;
      const extra = loadSettingsFile(readFileSync(join(dir, 'DUPLICATE_SETTING.settings.yaml'), 'utf8')).settings;
      assert.ok(errorCodes(addSettings(p, extra)).includes(code));
      return;
    }
    const diags = f.endsWith('.kgl.yaml')
      ? checkKglYaml(text)
      : convertText(text, f.endsWith('.cedar') ? 'cedar' : 'dogwood').diagnostics;
    assert.ok(errorCodes(diags).includes(code), `${f}: got ${errorCodes(diags).join(',')}`);
  });
}
