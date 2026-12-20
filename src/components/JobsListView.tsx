import { ArrowRight, Plus, Search, X } from 'lucide-react';
import { useState } from 'react';
import { getDefaultTemplateForModality } from '../data/nativeTemplates';
import { formatBRL } from '../engine/valuationEngine';
import { saveJob } from '../lib/dataService';
import { hasPermission } from '../lib/rbac';
import {
  MODALITY_LABELS,
  STATUS_LABELS,
  type Client,
  type JobModality,
  type JobStatus,
  type MemberRole,
  type Professional,
  type Property,
  type TechnicalJob,
} from '../types/domain';

interface JobsListViewProps {
  orgId: string;
  role: MemberRole;
  jobs: TechnicalJob[];
  clients: Client[];
  properties: Property[];
  professionals: Professional[];
  onOpenJob: (job: TechnicalJob) => void;
  onOpenPropertyDossier?: (property: Property) => void;
  onRefresh: () => Promise<void>;
  initialCreateModality?: JobModality | null;
  initialPropertyId?: string | null;
  onClearInitialCreate?: () => void;
}

export function JobsListView({
  orgId,
  role,
  jobs,
  clients,
  properties,
  professionals,
  onOpenJob,
  onOpenPropertyDossier,
  onRefresh,
  initialCreateModality,
  initialPropertyId,
  onClearInitialCreate,
}: JobsListViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | JobStatus>('all');
  const [showModal, setShowModal] = useState(Boolean(initialCreateModality || initialPropertyId));
  const [title, setTitle] = useState('');
  const [modality, setModality] = useState<JobModality>(initialCreateModality || 'avaliacao_urbana');
  const [clientId, setClientId] = useState('');
  const [propertyId, setPropertyId] = useState(initialPropertyId || '');
  const [responsibleProfId, setResponsibleProfId] = useState('');
  const [purpose, setPurpose] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [artRrtNumber, setArtRrtNumber] = useState('');
  const [saving, setSaving] = useState(false);

  const canCreate = hasPermission(role, 'jobs.create');

  const filtered = jobs.filter((j) => {
    const matchSt = statusFilter === 'all' || j.status === statusFilter;
    const q = search.trim().toLowerCase();
    const matchQ =
      !q ||
      j.title.toLowerCase().includes(q) ||
      (j.code ?? '').toLowerCase().includes(q) ||
      MODALITY_LABELS[j.modality].toLowerCase().includes(q);
    return matchSt && matchQ;
  });

  const handleClose = () => {
    setShowModal(false);
    onClearInitialCreate?.();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const tpl = getDefaultTemplateForModality(modality);
      const id = await saveJob(orgId, {
        title: title.trim(),
        modality,
        status: 'planejamento',
        clientId: clientId || undefined,
        propertyId: propertyId || undefined,
        responsibleProfId: responsibleProfId || undefined,
        purpose: purpose.trim() || undefined,
        referenceDate: new Date().toISOString().slice(0, 10),
        dueDate: dueDate || undefined,
        artRrtNumber: artRrtNumber.trim() || undefined,
        templateId: tpl.id,
        templateVersion: tpl.version,
        normativeEdition: tpl.normativeEdition,
      });
      await onRefresh();
      handleClose();
      setTitle('');
      onOpenJob({
        id,
        title: title.trim(),
        modality,
        status: 'planejamento',
        clientId: clientId || undefined,
        propertyId: propertyId || undefined,
        responsibleProfId: responsibleProfId || undefined,
        templateId: tpl.id,
        templateVersion: tpl.version,
        normativeEdition: tpl.normativeEdition,
        createdBy: '',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Trabalhos técnicos</h1>
          <p className="mt-1 text-sm text-slate-600">
            Avaliações imobiliárias (NBR 14653), vistorias e perícias (NBR 13752) vinculadas ao modelo nativo aplicável.
          </p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setShowModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Novo trabalho
          </button>
        )}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código, título ou modalidade..."
            className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm focus:border-blue-700 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | JobStatus)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700"
        >
          <option value="all">Todas as etapas</option>
          {(Object.keys(STATUS_LABELS) as JobStatus[]).map((st) => (
            <option key={st} value={st}>{STATUS_LABELS[st]}</option>
          ))}
        </select>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Trabalho</th>
              <th className="px-4 py-3 font-medium">Modalidade</th>
              <th className="px-4 py-3 font-medium">Cliente / Imóvel</th>
              <th className="px-4 py-3 font-medium">Etapa</th>
              <th className="px-4 py-3 font-medium text-right">Valor estimado</th>
              <th className="px-4 py-3 font-medium text-right">Prazo</th>
              <th className="px-4 py-3 font-medium text-right">Abrir</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                  Nenhum trabalho encontrado.
                </td>
              </tr>
            ) : (
              filtered.map((j) => {
                const cli = clients.find((c) => c.id === j.clientId);
                const prop = properties.find((p) => p.id === j.propertyId);
                return (
                  <tr
                    key={j.id}
                    onClick={() => onOpenJob(j)}
                    className="hover:bg-slate-50/80 cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{j.title}</p>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">{j.code || j.id.slice(0, 8)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{MODALITY_LABELS[j.modality]}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{cli?.name || '—'}</p>
                      {prop && onOpenPropertyDossier ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenPropertyDossier(prop);
                          }}
                          className="text-blue-700 hover:underline cursor-pointer"
                        >
                          {prop.title}
                        </button>
                      ) : (
                        <p className="text-slate-400">{prop?.title || '—'}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-800">{STATUS_LABELS[j.status]}</td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-800 tabular-nums">
                      {j.estimatedValue ? formatBRL(j.estimatedValue) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                      {j.dueDate || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
                        Acessar <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h2 className="text-base font-semibold text-slate-900">Novo trabalho técnico</h2>
              <button type="button" onClick={handleClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Modalidade técnica *</label>
                <select
                  value={modality}
                  onChange={(e) => setModality(e.target.value as JobModality)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {(Object.keys(MODALITY_LABELS) as JobModality[]).map((m) => (
                    <option key={m} value={m}>{MODALITY_LABELS[m]}</option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-500">
                  Modelo nativo vinculado: {getDefaultTemplateForModality(modality).name}
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Título do trabalho *</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Avaliação de apartamento — Ed. Solar"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Cliente</label>
                  <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    <option value="">Selecionar depois</option>
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Imóvel</label>
                  <select value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    <option value="">Selecionar depois</option>
                    {properties.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Responsável técnico</label>
                  <select value={responsibleProfId} onChange={(e) => setResponsibleProfId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm">
                    <option value="">A definir</option>
                    {professionals.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.councilType})</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Prazo de entrega</label>
                  <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Finalidade</label>
                  <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Garantia, judicial, compra/venda..." className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ART / RRT</label>
                  <input value={artRrtNumber} onChange={(e) => setArtRrtNumber(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={handleClose} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 cursor-pointer">Cancelar</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 cursor-pointer">
                  {saving ? 'Criando...' : 'Criar trabalho'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
