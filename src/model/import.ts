import { normalize } from './normalize';
import { repair } from './repair';
import { serialize } from './serialize';

export type ImportResult =
  | { ok: true; json: string; changes: string[]; lowConfidence: number }
  | { ok: false; message: string };

/** Chat reply / clipboard text → canonical diagram JSON text (or a readable error). */
export function importFromText(text: string): ImportResult {
  const r = repair(text);
  if (!r.ok)
    return {
      ok: false,
      message: `Line ${r.error.line}, column ${r.error.column}: ${r.error.message}. ${r.error.hint}`,
    };
  const { diagram, changes } = normalize(r.value);
  if (diagram.nodes.length === 0) return { ok: false, message: 'The JSON has no nodes.' };
  const low = [...diagram.nodes, ...diagram.edges].filter(
    (x) => x.confidence !== undefined && x.confidence < 0.7,
  ).length;
  return {
    ok: true,
    json: serialize(diagram),
    changes: [...r.fixes, ...changes.map((c) => c.detail)],
    lowConfidence: low,
  };
}
