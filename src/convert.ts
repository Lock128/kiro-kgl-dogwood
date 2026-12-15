import { parse as parseYaml, YAMLParseError } from 'yaml';
import { parseCedar } from './cedar.js';
import { parseDogwood } from './dogwood.js';
import { applyAutoIds, emitKgl } from './emit.js';
import { Diagnostic, emptyPolicy, err, hasErrors, Policy, Setting, SettingValue } from './ir.js';
import { loadKglYaml, policyToDoc, validateDoc } from './validate.js';

export type Format = 'cedar' | 'dogwood';

export interface ConvertOptions {
  autoIds?: boolean;
  /** settings from --settings, added to the parsed policy */
  settings?: Setting[];
}

export interface ConvertResult {
  policy: Policy;
  diagnostics: Diagnostic[];
  /** KGL YAML, present only when there are no errors */
  yaml?: string;
}

export function parsePolicy(text: string, format: Format): { policy: Policy; diagnostics: Diagnostic[] } {
  return format === 'cedar' ? parseCedar(text) : parseDogwood(text);
}

/** Add settings to a policy, reporting duplicates. */
export function addSettings(policy: Policy, settings: Setting[]): Diagnostic[] {
  const diags: Diagnostic[] = [];
  for (const s of settings) {
    if (policy.settings.some((x) => x.key === s.key)) diags.push(err('DUPLICATE_SETTING', `setting ${s.key} is set more than once`, s.line));
    else policy.settings.push(s);
  }
  return diags;
}

/** Combine several policies into one. Rules are concatenated in order. */
export function mergePolicies(policies: Policy[]): { policy: Policy; diagnostics: Diagnostic[] } {
  const out = emptyPolicy();
  const diagnostics: Diagnostic[] = [];
  for (const p of policies) {
    out.version ??= p.version;
    if (p.metadata) out.metadata = { ...(out.metadata ?? {}), ...p.metadata };
    out.rules.push(...p.rules);
    diagnostics.push(...addSettings(out, p.settings));
  }
  return { policy: out, diagnostics };
}

/** Validate an already parsed policy and emit YAML when there are no errors. */
export function finish(policy: Policy, opts: ConvertOptions = {}): ConvertResult {
  if (opts.autoIds) applyAutoIds(policy);
  const diagnostics = validateDoc(policyToDoc(policy));
  const result: ConvertResult = { policy, diagnostics };
  if (!hasErrors(diagnostics)) result.yaml = emitKgl(policy);
  return result;
}

export function convertText(text: string, format: Format, opts: ConvertOptions = {}): ConvertResult {
  const parsed = parsePolicy(text, format);
  const diagnostics = [...parsed.diagnostics];
  if (opts.settings) diagnostics.push(...addSettings(parsed.policy, opts.settings));
  if (hasErrors(diagnostics)) return { policy: parsed.policy, diagnostics };
  const fin = finish(parsed.policy, opts);
  return { ...fin, diagnostics: [...diagnostics, ...fin.diagnostics] };
}

/** Validate hand-written KGL YAML. */
export function checkKglYaml(text: string): Diagnostic[] {
  const { doc, diagnostics } = loadKglYaml(text);
  if (hasErrors(diagnostics)) return diagnostics;
  return [...diagnostics, ...validateDoc(doc)];
}

/**
 * Read a settings file (YAML or JSON). Each key maps to a scalar, or to
 * { value, tag } where tag is "locked" or "replace".
 */
export function loadSettingsFile(text: string): { settings: Setting[]; diagnostics: Diagnostic[] } {
  const settings: Setting[] = [];
  let data: unknown;
  try {
    data = parseYaml(text);
  } catch (e) {
    const pe = e as YAMLParseError;
    return { settings, diagnostics: [err('YAML_PARSE_ERROR', pe.message.split('\n')[0], pe.linePos?.[0].line)] };
  }
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (data === null || data === undefined) return { settings, diagnostics: [] };
  if (!isObj(data)) return { settings, diagnostics: [err('YAML_PARSE_ERROR', 'the settings file must be a map')] };
  const map = Object.keys(data).length === 1 && isObj(data.settings) ? data.settings : data;
  const diagnostics: Diagnostic[] = [];
  for (const [key, v] of Object.entries(map)) {
    if (isObj(v)) {
      const tag = v.tag;
      if (tag !== undefined && tag !== 'locked' && tag !== 'replace') {
        diagnostics.push(err('INVALID_TAG', `${key}: tag must be "locked" or "replace"`));
        continue;
      }
      settings.push({ key, value: v.value as SettingValue, tag });
    } else settings.push({ key, value: v as SettingValue });
  }
  return { settings, diagnostics };
}
