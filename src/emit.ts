import { Document, Scalar, YAMLSeq } from 'yaml';
import { settingInfo } from './catalog.js';
import { Policy, printCondition } from './ir.js';

function quoted(v: string, type: 'QUOTE_DOUBLE' | 'QUOTE_SINGLE' = 'QUOTE_DOUBLE'): Scalar {
  const s = new Scalar(v);
  s.type = type;
  return s;
}

function list(items: string[]): YAMLSeq {
  const seq = new YAMLSeq();
  seq.flow = true;
  for (const i of items) seq.items.push(quoted(i));
  return seq;
}

/** Generate ids for rules that have none: <capability>-<effect>, with a counter on repeats. */
export function applyAutoIds(p: Policy): void {
  const used = new Set(p.rules.map((r) => r.id).filter(Boolean) as string[]);
  for (const r of p.rules) {
    if (r.id) continue;
    const base = `${r.capability.replace(/_/g, '-')}-${r.effect}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    r.id = id;
  }
}

export function emitKgl(p: Policy): string {
  const doc = new Document();
  const root: Record<string, unknown> = { version: quoted(p.version ?? '0.1') };
  if (p.metadata && Object.keys(p.metadata).length) {
    root.metadata = Object.fromEntries(Object.entries(p.metadata).map(([k, v]) => [k, quoted(v)]));
  }
  if (p.rules.length) {
    root.rules = p.rules.map((r) => {
      const o: Record<string, unknown> = {};
      if (r.id !== undefined) o.id = r.id;
      o.capability = r.capability;
      o.effect = r.effect;
      if (r.match) o.match = list(r.match);
      if (r.exclude) o.exclude = list(r.exclude);
      if (r.when) o.when = quoted(printCondition(r.when), 'QUOTE_SINGLE');
      return o;
    });
  }
  if (p.settings.length) {
    const settings: Record<string, unknown> = {};
    for (const s of p.settings) {
      const info = settingInfo(s.key);
      let node: unknown = s.value;
      if (typeof s.value === 'string') {
        const sc = new Scalar(s.value);
        sc.type = info?.type === 'enum' && info.bare ? 'PLAIN' : 'QUOTE_DOUBLE';
        node = sc;
      } else {
        node = new Scalar(s.value);
      }
      if (s.tag) (node as Scalar).tag = `!${s.tag}`;
      settings[s.key] = node;
    }
    root.settings = settings;
  }
  doc.contents = doc.createNode(root);
  return doc.toString({ lineWidth: 0, flowCollectionPadding: false });
}
