import assert from 'node:assert/strict';
import {
  computeShareLinkStatus,
  resolveEmbedTargetUrl,
  resolveShareTargetUrl,
  syncPolicyFromAccessMode,
  syncPolicyFromVisibility
} from '../src/utils/shareAccessUtils';
import type { ShareLinkDTO } from '../src/services/rbacApi';

console.log('Running Share, QR & Access Control Utility Tests...');

const baseLink: ShareLinkDTO = {
  id: 'lnk_1',
  flipbookId: 'fb_1',
  createdBy: 'usr_1',
  token: 'tok_abc123',
  requireLogin: false,
  hasPasscode: false,
  viewCount: 3,
  allowDownload: true,
  allowPrint: true,
  allowAiAssistant: true,
  createdAt: '2026-01-01T00:00:00.000Z'
};

assert.equal(computeShareLinkStatus(baseLink, Date.parse('2026-02-01T00:00:00.000Z')), 'active');
assert.equal(computeShareLinkStatus({ ...baseLink, revokedAt: '2026-01-10T00:00:00.000Z' }), 'revoked');
assert.equal(
  computeShareLinkStatus({ ...baseLink, expiresAt: '2026-01-15T00:00:00.000Z' }, Date.parse('2026-02-01T00:00:00.000Z')),
  'expired'
);
assert.equal(computeShareLinkStatus({ ...baseLink, maxViews: 3 }), 'limit_reached');

const visRestricted = syncPolicyFromVisibility('restricted', 'public_link', false);
assert.equal(visRestricted.visibility, 'restricted');
assert.equal(visRestricted.accessMode, 'grant_only');
assert.equal(visRestricted.requireLogin, true);

const visUnlisted = syncPolicyFromVisibility('unlisted', 'grant_only', true);
assert.equal(visUnlisted.visibility, 'unlisted');
assert.equal(visUnlisted.accessMode, 'passcode');
assert.equal(visUnlisted.requireLogin, false);

const modeSso = syncPolicyFromAccessMode('org_sso', 'unlisted');
assert.equal(modeSso.visibility, 'restricted');
assert.equal(modeSso.requireLogin, true);

const modeLead = syncPolicyFromAccessMode('lead_gate', 'restricted');
assert.equal(modeLead.visibility, 'unlisted');
assert.equal(modeLead.requireLogin, false);

const unlistedWithToken = resolveShareTargetUrl({
  origin: 'https://flipverse.app',
  flipbook: { id: 'fb_1', slug: 'my-book' },
  activeShareToken: 'tok_abc123',
  visibility: 'unlisted'
});
assert.equal(unlistedWithToken.url, 'https://flipverse.app/s/tok_abc123');
assert.equal(unlistedWithToken.usesShareToken, true);
assert.equal(unlistedWithToken.needsShareToken, false);

const unlistedNoToken = resolveShareTargetUrl({
  origin: 'https://flipverse.app',
  flipbook: { id: 'fb_1', slug: 'my-book' },
  visibility: 'unlisted'
});
assert.equal(unlistedNoToken.needsShareToken, true);

const embedUnlisted = resolveEmbedTargetUrl({
  origin: 'https://flipverse.app',
  flipbook: { id: 'fb_1', slug: 'my-book' },
  activeShareToken: 'tok_abc123',
  visibility: 'unlisted'
});
assert.equal(embedUnlisted.embeddable, true);
assert.equal(embedUnlisted.url, 'https://flipverse.app/embed/fb_1?token=tok_abc123');

const embedPrivate = resolveEmbedTargetUrl({
  origin: 'https://flipverse.app',
  flipbook: { id: 'fb_1', slug: 'my-book' },
  visibility: 'private'
});
assert.equal(embedPrivate.embeddable, false);

console.log('ALL SHARE, QR & ACCESS CONTROL TESTS PASSED!');
