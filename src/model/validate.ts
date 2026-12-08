import Ajv from 'ajv';
import schema from '../../schema/diagram.schema.json';
import type { Diagram } from './types';

const ajv = new Ajv({ allErrors: true, strict: false });
const validateFn = ajv.compile(schema);

export interface ValidationIssue {
  path: string;
  message: string;
}

export function validate(value: unknown): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!validateFn(value)) {
    for (const e of validateFn.errors ?? [])
      issues.push({ path: e.instancePath || '/', message: e.message ?? 'invalid' });
  }
  if (issues.length) return issues;
  const d = value as Diagram;
  const ids = new Set<string>();
  for (const n of d.nodes) {
    if (ids.has(n.id))
      issues.push({ path: `/nodes/${n.id}`, message: `duplicate node id "${n.id}"` });
    ids.add(n.id);
  }
  const eids = new Set<string>();
  for (const e of d.edges) {
    if (eids.has(e.id))
      issues.push({ path: `/edges/${e.id}`, message: `duplicate edge id "${e.id}"` });
    eids.add(e.id);
    if (!ids.has(e.source))
      issues.push({
        path: `/edges/${e.id}/source`,
        message: `source "${e.source}" does not exist`,
      });
    if (!ids.has(e.target))
      issues.push({
        path: `/edges/${e.id}/target`,
        message: `target "${e.target}" does not exist`,
      });
  }
  return issues;
}
