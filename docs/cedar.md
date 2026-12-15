# Cedar support

The converter reads a subset of [Cedar](https://www.cedarpolicy.com/) and maps it onto KGL. Comments use `//`. Each policy ends with `;`.

## Shape of a supported policy

```
@id("rule-id")                     // optional, becomes the KGL id
@effect("ask")                     // optional, permit becomes ask
@exclude("pattern")                // optional, becomes exclude
permit (
  principal [== User::"id" | in Group::"id"],
  action    [== Action::"cap" | in [Action::"a", Action::"b"] | in Action::"group"],
  resource  [== Resource::"pattern" | in [Resource::"p1", Resource::"p2"]]
)
when   { <principal tests> }
unless { <principal tests> | <resource tests> };
```

## Mapping

| Cedar | KGL |
| --- | --- |
| `permit` | `effect: allow` |
| `forbid` | `effect: deny` |
| `permit` with `@effect("ask")` | `effect: ask` |
| `action == Action::"shell"` | `capability: shell` |
| `action` with no constraint | `capability: all` |
| `action in [Action::"fs_read", Action::"fs_write"]` | one KGL rule per action, id suffixed `-fs-read`, `-fs-write` |
| `action in Action::"filesystem"` | `capability: filesystem` (KGL group) |
| `resource == Resource::"p"` or `resource in [...]` | `match: [...]` |
| `resource` with no constraint | no `match` |
| `unless { resource == Resource::"p" }` | `exclude: ["p"]` |
| `@exclude("p")` | `exclude: ["p"]` |
| `principal in Group::"g"` (scope) | `when: 'groups in ["g"]'` |
| `principal == User::"u"` (scope) | `when: 'user == "u"'` |
| `when { principal in Group::"g" }` | `groups in ["g"]` |
| `when { principal == User::"u" }` / `!=` | `user == "u"` / `user != "u"` |
| `&&`, `\|\|`, `!`, parentheses | same operators |
| `unless { <principal test> }` | negated: `!(...)` |
| several conditions (scope, `when`, `unless`) | joined with `&&` |

The `Action`, `Group`, `User` and `Resource` entity types are fixed. Entity ids are plain strings, so a group id is the real KGL group id.

## Settings convention

Cedar has no settings, so the converter reads them from annotations on any statement. A statement that has only annotations (no `permit` or `forbid`) is fine. Put them at the end of the file:

```
@setting("default_model", "claude-sonnet-4.5") @replace("default_model")
@setting("sandbox.fs_mode", "block") @locked("sandbox.fs_mode")
@setting("prompt_logging.enabled=true")
```

- `@setting("key", "value")` or `@setting("key=value")`. Values are written as strings; booleans (`"true"`) and numbers (`"500"`) are converted using the setting's type.
- `@locked("key")` and `@replace("key")` add the `!locked` or `!replace` tag. They must refer to a `@setting` in the same file.

Alternative: put settings in a YAML or JSON file and pass `--settings settings.yaml`:

```yaml
default_model:
  value: claude-sonnet-4.5
  tag: replace
sandbox.fs_mode:
  value: block
  tag: locked
model_governance.enabled: true
```

A key may come from only one place. Setting it twice gives `DUPLICATE_SETTING`.

## Unsupported constructs

These produce `CEDAR_SYNTAX_ERROR` with a line number, for example `context.hour > 9` gives "unexpected character".

- `context` and attribute access (`principal.department`, `resource.owner`, `has`, `like`, `.contains()`)
- `principal in [ ... ]` lists (use `||` between several `principal in Group::"id"` tests)
- `principal` tests in the policy scope other than `==` and `in`
- resource tests inside `when`, and mixed or negated resource tests inside `unless`
- `@effect` values other than `"ask"`, and `@effect("ask")` on `forbid`
- entity types other than `Action`, `Group`, `User`, `Resource`
- templates (`?principal`), schemas, and policy sets in JSON

Unknown annotations are ignored with the warning `CEDAR_UNKNOWN_ANNOTATION`. `@description` is ignored silently.

## Example

```
@id("secrets-deny")
forbid (principal, action == Action::"fs_read", resource == Resource::"**/.env")
unless { resource == Resource::"**/.env.example" };
```

becomes

```yaml
- id: secrets-deny
  capability: fs_read
  effect: deny
  match: ["**/.env"]
  exclude: ["**/.env.example"]
```
