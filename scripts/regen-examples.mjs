// Regenerate examples/*.kgl.yaml from the Dogwood sources and check that the
// Cedar twin (same base name) produces identical output.
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { convertText } from '../dist/convert.js';

const dir = new URL('../examples/', import.meta.url).pathname;
let failed = false;
for (const f of readdirSync(dir).filter((n) => n.endsWith('.dogwood')).sort()) {
  const base = f.replace(/\.dogwood$/, '');
  const d = convertText(readFileSync(join(dir, f), 'utf8'), 'dogwood');
  if (d.yaml === undefined) {
    console.error(`${f}: conversion failed`, d.diagnostics);
    failed = true;
    continue;
  }
  writeFileSync(join(dir, `${base}.kgl.yaml`), d.yaml);
  console.log(`wrote examples/${base}.kgl.yaml`);
  const cedarFile = join(dir, `${base}.cedar`);
  if (existsSync(cedarFile)) {
    const c = convertText(readFileSync(cedarFile, 'utf8'), 'cedar');
    if (c.yaml !== d.yaml) {
      console.error(`${base}.cedar and ${f} produce different KGL`);
      failed = true;
    }
  }
}
process.exitCode = failed ? 1 : 0;
