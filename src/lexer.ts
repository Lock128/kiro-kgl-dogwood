export interface Token {
  t: 'str' | 'id' | 'num' | 'sym';
  v: string;
  line: number;
}

export class SyntaxErr extends Error {
  constructor(
    message: string,
    public line: number,
  ) {
    super(message);
  }
}

export interface LexOptions {
  comment: '#' | '//';
  /** extra characters allowed inside identifiers after the first character */
  identExtra: string;
}

const SYMS2 = ['==', '!=', '&&', '||', '::'];
const SYMS1 = '!(){}[],;@=<>';

export function lex(src: string, opts: LexOptions): Token[] {
  const out: Token[] = [];
  let i = 0;
  let line = 1;
  const identStart = /[A-Za-z_]/;
  const identPart = (c: string) => /[A-Za-z0-9_]/.test(c) || opts.identExtra.includes(c);
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      line++;
      i++;
    } else if (/\s/.test(c)) {
      i++;
    } else if (src.startsWith(opts.comment, i)) {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '"') {
      const startLine = line;
      let s = '';
      i++;
      let closed = false;
      while (i < src.length) {
        const d = src[i];
        if (d === '\n') break;
        if (d === '\\') {
          const e = src[i + 1];
          const map: Record<string, string> = { n: '\n', t: '\t', '"': '"', '\\': '\\', '0': '\0', "'": "'" };
          if (e === undefined || !(e in map)) throw new SyntaxErr(`invalid escape sequence \\${e ?? ''}`, line);
          s += map[e];
          i += 2;
        } else if (d === '"') {
          closed = true;
          i++;
          break;
        } else {
          s += d;
          i++;
        }
      }
      if (!closed) throw new SyntaxErr('unterminated string', startLine);
      out.push({ t: 'str', v: s, line: startLine });
    } else if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      out.push({ t: 'num', v: src.slice(i, j), line });
      i = j;
    } else if (identStart.test(c)) {
      let j = i + 1;
      while (j < src.length && identPart(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j), line });
      i = j;
    } else if (SYMS2.includes(src.slice(i, i + 2))) {
      out.push({ t: 'sym', v: src.slice(i, i + 2), line });
      i += 2;
    } else if (SYMS1.includes(c)) {
      out.push({ t: 'sym', v: c, line });
      i++;
    } else {
      throw new SyntaxErr(`unexpected character ${JSON.stringify(c)}`, line);
    }
  }
  return out;
}

/** Cursor helper shared by the parsers. */
export class Cursor {
  i = 0;
  constructor(
    public toks: Token[],
    private fallbackLine: number,
  ) {}
  get line(): number {
    return (this.toks[this.i] ?? this.toks[this.toks.length - 1])?.line ?? this.fallbackLine;
  }
  peek(): Token | undefined {
    return this.toks[this.i];
  }
  done(): boolean {
    return this.i >= this.toks.length;
  }
  isSym(v: string): boolean {
    const t = this.peek();
    return !!t && t.t === 'sym' && t.v === v;
  }
  isId(v: string): boolean {
    const t = this.peek();
    return !!t && t.t === 'id' && t.v === v;
  }
  next(what = 'more input'): Token {
    const t = this.toks[this.i];
    if (!t) throw new SyntaxErr(`unexpected end of statement, expected ${what}`, this.line);
    this.i++;
    return t;
  }
  sym(v: string): Token {
    const t = this.next(`'${v}'`);
    if (t.t !== 'sym' || t.v !== v) throw new SyntaxErr(`expected '${v}' but found '${t.v}'`, t.line);
    return t;
  }
  id(v?: string): Token {
    const t = this.next(v ? `'${v}'` : 'an identifier');
    if (t.t !== 'id' || (v !== undefined && t.v !== v)) {
      throw new SyntaxErr(`expected ${v ? `'${v}'` : 'an identifier'} but found '${t.v}'`, t.line);
    }
    return t;
  }
  /** any identifier; `what` only names it in error messages */
  ident(what: string): Token {
    const t = this.next(what);
    if (t.t !== 'id') throw new SyntaxErr(`expected ${what} but found '${t.v}'`, t.line);
    return t;
  }
  str(what = 'a double-quoted string'): Token {
    const t = this.next(what);
    if (t.t !== 'str') throw new SyntaxErr(`expected ${what} but found '${t.v}'`, t.line);
    return t;
  }
  expectEnd(): void {
    const t = this.peek();
    if (t) throw new SyntaxErr(`unexpected '${t.v}'`, t.line);
  }
}
