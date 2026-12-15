import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'yaml';
import { checkKglYaml, finish } from '../src/convert.js';
import { parseDogwood } from '../src/dogwood.js';
import { conv } from './helpers.js';

test('emits docs-style YAML', () => {
  const r = conv(`@id(x) deny shell "rm *" except "rm -i *" when user == "u";
set default_model = "claude-sonnet-4.5" locked;
set sandbox.network_mode = default_blocked locked;
set crew_sandbox_min_level = strict;
allow model_use;
`);
  assert.equal(
    r.yaml,
    `version: "0.1"
rules:
  - id: x
    capability: shell
    effect: deny
    match: ["rm *"]
    exclude: ["rm -i *"]
    when: 'user == "u"'
  - capability: model_use
    effect: allow
settings:
  default_model: !locked "claude-sonnet-4.5"
  sandbox.network_mode: !locked "default_blocked"
  crew_sandbox_min_level: strict
`,
  );
});

test('emitted YAML passes the YAML checker and keeps tags', () => {
  const r = conv('allow model_use;\nset default_model = "a" replace;\nset model_governance.enabled = true;');
  assert.deepEqual(checkKglYaml(r.yaml!), []);
  assert.ok(r.yaml!.includes('default_model: !replace "a"'));
});

test('emitted YAML is plain YAML for other tools', () => {
  const r = conv('allow shell "a b" when !group("g");');
  const data = parse(r.yaml!, { customTags: [] , logLevel: 'silent' });
  assert.equal(data.rules[0].when, '!(groups in ["g"])');
});

test('auto ids are generated and deduplicated', () => {
  const { policy } = parseDogwood('@id(shell-deny) allow shell;\ndeny shell;\ndeny shell;\nask fs_read;');
  const r = finish(policy, { autoIds: true });
  assert.deepEqual(policy.rules.map((x) => x.id), ['shell-deny', 'shell-deny-2', 'shell-deny-3', 'fs-read-ask']);
  assert.ok(r.yaml);
});

test('strings with quotes are escaped', () => {
  const r = conv('deny shell "echo \\"hi\\"";');
  assert.ok(r.yaml!.includes('match: ["echo \\"hi\\""]'));
});
