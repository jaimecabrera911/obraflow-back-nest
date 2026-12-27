import type { DesignProject } from './designs.repository.js';

/** Costos estimados dentro del JSON de versiones (módulos y especificaciones de material). */
const COST_KEYS = ['estimatedUnitCost', 'estimatedCost', 'estimatedPrice'];

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

function walk(node: unknown, visit: (obj: Raw) => Raw): unknown {
  if (Array.isArray(node)) return node.map((child) => walk(child, visit));
  if (!isObj(node)) return node;
  return visit(Object.fromEntries(Object.entries(node).map(([k, v]) => [k, walk(v, visit)])));
}

/** RN-001: las claves de costo se omiten (son opcionales en la app). */
export function redactDesign(design: DesignProject): DesignProject {
  const versions = walk(design.versions, (obj) => {
    for (const key of COST_KEYS) delete obj[key];
    return obj;
  }) as unknown[];
  return { ...design, versions };
}

/** Al guardar sin ver costos, los elementos existentes (por id) recuperan los suyos. */
export function restoreDesignCosts<T extends { versions: unknown[] }>(stored: DesignProject, incoming: T): T {
  const costs = new Map<string, Raw>();
  walk(stored.versions, (obj) => {
    if (typeof obj.id === 'string') {
      costs.set(obj.id, Object.fromEntries(COST_KEYS.filter((k) => k in obj).map((k) => [k, obj[k]])));
    }
    return obj;
  });
  const versions = walk(incoming.versions, (obj) =>
    typeof obj.id === 'string' ? { ...obj, ...costs.get(obj.id) } : obj,
  ) as unknown[];
  return { ...incoming, versions };
}
