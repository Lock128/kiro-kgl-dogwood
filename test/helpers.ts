import { convertText, Format } from '../src/convert.js';
import type { Diagnostic } from '../src/ir.js';

export function conv(src: string, format: Format = 'dogwood') {
  return convertText(src, format);
}

export function codes(diags: Diagnostic[]): string[] {
  return diags.map((d) => d.code);
}

export function errorCodes(diags: Diagnostic[]): string[] {
  return diags.filter((d) => d.severity === 'error').map((d) => d.code);
}
