import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import {
  deleteProfessional,
  saveProfessional,
  updateMemberRole,
  updateOrganization,
} from '../lib/dataService';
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
  members: OrgMember[];
  professionals: Professional[];
  auditLogs: AuditLog[];
  onRefresh: () => Promise<void>;
}

export function TeamAndAuditView({
  org,
  role,
  members,
  professionals,
  auditLogs,
  onRefresh,
}: TeamAndAuditViewProps) {
  const canManageOrg = hasPermission(role, 'org.manage');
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
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateOrganization(org.id, {
      name: orgName.trim(),
      cnpj: orgCnpj.trim() || undefined,
      city: orgCity.trim() || undefined,
      state: orgState.trim() || undefined,
    });
    setFeedback('Dados da organização atualizados.');
    await onRefresh();
  };

  const handleAddProf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prof.name.trim() || !prof.registrationNumber.trim()) return;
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
    setFeedback('Profissional habilitado cadastrado.');
    await onRefresh();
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
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900">
          {feedback}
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
                    onClick={async () => {
                      await deleteProfessional(org.id, p.id);
                      await onRefresh();
                    }}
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
            {members.map((m) => (
              <tr key={m.uid}>
                <td className="px-5 py-3 font-medium text-slate-900">{m.displayName}</td>
                <td className="px-5 py-3 text-slate-600">{m.email}</td>
                <td className="px-5 py-3">
                  {canManageOrg ? (
                    <select
                      value={m.role}
                      onChange={async (e) => {
                        await updateMemberRole(org.id, m.uid, e.target.value as MemberRole, m.status);
                        await onRefresh();
                      }}
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                    >
                      {(Object.keys(ROLE_LABELS) as MemberRole[]).map((r) => (
                        <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                      ))}
                    </select>
                  ) : (
                    ROLE_LABELS[m.role]
                  )}
                </td>
                <td className="px-5 py-3">{m.status === 'ativo' ? 'Ativo' : 'Suspenso'}</td>
              </tr>
            ))}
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
