# Walkthrough: test the converter by hand

Run every command from the repository root. Each block was run as written.

## 1. Install and build

```sh
npm install
npm run build
```

Optional, to get `kgl-convert` on your PATH:

```sh
npm link
```

The rest of this guide uses `node dist/cli.js`. Swap in `kgl-convert` if you linked.

## 2. Convert an example

```sh
node dist/cli.js examples/engineering.dogwood
```

You should see KGL YAML starting with `version: "0.1"`, then `rules:` and `settings:`. Try the Cedar twin:

```sh
node dist/cli.js examples/engineering.cedar
```

## 3. Diff against the expected output

Each example has a checked-in expected file. Dogwood and Cedar must both match it:

```sh
for n in engineering lockdown settings-heavy; do
  node dist/cli.js examples/$n.dogwood | diff - examples/$n.kgl.yaml && echo "$n dogwood: identical"
  node dist/cli.js examples/$n.cedar   | diff - examples/$n.kgl.yaml && echo "$n cedar: identical"
done
```

Each line should say `identical` with no diff output. Warnings printed to stderr (for example `SANDBOX_NETWORK_DEFAULT_DENY` for `settings-heavy`) are expected, see [validation.md](validation.md).

The three scenarios:

| Example | Shows |
| --- | --- |
| `engineering` | Allow/deny/ask on models and shell, exclusions, `when` with groups and users, settings with `!locked` and `!replace` |
| `lockdown` | Binary capabilities, group-conditional rules, filesystem group, `permission_mode`, `network_egress` |
| `settings-heavy` | Many settings: reporting, logging, sandbox, tags, numeric and enum values |

## 4. Validate a whole folder

```sh
node dist/cli.js examples/ --check
echo "exit code: $?"
```

Expected: only warnings, and `exit code: 0`. Folders named `invalid` are skipped.

## 5. Write to files, or merge

```sh
node dist/cli.js examples/ -o out/
ls out
node dist/cli.js examples/ --merge -o out/all.kgl.yaml
```

The first command writes one `.kgl.yaml` per input into `out/`. Dogwood and Cedar twins have the same base name, so the later one overwrites the earlier one with identical content. The merge command fails with `DUPLICATE_SETTING` errors, because every example sets the same settings. Merge only files that do not overlap. For example, `lockdown` has no settings, so it merges cleanly with `engineering`, which does:

```sh
mkdir -p /tmp/parts
cp examples/lockdown.dogwood examples/engineering.dogwood /tmp/parts/
node dist/cli.js /tmp/parts --merge -o /tmp/merged.kgl.yaml
echo "exit code: $?"
```

Remove the sample output with `rm -rf out`.

## 6. Break something on purpose

`examples/invalid/` has one file per error code, named after the code.

```sh
node dist/cli.js examples/invalid/UNKNOWN_CAPABILITY.dogwood --check
echo "exit code: $?"
```

Expected:

```
examples/invalid/UNKNOWN_CAPABILITY.dogwood:1: error UNKNOWN_CAPABILITY: unknown capability "telepathy"
exit code: 1
```

More to try:

```sh
node dist/cli.js examples/invalid/DECISION_NOT_ALLOWED.dogwood --check
node dist/cli.js examples/invalid/POLICY_BOUNDARY_VIOLATION.dogwood --check
node dist/cli.js examples/invalid/CEDAR_SYNTAX_ERROR.cedar --check
node dist/cli.js examples/invalid/WHEN_PARSE_ERROR.kgl.yaml --check
node dist/cli.js examples/invalid/DUPLICATE_SETTING.dogwood --settings examples/invalid/DUPLICATE_SETTING.settings.yaml
node dist/cli.js examples/invalid/UNKNOWN_FORMAT.txt --check
node dist/cli.js examples/nope.dogwood; echo "exit code: $?"
```

The last command exits with 2 (file not found). To try your own mistake, copy an example, edit it, and run it through `--check`:

```sh
cp examples/engineering.dogwood /tmp/mine.dogwood
sed -i 's/^ask shell;/ask shel;/' /tmp/mine.dogwood
node dist/cli.js /tmp/mine.dogwood --check
```

## 7. Add settings from a file

```sh
printf 'sandbox.fs_mode:\n  value: block\n  tag: locked\n' > /tmp/settings.yaml
node dist/cli.js examples/lockdown.dogwood --settings /tmp/settings.yaml | tail -3
```

The output ends with `settings:` and `sandbox.fs_mode: !locked "block"`. Use `--settings` with a policy that has no `sandbox.fs_mode` of its own. A key present in both gives `DUPLICATE_SETTING`.

## 8. Run the automated tests

```sh
npm test
```

All tests should pass. They include golden tests that convert every example and compare with the checked-in `.kgl.yaml`, and a test that every file in `examples/invalid/` yields its named code.

After you change a `.dogwood` example on purpose, regenerate the expected files and review the diff:

```sh
npm run examples:regen
git diff examples/
```

`examples:regen` also fails if the `.cedar` twin no longer produces the same KGL.

## 9. Publish the output

1. Convert and check your policy:

   ```sh
   node dist/cli.js my-policy.dogwood -o my-policy.kgl.yaml
   ```

   Fix all errors. Read the warnings.
2. Replace every group and user id with a real id from your identity directory. The converter cannot check them (`UNKNOWN_GROUP`, `UNKNOWN_USER`).
3. Apply the file in one of two ways, as described in the [KGL documentation](https://kiro.dev/docs/enterprise/enterprise-management/kgl/):
   - Paste the YAML into the YAML view on the Controls page of the Kiro console.
   - Use the AWS CLI. The exact command is in the KGL documentation, so check it there rather than here.
4. Test with a user in each group before rolling out, because default deny and deny-wins can lock out users.

## Troubleshooting

- `command not found: kgl-convert`: use `node dist/cli.js`, or run `npm link` again after `npm run build`.
- `Cannot find module dist/cli.js`: run `npm run build`.
- Your real Dogwood syntax differs: see the assumption notice in the [README](../README.md) and edit `src/dogwood.ts`.
