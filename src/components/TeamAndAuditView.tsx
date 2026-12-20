import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  deleteProfessional,
  saveProfessional,
  updateMemberRole,
  updateOrganization,
} from '../lib/dataService';
import { countActiveAdmins, evaluateMemberChange } from '../lib/governance';
import { hasPermission } from '../lib/rbac';
import {
  ROLE_LABELS,
  type AuditLog,
  type MemberRole,
  type OrgMember,
  type Organization,
  type Professional,
} from '../types/domain';

interface TeamAndAuditViewProps {
  org: Organization;
  role: MemberRole;
  currentUserUid?: string;
  members: OrgMember[];
  professionals: Professional[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
}

type PendingAction =
  | {
      kind: 'member_change';
      member: OrgMember;
      nextRole: MemberRole;
      nextStatus: 'ativo' | 'suspenso';
      title: string;
      description: string;
    }
  | {
      kind: 'delete_professional';
      professional: Professional;
      title: string;
      description: string;
    };

export function TeamAndAuditView({
  org,
  role,
  currentUserUid,
  members,
  professionals,
  auditLogs,
  onRefresh,
}: TeamAndAuditViewProps) {
  const canManageOrg = hasPermission(role, 'org.manage');
  const activeAdminsCount = countActiveAdmins(members);

  const [orgName, setOrgName] = useState(org.name);
  const [orgCnpj, setOrgCnpj] = useState(org.cnpj ?? '');
  const [orgCity, setOrgCity] = useState(org.city ?? '');
  const [orgState, setOrgState] = useState(org.state ?? '');

  const [prof, setProf] = useState({
    name: '',
    formation: 'Engenharia Civil',
    councilType: 'CREA' as 'CREA' | 'CAU' | 'OUTRO',
    registrationNumber: '',
    defaultArtRrt: '',
    email: '',
    phone: '',
    specialties: '',
  });
  const [feedback, setFeedback] = useState<{ type: 'info' | 'error'; text: string } | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [confirming, setConfirming] = useState(false);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await updateOrganization(org.id, {
        name: orgName.trim(),
        cnpj: orgCnpj.trim() || undefined,
        city: orgCity.trim() || undefined,
        state: orgState.trim() || undefined,
      });
      setFeedback({ type: 'info', text: 'Dados da organização atualizados.' });
      await onRefresh();
    } catch {
      setFeedback({ type: 'error', text: 'Não foi possível atualizar os dados da organização.' });
    }
  };

  const handleAddProf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prof.name.trim() || !prof.registrationNumber.trim()) return;
    try {
      await saveProfessional(org.id, {
        name: prof.name.trim(),
        formation: prof.formation.trim(),
        councilType: prof.councilType,
        registrationNumber: prof.registrationNumber.trim(),
        defaultArtRrt: prof.defaultArtRrt.trim() || undefined,
        email: prof.email.trim() || undefined,
        phone: prof.phone.trim() || undefined,
        specialties: prof.specialties
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 10),
      });
      setProf({
        name: '',
        formation: 'Engenharia Civil',
        councilType: 'CREA',
        registrationNumber: '',
        defaultArtRrt: '',
        email: '',
        phone: '',
        specialties: '',
      });
      setFeedback({ type: 'info', text: 'Profissional habilitado cadastrado.' });
      await onRefresh();
    } catch {
      setFeedback({ type: 'error', text: 'Não foi possível cadastrar o profissional.' });
    }
  };

  const requestMemberChange = (
    member: OrgMember,
    nextRole: MemberRole,
    nextStatus: 'ativo' | 'suspenso',
  ) => {
    const check = evaluateMemberChange(members, currentUserUid, member.uid, nextRole, nextStatus);
    if (!check.allowed) {
      setFeedback({
        type: 'error',
        text: check.reason || 'Alteração administrativa não permitida.',
      });
      return;
    }
    if (!check.isSensitive) return;

    const changes: string[] = [];
    if (member.role !== nextRole) {
      changes.push(`papel de "${ROLE_LABELS[member.role]}" para "${ROLE_LABELS[nextRole]}"`);
    }
    if (member.status !== nextStatus) {
      changes.push(`status de "${member.status === 'ativo' ? 'Ativo' : 'Suspenso'}" para "${nextStatus === 'ativo' ? 'Ativo' : 'Suspenso'}"`);
    }

    setPendingAction({
      kind: 'member_change',
      member,
      nextRole,
      nextStatus,
      title: 'Confirmar alteração administrativa',
      description: `Você está prestes a alterar ${changes.join(' e ')} de ${member.displayName} (${member.email}). Essa ação será registrada na trilha de auditoria.`,
    });
  };

  const executePendingAction = async () => {
    if (!pendingAction) return;
    setConfirming(true);
    setFeedback(null);
    try {
      if (pendingAction.kind === 'member_change') {
        await updateMemberRole(
          org.id,
          pendingAction.member.uid,
          pendingAction.nextRole,
          pendingAction.nextStatus,
        );
        setFeedback({
          type: 'info',
          text: `Permissões de ${pendingAction.member.displayName} atualizadas.`,
        });
      } else {
        await deleteProfessional(org.id, pendingAction.professional.id);
        setFeedback({
          type: 'info',
          text: `Profissional ${pendingAction.professional.name} removido do cadastro.`,
        });
      }
      setPendingAction(null);
      await onRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao executar alteração administrativa.';
      setFeedback({ type: 'error', text: msg });
      setPendingAction(null);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="font-display text-2xl font-semibold text-slate-900">Equipe, responsabilidade e auditoria</h1>
        <p className="mt-1 text-sm text-slate-600">
          Gestão multiempresa, permissões RBAC, registros CREA/CAU e trilha de auditoria imutável.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-blue-200 bg-blue-50 text-blue-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Confirmation Dialog */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-admin-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <h3 id="confirm-admin-title" className="text-base font-semibold text-slate-900">
              {pendingAction.title}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {pendingAction.description}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={confirming}
                onClick={() => setPendingAction(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={confirming}
                onClick={executePendingAction}
                className={`rounded-lg px-4 py-2 text-xs font-medium text-white cursor-pointer disabled:opacity-60 ${
                  pendingAction.kind === 'delete_professional'
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {confirming ? 'Aplicando...' : 'Confirmar alteração'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Organization settings */}
      <form onSubmit={handleSaveOrg} className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Organização ativa (tenant isolado)</h2>
        <div className="grid sm:grid-cols-4 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block text-slate-600 mb-1">Nome / Razão social</label>
            <input disabled={!canManageOrg} value={orgName} onChange={(e) => setOrgName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50" />
          </div>
          <div>
            <label className="block text-slate-600 mb-1">CNPJ</label>
            <input disabled={!canManageOrg} value={orgCnpj} onChange={(e) => setOrgCnpj(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono disabled:bg-slate-50" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-slate-600 mb-1">Cidade</label>
              <input disabled={!canManageOrg} value={orgCity} onChange={(e) => setOrgCity(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm disabled:bg-slate-50" />
            </div>
            <div>
              <label className="block text-slate-600 mb-1">UF</label>
              <input disabled={!canManageOrg} maxLength={2} value={orgState} onChange={(e) => setOrgState(e.target.value.toUpperCase())} className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm font-mono disabled:bg-slate-50" />
            </div>
          </div>
        </div>
        {canManageOrg && (
          <div className="flex justify-end">
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer">
              Atualizar organização
            </button>
          </div>
        )}
      </form>

      {/* Professionals CREA/CAU */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="text-sm font-semibold text-slate-900">Profissionais habilitados (CREA / CAU)</h2>
        {canManageOrg && (
          <form onSubmit={handleAddProf} className="grid sm:grid-cols-4 gap-3 pb-4 border-b border-slate-100 text-xs">
            <input required value={prof.name} onChange={(e) => setProf({ ...prof, name: e.target.value })} placeholder="Nome completo *" className="rounded-lg border border-slate-300 px-3 py-2" />
            <input value={prof.formation} onChange={(e) => setProf({ ...prof, formation: e.target.value })} placeholder="Formação" className="rounded-lg border border-slate-300 px-3 py-2" />
            <select value={prof.councilType} onChange={(e) => setProf({ ...prof, councilType: e.target.value as 'CREA' | 'CAU' | 'OUTRO' })} className="rounded-lg border border-slate-300 px-3 py-2">
              <option value="CREA">CREA</option>
              <option value="CAU">CAU</option>
              <option value="OUTRO">Outro</option>
            </select>
            <input required value={prof.registrationNumber} onChange={(e) => setProf({ ...prof, registrationNumber: e.target.value })} placeholder="Registro *" className="rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            <input value={prof.email} onChange={(e) => setProf({ ...prof, email: e.target.value })} placeholder="E-mail" className="rounded-lg border border-slate-300 px-3 py-2" />
            <input value={prof.defaultArtRrt} onChange={(e) => setProf({ ...prof, defaultArtRrt: e.target.value })} placeholder="ART/RRT padrão (opcional)" className="rounded-lg border border-slate-300 px-3 py-2 font-mono" />
            <input value={prof.specialties} onChange={(e) => setProf({ ...prof, specialties: e.target.value })} placeholder="Especialidades (separadas por vírgula)" className="rounded-lg border border-slate-300 px-3 py-2" />
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 font-medium text-white hover:bg-blue-800 cursor-pointer">
              <Plus className="h-3.5 w-3.5" />
              Cadastrar
            </button>
          </form>
        )}

        <div className="divide-y divide-slate-100">
          {professionals.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">Nenhum profissional cadastrado ainda.</p>
          ) : (
            professionals.map((p) => (
              <div key={p.id} className="py-3 flex items-center justify-between text-xs gap-4">
                <div>
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  <p className="text-slate-600 mt-0.5">
                    {p.formation} · <span className="font-mono">{p.councilType} {p.registrationNumber}</span>
                    {p.defaultArtRrt ? ` · ART/RRT ${p.defaultArtRrt}` : ''}
                  </p>
                </div>
                {canManageOrg && (
                  <button
                    type="button"
                    aria-label={`Remover profissional ${p.name}`}
                    onClick={() =>
                      setPendingAction({
                        kind: 'delete_professional',
                        professional: p,
                        title: 'Confirmar remoção de profissional',
                        description: `Deseja remover "${p.name}" (${p.councilType} ${p.registrationNumber}) do cadastro de profissionais habilitados? Esta ação será registrada na auditoria.`,
                      })
                    }
                    className="text-slate-400 hover:text-red-700 p-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* RBAC Members */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Membros e permissões (RBAC)</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Administradores ativos: {activeAdminsCount}. Alterações de papel ou status exigem confirmação e preservam ao menos um administrador ativo.
          </p>
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
            <tr>
              <th className="px-5 py-2.5 font-medium">Usuário</th>
              <th className="px-5 py-2.5 font-medium">E-mail</th>
              <th className="px-5 py-2.5 font-medium">Papel</th>
              <th className="px-5 py-2.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {members.map((m) => {
              const isSelf = currentUserUid === m.uid;
              const isLastActiveAdmin =
                m.role === 'admin' && m.status === 'ativo' && activeAdminsCount <= 1;
              const lockAdminControls = isSelf || isLastActiveAdmin;

              return (
                <tr key={m.uid}>
                  <td className="px-5 py-3 font-medium text-slate-900">
                    {m.displayName}
                    {isSelf ? ' (você)' : ''}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{m.email}</td>
                  <td className="px-5 py-3">
                    {canManageOrg ? (
                      <select
                        value={m.role}
                        disabled={lockAdminControls}
                        title={
                          isSelf
                            ? 'Não é permitido alterar o próprio papel.'
                            : isLastActiveAdmin
                              ? 'Último administrador ativo protegido.'
                              : undefined
                        }
                        onChange={(e) =>
                          requestMemberChange(m, e.target.value as MemberRole, m.status)
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        {(Object.keys(ROLE_LABELS) as MemberRole[]).map((r) => (
                          <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                        ))}
                      </select>
                    ) : (
                      ROLE_LABELS[m.role]
                    )}
                  </td>
                  <td className="px-5 py-3">
                    {canManageOrg ? (
                      <select
                        value={m.status}
                        disabled={lockAdminControls}
                        title={
                          isSelf
                            ? 'Não é permitido suspender a própria conta.'
                            : isLastActiveAdmin
                              ? 'Último administrador ativo protegido.'
                              : undefined
                        }
                        onChange={(e) =>
                          requestMemberChange(m, m.role, e.target.value as 'ativo' | 'suspenso')
                        }
                        className="rounded border border-slate-300 px-2 py-1 text-xs disabled:bg-slate-100 disabled:text-slate-500"
                      >
                        <option value="ativo">Ativo</option>
                        <option value="suspenso">Suspenso</option>
                      </select>
                    ) : (
                      m.status === 'ativo' ? 'Ativo' : 'Suspenso'
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Audit Logs */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Trilha de auditoria imutável</h2>
          <p className="text-xs text-slate-500 mt-0.5">Registros append-only com identificação do autor (não editáveis nem excluíveis).</p>
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500">
            <tr>
              <th className="px-5 py-2.5 font-medium">Ação</th>
              <th className="px-5 py-2.5 font-medium">Entidade</th>
              <th className="px-5 py-2.5 font-medium">Descrição</th>
              <th className="px-5 py-2.5 font-medium">Responsável</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {auditLogs.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-5 py-6 text-center text-slate-500">Nenhum evento registrado.</td>
              </tr>
            ) : (
              auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-5 py-2.5 font-mono text-slate-700">{log.action}</td>
                  <td className="px-5 py-2.5 text-slate-600">{log.entityType}</td>
                  <td className="px-5 py-2.5 text-slate-800">{log.summary}</td>
                  <td className="px-5 py-2.5 text-slate-500">{log.actorEmail || log.actorUid}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
