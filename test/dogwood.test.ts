import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDogwood } from '../src/dogwood.js';
import { printCondition } from '../src/ir.js';

test('parses a rule with match, except and when', () => {
  const { policy, diagnostics } = parseDogwood(
    '@id(r1) deny fs_read "a", "b" except "c" when group("g") && user != "u";',
  );
  assert.deepEqual(diagnostics, []);
  const r = policy.rules[0];
  assert.equal(r.id, 'r1');
  assert.equal(r.effect, 'deny');
  assert.deepEqual(r.match, ['a', 'b']);
  assert.deepEqual(r.exclude, ['c']);
  assert.equal(printCondition(r.when!), 'groups in ["g"] && user != "u"');
});

test('parses settings, tags, comments and header', () => {
  const { policy, diagnostics } = parseDogwood(`# c
version "0.1";
metadata name = "x";
set default_model = "m" replace; # trailing
set usage_dashboard = true;
set sandbox.fs_mode = block locked;
`);
  assert.deepEqual(diagnostics, []);
  assert.equal(policy.version, '0.1');
  assert.deepEqual(policy.metadata, { name: 'x' });
  assert.deepEqual(
    policy.settings.map((s) => [s.key, s.value, s.tag]),
    [
      ['default_model', 'm', 'replace'],
      ['usage_dashboard', true, undefined],
      ['sandbox.fs_mode', 'block', 'locked'],
    ],
  );
});

test('condition precedence and parentheses', () => {
  const { policy } = parseDogwood('allow shell when group("a") || group("b") && !(user == "u" || group("c"));');
  assert.equal(
    printCondition(policy.rules[0].when!),
    'groups in ["a"] || groups in ["b"] && !(user == "u" || groups in ["c"])',
  );
});

test('syntax errors carry line numbers and later statements still parse', () => {
  const { policy, diagnostics } = parseDogwood('allow shell;\n\nallow shell when ;\nfrobnicate x;\nallow cron;\n');
  assert.equal(policy.rules.length, 2);
  assert.deepEqual(
    diagnostics.map((d) => [d.code, d.line]),
    [
      ['DOGWOOD_SYNTAX_ERROR', 3],
      ['DOGWOOD_SYNTAX_ERROR', 4],
    ],
  );
});

test('missing semicolon and unterminated string are reported', () => {
  assert.equal(parseDogwood('allow shell').diagnostics[0].message, "missing ';' at end of statement");
  assert.equal(parseDogwood('allow shell "x;').diagnostics[0].message, 'unterminated string');
});

test('duplicate setting is an error', () => {
  const { diagnostics } = parseDogwood('set usage_dashboard = true;\nset usage_dashboard = false;');
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].line, 2);
});
