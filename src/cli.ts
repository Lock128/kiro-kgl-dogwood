#!/usr/bin/env node
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { addSettings, checkKglYaml, finish, Format, loadSettingsFile, mergePolicies, parsePolicy } from './convert.js';
import { Diagnostic, hasErrors, Policy, Setting } from './ir.js';

export interface IO {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
}

const USAGE = `Usage: kgl-convert <input file|dir> [options]

Convert Cedar (.cedar) and Dogwood (.dogwood) policies to KGL YAML.

Options:
  -o, --output <path>     output file (single input) or directory (directory input)
      --from <format>     cedar | dogwood | auto (default: by file extension)
      --settings <file>   YAML or JSON file with KGL settings to add
      --check             validate only, write nothing (also checks *.kgl.yaml files)
      --auto-ids          generate ids for rules without one
      --merge             write all inputs as one KGL file
  -h, --help              show this help
`;

interface Args {
  input?: string;
  output?: string;
  from: 'cedar' | 'dogwood' | 'auto';
  settings?: string;
  check: boolean;
  autoIds: boolean;
  merge: boolean;
  help: boolean;
}

function parseArgs(argv: string[]): Args {
  const a: Args = { from: 'auto', check: false, autoIds: false, merge: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i];
    const need = () => {
      const n = argv[++i];
      if (n === undefined) throw new Error(`${v} needs a value`);
      return n;
    };
    if (v === '-o' || v === '--output') a.output = need();
    else if (v === '--from') {
      const f = need();
      if (f !== 'cedar' && f !== 'dogwood' && f !== 'auto') throw new Error(`--from must be cedar, dogwood or auto, found ${f}`);
      a.from = f;
    } else if (v === '--settings') a.settings = need();
    else if (v === '--check') a.check = true;
    else if (v === '--auto-ids') a.autoIds = true;
    else if (v === '--merge') a.merge = true;
    else if (v === '-h' || v === '--help') a.help = true;
    else if (v.startsWith('-')) throw new Error(`unknown option ${v}`);
    else if (a.input === undefined) a.input = v;
    else throw new Error(`unexpected argument ${v}`);
  }
  return a;
}

function formatOf(file: string, from: Args['from']): Format | 'kgl' | undefined {
  if (from !== 'auto') return from;
  if (file.endsWith('.kgl.yaml')) return 'kgl';
  const ext = extname(file);
  if (ext === '.cedar') return 'cedar';
  if (ext === '.dogwood') return 'dogwood';
  return undefined;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name === 'invalid' || name.startsWith('.')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

function report(io: IO, file: string, diags: Diagnostic[]): void {
  for (const d of diags) {
    io.stderr(`${file}:${d.line ?? 1}: ${d.severity} ${d.code}: ${d.message}\n`);
  }
}

export function main(argv: string[], io: IO): number {
  let args: Args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    io.stderr(`error: ${(e as Error).message}\n\n${USAGE}`);
    return 2;
  }
  if (args.help) {
    io.stdout(USAGE);
    return 0;
  }
  if (!args.input) {
    io.stderr(`error: no input given\n\n${USAGE}`);
    return 2;
  }

  let settings: Setting[] = [];
  let failed = false;
  if (args.settings) {
    try {
      const r = loadSettingsFile(readFileSync(args.settings, 'utf8'));
      settings = r.settings;
      report(io, args.settings, r.diagnostics);
      if (hasErrors(r.diagnostics)) return 1;
    } catch (e) {
      io.stderr(`error: cannot read ${args.settings}: ${(e as Error).message}\n`);
      return 2;
    }
  }

  let files: string[];
  const isDir = (() => {
    try {
      return statSync(args.input!).isDirectory();
    } catch (e) {
      return undefined;
    }
  })();
  if (isDir === undefined) {
    io.stderr(`error: cannot read ${args.input}\n`);
    return 2;
  }
  if (isDir) {
    files = walk(args.input).filter((f) => {
      const fmt = formatOf(f, 'auto');
      return fmt === 'cedar' || fmt === 'dogwood' || (fmt === 'kgl' && args.check);
    });
    if (files.length === 0) {
      io.stderr(`error: no .cedar or .dogwood files found in ${args.input}\n`);
      return 2;
    }
  } else files = [args.input];

  const policies: Policy[] = [];
  const outputs: Array<{ file: string; yaml: string }> = [];
  let settingsUsed = false;

  for (const file of files) {
    const fmt = formatOf(file, args.from);
    if (!fmt) {
      io.stderr(`${file}:1: error UNKNOWN_FORMAT: cannot tell the format from the extension; use --from cedar|dogwood\n`);
      failed = true;
      continue;
    }
    const text = readFileSync(file, 'utf8');
    if (fmt === 'kgl') {
      if (!args.check) {
        io.stderr(`${file}:1: error KGL_INPUT: KGL files can only be validated, use --check\n`);
        failed = true;
        continue;
      }
      const diags = checkKglYaml(text);
      report(io, file, diags);
      if (hasErrors(diags)) failed = true;
      continue;
    }
    const parsed = parsePolicy(text, fmt);
    const diags = [...parsed.diagnostics];
    if (settings.length && !args.merge && !settingsUsed) {
      // a settings file applies once: to the single input, or to the first file
      diags.push(...addSettings(parsed.policy, settings.map((s) => ({ ...s }))));
      settingsUsed = true;
    }
    if (hasErrors(diags)) {
      report(io, file, diags);
      failed = true;
      continue;
    }
    if (args.merge) {
      report(io, file, diags);
      policies.push(parsed.policy);
      continue;
    }
    const fin = finish(parsed.policy, { autoIds: args.autoIds });
    report(io, file, [...diags, ...fin.diagnostics]);
    if (fin.yaml === undefined) failed = true;
    else outputs.push({ file, yaml: fin.yaml });
  }

  if (args.merge && !failed) {
    const merged = mergePolicies(policies);
    const diags = [...merged.diagnostics, ...addSettings(merged.policy, settings.map((s) => ({ ...s })))];
    if (hasErrors(diags)) {
      report(io, args.input, diags);
      failed = true;
    } else {
      const fin = finish(merged.policy, { autoIds: args.autoIds });
      report(io, args.input, [...diags, ...fin.diagnostics]);
      if (fin.yaml === undefined) failed = true;
      else outputs.push({ file: args.input, yaml: fin.yaml });
    }
  }

  if (failed) return 1;
  if (args.check) return 0;

  // Output
  if (!args.output) {
    outputs.forEach((o, idx) => {
      if (outputs.length > 1) io.stdout(`${idx ? '---\n' : ''}# ${o.file}\n`);
      io.stdout(o.yaml);
    });
    return 0;
  }
  try {
    if (isDir && !args.merge) {
      const root = resolve(args.input);
      for (const o of outputs) {
        const rel = relative(root, resolve(o.file));
        const name = join(args.output, dirname(rel), `${basename(rel, extname(rel))}.kgl.yaml`);
        mkdirSync(dirname(name), { recursive: true });
        writeFileSync(name, o.yaml);
      }
    } else {
      mkdirSync(dirname(resolve(args.output)), { recursive: true });
      writeFileSync(args.output, outputs[0].yaml);
    }
  } catch (e) {
    io.stderr(`error: cannot write output: ${(e as Error).message}\n`);
    return 2;
  }
  return 0;
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(resolve(entry)).href) {
  process.exitCode = main(process.argv.slice(2), {
    stdout: (s) => process.stdout.write(s),
    stderr: (s) => process.stderr.write(s),
  });
}
