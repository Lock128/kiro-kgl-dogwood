/**
 * Parser for the supported Cedar subset. See docs/cedar.md.
 *
 * Mapping: permit -> allow, forbid -> deny, @effect("ask") on permit -> ask.
 * Action is the KGL capability (or group), resource patterns become match,
 * `unless` on resource and @exclude become exclude, principal tests become when.
 */
import { Cursor, lex, SyntaxErr, Token } from './lexer.js';
import {
  and,
  Condition,
  Diagnostic,
  Effect,
  emptyPolicy,
  err,
  not,
  or,
  Policy,
  Rule,
  SettingValue,
  Tag,
  warn,
} from './ir.js';
import { settingInfo } from './catalog.js';

interface Entity {
  type: string;
  id: string;
  line: number;
}

function entity(c: Cursor): Entity {
  const first = c.ident('an entity type');
  let type = first.v;
  c.sym('::');
  while (c.peek()?.t === 'id') {
    type = c.id().v;
    c.sym('::');
  }
  const id = c.str('an entity id string');
  return { type, id: id.v, line: first.line };
}

function entityOfType(c: Cursor, types: string[], what: string): Entity {
  const e = entity(c);
  if (!types.includes(e.type)) throw new SyntaxErr(`expected ${what} (${types.join(' or ')}::"..."), found ${e.type}::"${e.id}"`, e.line);
  return e;
}

function entityList(c: Cursor, types: string[], what: string): string[] {
  const out: string[] = [];
  if (c.isSym('[')) {
    c.next();
    if (!c.isSym(']')) {
      out.push(entityOfType(c, types, what).id);
      while (c.isSym(',')) {
        c.next();
        out.push(entityOfType(c, types, what).id);
      }
    }
    c.sym(']');
  } else {
    out.push(entityOfType(c, types, what).id);
  }
  return out;
}

type Node =
  | { k: 'p'; cond: Condition }
  | { k: 'r'; pats: string[] }
  | { k: 'and' | 'or'; items: Node[] }
  | { k: 'not'; item: Node };

function parseExpr(c: Cursor): Node {
  const items = [parseAnd(c)];
  while (c.isSym('||')) {
    c.next();
    items.push(parseAnd(c));
  }
  return items.length === 1 ? items[0] : { k: 'or', items };
}
function parseAnd(c: Cursor): Node {
  const items = [parseUnary(c)];
  while (c.isSym('&&')) {
    c.next();
    items.push(parseUnary(c));
  }
  return items.length === 1 ? items[0] : { k: 'and', items };
}
function parseUnary(c: Cursor): Node {
  if (c.isSym('!')) {
    c.next();
    return { k: 'not', item: parseUnary(c) };
  }
  if (c.isSym('(')) {
    c.next();
    const e = parseExpr(c);
    c.sym(')');
    return e;
  }
  const t = c.id();
  if (t.v === 'principal') {
    const op = c.next("'in', '==' or '!='");
    if (op.t === 'id' && op.v === 'in') {
      if (c.isSym('[')) throw new SyntaxErr('principal in [ ... ] is not supported, use || between several `principal in Group::"id"` tests', op.line);
      return { k: 'p', cond: { kind: 'groups', ids: [entityOfType(c, ['Group'], 'a group').id] } };
    }
    if (op.t === 'sym' && (op.v === '==' || op.v === '!=')) {
      return { k: 'p', cond: { kind: 'user', op: op.v, id: entityOfType(c, ['User'], 'a user').id } };
    }
    throw new SyntaxErr(`unsupported principal test '${op.v}'`, op.line);
  }
  if (t.v === 'resource') {
    const op = c.next("'in' or '=='");
    if ((op.t === 'id' && op.v === 'in') || (op.t === 'sym' && op.v === '==')) {
      return { k: 'r', pats: entityList(c, ['Resource'], 'a resource') };
    }
    throw new SyntaxErr(`unsupported resource test '${op.v}'`, op.line);
  }
  throw new SyntaxErr(`unsupported expression starting with '${t.v}'; only principal and resource tests are supported`, t.line);
}

