# Dogwood syntax (assumed)

> **ASSUMPTION.** No authoritative Dogwood specification was found. Everything on this page describes the syntax this converter accepts, which was designed to map cleanly onto KGL. If your real Dogwood differs, edit `src/dogwood.ts` and this page. Please correct anything that does not match your language.

## Overview

A Dogwood file is a list of statements. Every statement ends with `;`. Comments start with `#` and run to the end of the line. Whitespace and line breaks are free.

```
# comment
version "0.1";
metadata name = "Engineering";

@id(shell-deny-destructive)
deny shell "rm -rf *", "sudo *" except "sudo -l" when !group("admins-id");

set default_model = "claude-sonnet-4.5" replace;
```

## Grammar

```
file       = { statement ";" }
statement  = version | metadata | setting | rule

version    = "version" STRING
metadata   = "metadata" IDENT "=" STRING
setting    = "set" KEY "=" value [ "locked" | "replace" ]
rule       = [ "@id" "(" ( IDENT | STRING ) ")" ]
             ( "allow" | "deny" | "ask" ) CAPABILITY
             [ STRING { "," STRING } ]
             [ "except" STRING { "," STRING } ]
             [ "when" cond ]

cond       = and { "||" and }
and        = unary { "&&" unary }
unary      = "!" unary | "(" cond ")" | test
test       = "group" "(" STRING { "," STRING } ")"
           | "user" "(" STRING ")"
           | "user" ( "==" | "!=" ) STRING

value      = STRING | NUMBER | "true" | "false" | WORD
KEY, CAPABILITY, IDENT = letters, digits, "_", "-", ".", "/"
```

`group` and `user` ids are the real ids from your Kiro identity directory, in double quotes.

## Mapping to KGL

| Dogwood | KGL |
| --- | --- |
| `version "0.1";` | `version: "0.1"` (default `"0.1"` when omitted) |
| `metadata name = "x";` | `metadata:` map |
| `@id(foo)` | `id: foo` (lower-case letters, digits, hyphens only) |
| `allow` / `deny` / `ask` | `effect: allow` / `deny` / `ask` |
| capability word | `capability:` (a KGL capability or one of the groups `all`, `builtin`, `filesystem`) |
| `"a", "b"` after the capability | `match: ["a", "b"]` |
| `except "c"` | `exclude: ["c"]` |
| `when group("g")` | `when: 'groups in ["g"]'` |
| `group("a", "b")` | `groups in ["a", "b"]` (member of any of them) |
| `user("u")` or `user == "u"` | `user == "u"` |
| `user != "u"` | `user != "u"` |
| `!`, `&&`, `\|\|`, parentheses | the same operators in the `when` string |
| `set key = value;` | entry under `settings:` |
| `... locked` / `... replace` | `!locked` / `!replace` tag on the setting |

Rules keep their order. The emitted `when` is always a single-quoted YAML string, as KGL requires.

## Settings

`set <key> = <value>;` with an optional trailing `locked` or `replace`.

- Strings are quoted: `set prompt_logging.destination = "s3://bucket/";`
- Booleans and numbers are bare: `set model_governance.enabled = true;`, `set credit_pool.usage_limit = 500;`
- Enum values may be bare words: `set sandbox.fs_mode = block;`. A value with a slash must be quoted: `"http/protobuf"`.
- `locked` is allowed on every setting except `credit_pool.usage_limit`. `replace` is allowed on `default_model` only.
- A key set twice is a syntax error.

The list of valid keys and values is in `src/catalog.ts`. Unknown keys give `UNKNOWN_SETTING`.

## Worked example

Dogwood:

```
@id(git-push-ask)
ask shell "git push *" when !group("release-managers-id") && user != "bot-user-id";
```

KGL:

```yaml
- id: git-push-ask
  capability: shell
  effect: ask
  match: ["git push *"]
  when: '!(groups in ["release-managers-id"]) && user != "bot-user-id"'
```

See `examples/*.dogwood` for full files and `examples/*.kgl.yaml` for the expected output.

## Error behaviour

Syntax problems give `DOGWOOD_SYNTAX_ERROR` with the line number. After parsing, the shared validator runs. See [validation.md](validation.md).
