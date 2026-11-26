import { Router, type RequestHandler } from 'express';
import { authenticateAndHydrateUser, requirePermission } from '../../middleware/accessControl.js';
import { asyncHandler } from '../../middleware/asyncHandler.js';
import {
  validateAddOrgMemberBody,
  validateCreateOrgBody,
  validateMemberStatusBody,
  validateOrgMemberRoleBody
} from '../../schemas/orgSchemas.js';
import { orgAccessService } from '../../services/orgAccess.service.js';
import { parsePagination } from '../../utils/pagination.js';

export function createOrgRouter(): Router {
  const router = Router();

  const handleListOrgs: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const organizations = await orgAccessService.listUserOrganizations(auth.userId!);
    res.json({ organizations });
  });

  const handleCreateOrg: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const { name, slug } = validateCreateOrgBody(req.body);
    const created = await orgAccessService.createOrganization({
      actor: auth.user!,
      name,
      slug
    });
    res.status(201).json(created);
  });

  const handleGetOrg: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const detail = await orgAccessService.getOrganizationDetail(String(req.params.orgId), auth.userId!);
    res.json(detail);
  });

  const handleListMembers: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const members = await orgAccessService.listMembers(String(req.params.orgId), auth.userId!);
    res.json({ members });
  });

  const handleAddMember: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const { identifier, role } = validateAddOrgMemberBody(req.body);
    const member = await orgAccessService.addMember({
      orgId: String(req.params.orgId),
      actor: auth.user!,
      identifier,
      role
    });
    res.status(201).json({ member });
  });

  const handleUpdateRole: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const role = validateOrgMemberRoleBody(req.body);
    const targetUserId = String(req.params.userId || req.params.memberUserId || '');
    const member = await orgAccessService.updateMemberRole({
      orgId: String(req.params.orgId),
      actor: auth.user!,
      targetUserId,
      role
    });
    res.json({ member });
  });

  const handleUpdateStatus: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const status = validateMemberStatusBody(req.body);
    const targetUserId = String(req.params.userId || req.params.memberUserId || '');
    const member = await orgAccessService.updateMemberStatus({
      orgId: String(req.params.orgId),
      actor: auth.user!,
      targetUserId,
      status
    });
    res.json({ member });
  });

  const handleRemoveMember: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const targetUserId = String(req.params.userId || req.params.memberUserId || '');
    await orgAccessService.removeMember({
      orgId: String(req.params.orgId),
      actor: auth.user!,
      targetUserId
    });
    res.status(204).send();
  });

  const handleAuditLogs: RequestHandler = asyncHandler(async (req, res) => {
    const auth = await authenticateAndHydrateUser(req);
    const { limit, offset } = parsePagination(req.query, 50, 200);
    const logs = await orgAccessService.listAuditLogs(String(req.params.orgId), auth.user!, limit, offset);
    res.json(logs);
  });

  router.get('/api/orgs', handleListOrgs);
  router.get('/api/organizations', handleListOrgs);

  router.post('/api/orgs', requirePermission('org:create'), handleCreateOrg);
  router.post('/api/organizations', requirePermission('org:create'), handleCreateOrg);

  router.get('/api/orgs/:orgId', handleGetOrg);
  router.get('/api/organizations/:orgId', handleGetOrg);

  router.get('/api/orgs/:orgId/members', handleListMembers);
  router.get('/api/organizations/:orgId/members', handleListMembers);

  router.post('/api/orgs/:orgId/members', handleAddMember);
  router.post('/api/organizations/:orgId/members', handleAddMember);

  router.patch('/api/orgs/:orgId/members/:userId/status', handleUpdateStatus);
  router.patch('/api/organizations/:orgId/members/:userId/status', handleUpdateStatus);

  router.patch('/api/orgs/:orgId/members/:userId', handleUpdateRole);
  router.patch('/api/organizations/:orgId/members/:userId', handleUpdateRole);

  router.delete('/api/orgs/:orgId/members/:userId', handleRemoveMember);
  router.delete('/api/organizations/:orgId/members/:userId', handleRemoveMember);

  router.get('/api/orgs/:orgId/audit-logs', handleAuditLogs);
  router.get('/api/organizations/:orgId/audit-logs', handleAuditLogs);

  return router;
}
