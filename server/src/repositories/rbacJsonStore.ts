import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SIGNUP_PLAN,
  DEFAULT_SIGNUP_ROLE,
  VALID_PLANS,
  VALID_ROLES,
  createDefaultPlatformSettings
} from '../config/rbac.js';
import { DATA_DIR } from '../db/client.js';
import { logger } from '../lib/logger.js';
import type {
  AccessGrant,
  AuditLogEntry,
  AuthenticatedUser,
  EbookShareEvent,
  PlatformSettings,
  ShareLink
} from '../types/index.js';

const RBAC_STORE_FILE = path.join(DATA_DIR, 'rbac-store.json');

export interface RbacStoreData {
  users: AuthenticatedUser[];
  shareLinks: ShareLink[];
  shareEvents: EbookShareEvent[];
  accessGrants: AccessGrant[];
  auditLogs: AuditLogEntry[];
  readerStates: Record<string, { bookmarks: number[]; lastPage: number; updatedAt: string }>;
  platformSettings: PlatformSettings;
}

function sanitizeLoadedUser(user: AuthenticatedUser): AuthenticatedUser {
  const role = VALID_ROLES.has(user.role) ? user.role : DEFAULT_SIGNUP_ROLE;
  const plan = VALID_PLANS.has(user.plan) ? user.plan : DEFAULT_SIGNUP_PLAN;
  if (role === user.role && plan === user.plan) {
    return user;
  }
  return { ...user, role, plan };
}

function loadRbacData(): RbacStoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(RBAC_STORE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(RBAC_STORE_FILE, 'utf-8')) as Partial<RbacStoreData>;
      return {
        users: Array.isArray(parsed.users) ? parsed.users.map(sanitizeLoadedUser) : [],
        shareLinks: Array.isArray(parsed.shareLinks) ? parsed.shareLinks : [],
        shareEvents: Array.isArray(parsed.shareEvents) ? parsed.shareEvents : [],
        accessGrants: Array.isArray(parsed.accessGrants) ? parsed.accessGrants : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        readerStates: parsed.readerStates && typeof parsed.readerStates === 'object' ? parsed.readerStates : {},
        platformSettings: parsed.platformSettings
          ? { ...createDefaultPlatformSettings(), ...parsed.platformSettings }
          : createDefaultPlatformSettings()
      };
    }
  } catch (err: unknown) {
    logger.error('rbacJsonStore', 'Failed to load rbac-store.json, using initial seed', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
  const seed: RbacStoreData = {
    users: [],
    shareLinks: [],
    shareEvents: [],
    accessGrants: [],
    auditLogs: [],
    readerStates: {},
    platformSettings: createDefaultPlatformSettings()
  };
  saveRbacData(seed);
  return seed;
}

export function saveRbacData(target: RbacStoreData = rbacData): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(RBAC_STORE_FILE, JSON.stringify(target, null, 2));
  } catch (err: unknown) {
    logger.error('rbacJsonStore', 'Failed to save rbac-store.json', {
      error: err instanceof Error ? err.message : String(err)
    });
  }
}

export const rbacData: RbacStoreData = loadRbacData();
