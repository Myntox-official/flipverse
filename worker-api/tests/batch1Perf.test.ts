import { describe, expect, it } from 'vitest';
import type { Flipbook } from '../src/domain/flipbook';
import type { R2Client } from '../src/platform/r2/client';
import { CategoryRepo } from '../src/repository/categoryRepo';
import { MediaVaultRepo } from '../src/repository/mediaVaultRepo';
import { SharingRepo } from '../src/repository/sharingRepo';
import { resolveFlipbookListAssetUrls } from '../src/service/flipbookAssets';

function makeBook(id: string, assetIds: { logo?: string; bg?: string; audio?: string }): Flipbook {
  return {
    id,
    userId: 'user_1',
    slug: id,
    title: `Book ${id}`,
    description: '',
    pages: [],
    settings: {},
    styleConfig: {
      ...(assetIds.logo ? { logo: { assetId: assetIds.logo } } : {}),
      ...(assetIds.bg ? { background: { imageAssetId: assetIds.bg } } : {}),
      ...(assetIds.audio ? { backgroundAudio: { assetId: assetIds.audio } } : {})
    },
    visibility: 'public',
    publishStatus: 'published',
    passwordProtected: false,
    allowDownload: true,
    allowPrint: true,
    allowAiAssistant: false,
    sizeBytes: 0,
    views: 0,
    viewsCount: 0,
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

describe('Batch 1 DB & N+1 optimizations', () => {
  it('batches style media vault lookups into 1 SQL query across multiple flipbooks', async () => {
    const logoId = '11111111-1111-4111-8111-111111111111';
    const bgId = '22222222-2222-4222-8222-222222222222';
    const audioId = '33333333-3333-4333-8333-333333333333';

    const queries: string[] = [];
    const fakeDb = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      queries.push(q);
      return [
        {
          id: logoId,
          user_id: 'user_1',
          organization_id: null,
          asset_kind: 'logo',
          r2_key: 'vault/logo.png',
          original_filename: 'logo.png',
          mime_type: 'image/png',
          size_bytes: 123,
          duration_ms: null,
          width: 100,
          height: 100,
          created_at: new Date().toISOString()
        },
        {
          id: bgId,
          user_id: 'user_1',
          organization_id: null,
          asset_kind: 'background',
          r2_key: 'vault/bg.webp',
          original_filename: 'bg.webp',
          mime_type: 'image/webp',
          size_bytes: 456,
          duration_ms: null,
          width: 1920,
          height: 1080,
          created_at: new Date().toISOString()
        },
        {
          id: audioId,
          user_id: 'user_1',
          organization_id: null,
          asset_kind: 'audio',
          r2_key: 'vault/audio.mp3',
          original_filename: 'audio.mp3',
          mime_type: 'audio/mpeg',
          size_bytes: 789,
          duration_ms: 5000,
          width: null,
          height: null,
          created_at: new Date().toISOString()
        }
      ];
    }) as never;

    const fakeR2 = {
      bucketName: 'flipverse',
      isPresignConfigured: () => false,
      publicUrl: (key: string) => `https://cdn.example.com/${key}`
    } as unknown as R2Client;

    const items = [
      makeBook('book-1', { logo: logoId, bg: bgId, audio: audioId }),
      makeBook('book-2', { logo: logoId, bg: bgId, audio: audioId })
    ];

    await resolveFlipbookListAssetUrls(fakeDb, fakeR2, items, () => true);

    expect(queries).toHaveLength(1);
    expect(queries[0]).toContain('FROM public.media_assets');
    expect(queries[0]).toContain('ANY(');
    expect((items[0].styleConfig?.logo as Record<string, unknown>).imageUrl).toBe(
      'https://cdn.example.com/vault/logo.png'
    );
    expect((items[1].styleConfig?.backgroundAudio as Record<string, unknown>).audioUrl).toBe(
      'https://cdn.example.com/vault/audio.mp3'
    );
  });

  it('short-circuits MediaVaultRepo.getByIds cleanly when empty', async () => {
    let called = false;
    const fakeDb = (async () => {
      called = true;
      return [];
    }) as never;

    const repo = new MediaVaultRepo();
    const res = await repo.getByIds(fakeDb, ['', 'not-a-uuid']);
    expect(called).toBe(false);
    expect(res.size).toBe(0);
  });

  it('batches ebook_categories inserts into a single unnest SQL statement', async () => {
    const ebookId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const catA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const catB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
    const queries: string[] = [];

    const fakeTx = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      queries.push(q);
      if (q.includes('SELECT id::text AS id')) {
        return [
          { id: catA, user_id: 'user_1', organization_id: null, name: 'A', slug: 'a', color: 'blue', created_at: new Date().toISOString() },
          { id: catB, user_id: 'user_1', organization_id: null, name: 'B', slug: 'b', color: 'coral', created_at: new Date().toISOString() }
        ];
      }
      return [];
    }) as never;

    const repo = new CategoryRepo();
    const saved = await repo.setEbookCategories(fakeTx, 'user_1', '', ebookId, [catA, catB]);
    expect(saved).toHaveLength(2);
    const inserts = queries.filter((q) => q.includes('INSERT INTO public.ebook_categories'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toContain('unnest(');
  });

  it('batches share_link_invites inserts into a single unnest SQL statement', async () => {
    const bookId = '123e4567-e89b-12d3-a456-426614174000';
    const linkId = '223e4567-e89b-12d3-a456-426614174000';
    const queries: string[] = [];

    const fakeTx = (async (strings: TemplateStringsArray) => {
      const q = strings.join('?').replace(/\s+/g, ' ').trim();
      queries.push(q);
      if (q.includes('FROM public.profiles')) {
        return [{ plan_tier: 'enterprise', role: 'admin', is_suspended: false }];
      }
      if (q.includes('INSERT INTO public.share_links')) {
        return [
          {
            id: linkId,
            token: 'shr_test',
            resource_type: 'ebook',
            resource_id: bookId,
            organization_id: null,
            label: 'Team Link',
            access_mode: 'invite_only',
            has_passcode: false,
            allow_download: true,
            allow_print: true,
            allow_embed: false,
            allowed_embed_origins: [],
            include_subfolders: false,
            chapter_start_page: null,
            chapter_end_page: null,
            allowed_emails: ['a@example.com', 'b@example.com'],
            expires_at: null,
            max_views: null,
            view_count: 0,
            last_accessed_at: null,
            revoked_at: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          }
        ];
      }
      if (q.includes('FROM public.flipbooks')) {
        return [{ user_id: 'user_1', org_id: null, publish_status: 'published', visibility: 'public' }];
      }
      return [];
    }) as never;

    const repo = new SharingRepo();
    await repo.create(fakeTx, {
      userId: 'user_1',
      orgId: '',
      resourceType: 'ebook',
      resourceId: bookId,
      label: 'Team Link',
      accessMode: 'invite_only',
      passcode: '',
      allowDownload: true,
      allowPrint: true,
      allowEmbed: false,
      includeSubfolders: false,
      allowedEmails: ['a@example.com', 'b@example.com']
    });

    const inserts = queries.filter((q) => q.includes('INSERT INTO public.share_link_invites'));
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toContain('unnest(');
  });
});
