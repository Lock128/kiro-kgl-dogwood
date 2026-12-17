/** Local checks that mirror the diagnostics KGL publish returns. */
import { LineCounter, parseDocument, isMap, isScalar, isSeq, Scalar } from 'yaml';
import {
  CAPABILITIES,
  coveredCapabilities,
  GROUPS,
  isCapabilityOrGroup,
  SETTING_REQUIREMENTS,
  settingInfo,
} from './catalog.js';
import { Diagnostic, err, parseWhen, Policy, printCondition, warn } from './ir.js';

/** Loosely typed view of a KGL document, so hand-written YAML can be checked too. */
export interface RawRule {
  line?: number;
  id?: unknown;
  capability?: unknown;
  effect?: unknown;
  match?: unknown;
  exclude?: unknown;
  when?: unknown;
  /** YAML scalar style of `when`, when read from YAML */
  whenStyle?: string;
}
export interface RawSetting {
  key: string;
  value: unknown;
  tag?: string;
  line?: number;
}
export interface KglDoc {
  rules: RawRule[];
  settings: RawSetting[];
}

export function policyToDoc(p: Policy): KglDoc {
  return {
    rules: p.rules.map((r) => ({
      line: r.line,
      id: r.id,
      capability: r.capability,
      effect: r.effect,
      match: r.match,
      exclude: r.exclude,
      when: r.when ? printCondition(r.when) : undefined,
      whenStyle: 'QUOTE_SINGLE',
    })),
    settings: p.settings.map((s) => ({ key: s.key, value: s.value, tag: s.tag ? `!${s.tag}` : undefined, line: s.line })),
  };
}

/** Read KGL YAML. Tags !locked and !replace are kept on settings. */
export function loadKglYaml(text: string): { doc: KglDoc; diagnostics: Diagnostic[] } {
  const doc: KglDoc = { rules: [], settings: [] };
  const diagnostics: Diagnostic[] = [];
  const lc = new LineCounter();
  const y = parseDocument(text, { lineCounter: lc, prettyErrors: false });
  for (const e of y.errors) diagnostics.push(err('YAML_PARSE_ERROR', e.message.split('\n')[0], e.linePos?.[0].line));
  if (y.errors.length) return { doc, diagnostics };
  const lineOf = (n: unknown): number | undefined => {
    const r = (n as { range?: [number, number, number] } | null)?.range;
    return r ? lc.linePos(r[0]).line : undefined;
  };
  const root = y.contents;
  if (root === null) return { doc, diagnostics };
  if (!isMap(root)) {
    diagnostics.push(err('YAML_PARSE_ERROR', 'the file must be a YAML map', 1));
    return { doc, diagnostics };
  }
  const rules = root.get('rules', true);
  if (rules !== undefined && rules !== null) {
    if (!isSeq(rules)) diagnostics.push(err('YAML_PARSE_ERROR', 'rules must be a list', lineOf(rules)));
    else {
      for (const item of rules.items) {
        if (!isMap(item)) {
          diagnostics.push(err('YAML_PARSE_ERROR', 'each rule must be a map', lineOf(item)));
          continue;
        }
        const get = (k: string) => {
          const n = item.get(k, true);
          return n === undefined ? undefined : isScalar(n) ? n.value : (n as { toJS(d: unknown): unknown }).toJS(y);
        };
        const w = item.get('when', true);
        doc.rules.push({
          line: lineOf(item),
          id: get('id'),
          capability: get('capability'),
          effect: get('effect'),
          match: get('match'),
          exclude: get('exclude'),
          when: get('when'),
          whenStyle: isScalar(w) ? (w as Scalar).type : undefined,
        });
      }
    }
  }
  const settings = root.get('settings', true);
  if (settings !== undefined && settings !== null) {
    if (!isMap(settings)) diagnostics.push(err('YAML_PARSE_ERROR', 'settings must be a map', lineOf(settings)));
    else {
      for (const pair of settings.items) {
        const key = String(isScalar(pair.key) ? pair.key.value : pair.key);
        const v = pair.value;
        if (isScalar(v)) {
          let value: unknown = v.value;
          if (v.tag && !v.tag.startsWith('tag:yaml.org')) {
            if (value === 'true') value = true;
            else if (value === 'false') value = false;
            else if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value)) && v.type === 'PLAIN') value = Number(value);
          }
          const tag = v.tag && !v.tag.startsWith('tag:yaml.org') ? v.tag : undefined;
          doc.settings.push({ key, value, tag, line: lineOf(pair.key) });
        } else {
          doc.settings.push({ key, value: (v as { toJS(d: unknown): unknown } | null)?.toJS(y), line: lineOf(pair.key) });
        }
      }
    }
  }
  return { doc, diagnostics };
}

