# kgl-convert

Write policies in Dogwood or Cedar, then convert them to [KGL](https://kiro.dev/docs/enterprise/enterprise-management/kgl/) (Kiro Governance Language) YAML. The converter also validates the result locally against the KGL rules, so most mistakes show up before you paste anything into the Kiro Controls page.

> **ASSUMPTION: the Dogwood syntax is not official.**
> No public Dogwood specification could be found when this tool was written. The Dogwood grammar in this repository (see [docs/dogwood.md](docs/dogwood.md)) is an invented, documented assumption. It is meant to be corrected by you. If your real Dogwood syntax differs, only `src/dogwood.ts` (about 180 lines) needs to change. The Cedar support and the KGL output do not depend on it.

## Install

Requires Node.js 20 or newer.

```sh
npm install
npm run build
npm link          # optional: puts `kgl-convert` on your PATH
```

Without `npm link`, replace `kgl-convert` with `node dist/cli.js` in every command below.

## Quick start

```sh
# Dogwood to KGL on stdout
kgl-convert examples/engineering.dogwood

# Cedar to KGL file
kgl-convert examples/engineering.cedar -o out/engineering.kgl.yaml

# Validate only, no output
kgl-convert examples/ --check
```

Equivalent Dogwood and Cedar inputs produce identical KGL. The `examples/` folder has three scenarios, each as `NAME.dogwood`, `NAME.cedar` and the checked-in expected `NAME.kgl.yaml`.

## Command line

```
kgl-convert <file|dir> [-o <path>] [--from cedar|dogwood|auto] [--settings <file>]
            [--check] [--auto-ids] [--merge]
```

| Option | Meaning |
| --- | --- |
| `-o, --output` | Output file (single input) or directory (directory input). Default is stdout. |
| `--from` | Force the input format. Default `auto` uses the extension (`.cedar`, `.dogwood`). |
| `--settings` | YAML or JSON file of KGL settings to add. |
| `--check` | Validate only. Also validates hand-written `*.kgl.yaml` files. |
| `--auto-ids` | Generate rule ids (`<capability>-<effect>`) for rules without one. |
| `--merge` | Combine all inputs into one KGL file. |

Diagnostics go to stderr as `file:line: severity CODE: message`. Exit code 0 means success (warnings allowed), 1 means validation or syntax errors, 2 means usage or file errors. Directory input skips folders named `invalid`.

## Documentation

- [docs/walkthrough.md](docs/walkthrough.md): hands-on guide to test everything and publish the output
- [docs/dogwood.md](docs/dogwood.md): the assumed Dogwood grammar and its KGL mapping
- [docs/cedar.md](docs/cedar.md): the supported Cedar subset and mapping tables
- [docs/validation.md](docs/validation.md): every diagnostic code, exit codes, KGL gotchas

## Development

```sh
npm run build          # compile src/ to dist/
npm test               # unit, CLI and golden tests (examples/)
npm run examples:regen # rewrite examples/*.kgl.yaml from the .dogwood files, checking the .cedar twins match
```

Pipeline: parser (`src/dogwood.ts` or `src/cedar.ts`) to a shared IR (`src/ir.ts`), then `src/validate.ts`, then `src/emit.ts`.

## Limits

- The validator cannot check that group and user ids exist (`UNKNOWN_GROUP`, `UNKNOWN_USER`). That needs your identity directory. Use real ids.
- The capability and setting catalog (`src/catalog.ts`) reflects the KGL documentation at the time of writing. If KGL adds capabilities or settings, update it.
