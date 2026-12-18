import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '../../common/http/api-error.js';
import { DatabaseService } from '../../database/database.service.js';
import type { DbTx } from '../../database/transaction.js';
import type { CatalogKind } from '../catalog.schemas.js';
import {
  MAX_GROUP_DEPTH,
  type CatalogGroup,
  type SaveGroupInput,
} from './groups.types.js';

type Row = {
  id: string;
  parent_id: string | null;
  name: string;
  kind: CatalogKind | null;
  sort_order: number;
  is_active: boolean;
  item_count: number;
};

const toGroup = (r: Row): CatalogGroup => ({
  id: r.id,
  parentId: r.parent_id,
  name: r.name,
  kind: r.kind,
  sortOrder: r.sort_order,
  isActive: r.is_active,
  itemCount: Number(r.item_count),
});

const SELECT = `g.id, g.parent_id, g.name, g.kind, g.sort_order, g.is_active,
  (SELECT COUNT(*) FROM catalog_items i WHERE i.group_id = g.id) AS item_count
  FROM catalog_groups g`;

const bad = (message: string) => new ApiError(400, 'VALIDATION_ERROR', message);

/** Nodos del tenant (id, padre, nombre) para calcular rutas y profundidades. */
export async function loadGroupNodes(
  db: Pick<DbTx, 'query'>,
  tenantId: string,
): Promise<Map<string, { parentId: string | null; name: string }>> {
  const { rows } = await db.query<{
    id: string;
    parent_id: string | null;
    name: string;
  }>(`SELECT id, parent_id, name FROM catalog_groups WHERE tenant_id = $1`, [
    tenantId,
  ]);
  return new Map(
    rows.map((r) => [r.id, { parentId: r.parent_id, name: r.name }]),
  );
}

/** Nombres desde la raíz hasta el nodo. */
export function groupPath(
  nodes: Map<string, { parentId: string | null; name: string }>,
  id: string,
): string[] {
  const path: string[] = [];
  let cur: string | null = id;
  for (let i = 0; cur && i < 10; i++) {
    const n = nodes.get(cur);
    if (!n) break;
    path.unshift(n.name);
    cur = n.parentId;
  }
  return path;
}

@Injectable()
export class GroupsRepository {
  constructor(private readonly db: DatabaseService) {}

  async list(tenantId: string): Promise<CatalogGroup[]> {
    const { rows } = await this.db.query<Row>(
      `SELECT ${SELECT} WHERE g.tenant_id = $1 ORDER BY g.sort_order, lower(g.name)`,
      [tenantId],
    );
    return rows.map(toGroup);
  }

  async create(tenantId: string, input: SaveGroupInput): Promise<CatalogGroup> {
    return this.db.transaction(async (tx) => {
      const nodes = await loadGroupNodes(tx, tenantId);
      if (input.parentId) {
        if (!nodes.has(input.parentId)) throw bad('El grupo padre no existe');
        if (groupPath(nodes, input.parentId).length + 1 > MAX_GROUP_DEPTH)
          throw bad(`Los grupos admiten hasta ${MAX_GROUP_DEPTH} niveles`);
      }
      const id = randomUUID();
      await tx.query(
        `INSERT INTO catalog_groups (id, tenant_id, parent_id, name, kind, sort_order, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          id,
          tenantId,
          input.parentId ?? null,
          input.name,
          input.kind ?? null,
          input.sortOrder ?? 0,
          input.isActive ?? true,
        ],
      );
      const { rows } = await tx.query<Row>(`SELECT ${SELECT} WHERE g.id = $1`, [
        id,
      ]);
      return toGroup(rows[0]);
    });
  }

  /** Busca o crea (por nombre, sin distinguir mayúsculas) el grupo bajo `parentId`. */
  async findOrCreate(
    tx: DbTx,
    tenantId: string,
    parentId: string | null,
    name: string,
    kind: CatalogKind | null,
  ): Promise<string> {
    const found = await tx.query<{ id: string }>(
      `SELECT id FROM catalog_groups WHERE tenant_id = $1 AND parent_id IS NOT DISTINCT FROM $2 AND lower(name) = lower($3)`,
      [tenantId, parentId, name],
    );
    if (found.rows[0]) return found.rows[0].id;
    const nodes = await loadGroupNodes(tx, tenantId);
    if (parentId && groupPath(nodes, parentId).length + 1 > MAX_GROUP_DEPTH)
      throw bad(`Los grupos admiten hasta ${MAX_GROUP_DEPTH} niveles`);
    const id = randomUUID();
    await tx.query(
      `INSERT INTO catalog_groups (id, tenant_id, parent_id, name, kind) VALUES ($1, $2, $3, $4, $5)`,
      [id, tenantId, parentId, name, kind],
    );
    return id;
  }

  async update(
    tenantId: string,
    id: string,
    input: SaveGroupInput,
  ): Promise<CatalogGroup | null> {
    return this.db.transaction(async (tx) => {
      const nodes = await loadGroupNodes(tx, tenantId);
      const current = nodes.get(id);
      if (!current) return null;

      let parentId =
        input.parentId === undefined ? current.parentId : input.parentId;
      if (parentId !== current.parentId) {
        if (parentId) {
          if (!nodes.has(parentId)) throw bad('El grupo padre no existe');
          // Sin ciclos: el nuevo padre no puede ser el nodo ni uno de sus descendientes.
          if (
            groupPath(nodes, parentId).length &&
            this.isSelfOrDescendant(nodes, id, parentId)
          )
            throw bad('Un grupo no puede moverse dentro de sí mismo');
          const height = this.subtreeHeight(nodes, id);
          if (groupPath(nodes, parentId).length + height > MAX_GROUP_DEPTH)
            throw bad(`Los grupos admiten hasta ${MAX_GROUP_DEPTH} niveles`);
        }
      }
      parentId = parentId ?? null;
      const { rowCount } = await tx.query(
        `UPDATE catalog_groups SET name = $1, parent_id = $2,
           kind = CASE WHEN $3::boolean THEN $4 ELSE kind END,
           sort_order = COALESCE($5, sort_order), is_active = COALESCE($6, is_active), updated_at = now()
         WHERE id = $7 AND tenant_id = $8`,
        [
          input.name,
          parentId,
          input.kind !== undefined,
          input.kind ?? null,
          input.sortOrder ?? null,
          input.isActive ?? null,
          id,
          tenantId,
        ],
      );
      if (!rowCount) return null;
      const { rows } = await tx.query<Row>(`SELECT ${SELECT} WHERE g.id = $1`, [
        id,
      ]);
      return toGroup(rows[0]);
    });
  }

  private isSelfOrDescendant(
    nodes: Map<string, { parentId: string | null }>,
    ancestorId: string,
    candidateId: string,
  ): boolean {
    let cur: string | null = candidateId;
    for (let i = 0; cur && i < 10; i++) {
      if (cur === ancestorId) return true;
      cur = nodes.get(cur)?.parentId ?? null;
    }
    return false;
  }

  /** Niveles del subárbol (el nodo solo = 1). */
  private subtreeHeight(
    nodes: Map<string, { parentId: string | null }>,
    id: string,
  ): number {
    let best = 1;
    for (const [childId, n] of nodes) {
      if (n.parentId === id)
        best = Math.max(best, 1 + this.subtreeHeight(nodes, childId));
    }
    return best;
  }

  async delete(tenantId: string, id: string): Promise<boolean> {
    const r = await this.db.query(
      `DELETE FROM catalog_groups WHERE id = $1 AND tenant_id = $2`,
      [id, tenantId],
    );
    return (r.rowCount ?? 0) > 0;
  }
}