export function globToRegExp(glob: string): RegExp {
  const re = glob
    .split(/\*+/)
    .map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${re}$`);
}

function isStringList(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

export function validateDoc(doc: KglDoc): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seenIds = new Map<string, number | undefined>();

  // Well-formed rules, used for the cross-rule checks below.
  const good: Array<{ capability: string; effect: string; match?: string[]; exclude?: string[]; hasWhen: boolean; line?: number }> = [];

  for (const r of doc.rules) {
    let ok = true;
    if (r.id !== undefined) {
      if (typeof r.id !== 'string' || !/^[a-z0-9-]+$/.test(r.id)) {
        out.push(err('INVALID_RULE_ID', `rule id ${JSON.stringify(r.id)} must use only lower-case letters, digits and hyphens`, r.line));
      } else if (seenIds.has(r.id)) {
        out.push(err('DUPLICATE_RULE_ID', `rule id "${r.id}" is used more than once`, r.line));
      } else seenIds.set(r.id, r.line);
    }
    const cap = r.capability;
    if (typeof cap !== 'string' || !isCapabilityOrGroup(cap)) {
      out.push(
        err('UNKNOWN_CAPABILITY', cap === undefined ? 'rule has no capability' : `unknown capability ${JSON.stringify(cap)}`, r.line),
      );
      ok = false;
    }
    if (r.effect !== 'allow' && r.effect !== 'deny' && r.effect !== 'ask') {
      out.push(err('INVALID_EFFECT', `effect must be allow, deny or ask, found ${JSON.stringify(r.effect)}`, r.line));
      ok = false;
    }
    if (ok && r.effect === 'ask') {
      const cap2 = cap as string;
      if (cap2 in GROUPS) {
        const nonAsk = GROUPS[cap2].filter((c) => !CAPABILITIES[c].canAsk);
        if (nonAsk.length) {
          out.push(warn('GROUP_ASK_PARTIAL', `ask on group ${cap2} also covers capabilities that cannot ask (${nonAsk.join(', ')})`, r.line));
        }
      } else if (!CAPABILITIES[cap2].canAsk) {
        out.push(err('DECISION_NOT_ALLOWED', `capability ${cap2} cannot use effect ask`, r.line));
      }
    }
    for (const f of ['match', 'exclude'] as const) {
      const v = r[f];
      if (v === undefined) continue;
      if (!isStringList(v)) {
        out.push(err('FIELD_NOT_A_STRING_LIST', `${f} must be a list of strings, for example ${f}: ["x"]`, r.line));
        ok = false;
      } else if (typeof cap === 'string' && cap in CAPABILITIES && !CAPABILITIES[cap].takesMatch) {
        out.push(err('BINARY_CAPABILITY_SCOPED', `capability ${cap} takes no ${f}`, r.line));
        ok = false;
      }
    }
    if (r.when !== undefined) {
      if (typeof r.when !== 'string') {
        out.push(err('WHEN_PARSE_ERROR', 'when must be a single-quoted string', r.line));
      } else if (r.whenStyle === 'PLAIN') {
        out.push(err('WHEN_PARSE_ERROR', 'when must be quoted; put the whole value in single quotes', r.line));
      } else {
        try {
          parseWhen(r.when);
        } catch (e) {
          out.push(err('WHEN_PARSE_ERROR', `invalid when: ${(e as Error).message}`, r.line));
        }
      }
    }
    if (ok) {
      good.push({
        capability: cap as string,
        effect: r.effect as string,
        match: r.match as string[] | undefined,
        exclude: r.exclude as string[] | undefined,
        hasWhen: r.when !== undefined,
        line: r.line,
      });
    }
  }

  // Settings
  const byKey = new Map<string, RawSetting>();
  for (const s of doc.settings) {
    byKey.set(s.key, s);
    const info = settingInfo(s.key);
    if (!info) {
      out.push(err('UNKNOWN_SETTING', `unknown setting ${JSON.stringify(s.key)}`, s.line));
      continue;
    }
    const v = s.value;
    if (info.type === 'boolean' && typeof v !== 'boolean') {
      out.push(err('INVALID_SETTING_VALUE', `${s.key} must be true or false`, s.line));
    } else if (info.type === 'number' && typeof v !== 'number') {
      out.push(err('INVALID_SETTING_VALUE', `${s.key} must be a number`, s.line));
    } else if ((info.type === 'string' || info.type === 'enum') && typeof v !== 'string') {
      out.push(err('INVALID_SETTING_VALUE', `${s.key} must be a string`, s.line));
    } else if (info.type === 'enum' && !info.values!.includes(v as string)) {
      out.push(err('INVALID_SETTING_VALUE', `${s.key} must be one of ${info.values!.join(', ')}, found ${JSON.stringify(v)}`, s.line));
    }
    if (s.tag === '!locked') {
      if (info.lockable === false) out.push(err('INVALID_TAG', `!locked is not allowed on ${s.key}`, s.line));
    } else if (s.tag === '!replace') {
      if (!info.replaceable) out.push(err('INVALID_TAG', `!replace is allowed on default_model only, not ${s.key}`, s.line));
    } else if (s.tag !== undefined) {
      out.push(err('INVALID_TAG', `unknown tag ${s.tag}, use !locked or !replace`, s.line));
    }
  }
  for (const { key, requires } of SETTING_REQUIREMENTS) {
    const s = byKey.get(key);
    if (s && s.value === true && !byKey.has(requires)) {
      out.push(err('SETTING_REQUIREMENT_MISSING', `${key}: true needs ${requires}`, s.line));
    }
  }

  // default_model must be allowed by a model_use (or all) rule
  const dm = byKey.get('default_model');
  if (dm && typeof dm.value === 'string' && dm.value !== 'auto') {
    const model = dm.value;
    const hits = good.filter(
      (r) =>
        (r.capability === 'model_use' || r.capability === 'all') &&
        (!r.match || r.match.some((m) => globToRegExp(m).test(model))) &&
        !(r.exclude ?? []).some((m) => globToRegExp(m).test(model)),
    );
    const allows = hits.filter((r) => r.effect === 'allow');
    if (hits.some((r) => r.effect === 'deny' && !r.hasWhen)) {
      out.push(err('POLICY_BOUNDARY_VIOLATION', `default_model "${model}" is denied by a deny rule with no when condition`, dm.line));
    } else if (allows.length === 0) {
      out.push(err('POLICY_BOUNDARY_VIOLATION', `no model_use or all rule allows default_model "${model}"`, dm.line));
    } else if (hits.some((r) => r.effect === 'deny' && r.hasWhen) || !allows.some((r) => !r.hasWhen)) {
      out.push(
        warn(
          'POLICY_BOUNDARY_CONDITIONAL',
          `a rule with a when condition decides whether some users get default_model "${model}"; users who do not get it cannot use the default`,
          dm.line,
        ),
      );
    }
  }
  if (good.some((r) => r.capability === 'model_use') && byKey.get('model_governance.enabled')?.value !== true) {
    const first = good.find((r) => r.capability === 'model_use')!;
    out.push(warn('MODEL_GOVERNANCE_DISABLED', 'model_use rules have no effect unless model_governance.enabled is true', first.line));
  }

  // Default-deny behaviour
  for (const cap of Object.keys(CAPABILITIES)) {
    const info = CAPABILITIES[cap];
    const covering = good.filter((r) => coveredCapabilities(r.capability).includes(cap));
    if (covering.length === 0) continue;
    if (cap === 'sandbox_network') {
      out.push(
        warn(
          'SANDBOX_NETWORK_DEFAULT_DENY',
          'a rule that names sandbox_network (directly or through all or builtin) turns on profile-wide default deny for it, even for users the when does not match',
          covering[0].line,
        ),
      );
    } else if (info.ungoverned) {
      const grant = covering.some((r) => (r.effect === 'allow' || r.effect === 'ask') && !r.hasWhen && !r.match);
      const cond = covering.find((r) => r.hasWhen);
      if (!grant && cond) {
        out.push(
          warn(
            'UNGOVERNED_DEFAULT_DENY',
            `rules for ${cap} turn on default deny for everyone on the profile, including users the when does not match; add an unconditional allow or ask rule for the others`,
            cond.line,
          ),
        );
      }
    }
  }
  return out;
}
