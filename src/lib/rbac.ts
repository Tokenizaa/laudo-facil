import type { MemberRole } from '../types/domain';

export type PermissionAction =
  | 'org.manage'
  | 'members.manage'
  | 'professionals.manage'
  | 'templates.manage'
  | 'clients.write'
  | 'properties.write'
  | 'jobs.create'
  | 'jobs.assign'
  | 'jobs.delete'
  | 'valuation.execute'
  | 'inspection.record'
  | 'reports.edit_draft'
  | 'reports.approve_issue'
  | 'reports.rectify'
  | 'audit.view';

const ROLE_PERMISSIONS: Record<MemberRole, ReadonlySet<PermissionAction>> = {
  admin: new Set<PermissionAction>([
    'org.manage',
    'members.manage',
    'professionals.manage',
    'templates.manage',
    'clients.write',
    'properties.write',
    'jobs.create',
    'jobs.assign',
    'jobs.delete',
    'valuation.execute',
    'inspection.record',
    'reports.edit_draft',
    'reports.approve_issue',
    'reports.rectify',
    'audit.view',
  ]),
  revisor: new Set<PermissionAction>([
    'clients.write',
    'properties.write',
    'jobs.create',
    'valuation.execute',
    'inspection.record',
    'reports.edit_draft',
    'reports.approve_issue',
    'reports.rectify',
    'audit.view',
  ]),
  profissional: new Set<PermissionAction>([
    'clients.write',
    'properties.write',
    'jobs.create',
    'valuation.execute',
    'inspection.record',
    'reports.edit_draft',
  ]),
  avaliador: new Set<PermissionAction>([
    'clients.write',
    'properties.write',
    'jobs.create',
    'valuation.execute',
    'inspection.record',
    'reports.edit_draft',
  ]),
  perito: new Set<PermissionAction>([
    'clients.write',
    'properties.write',
    'jobs.create',
    'inspection.record',
    'reports.edit_draft',
  ]),
  colaborador: new Set<PermissionAction>(['inspection.record']),
};

export function hasPermission(role: MemberRole | undefined, action: PermissionAction): boolean {
  if (!role) return false;
  return ROLE_PERMISSIONS[role]?.has(action) ?? false;
}

export function canAccessOrgResource(userOrgId: string | null, targetOrgId: string | null): boolean {
  if (!userOrgId || !targetOrgId) return false;
  return userOrgId === targetOrgId;
}

export function getAllowedActions(role: MemberRole): PermissionAction[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}
