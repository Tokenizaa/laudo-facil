import type { MemberRole, OrgMember } from '../types/domain';

export interface MemberChangeEvaluation {
  allowed: boolean;
  isSensitive: boolean;
  reason?: string;
}

export function countActiveAdmins(members: ReadonlyArray<OrgMember>): number {
  return members.filter((m) => m.role === 'admin' && m.status === 'ativo').length;
}

export function evaluateMemberChange(
  members: ReadonlyArray<OrgMember>,
  actorUid: string | undefined,
  targetUid: string,
  nextRole: MemberRole,
  nextStatus: 'ativo' | 'suspenso',
): MemberChangeEvaluation {
  const target = members.find((m) => m.uid === targetUid);
  if (!target) {
    return {
      allowed: false,
      isSensitive: true,
      reason: 'Membro não encontrado na organização ativa.',
    };
  }

  const roleChanged = target.role !== nextRole;
  const statusChanged = target.status !== nextStatus;
  if (!roleChanged && !statusChanged) {
    return { allowed: true, isSensitive: false };
  }

  // Matches Firestore security rule blocking self-demotion / self-suspension
  if (actorUid && targetUid === actorUid) {
    return {
      allowed: false,
      isSensitive: true,
      reason:
        'Por segurança, não é permitido alterar o próprio papel ou suspender a própria conta administrativa.',
    };
  }

  const isCurrentlyActiveAdmin = target.role === 'admin' && target.status === 'ativo';
  const remainsActiveAdmin = nextRole === 'admin' && nextStatus === 'ativo';

  if (isCurrentlyActiveAdmin && !remainsActiveAdmin) {
    const activeAdmins = countActiveAdmins(members);
    if (activeAdmins <= 1) {
      return {
        allowed: false,
        isSensitive: true,
        reason:
          'Não é possível rebaixar ou suspender o último administrador ativo da organização.',
      };
    }
  }

  return {
    allowed: true,
    isSensitive: true,
  };
}
