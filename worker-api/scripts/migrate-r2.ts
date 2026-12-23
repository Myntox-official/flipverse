import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import postgres from 'postgres';
import { AwsClient } from 'aws4fetch';

function isLocalLegacyPath(val: string): boolean {
  const v = val.trim();
  if (!v) return false;
  const lower = v.toLowerCase();
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('data:') ||
    lower.startsWith('tenants/') ||
    lower.startsWith('flipbooks/')
  ) {
    return false;
  }
  return v.startsWith('/uploads/') || !v.includes('://');
}

function detectMime(ext: string): string {
  switch (ext) {
    case '.pdf':
      return 'application/pdf';
    case '.webp':
      return 'image/webp';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    default:
      return 'application/octet-stream';
  }
}

async function main(): Promise<void> {
  const execute = process.argv.includes('--execute');
  const sourceIdx = process.argv.indexOf('--source-dir');
  const sourceDir =
    sourceIdx >= 0 && process.argv[sourceIdx + 1] ? process.argv[sourceIdx + 1]! : './uploads';

  const dbUrl = (process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || '').trim();
  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (process.env.R2_BUCKET_NAME || 'flipverse').trim();

  if (!dbUrl || !accountId || !accessKeyId || !secretAccessKey) {
    console.error('DATABASE_URL, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY are required.');
    process.exit(1);
  }

  const sql = postgres(dbUrl, { max: 2, prepare: false });
  const aws = new AwsClient({ accessKeyId, secretAccessKey, region: 'auto', service: 's3' });
  const endpoint = `https://${accountId}.r2.cloudflarestorage.com/${bucket}`;

  let totalScanned = 0;
  let uploaded = 0;
  let alreadyMigrated = 0;
  let missingOnDisk = 0;
  let failed = 0;

  try {
    const rows = (await sql`
      SELECT id::text AS id, COALESCE(storage_path, '') AS storage_path, COALESCE(thumbnail_url, '') AS thumbnail_url
      FROM public.flipbooks
      WHERE deleted_at IS NULL
    `) as unknown as Array<{ id: string; storage_path: string; thumbnail_url: string }>;

    for (const item of rows) {
      totalScanned += 1;
      const needsSource = isLocalLegacyPath(item.storage_path);
      const needsCover = isLocalLegacyPath(item.thumbnail_url);
      if (!needsSource && !needsCover) {
        alreadyMigrated += 1;
        continue;
      }

      const migrateField = async (rawPath: string, kind: string): Promise<string | null> => {
        const rel = rawPath.trim().replace(/^\/uploads\//, '').replace(/^\/+/, '');
        const diskPath = path.join(sourceDir, rel);
        let data: Buffer;
        try {
          data = await fs.readFile(diskPath);
        } catch {
          missingOnDisk += 1;
          return null;
        }
        const ext = path.extname(diskPath).toLowerCase() || '.bin';
        const key = `flipbooks/${item.id}/${kind}/${crypto.randomUUID()}${ext}`;
        if (!execute) {
          console.log(JSON.stringify({ level: 'info', msg: 'dry_run_upload', flipbookId: item.id, key }));
          return key;
        }
        const res = await aws.fetch(`${endpoint}/${key}`, {
          method: 'PUT',
          headers: { 'Content-Type': detectMime(ext) },
          body: data
        });
        if (!res.ok) {
          failed += 1;
          return null;
        }
        uploaded += 1;
        return key;
      };

      let nextSource = item.storage_path;
      let nextCover = item.thumbnail_url;
      let changed = false;

      if (needsSource) {
        const k = await migrateField(item.storage_path, 'source');
        if (k) {
          nextSource = k;
          changed = true;
        }
      }
      if (needsCover) {
        const k = await migrateField(item.thumbnail_url, 'cover');
        if (k) {
          nextCover = k;
          changed = true;
        }
      }

      if (changed && execute) {
        await sql`
          UPDATE public.flipbooks
          SET storage_path = NULLIF(${nextSource}, ''),
              thumbnail_url = NULLIF(${nextCover}, ''),
              updated_at = now()
          WHERE id = ${item.id}::uuid
        `;
      }
    }

    console.log(
      JSON.stringify({
        level: 'info',
        msg: 'migrate_r2_summary',
        dryRun: !execute,
        totalScanned,
        uploaded,
        alreadyMigrated,
        missingOnDisk,
        failed
      })
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
