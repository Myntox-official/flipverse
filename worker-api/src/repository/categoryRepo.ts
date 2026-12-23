import { ErrorCodes } from '../apperr/codes';
import { badRequest, forbidden, notFound, validationError } from '../apperr/error';
import type { Category, Flipbook } from '../domain/flipbook';
import { mapPostgresError } from '../platform/postgres/errorMap';
import { toPgUuidArray, type PgExecutor } from '../platform/postgres/tx';
import { isUUID } from '../util/crypto';

export const VALID_COLLECTION_COLORS = new Set([
  'blue',
  'coral',
  'tangerine',
  'rose',
  'amber',
  'blush',
  'sand',
  'emerald',
  'teal',
  'slate'
]);

interface CategoryRow {
  id: string;
  user_id: string;
  organization_id: string | null;
  name: string;
  slug: string;
  color: string;
  ebook_count?: number;
  created_at?: string;
}

function slugifyCategory(name: string): string {
  const s = name.trim().toLowerCase();
  let out = '';
  let prevDash = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if ((code >= 97 && code <= 122) || (code >= 48 && code <= 57)) {
      out += s[i];
      prevDash = false;
    } else if (!prevDash && out.length > 0) {
      out += '-';
      prevDash = true;
    }
  }
  const trimmed = out.replace(/^-+|-+$/g, '');
  if (!trimmed) return 'category';
  return trimmed.length > 64 ? trimmed.slice(0, 64) : trimmed;
}

function mapCategoryRow(row: CategoryRow): Category {
  return {
    id: row.id,
    userId: row.user_id,
    organizationId: row.organization_id,
    name: row.name,
    slug: row.slug,
    color: row.color,
    ...(row.ebook_count !== undefined ? { ebookCount: Number(row.ebook_count) } : {}),
    ...(row.created_at ? { createdAt: row.created_at } : {})
  };
}

