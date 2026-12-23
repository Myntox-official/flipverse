import { ErrorCodes } from '../apperr/codes';
import { badRequest, forbidden, notFound, validationError } from '../apperr/error';
import type { Collection, CollectionListResponse } from '../domain/flipbook';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgUuidArray, type PgExecutor } from '../platform/postgres/tx';
import { isUUID } from '../util/crypto';
import { VALID_COLLECTION_COLORS } from './categoryRepo';

export const MAX_COLLECTION_DEPTH = 3;

interface CollectionRow {
  id: string;
  user_id: string;
  organization_id: string | null;
  parent_id: string | null;
  name: string;
  color: string;
  depth?: number;
  book_count?: number;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapCollectionRow(row: CollectionRow, fallbackDepth = 1): Collection {
  return {
    id: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    parentId: row.parent_id,
    name: row.name,
    color: row.color,
    depth: Number(row.depth ?? fallbackDepth),
    bookCount: Number(row.book_count ?? 0),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at)
  };
}

export class CollectionRepo {
  async list(db: PgExecutor, userId: string, orgId: string): Promise<CollectionListResponse> {
    try {
      const [countsRows, treeRows] = await Promise.all([
        db`
          SELECT
            COUNT(*)::int AS total_count,
            COUNT(*) FILTER (WHERE collection_id IS NULL)::int AS unfiled_count
          FROM public.flipbooks
          WHERE deleted_at IS NULL AND (
            (${orgId} <> '' AND (workspace_id = NULLIF(${orgId}, '')::uuid OR org_id = NULLIF(${orgId}, '')::uuid))
            OR (${orgId} = '' AND user_id = ${userId} AND org_id IS NULL)
          )
        ` as unknown as Promise<Array<{ total_count: number; unfiled_count: number }>>,
        db`
          WITH RECURSIVE tree AS (
            SELECT id, user_id, organization_id, parent_id, name, color, created_at, updated_at, 1 AS depth
            FROM public.collections
            WHERE parent_id IS NULL AND (
              (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
              OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
            )
            UNION ALL
            SELECT c.id, c.user_id, c.organization_id, c.parent_id, c.name, c.color, c.created_at, c.updated_at, t.depth + 1
            FROM public.collections c
            JOIN tree t ON c.parent_id = t.id
            WHERE t.depth < 3
          )
          SELECT t.id::text AS id, t.user_id, t.organization_id::text AS organization_id,
                 t.parent_id::text AS parent_id, t.name, t.color, t.depth,
                 COUNT(f.id)::int AS book_count, t.created_at, t.updated_at
          FROM tree t
          LEFT JOIN public.flipbooks f ON f.collection_id = t.id AND f.deleted_at IS NULL
          GROUP BY t.id, t.user_id, t.organization_id, t.parent_id, t.name, t.color, t.depth, t.created_at, t.updated_at
          ORDER BY t.depth ASC, lower(t.name) ASC
        ` as unknown as Promise<CollectionRow[]>
      ]);
      return {
        collections: treeRows.map((row) => mapCollectionRow(row)),
        totalCount: Number(countsRows[0]?.total_count ?? 0),
        unfiledCount: Number(countsRows[0]?.unfiled_count ?? 0)
      };
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async create(
    db: PgExecutor,
    userId: string,
    orgId: string,
    parentId: string | null | undefined,
    name: string,
    color = 'blue'
  ): Promise<Collection> {
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) {
      throw validationError('Folder name must be 1 to 80 characters.', [
        { field: 'name', code: 'OUT_OF_RANGE', message: 'must be 1..80 characters' }
      ]);
    }
    const resolvedColor = color || 'blue';
    if (!VALID_COLLECTION_COLORS.has(resolvedColor)) {
      throw validationError('Invalid folder color.', [
        { field: 'color', code: 'INVALID_ENUM', message: 'invalid folder color' }
      ]);
    }
    const cleanParent = parentId && parentId.trim() ? parentId.trim() : null;
    if (cleanParent && !isUUID(cleanParent)) {
      throw badRequest('Invalid parent folder ID.');
    }

    let depth = 1;
    try {
      if (cleanParent) {
        const ancRows = (await db`
          WITH RECURSIVE anc AS (
            SELECT id, parent_id, 1 AS d
            FROM public.collections
            WHERE id = ${cleanParent}::uuid AND (
              (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
              OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
            )
            UNION ALL
            SELECT c.id, c.parent_id, a.d + 1
            FROM public.collections c
            JOIN anc a ON c.id = a.parent_id
            WHERE a.d < 10
          )
          SELECT COALESCE(MAX(d), 0)::int AS max_depth FROM anc
        `) as unknown as Array<{ max_depth: number }>;
        const parentDepth = Number(ancRows[0]?.max_depth ?? 0);
        if (parentDepth === 0) {
          throw notFound('Parent folder not found.');
        }
        depth = parentDepth + 1;
        if (depth > MAX_COLLECTION_DEPTH) {
          throw validationError('Folders can only be nested up to 3 levels deep.', [
            { field: 'parentId', code: 'MAX_DEPTH', message: 'max nesting depth is 3' }
          ]);
        }
      }

      const rows = (await db`
        INSERT INTO public.collections (user_id, organization_id, workspace_id, parent_id, name, color)
        VALUES (
          ${userId},
          NULLIF(${orgId}, '')::uuid,
          COALESCE(
            NULLIF(${orgId}, '')::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${cleanParent}::uuid, ${trimmed}, ${resolvedColor}
        )
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  parent_id::text AS parent_id, name, color, created_at, updated_at
      `) as unknown as CollectionRow[];
      const row = rows[0];
      if (!row) throw notFound('Folder could not be created.');
      return mapCollectionRow(row, depth);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async update(
    db: PgExecutor,
    userId: string,
    orgId: string,
    id: string,
    patch: { name?: string; color?: string; parentId?: string | null; setParent: boolean }
  ): Promise<Collection> {
    if (!isUUID(id)) {
      throw badRequest('Invalid folder ID.');
    }

    try {
      const existingRows = (await db`
        SELECT name, color, parent_id::text AS parent_id
        FROM public.collections
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        LIMIT 1
      `) as unknown as Array<{ name: string; color: string; parent_id: string | null }>;
      const current = existingRows[0];
      if (!current) throw notFound('Folder not found.');

      let nextName = current.name;
      if (patch.name !== undefined) {
        const trimmed = patch.name.trim();
        if (trimmed.length < 1 || trimmed.length > 80) {
          throw validationError('Folder name must be 1 to 80 characters.');
        }
        nextName = trimmed;
      }

      let nextColor = current.color;
      if (patch.color !== undefined) {
        if (!VALID_COLLECTION_COLORS.has(patch.color)) {
          throw validationError('Invalid folder color.');
        }
        nextColor = patch.color;
      }

      let nextParent = current.parent_id;
      if (patch.setParent) {
        if (!patch.parentId || !patch.parentId.trim()) {
          nextParent = null;
        } else {
          const p = patch.parentId.trim();
          if (!isUUID(p)) throw badRequest('Invalid parent folder ID.');
          if (p === id) {
            throw validationError('A folder cannot be moved into itself.');
          }
          const ancRows = (await db`
            WITH RECURSIVE anc AS (
              SELECT id, parent_id, 1 AS d
              FROM public.collections
              WHERE id = ${p}::uuid AND (
                (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
                OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
              )
              UNION ALL
              SELECT c.id, c.parent_id, a.d + 1
              FROM public.collections c
              JOIN anc a ON c.id = a.parent_id
              WHERE a.d < 10
            )
            SELECT COALESCE(BOOL_OR(id = ${id}::uuid), false) AS is_cycle,
                   COALESCE(MAX(d), 0)::int AS max_depth
            FROM anc
          `) as unknown as Array<{ is_cycle: boolean; max_depth: number }>;
          const parentDepth = Number(ancRows[0]?.max_depth ?? 0);
          if (parentDepth === 0) {
            throw notFound('Target parent folder not found.');
          }
          if (ancRows[0]?.is_cycle) {
            throw validationError('Cannot move a folder into its own descendant.');
          }
          const subRows = (await db`
            WITH RECURSIVE sub AS (
              SELECT id, 1 AS h FROM public.collections WHERE id = ${id}::uuid
              UNION ALL
              SELECT c.id, s.h + 1
              FROM public.collections c
              JOIN sub s ON c.parent_id = s.id
              WHERE s.h < 10
            )
            SELECT COALESCE(MAX(h), 1)::int AS max_h FROM sub
          `) as unknown as Array<{ max_h: number }>;
          const subHeight = Number(subRows[0]?.max_h ?? 1);
          if (parentDepth + subHeight > MAX_COLLECTION_DEPTH) {
            throw validationError('Moving this folder would exceed the maximum depth of 3.');
          }
          nextParent = p;
        }
      }

      const updatedRows = (await db`
        UPDATE public.collections
        SET name = ${nextName}, color = ${nextColor}, parent_id = ${nextParent}::uuid, updated_at = now()
        WHERE id = ${id}::uuid
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  parent_id::text AS parent_id, name, color, created_at, updated_at
      `) as unknown as CollectionRow[];
      const updated = updatedRows[0];
      if (!updated) throw notFound('Folder not found.');
      return mapCollectionRow(updated);
    } catch (err) {
      throw mapPostgresError(err, 'Folder not found.');
    }
  }

  async delete(tx: PgExecutor, userId: string, orgId: string, id: string): Promise<void> {
    if (!isUUID(id)) {
      throw badRequest('Invalid folder ID.');
    }
    try {
      const rows = (await tx`
        SELECT parent_id::text AS parent_id
        FROM public.collections
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        LIMIT 1
      `) as unknown as Array<{ parent_id: string | null }>;
      if (rows.length === 0) {
        throw notFound('Folder not found.');
      }
      const parentId = rows[0].parent_id;
      await tx`
        UPDATE public.collections
        SET parent_id = ${parentId}::uuid, updated_at = now()
        WHERE parent_id = ${id}::uuid
      `;
      await tx`
        UPDATE public.flipbooks
        SET collection_id = NULL, updated_at = now()
        WHERE collection_id = ${id}::uuid
      `;
      await tx`DELETE FROM public.collections WHERE id = ${id}::uuid`;
    } catch (err) {
      throw mapPostgresError(err, 'Folder not found.');
    }
  }

  async moveFlipbooks(
    tx: PgExecutor,
    userId: string,
    orgId: string,
    flipbookIds: string[],
    collectionId: string | null | undefined
  ): Promise<number> {
    if (flipbookIds.length === 0 || flipbookIds.length > 100) {
      throw validationError('Provide between 1 and 100 flipbook IDs.');
    }
    for (const bid of flipbookIds) {
      if (!isUUID(bid)) throw badRequest('Invalid flipbook ID.');
    }
    const cleanTarget = collectionId && collectionId.trim() ? collectionId.trim() : null;
    if (cleanTarget && !isUUID(cleanTarget)) {
      throw badRequest('Invalid folder ID.');
    }

    try {
      if (cleanTarget) {
        const existsRows = (await tx`
          SELECT EXISTS(
            SELECT 1 FROM public.collections
            WHERE id = ${cleanTarget}::uuid AND (
              (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
              OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
            )
          ) AS exists
        `) as unknown as Array<{ exists: boolean }>;
        if (!existsRows[0]?.exists) {
          throw forbidden(
            ErrorCodes.Forbidden,
            'Target folder does not belong to your workspace.'
          );
        }
      }

      const res = await tx`
        UPDATE public.flipbooks
        SET collection_id = ${cleanTarget}::uuid, updated_at = now()
        WHERE id = ANY(${toPgUuidArray(flipbookIds)}::uuid[]) AND deleted_at IS NULL AND (
          (${orgId} <> '' AND (workspace_id = NULLIF(${orgId}, '')::uuid OR org_id = NULLIF(${orgId}, '')::uuid))
          OR (${orgId} = '' AND user_id = ${userId} AND org_id IS NULL)
        )
      `;
      const count = (res as unknown as { count: number }).count;
      if (count !== flipbookIds.length) {
        throw forbidden(
          ErrorCodes.Forbidden,
          'One or more flipbooks do not belong to your workspace.'
        );
      }
      return count;
    } catch (err) {
      throw mapPostgresError(err);
    }
  }
}