function toCondition(n: Node, line: number): Condition {
  switch (n.k) {
    case 'p':
      return n.cond;
    case 'r':
      throw new SyntaxErr('resource tests in `when` are not supported; use the resource scope, or `unless { resource ... }` for exclusions', line);
    case 'and':
      return and(...n.items.map((i) => toCondition(i, line)));
    case 'or':
      return or(...n.items.map((i) => toCondition(i, line)));
    case 'not':
      return not(toCondition(n.item, line));
  }
}

function toPatterns(n: Node, line: number): string[] {
  if (n.k === 'r') return n.pats;
  if (n.k === 'or') return n.items.flatMap((i) => toPatterns(i, line));
  throw new SyntaxErr('`unless` must test only resource, joined by ||, or only principal. Mixed or negated resource tests are not supported', line);
}

function hasResource(n: Node): boolean {
  if (n.k === 'r') return true;
  if (n.k === 'p') return false;
  if (n.k === 'not') return hasResource(n.item);
  return n.items.some(hasResource);
}

interface Annotation {
  name: string;
  args: string[];
  line: number;
}

function parseAnnotations(c: Cursor): Annotation[] {
  const out: Annotation[] = [];
  while (c.isSym('@')) {
    const at = c.next();
    const name = c.ident('an annotation name').v;
    const args: string[] = [];
    if (c.isSym('(')) {
      c.next();
      args.push(c.str('an annotation string').v);
      while (c.isSym(',')) {
        c.next();
        args.push(c.str('an annotation string').v);
      }
      c.sym(')');
    }
    out.push({ name, args, line: at.line });
  }
  return out;
}

function coerce(key: string, raw: string): SettingValue {
  const info = settingInfo(key);
  if (info?.type === 'boolean') {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  }
  if (info?.type === 'number' && raw.trim() !== '' && !Number.isNaN(Number(raw))) return Number(raw);
  return raw;
}

interface Ctx {
  policy: Policy;
  diagnostics: Diagnostic[];
  tags: Map<string, { tag: Tag; line: number }>;
}

function applySettingAnnotations(anns: Annotation[], ctx: Ctx): Annotation[] {
  const rest: Annotation[] = [];
  for (const a of anns) {
    if (a.name === 'setting') {
      let key: string;
      let val: string;
      if (a.args.length === 2) [key, val] = a.args;
      else if (a.args.length === 1 && a.args[0].includes('=')) {
        const idx = a.args[0].indexOf('=');
        key = a.args[0].slice(0, idx);
        val = a.args[0].slice(idx + 1);
      } else throw new SyntaxErr('@setting needs ("key", "value")', a.line);
      if (ctx.policy.settings.some((s) => s.key === key)) throw new SyntaxErr(`setting ${key} is set more than once`, a.line);
      ctx.policy.settings.push({ key, value: coerce(key, val), line: a.line });
    } else if (a.name === 'locked' || a.name === 'replace') {
      if (a.args.length !== 1) throw new SyntaxErr(`@${a.name} needs ("key")`, a.line);
      ctx.tags.set(a.args[0], { tag: a.name, line: a.line });
    } else rest.push(a);
  }
  return rest;
}

