export interface RepairError {
  message: string;
  line: number;
  column: number;
  hint: string;
}

export type RepairResult =
  { ok: true; value: unknown; fixes: string[] } | { ok: false; error: RepairError };

/** Extract the JSON payload from a messy chat reply. */
function extract(text: string, fixes: string[]): string {
  let s = text.replace(/^﻿/, '').trim();
  const fence = /```(?:json|jsonc|JSON)?\s*\n?([\s\S]*?)```/.exec(s);
  if (fence) {
    s = fence[1].trim();
    fixes.push('Removed code fence');
  }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first > 0 || (last >= 0 && last < s.length - 1)) {
    if (first >= 0 && last > first) {
      s = s.slice(first, last + 1);
      fixes.push('Removed surrounding text');
    }
  }
  return s;
}

/** Walk the text outside of strings, applying fixes. */
function cleanse(s: string, fixes: string[]): string {
  let out = '';
  let inStr = false;
  let quote = '"';
  let smart = false;
  let comments = false;
  let trailing = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === '\\') {
        out += c + (s[i + 1] ?? '');
        i++;
      } else if (c === quote || (smart && (c === '”' || c === '“'))) {
        out += '"';
        inStr = false;
      } else if (c === '"' && quote !== '"') {
        out += '\\"';
      } else if (c === '\n') {
        out += '\\n';
      } else out += c;
      continue;
    }
    if (c === '“' || c === '”') {
      smart = true;
      inStr = true;
      quote = '"';
      out += '"';
      continue;
    }
    if (c === '"' || c === "'") {
      inStr = true;
      quote = c;
      out += '"';
      continue;
    }
    if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      comments = true;
      out += '\n';
      continue;
    }
    if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      i = end < 0 ? s.length : end + 1;
      comments = true;
      continue;
    }
    if (c === ',') {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === '}' || s[j] === ']') {
        trailing = true;
        continue;
      }
    }
    out += c;
  }
  if (smart) fixes.push('Replaced smart quotes');
  if (comments) fixes.push('Removed comments');
  if (trailing) fixes.push('Removed trailing commas');
  return out;
}

function posFromError(text: string, msg: string): { line: number; column: number } {
  const m = /position (\d+)/.exec(msg);
  const pos = m ? Math.min(Number(m[1]), text.length) : 0;
  const before = text.slice(0, pos);
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

export function repair(text: string): RepairResult {
  const fixes: string[] = [];
  const extracted = extract(text, fixes);
  const cleaned = cleanse(extracted, fixes);
  try {
    return { ok: true, value: JSON.parse(cleaned), fixes };
  } catch (e) {
    const message = (e as Error).message;
    const { line, column } = posFromError(cleaned, message);
    let hint = 'Check for a missing comma, bracket or quote near this position.';
    if (!cleaned.trim()) hint = 'Nothing to import — the text is empty.';
    else if (!cleaned.trim().startsWith('{')) hint = 'Expected a JSON object starting with "{".';
    return { ok: false, error: { message, line, column, hint } };
  }
}