export class CategoryRepo {
  async list(db: PgExecutor, userId: string, orgId: string): Promise<Category[]> {
    try {
      const rows = (await db`
        SELECT
          c.id::text AS id,
          c.user_id,
          c.organization_id::text AS organization_id,
          c.name,
          c.slug,
          c.color,
          COUNT(f.id)::int AS ebook_count,
          c.created_at::text AS created_at
        FROM public.categories c
        LEFT JOIN public.ebook_categories ec ON ec.category_id = c.id
        LEFT JOIN public.flipbooks f ON f.id = ec.ebook_id AND f.deleted_at IS NULL
        WHERE (
          (${orgId} <> '' AND c.organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND c.user_id = ${userId} AND c.organization_id IS NULL)
        )
        GROUP BY c.id
        ORDER BY lower(c.name) ASC
      `) as unknown as CategoryRow[];
      return rows.map(mapCategoryRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async create(
    db: PgExecutor,
    userId: string,
    orgId: string,
    name: string,
    color = 'blue'
  ): Promise<Category> {
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > 48) {
      throw validationError('Category name must be 1 to 48 characters.', [
        { field: 'name', code: 'INVALID_LENGTH', message: '1 to 48 characters required' }
      ]);
    }
    const resolvedColor = color || 'blue';
    if (!VALID_COLLECTION_COLORS.has(resolvedColor)) {
      throw validationError('Invalid category color.', [
        { field: 'color', code: 'INVALID_COLOR', message: 'invalid color' }
      ]);
    }
    const slug = slugifyCategory(trimmed);
    try {
      const rows = (await db`
        INSERT INTO public.categories (user_id, organization_id, workspace_id, name, slug, color)
        VALUES (
          ${userId},
          NULLIF(${orgId}, '')::uuid,
          COALESCE(
            NULLIF(${orgId}, '')::uuid,
            (SELECT id FROM public.workspaces WHERE owner_user_id = ${userId} AND type = 'personal' AND deleted_at IS NULL LIMIT 1)
          ),
          ${trimmed}, ${slug}, ${resolvedColor}
        )
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  name, slug, color, created_at::text AS created_at
      `) as unknown as CategoryRow[];
      const row = rows[0];
      if (!row) throw notFound('Category could not be created.');
      return mapCategoryRow(row);
    } catch (err) {
      throw mapPostgresError(err, 'A category with this name already exists.');
    }
  }

  async update(
    db: PgExecutor,
    userId: string,
    orgId: string,
    id: string,
    patch: { name?: string; color?: string }
  ): Promise<Category> {
    if (!isUUID(id)) {
      throw badRequest('Invalid category ID.');
    }
    let nextName: string | null = null;
    let nextSlug: string | null = null;
    if (patch.name !== undefined) {
      const trimmed = patch.name.trim();
      if (trimmed.length === 0 || trimmed.length > 48) {
        throw validationError('Category name must be 1 to 48 characters.', [
          { field: 'name', code: 'INVALID_LENGTH', message: '1 to 48 characters required' }
        ]);
      }
      nextName = trimmed;
      nextSlug = slugifyCategory(trimmed);
    }
    let nextColor: string | null = null;
    if (patch.color !== undefined) {
      if (!VALID_COLLECTION_COLORS.has(patch.color)) {
        throw validationError('Invalid category color.', [
          { field: 'color', code: 'INVALID_COLOR', message: 'invalid color' }
        ]);
      }
      nextColor = patch.color;
    }

    try {
      const rows = (await db`
        UPDATE public.categories
        SET
          name = COALESCE(NULLIF(btrim(${nextName}), ''), name),
          slug = COALESCE(NULLIF(${nextSlug}, ''), slug),
          color = COALESCE(NULLIF(${nextColor}, ''), color)
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
        RETURNING id::text AS id, user_id, organization_id::text AS organization_id,
                  name, slug, color, created_at::text AS created_at
      `) as unknown as CategoryRow[];
      const row = rows[0];
      if (!row) throw notFound('Category not found.');
      return mapCategoryRow(row);
    } catch (err) {
      throw mapPostgresError(err, 'Category not found.');
    }
  }

  async delete(db: PgExecutor, userId: string, orgId: string, id: string): Promise<void> {
    if (!isUUID(id)) {
      throw badRequest('Invalid category ID.');
    }
    try {
      const res = await db`
        DELETE FROM public.categories
        WHERE id = ${id}::uuid AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
      `;
      if ((res as unknown as { count: number }).count === 0) {
        throw notFound('Category not found.');
      }
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async setEbookCategories(
    tx: PgExecutor,
    userId: string,
    orgId: string,
    ebookId: string,
    categoryIds: string[]
  ): Promise<Category[]> {
    const seen = new Set<string>();
    const dedup: string[] = [];
    for (const rawId of categoryIds) {
      const cid = rawId.trim();
      if (!cid) continue;
      if (!isUUID(cid)) throw badRequest('Invalid category ID.');
      if (!seen.has(cid)) {
        seen.add(cid);
        dedup.push(cid);
      }
    }
    if (dedup.length > 10) {
      throw validationError('An ebook can have at most 10 categories.', [
        { field: 'categoryIds', code: 'TOO_MANY_CATEGORIES', message: 'maximum 10 categories' }
      ]);
    }

    try {
      await tx`DELETE FROM public.ebook_categories WHERE ebook_id = ${ebookId}::uuid`;
      if (dedup.length === 0) return [];
      const rows = (await tx`
        SELECT id::text AS id, user_id, organization_id::text AS organization_id,
               name, slug, color, created_at::text AS created_at
        FROM public.categories
        WHERE id = ANY(${toPgUuidArray(dedup)}::uuid[]) AND (
          (${orgId} <> '' AND organization_id = NULLIF(${orgId}, '')::uuid)
          OR (${orgId} = '' AND user_id = ${userId} AND organization_id IS NULL)
        )
      `) as unknown as CategoryRow[];
      if (rows.length !== dedup.length) {
        throw forbidden(
          ErrorCodes.Forbidden,
          'One or more categories do not belong to this workspace.'
        );
      }
      await tx`
        INSERT INTO public.ebook_categories (ebook_id, category_id, workspace_id)
        SELECT f.id, unnest(${toPgUuidArray(dedup)}::uuid[]), f.workspace_id
        FROM public.flipbooks f
        WHERE f.id = ${ebookId}::uuid
        ON CONFLICT (ebook_id, category_id) DO NOTHING
      `;
      return rows.map(mapCategoryRow);
    } catch (err) {
      throw mapPostgresError(err);
    }
  }

  async attachCategoriesToFlipbooks(db: PgExecutor, books: Flipbook[]): Promise<void> {
    if (books.length === 0) return;
    const ids = books.map((b) => b.id).filter((id) => isUUID(id));
    if (ids.length === 0) return;
    try {
      const rows = (await db`
        SELECT ec.ebook_id::text AS ebook_id, c.id::text AS id, c.name, c.slug, c.color
        FROM public.ebook_categories ec
        JOIN public.categories c ON c.id = ec.category_id
        WHERE ec.ebook_id = ANY(${toPgUuidArray(ids)}::uuid[])
        ORDER BY lower(c.name) ASC
      `) as unknown as Array<{ ebook_id: string; id: string; name: string; slug: string; color: string }>;
      const byBook = new Map<string, Category[]>();
      for (const row of rows) {
        const list = byBook.get(row.ebook_id) ?? [];
        list.push({ id: row.id, name: row.name, slug: row.slug, color: row.color });
        byBook.set(row.ebook_id, list);
      }
      for (const book of books) {
        const cats = byBook.get(book.id);
        if (cats) book.categories = cats;
      }
    } catch {
      return;
    }
  }
}
