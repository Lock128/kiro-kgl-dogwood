# Validation and diagnostics

Every conversion parses the input, validates the result against KGL rules, and only writes YAML when there are no errors. `--check` runs the same steps without writing output. `--check` also validates hand-written `*.kgl.yaml` files.

## Output format and exit codes

Diagnostics go to stderr, one per line:

```
file:line: severity CODE: message
examples/invalid/UNKNOWN_CAPABILITY.dogwood:1: error UNKNOWN_CAPABILITY: unknown capability "telepathy"
```

For converted files the line is the line in the Dogwood or Cedar source. For `*.kgl.yaml` it is the line of the rule.

| Exit code | Meaning |
| --- | --- |
| 0 | Success. Warnings may have been printed. |
| 1 | At least one error. No KGL is written for the failing input. |
| 2 | Usage or I/O problem (bad option, file not found, cannot write output). |

## Error codes

The first group are the KGL error codes. Each is covered by a test and an example in `examples/invalid/`, named after the code.

| Code | Triggered when |
| --- | --- |
| `YAML_PARSE_ERROR` | A `*.kgl.yaml` or `--settings` file is not valid YAML or has the wrong overall shape. |
| `UNKNOWN_CAPABILITY` | `capability` is not a KGL capability or group (`all`, `builtin`, `filesystem`). |
| `UNKNOWN_SETTING` | A settings key is not a known KGL setting. |
| `DECISION_NOT_ALLOWED` | `ask` on a capability that cannot ask (for example `model_use`, `network_egress`, `browser_use`). |
| `BINARY_CAPABILITY_SCOPED` | `match` or `exclude` on a capability that takes none (for example `web_search`, `apikey_create`, `browser_use`). |
| `FIELD_NOT_A_STRING_LIST` | `match` or `exclude` is not a list of strings (for example `match: "x"`). |
| `WHEN_PARSE_ERROR` | `when` is not a single-quoted string, or does not parse with the KGL expression grammar. |
| `POLICY_BOUNDARY_VIOLATION` | `default_model` is denied by an unconditional deny, or no `model_use`/`all` rule allows it. `default_model: auto` is not checked. |
| `SETTING_REQUIREMENT_MISSING` | `prompt_logging.enabled: true` without `prompt_logging.destination`; `user_activity_report.csv_export: true` without `csv_destination`; `otel_export: true` without `otel_secret_arn`. |

Additional errors from this tool:

| Code | Triggered when |
| --- | --- |
| `DOGWOOD_SYNTAX_ERROR` | The Dogwood file does not match the [assumed grammar](dogwood.md), including a setting written twice in one file. |
| `CEDAR_SYNTAX_ERROR` | Unsupported or malformed Cedar, see [cedar.md](cedar.md). Also `@locked`/`@replace` without a matching `@setting`. |
| `INVALID_RULE_ID` | A rule id has characters other than lower-case letters, digits and hyphens. |
| `DUPLICATE_RULE_ID` | Two rules share an id. |
| `DUPLICATE_SETTING` | The same setting comes from the policy file and from `--settings`, or from two merged files. |
| `INVALID_EFFECT` | `effect` is not `allow`, `deny` or `ask`. |
| `INVALID_SETTING_VALUE` | Wrong type (boolean, number, string) or a value outside the allowed enum. |
| `INVALID_TAG` | `!locked` on `credit_pool.usage_limit`, `!replace` on anything except `default_model`, or an unknown tag. |
| `UNKNOWN_FORMAT` | The file extension is not `.cedar` or `.dogwood` and `--from` was not given. |

## Warnings

Warnings do not change the exit code.

| Code | Meaning |
| --- | --- |
| `UNGOVERNED_DEFAULT_DENY` | A rule with `when` on `fs_read`, `fs_write`, `shell`, `web_search`, `web_fetch` or `mcp` turns on default deny for everyone on the profile, including users the `when` does not match. Add an unconditional `allow` or `ask` rule for everyone else. |
| `SANDBOX_NETWORK_DEFAULT_DENY` | Any rule naming `sandbox_network`, directly or through `all` or `builtin`, turns on profile-wide default deny for it. |
| `MODEL_GOVERNANCE_DISABLED` | `model_use` rules exist but `model_governance.enabled` is not `true`, so they have no effect. |
| `GROUP_ASK_PARTIAL` | `ask` on a group (`all`, `builtin`) also covers capabilities that cannot ask. |
| `POLICY_BOUNDARY_CONDITIONAL` | A rule with `when` decides whether some users may use `default_model`. |
| `CEDAR_UNKNOWN_ANNOTATION` | An unknown Cedar annotation was ignored. |

## What is not checked locally

- `UNKNOWN_GROUP` and `UNKNOWN_USER`. The ids in `group(...)`, `user(...)`, `principal in Group::"..."` are not looked up, because that needs your identity directory. A wrong id is only reported when the policy is applied in Kiro.
- Whether a glob pattern does what you intend. Patterns are passed through unchanged. The only pattern logic is the `default_model` boundary check, which treats `*` as any text.
- Whether the S3 bucket, secret ARN or endpoint settings exist.
- Capabilities and settings added to KGL after `src/catalog.ts` was written.

## KGL semantics gotchas

- **Default deny.** Capabilities that the client normally governs itself (`fs_read`, `fs_write`, `shell`, `web_search`, `web_fetch`, `mcp`) switch to default deny for the whole profile as soon as any rule names them, even a rule whose `when` matches nobody. Capabilities such as `model_use` and `network_egress` have default deny from the start.
- **Deny wins.** If an `allow` and a `deny` both match, deny takes effect. Use `exclude` or a `when` on the deny to carve out exceptions.
- **Misspelled optional fields.** A misspelled optional field name in a rule is not necessarily rejected, so the rule can silently do more than you meant. Review the emitted YAML. The converter only emits known fields, so the risk applies to hand-written KGL. `--check` does not detect misspelled field names.
- **`when` must be single-quoted** in YAML. Unquoted `when` gives `WHEN_PARSE_ERROR`. The converter always quotes it.
- **Boundary check.** `default_model` must be allowed by the policy, otherwise the profile's own default is unusable.
