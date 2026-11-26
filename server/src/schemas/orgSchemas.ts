import { VALID_MANAGED_ORG_ROLES, VALID_PLANS } from '../config/rbac.js';
import { ValidationError } from '../errors/AppError.js';
import type { AccountStatus, ManagedOrgRole, PlanTier } from '../types/index.js';

export function validateCreateOrgBody(rawBody: unknown): { name: string; slug?: string } {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  if (!body.name || typeof body.name !== 'string' || !body.name.trim()) {
    throw new ValidationError('Organization name is required');
  }
  return {
    name: body.name.trim(),
    slug: typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : undefined
  };
}

export function validateAddOrgMemberBody(rawBody: unknown): { identifier: string; role: string } {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const targetIdentifier = String(body.identifier || body.email || body.userId || '').trim();
  const role = String(body.role || '').trim();
  if (!targetIdentifier || !role) {
    throw new ValidationError('Valid email or userId and role (viewer|editor) are required');
  }
  return { identifier: targetIdentifier, role };
}

export function validateManagedOrgRole(role: string): ManagedOrgRole {
  if (!VALID_MANAGED_ORG_ROLES.has(role as ManagedOrgRole)) {
    throw new ValidationError('Role must be viewer or editor');
  }
  return role as ManagedOrgRole;
}

export function validateOrgMemberRoleBody(rawBody: unknown): string {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const role = String(body.role || '').trim();
  if (!role) {
    throw new ValidationError('Valid role (viewer|editor) is required');
  }
  return role;
}

export function validateMemberStatusBody(rawBody: unknown): AccountStatus {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const status = String(body.status || '').trim();
  if (status !== 'active' && status !== 'suspended') {
    throw new ValidationError('Status must be active or suspended');
  }
  return status;
}

export function validatePlanBody(rawBody: unknown): PlanTier {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const planTier = String(body.planTier || body.tier || body.plan || '').trim();
  if (!VALID_PLANS.has(planTier as PlanTier)) {
    throw new ValidationError('Valid planTier (free|standard|enterprise) is required');
  }
  return planTier as PlanTier;
}
