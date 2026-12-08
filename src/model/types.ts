export type Shape = 'terminal' | 'step' | 'decision' | 'merge' | 'store' | 'io' | 'note' | 'group';
export type Role = 'default' | 'focal' | 'store' | 'external' | 'input' | 'optional' | 'risk';
export type Direction = 'TB' | 'LR';

export const SHAPES: Shape[] = [
  'terminal',
  'step',
  'decision',
  'merge',
  'store',
  'io',
  'note',
  'group',
];
export const ROLES: Role[] = ['default', 'focal', 'store', 'external', 'input', 'optional', 'risk'];

export interface DNode {
  id: string;
  label: string;
  sublabel?: string;
  shape?: Shape;
  role?: Role;
  parent?: string | null;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  pinned?: boolean;
  confidence?: number;
}

export interface DEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  style?: 'solid' | 'dashed';
  direction?: 'forward' | 'both' | 'none';
  highlight?: boolean;
  confidence?: number;
}

export interface DNote {
  action: string;
  detail: string;
}

export interface Diagram {
  $schema?: string;
  version: 1;
  meta?: {
    title?: string;
    type?: 'flowchart' | 'state' | 'tree' | 'architecture';
    direction?: Direction;
  };
  nodes: DNode[];
  edges: DEdge[];
  notes?: DNote[];
}

/** Laid-out geometry for a node (always fully populated). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
