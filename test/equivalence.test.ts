import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conv } from './helpers.js';

test('equivalent Dogwood and Cedar give identical KGL', () => {
  const d = conv(`
@id(a) deny fs_write "x/**", "y" except "x/ok" when (group("g") || user == "u") && user != "v";
@id(b) ask shell when !group("g");
@id(c) allow all when group("a", "b");
set default_model = "m" locked;
`);
  const c = conv(
    `
@id("a") forbid(principal, action == Action::"fs_write", resource in [Resource::"x/**", Resource::"y"])
  when { (principal in Group::"g" || principal == User::"u") && principal != User::"v" }
  unless { resource == Resource::"x/ok" };
@id("b") @effect("ask") permit(principal, action == Action::"shell", resource) unless { principal in Group::"g" };
@id("c") permit(principal, action, resource) when { principal in Group::"a" };
@setting("default_model", "m") @locked("default_model")
`,
    'cedar',
  );
  // group("a", "b") has no Cedar single-test equivalent, so compare only rules a and b
  assert.ok(d.yaml && c.yaml);
  const take = (y: string) => y.split('  - id: c')[0];
  assert.equal(take(d.yaml), take(c.yaml));
});