function parsePolicy(toks: Token[], endLine: number, ctx: Ctx): void {
  const c = new Cursor(toks, endLine);
  let anns = parseAnnotations(c);
  anns = applySettingAnnotations(anns, ctx);
  if (c.done()) {
    if (anns.length) throw new SyntaxErr(`annotation @${anns[0].name} is not attached to a policy`, anns[0].line);
    return;
  }
  const head = c.ident('permit or forbid');
  if (head.v !== 'permit' && head.v !== 'forbid') {
    throw new SyntaxErr(`expected permit or forbid, found '${head.v}'`, head.line);
  }
  let effect: Effect = head.v === 'permit' ? 'allow' : 'deny';
  let id: string | undefined;
  const exclude: string[] = [];
  for (const a of anns) {
    if (a.name === 'id') {
      if (a.args.length !== 1) throw new SyntaxErr('@id needs ("name")', a.line);
      id = a.args[0];
    } else if (a.name === 'effect') {
      if (a.args[0] !== 'ask') throw new SyntaxErr('@effect only supports "ask"', a.line);
      if (head.v !== 'permit') throw new SyntaxErr('@effect("ask") is only valid on permit', a.line);
      effect = 'ask';
    } else if (a.name === 'exclude') {
      if (a.args.length < 1) throw new SyntaxErr('@exclude needs ("pattern")', a.line);
      exclude.push(...a.args);
    } else if (a.name !== 'description') {
      ctx.diagnostics.push(warn('CEDAR_UNKNOWN_ANNOTATION', `ignoring unknown annotation @${a.name}`, a.line));
    }
  }

  c.sym('(');
  const conds: Condition[] = [];
  // principal
  c.id('principal');
  if (c.isId('in')) {
    c.next();
    conds.push({ kind: 'groups', ids: [entityOfType(c, ['Group'], 'a group').id] });
  } else if (c.isSym('==')) {
    c.next();
    conds.push({ kind: 'user', op: '==', id: entityOfType(c, ['User'], 'a user').id });
  } else if (!c.isSym(',')) {
    throw new SyntaxErr(`unsupported principal scope '${c.peek()?.v}'`, c.line);
  }
  c.sym(',');
  // action
  c.id('action');
  let caps: string[] = ['all'];
  if (c.isSym('==') || c.isId('in')) {
    c.next();
    caps = entityList(c, ['Action'], 'an action');
    if (caps.length === 0) throw new SyntaxErr('action list is empty', c.line);
  } else if (!c.isSym(',')) {
    throw new SyntaxErr(`unsupported action scope '${c.peek()?.v}'`, c.line);
  }
  c.sym(',');
  // resource
  c.id('resource');
  let match: string[] | undefined;
  if (c.isSym('==') || c.isId('in')) {
    c.next();
    match = entityList(c, ['Resource'], 'a resource');
  } else if (!c.isSym(')')) {
    throw new SyntaxErr(`unsupported resource scope '${c.peek()?.v}'`, c.line);
  }
  c.sym(')');
  while (c.isId('when') || c.isId('unless')) {
    const kw = c.next();
    c.sym('{');
    const expr = parseExpr(c);
    c.sym('}');
    if (kw.v === 'when') conds.push(toCondition(expr, kw.line));
    else if (hasResource(expr)) exclude.push(...toPatterns(expr, kw.line));
    else conds.push(not(toCondition(expr, kw.line)));
  }
  c.expectEnd();

  const when = conds.length ? and(...conds) : undefined;
  for (const cap of caps) {
    const rule: Rule = { capability: cap, effect, line: head.line };
    if (id !== undefined) rule.id = caps.length > 1 ? `${id}-${cap.replace(/_/g, '-')}` : id;
    if (match) rule.match = [...match];
    if (exclude.length) rule.exclude = [...exclude];
    if (when) rule.when = when;
    ctx.policy.rules.push(rule);
  }
}

export function parseCedar(src: string): { policy: Policy; diagnostics: Diagnostic[] } {
  const policy = emptyPolicy();
  const ctx: Ctx = { policy, diagnostics: [], tags: new Map() };
  let toks: Token[];
  try {
    toks = lex(src, { comment: '//', identExtra: '' });
  } catch (e) {
    if (e instanceof SyntaxErr) return { policy, diagnostics: [err('CEDAR_SYNTAX_ERROR', e.message, e.line)] };
    throw e;
  }
  let cur: Token[] = [];
  const flush = (endLine: number) => {
    if (cur.length === 0) return;
    try {
      parsePolicy(cur, endLine, ctx);
    } catch (e) {
      if (e instanceof SyntaxErr) ctx.diagnostics.push(err('CEDAR_SYNTAX_ERROR', e.message, e.line));
      else throw e;
    }
    cur = [];
  };
  for (const t of toks) {
    if (t.t === 'sym' && t.v === ';') flush(t.line);
    else cur.push(t);
  }
  if (cur.some((t) => t.t === 'id' && (t.v === 'permit' || t.v === 'forbid'))) {
    ctx.diagnostics.push(err('CEDAR_SYNTAX_ERROR', "missing ';' at end of policy", cur[cur.length - 1].line));
    cur = [];
  }
  flush(toks.length ? toks[toks.length - 1].line : 1);
  for (const [key, { tag, line }] of ctx.tags) {
    const s = policy.settings.find((x) => x.key === key);
    if (!s) ctx.diagnostics.push(err('CEDAR_SYNTAX_ERROR', `@${tag}("${key}") has no matching @setting`, line));
    else s.tag = tag;
  }
  return { policy, diagnostics: ctx.diagnostics };
}
