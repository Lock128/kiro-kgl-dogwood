/**
 * Parser for the ASSUMED Dogwood syntax (no authoritative Dogwood spec was found).
 * See docs/dogwood.md for the grammar.
 */
import { Cursor, lex, SyntaxErr, Token } from './lexer.js';
import { and, Condition, Diagnostic, Effect, emptyPolicy, err, not, or, Policy, Rule, Setting, SettingValue } from './ir.js';
import { settingInfo } from './catalog.js';

function parseCond(c: Cursor): Condition {
  return parseOr(c);
}
function parseOr(c: Cursor): Condition {
  const items = [parseAnd(c)];
  while (c.isSym('||')) {
    c.next();
    items.push(parseAnd(c));
  }
  return or(...items);
}
function parseAnd(c: Cursor): Condition {
  const items = [parseUnary(c)];
  while (c.isSym('&&')) {
    c.next();
    items.push(parseUnary(c));
  }
  return and(...items);
}
function parseUnary(c: Cursor): Condition {
  if (c.isSym('!')) {
    c.next();
    return not(parseUnary(c));
  }
  if (c.isSym('(')) {
    c.next();
    const inner = parseOr(c);
    c.sym(')');
    return inner;
  }
  const t = c.id();
  if (t.v === 'group') {
    c.sym('(');
    const ids = [c.str('a group id string').v];
    while (c.isSym(',')) {
      c.next();
      ids.push(c.str('a group id string').v);
    }
    c.sym(')');
    return { kind: 'groups', ids };
  }
  if (t.v === 'user') {
    if (c.isSym('(')) {
      c.next();
      const id = c.str('a user id string').v;
      c.sym(')');
      return { kind: 'user', op: '==', id };
    }
    const op = c.next("'==' or '!='");
    if (op.t !== 'sym' || (op.v !== '==' && op.v !== '!=')) {
      throw new SyntaxErr(`expected '==' or '!=' after user but found '${op.v}'`, op.line);
    }
    return { kind: 'user', op: op.v, id: c.str('a user id string').v };
  }
  throw new SyntaxErr(`expected group(...), user(...) or user ==/!= in condition, found '${t.v}'`, t.line);
}

function parseStrings(c: Cursor): string[] {
  const out = [c.str().v];
  while (c.isSym(',')) {
    c.next();
    out.push(c.str().v);
  }
  return out;
}

function parseValue(c: Cursor): SettingValue {
  const t = c.next('a value');
  if (t.t === 'str') return t.v;
  if (t.t === 'num') return Number(t.v);
  if (t.t === 'id') {
    if (t.v === 'true') return true;
    if (t.v === 'false') return false;
    // bare enum word, optionally with a slash (http/protobuf is written as a string)
    return t.v;
  }
  throw new SyntaxErr(`expected a string, number, boolean or bare word but found '${t.v}'`, t.line);
}

function parseStatement(toks: Token[], endLine: number, policy: Policy): void {
  const c = new Cursor(toks, endLine);
  const first = c.peek()!;
  if (first.t === 'id' && first.v === 'version') {
    c.next();
    policy.version = c.str('a version string').v;
    c.expectEnd();
    return;
  }
  if (first.t === 'id' && first.v === 'metadata') {
    c.next();
    const key = c.id().v;
    c.sym('=');
    policy.metadata = { ...(policy.metadata ?? {}), [key]: c.str().v };
    c.expectEnd();
    return;
  }
  if (first.t === 'id' && first.v === 'set') {
    c.next();
    const key = c.id().v;
    c.sym('=');
    const value = parseValue(c);
    const setting: Setting = { key, value, line: first.line };
    // a bare enum word that was written as a quoted string stays a string; numbers and booleans per catalog
    const info = settingInfo(key);
    if (info?.type === 'string' && typeof value !== 'string') {
      throw new SyntaxErr(`setting ${key} takes a quoted string`, first.line);
    }
    if (c.isId('locked') || c.isId('replace')) setting.tag = c.next().v as 'locked' | 'replace';
    c.expectEnd();
    if (policy.settings.some((s) => s.key === key)) {
      throw new SyntaxErr(`setting ${key} is set more than once`, first.line);
    }
    policy.settings.push(setting);
    return;
  }
  // rule
  const rule: Rule = { capability: '', effect: 'allow', line: first.line };
  if (c.isSym('@')) {
    c.next();
    c.id('id');
    c.sym('(');
    const t = c.next('a rule id');
    if (t.t !== 'id' && t.t !== 'str') throw new SyntaxErr(`invalid rule id '${t.v}'`, t.line);
    rule.id = t.v;
    c.sym(')');
  }
  const eff = c.ident('allow, deny or ask');
  if (!['allow', 'deny', 'ask'].includes(eff.v)) {
    throw new SyntaxErr(`unknown statement '${eff.v}', expected allow, deny, ask, set, version or metadata`, eff.line);
  }
  rule.effect = eff.v as Effect;
  rule.capability = c.ident('a capability').v;
  if (c.peek()?.t === 'str') rule.match = parseStrings(c);
  if (c.isId('except')) {
    c.next();
    rule.exclude = parseStrings(c);
  }
  if (c.isId('when')) {
    c.next();
    rule.when = parseCond(c);
  }
  c.expectEnd();
  policy.rules.push(rule);
}

export function parseDogwood(src: string): { policy: Policy; diagnostics: Diagnostic[] } {
  const policy = emptyPolicy();
  const diagnostics: Diagnostic[] = [];
  let toks: Token[];
  try {
    toks = lex(src, { comment: '#', identExtra: '.-/' });
  } catch (e) {
    if (e instanceof SyntaxErr) return { policy, diagnostics: [err('DOGWOOD_SYNTAX_ERROR', e.message, e.line)] };
    throw e;
  }
  let cur: Token[] = [];
  const flush = (endLine: number) => {
    if (cur.length === 0) return;
    try {
      parseStatement(cur, endLine, policy);
    } catch (e) {
      if (e instanceof SyntaxErr) diagnostics.push(err('DOGWOOD_SYNTAX_ERROR', e.message, e.line));
      else throw e;
    }
    cur = [];
  };
  for (const t of toks) {
    if (t.t === 'sym' && t.v === ';') flush(t.line);
    else cur.push(t);
  }
  if (cur.length) {
    diagnostics.push(err('DOGWOOD_SYNTAX_ERROR', "missing ';' at end of statement", cur[cur.length - 1].line));
  }
  return { policy, diagnostics };
}
