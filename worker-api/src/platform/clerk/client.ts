import { ErrorCodes } from '../../apperr/codes';
import { badRequest, forbidden } from '../../apperr/error';

export interface ClerkUserProfile {
  id: string;
  email: string;
  name: string;
  imageUrl: string;
  emailVerified: boolean;
  updatedAtMs: number;
}

export interface ClerkOAuthTokenInfo {
  provider: string;
  token: string;
  scopes: string[];
}

interface ClerkEmailAddress {
  id?: string;
  email_address?: string;
  verification?: { status?: string };
}

interface ClerkApiUser {
  id: string;
  first_name?: string | null;
  last_name?: string | null;
  username?: string | null;
  image_url?: string | null;
  primary_email_address_id?: string | null;
  email_addresses?: ClerkEmailAddress[];
  updated_at?: number;
}

export class ClerkApiClient {
  private readonly secretKey: string;
  private readonly baseUrl = 'https://api.clerk.com/v1';

  constructor(secretKey: string) {
    this.secretKey = secretKey.trim();
  }

  private authHeaders(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.secretKey}`,
      Accept: 'application/json'
    };
  }

  async fetchUserProfile(clerkUserId: string): Promise<ClerkUserProfile | null> {
    if (!clerkUserId) throw badRequest('clerkUserId is required');
    if (!this.secretKey) return null;

    const res = await fetch(`${this.baseUrl}/users/${encodeURIComponent(clerkUserId)}`, {
      headers: this.authHeaders(),
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return null;

    const u = (await res.json()) as ClerkApiUser;
    const primary =
      u.email_addresses?.find((ea) => ea.id && ea.id === u.primary_email_address_id) ??
      u.email_addresses?.[0];
    const email = (primary?.email_address ?? '').trim().toLowerCase();
    const first = (u.first_name ?? '').trim();
    const last = (u.last_name ?? '').trim();
    const name = `${first} ${last}`.trim() || (u.username ?? '').trim();

    return {
      id: u.id,
      email,
      name,
      imageUrl: (u.image_url ?? '').trim(),
      emailVerified: primary?.verification?.status === 'verified',
      updatedAtMs: typeof u.updated_at === 'number' ? u.updated_at : Date.now()
    };
  }

  async fetchOAuthAccessToken(
    clerkUserId: string,
    provider: string,
    requiredScopes: string[] = []
  ): Promise<ClerkOAuthTokenInfo> {
    if (!clerkUserId || !provider) {
      throw badRequest('clerkUserId and provider are required');
    }
    const res = await fetch(
      `${this.baseUrl}/users/${encodeURIComponent(clerkUserId)}/oauth_access_tokens/${encodeURIComponent(provider)}`,
      {
        headers: this.authHeaders(),
        signal: AbortSignal.timeout(5000)
      }
    );
    if (!res.ok) {
      throw forbidden(
        ErrorCodes.OAuthReconnect,
        `OAuth connection for ${provider} must be reconnected.`
      );
    }
    const list = (await res.json()) as Array<{
      provider?: string;
      token?: string;
      scopes?: string[];
    }>;
    const first = Array.isArray(list) ? list[0] : undefined;
    if (!first || !first.token) {
      throw forbidden(
        ErrorCodes.OAuthReconnect,
        `No active ${provider} OAuth token found. Please reconnect your account.`
      );
    }
    const scopes = Array.isArray(first.scopes) ? first.scopes.map((s) => s.trim()) : [];
    const scopeSet = new Set(scopes);
    for (const reqScope of requiredScopes) {
      if (!scopeSet.has(reqScope)) {
        throw forbidden(
          ErrorCodes.OAuthReconnect,
          `Missing required ${provider} OAuth scope "${reqScope}". Please reconnect.`
        );
      }
    }
    return {
      provider: first.provider || provider,
      token: first.token,
      scopes
    };
  }

  async revokeUserSessions(clerkUserId: string): Promise<number> {
    if (!clerkUserId || !this.secretKey) return 0;
    const listRes = await fetch(
      `${this.baseUrl}/sessions?user_id=${encodeURIComponent(clerkUserId)}&status=active`,
      {
        headers: this.authHeaders(),
        signal: AbortSignal.timeout(5000)
      }
    );
    if (!listRes.ok) return 0;
    const sessions = (await listRes.json()) as Array<{ id?: string }>;
    if (!Array.isArray(sessions) || sessions.length === 0) return 0;
    let revoked = 0;
    await Promise.all(
      sessions
        .map((s) => s.id)
        .filter((id): id is string => Boolean(id))
        .map(async (sid) => {
          const res = await fetch(`${this.baseUrl}/sessions/${encodeURIComponent(sid)}/revoke`, {
            method: 'POST',
            headers: this.authHeaders(),
            signal: AbortSignal.timeout(5000)
          });
          if (res.ok) revoked += 1;
        })
    );
    return revoked;
  }
}
