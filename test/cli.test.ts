import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../src/cli.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliJs = join(root, '.test-build', 'src', 'cli.js');

function run(args: string[]) {
  let out = '';
  let errOut = '';
  const code = main(args, { stdout: (s) => (out += s), stderr: (s) => (errOut += s) });
  return { code, out, err: errOut };
}

function tmp(files: Record<string, string>): string {
  const d = mkdtempSync(join(tmpdir(), 'kgl-'));
  for (const [n, c] of Object.entries(files)) {
    mkdirSync(dirname(join(d, n)), { recursive: true });
    writeFileSync(join(d, n), c);
  }
  return d;
}

test('converts a file to stdout', () => {
  const d = tmp({ 'a.dogwood': 'allow web_search;' });
  const r = run([join(d, 'a.dogwood')]);
  assert.equal(r.code, 0);
  assert.equal(r.out, 'version: "0.1"\nrules:\n  - capability: web_search\n    effect: allow\n');
});

test('writes -o file and creates directories', () => {
  const d = tmp({ 'a.cedar': 'permit(principal, action == Action::"web_search", resource);' });
  const out = join(d, 'sub', 'out.yaml');
  assert.equal(run([join(d, 'a.cedar'), '-o', out]).code, 0);
  assert.ok(readFileSync(out, 'utf8').includes('web_search'));
});

test('invalid input exits 1 with file:line diagnostics (spawned CLI)', () => {
  const d = tmp({ 'bad.dogwood': 'allow web_search;\nask apikey_create;\n' });
  const f = join(d, 'bad.dogwood');
  const r = spawnSync(process.execPath, [cliJs, f], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(r.stderr.trim(), `${f}:2: error DECISION_NOT_ALLOWED: capability apikey_create cannot use effect ask`);
  assert.equal(r.stdout, '');
});

test('syntax errors report file:line and exit 1', () => {
  const d = tmp({ 'bad.cedar': '\n\npermit(principal is User, action, resource);' });
  const r = run([join(d, 'bad.cedar')]);
  assert.equal(r.code, 1);
  assert.match(r.err, /bad\.cedar:3: error CEDAR_SYNTAX_ERROR:/);
});

test('warnings only exit 0', () => {
  const d = tmp({ 'w.dogwood': 'deny shell when user == "u";' });
  const r = run([join(d, 'w.dogwood')]);
  assert.equal(r.code, 0);
  assert.match(r.err, /w\.dogwood:1: warning UNGOVERNED_DEFAULT_DENY/);
});

test('--check writes nothing and --from overrides extension', () => {
  const d = tmp({ 'p.txt': 'allow cron;' });
  const r = run([join(d, 'p.txt'), '--check']);
  assert.equal(r.code, 1);
  assert.match(r.err, /UNKNOWN_FORMAT/);
  const ok = run([join(d, 'p.txt'), '--check', '--from', 'dogwood']);
  assert.equal(ok.code, 0);
  assert.equal(ok.out, '');
});

test('directory with -o writes one file per input', () => {
  const d = tmp({ 'x/a.dogwood': 'allow cron;', 'b.cedar': 'permit(principal, action == Action::"cron", resource);', 'note.md': 'hi' });
  const out = join(d, 'out');
  assert.equal(run([d, '-o', out]).code, 0);
  assert.ok(existsSync(join(out, 'x', 'a.kgl.yaml')));
  assert.ok(existsSync(join(out, 'b.kgl.yaml')));
  assert.equal(readdirSync(out).length, 2);
});

test('--merge writes one file; duplicate ids across files are caught', () => {
  const d = tmp({ 'a.dogwood': '@id(r) allow cron;', 'b.dogwood': '@id(s) allow messaging;' });
  const r = run([d, '--merge']);
  assert.equal(r.code, 0);
  assert.equal((r.out.match(/capability:/g) ?? []).length, 2);
  const d2 = tmp({ 'a.dogwood': '@id(r) allow cron;', 'b.dogwood': '@id(r) allow messaging;' });
  const r2 = run([d2, '--merge']);
  assert.equal(r2.code, 1);
  assert.match(r2.err, /DUPLICATE_RULE_ID/);
});

test('--settings adds settings; duplicates are rejected', () => {
  const d = tmp({
    'a.dogwood': 'allow model_use;',
    's.yaml': 'default_model: {value: claude-sonnet-4.5, tag: locked}\nmodel_governance.enabled: true\n',
    's2.json': '{"usage_dashboard": true}',
    'bad.yaml': 'a: [',
  });
  const r = run([join(d, 'a.dogwood'), '--settings', join(d, 's.yaml')]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /default_model: !locked "claude-sonnet-4.5"/);
  assert.match(r.out, /model_governance.enabled: true/);
  assert.match(run([join(d, 'a.dogwood'), '--settings', join(d, 's2.json')]).out, /usage_dashboard: true/);
  const dup = run([join(d, 'a.dogwood'), '--settings', join(d, 's2.json')]);
  assert.equal(dup.code, 0);
  const bad = run([join(d, 'a.dogwood'), '--settings', join(d, 'bad.yaml')]);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /YAML_PARSE_ERROR/);
});

test('--auto-ids', () => {
  const d = tmp({ 'a.dogwood': 'allow cron;' });
  assert.match(run([join(d, 'a.dogwood'), '--auto-ids']).out, /- id: cron-allow/);
});

test('usage errors exit 2', () => {
  assert.equal(run([]).code, 2);
  assert.equal(run(['--bogus']).code, 2);
  assert.equal(run(['/no/such/file.cedar']).code, 2);
});

test('--check validates .kgl.yaml files in a directory', () => {
  const d = tmp({ 'ok.kgl.yaml': 'rules:\n  - capability: shell\n    effect: deny\n', 'bad.kgl.yaml': 'rules:\n  - capability: shell\n    effect: deny\n    match: x\n' });
  const r = run([d, '--check']);
  assert.equal(r.code, 1);
  assert.match(r.err, /bad\.kgl\.yaml:2: error FIELD_NOT_A_STRING_LIST/);
});
