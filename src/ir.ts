/** Shared intermediate representation produced by both parsers. */

export type Effect = 'allow' | 'deny' | 'ask';

export type Condition =
  | { kind: 'groups'; ids: string[] }
  | { kind: 'user'; op: '==' | '!='; id: string }
  | { kind: 'and'; items: Condition[] }
  | { kind: 'or'; items: Condition[] }
  | { kind: 'not'; item: Condition };

export interface Rule {
  id?: string;
  capability: string;
  effect: Effect;
  match?: string[];
  exclude?: string[];
  when?: Condition;
  line?: number;
}

export type Tag = 'locked' | 'replace';
export type SettingValue = string | number | boolean;

export interface Setting {
  key: string;
  value: SettingValue;
  tag?: Tag;
  line?: number;
}

export interface Policy {
  version?: string;
  metadata?: Record<string, string>;
  rules: Rule[];
  settings: Setting[];
}

export interface Diagnostic {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  line?: number;
  file?: string;
}

export function emptyPolicy(): Policy {
  return { rules: [], settings: [] };
}

export function err(code: string, message: string, line?: number): Diagnostic {
  return { severity: 'error', code, message, line };
}

export function warn(code: string, message: string, line?: number): Diagnostic {
  return { severity: 'warning', code, message, line };
}

export function hasErrors(diags: Diagnostic[]): boolean {
  return diags.some((d) => d.severity === 'error');
}

/** Build an AND, flattening nested ANDs so equivalent inputs give the same tree. */
export function and(...items: Condition[]): Condition {
  const flat: Condition[] = [];
  for (const i of items) {
    if (i.kind === 'and') flat.push(...i.items);
    else flat.push(i);
  }
  return flat.length === 1 ? flat[0] : { kind: 'and', items: flat };
}

export function or(...items: Condition[]): Condition {
  const flat: Condition[] = [];
  for (const i of items) {
    if (i.kind === 'or') flat.push(...i.items);
    else flat.push(i);
  }
  return flat.length === 1 ? flat[0] : { kind: 'or', items: flat };
}

export function not(item: Condition): Condition {
  return { kind: 'not', item };
}

/** Render a condition with the KGL `when` grammar. */
export function printCondition(c: Condition, parent: 'top' | 'and' | 'or' = 'top'): string {
  switch (c.kind) {
    case 'groups':
      return `groups in [${c.ids.map((i) => JSON.stringify(i)).join(', ')}]`;
    case 'user':
      return `user ${c.op} ${JSON.stringify(c.id)}`;
    case 'not':
      return `!(${printCondition(c.item, 'top')})`;
    case 'and': {
      const s = c.items.map((i) => printCondition(i, 'and')).join(' && ');
      return parent === 'top' || parent === 'or' ? s : `(${s})`;
    }
    case 'or': {
      const s = c.items.map((i) => printCondition(i, 'or')).join(' || ');
      return parent === 'top' ? s : `(${s})`;
    }
  }
}

/** Parse a KGL `when` string. Throws Error with a message on bad syntax. */
export function parseWhen(src: string): Condition {
  const toks: string[] = [];
  const re = /\s*(&&|\|\||==|!=|!|\(|\)|\[|\]|,|"(?:[^"\\]|\\.)*"|[A-Za-z_]+)/y;
  let pos = 0;
  while (pos < src.length) {
    if (/^\s*$/.test(src.slice(pos))) break;
    re.lastIndex = pos;
    const m = re.exec(src);
    if (!m) throw new Error(`unexpected character at offset ${pos}: ${JSON.stringify(src[pos])}`);
    toks.push(m[1]);
    pos = re.lastIndex;
  }
  let i = 0;
  const peek = () => toks[i];
  const take = (t?: string) => {
    const v = toks[i];
    if (v === undefined) throw new Error(`unexpected end of condition${t ? `, expected ${t}` : ''}`);
    if (t !== undefined && v !== t) throw new Error(`expected ${t} but found ${v}`);
    i++;
    return v;
  };
  const str = () => {
    const v = take();
    if (!v.startsWith('"')) throw new Error(`expected a double-quoted id but found ${v}`);
    return JSON.parse(v) as string;
  };
  const parseOr = (): Condition => {
    const items = [parseAnd()];
    while (peek() === '||') {
      take();
      items.push(parseAnd());
    }
    return or(...items);
  };
  const parseAnd = (): Condition => {
    const items = [parseUnary()];
    while (peek() === '&&') {
      take();
      items.push(parseUnary());
    }
    return and(...items);
  };
  const parseUnary = (): Condition => {
    const t = peek();
    if (t === '!') {
      take();
      return not(parseUnary());
    }
    if (t === '(') {
      take();
      const c = parseOr();
      take(')');
      return c;
    }
    if (t === 'groups') {
      take();
      take('in');
      take('[');
      const ids = [str()];
      while (peek() === ',') {
        take();
        ids.push(str());
      }
      take(']');
      return { kind: 'groups', ids };
    }
    if (t === 'user') {
      take();
      const op = take();
      if (op !== '==' && op !== '!=') throw new Error(`expected == or != after user but found ${op}`);
      return { kind: 'user', op, id: str() };
    }
    throw new Error(t === undefined ? 'unexpected end of condition' : `unexpected token ${t}`);
  };
  if (toks.length === 0) throw new Error('empty condition');
  const c = parseOr();
  if (i < toks.length) throw new Error(`unexpected token ${toks[i]}`);
  return c;
}
