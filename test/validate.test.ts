import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkKglYaml } from '../src/convert.js';
import { codes, conv, errorCodes } from './helpers.js';

function expectError(src: string, code: string) {
  const r = conv(src);
  assert.ok(errorCodes(r.diagnostics).includes(code), `${code} expected, got ${JSON.stringify(r.diagnostics)}`);
  assert.equal(r.yaml, undefined);
  return r;
}

test('UNKNOWN_CAPABILITY', () => {
  const r = expectError('allow shel;', 'UNKNOWN_CAPABILITY');
  assert.equal(r.diagnostics[0].line, 1);
});
test('UNKNOWN_SETTING', () => { expectError('set default_modle = "x";', 'UNKNOWN_SETTING'); });
test('DECISION_NOT_ALLOWED', () => { expectError('ask model_use "claude-*";', 'DECISION_NOT_ALLOWED'); });
test('BINARY_CAPABILITY_SCOPED', () => {
  expectError('deny web_search "x";', 'BINARY_CAPABILITY_SCOPED');
  expectError('deny cron except "x";', 'BINARY_CAPABILITY_SCOPED');
});
test('FIELD_NOT_A_STRING_LIST (hand-written YAML)', () => {
  const d = checkKglYaml('rules:\n  - capability: shell\n    effect: deny\n    match: "rm *"\n');
  assert.deepEqual(codes(d), ['FIELD_NOT_A_STRING_LIST']);
  assert.equal(d[0].line, 2);
});
test('YAML_PARSE_ERROR', () => {
  assert.equal(checkKglYaml('rules: [\n').find((d) => d.severity === 'error')?.code, 'YAML_PARSE_ERROR');
  assert.equal(checkKglYaml('- a\n- b\n')[0].code, 'YAML_PARSE_ERROR');
});
test('WHEN_PARSE_ERROR (YAML: unquoted and bad syntax)', () => {
  assert.deepEqual(errorCodes(checkKglYaml('rules:\n  - capability: shell\n    effect: allow\n    when: groups in ["a"]\n')), ['WHEN_PARSE_ERROR']);
  assert.deepEqual(errorCodes(checkKglYaml("rules:\n  - capability: shell\n    effect: allow\n    when: 'groups of [\"a\"]'\n")), ['WHEN_PARSE_ERROR']);
  assert.deepEqual(errorCodes(checkKglYaml("rules:\n  - capability: shell\n    effect: allow\n    when: 'groups in [\"a\"] && user != \"b\"'\n")), []);
});
test('WHEN_PARSE_ERROR (empty group list never printable, so check via YAML)', () => {
  assert.deepEqual(errorCodes(checkKglYaml("rules:\n  - capability: shell\n    effect: allow\n    when: 'groups in []'\n")), ['WHEN_PARSE_ERROR']);
});
test('POLICY_BOUNDARY_VIOLATION: no allowing rule', () => {
  expectError('set default_model = "claude-sonnet-4.5";', 'POLICY_BOUNDARY_VIOLATION');
  expectError('allow model_use "gpt-*";\nset default_model = "claude-sonnet-4.5";', 'POLICY_BOUNDARY_VIOLATION');
});
test('POLICY_BOUNDARY_VIOLATION: unconditional deny, allow via all, exclude', () => {
  expectError('allow model_use;\ndeny model_use "claude-*";\nset default_model = "claude-sonnet-4.5";', 'POLICY_BOUNDARY_VIOLATION');
  expectError('allow model_use "claude-*" except "claude-sonnet-*";\nset default_model = "claude-sonnet-4.5";', 'POLICY_BOUNDARY_VIOLATION');
  const ok = conv('allow all;\nset default_model = "claude-sonnet-4.5";');
  assert.deepEqual(errorCodes(ok.diagnostics), []);
});
test('POLICY_BOUNDARY_CONDITIONAL is a warning', () => {
  const r = conv('allow model_use "claude-*" when group("g");\nset default_model = "claude-sonnet-4.5";');
  assert.ok(codes(r.diagnostics).includes('POLICY_BOUNDARY_CONDITIONAL'));
  assert.ok(r.yaml);
  const r2 = conv('allow model_use;\ndeny model_use "claude-opus-*" when group("g");\nset default_model = "claude-opus-4";');
  assert.ok(codes(r2.diagnostics).includes('POLICY_BOUNDARY_CONDITIONAL'));
  assert.ok(r2.yaml);
});
test('SETTING_REQUIREMENT_MISSING', () => {
  expectError('set prompt_logging.enabled = true;', 'SETTING_REQUIREMENT_MISSING');
  expectError('set user_activity_report.csv_export = true;', 'SETTING_REQUIREMENT_MISSING');
  expectError('set user_activity_report.otel_export = true;', 'SETTING_REQUIREMENT_MISSING');
  assert.deepEqual(errorCodes(conv('set prompt_logging.enabled = false;').diagnostics), []);
});
test('rule ids: invalid and duplicate', () => {
  expectError('@id(Bad_Id) allow shell;', 'INVALID_RULE_ID');
  expectError('@id(a) allow shell;\n@id(a) deny shell;', 'DUPLICATE_RULE_ID');
});
test('invalid enum and type values', () => {
  expectError('set sandbox.fs_mode = maybe;', 'INVALID_SETTING_VALUE');
  expectError('set usage_dashboard = "yes";', 'INVALID_SETTING_VALUE');
  expectError('set crew_sandbox_min_level = loose;', 'INVALID_SETTING_VALUE');
});
test('invalid tag usage', () => {
  expectError('set usage_dashboard = true replace;', 'INVALID_TAG');
  expectError('set credit_pool.usage_limit = 5 locked;', 'INVALID_TAG');
  assert.deepEqual(errorCodes(conv('set default_model = "auto" locked;').diagnostics), []);
});
test('warnings: ungoverned default deny and sandbox_network', () => {
  const a = conv('deny shell when user == "u";');
  assert.ok(codes(a.diagnostics).includes('UNGOVERNED_DEFAULT_DENY'));
  assert.ok(a.yaml);
  const b = conv('deny shell when user == "u";\nask shell;');
  assert.ok(!codes(b.diagnostics).includes('UNGOVERNED_DEFAULT_DENY'));
  const c = conv('allow sandbox_network "*.example.com" when group("g");');
  assert.ok(codes(c.diagnostics).includes('SANDBOX_NETWORK_DEFAULT_DENY'));
  const d = conv('allow all;');
  assert.ok(codes(d.diagnostics).includes('SANDBOX_NETWORK_DEFAULT_DENY'));
});
test('model_use rules without model_governance warn', () => {
  assert.ok(codes(conv('allow model_use;').diagnostics).includes('MODEL_GOVERNANCE_DISABLED'));
  assert.ok(!codes(conv('allow model_use;\nset model_governance.enabled = true;').diagnostics).includes('MODEL_GOVERNANCE_DISABLED'));
});
