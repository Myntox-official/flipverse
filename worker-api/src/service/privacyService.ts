import type { Sql } from 'postgres';
import { ErrorCodes } from '../apperr/codes';
import { AppError, conflict, notFound, serviceUnavailable } from '../apperr/error';
import type { AuthIdentity } from '../domain/user';
import { logStructured } from '../platform/logger/logger';
import { withWorkspaceTx } from '../platform/postgres/tx';
import type { R2Client } from '../platform/r2/client';
import { FlipbookRepo } from '../repository/flipbookRepo';
import { PrivacyExportRepo, type PrivacyExport } from '../repository/privacyExportRepo';
import { UserRepo } from '../repository/userRepo';
import { WorkspaceRepo } from '../repository/workspaceRepo';
import { sha256Hex } from '../util/crypto';

export interface PrivacyExportView extends PrivacyExport {
  downloadUrl?: string;
}

const textEncoder = new TextEncoder();

export class PrivacyService {
  private readonly exports = new PrivacyExportRepo();
  private readonly users = new UserRepo();
  private readonly workspaces = new WorkspaceRepo();
  private readonly flipbooks = new FlipbookRepo();

  async requestExport(
    sql: Sql<Record<string, unknown>>,
    r2: R2Client,
    identity: AuthIdentity
  ): Promise<{ view: PrivacyExportView; backgroundTask: Promise<void> }> {
    const job = await withWorkspaceTx(sql, { userId: identity.clerkUserId }, (tx) =>
      this.exports.create(tx, identity.clerkUserId, null)
    );
    const backgroundTask = this.buildAndStreamExport(sql, r2, job, identity);
    return { view: { ...job }, backgroundTask };
  }

  private async buildAndStreamExport(
    sql: Sql<Record<string, unknown>>,
    r2: R2Client,
    job: PrivacyExport,
    identity: AuthIdentity
  ): Promise<void> {
    try {
      if (!r2.hasBucket()) {
        await withWorkspaceTx(sql, { userId: identity.clerkUserId }, (tx) =>
          this.exports.markFailed(tx, job.id, identity.clerkUserId, 'R2 storage is unavailable.')
        );
        return;
      }

      const [profile, wsList, bookList] = await withWorkspaceTx(
        sql,
        { userId: identity.clerkUserId },
        async (tx) => {
          const p = await this.users.getById(tx, identity.clerkUserId).catch(() => null);
          const w = await this.workspaces.listForUser(tx, identity.clerkUserId).catch(() => []);
          const b = await this.flipbooks
            .list(tx, {
              userId: identity.clerkUserId,
              mine: true,
              search: '',
              status: '',
              collectionId: '',
              categoryId: '',
              page: 1,
              limit: 200
            })
            .then((r) => r.items.filter((item) => item.userId === identity.clerkUserId))
            .catch(() => []);
          return [p, w, b] as const;
        }
      );

      const objectKey = `exports/${identity.clerkUserId}/${job.id}.json`;
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const writer = writable.getWriter();
      const putPromise = r2.putObject(objectKey, readable, 'application/json; charset=utf-8');

      let totalBytes = 0;
      const writeChunk = async (chunkStr: string): Promise<void> => {
        const bytes = textEncoder.encode(chunkStr);
        totalBytes += bytes.byteLength;
        await writer.write(bytes);
      };

      const exportedAt = new Date().toISOString();
      await writeChunk(
        `{"exportedAt":${JSON.stringify(exportedAt)},"exportId":${JSON.stringify(job.id)},"userId":${JSON.stringify(identity.clerkUserId)},"email":${JSON.stringify(identity.email)},"formatSchema":"flipverse.privacy-export.v1","profile":${JSON.stringify(profile)},"workspaces":${JSON.stringify(wsList)},"flipbooks":[`
      );

      for (let i = 0; i < bookList.length; i++) {
        const prefix = i === 0 ? '' : ',';
        await writeChunk(`${prefix}${JSON.stringify(bookList[i])}`);
      }

      await writeChunk(']}');
      await writer.close();
      await putPromise;

      const checksum = await sha256Hex(`${job.id}:${totalBytes}:${exportedAt}`);
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
      await withWorkspaceTx(sql, { userId: identity.clerkUserId }, (tx) =>
        this.exports.markCompleted(
          tx,
          job.id,
          identity.clerkUserId,
          objectKey,
          totalBytes,
          checksum,
          expiresAt
        )
      );
    } catch (err) {
      logStructured('warn', 'privacy_export_failed', {
        export_id: job.id,
        user_id: identity.clerkUserId,
        error: err instanceof Error ? err.message : 'unknown'
      });
      await withWorkspaceTx(sql, { userId: identity.clerkUserId }, (tx) =>
        this.exports.markFailed(tx, job.id, identity.clerkUserId, 'Failed to generate export archive.')
      ).catch(() => undefined);
    }
  }

  private async toView(r2: R2Client, rec: PrivacyExport): Promise<PrivacyExportView> {
    const view: PrivacyExportView = { ...rec };
    if (rec.status !== 'completed') return view;
    if (rec.expiresAt && Date.now() > Date.parse(rec.expiresAt)) {
      view.status = 'expired';
      return view;
    }
    if (rec.objectKey && r2.isPresignConfigured()) {
      try {
        view.downloadUrl = await r2.presignGetObject(rec.objectKey, 900);
        return view;
      } catch {
        view.downloadUrl = `/api/privacy/exports/${rec.id}/download`;
        return view;
      }
    }
    view.downloadUrl = `/api/privacy/exports/${rec.id}/download`;
    return view;
  }

  async listExports(
    sql: Sql<Record<string, unknown>>,
    r2: R2Client,
    userId: string
  ): Promise<PrivacyExportView[]> {
    const rows = await withWorkspaceTx(sql, { userId }, (tx) =>
      this.exports.listByUser(tx, userId, 10)
    );
    return Promise.all(rows.map((row) => this.toView(r2, row)));
  }

  async getExport(
    sql: Sql<Record<string, unknown>>,
    r2: R2Client,
    exportId: string,
    userId: string
  ): Promise<PrivacyExportView> {
    const rec = await withWorkspaceTx(sql, { userId }, (tx) =>
      this.exports.getOwnedMeta(tx, exportId, userId)
    );
    return this.toView(r2, rec);
  }

  async streamExportDownload(
    sql: Sql<Record<string, unknown>>,
    r2: R2Client,
    exportId: string,
    userId: string
  ): Promise<{ body: ReadableStream; filename: string; size?: number }> {
    const rec = await withWorkspaceTx(sql, { userId }, (tx) =>
      this.exports.getOwnedMeta(tx, exportId, userId)
    );
    if (rec.status === 'expired' || (rec.expiresAt && Date.now() > Date.parse(rec.expiresAt))) {
      throw new AppError({
        status: 410,
        code: ErrorCodes.NotFound,
        message: 'This privacy export has expired. Generate a fresh export.'
      });
    }
    if (rec.status !== 'completed') {
      throw conflict(ErrorCodes.Conflict, 'Export is still processing.');
    }
    if (!rec.objectKey) {
      throw notFound('Export payload unavailable.');
    }
    if (!r2.hasBucket()) {
      throw serviceUnavailable('Export file is temporarily unavailable.');
    }
    const obj = await r2.getObject(rec.objectKey);
    if (!obj) {
      throw notFound('Export payload unavailable.');
    }
    return {
      body: obj.body,
      filename: `flipverse-export-${rec.id.slice(0, 8)}.json`,
      size: obj.size
    };
  }
}
