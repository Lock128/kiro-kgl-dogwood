import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCedar } from '../src/cedar.js';
import { printCondition } from '../src/ir.js';

test('permit and forbid map to allow and deny', () => {
  const { policy, diagnostics } = parseCedar(`
@id("a") permit(principal, action == Action::"shell", resource);
@id("b") forbid(principal, action == Action::"shell", resource == Resource::"rm *");
`);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(policy.rules.map((r) => [r.id, r.effect, r.capability, r.match]), [
    ['a', 'allow', 'shell', undefined],
    ['b', 'deny', 'shell', ['rm *']],
  ]);
});

test('@effect("ask") on permit gives ask; on forbid is an error', () => {
  assert.equal(parseCedar('@effect("ask") permit(principal, action == Action::"shell", resource);').policy.rules[0].effect, 'ask');
  const bad = parseCedar('@effect("ask") forbid(principal, action == Action::"shell", resource);');
  assert.equal(bad.diagnostics[0].code, 'CEDAR_SYNTAX_ERROR');
});

test('action sets expand to one rule per action with suffixed ids', () => {
  const { policy } = parseCedar('@id("x") permit(principal, action in [Action::"fs_read", Action::"fs_write"], resource);');
  assert.deepEqual(policy.rules.map((r) => [r.id, r.capability]), [
    ['x-fs-read', 'fs_read'],
    ['x-fs-write', 'fs_write'],
  ]);
});

test('action in group and bare action', () => {
  assert.equal(parseCedar('permit(principal, action in Action::"filesystem", resource);').policy.rules[0].capability, 'filesystem');
  assert.equal(parseCedar('permit(principal, action, resource);').policy.rules[0].capability, 'all');
});

test('principal scope, when and unless become one condition', () => {
  const { policy, diagnostics } = parseCedar(`
permit(principal in Group::"g", action == Action::"shell", resource)
when { principal != User::"u" || principal in Group::"h" }
unless { principal == User::"v" };`);
  assert.deepEqual(diagnostics, []);
  assert.equal(
    printCondition(policy.rules[0].when!),
    'groups in ["g"] && (user != "u" || groups in ["h"]) && !(user == "v")',
  );
});

test('unless on resource and @exclude map to exclude', () => {
  const { policy } = parseCedar(`
@exclude("c")
forbid(principal, action == Action::"fs_read", resource in [Resource::"a", Resource::"b"])
unless { resource == Resource::"d" || resource in [Resource::"e"] };`);
  assert.deepEqual(policy.rules[0].match, ['a', 'b']);
  assert.deepEqual(policy.rules[0].exclude, ['c', 'd', 'e']);
});

test('settings annotations', () => {
  const { policy, diagnostics } = parseCedar(`
@setting("default_model", "m") @locked("default_model")
@setting("usage_dashboard", "true")
@setting("credit_pool.usage_limit=5")`);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(policy.settings.map((s) => [s.key, s.value, s.tag]), [
    ['default_model', 'm', 'locked'],
    ['usage_dashboard', true, undefined],
    ['credit_pool.usage_limit', 5, undefined],
  ]);
});

test('unsupported constructs give errors with line numbers', () => {
  const cases: Array<[string, number]> = [
    ['permit(principal is User, action, resource);', 1],
    ['\n\npermit(principal, action == Action::"shell", resource) when { context.x == 1 };', 3],
    ['permit(principal, action == Action::"shell", resource) when { resource == Resource::"x" };', 1],
    ['permit(principal == Group::"g", action, resource);', 1],
    ['permit(principal, action, resource)', 1],
    ['@foo("x")', 1],
  ];
  for (const [src, line] of cases) {
    const { diagnostics } = parseCedar(src);
    assert.equal(diagnostics[0]?.code, 'CEDAR_SYNTAX_ERROR', src);
    assert.equal(diagnostics[0].line, line, src);
  }
});

test('unknown annotation is a warning', () => {
  const { diagnostics } = parseCedar('@foo("x") permit(principal, action, resource);');
  assert.equal(diagnostics[0].severity, 'warning');
});
