import { ArrowRight, Building2, ClipboardCheck, FolderOpen, Plus, Scale } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  MODALITY_LABELS,
  STATUS_LABELS,
  type AuditLog,
  type JobModality,
  type Professional,
  type Property,
  type PropertyDocument,
  type PropertyEvidence,
  type TechnicalJob,
} from '../types/domain';

interface DashboardViewProps {
  properties: Property[];
  documents: PropertyDocument[];
  evidence: PropertyEvidence[];
  jobs: TechnicalJob[];
  professionals: Professional[];
  auditLogs: AuditLog[];
  onQuickCreateJob: (modality: JobModality) => void;
  onGoToProperties: () => void;
  onGoToDocuments: () => void;
  onOpenJob: (job: TechnicalJob) => void;
  onLoadDemo: () => Promise<void>;
  loadingDemo: boolean;
}

export function DashboardView({
  properties,
  documents,
  evidence,
  jobs,
  professionals,
  auditLogs,
  onQuickCreateJob,
  onGoToProperties,
  onGoToDocuments,
  onOpenJob,
  onLoadDemo,
  loadingDemo,
}: DashboardViewProps) {
  const totalJobs = jobs.length;
  const jobsInProgress = jobs.filter(
    (j) => !['emitido', 'retificado', 'aprovado'].includes(j.status),
  ).length;
  const completed = jobs.filter((j) => ['aprovado', 'emitido', 'retificado'].includes(j.status)).length;
  const emittedDocs = documents.filter(
    (d) => d.conferenceStatus === 'emitido' || d.conferenceStatus === 'retificado',
  ).length;
  const pendingDocs = documents.filter(
    (d) => d.conferenceStatus === 'pendente' || d.conferenceStatus === 'inconsistente',
  ).length;
  const hasDemoRecords =
    properties.some((p) => p.isDemo) || jobs.some((j) => j.isDemo) || documents.some((d) => d.isDemo);

  const jobsByProfessional = professionals.map((p) => ({
    name: p.name.split(' ').slice(0, 2).join(' '),
    total: jobs.filter((j) => j.responsibleProfId === p.id).length,
  }));
  const unassigned = jobs.filter((j) => !j.responsibleProfId).length;
  if (unassigned > 0) {
    jobsByProfessional.push({ name: 'Sem resp.', total: unassigned });
  }

  const upcomingDeadlines = [...jobs]
    .filter((j) => j.dueDate && !['emitido', 'retificado'].includes(j.status))
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
    .slice(0, 5);

  const metrics = [
    { label: 'Imóveis cadastrados', value: properties.length },
    { label: 'Trabalhos em andamento', value: jobsInProgress },
    { label: 'Trabalhos concluídos', value: completed },
    { label: 'Documentos emitidos', value: emittedDocs },
    { label: 'Pendências documentais', value: pendingDocs },
    { label: 'Evidências preservadas', value: evidence.length },
  ];

  return (
    <div className="space-y-6">
      {/* Header + Quick actions */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Painel operacional</h1>
          <p className="mt-1 text-sm text-slate-600">
            Visão consolidada do acervo de imóveis, dossiês técnicos, trabalhos e pendências documentais.
            {hasDemoRecords ? ' Contém registros identificados como [DEMO].' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onGoToProperties}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Building2 className="h-3.5 w-3.5" />
            Acervo de imóveis
          </button>
          <button
            type="button"
            onClick={onGoToDocuments}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Central de documentos
          </button>
          <button
            type="button"
            onClick={() => onQuickCreateJob('avaliacao_urbana')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Scale className="h-3.5 w-3.5" />
            Nova avaliação
          </button>
          <button
            type="button"
            onClick={() => onQuickCreateJob('vistoria_constatacao')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            Nova vistoria
          </button>
        </div>
      </div>

      {/* KPI Grid (flat single-level elevation, tabular numerals) */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-px bg-slate-200 rounded-xl overflow-hidden border border-slate-200">
        {metrics.map((m) => (
          <div key={m.label} className="bg-white p-4">
            <p className="text-xs text-slate-500">{m.label}</p>
            <p className="mt-2 font-display text-2xl font-semibold text-slate-900 tabular-nums">
              {m.value}
            </p>
          </div>
        ))}
      </div>

      {/* Empty state prompt with explicit opt-in demo loader */}
      {jobs.length === 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="max-w-xl">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Sua organização está pronta para operar
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Os 6 modelos nativos de documentos já estão ativos. Inicie cadastrando seu primeiro cliente e imóvel, ou carregue um conjunto identificado como <strong className="font-medium text-slate-800">[DEMO]</strong> para explorar os fluxos de cálculo OLS e perícia.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onQuickCreateJob('avaliacao_urbana')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Criar primeiro trabalho
            </button>
            <button
              type="button"
              disabled={loadingDemo}
              onClick={onLoadDemo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
            >
              {loadingDemo ? 'Carregando...' : 'Carregar dados [DEMO]'}
            </button>
          </div>
        </div>
      )}

      {/* Middle 2-column grid */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-slate-900">Trabalhos por profissional</h2>
            <span className="text-xs text-slate-500 tabular-nums">
              {totalJobs} registro(s)
            </span>
          </div>
          {jobsByProfessional.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-500 py-10">
              Nenhum profissional ou trabalho distribuído até o momento.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={jobsByProfessional} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#475569' }} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 8,
                      borderColor: '#e2e8f0',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="total" name="Trabalhos" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5 flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Prazos e pendências</h2>
          {upcomingDeadlines.length === 0 ? (
            <p className="text-sm text-slate-500 py-8">Sem prazos em aberto no momento.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {upcomingDeadlines.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => onOpenJob(j)}
                  className="w-full py-3 text-left flex items-center justify-between gap-3 hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">{j.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {MODALITY_LABELS[j.modality]} · {STATUS_LABELS[j.status]}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs font-mono text-slate-700 tabular-nums">{j.dueDate}</p>
                    <span className="inline-flex items-center gap-1 text-xs text-blue-700 mt-0.5">
                      Abrir <ArrowRight className="h-3 w-3" />
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent audit activities */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Atividades recentes</h2>
        {auditLogs.length === 0 ? (
          <p className="text-sm text-slate-500">As operações registradas na organização aparecerão aqui.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {auditLogs.slice(0, 6).map((log) => (
              <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                <p className="text-slate-800">{log.summary}</p>
                <p className="text-slate-500 shrink-0">
                  {log.actorEmail || 'Sistema'} · {log.entityType}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
